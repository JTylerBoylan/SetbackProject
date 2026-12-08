import type { Server, Socket } from 'socket.io';
import type { z } from 'zod';
import type { GameEvent } from '@setback/engine';
import {
  type Ack,
  type ClientToServerEvents,
  type JoinedReply,
  type ServerToClientEvents,
  clientActionSchema,
  createRoomSchema,
  joinRoomSchema,
  reactionSchema,
  seatRequestSchema,
  setPlayersSchema,
} from '@setback/protocol';
import type { Result, Room } from './room.js';
import type { RoomManager } from './rooms.js';

interface SocketData {
  code?: string;
  memberId?: string;
  bucket: { tokens: number; at: number };
}

export type GameServer = Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, object, SocketData>;

export interface RateLimit {
  /** Burst size. */
  capacity: number;
  /** Sustained messages per second. */
  perSecond: number;
}
export const DEFAULT_RATE_LIMIT: RateLimit = { capacity: 30, perSecond: 10 };

/** Token bucket: allows short bursts, then a steady trickle. */
function allow(socket: GameSocket, limit: RateLimit): boolean {
  const b = socket.data.bucket;
  const now = Date.now();
  b.tokens = Math.min(limit.capacity, b.tokens + ((now - b.at) / 1000) * limit.perSecond);
  b.at = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

function reply<T>(ack: unknown, result: Result<T>): void {
  if (typeof ack !== 'function') return;
  (ack as Ack<T>)(
    result.ok ? { ok: true, data: result.value } : { ok: false, error: result.error },
  );
}

function parse<S extends z.ZodType>(schema: S, value: unknown): Result<z.infer<S>> {
  const r = schema.safeParse(value);
  if (r.success) return { ok: true, value: r.data };
  return { ok: false, error: r.error.issues[0]?.message ?? 'Invalid request.' };
}

/** Push each member their own view of the room. */
export function broadcastRoom(io: GameServer, room: Room, events: GameEvent[]): void {
  for (const m of room.members.values()) {
    if (m.sockets.size === 0) continue;
    const view = room.viewFor(m.id);
    for (const sid of m.sockets) {
      io.to(sid).emit('room:state', view);
      if (events.length) io.to(sid).emit('game:events', events);
    }
  }
}

export function attachSocketHandlers(
  io: GameServer,
  rooms: RoomManager,
  limit: RateLimit = DEFAULT_RATE_LIMIT,
): void {
  io.on('connection', (socket: GameSocket) => {
    socket.data.bucket = { tokens: limit.capacity, at: Date.now() };

    const currentRoom = (): { room: Room; memberId: string } | null => {
      const { code, memberId } = socket.data;
      if (!code || !memberId) return null;
      const room = rooms.get(code);
      if (!room || !room.members.has(memberId)) return null;
      return { room, memberId };
    };

    /** Detach this socket from whatever room it was in. */
    const detach = (): void => {
      const cur = currentRoom();
      socket.data.code = undefined;
      socket.data.memberId = undefined;
      if (!cur) return;
      void socket.leave(`room:${cur.room.code}`);
      cur.room.disconnect(cur.memberId, socket.id, rooms.now());
      // During shutdown everything has already been saved; just let go.
      if (!rooms.closing) rooms.changed(cur.room);
    };

    const attach = (room: Room, memberId: string): void => {
      socket.data.code = room.code;
      socket.data.memberId = memberId;
      void socket.join(`room:${room.code}`);
      room.connect(memberId, socket.id, rooms.now());
    };

    /** Wrap a handler: rate limit, then run it and send the result to the ack callback. */
    const on = <A extends unknown[]>(
      event: keyof ClientToServerEvents & string,
      fn: (...args: A) => Result<unknown> | Promise<Result<unknown>>,
    ): void => {
      socket.on(event as never, async (...raw: unknown[]) => {
        const ack = raw[raw.length - 1];
        const args = (typeof ack === 'function' ? raw.slice(0, -1) : raw) as A;
        if (!allow(socket, limit)) return reply(ack, { ok: false, error: 'Slow down a little!' });
        if (rooms.closing) {
          return reply(ack, { ok: false, error: 'The server is restarting. Reconnecting…' });
        }
        try {
          reply(ack, await fn(...args));
        } catch (e) {
          console.error(`Error handling ${event}`, e);
          reply(ack, { ok: false, error: 'Something went wrong.' });
        }
      });
    };

    /** Handlers for things you do inside a room. */
    const inRoom = (
      fn: (room: Room, memberId: string) => Result<unknown>,
    ): (() => Result<unknown>) => {
      return () => {
        const cur = currentRoom();
        if (!cur) return { ok: false, error: 'You are not in a room.' };
        const r = fn(cur.room, cur.memberId);
        if (r.ok) rooms.changed(cur.room, Array.isArray(r.value) ? (r.value as GameEvent[]) : []);
        return r;
      };
    };

    on('room:create', async (req: unknown): Promise<Result<JoinedReply>> => {
      const p = parse(createRoomSchema, req);
      if (!p.ok) return p;
      detach();
      const created = await rooms.create(p.value.name, p.value.token);
      if ('error' in created) return { ok: false, error: created.error };
      attach(created.room, created.member.id);
      rooms.changed(created.room);
      return {
        ok: true,
        value: {
          code: created.room.code,
          token: created.member.token,
          room: created.room.viewFor(created.member.id),
        },
      };
    });

    on('room:join', async (req: unknown): Promise<Result<JoinedReply>> => {
      const p = parse(joinRoomSchema, req);
      if (!p.ok) return p;
      const room = await rooms.load(p.value.code);
      if (!room) return { ok: false, error: `There's no room with code ${p.value.code}.` };
      if (room.members.size >= 16 && !(p.value.token && room.memberByToken(p.value.token))) {
        return { ok: false, error: 'That room is full.' };
      }
      detach();
      const member = room.join(p.value.name, p.value.token, rooms.now());
      attach(room, member.id);
      rooms.changed(room);
      return {
        ok: true,
        value: { code: room.code, token: member.token, room: room.viewFor(member.id) },
      };
    });

    on('room:leave', (): Result<undefined> => {
      const cur = currentRoom();
      if (!cur) return { ok: true, value: undefined };
      void socket.leave(`room:${cur.room.code}`);
      socket.data.code = undefined;
      socket.data.memberId = undefined;
      cur.room.disconnect(cur.memberId, socket.id, rooms.now());
      cur.room.leave(cur.memberId);
      rooms.changed(cur.room);
      return { ok: true, value: undefined };
    });

    on('room:sit', (req: unknown) => {
      const p = parse(seatRequestSchema, req);
      return p.ok ? inRoom((room, id) => room.sit(id, p.value.seat))() : p;
    });
    on(
      'room:stand',
      inRoom((room, id) => room.stand(id)),
    );
    on('room:addBot', (req: unknown) => {
      const p = parse(seatRequestSchema, req);
      return p.ok ? inRoom((room) => room.addBot(p.value.seat))() : p;
    });
    on('room:removeBot', (req: unknown) => {
      const p = parse(seatRequestSchema, req);
      return p.ok ? inRoom((room) => room.removeBot(p.value.seat))() : p;
    });
    on('room:setPlayers', (req: unknown) => {
      const p = parse(setPlayersSchema, req);
      return p.ok ? inRoom((room) => room.setPlayers(p.value.players))() : p;
    });
    on(
      'room:start',
      inRoom((room, id) =>
        room.seatOf(id) === null
          ? { ok: false, error: 'Only players at the table can start the game.' }
          : room.start(rooms.newSeed()),
      ),
    );
    let lastReaction = 0;
    on('room:react', (req: unknown): Result<undefined> => {
      const p = parse(reactionSchema, req);
      if (!p.ok) return p;
      const cur = currentRoom();
      if (!cur) return { ok: false, error: 'You are not in a room.' };
      const now = Date.now();
      if (now - lastReaction < 800) return { ok: false, error: 'Easy there!' };
      lastReaction = now;
      const member = cur.room.members.get(cur.memberId)!;
      io.to(`room:${cur.room.code}`).emit('room:reaction', {
        memberId: member.id,
        name: member.name,
        seat: cur.room.seatOf(member.id),
        emoji: p.value.emoji,
      });
      return { ok: true, value: undefined };
    });

    on('game:action', (action: unknown) => {
      const p = parse(clientActionSchema, action);
      return p.ok ? inRoom((room, id) => room.act(id, p.value))() : p;
    });

    socket.on('disconnect', () => detach());
  });
}
