import { describe, expect, it } from 'vitest';
import {
  type Action,
  type Card,
  type GameState,
  FULL_DECK,
  applyAction,
  applyScore,
  awardPoints,
  botAction,
  createGame,
  gameWinner,
  legalMoves,
  viewFor,
} from '../src/index.js';
import { must, reject } from './helpers.js';

const won = (winner: 0 | 1 | 2, cards: Card[]) => ({ leader: winner, winner, cards });
const pointsOf = (awards: { point: string; team: number }[]) =>
  Object.fromEntries(awards.map((a) => [a.point, a.team]));

describe('three players: dealing and bidding', () => {
  it('deals 8 cards to each player and 8 to the kitty', () => {
    let g = createGame({ seed: 5, players: 3, dealer: 0 });
    expect(g.hands).toHaveLength(3);
    expect(g.scores).toEqual([0, 0, 0]);
    g = must(g, { type: 'deal', seat: 0 });
    expect(g.hands.map((h) => h.length)).toEqual([8, 8, 8]);
    expect(g.kitty).toHaveLength(8);
    expect(g.deck).toHaveLength(53 - 32);
    expect(g.turn).toBe(1);
  });

  it('has three bids, the dealer last, and no seat 3', () => {
    let g = must(createGame({ seed: 5, players: 3, dealer: 0 }), { type: 'deal', seat: 0 });
    expect(reject(g, { type: 'bid', seat: 3, bid: 2 })).toContain('Invalid seat.');
    g = must(g, { type: 'bid', seat: 1, bid: 2 });
    g = must(g, { type: 'bid', seat: 2, bid: 'pass' });
    expect(g.turn).toBe(0);
    g = must(g, { type: 'bid', seat: 0, bid: 3 });
    expect(g.phase).toBe('trump');
    expect(g.highBid).toEqual({ seat: 0, bid: 3 });
    expect(g.hands[0]).toHaveLength(16);
  });
});

describe('three players: dropping extra trump', () => {
  // Spades are trump. Seat 1 bids; seat 2 is left with 7 trump and must drop one.
  const hands: Card[][] = [
    ['7S', '6S', '5S', '3H', '4H', '5H', '6H', '7H'],
    [
      '4S',
      '3S',
      '2S',
      'JC',
      'JK',
      '8H',
      '9H',
      'TH',
      'JH',
      'QH',
      'KH',
      'AH',
      '2D',
      '3D',
      '4D',
      '5D',
    ],
    ['AS', 'KS', 'QS', 'JS', 'TS', '9S', '8S', '2H'],
  ];
  const used = new Set(hands.flat());
  const base: GameState = {
    ...createGame({ seed: 1, players: 3, dealer: 0 }),
    phase: 'trump',
    turn: 1,
    hands,
    deck: FULL_DECK.filter((c) => !used.has(c)),
    kitty: [],
    bids: [
      { seat: 1, bid: 2 },
      { seat: 2, bid: 'pass' },
      { seat: 0, bid: 'pass' },
    ],
    highBid: { seat: 1, bid: 2 },
  };

  it('asks other players holding more than 6 trump to drop the extras, then refills', () => {
    let g = must(base, { type: 'chooseTrump', seat: 1, suit: 'S', discards: [] });
    expect(g.phase).toBe('discard');
    expect(g.turn).toBe(2);
    expect(legalMoves(g, 2).discard).toBe(1);
    expect(legalMoves(g, 0).discard).toBe(0);
    // Everyone has already thrown away their non-trump.
    expect(g.hands[2]).not.toContain('2H');
    expect(g.hands[0]).toEqual(['7S', '6S', '5S']);

    expect(reject(g, { type: 'discard', seat: 2, cards: [] })).toContain('You must drop exactly 1');
    expect(reject(g, { type: 'discard', seat: 2, cards: ['8S', '9S'] })).toContain('exactly 1');
    expect(reject(g, { type: 'discard', seat: 0, cards: ['5S'] })).toContain(`It's not your turn.`);
    expect(reject(g, { type: 'discard', seat: 2, cards: ['2S'] })).toContain(`You don't have`);

    g = must(g, { type: 'discard', seat: 2, cards: ['8S'] });
    expect(g.phase).toBe('refill');
    expect(g.turn).toBe(0); // the dealer
    expect(g.hands[2]).toHaveLength(6);
    expect(g.discards).toContain('8S');

    g = must(g, { type: 'refill', seat: 0 });
    expect(g.hands.map((h) => h.length)).toEqual([6, 6, 6]);
    expect(g.trick!.cards).toEqual([null, null, null]);
    expect(g.turn).toBe(1); // the bidder leads
  });

  it('bots drop their weakest trump', () => {
    const g = must(base, { type: 'chooseTrump', seat: 1, suit: 'S', discards: [] });
    const action = botAction(g, 2) as Extract<Action, { type: 'discard' }>;
    expect(action).toEqual({ type: 'discard', seat: 2, cards: ['8S'] });
  });

  it('skips the discard step when nobody has extras', () => {
    const relaxed = {
      ...base,
      hands: [hands[0]!, hands[1]!, ['AS', 'KS', 'QS', '2H', '3C', '4C', '5C', '6C'] as Card[]],
    };
    const g = must(relaxed, { type: 'chooseTrump', seat: 1, suit: 'S', discards: [] });
    expect(g.phase).toBe('refill');
  });
});

