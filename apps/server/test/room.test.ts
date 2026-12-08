import { describe, expect, it } from 'vitest';
import { Room } from '../src/room.js';

const T = 1_000;

function lobby(names = ['Mom', 'Dad', 'Kathy', 'Tyler']) {
  const room = new Room('ABCD', T);
  const members = names.map((n) => room.join(n, undefined, T));
  members.forEach((m, i) => room.connect(m.id, `s${i}`, T));
  return { room, members };
}

describe('lobby', () => {
  it('seats joiners in the first free seat; extras are spectators', () => {
    const { room, members } = lobby(['A', 'B', 'C', 'D', 'E']);
    expect(members.map((m) => room.seatOf(m.id))).toEqual([0, 1, 2, 3, null]);
    expect(room.viewFor(members[4]!.id).spectators.map((s) => s.name)).toEqual(['E']);
  });

  it('rejoining with the same token returns the same member and seat', () => {
    const { room, members } = lobby(['A', 'B']);
    const again = room.join('A2', members[0]!.token, T);
    expect(again.id).toBe(members[0]!.id);
    expect(again.name).toBe('A2');
    expect(room.members.size).toBe(2);
  });

  it('players can move seats, stand up, and add or remove bots', () => {
    const { room, members } = lobby(['A', 'B']);
    const [a, b] = members as [(typeof members)[0], (typeof members)[0]];
    expect(room.sit(a.id, 1)).toEqual({ ok: false, error: 'That seat is taken.' });
    expect(room.sit(a.id, 2).ok).toBe(true);
    expect(room.seatOf(a.id)).toBe(2);
    expect(room.seats[0]).toBeNull();
    expect(room.stand(b.id).ok).toBe(true);
    expect(room.seatOf(b.id)).toBeNull();
    expect(room.addBot(0).ok).toBe(true);
    expect(room.addBot(0).ok).toBe(false);
    expect(room.removeBot(0).ok).toBe(true);
    expect(room.removeBot(0).ok).toBe(false);
  });

  it('needs four seats filled and at least one human to start', () => {
    const { room } = lobby(['A', 'B']);
    expect(room.start(1)).toEqual({ ok: false, error: 'All four seats must be filled.' });
    room.addBot(2);
    room.addBot(3);
    expect(room.start(1).ok).toBe(true);
    expect(room.start(1).ok).toBe(false);

    const bots = new Room('BOTS', T);
    for (const s of [0, 1, 2, 3] as const) bots.addBot(s);
    expect(bots.start(1)).toEqual({ ok: false, error: 'At least one person must play.' });
  });

  it('leaving the lobby frees the seat', () => {
    const { room, members } = lobby(['A', 'B']);
    room.leave(members[0]!.id);
    expect(room.seats[0]).toBeNull();
    expect(room.members.has(members[0]!.id)).toBe(false);
  });
});

describe('during a game', () => {
  it('only seated players can act, and only on their turn', () => {
    const { room, members } = lobby(['A', 'B', 'C', 'D', 'Watcher']);
    room.start(7);
    const dealer = room.game!.dealer;
    const dealerMember = members[dealer]!;
    const other = members[(dealer + 1) % 4]!;
    expect(room.act(members[4]!.id, { type: 'deal' })).toEqual({
      ok: false,
      error: `You're not playing in this game.`,
    });
    expect(room.act(other.id, { type: 'deal' }).ok).toBe(false);
    const r = room.act(dealerMember.id, { type: 'deal' });
    expect(r.ok).toBe(true);
    expect(room.game!.phase).toBe('bidding');
    expect(room.log.at(-1)).toEqual({ type: 'dealt', seat: dealer });
  });

  it('hides other hands in each view', () => {
    const { room, members } = lobby();
    room.start(3);
    room.act(members[room.game!.dealer]!.id, { type: 'deal' });
    const v = room.viewFor(members[1]!.id);
    expect(v.you.seat).toBe(1);
    expect(v.game!.hand).toHaveLength(6);
    const json = JSON.stringify(v);
    for (const c of room.game!.hands[0]!) expect(json).not.toContain(`"${c}"`);
    expect(json).not.toContain('token');
  });

  it('seats cannot change while a connected player holds them', () => {
    const { room, members } = lobby(['A', 'B', 'C', 'D', 'E']);
    room.start(1);
    expect(room.sit(members[4]!.id, 0).ok).toBe(false);
    expect(room.stand(members[0]!.id).ok).toBe(false);
    expect(room.addBot(0).ok).toBe(false);
    expect(room.removeBot(0).ok).toBe(false);
  });

  it('a disconnected player can be replaced by a bot, then reclaim the seat', () => {
    const { room, members } = lobby();
    room.start(1);
    const a = members[0]!;
    room.disconnect(a.id, 's0', T);
    expect(room.viewFor(members[1]!.id).seats[0]).toMatchObject({
      kind: 'human',
      connected: false,
    });
    expect(room.addBot(0).ok).toBe(true);
    expect(room.seats[0]).toMatchObject({ kind: 'bot' });
    expect(room.seatOf(a.id)).toBeNull();
    // A comes back and takes the seat from the bot.
    room.connect(a.id, 's0b', T);
    expect(room.sit(a.id, 0).ok).toBe(true);
    expect(room.seatOf(a.id)).toBe(0);
  });

  it('leaving mid-game keeps the seat for a later reconnect', () => {
    const { room, members } = lobby();
    room.start(1);
    room.leave(members[2]!.id);
    expect(room.seatOf(members[2]!.id)).toBe(2);
    expect(room.isConnected(members[2]!.id)).toBe(false);
  });

  it('bots take their turns via botStep', () => {
    const { room, members } = lobby(['A']);
    for (const s of [1, 2, 3] as const) room.addBot(s);
    room.start(11);
    let steps = 0;
    // Play until it's the human's turn (or the hand is over).
    while (room.pendingBotAction() && steps++ < 200) expect(room.botStep()!.ok).toBe(true);
    const g = room.game!;
    expect(g.turn === 0 || g.phase === 'handOver').toBe(true);
    expect(room.botStep()).toBeNull();
    expect(members[0]).toBeDefined();
  });

  it('keeps the log bounded', () => {
    const { room, members } = lobby(['A']);
    for (const s of [1, 2, 3] as const) room.addBot(s);
    room.start(5);
    for (let i = 0; i < 2000 && room.game!.phase !== 'gameOver'; i++) {
      if (room.pendingBotAction()) room.botStep();
      else if (room.game!.phase === 'handOver') room.act(members[0]!.id, { type: 'nextHand' });
      else {
        // Human seat: let the bot logic pick for them too.
        room.seats[0] = { kind: 'bot', name: 'x' };
        room.botStep();
        room.seats[0] = { kind: 'human', memberId: members[0]!.id };
      }
    }
    expect(room.game!.phase).toBe('gameOver');
    expect(room.log.length).toBeLessThanOrEqual(60);
  });
});

