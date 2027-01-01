# Backend — Flask (puerto 5000)

Python 3.13. Dependencias en `requirements.txt` (producción) y `requirements-dev.txt` (tests).

| Archivo | Responsabilidad |
|---|---|
| `app.py` | Rutas. Solo lee la base, salvo `POST /api/admin/archive` y guardar o eliminar en `/api/loto/draws` |
| `db.py` | Consultas psycopg2. `shared_connection()` agrupa varias lecturas en una conexión |
| `result_scope.py` | `ACTIVE_DRAWS` (sorteos visibles) y límites de fecha |
| `services/enloteria_client.py` | Cliente HTTP: paginación, reintentos y tiempos de espera |
| `services/lottery_normalizer.py` | `MAPPING` de IDs del proveedor y validación de eventos |
| `services/sync.py` | Ingesta en una transacción: persistir, rechazar, reintentar y avanzar el cursor |
| `services/loto.py` | Validación y acceso a `loto_draws` (Loto de Leidsa, independiente del ID 19) |
| `services/qa_isolation.py` | Comprueba que QA y producción sean destinos distintos |
| `scheduled_sync.py` | Servicio `sync` de `vercel.json`: sincronización programada, privada y solo en Production |
| `scripts/sync_enloteria.py` | Sincronización; `--dry-run` por defecto, `--apply` escribe |
| `scripts/backfill_enloteria.py` | Carga por rango de fechas |
| `scripts/import_loto.py` | Carga los `loto-*.json` en `loto_draws`; `--apply` escribe |
| `lottery.json` | Catálogo histórico de IDs; el código ya no lo lee |

## Puntos a tener en cuenta

- Las rutas antiguas (`/`, `/search`, `/loteria-*`) se responden en el `before_request`
  `scoped_legacy_results`. `tests/test_legacy_routes.py` fija su contrato.
- `ENLOTERIA_READ_ENABLED=true` lee la vista `public_draw_results`, que une `enloteria_results` con el
  histórico `lottery_results`. En otro valor solo se lee `lottery_results`.
- Solo la respuesta 200 de `/api/results/today` lleva `Cache-Control`.
- Los números se guardan como enteros en JSONB; la interfaz agrega el cero inicial.
- Todo evento pasa por `storable()` antes de validarse: JSONB no admite nulos, surrogates sueltos ni NaN.
- Un evento rechazado se guarda con `mapping_status='rejected'` y se reintenta durante 30 días. Los sorteos
  de otros países o sin mapear se cuentan y no se guardan.
- En `vercel.json`, `schedules.enloteria-sync.function` es `flask`: el nombre que `vercel build` da a la función
  del servicio `sync`. Si no coincide, falla el despliegue completo.
- `scheduled_sync.py` limita la descarga a 200 s porque Vercel corta la función a los 300 s.
- `synchronize()` no mantiene transacciones abiertas durante la descarga. Si otro proceso avanzó el cursor,
  devuelve `skipped_concurrent` sin escribir.
