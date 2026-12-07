import { describe, expect, it } from 'vitest';
import { type GameState, applyAction, awardPoints, botAction, createGame } from '../src/index.js';
import { must, playingState, reject } from './helpers.js';

/** Play a whole hand with bots. */
function playHand(g: GameState): GameState {
  while (g.phase !== 'handOver' && g.phase !== 'gameOver') g = must(g, botAction(g, g.turn!)!);
  return g;
}

describe('hand lifecycle', () => {
  it('scores the hand after 6 tricks and rotates the dealer left', () => {
    let g = playHand(createGame({ seed: 3, dealer: 2 }));
    expect(g.lastHand).not.toBeNull();
    expect(g.lastHand!.dealer).toBe(2);
    expect(g.turn).toBeNull();
    expect(reject(g, { type: 'newGame', seat: 0 })).toMatch(/isn't over/);
    g = must(g, { type: 'nextHand', seat: 1 });
    expect(g.dealer).toBe(3);
    expect(g.handNumber).toBe(2);
    expect(g.phase).toBe('dealing');
    expect(g.deck).toHaveLength(53);
    expect(g.scores).toEqual(g.lastHand!.scoresAfter);
  });

  it('nextHand only works between hands', () => {
    expect(reject(createGame({ seed: 1 }), { type: 'nextHand', seat: 0 })).toMatch(/can't/);
  });

  it('newGame resets scores after a game ends', () => {
    let g = createGame({ seed: 5 });
    while (g.phase !== 'gameOver') {
      g = playHand(g);
      if (g.phase === 'handOver') g = must(g, { type: 'nextHand', seat: 0 });
    }
    expect(g.winner).not.toBeNull();
    g = must(g, { type: 'newGame', seat: 2 });
    expect(g.scores).toEqual([0, 0]);
    expect(g.winner).toBeNull();
    expect(g.handNumber).toBe(1);
    expect(g.phase).toBe('dealing');
  });

  it('ends the game as soon as a 6-and-Out is made', () => {
    // Bidder (seat 0) holds every point card; partners capture everything.
    let g = playingState({
      trump: 'S',
      bidder: 0,
      bid: 'out',
      dealer: 3,
      tricksPlayed: 5,
      scores: [10, 18],
      hands: [['AS'], ['3H'], ['2S'], ['4H']],
    });
    // Pretend earlier tricks captured jack, off-jack, joker and game.
    g = {
      ...g,
      tricks: [{ leader: 0, winner: 0, cards: ['JS', 'JC', 'JK', 'TS'] }, ...g.tricks.slice(1)],
    };
    g = {
      ...g,
      tricks: g.tricks.map((t, i) => (i === 0 ? t : { leader: 0, winner: 2, cards: [] })),
    };
    for (const seat of [0, 1, 2, 3] as const)
      g = must(g, { type: 'play', seat, card: g.hands[seat]![0]! });
    expect(g.lastHand!.points).toEqual([6, 0]);
    expect(g.phase).toBe('gameOver');
    expect(g.winner).toBe(0);
    expect(g.scores).toEqual([21, 18]);
  });
});

describe('input validation', () => {
  const trumpPhase = (): GameState => {
    let g = must(createGame({ seed: 8, dealer: 0 }), { type: 'deal', seat: 0 });
    g = must(g, { type: 'bid', seat: 1, bid: 'out' });
    return g;
  };

  it('rejects bad suits, duplicate discards and bad seats', () => {
    const g = trumpPhase();
    expect(reject(g, { type: 'chooseTrump', seat: 1, suit: 'X' as never, discards: [] })).toMatch(
      /Invalid suit/,
    );
    expect(reject(g, { type: 'chooseTrump', seat: 1, suit: 'S', discards: ['AS', 'AS'] })).toMatch(
      /Duplicate/,
    );
    expect(reject(g, { type: 'deal', seat: 7 as never })).toMatch(/Invalid seat/);
    expect(reject(g, { type: 'bogus', seat: 0 } as never)).toMatch(/Unknown/);
    expect(applyAction(g, { type: 'chooseTrump', seat: 2, suit: 'S', discards: [] }).ok).toBe(
      false,
    );
  });

  it('never mutates the input state', () => {
    const g = trumpPhase();
    const snapshot = JSON.stringify(g);
    applyAction(g, botAction(g, 1)!);
    expect(JSON.stringify(g)).toBe(snapshot);
  });

  it('Game goes to the team with the higher count', () => {
    const r = awardPoints([{ leader: 0, winner: 0, cards: ['TS', 'AH', '2H', '3H'] }], 'S', 1);
    expect(r.awards.find((a) => a.point === 'game')!.team).toBe(0);
  });
});
