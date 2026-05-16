import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/regtest/counter-smoke.test.ts', 'test/regtest/fixtures/**'],
    environment: 'node',
  },
});
