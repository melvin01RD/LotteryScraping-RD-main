import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'contact.spec.js',
  workers: 1,
  use: { browserName: 'chromium', channel: 'chrome' }
});
