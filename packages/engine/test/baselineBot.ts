import {
  type Card,
  type Suit,
  JOKER,
  SUITS,
  effectiveSuit,
  gameValue,
  isTrump,
  jackOf,
  offJackOf,
  rankOf,
  trickValue,
  trumpStrength,
} from '../src/cards.js';
import { legalBids, legalCards, requiredDiscards } from '../src/game.js';
import { type Action, type BidChoice, type GameState, type Seat, teamOf } from '../src/types.js';

/**
 * A simple heuristic bot. It only ever chooses from the legal moves, so it can never break the rules;
 * it just isn't very clever. Returns null when the seat has nothing to do.
 */
export function baselineBotAction(state: GameState, seat: Seat): Action | null {
  if (state.turn !== seat) return null;
  switch (state.phase) {
    case 'dealing':
      return { type: 'deal', seat };
    case 'bidding':
      return { type: 'bid', seat, bid: chooseBid(state, seat) };
    case 'trump': {
      const hand = state.hands[seat]!;
      const suit = bestSuit(hand).suit;
      return { type: 'chooseTrump', seat, suit, discards: chooseDiscards(hand, suit) };
    }
    case 'refill':
      return { type: 'refill', seat };
    case 'playing':
      return { type: 'play', seat, card: chooseCard(state, seat) };
    default:
      return null;
  }
}

/** Rough estimate of how many points a hand could take with `suit` as trump. */
function estimatePoints(hand: readonly Card[], suit: Suit): number {
  const trumps = hand.filter((c) => isTrump(c, suit));
  let est = 0;
  const ranks = new Set(trumps.map((c) => rankOf(c)));
  if (ranks.has('A')) est += 1;
  else if (ranks.has('K')) est += 0.6;
  if (hand.includes(jackOf(suit))) est += 0.7;
  if (hand.includes(offJackOf(suit))) est += 0.5;
  if (hand.includes(JOKER)) est += 0.7;
  if (ranks.has('2') || ranks.has('3')) est += 0.6;
  if (ranks.has('T')) est += 0.4;
  est += Math.max(0, trumps.length - 2) * 0.35;
  return est;
}

function bestSuit(hand: readonly Card[]): { suit: Suit; estimate: number } {
  let best = { suit: SUITS[0] as Suit, estimate: -1 };
  for (const suit of SUITS) {
    const estimate = estimatePoints(hand, suit);
    if (estimate > best.estimate) best = { suit, estimate };
  }
  return best;
}

function chooseBid(state: GameState, seat: Seat): BidChoice {
  const options = legalBids(state, seat);
  const { estimate } = bestSuit(state.hands[seat]!);
  // The kitty adds roughly one point of value on average.
  const target = Math.min(6, Math.floor(estimate + 0.8));
  const numeric = options.filter(
    (b): b is Exclude<typeof b, 'pass' | 'out'> => typeof b === 'number',
  );
  const partnerHolds = state.highBid !== null && teamOf(state.highBid.seat, 4) === teamOf(seat, 4);
  const affordable = numeric.filter((b) => b <= target);
  if (options.includes('pass') && (affordable.length === 0 || (partnerHolds && target < 4))) {
    return 'pass';
  }
  // Must bid (first bidder) or wants to: take the cheapest affordable bid, or the minimum.
  return affordable[0] ?? numeric[0] ?? options[0]!;
}

function chooseDiscards(hand: readonly Card[], suit: Suit): Card[] {
  const n = requiredDiscards(hand, suit);
  if (n === 0) return [];
  // Drop the weakest trump that carry no game value.
  const trumps = hand
    .filter((c) => isTrump(c, suit))
    .sort((a, b) => keepScore(a, suit) - keepScore(b, suit));
  return trumps.slice(0, n);
}

function keepScore(card: Card, suit: Suit): number {
  return trumpStrength(card, suit) + gameValue(card) * 3;
}

function chooseCard(state: GameState, seat: Seat): Card {
  const legal = legalCards(state, seat);
  const trump = state.trump!;
  const trick = state.trick!;
  const leadCard = trick.cards[trick.leader];
  const byStrength = (cards: Card[], led: Suit) =>
    [...cards].sort((a, b) => trickValue(a, trump, led) - trickValue(b, trump, led));

  if (leadCard === null || leadCard === undefined) {
    // Lead the strongest card we have; trump first.
    const sorted = byStrength(legal, trump);
    return sorted[sorted.length - 1]!;
  }

  const led = effectiveSuit(leadCard, trump);
  const played = trick.cards
    .map((c, s) => ({ c, s: s as Seat }))
    .filter((x): x is { c: Card; s: Seat } => x.c !== null);
  const winning = played.reduce((best, x) =>
    trickValue(x.c, trump, led) > trickValue(best.c, trump, led) ? x : best,
  );
  const sorted = byStrength(legal, led);
  const partnerWinning = teamOf(winning.s, 4) === teamOf(seat, 4);
  if (partnerWinning) {
    // Throw game points to partner if it's safe-ish (last to play), otherwise play low.
    const lastToPlay = played.length === 3;
    if (lastToPlay) {
      const juicy = [...legal]
        .filter((c) => !isTrump(c, trump))
        .sort((a, b) => gameValue(b) - gameValue(a))[0];
      if (juicy && gameValue(juicy) > 0) return juicy;
    }
    return sorted[0]!;
  }
  const winners = sorted.filter(
    (c) => trickValue(c, trump, led) > trickValue(winning.c, trump, led),
  );
  return winners[0] ?? sorted[0]!;
}
