import { randomInt } from 'node:crypto';
import type { GameEvent } from '@setback/engine';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@setback/protocol';
import { type Member, Room } from './room.js';
import { type RoomStore, MemoryStore } from './store.js';

export interface RoomManagerOptions {
  /** Delay before a bot moves, so people can follow along. 0 in tests. */
  botDelayMs?: number;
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

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  private readonly botDelayMs: number;
  private readonly maxRooms: number;
  private readonly idleTtlMs: number;
  readonly store: RoomStore;
  readonly now: () => number;
  private readonly seed: () => number;
  private readonly onUpdate: (room: Room, events: GameEvent[]) => void;
  private readonly onDelete: (room: Room) => void;

  constructor(opts: RoomManagerOptions = {}) {
    this.botDelayMs = opts.botDelayMs ?? 900;
    this.maxRooms = opts.maxRooms ?? 500;
    this.idleTtlMs = opts.idleTtlMs ?? 6 * 60 * 60 * 1000;
    this.store = opts.store ?? new MemoryStore();
    this.now = opts.now ?? Date.now;
    this.seed = opts.seed ?? (() => randomInt(2 ** 31));
    this.onUpdate = opts.onUpdate ?? (() => {});
    this.onDelete = opts.onDelete ?? (() => {});
  }

  /** Load saved rooms (after a restart / redeploy). */
  async restore(): Promise<number> {
    const snapshots = await this.store.loadAll();
    for (const s of snapshots) {
      const room = Room.restore(s);
      this.rooms.set(room.code, room);
      this.scheduleBot(room);
    }
    return snapshots.length;
  }

  create(name: string, token?: string): { room: Room; member: Member } | { error: string } {
    if (this.rooms.size >= this.maxRooms) return { error: 'The server is full. Try again later.' };
    let code: string;
    do {
      code = Array.from(
        { length: ROOM_CODE_LENGTH },
        () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)],
      ).join('');
    } while (this.rooms.has(code));
    const room = new Room(code, this.now());
    this.rooms.set(code, room);
    const member = room.join(name, token, this.now());
    return { room, member };
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** Record a change: bump the version, save, notify clients and wake any bot. */
  changed(room: Room, events: GameEvent[] = []): void {
    room.version += 1;
    room.updatedAt = this.now();
    void this.store.save(room.snapshot()).catch((e: unknown) => {
      console.error(`Failed to save room ${room.code}`, e);
    });
    this.onUpdate(room, events);
    this.scheduleBot(room);
  }

  private scheduleBot(room: Room): void {
    if (room.botTimer || !room.pendingBotAction()) return;
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (this.rooms.get(room.code) !== room) return;
      const r = room.botStep();
      if (!r) return;
      if (!r.ok) {
        // Should never happen: bots only choose legal moves.
        console.error(`Bot made an illegal move in ${room.code}: ${r.error}`);
        return;
      }
      this.changed(room, r.value);
    }, this.botDelayMs);
  }

  /** Delete rooms nobody has been connected to for a while. */
  sweep(): string[] {
    const now = this.now();
    const removed: string[] = [];
    for (const room of this.rooms.values()) {
      if (room.hasConnectedMembers()) continue;
      const lastSeen = Math.max(
        room.updatedAt,
        ...[...room.members.values()].map((m) => m.lastSeen),
      );
      if (now - lastSeen > this.idleTtlMs) {
        this.delete(room);
        removed.push(room.code);
      }
    }
    return removed;
  }

  delete(room: Room): void {
    if (room.botTimer) clearTimeout(room.botTimer);
    this.rooms.delete(room.code);
    void this.store.delete(room.code);
    this.onDelete(room);
  }

  newSeed(): number {
    return this.seed();
  }

  /** Stop timers and flush state (graceful shutdown). */
  async close(): Promise<void> {
    for (const room of this.rooms.values()) {
      if (room.botTimer) clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    await Promise.all([...this.rooms.values()].map((r) => this.store.save(r.snapshot())));
  }
}
