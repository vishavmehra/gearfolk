import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// A bare Vite config for the inline pages' fixture screenshots (tests/splash/shots.ts): no IWSDK or Devvit plugins, and the Devvit web client
// replaced by a stub (there is no host frame outside Reddit). Run from the repo root: `npx vite --config tests/splash/vite.preview.config.ts`.
export default defineConfig({
  publicDir: 'src/client/public',
  resolve: { alias: { '@devvit/web/client': fileURLToPath(new URL('./devvit-stub.ts', import.meta.url)) } },
  optimizeDeps: { entries: ['src/client/splash.html', 'src/client/gazette.html'] },
  server: { port: 5291, strictPort: true },
});
