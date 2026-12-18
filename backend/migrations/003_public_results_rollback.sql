-- Antes de revertir, detener el proceso y volver a ENLOTERIA_READ_ENABLED=false.
-- Conservar datos y eventos de la migración 002.
BEGIN;
DROP VIEW IF EXISTS public_draw_results;
COMMIT;
