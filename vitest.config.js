import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.js'],
    coverage: {
      provider: 'v8',
      include: ['apiClient.js', 'src/**/*.js', 'server/**/*.js', 'db/**/*.js'],
      exclude: ['src/app.js', 'server/index.js'],
      reporter: ['text', 'json-summary'],
    },
  },
});
