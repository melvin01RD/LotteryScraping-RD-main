"""Ingesta incremental. El marcador solo avanza al confirmar el lote completo.

Un evento inválido no detiene el lote: queda en enloteria_events con
mapping_status='rejected' y se vuelve a evaluar en cada ciclo.
"""
import hashlib
import json
import logging
import math
from contextlib import closing
from collections import Counter
from datetime import datetime, timedelta, timezone, date
from result_scope import bounds
from psycopg2.extras import Json

from db import get_connection, limit_statement_time
from services.lottery_normalizer import normalize


def persist(cur, event, row):
    cur.execute("""
        INSERT INTO enloteria_events(event_id,event_type,event_created_at,payload,mapping_status)
        VALUES (%s,%s,%s,%s,'mapped')
        ON CONFLICT (event_id) DO UPDATE
        SET event_type=excluded.event_type,event_created_at=excluded.event_created_at,
            payload=excluded.payload,mapping_status='mapped'
        WHERE enloteria_events.mapping_status='rejected'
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
        WHERE (excluded.event_created_at, excluded.event_id) > (old.event_created_at, old.event_id)
    """, (row['provider_lottery_id'], row['provider_drawing_id'], row['lottery_id'],
          row['draw_name'], row['draw_date'], None if deleted else Json(list(map(int, row['numbers']))),
          'deleted' if deleted else 'active', row['provider_event_id'], row['provider_event_created_at']))
    return row['event_type'] if cur.rowcount else 'older'


def classify(event):
    """normalize() sin excepciones: una estructura inesperada también se rechaza."""
    try:
        return normalize(event)
    except (AttributeError, TypeError, KeyError, ValueError):
        return None, 'invalid_event'


def storable(value):
    """JSONB no admite el carácter nulo, surrogates sueltos ni NaN: bloquearían el lote."""
    if isinstance(value, str):
        return value.replace('\x00', '').encode('utf-8', 'replace').decode('utf-8')
    if isinstance(value, dict):
        return {storable(key): storable(item) for key, item in value.items()}
    if isinstance(value, list):
        return [storable(item) for item in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def reject(cur, event, reason, received_at):
    """Guarda el evento inválido para revisión. Devuelve True si es nuevo."""
    payload = json.dumps(event, sort_keys=True)
    fields = event if isinstance(event, dict) else {}
    event_id = str(fields.get('id') or '')
    if not event_id or len(event_id) > 200:
        event_id = 'sin-id:' + hashlib.sha256(payload.encode()).hexdigest()
    try:
        created = datetime.fromisoformat(fields['created_at'].replace('Z', '+00:00'))
        if created.tzinfo is None:
            raise ValueError()
        created = created.astimezone(timezone.utc)
    except (AttributeError, KeyError, TypeError, ValueError, OverflowError):
        created = received_at
    cur.execute("""
        INSERT INTO enloteria_events(event_id,event_type,event_created_at,payload,mapping_status)
        VALUES (%s,%s,%s,%s::jsonb,'rejected') ON CONFLICT DO NOTHING
    """, (event_id, str(fields.get('type') or 'desconocido'), created, payload))
    if cur.rowcount:
        logging.warning('event_rejected event_id=%s reason=%s', event_id, reason)
    return bool(cur.rowcount)


def retry_rejected(cur, counts):
    """Reintenta lo rechazado: por ejemplo, un sorteo con fecha de mañana."""
    cur.execute("""SELECT payload FROM enloteria_events
                   WHERE mapping_status='rejected' AND received_at > now()-interval '30 days'
                   ORDER BY event_created_at,event_id LIMIT 500""")
    for stored in cur.fetchall():
        row, error = classify(stored['payload'])
        if not error:
            persist(cur, stored['payload'], row)
            counts['recovered'] += 1


def synchronize(client, days=7):
    # Nunca mantener una transacción abierta durante la paginación HTTP.
    with closing(get_connection()) as conn, conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute("""SELECT now() AS started, (SELECT last_synced_at FROM
                       enloteria_sync_state WHERE provider='enloteria') AS previous,
                       (SELECT synchronization_cursor FROM enloteria_sync_state
                        WHERE provider='enloteria') AS previous_cursor""")
        state = cur.fetchone()
    previous = state['previous']
    previous_cursor = state['previous_cursor']
    start = (previous - timedelta(minutes=15) if previous else
             state['started'] - timedelta(days=days))
    counts = Counter()
    batch = []
    rejected = []
    next_cursor = previous_cursor
    query = {'cursor': previous_cursor} if previous_cursor else {'since_time': start.isoformat()}
    for page in client.pages(**query):
        counts['pages'] += 1
        cursor = page.get('next_cursor')
        if cursor is not None:
            if isinstance(cursor, bool) or not isinstance(cursor, (str, int)) or not str(cursor):
                raise ValueError('invalid_cursor')
            next_cursor = str(cursor)
        for event in map(storable, page['events']):
            # Una corrección anterior al inicio del histórico no debe detener la descarga.
            try:
                day = date.fromisoformat(event['data']['drawing']['date'])
            except (KeyError, TypeError, ValueError):
                day = None
            if day and day < bounds()[0]:
                counts['before_start'] += 1
                continue
            row, error = classify(event)
            if error in ('unmapped', 'excluded_country', 'synthetic_or_invalid'):
                counts[error] += 1
            elif error:
                rejected.append((event, error))
            else:
                batch.append((event, row))
    if not counts['pages']:
        raise ValueError('missing_page')
    with closing(get_connection()) as conn, conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute("""INSERT INTO enloteria_sync_state(provider) VALUES ('enloteria')
                       ON CONFLICT DO NOTHING""")
        cur.execute("""SELECT last_synced_at,synchronization_cursor FROM enloteria_sync_state
                       WHERE provider='enloteria' FOR UPDATE""")
        current = cur.fetchone()
        if (current['last_synced_at'], current['synchronization_cursor']) != (previous, previous_cursor):
            return {'skipped_concurrent': 1}
        retry_rejected(cur, counts)
        for event, error in rejected:
            if reject(cur, event, error, state['started']):
                counts['rejected'] += 1
        for event, row in batch:
            counts[persist(cur, event, row)] += 1
        cur.execute("""UPDATE enloteria_sync_state SET last_synced_at=%s, synchronization_cursor=%s
                       WHERE provider='enloteria'""", (state['started'], next_cursor))
    return dict(counts)
