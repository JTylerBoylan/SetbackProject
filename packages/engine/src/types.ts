import type { Card, Suit } from './cards.js';

/** Seats go clockwise. Partners sit across: seats 0 & 2 are team 0, seats 1 & 3 are team 1. */
export type Seat = 0 | 1 | 2 | 3;
export type Team = 0 | 1;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];
export const TRICKS_PER_HAND = 6;
export const HAND_SIZE = 6;
export const WINNING_SCORE = 21;

export type Phase =
  | 'dealing' // dealer may milk, then deals
  | 'bidding' // one round, starting left of dealer
  | 'trump' // bidder (holding the kitty) names trump and discards
  | 'refill' // dealer refills everyone to 6
  | 'playing' // six tricks
  | 'handOver' // hand scored; waiting to start the next one
  | 'gameOver';

/** A numeric bid, or "out" for 6-and-Out. */
export type Bid = 1 | 2 | 3 | 4 | 5 | 6 | 'out';
export type BidChoice = Bid | 'pass';
export const BIDS: readonly Bid[] = [1, 2, 3, 4, 5, 6, 'out'];

export interface BidEntry {
  seat: Seat;
  bid: BidChoice;
}

export interface Trick {
  leader: Seat;
  /** Indexed by seat; null until that seat plays. */
  cards: (Card | null)[];
}

export interface CompletedTrick {
  leader: Seat;
  winner: Seat;
  /** Indexed by seat. */
  cards: Card[];
}

export type PointName = 'high' | 'low' | 'jack' | 'offJack' | 'joker' | 'game';

export interface PointAward {
  point: PointName;
  team: Team;
  /** The card that earned it (absent for "game"). */
  card?: Card;
}

export interface HandResult {
  handNumber: number;
  dealer: Seat;
  bidder: Seat;
  bid: Bid;
  trump: Suit;
  awards: PointAward[];
  /** Points taken by each team this hand. */
  points: [number, number];
  /** Game-count totals (10s, face cards, joker) per team. */
  gameCount: [number, number];
  /** Did the bidding team make its bid? */
  made: boolean;
  scoresBefore: [number, number];
  scoresAfter: [number, number];
}

export interface GameState {
  rng: number;
  phase: Phase;
  handNumber: number;
  dealer: Seat;
  /** Whose action is awaited; null in handOver / gameOver. */
  turn: Seat | null;
  /** Undealt cards; the next card dealt is deck[0]. */
  deck: Card[];
  /** Cards discarded after trump was named. */
  discards: Card[];
  hands: Card[][];
  kitty: Card[];
  bids: BidEntry[];
  highBid: { seat: Seat; bid: Bid } | null;
  trump: Suit | null;
  trick: Trick | null;
  tricks: CompletedTrick[];
  scores: [number, number];
  lastHand: HandResult | null;
  winner: Team | null;
  milked: boolean;
}

export type Action =
  | { type: 'milk'; seat: Seat }
  | { type: 'deal'; seat: Seat }
  | { type: 'bid'; seat: Seat; bid: BidChoice }
  | { type: 'chooseTrump'; seat: Seat; suit: Suit; discards: Card[] }
  | { type: 'refill'; seat: Seat }
  | { type: 'play'; seat: Seat; card: Card }
  | { type: 'nextHand'; seat: Seat }
  | { type: 'newGame'; seat: Seat };

export type GameEvent =
  | { type: 'milked'; seat: Seat }
  | { type: 'dealt'; seat: Seat }
  | { type: 'bid'; seat: Seat; bid: BidChoice }
  | { type: 'biddingWon'; seat: Seat; bid: Bid }
  | { type: 'trumpChosen'; seat: Seat; suit: Suit }
  | { type: 'refilled'; seat: Seat; reshuffledDiscards: boolean }
  | { type: 'played'; seat: Seat; card: Card }
  | { type: 'trickWon'; seat: Seat; trick: CompletedTrick }
  | { type: 'handScored'; result: HandResult }
  | { type: 'gameWon'; team: Team }
  | { type: 'handStarted'; dealer: Seat; handNumber: number };

export type ActionResult =
  { ok: true; state: GameState; events: GameEvent[] } | { ok: false; error: string };

export function teamOf(seat: Seat): Team {
  return (seat % 2) as Team;
}

export function nextSeat(seat: Seat, step = 1): Seat {
  return ((seat + step) % 4) as Seat;
}

export function bidValue(bid: Bid): number {
  return bid === 'out' ? 7 : bid;
}
