# Setback Reimplementation: Project Plan

**Goal:** Rebuild the family Setback game from scratch as a modern, well-tested, mobile-friendly multiplayer web app, deployed on Railway. The only thing kept from the 2022 version is **the rules**. Code, UI, assets and architecture are all new.

---

## 1. The rules (taken from the 2022 `server.js`)

This is the spec the new rules engine has to match. Items marked ⚠️ were confirmed as house rules (see §9).

### Table & deck

- 4 players in 2 fixed partnerships, with partners sitting across from each other (seats 0+2 vs 1+3).
- 53-card deck: a standard 52 plus **one Joker**.
- Dealer is picked at random for the first hand, then moves one seat left each hand.
- **Milking:** before dealing, the dealer may "milk" the deck. In the old code this reversed the deck order. It is a family tradition, so keep it as an optional flourish.

### Deal

- Each player gets 6 cards, and 6 more go face down to the **kitty** (the old code called it the "pile").

### Bidding

- There is **one round** of bidding, starting with the player left of the dealer and ending with the dealer.
- Possible bids are **1–6**, **6-and-Out**, or **Pass**. Each bid must be strictly higher than the current high bid.
- The first bidder **may not pass**, so someone always holds a bid.
- A 6-and-Out bid ends the bidding immediately.
- The winning bidder takes the kitty, so they hold 12 cards.

### Trump & discard

- The bidder names trump.
- **Trump cards**, from high to low: **Joker > A > K > Q > J > off-jack > 10 > 9 … 2**. The off-jack is the other Jack of the same color.
- **Every player discards all non-trump cards.** Joker and off-jack count as trump and are kept.
- The bidder keeps at most 6 trump and chooses which extras to discard. ⚠️ Other players with more than 6 cards are trimmed automatically.
- The dealer then deals from the deck to bring every player back up to 6 cards.

### Trick play (6 tricks)

- The bidder leads the first trick, and **that first lead must be trump**.
- **Follow suit if you can, but trump may always be played**, even when you hold the led suit.
- When Joker or off-jack is led, the led suit is trump.
- The highest trump wins the trick. With no trump played, the highest card of the led suit wins.
- The winner of a trick leads the next one.

### Points per hand (6 available)

| Point                                                                               | Goes to                                                                       |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **High**: highest natural trump played                                              | team that captured it                                                         |
| **Low**: lowest natural trump played                                                | team that **captured** it ⚠️                                                  |
| **Jack** of trump                                                                   | team that captured it (only if it was played)                                 |
| **Off-Jack**                                                                        | team that captured it (only if it was played)                                 |
| **Joker**                                                                           | team that captured it (only if it was played)                                 |
| **Game**: most game-count in captured cards (10=10, A=4, K=3, Q=2, J=1, Joker=5 ⚠️) | higher total. **Ties go to the bidder's team** (house rule, changed after M6) |

### Scoring

- **Bidding team makes its bid:** it scores all the points it took.
- **Bidding team misses its bid:** it loses the bid amount (it is "set back").
- **Defending team** always scores the points it took.
- **6-and-Out:**
  - If the bidder takes all 6 points, their team goes straight to 21 and wins. If their score was negative, it goes to 0 instead.
  - If they take fewer than 6, their team loses 21.
- First team to **21** wins. ⚠️ If both teams reach 21 on the same hand, the **dealer's team** wins.

---

## 2. Product scope

### MVP (v1)

- Create a private game room with a short code (e.g. `KX7Q`) and share the link with family.
- Join with a display name, pick a seat or team, and start the game once all 4 seats are filled.
- The full rules above, enforced on the server, with illegal cards greyed out in the UI.
- **Reconnects:** a refresh or dropped phone connection puts you back in your seat with your hand.
- Readable status ("Mom is bidding…"), scoreboard, bid and trump indicator, last-trick review.
- A summary at the end of each hand showing who captured High, Low, Jack, Off-Jack, Joker and Game. (This was on the old TODO list.)
- Mobile-first, responsive layout that works on phones held in portrait.

