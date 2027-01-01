-- Sorteos de la Loto de Leidsa (6 de 40, Más 1-12, Súper Más 1-15).
-- Tabla independiente: no toca lottery_results, el ID 19 ni la sincronización de EnLoteria.
BEGIN;
CREATE TABLE loto_draws (
    draw_date  DATE PRIMARY KEY,
    numbers    SMALLINT[] NOT NULL,
    mas        SMALLINT NOT NULL CHECK (mas BETWEEN 1 AND 12),
    super_mas  SMALLINT NOT NULL CHECK (super_mas BETWEEN 1 AND 15),
    source     TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Seis números en orden estrictamente ascendente: así tampoco pueden repetirse.
    CONSTRAINT loto_numbers_valid CHECK (
        array_ndims(numbers) = 1 AND array_lower(numbers, 1) = 1 AND cardinality(numbers) = 6
        AND array_position(numbers, NULL) IS NULL
        AND numbers[1] >= 1 AND numbers[1] < numbers[2] AND numbers[2] < numbers[3]
        AND numbers[3] < numbers[4] AND numbers[4] < numbers[5] AND numbers[5] < numbers[6]
        AND numbers[6] <= 40)
);
COMMIT;
