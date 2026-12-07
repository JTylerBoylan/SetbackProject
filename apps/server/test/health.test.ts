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
    expect(res.json()).toEqual({ ok: true, rooms: 0 });
  });

  it('accepts socket connections', async () => {
    const socket = connect(url, { transports: ['websocket'] });
    await new Promise((resolve) => socket.once('connect', () => resolve(null)));
    expect(socket.connected).toBe(true);
    socket.close();
  });
});
