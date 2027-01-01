import { jest } from '@jest/globals';

const mock = { get: jest.fn(), post: jest.fn(), delete: jest.fn() };
jest.unstable_mockModule('axios', () => ({ default: mock }));
const { app } = await import('../src/server.js');
const request = (await import('supertest')).default(app);
const URL = '/api/loto/draws', body = { date: '2026-12-30' };
beforeEach(() => Object.values(mock).forEach(f => f.mockReset()));
const failure = (status, data) => Object.assign(new Error(), { response: { status, data } });

test('lee, guarda y elimina con timeout y sin caché', async () => {
  mock.get.mockResolvedValue({ status: 200, data: { draws: [] } });
  mock.post.mockResolvedValue({ status: 201, data: { status: 'created' } });
  mock.delete.mockResolvedValue({ status: 200, data: { status: 'deleted' } });
  const read = await request.get(URL);
  expect([read.status, read.headers['cache-control'], read.body]).toEqual([200, 'no-store', { draws: [] }]);
  expect((await request.post(URL).set('X-Loto-Key', 'k').send(body)).status).toBe(201);
  expect(mock.post.mock.calls[0].slice(1)).toEqual([body, { timeout: 10000, headers: { 'X-Loto-Key': 'k' } }]);
  expect((await request.delete(`${URL}/2026-12-30`).set('X-Loto-Key', 'k')).status).toBe(200);
  expect(mock.delete.mock.calls[0][0]).toMatch(/\/api\/loto\/draws\/2026-12-30$/);
});
test.each([[400, { error: 'future_date' }], [401, { error: 'unauthorized' }], [409, { status: 'exists' }], [503, { error: 'writes_disabled' }]])(
  'conserva el error %s de Flask', async (status, data) => {
    mock.post.mockRejectedValue(failure(status, data));
    const res = await request.post(URL).send(body);
    expect([res.status, res.body]).toEqual([status, data]);
  });
test('no expone errores inesperados', async () => {
  for (const error of [new Error('secreto'), failure(500, '<html>secreto'), failure(404, '<html>')]) {
    mock.get.mockRejectedValue(error);
    const res = await request.get(URL);
    expect([res.status, res.body]).toEqual([503, { error: 'backend_unavailable' }]);
  }
});
test('rechaza JSON roto, cuerpos grandes y fechas inválidas sin llamar a Flask', async () => {
  expect((await request.post(URL).type('json').send('{')).status).toBe(400);
  expect((await request.post(URL).send({ x: 'a'.repeat(5000) })).status).toBe(413);
  expect((await request.delete(`${URL}/ayer`)).status).toBe(400);
  expect(mock.post).not.toHaveBeenCalled();
  expect(mock.delete).not.toHaveBeenCalled();
});
test('reenvía limit solo si es válido', async () => {
  mock.get.mockResolvedValue({ status: 200, data: { draws: [] } });
  await request.get(URL);
  expect(mock.get.mock.calls[0][0]).toMatch(/\/api\/loto\/draws$/);
  expect((await request.get(`${URL}?limit=1`)).status).toBe(200);
  expect(mock.get.mock.calls[1][0]).toMatch(/\/api\/loto\/draws\?limit=1$/);
  for (const query of ['limit=', 'limit=-1', 'limit=a', 'limit=1&limit=2', 'limit=99999']) expect((await request.get(`${URL}?${query}`)).status).toBe(400);
  expect(mock.get).toHaveBeenCalledTimes(2);
});

describe('caché', () => {
  const cacheOf = async call => { const res = await call; return [res.status, res.headers['cache-control']]; };
  test('?limit=1 con 200 se guarda 5 minutos en el CDN', async () => {
    mock.get.mockResolvedValue({ status: 200, data: { draws: [] } });
    expect(await cacheOf(request.get(`${URL}?limit=1`))).toEqual([200, 'public, max-age=0, s-maxage=300, stale-while-revalidate=600']);
  });
  test('la lista completa y otros límites no se guardan', async () => {
    mock.get.mockResolvedValue({ status: 200, data: { draws: [] } });
    expect(await cacheOf(request.get(URL))).toEqual([200, 'no-store']);
    expect(await cacheOf(request.get(`${URL}?limit=2`))).toEqual([200, 'no-store']);
  });
  test('POST y DELETE no se guardan, ni con ?limit=1', async () => {
    mock.post.mockResolvedValue({ status: 200, data: { status: 'replaced' } });
    mock.delete.mockResolvedValue({ status: 200, data: { status: 'deleted' } });
    expect(await cacheOf(request.post(`${URL}?limit=1`).send(body))).toEqual([200, 'no-store']);
    expect(await cacheOf(request.delete(`${URL}/2026-12-30?limit=1`))).toEqual([200, 'no-store']);
  });
  test('ningún error se guarda', async () => {
    for (const [error, status] of [[failure(503, { error: 'database_unavailable' }), 503], [failure(400, { error: 'invalid_limit' }), 400], [failure(500, '<html>'), 503], [new Error('caída'), 503]]) {
      mock.get.mockRejectedValue(error);
      expect(await cacheOf(request.get(`${URL}?limit=1`))).toEqual([status, 'no-store']);
    }
    expect(await cacheOf(request.get(`${URL}?limit=a`))).toEqual([400, 'no-store']);
    expect(await cacheOf(request.delete(`${URL}/ayer`))).toEqual([400, 'no-store']);
    expect(await cacheOf(request.post(URL).type('json').send('{'))).toEqual([400, 'no-store']);
  });
});
