import { test, expect } from '@playwright/test';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { contactRouter } from '../src/contact.js';

function closeTestServer(server) {
  return new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  });
}

for (const pageName of ['advertise.html', 'pages/contacto.html']) {
  test('Consulta sin cliente de correo — ' + pageName, async ({ page }) => {
    const calls = [];
    const app = express().use(express.static(fileURLToPath(new URL('../public/', import.meta.url))));
    app.use('/api/contact', contactRouter({
      RESEND_API_KEY: 'fake', CONTACT_FROM: 'a@example.org', CONTACT_TO: 'b@example.org'
    }, async (_, options) => {
      calls.push(options);
      return calls.length === 1 ? new Response('', { status: 503 }) : Response.json({ id: 'mock' });
    }));
    const server = app.listen(0, '127.0.0.1');
    try {
      await new Promise(resolve => server.once('listening', resolve));
      const origin = 'http://127.0.0.1:' + server.address().port;
      await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
      await page.goto(origin + '/' + pageName, { waitUntil: 'domcontentloaded' });
      if (pageName === 'advertise.html') {
        for (const plan of ['Banner Superior', 'Patrocinio', 'Banner Lateral']) {
          await page.locator('[data-plan="' + plan + '"]').click();
          await expect(page.locator('#plan')).toHaveValue(plan);
        }
      }
      const form = page.locator('[data-contact]');
      await form.locator('#nombre').fill('Ana');
      await form.locator('[name=correo]').fill('ana@example.org');
      await form.locator('#telefono').fill('+1 (809) 555-0123');
      await form.locator('#mensaje').fill('Consulta');
      await form.locator('button').click();
      await expect(form.getByRole('status')).toContainText('No pudimos');
      await expect(form.locator('#mensaje')).toHaveValue('Consulta');
      await form.locator('button').click();
      await expect(form.getByRole('status')).toContainText('Gracias');
      await expect(form.locator('#mensaje')).toHaveValue('');
      expect(calls).toHaveLength(2);
      expect(calls[0].headers['Idempotency-Key']).toEqual(calls[1].headers['Idempotency-Key']);
    } finally {
      await page.close();
      await closeTestServer(server);
    }
  });
}

for (const pageName of ['advertise.html', 'pages/contacto.html']) {
  for (const [width, height] of [[390, 844], [1366, 768]]) {
    for (const mode of ['dark', 'light']) {
      test(`${pageName} ${width}px modo ${mode}`, async ({ page }) => {
        const app = express().use(express.static(fileURLToPath(new URL('../public/', import.meta.url))));
        const server = app.listen(0, '127.0.0.1');
        try {
          await new Promise(resolve => server.once('listening', resolve));
          const origin = `http://127.0.0.1:${server.address().port}`;
          await page.setViewportSize({ width, height });
          await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
          await page.addInitScript(value => localStorage.setItem('color-mode', value), mode);
          await page.goto(`${origin}/${pageName}`, { waitUntil: 'domcontentloaded' });
          await expect(page.locator('body')).toHaveClass(mode === 'light' ? /light-mode/ : /^(?!.*light-mode).*$/);
          await expect(page.locator('[data-contact]')).toBeVisible();
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          if (pageName === 'advertise.html') {
            await expect(page.locator('[data-plan]')).toHaveCount(3);
            for (const plan of ['Banner Superior', 'Patrocinio', 'Banner Lateral']) {
              await page.locator(`[data-plan="${plan}"]`).click();
              await expect(page.locator('#plan')).toHaveValue(plan);
            }
          }
          await page.locator('#toggleDarkMode').click();
          await expect(page.locator('body')).toHaveClass(mode === 'dark' ? /light-mode/ : /^(?!.*light-mode).*$/);
        } finally {
          await page.close();
          await closeTestServer(server);
        }
      });
    }
  }
}