- **Bots** to fill empty seats, for 2–3 humans or solo practice.

### v1.1 and later

- Game history and stats per player, kept in a database.
- Sound effects, animations, emoji reactions, table chat.
- An installable app (PWA).

### Out of scope for v1

- Accounts and passwords. Names plus a per-browser session token are enough for family play.
- Public matchmaking and ranked play.

---

## 3. Architecture

```
┌────────────── Browser (React SPA) ───────────────┐
│  UI ⇄ client store ⇄ socket client               │
└─────────────────────────┬────────────────────────┘
                          │ WebSocket (Socket.IO), same origin
┌─────────────────────────▼────────────────────────┐
│  Node server (one Railway service)                │
│   • HTTP: serves built SPA + /healthz             │
│   • Socket layer: auth token → seat, rooms        │
│   • Room manager: Map<roomCode, Room>             │
│   • Rules engine (pure, shared package)           │
│   • Persistence adapter (memory → Postgres)       │
└───────────────────────────────────────────────────┘
```

**Key design decisions**

1. **Pure, deterministic rules engine.** The rules live in one function, `reduce(state, action) → state | error`. It does no I/O, uses no timers and takes its RNG as a seeded input. The server runs it as the authority, and the client imports the same code to grey out illegal moves. This is what makes the rules testable.
2. **The server is authoritative and hides private information.** Each client gets only its _own_ hand, plus card counts for the other players. Nobody sees the deck or the kitty. The old app sent everything to everyone; the new one won't.
3. **Typed actions** replace the old single "PLAY" button: `startGame`, `milk`, `deal`, `bid`, `chooseTrump {suit, discards}`, `dealFill`, `playCard`, `nextHand`, `newGame`.
4. **One deployable service.** The same Node process serves the static client and the WebSocket. That means no CORS setup and one Railway service.
5. **Room state is saved after every action** (Postgres from milestone 5 on), so a Railway redeploy or restart does not wipe an active game.

---

## 4. Tech stack

| Layer        | Choice                                                                       | Why                                                     |
| ------------ | ---------------------------------------------------------------------------- | ------------------------------------------------------- |
| Language     | **TypeScript** everywhere                                                    | Shared types between client, server and engine          |
| Monorepo     | **pnpm workspaces**: `packages/engine`, `apps/server`, `apps/web`            | Engine shared without publishing                        |
| Engine tests | **Vitest** + **fast-check** (property tests)                                 | Rules correctness is the core risk                      |
| Server       | **Node 22**, **Fastify** + **Socket.IO**                                     | Socket.IO handles reconnects and rooms out of the box   |
| Validation   | **Zod** schemas for every socket message                                     | Never trust client payloads                             |
| Client       | **React** + **Vite** + **Tailwind CSS**, **Zustand** store                   | Fast dev loop, small bundle                             |
| Cards        | Card faces drawn in SVG/CSS (no image sprites)                               | Crisp at any size, easy theming, no licensing questions |
| E2E          | **Playwright**, 4 browser contexts playing a full game                       | Proves the multiplayer flow works                       |
| Persistence  | **Postgres** (Railway plugin) via **Drizzle ORM**                            | Game survives redeploys; enables stats later            |
| CI           | **GitHub Actions**: lint, typecheck, unit, E2E                               | Gate merges to `main`                                   |
| Deploy       | **Railway**, deployed from GitHub on push to `main`, built from a Dockerfile | Matches the stated target                               |

---

## 5. Repository layout

```
/
├── packages/engine/        # pure rules: cards, deck, bidding, tricks, scoring
│   ├── src/
│   └── test/
├── apps/server/            # Fastify + Socket.IO, room manager, persistence
├── apps/web/               # React SPA
├── e2e/                    # Playwright full-game tests
├── Dockerfile
├── railway.json
├── .github/workflows/ci.yml
└── PROJECT_PLAN.md
```

The legacy `server.js`, `public/` and the PNG card images are **deleted** in milestone 0. They stay available in git history and are tagged `legacy-2022` for reference.

