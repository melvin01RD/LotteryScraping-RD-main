# Activar la sincronización en producción

## Estado actual

Ya está hecho y **no se repite**:

- Migraciones `002_enloteria.sql` y `003_public_results.sql` aplicadas en producción.
- Historial de 30 días cargado.
- `ENLOTERIA_READ_ENABLED=true` en Vercel: la página lee los datos de EnLoteria.
- GitHub Actions sincroniza; ahora queda como respaldo, una vez por hora.

Falta encender la sincronización cada 15 minutos de Vercel. No necesita migraciones ni cargas nuevas.

## Encender Vercel Schedules

Sigue el orden y no avances si una comprobación falla. Las variables están en el proyecto de Vercel →
Settings → Environment Variables. Un cambio de variable solo vale para los despliegues posteriores.

| # | Paso | Comprobación |
|---|---|---|
| 1 | Deja la `DATABASE_URL` de producción **solo** en Production. Crea otra `DATABASE_URL` para Preview con la base de QA | Cada entorno muestra su propia `DATABASE_URL`. Los hosts en Neon son distintos |
| 2 | Borra los despliegues Preview antiguos: conservan la `DATABASE_URL` con la que se crearon | No quedan Previews anteriores al paso 1 |
| 3 | Confirma que está marcada **Enable access to System Environment Variables** | Sin ella no existe `VERCEL_ENV` y nunca sincroniza (`not_production`) |
| 4 | Crea, **solo en Production**: `ENLOTERIA_API_TOKEN` (marcada como Sensitive), `ENLOTERIA_API_URL` = `https://enloteria.com/api/v1` y `ENLOTERIA_SCHEDULE_ENABLED` = `false` | Las tres aparecen solo en Production |
| 5 | Fusiona el PR y espera el despliegue de Production | La página funciona igual. En Observability → Schedules aparece `enloteria-sync` |
| 6 | Pulsa **Run Schedule** en `enloteria-sync` | El registro muestra `"status": "skipped", "reason": "disabled"` |
| 7 | Cambia `ENLOTERIA_SCHEDULE_ENABLED` a `true`, exactamente así, y redespliega Production | El despliegue termina bien |
| 8 | Pulsa **Run Schedule** otra vez | El registro muestra `"status": "ok"` y `/api/results/today` responde `refresh_status: "fresh"` |
| 9 | Vigila un día el historial de `enloteria-sync` | Hay unas 4 ejecuciones por hora y `last_updated` no supera 45 minutos |

No dejes pasar mucho tiempo entre los pasos 5 y 8: mientras tanto solo sincroniza GitHub, una vez por hora o
menos, y la página puede mostrar los datos como desactualizados.

El significado de cada `status` está en el [README](../README.md#registros-en-vercel).

### Si algo falla

| Registro | Qué revisar |
|---|---|
| `ProviderError: Configuración del proveedor inválida` | `ENLOTERIA_API_TOKEN` y `ENLOTERIA_API_URL` en Production, y que se redesplegó después |
| `ProviderError: El proveedor respondió HTTP 401` o `403` | El token |
| `OperationalError` | `DATABASE_URL` de Production y el estado de Neon |
| `rejected` | Los eventos rechazados (ver README). Los datos válidos ya se guardaron |
| `skipped_concurrent` dentro de `report` | Nada: coincidió con otra ejecución y no escribió |

### Revertir

1. **Inmediato, sin desplegar:** Observability → Schedules → `enloteria-sync` → **Disable**. Se mantiene apagado
   en los despliegues siguientes hasta pulsar **Enable**.
2. **Por variable:** `ENLOTERIA_SCHEDULE_ENABLED=false` en Production y redesplegar.
3. **Quitarlo del todo:** revertir el PR. Al desplegar, Vercel borra la programación.

En los tres casos los datos guardados se conservan y GitHub Actions sigue como respaldo. Con las opciones 1 y 2
sincroniza una vez por hora; con la 3 recupera el horario anterior.

## Activación inicial (ya completada)

Se conserva como referencia. **No ejecutes otra vez el paso 4**: las migraciones 002 y 003 ya están aplicadas.
Ejecuta los comandos desde la raíz del repositorio.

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
