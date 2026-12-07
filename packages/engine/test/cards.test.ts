import { describe, expect, it } from 'vitest';
import {
  FULL_DECK,
  effectiveSuit,
  gameValue,
  isTrump,
  offJackOf,
  sameColorSuit,
  trickValue,
  type Card,
} from '../src/index.js';

describe('deck', () => {
  it('has 53 unique cards including one joker', () => {
    expect(FULL_DECK).toHaveLength(53);
    expect(new Set(FULL_DECK).size).toBe(53);
    expect(FULL_DECK.filter((c) => c === 'JK')).toHaveLength(1);
  });
});

describe('trump', () => {
  it('pairs suits by color', () => {
    expect(sameColorSuit('S')).toBe('C');
    expect(sameColorSuit('C')).toBe('S');
    expect(sameColorSuit('H')).toBe('D');
    expect(sameColorSuit('D')).toBe('H');
    expect(offJackOf('H')).toBe('JD');
  });

  it('treats the joker and off-jack as trump', () => {
    expect(isTrump('JK', 'S')).toBe(true);
    expect(isTrump('JC', 'S')).toBe(true);
    expect(isTrump('JH', 'S')).toBe(false);
    expect(isTrump('2S', 'S')).toBe(true);
    expect(effectiveSuit('JC', 'S')).toBe('S');
    expect(effectiveSuit('QC', 'S')).toBe('C');
  });

  it('ranks trump Joker > A > K > Q > J > off-J > 10 > … > 2', () => {
    const order: Card[] = ['JK', 'AH', 'KH', 'QH', 'JH', 'JD', 'TH', '9H', '3H', '2H'];
    const values = order.map((c) => trickValue(c, 'H', 'H'));
    expect(values).toEqual([...values].sort((a, b) => b - a));
    expect(new Set(values).size).toBe(values.length);
  });

  it('any trump beats the led suit, which beats off-suit', () => {
    expect(trickValue('2H', 'H', 'S')).toBeGreaterThan(trickValue('AS', 'H', 'S'));
    expect(trickValue('3S', 'H', 'S')).toBeGreaterThan(trickValue('AC', 'H', 'S'));
  });
});

describe('game count', () => {
  it('counts 10=10, A=4, K=3, Q=2, J=1, Joker=5', () => {
    expect((['TS', 'AS', 'KS', 'QS', 'JS', 'JK', '9S'] as Card[]).map(gameValue)).toEqual([
      10, 4, 3, 2, 1, 5, 0,
    ]);
  });
});
