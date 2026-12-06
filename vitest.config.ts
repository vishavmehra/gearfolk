import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts on purpose: that file loads the IWSDK dev plugin and the Devvit build plugin, which must not run during unit tests.
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
