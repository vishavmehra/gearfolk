import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts on purpose: that file loads the IWSDK dev plugin and the Devvit build plugin, which must not run during unit tests.
export default defineConfig({
  // 400-day sweeps and jsdom score cards take seconds; parallel worktree builds can push them past the 5 s default.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
});
