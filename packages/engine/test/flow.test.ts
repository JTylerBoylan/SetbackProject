import { describe, expect, it } from 'vitest';
import {
  type Card,
  type GameState,
  FULL_DECK,
  createGame,
  legalBids,
  requiredDiscards,
} from '../src/index.js';
import { must, reject } from './helpers.js';

const dealt = (): GameState => must(createGame({ seed: 42, dealer: 0 }), { type: 'deal', seat: 0 });

describe('dealing', () => {
  it('only the dealer deals; 6 cards each plus a 6-card kitty', () => {
    const g = createGame({ seed: 1, dealer: 2 });
    expect(g.phase).toBe('dealing');
    expect(reject(g, { type: 'deal', seat: 1 })).toMatch(/not your turn/);
    const d = must(g, { type: 'deal', seat: 2 });
    expect(d.hands.map((h) => h.length)).toEqual([6, 6, 6, 6]);
    expect(d.kitty).toHaveLength(6);
    expect(d.deck).toHaveLength(53 - 30);
    expect(d.phase).toBe('bidding');
    expect(d.turn).toBe(3); // left of dealer bids first
  });

  it('milking reverses the deck', () => {
    const g = createGame({ seed: 7, dealer: 0 });
    const m = must(g, { type: 'milk', seat: 0 });
    expect(m.deck).toEqual([...g.deck].reverse());
    expect(m.milked).toBe(true);
    expect(reject(g, { type: 'milk', seat: 1 })).toMatch(/not your turn/);
  });

  it('picks a random first dealer from the seed', () => {
    const dealers = new Set(Array.from({ length: 40 }, (_, i) => createGame({ seed: i }).dealer));
    expect(dealers.size).toBe(4);
  });
});

describe('bidding', () => {
  it('first bidder cannot pass', () => {
    const g = dealt();
    expect(legalBids(g, 1)).not.toContain('pass');
    expect(reject(g, { type: 'bid', seat: 1, bid: 'pass' })).toMatch(/cannot pass/);
  });

  it('bids must be strictly higher', () => {
    let g = dealt();
    g = must(g, { type: 'bid', seat: 1, bid: 3 });
    expect(reject(g, { type: 'bid', seat: 2, bid: 3 })).toMatch(/higher/);
    expect(reject(g, { type: 'bid', seat: 2, bid: 2 })).toMatch(/higher/);
    expect(legalBids(g, 2)).toEqual([4, 5, 6, 'out', 'pass']);
  });

  it('is a single round ending with the dealer; high bidder takes the kitty', () => {
    let g = dealt();
    const kitty = [...g.kitty];
    g = must(g, { type: 'bid', seat: 1, bid: 2 });
    g = must(g, { type: 'bid', seat: 2, bid: 'pass' });
    g = must(g, { type: 'bid', seat: 3, bid: 4 });
    expect(g.phase).toBe('bidding');
    g = must(g, { type: 'bid', seat: 0, bid: 'pass' });
    expect(g.phase).toBe('trump');
    expect(g.highBid).toEqual({ seat: 3, bid: 4 });
    expect(g.turn).toBe(3);
    expect(g.hands[3]).toHaveLength(12);
    expect(g.hands[3]).toEqual(expect.arrayContaining(kitty));
    expect(g.kitty).toEqual([]);
  });

  it('6-and-Out ends bidding immediately', () => {
    let g = dealt();
    g = must(g, { type: 'bid', seat: 1, bid: 2 });
    g = must(g, { type: 'bid', seat: 2, bid: 'out' });
    expect(g.phase).toBe('trump');
    expect(g.highBid).toEqual({ seat: 2, bid: 'out' });
  });

  it('rejects bids out of turn', () => {
    expect(reject(dealt(), { type: 'bid', seat: 3, bid: 1 })).toMatch(/not your turn/);
  });
});

describe('naming trump', () => {
  function trumpState(bidderHand: Card[]): GameState {
    let g = dealt();
    g = must(g, { type: 'bid', seat: 1, bid: 1 });
    g = must(g, { type: 'bid', seat: 2, bid: 'pass' });
    g = must(g, { type: 'bid', seat: 3, bid: 'pass' });
    g = must(g, { type: 'bid', seat: 0, bid: 'pass' });
    // Rebuild hands so the bidder holds exactly `bidderHand` and all 53 cards are still accounted for.
    const rest = FULL_DECK.filter((c) => !bidderHand.includes(c));
    const hands = [rest.slice(0, 6), [...bidderHand], rest.slice(6, 12), rest.slice(12, 18)];
    return { ...g, hands, deck: rest.slice(18) };
  }

  it('requires the bidder to discard down to 6 trump', () => {
    const hand: Card[] = ['AS', 'KS', 'QS', 'JS', 'JC', 'TS', '9S', '2S', 'AH', 'KH', 'QH', 'JH'];
    const g = trumpState(hand);
    expect(requiredDiscards(hand, 'S')).toBe(2);
    expect(reject(g, { type: 'chooseTrump', seat: 1, suit: 'S', discards: [] })).toMatch(
      /exactly 2/,
    );
    expect(reject(g, { type: 'chooseTrump', seat: 1, suit: 'S', discards: ['AH', 'KH'] })).toMatch(
      /only discard trump/,
    );
    const t = must(g, { type: 'chooseTrump', seat: 1, suit: 'S', discards: ['9S', 'TS'] });
    expect(t.hands[1]!.sort()).toEqual(['2S', 'AS', 'JC', 'JS', 'KS', 'QS']);
  });

  it('everyone keeps only trump (incl. off-jack and joker), then dealer refills to 6', () => {
    const hand: Card[] = ['AS', 'KH', 'QH', 'JH', '2D', '3D', '4D', '5D', '6D', '7D', '8D', '9D'];
    let g = trumpState(hand);
    g = must(g, { type: 'chooseTrump', seat: 1, suit: 'S', discards: [] });
    for (const h of g.hands)
      for (const c of h) expect(['S', 'C'].includes(c[1]!) || c === 'JK').toBe(true);
    for (const h of g.hands) for (const c of h) if (c[1] === 'C') expect(c).toBe('JC');
    expect(g.phase).toBe('refill');
    expect(g.turn).toBe(0);
    expect(reject(g, { type: 'refill', seat: 1 })).toMatch(/not your turn/);
    g = must(g, { type: 'refill', seat: 0 });
    expect(g.hands.map((h) => h.length)).toEqual([6, 6, 6, 6]);
    expect(g.phase).toBe('playing');
    expect(g.turn).toBe(1); // bidder leads
  });

  it('reshuffles the discards if the deck runs out during refill', () => {
    const hand: Card[] = ['AH', 'KH', 'QH', 'JH', '2D', '3D', '4D', '5D', '6D', '7D', '8D', '9D'];
    let g = trumpState(hand);
    g = { ...g, deck: g.deck.slice(0, 3) };
    const r = must(g, { type: 'chooseTrump', seat: 1, suit: 'C', discards: [] });
    const filled = must(r, { type: 'refill', seat: 0 });
    expect(filled.hands.map((h) => h.length)).toEqual([6, 6, 6, 6]);
  });
});
