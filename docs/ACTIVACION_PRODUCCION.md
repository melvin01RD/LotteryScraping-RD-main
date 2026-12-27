# Activar la sincronización en producción

Sigue el orden. No avances si una comprobación falla. Ejecuta los comandos desde la raíz del repositorio.

| # | Paso | Comprobación | Cómo revertir |
|---|---|---|---|
| 1 | Identifica la base que usa Vercel: compara el host de `DATABASE_URL` de Vercel con el de la rama en Neon | Es el mismo host | — |
| 2 | Confirma en Vercel (Production) que `ENLOTERIA_READ_ENABLED` es `false` o no existe. Si lo cambias, redespliega | `/api/results/today` responde `refresh_status: "unknown"` | — |
| 3 | Crea en Neon una rama de respaldo desde producción | La rama aparece en Neon | Bórrala cuando ya no haga falta |
| 4 | Ejecuta `backend/migrations/002_enloteria.sql` y después `003_public_results.sql` | `SELECT count(*) FROM public_draw_results` iguala al de `lottery_results` | `003_public_results_rollback.sql`. El de 002 **borra** los eventos: solo con respaldo |
| 5 | Fusiona el PR a `main` y espera el despliegue de Vercel | `/ready` responde 200 y la página muestra lo mismo que antes | Restaura el despliegue anterior en Vercel (Instant Rollback) y revierte el merge |
| 6 | Crea en GitHub los secretos `DATABASE_URL` y `ENLOTERIA_API_TOKEN` | Aparecen en Settings → Secrets → Actions | Bórralos |
| 7 | Crea la variable de repositorio `ENLOTERIA_SYNC_ENABLED=true`. Desde ese momento también corre el cron | — | Ponla en `false` |
| 8 | Lanza a mano el workflow «Sincronización EnLoteria» en `main` | Termina con código 0. Con código 2 los datos válidos quedaron guardados: revisa los rechazados | Paso 7 en `false` |
| 9 | Carga los últimos 30 días **sin escribir** (ver abajo) | `mode: "dry-run"` y conteos razonables | — |
| 10 | Repite el paso 9 con `--apply` | `write_counts`; una segunda ejecución solo da `duplicate` | No borra nada. Con la lectura en `false` no se ve en la página |
| 11 | Revisa los datos (ver abajo) y compáralos con la fuente oficial | Sin duplicados y números correctos | — |
| 12 | Pon `ENLOTERIA_READ_ENABLED=true` en Vercel y redespliega | `/api/results/today` responde `refresh_status: "fresh"` | Vuelve a `false` y redespliega: se lee otra vez `lottery_results` |
| 13 | Vigila el workflow un día completo | `last_updated` no supera 45 minutos | Paso 12, luego paso 7 |

La regla del firewall para el formulario es independiente: está en el [README](../README.md).

## Pasos 9 y 10: carga de 30 días

El intervalo es desde hoy menos 29 días hasta hoy, en hora dominicana. El proveedor solo conserva 30 días de
eventos: lo anterior no se puede recuperar así. `Read-Host` evita dejar los secretos en el historial, y las
variables del proceso tienen prioridad sobre `backend/.env`.

```powershell
$env:DATABASE_URL = Read-Host 'DATABASE_URL de producción'
$env:ENLOTERIA_API_TOKEN = Read-Host 'Token de EnLoteria'
$env:ENLOTERIA_API_URL = 'https://enloteria.com/api/v1'
$hoy = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow, 'UTC', 'SA Western Standard Time')
$desde = $hoy.AddDays(-29).ToString('yyyy-MM-dd')
$hasta = $hoy.ToString('yyyy-MM-dd')

# Paso 9: solo consulta
.venv\Scripts\python backend/scripts/backfill_enloteria.py --from-date $desde --to-date $hasta

# Paso 10: ESCRIBE en producción
.venv\Scripts\python backend/scripts/backfill_enloteria.py --from-date $desde --to-date $hasta --apply

Remove-Item Env:DATABASE_URL, Env:ENLOTERIA_API_TOKEN, Env:ENLOTERIA_API_URL
```

Si termina con código 1 no guardó nada: todo va en una sola transacción. No mueve el cursor del sincronizador.

## Paso 11: revisar los datos

```sql
-- Resultados visibles por día: hasta 10 sorteos (Loto no se sincroniza).
SELECT draw_date, count(*) FROM public_draw_results
WHERE draw_date > current_date - 30 GROUP BY 1 ORDER BY 1 DESC;

-- No debe devolver filas.
SELECT lottery_id, draw_date, count(*) FROM public_draw_results GROUP BY 1, 2 HAVING count(*) > 1;

-- Eventos rechazados.
SELECT event_id, event_type, event_created_at, payload FROM enloteria_events
WHERE mapping_status = 'rejected' ORDER BY received_at DESC;
```
