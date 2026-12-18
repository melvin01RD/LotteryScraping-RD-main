-- Ejecutar después de 002. Los retiros ocultan la copia histórica sin borrarla.
BEGIN;
CREATE VIEW public_draw_results AS
WITH current_draw AS (
    SELECT DISTINCT ON (lottery_id, draw_date)
           lottery_id, draw_name, draw_date, numbers, extra, result_status
    FROM enloteria_results
    ORDER BY lottery_id, draw_date, event_created_at DESC, event_id DESC
)
SELECT lottery_id, draw_name, draw_date, numbers, extra, 'enloteria'::text AS source
FROM current_draw WHERE result_status='active'
UNION ALL
SELECT h.lottery_id, h.draw_name, h.draw_date, h.numbers, h.extra, h.source
FROM lottery_results h
WHERE NOT EXISTS (SELECT 1 FROM current_draw c
                  WHERE c.lottery_id=h.lottery_id AND c.draw_date=h.draw_date);
COMMIT;
