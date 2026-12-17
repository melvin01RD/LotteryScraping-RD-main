-- Destructivo para datos sincronizados: usar solo en QA descartable o con
-- respaldo y autorización expresa. No altera lottery_results.
BEGIN;
DROP TABLE enloteria_sync_state;
DROP TABLE enloteria_results;
DROP TABLE enloteria_events;
COMMIT;
