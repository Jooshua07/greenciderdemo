import { defineConfig } from '@playwright/test';

const port = process.env.DEMO_TEST_PORT || '4173';

export default defineConfig({
  testDir: './tests',
  workers: 2,
  timeout: 30000,
  use: {
    baseURL: 'http://127.0.0.1:' + port,
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    actionTimeout: 6000,
    headless: true,
    trace: 'retain-on-failure'
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port ' + port + ' --strictPort --bypass-lock',
    url: 'http://127.0.0.1:' + port,
    reuseExistingServer: !process.env.CI,
    timeout: 30000
  }
});
