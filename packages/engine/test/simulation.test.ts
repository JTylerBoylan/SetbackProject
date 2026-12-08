import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type Action,
  type GameState,
  type Seat,
  FULL_DECK,
  applyAction,
  botAction,
  createGame,
  legalMoves,
  randomInt,
  requiredDiscards,
  isTrump,
  SUITS,
  viewFor,
} from '../src/index.js';

/** All 53 cards are always somewhere, exactly once (outside the in-progress trick / completed tricks). */
function cardsInPlay(g: GameState): string[] {
  return [
    ...g.deck,
    ...g.discards,
    ...g.kitty,
    ...g.hands.flat(),
    ...(g.trick?.cards.filter((c) => c !== null) ?? []),
    ...g.tricks.flatMap((t) => t.cards),
  ] as string[];
}

/** Pick a uniformly random legal action using the engine's own legal-move generator. */
function randomAction(g: GameState, rng: number): { action: Action | null; rng: number } {
  const seat = g.turn;
  if (seat === null) {
    if (g.phase === 'handOver') return { action: { type: 'nextHand', seat: 0 }, rng };
    return { action: null, rng };
  }
  const moves = legalMoves(g, seat);
  const pick = <T>(xs: readonly T[]): T => {
    const r = randomInt(rng, xs.length);
    rng = r.rng;
    return xs[r.value]!;
  };
  if (g.phase === 'dealing')
    return {
      action: pick([
        { type: 'milk', seat },
        { type: 'deal', seat },
        { type: 'deal', seat },
      ] as Action[]),
      rng,
    };
  if (moves.bids.length) return { action: { type: 'bid', seat, bid: pick(moves.bids) }, rng };
  if (moves.chooseTrump) {
    const suit = pick(SUITS);
    const hand = g.hands[seat]!;
    const discards = hand.filter((c) => isTrump(c, suit)).slice(0, requiredDiscards(hand, suit));
    return { action: { type: 'chooseTrump', seat, suit, discards }, rng };
  }
  if (moves.refill) return { action: { type: 'refill', seat }, rng };
  if (moves.cards.length) return { action: { type: 'play', seat, card: pick(moves.cards) }, rng };
  return { action: null, rng };
}

function runGame(seed: number, policy: 'random' | 'bot' | 'mixed', maxHands = Infinity): GameState {
  let g = createGame({ seed });
  let rng = seed ^ 0x9e3779b9;
  for (let step = 0; step < 20_000; step++) {
    if (g.phase === 'gameOver' || (g.phase === 'handOver' && g.handNumber >= maxHands)) return g;
    expect(new Set(cardsInPlay(g)).size).toBe(53);
    expect(cardsInPlay(g)).toHaveLength(53);
    let action: Action | null;
    const useBot = policy === 'bot' || (policy === 'mixed' && g.turn !== null && g.turn % 2 === 0);
    if (useBot && g.turn !== null) {
      action = botAction(g, g.turn as Seat);
    } else {
      const r = randomAction(g, rng);
      action = r.action;
      rng = r.rng;
    }
    if (g.phase === 'handOver') action = { type: 'nextHand', seat: 0 };
    if (!action) throw new Error(`Stuck in phase ${g.phase}`);
    const res = applyAction(g, action);
    if (!res.ok) throw new Error(`Legal-move generator produced an illegal move: ${res.error}`);
    for (const e of res.events) {
      if (e.type === 'handScored') {
        const total = e.result.points.reduce((a, b) => a + b, 0);
        expect(total).toBeGreaterThanOrEqual(1);
        expect(total).toBeLessThanOrEqual(6);
        expect(res.state.tricks).toHaveLength(6);
      }
    }
    g = res.state;
  }
  throw new Error('Game did not finish');
}

describe('full-game simulation', () => {
  it('random legal play never breaks an invariant (60 hands max)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), (seed) => {
        const g = runGame(seed, 'random', 60);
        expect(['gameOver', 'handOver']).toContain(g.phase);
      }),
      { numRuns: 100 },
    );
  });

  it('bots only make legal moves and finish games', () => {
    for (let seed = 0; seed < 200; seed++) expect(runGame(seed, 'bot').winner).not.toBeNull();
  });

  it('bots vs random players', () => {
    let botWins = 0;
    for (let seed = 0; seed < 200; seed++) if (runGame(seed, 'mixed').winner === 0) botWins++;
    // The bot team should beat random play most of the time.
    expect(botWins).toBeGreaterThan(120);
  });

  it('is deterministic for a given seed', () => {
    expect(runGame(1234, 'bot')).toEqual(runGame(1234, 'bot'));
  });

  it('the deck always has 53 cards', () => {
    expect(FULL_DECK).toHaveLength(53);
  });
});

describe('player view', () => {
  it('never reveals other hands, the deck or the kitty', () => {
    let g = createGame({ seed: 9, dealer: 0 });
    g = (applyAction(g, { type: 'deal', seat: 0 }) as { state: GameState }).state;
    const v = viewFor(g, 1);
    expect(v.hand.sort()).toEqual([...g.hands[1]!].sort());
    expect(v.handCounts).toEqual([6, 6, 6, 6]);
    expect(v.kittyCount).toBe(6);
    const json = JSON.stringify(v);
    for (const seat of [0, 2, 3])
      for (const c of g.hands[seat]!) expect(json).not.toContain(`"${c}"`);
    for (const c of g.kitty) expect(json).not.toContain(`"${c}"`);
    expect(json).not.toContain('"deck"');
    expect(json).not.toContain('"rng"');
  });

  it('spectators see no hand', () => {
    const v = viewFor(createGame({ seed: 1 }), null);
    expect(v.hand).toEqual([]);
    expect(v.legal).toBeNull();
  });
});
