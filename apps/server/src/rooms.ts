import { randomInt } from 'node:crypto';
import type { GameEvent, HandResult, Team } from '@setback/engine';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@setback/protocol';
import { type Member, type RoomSnapshot, Room } from './room.js';
import { type GameRecord, type RoomStore, MemoryStore } from './store.js';

export interface RoomManagerOptions {
  /** Delay before a bot moves, so people can follow along. 0 in tests. */
  botDelayMs?: number;
  /** Extra pause before a bot leads right after a trick finishes, so people see who took it. */
  trickPauseMs?: number;
  maxRooms?: number;
  /** Rooms with nobody connected are deleted after this long. */
  idleTtlMs?: number;
  store?: RoomStore;
  now?: () => number;
  seed?: () => number;
  /** Called after every change so the socket layer can push fresh views. */
  onUpdate?: (room: Room, events: GameEvent[]) => void;
  /** Called when a room is deleted. */
  onDelete?: (room: Room) => void;
}

/**
 * Owns the rooms held in memory. The store is the source of truth across restarts:
 * rooms are saved after every change and loaded back lazily the first time someone asks
 * for them, so a freshly started server never works from a stale copy.
 */
export class RoomManager {
  readonly rooms = new Map<string, Room>();
  private readonly loading = new Map<string, Promise<Room | undefined>>();
  private readonly botDelayMs: number;
  private readonly trickPauseMs: number;
  private readonly maxRooms: number;
  private readonly idleTtlMs: number;
  readonly store: RoomStore;
  readonly now: () => number;
  private readonly seed: () => number;
  private readonly onUpdate: (room: Room, events: GameEvent[]) => void;
  private readonly onDelete: (room: Room) => void;
  /** Set during shutdown: no more changes are accepted. */
  closing = false;

  constructor(opts: RoomManagerOptions = {}) {
    this.botDelayMs = opts.botDelayMs ?? 900;
    this.trickPauseMs = opts.trickPauseMs ?? (this.botDelayMs > 0 ? 1500 : 0);
    this.maxRooms = opts.maxRooms ?? 500;
    this.idleTtlMs = opts.idleTtlMs ?? 6 * 60 * 60 * 1000;
    this.store = opts.store ?? new MemoryStore();
    this.now = opts.now ?? Date.now;
    this.seed = opts.seed ?? (() => randomInt(2 ** 31));
    this.onUpdate = opts.onUpdate ?? (() => {});
    this.onDelete = opts.onDelete ?? (() => {});
  }

