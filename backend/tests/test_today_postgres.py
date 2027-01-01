"""Conexiones, caché y antigüedad de /api/results/today."""
from datetime import date
from unittest.mock import patch

import psycopg2
import pytest

import app
import db
from .test_sync_postgres import local_pg, populated  # fixtures compartidas

CACHE = 'public, max-age=0, s-maxage=30, stale-while-revalidate=60'


@pytest.mark.parametrize('day,results', [(date(2027, 1, 1), 1), (date(2027, 1, 2), 0)])
def test_today_opens_and_closes_a_single_connection(populated, monkeypatch, day, results):
    monkeypatch.setattr('result_scope.business_date', lambda: day)
    # Desactivar el doble de lectura de conftest para consultar el esquema temporal.
    monkeypatch.setattr(app, 'get_results_by_date', db.get_results_by_date)
    opened = []
    connect = psycopg2.connect
    monkeypatch.setattr(db.psycopg2, 'connect', lambda *a, **k: opened.append(connect(*a, **k)) or opened[-1])
    response = app.app.test_client().get('/api/results/today')
    assert response.status_code == 200 and len(response.json['results']) == results
    assert response.json.get('latest_date') == (None if results else '2027-01-01')
    assert len(opened) == 1 and opened[0].closed


@pytest.mark.parametrize('path,day', [('today', '2027-01-01'), ('date/2027-01-01', '2027-01-01'), ('date/2026-12-31', '2026-12-31')])
def test_draw_date_is_iso(populated, monkeypatch, path, day):
    monkeypatch.setattr(app, 'get_results_by_date', db.get_results_by_date)
    results = app.app.test_client().get('/api/results/' + path).json['results']
    assert [row['draw_date'] for row in results] == [day]


def test_failed_read_does_not_poison_the_shared_connection(populated):
    with db.shared_connection():
        with pytest.raises(psycopg2.Error):
            with db.reading() as conn, conn.cursor() as cur:
                cur.execute('SELECT 1/0')
        assert db.get_latest_date() == '2027-01-01'


@pytest.mark.parametrize('minutes,status', [(16, 'fresh'), (44, 'fresh'), (46, 'stale')])
def test_results_are_stale_after_45_minutes(populated, minutes, status):
    with db.get_connection() as conn, conn.cursor() as cur:
        cur.execute("""INSERT INTO enloteria_sync_state(provider,last_synced_at)
                       VALUES ('enloteria', now()-make_interval(mins => %s))""", (minutes,))
    assert db.sync_info()[0] == status


def test_only_successful_today_is_cacheable(client):
    assert client.get('/api/results/today').headers['Cache-Control'] == CACHE
    today = app.business_date().isoformat()
    with patch('app.get_connection'):
        for path in ('/health', '/ready', '/api/results/config', '/api/results/date/2026-03-11',
                     '/api/results/date/' + today, '/loteria-nacional'):
            response = client.get(path)
            assert response.status_code == 200 and 'Cache-Control' not in response.headers, path
    with patch('app.get_results_by_date', side_effect=RuntimeError()):
        response = client.get('/api/results/today')
    assert response.status_code == 503 and 'Cache-Control' not in response.headers
    with patch('app.default_date', return_value=None):
        response = client.get('/api/results/today')
    assert response.status_code == 400 and 'Cache-Control' not in response.headers
