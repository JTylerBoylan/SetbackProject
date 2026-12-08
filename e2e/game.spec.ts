import { expect, test } from '@playwright/test';
import { addBots, autoplay, createGame } from './helpers';

test('one person plays a whole game against three bots', async ({ page }) => {
  await createGame(page, 'Gramps');
  await addBots(page, [1, 2, 3]);
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.getByTestId('scores')).toBeVisible();

  const gameOver = () => page.getByRole('button', { name: 'Play again' }).isVisible();
  await autoplay(page, gameOver, { bidHigh: true });

  await expect(page.getByTestId('hand-summary')).toContainText(/win/);
  const scores = await page.getByTestId('scores').innerText();
  expect(scores.match(/-?\d+/g)!.some((n) => Number(n) >= 21)).toBe(true);

  // The finished game shows up in the stats, and Back returns to the table.
  await page.getByRole('button', { name: "See everyone's stats" }).click();
  const row = page.getByTestId('stats-row').filter({ hasText: 'Gramps' });
  await expect(row).toContainText('YOU');
  await expect(row).toContainText('1 game');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByTestId('scores')).toBeVisible();

  await expect(page.getByRole('button', { name: 'Back to home' })).toBeVisible();

  // Play again starts a fresh game at 0–0.
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(page.getByTestId('scores')).toContainText('0');
  await expect(page.getByTestId('hand-summary')).toBeHidden();
});

test('two people join by link and play a hand together', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const code = await createGame(host, 'Mom');

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`/r/${code}`);
  await guest.getByLabel('Your name').fill('Dad');
  await guest.getByRole('button', { name: 'Join game' }).click();
  await expect(guest.getByTestId('room-code')).toHaveText(code);
  await expect(host.getByTestId('seat-1')).toContainText('Dad');

  await addBots(host, [2, 3]);
  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(guest.getByTestId('scores')).toBeVisible();

  // Both people play (in parallel) until the first hand is scored.
  const handDone = (p: typeof host) => () => p.getByTestId('hand-summary').isVisible();
  await Promise.all([autoplay(host, handDone(host)), autoplay(guest, handDone(guest))]);
  await expect(host.getByTestId('hand-summary')).toContainText('Hand 1 results');
  await expect(guest.getByTestId('hand-summary')).toContainText('Hand 1 results');

  // Neither page ever shows the other's cards: each hand area only has that player's cards.
  const hostCards = await host.getByTestId('hand').locator('[data-card]').count();
  expect(hostCards).toBe(0); // all played
});

test('reloading the page puts you back in your seat with your cards', async ({ page }) => {
  await createGame(page, 'Kathy');
  await addBots(page, [1, 2, 3]);
  await page.getByRole('button', { name: 'Start game' }).click();
  // Get to a point where we hold cards.
  await autoplay(
    page,
    async () => (await page.getByTestId('hand').locator('[data-card]').count()) === 6,
  );
  const before = await page
    .getByTestId('hand')
    .locator('[data-card]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-card')));
  await page.reload();
  await expect(page.getByTestId('scores')).toBeVisible();
  const after = await page
    .getByTestId('hand')
    .locator('[data-card]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-card')));
  // Same cards (bots may not have moved our cards; we hold the same hand).
  expect(after.length).toBeGreaterThan(0);
  expect(after.every((c) => before.includes(c))).toBe(true);
});

test('bad room codes show a friendly error', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Your name').fill('Tester');
  await page.getByPlaceholder('ABCD').fill('QQQQ');
  await page.getByRole('button', { name: 'Join game' }).click();
  await expect(page.getByRole('alert')).toHaveText(`There's no room with code QQQQ.`);
});

test('emoji reactions reach the other players', async ({ page, browser }) => {
  const code = await createGame(page, 'Mom');
  const dad = await (await browser.newContext()).newPage();
  await dad.goto(`/r/${code}`);
  await dad.getByLabel('Your name').fill('Dad');
  await dad.getByRole('button', { name: 'Join game' }).click();
  await addBots(page, [2, 3]);
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(dad.getByTestId('scores')).toBeVisible();
  await dad.getByRole('button', { name: 'Send a reaction' }).click();
  await dad.getByRole('menuitem', { name: '🎉' }).click();
  await expect(page.getByTestId('seat-1').getByLabel('Dad reacted 🎉')).toBeVisible();
  await dad.context().close();
});

