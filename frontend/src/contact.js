import express from 'express';

const plans = ['Consulta general', 'Banner Superior', 'Patrocinio', 'Banner Lateral'];
const email = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const single = (s, max) => typeof s === 'string' && s.length <= max && !/[\x00-\x1f\x7f]/.test(s);

export function contactRouter(env = process.env, send = fetch) {
  const router = express.Router();
  const attempts = new Map();
  router.post('/', express.json({ limit: '16kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.is('application/json')) return res.sendStatus(415);
    const { origen, nombre, correo, telefono = '', mensaje, plan, sitio, requestId } = req.body ?? {};
    const ad = origen === 'publicidad';
    if (sitio || !(ad ? plans.includes(plan) : origen === 'contacto' && !plan)
        || !single(nombre, 100) || !nombre.trim()
        || !single(correo, 254) || !email.test(correo)
        || !single(telefono, 32) || ((!ad || telefono) &&
          (!/^\+?[0-9 ().-]+$/.test(telefono) || !/^\d{10,11}$/.test(telefono.replace(/\D/g, ''))))
        || typeof mensaje !== 'string' || !mensaje.trim() || mensaje.length > 2000
        || !single(requestId, 36) || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(requestId))
      return res.sendStatus(400);

    const { RESEND_API_KEY, CONTACT_FROM, CONTACT_TO } = env;
    if (!RESEND_API_KEY || !CONTACT_FROM || !CONTACT_TO) return res.sendStatus(503);

    // Límite por instancia. Complementar en el firewall de Vercel.
    const now = Date.now();
    for (const [ip, row] of attempts) if (row.until <= now) attempts.delete(ip);
    const ip = (env.VERCEL === '1' && req.get('x-vercel-forwarded-for')) || req.ip;
    const row = attempts.get(ip) || { count: 0, until: now + 60000 };
    if (++row.count > 5 || attempts.size >= 5000) return res.sendStatus(429);
    attempts.set(ip, row);
    try {
      const response = await send('https://api.resend.com/emails', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json',
          'Idempotency-Key': 'contact/' + requestId },
        body: JSON.stringify({
          from: CONTACT_FROM, to: [CONTACT_TO], reply_to: correo,
          subject: ad ? '[TuNumeroLoteriaRD] Publicidad — ' + plan : '[TuNumeroLoteriaRD] Contacto',
          text: ['Nombre / empresa: ' + nombre, 'Correo: ' + correo,
            'Teléfono: ' + (telefono || 'Sin indicar'), '', mensaje].join('\n')
        })
      });
      if (response.status === 429) return res.sendStatus(429);
      if (!response.ok || !(await response.json())?.id) return res.sendStatus(502);
      return res.status(202).json({ ok: true });
    } catch (error) {
      return res.sendStatus(error.name === 'TimeoutError' ? 504 : 502);
    }
  });
  router.use((err, req, res, next) => res.sendStatus(err.status === 413 ? 413 : 400));
  return router;
}
