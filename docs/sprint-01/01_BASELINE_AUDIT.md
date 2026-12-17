# Sprint 01: auditoría y estado provisional

Fecha: 2026-12-17. Estado: **FAILED / NO-GO**. Este informe no certifica el
sprint ni autoriza producción. Quedan defectos críticos y pruebas sin ejecutar.

## Línea base

- `main`, commit `ea43c0be565e1b03c036e5d10b5e86b5bc18aa28`; árbol limpio
  según Git, con advertencias de acceso a `.pytest_cache` y configuración global.
- Node 24.21.0, npm 11.19.0. Python no está en PATH; Python 3.13.18 de
  LibreOffice no pudo crear un venv funcional. Se instalaron dependencias en
  `.python-deps` aislado e ignorado. PostgreSQL CLI no disponible.
- Backend: 14 aprobadas, 17 omitidas. Express: 9 aprobadas. Las omitidas
  dependen de Flask/BD reales y no demuestran integración.
- Dos regresiones posteriores consecutivas: backend 22 aprobadas y 17 omitidas;
  Express 9 aprobadas, sin fallos. `git diff --check` terminó sin errores,
  con advertencias de acceso y de finales de línea. No se midió cobertura.
- Los lockfiles existentes están ignorados por Git. La documentación de rutas
  menciona `routes.js`, que no existe. Express usa 3000 y Flask 5000 por defecto.
- La raíz devolvió HTTP 403 el 17-12-2026 mediante `curl -I -L`. El sandbox
  inicialmente no tenía acceso de red. No se ha certificado ningún sorteo.
  [robots.txt](https://loteriasdominicanas.com/robots.txt) no sustituye un
  acuerdo de acceso automatizado. Consultar autorización al proveedor.

## Cambios y límites

Se bloqueó el archivado cuando falta el secreto, se sustituyó el secreto del
ejemplo, se eliminó `taskkill` indiscriminado, se añadieron timeouts HTTP,
separación de fallos por sección, validación conservadora de fechas y resultados,
TTL bajo demanda en memoria, controles CORS y endpoints de salud. El TTL y el
lock son por proceso, no coordinan múltiples instancias ni sobreviven reinicios.
No hay todavía una política completa de resultados históricos, reintentos,
control de frecuencia ni reglas verificadas para Loto. No se ha demostrado
consistencia con PostgreSQL real ni actualizado resultados incompletos en BD.
La validación de Loto queda rechazada hasta verificar sus reglas.

La credencial previamente incluida en `backend/.env.example` está comprometida
por estar en el historial de Git. El propietario debe revocarla y rotarla en
Neon; reemplazar el archivo no borra el historial. No se ejecutó archivado ni
se realizaron escrituras sobre la base existente.

`npm audit --omit=dev` en frontend informó 12 vulnerabilidades: 1 crítica,
5 altas y 6 moderadas, incluyendo axios, proxy-addr, undici y dependencias de
cheerio. No se aplicaron actualizaciones automáticas sin evaluar compatibilidad.

## Ejecución reproducible

Con una instalación normal de Python para Windows:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
npm.cmd install
Push-Location frontend
npm.cmd install
npm.cmd test -- --runInBand
Pop-Location
python -m pytest backend/tests -q
npm.cmd start
```

Configura las variables a partir de los `.env.example` sin subir secretos.
Se requieren `DATABASE_URL`, `ADMIN_SECRET` para archivado, `FLASK_URL`, y
opcionalmente `RESULTS_TTL_SECONDS` (300), `CORS_ORIGINS` y `PORT`. Usar
instancias de QA aisladas para pruebas de escritura. Pulsa Ctrl+C para detener
los procesos iniciados en esa terminal. Nunca uses `taskkill /IM` global.

## Pendientes de certificación

No se ejecutaron el plan de 60 casos, la matriz de los 19 sorteos, la matriz
AC-01 a AC-40, cobertura, smoke tests, pruebas reales de Leidsa y Anguila,
pruebas de persistencia aislada, arranque completo ni dos regresiones finales
completas. No interpretar mocks o pruebas omitidas como evidencia real. El
frontend aún requiere auditoría de identidad por sorteo y Loto requiere validación
de reglas y fuente. Deben completarse los once informes restantes del sprint.
