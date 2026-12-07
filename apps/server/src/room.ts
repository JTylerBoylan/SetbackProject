import { randomBytes, randomUUID } from 'node:crypto';
import {
  type Action,
  type GameEvent,
  type GameState,
  type Seat,
  SEATS,
  applyAction,
  botAction,
  createGame,
  viewFor,
} from '@setback/engine';
import type { ClientAction, RoomView, SeatOccupant } from '@setback/protocol';

export const LOG_LIMIT = 60;
const BOT_NAMES = ['Robo Rita', 'Chip', 'Ace Bot', 'Deuce'];

export interface Member {
  /** Public id, safe to show other players. */
  id: string;
  /** Secret token kept in the browser; proves "I'm the same player" after a reconnect. */
  token: string;
  name: string;
  /** Connected socket ids (a player may have more than one tab open). */
  sockets: Set<string>;
  lastSeen: number;
}

export type Occupant = { kind: 'human'; memberId: string } | { kind: 'bot'; name: string };

/** Plain-JSON form of a room, for persistence. */
export interface RoomSnapshot {
  code: string;
  createdAt: number;
  updatedAt: number;
  version: number;
  members: { id: string; token: string; name: string; lastSeen: number }[];
  seats: (Occupant | null)[];
  game: GameState | null;
  log: GameEvent[];
}

export type Result<T = undefined> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const err = (error: string): Result<never> => ({ ok: false, error });

export class Room {
  readonly code: string;
  readonly createdAt: number;
  updatedAt: number;
  version = 0;
  members = new Map<string, Member>();
  seats: (Occupant | null)[] = [null, null, null, null];
  game: GameState | null = null;
  log: GameEvent[] = [];
  /** Pending bot move timer (owned by the RoomManager). */
  botTimer: ReturnType<typeof setTimeout> | null = null;
  /** In-flight save (owned by the RoomManager), and whether another is needed after it. */
  saving: Promise<void> | null = null;
  dirty = false;

  constructor(code: string, now: number) {
    this.code = code;
    this.createdAt = now;
    this.updatedAt = now;
  }

  /* ---------------- members ---------------- */

  /** Join (or re-join, if `token` matches an existing member). */
  join(name: string, token: string | undefined, now: number): Member {
    const existing = token ? this.memberByToken(token) : undefined;
    if (existing) {
      existing.name = name;
      existing.lastSeen = now;
      return existing;
    }
    const member: Member = {
      id: randomBytes(6).toString('hex'),
      token: token ?? randomUUID(),
      name,
      sockets: new Set(),
      lastSeen: now,
    };
    this.members.set(member.id, member);
    // Grab the first free seat while in the lobby.
    if (!this.game) {
      const free = SEATS.find((s) => this.seats[s] === null);
      if (free !== undefined) this.seats[free] = { kind: 'human', memberId: member.id };
    }
    return member;
  }

  memberByToken(token: string): Member | undefined {
    for (const m of this.members.values()) if (m.token === token) return m;
    return undefined;
  }

  connect(memberId: string, socketId: string, now: number): void {
    const m = this.members.get(memberId);
    if (!m) return;
    m.sockets.add(socketId);
    m.lastSeen = now;
  }

  disconnect(memberId: string, socketId: string, now: number): void {
    const m = this.members.get(memberId);
    if (!m) return;
    m.sockets.delete(socketId);
    m.lastSeen = now;
  }

  /** Leave the room. Mid-game, a seated player keeps their seat so they can come back. */
  leave(memberId: string): void {
    const seat = this.seatOf(memberId);
    if (this.game && seat !== null) {
      const m = this.members.get(memberId);
      m?.sockets.clear();
      return;
    }
    if (seat !== null) this.seats[seat] = null;
    this.members.delete(memberId);
  }

  seatOf(memberId: string): Seat | null {
    const s = SEATS.find((i) => {
      const o = this.seats[i];
      return o?.kind === 'human' && o.memberId === memberId;
    });
    return s ?? null;
  }

  isConnected(memberId: string): boolean {
    return (this.members.get(memberId)?.sockets.size ?? 0) > 0;
  }

  hasConnectedMembers(): boolean {
    for (const m of this.members.values()) if (m.sockets.size > 0) return true;
    return false;
  }

  /* ---------------- seats ---------------- */

  /** Is this seat up for grabs mid-game (a bot, or a human who has dropped off)? */
  private replaceable(seat: Seat): boolean {
    const o = this.seats[seat];
    if (!o) return true;
    return o.kind === 'bot' || !this.isConnected(o.memberId);
  }

  sit(memberId: string, seat: Seat): Result {
    if (!this.members.has(memberId)) return err('You are not in this room.');
    const current = this.seatOf(memberId);
    if (current === seat) return ok(undefined);
    if (!this.game) {
      if (this.seats[seat] !== null) return err('That seat is taken.');
      if (current !== null) this.seats[current] = null;
      this.seats[seat] = { kind: 'human', memberId };
      return ok(undefined);
    }
    // Mid-game: only take over a bot or an absent player.
    if (current !== null) return err(`You're already playing.`);
    if (!this.replaceable(seat)) return err('That player is still connected.');
    this.seats[seat] = { kind: 'human', memberId };
    return ok(undefined);
  }

