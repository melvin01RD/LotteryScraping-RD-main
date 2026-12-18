"""Cliente de lectura para eventos de EnLoteria."""
import os
import math
import random
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlparse

import requests
from dotenv import load_dotenv
from pathlib import Path

load_dotenv(Path(__file__).resolve().parents[1] / '.env')


class ProviderError(Exception):
    pass


class EnLoteriaClient:
    def __init__(self, token=None, url=None, session=None, sleep=time.sleep, jitter=random.uniform):
        self.token = token or os.getenv('ENLOTERIA_API_TOKEN', '')
        url = url or os.getenv('ENLOTERIA_API_URL', '')
        parsed = urlparse(url)
        if not self.token or parsed.scheme != 'https' or parsed.hostname != 'enloteria.com' or parsed.username or parsed.password or parsed.port not in (None, 443):
            raise ProviderError('Configuración del proveedor inválida')
        self.base = 'https://enloteria.com/api/v1'
        self.session = session or requests.Session()
        self.sleep = sleep
        self.jitter = jitter
        try:
            self.timeout = (float(os.getenv('ENLOTERIA_CONNECT_TIMEOUT', '3.05')),
                            float(os.getenv('ENLOTERIA_READ_TIMEOUT', '10')))
            if any(not math.isfinite(value) or value <= 0 or value > 60 for value in self.timeout):
                raise ValueError()
        except ValueError:
            raise ProviderError('Timeout del proveedor inválido') from None
        self.last_request = None

    def _get(self, path, params=None, etag=None):
        headers = {'Authorization': 'Bearer ' + self.token, 'Accept': 'application/json',
                   'User-Agent': 'LotteryScraping-RD/1.0 (+https://github.com/melvin01RD/LotteryScraping-RD-main)'}
        if etag:
            headers['If-None-Match'] = etag
        for attempt in range(3):
            if self.last_request is not None:
                delay = 1.05 - (time.monotonic() - self.last_request)
                if delay > 0:
                    self.sleep(delay)
            self.last_request = time.monotonic()
            try:
                response = self.session.get(self.base + path, params=params, headers=headers,
                                            timeout=self.timeout, allow_redirects=False)
            except requests.RequestException:
                if attempt == 2:
                    raise ProviderError('Fallo de conexión con el proveedor') from None
                self.sleep(2 ** attempt + self.jitter(0, 0.25))
                continue
            if response.status_code == 304:
                return None, response.headers.get('ETag', etag)
            if response.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                retry = response.headers.get('Retry-After')
                try:
                    wait = float(retry)
                except (ValueError, TypeError):
                    try:
                        wait = (parsedate_to_datetime(retry) - datetime.now(timezone.utc)).total_seconds()
                    except (ValueError, TypeError, OverflowError):
                        wait = 2 ** attempt + self.jitter(0, 0.25)
                if not math.isfinite(wait) or wait > 60:
                    raise ProviderError('Retry-After supera el máximo de espera')
                self.sleep(max(0, wait))
                continue
            if response.status_code != 200:
                raise ProviderError(f'El proveedor respondió HTTP {response.status_code}')
            try:
                data = response.json()
            except ValueError:
                raise ProviderError('JSON del proveedor inválido') from None
            if not isinstance(data, dict) or not isinstance(data.get('events'), list):
                raise ProviderError('Estructura del proveedor inválida')
            if any(not isinstance(event, dict) for event in data['events']):
                raise ProviderError('Evento del proveedor inválido')
            data['events'] = [event for event in data['events'] if event.get('test') is not True]
            return data, response.headers.get('ETag')

    def recent(self, etag=None):
        return self._get('/events/recent', etag=etag)

    def pages(self, *, cursor=None, since_time=None, max_pages=100):
        if (cursor is None) == (since_time is None):
            raise ValueError('Especifica cursor o since_time')
        seen = {str(cursor)} if cursor is not None else set()
        for _ in range(max_pages):
            params = {'limit': 500, 'since': cursor} if cursor is not None else {'limit': 500, 'since_time': since_time}
            data, _ = self._get('/events', params)
            if data is None or not isinstance(data.get('has_more'), bool):
                raise ProviderError('Paginación inválida')
            next_cursor = data.get('next_cursor')
            if next_cursor is not None and (isinstance(next_cursor, bool) or not isinstance(next_cursor, (str, int)) or not str(next_cursor)):
                raise ProviderError('Cursor inválido')
            if data['has_more'] and (next_cursor is None or str(next_cursor) in seen):
                raise ProviderError('Cursor ausente o repetido')
            if not data['has_more'] and next_cursor is None and (data['events'] or cursor is None):
                raise ProviderError('Cursor final ausente')
            yield data
            if not data['has_more']:
                return
            cursor = str(next_cursor)
            seen.add(cursor)
        raise ProviderError('Límite de páginas alcanzado')
