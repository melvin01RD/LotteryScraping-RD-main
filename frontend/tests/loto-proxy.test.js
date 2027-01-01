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
