"""Consulta eventos reales en memoria; no persiste resultados ni credenciales."""
import json
import os
import sys
import time
from collections import Counter
from datetime import datetime, time as midnight, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from urllib.parse import urlparse

import requests
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / '.env')
ZONE = ZoneInfo('America/Santo_Domingo')
BASE = 'https://enloteria.com/api/v1'
MAX_PAGES = 20


def main():
    token = os.getenv('ENLOTERIA_API_TOKEN', '').strip()
    configured = urlparse(os.getenv('ENLOTERIA_API_URL', '').strip())
    if not token or configured.scheme != 'https' or configured.hostname != 'enloteria.com' or configured.username or configured.password or configured.port not in (None, 443):
        print('Configuración ausente o URL no autorizada.', file=sys.stderr)
        return 1
    session = requests.Session()
    session.headers.update({'Authorization': f'Bearer {token}', 'Accept': 'application/json',
                            'User-Agent': 'LotteryScraping-RD/1.0 (+https://github.com/melvin01RD/LotteryScraping-RD-main)'})
    calls = []
    all_events = []
    last_history = 0.0

    def get(path, params):
        nonlocal last_history
        if path == '/events':
            wait = 1.05 - (time.monotonic() - last_history)
            if wait > 0:
                time.sleep(wait)
            last_history = time.monotonic()
        started = time.monotonic()
        try:
            response = session.get(BASE + path, params=params, timeout=10, allow_redirects=False)
        except requests.RequestException as exc:
            raise RuntimeError('Error de red o tiempo de espera: ' + type(exc).__name__) from None
        calls.append({'endpoint': path, 'status': response.status_code, 'elapsed_ms': round((time.monotonic() - started) * 1000)})
        if response.status_code != 200:
            raise RuntimeError(f'HTTP {response.status_code}; Retry-After: {response.headers.get("Retry-After", "no indicado")}')
        try:
            payload = response.json()
        except ValueError:
            raise RuntimeError('Respuesta JSON inválida') from None
        if (not isinstance(payload, dict) or not isinstance(payload.get('events'), list)
                or (path == '/events' and not isinstance(payload.get('has_more'), bool))):
            raise RuntimeError('Estructura de respuesta inválida')
        return payload

    def history(start):
        cursor = None
        seen = set()
        for page in range(MAX_PAGES):
            params = {'limit': 500, 'since': cursor} if cursor is not None else {'limit': 500, 'since_time': start.isoformat()}
            payload = get('/events', params)
            all_events.extend(payload['events'])
            if not payload['has_more']:
                return page + 1
            next_cursor = payload.get('next_cursor')
            if next_cursor is None or str(next_cursor) in seen:
                raise RuntimeError('Cursor ausente o repetido; resultados incompletos')
            cursor = str(next_cursor)
            seen.add(cursor)
        raise RuntimeError('Límite de páginas alcanzado; resultados incompletos')

    now = datetime.now(ZONE)
    today_start = datetime.combine(now.date(), midnight.min, tzinfo=ZONE)
    yesterday_start = today_start - timedelta(days=1)
    try:
        recent = get('/events/recent', {})
        all_events.extend(recent['events'])
        pages_today = history(today_start)
        pages_yesterday = history(yesterday_start)
    except RuntimeError as exc:
        print(f'Consulta incompleta: {exc}'.replace(token, '[REDACTADO]'), file=sys.stderr)
        print(json.dumps({'requests': calls}, ensure_ascii=False))
        return 1

    unique = {}
    invalid = 0
    for event in all_events:
        if not isinstance(event, dict) or not event.get('id'):
            invalid += 1
            continue
        unique.setdefault(str(event['id']), event)
    real = [event for event in unique.values() if event.get('test') is not True]
    # created_at orders changes to a drawing; the response window is not a full snapshot.
    real.sort(key=lambda event: (event.get('created_at') or '', str(event.get('id'))))
    current = {}
    unprocessed = 0
    for event in real:
        data = event.get('data') or {}
        drawing = data.get('drawing') or {}
        lottery = data.get('lottery') or {}
        drawing_id = drawing.get('id')
        kind = event.get('type')
        if drawing_id is None or lottery.get('id') is None or kind not in ('drawing.published', 'drawing.updated', 'drawing.deleted'):
            unprocessed += 1
            continue
        key = (str(lottery['id']), str(drawing_id))
        if kind == 'drawing.deleted':
            current.pop(key, None)
        else:
            current[key] = event

    rows = []
    for event in current.values():
        lot = event['data']['lottery']
        draw = event['data']['drawing']
        rows.append({'lottery_id': lot.get('id'), 'name': lot.get('name'), 'slug': lot.get('slug'),
                     'company': lot.get('company'), 'country': lot.get('country'), 'drawing_id': draw.get('id'),
                     'draw_date': draw.get('date'), 'closes_at': draw.get('closes_at'),
                     'numbers': draw.get('numbers'), 'event_type': event.get('type'), 'published_at': event.get('created_at')})
    rows.sort(key=lambda r: (str(r['country']), str(r['draw_date']), str(r['name']), str(r['drawing_id'])))
    report = {'window_start': yesterday_start.isoformat(), 'as_of': now.isoformat(), 'requests': calls,
              'recent_events_received': len(recent['events']), 'pages_today': pages_today, 'pages_yesterday': pages_yesterday,
              'events_received_including_duplicates': len(all_events), 'unique_events': len(unique),
              'synthetic_excluded': len(unique) - len(real), 'real_unique_events': len(real),
              'event_types': dict(Counter(str(e.get('type')) for e in real)), 'invalid_events': invalid,
              'unprocessed_events': unprocessed, 'current_results': len(rows),
              'lotteries': len({str(r['lottery_id']) for r in rows}), 'results_by_country': dict(Counter(str(r['country']) for r in rows)),
              'results': rows, 'example_real_event': real[0] if real else None}
    print(json.dumps(report, ensure_ascii=False, indent=2, default=str).replace(token, '[REDACTADO]'))
    return 0


if __name__ == '__main__':
    sys.exit(main())
