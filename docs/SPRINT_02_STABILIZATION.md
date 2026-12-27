# Sprint 02: estabilización y límites de certificación

## Sprint 02.4 — preparación y límites de producción

El sitio público respondió health y ready HTTP 200, pero `today` devolvió cero resultados, `last_updated=null` y `refresh_status=unknown`. Se observaron cuatro ejecuciones programadas omitidas del workflow; su condición exige la variable de activación y la rama main, sin evidencia para determinar por sí sola cuál condición falló. La base de producción configurada localmente contiene 144 registros históricos y carece de las tablas de EnLoteria, estado de sincronización y vista consolidada. La identidad efectiva de la base y las variables de Vercel no fueron accesibles, por lo que no puede atribuirse definitivamente el comportamiento público a esa base o a una variable concreta. La base QA, distinta por endpoint y rama, sí tiene esas estructuras y el flujo real validado en QA_CERTIFICATION.md.

Plan sujeto a autorización posterior: identificar independientemente proyecto, rama y endpoint usados por Vercel; comprobar respaldo y huella histórica, esquema, migraciones y variables sensibles en el proveedor; revisar los mapeos y ensayar el procedimiento completo en un ambiente aislado. Solo tras aprobación explícita evaluar migración y carga, verificar la vista y las API, activar el worker controladamente, observar cursor, duplicados y actualización en navegador, y mantener vigilancia. Rollback: detener el worker y restaurar la configuración y versión anterior de lectura/despliegue; preservar datos e histórico y verificar salud y resultados. No realizar operaciones destructivas ni reversiones de datos sin un plan y autorización específicos. No se ejecutó ninguno de estos pasos productivos.

CI propuesto para pull requests: instalar Node y Python compatibles con locks reproducibles, ejecutar auditorías, Pytest con PostgreSQL efímero aislado, Jest, Node Test Runner y Playwright en Chromium, Firefox y WebKit, además de cobertura, sin credenciales productivas ni activación del workflow de sincronización. Pendientes: política reproducible multiplataforma para dependencias Python, alertas npm moderadas y confirmación de rotación de credenciales previamente expuestas. La regresión en los tres navegadores se validó localmente; el pipeline propuesto todavía no existe.

Fecha de referencia: 2026-12-18, America/Santo_Domingo. Rama: `fix/stabilization-daily-results-v2`, basada en `origin/main` 06aa696. No se desplegó ni escribió en Neon.

## Hallazgos

| ID | Severidad | Evidencia, causa e impacto | Acción y estado |
|---|---|---|---|
| P0-01 | P0 | Producción responde salud y readiness 200, pero hoy devuelve una lista vacía y el 17 devuelve 404. El navegador muestra 11 tarjetas vacías. La base Neon configurada localmente tiene 144 filas, última fecha 2026-03-14; faltan tablas de sincronización. No se verificó que sea la misma instancia configurada en Vercel. No se encontró programación en el repositorio base. | Carga y automatización preparadas y verificadas en QA; producción pendiente de identificar entorno, autorización, migración y despliegue. |
| P1-01 | P1 | El proveedor retiene eventos durante 30 días: no hay evidencia para recuperar enero-noviembre completo. | Carga por intervalos, limitada a la ventana segura y sin afirmar cobertura total. Pendiente fuente histórica autorizada. |
| P1-02 | P1 | El ID interno 19 requiere relacionar modalidades externas 1000, 1001 y 1002; no hay evidencia suficiente para combinarlas. | Continúa excluido del mapeo; requiere confirmación del proveedor. |
| P1-03 | P1 | npm audit sobre el lock local existente: 12 hallazgos de producción: 1 crítico, 5 altos y 6 moderados; incluyen proxy-addr y axios. El lock está ignorado y no acredita versiones desplegadas. | Pendiente actualización compatible y auditoría de instalación reproducible. |
| P1-04 | P1 | Las conexiones psycopg2 no se cerraban explícitamente al salir de su contexto transaccional. | Cierre explícito y pruebas de conexión aprobadas. |
| P1-05 | P1 | El worker no tiene despliegue programado confirmado. Refrescar el navegador no sincroniza el proveedor. | Workflow desactivado por defecto; requiere aprobación, secretos, publicación y verificación real. |
| P2-01 | P2 | Sin timeouts configurables ni jitter ante algunas condiciones transitorias; un evento mal formado podía omitirse. | Timeouts acotados, backoff con jitter y fallo seguro ante eventos inválidos; pruebas aprobadas. |
| P2-02 | P2 | Eventos con misma fecha de creación tenían orden no determinista. | Desempate estable por identificador; la semántica cronológica de empates requiere confirmación del proveedor. |
| P2-03 | P2 | Cinco páginas contenían enlaces sociales sin destino, incluidos cuatro accesos de WhatsApp. | Se retiraron los enlaces vacíos; no se cambió el formulario de contacto ni el de publicidad. |

