# Certificación QA — Sprint 02

## Sprint 02.4 — evidencia adicional (2026-12-19)

La rama de trabajo parte de `origin/main` `03d3c8046eea6c90fa2016b3c4c922c5c7c80ad2`, que contiene el PR 4. En QA se verificaron identidad y certificado antes de sincronizar. El proveedor real entregó diez eventos publicados aún no almacenados: eventos y resultados pasaron de 295 a 305, y la vista de 439 a 449. Una página Chromium abierta antes de sincronizar actualizó automáticamente cinco resultados de la fecha actual sin recargar, conservó los anteriores y presentó los mismos números que la API. No se usaron respuestas simuladas para esta comprobación. La segunda ejecución mantuvo 305/305/449; duplicados: cero; los 144 registros originales conservaron su huella. Las marcas de sincronización pueden cambiar aun sin eventos nuevos. Queda pendiente verificar que el proveedor haya publicado un resultado después del inicio de la ejecución, por lo que AC-INC-09, AC-INC-10, AC-DB-20 y AC-S024-06 permanecen pendientes bajo el requisito temporal estricto, aunque el flujo de datos reales en QA sí se observó.

Dos regresiones consecutivas: en cada una, 123 Pytest (incluidas integraciones con PostgreSQL aislado), 15 Jest, 10 Node Test Runner y 32 Playwright Chromium; total 180 aprobadas por ejecución, sin omisiones en esas suites. La repetición adicional de contacto/publicidad pasó 30/30. Aparecen cuatro advertencias de compatibilidad futura de fixtures con pytest 10. La cobertura medida de aplicación, scripts y servicios fue 604/958 sentencias, 63%; no equivale a cobertura de ramas ni del frontend.

Firefox y WebKit: 64/64 aprobadas en cada repetición final. La primera ejecución tuvo 62 aprobadas y dos fallos WebKit: el selector de fecha emite `change` al perder foco; la prueba había omitido ese paso. Se comprobó la secuencia real `input`, `change`, `blur` y se añadió la pérdida de foco sin eliminar aserciones. También hubo un timeout intermitente de publicidad en una regresión posterior, sin acción concreta ni causa concluyente en el reporte. Se hizo explícita la espera DOM y se reforzó el cierre de la página, servidor y sus propias conexiones, sin reducir verificaciones. Después, las 30 repeticiones específicas y dos regresiones completas aprobaron; no se asegura que el fallo intermitente haya desaparecido definitivamente.

AC-S024-08: posteriormente al ajuste se ejecutaron dos pasadas integrales consecutivas, cada una con 123 Pytest, 15 Jest, 10 Node y 96 Playwright (32 en cada uno de Chromium, Firefox y WebKit): 244/244 aprobadas por pasada, sin omisiones. Los logs temporales no forman parte del repositorio.

En npm, la auditoría de producción previa informó 12 vulnerabilidades (una crítica, cinco altas, seis moderadas); con los lockfiles revisados: cuatro moderadas, ninguna alta o crítica. Auditoría completa frontend: 22 moderadas incluidas dependencias de desarrollo. Auditoría raíz completa: cero. En Python, pip-audit evaluó 28 paquetes instalados sin vulnerabilidades conocidas; `requirements.txt` no fija versiones, por lo que la auditoría no garantiza futuras instalaciones. No se usó `--force`.

Mediciones locales QA, cinco peticiones secuenciales por ruta mientras otras pruebas estaban activas, sin errores: medianas Flask health 26 ms, ready 575 ms, today 1197 ms; Express health 16 ms, ready 590 ms, today 1287 ms y raíz 26 ms. Son mediciones pequeñas, no una prueba de carga ni una garantía de producción.

## Sprint 02.3 — sincronización incremental

La identidad de la rama Neon QA se revalidó mediante los identificadores de la sesión SQL, comparados con los facilitados por el propietario. El endpoint no coincide con los endpoints de producción configurados localmente; se verificó el certificado. La línea base fue 144 históricos, 295 eventos, 295 resultados, 439 filas en la vista y ningún estado incremental.

La primera sincronización real consultó cinco páginas, clasificó 1.682 eventos sin mapear y 333 internacionales y reconoció 70 eventos ya almacenados. Guardó el cursor final devuelto por el proveedor y la marca `2026-12-18 20:26:44.124980+00:00`; los conteos continuaron 295/295/439. La segunda partió de ese cursor, consultó una página sin eventos nuevos y actualizó la marca a `2026-12-18 20:29:17.402039+00:00`, sin cambios en los conteos. La huella de los 144 históricos siguió siendo `d41452b9efe9268b46e7d14fdef7463f`; duplicados en la vista: cero. No se observó un nuevo resultado real en estas ejecuciones.

