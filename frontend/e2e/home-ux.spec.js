import { test, expect } from '@playwright/test';

const PHONE = { width: 375, height: 667 };
const dominicanToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santo_Domingo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const draw = (date, extra = {}) => ({ lottery_id: '9', draw_name: 'Gana Más', draw_date: date, numbers: [0, 1, 9], ...extra });
const counts = Array.from({ length: 100 }, (_, n) => ({ number: String(n).padStart(2, '0'), count: n === 42 ? 12 : n === 7 ? 1 : n === 8 ? 0 : 2 + n % 5 }));
const stats = { days: 30, from: '2026-12-03', to: '2027-01-01', total_draws: 287, numbers: counts };
const found = { numbers: ['22'], from: '2026-01-01', to: '2027-01-01', total: 73, limit: 50, searched_draws: 1204, searched_days: 131, results: Array.from({ length: 50 }, () => draw('2026-03-14', { numbers: [5, 22, 9] })) };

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
  const luminance = c => { const [r, g, b] = c.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const background = e => {
    const layers = [];
    for (let n = e; n; n = n.parentElement) {
      const style = getComputedStyle(n), stops = style.backgroundImage.match(/rgba?\([^)]+\)/g);
      const layer = parse(stops ? stops.sort((a, b) => luminance(parse(b)) - luminance(parse(a)))[0] : style.backgroundColor);
      if (layer[3]) layers.push(layer);
      if (layer[3] === 1) break;
    }
    return layers.reverse().reduce((under, top) => over(top, under), [255, 255, 255]);
  };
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

  for (const [dropdown, link, target] of [['Loterías', 'Leidsa', '#card-leidsa'], ['Loterías', 'LoteDom', '#card-lotedom'], [null, 'Consultar', '#seccion-consultar'], ['Estadísticas', 'Números Calientes', '#stats-panel']]) {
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

  test('el botón de actualizar va con la fecha y no tapa números ni Consultar', async ({ page }) => {
    await mockApi(page);
    await openHome(page);
    await expect(page.locator('.date-picker-inner #btn-refresh')).toBeVisible();
    await expect(page.locator('#btn-refresh')).toHaveCSS('position', 'static');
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
  await expect(hot.nth(0)).toHaveText('Del 03/12/2026 al 01/01/2027 · 287 sorteos guardados');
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
  await expect(page.locator('#busqueda-estado')).toHaveText('73 sorteos tienen 22, 05. Se muestran los 50 más recientes. Buscamos en 1204 sorteos guardados de 131 días. Faltan fechas.');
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
  await reply({ ...found, total: 0, results: [], searched_draws: 1, searched_days: 1 });
  await button.click();
  await expect(status).toHaveText('No aparece en los sorteos que tenemos guardados. Buscamos en 1 sorteo guardado de 1 día. Faltan fechas.');
  await reply({ ...found, total: 1, results: found.results.slice(0, 1) });
  await button.click();
  await expect(status).toHaveText('1 sorteo tiene 22. Buscamos en 1204 sorteos guardados de 131 días. Faltan fechas.');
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
    const colors = await page.locator('.card-header-custom').evaluateAll(all => all.map(e => `${e.textContent.trim()} ${e.style.getPropertyValue('--gc1')} ${e.style.getPropertyValue('--gc2')}`));
    expect(new Set(colors)).toEqual(new Set(['La Primera #0f766e #0f766e', 'La Suerte Dominicana #7e22ce #7e22ce', 'Leidsa #15803d #15803d',
      'LoteDom #b45309 #b45309', 'Lotería Nacional #1d4ed8 #1d4ed8', 'Lotería Real #b91c1c #b91c1c', 'Loteka #c2410c #c2410c', 'Loto de Leidsa #4338ca #4338ca']));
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
      expect(await lowContrast(page, '.tabs, .panel'), await tab.textContent()).toEqual([]);
    }
  });
}

// ── Portada agrupada ──

const GMT = date => new Date(`${date}T00:00:00Z`).toUTCString();
const everyDraw = date => [[1, 'La Primera Día'], [3, 'La Suerte 12:30'], [5, 'Quiniela Real'], [7, 'Quiniela LoteDom'], [9, 'Gana Más'], [10, 'La Suerte 18:00'],
  [12, 'Quiniela Loteka'], [13, 'Lotería Nacional'], [15, 'Quiniela Leidsa'], [16, 'Primera Noche']].map(([id, name]) => draw(date, { lottery_id: String(id), draw_name: name }));