---

## 6. Milestones

Sizes are rough estimates of effort, not calendar time.

### M0: Reset & scaffolding (S). ✅ Done

- Tag the current commit `legacy-2022`, then remove the old code.
- Set up the pnpm monorepo, TS configs, ESLint/Prettier, Vitest and the GitHub Actions CI skeleton.
- Add a "hello world" server that serves the Vite app, plus `/healthz`.
- **Done when:** CI is green and `pnpm dev` runs the client and server together.

### M1: Rules engine (M, the most important milestone). ✅ Done

- Card model: `{suit, rank}` or Joker. Helpers for trump membership, effective suit (off-jack and Joker count as trump), and trick ranking.
- State machine phases: `lobby → dealing → bidding → trump → refill → playing → handOver → gameOver`.
- Legal-move generator (`legalActions(state, seat)`), so the UI and bots share one source of truth.
- Scoring: High/Low/Jack/Off-Jack/Joker/Game, bid made or set, the 6-and-Out cases, game end and tiebreak.
- `viewFor(state, seat)` redacts other players' private information.
- **Tests:**
  - Table-driven tests for every rule in §1, including each ⚠️ quirk.
  - Property tests: 53 unique cards are always conserved; every hand ends with exactly 6 tricks; points awarded are never more than 6; a random-legal-move simulator completes 10k games without throwing.
- **Done when:** 100% branch coverage on scoring and legality.

### M2: Server & rooms (M). ✅ Done

- Room lifecycle: create (code), join or seat, leave, abandoned-room cleanup (TTL).
- Session token stored in `localStorage`, mapped to a seat, used for reconnects.
- Zod-validated actions → engine → broadcast each player's redacted view.
- Rate limiting and basic abuse guards: max room count, message size limits.
- **Done when:** a scripted 4-client test plays a full game over real sockets.

### M3: Web client (L). ✅ Done

- Screens: Home (create/join), Lobby (seats and teams, share link), Table, Hand summary, Game over.
- Table: own hand at the bottom, partner at the top, opponents on the sides; trick area, scoreboard, current bid/trump, turn highlight.
- Bidding panel, trump picker with discard selection (the bidder chooses which trump to drop), illegal cards dimmed.
- Mobile portrait layout first, desktop second. Basic accessibility (focusable cards, ARIA labels).
- **Done when:** the family can play a full game on phones on a local network.

### M4: Deploy to Railway (S). ✅ Done

- Multi-stage Dockerfile: build engine, web and server, then a slim runtime image running `node apps/server/dist`.
- Server listens on `process.env.PORT`. `railway.json` sets the healthcheck path to `/healthz` and a restart policy.
- Railway project setup:
  - service linked to the GitHub repo, auto-deploying `main`
  - **PR preview environments** turned on
  - optional custom domain
- Make sure the Railway domain allows WebSockets (it does by default) and that **sticky sessions are not needed**, because v1 runs a single replica.
- **Done when:** a public URL is live, deploys happen on merge, and the healthcheck passes.

### M5: Persistence & resilience (M). ✅ Done

- Add the Postgres plugin on Railway (`DATABASE_URL`). Drizzle schema: `rooms(code, state jsonb, version, updated_at)` and `games(...)` for history.
- Save state after each action; load active rooms at boot. A redeploy in the middle of a game becomes a reconnect blip.
- Graceful shutdown on `SIGTERM` (Railway sends it on redeploys): flush state, then close sockets.
- **Done when:** restarting the service mid-hand loses no game state (verified in the E2E suite).

### M6: Polish & bots (M). Bots are part of the v1 release.

- Card animations, sounds, last-trick peek, emoji reactions.
- A heuristic bot built on `legalActions`, with simple bidding based on trump strength.

### M7: Stats & PWA (S/M, optional)

- Per-name history: games won, bids made or set, 6-and-Outs.
- PWA manifest and installable icon.

---

## 7. Testing strategy

