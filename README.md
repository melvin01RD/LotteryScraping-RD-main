# 🎰 TuNumeroLoteriaRD

Resultados de las loterías dominicanas: <https://tunumeroloteriard.vercel.app>

![Python](https://img.shields.io/badge/Python-3.13-blue)
![Node.js](https://img.shields.io/badge/Node.js-24.x-green)

## Arquitectura

```
                 ┌─► scheduled_sync.py (Vercel Schedules, cada 15 min) ─┐
API de EnLoteria ┤                                                      ├─► Neon PostgreSQL
                 └─► sync_enloteria.py (GitHub Actions, cada hora) ─────┘         ▲
Navegador ──► Express (frontend/) ──► Flask (backend/) ───── solo lectura ────────┘
```

- **Las páginas nunca consultan al proveedor ni hacen scraping.** Flask solo lee la base; el
  sincronizador es el único que escribe resultados. La excepción es la Loto, que se registra a mano con clave.
- **Express** sirve los archivos de `frontend/public`, reenvía la API a Flask, envía el formulario de
  contacto con Resend y pone las cabeceras de seguridad. En Vercel también los estáticos pasan por Express.
- **Mi Loto AI** une el historial publicado en `frontend/public/data/loto-*.json` (desde septiembre de 2023) con
  los sorteos de la tabla `loto_draws`, que tienen prioridad. Sin base de datos sigue funcionando con los archivos.
- **La portada** agrupa los sorteos por lotería; las tarjetas están en `index.html` y `app.js` las rellena. La de
  la Loto muestra el sorteo más reciente entre `loto-2026.json` y `/api/loto/draws?limit=1`, sin importar la fecha.

| Ruta | Contenido |
|---|---|
| `backend/app.py`, `db.py` | API Flask y consultas |
| `backend/result_scope.py` | Sorteos visibles y rango de fechas |
| `backend/services/` | Cliente de EnLoteria, normalización e ingesta |
| `backend/scheduled_sync.py` | Sincronización programada en Vercel (función privada) |
| `backend/scripts/` | Sincronización desde GitHub Actions y carga histórica |
| `backend/schema.sql`, `migrations/` | Esquema base y tablas de EnLoteria |
| `frontend/src/` | Express, consultas a Flask y contacto |
| `frontend/public/` | Páginas, estilos y scripts |

## Instalación

Requiere Python 3.13 y Node.js 24.

```powershell
# Windows
python -m venv .venv
.venv\Scripts\python -m pip install -r backend/requirements-dev.txt
npm ci
npm ci --prefix frontend
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
npm start
```

```bash
# macOS y Linux
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements-dev.txt
npm ci && npm ci --prefix frontend
cp backend/.env.example backend/.env && cp frontend/.env.example frontend/.env
npm start
```

`npm start` levanta Flask (5000) y Express (3000). Abre <http://localhost:3000> y detén con Ctrl+C.
Si el puerto de Express está ocupado, `node src/server.js` lo avisa y termina con código 1.
En macOS, AirPlay suele ocupar el 5000: cambia `PORT` en `backend/.env` y `FLASK_URL` en `frontend/.env`.

## Variables de entorno

| Variable | Dónde | Uso |
|---|---|---|
| `DATABASE_URL` | Flask, sincronizador | Conexión a PostgreSQL |
| `ENLOTERIA_READ_ENABLED` | Flask | `true` lee la vista `public_draw_results`; si no, solo `lottery_results` |
| `ENLOTERIA_API_TOKEN`, `ENLOTERIA_API_URL` | sincronizador | Acceso al proveedor |
| `ENLOTERIA_SCHEDULE_ENABLED` | Vercel, solo Production | `true` enciende la sincronización programada; cualquier otro valor la deja apagada |
| `ENLOTERIA_CONNECT_TIMEOUT`, `ENLOTERIA_READ_TIMEOUT` | sincronizador | Segundos de espera (opcionales) |
| `RESULTS_START_YEAR`, `RESULTS_COUNTRY` | Flask, sincronizador | Primer año visible (`2026`) y país (`DO`) |
| `ADMIN_SECRET` | Flask | Protege `POST /api/admin/archive` |
| `LOTO_ADMIN_KEY` | Flask | Clave para registrar sorteos de la Loto, de 16 caracteres o más. Sin ella el guardado responde 503 |
| `FLASK_URL` | Express | URL del backend. En Vercel la define `vercel.json` |
| `RESEND_API_KEY`, `CONTACT_FROM`, `CONTACT_TO` | Express | Formulario de contacto; sin ellas responde 503 |
| `CORS_ORIGINS`, `PORT` | ambos | Opcionales |

## API

| Ruta | Respuesta |
|---|---|
| `GET /api/results/today` | Resultados de hoy en hora dominicana, `refresh_status` y `last_updated`. Sin resultados incluye `latest_date`. Se cachea 30 s en el CDN |
| `GET /api/results/date/AAAA-MM-DD` | Resultados de una fecha; 404 si no hay. `draw_date` es `AAAA-MM-DD`, también en `today` |
| `GET /api/results/search?numbers=22,15` | Quinielas (sin la Loto) que tienen todos los números (de 1 a 3, de 00 a 99), del más reciente al más antiguo. Incluye `total`, `from`, `to`, un máximo de 50 filas y lo revisado: `searched_draws` y `searched_days` (días con datos; el historial está incompleto); 400 si no son válidos |
| `GET /api/stats/numbers?days=30` | Veces que salió cada número de 00 a 99 en las quinielas (sin la Loto) de los últimos días (de 1 a 365, 30 por defecto), con `from`, `to` y `total_draws`. No cuenta el `extra`; 400 si `days` no es válido |
| `GET /api/results/config` | Rango de fechas permitido |
| `GET /health`, `GET /ready` | Proceso activo y base disponible |
| `GET /api/loto/draws` | Sorteos de la Loto guardados. `?limit=1` devuelve solo el último y se cachea 5 minutos en el CDN (de 1 a 9999; 400 si no es válido) |
| `POST /api/loto/draws` | Guarda un sorteo, con `X-Loto-Key`. 409 si la fecha existe; `replace: true` lo corrige |
| `DELETE /api/loto/draws/AAAA-MM-DD` | Elimina un sorteo, con `X-Loto-Key` |
| `POST /api/contact` | Formulario de contacto (solo Express) |
| `POST /api/admin/archive` | Archivado, con `X-Admin-Secret` (solo Flask) |

`refresh_status` es `fresh`, `stale` (más de 45 minutos sin sincronizar) o `unknown` (sin sincronizador).
Las rutas antiguas por lotería (`/search`, `/loteria-*` en Flask; `/nacional`, `/leidsa`… en Express)
siguen disponibles y leen la misma base.

## Sincronización

Las dos vías llaman a `synchronize()` de `services/sync.py`. Si coinciden, una guarda y la otra termina con
`skipped_concurrent` sin escribir: no hay duplicados y el cursor no retrocede.

| Vía | Cuándo corre | Interruptor |
|---|---|---|
| Vercel Schedules (`enloteria-sync` en `vercel.json`) | Cada 15 minutos, solo en Production | `ENLOTERIA_SCHEDULE_ENABLED=true` en Vercel |
| GitHub Actions (`enloteria-sync.yml`), respaldo | Cada hora, en el minuto 23, solo en `main` | Variable del repositorio `ENLOTERIA_SYNC_ENABLED=true` |

Para encender, comprobar o revertir la de Vercel sigue la [guía de activación](docs/ACTIVACION_PRODUCCION.md).

En Hobby, Vercel inicia cada ejecución en cualquier momento de los 15 minutos siguientes, así que entre dos
seguidas pueden pasar casi 30. Son unas 3.000 ejecuciones al mes, de las 5.000 que admite el equipo.
Schedules está en beta y estos límites pueden cambiar.

### Registros en Vercel

Cada ejecución escribe una línea JSON con `"job": "enloteria-sync"`:

| `status` | Respuesta | Significado |
|---|---|---|
| `ok` | 200 | Lote guardado; `report` trae los conteos |
| `skipped` | 200 | No hizo nada: `reason` es `disabled` o `not_production` |
| `rejected` | 500 | Datos válidos guardados, pero hay eventos rechazados **nuevos** |
| `failed` | 500 | No se guardó nada; la siguiente ejecución parte del mismo punto |

El 500 marca la ejecución como fallida en el historial. Vercel no la reintenta.

### Desde la terminal

```powershell
python backend/scripts/sync_enloteria.py --dry-run --days 7   # simula, no escribe
python backend/scripts/sync_enloteria.py --apply --days 7     # ESCRIBE en DATABASE_URL
```

| Código de salida | Significado |
|---|---|
| 0 | Lote guardado |
| 1 | Falló el ciclo; no se guardó nada y se repetirá desde el mismo punto |
| 2 | Datos válidos guardados, pero hay eventos rechazados **nuevos** por revisar |

### Revisar eventos rechazados

Un evento inválido no detiene el lote: se guarda aparte y se reintenta en cada ciclo durante 30 días.

```sql
SELECT event_id, event_type, event_created_at, received_at, payload
FROM enloteria_events
WHERE mapping_status = 'rejected'
ORDER BY received_at DESC;
```

El motivo aparece en el registro de Vercel o del workflow como `event_rejected event_id=… reason=…`. Si el proveedor
lo reenvía corregido, o si cambias la validación en `services/lottery_normalizer.py`, se recupera solo en el
siguiente ciclo. No lo edites a mano en la base.

## Loto de Leidsa

Activación, una sola vez y primero en QA:

1. Ejecuta `backend/migrations/004_loto_draws.sql`. Solo crea la tabla `loto_draws`.
2. Define `LOTO_ADMIN_KEY` en `backend/.env` y en Vercel. Genera una con
   `python -c "import secrets; print(secrets.token_urlsafe(24))"`.
3. Carga el historial:

```powershell
python backend/scripts/import_loto.py           # valida los archivos, no escribe
python backend/scripts/import_loto.py --apply   # ESCRIBE en DATABASE_URL; no modifica lo ya guardado
```

Después de cada sorteo (miércoles y sábado, 9:00 p. m.) regístralo en Mi Loto AI → Sorteos → Registrar un sorteo.

La pestaña **Teorías** juega cada teoría en los sorteos pasados usando solo los anteriores a cada uno y la compara
con el azar (0.90 aciertos por sorteo). La lógica está en `frontend/public/js/mi-loto-theory.js`.

## Límite del formulario de contacto

La protección principal es una regla de Rate Limiting del firewall de Vercel (proyecto → Firewall →
Configure → New Rule). Está disponible en todos los planes; Hobby permite una regla por proyecto.

| Campo | Valor |
|---|---|
| If | `Request Path` *Starts with* `/api/contact` **y** `Method` *Equals* `POST` |
| Then | Rate Limit, Fixed Window |
| Time Window / Request Limit | 60 segundos / 5 |
| Key | IP |
| Acción | Too Many Requests (429); el formulario ya muestra ese mensaje |

Guarda y pulsa **Review Changes → Publish**. Para revertir, desactiva la regla. Los contadores son por región.
`src/contact.js` conserva como respaldo el mismo límite en memoria, que solo cuenta dentro de cada instancia.

## Tests

```powershell
# Desde backend/. Sin LOTTERY_TEST_DSN se saltan los de PostgreSQL
docker run -d --name loteria-test -e POSTGRES_PASSWORD=test -p 127.0.0.1:5433:5432 postgres:16
$env:LOTTERY_TEST_DSN = 'postgresql://postgres:test@127.0.0.1:5433/postgres'
python -m playwright install chromium
python -m pytest -q -rs

# Desde frontend/
npm test
npm run test:contact
node --test tests/rollover.mjs
npx playwright install chromium
npx playwright test
```

`tests/test_integration.py` necesita Flask corriendo contra una base **local** con `schema.sql`, las
migraciones y `tests/integration_seed.sql`; indica su dirección en `LOTTERY_INTEGRATION_BASE_URL`.
El CI (`.github/workflows/ci.yml`) ejecuta todo y falla si algún test de Python se salta.
Nunca uses la base de producción para probar.

## Licencia

[GNU GPL v3](LICENSE) (`GPL-3.0-only`).
