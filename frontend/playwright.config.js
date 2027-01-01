import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: ['results.spec.js', 'home-ux.spec.js', 'pages.spec.js', 'contact.spec.js', 'mi-loto.spec.js'],
  workers: 1,
  forbidOnly: !!process.env.CI,
  use: { baseURL: 'http://127.0.0.1:3001', browserName: 'chromium' },
  // Los resultados se simulan en cada prueba: Flask no hace falta.
  webServer: {
    command: 'node src/server.js',
    url: 'http://127.0.0.1:3001/health',
    env: { PORT: '3001' },
    reuseExistingServer: !process.env.CI,
  },
});
