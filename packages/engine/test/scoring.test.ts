import { describe, expect, it } from 'vitest';
import {
  type Card,
  type CompletedTrick,
  type Seat,
  applyScore,
  awardPoints,
  scoreHand,
  gameWinner,
} from '../src/index.js';

/** A trick won by `winner` containing `cards` (seat order doesn't matter for scoring). */
const won = (winner: Seat, cards: Card[]): CompletedTrick => ({ leader: winner, winner, cards });
const pointsOf = (awards: ReturnType<typeof awardPoints>['awards']) =>
  Object.fromEntries(awards.map((a) => [a.point, a.team]));

describe('awarding points (trump = spades)', () => {
  it('every point goes to the team that captured the card', () => {
    const { awards } = awardPoints(
      [
        won(0, ['AS', '3H', '4H', '5H']), // team 0 captures high
        won(1, ['2S', '6H', '7H', '8H']), // team 1 captures low (even though... whoever played it)
        won(3, ['JS', 'JC', 'JK', '9H']), // team 1 captures jack, off-jack, joker
      ],
      'S',
      0,
    );
    expect(pointsOf(awards)).toEqual({ high: 0, low: 1, jack: 1, offJack: 1, joker: 1, game: 1 });
  });

  it('Jack / Off-Jack / Joker are only awarded if played', () => {
    const { awards } = awardPoints([won(0, ['AS', '2S', '3H', '4H'])], 'S', 0);
    expect(awards.map((a) => a.point)).toEqual(['high', 'low', 'game']);
  });

  it('High and Low can be the same card (two points)', () => {
    const { awards } = awardPoints([won(2, ['5S', '3H', '4H', '6H'])], 'S', 1);
    expect(awards.filter((a) => a.team === 0).map((a) => a.point)).toEqual(['high', 'low']);
  });

  it('the off-jack and joker are never High or Low', () => {
    const { awards } = awardPoints([won(0, ['JC', 'JK', '5S', '3H'])], 'S', 0);
    const high = awards.find((a) => a.point === 'high')!;
    const low = awards.find((a) => a.point === 'low')!;
    expect(high.card).toBe('5S');
    expect(low.card).toBe('5S');
  });

  it('Game: higher count wins, joker counts 5', () => {
    const r = awardPoints(
      [won(0, ['TS', '2H', '3H', '4H']), won(1, ['AS', 'KC', 'JK', '2C'])],
      'S',
      0,
    );
    expect(r.gameCount).toEqual([10, 12]);
    expect(pointsOf(r.awards).game).toBe(1);
  });

  it('Game tie goes to the bidder’s team', () => {
    const tricks = [won(0, ['TS', '2H', '3H', '4H']), won(1, ['TC', '5H', '6H', '7H'])];
    expect(pointsOf(awardPoints(tricks, 'S', 1).awards).game).toBe(1);
    expect(pointsOf(awardPoints(tricks, 'S', 2).awards).game).toBe(0);
  });

  it('a whole hand gives a Game tie to the bidders even when the other team dealt', () => {
    const tricks = [won(0, ['TS', '2H', '3H', '4H']), won(1, ['TC', '5H', '6H', '7H'])];
    const r = scoreHand({
      players: 4,
      handNumber: 1,
      dealer: 1,
      bidder: 0,
      bid: 2,
      trump: 'S',
      tricks,
      scores: [0, 0],
    });
    expect(r.awards.find((a) => a.point === 'game')!.team).toBe(0);
  });
});

describe('applying the score', () => {
  it('bidders who make it score everything they took; defenders always score', () => {
    expect(applyScore([5, 5], 0, 3, [4, 2])).toEqual({ scores: [9, 7], made: true });
    expect(applyScore([5, 5], 1, 2, [4, 2])).toEqual({ scores: [9, 7], made: true });
  });

  it('bidders who miss are set back by the bid', () => {
    expect(applyScore([5, 5], 0, 4, [3, 3])).toEqual({ scores: [1, 8], made: false });
    expect(applyScore([0, 0], 3, 5, [2, 4])).toEqual({ scores: [2, -5], made: false });
  });

  it('6-and-Out made jumps to 21', () => {
    expect(applyScore([7, 15], 0, 'out', [6, 0])).toEqual({ scores: [21, 15], made: true });
  });

  it('6-and-Out made while negative resets to 0', () => {
    expect(applyScore([-4, 15], 0, 'out', [6, 0])).toEqual({ scores: [0, 15], made: true });
  });

  it('6-and-Out missed costs 21; defenders score their points', () => {
    expect(applyScore([7, 15], 1, 'out', [1, 5])).toEqual({ scores: [8, -6], made: false });
  });
});

describe('winning the game', () => {
  it('first to 21 wins', () => {
    expect(gameWinner([21, 3], 1, 1)).toBe(0);
    expect(gameWinner([20, 22], 0, 0)).toBe(1);
    expect(gameWinner([20, 20], 0, 0)).toBeNull();
  });

  it('dealer goes out when both teams reach 21, even with fewer points', () => {
    expect(gameWinner([21, 25], 0, 0)).toBe(0);
    expect(gameWinner([25, 21], 3, 3)).toBe(1);
  });
});
