import { describe, expect, it } from 'vitest';
import {
  type Action,
  type Card,
  type GameState,
  type Seat,
  type Team,
  applyAction,
  botAction,
  createGame,
  estimatePoints,
  legalCards,
  teamOf,
} from '../src/index.js';
import { baselineBotAction } from './baselineBot.js';
import { playingState } from './helpers.js';

type Policy = (s: GameState, seat: Seat) => Action | null;

/** Play a whole game; team 0 uses `a`, team 1 uses `b`. Returns the winning team. */
function play(seed: number, a: Policy, b: Policy): Team | 'draw' {
  let g = createGame({ seed });
  for (let i = 0; i < 50_000; i++) {
    if (g.phase === 'gameOver') return g.winner!;
    const action: Action | null =
      g.phase === 'handOver'
        ? { type: 'nextHand', seat: 0 }
        : (teamOf(g.turn!, 4) === 0 ? a : b)(g, g.turn!);
    const r = applyAction(g, action!);
    if (!r.ok) throw new Error(r.error);
    g = r.state;
  }
  throw new Error('game did not finish');
}

describe('bot strength', () => {
  it('the bot beats the old baseline bot', () => {
    const GAMES = 300;
    let wins = 0;
    for (let seed = 0; seed < GAMES; seed++) {
      // Alternate which team the new bot plays, so seat order can't skew the result.
      const newIsTeam0 = seed % 2 === 0;
      const w = newIsTeam0
        ? play(seed, botAction, baselineBotAction)
        : play(seed, baselineBotAction, botAction);
      if ((w === 0) === newIsTeam0) wins++;
    }
    const rate = wins / GAMES;
    console.log(`new bot won ${(rate * 100).toFixed(1)}% of ${GAMES} games vs the baseline`);
    expect(rate).toBeGreaterThan(0.55);
  });
});

describe('bot judgement', () => {
  it('values the Joker, Ace and Jacks', () => {
    expect(estimatePoints(['JK', 'AS', 'JS', 'JC', '2S', '7S'], 'S')).toBeGreaterThan(4);
    expect(estimatePoints(['5H', '6H', '7C', '8D', '9D', 'TC'], 'S')).toBeLessThan(0.5);
  });

  it('feeds the off-jack to a partner whose card cannot be beaten', () => {
    // Trump spades. Partner (seat 2) led the Joker; seat 3 has played; seat 0 is last.
    let g = playingState({
      trump: 'S',
      bidder: 2,
      leader: 2,
      tricksPlayed: 1,
      hands: [['JC', '4S', '9H'], ['3D'], ['JK'], ['5S']],
    });
    for (const [seat, card] of [
      [2, 'JK'],
      [3, '5S'],
    ] as [Seat, Card][]) {
      const r = applyAction(g, { type: 'play', seat, card });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
    }
    // Seat 1 hasn't played but is after seat 0? No: order is 2,3,0,1 — seat 1 (opponent) follows.
    // Partner's Joker is still unbeatable, so the off-jack is a safe gift.
    expect(botAction(g, 0)).toEqual({ type: 'play', seat: 0, card: 'JC' });
  });

  it('wins a trick holding points as cheaply as possible when last to play', () => {
    // Trump hearts. Opponent seat 1 led TC (10 game points); seat 0 is last with KC and AC.
    let g = playingState({
      trump: 'H',
      bidder: 1,
      leader: 1,
      tricksPlayed: 1,
      hands: [['KC', 'AC', '3H'], ['TC'], ['2C'], ['4C']],
    });
    for (const [seat, card] of [
      [1, 'TC'],
      [2, '2C'],
      [3, '4C'],
    ] as [Seat, Card][]) {
      const r = applyAction(g, { type: 'play', seat, card });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
    }
    expect(legalCards(g, 0)).toContain('KC');
    expect(botAction(g, 0)).toEqual({ type: 'play', seat: 0, card: 'KC' });
  });
});
