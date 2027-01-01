import { test, expect } from '@playwright/test';

// Contra el Express real: comprueba que CSP y SRI no bloqueen nada de lo que usa cada página.
const pages = ['/', '/advertise.html', '/pages/contacto.html', '/pages/nosotros.html',
  '/pages/privacidad.html', '/pages/mi-loto-ai.html', '/no-existe/tampoco'];

for (const url of pages) {
  test(`sin errores de consola ni bloqueos de CSP: ${url}`, async ({ page }) => {
    const missing = url.startsWith('/no-existe');
    const problems = [];
    page.on('pageerror', error => problems.push(String(error)));
    page.on('console', message => {
      // Chromium registra como error el propio 404 del documento.
      if (message.type() === 'error' && !(missing && message.location().url.endsWith(url))) problems.push(message.text());
    });
    page.on('requestfailed', request => problems.push(`${request.url()} ${request.failure()?.errorText}`));
    await page.route('**/api/results/**', route => route.fulfill({ json: { min_date: '2026-01-01', results: [], latest_date: null } }));
    await page.route('**/api/loto/draws**', route => route.fulfill({ json: { draws: [] } }));
    const response = await page.goto(url, { waitUntil: 'networkidle' });
    expect(response.status()).toBe(missing ? 404 : 200);
    await expect(page.locator('h1')).toBeVisible();
    if (url !== '/pages/mi-loto-ai.html') {
      // Bootstrap y Font Awesome cargan de verdad desde los CDN.
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bs-blue'))).not.toBe('');
      expect(await page.evaluate(() => document.fonts.check('900 16px "Font Awesome 6 Free"'))).toBe(true);
    }
    expect(problems).toEqual([]);
  });
}

test('el título de Anúnciate se lee sobre el fondo oscuro en modo claro', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('color-mode', 'light'));
  await page.goto('/advertise.html');
  await expect(page.locator('body')).toHaveClass(/light-mode/);
  await expect(page.locator('.adv-hero .hero-title')).toHaveCSS('color', 'rgb(255, 255, 255)');
});
