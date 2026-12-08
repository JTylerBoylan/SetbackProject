import {
  type Card,
  type Suit,
  FULL_DECK,
  JOKER,
  SUITS,
  effectiveSuit,
  gameValue,
  isNaturalTrump,
  isTrump,
  jackOf,
  offJackOf,
  rankOf,
  trickValue,
  trumpStrength,
} from './cards.js';
import { legalBids, legalCards, requiredDiscards } from './game.js';
import {
  type Action,
  type Bid,
  type BidChoice,
  type GameState,
  type Seat,
  bidValue,
  nextSeat,
  teamOf,
} from './types.js';

/**
 * The table bot. It only chooses from the legal moves, so it can never break the rules, and it
 * only *looks* at what a person in that seat could know: its own hand, the bids, and the cards
 * played so far. It never peeks at other hands, the kitty or the deck.
 */
export function botAction(state: GameState, seat: Seat): Action | null {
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
    case 'discard':
      return { type: 'discard', seat, cards: chooseDiscards(state.hands[seat]!, state.trump!) };
    case 'refill':
      return { type: 'refill', seat };
    case 'playing':
      return { type: 'play', seat, card: chooseCard(state, seat) };
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Bidding                                                             */
/* ------------------------------------------------------------------ */

/**
 * Expected points this hand could take with `suit` as trump, from the cards alone.
 * Holding the Joker or the Ace makes its point nearly certain (only the Joker beats the Ace);
 * Jacks and the 2 are likelier the more trump there is to protect them.
 */
export function estimatePoints(hand: readonly Card[], suit: Suit): number {
  const trumps = hand.filter((c) => isTrump(c, suit));
  const ranks = new Set(trumps.filter((c) => isNaturalTrump(c, suit)).map((c) => rankOf(c)));
  const length = trumps.length;
  const support = Math.min(1, length / 4); // more trump = jacks/low are better protected
  let est = 0;
  if (hand.includes(JOKER)) est += 0.95;
  if (ranks.has('A')) est += 0.9;
  else if (ranks.has('K')) est += 0.55;
  else if (ranks.has('Q')) est += 0.3;
  if (hand.includes(jackOf(suit))) est += 0.45 + 0.4 * support;
  if (hand.includes(offJackOf(suit))) est += 0.35 + 0.4 * support;
  if (ranks.has('2')) est += 0.55 + 0.25 * support;
  else if (ranks.has('3')) est += 0.3 + 0.2 * support;
  // Game: tens and long trump win the count more often.
  est += Math.min(0.9, 0.15 * Math.max(0, length - 1) + (ranks.has('T') ? 0.3 : 0));
  return est;
}

export function bestSuit(hand: readonly Card[]): { suit: Suit; estimate: number } {
  let best = { suit: SUITS[0] as Suit, estimate: -1 };
  for (const suit of SUITS) {
    const estimate = estimatePoints(hand, suit);
    if (estimate > best.estimate) best = { suit, estimate };
  }
  return best;
}

/** Could this hand go for 6-and-Out? Needs every point card it can hold, and length. */
function shootsTheMoon(hand: readonly Card[], suit: Suit): boolean {
  const has = (c: Card) => hand.includes(c);
  const trumps = hand.filter((c) => isTrump(c, suit));
  return (
    has(JOKER) &&
    has(`A${suit}`) &&
    has(jackOf(suit)) &&
    has(offJackOf(suit)) &&
    (has(`2${suit}`) || has(`3${suit}`)) &&
    trumps.length >= 6
  );
}

/**
 * What the 8-card kitty (and the refill) adds to a 3-player bidder's hand, in points. Tuned by
 * simulation: against two bots using 0.6, a bot using 2.2 won 52% of games instead of a third;
 * above 2.2 nothing improves.
 */
export const KITTY_BONUS_3P = 2.2;

function chooseBid(state: GameState, seat: Seat): BidChoice {
  const options = legalBids(state, seat);
  const hand = state.hands[seat]!;
  const { suit, estimate } = bestSuit(hand);
  if (options.includes('out') && shootsTheMoon(hand, suit)) return 'out';

  // The kitty is worth roughly half a point to the bidder (more with 3 players, where it holds
  // 8 cards); a partner usually helps a little too. With 3 players there is no partner.
  const solo = state.players === 3;
  const value = estimate + (solo ? KITTY_BONUS_3P : 0.5 + 0.3);
  const numeric = options.filter((b): b is Exclude<Bid, 'out'> => typeof b === 'number');
  const high = state.highBid;
  const partnerHolds =
    high !== null && teamOf(high.seat, state.players) === teamOf(seat, state.players);
  const isDealer = seat === state.dealer;

  let target = Math.min(5, Math.floor(value));
  if (partnerHolds) target = value >= bidValue(high.bid) + 2 ? target : 0;
  // Last to bid: steal a cheap bid from the opponents if the hand is close.
  if (isDealer && high && !partnerHolds) target = Math.max(target, Math.floor(value + 0.4));

  const choice = numeric.filter((b) => b <= Math.min(5, target)).at(0);
  if (choice !== undefined && target >= 2) return choice;
  if (!options.includes('pass')) return numeric[0] ?? options[0]!; // first bidder must bid
  return 'pass';
}

function chooseDiscards(hand: readonly Card[], suit: Suit): Card[] {
  const n = requiredDiscards(hand, suit);
  if (n === 0) return [];
  const trumps = hand
    .filter((c) => isTrump(c, suit))
    .sort((a, b) => keepValue(a, suit) - keepValue(b, suit));
  return trumps.slice(0, n);
}

/** How much the bidder wants to keep a trump card. */
function keepValue(card: Card, suit: Suit): number {
  let v = trumpStrength(card, suit);
  if (card === JOKER || card === jackOf(suit) || card === offJackOf(suit)) v += 100;
  const r = rankOf(card);
  if (r === '2' || r === '3') v += 40; // a likely Low point
  v += gameValue(card) * 3;
  return v;
}

/* ------------------------------------------------------------------ */
/* Card play                                                           */
/* ------------------------------------------------------------------ */

/** Point cards worth protecting (or grabbing). */
function isPointCard(card: Card, trump: Suit): boolean {
  if (card === JOKER || card === jackOf(trump) || card === offJackOf(trump)) return true;
  return isNaturalTrump(card, trump) && (rankOf(card) === '2' || rankOf(card) === 'A');
}

/** How costly it is to give this card away (higher = keep it). */
function dumpCost(card: Card, trump: Suit): number {
  let cost = gameValue(card) * 4;
  if (isTrump(card, trump)) cost += 20 + trumpStrength(card, trump);
  if (isPointCard(card, trump)) cost += 100;
  return cost;
}

/** Cards a person in this seat has seen: own hand plus everything played. */
function seenCards(state: GameState, seat: Seat): Set<Card> {
  const seen = new Set<Card>(state.hands[seat]);
  for (const t of state.tricks) for (const c of t.cards) seen.add(c);
  for (const c of state.trick?.cards ?? []) if (c) seen.add(c);
  return seen;
}

/** Trump that could still be out there, in someone else's hand. */
function unseenTrump(state: GameState, seat: Seat): Card[] {
  const trump = state.trump!;
  const seen = seenCards(state, seat);
  return FULL_DECK.filter((c) => isTrump(c, trump) && !seen.has(c));
}

/** No unseen trump can beat this card. */
function isMaster(card: Card, state: GameState, seat: Seat): boolean {
  const trump = state.trump!;
  if (!isTrump(card, trump)) return false;
  const s = trumpStrength(card, trump);
  return unseenTrump(state, seat).every((c) => trumpStrength(c, trump) < s);
}

function chooseCard(state: GameState, seat: Seat): Card {
  const legal = legalCards(state, seat);
  if (legal.length === 1) return legal[0]!;
  const trump = state.trump!;
  const trick = state.trick!;
  const leadCard = trick.cards[trick.leader];
  const cheapest = (cards: Card[]) =>
    [...cards].sort((a, b) => dumpCost(a, trump) - dumpCost(b, trump))[0]!;

  /* ---- Leading ---- */
  if (leadCard === null || leadCard === undefined) {
    const myTrump = legal.filter((c) => isTrump(c, trump));
    const masters = myTrump
      .filter((c) => isMaster(c, state, seat))
      .sort((a, b) => trumpStrength(b, trump) - trumpStrength(a, trump));
    const trumpStillOut = unseenTrump(state, seat).length > 0;
    const weBid = teamOf(state.highBid!.seat, state.players) === teamOf(seat, state.players);
    // Pull trump with a sure winner while opponents may still hold point cards.
    if (masters.length && trumpStillOut && (weBid || masters.length >= 2)) return masters[0]!;
    const nonTrump = legal.filter((c) => !isTrump(c, trump));
    if (nonTrump.length) {
      // Lead an off-suit ace (likely wins game count) or else the cheapest card.
      const ace = nonTrump.find((c) => rankOf(c) === 'A');
      return ace ?? cheapest(nonTrump);
    }
    if (masters.length) return masters[0]!;
    return cheapest(myTrump);
  }

  /* ---- Following ---- */
  const led = effectiveSuit(leadCard, trump);
  const played = trick.cards
    .map((c, s) => ({ c, s: s as Seat }))
    .filter((x): x is { c: Card; s: Seat } => x.c !== null);
  const winning = played.reduce((best, x) =>
    trickValue(x.c, trump, led) > trickValue(best.c, trump, led) ? x : best,
  );
  const { players } = state;
  const lastToPlay = played.length === players - 1;
  // Players after me who haven't played yet.
  const after: Seat[] = [];
  for (let s = nextSeat(seat, players); s !== trick.leader; s = nextSeat(s, players)) after.push(s);
  const opponentsAfter = after.some((s) => teamOf(s, players) !== teamOf(seat, players));

  const value = (c: Card) => trickValue(c, trump, led);
  const winsNow = legal.filter((c) => value(c) > value(winning.c));
  /** Will this card hold up against the players still to come? */
  const safe = (c: Card) => lastToPlay || !opponentsAfter || isMaster(c, state, seat);

  if (teamOf(winning.s, players) === teamOf(seat, players)) {
    const partnerSafe = lastToPlay || !opponentsAfter || isMaster(winning.c, state, seat);
    if (partnerSafe) {
      // Feed partner points: game count, the 2 of trump (Low), even the off-jack.
      const gifts = legal
        .filter(
          (c) =>
            !(
              isTrump(c, trump) &&
              trumpStrength(c, trump) > trumpStrength(`2${trump}`, trump) &&
              !isPointCard(c, trump)
            ),
        )
        .filter((c) => c !== JOKER && c !== `A${trump}`)
        .sort((a, b) => giftValue(b, trump) - giftValue(a, trump));
      if (gifts[0] && giftValue(gifts[0], trump) > 0) return gifts[0];
    }
    return cheapest(legal);
  }

  // An opponent is winning.
  const pointsInTrick = played.some((x) => isPointCard(x.c, trump) || gameValue(x.c) >= 10);
  const safeWinners = winsNow.filter(safe).sort((a, b) => dumpCost(a, trump) - dumpCost(b, trump));
  if (safeWinners.length) {
    const w = safeWinners[0]!;
    // Don't spend a point card on a worthless trick unless it's a sure thing anyway.
    if (pointsInTrick || !isPointCard(w, trump) || lastToPlay || w === JOKER) return w;
  }
  if (winsNow.length && pointsInTrick) {
    // Risky, but worth trying to save the points.
    return winsNow.sort((a, b) => value(b) - value(a))[0]!;
  }
  return cheapest(legal);
}

/** How good a card is to hand to a partner who will win the trick. */
function giftValue(card: Card, trump: Suit): number {
  if (card === offJackOf(trump) || card === jackOf(trump)) return 30;
  if (isNaturalTrump(card, trump) && rankOf(card) === '2') return 25;
  return gameValue(card) * 2;
}
