import {
  type Card,
  type Suit,
  FULL_DECK,
  SUITS,
  effectiveSuit,
  isTrump,
  trickValue,
} from './cards.js';
import { randomInt, seedRng, shuffle } from './rng.js';
import { gameWinner, scoreHand } from './scoring.js';
import {
  type Action,
  type ActionResult,
  type BidChoice,
  type GameEvent,
  type GameState,
  type PlayerCount,
  type Seat,
  BIDS,
  HAND_SIZE,
  TRICKS_PER_HAND,
  bidValue,
  dealSize,
  nextSeat,
  seatsOf,
  teamCount,
} from './types.js';

export interface NewGameOptions {
  seed: number;
  /** Force the first dealer (otherwise chosen at random). */
  dealer?: Seat;
  /** 4 (two teams of two, the default) or 3 (everyone for themselves). */
  players?: PlayerCount;
}

/** A fresh game, waiting for the first dealer to deal. */
export function createGame({ seed, dealer, players = 4 }: NewGameOptions): GameState {
  if (players !== 3 && players !== 4) throw new Error('A game needs 3 or 4 players.');
  let rng = seedRng(seed);
  let firstDealer = dealer;
  if (firstDealer !== undefined && firstDealer >= players) throw new Error('Invalid dealer.');
  if (firstDealer === undefined) {
    const r = randomInt(rng, players);
    rng = r.rng;
    firstDealer = r.value as Seat;
  }
  const base: GameState = {
    players,
    rng,
    phase: 'dealing',
    handNumber: 0,
    dealer: firstDealer,
    turn: firstDealer,
    deck: [],
    discards: [],
    hands: emptyHands(players),
    kitty: [],
    bids: [],
    highBid: null,
    trump: null,
    trick: null,
    tricks: [],
    scores: zeroScores(players),
    lastHand: null,
    winner: null,
    milked: false,
  };
  return startHand(base, firstDealer);
}

const emptyHands = (players: PlayerCount): Card[][] => seatsOf(players).map(() => []);
const zeroScores = (players: PlayerCount): number[] =>
  new Array<number>(teamCount(players)).fill(0);
const emptyTrick = (leader: Seat, players: PlayerCount) => ({
  leader,
  cards: new Array<Card | null>(players).fill(null),
});

function startHand(state: GameState, dealer: Seat): GameState {
  const shuffled = shuffle(FULL_DECK, state.rng);
  return {
    ...state,
    rng: shuffled.rng,
    phase: 'dealing',
    handNumber: state.handNumber + 1,
    dealer,
    turn: dealer,
    deck: shuffled.value,
    discards: [],
    hands: emptyHands(state.players),
    kitty: [],
    bids: [],
    highBid: null,
    trump: null,
    trick: null,
    tricks: [],
    milked: false,
  };
}

/* ------------------------------------------------------------------ */
/* Legal moves                                                         */
/* ------------------------------------------------------------------ */

/** How many trump cards must be discarded from this hand if `suit` is trump (keeping 6). */
export function requiredDiscards(hand: readonly Card[], suit: Suit): number {
  return Math.max(0, hand.filter((c) => isTrump(c, suit)).length - HAND_SIZE);
}

/** Bids the seat may make right now (empty if it isn't their turn to bid). */
export function legalBids(state: GameState, seat: Seat): BidChoice[] {
  if (state.phase !== 'bidding' || state.turn !== seat) return [];
  const floor = state.highBid ? bidValue(state.highBid.bid) : 0;
  const bids: BidChoice[] = BIDS.filter((b) => bidValue(b) > floor);
  // The first bidder may not pass, so somebody always holds the bid.
  if (state.highBid !== null) bids.push('pass');
  return bids;
}

