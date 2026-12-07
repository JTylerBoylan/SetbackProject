import { defineConfig, devices } from '@playwright/test';

const PORT = 4500;

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
  },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
  webServer: {
    // Uses the production build (run `pnpm build` first).
    command: 'node apps/server/dist/index.js',
    port: PORT,
    env: { PORT: String(PORT), BOT_DELAY_MS: '40' },
    reuseExistingServer: !process.env.CI,
  },
});
