import { defineConfig } from 'vite';

// A bare Vite config for the fixture page: no IWSDK or Devvit plugins, so `npx vite --config tests/ui/vite.preview.config.ts` serves
// tests/ui/preview.html (run it from the repo root). Fonts come from the app's public folder, as in the real build.
export default defineConfig({
  publicDir: 'src/client/public',
  optimizeDeps: { entries: ['tests/ui/preview.html'] },
  server: { port: 5188, strictPort: true },
});
