import { describe, expect, it } from 'vitest';
import { legalCards } from '../src/index.js';
import { must, playingState, reject } from './helpers.js';

describe('opening lead', () => {
  it('bidder must lead trump on the first trick', () => {
    const g = playingState({
      trump: 'H',
      bidder: 1,
      hands: [[], ['AS', '2H', 'KC'], [], []],
    });
    expect(legalCards(g, 1)).toEqual(['2H']);
    expect(reject(g, { type: 'play', seat: 1, card: 'AS' })).toMatch(/must be trump/);
  });

  it('off-jack and joker count as trump for the opening lead', () => {
    const g = playingState({ trump: 'H', bidder: 1, hands: [[], ['AS', 'JD', 'JK'], [], []] });
    expect(legalCards(g, 1).sort()).toEqual(['JD', 'JK']);
  });

  it('a bidder with no trump may lead anything', () => {
    const g = playingState({ trump: 'H', bidder: 1, hands: [[], ['AS', 'KC'], [], []] });
    expect(legalCards(g, 1).sort()).toEqual(['AS', 'KC']);
  });

  it('later leads are unrestricted', () => {
    const g = playingState({
      trump: 'H',
      bidder: 1,
      tricksPlayed: 1,
      hands: [[], ['AS', '2H'], [], []],
    });
    expect(legalCards(g, 1).sort()).toEqual(['2H', 'AS']);
  });
});

describe('following', () => {
  const base = (hand2: string[]) =>
    must(
      playingState({
        trump: 'H',
        bidder: 1,
        tricksPlayed: 1,
        hands: [['2C'], ['KS'], hand2 as never, ['3C']],
      }),
      { type: 'play', seat: 1, card: 'KS' },
    );

  it('must follow the led suit, but may always trump', () => {
    const g = base(['2S', 'AC', '5H', 'JK']);
    expect(legalCards(g, 2).sort()).toEqual(['2S', '5H', 'JK']);
    expect(reject(g, { type: 'play', seat: 2, card: 'AC' })).toMatch(/follow suit/);
  });

  it('may play anything when void in the led suit', () => {
    const g = base(['AC', '5D']);
    expect(legalCards(g, 2).sort()).toEqual(['5D', 'AC']);
  });

  it('the off-jack does not count as its printed suit', () => {
    // Trump hearts: JD is trump, so holding only JD in diamonds means void in diamonds.
    let g = playingState({
      trump: 'H',
      bidder: 1,
      tricksPlayed: 1,
      hands: [['2C'], ['KD'], ['JD', 'AC'], ['3C']],
    });
    g = must(g, { type: 'play', seat: 1, card: 'KD' });
    expect(legalCards(g, 2).sort()).toEqual(['AC', 'JD']);
  });

  it('when trump (or joker/off-jack) is led, must follow with trump', () => {
    let g = playingState({
      trump: 'H',
      bidder: 1,
      tricksPlayed: 1,
      hands: [['2C'], ['JK'], ['JD', 'AC', '9H'], ['3C']],
    });
    g = must(g, { type: 'play', seat: 1, card: 'JK' });
    expect(legalCards(g, 2).sort()).toEqual(['9H', 'JD']);
  });

  it('rejects playing out of turn or a card not held', () => {
    const g = base(['2S']);
    expect(reject(g, { type: 'play', seat: 3, card: '3C' })).toMatch(/not your turn/);
    expect(reject(g, { type: 'play', seat: 2, card: 'AS' })).toMatch(/don't have/);
  });
});

describe('winning tricks', () => {
  it('highest trump wins, else highest of led suit; winner leads next', () => {
    let g = playingState({
      trump: 'H',
      bidder: 1,
      tricksPlayed: 1,
      hands: [
        ['2H', 'AC'],
        ['KS', '3S'],
        ['AS', '4S'],
        ['QS', '5S'],
      ],
    });
    g = must(g, { type: 'play', seat: 1, card: 'KS' });
    g = must(g, { type: 'play', seat: 2, card: 'AS' });
    g = must(g, { type: 'play', seat: 3, card: 'QS' });
    g = must(g, { type: 'play', seat: 0, card: '2H' });
    expect(g.tricks.at(-1)!.winner).toBe(0);
    expect(g.turn).toBe(0);
    expect(g.trick!.leader).toBe(0);
  });

  it('joker beats the ace of trump; off-jack ranks between J and 10', () => {
    const run = (cards: [string, string, string, string]) => {
      let g = playingState({
        trump: 'S',
        bidder: 0,
        leader: 0,
        tricksPlayed: 1,
        hands: cards.map((c) => [c]) as never,
      });
      for (const s of [0, 1, 2, 3] as const)
        g = must(g, { type: 'play', seat: s, card: cards[s] as never });
      return g.lastHand ? null : g.tricks.at(-1)!.winner;
    };
    expect(run(['AS', 'JK', 'KS', 'QS'])).toBe(1);
    expect(run(['TS', 'JC', '9S', '2S'])).toBe(1);
    expect(run(['TS', 'JC', 'JS', '2S'])).toBe(2);
  });
});