## Evidencia de datos

EnLoteria autenticado: 8.943 eventos en consulta móvil de 30 días; 300 eventos mapeados en diez identificadores. En el período posterior de 29 días, QA aislado recibió 294 filas reales en diez identificadores; una segunda importación registró 294 duplicados y conservó 294 filas. Los conteos del proveedor cambian durante el día. La simulación posterior devolvió 8.790 eventos, 1.400 de otros países, 7.096 sin mapear y 294 mapeados; sin escrituras.

La base local de QA es PostgreSQL 16, aislada en 127.0.0.1:55441. Flask y Express temporales contra QA respondieron 200 en health, ready, config, today y 2026-12-17; today devolvió 4 resultados y la fecha histórica 10. Son datos reales del proveedor, pero este resultado no certifica producción. No se modificó la base de producción.

La ventana de eventos se consulta por fecha de publicación y el resultado se filtra por fecha del sorteo. Esto no garantiza recuperar publicaciones anteriores al inicio. No se distingue de forma fiable un día sin sorteo de un evento no disponible. Confirmar con el proveedor los días y horarios de celebración, especialmente Loto.

## Operación pendiente

La acción de GitHub requiere `ENLOTERIA_SYNC_ENABLED` como variable explícita y `DATABASE_URL`, `ENLOTERIA_API_TOKEN` como secretos; el URL del proveedor y el país se configuran en el workflow. Cron usa UTC cada 10 minutos y GitHub puede retrasar o desactivar ejecuciones. El workflow debe existir en la rama principal, disponer de cuota y permisos y probarse antes de activarlo. También deben validarse las variables de Vercel, en particular `DATABASE_URL`, `FLASK_URL`, `ENLOTERIA_READ_ENABLED`, `RESULTS_COUNTRY` y `RESULTS_START_YEAR`, sin imprimir valores. Migraciones 002 y 003 solo se probaron en QA; no ejecutarlas en producción sin aprobación. La vista pública y el origen de datos deben corresponder al entorno correcto.

Consultas de solo lectura desde PowerShell, con el entorno preparado y variables configuradas:

```powershell
.\.venv\Scripts\python.exe backend/scripts/sync_enloteria.py --dry-run --days 7
.\.venv\Scripts\python.exe backend/scripts/backfill_enloteria.py --from-date 2026-11-19 --to-date 2026-12-18
Invoke-RestMethod http://127.0.0.1:3001/health
Invoke-RestMethod http://127.0.0.1:3001/ready
```

El segundo comando se probó con las variables del archivo local existente cargadas en el proceso; las fechas deben ajustarse a los últimos 30 días. La ejecución con `--apply` escribe en la base identificada por `DATABASE_URL`: requiere autorización y verificación previa del destino. Los comandos de escritura en producción no se ejecutaron ni certificaron.

## Decisión

**NO-GO para producción.** Faltan identificación inequívoca de la base de Vercel, migración y carga autorizadas, activación y observación del worker, resolución del mapeo Loto, recuperación histórica y vulnerabilidades. La rama de trabajo no modifica main y no existe despliegue nuevo.
