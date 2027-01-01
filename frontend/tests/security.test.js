import { jest } from '@jest/globals';
import { readdirSync, readFileSync } from 'node:fs';

const mockGet = jest.fn();
jest.unstable_mockModule('axios', () => ({ default: { get: mockGet } }));
const { app } = await import('../src/server.js');
const request = (await import('supertest')).default(app);

const publicDir = new URL('../public/', import.meta.url);
const pages = readdirSync(publicDir, { recursive: true }).map(String).filter(name => name.endsWith('.html'))
    .map(name => name.replaceAll('\\', '/'));
const html = Object.fromEntries(pages.map(name => [name, readFileSync(new URL(name, publicDir), 'utf8')]));

beforeEach(() => mockGet.mockReset());

describe('404', () => {
    test.each(['/no-existe', '/pages/no-existe.html', '/a/b/c'])('página: %s', async route => {
        const res = await request.get(route);
        expect(res.status).toBe(404);
        expect(res.headers['content-type']).toMatch(/html/);
        expect(res.text).toContain('Página no encontrada');
    });
    test.each(['/api', '/api/no-existe', '/api/results', '/api/contact'])('API: %s', async route => {
        const res = await request.get(route);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: 'not_found' });
    });
    test('la página usa solo rutas absolutas', () => {
        for (const [, url] of html['pageNotFound.html'].matchAll(/(?:href|src)="([^"]+)"/g)) expect(url).toMatch(/^(\/|https:)/);
    });
});

describe('cabeceras de seguridad', () => {
    test.each(['/', '/styles.css', '/health', '/no-existe', '/api/no-existe'])('%s', async route => {
        const { headers } = await request.get(route);
        expect(headers['x-powered-by']).toBeUndefined();
        expect(headers['x-content-type-options']).toBe('nosniff');
        expect(headers['x-frame-options']).toBe('SAMEORIGIN');
        const csp = Object.fromEntries(headers['content-security-policy'].split(';').map(d => d.trim().split(/ (.*)/)));
        expect(csp['script-src']).toBe("'self' https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/");
        expect(csp['default-src']).toBe("'self'");
        expect(csp['object-src']).toBe("'none'");
    });
});

describe.each(pages)('%s', name => {
    test('no tiene scripts inline ni manejadores on*', () => {
        for (const [tag] of html[name].matchAll(/<script\b[^>]*>/g)) expect(tag).toMatch(/ src=|application\/ld\+json/);
        expect(html[name]).not.toMatch(/<[^>]+\son[a-z]+=/i);
    });
    test('los CDN llevan SRI, crossorigin y la versión que permite la CSP', async () => {
        const csp = (await request.get('/')).headers['content-security-policy'];
        const allowed = [...csp.matchAll(/https:\/\/[^ ;]+\/$|https:\/\/[^ ;]+\/(?=[ ;])/g)].map(m => m[0]);
        for (const [tag, url] of html[name].matchAll(/<(?:link|script)\b[^>]*(?:href|src)="(https:\/\/cdn[^"]+)"[^>]*>/g)) {
            expect(tag).toMatch(/integrity="sha384-[\w+/]{64}"/);
            expect(tag).toContain('crossorigin="anonymous"');
            expect(allowed.some(prefix => url.startsWith(prefix))).toBe(true);
        }
    });
});

test.each(pages)('%s declara el favicon propio', async name => {
    expect(html[name]).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml">');
    const res = await request.get('/favicon.svg');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/svg/);
});

describe('proxy a Flask', () => {
    test.each(['/nacional', '/leidsa', '/loteria-loteka', '/loteria-la-suerte', '/real', '/primera', '/primera-noche',
        '/gana-mas', '/loto-leidsa', '/loto-mas', '/ready', '/api/results/config', '/api/results/today',
        '/api/results/date/2026-03-11', '/api/results/search?numbers=22,15', '/api/stats/numbers?days=30'])('%s usa timeout', async route => {
        mockGet.mockResolvedValue({ status: 200, data: [route] });
        const res = await request.get(route);
        expect(res.status).toBe(200);
        expect(res.body).toEqual([route]);
        expect(mockGet).toHaveBeenCalledTimes(1);
        expect(mockGet.mock.calls[0][1].timeout).toBeGreaterThan(0);
    });
    test.each([['/primera-noche', 'primera noche', 'La Primera Noche'], ['/gana-mas', 'gana más', 'Gana Más']])(
        '%s conserva la búsqueda y el error', async (route, name, label) => {
            mockGet.mockRejectedValueOnce(new Error('caída'));
            const res = await request.get(route);
            expect(new URL(mockGet.mock.calls[0][0]).searchParams.get('name')).toBe(name);
            expect(res.status).toBe(500);
            expect(res.body).toEqual({ error: `Error al obtener los datos de ${label}` });
        });
});

describe('caché de /api/results/today', () => {
    const cache = 'public, max-age=0, s-maxage=30, stale-while-revalidate=60';
    test('reenvía la cabecera de Flask', async () => {
        mockGet.mockResolvedValueOnce({ data: { results: [] }, headers: { 'cache-control': cache } });
        expect((await request.get('/api/results/today')).headers['cache-control']).toBe(cache);
    });
    test('no cachea errores', async () => {
        mockGet.mockRejectedValueOnce(Object.assign(new Error(), { response: { status: 503, data: {}, headers: { 'cache-control': cache } } }));
        const res = await request.get('/api/results/today');
        expect(res.status).toBe(503);
        expect(res.headers['cache-control']).toBeUndefined();
    });
    test('no se aplica a otras rutas', async () => {
        mockGet.mockResolvedValue({ status: 200, data: {}, headers: { 'cache-control': cache } });
        for (const route of ['/health', '/ready', '/api/results/config', '/api/results/date/2026-03-11'])
            expect((await request.get(route)).headers['cache-control']).toBeUndefined();
    });
});
