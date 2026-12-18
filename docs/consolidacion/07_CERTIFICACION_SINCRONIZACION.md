# Certificación de sincronización V2 — Fase 02.2

Fecha: 17-12-2026. Rama de trabajo: `integration/consolidacion-miloteria`, base `91ee3aab34c51c277216931312974172f671b1ce`. Cambios sin confirmar. La decisión de esta fase actualiza la evaluación histórica de `06_VALIDACION_SINCRONIZACION.md`.

## Decisión

**GO para continuar la integración y revisión en QA.** Las dos regresiones aisladas pasaron. No se certifica ni se autoriza despliegue, migración o activación del worker en producción: esa etapa requiere sus propios respaldos, configuración y aprobación operativa.

## Entorno aislado

- Contenedor exclusivo `miloteria-postgres-qa`, PostgreSQL 16.16, base `miloteria_qa`, publicación `127.0.0.1:55441` verificada. Contraseña temporal generada localmente; no está en este informe ni en el repositorio.
- Los contenedores LMS no se modificaron. No se usó Neon ni se enviaron correos reales.
- Las pruebas operaron en copia temporal del árbol consolidado, sin archivos `.env` de producción. `LOTTERY_TEST_DSN` apuntó solamente al PostgreSQL QA. El paquete Python Playwright 1.56.0 se instaló en carpeta temporal y se utilizó Chrome existente.
- Se excluyó `backend/tests/test_integration.py`: sus pruebas dependen de un servidor y una base reales; su exclusión no cuenta como aprobada. Las pruebas PostgreSQL aisladas sí se ejecutaron.

## Dos regresiones consecutivas

| Prueba | Ejecución 1 | Ejecución 2 | Evidencia |
|---|---:|---:|---|
| Pytest backend con PostgreSQL y Chromium | 71 aprobadas, 0 fallidas, 0 omitidas | 71 aprobadas, 0 fallidas, 0 omitidas | Incluye siete pruebas de `test_sync_postgres.py` y seis de `test_calendar_browser.py` |
| Jest | 15 aprobadas | 15 aprobadas | Frontend consolidado |
| Node Test Runner | 10 aprobadas | 10 aprobadas | Cuatro contacto y seis calendario |
| Playwright contacto | 10 aprobadas | 10 aprobadas | Resend simulado, móvil/escritorio y temas |
| Playwright portada y Mi Loto | 19 aprobadas | 19 aprobadas | Navegación, resultados, estadísticas y tamaños de pantalla; servicios externos simulados |

Las 13 omisiones anteriores quedaron investigadas y resueltas: siete requerían PostgreSQL local y seis el módulo Python Playwright. Todas se ejecutaron en las dos regresiones. Una ejecución adicional de `test_sync_postgres.py` aprobó 7/7.

## Contratos y hallazgos

| Hallazgo | Estado | Evidencia |
|---|---|---|
| P1-02 / C02: contrato de actualización y prueba anterior | Resuelto para QA | La prueba anterior comprueba lotes progresivos, retención de resultados y estado `stale`, sin obligar a que `/today` haga scraping/escrituras. Las cinco pruebas nuevas verifican explícitamente que las rutas públicas no llamen a scraping ni a persistencia. |
| P1-03 / C03: persistencia y migración | Resuelto para QA | Siete pruebas SQL verifican migraciones 002/003, rollback de la vista, duplicados, correcciones, concurrencia, recuperación y datos históricos desde 2026 en esquemas desechables de la base QA. |
| P1-04 / C04: cambio temporal | Resuelto para QA | Pruebas de calendario mensuales, anuales y de bisiesto; prueba SQL con transición 2026/2027 y consulta del historial de 2026. La política de producción y la activación requieren revisión operativa. |

El usuario aclaró que los enlaces de WhatsApp no son necesarios. Se actualizó la prueba de contacto para comprobar los tres planes en lugar de exigir dichos enlaces; no se modificó la página de publicidad. El test del worker verifica reintento ante fallo sin exponer detalles sensibles; el test SQL comprueba concurrencia y reanudación. `--watch` sigue necesitando un proceso persistente o scheduler externo: no se ha desplegado ni activado uno.

Las pruebas se ejecutaron dos veces sin fallos en el ámbito anterior. La conectividad de producción, entrega real de correo, datos reales del proveedor y comportamiento de un despliegue no se probaron en esta fase.
