import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as connect } from 'socket.io-client';
import { type App, buildApp } from '../src/app.js';

let app: App;
let url: string;

beforeAll(async () => {
  app = await buildApp();
  await app.fastify.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.fastify.server.address();
  url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});
afterAll(async () => {
  await app.fastify.close();
});

describe('server', () => {
  it('responds to /healthz', async () => {
    const res = await app.fastify.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, store: 'memory', rooms: 0 });
  });

  it('serves stats as JSON, never cached', async () => {
    const res = await app.fastify.inject({ method: 'GET', url: '/api/stats' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({ playerCount: 4, players: [] });
    const three = await app.fastify.inject({ method: 'GET', url: '/api/stats?players=3' });
    expect(three.json()).toEqual({ playerCount: 3, players: [] });
  });

  it('accepts socket connections', async () => {
    const socket = connect(url, { transports: ['websocket'] });
    await new Promise((resolve) => socket.once('connect', () => resolve(null)));
    expect(socket.connected).toBe(true);
    socket.close();
  });
});

describe('static files', () => {
  it('serves the app for page routes but 404s for missing files', async () => {
    const { existsSync } = await import('node:fs');
    const { WEB_DIST } = await import('../src/app.js');
    if (!existsSync(WEB_DIST)) return; // web not built in this run
    const page = await app.fastify.inject({ method: 'GET', url: '/r/ABCD' });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    const missing = await app.fastify.inject({ method: 'GET', url: '/assets/nope.js' });
    expect(missing.statusCode).toBe(404);
  });
});
