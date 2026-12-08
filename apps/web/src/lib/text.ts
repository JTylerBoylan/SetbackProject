import {
  type BidChoice,
  type Card,
  type GameEvent,
  type PlayerCount,
  type PointName,
  type Seat,
  type Suit,
  type Team,
  SUIT_NAMES,
  teamOf,
  isJoker,
  rankOf,
  suitOf,
} from '@setback/engine';
import type { RoomView } from '@setback/protocol';

export const SUIT_SYMBOLS: Record<Suit, string> = { S: '♠', H: '♥', C: '♣', D: '♦' };
export const isRedSuit = (s: Suit | null) => s === 'H' || s === 'D';

export function rankLabel(card: Card): string {
  if (isJoker(card)) return 'JK';
  const r = rankOf(card)!;
  return r === 'T' ? '10' : r;
}

/** "K♠", "10♥", "Joker". */
export function shortCard(card: Card): string {
  if (isJoker(card)) return 'Joker';
  return `${rankLabel(card)}${SUIT_SYMBOLS[suitOf(card)!]}`;
}

export function suitLabel(suit: Suit): string {
  return `${SUIT_SYMBOLS[suit]} ${SUIT_NAMES[suit]}`;
}

export function bidLabel(bid: BidChoice): string {
  if (bid === 'pass') return 'Pass';
  if (bid === 'out') return '6 & Out';
  return String(bid);
}

export const POINT_LABELS: Record<PointName, string> = {
  high: 'High',
  low: 'Low',
  jack: 'Jack',
  offJack: 'Off-Jack',
  joker: 'Joker',
  game: 'Game',
};

/**
 * Where a seat sits on screen, relative to me (spectators look from seat 0).
 * Seats go clockwise: me at the bottom, then left, partner at the top, then right.
 * With 3 players there is no one across: me at the bottom, then left, then right.
 */
export type Position = 'bottom' | 'left' | 'top' | 'right';
const POSITIONS: Record<PlayerCount, Position[]> = {
  4: ['bottom', 'left', 'top', 'right'],
  3: ['bottom', 'left', 'right'],
};
export function positionOf(seat: Seat, viewer: Seat | null, players: PlayerCount = 4): Position {
  return POSITIONS[players][(seat - (viewer ?? 0) + players) % players]!;
}

export const seatTeam = (room: RoomView, seat: Seat): Team => teamOf(seat, room.players);

/** The viewer's team (with 3 players, their own seat); null for spectators. */
export function myTeam(room: RoomView): Team | null {
  return room.you.seat === null ? null : seatTeam(room, room.you.seat);
}

/** Teams in display order: mine first, then clockwise. */
export function teamOrder(room: RoomView): Team[] {
  const me = room.you.seat;
  if (room.players === 3) {
    const start = me ?? 0;
    return [0, 1, 2].map((i) => ((start + i) % 3) as Team);
  }
  return me !== null && me % 2 === 1 ? [1, 0] : [0, 1];
}

export function seatName(room: RoomView, seat: Seat): string {
  const o = room.seats[seat];
  if (!o) return `Seat ${seat + 1}`;
  return seat === room.you.seat ? 'You' : o.name;
}

/** "Us"/"Them" for players, team names for spectators. With 3 players, the player's name. */
export function teamName(room: RoomView, team: Team): string {
  if (room.players === 3) return seatName(room, team as Seat);
  const me = room.you.seat;
  if (me !== null) return me % 2 === team ? 'Us' : 'Them';
  const names = [team, team + 2].map((s) => room.seats[s]?.name ?? '?');
  return names.join(' & ');
}

/** One line of the game log. */
export function describeEvent(e: GameEvent, room: RoomView): string {
  const n = (s: Seat) => seatName(room, s);
  switch (e.type) {
    case 'handStarted':
      return `Hand ${e.handNumber}: ${n(e.dealer)} ${e.dealer === room.you.seat ? 'deal' : 'deals'}.`;
    case 'milked':
      return `${n(e.seat)} milked the deck. 🥛`;
    case 'dealt':
      return `${n(e.seat)} dealt.`;
    case 'bid':
      if (e.bid === 'pass') return `${n(e.seat)} passed.`;
      if (e.bid === 'out') return `${n(e.seat)} bid 6 and Out!`;
      return `${n(e.seat)} bid ${e.bid}.`;
    case 'biddingWon':
      return `${n(e.seat)} won the bid (${bidLabel(e.bid)}).`;
    case 'trumpChosen':
      return `${n(e.seat)} named ${suitLabel(e.suit)} trump.`;
    case 'refilled':
      return `${n(e.seat)} dealt the rest.${e.reshuffledDiscards ? ' (Discards reshuffled.)' : ''}`;
    case 'played':
      return `${n(e.seat)} played ${shortCard(e.card)}.`;
    case 'trickWon':
      return `${n(e.seat)} took the trick.`;
    case 'handScored': {
      const r = e.result;
      const bidder = n(r.bidder);
      return r.made
        ? `${bidder} made the bid (${r.points[seatTeam(room, r.bidder)]} points).`
        : `${bidder} got set back!`;
    }
    case 'discarded':
      return `${n(e.seat)} dropped ${e.count} extra trump.`;
    case 'gameWon':
      return winLine(room, e.team);
    case 'gameDrawn':
      return 'The game ends in a draw.';
  }
}

function winLine(room: RoomView, team: Team): string {
  const mine = myTeam(room);
  if (room.players === 3) {
    return team === mine ? 'You win the game!' : `${teamName(room, team)} wins the game.`;
  }
  if (mine === null) return `${teamName(room, team)} win the game!`;
  return mine === team ? 'We win the game!' : 'They win the game.';
}

/** What's happening right now, from the viewer's point of view. */
export function statusLine(room: RoomView): string {
  const g = room.game;
  if (!g) return '';
  const me = room.you.seat;
  const mine = g.turn !== null && g.turn === me;
  const who = g.turn !== null ? seatName(room, g.turn) : '';
  switch (g.phase) {
    case 'dealing':
      return mine
        ? 'Your deal. Milk the deck if you like, then deal.'
        : `Waiting for ${who} to deal…`;
    case 'bidding':
      return mine ? 'Your bid.' : `${who} is bidding…`;
    case 'trump':
      return mine ? 'You won the bid! Name trump.' : `${who} is choosing trump…`;
    case 'discard': {
      const n = g.legal?.discard ?? 0;
      return mine ? `Too many trump! Drop ${n} to keep 6.` : `${who} is dropping extra trump…`;
    }
    case 'refill':
      return mine ? 'Deal the rest of the cards.' : `${who} is dealing the rest…`;
    case 'playing': {
      if (!mine) return `${who}'s turn.`;
      const leading = g.trick?.cards.every((c) => c === null);
      if (leading && g.tricks.length === 0) return 'Your lead. Lead a trump.';
      return leading ? 'Your lead.' : 'Your turn.';
    }
    case 'handOver':
      return 'Hand over.';
    case 'gameOver':
      return 'Game over.';
  }
}
