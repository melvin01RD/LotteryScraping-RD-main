import { test, expect } from '@playwright/test';

test('consulta histórica real en modo solo lectura', async ({page}) => {
  await page.goto('/');
  await page.locator('#fecha-picker').fill('2026-03-14');
  await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  await expect(page.locator('[data-draw-id="13"]')).toContainText('79');
  await expect(page.locator('[data-draw-id="13"]')).toContainText('95');
  await expect(page.locator('[data-draw-id="15"]')).toContainText('14');
  await expect(page.locator('[data-draw-id="15"]')).toContainText('30');
  await expect(page.locator('[data-draw-id="15"]')).toContainText('19');
});
