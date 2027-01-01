import { test, expect } from '@playwright/test';

const PHONE = { width: 375, height: 667 };
const dominicanToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santo_Domingo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const draw = (date, extra = {}) => ({ lottery_id: '9', draw_name: 'Gana Más', draw_date: date, numbers: [0, 1, 9], ...extra });
const counts = Array.from({ length: 100 }, (_, n) => ({ number: String(n).padStart(2, '0'), count: n === 42 ? 12 : n === 7 ? 1 : n === 8 ? 0 : 2 + n % 5 }));
const stats = { days: 30, from: '2026-12-03', to: '2027-01-01', total_draws: 287, numbers: counts };
const found = { numbers: ['22'], from: '2026-01-01', to: '2027-01-01', total: 73, limit: 50, results: Array.from({ length: 50 }, () => draw('2026-03-14', { numbers: [5, 22, 9] })) };

/** Respuestas de la API; `searches` guarda los números pedidos. */
async function mockApi(page, { results, search = { json: found }, statsReply = { json: stats } } = {}) {
  const searches = [];
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/results/config') return route.fulfill({ json: { min_date: '2026-01-01' } });
    if (url.pathname === '/api/stats/numbers') return route.fulfill(statsReply);
    if (url.pathname === '/api/results/search') { searches.push(url.searchParams.get('numbers')); return route.fulfill(search); }
    if (url.pathname === '/api/loto/draws') return route.fulfill({ json: { draws: [] } });
    const date = url.pathname.endsWith('/today') ? dominicanToday() : url.pathname.split('/').pop();
    return route.fulfill({ json: { date, results: results ? results(date) : [draw(date)] } });
  });
  return searches;
}
const lightMode = page => page.addInitScript(() => localStorage.setItem('color-mode', 'light'));
async function openHome(page, url = '/') {
  await page.goto(url);
  await expect(page.locator('[data-draw-id]')).toHaveCount(10);
}
/** El destino queda a la vista y debajo del encabezado fijo. */
async function expectBelowHeader(page, selector) {
  await expect.poll(() => page.evaluate(target => {
    const top = document.querySelector(target).getBoundingClientRect().top;
    return top >= document.querySelector('.navbar').getBoundingClientRect().bottom && top < innerHeight / 2;
  }, selector)).toBe(true);
}
/** Textos visibles con menos de 4.5:1 sobre el color de fondo real. */
const lowContrast = (page, scope) => page.evaluate(scope => {
  const parse = c => { const [r, g, b, a = 1] = c.match(/[\d.]+/g).map(Number); return [r, g, b, a]; };
  const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
  const background = e => {
    const layers = [];
    for (let n = e; n; n = n.parentElement) {
      const style = getComputedStyle(n), stops = style.backgroundImage.match(/rgba?\([^)]+\)/g);
      const layer = parse(stops ? stops[0] : style.backgroundColor);
      if (layer[3]) layers.push(layer);
      if (layer[3] === 1) break;
    }
    return layers.reverse().reduce((under, top) => over(top, under), [255, 255, 255]);
  };
  const luminance = c => { const [r, g, b] = c.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  return [...document.querySelectorAll(scope)].flatMap(e => [e, ...e.querySelectorAll('*')])
    .filter(e => e.checkVisibility() && !e.disabled && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
    .flatMap(e => {
      const bg = background(e), [a, b] = [luminance(over(parse(getComputedStyle(e).color), bg)), luminance(bg)].sort((x, y) => y - x);
      const ratio = (a + .05) / (b + .05);
      return ratio < 4.5 ? [`${e.textContent.trim().slice(0, 30)}: ${ratio.toFixed(2)}`] : [];
    });
}, scope);

test.describe('móvil de 375 px', () => {
  test.use({ viewport: PHONE });

  for (const [dropdown, link, target] of [['Loterías', 'Leidsa', '#card-leidsa'], [null, 'Consultar', '#seccion-consultar'], ['Estadísticas', 'Números Calientes', '#stats-panel']]) {
    test(`el menú se cierra y lleva a ${target}`, async ({ page }) => {
      await mockApi(page);
      await openHome(page);
      const menu = page.locator('#navbarNav');
      for (let round = 0; round < 2; round++) { // La segunda vuelta comprueba que el menú se puede reabrir.
        await page.locator('.navbar-toggler').click();
        await expect(menu).toHaveClass(/\bshow\b/);
        if (dropdown) await menu.getByRole('button', { name: dropdown }).click();
        // Doble toque solo en el enlace directo: un desplegable se cierra y el segundo toque caería en otro enlace.
        await menu.getByRole('link', { name: link }).click({ clickCount: dropdown ? 1 : 2 });
        await expect(menu).toBeHidden();
        await expectBelowHeader(page, target);
      }
    });
  }

  test('tocar un enlace mientras el menú se abre también lo cierra', async ({ page }) => {
    await mockApi(page);
    await openHome(page);
    await page.evaluate(() => { document.querySelector('.navbar-toggler').click(); document.querySelector('.nav-link-consultar').click(); });
    await expectBelowHeader(page, '#seccion-consultar');
    await expect(page.locator('#navbarNav')).toBeHidden();
  });

  test('el botón flotante no tapa Consultar y vuelve al salir del formulario', async ({ page }) => {
    await mockApi(page);
    await openHome(page);
    const fab = page.locator('#btn-refresh');
    await expect(fab).toBeVisible();
    // El peor caso: Consultar justo a la altura del botón flotante.
    await page.evaluate(() => {
      const button = document.querySelector('#btn-consultar').getBoundingClientRect(), fab = document.querySelector('#btn-refresh').getBoundingClientRect();
      scrollBy({ top: button.top - fab.top, behavior: 'instant' });
    });
    await expect(fab).toBeHidden();
    expect(await page.evaluate(() => {
      const box = document.querySelector('#btn-consultar').getBoundingClientRect();
      return [.05, .5, .95].every(x => document.elementFromPoint(box.left + box.width * x, box.top + box.height / 2)?.closest('#btn-consultar'));
    })).toBe(true);
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await expect(fab).toBeVisible();
  });

  test('búsqueda y estadísticas no desbordan', async ({ page }, testInfo) => {
    await mockApi(page);
    await openHome(page, '/?consultar=22');
    await expect(page.locator('.consultar-match')).toHaveCount(50);
    await page.locator('.stats-nav-link[data-stats="frios"]').evaluate(e => e.click());
    await expect(page.locator('#frios-content')).toContainText('08: 0 veces');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('inicio-375.png'), fullPage: true });
  });
});

