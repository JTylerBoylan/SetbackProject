import pg from 'pg';
import { type Bid, type PlayerCount, type Seat, type Team, teamOf } from '@setback/engine';
import type { PlayerStats } from '@setback/protocol';
import type { RoomSnapshot } from './room.js';

/** A finished game, kept for history and stats. */
export interface GameRecord {
  roomCode: string;
  /** 4 (two teams) or 3 (everyone for themselves); stats are kept separately for each. */
  playerCount: PlayerCount;
  finishedAt: number;
  /** The winning team (with 3 players, the winning seat); null for a draw. */
  winner: Team | null;
  /** Indexed by team. */
  scores: number[];
  hands: number;
  /** Seat order; bots are marked. */
  players: { name: string; bot: boolean }[];
}

/** One hand's bid, recorded when the bidder is a person (bots aren't tracked). */
export interface HandRecord {
  roomCode: string;
  playerCount: PlayerCount;
  playedAt: number;
  handNumber: number;
  bidder: string;
  bid: Bid;
  made: boolean;
}

/** People are tracked by name: case and surrounding spaces don't matter. */
export function statsKey(name: string): string {
  return name.trim().toLowerCase();
}

/** Combine game and hand records into per-name stats (the reference for every store). */
export function aggregateStats(
  allGames: GameRecord[],
  allHands: HandRecord[],
  playerCount: PlayerCount,
): PlayerStats[] {
  const games = allGames.filter((g) => g.playerCount === playerCount);
  const hands = allHands.filter((h) => h.playerCount === playerCount);
  const byKey = new Map<string, PlayerStats & { nameAt: number }>();
  const entry = (name: string, at: number) => {
    const key = statsKey(name);
    let s = byKey.get(key);
    if (!s) {
      s = {
        name,
        nameAt: at,
        games: 0,
        wins: 0,
        bids: 0,
        bidsMade: 0,
        outs: 0,
        outsMade: 0,
        lastPlayed: at,
      };
      byKey.set(key, s);
    }
    // Show the most recent spelling of the name.
    if (at >= s.nameAt) {
      s.name = name;
      s.nameAt = at;
    }
    s.lastPlayed = Math.max(s.lastPlayed, at);
    return s;
  };
  for (const g of games) {
    g.players.forEach((p, seat) => {
      if (p.bot || !statsKey(p.name) || p.name === '?') return;
      const s = entry(p.name, g.finishedAt);
      s.games++;
      if (g.winner !== null && teamOf(seat as Seat, playerCount) === g.winner) s.wins++;
    });
  }
  for (const h of hands) {
    if (!statsKey(h.bidder)) continue;
    const s = entry(h.bidder, h.playedAt);
    s.bids++;
    if (h.made) s.bidsMade++;
    if (h.bid === 'out') {
      s.outs++;
      if (h.made) s.outsMade++;
    }
  }
  return (
    [...byKey.values()]
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      .map(({ nameAt, ...s }) => s)
      .sort(compareStats)
      .slice(0, STATS_LIMIT)
  );
}

const STATS_LIMIT = 100;

function compareStats(a: PlayerStats, b: PlayerStats): number {
  return (
    b.wins - a.wins || b.games - a.games || b.bidsMade - a.bidsMade || a.name.localeCompare(b.name)
  );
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
  recordHand(hand: HandRecord): Promise<void>;
  /** Per-name stats for people (not bots) in 3- or 4-player games, most wins first. */
  stats(playerCount: PlayerCount): Promise<PlayerStats[]>;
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
  readonly hands: HandRecord[] = [];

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

  async recordHand(hand: HandRecord): Promise<void> {
    this.hands.push(hand);
  }

  async stats(playerCount: PlayerCount): Promise<PlayerStats[]> {
    return aggregateStats(this.games, this.hands, playerCount);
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

CREATE TABLE IF NOT EXISTS hands (
  id          bigserial PRIMARY KEY,
  room_code   text NOT NULL,
  played_at   timestamptz NOT NULL,
  hand_number integer NOT NULL,
  bidder      text NOT NULL,
  bid         text NOT NULL,
  made        boolean NOT NULL
);

-- 3-player games (added later; existing rows are 4-player games).
ALTER TABLE games ADD COLUMN IF NOT EXISTS player_count smallint NOT NULL DEFAULT 4;
ALTER TABLE games ADD COLUMN IF NOT EXISTS score_c integer;
ALTER TABLE games ALTER COLUMN winner DROP NOT NULL;
ALTER TABLE hands ADD COLUMN IF NOT EXISTS player_count smallint NOT NULL DEFAULT 4;
`;

/** Same rules as aggregateStats(), done in the database. */
const STATS_SQL = `
WITH seats AS (
  SELECT p.value->>'name' AS name, g.finished_at AS at,
         coalesce(
           (CASE WHEN g.player_count = 3 THEN p.idx - 1 ELSE (p.idx - 1) % 2 END) = g.winner,
           false
         ) AS won
  FROM games g, jsonb_array_elements(g.players) WITH ORDINALITY AS p(value, idx)
  WHERE NOT (p.value->>'bot')::boolean AND p.value->>'name' <> '?' AND g.player_count = $1
),
events AS (
  SELECT lower(btrim(name)) AS key, name, at, 1 AS games, won::int AS wins,
         0 AS bids, 0 AS bids_made, 0 AS outs, 0 AS outs_made
  FROM seats
  UNION ALL
  SELECT lower(btrim(bidder)), bidder, played_at, 0, 0,
         1, made::int, (bid = 'out')::int, (bid = 'out' AND made)::int
  FROM hands
  WHERE player_count = $1
)
SELECT (array_agg(name ORDER BY at DESC))[1] AS name,
       sum(games)::int AS games, sum(wins)::int AS wins,
       sum(bids)::int AS bids, sum(bids_made)::int AS "bidsMade",
       sum(outs)::int AS outs, sum(outs_made)::int AS "outsMade",
       (extract(epoch FROM max(at)) * 1000)::float8 AS "lastPlayed"
FROM events
WHERE key <> ''
GROUP BY key
ORDER BY wins DESC, games DESC, "bidsMade" DESC, name
LIMIT ${STATS_LIMIT}`;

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
      `INSERT INTO games
         (room_code, player_count, finished_at, winner, score_a, score_b, score_c, hands, players)
       VALUES ($1, $2, to_timestamp($3 / 1000.0), $4, $5, $6, $7, $8, $9)`,
      [
        g.roomCode,
        g.playerCount,
        g.finishedAt,
        g.winner,
        g.scores[0],
        g.scores[1],
        g.scores[2] ?? null,
        g.hands,
        JSON.stringify(g.players),
      ],
    );
  }

  async recordHand(h: HandRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO hands (room_code, player_count, played_at, hand_number, bidder, bid, made)
       VALUES ($1, $2, to_timestamp($3 / 1000.0), $4, $5, $6, $7)`,
      [h.roomCode, h.playerCount, h.playedAt, h.handNumber, h.bidder, String(h.bid), h.made],
    );
  }

  async stats(playerCount: PlayerCount): Promise<PlayerStats[]> {
    const r = await this.pool.query<PlayerStats>(STATS_SQL, [playerCount]);
    return r.rows;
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
