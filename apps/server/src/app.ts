import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { Server } from 'socket.io';

const here = dirname(fileURLToPath(import.meta.url));
/** Built web client (apps/web/dist), served by this same process in production. */
export const WEB_DIST = resolve(here, '../../web/dist');

export interface App {
  fastify: FastifyInstance;
  io: Server;
}

export async function buildApp(opts: { logger?: boolean } = {}): Promise<App> {
  const fastify = Fastify({ logger: opts.logger ?? false });

  fastify.get('/healthz', async () => ({ ok: true }));

  if (existsSync(WEB_DIST)) {
    await fastify.register(fastifyStatic, { root: WEB_DIST, wildcard: false });
    // SPA fallback: any unknown GET that isn't an API/socket path serves index.html.
    fastify.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/socket.io'))
        return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'Not found' });
    });
  }

  const io = new Server(fastify.server, { serveClient: false });
  io.on('connection', (socket) => {
    socket.emit('hello', { message: 'Setback server is alive' });
  });

  fastify.addHook('onClose', async () => {
    await io.close();
  });

  return { fastify, io };
}