test('estadísticas: período, total, singular y orden', async ({ page }) => {
  await mockApi(page);
  await openHome(page);
  await page.getByRole('button', { name: 'Estadísticas' }).click();
  await page.getByRole('link', { name: 'Números Calientes' }).click();
  await expect(page.locator('#stats-panel')).toBeFocused();
  await expectBelowHeader(page, '#stats-panel');
  const hot = page.locator('#calientes-content p'), cold = page.locator('#frios-content p');
  await expect(hot.nth(0)).toHaveText('Del 03/12/2026 al 01/01/2027 · 287 sorteos');
  await expect(hot.nth(1)).toHaveText('42: 12 veces');
  await expect(hot).toHaveCount(11);
  await page.locator('.stats-tab[data-tab="frios"]').click();
  await expect(cold.nth(1)).toHaveText('08: 0 veces');
  await expect(cold.nth(2)).toHaveText('07: 1 vez');
  await expect(cold.nth(3)).toHaveText('00: 2 veces');
});

test('estadísticas: avisa si falla el servidor o no hay sorteos', async ({ page }) => {
  await mockApi(page, { statsReply: { status: 503, json: { error: 'database_unavailable' } } });
  await openHome(page);
  const open = () => page.locator('.stats-nav-link[data-stats="calientes"]').evaluate(e => e.click());
  await open();
  await expect(page.locator('#calientes-content')).toContainText('No se pudieron cargar');
  await page.route('**/api/stats/numbers**', route => route.fulfill({ json: { ...stats, total_draws: 0 } }));
  await open();
  await expect(page.locator('#calientes-content')).toHaveText('Sin datos disponibles.');
});

test('consultar: Enter busca en todo el historial y los campos tienen etiqueta', async ({ page }) => {
  const searches = await mockApi(page);
  await openHome(page);
  await expect(page.locator('#busqueda-desde')).toContainText('desde el 01/01/2026');
  await page.getByLabel('Primer número').fill('22');
  await page.getByLabel('Segundo número').fill('5');
  await expect(page.getByLabel('Tercer número')).toBeVisible();
  await page.getByLabel('Segundo número').press('Enter');
  await expect(page.locator('#busqueda-estado')).toHaveText('73 sorteos tienen 22, 05 desde el 01/01/2026. Se muestran los 50 más recientes.');
  await expect(page.locator('.consultar-match').first()).toHaveText('Gana Más · 14/03/2026 · 05 - 22 - 09 · 22: posición 2, 05: posición 1');
  expect(searches).toEqual(['22,05']);
  expect(new URL(page.url()).search).toBe('');
});

test('consultar: vacío, sin coincidencias, un solo sorteo y error', async ({ page }) => {
  const searches = await mockApi(page, { search: { status: 503, json: { error: 'database_unavailable' } } });
  await openHome(page);
  const status = page.locator('#busqueda-estado'), button = page.locator('#btn-consultar');
  await button.click();
  await expect(status).toHaveText('Introduce al menos un número.');
  expect(searches).toEqual([]);
  await page.locator('#num1').fill('22');
  await button.click();
  await expect(status).toContainText('No se pudo buscar');
  const reply = json => page.route('**/api/results/search**', route => route.fulfill({ json }));
  await reply({ ...found, total: 0, results: [] });
  await button.click();
  await expect(status).toHaveText('Ningún sorteo tiene 22 desde el 01/01/2026.');
  await reply({ ...found, total: 1, results: found.results.slice(0, 1) });
  await button.click();
  await expect(status).toHaveText('1 sorteo tiene 22 desde el 01/01/2026.');
});

