"""Mapeo explícito y conservador; los sorteos no identificados no se persisten."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from result_scope import ACTIVE_DRAWS, RESULTS_COUNTRY, allowed_date

# (ID externo, slug): (ID interno, nombre, operador, país, tipo).
MAPPING = {
    (27, 'la-primera'): (1, 'La Primera Día', 'La Primera', 'DO', 'quiniela'),
    (51, 'anguilla-10am'): (2, 'Anguila Mañana', 'Anguilla Lottery', 'AI', 'quiniela'),
    (49, 'la-suerte'): (3, 'La Suerte 12:30', 'La Suerte Dominicana', 'DO', 'quiniela'),
    (9, 'real'): (5, 'Quiniela Real', 'Loto Real', 'DO', 'quiniela'),
    (2, 'florida-tarde'): (6, 'Florida Día', 'Florida Lottery', 'US', 'quiniela'),
    (29, 'lotedom'): (7, 'Quiniela LoteDom', 'Lotedom', 'DO', 'quiniela'),
    (4, 'new-york-tarde'): (8, 'New York Tarde', 'New York Lottery', 'US', 'quiniela'),
    (0, 'gana-mas'): (9, 'Gana Más', 'Lotería Nacional', 'DO', 'quiniela'),
    (65, 'la-suerte-6pm'): (10, 'La Suerte 18:00', 'La Suerte Dominicana', 'DO', 'quiniela'),
    (97, 'anguilla-6pm'): (11, 'Anguila Tarde', 'Anguilla Lottery', 'AI', 'quiniela'),
    (7, 'loteka'): (12, 'Quiniela Loteka', 'Loteka', 'DO', 'quiniela'),
    (1, 'nacional-noche'): (13, 'Lotería Nacional', 'Lotería Nacional', 'DO', 'quiniela'),
    (32, 'anguilla-9pm'): (14, 'Anguila Noche', 'Anguilla Lottery', 'AI', 'quiniela'),
    (6, 'leidsa'): (15, 'Quiniela Leidsa', 'Leidsa', 'DO', 'quiniela'),
    (55, 'la-primera-noche'): (16, 'Primera Noche', 'La Primera', 'DO', 'quiniela'),
    (3, 'florida-noche'): (17, 'Florida Noche', 'Florida Lottery', 'US', 'quiniela'),
    (5, 'new-york-noche'): (18, 'New York Noche', 'New York Lottery', 'US', 'quiniela'),
}

# Medio Día permanece sin asignar: el legado apunta a 12:00, pero las
# referencias actuales lo denominan 13:00. Loto/Más/Súper Más llegan separados.
ANGUILLA_HOURS = {51: 10, 97: 18, 32: 21}


def normalize(event):
    if not isinstance(event, dict) or event.get('test') is True:
        return None, 'synthetic_or_invalid'
    data = event.get('data') or {}
    lot = data.get('lottery') or {}
    draw = data.get('drawing') or {}
    if lot.get('country') != RESULTS_COUNTRY:
        return None, 'excluded_country'
    spec = MAPPING.get((lot.get('id'), lot.get('slug')))
    if not spec or ACTIVE_DRAWS.get(str(spec[0])) != spec[1] or lot.get('company') != spec[2] or lot.get('country') != spec[3]:
        return None, 'unmapped'
    if event.get('type') not in ('drawing.published', 'drawing.updated', 'drawing.deleted') or not event.get('id') or draw.get('id') is None:
        return None, 'invalid_event'
    try:
        timestamp = datetime.fromisoformat(event['created_at'].replace('Z', '+00:00'))
        actual = date.fromisoformat(draw['date'])
        # PostgreSQL rechaza desfases de zona mayores de 15:59.
        if timestamp.tzinfo is None or abs(timestamp.utcoffset()) > timedelta(hours=15) or not allowed_date(actual):
            raise ValueError()
        if lot['id'] in ANGUILLA_HOURS:
            close = datetime.fromisoformat(draw['closes_at'].replace('Z', '+00:00'))
            if close.tzinfo is None:
                raise ValueError()
            local = close.astimezone(ZoneInfo('America/Santo_Domingo'))
            if local.date() != actual or local.hour != ANGUILLA_HOURS[lot['id']] or local.minute != 0:
                raise ValueError()
        numbers = draw.get('numbers')
        if event['type'] != 'drawing.deleted':
            if not isinstance(numbers, list) or len(numbers) != 3 or any(not isinstance(n, str) or len(n) != 2 or not n.isascii() or not n.isdigit() for n in numbers):
                raise ValueError()
    except (KeyError, TypeError, ValueError):
        return None, 'invalid_result'
    return {'lottery_id': str(spec[0]), 'draw_name': spec[1], 'draw_date': actual.isoformat(),
            'numbers': numbers, 'extra': None, 'provider_lottery_id': str(lot['id']),
            'provider_drawing_id': str(draw['id']), 'provider_event_id': str(event['id']),
            'provider_event_created_at': timestamp.isoformat(), 'event_type': event['type']}, None