- **Engine:** unit tests, property tests and seeded full-game simulations. This is where most of the testing effort goes.
- **Server:** integration tests with real Socket.IO clients against an in-memory store.
- **E2E:** Playwright with 4 contexts on fixed seeds, covering at least one normal hand, one set back and one 6-and-Out.
- **CI gate:** lint, typecheck, unit, integration and E2E must all pass before merging to `main` (which deploys).

## 8. Railway specifics (checklist)

- [ ] `PORT` comes from the environment; never hardcode it (the old code used 3000).
- [ ] `/healthz` returns 200 only once the server is ready (and, after M5, connected to the DB).
- [ ] `NODE_ENV=production` and `DATABASE_URL` come from Railway variables (no secrets in the repo).
- [ ] Single replica in v1 (in-memory rooms plus DB snapshots). If we ever scale out, add the Socket.IO Redis adapter and sticky sessions.
- [ ] Graceful `SIGTERM` handling.
- [ ] Logs: structured JSON via Fastify's pino logger, viewable in the Railway log UI.

## 9. House rules (confirmed)

1. **All points go to the team that captured the card**, including Low.
2. **"Dealer goes out":** if both teams reach 21 on the same hand, the dealer's team wins, even with the lower score.
3. **Joker counts 5 toward Game.**
4. **Bids must be strictly higher.** There is no dealer stick and no dealer "take it at the same number".
5. **6-and-Out made while negative** resets the team to 0 instead of winning.
6. **Milking stays.** The dealer may reverse the deck before dealing.
7. **Bots are in v1.** They move from M6 into the MVP.
8. **Domain:** start on the default `*.up.railway.app` domain, and attach the custom domain after the first deploy.
9. Non-bidders never hold more than 6 trump at discard, because they start with 6 cards. The bidder chooses which of their extra trump to discard.
10. **3-player games** (added in M8). Everyone plays for themselves. Each player is dealt 8 and the kitty gets 8; after trump, everyone is refilled to 6, so play is otherwise the same.
    - Anyone, not just the bidder, left with more than 6 trump chooses which extras to drop.
    - Game: a tie that includes the bidder goes to the bidder. A tie between the other two is a draw, and nobody gets the point.
    - If several players reach 21 on the same hand, the bidder goes out. If the bidder isn't one of them, the higher score wins, and an exact tie is a draw.
    - 6 & Out works the same as with 4 players.
    - Stats are kept separately for 3-player games.

## 10. Status & next steps

- ✅ **M0:** the legacy code is tagged `legacy-2022` (local tag) and removed. The pnpm monorepo, TypeScript, ESLint, Prettier, CI, Dockerfile and `railway.json` are in place.
- ✅ **M1:** the rules engine is in `packages/engine`, with 55 tests (unit, property-based and full-game simulations) and about 99% line coverage. It includes a heuristic bot that beats random play.
- Engine decisions made along the way:
  - High and Low are scored separately, so a single natural trump can earn both points. (The old code counted it once.)
  - If the deck runs out during the refill, the discards are shuffled back in. (The old code would have dealt `undefined`.)
  - A bidder holding no trump at the opening lead may lead anything. (The old code locked up.)
- ✅ **M2:** rooms, seats, reconnects, bots and validation are in `apps/server`, with message types in `packages/protocol`. There are 25 server tests, including full games played over real sockets. A full game against bots also ran inside the production Docker image.
  - **Rooms:** 4-letter codes. Joining players fill free seats automatically, and anyone extra watches as a spectator.
  - **Reconnects:** each browser keeps a secret token. Rejoining with it restores the same seat and hand.
  - **Bots:** they can fill empty seats in the lobby. Mid-game, they can take over for a player who has dropped off, and that player can take the seat back when they return.
  - **Safety:** every message is checked against a schema, each connection is rate-limited, and rooms nobody is connected to are deleted after 6 hours.
  - **Saving:** rooms are saved through a `RoomStore` interface after every change and restored on startup. It is in-memory for now; Postgres plugs in at M5.
  - **Config:** `BOT_DELAY_MS` sets how long a bot pauses before moving (default 900 ms).
