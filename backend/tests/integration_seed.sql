-- Datos FICTICIOS para las pruebas de integración. No son resultados reales.
-- Usar solo en un PostgreSQL local desechable, después de schema.sql y las migraciones.
INSERT INTO lottery_results (lottery_id, draw_name, draw_date, numbers, source)
SELECT id, name, day, numbers::jsonb, 'test'
FROM (VALUES ('9', 'Gana Más', '[0, 1, 9]'),
             ('13', 'Lotería Nacional', '[4, 5, 6]'),
             ('15', 'Quiniela Leidsa', '[10, 20, 30]')) AS draws(id, name, numbers)
CROSS JOIN (VALUES (DATE '2026-03-10'),
                   ((now() AT TIME ZONE 'America/Santo_Domingo')::date)) AS days(day);
