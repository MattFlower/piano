import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  base: './', // relative asset paths, so the build also works inside the iPad app
  plugins: [svelte()],
  server: { host: true }, // reachable from the iPad on the same Wi-Fi
  test: { include: ['src/**/*.test.ts'] },
});
