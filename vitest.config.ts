import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
    pool: 'forks',
    // Every library write in the unit suite stays under the repo's .tmp (core/safety/writeGuard),
    // so a test that forgets to fence itself can't reach a real library.
    env: {
      BOOGIE_PICTURE_SEARCH: 'off',
      BOOGIE_WRITABLE_ROOTS: resolve(import.meta.dirname, '.tmp'),
    },
  },
});
