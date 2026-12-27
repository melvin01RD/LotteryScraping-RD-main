"""Prueba opcional con PostgreSQL local exclusivo de QA (LOTTERY_TEST_DSN)."""
import os
from uuid import uuid4
from pathlib import Path
import psycopg2
from datetime import date
from unittest.mock import Mock
import pytest
import db
from services.sync import synchronize
from services.enloteria_client import ProviderError


def event(i, kind='published', first='00'):
    return {'id': str(i), 'type': 'drawing.'+kind, 'created_at': f'2027-01-01T04:0{i}:00Z',
            'data': {'lottery': {'id':0,'slug':'gana-mas','company':'Lotería Nacional','country':'DO'},
                     'drawing': {'id':1,'date':'2027-01-01','numbers':[first,'01','09']}}}


@pytest.fixture
def local_pg(monkeypatch):
    dsn = os.getenv('LOTTERY_TEST_DSN')
    if not dsn:
        pytest.skip('Se requiere LOTTERY_TEST_DSN local')
    assert psycopg2.extensions.parse_dsn(dsn)['host'] == '127.0.0.1'
    schema = 'sync_test_' + uuid4().hex
    conn = psycopg2.connect(dsn)
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute('CREATE SCHEMA ' + schema)
        try:
            monkeypatch.setattr(db, 'DATABASE_URL', psycopg2.extensions.make_dsn(
                dsn, options='-csearch_path=' + schema))
            yield
        finally:
            cur.execute('DROP SCHEMA ' + schema + ' CASCADE')
    conn.close()


@pytest.fixture
def populated(local_pg, monkeypatch):
    monkeypatch.setenv('ENLOTERIA_READ_ENABLED','true')
    monkeypatch.setattr('result_scope.business_date', lambda: date(2027,1,1))
    with db.get_connection() as conn, conn.cursor() as cur:
        cur.execute("""CREATE TABLE lottery_results(lottery_id text,draw_name text,
                    draw_date date,numbers jsonb,extra text,source text);
                    INSERT INTO lottery_results VALUES
                    ('9','Gana Más','2026-12-31','[9,9,9]',null,'legacy'),
                    ('9','Gana Más','2027-01-01','[8,8,8]',null,'legacy')""")
        for name in ('002_enloteria.sql','003_public_results.sql'):
            cur.execute((Path(__file__).resolve().parents[1]/'migrations'/name).read_text(encoding='utf8'))


def test_sync(populated, monkeypatch):
    client = Mock()
    def run(*events):
        client.pages.return_value = [{'events': events}]
        return synchronize(client)
    def today():
        return db.get_results_by_date('2027-01-01')
    assert run(event(1),event(1))['duplicate']==1
    assert today()[0]['numbers']==[0,1,9]
    run(event(3,'updated','99'), event(2))
    assert today()[0]['numbers']==[99,1,9]
    assert db.get_results_by_date('2026-12-31')[0]['numbers']==[9,9,9]
    before = db.sync_info()
    assert before[0]=='fresh'
    def broken():
        yield {'events':[event(4,'deleted')]}
        raise ProviderError('offline')
    client.pages.return_value=broken()
    with pytest.raises(ProviderError):
        synchronize(client)
    assert db.sync_info()==before and today()[0]['numbers']==[99,1,9]
    # Fallo después de la primera escritura: ni el lote ni la marca deben persistir.
    with db.get_connection() as conn, conn.cursor() as cur:
        cur.execute("ALTER TABLE enloteria_events ADD CHECK (event_id <> '5')")
    with pytest.raises(psycopg2.errors.CheckViolation):
        run(event(4,'deleted'), event(5))
    assert db.sync_info()==before and today()[0]['numbers']==[99,1,9]
    run(event(4,'deleted'))
    assert not today()
    assert run(event(1))['duplicate']==1 and not today()
    monkeypatch.setenv('ENLOTERIA_READ_ENABLED','false')
    assert today()[0]['numbers']==[8,8,8]


def test_concurrent_workers(populated):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    barrier = Barrier(2, timeout=6)

    def pages(**kwargs):
        barrier.wait()
        return [{'events': [event(1)]}]

    def run(_):
        provider = Mock()
        provider.pages.side_effect = pages
        return synchronize(provider)

    with ThreadPoolExecutor(max_workers=2) as pool:
        reports = list(pool.map(run, range(2)))
    assert sum(r.get('skipped_concurrent', 0) for r in reports) == 1
    assert sum(r.get('drawing.published', 0) for r in reports) == 1
    with db.get_connection() as conn, conn.cursor() as cur:
        cur.execute('SELECT count(*) AS n FROM enloteria_events')
        assert cur.fetchone()['n'] == 1


