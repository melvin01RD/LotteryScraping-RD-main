import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: ['results.spec.js', 'mi-loto.spec.js', 'contact.spec.js'],
  workers: 1,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3001',
    browserName: 'chromium',
    channel: 'chrome'
  }
});
