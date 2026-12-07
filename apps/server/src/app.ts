import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import { type RoomManagerOptions, RoomManager } from './rooms.js';
import { type GameServer, type RateLimit, attachSocketHandlers, broadcastRoom } from './socket.js';

const here = dirname(fileURLToPath(import.meta.url));
/** Built web client (apps/web/dist), served by this same process in production. */
export const WEB_DIST = resolve(here, '../../web/dist');

export interface App {
  fastify: FastifyInstance;
  io: GameServer;
  rooms: RoomManager;
}

export interface AppOptions extends Omit<RoomManagerOptions, 'onUpdate' | 'onDelete'> {
  logger?: boolean;
  /** How often idle rooms are cleaned up. */
  sweepIntervalMs?: number;
  rateLimit?: RateLimit;
}

export async function buildApp(opts: AppOptions = {}): Promise<App> {
  const fastify = Fastify({ logger: opts.logger ?? false });

  // eslint-disable-next-line prefer-const
  let io: GameServer;
  const rooms = new RoomManager({
    ...opts,
    onUpdate: (room, events) => broadcastRoom(io, room, events),
  });
  const restored = await rooms.restore();
  if (restored) fastify.log.info({ restored }, 'restored rooms');

  fastify.get('/healthz', async () => ({ ok: true, rooms: rooms.rooms.size }));

  if (existsSync(WEB_DIST)) {
    await fastify.register(fastifyStatic, { root: WEB_DIST, wildcard: false });
    // SPA fallback: any unknown GET (e.g. /r/ABCD) serves index.html.
    fastify.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/socket.io')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'Not found' });
    });
  }

  io = new Server(fastify.server, {
    serveClient: false,
    maxHttpBufferSize: 16 * 1024,
    // Phones drop connections when the screen locks; give them a while to come back.
    connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 },
  });
  attachSocketHandlers(io, rooms, opts.rateLimit);

  const sweep = setInterval(() => rooms.sweep(), opts.sweepIntervalMs ?? 10 * 60 * 1000);
  sweep.unref();

  fastify.addHook('onClose', async () => {
    clearInterval(sweep);
    await rooms.close();
    await io.close();
  });

  return { fastify, io, rooms };
}
