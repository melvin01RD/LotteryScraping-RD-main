"""Sincronización programada con Vercel Schedules (función privada, sin URL pública).

El servicio `sync` de vercel.json sirve esta app y solo el programador de Vercel puede
invocarla. La lógica está en services/sync.py, la misma que usa GitHub Actions de respaldo.
"""
import json
import os
import sys
import time

import requests
from flask import Flask, request

from services.enloteria_client import EnLoteriaClient, ProviderError
from services.sync import synchronize

# Vercel corta la función a los 300 s (maxDuration, máximo de Hobby); el resto es para guardar.
DOWNLOAD_BUDGET = 200

app = Flask(__name__)


class TimeLimitedSession(requests.Session):
    """Corta la descarga antes de que Vercel corte la función sin explicar el motivo."""

    def __init__(self, seconds=DOWNLOAD_BUDGET):
        super().__init__()
        self.deadline = time.monotonic() + seconds

    def check(self, wait=0):
        if time.monotonic() + wait >= self.deadline:
            raise ProviderError('Tiempo de descarga agotado')

    def get(self, *args, **kwargs):
        self.check()
        return super().get(*args, **kwargs)

    def sleep(self, seconds):
        self.check(seconds)
        time.sleep(seconds)


def log(status, stream=None, **fields):
    print(json.dumps({'job': 'enloteria-sync', 'status': status, **fields}, ensure_ascii=False),
          file=stream or sys.stdout, flush=True)


@app.route('/', defaults={'path': ''}, methods=['GET', 'POST'])
@app.route('/<path:path>', methods=['GET', 'POST'])
def run(path):
    """El código de respuesta marca la ejecución en el historial; Vercel no la reintenta."""
    if request.headers.get('ce-type') != 'com.vercel.schedule.v1beta':
        return {'status': 'not_a_schedule'}, 400
    execution = {'execution_id': request.headers.get('ce-id')}
    if os.getenv('VERCEL_ENV') != 'production':
        log('skipped', reason='not_production', **execution)
        return {'status': 'skipped'}
    if os.getenv('ENLOTERIA_SCHEDULE_ENABLED') != 'true':
        log('skipped', reason='disabled', **execution)
        return {'status': 'skipped'}
    started = time.monotonic()
    try:
        session = TimeLimitedSession()
        report = synchronize(EnLoteriaClient(session=session, sleep=session.sleep))
    except Exception as exc:
        # Solo ProviderError lleva textos propios; el mensaje de otros errores podría incluir datos.
        error = type(exc).__name__ + (f': {exc}' if isinstance(exc, ProviderError) else '')
        log('failed', sys.stderr, error=error, seconds=round(time.monotonic() - started, 1), **execution)
        return {'status': 'failed'}, 500
    execution['seconds'] = round(time.monotonic() - started, 1)
    if report.get('rejected'):
        # Los datos válidos ya están guardados; el 500 hace visible la alerta.
        log('rejected', sys.stderr, report=report, **execution)
        return {'status': 'rejected'}, 500
    log('ok', report=report, **execution)
    return {'status': 'ok'}
