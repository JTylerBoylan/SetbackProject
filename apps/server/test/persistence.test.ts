import pg from 'pg';
import { botAction } from '@setback/engine';
import type { ClientAction } from '@setback/protocol';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io as connect } from 'socket.io-client';
import { type App, buildApp } from '../src/app.js';
import { Room, type RoomSnapshot } from '../src/room.js';
import { RoomManager } from '../src/rooms.js';
import { type RoomStore, MemoryStore, PostgresStore } from '../src/store.js';

const DB = process.env.TEST_DATABASE_URL;

function snapshot(code: string, version: number, lastSeen = 1_000): RoomSnapshot {
  const room = new Room(code, 1_000);
  room.version = version;
  room.updatedAt = lastSeen;
  return room.snapshot();
}

/** Contract every store must satisfy. */
function storeContract(name: string, make: () => RoomStore | Promise<RoomStore>, skip = false) {
  describe.skipIf(skip)(`${name} store`, () => {
    let store: RoomStore;
    beforeEach(async () => {
      store = await make();
    });
    afterEach(async () => {
      await store.close();
    });

    it('saves and loads snapshots', async () => {
      expect(await store.load('AAAA')).toBeNull();
      expect(await store.save(snapshot('AAAA', 1))).toBe(true);
      expect((await store.load('AAAA'))!.version).toBe(1);
    });

    it('never lets an older or equal version overwrite a newer one', async () => {
      expect(await store.save(snapshot('BBBB', 5))).toBe(true);
      expect(await store.save(snapshot('BBBB', 4))).toBe(false);
      expect(await store.save(snapshot('BBBB', 5))).toBe(false);
      expect((await store.load('BBBB'))!.version).toBe(5);
      expect(await store.save(snapshot('BBBB', 6))).toBe(true);
      expect((await store.load('BBBB'))!.version).toBe(6);
    });

    it('deletes and prunes idle rooms', async () => {
      await store.save(snapshot('CCCC', 1, 1_000));
      await store.save(snapshot('DDDD', 1, 50_000));
      await store.save(snapshot('EEEE', 1, 1_000));
      await store.delete('EEEE');
      expect(await store.load('EEEE')).toBeNull();
      expect(await store.prune(10_000)).toBe(1);
      expect(await store.load('CCCC')).toBeNull();
      expect(await store.load('DDDD')).not.toBeNull();
    });

    it('records finished games', async () => {
      await store.recordGame({
        roomCode: 'FFFF',
        playerCount: 4,
        finishedAt: 2_000,
        winner: 1,
        scores: [12, 23],
        hands: 9,
        players: [
          { name: 'Mom', bot: false },
          { name: 'Chip', bot: true },
          { name: 'Dad', bot: false },
          { name: 'Deuce', bot: true },
        ],
      });
      await expect(store.ping()).resolves.toBeUndefined();
    });

    it('adds up stats per name, ignoring bots, case and spaces', async () => {
      const players = (a: string, b: string, c: string, d: string) =>
        [a, b, c, d].map((n) => ({ name: n, bot: n.startsWith('Bot') }));
      // Mom & Dad (seats 0 and 2) beat Gran; then Gran & Dad (1 and 3) beat mom.
      await store.recordGame({
        roomCode: 'AAAA',
        playerCount: 4,
        finishedAt: 10_000,
        winner: 0,
        scores: [21, 9],
        hands: 7,
        players: players('Mom', 'Gran', 'Dad', 'Bot Chip'),
      });
      await store.recordGame({
        roomCode: 'BBBB',
        playerCount: 4,
        finishedAt: 20_000,
        winner: 1,
        scores: [15, 22],
        hands: 9,
        players: players(' mom ', 'Gran', 'Bot Ace', 'Dad'),
      });
      const hand = (
        bidder: string,
        bid: 1 | 2 | 3 | 4 | 5 | 6 | 'out',
        made: boolean,
        at = 5_000,
      ) =>
        store.recordHand({
          roomCode: 'AAAA',
          playerCount: 4,
          playedAt: at,
          handNumber: 1,
          bidder,
          bid,
          made,
        });
      await hand('Mom', 3, true);
      await hand('MOM', 4, false);
      await hand('Mom', 'out', true);
      await hand('Gran', 'out', false);
      await hand('Gran', 2, true);
      // Someone who has bid but never finished a game still shows up.
      await hand('Kid', 2, true, 30_000);

      const stats = await store.stats(4);
      const by = Object.fromEntries(stats.map((s) => [s.name.trim().toLowerCase(), s]));
      expect(Object.keys(by).sort()).toEqual(['dad', 'gran', 'kid', 'mom']);
      expect(by.mom).toMatchObject({
        games: 2,
        wins: 1,
        bids: 3,
        bidsMade: 2,
        outs: 1,
        outsMade: 1,
      });
      expect(by.mom!.name).toBe(' mom '); // the most recent spelling
      expect(by.dad).toMatchObject({ games: 2, wins: 2, bids: 0 });
      expect(by.gran).toMatchObject({
        games: 2,
        wins: 1,
        bids: 2,
        bidsMade: 1,
        outs: 1,
        outsMade: 0,
      });
      expect(by.kid).toMatchObject({ games: 0, wins: 0, bids: 1, bidsMade: 1, lastPlayed: 30_000 });
      expect(by.dad!.lastPlayed).toBe(20_000);
      // Most wins first; ties broken by games played, then bids made.
      expect(stats.map((s) => s.name.trim().toLowerCase())).toEqual(['dad', 'mom', 'gran', 'kid']);
    });

    it('keeps 3-player stats separate and counts draws as played, not won', async () => {
      const three = (a: string, b: string, c: string) =>
        [a, b, c].map((n) => ({ name: n, bot: n.startsWith('Bot') }));
      await store.recordGame({
        roomCode: 'CCCC',
        playerCount: 3,
        finishedAt: 10_000,
        winner: 2, // seat 2 wins on its own
        scores: [12, 5, 21],
        hands: 8,
        players: three('Mom', 'Dad', 'Gran'),
      });
      await store.recordGame({
        roomCode: 'DDDD',
        playerCount: 3,
        finishedAt: 20_000,
        winner: null, // a draw
        scores: [23, 23, 4],
        hands: 9,
        players: three('Mom', 'Bot Chip', 'Gran'),
      });
      await store.recordGame({
        roomCode: 'EEEE',
        playerCount: 4,
        finishedAt: 30_000,
        winner: 0,
        scores: [21, 3],
        hands: 6,
        players: [
          { name: 'Mom', bot: false },
          { name: 'Dad', bot: false },
          { name: 'Gran', bot: false },
          { name: 'Bot Ace', bot: true },
        ],
      });
      await store.recordHand({
        roomCode: 'CCCC',
        playerCount: 3,
        playedAt: 9_000,
        handNumber: 1,
        bidder: 'Dad',
        bid: 3,
        made: true,
      });

      const by = async (n: 3 | 4) =>
        Object.fromEntries((await store.stats(n)).map((s) => [s.name, s]));
      const s3 = await by(3);
      expect(Object.keys(s3).sort()).toEqual(['Dad', 'Gran', 'Mom']);
      expect(s3.Gran).toMatchObject({ games: 2, wins: 1 });
      expect(s3.Mom).toMatchObject({ games: 2, wins: 0 });
      expect(s3.Dad).toMatchObject({ games: 1, wins: 0, bids: 1, bidsMade: 1 });
      const s4 = await by(4);
      // Mom and Gran (seats 0 and 2) won the 4-player game; the 3-player games don't count here.
      expect(s4.Mom).toMatchObject({ games: 1, wins: 1 });
      expect(s4.Gran).toMatchObject({ games: 1, wins: 1 });
      expect(s4.Dad).toMatchObject({ games: 1, wins: 0, bids: 0 });
    });
  });
}