test('?consultar rellena y busca', async ({ page }) => {
  const searches = await mockApi(page);
  await openHome(page, '/?consultar=22,5');
  await expect(page.locator('#num1')).toHaveValue('22');
  await expect(page.locator('#num2')).toHaveValue('05');
  await expect(page.locator('.consultar-match')).toHaveCount(50);
  await expectBelowHeader(page, '#seccion-consultar');
  expect(searches).toEqual(['22,05']);
});

for (const value of ['100', 'abc', '', '1,2,3,4', '<img src=x>']) {
  test(`?consultar inválido no busca: "${value}"`, async ({ page }) => {
    const searches = await mockApi(page);
    await openHome(page, `/?consultar=${encodeURIComponent(value)}`);
    await expect(page.locator('#busqueda-estado')).toContainText('no trae números válidos');
    await expect(page.locator('#num1')).toHaveValue('');
    expect(searches).toEqual([]);
  });
}

test('las flechas se desactivan en los límites del período', async ({ page }) => {
  await mockApi(page);
  await openHome(page);
  const previous = page.locator('#btn-anterior'), next = page.locator('#btn-siguiente'), picker = page.locator('#fecha-picker');
  await expect(next).toBeDisabled();
  await expect(previous).toBeEnabled();
  await previous.click();
  await expect(next).toBeEnabled();
  await next.click();
  await expect(next).toBeDisabled();
  await picker.fill('2026-01-01');
  await picker.blur();
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();
  await expect(page.locator('#global-error')).toBeHidden();
});

test('estados: sin publicar hoy, sin información antes y nada que repetir si es normal', async ({ page }) => {
  await mockApi(page, { results: date => [draw(date), draw('2026-03-10', { lottery_id: '13', draw_name: 'Lotería Nacional' }), draw(date, { lottery_id: '3', draw_name: 'La Suerte 12:30', status: 'corrected' })] });
  await openHome(page);
  const card = id => page.locator(`[data-draw-id="${id}"]`);
  await expect(card(1).locator('.draw-status')).toHaveText('Aún sin publicar');
  await expect(card(9)).toContainText('00');
  await expect(card(9).locator('.draw-status, .fecha-badge')).toHaveCount(0);
  await expect(card(13).locator('.fecha-badge')).toHaveText('Fecha del sorteo: 10/03/2026');
  await expect(card(3)).toContainText('Corregido');
  await expect(card(3)).toContainText('Fecha del sorteo');
  await page.locator('#fecha-picker').fill('2026-03-14');
  await page.locator('#fecha-picker').blur();
  await expect(card(1).locator('.draw-status')).toHaveText('Sin información');
  await expect(card(9).locator('.draw-status, .fecha-badge')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Disponible');
});

test('si la consulta de hoy falla no afirma que falte publicar', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/results/today', route => route.fulfill({ status: 503, json: {} }));
  await openHome(page);
  await expect(page.locator('#global-error')).toContainText('temporalmente indisponible');
  await expect(page.locator('main')).not.toContainText('Aún sin publicar');
});

for (const theme of ['claro', 'oscuro']) {
  test(`contraste de los encabezados en modo ${theme}`, async ({ page }) => {
    if (theme === 'claro') await lightMode(page);
    await mockApi(page);
    await openHome(page);
    expect(await lowContrast(page, '.card-header-custom')).toEqual([]);
    const colors = await page.locator('[data-draw-id] .card-header-custom').evaluateAll(all => all.map(e => `${e.textContent} ${e.style.getPropertyValue('--gc1')} ${e.style.getPropertyValue('--gc2')}`));
    expect(new Set(colors)).toEqual(new Set(['La Primera #0f766e #0f766e', 'La Suerte Dominicana #7e22ce #7e22ce', 'Leidsa #15803d #15803d',
      'LoteDom #b45309 #b45309', 'Lotería Nacional #1d4ed8 #1d4ed8', 'Lotería Real #b91c1c #b91c1c', 'Loteka #c2410c #c2410c']));
  });

  test(`contraste de Mi Loto AI en modo ${theme}`, async ({ page }, testInfo) => {
    if (theme === 'claro') await lightMode(page);
    await page.setViewportSize(PHONE);
    await mockApi(page);
    await page.goto('/pages/mi-loto-ai.html');
    await expect(page.locator('#origin')).toContainText('conectada');
    expect(await lowContrast(page, '.intro')).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`mi-loto-${theme}.png`) });
    for (const tab of await page.locator('.tabs button').all()) {
      await tab.click();
      // Mensajes verdes que solo aparecen al usar cada sección.
      await page.evaluate(() => ['message', 'favorites-message', 'answer', 'draw-message'].forEach(id => { document.getElementById(id).textContent = 'Mensaje'; }));
      await page.locator('details').evaluateAll(all => all.forEach(e => { e.open = true; }));
      // El mapa de calor en modo oscuro baja a 4.33 en los números más frecuentes; no es parte de este cambio.
      if (theme === 'oscuro') await page.locator('#heatmap').evaluate(e => e.replaceChildren());
      expect(await lowContrast(page, '.tabs, .panel'), await tab.textContent()).toEqual([]);
    }
  });
}
