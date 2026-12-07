import { afterEach, describe, expect, it } from 'vitest';
import { type Socket, io as connect } from 'socket.io-client';
import { type Suit, SUITS, isTrump, requiredDiscards } from '@setback/engine';
import type {
  ClientAction,
  ClientToServerEvents,
  JoinedReply,
  RoomView,
  ServerToClientEvents,
} from '@setback/protocol';
import { type App, type AppOptions, buildApp } from '../src/app.js';
import { MemoryStore } from '../src/store.js';

type Reply<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

let app: App | null = null;
const clients: TestClient[] = [];

async function startServer(opts: AppOptions = {}): Promise<string> {
  app = await buildApp({ botDelayMs: 0, rateLimit: { capacity: 1e6, perSecond: 1e6 }, ...opts });
  await app.fastify.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.fastify.server.address();
  return `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
}

afterEach(async () => {
  for (const c of clients.splice(0)) c.socket.close();
  await app?.fastify.close();
  app = null;
});

/** A scripted player: keeps the latest room view and can auto-play legal moves. */
class TestClient {
  socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  view: RoomView | null = null;
  token: string | null = null;
  private autoplay = false;
  private busy = false;

  constructor(url: string) {
    this.socket = connect(url, { transports: ['websocket'], forceNew: true });
    this.socket.on('room:state', (v) => {
      this.view = v;
      void this.maybeMove();
    });
    clients.push(this);
  }

  async call<T = unknown>(event: string, ...args: unknown[]): Promise<Reply<T>> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (this.socket as any).timeout(5000).emitWithAck(event, ...args);
  }

  async create(name: string): Promise<JoinedReply> {
    const r = await this.call<JoinedReply>('room:create', { name });
    if (!r.ok) throw new Error(r.error);
    this.token = r.data.token;
    return r.data;
  }

  async join(code: string, name: string, token?: string): Promise<JoinedReply> {
    const r = await this.call<JoinedReply>('room:join', { code, name, token });
    if (!r.ok) throw new Error(r.error);
    this.token = r.data.token;
    return r.data;
  }

  act(action: ClientAction) {
    return this.call('game:action', action);
  }

  waitFor(pred: (v: RoomView) => boolean, timeoutMs = 10_000): Promise<RoomView> {
    return new Promise((resolve, reject) => {
      if (this.view && pred(this.view)) return resolve(this.view);
      const timer = setTimeout(() => {
        this.socket.off('room:state', check);
        reject(new Error(`Timed out; last phase ${this.view?.game?.phase}`));
      }, timeoutMs);
      const check = (v: RoomView) => {
        if (!pred(v)) return;
        clearTimeout(timer);
        this.socket.off('room:state', check);
        resolve(v);
      };
      this.socket.on('room:state', check);
    });
  }

  startAutoplay() {
    this.autoplay = true;
    void this.maybeMove();
  }

  private chooseMove(v: RoomView): ClientAction | null {
    const g = v.game;
    const legal = g?.legal;
    if (!g || !legal) return null;
    if (legal.deal) return { type: 'deal' };
    if (legal.bids.length) {
      return { type: 'bid', bid: legal.bids.includes('pass') ? 'pass' : legal.bids[0]! };
    }
    if (legal.chooseTrump) {
      const count = (s: Suit) => g.hand.filter((c) => isTrump(c, s)).length;
      const suit = [...SUITS].sort((a, b) => count(b) - count(a))[0]!;
      const discards = g.hand
        .filter((c) => isTrump(c, suit))
        .slice(0, requiredDiscards(g.hand, suit));
      return { type: 'chooseTrump', suit, discards };
    }
    if (legal.refill) return { type: 'refill' };
    if (legal.cards.length) return { type: 'play', card: legal.cards[0]! };
    if (legal.nextHand && v.you.seat === 0) return { type: 'nextHand' };
    return null;
  }

  private async maybeMove() {
    if (!this.autoplay || this.busy || !this.view) return;
    const move = this.chooseMove(this.view);
    if (!move) return;
    this.busy = true;
    const version = this.view.version;
    const r = await this.act(move);
    this.busy = false;
    if (!r.ok) throw new Error(`Move ${JSON.stringify(move)} rejected: ${r.error}`);
    // If a newer state arrived while we were waiting, act on it.
    if (this.view.version !== version) void this.maybeMove();
  }
}

describe('rooms over sockets', () => {
  it('four people play a whole game', async () => {
    const url = await startServer();
    const host = new TestClient(url);
    const { code } = await host.create('Mom');
    const others = await Promise.all(
      ['Dad', 'Kathy', 'Tyler'].map(async (n) => {
        const c = new TestClient(url);
        await c.join(code, n);
        return c;
      }),
    );
    const players = [host, ...others];
    await host.waitFor((v) => v.seats.every((s) => s !== null));
    expect((await host.call('room:start')).ok).toBe(true);
    players.forEach((p) => p.startAutoplay());
    const final = await host.waitFor((v) => v.game?.phase === 'gameOver', 30_000);
    expect(final.game!.winner).not.toBeNull();
    expect(Math.max(...final.game!.scores)).toBeGreaterThanOrEqual(21);
    // Every player sees the same scores.
    for (const p of players) {
      const v = await p.waitFor((x) => x.game?.phase === 'gameOver');
      expect(v.game!.scores).toEqual(final.game!.scores);
    }
  }, 40_000);

  it('one person plays against three bots', async () => {
    const url = await startServer();
    const me = new TestClient(url);
    await me.create('Solo');
    for (const seat of [1, 2, 3]) expect((await me.call('room:addBot', { seat })).ok).toBe(true);
    await me.waitFor((v) => v.seats.every((s) => s !== null));
    expect((await me.call('room:start')).ok).toBe(true);
    me.startAutoplay();
    const final = await me.waitFor((v) => v.game?.phase === 'gameOver', 30_000);
    expect(final.game!.winner).not.toBeNull();
    expect(final.seats.filter((s) => s?.kind === 'bot')).toHaveLength(3);
  }, 40_000);

  it('never sends a player anyone else’s cards', async () => {
    const url = await startServer();
    const a = new TestClient(url);
    const { code } = await a.create('A');
    const b = new TestClient(url);
    await b.join(code, 'B');
    for (const seat of [2, 3]) await a.call('room:addBot', { seat });
    await a.call('room:start');
    const room = app!.rooms.get(code)!;
    const dealer = room.game!.dealer;
    if (room.seats[dealer]?.kind === 'human') {
      const dealerClient = dealer === 0 ? a : b;
      await dealerClient.act({ type: 'deal' });
    }
    const v = await a.waitFor((x) => x.game?.phase !== 'dealing');
    const theirs = room.game!.hands.slice(1).flat();
    const json = JSON.stringify(v);
    for (const c of theirs) expect(json).not.toContain(`"${c}"`);
    expect(json).not.toContain(b.token!);
  });

  it('a player who reconnects with their token gets their seat and hand back', async () => {
    const url = await startServer();
    const a = new TestClient(url);
    const { code, token } = await a.create('A');
    for (const seat of [1, 2, 3]) await a.call('room:addBot', { seat });
    await a.call('room:start');
    const before = await a.waitFor((v) => v.game?.turn === 0 || v.game?.phase !== 'dealing');
    a.socket.close();

    const again = new TestClient(url);
    const r = await again.join(code, 'A', token);
    expect(r.room.you.seat).toBe(0);
    expect(r.room.you.memberId).toBe(before.you.memberId);
    expect(r.room.game!.hand).toEqual(
      app!.rooms.get(code)!.viewFor(before.you.memberId).game!.hand,
    );
  });

  it('shows when a player drops off, and lets the table swap in a bot', async () => {
    const url = await startServer();
    const a = new TestClient(url);
    const { code } = await a.create('A');
    const b = new TestClient(url);
    await b.join(code, 'B');
    for (const seat of [2, 3]) await a.call('room:addBot', { seat });
    await a.call('room:start');
    b.socket.close();
    await a.waitFor((v) => v.seats[1]?.kind === 'human' && !v.seats[1].connected);
    expect((await a.call('room:addBot', { seat: 1 })).ok).toBe(true);
    await a.waitFor((v) => v.seats[1]?.kind === 'bot');
  });

  it('validates input and explains errors', async () => {
    const url = await startServer();
    const a = new TestClient(url);
    expect(await a.call('room:join', { code: 'zz', name: 'A' })).toEqual({
      ok: false,
      error: 'That room code looks wrong.',
    });
    expect(await a.call('room:join', { code: 'QQQQ', name: 'A' })).toEqual({
      ok: false,
      error: `There's no room with code QQQQ.`,
    });
    expect(await a.call('room:create', { name: '   ' })).toMatchObject({ ok: false });
    expect(await a.call('room:create', { name: 'x'.repeat(50) })).toMatchObject({ ok: false });
    expect(await a.call('room:start')).toEqual({ ok: false, error: 'You are not in a room.' });
    await a.create('A');
    expect(await a.act({ type: 'play', card: 'ZZ' } as never)).toMatchObject({ ok: false });
    expect(await a.call('game:action', { type: 'hack' })).toMatchObject({ ok: false });
    expect(await a.call('room:sit', { seat: 9 })).toMatchObject({ ok: false });
    expect(await a.call('room:start')).toEqual({
      ok: false,
      error: 'All four seats must be filled.',
    });
    expect(await a.act({ type: 'deal' })).toEqual({
      ok: false,
      error: 'The game has not started.',
    });
  });

  it('broadcasts emoji reactions to everyone in the room', async () => {
    const url = await startServer();
    const a = new TestClient(url);
    const { code } = await a.create('A');
    const b = new TestClient(url);
    await b.join(code, 'B');
    const got = new Promise((resolve) => b.socket.once('room:reaction', resolve));
    expect(await a.call('room:react', { emoji: '🎉' })).toEqual({ ok: true, data: undefined });
    expect(await got).toMatchObject({ name: 'A', seat: 0, emoji: '🎉' });
    // Only the fixed set, and not too fast.
    expect(await a.call('room:react', { emoji: '💩' })).toMatchObject({ ok: false });
    expect(await a.call('room:react', { emoji: '👍' })).toEqual({
      ok: false,
      error: 'Easy there!',
    });
  });

  it('room codes are case-insensitive', async () => {
    const url = await startServer();
    const a = new TestClient(url);
    const { code } = await a.create('A');
    const b = new TestClient(url);
    const r = await b.join(code.toLowerCase(), 'B');
    expect(r.code).toBe(code);
  });

  it('rate-limits floods', async () => {
    const url = await startServer({ rateLimit: { capacity: 30, perSecond: 10 } });
    const a = new TestClient(url);
    const replies = await Promise.all(Array.from({ length: 60 }, () => a.call('room:stand')));
    expect(replies.some((r) => !r.ok && r.error === 'Slow down a little!')).toBe(true);
  });

  it('restores rooms from the store after a restart', async () => {
    const store = new MemoryStore();
    const url = await startServer({ store });
    const a = new TestClient(url);
    const { code, token } = await a.create('A');
    for (const seat of [1, 2, 3]) await a.call('room:addBot', { seat });
    await a.call('room:start');
    a.socket.close();
    await app!.fastify.close(); // stops bots and saves every room
    const before = app!.rooms.get(code)!.game;

    // Long bot delay so the bots (which resume after a restore) do not move before we look.
    const url2 = await startServer({ store, botDelayMs: 60_000 });
    // Rooms are loaded lazily, when someone comes back to them.
    expect(app!.rooms.get(code)).toBeUndefined();
    const back = new TestClient(url2);
    const r = await back.join(code, 'A', token);
    expect(r.room.you.seat).toBe(0);
    expect(r.room.status).toBe('playing');
    expect(app!.rooms.get(code)!.game).toEqual(before);
  });

  it('cleans up rooms nobody is connected to', async () => {
    let now = 1_000_000;
    const url = await startServer({ now: () => now, idleTtlMs: 1000 });
    const a = new TestClient(url);
    const { code } = await a.create('A');
    expect(await app!.rooms.sweep()).toEqual([]);
    a.socket.close();
    await new Promise((r) => setTimeout(r, 100));
    now += 5000;
    expect(await app!.rooms.sweep()).toEqual([code]);
    expect(app!.rooms.get(code)).toBeUndefined();
    expect(await app!.rooms.store.load(code)).toBeNull();
    const again = new TestClient(url);
    expect(await again.call('room:join', { code, name: 'B' })).toMatchObject({ ok: false });
  });
});