async function freshPostgres(): Promise<PostgresStore> {
  const admin = new pg.Client({ connectionString: DB });
  await admin.connect();
  await admin.query('DROP TABLE IF EXISTS rooms, games, hands');
  await admin.end();
  const store = new PostgresStore(DB!);
  await store.init();
  return store;
}

storeContract('memory', () => new MemoryStore());
storeContract('postgres', freshPostgres, !DB);

describe.skipIf(!DB)('upgrading an existing database', () => {
  it('keeps games recorded before 3-player games existed, as 4-player games', async () => {
    const admin = new pg.Client({ connectionString: DB });
    await admin.connect();
    await admin.query('DROP TABLE IF EXISTS rooms, games, hands');
    // The games table as it was first created.
    await admin.query(`CREATE TABLE games (
      id bigserial PRIMARY KEY, room_code text NOT NULL, finished_at timestamptz NOT NULL,
      winner smallint NOT NULL, score_a integer NOT NULL, score_b integer NOT NULL,
      hands integer NOT NULL, players jsonb NOT NULL)`);
    await admin.query(
      `INSERT INTO games (room_code, finished_at, winner, score_a, score_b, hands, players)
       VALUES ('OLDD', now(), 1, 10, 21, 8, $1)`,
      [
        JSON.stringify([
          { name: 'Mom', bot: false },
          { name: 'Dad', bot: false },
        ]),
      ],
    );
    await admin.end();
    const store = new PostgresStore(DB!);
    await store.init();
    await store.init(); // running the migration twice is harmless
    expect(await store.stats(4)).toMatchObject([
      { name: 'Dad', games: 1, wins: 1 },
      { name: 'Mom', games: 1, wins: 0 },
    ]);
    expect(await store.stats(3)).toEqual([]);
    await store.close();
  });
});