/** Cards the seat may play right now (empty if it isn't their turn to play). */
export function legalCards(state: GameState, seat: Seat): Card[] {
  if (state.phase !== 'playing' || state.turn !== seat || !state.trick || !state.trump) return [];
  const hand = state.hands[seat] ?? [];
  const trump = state.trump;
  const trumps = hand.filter((c) => isTrump(c, trump));
  const leadCard = state.trick.cards[state.trick.leader];

  // Leading.
  if (leadCard === null || leadCard === undefined) {
    // The bidder's opening lead must be trump (if they hold any).
    const isOpeningLead = state.tricks.length === 0 && seat === state.highBid?.seat;
    if (isOpeningLead && trumps.length > 0) return trumps;
    return [...hand];
  }

  // Following.
  const led = effectiveSuit(leadCard, trump);
  if (led === trump) return trumps.length > 0 ? trumps : [...hand];
  const following = hand.filter((c) => effectiveSuit(c, trump) === led);
  // Trump may always be played, even when holding the led suit.
  if (following.length > 0) return [...following, ...trumps];
  return [...hand];
}

export interface LegalMoves {
  milk: boolean;
  deal: boolean;
  bids: BidChoice[];
  /** True when this seat must name trump (see requiredDiscards for each suit). */
  chooseTrump: boolean;
  /** How many extra trump this seat must drop now (0 if none). */
  discard: number;
  refill: boolean;
  cards: Card[];
  nextHand: boolean;
  newGame: boolean;
}

export function legalMoves(state: GameState, seat: Seat): LegalMoves {
  const isTurn = state.turn === seat;
  return {
    milk: state.phase === 'dealing' && isTurn,
    deal: state.phase === 'dealing' && isTurn,
    bids: legalBids(state, seat),
    chooseTrump: state.phase === 'trump' && isTurn,
    discard:
      state.phase === 'discard' && isTurn
        ? requiredDiscards(state.hands[seat] ?? [], state.trump!)
        : 0,
    refill: state.phase === 'refill' && isTurn,
    cards: legalCards(state, seat),
    nextHand: state.phase === 'handOver',
    newGame: state.phase === 'gameOver',
  };
}

/* ------------------------------------------------------------------ */
/* Reducer                                                             */
/* ------------------------------------------------------------------ */

const fail = (error: string): ActionResult => ({ ok: false, error });
const ok = (state: GameState, events: GameEvent[]): ActionResult => ({ ok: true, state, events });

/**
 * Apply an action. Pure: never mutates `state`, never does I/O.
 * Returns the new state plus a list of events, or an error message if the action is illegal.
 */
export function applyAction(state: GameState, action: Action): ActionResult {
  if (!seatsOf(state.players).includes(action.seat)) return fail('Invalid seat.');
  switch (action.type) {
    case 'milk':
      return milk(state, action.seat);
    case 'deal':
      return deal(state, action.seat);
    case 'bid':
      return bid(state, action.seat, action.bid);
    case 'chooseTrump':
      return chooseTrump(state, action.seat, action.suit, action.discards);
    case 'discard':
      return discard(state, action.seat, action.cards);
    case 'refill':
      return refill(state, action.seat);
    case 'play':
      return play(state, action.seat, action.card);
    case 'nextHand':
      return nextHand(state);
    case 'newGame':
      return newGame(state);
    default:
      return fail('Unknown action.');
  }
}

function requireTurn(state: GameState, seat: Seat, phase: GameState['phase']): string | null {
  if (state.phase !== phase) return `You can't do that right now.`;
  if (state.turn !== seat) return `It's not your turn.`;
  return null;
}

function milk(state: GameState, seat: Seat): ActionResult {
  const err = requireTurn(state, seat, 'dealing');
  if (err) return fail(err);
  return ok({ ...state, deck: [...state.deck].reverse(), milked: true }, [
    { type: 'milked', seat },
  ]);
}

function deal(state: GameState, seat: Seat): ActionResult {
  const err = requireTurn(state, seat, 'dealing');
  if (err) return fail(err);
  const { players } = state;
  const size = dealSize(players);
  const deck = [...state.deck];
  const hands = emptyHands(players);
  for (let round = 0; round < size; round++) {
    for (let i = 1; i <= players; i++) hands[nextSeat(seat, players, i)]!.push(deck.shift()!);
  }
  const kitty = deck.splice(0, size);
  return ok({ ...state, deck, hands, kitty, phase: 'bidding', turn: nextSeat(seat, players) }, [
    { type: 'dealt', seat },
  ]);
}

