import 'dotenv/config';
import { contactRouter } from './contact.js';
import express from 'express';
import axios from 'axios';
import cors from 'cors';
import helmet from 'helmet';
import { fileURLToPath } from 'url';
import path from 'path';
import { getLeidsa, getNacional, getLoteka, getLaSuerte } from './scrapper.js';

const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));

const app = express();
const PORT = process.env.PORT || 3000;
const FLASK_URL = (process.env.FLASK_URL || (process.env.VERCEL ? '' : 'http://127.0.0.1:5000')).replace(/\/+$/, '');
if (!FLASK_URL) throw new Error('FLASK_URL no está configurada');

// Solo las rutas exactas en uso: estos CDN alojan paquetes de cualquiera.
const BOOTSTRAP = 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/';
const FONT_AWESOME = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/';
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            scriptSrc: ["'self'", BOOTSTRAP],
            // Las páginas usan atributos style y un bloque <style>.
            styleSrc: ["'self'", "'unsafe-inline'", BOOTSTRAP, FONT_AWESOME, 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", FONT_AWESOME, 'https://fonts.gstatic.com'],
            upgradeInsecureRequests: null, // Rompe el desarrollo local en http.
        },
    },
    strictTransportSecurity: false, // Vercel ya envía HSTS.
}));
app.use(cors({ origin: (process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000').split(',') }));
app.use('/api/contact', contactRouter());
app.use(express.static(PUBLIC_DIR));

app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.get('/ready', async (req, res) => {
    try {
        const response = await axios.get(`${FLASK_URL}/ready`, { timeout: 7000 });
        res.status(response.status || 200).json(response.data);
    } catch {
        res.status(503).json({ status: 'not_ready' });
    }
});

// Frontend entry point
app.get('/', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Todas las consultas a Flask tienen límite de tiempo.
const fromFlask = (route, timeout = 10000) => axios.get(FLASK_URL + route, { timeout });
const search = name => async () => (await fromFlask(`/search?name=${encodeURIComponent(name)}`)).data;

// ── Rutas antiguas por lotería: [consulta, nombre para el error] ─

const legacyRoutes = {
    '/nacional': [getNacional, 'Nacional'],
    '/leidsa': [getLeidsa, 'Leidsa'],
    '/loteria-loteka': [getLoteka, 'Loteka'],
    '/loteria-la-suerte': [getLaSuerte, 'La Suerte'],
    '/real': [search('real'), 'Real'],
    '/primera': [search('primera'), 'La Primera'],
    '/primera-noche': [search('primera noche'), 'La Primera Noche'],
    '/gana-mas': [search('gana más'), 'Gana Más'],
    '/loto-leidsa': [async () => (await fromFlask('/loteria-loto-leidsa')).data, 'Loto Leidsa'],
    '/loto-mas': [async () => (await fromFlask('/loteria-loto-mas')).data, 'Loto Más'],
};

for (const [route, [query, name]] of Object.entries(legacyRoutes)) {
    app.get(route, async (req, res) => {
        try {
            res.json(await query());
        } catch {
            res.status(500).json({ error: `Error al obtener los datos de ${name}` });
        }
    });
}

// ── API unificada con Neon PostgreSQL ───────────────────────────

app.get('/api/results/config', async (req, res) => {
    try {
        res.json((await fromFlask('/api/results/config', 5000)).data);
    } catch {
        res.status(503).json({ error: 'backend_unavailable' });
    }
});

function sendResultsError(res, error, notFoundMessage) {
    const status = error.response?.status;
    if (status === 400 || status === 503) {
        res.status(status).json(error.response.data || { error: 'upstream_error' });
    } else if (['ECONNREFUSED', 'ETIMEDOUT', 'ECONNABORTED'].includes(error.code)) {
        res.status(503).json({ error: 'bd_connection', message: 'No se pudo conectar al servidor de datos' });
    } else if (status === 404) {
        res.status(404).json({ error: 'no_results', message: notFoundMessage });
    } else {
        res.status(500).json({ error: 'scraping_error', message: 'Error al obtener los resultados en tiempo real' });
    }
}

app.get('/api/results/today', async (req, res) => {
    try {
        const response = await fromFlask('/api/results/today');
        // Flask decide la caché; solo la envía en respuestas correctas.
        const cache = response.headers?.['cache-control'];
        if (cache) res.set('Cache-Control', cache);
        res.json(response.data);
    } catch (error) {
        sendResultsError(res, error, 'No hay resultados disponibles para hoy');
    }
});

app.get('/api/results/date/:date', async (req, res) => {
    const { date } = req.params;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: 'invalid_date', message: 'Formato de fecha inválido. Use YYYY-MM-DD' });
    }
    try {
        res.json((await fromFlask(`/api/results/date/${date}`)).data);
    } catch (error) {
        sendResultsError(res, error, 'No hay resultados disponibles para esta fecha');
    }
});

app.get('/api/results/search', async (req, res) => {
    const { numbers } = req.query;
    if (typeof numbers !== 'string' || !/^\d{1,2}(,\d{1,2}){0,2}$/.test(numbers)) {
        return res.status(400).json({ error: 'invalid_numbers', message: 'Indica de 1 a 3 números de 00 a 99' });
    }
    try {
        res.json((await fromFlask(`/api/results/search?numbers=${encodeURIComponent(numbers)}`)).data);
    } catch (error) {
        sendResultsError(res, error, 'Búsqueda no disponible');
    }
});

app.get('/api/stats/numbers', async (req, res) => {
    const { days = '30' } = req.query;
    if (typeof days !== 'string' || !/^\d{1,3}$/.test(days)) {
        return res.status(400).json({ error: 'invalid_days', message: 'Indica de 1 a 365 días' });
    }
    try {
        res.json((await fromFlask(`/api/stats/numbers?days=${days}`)).data);
    } catch (error) {
        sendResultsError(res, error, 'Estadísticas no disponibles');
    }
});

// ── Sorteos de la Loto ──────────────────────────────────────────

// Por defecto nada se guarda, tampoco los errores; solo el 200 de ?limit=1 lo cambia.
app.use('/api/loto', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const LATEST_LOTO_CACHE = 'public, max-age=0, s-maxage=300, stale-while-revalidate=600';

async function forwardLoto(res, call, cache) {
    try {
        const response = await call();
        if (cache && (response.status || 200) === 200) res.set('Cache-Control', cache);
        res.status(response.status || 200).json(response.data);
    } catch (error) {
        const { status, data } = error.response || {};
        // Solo los errores previstos de Flask; cualquier otro fallo es "no disponible".
        if ([400, 401, 404, 409, 503].includes(status) && (data?.error || data?.status)) res.status(status).json(data);
        else res.status(503).json({ error: 'backend_unavailable' });
    }
}
const lotoOptions = req => ({ timeout: 10000, headers: { 'X-Loto-Key': req.get('x-loto-key') || '' } });

app.get('/api/loto/draws', (req, res) => {
    const { limit } = req.query;
    if (limit !== undefined && (typeof limit !== 'string' || !/^\d{1,4}$/.test(limit))) return res.status(400).json({ error: 'invalid_limit' });
    return forwardLoto(res, () => fromFlask(`/api/loto/draws${limit === undefined ? '' : `?limit=${limit}`}`), limit === '1' ? LATEST_LOTO_CACHE : undefined);
});
app.post('/api/loto/draws', express.json({ limit: '4kb' }), (req, res) =>
    forwardLoto(res, () => axios.post(`${FLASK_URL}/api/loto/draws`, req.body ?? null, lotoOptions(req))));
app.delete('/api/loto/draws/:date', (req, res) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.params.date)) return res.status(400).json({ error: 'invalid_date' });
    return forwardLoto(res, () => axios.delete(`${FLASK_URL}/api/loto/draws/${req.params.date}`, lotoOptions(req)));
});
app.use('/api/loto', (err, req, res, next) => res.status(err.status === 413 ? 413 : 400).json({ error: 'invalid_body' }));

// ── Todo lo demás no existe ─────────────────────────────────────

app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC_DIR, 'pageNotFound.html')));

export { app };
export default app;

const isMain = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
if (isMain) {
    // Express 5 también llama a esta función si listen falla.
    app.listen(PORT, error => {
        if (error) {
            console.error(error.code === 'EADDRINUSE'
                ? `No se pudo iniciar: el puerto ${PORT} ya está en uso. Detén el otro proceso o cambia PORT en frontend/.env.`
                : `No se pudo iniciar el servidor en el puerto ${PORT}: ${error.message}`);
            process.exitCode = 1;
            return;
        }
        console.log(`Servidor corriendo en http://localhost:${PORT}`);
    });
}
