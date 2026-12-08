import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import { type RoomManagerOptions, RoomManager } from './rooms.js';
import type { StatsReply } from '@setback/protocol';
import { storeFromEnv } from './store.js';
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

  const store = opts.store ?? storeFromEnv();
  await store.init();
  fastify.log.info({ store: store.kind }, 'room store ready');

  // eslint-disable-next-line prefer-const
  let io: GameServer;
  const rooms = new RoomManager({
    ...opts,
    store,
    onUpdate: (room, events) => broadcastRoom(io, room, events),
  });

  fastify.get('/healthz', async (_req, reply) => {
    try {
      await store.ping();
      return { ok: true, store: store.kind, rooms: rooms.rooms.size };
    } catch {
      return reply.code(503).send({ ok: false, store: store.kind, error: 'database unreachable' });
    }
  });

  fastify.get<{ Querystring: { players?: string } }>(
    '/api/stats',
    async (req, reply): Promise<StatsReply | void> => {
      reply.header('Cache-Control', 'no-store');
      const playerCount = req.query.players === '3' ? 3 : 4;
      try {
        return { playerCount, players: await store.stats(playerCount) };
      } catch (e) {
        fastify.log.error({ err: e }, 'stats query failed');
        return reply.code(503).send({ error: 'Stats are unavailable right now.' });
      }
    },
  );

  if (existsSync(WEB_DIST)) {
    await fastify.register(fastifyStatic, {
      root: WEB_DIST,
      // Hashed build assets never change, so let browsers cache them for a long time.
      setHeaders: (res, path) => {
        if (path.includes('/assets/'))
          res.header('Cache-Control', 'public, max-age=31536000, immutable');
        else res.header('Cache-Control', 'no-cache');
      },
    });
    // SPA fallback: page routes like /r/ABCD serve index.html. Missing files stay 404s.
    fastify.setNotFoundHandler((req, reply) => {
      const path = req.url.split('?')[0] ?? '';
      const looksLikeFile = /\.[a-z0-9]+$/i.test(path);
      if (
        (req.method === 'GET' || req.method === 'HEAD') &&
        !looksLikeFile &&
        !path.startsWith('/socket.io') &&
        !path.startsWith('/api/')
      ) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'Not found' });
    });
  }

  io = new Server(fastify.server, {
    serveClient: false,
    maxHttpBufferSize: 16 * 1024,
    // Clients re-join with their token after any reconnect, so no session recovery is needed.
  });
  attachSocketHandlers(io, rooms, opts.rateLimit);

  const sweep = setInterval(() => void rooms.sweep(), opts.sweepIntervalMs ?? 10 * 60 * 1000);
  sweep.unref();

  // Shutdown order matters: stop changes and save everything *before* players are disconnected,
  // so when they reconnect (to the next server) it loads the latest state.
  fastify.addHook('preClose', async () => {
    clearInterval(sweep);
    await rooms.close();
    await io.close();
  });
  fastify.addHook('onClose', async () => {
    if (!opts.store) await store.close(); // a store passed in is owned by the caller
  });

  return { fastify, io, rooms };
}