  stand(memberId: string): Result {
    if (this.game) return err(`You can't leave your seat during a game.`);
    const seat = this.seatOf(memberId);
    if (seat !== null) this.seats[seat] = null;
    return ok(undefined);
  }

  addBot(seat: Seat): Result {
    if (!this.game && this.seats[seat] !== null) return err('That seat is taken.');
    if (this.game && !this.replaceable(seat)) return err('That player is still connected.');
    if (this.seats[seat]?.kind === 'bot') return ok(undefined);
    const used = new Set(this.seats.map((o) => (o?.kind === 'bot' ? o.name : null)));
    const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${seat + 1}`;
    this.seats[seat] = { kind: 'bot', name };
    return ok(undefined);
  }

  removeBot(seat: Seat): Result {
    if (this.game) return err('Bots can only be removed in the lobby.');
    if (this.seats[seat]?.kind !== 'bot') return err('There is no bot in that seat.');
    this.seats[seat] = null;
    return ok(undefined);
  }

  /* ---------------- game ---------------- */

  start(seed: number): Result<GameEvent[]> {
    if (this.game) return err('The game has already started.');
    if (this.seats.some((o) => o === null)) return err('All four seats must be filled.');
    if (!this.seats.some((o) => o?.kind === 'human')) return err('At least one person must play.');
    this.game = createGame({ seed });
    const events: GameEvent[] = [
      { type: 'handStarted', dealer: this.game.dealer, handNumber: this.game.handNumber },
    ];
    this.log = [];
    this.pushLog(events);
    return ok(events);
  }

  /** Apply a human player's action. */
  act(memberId: string, action: ClientAction): Result<GameEvent[]> {
    if (!this.game) return err('The game has not started.');
    const seat = this.seatOf(memberId);
    if (seat === null) return err(`You're not playing in this game.`);
    return this.apply({ ...action, seat } as Action);
  }

  /** If a bot is up, let it move. Returns null when no bot needs to act. */
  botStep(): Result<GameEvent[]> | null {
    const action = this.pendingBotAction();
    return action ? this.apply(action) : null;
  }

  pendingBotAction(): Action | null {
    const g = this.game;
    if (!g || g.turn === null) return null;
    if (this.seats[g.turn]?.kind !== 'bot') return null;
    return botAction(g, g.turn);
  }

  private apply(action: Action): Result<GameEvent[]> {
    const r = applyAction(this.game!, action);
    if (!r.ok) return err(r.error);
    this.game = r.state;
    this.pushLog(r.events);
    return ok(r.events);
  }

  private pushLog(events: GameEvent[]): void {
    this.log.push(...events);
    if (this.log.length > LOG_LIMIT) this.log.splice(0, this.log.length - LOG_LIMIT);
  }

  /* ---------------- views ---------------- */

  viewFor(memberId: string): RoomView {
    const me = this.members.get(memberId)!;
    const seat = this.seatOf(memberId);
    const seats: (SeatOccupant | null)[] = this.seats.map((o) => {
      if (!o) return null;
      if (o.kind === 'bot') return { kind: 'bot', name: o.name };
      const m = this.members.get(o.memberId);
      return {
        kind: 'human',
        memberId: o.memberId,
        name: m?.name ?? '?',
        connected: this.isConnected(o.memberId),
      };
    });
    const seated = new Set(this.seats.map((o) => (o?.kind === 'human' ? o.memberId : null)));
    const spectators = [...this.members.values()]
      .filter((m) => !seated.has(m.id))
      .map((m) => ({ memberId: m.id, name: m.name, connected: m.sockets.size > 0 }));
    return {
      code: this.code,
      status: this.game ? 'playing' : 'lobby',
      you: { memberId: me.id, name: me.name, seat },
      seats,
      spectators,
      game: this.game ? viewFor(this.game, seat) : null,
      log: this.log,
      version: this.version,
    };
  }

  /* ---------------- persistence ---------------- */

  snapshot(): RoomSnapshot {
    return {
      code: this.code,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      version: this.version,
      members: [...this.members.values()].map(({ id, token, name, lastSeen }) => ({
        id,
        token,
        name,
        lastSeen,
      })),
      seats: this.seats,
      game: this.game,
      log: this.log,
    };
  }

  static restore(s: RoomSnapshot): Room {
    const room = new Room(s.code, s.createdAt);
    room.updatedAt = s.updatedAt;
    room.version = s.version;
    for (const m of s.members) room.members.set(m.id, { ...m, sockets: new Set() });
    room.seats = s.seats;
    room.game = s.game;
    room.log = s.log;
    return room;
  }
}
