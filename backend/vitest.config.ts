import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      include: [
        'src/engine/**/*.ts',
        'src/ai/breaker.ts',
        'src/ai/quota.ts',
        'src/ai/cache.ts',
        'src/ai/semaphore.ts',
      ],
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 75,
        statements: 90,
      },
    },
    testTimeout: 10000,
  },
});
