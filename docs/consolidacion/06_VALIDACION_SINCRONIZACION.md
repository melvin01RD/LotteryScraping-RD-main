# Validación de sincronización V2 — 2026-12-17

> **Resultado histórico de la fase 02.1.** La fase 02.2 posterior dispone de PostgreSQL QA y resuelve el contrato; véase `07_CERTIFICACION_SINCRONIZACION.md` para el estado actualizado.

## Resultado y alcance

**NO-GO para activar la sincronización o certificar la regresión completa.** V2 se aplicó inicialmente sobre `integration/consolidacion-miloteria` en `91ee3aa` y, por indicación posterior del usuario, sus cambios sin confirmar se trasladaron a `main` (`f33f15a`). Esto no integra en main las funcionalidades de contacto ni Mi Loto AI que solo viven en otras ramas. No hubo commit, push, despliegue ni escritura en Neon.

La referencia remota de integración coincidía con `91ee3aab34c51c277216931312974172f671b1ce`. El parche V2 se encontró en la raíz (`sincronizacion-miloteria-v2.patch`), no en `backend`. `git apply --check` devolvió 0. El anterior pasó el check directo y falló el inverso: no estaba aplicado como conjunto; no se detectó ninguna necesidad de aplicar V1. Se aplicó exclusivamente V2. Las 15 rutas del parche se comprobaron y copiaron a una instantánea de QA con sus extensiones originales.

El parche sustituía `test_today_incrementally_refreshes_and_retains_on_failure`. Se conservó la prueba original íntegra junto a la nueva para no reducir cobertura. Su contrato de hacer scraping y guardar al leer `/today` entra en conflicto con el requisito actual de consultas públicas de solo lectura. Se agregaron pruebas `test_public_readonly_v2.py` y `test_worker_v2.py`; no se debilitó ninguna prueba.

Los 14 archivos no rastreados anteriores se respaldaron y verificaron por SHA-256 en `respaldo-sincronizacion-v2-20261217-210304`, junto al repositorio. Los 15 archivos de V2, las dos pruebas añadidas y el parche se respaldaron y verificaron en `respaldo-cambios-v2-20261217-210832`. Los originales permanecen en disco. A petición posterior se agregó `docs/auditoria-ramas/` a `.gitignore`.

## Evidencia de pruebas

Las pruebas se ejecutaron en copias temporales sin `.env`, con `DATABASE_URL`, `LOTTERY_TEST_DSN` y token del proveedor vacíos. Las pruebas que se conectan a Flask y Neon reales (`backend/tests/test_integration.py`) se excluyeron deliberadamente. No se desplegó ni se modificó una base productiva.

| Prueba | Resultado | Alcance |
|---|---|---|
| Pytest de main con V2, sin integración real | 57 aprobadas, 1 fallida, 13 omitidas | La falla es la prueba anterior conservada que esperaba scraping/escrituras; seis omisiones por falta del módulo Python Playwright y siete por falta de PostgreSQL QA |
| Jest en main con V2 | 9 aprobadas | Regresión frontend de la base main |
| Node Test Runner `tests/rollover.mjs` | 6 aprobadas | Cambio de día, mes, año y bisiesto |
| Playwright Chromium, calendario aislado | 6 aprobadas | Los mismos seis cambios, con respuestas API simuladas, zona del navegador Asia/Tokyo y día de negocio dominicano |
| Cinco rutas públicas con operaciones simuladas | 5 aprobadas dentro de Pytest | `/today`, fecha, `/`, `/search` y `/loteria-nacional` no invocan scraping ni `save_results` |
| Reintento del worker | 1 aprobada dentro de Pytest | Primer intento falla, se espera 300 s simulados, segundo se ejecuta; no imprime detalles sensibles |
| Playwright contacto en copia de integración | 6 aprobadas, 4 fallidas | Esperan tres enlaces WhatsApp que la rama no tiene; el usuario indicó que no los necesita. Publicidad no fue modificada en esta tarea |

Las seis pruebas Python de calendario omitidas se contrastaron mediante seis pruebas Playwright equivalentes en JavaScript en la copia temporal, sin red externa. La existencia previa de 56 aprobadas comunicada por el usuario no sustituye esta ejecución; mantener la prueba original revela el conflicto de contrato.

## PostgreSQL, worker y riesgos

El cliente Docker está instalado, pero el motor `dockerDesktopLinuxEngine` no está iniciado. No se ha dispuesto de un servidor PostgreSQL local aislado ni de un `LOTTERY_TEST_DSN` de QA; las siete pruebas SQL de V2 se omitieron. Por ello **no están validados en ejecución** migración 002/003, rollback, concurrencia transaccional, reanudación desde cursor, deduplicación, preservación física del historial ni recuperación tras errores SQL. La prueba con mocks del ciclo `--watch` no certifica el worker completo. `--watch` requiere un proceso persistente o un scheduler externo; no se activó ninguno.

El código limita el inicio histórico a 2026 y protege el archivo anterior a dicho límite en `archive_and_cleanup`; la persistencia real debe ensayarse en QA. El límite superior pasa al día actual: los cambios mensuales, anuales y bisiestos fueron probados en simulación y navegador; activar datos posteriores a 2026 sigue requiriendo una decisión operativa.

## Hallazgos de auditoría

| Hallazgo anterior | Estado |
|---|---|
| P1-02 / C02: prueba y contrato de actualización | **Abierto**. Se conserva la prueba previa, que falla por el cambio deliberado a lectura; se añadieron verificaciones de lectura sin escritura, pero debe resolverse formalmente el contrato sin eliminar cobertura. |
| P1-03 / C03: migración y transacciones | **Bloqueado**. Faltan PostgreSQL de QA y siete pruebas SQL. |
| P1-04 / C04: cambio de año | **Parcialmente validado**. El usuario solicitó el cambio de año y los seis escenarios de calendario pasan; resta aprobar el alcance operativo y validar con datos reales de QA. |

Para continuar: disponer de PostgreSQL local desechable y aislado, ejecutar las siete pruebas SQL con `LOTTERY_TEST_DSN` apuntando exclusivamente a esa instancia, acordar el contrato de la prueba previa y repetir la regresión. Revisar además las cuatro pruebas antiguas de WhatsApp según la decisión del usuario, sin modificar publicidad en esta fase.