describe('saving from the room manager', () => {
  /** A store whose saves take a while and finish in a random order. */
  class SlowStore extends MemoryStore {
    saved: number[] = [];
    override async save(s: RoomSnapshot): Promise<boolean> {
      await new Promise((r) => setTimeout(r, Math.random() * 10));
      const ok = await super.save(s);
      if (ok) this.saved.push(s.version);
      return ok;
    }
  }

  it('never overlaps saves for one room and always ends with the latest version', async () => {
    const store = new SlowStore();
    const rooms = new RoomManager({ store, botDelayMs: 60_000 });
    const created = await rooms.create('A');
    if ('error' in created) throw new Error(created.error);
    const { room } = created;
    for (let i = 0; i < 25; i++) rooms.changed(room);
    while (room.saving) await room.saving;
    expect(store.saved.at(-1)).toBe(room.version);
    // Saves were applied in order (coalesced, so fewer than 25).
    expect([...store.saved].sort((a, b) => a - b)).toEqual(store.saved);
    expect(store.saved.length).toBeLessThan(25);
    expect((await store.load(room.code))!.version).toBe(25);
  });

  it('records a finished 3-player game with the player count', async () => {
    const store = new MemoryStore();
    const rooms = new RoomManager({ store, botDelayMs: 60_000 });
    const created = await rooms.create('Trio');
    if ('error' in created) throw new Error(created.error);
    const { room, member } = created;
    expect(room.setPlayers(3).ok).toBe(true);
    for (const s of [1, 2] as const) room.addBot(s);
    expect(room.start(5).ok).toBe(true);
    for (let i = 0; i < 5000 && room.game!.phase !== 'gameOver'; i++) {
      const g = room.game!;
      let r;
      if (g.phase === 'handOver') r = room.act(member.id, { type: 'nextHand' });
      else if (room.pendingBotAction()) r = room.botStep()!;
      else {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { seat, ...action } = botAction(g, 0)!;
        r = room.act(member.id, action as ClientAction);
      }
      if (!r.ok) throw new Error(r.error);
      rooms.changed(room, r.value);
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(store.games).toHaveLength(1);
    const game = store.games[0]!;
    expect(game.playerCount).toBe(3);
    expect(game.players).toHaveLength(3);
    expect(game.scores).toHaveLength(3);
    expect(game.winner).toBe(room.game!.winner === 'draw' ? null : room.game!.winner);
    expect(store.hands.every((h) => h.playerCount === 3)).toBe(true);
    expect(await store.stats(4)).toEqual([]);
    expect((await store.stats(3))[0]).toMatchObject({ name: 'Trio', games: 1 });
    await rooms.close();
  });

  it('records a finished game', async () => {
    const store = new MemoryStore();
    const rooms = new RoomManager({ store, botDelayMs: 60_000 });
    const created = await rooms.create('Solo');
    if ('error' in created) throw new Error(created.error);
    const { room, member } = created;
    for (const s of [1, 2, 3] as const) room.addBot(s);
    room.start(77);
    // Drive the whole game synchronously; the human seat plays the bot's choice.
    for (let i = 0; i < 5000 && room.game!.phase !== 'gameOver'; i++) {
      const g = room.game!;
      let r;
      if (g.phase === 'handOver') r = room.act(member.id, { type: 'nextHand' });
      else if (room.pendingBotAction()) r = room.botStep()!;
      else {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { seat, ...action } = botAction(g, 0)!;
        r = room.act(member.id, action as ClientAction);
      }
      if (!r.ok) throw new Error(r.error);
      rooms.changed(room, r.value);
    }
    expect(room.game!.phase).toBe('gameOver');
    await new Promise((r) => setTimeout(r, 10));
    expect(store.games).toHaveLength(1);
    expect(store.games[0]!.winner).toBe(room.game!.winner);
    expect(store.games[0]!.scores).toEqual(room.game!.scores);
    expect(store.games[0]!.players.map((p) => p.bot)).toEqual([false, true, true, true]);
    expect(store.games[0]!.players[0]!.name).toBe('Solo');
    // Every hand Solo won the bid on was recorded; the bots' bids weren't.
    expect(store.hands.every((h) => h.bidder === 'Solo')).toBe(true);
    expect(store.hands.length).toBeGreaterThan(0);
    const stats = await store.stats(4);
    expect(stats).toHaveLength(1);
    expect(stats[0]).toMatchObject({
      name: 'Solo',
      games: 1,
      wins: room.game!.winner === 0 ? 1 : 0,
      bids: store.hands.length,
    });
    await rooms.close();
  });

  it('a server that lost a race reloads the newer state instead of overwriting it', async () => {
    const store = new MemoryStore();
    const a = new RoomManager({ store, botDelayMs: 60_000 });
    const b = new RoomManager({ store, botDelayMs: 60_000 });
    const created = await a.create('Host');
    if ('error' in created) throw new Error(created.error);
    a.changed(created.room);
    await a.flush();

    // Both servers hold the room (as during an overlapping deploy).
    const roomB = (await b.load(created.room.code))!;
    created.room.addBot(1);
    a.changed(created.room);
    await a.flush();
    // B makes a conflicting change from its stale copy…
    roomB.addBot(2);
    b.changed(roomB);
    await b.flush();
    await new Promise((r) => setTimeout(r, 10));
    // …which is rejected, and B adopts A's version.
    const nowB = b.get(created.room.code)!;
    expect(nowB).not.toBe(roomB);
    expect(nowB.seats[1]).toMatchObject({ kind: 'bot' });
    expect(nowB.seats[2]).toBeNull();
    expect((await store.load(created.room.code))!.seats[2]).toBeNull();
  });

  it('close() saves changes whose save failed earlier', async () => {
    let fail = true;
    class FlakyStore extends MemoryStore {
      override async save(s: RoomSnapshot): Promise<boolean> {
        if (fail) throw new Error('db down');
        return super.save(s);
      }
    }
    const store = new FlakyStore();
    const rooms = new RoomManager({ store });
    const created = await rooms.create('A');
    if ('error' in created) throw new Error(created.error);
    const origError = console.error;
    console.error = () => {};
    rooms.changed(created.room);
    await rooms.flush();
    console.error = origError;
    expect(await store.load(created.room.code)).toBeNull();
    fail = false;
    await rooms.close();
    expect((await store.load(created.room.code))!.version).toBe(1);
  });
});

describe.skipIf(!DB)('full restart with Postgres', () => {
  let app: App | null = null;
  let store: PostgresStore;

  beforeAll(async () => {
    store = await freshPostgres();
  });
  afterAll(async () => {
    await store.close();
  });

  async function start(botDelayMs: number) {
    app = await buildApp({
      store,
      botDelayMs,
      rateLimit: { capacity: 1e6, perSecond: 1e6 },
    });
    await app.fastify.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.fastify.server.address();
    return `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  }

  it('a game in progress survives a server restart', async () => {
    const url = await start(0);
    const health = await app!.fastify.inject({ method: 'GET', url: '/healthz' });
    expect(health.json()).toMatchObject({ ok: true, store: 'postgres' });

    const socket = connect(url, { transports: ['websocket'], forceNew: true });
    const call = (e: string, ...args: unknown[]) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (socket as any).timeout(5000).emitWithAck(e, ...args);
    const created = await call('room:create', { name: 'Mom' });
    const { code, token } = created.data;
    for (const seat of [1, 2, 3]) await call('room:addBot', { seat });
    await call('room:start');
    // Let the bots get some way into the hand.
    await new Promise((r) => setTimeout(r, 100));

    // Graceful shutdown (what Railway's SIGTERM triggers).
    await app!.fastify.close();
    socket.close();
    const before = app!.rooms.get(code)!;
    const saved = await store.load(code);
    expect(saved!.version).toBe(before.version);

    // A brand-new server picks the game up exactly where it was.
    const url2 = await start(60_000);
    const s2 = connect(url2, { transports: ['websocket'], forceNew: true });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await (s2 as any)
      .timeout(5000)
      .emitWithAck('room:join', { code, name: 'Mom', token });
    expect(r.ok).toBe(true);
    expect(r.data.room.you.seat).toBe(0);
    expect(app!.rooms.get(code)!.game).toEqual(before.game);
    s2.close();
    await app!.fastify.close();
  });
});

describe('health check', () => {
  it('reports 503 when the database is unreachable', async () => {
    class DownStore extends MemoryStore {
      override async ping(): Promise<void> {
        throw new Error('connection refused');
      }
    }
    const app = await buildApp({ store: new DownStore() });
    const res = await app.fastify.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ ok: false });
    await app.fastify.close();
  });
});

describe('bot pacing', () => {
  it('pauses longer before leading right after a trick', async () => {
    const rooms = new RoomManager({ botDelayMs: 10, trickPauseMs: 200 });
    const created = await rooms.create('A');
    if ('error' in created) throw new Error(created.error);
    const { room } = created;
    for (const s of [1, 2, 3] as const) room.addBot(s);
    room.start(5);
    // Bots play everything; the human seat is swapped for a bot so the hand runs on its own.
    room.seats[0] = { kind: 'bot', name: 'Stand-in' };
    const times: { t: number; afterTrick: boolean }[] = [];
    let last = Date.now();
    let prevTricks = 0;
    const done = new Promise<void>((resolve) => {
      const orig = rooms.changed.bind(rooms);
      rooms.changed = (r, events = []) => {
        const now = Date.now();
        const g = r.game!;
        if (events.some((e) => e.type === 'played')) {
          times.push({ t: now - last, afterTrick: g.tricks.length > prevTricks || false });
        }
        if (events.some((e) => e.type === 'trickWon')) prevTricks = g.tricks.length;
        last = now;
        orig(r, events);
        if (g.tricks.length >= 3) resolve();
      };
    });
    rooms.changed(room);
    await done;
    await rooms.close();
    // Leads that follow a completed trick waited for the pause; ordinary plays did not.
    const plays = times.map((x) => x.t);
    expect(Math.max(...plays)).toBeGreaterThanOrEqual(190);
    expect(Math.min(...plays)).toBeLessThan(100);
  });
});
