# TuNumeroLoteriaRD — Guía de desarrollo

Resultados de loterías dominicanas. Producción: https://tunumeroloteriard.vercel.app (Vercel).
Arquitectura, instalación, variables, API, sincronización y tests: ver [README.md](README.md).
Detalles por parte: [backend/CLAUDE.md](backend/CLAUDE.md) y [frontend/CLAUDE.md](frontend/CLAUDE.md).

## Lo esencial

- Navegador → Express (3000) → Flask (5000) → Neon PostgreSQL. No hay scraping.
- Escriben resultados `backend/scheduled_sync.py` (Vercel Schedules, cada 15 min) y, de respaldo,
  `backend/scripts/sync_enloteria.py --apply` (GitHub Actions, cada hora). Ambos usan `synchronize()`.
- Las fechas de negocio usan siempre `America/Santo_Domingo`.
- Las rutas antiguas (`/loteria-*`, `/nacional`…) se conservan por compatibilidad.

## Reglas del proyecto

- **Nunca hacer commits sin autorización explícita del usuario.**
- No usar la `DATABASE_URL` de `backend/.env` para probar: los tests van contra un PostgreSQL local.
- No mapear un sorteo del proveedor sin confirmar su ID. Loto (ID 19) sigue pendiente.
- No hardcodear rutas absolutas de archivos; usar `os.path` (Python) o `path.join` (Node).
- No matar procesos al terminar una tarea; solo detenerlos si el usuario lo pide.
