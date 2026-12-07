import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // `json` writes coverage/coverage-final.json, which CI uploads to Codecov
      reporter: ['html', 'text', 'json']
    }
  }
});