- ✅ **M3:** the phone-first React client is in `apps/web`.
  - **Screens:** home (create or join by code), join by link (`/r/CODE`), lobby (seats by team, invite link, bots), the table, hand results, and game over with "Play again".
  - **Table:** your hand is at the bottom, your partner at the top, and opponents on the left and right. The trick is in the middle, and the last trick stays visible until the next lead. Badges show the dealer, bids and the high bid; the header shows the trump suit and the score.
  - **Playing cards:** illegal cards are dimmed. Tap a card once to pick it, then tap again (or press "Play this card") to play it.
  - **Bidder's turn:** the bidder sees how many trump each suit would give them, and taps the extra trump to discard.
  - **Ongoing hand:** shows who has captured the Jack, Off-Jack and Joker so far. This was the old TODO.
  - **Game log:** in the ☰ menu.
  - **Connections:** a "Reconnecting…" banner appears when the connection drops, and the client rejoins automatically.
  - **Mid-game seats:** you can take a seat from a bot or an absent player, or swap a bot in for someone who has dropped off.
  - **Layout:** checked on iPhone SE, iPhone 13 and Pixel 7 screen sizes. The table never needs scrolling; the lobby scrolls slightly on the iPhone SE.
  - **Tests:** 7 client unit tests, plus 4 Playwright end-to-end tests in `e2e/`, which now run in CI:
    - a full game against bots
    - two people joining by link
    - reloading the page mid-game
    - a bad room code
- ✅ **M4:** the app is live at **https://setback.jtboylan.io** (Railway, custom domain).
  - **Checked:** `/healthz`, the deployed build matching the latest commit, and 404s for missing files.
  - **Browser tests against the live site:** joining by link and playing a hand, reloading mid-game, and a bad room code.
- ✅ **M5:** rooms are saved to Postgres whenever `DATABASE_URL` is set, so a redeploy no longer ends games. Without it, the server falls back to memory.
  - **Database:** the plain `pg` driver instead of Drizzle, because it is a single table of JSON snapshots. Tables are created on startup, retrying while the database comes up.
  - **Saving:** each room is saved after every change. Saves for one room never overlap, and each save carries a version, so an older write can never replace a newer one.
  - **Loading:** rooms load from the database the first time someone opens them, so a freshly started server never works from a stale copy.
  - **Overlapping deploys:** if two servers briefly run at once and one loses a race, it reloads the newer state instead of overwriting it.
  - **Shutdown on SIGTERM:** the server stops accepting moves, saves every room, then disconnects players. They reconnect to the new server and continue.
  - **Health check:** `/healthz` checks the database and returns 503 if it is unreachable, so a deploy that can't reach Postgres never goes live.
  - **Cleanup:** idle rooms are removed from memory and from the database after 6 hours.
  - **Game history:** finished games are recorded in a `games` table, ready for stats in M7.
  - **Tests:** 14 new tests. They cover the store rules against both memory and real Postgres, ordered saves, race recovery, recording finished games, flushing on shutdown, a full restart that keeps the game, and the 503 health check. CI now runs a Postgres service.
- ✅ **M6:** polish.
  - **Smarter bots:** they bid from an estimate of the points their hand can take, back their partner, steal the bid as dealer, and only go 6 & Out with a hand that can make it. When they throw away cards they keep the trump that scores. In play they pull trump with master cards, give points to a partner who is already winning the trick, and win cheaply. They use only what a player at the table could see. Over 300 seeded games, the new bot won 71.7% against the old one.
  - **Pacing:** after a trick finishes, the cards stay on the table for 1.5 s before the bots carry on, so people can see who took it.
  - **Animations:** played cards slide in from the player's side, a newly dealt hand fans in, reactions pop up, and the player whose turn it is pulses. All of these are turned off when the phone asks for reduced motion.
  - **Sounds and alerts:** sounds are generated in the browser for cards, dealing, tricks, made or set hands, and winning or losing. A mute button sits in the score bar and the setting is remembered. When it becomes your turn, you get a chime, the phone vibrates where supported, and the tab title flashes if the app is in the background.
  - **Emoji reactions:** 8 emoji. They appear next to the sender's seat on every screen, or along the top for spectators. The server checks them and limits how fast they can be sent.
  - **Rules page:** the `/rules` page is linked from the home screen and the in-game menu.
  - **Tests:** bot benchmark and judgement tests, socket tests for reactions and pacing, and browser tests for reactions and the rules page.
