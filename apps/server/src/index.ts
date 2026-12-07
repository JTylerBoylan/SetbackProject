import { buildApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';

const botDelayMs = process.env.BOT_DELAY_MS ? Number(process.env.BOT_DELAY_MS) : undefined;

const { fastify } = await buildApp({ logger: true, botDelayMs });

// Railway sends SIGTERM on redeploy; close sockets cleanly.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    fastify.log.info({ signal }, 'shutting down');
    fastify.close().then(() => process.exit(0));
  });
}

await fastify.listen({ port, host });
