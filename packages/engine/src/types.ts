import type { Card, Suit } from './cards.js';

/**
 * Seats go clockwise. With 4 players, partners sit across: seats 0 & 2 are team 0 and seats
 * 1 & 3 are team 1. With 3 players (seats 0–2) everyone plays alone: each seat is its own team.
 */
export type Seat = 0 | 1 | 2 | 3;
export type Team = 0 | 1 | 2;
export type PlayerCount = 3 | 4;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];
export const TRICKS_PER_HAND = 6;
/** Cards held during play (and after the refill). */
export const HAND_SIZE = 6;
export const WINNING_SCORE = 21;

/** Cards dealt to each player, and to the kitty: 6 with four players, 8 with three. */
export function dealSize(players: PlayerCount): number {
  return players === 3 ? 8 : 6;
}

export function seatsOf(players: PlayerCount): Seat[] {
  return SEATS.slice(0, players);
}

export function teamCount(players: PlayerCount): number {
  return players === 3 ? 3 : 2;
}

export function teamsOf(players: PlayerCount): Team[] {
  return players === 3 ? [0, 1, 2] : [0, 1];
}

export function teamOf(seat: Seat, players: PlayerCount): Team {
  return (players === 3 ? seat : seat % 2) as Team;
}

export function nextSeat(seat: Seat, players: PlayerCount, step = 1): Seat {
  return ((seat + step) % players) as Seat;
}

export type Phase =
  | 'dealing' // dealer may milk, then deals
  | 'bidding' // one round, starting left of dealer
  | 'trump' // bidder (holding the kitty) names trump and discards
  | 'discard' // (3 players) anyone else left holding more than 6 trump drops the extras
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
  /** Points taken by each team this hand (indexed by team). */
  points: number[];
  /** Game-count totals (10s, face cards, joker) per team. */
  gameCount: number[];
  /** Did the bidding team make its bid? */
  made: boolean;
  scoresBefore: number[];
  scoresAfter: number[];
}

export interface GameState {
  players: PlayerCount;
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
  /** Indexed by team. */
  scores: number[];
  lastHand: HandResult | null;
  /** Set when the game is over: the winning team, or 'draw' (3 players only). */
  winner: Team | 'draw' | null;
  milked: boolean;
}

export type Action =
  | { type: 'milk'; seat: Seat }
  | { type: 'deal'; seat: Seat }
  | { type: 'bid'; seat: Seat; bid: BidChoice }
  | { type: 'chooseTrump'; seat: Seat; suit: Suit; discards: Card[] }
  | { type: 'discard'; seat: Seat; cards: Card[] }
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
  | { type: 'discarded'; seat: Seat; count: number }
  | { type: 'refilled'; seat: Seat; reshuffledDiscards: boolean }
  | { type: 'played'; seat: Seat; card: Card }
  | { type: 'trickWon'; seat: Seat; trick: CompletedTrick }
  | { type: 'handScored'; result: HandResult }
  | { type: 'gameWon'; team: Team }
  | { type: 'gameDrawn' }
  | { type: 'handStarted'; dealer: Seat; handNumber: number };

export type ActionResult =
  { ok: true; state: GameState; events: GameEvent[] } | { ok: false; error: string };

export function bidValue(bid: Bid): number {
  return bid === 'out' ? 7 : bid;
}
