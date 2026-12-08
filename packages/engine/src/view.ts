import { type Card, sortHand } from './cards.js';
import { type LegalMoves, legalMoves } from './game.js';
import type {
  BidEntry,
  CompletedTrick,
  GameState,
  HandResult,
  Phase,
  PlayerCount,
  Seat,
  Team,
  Trick,
} from './types.js';
import { teamCount, teamOf } from './types.js';

/** What one player is allowed to see. Never includes other hands, the deck or the kitty. */
export interface PlayerView {
  players: PlayerCount;
  seat: Seat | null;
  phase: Phase;
  handNumber: number;
  dealer: Seat;
  turn: Seat | null;
  hand: Card[];
  handCounts: number[];
  kittyCount: number;
  deckCount: number;
  bids: BidEntry[];
  highBid: GameState['highBid'];
  trump: GameState['trump'];
  trick: Trick | null;
  /** Tricks completed this hand (all cards in them were played face up). */
  tricks: CompletedTrick[];
  /** Tricks taken this hand, indexed by team. */
  tricksWon: number[];
  /** Indexed by team. */
  scores: number[];
  lastHand: HandResult | null;
  winner: Team | 'draw' | null;
  milked: boolean;
  legal: LegalMoves | null;
}

/** Redact the state for `seat` (null = spectator). */
export function viewFor(state: GameState, seat: Seat | null): PlayerView {
  const tricksWon = new Array<number>(teamCount(state.players)).fill(0);
  for (const t of state.tricks) tricksWon[teamOf(t.winner, state.players)]! += 1;
  return {
    players: state.players,
    seat,
    phase: state.phase,
    handNumber: state.handNumber,
    dealer: state.dealer,
    turn: state.turn,
    hand: seat === null ? [] : sortHand(state.hands[seat] ?? [], state.trump),
    handCounts: state.hands.map((h) => h.length),
    kittyCount: state.kitty.length,
    deckCount: state.deck.length,
    bids: state.bids,
    highBid: state.highBid,
    trump: state.trump,
    trick: state.trick,
    tricks: state.tricks,
    tricksWon,
    scores: state.scores,
    lastHand: state.lastHand,
    winner: state.winner,
    milked: state.milked,
    legal: seat === null ? null : legalMoves(state, seat),
  };
}
