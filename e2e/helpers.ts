import { type Page, expect } from '@playwright/test';

export async function createGame(page: Page, name: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Start a new game' }).click();
  const code = await page.getByTestId('room-code').innerText();
  expect(code).toMatch(/^[A-Z]{4}$/);
  return code;
}

export async function addBots(page: Page, seats: number[]) {
  for (const s of seats) {
    await page.getByTestId(`seat-${s}`).getByRole('button', { name: 'Add bot' }).click();
    await expect(page.getByTestId(`seat-${s}`)).toContainText('Remove');
  }
}

/**
 * Play through the UI, reacting to whatever the status line asks for, until `until` is true.
 * Bids aggressively when `bidHigh` so the trump picker gets exercised.
 */
export async function autoplay(
  page: Page,
  until: () => Promise<boolean>,
  { bidHigh = false, maxSteps = 3000 } = {},
): Promise<void> {
  for (let i = 0; i < maxSteps; i++) {
    if (await until()) return;
    const summary = page.getByTestId('hand-summary');
    if (await summary.isVisible()) {
      const next = summary.getByRole('button', { name: 'Next hand' });
      if (await next.isVisible()) await next.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(50);
      continue;
    }
    const status = await page
      .getByTestId('status')
      .innerText()
      .catch(() => '');
    try {
      if (status.startsWith('Your deal')) {
        await page.getByRole('button', { name: 'Deal', exact: true }).click({ timeout: 2000 });
      } else if (status.startsWith('Your bid')) {
        const bids = page.getByRole('group', { name: 'Bids' });
        const pick = bidHigh
          ? bids.getByRole('button', { name: '6', exact: true })
          : bids.getByRole('button', { name: 'Pass' });
        if (await pick.isEnabled()) await pick.click({ timeout: 2000 });
        else await bids.getByRole('button', { name: '1', exact: true }).click({ timeout: 2000 });
      } else if (status.startsWith('You won the bid')) {
        const suits = page.getByRole('group', { name: 'Trump suit' }).getByRole('button');
        await suits.first().click({ timeout: 2000 });
        const make = page.getByRole('button', { name: /^Make/ });
        while (!(await make.isEnabled())) {
          await page
            .getByTestId('hand')
            .locator('button[data-card]:not([disabled])[aria-pressed="false"]')
            .first()
            .click({ timeout: 2000 });
        }
        await make.click({ timeout: 2000 });
      } else if (status.startsWith('Too many trump')) {
        // 3 players: drop extra trump until the button lights up.
        const drop = page.getByRole('button', { name: /^Drop/ });
        while (!(await drop.isEnabled())) {
          await page
            .getByTestId('hand')
            .locator('button[data-card]:not([disabled])[aria-pressed="false"]')
            .first()
            .click({ timeout: 2000 });
        }
        await drop.click({ timeout: 2000 });
      } else if (status.startsWith('Deal the rest')) {
        await page.getByRole('button', { name: 'Deal the rest' }).click({ timeout: 2000 });
      } else if (status.startsWith('Your')) {
        const card = page.getByTestId('hand').locator('button[data-card]:not([disabled])').first();
        await card.click({ timeout: 2000 });
        await card.click({ timeout: 2000 });
      }
    } catch {
      // The state moved on while we were clicking (e.g. a bot acted). Just look again.
    }
    await page.waitForTimeout(40);
  }
  throw new Error('autoplay: ran out of steps');
}
