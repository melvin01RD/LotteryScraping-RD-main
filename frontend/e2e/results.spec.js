import { test, expect } from '@playwright/test';

const sample = {date:'2026-03-14',source:'database',results:[
  {lottery_id:'13',draw_name:'Lotería Nacional',draw_date:'2026-03-14',numbers:[76,79,95]},
  {lottery_id:'9',draw_name:'Gana Más',draw_date:'2026-03-14',numbers:[0,1,9]},
  {lottery_id:'15',draw_name:'Quiniela Leidsa',draw_date:'2026-03-14',numbers:[14,30,19],extra:'07'},
  {lottery_id:'19',draw_name:'Loto - Super Loto Más',draw_date:'2026-03-14',numbers:[1,2,3,4,5,6],extra:'07'},
  {lottery_id:'3',draw_name:'La Suerte 12:30',draw_date:'2026-03-14',numbers:[10,11,12],status:'pending'},
  {lottery_id:'10',draw_name:'La Suerte 18:00',draw_date:'2026-03-14',numbers:[21,22,23],status:'stale'}
]};

test.beforeEach(async ({page}) => {
  await page.route('**/api/results/**', route => route.fulfill({json:route.request().url().endsWith('/config') ? {min_date:'2026-01-01',max_date:'2026-12-17'} : sample}));
});

test('tarjetas individuales, ceros y extras', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('[data-draw-id]')).toHaveCount(10);
  await expect(page.locator('[data-draw-id="2"]')).toHaveCount(0);
  await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  await expect(page.locator('[data-draw-id="9"]')).toContainText('00');
  await expect(page.locator('[data-draw-id="3"]')).toContainText('Pendiente');
  await expect(page.locator('[data-draw-id="10"]')).toContainText('Desactualizado');
  await expect(page.locator('[data-draw-id="15"] .loto-ball-extra')).toHaveText('07');
  // Loto sigue llegando en los datos, pero su tarjeta y su enlace están ocultos.
  await expect(page.locator('[data-draw-id="19"]')).toHaveCount(0);
  await expect(page.locator('[data-target="card-loto-mas"]')).toHaveCount(0);
});

test('fecha histórica, hoy, ayer y búsqueda de 00', async ({page}) => {
  await page.goto('/'); await page.locator('#fecha-picker').fill('2026-03-14'); await page.locator('#fecha-picker').blur();
  await expect(page.locator('#hero-title')).toContainText('14/03/2026');
  // La búsqueda va al servidor: ya no depende de la fecha en pantalla.
  await page.route('**/api/results/search?**', route => route.fulfill({json:{numbers:['00'],from:'2026-01-01',to:'2026-12-17',total:1,limit:50,results:[sample.results[1]]}}));
  await page.locator('#num1').fill('00'); await page.locator('#btn-consultar').click();
  await expect(page.locator('#consultar-resultados')).toContainText('Gana Más');
  await expect(page.locator('#consultar-resultados')).toContainText('posición 1');
  await page.locator('#btn-hoy').click(); await expect(page.locator('#hero-title')).toHaveText('Resultados de Hoy');
  const today = await page.locator('#fecha-picker').inputValue();
  await page.locator('#btn-ayer').click(); expect(await page.locator('#fecha-picker').inputValue()).not.toBe(today);
  await page.locator('#fecha-picker').fill('2099-01-01'); await page.locator('#fecha-picker').blur(); await expect(page.locator('#global-error')).toBeVisible();
});

test('fallo temporal conserva resultados y refresh manual', async ({page}) => {
  await page.goto('/'); await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  await page.unroute('**/api/results/**'); await page.route('**/api/results/**', route => route.fulfill({status:503,json:{error:'unavailable'}}));
  await page.locator('#btn-refresh').click(); await expect(page.locator('#global-error')).toContainText('temporalmente indisponible');
  await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
});

test('recupera la conexión sin perder el resultado anterior', async ({page}) => {
  await page.goto('/'); await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  await page.unroute('**/api/results/**'); let attempts=0;
  await page.route('**/api/results/**', route => {
    attempts++;
    return attempts===1 ? route.fulfill({status:503,json:{error:'unavailable'}}) : route.fulfill({json:sample});
  });
  await page.locator('#btn-refresh').click();
  await expect(page.locator('#global-error')).toContainText('temporalmente indisponible');
  await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  await page.locator('#btn-refresh').click();
  await expect(page.locator('#global-error')).toBeHidden();
  await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  expect(attempts).toBe(2);
});

