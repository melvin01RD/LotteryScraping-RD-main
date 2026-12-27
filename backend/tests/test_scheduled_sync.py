"""Sincronización programada de Vercel: condiciones, registros y concurrencia."""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from unittest.mock import Mock

import psycopg2
import pytest

import db
import scheduled_sync
from services.enloteria_client import EnLoteriaClient, ProviderError
from .test_enloteria_services import response
from .test_sync_postgres import event, local_pg, populated  # fixtures compartidas

HEADERS = {'ce-type': 'com.vercel.schedule.v1beta', 'ce-id': 'schx_1'}


def fire(headers=HEADERS):
    return scheduled_sync.app.test_client().post('/', headers=headers).status_code


@pytest.fixture
def production(monkeypatch):
    monkeypatch.setenv('VERCEL_ENV', 'production')
    monkeypatch.setenv('ENLOTERIA_SCHEDULE_ENABLED', 'true')
    monkeypatch.setenv('ENLOTERIA_API_TOKEN', 'token-secreto')
    monkeypatch.setenv('ENLOTERIA_API_URL', 'https://enloteria.com/api/v1')


@pytest.fixture
def untouched(monkeypatch):
    """Ni la base ni el proveedor deben recibir una sola llamada."""
    connect, http = Mock(), Mock()
    monkeypatch.setattr(psycopg2, 'connect', connect)
    monkeypatch.setattr('requests.sessions.Session.request', http)
    yield
    connect.assert_not_called()
    http.assert_not_called()


def provider(monkeypatch, *pages):
    """Respuestas HTTP del proveedor; el cliente y la ingesta son los reales."""
    get = Mock(side_effect=list(pages))
    monkeypatch.setattr('requests.sessions.Session.get', get)
    monkeypatch.setattr(scheduled_sync.time, 'sleep', lambda _: None)
    return get


def page(*events, cursor='c1'):
    return response(200, {'events': list(events), 'has_more': False, 'next_cursor': cursor})


def state():
    with db.get_connection() as conn, conn.cursor() as cur:
        cur.execute("""SELECT synchronization_cursor AS cursor,
                       (SELECT count(*) FROM enloteria_events) AS events,
                       (SELECT count(*) FROM enloteria_results) AS results
                       FROM enloteria_sync_state WHERE provider='enloteria'""")
        row = cur.fetchone()
        return row and tuple(row.values())


def entry(text):
    return json.loads(text.strip().splitlines()[-1])


@pytest.mark.parametrize('value', [None, '', 'false', 'True', 'TRUE', '1', ' true'])
def test_switch_requires_the_exact_value(production, untouched, monkeypatch, capsys, value):
    if value is None:
        monkeypatch.delenv('ENLOTERIA_SCHEDULE_ENABLED')
    else:
        monkeypatch.setenv('ENLOTERIA_SCHEDULE_ENABLED', value)
    assert fire() == 200
    assert entry(capsys.readouterr().out)['reason'] == 'disabled'


@pytest.mark.parametrize('environment', [None, 'preview', 'development'])
def test_only_production_connects(production, untouched, monkeypatch, capsys, environment):
    if environment is None:
        monkeypatch.delenv('VERCEL_ENV')
    else:
        monkeypatch.setenv('VERCEL_ENV', environment)
    assert fire() == 200
    assert entry(capsys.readouterr().out)['reason'] == 'not_production'


def test_only_accepts_schedule_runs(production, untouched):
    assert fire(headers={}) == 400


def test_successful_run(production, populated, monkeypatch, capsys):
    provider(monkeypatch, page(event(1)))
    assert fire() == 200
    line = entry(capsys.readouterr().out)
    assert line['status'] == 'ok' and line['execution_id'] == 'schx_1'
    assert line['report']['drawing.published'] == 1
    assert db.get_results_by_date('2027-01-01')[0]['numbers'] == [0, 1, 9]
    assert state() == ('c1', 1, 1)


def test_rejected_event_is_reported_and_valid_data_is_kept(production, populated, monkeypatch, capsys):
    broken = event(2)
    broken['data']['drawing']['numbers'] = ['1', '2']
    provider(monkeypatch, page(broken, event(1)))
    assert fire() == 500
    line = entry(capsys.readouterr().err)
    assert line['status'] == 'rejected' and line['report']['rejected'] == 1
    assert state() == ('c1', 2, 1)


def test_provider_failure_keeps_the_cursor(production, populated, monkeypatch, capsys):
    provider(monkeypatch, page(event(1)), *[response(500, headers={'Retry-After': '0'})] * 3)
    assert fire() == 200
    before = state()
    capsys.readouterr()
    assert fire() == 500
    output = capsys.readouterr()
    assert entry(output.err)['error'] == 'ProviderError: El proveedor respondió HTTP 500'
    assert 'token-secreto' not in output.err + output.out
    assert state() == before == ('c1', 1, 1)


