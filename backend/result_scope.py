"""Alcance público de resultados; el catálogo histórico no se modifica."""
import os
from datetime import date, datetime
from zoneinfo import ZoneInfo

RESULTS_YEAR = int(os.getenv('RESULTS_YEAR', '2026'))
RESULTS_COUNTRY = os.getenv('RESULTS_COUNTRY', 'DO').upper()
if RESULTS_COUNTRY != 'DO':
    raise ValueError('RESULTS_COUNTRY debe ser DO')
ACTIVE_DRAWS = {'1': 'La Primera Día', '3': 'La Suerte 12:30', '5': 'Quiniela Real',
                '7': 'Quiniela LoteDom', '9': 'Gana Más', '10': 'La Suerte 18:00',
                '12': 'Quiniela Loteka', '13': 'Lotería Nacional', '15': 'Quiniela Leidsa',
                '16': 'Primera Noche', '19': 'Loto - Super Loto Más'}

def business_date():
    return datetime.now(ZoneInfo('America/Santo_Domingo')).date()

def bounds(today=None):
    today = today or business_date()
    return date(RESULTS_YEAR, 1, 1), min(today, date(RESULTS_YEAR, 12, 31))

def allowed_date(value, today=None):
    minimum, maximum = bounds(today)
    return minimum <= value <= maximum

def default_date(today=None):
    minimum, maximum = bounds(today)
    return maximum if maximum >= minimum else None