function bid(state: GameState, seat: Seat, choice: BidChoice): ActionResult {
  const err = requireTurn(state, seat, 'bidding');
  if (err) return fail(err);
  if (!legalBids(state, seat).includes(choice)) {
    if (choice === 'pass') return fail('The first bidder cannot pass.');
    return fail('Your bid must be higher than the current bid.');
  }
  const bids = [...state.bids, { seat, bid: choice }];
  const highBid = choice === 'pass' ? state.highBid : { seat, bid: choice };
  const events: GameEvent[] = [{ type: 'bid', seat, bid: choice }];
  const biddingOver = choice === 'out' || bids.length === state.players;
  if (!biddingOver) {
    return ok({ ...state, bids, highBid, turn: nextSeat(seat, state.players) }, events);
  }

  // Bidding is over: the high bidder picks up the kitty and names trump.
  const winner = highBid!;
  const hands = state.hands.map((h, i) => (i === winner.seat ? [...h, ...state.kitty] : [...h]));
  events.push({ type: 'biddingWon', seat: winner.seat, bid: winner.bid });
  return ok(
    { ...state, bids, highBid, hands, kitty: [], phase: 'trump', turn: winner.seat },
    events,
  );
}

function chooseTrump(state: GameState, seat: Seat, suit: Suit, discards: Card[]): ActionResult {
  const err = requireTurn(state, seat, 'trump');
  if (err) return fail(err);
  if (!SUITS.includes(suit)) return fail('Invalid suit.');
  const hand = state.hands[seat]!;
  const needed = requiredDiscards(hand, suit);
  if (new Set(discards).size !== discards.length) return fail('Duplicate discards.');
  if (discards.length !== needed) {
    return fail(`You must discard exactly ${needed} trump card${needed === 1 ? '' : 's'}.`);
  }
  for (const c of discards) {
    if (!hand.includes(c) || !isTrump(c, suit))
      return fail('You can only discard trump cards from your hand.');
  }

  // Everyone throws away their non-trump cards; the bidder also drops their chosen extras.
  const discardPile = [...state.discards];
  const hands = state.hands.map((h) => {
    const keep: Card[] = [];
    for (const c of h) {
      if (isTrump(c, suit) && !discards.includes(c)) keep.push(c);
      else discardPile.push(c);
    }
    return keep;
  });
  const next = { ...state, trump: suit, hands, discards: discardPile };
  return ok(afterDiscards(next, seat), [{ type: 'trumpChosen', seat, suit }]);
}

/**
 * Move on once a seat has its discards sorted: the next player (after `from`) still holding
 * more than 6 trump must drop some; once nobody does, the dealer refills.
 */
function afterDiscards(state: GameState, from: Seat): GameState {
  const bidder = state.highBid!.seat;
  for (let s = nextSeat(from, state.players); s !== bidder; s = nextSeat(s, state.players)) {
    if (requiredDiscards(state.hands[s]!, state.trump!) > 0) {
      return { ...state, phase: 'discard', turn: s };
    }
  }
  return { ...state, phase: 'refill', turn: state.dealer };
}

function discard(state: GameState, seat: Seat, cards: Card[]): ActionResult {
  const err = requireTurn(state, seat, 'discard');
  if (err) return fail(err);
  const hand = state.hands[seat]!;
  const needed = requiredDiscards(hand, state.trump!);
  if (new Set(cards).size !== cards.length) return fail('Duplicate discards.');
  if (cards.length !== needed) {
    return fail(`You must drop exactly ${needed} trump card${needed === 1 ? '' : 's'}.`);
  }
  if (!cards.every((c) => hand.includes(c))) return fail(`You don't have that card.`);
  const hands = state.hands.map((h, i) => (i === seat ? h.filter((c) => !cards.includes(c)) : h));
  const next = { ...state, hands, discards: [...state.discards, ...cards] };
  return ok(afterDiscards(next, seat), [{ type: 'discarded', seat, count: cards.length }]);
}

