"""
db.py — Módulo de conexión y queries para lotery-scrapping-RD
Usar con Neon PostgreSQL
"""

import os
import json
from contextlib import closing, contextmanager
from contextvars import ContextVar
import psycopg2
import psycopg2.extras
from datetime import datetime, timedelta
from dotenv import load_dotenv
from result_scope import ACTIVE_DRAWS, QUINIELA_DRAWS, allowed_date, bounds, business_date
from datetime import date

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")


def get_connection():
    """Retorna una conexión a Neon PostgreSQL."""
    return psycopg2.connect(DATABASE_URL, connect_timeout=5, cursor_factory=psycopg2.extras.RealDictCursor)


_shared = ContextVar('shared_connection', default=None)


@contextmanager
def shared_connection():
    """Las lecturas dentro del bloque usan una sola conexión, abierta con la primera."""
    holder = []
    token = _shared.set(holder)
    try:
        yield
    finally:
        _shared.reset(token)
        for connection in holder:
            connection.close()


@contextmanager
def reading():
    """Una transacción de lectura, en la conexión compartida si existe."""
    holder = _shared.get()
    if holder is None:
        with closing(get_connection()) as connection, connection as conn:
            yield conn
        return
    if not holder:
        holder.append(get_connection())
    with holder[0] as conn:
        yield conn


def limit_statement_time(cursor):
    """Limit statements for the current transaction without pooler startup options."""
    cursor.execute("SET LOCAL statement_timeout = '5s'")


# ============================================================
# QUERIES PRINCIPALES
# ============================================================

def public_table():
    return 'public_draw_results' if os.getenv('ENLOTERIA_READ_ENABLED') == 'true' else 'lottery_results'


def sync_info():
    if public_table() == 'lottery_results':
        return 'unknown', None
    with reading() as conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute("""SELECT last_synced_at, now()-last_synced_at > interval '45 minutes' AS stale
                       FROM enloteria_sync_state WHERE provider='enloteria'""")
        row = cur.fetchone()
        if not row or not row['last_synced_at']:
            return 'unknown', None
        return ('stale' if row['stale'] else 'fresh'), row['last_synced_at'].isoformat()


def get_results_by_date(date_str: str):
    """
    Busca resultados por fecha. Usado por el date picker.
    Retorna lista de sorteos para esa fecha o [] si no hay.
    """
    if not allowed_date(date.fromisoformat(date_str)):
        return []
    with reading() as conn:
        with conn.cursor() as cur:
            limit_statement_time(cur)
            cur.execute(f"""
                SELECT lottery_id, draw_name, draw_date, numbers, extra, source
                FROM {public_table()}
                WHERE draw_date = %s AND (lottery_id, draw_name) IN
                    (SELECT * FROM unnest(%s::text[], %s::text[]))
                ORDER BY lottery_id, draw_name
            """, (date_str, list(ACTIVE_DRAWS), list(ACTIVE_DRAWS.values())))
            rows = cur.fetchall()
            # Flask escribiría un date como "Fri, 01 Jan 2027 00:00:00 GMT".
            return [{**r, 'draw_date': r['draw_date'].isoformat()} for r in rows]


def get_latest_date():
    """Fecha más reciente con resultados públicos, o None si no hay ninguna."""
    with reading() as conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute(f"""
            SELECT max(draw_date) AS latest FROM {public_table()}
            WHERE draw_date BETWEEN %s AND %s AND (lottery_id, draw_name) IN
                (SELECT * FROM unnest(%s::text[], %s::text[]))
        """, (*bounds(), list(ACTIVE_DRAWS), list(ACTIVE_DRAWS.values())))
        latest = cur.fetchone()['latest']
        return latest.isoformat() if latest else None


def get_latest_results():
    """
    Retorna los resultados más recientes de cada sorteo.
    Usado para la pantalla principal.
    """
    with closing(get_connection()) as connection, connection as conn:
        with conn.cursor() as cur:
            limit_statement_time(cur)
            cur.execute(f"""
                SELECT DISTINCT ON (lottery_id, draw_name)
                    lottery_id, draw_name, draw_date, numbers, extra
                FROM {public_table()}
                WHERE draw_date BETWEEN %s AND %s AND (lottery_id, draw_name) IN
                    (SELECT * FROM unnest(%s::text[], %s::text[]))
                ORDER BY lottery_id, draw_name, draw_date DESC
            """, (*bounds(), list(ACTIVE_DRAWS), list(ACTIVE_DRAWS.values())))
            rows = cur.fetchall()
            return [dict(r) for r in rows]