describe('three players: scoring', () => {
  it('every player scores for themselves', () => {
    // Seat 0 took the ace and jack, seat 2 the 2 and the Joker.
    const { awards } = awardPoints(
      [won(0, ['AS', 'JS', '3H']), won(2, ['2S', 'JK', '4H']), won(1, ['5D', '6D', '7D'])],
      'S',
      1,
      3,
    );
    expect(pointsOf(awards)).toMatchObject({ high: 0, jack: 0, low: 2, joker: 2 });
  });

  it('a Game tie between the two non-bidders is a draw: nobody gets the point', () => {
    const tricks = [
      won(0, ['TS', '2H', '3H']),
      won(2, ['TC', '5H', '6H']),
      won(1, ['4C', '5C', '6C']),
    ];
    const r = awardPoints(tricks, 'S', 1, 3);
    expect(r.gameCount).toEqual([10, 0, 10]);
    expect(pointsOf(r.awards).game).toBeUndefined();
  });

  it('a Game tie involving the bidder goes to the bidder', () => {
    const tricks = [
      won(0, ['TS', '2H', '3H']),
      won(2, ['TC', '5H', '6H']),
      won(1, ['4C', '5C', '6C']),
    ];
    expect(pointsOf(awardPoints(tricks, 'S', 2, 3).awards).game).toBe(2);
  });

  it('only the bidder can be set; the others score what they took', () => {
    expect(applyScore([5, 5, 5], 1, 3, [2, 2, 2], 3)).toEqual({ scores: [7, 2, 7], made: false });
    expect(applyScore([5, 5, 5], 1, 3, [1, 4, 1], 3)).toEqual({ scores: [6, 9, 6], made: true });
  });

  it('6 & Out works the same', () => {
    expect(applyScore([5, 10, 5], 1, 'out', [0, 6, 0], 3).scores).toEqual([5, 21, 5]);
    expect(applyScore([5, -3, 5], 1, 'out', [0, 6, 0], 3).scores).toEqual([5, 0, 5]);
    expect(applyScore([5, 10, 5], 1, 'out', [1, 5, 0], 3).scores).toEqual([6, -11, 5]);
  });
});

describe('three players: who wins', () => {
  it('first to 21 wins', () => {
    expect(gameWinner([21, 3, 4], 1, 2, 3)).toBe(0);
    expect(gameWinner([20, 3, 4], 1, 2, 3)).toBeNull();
  });

  it('if several reach 21, the bidder goes out', () => {
    expect(gameWinner([25, 21, 4], 0, 1, 3)).toBe(1);
  });

  it('otherwise the higher score wins', () => {
    expect(gameWinner([22, 15, 24], 0, 1, 3)).toBe(2);
  });

  it('and an exact tie is a draw', () => {
    expect(gameWinner([23, 15, 23], 0, 1, 3)).toBe('draw');
  });
});

describe('three players: whole games', () => {
  /** Bots play every seat. Returns the final state and how often bidders made it. */
  function playGame(seed: number) {
    let g = createGame({ seed, players: 3 });
    let bids = 0;
    let made = 0;
    for (let i = 0; i < 20_000 && g.phase !== 'gameOver'; i++) {
      const action: Action =
        g.phase === 'handOver' ? { type: 'nextHand', seat: 0 } : botAction(g, g.turn!)!;
      const r = applyAction(g, action);
      if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
      for (const e of r.events) {
        if (e.type === 'handScored') {
          bids++;
          if (e.result.made) made++;
          expect(r.state.tricks).toHaveLength(6);
          expect(e.result.points.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(6);
          for (const t of r.state.tricks) expect(t.cards).toHaveLength(3);
        }
        if (e.type === 'refilled') {
          expect(r.state.hands.map((h) => h.length)).toEqual([6, 6, 6]);
          // No card is ever in two places.
          const all = [...r.state.hands.flat(), ...r.state.deck, ...r.state.discards];
          expect(new Set(all).size).toBe(all.length);
        }
      }
      g = r.state;
    }
    return { g, bids, made };
  }

  it('bots finish 200 games without an illegal move', () => {
    let bids = 0;
    let made = 0;
    const winners = [0, 0, 0, 0];
    for (let seed = 1; seed <= 200; seed++) {
      const r = playGame(seed);
      expect(r.g.phase).toBe('gameOver');
      bids += r.bids;
      made += r.made;
      winners[r.g.winner === 'draw' ? 3 : r.g.winner!]!++;
    }
    // Seats should win about equally often, and bidders should usually make it.
    for (const w of winners.slice(0, 3)) expect(w).toBeGreaterThan(40);
    expect(made / bids).toBeGreaterThan(0.55);
    console.log(
      `3-player bots: made ${((100 * made) / bids).toFixed(1)}% of ${bids} bids; wins`,
      winners,
    );
  });

  it('spectators and players only see their own cards', () => {
    const g = must(createGame({ seed: 3, players: 3, dealer: 2 }), { type: 'deal', seat: 2 });
    const v = viewFor(g, 1);
    expect(v.players).toBe(3);
    expect(v.hand).toHaveLength(8);
    expect(v.handCounts).toEqual([8, 8, 8]);
    expect(v.kittyCount).toBe(8);
    expect(v.scores).toEqual([0, 0, 0]);
    expect(v.tricksWon).toEqual([0, 0, 0]);
  });
});
