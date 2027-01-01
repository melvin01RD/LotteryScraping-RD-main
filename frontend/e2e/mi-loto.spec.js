import { test, expect } from '@playwright/test';
test('navegación, generador, favoritos y modo claro', async ({ page }) => {
  await page.goto('/'); await page.getByRole('link',{name:'Mi Loto AI',exact:true}).click(); await expect(page.getByRole('heading',{name:'Mi Loto AI'})).toBeVisible();
  await page.getByRole('button',{name:'Generador',exact:true}).click(); await page.getByRole('button',{name:'Fijar número 01'}).click(); await page.getByRole('button',{name:'Completar al azar'}).click(); await expect(page.locator('#selection')).toContainText('01');
  await page.getByRole('button',{name:'Guardar favorita'}).click(); await expect(page.locator('#message')).toContainText('guardada'); await page.getByRole('button',{name:'Simulador histórico'}).click(); await page.getByRole('button',{name:'Comparar mi combinación'}).click(); await expect(page.locator('#simulation')).toContainText('Sorteos comparados: 336'); await page.reload(); await page.getByRole('button',{name:'Mis combinaciones'}).click(); await expect(page.locator('#favorites')).toContainText('01'); await page.getByRole('button',{name:'Usar en simulador'}).click(); await page.getByRole('button',{name:'Comparar mi combinación'}).click(); await expect(page.locator('#simulation')).toContainText('Sorteos comparados: 336'); await page.getByRole('button',{name:'Cambiar modo de color'}).click(); await expect(page.locator('body')).toHaveClass(/light-mode/);
});
test('frecuencias reales y asistente basado en datos',async({page})=>{await page.goto('/pages/mi-loto-ai.html');await expect(page.locator('#coverage')).toContainText('336 sorteos');await page.locator('#year').selectOption('2026');await expect(page.locator('#coverage')).toContainText('104 sorteos');await page.getByRole('button',{name:'Frecuencias',exact:true}).click();await expect(page.locator('#frequency-list').locator('.frequency-row').first()).toContainText('27');await page.locator('#period').selectOption('11');await expect(page.locator('#frequency-summary')).toContainText('8 sorteos');await page.getByRole('button',{name:'Asistente',exact:true}).click();await page.locator('#question').fill('¿Cuántas veces salió el 10?');await page.getByRole('button',{name:'Consultar',exact:true}).click();await expect(page.locator('#answer')).toContainText('27 veces');});
for(const [width,height] of [[360,800],[390,844],[768,1024],[1366,768],[1920,1080]]) test(`sin desbordamiento ${width}`,async({page},testInfo)=>{await page.setViewportSize({width,height});await page.goto('/pages/mi-loto-ai.html');await page.getByRole('button',{name:'Generador',exact:true}).click();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);if(width===390||width===1366)await page.screenshot({path:testInfo.outputPath(`mi-loto-${width}.png`),fullPage:true});});

test('sorteos: buscar, registrar, avisar de duplicado y ver el nuevo en las estadísticas', async ({ page }) => {
  const saved = { date: '2027-01-02', numbers: ['01', '02', '03', '04', '05', '40'], mas: '07', super_mas: '15' };
  let posts = 0, sent;
  await page.route('**/api/loto/draws', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { draws: [] } });
    sent = route.request();
    return posts++ ? route.fulfill({ status: 409, json: { status: 'exists', draw: saved } }) : route.fulfill({ status: 201, json: { status: 'created', draw: saved } });
  });
  await page.goto('/pages/mi-loto-ai.html');
  await expect(page.locator('#origin')).toContainText('Base de datos conectada');
  await page.getByRole('button', { name: 'Sorteos', exact: true }).click();
  await expect(page.locator('.draw').first()).toContainText('30 de diciembre de 2026');
  await page.locator('#draw-search').fill('8 22');
  await expect(page.locator('#draw-summary')).toContainText('tienen 08, 22');
  await page.locator('#draw-search').fill('');
  await page.getByText('Registrar un sorteo').click();
  const numbers = page.locator('#draw-numbers'), save = page.getByRole('button', { name: 'Guardar sorteo' });
  await page.locator('#draw-date').fill('2027-01-02');
  await page.locator('#draw-key').fill('clave-ñ');
  await numbers.fill('1 2 3 4 5 41 7 15');
  await save.click();
  await expect(page.locator('#draw-message')).toContainText('01 a 40');
  expect(posts).toBe(0);
  await numbers.fill('40 2 3 4 5 1 7 15');
  await expect(page.locator('#draw-preview')).toContainText('sábado, 2 de enero de 2027: 01 02 03 04 05 40');
  await save.click();
  await expect(page.locator('#draw-message')).toContainText('Sorteo guardado');
  expect(sent.headers()['x-loto-key']).toBe('clave-%C3%B1');
  expect(sent.postDataJSON()).toEqual({ ...saved, replace: false });
  await expect(page.locator('.draw').first()).toContainText('2 de enero de 2027');
  await expect(page.locator('#year option').nth(1)).toHaveText('2027');
  await numbers.fill('01 02 03 04 05 40 07 15');
  await save.click();
  await expect(page.locator('#draw-message')).toContainText('ya está guardada');
});
test('teorías: comparar, llevar al generador y cambiar de año', async ({ page }) => {
  await page.goto('/pages/mi-loto-ai.html');
  await expect(page.locator('#origin')).toContainText('Base de datos no disponible');
  await page.getByRole('button', { name: 'Teorías', exact: true }).click();
  await expect(page.locator('#theory-table tr')).toHaveCount(10);
  await expect(page.locator('#theory-result')).toContainText('En 286 sorteos');
  await page.locator('#theory').selectOption('mine');
  await expect(page.locator('#theory-result')).toContainText('Crea primero');
  await page.locator('#theory').selectOption('overdue');
  await expect(page.locator('#window')).toBeDisabled();
  await page.locator('#year').selectOption('2026');
  await expect(page.locator('#theory-result')).toContainText('En 104 sorteos');
  await page.locator('#year').selectOption('2023');
  await expect(page.locator('#theory-result')).toContainText('no tiene sorteos suficientes');
  await page.getByRole('button', { name: 'Llevar al generador' }).click();
  await expect(page.locator('#counter')).toContainText('6 de 6');
});
for (const width of [360, 1366]) test(`sorteos y teorías sin desbordamiento ${width}`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 800 });
  await page.goto('/pages/mi-loto-ai.html');
  for (const name of ['Sorteos', 'Teorías']) {
    await page.getByRole('button', { name, exact: true }).click();
    if (name === 'Sorteos') await page.getByText('Registrar un sorteo').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`), fullPage: true });
  }
});