def save_results(results: list, source: str = 'daily_job'):
    """
    Guarda una lista de resultados. Ignora duplicados (ON CONFLICT DO NOTHING).
    
    results: [
        {
            "lottery_id": "leidsa",
            "draw_name": "Loto",
            "draw_date": "2025-03-11",
            "numbers": [12, 34, 56],
            "extra": "07"
        },
        ...
    ]
    """
    if not results:
        return 0

    saved = 0
    with closing(get_connection()) as connection, connection as conn:
        with conn.cursor() as cur:
            limit_statement_time(cur)
            for r in results:
                cur.execute("""
                    INSERT INTO lottery_results 
                        (lottery_id, draw_name, draw_date, numbers, extra, source)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT ON CONSTRAINT uq_lottery_draw_date DO NOTHING
                """, (
                    r['lottery_id'],
                    r['draw_name'],
                    r['draw_date'],
                    json.dumps(r['numbers']),
                    r.get('extra'),
                    source
                ))
                saved += cur.rowcount
        conn.commit()
    return saved


def search_number_in_results(number: int, months_back: int = 3):
    """
    Busca si un número específico apareció en los últimos N meses.
    Usado por la feature 'Consultar Números'.
    """
    since = business_date() - timedelta(days=months_back * 30)
    with closing(get_connection()) as connection, connection as conn:
        with conn.cursor() as cur:
            limit_statement_time(cur)
            cur.execute(f"""
                SELECT lottery_id, draw_name, draw_date, numbers
                FROM {public_table()}
                WHERE draw_date BETWEEN %s AND %s
                  AND (lottery_id, draw_name) IN (SELECT * FROM unnest(%s::text[], %s::text[]))
                  AND numbers @> %s::jsonb
                ORDER BY draw_date DESC
            """, (max(since, bounds()[0]), bounds()[1], list(ACTIVE_DRAWS), list(ACTIVE_DRAWS.values()), json.dumps([number])))
            rows = cur.fetchall()
            return [dict(r) for r in rows]


def get_number_stats(days: int):
    """Veces que salió cada número de 00 a 99 en las quinielas de los últimos `days` días, hoy incluido."""
    minimum, maximum = bounds()
    since = max(maximum - timedelta(days=days - 1), minimum)
    with reading() as conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute(f"""
            WITH draws AS MATERIALIZED (
                SELECT numbers FROM {public_table()}
                WHERE draw_date BETWEEN %s AND %s
                  AND (lottery_id, draw_name) IN (SELECT * FROM unnest(%s::text[], %s::text[]))
                  AND jsonb_typeof(numbers) = 'array' AND numbers <> '[]'::jsonb
            ), counts AS (
                SELECT lpad(value, 2, '0') AS number, count(*) AS times
                FROM draws CROSS JOIN LATERAL jsonb_array_elements_text(numbers)
                WHERE value ~ '^[0-9]{{1,2}}$'
                GROUP BY 1
            )
            SELECT (SELECT count(*) FROM draws) AS total,
                   (SELECT jsonb_object_agg(number, times) FROM counts) AS counts
        """, (since, maximum, list(QUINIELA_DRAWS), list(QUINIELA_DRAWS.values())))
        row = cur.fetchone()
    counts = row['counts'] or {}
    return {'from': since.isoformat(), 'to': maximum.isoformat(), 'total_draws': row['total'],
            'numbers': [{'number': f'{n:02d}', 'count': counts.get(f'{n:02d}', 0)} for n in range(100)]}


def search_draws(numbers: list, limit: int = 50):
    """Quinielas públicas que tienen todos los números, del más reciente al más antiguo."""
    minimum, maximum = bounds()
    # Lo mismo que se busca es lo que se declara como revisado.
    source = f"""FROM {public_table()}
            WHERE draw_date BETWEEN %s AND %s
              AND (lottery_id, draw_name) IN (SELECT * FROM unnest(%s::text[], %s::text[]))
              AND jsonb_typeof(numbers) = 'array' AND numbers <> '[]'::jsonb"""
    scope = (minimum, maximum, list(QUINIELA_DRAWS), list(QUINIELA_DRAWS.values()))
    with reading() as conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute(f'SELECT count(*) AS draws, count(DISTINCT draw_date) AS days {source}', scope)
        searched = cur.fetchone()
        cur.execute(f"""
            SELECT lottery_id, draw_name, draw_date, numbers, extra, count(*) OVER () AS total
            {source} AND numbers @> %s::jsonb
            ORDER BY draw_date DESC, lottery_id, draw_name
            LIMIT %s
        """, (*scope, json.dumps(numbers), limit))
        rows = [dict(r) for r in cur.fetchall()]
    total = rows[0]['total'] if rows else 0
    for row in rows:
        del row['total']
        row['draw_date'] = row['draw_date'].isoformat()
    return {'from': minimum.isoformat(), 'to': maximum.isoformat(), 'total': total, 'limit': limit,
            'searched_draws': searched['draws'], 'searched_days': searched['days'], 'results': rows}


