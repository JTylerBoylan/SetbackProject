# Setback

A family card game, rebuilt. Four players in two partnerships bid, name trump and race to 21.
See [PROJECT_PLAN.md](PROJECT_PLAN.md) for the full rules and the roadmap.

## Layout

| Path                | What                                                                    |
| ------------------- | ----------------------------------------------------------------------- |
| `packages/protocol` | Socket message types and Zod validation shared by server and client     |
| `packages/engine`   | Pure, deterministic rules engine, plus a bot (TypeScript, fully tested) |
| `apps/server`       | Fastify + Socket.IO game server; also serves the built client           |
| `apps/web`          | React + Vite + Tailwind client                                          |

## Develop

```sh
corepack enable
pnpm install
pnpm dev        # server on :3000, client on :5173 (proxied)
pnpm test       # unit + integration tests
pnpm build && pnpm e2e   # browser tests (Playwright)
pnpm lint && pnpm typecheck
```

## Production

```sh
pnpm build && PORT=3000 pnpm start
# or
docker build -t setback . && docker run -p 3000:3000 setback
```

The app deploys to [Railway](https://railway.com) using the `Dockerfile`. `railway.json` sets the `/healthz` health check.
Railway provides `PORT` automatically. Optional: `BOT_DELAY_MS` (default 900) sets how long bots pause before moving.

The original 2022 version is preserved in git history (tag `legacy-2022`).
