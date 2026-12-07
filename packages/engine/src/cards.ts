/**
 * Card model.
 *
 * Cards are short strings so they serialize cleanly over the wire and in the database:
 *   rank + suit, e.g. "AS" (ace of spades), "TH" (ten of hearts), "2C", plus "JK" for the joker.
 */

export const SUITS = ['S', 'H', 'C', 'D'] as const;
export type Suit = (typeof SUITS)[number];

/** Ranks low → high. Index in this array is the rank's strength. */
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const;
export type Rank = (typeof RANKS)[number];

export const JOKER = 'JK' as const;
export type Card = `${Rank}${Suit}` | typeof JOKER;

export const SUIT_NAMES: Record<Suit, string> = {
  S: 'Spades',
  H: 'Hearts',
  C: 'Clubs',
  D: 'Diamonds',
};

const RANK_NAMES: Record<Rank, string> = {
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
  T: '10',
  J: 'Jack',
  Q: 'Queen',
  K: 'King',
  A: 'Ace',
};

/** The full 53-card deck in a fixed order. */
export const FULL_DECK: readonly Card[] = Object.freeze([
  ...SUITS.flatMap((s) => RANKS.map((r) => `${r}${s}` as Card)),
  JOKER,
]);

export function isCard(value: unknown): value is Card {
  return typeof value === 'string' && FULL_DECK.includes(value as Card);
}

export function isJoker(card: Card): card is typeof JOKER {
  return card === JOKER;
}

/** Natural (printed) suit. The joker has none. */
export function suitOf(card: Card): Suit | null {
  return isJoker(card) ? null : (card[1] as Suit);
}

export function rankOf(card: Card): Rank | null {
  return isJoker(card) ? null : (card[0] as Rank);
}

/** 0 for "2" … 12 for "A". -1 for the joker. */
export function rankIndex(card: Card): number {
  const r = rankOf(card);
  return r === null ? -1 : RANKS.indexOf(r);
}

/** The other suit of the same color. */
export function sameColorSuit(suit: Suit): Suit {
  switch (suit) {
    case 'S':
      return 'C';
    case 'C':
      return 'S';
    case 'H':
      return 'D';
    case 'D':
      return 'H';
  }
}

export function jackOf(trump: Suit): Card {
  return `J${trump}`;
}

/** The jack of the same color as trump; it is played as a trump card. */
export function offJackOf(trump: Suit): Card {
  return `J${sameColorSuit(trump)}`;
}

/** Trump cards are: every card of the trump suit, the off-jack, and the joker. */
export function isTrump(card: Card, trump: Suit): boolean {
  return isJoker(card) || suitOf(card) === trump || card === offJackOf(trump);
}

/** The suit a card counts as during play (off-jack and joker count as trump). */
export function effectiveSuit(card: Card, trump: Suit): Suit {
  return isTrump(card, trump) ? trump : (suitOf(card) as Suit);
}

/** A natural trump card: printed in the trump suit (excludes the off-jack and joker). */
export function isNaturalTrump(card: Card, trump: Suit): boolean {
  return suitOf(card) === trump;
}

/**
 * Strength of a trump card. Order (high → low):
 *   Joker > A > K > Q > J > off-J > 10 > 9 > … > 2
 */
export function trumpStrength(card: Card, trump: Suit): number {
  if (isJoker(card)) return 100;
  if (card === offJackOf(trump)) return 2 * RANKS.indexOf('J') - 1; // just below the trump jack
  return 2 * rankIndex(card);
}

/**
 * Value used to decide who wins a trick. Higher wins.
 * Trump beats the led suit, which beats anything else (which can never win).
 */
export function trickValue(card: Card, trump: Suit, ledSuit: Suit): number {
  if (isTrump(card, trump)) return 1000 + trumpStrength(card, trump);
  if (suitOf(card) === ledSuit) return 100 + rankIndex(card);
  return rankIndex(card);
}

/** Points toward "Game": 10 → 10, A → 4, K → 3, Q → 2, J → 1, Joker → 5. */
export function gameValue(card: Card): number {
  if (isJoker(card)) return 5;
  switch (rankOf(card)) {
    case 'T':
      return 10;
    case 'A':
      return 4;
    case 'K':
      return 3;
    case 'Q':
      return 2;
    case 'J':
      return 1;
    default:
      return 0;
  }
}

export function cardName(card: Card): string {
  if (isJoker(card)) return 'Joker';
  return `${RANK_NAMES[rankOf(card) as Rank]} of ${SUIT_NAMES[suitOf(card) as Suit]}`;
}

/** Sort for display: trump first (high → low), then by suit and rank. */
export function sortHand(hand: readonly Card[], trump: Suit | null): Card[] {
  const key = (c: Card): number => {
    if (trump && isTrump(c, trump)) return 10_000 + trumpStrength(c, trump);
    if (isJoker(c)) return 9_000;
    return (SUITS.length - SUITS.indexOf(suitOf(c) as Suit)) * 100 + rankIndex(c);
  };
  return [...hand].sort((a, b) => key(b) - key(a));
}
