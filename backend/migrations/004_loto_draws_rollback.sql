-- Destructivo: borra los sorteos de la Loto guardados. Exportarlos antes.
BEGIN;
DROP TABLE IF EXISTS loto_draws;
COMMIT;