test('respuesta lenta no sobrescribe una fecha elegida después', async ({page}) => {
  await page.unroute('**/api/results/**');
  await page.route('**/api/results/**', async route => {
    const url=route.request().url();
    if(url.endsWith('/config')) return route.fulfill({json:{min_date:'2026-01-01'}});
    if(url.endsWith('/date/2026-03-13')) {
      await new Promise(resolve=>setTimeout(resolve,1200));
      return route.fulfill({json:{date:'2026-03-13',results:[{lottery_id:'13',draw_name:'Lotería Nacional',draw_date:'2026-03-13',numbers:[1,2,3]}]}});
    }
    return route.fulfill({json:sample});
  });
  await page.goto('/'); await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  await page.locator('#fecha-picker').fill('2026-03-13');
  await page.locator('#fecha-picker').blur();
  await page.locator('#fecha-picker').fill('2026-03-14');
  await page.locator('#fecha-picker').blur();
  await expect(page.locator('#hero-title')).toContainText('14/03/2026');
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  await expect(page.locator('#fecha-picker')).toHaveValue('2026-03-14');
});

test('modo claro persiste', async ({page}) => { await page.goto('/'); await page.locator('#toggleDarkMode').click(); await expect(page.locator('body')).toHaveClass(/light-mode/); await page.reload(); await expect(page.locator('body')).toHaveClass(/light-mode/); });

test('las tarjetas excluyen internacionales y resultados de 2025', async ({page}) => {
  await page.unroute('**/api/results/**');
  await page.route('**/api/results/**', route => route.fulfill({json:route.request().url().endsWith('/config') ? {min_date:'2026-01-01',max_date:'2026-12-17'} : {...sample, results:[
    {lottery_id:'9',draw_name:'Gana Más',draw_date:'2026-03-14',numbers:[0,1,9]},
    {lottery_id:'2',draw_name:'Anguila Mañana',draw_date:'2026-03-14',numbers:[88,88,88]},
    {lottery_id:'9',draw_name:'Gana Más',draw_date:'2025-12-31',numbers:[77,77,77]}
  ]}}));
  await page.goto('/'); await expect(page.locator('[data-draw-id="9"]')).toContainText('00');
  await expect(page.locator('main')).not.toContainText('88');
  await expect(page.locator('main')).not.toContainText('77');
});

for (const [width,height] of [[360,800],[390,844],[412,915],[768,1024],[1366,768],[1920,1080]]) {
  test(`adaptación ${width}x${height}`, async ({page}) => {
    await page.setViewportSize({width,height}); await page.goto('/');
    await expect(page.locator('[data-draw-id]')).toHaveCount(10);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    if (width===390 || width===1366) await page.screenshot({path:`artifacts/sprint03-${width}.png`,fullPage:true});
  });
}

test('actualiza automáticamente sin llamadas externas', async ({page}) => {
  await page.clock.install(); let calls=0;
  await page.unroute('**/api/results/**'); await page.route('**/api/results/**', route => { if(route.request().url().endsWith('/config')) return route.fulfill({json:{min_date:'2026-01-01',max_date:'2026-12-17'}}); calls++; return route.fulfill({json:sample}); });
  await page.goto('/'); await expect.poll(()=>calls).toBe(1); await page.clock.fastForward(60000); await expect.poll(()=>calls).toBe(2);
});

test('un resultado nuevo aparece en el ciclo automático sin perder los anteriores', async ({page}) => {
  await page.clock.install(); let calls=0;
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santo_Domingo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const current={...sample,date:today,results:sample.results.map(row=>({...row,draw_date:today}))};
  await page.unroute('**/api/results/**');
  await page.route('**/api/results/**', route => {
    if(route.request().url().endsWith('/config')) return route.fulfill({json:{min_date:'2026-01-01'}});
    calls++;
    const data = calls===1 ? current : {...current, results:[...current.results,
      {lottery_id:'1',draw_name:'La Primera Día',draw_date:today,numbers:[4,5,6]}]};
    return route.fulfill({json:data});
  });
  await page.goto('/'); await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  await expect(page.locator('[data-draw-id="1"]')).toContainText('Aún sin publicar');
  await page.clock.fastForward(60000);
  await expect(page.locator('[data-draw-id="1"]')).toContainText('04');
  await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  await expect(page.locator('[data-draw-id]')).toHaveCount(10);
});

test('sin resultados hoy ofrece los últimos disponibles', async ({page}) => {
  await page.unroute('**/api/results/**');
  await page.route('**/api/results/**', route => {
    const url=route.request().url();
    if(url.endsWith('/config')) return route.fulfill({json:{min_date:'2026-01-01'}});
    return route.fulfill({json:url.endsWith('/today') ? {results:[],latest_date:'2026-03-14'} : sample});
  });
  await page.goto('/');
  await expect(page.locator('#global-error')).toContainText('Todavía no tenemos resultados de hoy');
  await page.getByRole('button',{name:'Ver resultados del 14/03/2026'}).click();
  await expect(page.locator('#fecha-picker')).toHaveValue('2026-03-14');
  await expect(page.locator('[data-draw-id="13"]')).toContainText('76');
  await expect(page.locator('#global-error')).toBeHidden();
});

test.describe('visitante en Madrid', () => {
  test.use({timezoneId:'Europe/Madrid'});
  test('el título usa la fecha dominicana', async ({page}) => {
    await page.clock.setFixedTime(new Date('2026-12-27T01:15:00Z'));
    await page.goto('/');
    await expect(page).toHaveTitle(/sábado, 26 de diciembre/);
  });
});
