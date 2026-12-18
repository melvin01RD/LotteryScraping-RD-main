"""Ingesta incremental. El marcador solo avanza al confirmar el lote completo."""
from contextlib import closing
from collections import Counter
from datetime import timedelta, date
from result_scope import bounds
from psycopg2.extras import Json

from db import get_connection, limit_statement_time
from services.lottery_normalizer import normalize


def persist(cur, event, row):
    cur.execute("""
        INSERT INTO enloteria_events(event_id,event_type,event_created_at,payload,mapping_status)
        VALUES (%s,%s,%s,%s,'mapped') ON CONFLICT DO NOTHING
    """, (row['provider_event_id'], row['event_type'], row['provider_event_created_at'], Json(event)))
    if not cur.rowcount:
        return 'duplicate'
    deleted = row['event_type'] == 'drawing.deleted'
    cur.execute("""
        INSERT INTO enloteria_results AS old
        (provider_lottery_id,provider_drawing_id,lottery_id,draw_name,draw_date,
         numbers,result_status,event_id,event_created_at)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
        ON CONFLICT (provider_lottery_id,provider_drawing_id) DO UPDATE
        SET draw_date=excluded.draw_date,numbers=excluded.numbers,
            result_status=excluded.result_status,event_id=excluded.event_id,
            event_created_at=excluded.event_created_at
        WHERE excluded.event_created_at >= old.event_created_at
    """, (row['provider_lottery_id'], row['provider_drawing_id'], row['lottery_id'],
          row['draw_name'], row['draw_date'], None if deleted else Json(list(map(int, row['numbers']))),
          'deleted' if deleted else 'active', row['provider_event_id'], row['provider_event_created_at']))
    return row['event_type'] if cur.rowcount else 'older'


def synchronize(client, days=7):
    # Nunca mantener una transacción abierta durante la paginación HTTP.
    with closing(get_connection()) as conn, conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute("""SELECT now() AS started, (SELECT last_synced_at FROM
                       enloteria_sync_state WHERE provider='enloteria') AS previous""")
        state = cur.fetchone()
    previous = state['previous']
    start = (previous - timedelta(minutes=15) if previous else
             state['started'] - timedelta(days=days))
    counts = Counter()
    batch = []
    for page in client.pages(since_time=start.isoformat()):
        counts['pages'] += 1
        for event in page['events']:
            # Una corrección anterior al inicio del histórico no debe detener la descarga.
            drawing = (event.get('data') or {}).get('drawing') or {}
            try:
                day = date.fromisoformat(drawing['date'])
            except (KeyError, TypeError, ValueError):
                day = None
            if day and day < bounds()[0]:
                counts['before_start'] += 1
                continue
            row, error = normalize(event)
            if error in ('unmapped', 'excluded_country', 'synthetic_or_invalid'):
                counts[error] += 1
            elif error:
                raise ValueError(error)
            else:
                batch.append((event, row))
    if not counts['pages']:
        raise ValueError('missing_page')
    with closing(get_connection()) as conn, conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute("""INSERT INTO enloteria_sync_state(provider) VALUES ('enloteria')
                       ON CONFLICT DO NOTHING""")
        cur.execute("""SELECT last_synced_at FROM enloteria_sync_state
                       WHERE provider='enloteria' FOR UPDATE""")
        if cur.fetchone()['last_synced_at'] != previous:
            return {'skipped_concurrent': 1}
        for event, row in batch:
            counts[persist(cur, event, row)] += 1
        cur.execute("""UPDATE enloteria_sync_state SET last_synced_at=%s
                       WHERE provider='enloteria'""", (state['started'],))
    return dict(counts)
