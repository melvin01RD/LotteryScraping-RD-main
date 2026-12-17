import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: './e2e', testMatch: ['mi-loto.spec.js', 'results.spec.js'], workers: 1, use: { baseURL: 'http://127.0.0.1:3001', browserName: 'chromium', channel: 'chrome' } });