El navegador Chromium real permaneció abierto durante la primera sincronización; realizó una consulta automática después de esta, conservó los cinco resultados y las 11 tarjetas, y mostró la marca real sin recargar la página. No se registraron errores de página ni solicitudes fallidas del endpoint de hoy. La incorporación automática de un resultado nuevo real no se pudo observar y permanece pendiente. En un escenario separado con PostgreSQL Docker, un evento controlado se sincronizó y apareció automáticamente en el navegador sin perder el resultado anterior. Las pruebas controladas también comprueban errores, concurrencia, rollback, duplicación, correcciones, retiros, eventos desordenados y conservación del cursor ante paginación incompleta.

El proveedor recomienda persistir `next_cursor` y reanudar mediante `since`; la primera consulta usa `since_time`. El sincronizador guarda ahora el cursor final en la misma transacción de los eventos y compara tanto cursor como marca de tiempo al adquirir el bloqueo. Para estados heredados sin cursor usa el solapamiento previo de 15 minutos. Un cursor final ausente en una respuesta real con eventos hace fallar la descarga antes de escribir. La ventana de inicialización de siete días se eligió porque se solapa con la carga histórica ya verificada, no como cursor inventado.

En otra lectura móvil de 29 días se clasificaron 8.645 eventos: 290 mapeados, 1.380 internacionales y 6.975 nacionales sin mapeo en 245 grupos por identidad, operador, país y longitud de números. Entre los no mapeados, Loteka aportó 6.032 eventos y Loto Real 658. Leidsa aportó 82: Loto Pool ID 1003 (29 eventos, cinco números), Super Kino TV ID 1004 (29, veinte), Loto ID 1000 (ocho, seis), Más ID 1001 (ocho, uno) y Super Más ID 1002 (ocho, uno). Loto/Más/Super Más tienen fechas y horario coincidentes en los ejemplos observados, pero no existe evidencia suficiente para unirlos en el ID interno 19. Los números observados se conservaron como cadenas, p. ej. Loto `04,12,24,26,34,35`, Más `08` y Super Más `05` en el 21 de noviembre.

Regresión final: 123 pruebas Python aprobadas, incluidas 17 de integración real de solo lectura; Jest 15 y Node 10 aprobadas. Timeout, HTTP 429 y HTTP 500 se simularon con PostgreSQL Docker y conservaron el cursor y los resultados existentes. La primera ejecución Playwright de regresión tuvo 28 aprobadas y un timeout de publicidad durante ejecución concurrente; la repetición aislada aprobó las 29. Después se añadieron casos de recuperación, carrera entre fechas y aparición automática de un resultado controlado, y se aprobó la suite ampliada de 32 pruebas. La nueva prueba de extremo a extremo en Docker tuvo inicialmente un error de importación de fixture que se corrigió antes de las ejecuciones aprobadas. Las cuatro advertencias Pytest corresponden a fixtures de clase obsoletos; no ocultaron fallos. La línea 8 del `.env` mantiene una clave con espacios y caracteres inválidos; el archivo no se modificó.

| Criterio | Estado | Evidencia o límite |
|---|---|---|
| AC-INC-01 | Aprobado | Identidad de proyecto y rama cotejada antes de cada conexión QA. |
| AC-INC-02 | Aprobado | Primera página por fecha dentro de la carga histórica y cursor real persistido. |
| AC-INC-03 | Aprobado | Primera sincronización real completada. |
| AC-INC-04 | Aprobado | Segunda ejecución desde cursor sin duplicados. |
| AC-INC-05 | Aprobado | 144 filas y huella originales conservadas. |
| AC-INC-06 | Aprobado | Cero grupos duplicados en la vista. |
| AC-INC-07 | Aprobado en Docker | Paginación incompleta no avanza cursor ni resultados. |
| AC-INC-08 | Aprobado en Docker | Corrección, retiro y orden probados con fixtures. |
| AC-INC-09 | Pendiente | No hubo un resultado nacional nuevo real durante la prueba. |
| AC-INC-10 | Parcial | Ciclo real y nuevo resultado controlado en Docker; falta observar un resultado nuevo real. |
| AC-INC-11 | Aprobado | La marca almacenada apareció en el navegador. |
| AC-INC-12 | Parcial | Timeout inicial de Playwright; repetición aprobada. |
| AC-INC-13 | Aprobado | 245 grupos clasificados y resumidos por operador y cantidad de números. |
| AC-INC-14 | Parcial | Modalidades identificadas; relación del ID 19 sin confirmar. |
| AC-INC-15 | Aprobado para esta ejecución | Escrituras limitadas a la rama QA; producción no modificada. |

Estado actualizado de los criterios de Neon QA:

| Criterio | Estado | Evidencia principal |
|---|---|---|
| AC-DB-01 | Aprobado | Rama y proyecto comparados con la consola. |
| AC-DB-02 | Aprobado en esta ejecución | Endpoints distintos y verificación de identidad por conexión. |
| AC-DB-03 | Aprobado | TLS con `verify-full` y CA. |
| AC-DB-04 | Aprobado | Tablas, índice, restricciones y vista existentes. |
| AC-DB-05 | Aprobado | API real autenticada. |
| AC-DB-06 | Aprobado | Simulación real de lectura. |
| AC-DB-07 | Aprobado | 295 resultados reales persistidos en QA. |
| AC-DB-08 | Aprobado | 144 históricos y huella intactos. |
| AC-DB-09 | Aprobado | Segunda carga histórica con 295 duplicados. |
| AC-DB-10 | Aprobado | Ningún grupo duplicado en la vista. |
| AC-DB-11 | Aprobado | Normalización nacional y exclusión internacional. |
| AC-DB-12 | Aprobado | 295 resultados coinciden con sus eventos originales. |
| AC-DB-13 | Aprobado | Flask comparado con QA. |
| AC-DB-14 | Aprobado | Express comparado con Flask y QA. |
| AC-DB-15 | Aprobado | Resultados reales en Chromium, Firefox y WebKit. |
| AC-DB-16 | Aprobado en QA | Fechas válidas, vacías, fuera de alcance, medianoche, bisiesto, recuperación y carrera entre fechas. |
| AC-DB-17 | Aprobado | Dos ciclos reales, cursor guardado y reanudado. |
| AC-DB-18 | Parcial | 123 Python, 15 Jest, 10 Node, 32 Playwright aprobadas; un timeout inicial documentado. |
| AC-DB-19 | Aprobado en esta ejecución | Sin exposición de secretos en evidencias. |
| AC-DB-20 | Parcial | No se observó la incorporación automática de un evento nuevo real. |

Para repetir exclusivamente en la rama QA identificada, desde la raíz de la rama de estabilización:

```powershell
.\.venv\Scripts\python.exe backend/scripts/sync_neon_qa.py --env-file '..\LotteryScraping-RD-main\.env' --provider-env-file '..\LotteryScraping-RD-main\backend\.env' --apply --days 7
```

Este comando escribe en las tablas de integración QA; verifica explícitamente hostname, separación de producción, rama, proyecto, certificado y huella histórica. No es un comando de despliegue o de sincronización de producción. Las variables y credenciales no se imprimen. Las condiciones para producción incluyen un resultado nuevo real observado de extremo a extremo, confirmación de Loto, ejecución del worker desplegado y vulnerabilidades npm pendientes.

## Sprint 02.2 — estado de Neon QA

`DATABASE_URL_QA` se encontró en el `.env` raíz del worktree main. El usuario confirmó desde Neon los identificadores de rama y proyecto, y ambos coincidieron exactamente con los parámetros de la sesión SQL. El hostname pooled es distinto del de producción local después de normalizar el pooler. Con certificado verificado mediante CA de `certifi`, PostgreSQL 17.12 respondió en `neondb.public`. El 18 de diciembre se autorizó y ejecutó la importación exclusivamente en esta rama de QA.

La línea base real dio 144 históricos, 18 identificadores, fechas 2025-03-11 a 2026-03-14, huella MD5 `d41452b9efe9268b46e7d14fdef7463f`, cero eventos, resultados y estados EnLoteria, 144 registros en la vista y cero diferencias multiconjunto entre la vista y el histórico. Las tablas, vista e índice requeridos y las restricciones principales están presentes; no hay disparadores de usuario ni reglas sobre las tablas de integración. No se ejecutaron migraciones. La carga real consultó 8.823 eventos en 18 páginas y seleccionó 295 publicados en diez identificadores (2026-11-19 a 2026-12-18).

Una primera transacción guardó 295 eventos y 295 resultados; la segunda, con exactamente el mismo lote, reconoció 295 duplicados y no creó filas. La vista pasó de 144 a 439 filas, con cero grupos duplicados; no hay huérfanos ni fechas futuras. El histórico conserva su huella. Las 295 filas coinciden con los payloads y la normalización del proveedor en ID, fecha y números. La carga no cambió `enloteria_sync_state`; la sincronización incremental no está certificada.

Con `ENLOTERIA_READ_ENABLED=true`, Flask y Express devolvieron health y ready 200, cinco resultados de hoy y diez de ayer. La base, Flask y Express coincidieron en identificadores, nombres y números para ambas fechas. Chromium en escritorio y móvil contrastó las 11 tarjetas con los cinco y diez resultados, navegó al histórico y probó refresco; el tema claro/oscuro se comprobó en escritorio. Firefox y WebKit también comprobaron 11 tarjetas y los cinco resultados de hoy. Las pruebas reales no interceptaron respuestas y no registraron errores de página. El primer intento local devolvió 503 por codificar incorrectamente espacios en la ruta de CA; se corrigió solo la configuración temporal.

