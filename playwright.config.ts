import { defineConfig } from '@playwright/test';

// E2E runs against the production build in dist/client, served by tests/e2e/serve-dist.mjs (`vite preview` is refused by the
// devvit plugin; never `npm run dev`, which starts devvit). The /api
// endpoints are stubbed per test (tests/e2e/fixture-api.ts), so no server is needed. Files end in `.e2e.ts` so vitest skips them.
// `E2E_PORT` picks another port (several checkouts on one machine each serve their own dist).
const PORT = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.e2e.ts',
  // Chromium draws the bench in software here (no GPU in CI or on the build machine): browsers side by side starve each other and every wait runs long.
  workers: 1,
  expect: { timeout: 20_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'phone',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
    {
      name: 'desktop',
      use: {
        browserName: 'chromium',
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
  webServer: {
    command: `npx vite build && node tests/e2e/serve-dist.mjs ${PORT}`,
    url: `http://127.0.0.1:${PORT}/splash.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