def test_aging_resume_and_backfill(populated):
    from datetime import datetime, timedelta
    provider = Mock()
    old = event(1)
    old['data']['drawing']['date'] = '2025-12-31'
    provider.pages.return_value = [{'events': [old, event(2)]}]
    assert synchronize(provider)['before_start'] == 1
    with db.get_connection() as conn, conn.cursor() as cur:
        cur.execute("UPDATE enloteria_sync_state SET last_synced_at=now()-interval '2 days'")
    state, marker = db.sync_info()
    assert state == 'stale'
    provider.pages.return_value = [{'events':[event(2), event(3,'updated','98')]}]
    assert synchronize(provider)['duplicate'] == 1
    start = datetime.fromisoformat(provider.pages.call_args.kwargs['since_time'])
    assert start == datetime.fromisoformat(marker) - timedelta(minutes=15)
    assert db.sync_info()[0] == 'fresh'
    assert db.get_results_by_date('2027-01-01')[0]['numbers']==[98,1,9]


def test_year_rollover_with_flask(populated, monkeypatch):
    import app
    # Desactivar el doble de lectura de conftest para consultar el esquema temporal.
    monkeypatch.setattr(app, "get_results_by_date", db.get_results_by_date)
    day = [date(2026,12,31)]
    monkeypatch.setattr('result_scope.business_date', lambda:day[0])
    client = app.app.test_client()
    provider = Mock()
    provider.pages.return_value = [{'events':[event(1)]}]
    assert client.get('/api/results/today').json['date']=='2026-12-31'
    assert client.get('/api/results/date/2027-01-01').status_code==400
    # Con fecha de mañana queda en cuarentena y se recupera al llegar el día.
    assert synchronize(provider)['rejected'] == 1
    assert not db.get_results_by_date('2027-01-01')
    provider.pages.return_value = [{'events':[]}]
    day[0] = date(2027,1,1)
    assert synchronize(provider)['recovered'] == 1
    current = client.get('/api/results/today').json
    assert current['date']=='2027-01-01' and current['refresh_status']=='fresh'
    assert current['results'][0]['numbers']==[0,1,9]
    assert client.get('/api/results/date/2026-12-31').json['results'][0]['numbers']==[9,9,9]
    assert client.get('/api/results/date/2027-01-02').status_code==400


def test_history_protection_and_view_rollback(populated, monkeypatch):
    monkeypatch.setattr(db, 'business_date', lambda: date(2030,1,1))
    assert db.archive_and_cleanup()['deleted'] == 0
    monkeypatch.setenv('ENLOTERIA_READ_ENABLED','false')
    with db.get_connection() as conn, conn.cursor() as cur:
        migrations = Path(__file__).resolve().parents[1]/'migrations'
        cur.execute((migrations/'003_public_results_rollback.sql').read_text(encoding='utf8'))
        cur.execute("SELECT to_regclass('public_draw_results') AS name")
        assert cur.fetchone()['name'] is None
        cur.execute((migrations/'003_public_results.sql').read_text(encoding='utf8'))
    assert db.get_results_by_date('2026-12-31')[0]['numbers']==[9,9,9]


def test_watch_resumes_after_failure(populated, monkeypatch, capsys):
    from scripts import sync_enloteria as cli
    import sys
    provider = Mock()
    provider.pages.side_effect = [ProviderError('sensitive text'), [{'events':[event(1)]}]]
    monkeypatch.setattr(cli,'EnLoteriaClient',lambda:provider)
    monkeypatch.setattr(sys,'argv',['sync_enloteria.py','--apply','--watch'])
    sleeps = []
    def sleep(seconds):
        sleeps.append(seconds)
        if len(sleeps)==2:
            raise KeyboardInterrupt
    monkeypatch.setattr(cli.time,'sleep',sleep)
    with pytest.raises(KeyboardInterrupt):
        cli.main()
    assert sleeps == [300,300]
    assert db.get_results_by_date('2027-01-01')[0]['numbers']==[0,1,9]
    assert 'sensitive text' not in capsys.readouterr().err


def test_dry_run_does_not_write(populated, monkeypatch):
    import sys
    from scripts import sync_enloteria as cli
    provider = Mock()
    provider.pages.return_value = [{'events':[event(1)]}]
    monkeypatch.setattr(cli,'EnLoteriaClient',lambda:provider)
    monkeypatch.setattr(sys,'argv',['sync_enloteria.py','--dry-run'])
    assert cli.main()==0
    assert db.sync_info()==('unknown',None)
    assert db.get_results_by_date('2027-01-01')[0]['numbers']==[8,8,8]


def test_backfill_is_idempotent_and_visible_without_advancing_worker(populated):
    from scripts.backfill_enloteria import collect, save_batch
    provider = Mock()
    provider.pages.return_value = [{'events': [event(1), event(2)]}]
    counts, rows = collect(provider, date(2027, 1, 1), date(2027, 1, 1))
    assert counts['mapped'] == 2
    assert save_batch(rows)['drawing.published'] == 2
    assert save_batch(rows)['duplicate'] == 2
    assert db.get_results_by_date('2027-01-01')[0]['numbers'] == [0, 1, 9]
    assert db.sync_info() == ('unknown', None)


def test_equal_timestamp_events_have_deterministic_order(populated):
    provider = Mock()
    later_id = event(2, 'updated', '22')
    earlier_id = event(1, 'updated', '11')
    earlier_id['created_at'] = later_id['created_at']
    provider.pages.return_value = [{'events': [later_id, earlier_id]}]
    counts = synchronize(provider)
    assert counts['older'] == 1
    assert db.get_results_by_date('2027-01-01')[0]['numbers'] == [22, 1, 9]


