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
  type PlayerCount,
  type PointAward,
  type Seat,
  type Team,
  WINNING_SCORE,
  teamCount,
  teamOf,
  teamsOf,
} from './types.js';

export interface ScoreInput {
  players: PlayerCount;
  handNumber: number;
  dealer: Seat;
  bidder: Seat;
  bid: Bid;
  trump: Suit;
  tricks: CompletedTrick[];
  scores: number[];
}

/** Which team captured each card this hand. */
function capturedBy(tricks: CompletedTrick[], players: PlayerCount): Map<Card, Team> {
  const map = new Map<Card, Team>();
  for (const t of tricks) for (const c of t.cards) map.set(c, teamOf(t.winner, players));
  return map;
}

/**
 * Work out the points for a hand. Every point goes to the team that *captured* the card:
 *   High  – highest natural trump played
 *   Low   – lowest natural trump played
 *   Jack  – jack of trump (if played)
 *   Off-Jack – jack of the same color (if played)
 *   Joker – (if played)
 *   Game  – most game-count among captured cards. A tie involving the bidder's team goes to
 *           the bidder; any other tie (possible with 3 players) is a draw and nobody gets it.
 */
export function awardPoints(
  tricks: CompletedTrick[],
  trump: Suit,
  bidder: Seat,
  players: PlayerCount = 4,
): { awards: PointAward[]; gameCount: number[] } {
  const captured = capturedBy(tricks, players);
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

  const gameCount = new Array<number>(teamCount(players)).fill(0);
  for (const [card, team] of captured) gameCount[team]! += gameValue(card);
  const best = Math.max(...gameCount);
  const leaders = teamsOf(players).filter((t) => gameCount[t] === best);
  const bidderTeam = teamOf(bidder, players);
  const gameTeam = leaders.includes(bidderTeam)
    ? bidderTeam
    : leaders.length === 1
      ? leaders[0]!
      : null;
  if (gameTeam !== null) awards.push({ point: 'game', team: gameTeam });

  return { awards, gameCount };
}

/**
 * Apply a hand's points to the score.
 *  - Bidders who make their bid score everything they took; otherwise they lose the bid amount.
 *  - Everyone else always scores what they took.
 *  - 6-and-Out: taking all 6 points jumps to 21 (or to 0 if the bidder was negative);
 *    anything less costs 21.
 */
export function applyScore(
  scores: number[],
  bidder: Seat,
  bid: Bid,
  points: number[],
  players: PlayerCount = 4,
): { scores: number[]; made: boolean } {
  const bt = teamOf(bidder, players);
  const next = [...scores];
  for (const t of teamsOf(players)) if (t !== bt) next[t]! += points[t]!;

  if (bid === 'out') {
    const made = points[bt] === 6;
    next[bt] = made ? (scores[bt]! < 0 ? 0 : WINNING_SCORE) : scores[bt]! - WINNING_SCORE;
    return { scores: next, made };
  }

  const made = points[bt]! >= bid;
  next[bt] = made ? scores[bt]! + points[bt]! : scores[bt]! - bid;
  return { scores: next, made };
}

export function scoreHand(input: ScoreInput): HandResult {
  const { players } = input;
  const { awards, gameCount } = awardPoints(input.tricks, input.trump, input.bidder, players);
  const points = new Array<number>(teamCount(players)).fill(0);
  for (const a of awards) points[a.team]! += 1;
  const { scores, made } = applyScore(input.scores, input.bidder, input.bid, points, players);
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

/**
 * Has anyone won? First to 21 wins. If more than one team reaches 21 on the same hand:
 *  - 4 players: the dealer's team goes out.
 *  - 3 players: the bidder goes out if they reached 21; otherwise the higher score wins, and an
 *    exact tie is a draw.
 */
export function gameWinner(
  scores: number[],
  dealer: Seat,
  bidder: Seat,
  players: PlayerCount = 4,
): Team | 'draw' | null {
  const reached = teamsOf(players).filter((t) => scores[t]! >= WINNING_SCORE);
  if (reached.length === 0) return null;
  if (reached.length === 1) return reached[0]!;
  if (players === 4) return teamOf(dealer, players);
  const bt = teamOf(bidder, players);
  if (reached.includes(bt)) return bt;
  const top = Math.max(...reached.map((t) => scores[t]!));
  const leaders = reached.filter((t) => scores[t] === top);
  return leaders.length === 1 ? leaders[0]! : 'draw';
}
