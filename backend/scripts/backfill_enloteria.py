"""Recuperación explícita por fecha; por defecto solo consulta al proveedor."""
import argparse
import json
import sys
from collections import Counter
from contextlib import closing
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from services.enloteria_client import EnLoteriaClient, ProviderError
from services.lottery_normalizer import normalize

ZONE = ZoneInfo('America/Santo_Domingo')


def collect(client, start, end):
    """Procesa todas las páginas antes de permitir escrituras.

    El filtro de fecha usa la fecha del sorteo. La consulta al proveedor usa
    fecha de publicación: no garantiza recuperar publicaciones anteriores al inicio.
    """
    counts = Counter()
    batch = []
    seen = set()
    beginning = datetime.combine(start, time.min, tzinfo=ZONE).isoformat()
    for page in client.pages(since_time=beginning):
        counts['pages'] += 1
        for event in page['events']:
            counts['events'] += 1
            eid = event.get('id')
            if not eid:
                raise ProviderError('Evento sin identificador')
            if eid in seen:
                counts['duplicates'] += 1
                continue
            seen.add(eid)
            row, error = normalize(event)
            if error:
                counts[error] += 1
                continue
            if not start <= date.fromisoformat(row['draw_date']) <= end:
                counts['outside_interval'] += 1
                continue
            counts['mapped'] += 1
            batch.append((event, row))
    if not counts['pages']:
        raise ProviderError('Respuesta sin páginas')
    return counts, batch


def save_batch(batch):
    """Una transacción idempotente; no modifica el marcador del worker."""
    from db import get_connection, limit_statement_time
    from services.sync import persist
    counts = Counter()
    with closing(get_connection()) as conn, conn, conn.cursor() as cursor:
        limit_statement_time(cursor)
        for event, row in batch:
            counts[persist(cursor, event, row)] += 1
    return counts


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--from-date', type=date.fromisoformat, required=True)
    parser.add_argument('--to-date', type=date.fromisoformat, required=True)
    parser.add_argument('--apply', action='store_true', help='Escribe en la base configurada; requiere autorización')
    args = parser.parse_args(argv)
    today = datetime.now(ZONE).date()
    if args.from_date < date(2026, 1, 1) or args.from_date > args.to_date or args.to_date > today:
        parser.error('Intervalo inválido o fuera del alcance desde 2026')
    # EnLoteria publica 30 días de eventos, no una historia anual completa.
    if args.from_date < today - timedelta(days=29):
        parser.error('El inicio excede la ventana segura de 30 días del proveedor')
    try:
        counts, batch = collect(EnLoteriaClient(), args.from_date, args.to_date)
        report = {'mode': 'apply' if args.apply else 'dry-run', 'from_date': args.from_date.isoformat(),
                  'to_date': args.to_date.isoformat(), 'counts': dict(counts),
                  'warning': 'La ventana se filtra por fecha del sorteo y se consulta por fecha de publicación.'}
        if args.apply:
            report['write_counts'] = dict(save_batch(batch))
        print(json.dumps(report, ensure_ascii=False))
        return 0
    except Exception as exc:
        print('Recuperación incompleta: ' + type(exc).__name__, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