const lotoDraw = { date: '2027-01-02', numbers: ['01', '02', '03', '04', '05', '40'], mas: '07', super_mas: '15' };
const mockLoto = (page, reply) => page.route('**/api/loto/draws?limit=1', route => route.fulfill(reply));

test('una tarjeta por lotería con sus sorteos y los premios etiquetados', async ({ page }) => {
  await mockApi(page, { results: everyDraw });
  await openHome(page);
  const groups = await page.locator('main .lottery-card').evaluateAll(all => all.map(e => [e.parentElement.id, ...[...e.querySelectorAll('[data-draw-id]')].map(r => `${r.dataset.drawId} ${r.querySelector('h3').textContent}`)]));
  expect(groups).toEqual([['card-primera', '1 La Primera Día', '16 Primera Noche'], ['card-suerte', '3 La Suerte 12:30', '10 La Suerte 18:00'],
    ['card-nacional', '9 Gana Más', '13 Lotería Nacional'], ['card-real', '5 Quiniela Real'], ['card-lotedom', '7 Quiniela LoteDom'],
    ['card-loteka', '12 Quiniela Loteka'], ['card-leidsa', '15 Quiniela Leidsa'], ['card-loto-leidsa']]);
  for (const target of await page.locator('.nav-scroll').evaluateAll(all => all.map(a => a.dataset.target))) await expect(page.locator(`#${target}`)).toHaveCount(1);
  await expect(page.locator('[data-draw-id="9"]').getByRole('listitem')).toHaveText(['1.º premio: 00', '2.º premio: 01', '3.º premio: 09']);
  await expect(page.locator('[data-draw-id="9"] .ball-label').first()).toBeVisible();
});

test('acepta fechas ISO y GMT sin repetir la del día', async ({ page }) => {
  await mockApi(page, { results: date => [draw(GMT(date)), draw(GMT('2026-03-10'), { lottery_id: '13', draw_name: 'Lotería Nacional' })] });
  await openHome(page);
  await expect(page.locator('[data-draw-id="9"] .loto-ball')).toHaveCount(3);
  await expect(page.locator('[data-draw-id="9"] .fecha-badge')).toHaveCount(0);
  await expect(page.locator('[data-draw-id="13"] .fecha-badge')).toHaveText('Fecha del sorteo: 10/03/2026');
});

test('Loto: usa la base si es más reciente y no cambia con la fecha', async ({ page }) => {
  await mockApi(page);
  await mockLoto(page, { json: { draws: [lotoDraw] } });
  await openHome(page);
  const card = page.locator('#card-loto-leidsa');
  await expect(card.locator('#loto-fecha')).toHaveText('sábado, 2 de enero de 2027');
  await expect(card.getByRole('list', { name: 'Seis números' }).getByRole('listitem')).toHaveText(['01', '02', '03', '04', '05', '40']);
  await expect(card.getByRole('list', { name: 'Más y Súper Más' }).getByRole('listitem')).toHaveText(['Más: 07', 'Súper Más: 15']);
  await expect(card).toContainText('no cambia con la fecha elegida');
  await page.locator('#btn-ayer').click();
  await expect(page.locator('#btn-siguiente')).toBeEnabled();
  await expect(card.locator('#loto-fecha')).toHaveText('sábado, 2 de enero de 2027');
  await card.getByRole('link', { name: 'Mi Loto AI' }).click();
  await expect(page).toHaveURL(/mi-loto-ai\.html$/);
});

for (const [name, reply, mas] of [
  ['falla', { status: 503, json: { error: 'database_unavailable' } }, '03'],
  ['está vacía', { json: { draws: [] } }, '03'],
  ['tiene un sorteo más antiguo', { json: { draws: [{ ...lotoDraw, date: '2026-12-26' }] } }, '03'],
  ['trae datos inválidos', { json: { draws: [{ ...lotoDraw, mas: '99' }] } }, '03'],
  ['corrige la misma fecha', { json: { draws: [{ ...lotoDraw, date: '2026-12-30' }] } }, '07'],
]) test(`Loto: la base ${name}`, async ({ page }) => {
  await mockApi(page);
  await mockLoto(page, reply);
  // Archivo fijo: la prueba no depende de futuras actualizaciones del historial.
  await page.route('**/data/loto-2026.json', route => route.fulfill({ json: { draws: [{ date: '2026-12-26', numbers: ['05', '18', '19', '28', '33', '36'], mas: '01', super_mas: '12' }, { date: '2026-12-30', numbers: ['08', '16', '22', '25', '31', '34'], mas: '03', super_mas: '13' }] } }));
  await openHome(page);
  await expect(page.locator('#loto-fecha')).toHaveText('miércoles, 30 de diciembre de 2026');
  await expect(page.locator('#loto-extras')).toContainText(`Más: ${mas}`);
  await expect(page.locator('#global-error')).toBeHidden();
});

