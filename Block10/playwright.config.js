import { defineConfig } from '@playwright/test';

const publicUrl = process.env.SHOPLITE_PUBLIC_URL;
export default defineConfig({
  testDir: './tests',
  outputDir: './dist/test-results',
  timeout: 25000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: publicUrl || 'http://127.0.0.1:4173/Block10/',
    channel: process.env.SHOPLITE_BROWSER_CHANNEL,
    viewport: { width: 1440, height: 950 },
    trace: 'retain-on-failure',
  },
  webServer: publicUrl ? undefined : {
    command: 'node scripts/serve.mjs',
    url: 'http://127.0.0.1:4173/Block10/',
    reuseExistingServer: !process.env.CI,
  },
});
