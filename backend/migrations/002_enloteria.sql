-- Propuesta incremental: no aplicar a Neon hasta validar en PostgreSQL aislado.
-- Preserva lottery_results y sus registros históricos.
BEGIN;
CREATE TABLE enloteria_events (
    event_id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    event_created_at TIMESTAMPTZ NOT NULL,
    payload JSONB NOT NULL,
    mapping_status TEXT NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE enloteria_results (
    provider_lottery_id TEXT NOT NULL,
    provider_drawing_id TEXT NOT NULL,
    lottery_id TEXT NOT NULL,
    draw_name TEXT NOT NULL,
    draw_date DATE NOT NULL,
    numbers JSONB,
    extra TEXT,
    result_status TEXT NOT NULL CHECK (result_status IN ('active', 'deleted')),
    event_id TEXT NOT NULL REFERENCES enloteria_events(event_id),
    event_created_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (provider_lottery_id, provider_drawing_id)
);
CREATE INDEX enloteria_results_date_idx ON enloteria_results (draw_date, lottery_id);
CREATE TABLE enloteria_sync_state (
    provider TEXT PRIMARY KEY,
    synchronization_cursor TEXT,
    last_synced_at TIMESTAMPTZ
);
COMMIT;
