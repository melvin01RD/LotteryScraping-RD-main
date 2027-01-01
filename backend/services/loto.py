"""Sorteos de la Loto de Leidsa: validación y acceso a la tabla loto_draws."""
import re
from contextlib import closing
from datetime import date

import result_scope
from db import get_connection, limit_statement_time, reading


class InvalidDraw(ValueError):
    """Su texto es un código estable que la interfaz traduce."""


def _integer(value, maximum, code):
    """Acepta 7, '7' y '07'. bool es subclase de int y se descarta."""
    if isinstance(value, str) and re.fullmatch(r'[0-9]{1,2}', value):
        value = int(value)
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= maximum:
        raise InvalidDraw(code)
    return value


def parse_date(value):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', value):
        raise InvalidDraw('invalid_date')
    try:
        day = date.fromisoformat(value)
    except ValueError:
        raise InvalidDraw('invalid_date') from None
    if day > result_scope.business_date():
        raise InvalidDraw('future_date')
    return day


def parse_draw(data):
    """Devuelve (fecha, números ordenados, más, súper más) o lanza InvalidDraw."""
    if not isinstance(data, dict):
        raise InvalidDraw('invalid_body')
    day = parse_date(data.get('date'))
    numbers = data.get('numbers')
    if not isinstance(numbers, list) or len(numbers) != 6:
        raise InvalidDraw('invalid_numbers')
    numbers = sorted(_integer(n, 40, 'invalid_numbers') for n in numbers)
    if len(set(numbers)) != 6:
        raise InvalidDraw('repeated_numbers')
    return (day, numbers, _integer(data.get('mas'), 12, 'invalid_mas'),
            _integer(data.get('super_mas'), 15, 'invalid_super_mas'))


def serialize(row):
    """El mismo formato que frontend/public/data/loto-*.json."""
    return {'date': row['draw_date'].isoformat(), 'numbers': [f'{n:02d}' for n in row['numbers']],
            'mas': f"{row['mas']:02d}", 'super_mas': f"{row['super_mas']:02d}"}


def list_draws(limit=None):
    """Del más antiguo al más reciente. Con `limit`, solo los últimos."""
    with reading() as conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute('SELECT draw_date, numbers, mas, super_mas FROM loto_draws ORDER BY draw_date DESC LIMIT %s', (limit,))
        return [serialize(row) for row in reversed(cur.fetchall())]


def save_draw(draw, replace=False, source='manual'):
    """Devuelve ('created' | 'replaced' | 'exists', sorteo que queda guardado)."""
    with closing(get_connection()) as connection, connection as conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute("""INSERT INTO loto_draws (draw_date, numbers, mas, super_mas, source)
                       VALUES (%s, %s::smallint[], %s, %s, %s) ON CONFLICT DO NOTHING
                       RETURNING draw_date, numbers, mas, super_mas""", (*draw, source))
        row = cur.fetchone()
        if row:
            return 'created', serialize(row)
        if replace:
            cur.execute("""UPDATE loto_draws SET numbers=%s::smallint[], mas=%s, super_mas=%s,
                                  source=%s, updated_at=now() WHERE draw_date=%s
                           RETURNING draw_date, numbers, mas, super_mas""", (*draw[1:], source, draw[0]))
            return 'replaced', serialize(cur.fetchone())
        cur.execute('SELECT draw_date, numbers, mas, super_mas FROM loto_draws WHERE draw_date=%s', (draw[0],))
        return 'exists', serialize(cur.fetchone())


def delete_draw(day):
    with closing(get_connection()) as connection, connection as conn, conn.cursor() as cur:
        limit_statement_time(cur)
        cur.execute('DELETE FROM loto_draws WHERE draw_date=%s', (day,))
        return bool(cur.rowcount)


def import_draws(draws, source):
    """Una sola transacción. Lo ya guardado en la base no se modifica."""
    inserted = 0
    with closing(get_connection()) as connection, connection as conn, conn.cursor() as cur:
        limit_statement_time(cur)
        for draw in draws:
            cur.execute("""INSERT INTO loto_draws (draw_date, numbers, mas, super_mas, source)
                           VALUES (%s, %s::smallint[], %s, %s, %s) ON CONFLICT DO NOTHING""", (*draw, source))
            inserted += cur.rowcount
    return inserted
