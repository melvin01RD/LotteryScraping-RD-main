"""Comprueba la API de prueba sin guardar resultados ni mostrar credenciales."""
import json
import os
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import requests
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / '.env')


def main():
    token = os.getenv('ENLOTERIA_API_TOKEN', '').strip()
    base_url = os.getenv('ENLOTERIA_API_URL', '').strip()
    print('ENLOTERIA_API_TOKEN:', 'configurada' if token else 'ausente')
    print('ENLOTERIA_API_URL:', 'configurada' if base_url else 'ausente')
    if not token or not base_url:
        print('Error: faltan variables de configuración.')
        return 1
    parsed = urlparse(base_url)
    if parsed.scheme != 'https' or parsed.hostname != 'enloteria.com' or parsed.username or parsed.password or parsed.port not in (None, 443):
        print('Error: ENLOTERIA_API_URL debe apuntar a https://enloteria.com.')
        return 1

    started = time.monotonic()
    try:
        response = requests.get(
            'https://enloteria.com/api/v1/events/recent',
            params={'test': '1'},
            headers={'Authorization': f'Bearer {token}', 'Accept': 'application/json',
                     'User-Agent': 'LotteryScraping-RD/1.0 (+https://github.com/melvin01RD/LotteryScraping-RD-main)'},
            timeout=10, allow_redirects=False,
        )
    except requests.Timeout:
        print('Error: tiempo de espera agotado (10 segundos).')
        return 1
    except requests.ConnectionError:
        print('Error: no se pudo establecer la conexión HTTPS.')
        return 1
    except requests.RequestException:
        print('Error: no se pudo completar la petición HTTPS.')
        return 1

    print('HTTP:', response.status_code)
    print('Tiempo_ms:', round((time.monotonic() - started) * 1000))
    for name in ('ETag', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'Retry-After'):
        print(f'{name}:', response.headers.get(name, 'no presente').replace(token, '[REDACTADO]'))
    if response.status_code != 200:
        messages = {400: 'Petición inválida', 401: 'Autenticación rechazada',
                    403: 'Acceso prohibido', 429: 'Límite de solicitudes alcanzado'}
        print('Error:', messages.get(response.status_code, 'Respuesta HTTP inesperada'))
        try:
            body = response.json()
            if isinstance(body, dict):
                for key in ('message', 'error'):
                    value = body.get(key)
                    if isinstance(value, str):
                        print(f'{key}:', value.replace(token, '[REDACTADO]')[:500])
        except ValueError:
            pass
        return 1

    try:
        payload = response.json()
    except ValueError:
        print('Error: respuesta JSON inválida.')
        return 1
    required = ('events', 'has_more', 'next_cursor', 'server_time')
    if not isinstance(payload, dict) or any(key not in payload for key in required) or not isinstance(payload['events'], list) or not isinstance(payload['has_more'], bool):
        print('Error: estructura raíz inválida o incompleta.')
        return 1
    print('Campos raíz:', ', '.join(required))
    synthetic = next((event for event in payload['events'] if isinstance(event, dict) and event.get('test') is True), None)
    if synthetic is None:
        print('Error: no se encontró un evento con test=true.')
        return 1
    data = synthetic.get('data')
    drawing = data.get('drawing') if isinstance(data, dict) else None
    lottery = data.get('lottery') if isinstance(data, dict) else None
    fields = ('id', 'type', 'created_at', 'api_version', 'test')
    if (any(key not in synthetic for key in fields) or not isinstance(lottery, dict)
            or not isinstance(drawing, dict) or not isinstance(drawing.get('numbers'), list)):
        print('Error: estructura del evento sintético incompleta.')
        return 1
    # Only include documented fields; no response headers, token, or real events.
    event = {key: synthetic[key] for key in fields}
    event['data'] = {
        'lottery': {key: lottery[key] for key in ('id', 'slug', 'name', 'country', 'company', 'url') if key in lottery},
        'drawing': {key: drawing[key] for key in ('id', 'date', 'numbers', 'closes_at') if key in drawing},
    }
    print('Evento sintético:')
    print(json.dumps(event, ensure_ascii=False, indent=2).replace(token, '[REDACTADO]'))
    print('Validación: estructura y test=true correctos.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