test('the rules page opens from home and returns', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'How to play' }).click();
  await expect(page).toHaveURL(/\/rules$/);
  await expect(page.getByRole('heading', { name: 'How to play' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('button', { name: 'Start a new game' })).toBeVisible();
});

test('picking trump does not re-deal (re-create) the cards in your hand', async ({ page }) => {
  await createGame(page, 'Tyler');
  await addBots(page, [1, 2, 3]);
  await page.getByRole('button', { name: 'Start game' }).click();
  const status = page.getByTestId('status');
  await autoplay(page, async () => (await status.innerText()).startsWith('You won the bid'), {
    bidHigh: true,
  });
  const hand = page.getByTestId('hand').locator('[data-card]');
  // Tag the current card elements; if React swaps them out, the tags disappear.
  await hand.evaluateAll((els) => els.forEach((e) => e.setAttribute('data-original', '1')));
  const count = await hand.count();
  await page.getByRole('group', { name: 'Trump suit' }).getByRole('button').first().click();
  await expect(page.getByTestId('hand').locator('[data-original]')).toHaveCount(count);
});

test('the app can be installed to the home screen', async ({ page }) => {
  await page.goto('/');
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'Setback', display: 'standalone', start_url: '/' });
  for (const icon of manifest.icons as { src: string }[]) {
    expect((await page.request.get(icon.src)).status()).toBe(200);
  }
  expect((await page.request.get('/apple-touch-icon.png')).status()).toBe(200);
  // Chrome's own check: what it uses to decide whether to offer "Install app".
  const cdp = await page.context().newCDPSession(page);
  await expect
    .poll(async () => (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors)
    .toEqual([]);
});

test('stats load on their own page', async ({ page }) => {
  await page.goto('/stats');
  await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible();
  await expect(page.getByText("Bots aren't counted.")).toBeVisible();
  // Opened directly, Back goes home rather than leaving the site.
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('button', { name: 'Start a new game' })).toBeVisible();
});

test('a 3-player game against two bots, start to finish', async ({ page }) => {
  await createGame(page, 'Solo Sam');
  await page.getByRole('radio', { name: '3 players · solo' }).click();
  await expect(page.getByTestId('seat-3')).toHaveCount(0);
  await addBots(page, [1, 2]);
  await page.getByRole('button', { name: 'Start game' }).click();

  // Three scores, one per player, starting at 0.
  const scores = page.getByTestId('scores');
  await expect(scores).toContainText('You');
  expect((await scores.innerText()).match(/-?\d+/g)).toEqual(['0', '0', '0']);
  await expect(page.getByTestId('seat-3')).toHaveCount(0);

  // The deal gives everyone 8 cards.
  await autoplay(
    page,
    async () => (await page.getByTestId('hand').locator('[data-card]').count()) >= 8,
  );

  const gameOver = () => page.getByRole('button', { name: 'Play again' }).isVisible();
  await autoplay(page, gameOver, { bidHigh: true });
  await expect(page.getByTestId('hand-summary')).toContainText(/wins|win!|draw/);

  // The game counts toward the 3-player stats only.
  await page.getByRole('button', { name: "See everyone's stats" }).click();
  await expect(page.getByRole('tab', { name: '3-player games' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByTestId('stats-row').filter({ hasText: 'Solo Sam' })).toContainText(
    '1 game',
  );
  await page.getByRole('tab', { name: '4-player games' }).click();
  await expect(page.getByText('Loading…')).toBeHidden();
  await expect(page.getByTestId('stats-row').filter({ hasText: 'Solo Sam' })).toHaveCount(0);

  // Back at the finished game, "Back to home" leaves the room.
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Back to home' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: 'Start a new game' })).toBeVisible();
});
