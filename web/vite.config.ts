import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  server: { host: true }, // reachable from the iPad on the same Wi-Fi
  test: { include: ['src/**/*.test.ts'] },
});
