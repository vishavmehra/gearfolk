import { defineConfig } from 'vite';
import { devvit } from '@devvit/start/vite';
import { iwsdkDev } from '@iwsdk/vite-plugin-dev';

// iwsdkDev() supplies `virtual:iwsdk-project` and the three decoder rewrites; devvit() must come last. Devvit's plugin turns
// sourcemaps on by default (client and server): they stay off.
export default defineConfig({
  plugins: [iwsdkDev(), devvit({ client: { build: { sourcemap: false } }, server: { build: { sourcemap: false } } })],
  build: { target: 'esnext' },
  esbuild: { target: 'esnext' },
  // @drawcall/uikitml otherwise pulls a second three/@pmndrs/uikit graph (its own three vs the app's super-three alias). Duplicate
  // Component classes break instanceof checks ("Only pmndrs/uikit components can be added as children").
  resolve: { dedupe: ['three', '@pmndrs/uikit', '@pmndrs/uikit-horizon', '@pmndrs/uikit-lucide'] },
  base: './',
});
