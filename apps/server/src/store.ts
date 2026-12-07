import pg from 'pg';
import type { RoomSnapshot } from './room.js';

/** A finished game, kept for history and stats. */
export interface GameRecord {
  roomCode: string;
  finishedAt: number;
  winner: 0 | 1;
  scores: [number, number];
  hands: number;
  /** Seat order; bots are marked. */
  players: { name: string; bot: boolean }[];
}

/**
 * Where rooms live between restarts. Every save carries the room's version; a store must
 * never let an older version overwrite a newer one (two server instances can briefly overlap
 * during a redeploy).
 */
export interface RoomStore {
  readonly kind: 'memory' | 'postgres';
  init(): Promise<void>;
  /** Returns false if the store already holds a newer (or equal) version of this room. */
  save(snapshot: RoomSnapshot): Promise<boolean>;
  load(code: string): Promise<RoomSnapshot | null>;
  delete(code: string): Promise<void>;
  /** Delete rooms with no activity since `before` (epoch ms). Returns how many. */
  prune(before: number): Promise<number>;
  recordGame(game: GameRecord): Promise<void>;
  /** Throws if the store is unreachable. */
  ping(): Promise<void>;
  close(): Promise<void>;
}

/** Last time anyone did anything in a room. */
export function lastActivity(s: RoomSnapshot): number {
  return Math.max(s.updatedAt, ...s.members.map((m) => m.lastSeen));
}

export class MemoryStore implements RoomStore {
  readonly kind = 'memory';
  private readonly rooms = new Map<string, string>();
  readonly games: GameRecord[] = [];

  async init(): Promise<void> {}

  async save(snapshot: RoomSnapshot): Promise<boolean> {
    const existing = this.rooms.get(snapshot.code);
    if (existing && (JSON.parse(existing) as RoomSnapshot).version >= snapshot.version) {
      return false;
    }
    this.rooms.set(snapshot.code, JSON.stringify(snapshot));
    return true;
  }

  async load(code: string): Promise<RoomSnapshot | null> {
    const s = this.rooms.get(code);
    return s ? (JSON.parse(s) as RoomSnapshot) : null;
  }

  async delete(code: string): Promise<void> {
    this.rooms.delete(code);
  }

  async prune(before: number): Promise<number> {
    let n = 0;
    for (const [code, s] of this.rooms) {
      if (lastActivity(JSON.parse(s) as RoomSnapshot) < before) {
        this.rooms.delete(code);
        n++;
      }
    }
    return n;
  }

  async recordGame(game: GameRecord): Promise<void> {
    this.games.push(game);
  }

  async ping(): Promise<void> {}
  async close(): Promise<void> {}
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS rooms (
  code        text PRIMARY KEY,
  version     integer NOT NULL,
  snapshot    jsonb NOT NULL,
  last_active timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rooms_last_active ON rooms (last_active);

CREATE TABLE IF NOT EXISTS games (
  id          bigserial PRIMARY KEY,
  room_code   text NOT NULL,
  finished_at timestamptz NOT NULL,
  winner      smallint NOT NULL,
  score_a     integer NOT NULL,
  score_b     integer NOT NULL,
  hands       integer NOT NULL,
  players     jsonb NOT NULL
);
`;

export class PostgresStore implements RoomStore {
  readonly kind = 'postgres';
  private readonly pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    });
    // An idle client erroring (e.g. the database restarting) must not crash the server.
    this.pool.on('error', (e) => console.error('Postgres pool error', e.message));
  }

  /** Create tables, retrying for a while in case the database is still starting. */
  async init(attempts = 10, delayMs = 2000): Promise<void> {
    for (let i = 1; ; i++) {
      try {
        await this.pool.query(SCHEMA);
        return;
      } catch (e) {
        if (i >= attempts) throw e;
        console.warn(`Postgres not ready (attempt ${i}/${attempts}): ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }

  async save(s: RoomSnapshot): Promise<boolean> {
    const r = await this.pool.query(
      `INSERT INTO rooms (code, version, snapshot, last_active, updated_at)
       VALUES ($1, $2, $3, to_timestamp($4 / 1000.0), now())
       ON CONFLICT (code) DO UPDATE
         SET version = EXCLUDED.version, snapshot = EXCLUDED.snapshot,
             last_active = EXCLUDED.last_active, updated_at = now()
         WHERE rooms.version < EXCLUDED.version`,
      [s.code, s.version, JSON.stringify(s), lastActivity(s)],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async load(code: string): Promise<RoomSnapshot | null> {
    const r = await this.pool.query<{ snapshot: RoomSnapshot }>(
      'SELECT snapshot FROM rooms WHERE code = $1',
      [code],
    );
    return r.rows[0]?.snapshot ?? null;
  }

  async delete(code: string): Promise<void> {
    await this.pool.query('DELETE FROM rooms WHERE code = $1', [code]);
  }

  async prune(before: number): Promise<number> {
    const r = await this.pool.query(
      'DELETE FROM rooms WHERE last_active < to_timestamp($1 / 1000.0)',
      [before],
    );
    return r.rowCount ?? 0;
  }

  async recordGame(g: GameRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO games (room_code, finished_at, winner, score_a, score_b, hands, players)
       VALUES ($1, to_timestamp($2 / 1000.0), $3, $4, $5, $6, $7)`,
      [
        g.roomCode,
        g.finishedAt,
        g.winner,
        g.scores[0],
        g.scores[1],
        g.hands,
        JSON.stringify(g.players),
      ],
    );
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

/** Postgres when DATABASE_URL is set, otherwise in-memory. */
export function storeFromEnv(env: NodeJS.ProcessEnv = process.env): RoomStore {
  return env.DATABASE_URL ? new PostgresStore(env.DATABASE_URL) : new MemoryStore();
}
