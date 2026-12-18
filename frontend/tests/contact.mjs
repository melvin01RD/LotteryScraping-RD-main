import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { contactRouter } from '../src/contact.js';

const env = { RESEND_API_KEY: 'fake', CONTACT_FROM: 'from@example.org', CONTACT_TO: 'to@example.org' };
const base = { nombre: 'Eva', telefono: '8095550123', correo: 'eva@example.org',
  origen: 'contacto', mensaje: 'Hola', requestId: crypto.randomUUID() };
function setup(send, config = env) {
  const app = express().use('/api/contact', contactRouter(config, send));
  return data => request(app).post('/api/contact').send({ ...base, ...data });
}
test('Solo envía al buzón configurado y permite responder al visitante', async () => {
  let payload;
  const post = setup(async (_, options) => {
    payload = JSON.parse(options.body);
    assert.equal(options.headers['Idempotency-Key'], 'contact/' + base.requestId);
    return Response.json({ id: 'mock' });
  });
  await post({ to: 'other@example.org' }).expect(202);
  assert.deepEqual(payload.to, [env.CONTACT_TO]);
  assert.equal(payload.reply_to, base.correo);
  await post({ origen: 'publicidad', plan: 'Patrocinio', telefono: '' }).expect(202);
  assert.match(payload.subject, /Patrocinio/);
});
test('Rechaza entradas inválidas antes de enviar', async () => {
  let calls = 0;
  const post = setup(() => calls++);
  for (const data of [{ sitio: 'spam' }, { correo: 'a@b.c\nBcc: a@b.c' }, { nombre: ' ' },
    { mensaje: 'a'.repeat(2001) }, { telefono: '' }, { origen: 'publicidad', plan: 'otro' }])
    await post(data).expect(400);
  assert.equal(calls, 0);
});
test('No confirma si faltan claves, falla Resend o falta ID', async () => {
  await setup(async () => Response.json({ id: 'x' }), {})({}).expect(503);
  await setup(async () => Response.json({}))({}).expect(502);
  await setup(async () => Response.json({}, { status: 403 }))({}).expect(502);
  await setup(async () => { throw new DOMException('', 'TimeoutError'); })({}).expect(504);
});
test('Limita intentos por IP', async () => {
  const post = setup(async () => Response.json({ id: 'mock' }));
  for (let i = 0; i < 5; i++) await post({}).expect(202);
  await post({}).expect(429);
});