test('Loto: avisa solo si fallan el archivo y la base', async ({ page }) => {
  await mockApi(page);
  await mockLoto(page, { status: 503, json: {} });
  await page.route('**/data/loto-2026.json', route => route.abort());
  await openHome(page);
  await expect(page.locator('#loto-fecha')).toHaveText('No se pudo cargar el último sorteo.');
});

for (const width of [375, 1366]) {
  test(`la página no salta al cargar ni al cambiar de fecha: ${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => {
      window.shifts = [];
      new PerformanceObserver(list => list.getEntries().forEach(e => window.shifts.push(e.value))).observe({ type: 'layout-shift', buffered: true });
    });
    let release, gate = new Promise(resolve => { release = resolve; });
    await mockApi(page, { results: date => everyDraw(date).slice(0, 6) });
    for (const url of ['**/api/**', '**/data/**']) await page.route(url, async route => { await gate; return route.fallback(); });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const layout = () => page.evaluate(() => [document.documentElement.scrollHeight, ...[...document.querySelectorAll('main .lottery-card, .draw-row, #loto-ultimo')].map(e => { const b = e.getBoundingClientRect(); return `${Math.round(b.top + scrollY)}/${Math.round(b.height)}`; })]);
    const grid = page.locator('main > .row');
    await expect(grid).toHaveAttribute('aria-busy', 'true');
    const waiting = await layout();
    await page.screenshot({ path: testInfo.outputPath(`espera-${width}.png`), fullPage: true });
    release();
    await expect(grid).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#loto-ultimo')).toHaveAttribute('aria-busy', 'false');
    expect(await layout()).toEqual(waiting);
    gate = new Promise(resolve => { release = resolve; });
    await page.locator('#btn-ayer').click();
    await expect(grid).toHaveAttribute('aria-busy', 'true');
    expect(await layout()).toEqual(waiting);
    release();
    await expect(grid).toHaveAttribute('aria-busy', 'false');
    expect(await layout()).toEqual(waiting);
    expect(await page.evaluate(() => window.shifts.reduce((a, b) => a + b, 0))).toBeLessThan(0.05);
  });

  for (const theme of ['claro', 'oscuro']) test(`contraste y ancho de toda la portada: ${width} ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    if (theme === 'claro') await lightMode(page);
    await mockApi(page, { results: date => everyDraw(date).slice(0, 8).map(r => r.lottery_id === '5' ? { ...r, status: 'corrected', extra: '07' } : r) });
    await openHome(page, '/?consultar=22');
    await expect(page.locator('.consultar-match')).toHaveCount(50);
    await expect(page.locator('#loto-ultimo')).toHaveAttribute('aria-busy', 'false');
    await page.locator('.stats-nav-link[data-stats="calientes"]').evaluate(e => e.click());
    await expect(page.locator('#calientes-content')).toContainText('42: 12 veces');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(() => { const box = document.querySelector('#global-error'); box.hidden = false; box.textContent = 'Error'; document.querySelector('#navbarNav').classList.add('show'); });
    await page.waitForTimeout(400); // Termina la transición de colores.
    expect(await lowContrast(page, 'body')).toEqual([]);
  });
}

for (const url of ['/advertise.html', '/pages/contacto.html', '/pages/nosotros.html', '/pages/privacidad.html', '/no-existe']) {
  test(`el dorado y el gris se leen en modo claro: ${url}`, async ({ page }) => {
    await lightMode(page);
    await page.goto(url);
    // Fuera de este cambio: cabeceras de los planes y enlaces azules de Bootstrap.
    await page.locator('.plan-header, main a:not([class])').evaluateAll(all => all.forEach(e => e.remove()));
    await page.waitForTimeout(400);
    expect(await lowContrast(page, 'body')).toEqual([]);
  });
}
