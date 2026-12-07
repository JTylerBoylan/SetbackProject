import { describe, expect, it } from 'vitest';
import type { RoomView } from '@setback/protocol';
import {
  bidLabel,
  describeEvent,
  positionOf,
  shortCard,
  statusLine,
  teamName,
} from '../src/lib/text';

function room(over: Partial<RoomView> = {}, seat: 0 | 1 | 2 | 3 | null = 1): RoomView {
  const names = ['Mom', 'Dad', 'Kathy', 'Tyler'];
  return {
    code: 'ABCD',
    status: 'playing',
    you: { memberId: 'me', name: seat === null ? 'Watcher' : names[seat]!, seat },
    seats: names.map((name, i) => ({ kind: 'human', memberId: `m${i}`, name, connected: true })),
    spectators: [],
    game: null,
    log: [],
    version: 1,
    ...over,
  };
}

describe('cards and bids', () => {
  it('labels cards compactly', () => {
    expect(shortCard('TH')).toBe('10♥');
    expect(shortCard('AS')).toBe('A♠');
    expect(shortCard('JK')).toBe('Joker');
  });
  it('labels bids', () => {
    expect(bidLabel(3)).toBe('3');
    expect(bidLabel('out')).toBe('6 & Out');
    expect(bidLabel('pass')).toBe('Pass');
  });
});

describe('seat positions', () => {
  it('puts me at the bottom, partner on top, clockwise left then right', () => {
    expect(positionOf(1, 1)).toBe('bottom');
    expect(positionOf(2, 1)).toBe('left');
    expect(positionOf(3, 1)).toBe('top');
    expect(positionOf(0, 1)).toBe('right');
  });
  it('spectators look from seat 0', () => {
    expect(positionOf(0, null)).toBe('bottom');
    expect(positionOf(2, null)).toBe('top');
  });
});

describe('team names', () => {
  it('is Us/Them for players and partner names for spectators', () => {
    expect(teamName(room({}, 1), 1)).toBe('Us');
    expect(teamName(room({}, 1), 0)).toBe('Them');
    expect(teamName(room({}, null), 0)).toBe('Mom & Kathy');
  });
});

describe('event log text', () => {
  const r = room({}, 1);
  it('describes events from my point of view', () => {
    expect(describeEvent({ type: 'bid', seat: 0, bid: 3 }, r)).toBe('Mom bid 3.');
    expect(describeEvent({ type: 'bid', seat: 1, bid: 'pass' }, r)).toBe('You passed.');
    expect(describeEvent({ type: 'bid', seat: 2, bid: 'out' }, r)).toBe('Kathy bid 6 and Out!');
    expect(describeEvent({ type: 'milked', seat: 3 }, r)).toBe('Tyler milked the deck. 🥛');
    expect(describeEvent({ type: 'trumpChosen', seat: 0, suit: 'H' }, r)).toBe(
      'Mom named ♥ Hearts trump.',
    );
    expect(describeEvent({ type: 'played', seat: 1, card: 'JK' }, r)).toBe('You played Joker.');
    expect(describeEvent({ type: 'gameWon', team: 1 }, r)).toBe('We win the game!');
    expect(describeEvent({ type: 'gameWon', team: 0 }, r)).toBe('They win the game.');
    expect(describeEvent({ type: 'handStarted', dealer: 1, handNumber: 2 }, r)).toBe(
      'Hand 2: You deal.',
    );
  });
});

describe('status line', () => {
  const game = (o: object) =>
    ({
      phase: 'bidding',
      turn: 1,
      tricks: [],
      trick: null,
      ...o,
    }) as unknown as RoomView['game'];

  it('tells me when it is my turn and what to do', () => {
    expect(statusLine(room({ game: game({ phase: 'bidding', turn: 1 }) }))).toBe('Your bid.');
    expect(statusLine(room({ game: game({ phase: 'bidding', turn: 2 }) }))).toBe(
      'Kathy is bidding…',
    );
    expect(
      statusLine(
        room({
          game: game({
            phase: 'playing',
            turn: 1,
            trick: { leader: 1, cards: [null, null, null, null] },
          }),
        }),
      ),
    ).toBe('Your lead. Lead a trump.');
    expect(statusLine(room({ game: game({ phase: 'dealing', turn: 0 }) }))).toBe(
      'Waiting for Mom to deal…',
    );
  });
});