describe('snapshots', () => {
  it('round-trips through JSON without sockets', () => {
    const { room, members } = lobby();
    room.start(9);
    room.act(members[room.game!.dealer]!.id, { type: 'deal' });
    room.version = 12;
    const restored = Room.restore(JSON.parse(JSON.stringify(room.snapshot())));
    expect(restored.game).toEqual(room.game);
    expect(restored.version).toBe(12);
    expect(restored.seatOf(members[3]!.id)).toBe(3);
    expect(restored.isConnected(members[3]!.id)).toBe(false);
    expect(restored.memberByToken(members[1]!.token)?.id).toBe(members[1]!.id);
  });
});

describe('3-player rooms', () => {
  it('switching to 3 players frees seat 4; a person there starts watching', () => {
    const { room, members } = lobby();
    expect(room.setPlayers(3).ok).toBe(true);
    expect(room.seats).toHaveLength(3);
    expect(room.seatOf(members[3]!.id)).toBeNull();
    const view = room.viewFor(members[3]!.id);
    expect(view.players).toBe(3);
    expect(view.spectators.map((s) => s.name)).toEqual(['Tyler']);
    // Seat 4 no longer exists.
    expect(room.addBot(3)).toEqual({ ok: false, error: 'There is no such seat.' });
    expect(room.sit(members[3]!.id, 3)).toEqual({ ok: false, error: 'There is no such seat.' });
    // Back to 4: the seat is free again.
    expect(room.setPlayers(4).ok).toBe(true);
    expect(room.seats).toEqual([...room.seats.slice(0, 3), null]);
    expect(room.sit(members[3]!.id, 3).ok).toBe(true);
  });

  it('a new joiner never lands in seat 4 of a 3-player room', () => {
    const { room } = lobby(['A', 'B', 'C']);
    room.setPlayers(3);
    const d = room.join('D', undefined, T);
    expect(room.seatOf(d.id)).toBeNull();
  });

  it('starts a 3-player game once three seats are filled', () => {
    const { room, members } = lobby(['A', 'B']);
    room.setPlayers(3);
    expect(room.start(1)).toEqual({ ok: false, error: 'All three seats must be filled.' });
    room.addBot(2);
    expect(room.start(1).ok).toBe(true);
    expect(room.game!.players).toBe(3);
    expect(room.viewFor(members[0]!.id).game!.hand).toHaveLength(0); // waiting for the deal
    expect(room.setPlayers(4).ok).toBe(false);
  });

  it('rooms saved before 3-player games existed restore as 4-player rooms', () => {
    const { room } = lobby();
    room.start(9);
    const old = JSON.parse(JSON.stringify(room.snapshot()));
    delete old.players;
    delete old.game.players;
    const restored = Room.restore(old);
    expect(restored.players).toBe(4);
    expect(restored.game!.players).toBe(4);
  });
});