Regresión posterior: Python 95 aprobadas con PostgreSQL Docker aislado; Jest 15, Node 10 y Playwright con datos controlados 29 aprobadas. Se mantiene la exclusión explícita de `test_integration.py`. El modo real de Playwright se verificó por separado del modo controlado. No se comprobó toda la matriz E2E ni se confirmó el mapeo de Loto. La línea 8 del `.env` tiene una clave de asignación con espacios y caracteres inválidos; no se imprimió ni modificó.

En el cierre del Sprint 02.2, AC-DB-01 a 16 se validaron dentro de los límites de esas pruebas, salvo la cobertura parcial de calendario. Entonces AC-DB-17 seguía pendiente porque el cursor incremental no se había probado, y AC-DB-18 y AC-DB-20 eran parciales. El estado actualizado figura en la sección del Sprint 02.3. No se certifica producción ni una importación futura: el preflight ejecutado fue específico de esta carga.

## Ejecución y alcance

Las dos regresiones ejecutadas después de los cambios: Python 84/84, Jest 15/15, Node 10/10 y Playwright 29/29, cada una dos veces. PostgreSQL de prueba se ejecutó sobre un contenedor local aislado. Playwright usó Chrome/Chromium y datos controlados; los datos controlados no son evidencia de producción. La ejecución explícitamente excluyó `backend/tests/test_integration.py`, que depende de servicios reales; no se cuenta como aprobada. Firefox y WebKit no se ejecutaron. El smoke real de producción fue solo de lectura.

Se intentó `node --test` desde la raíz, que descubrió por error tres archivos Jest incompatibles con el runner nativo y falló. La ejecución correcta de los archivos nativos `node --test tests/contact.mjs tests/rollover.mjs` pasó 10/10 dos veces. No se ocultó este intento. No se midió cobertura de código ni Core Web Vitals.

Los resultados de QA no certifican que Vercel o Neon de producción usen la misma configuración. Las pruebas de navegador de contacto simulan el servicio; no se enviaron correos reales. No se han certificado los 60 casos documentados individualmente con todos los campos solicitados ni la cobertura mínima por módulo; las ejecuciones sí comprenden más de 60 pruebas automatizadas y sus fuentes constituyen la evidencia ejecutable.

| ID | Estado | Evidencia y límite |
|---|---|---|
| AC-01 | Aprobado en lectura real | EnLoteria autenticado y páginas reales recuperadas. |
| AC-02 | Aprobado en QA | Exclusión por país en normalización y consulta aislada. |
| AC-03 | Bloqueado | 10 identificadores mapeados; Loto pendiente. |
| AC-04 | Aprobado en QA | 294 eventos reales persistidos en PostgreSQL aislado. |
| AC-05 | Aprobado en QA | Segunda carga: 294 duplicados, 294 filas. |
| AC-06 | Aprobado en QA | Pruebas PostgreSQL de transacción y rollback. |
| AC-07 | Aprobado en QA | Pruebas PostgreSQL de concurrencia; worker remoto aún no verificado. |
| AC-08 | No certificado | Workflow preparado, desactivado y no desplegado. |
| AC-09 | Parcial | QA expuso datos reales de proveedor; producción continúa vacía. |
| AC-10 | Bloqueado | Retención del proveedor de 30 días; ausencia de fuente anual completa. |
| AC-11 | No certificado | No hay evidencia suficiente de horarios para distinguir todos los estados. |
| AC-12 | Aprobado en QA | Playwright prueba conservación ante fallo temporal con respuestas controladas. |
| AC-13 | Aprobado en QA | Pruebas de corrección y orden persistente; empates requieren confirmación semántica. |
| AC-14 | Parcial | El esquema de QA permite fecha real; producción devuelve unknown. |
| AC-15 | Parcial | Rutas de salud, configuración, hoy e histórico verificadas; no todas las rutas solicitadas tienen smoke real. |
| AC-16 | Bloqueado | Modalidades Loto y Super Más sin relación confirmada. |
| AC-17 | Aprobado en QA | Pruebas de calendario y medianoche, incluido año bisiesto. |
| AC-18 | Aprobado en QA | Casos de medianoche dominicana y cambio de año. |
| AC-19 | Parcial | Pruebas unitarias y de navegador con datos controlados; no se certificaron todas las estadísticas con datos productivos. |
| AC-20 | Parcial | Chromium en seis tamaños; Firefox y WebKit pendientes. |
| AC-21 | Parcial | Contacto y publicidad cubiertos con dobles; correo real no autorizado. |
| AC-22 | Parcial | Sin secretos en resultados mostrados; auditoría integral pendiente y vulnerabilidades npm. |
| AC-23 | Parcial | Suites ejecutadas aprobadas dos veces; integración real excluida, un comando exploratorio falló por runner incorrecto. |
| AC-24 | Aprobado en QA | Casos 2026/2027 y 2028 bisiesto; configuración anual de producción pendiente. |
| AC-25 | Parcial | Flujo real proveedor → PostgreSQL QA → Flask → Express; no se ha ejecutado el flujo en producción. |

