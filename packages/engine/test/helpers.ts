import {
  type Bid,
  type Card,
  type GameState,
  type Seat,
  type Suit,
  applyAction,
  type Action,
} from '../src/index.js';

/** Build a mid-hand "playing" state with exact hands. */
export function playingState(opts: {
  trump: Suit;
  hands: Card[][];
  bidder?: Seat;
  bid?: Bid;
  leader?: Seat;
  dealer?: Seat;
  tricksPlayed?: number;
  scores?: number[];
}): GameState {
  const bidder = opts.bidder ?? 1;
  const leader = opts.leader ?? bidder;
  return {
    players: 4,
    rng: 1,
    phase: 'playing',
    handNumber: 1,
    dealer: opts.dealer ?? 0,
    turn: leader,
    deck: [],
    discards: [],
    hands: opts.hands.map((h) => [...h]),
    kitty: [],
    bids: [],
    highBid: { seat: bidder, bid: opts.bid ?? 2 },
    trump: opts.trump,
    trick: { leader, cards: [null, null, null, null] },
    tricks: Array.from({ length: opts.tricksPlayed ?? 0 }, () => ({
      leader: 0 as Seat,
      winner: 0 as Seat,
      cards: [],
    })),
    scores: opts.scores ?? [0, 0],
    lastHand: null,
    winner: null,
    milked: false,
  };
}

/** Apply an action and throw if it is rejected. */
export function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`Action ${JSON.stringify(action)} rejected: ${r.error}`);
  return r.state;
}

export function reject(state: GameState, action: Action): string {
  const r = applyAction(state, action);
  if (r.ok) throw new Error(`Action ${JSON.stringify(action)} was unexpectedly accepted`);
  return r.error;
}