  async create(
    name: string,
    token?: string,
  ): Promise<{ room: Room; member: Member } | { error: string }> {
    if (this.rooms.size >= this.maxRooms) return { error: 'The server is full. Try again later.' };
    let code: string;
    for (;;) {
      code = Array.from(
        { length: ROOM_CODE_LENGTH },
        () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)],
      ).join('');
      if (!this.rooms.has(code) && !this.loading.has(code) && !(await this.store.load(code))) break;
    }
    const room = new Room(code, this.now());
    this.rooms.set(code, room);
    const member = room.join(name, token, this.now());
    return { room, member };
  }

  /** A room already in memory. */
  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** A room from memory, or loaded from the store if it was saved by an earlier server. */
  async load(code: string): Promise<Room | undefined> {
    const inMemory = this.rooms.get(code);
    if (inMemory) return inMemory;
    let pending = this.loading.get(code);
    if (!pending) {
      pending = this.store
        .load(code)
        .then((s) => (s ? this.adopt(s) : undefined))
        .finally(() => this.loading.delete(code));
      this.loading.set(code, pending);
    }
    return pending;
  }

  private adopt(snapshot: RoomSnapshot): Room {
    const existing = this.rooms.get(snapshot.code);
    if (existing) return existing;
    const room = Room.restore(snapshot);
    this.rooms.set(room.code, room);
    this.scheduleBot(room);
    return room;
  }

  /** Record a change: bump the version, save, notify clients and wake any bot. */
  changed(room: Room, events: GameEvent[] = []): void {
    room.version += 1;
    room.updatedAt = this.now();
    this.persist(room);
    for (const e of events) {
      if (e.type === 'handScored') this.recordHand(room, e.result);
      if (e.type === 'gameWon') this.recordGame(room, e.team);
      if (e.type === 'gameDrawn') this.recordGame(room, null);
    }
    this.onUpdate(room, events);
    this.scheduleBot(room);
  }

  /** Save a room. Saves for one room never overlap; changes made meanwhile are saved right after. */
  private persist(room: Room): void {
    if (room.saving) {
      room.dirty = true;
      return;
    }
    room.saving = (async () => {
      try {
        do {
          room.dirty = false;
          const applied = await this.store.save(room.snapshot());
          if (!applied) {
            // Another server instance saved a newer version (overlapping deploys). Use theirs.
            await this.reloadStale(room);
            return;
          }
        } while (room.dirty);
      } catch (e) {
        console.error(`Failed to save room ${room.code}:`, (e as Error).message);
        room.dirty = true; // try again with the next change
      } finally {
        room.saving = null;
      }
    })();
  }

  private async reloadStale(stale: Room): Promise<void> {
    const fresh = await this.store.load(stale.code);
    if (!fresh || this.rooms.get(stale.code) !== stale) return;
    console.warn(
      `Room ${stale.code} was changed elsewhere (v${fresh.version} vs v${stale.version}); reloading.`,
    );
    if (stale.botTimer) clearTimeout(stale.botTimer);
    stale.botTimer = null;
    const room = Room.restore(fresh);
    // Keep the people connected here attached.
    for (const [id, m] of stale.members) {
      const nm = room.members.get(id);
      if (nm) for (const sid of m.sockets) nm.sockets.add(sid);
    }
    this.rooms.set(room.code, room);
    this.onUpdate(room, []);
    this.scheduleBot(room);
  }

  /** Remember a person's bid and whether they made it. Bots' bids aren't tracked. */
  private recordHand(room: Room, result: HandResult): void {
    const occupant = room.seats[result.bidder];
    if (occupant?.kind !== 'human') return;
    const name = room.members.get(occupant.memberId)?.name;
    if (!name) return;
    this.store
      .recordHand({
        roomCode: room.code,
        playerCount: room.players,
        playedAt: this.now(),
        handNumber: result.handNumber,
        bidder: name,
        bid: result.bid,
        made: result.made,
      })
      .catch((e: unknown) => {
        console.error(`Failed to record hand for ${room.code}:`, (e as Error).message);
      });
  }

  private recordGame(room: Room, winner: Team | null): void {
    const g = room.game!;
    const record: GameRecord = {
      roomCode: room.code,
      playerCount: room.players,
      finishedAt: this.now(),
      winner,
      scores: g.scores,
      hands: g.handNumber,
      players: room.seats.map((o) =>
        o?.kind === 'bot'
          ? { name: o.name, bot: true }
          : { name: (o && room.members.get(o.memberId)?.name) ?? '?', bot: false },
      ),
    };
    this.store.recordGame(record).catch((e: unknown) => {
      console.error(`Failed to record game for ${room.code}:`, (e as Error).message);
    });
  }

  private scheduleBot(room: Room): void {
    if (this.closing || room.botTimer || !room.pendingBotAction()) return;
    const g = room.game!;
    const trickJustEnded =
      g.phase === 'playing' && g.tricks.length > 0 && g.trick?.cards.every((c) => c === null);
    const delay = this.botDelayMs + (trickJustEnded ? this.trickPauseMs : 0);
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (this.closing || this.rooms.get(room.code) !== room) return;
      const r = room.botStep();
      if (!r) return;
      if (!r.ok) {
        // Should never happen: bots only choose legal moves.
        console.error(`Bot made an illegal move in ${room.code}: ${r.error}`);
        return;
      }
      this.changed(room, r.value);
    }, delay);
  }

  /** Delete rooms nobody has been connected to for a while (in memory and in the store). */
  async sweep(): Promise<string[]> {
    const cutoff = this.now() - this.idleTtlMs;
    const removed: string[] = [];
    for (const room of this.rooms.values()) {
      if (room.hasConnectedMembers()) continue;
      const lastSeen = Math.max(
        room.updatedAt,
        ...[...room.members.values()].map((m) => m.lastSeen),
      );
      if (lastSeen < cutoff) {
        await this.delete(room);
        removed.push(room.code);
      }
    }
    try {
      await this.store.prune(cutoff);
    } catch (e) {
      console.error('Failed to prune old rooms:', (e as Error).message);
    }
    return removed;
  }

  async delete(room: Room): Promise<void> {
    if (room.botTimer) clearTimeout(room.botTimer);
    this.rooms.delete(room.code);
    this.onDelete(room);
    await this.store.delete(room.code).catch(() => {});
  }

  newSeed(): number {
    return this.seed();
  }

  /** Graceful shutdown: stop accepting changes, stop bots, and make sure every room is saved. */
  async close(): Promise<void> {
    this.closing = true;
    for (const room of this.rooms.values()) {
      if (room.botTimer) clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    await Promise.all(
      [...this.rooms.values()].map(async (room) => {
        while (room.saving) await room.saving;
        if (room.dirty) await this.store.save(room.snapshot()).catch(() => false);
      }),
    );
  }

  /** Wait for all in-flight saves (used by tests). */
  async flush(): Promise<void> {
    await Promise.all([...this.rooms.values()].map((r) => r.saving));
  }
}
