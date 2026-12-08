/**
 * Wire protocol between the browser and the game server.
 * Zod schemas validate everything the client sends; the server never trusts payloads.
 */
import { z } from 'zod';
import {
  type Card,
  type GameEvent,
  type PlayerCount,
  type PlayerView,
  type Seat,
  FULL_DECK,
  SUITS,
} from '@setback/engine';

import {
  MAX_NAME_LENGTH,
  REACTIONS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type Reaction,
} from './constants.js';

export * from './constants.js';

/* ---------------- client → server ---------------- */

export const nameSchema = z
  .string()
  .trim()
  .min(1, 'Please enter a name.')
  .max(MAX_NAME_LENGTH, `Names can be at most ${MAX_NAME_LENGTH} characters.`);

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`),
    'That room code looks wrong.',
  );

export const tokenSchema = z.string().min(10).max(100);
export const seatSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const cardSchema = z.enum(FULL_DECK as unknown as [Card, ...Card[]]);
const suitSchema = z.enum(SUITS);
const bidSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal('out'),
  z.literal('pass'),
]);

export const createRoomSchema = z.object({ name: nameSchema, token: tokenSchema.optional() });
export const joinRoomSchema = z.object({
  code: roomCodeSchema,
  name: nameSchema,
  token: tokenSchema.optional(),
});
export const seatRequestSchema = z.object({ seat: seatSchema });
export const playerCountSchema = z.union([z.literal(3), z.literal(4)]);
export const setPlayersSchema = z.object({ players: playerCountSchema });
export const reactionSchema = z.object({ emoji: z.enum(REACTIONS) });

/** A game action as sent by a client. The server fills in the seat. */
export const clientActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('milk') }),
  z.object({ type: z.literal('deal') }),
  z.object({ type: z.literal('bid'), bid: bidSchema }),
  z.object({
    type: z.literal('chooseTrump'),
    suit: suitSchema,
    discards: z.array(cardSchema).max(12),
  }),
  z.object({ type: z.literal('discard'), cards: z.array(cardSchema).max(8) }),
  z.object({ type: z.literal('refill') }),
  z.object({ type: z.literal('play'), card: cardSchema }),
  z.object({ type: z.literal('nextHand') }),
  z.object({ type: z.literal('newGame') }),
]);

export type CreateRoomRequest = z.infer<typeof createRoomSchema>;
export type JoinRoomRequest = z.infer<typeof joinRoomSchema>;
export type SeatRequest = z.infer<typeof seatRequestSchema>;
export type SetPlayersRequest = z.infer<typeof setPlayersSchema>;
export type ClientAction = z.infer<typeof clientActionSchema>;

/* ---------------- server → client ---------------- */

export type SeatOccupant =
  | { kind: 'human'; memberId: string; name: string; connected: boolean }
  | { kind: 'bot'; name: string };

export interface MemberView {
  memberId: string;
  name: string;
  connected: boolean;
}

/** Everything one client needs to render the room. Sent after every change. */
export interface RoomView {
  code: string;
  status: 'lobby' | 'playing';
  /** 4 (two teams of two) or 3 (everyone for themselves). `seats` has this many entries. */
  players: PlayerCount;
  you: { memberId: string; name: string; seat: Seat | null };
  seats: (SeatOccupant | null)[];
  /** Members who aren't sitting at the table. */
  spectators: MemberView[];
  game: PlayerView | null;
  /** Recent game events, oldest first (all public information). */
  log: GameEvent[];
  /** Increments on every change. */
  version: number;
}

/** Reply to create/join: the token lets this browser reclaim its seat after a reconnect. */
export interface JoinedReply {
  code: string;
  token: string;
  room: RoomView;
}

export type Ack<T = undefined> = (
  reply: { ok: true; data: T } | { ok: false; error: string },
) => void;

export interface ClientToServerEvents {
  'room:create': (req: CreateRoomRequest, ack: Ack<JoinedReply>) => void;
  'room:join': (req: JoinRoomRequest, ack: Ack<JoinedReply>) => void;
  'room:leave': (ack: Ack) => void;
  'room:sit': (req: SeatRequest, ack: Ack) => void;
  'room:stand': (ack: Ack) => void;
  'room:addBot': (req: SeatRequest, ack: Ack) => void;
  'room:removeBot': (req: SeatRequest, ack: Ack) => void;
  /** Lobby only: switch between a 4-player and a 3-player game. */
  'room:setPlayers': (req: SetPlayersRequest, ack: Ack) => void;
  'room:start': (ack: Ack) => void;
  'game:action': (action: ClientAction, ack: Ack) => void;
  'room:react': (req: { emoji: Reaction }, ack: Ack) => void;
}

export interface ServerToClientEvents {
  'room:state': (room: RoomView) => void;
  /** Events produced by the latest action, for animations and toasts. */
  'game:events': (events: GameEvent[]) => void;
  /** Someone sent an emoji to the table. */
  'room:reaction': (reaction: ReactionEvent) => void;
}

/** One person's record across all games, from GET /api/stats. */
export interface PlayerStats {
  name: string;
  games: number;
  wins: number;
  /** Hands where they won the bid. */
  bids: number;
  bidsMade: number;
  /** 6 & Out bids. */
  outs: number;
  outsMade: number;
  /** Epoch ms of their last finished game or bid. */
  lastPlayed: number;
}

/** Reply from GET /api/stats?players=3|4 (3- and 4-player games are counted separately). */
export interface StatsReply {
  playerCount: PlayerCount;
  players: PlayerStats[];
}

export interface ReactionEvent {
  memberId: string;
  name: string;
  seat: Seat | null;
  emoji: Reaction;
}

export type { Card, GameEvent, PlayerView, Seat };