def date_exists_in_db(date_str: str) -> bool:
    """Verifica si ya tenemos datos para una fecha específica."""
    with closing(get_connection()) as connection, connection as conn:
        with conn.cursor() as cur:
            limit_statement_time(cur)
            cur.execute(f"""
                SELECT 1 FROM {public_table()}
                WHERE draw_date = %s AND draw_date BETWEEN %s AND %s
                  AND (lottery_id, draw_name) IN (SELECT * FROM unnest(%s::text[], %s::text[])) LIMIT 1
            """, (date_str, *bounds(), list(ACTIVE_DRAWS), list(ACTIVE_DRAWS.values())))
            return cur.fetchone() is not None


# ============================================================
# JOB DE ARCHIVADO Y LIMPIEZA (ejecutar 1x por mes)
# ============================================================

def archive_and_cleanup(months_to_keep: int = 12):
    """
    1. Agrega datos > N meses a lottery_monthly_stats
    2. Elimina los registros detallados viejos
    3. Registra en retention_log

    Retorna dict con resultados de la operación.
    """
    cutoff = datetime.combine(min(business_date() - timedelta(days=months_to_keep * 30),
                                  bounds()[0]), datetime.min.time())

    with closing(get_connection()) as connection, connection as conn:
        with conn.cursor() as cur:
            limit_statement_time(cur)

            # 1. Obtener registros a archivar agrupados por mes
            cur.execute("""
                SELECT lottery_id, draw_name,
                       TO_CHAR(draw_date, 'YYYY-MM') AS year_month,
                       numbers
                FROM lottery_results
                WHERE draw_date < %s
            """, (cutoff.date(),))
            old_records = cur.fetchall()

            if not old_records:
                return {"archived": 0, "deleted": 0, "message": "Nada que archivar"}

            # 2. Calcular frecuencias por mes
            monthly_data = {}
            for row in old_records:
                key = (row['lottery_id'], row['draw_name'], row['year_month'])
                nums = row['numbers'] if isinstance(row['numbers'], list) else json.loads(row['numbers'])
                if key not in monthly_data:
                    monthly_data[key] = {'freq': {}, 'count': 0}
                for n in nums:
                    monthly_data[key]['freq'][str(n)] = monthly_data[key]['freq'].get(str(n), 0) + 1
                monthly_data[key]['count'] += 1

            # 3. Insertar aggregados (ignorar si ya existen)
            archived = 0
            for (lottery_id, draw_name, ym), data in monthly_data.items():
                top = sorted(data['freq'].items(), key=lambda x: x[1], reverse=True)[:20]
                cur.execute("""
                    INSERT INTO lottery_monthly_stats
                        (lottery_id, draw_name, year_month, top_numbers, total_draws)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT ON CONSTRAINT uq_monthly_stats DO NOTHING
                """, (lottery_id, draw_name, ym, json.dumps(top), data['count']))
                archived += cur.rowcount

            # 4. Eliminar detalle antiguo SOLO después de archivar
            cur.execute("""
                DELETE FROM lottery_results WHERE draw_date < %s
            """, (cutoff.date(),))
            deleted = cur.rowcount

            # 5. Registrar en audit log
            cur.execute("""
                INSERT INTO retention_log (records_archived, records_deleted, cutoff_date, notes)
                VALUES (%s, %s, %s, %s)
            """, (archived, deleted, cutoff.date(), f"Retención: {months_to_keep} meses"))

        conn.commit()

    return {
        "archived": archived,
        "deleted": deleted,
        "cutoff_date": str(cutoff.date()),
        "message": f"Archivados {archived} meses, eliminados {deleted} registros detallados"
    }
