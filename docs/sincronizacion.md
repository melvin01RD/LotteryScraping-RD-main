# MiLotería · Actualización automática

El histórico comienza en enero de 2026. El límite superior sigue el día de Santo Domingo. RESULTS_YEAR deja de utilizarse. RESULTS_START_YEAR fija el primer año visible y protegido del archivado, por defecto 2026. Revisar la política de retención y el espacio antes de activar el archivado. La vista conserva el detalle desde ese año y da prioridad a los datos del proveedor sin modificar los resultados anteriores.

## Activación única en QA

1. Trabajar desde la raíz con las dependencias de backend/requirements.txt instaladas. Configurar backend/.env con DATABASE_URL de QA, ENLOTERIA_API_TOKEN y ENLOTERIA_API_URL=https://enloteria.com/api/v1. Mantener ENLOTERIA_READ_ENABLED=false inicialmente. No subir secretos.
2. En una rama aislada de Neon con el esquema original lottery_results, ejecutar backend/migrations/002_enloteria.sql si todavía no existe y después backend/migrations/003_public_results.sql. Validar tipos de columnas y permisos. El ensayo local usó PostgreSQL 16 con un esquema de prueba mínimo.
3. Ejecutar en PowerShell desde la raíz.

~~~powershell
python backend/scripts/sync_enloteria.py --dry-run --days 7
python backend/scripts/sync_enloteria.py --apply --days 7
~~~

4. Comparar los datos de public_draw_results con el proveedor. Revisar conteos unmapped y excluded_country. No asume equivalencias de Loto combinado. El primer ciclo cubre siete días de eventos por defecto. No reconstruye resultados históricos faltantes de todo 2026.
5. Activar ENLOTERIA_READ_ENABLED=true en Flask y reiniciar el servicio. Consultar /api/results/config y /api/results/today. Verificar date, last_updated y refresh_status. La marca indica el inicio del último ciclo confirmado, no garantiza que todos los sorteos hayan publicado.
6. Configurar **un único servicio persistente** con reinicio automático, las mismas variables de entorno y el comando siguiente desde la raíz.

~~~powershell
python backend/scripts/sync_enloteria.py --apply --watch
~~~

Como alternativa, programar únicamente --apply cada cinco minutos en un cron administrado. El modo --watch espera cinco minutos tras cada intento y requiere un proceso activo. No depende del navegador. Verificar el intervalo frente a la cuota de la API. El proceso local se detiene al apagar el equipo. Para producción repetir la configuración validada con credenciales y base propias.

## Verificación

Comprobar dos ciclos y una reanudación. Validar los cambios de día, el historial y la presentación de resultados retirados. El trabajador reconsulta 15 minutos antes de la última marca. Una página fallida o un error de escritura impiden avanzar la marca. Si pasan 45 minutos sin éxito el estado cambia a stale. Supervisar los errores y la edad de last_updated. Un evento inválido no bloquea el lote: queda en enloteria_events con mapping_status='rejected', se reintenta en cada ciclo y el proceso termina con código 2 cuando hay rechazos nuevos (ver README). Tras una interrupción prolongada revisar la retención del proveedor y el límite de 100 páginas.

~~~powershell
node --test frontend/tests/rollover.mjs
python -m pytest -q backend/tests/test_result_scope.py backend/tests/test_sync_postgres.py
~~~

La prueba PostgreSQL requiere LOTTERY_TEST_DSN de una instancia de pruebas en 127.0.0.1 con permiso para crear un esquema temporal. Sin esa variable se omite.

## Reversión

Detener el trabajador y cambiar ENLOTERIA_READ_ENABLED=false. Reiniciar Flask. La lectura vuelve a lottery_results. Conservar las tablas y la marca de progreso para poder reanudar. Si se necesita revertir el esquema, retirar primero la vista public_draw_results y evaluar el respaldo de los eventos antes de cualquier eliminación.

## Verificación de esta versión

Base de integración 91ee3aa. Este parche sustituye al anterior sobre una rama sin parches de sincronización. No aplicar las dos versiones juntas. No incluye cambios a los planes ni al conjunto estadístico independiente de Mi Loto AI.

En QA se comprobó el contrato de lectura de Flask y la actualización por un proceso independiente. La prueba anterior que esperaba scraping durante la consulta pública se sustituyó porque contradice la lectura exclusiva de base de datos. Las pruebas del trabajador cubren la actualización incremental y la recuperación sin depender de visitas a la página.

Para ejecutar las pruebas adicionales de calendario, instalar Playwright para Python en el entorno de pruebas y su Chromium, o definir QA_CHROMIUM con la ruta del ejecutable. Ejecutar desde la raíz.

~~~powershell
python -m pytest -q backend/tests/test_calendar_browser.py backend/tests/test_result_scope.py backend/tests/test_sync_postgres.py backend/tests/test_sprint_security_integrity.py backend/tests/test_enloteria_api_readonly.py backend/tests/test_enloteria_mapping.py backend/tests/test_enloteria_services.py backend/tests/test_connection_config.py
node --test frontend/tests/rollover.mjs
~~~

Comprobar que no se hayan omitido las pruebas de PostgreSQL o Chromium. El navegador usa respuestas simuladas, con hora local de Tokio para verificar el calendario dominicano. PostgreSQL usa datos sintéticos e incluye pruebas con Flask, dos trabajadores simultáneos, reinicio tras fallo, escrituras revertidas, protección del histórico hasta 2030 y reversión de la vista con 003_public_results_rollback.sql. El modo de simulación no valida permisos de escritura. La aplicación necesita credenciales operativas, una base propia validada y un trabajador persistente para actualizar resultados reales.