function refill(state: GameState, seat: Seat): ActionResult {
  const err = requireTurn(state, seat, 'refill');
  if (err) return fail(err);
  let deck = [...state.deck];
  let discards = [...state.discards];
  let rng = state.rng;
  let reshuffledDiscards = false;
  const hands = state.hands.map((h) => [...h]);
  for (let i = 1; i <= state.players; i++) {
    const hand = hands[nextSeat(seat, state.players, i)]!;
    while (hand.length < HAND_SIZE) {
      if (deck.length === 0) {
        // Extremely rare: not enough cards left. Shuffle the discards back in.
        const s = shuffle(discards, rng);
        deck = s.value;
        rng = s.rng;
        discards = [];
        reshuffledDiscards = true;
      }
      hand.push(deck.shift()!);
    }
  }
  const bidder = state.highBid!.seat;
  return ok(
    {
      ...state,
      rng,
      deck,
      discards,
      hands,
      phase: 'playing',
      turn: bidder,
      trick: emptyTrick(bidder, state.players),
    },
    [{ type: 'refilled', seat, reshuffledDiscards }],
  );
}

function play(state: GameState, seat: Seat, card: Card): ActionResult {
  const err = requireTurn(state, seat, 'playing');
  if (err) return fail(err);
  const hand = state.hands[seat]!;
  if (!hand.includes(card)) return fail(`You don't have that card.`);
  if (!legalCards(state, seat).includes(card)) {
    const opening = state.tricks.length === 0 && state.trick!.leader === seat;
    return fail(
      opening ? 'The opening lead must be trump.' : 'You must follow suit (or play trump).',
    );
  }

  const trump = state.trump!;
  const trick = { leader: state.trick!.leader, cards: [...state.trick!.cards] };
  trick.cards[seat] = card;
  const hands = state.hands.map((h, i) => (i === seat ? h.filter((c) => c !== card) : h));
  const events: GameEvent[] = [{ type: 'played', seat, card }];

  if (trick.cards.some((c) => c === null)) {
    return ok({ ...state, hands, trick, turn: nextSeat(seat, state.players) }, events);
  }

  // Trick complete.
  const cards = trick.cards as Card[];
  const led = effectiveSuit(cards[trick.leader]!, trump);
  let winner = trick.leader;
  for (const s of seatsOf(state.players)) {
    if (trickValue(cards[s]!, trump, led) > trickValue(cards[winner]!, trump, led)) winner = s;
  }
  const completed = { leader: trick.leader, winner, cards };
  const tricks = [...state.tricks, completed];
  events.push({ type: 'trickWon', seat: winner, trick: completed });

  if (tricks.length < TRICKS_PER_HAND) {
    return ok(
      {
        ...state,
        hands,
        tricks,
        trick: emptyTrick(winner, state.players),
        turn: winner,
      },
      events,
    );
  }

  // Hand complete: score it.
  const result = scoreHand({
    players: state.players,
    handNumber: state.handNumber,
    dealer: state.dealer,
    bidder: state.highBid!.seat,
    bid: state.highBid!.bid,
    trump,
    tricks,
    scores: state.scores,
  });
  events.push({ type: 'handScored', result });
  const winnerTeam = gameWinner(
    result.scoresAfter,
    state.dealer,
    state.highBid!.seat,
    state.players,
  );
  const next: GameState = {
    ...state,
    hands,
    tricks,
    trick: null,
    scores: result.scoresAfter,
    lastHand: result,
    turn: null,
    phase: winnerTeam === null ? 'handOver' : 'gameOver',
    winner: winnerTeam,
  };
  if (winnerTeam === 'draw') events.push({ type: 'gameDrawn' });
  else if (winnerTeam !== null) events.push({ type: 'gameWon', team: winnerTeam });
  return ok(next, events);
}

function nextHand(state: GameState): ActionResult {
  if (state.phase !== 'handOver') return fail(`You can't do that right now.`);
  const dealer = nextSeat(state.dealer, state.players);
  return ok(startHand(state, dealer), [
    { type: 'handStarted', dealer, handNumber: state.handNumber + 1 },
  ]);
}

function newGame(state: GameState): ActionResult {
  if (state.phase !== 'gameOver') return fail(`The game isn't over yet.`);
  const r = randomInt(state.rng, state.players);
  const dealer = r.value as Seat;
  const fresh = startHand(
    {
      ...state,
      rng: r.rng,
      scores: zeroScores(state.players),
      winner: null,
      lastHand: null,
      handNumber: 0,
    },
    dealer,
  );
  return ok(fresh, [{ type: 'handStarted', dealer, handNumber: 1 }]);
}
