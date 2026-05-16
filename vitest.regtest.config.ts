import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/regtest/**/*.test.ts'],
    exclude: ['test/regtest/fixtures/**'],
    environment: 'node',
    testTimeout: 300_000,
    hookTimeout: 300_000,
  },
});