def test_provider_cursor_commits_and_resumes_atomically(populated):
    provider = Mock()
    provider.pages.return_value = [{'events': [event(1)], 'next_cursor': 'cursor-1'}]
    assert synchronize(provider)['drawing.published'] == 1
    assert 'since_time' in provider.pages.call_args.kwargs
    with db.get_connection() as connection, connection.cursor() as cur:
        cur.execute("SELECT synchronization_cursor,last_synced_at FROM enloteria_sync_state WHERE provider='enloteria'")
        state = cur.fetchone()
    assert state['synchronization_cursor'] == 'cursor-1'
    provider.pages.return_value = [{'events': [event(1)], 'next_cursor': 'cursor-2'}]
    assert synchronize(provider)['duplicate'] == 1
    assert provider.pages.call_args.kwargs == {'cursor': 'cursor-1'}
    with db.get_connection() as connection, connection.cursor() as cur:
        cur.execute("SELECT synchronization_cursor,last_synced_at FROM enloteria_sync_state WHERE provider='enloteria'")
        saved = cur.fetchone()
    assert saved['synchronization_cursor'] == 'cursor-2'
    def incomplete(**_):
        yield {'events': [event(2, 'updated', '44')], 'next_cursor': 'cursor-3'}
        raise ProviderError('offline')
    provider.pages.side_effect = incomplete
    with pytest.raises(ProviderError):
        synchronize(provider)
    with db.get_connection() as connection, connection.cursor() as cur:
        cur.execute("SELECT synchronization_cursor,last_synced_at FROM enloteria_sync_state WHERE provider='enloteria'")
        assert cur.fetchone() == saved
    assert db.get_results_by_date('2027-01-01')[0]['numbers'] == [0, 1, 9]


@pytest.mark.parametrize('failure', ['timeout', '429', '500'])
def test_provider_failure_keeps_committed_cursor_and_results(populated, failure):
    import requests
    from services.enloteria_client import EnLoteriaClient
    from .test_enloteria_services import response

    initial = Mock()
    initial.pages.return_value = [{'events': [event(1)], 'next_cursor': 'cursor-1'}]
    synchronize(initial)
    with db.get_connection() as connection, connection.cursor() as cur:
        cur.execute("SELECT synchronization_cursor,last_synced_at FROM enloteria_sync_state WHERE provider='enloteria'")
        saved = cur.fetchone()
    session = Mock()
    session.get.side_effect = ([requests.Timeout()] * 3 if failure == 'timeout' else
                               [response(int(failure), headers={'Retry-After': '0'}) for _ in range(3)])
    provider = EnLoteriaClient('test-token', 'https://enloteria.com/api/v1', session=session,
                               sleep=lambda _: None, jitter=lambda *_: 0)
    with pytest.raises(ProviderError):
        synchronize(provider)
    assert session.get.call_count == 3
    with db.get_connection() as connection, connection.cursor() as cur:
        cur.execute("SELECT synchronization_cursor,last_synced_at FROM enloteria_sync_state WHERE provider='enloteria'")
        assert cur.fetchone() == saved
    assert db.get_results_by_date('2027-01-01')[0]['numbers'] == [0, 1, 9]


def test_bad_event_is_quarantined_without_blocking_the_batch(populated):
    broken = event(2)
    broken['data']['drawing']['numbers'] = ['1', '2']
    odd = {'id': '7', 'type': 'drawing.published', 'data': 'texto\x00 inesperado'}
    provider = Mock()
    provider.pages.return_value = [{'events': [broken, odd, event(1)], 'next_cursor': 'c1'}]
    report = synchronize(provider)
    assert report['rejected'] == 2 and report['drawing.published'] == 1
    assert db.get_results_by_date('2027-01-01')[0]['numbers'] == [0, 1, 9]
    # El marcador avanza y la alerta no se repite por el mismo evento.
    provider.pages.return_value = [{'events': [broken], 'next_cursor': 'c2'}]
    assert 'rejected' not in synchronize(provider)
    assert provider.pages.call_args.kwargs == {'cursor': 'c1'}
    # El proveedor reenvía corregido el mismo identificador.
    provider.pages.return_value = [{'events': [event(2, 'updated', '55')], 'next_cursor': 'c3'}]
    assert synchronize(provider)['drawing.updated'] == 1
    assert db.get_results_by_date('2027-01-01')[0]['numbers'] == [55, 1, 9]


def test_event_without_id_is_quarantined_once(populated):
    nameless = event(1)
    del nameless['id']
    provider = Mock()
    provider.pages.return_value = [{'events': [nameless]}]
    assert synchronize(provider)['rejected'] == 1
    assert 'rejected' not in synchronize(provider)


def test_latest_date(populated, monkeypatch):
    monkeypatch.setattr('db.bounds', lambda: (date(2026,1,1), date(2026,12,31)))
    assert db.get_latest_date() == '2026-12-31'