- ✅ **M7:** stats and an installable app.
  - **Stats by name:** there are no accounts, so people are matched by name, ignoring capital letters and surrounding spaces. The `/stats` page lists games played, wins and win %, bids made out of bids won, and 6 & Outs made out of tried. Your own row is highlighted, and the list is sorted by wins. Bots aren't counted. The page is linked from the home screen, the in-game menu and the game-over screen.
  - **Data:** each hand a person wins the bid on goes into a new `hands` table as it is scored, so the numbers count even if a game is never finished. Games come from the `games` table added in M5, so games finished since M5 went live already count. Bids only count from M7 on. Totals are worked out in a single SQL query, and the in-memory store follows the same rules, checked by tests shared between both stores.
  - **Endpoint:** `GET /api/stats` returns the stats as JSON and is never cached. Unknown `/api/` paths return 404 instead of the app page.
  - **Installable app (PWA):** a web manifest, an app icon (an ace and a jack on green felt) in regular, maskable and Apple home-screen versions, and the iPhone tags so "Add to Home Screen" opens full-screen without Safari's toolbars. There is no offline mode, since the game needs the server anyway.
  - **Back buttons:** Back on the Rules and Stats pages goes home when the page was opened directly, instead of leaving the site.
  - **Tests:** the shared stats tests for memory and Postgres, a check that only people's bids are recorded, the endpoint, and browser tests for stats after a full game, opening `/stats` directly, and Chrome's installability check.
- ✅ **M8:** 3-player games, with the rules in §9.10.
  - **Engine:** the number of players (3 or 4) is part of the game state. With 3 players, each seat is its own team, so scores, points and game counts are kept per team for any number of teams, and the 4-player rules come out as the special case of two teams. The new `discard` step comes after trump is named, for anyone other than the bidder still holding more than 6 trump; it is skipped when nobody is. A game can now end in a draw (`winner: 'draw'`, a `gameDrawn` event).
  - **Bots:** with 3 players there is no partner to back or feed, and they drop their weakest extra trump. Their bidding was tuned by simulation: a bot counting the 8-card kitty as worth 2.2 points won 52% of games against two bots counting 0.6, where a fair share is a third. 4-player bots are unchanged and still pass their benchmark.
  - **Server:** a lobby setting switches a room between 4 and 3 players. Going to 3 frees seat 4, and anyone sitting there becomes a spectator. Rooms and games saved before M8 load as 4-player games. Games and bids record their player count; the database gains a `player_count` column (existing rows are 4-player) and a third score, and a draw is stored with no winner. `GET /api/stats?players=3` returns the 3-player stats.
  - **Web:**
    - **Lobby:** a "4 players · teams / 3 players · solo" switch.
    - **Table:** a 3-seat layout with no one across. The score bar shows each player's name and score, and each player has their own colour.
    - **Discard step:** a panel for dropping extra trump.
    - **Hand summary and game over:** three score boxes, a "Tie: nobody" row when Game is drawn, and game-over text that explains draws and the bidder-goes-out rule.
    - **Stats and rules:** the Stats page has 4-player and 3-player tabs, and the rules page has a 3-player section.
  - **Tests:** 16 engine tests cover dealing, the discard step, scoring, the end-of-game rules and 200 whole bot games. Server tests cover room switching, separate stats, upgrading the live database schema, and recording a whole 3-player game. A browser test plays a 3-player game start to finish.
- ⏭️ **Next:** nothing planned. Ideas for later are in "v1.1 and later".
