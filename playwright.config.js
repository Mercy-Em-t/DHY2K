import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
  },
  webServer: {
    command: 'node scripts/serve.mjs',
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: !process.env.CI,
    timeout: 15000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    ...(process.platform === 'linux' || process.env.PW_ENABLE_FIREFOX === '1'
      ? [
          {
            name: 'firefox',
            testMatch: /phase7-vvt-signoff\.spec\.js/,
            use: { ...devices['Desktop Firefox'] },
          },
        ]
      : []),
  ],
});