def test_unexpected_error_does_not_expose_its_message(production, monkeypatch, capsys):
    secret = 'postgresql://usuario:clave@host/base'
    monkeypatch.setattr(scheduled_sync, 'synchronize', Mock(side_effect=RuntimeError(secret)))
    assert fire() == 500
    output = capsys.readouterr()
    assert entry(output.err)['error'] == 'RuntimeError'
    assert 'clave' not in output.err + output.out


@pytest.mark.parametrize('second', ['schedule', 'github'])
def test_simultaneous_runs_do_not_duplicate(production, populated, monkeypatch, capsys, second):
    """Dos programadas a la vez, y una programada a la vez que GitHub Actions."""
    from scripts import sync_enloteria as cli
    # El último ciclo confirmado dejó c1; ambas parten de ahí y descargan a la vez.
    provider(monkeypatch, page(event(1)))
    assert fire() == 200
    barrier = Barrier(2, timeout=10)

    def get(*_, params, **__):
        assert params['since'] == 'c1'
        barrier.wait()
        return page(event(1), event(2, 'updated', '55'), cursor='c2')

    monkeypatch.setattr('requests.sessions.Session.get', get)
    monkeypatch.setattr(sys, 'argv', ['sync_enloteria.py', '--apply', '--days', '7'])
    capsys.readouterr()
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(fire)
        other = pool.submit(fire if second == 'schedule' else cli.main)
        assert first.result() == 200
        assert other.result() == (200 if second == 'schedule' else 0)
    output = capsys.readouterr().out
    assert output.count('"skipped_concurrent": 1') == 1 and output.count('"drawing.updated": 1') == 1
    assert state() == ('c2', 2, 1)
    assert db.get_results_by_date('2027-01-01')[0]['numbers'] == [55, 1, 9]


def test_slow_run_cannot_move_the_cursor_back(production, populated, monkeypatch, capsys):
    """Una ejecución lenta termina después de otra más nueva: no debe escribir."""
    provider(monkeypatch, page(event(1)))
    assert fire() == 200
    statuses = []

    def slow(*_, **__):
        monkeypatch.setattr('requests.sessions.Session.get',
                            lambda *_, **__: page(event(2, 'updated', '55'), cursor='c3'))
        statuses.append(fire())
        return page(event(2, 'updated', '55'), cursor='c2')

    monkeypatch.setattr('requests.sessions.Session.get', slow)
    assert fire() == 200 and statuses == [200]
    assert entry(capsys.readouterr().out)['report'] == {'skipped_concurrent': 1}
    assert state() == ('c3', 2, 1)


def test_download_stops_within_its_budget(monkeypatch):
    clock = [0.0]
    monkeypatch.setattr(scheduled_sync.time, 'monotonic', lambda: clock[0])
    monkeypatch.setattr(scheduled_sync.time, 'sleep', lambda s: clock.__setitem__(0, clock[0] + s))
    session = scheduled_sync.TimeLimitedSession()

    def busy(*_, **__):
        clock[0] += 10  # lectura lenta y el proveedor pide esperar 60 s
        return response(503, headers={'Retry-After': '60'})

    monkeypatch.setattr('requests.sessions.Session.get', busy)
    client = EnLoteriaClient('t', 'https://enloteria.com/api/v1', session=session, sleep=session.sleep)
    with pytest.raises(ProviderError):
        while True:
            try:
                client._get('/events')
            except ProviderError as exc:
                if 'agotado' in str(exc):
                    raise
    assert clock[0] <= scheduled_sync.DOWNLOAD_BUDGET + 10


def test_vercel_json_declares_a_private_fifteen_minute_schedule():
    config = json.loads((Path(__file__).resolve().parents[2] / 'vercel.json').read_text(encoding='utf8'))
    # La función se llama como el framework: comprobado con `vercel build`.
    assert config['schedules'] == {'enloteria-sync': {
        'schedule': '*/15 * * * *', 'service': 'sync', 'function': 'flask'}}
    options = config['services']['sync']['functions']['scheduled_sync.py']
    assert options['experimentalTriggers'] == [{'type': 'schedule/v1beta'}]
    assert scheduled_sync.DOWNLOAD_BUDGET < options['maxDuration'] <= 300
    # Ninguna ruta pública ni enlace entre servicios llega a él.
    assert all(rule['destination']['service'] == 'web' for rule in config['rewrites'])
    assert [b['service'] for b in config['services']['web']['bindings']] == ['flask']