## Reproducción

Para ejecutar toda la suite Python usada aquí se necesitan un PostgreSQL QA desechable, `LOTTERY_TEST_DSN`, el módulo Playwright Python y Chrome; usar siempre un destino aislado. Ejecutar `pytest -p no:cacheprovider --ignore=backend/tests/test_integration.py backend/tests -v`. Desde `frontend`, `npm test -- --runInBand`, `node --test tests/contact.mjs tests/rollover.mjs` y `npx playwright test --config=playwright.stabilization.config.js`, con un servidor de pruebas y `PLAYWRIGHT_BASE_URL` configurado. Los tests de Playwright interceptan servicios según sus fixtures.

### Clasificaci?n detallada de eventos nacionales sin mapeo

Lectura real de 29 d?as; modalidad identificada por nombre y slug del proveedor. La exclusi?n responde a ausencia de mapeo autorizado; no significa que el sorteo no exista.

| ID externo | Nombre / modalidad | Slug | Operador | Pa?s | Estructura | Eventos | Motivo |
|---|---|---|---|---|---|---:|---|
| 1025 | El Quinielón Día | el-quinielon-dia | La Primera | DO | lista de 1 cadenas | 29 | Sin mapeo confirmado |
| 1026 | El Quinielón Noche | el-quinielon-noche | La Primera | DO | lista de 1 cadenas | 29 | Sin mapeo confirmado |
| 1013 | Loto 5 | loto-5 | La Primera | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1014 | Loto 5 Más | loto-5-mas | La Primera | DO | lista de 1 cadenas | 29 | Sin mapeo confirmado |
| 1000 | Loto | loto | Leidsa | DO | lista de 6 cadenas | 8 | Sin mapeo confirmado |
| 1003 | Loto Pool | loto-pool | Leidsa | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1001 | Más | mas | Leidsa | DO | lista de 1 cadenas | 8 | Sin mapeo confirmado |
| 1004 | Super Kino TV | super-kino-tv | Leidsa | DO | lista de 20 cadenas | 29 | Sin mapeo confirmado |
| 1002 | Súper Más | super-mas | Leidsa | DO | lista de 1 cadenas | 8 | Sin mapeo confirmado |
| 1015 | El Quemaito Mayor | el-quemaito-mayor | Lotedom | DO | lista de 1 cadenas | 29 | Sin mapeo confirmado |
| 1579 | El Quemaito Mayor Noche | el-quemaito-mayor-noche | Lotedom | DO | lista de 1 cadenas | 29 | Sin mapeo confirmado |
| 114 | LoteDom Noche | lotedom-noche | Lotedom | DO | lista de 3 cadenas | 29 | Sin mapeo confirmado |
| 1104 | Chance Express 10:05AM | chance-express-1005am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1105 | Chance Express 10:10AM | chance-express-1010am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1106 | Chance Express 10:15AM | chance-express-1015am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1107 | Chance Express 10:20AM | chance-express-1020am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1108 | Chance Express 10:25AM | chance-express-1025am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1109 | Chance Express 10:30AM | chance-express-1030am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1110 | Chance Express 10:35AM | chance-express-1035am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1111 | Chance Express 10:40AM | chance-express-1040am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1112 | Chance Express 10:45AM | chance-express-1045am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1113 | Chance Express 10:50AM | chance-express-1050am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1114 | Chance Express 10:55AM | chance-express-1055am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1140 | Chance Express 1:05PM | chance-express-105pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1116 | Chance Express 11:05AM | chance-express-1105am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1141 | Chance Express 1:10PM | chance-express-110pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1117 | Chance Express 11:10AM | chance-express-1110am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1118 | Chance Express 11:15AM | chance-express-1115am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1119 | Chance Express 11:20AM | chance-express-1120am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1120 | Chance Express 11:25AM | chance-express-1125am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1121 | Chance Express 11:30AM | chance-express-1130am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1122 | Chance Express 11:35AM | chance-express-1135am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1123 | Chance Express 11:40AM | chance-express-1140am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1124 | Chance Express 11:45AM | chance-express-1145am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1125 | Chance Express 11:50AM | chance-express-1150am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1126 | Chance Express 11:55AM | chance-express-1155am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1142 | Chance Express 1:15PM | chance-express-115pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1128 | Chance Express 12:05PM | chance-express-1205pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1143 | Chance Express 1:20PM | chance-express-120pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1129 | Chance Express 12:10PM | chance-express-1210pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1130 | Chance Express 12:15PM | chance-express-1215pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1131 | Chance Express 12:20PM | chance-express-1220pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1132 | Chance Express 12:25PM | chance-express-1225pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1133 | Chance Express 12:30PM | chance-express-1230pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1134 | Chance Express 12:35PM | chance-express-1235pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1135 | Chance Express 12:40PM | chance-express-1240pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1136 | Chance Express 12:45PM | chance-express-1245pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1137 | Chance Express 12:50PM | chance-express-1250pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1138 | Chance Express 12:55PM | chance-express-1255pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1144 | Chance Express 1:25PM | chance-express-125pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1145 | Chance Express 1:30PM | chance-express-130pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1146 | Chance Express 1:35PM | chance-express-135pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1147 | Chance Express 1:40PM | chance-express-140pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1148 | Chance Express 1:45PM | chance-express-145pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1149 | Chance Express 1:50PM | chance-express-150pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1150 | Chance Express 1:55PM | chance-express-155pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1152 | Chance Express 2:05PM | chance-express-205pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1153 | Chance Express 2:10PM | chance-express-210pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1154 | Chance Express 2:15PM | chance-express-215pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1155 | Chance Express 2:20PM | chance-express-220pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1156 | Chance Express 2:25PM | chance-express-225pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1157 | Chance Express 2:30PM | chance-express-230pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1158 | Chance Express 2:35PM | chance-express-235pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1159 | Chance Express 2:40PM | chance-express-240pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1160 | Chance Express 2:45PM | chance-express-245pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1161 | Chance Express 2:50PM | chance-express-250pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1162 | Chance Express 2:55PM | chance-express-255pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1164 | Chance Express 3:05PM | chance-express-305pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1165 | Chance Express 3:10PM | chance-express-310pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1166 | Chance Express 3:15PM | chance-express-315pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1167 | Chance Express 3:20PM | chance-express-320pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1168 | Chance Express 3:25PM | chance-express-325pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1169 | Chance Express 3:30PM | chance-express-330pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1170 | Chance Express 3:35PM | chance-express-335pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1171 | Chance Express 3:40PM | chance-express-340pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1172 | Chance Express 3:45PM | chance-express-345pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1173 | Chance Express 3:50PM | chance-express-350pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1174 | Chance Express 3:55PM | chance-express-355pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1176 | Chance Express 4:05PM | chance-express-405pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1177 | Chance Express 4:10PM | chance-express-410pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1178 | Chance Express 4:15PM | chance-express-415pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1179 | Chance Express 4:20PM | chance-express-420pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1180 | Chance Express 4:25PM | chance-express-425pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1181 | Chance Express 4:30PM | chance-express-430pm | Loteka | DO | lista de 5 cadenas | 30 | Sin mapeo confirmado |
| 1182 | Chance Express 4:35PM | chance-express-435pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1183 | Chance Express 4:40PM | chance-express-440pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1184 | Chance Express 4:45PM | chance-express-445pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1185 | Chance Express 4:50PM | chance-express-450pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1186 | Chance Express 4:55PM | chance-express-455pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1044 | Chance Express 5:05AM | chance-express-505am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1188 | Chance Express 5:05PM | chance-express-505pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1045 | Chance Express 5:10AM | chance-express-510am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1189 | Chance Express 5:10PM | chance-express-510pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1046 | Chance Express 5:15AM | chance-express-515am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1190 | Chance Express 5:15PM | chance-express-515pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1047 | Chance Express 5:20AM | chance-express-520am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1191 | Chance Express 5:20PM | chance-express-520pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1048 | Chance Express 5:25AM | chance-express-525am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1192 | Chance Express 5:25PM | chance-express-525pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1049 | Chance Express 5:30AM | chance-express-530am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1193 | Chance Express 5:30PM | chance-express-530pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1050 | Chance Express 5:35AM | chance-express-535am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1194 | Chance Express 5:35PM | chance-express-535pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1051 | Chance Express 5:40AM | chance-express-540am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1195 | Chance Express 5:40PM | chance-express-540pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1052 | Chance Express 5:45AM | chance-express-545am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1196 | Chance Express 5:45PM | chance-express-545pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1053 | Chance Express 5:50AM | chance-express-550am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1197 | Chance Express 5:50PM | chance-express-550pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1054 | Chance Express 5:55AM | chance-express-555am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1198 | Chance Express 5:55PM | chance-express-555pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1056 | Chance Express 6:05AM | chance-express-605am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1200 | Chance Express 6:05PM | chance-express-605pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1057 | Chance Express 6:10AM | chance-express-610am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1201 | Chance Express 6:10PM | chance-express-610pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1058 | Chance Express 6:15AM | chance-express-615am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1202 | Chance Express 6:15PM | chance-express-615pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1059 | Chance Express 6:20AM | chance-express-620am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1203 | Chance Express 6:20PM | chance-express-620pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1060 | Chance Express 6:25AM | chance-express-625am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1204 | Chance Express 6:25PM | chance-express-625pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1061 | Chance Express 6:30AM | chance-express-630am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1205 | Chance Express 6:30PM | chance-express-630pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1062 | Chance Express 6:35AM | chance-express-635am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1206 | Chance Express 6:35PM | chance-express-635pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1063 | Chance Express 6:40AM | chance-express-640am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1207 | Chance Express 6:40PM | chance-express-640pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1064 | Chance Express 6:45AM | chance-express-645am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1208 | Chance Express 6:45PM | chance-express-645pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1065 | Chance Express 6:50AM | chance-express-650am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1209 | Chance Express 6:50PM | chance-express-650pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1066 | Chance Express 6:55AM | chance-express-655am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1210 | Chance Express 6:55PM | chance-express-655pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1068 | Chance Express 7:05AM | chance-express-705am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1212 | Chance Express 7:05PM | chance-express-705pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1069 | Chance Express 7:10AM | chance-express-710am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1213 | Chance Express 7:10PM | chance-express-710pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1070 | Chance Express 7:15AM | chance-express-715am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1214 | Chance Express 7:15PM | chance-express-715pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1071 | Chance Express 7:20AM | chance-express-720am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1215 | Chance Express 7:20PM | chance-express-720pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1072 | Chance Express 7:25AM | chance-express-725am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1216 | Chance Express 7:25PM | chance-express-725pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1073 | Chance Express 7:30AM | chance-express-730am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1217 | Chance Express 7:30PM | chance-express-730pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1074 | Chance Express 7:35AM | chance-express-735am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1218 | Chance Express 7:35PM | chance-express-735pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1075 | Chance Express 7:40AM | chance-express-740am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1219 | Chance Express 7:40PM | chance-express-740pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1076 | Chance Express 7:45AM | chance-express-745am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1220 | Chance Express 7:45PM | chance-express-745pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1077 | Chance Express 7:50AM | chance-express-750am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1221 | Chance Express 7:50PM | chance-express-750pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1078 | Chance Express 7:55AM | chance-express-755am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1222 | Chance Express 7:55PM | chance-express-755pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1080 | Chance Express 8:05AM | chance-express-805am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1224 | Chance Express 8:05PM | chance-express-805pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1081 | Chance Express 8:10AM | chance-express-810am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1225 | Chance Express 8:10PM | chance-express-810pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1082 | Chance Express 8:15AM | chance-express-815am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1226 | Chance Express 8:15PM | chance-express-815pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1083 | Chance Express 8:20AM | chance-express-820am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1227 | Chance Express 8:20PM | chance-express-820pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1084 | Chance Express 8:25AM | chance-express-825am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1228 | Chance Express 8:25PM | chance-express-825pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1085 | Chance Express 8:30AM | chance-express-830am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1229 | Chance Express 8:30PM | chance-express-830pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1086 | Chance Express 8:35AM | chance-express-835am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1230 | Chance Express 8:35PM | chance-express-835pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1087 | Chance Express 8:40AM | chance-express-840am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1231 | Chance Express 8:40PM | chance-express-840pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1088 | Chance Express 8:45AM | chance-express-845am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1232 | Chance Express 8:45PM | chance-express-845pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1089 | Chance Express 8:50AM | chance-express-850am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1233 | Chance Express 8:50PM | chance-express-850pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1090 | Chance Express 8:55AM | chance-express-855am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1234 | Chance Express 8:55PM | chance-express-855pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1092 | Chance Express 9:05AM | chance-express-905am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1236 | Chance Express 9:05PM | chance-express-905pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1093 | Chance Express 9:10AM | chance-express-910am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1237 | Chance Express 9:10PM | chance-express-910pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1094 | Chance Express 9:15AM | chance-express-915am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1238 | Chance Express 9:15PM | chance-express-915pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1095 | Chance Express 9:20AM | chance-express-920am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1239 | Chance Express 9:20PM | chance-express-920pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1096 | Chance Express 9:25AM | chance-express-925am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1240 | Chance Express 9:25PM | chance-express-925pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1097 | Chance Express 9:30AM | chance-express-930am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1241 | Chance Express 9:30PM | chance-express-930pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1098 | Chance Express 9:35AM | chance-express-935am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1242 | Chance Express 9:35PM | chance-express-935pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1099 | Chance Express 9:40AM | chance-express-940am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1243 | Chance Express 9:40PM | chance-express-940pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1100 | Chance Express 9:45AM | chance-express-945am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1244 | Chance Express 9:45PM | chance-express-945pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1101 | Chance Express 9:50AM | chance-express-950am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1245 | Chance Express 9:50PM | chance-express-950pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1102 | Chance Express 9:55AM | chance-express-955am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1246 | Chance Express 9:55PM | chance-express-955pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1031 | Chance Express Extraordinario 10AM | chance-express-extraordinario-10am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1043 | Chance Express Extraordinario 10PM | chance-express-extraordinario-10pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1032 | Chance Express Extraordinario 11AM | chance-express-extraordinario-11am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1033 | Chance Express Extraordinario 12PM | chance-express-extraordinario-12pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1034 | Chance Express Extraordinario 1PM | chance-express-extraordinario-1pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1035 | Chance Express Extraordinario 2PM | chance-express-extraordinario-2pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1036 | Chance Express Extraordinario 3PM | chance-express-extraordinario-3pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1037 | Chance Express Extraordinario 4PM | chance-express-extraordinario-4pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1038 | Chance Express Extraordinario 5PM | chance-express-extraordinario-5pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1027 | Chance Express Extraordinario 6AM | chance-express-extraordinario-6am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1039 | Chance Express Extraordinario 6PM | chance-express-extraordinario-6pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1028 | Chance Express Extraordinario 7AM | chance-express-extraordinario-7am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1040 | Chance Express Extraordinario 7PM | chance-express-extraordinario-7pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1029 | Chance Express Extraordinario 8AM | chance-express-extraordinario-8am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1041 | Chance Express Extraordinario 8PM | chance-express-extraordinario-8pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1030 | Chance Express Extraordinario 9AM | chance-express-extraordinario-9am | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1042 | Chance Express Extraordinario 9PM | chance-express-extraordinario-9pm | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1006 | Extra Lotto | extra-lotto | Loteka | DO | lista de 1 cadenas | 9 | Sin mapeo confirmado |
| 113 | Loteka Tarde | loteka-tarde | Loteka | DO | lista de 3 cadenas | 29 | Sin mapeo confirmado |
| 1005 | Lotto Loteka | lotto-loteka | Loteka | DO | lista de 6 cadenas | 9 | Sin mapeo confirmado |
| 1008 | MegaChance | megachance | Loteka | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1007 | Power Lotto | power-lotto | Loteka | DO | lista de 1 cadenas | 9 | Sin mapeo confirmado |
| 1009 | Repartidera del MegaChance | repartidera-del-megachance | Loteka | DO | lista de 1 cadenas | 29 | Sin mapeo confirmado |
| 1576 | Chance Real | chance-real | Loto Real | DO | lista de 5 cadenas | 41 | Sin mapeo confirmado |
| 1012 | Loto Pool Real | loto-pool-real | Loto Real | DO | lista de 4 cadenas | 29 | Sin mapeo confirmado |
| 1578 | Loto Pool Real Noche | loto-pool-real-noche | Loto Real | DO | lista de 4 cadenas | 29 | Sin mapeo confirmado |
| 1011 | Loto Real | loto-real | Loto Real | DO | lista de 6 cadenas | 8 | Sin mapeo confirmado |
| 1565 | Rapidita Extra 1:00 PM | rapidita-extra-1-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1562 | Rapidita Extra 10:00 AM | rapidita-extra-10-00-am | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1574 | Rapidita Extra 10:00 PM | rapidita-extra-10-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1563 | Rapidita Extra 11:00 AM | rapidita-extra-11-00-am | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1575 | Rapidita Extra 11:00 PM | rapidita-extra-11-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1564 | Rapidita Extra 12:00 PM | rapidita-extra-12-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1566 | Rapidita Extra 2:00 PM | rapidita-extra-2-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1567 | Rapidita Extra 3:00 PM | rapidita-extra-3-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1568 | Rapidita Extra 4:00 PM | rapidita-extra-4-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1569 | Rapidita Extra 5:00 PM | rapidita-extra-5-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1558 | Rapidita Extra 6:00 AM | rapidita-extra-6-00-am | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1570 | Rapidita Extra 6:00 PM | rapidita-extra-6-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1559 | Rapidita Extra 7:00 AM | rapidita-extra-7-00-am | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1571 | Rapidita Extra 7:00 PM | rapidita-extra-7-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1560 | Rapidita Extra 8:00 AM | rapidita-extra-8-00-am | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1572 | Rapidita Extra 8:00 PM | rapidita-extra-8-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1561 | Rapidita Extra 9:00 AM | rapidita-extra-9-00-am | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1573 | Rapidita Extra 9:00 PM | rapidita-extra-9-00-pm | Loto Real | DO | lista de 5 cadenas | 29 | Sin mapeo confirmado |
| 1577 | Real Noche | real-noche | Loto Real | DO | lista de 3 cadenas | 29 | Sin mapeo confirmado |
