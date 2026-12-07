import {
  type Card,
  type Suit,
  JOKER,
  gameValue,
  isNaturalTrump,
  jackOf,
  offJackOf,
  rankIndex,
} from './cards.js';
import {
  type Bid,
  type CompletedTrick,
  type HandResult,
  type PointAward,
  type Seat,
  type Team,
  WINNING_SCORE,
  teamOf,
} from './types.js';

export interface ScoreInput {
  handNumber: number;
  dealer: Seat;
  bidder: Seat;
  bid: Bid;
  trump: Suit;
  tricks: CompletedTrick[];
  scores: [number, number];
}

/** Which team captured each card this hand. */
function capturedBy(tricks: CompletedTrick[]): Map<Card, Team> {
  const map = new Map<Card, Team>();
  for (const t of tricks) for (const c of t.cards) map.set(c, teamOf(t.winner));
  return map;
}

/**
 * Work out the points for a hand. Every point goes to the team that *captured* the card:
 *   High  – highest natural trump played
 *   Low   – lowest natural trump played
 *   Jack  – jack of trump (if played)
 *   Off-Jack – jack of the same color (if played)
 *   Joker – (if played)
 *   Game  – most game-count among captured cards; a tie goes to the bidder's team
 */
export function awardPoints(
  tricks: CompletedTrick[],
  trump: Suit,
  bidder: Seat,
): { awards: PointAward[]; gameCount: [number, number] } {
  const captured = capturedBy(tricks);
  const awards: PointAward[] = [];

  const naturals = [...captured.keys()]
    .filter((c) => isNaturalTrump(c, trump))
    .sort((a, b) => rankIndex(a) - rankIndex(b));
  const low = naturals[0];
  const high = naturals[naturals.length - 1];
  if (high !== undefined) awards.push({ point: 'high', team: captured.get(high)!, card: high });
  if (low !== undefined) awards.push({ point: 'low', team: captured.get(low)!, card: low });

  const specials: [PointAward['point'], Card][] = [
    ['jack', jackOf(trump)],
    ['offJack', offJackOf(trump)],
    ['joker', JOKER],
  ];
  for (const [point, card] of specials) {
    const team = captured.get(card);
    if (team !== undefined) awards.push({ point, team, card });
  }

  const gameCount: [number, number] = [0, 0];
  for (const [card, team] of captured) gameCount[team] += gameValue(card);
  const gameTeam: Team =
    gameCount[0] > gameCount[1] ? 0 : gameCount[1] > gameCount[0] ? 1 : teamOf(bidder);
  awards.push({ point: 'game', team: gameTeam });

  return { awards, gameCount };
}

/**
 * Apply a hand's points to the score.
 *  - Bidders who make their bid score everything they took; otherwise they lose the bid amount.
 *  - Defenders always score what they took.
 *  - 6-and-Out: taking all 6 points jumps to 21 (or to 0 if the team was negative);
 *    anything less costs 21.
 */
export function applyScore(
  scores: [number, number],
  bidder: Seat,
  bid: Bid,
  points: [number, number],
): { scores: [number, number]; made: boolean } {
  const bt = teamOf(bidder);
  const dt = (1 - bt) as Team;
  const next: [number, number] = [...scores];

  if (bid === 'out') {
    const made = points[bt] === 6;
    if (made) {
      next[bt] = scores[bt] < 0 ? 0 : WINNING_SCORE;
    } else {
      next[bt] = scores[bt] - WINNING_SCORE;
      next[dt] = scores[dt] + points[dt];
    }
    return { scores: next, made };
  }

  const made = points[bt] >= bid;
  next[bt] = made ? scores[bt] + points[bt] : scores[bt] - bid;
  next[dt] = scores[dt] + points[dt];
  return { scores: next, made };
}

export function scoreHand(input: ScoreInput): HandResult {
  const { awards, gameCount } = awardPoints(input.tricks, input.trump, input.bidder);
  const points: [number, number] = [0, 0];
  for (const a of awards) points[a.team] += 1;
  const { scores, made } = applyScore(input.scores, input.bidder, input.bid, points);
  return {
    handNumber: input.handNumber,
    dealer: input.dealer,
    bidder: input.bidder,
    bid: input.bid,
    trump: input.trump,
    awards,
    points,
    gameCount,
    made,
    scoresBefore: input.scores,
    scoresAfter: scores,
  };
}
