"""/api/stats/numbers y /api/results/search: validación, errores y consultas reales."""
from datetime import date, timedelta
import json
from unittest.mock import patch

import pytest

import app
import db
from .test_sync_postgres import local_pg, populated  # fixtures compartidas

STATS, SEARCH = '/api/stats/numbers', '/api/results/search'


@pytest.fixture
def web():
    return app.app.test_client()


@pytest.fixture
def rows(populated):
    """`populated` fija hoy en 2027-01-01 y deja [9,9,9] el 31/12 y [8,8,8] el 01/01."""
    def insert(*items):
        with db.get_connection() as conn, conn.cursor() as cur:
            for lottery_id, name, day, numbers in items:
                cur.execute('INSERT INTO lottery_results VALUES (%s,%s,%s,%s,null,%s)',
                            (lottery_id, name, day, json.dumps(numbers), 'legacy'))
    return insert


@pytest.mark.parametrize('query', ['?days=0', '?days=366', '?days=-1', '?days=abc', '?days=', '?days=1.5', '?days=٣'])
def test_stats_rejects_invalid_days(web, query):
    with patch('app.get_number_stats') as read:
        response = web.get(STATS + query)
    assert response.status_code == 400 and response.json == {'error': 'invalid_days'}
    read.assert_not_called()


@pytest.mark.parametrize('query', ['', '?numbers=', '?numbers=100', '?numbers=-1', '?numbers=a', '?numbers=1,2,3,4',
                                   '?numbers=1,', '?numbers=1;2', "?numbers=1'--", '?numbers=٣'])
def test_search_rejects_invalid_numbers(web, query):
    with patch('app.search_draws') as read:
        response = web.get(SEARCH + query)
    assert response.status_code == 400 and response.json == {'error': 'invalid_numbers'}
    read.assert_not_called()


def test_search_normalizes_zeros_and_repeated_numbers(web):
    with patch('app.search_draws', return_value={'total': 0}) as read:
        response = web.get(SEARCH + '?numbers=5,05,22')
    read.assert_called_once_with([5, 22])
    assert response.json['numbers'] == ['05', '22']


@pytest.mark.parametrize('url', [STATS, SEARCH + '?numbers=22'])
def test_database_failure_is_503_without_details(web, url):
    with patch('db.get_connection', side_effect=RuntimeError('host secreto')):
        response = web.get(url)
    assert response.status_code == 503 and response.json == {'error': 'database_unavailable'}


def test_stats_counts_the_hundred_numbers_within_the_period(web, rows):
    rows(('1', 'La Primera Día', '2026-12-03', [0, 5, 99]),      # primer día del período
         ('1', 'La Primera Día', '2026-12-02', [77, 77, 77]),    # un día antes
         ('1', 'La Primera Día', '2027-01-02', [76, 76, 76]),    # futuro
         ('2', 'Anguila Mañana', '2026-12-31', [75, 75, 75]),    # no es de ACTIVE_DRAWS
         ('16', 'Primera Noche', '2026-12-31', []))              # sin números: no cuenta
    data = web.get(STATS + '?days=30').json
    counts = {n['number']: n['count'] for n in data['numbers']}
    assert [n['number'] for n in data['numbers']] == [f'{n:02d}' for n in range(100)]
    assert {n: c for n, c in counts.items() if c} == {'00': 1, '05': 1, '99': 1, '09': 3, '08': 3}
    assert (data['days'], data['from'], data['to'], data['total_draws']) == (30, '2026-12-03', '2027-01-01', 3)
    assert web.get(STATS).json == data


def test_stats_period_starts_within_bounds_and_can_be_empty(web, rows, monkeypatch):
    monkeypatch.setattr('result_scope.business_date', lambda: date(2026, 1, 5))
    data = web.get(STATS).json
    assert (data['from'], data['to'], data['total_draws']) == ('2026-01-01', '2026-01-05', 0)
    assert len(data['numbers']) == 100 and not any(n['count'] for n in data['numbers'])


def test_search_needs_every_number_and_orders_by_date(web, rows):
    rows(('1', 'La Primera Día', '2026-03-14', [22, 15, 3]), ('3', 'La Suerte 12:30', '2026-05-01', [15, 0, 22]),
         ('1', 'La Primera Día', '2026-06-01', [22, 1, 2]), ('2', 'Anguila Mañana', '2026-06-02', [22, 15, 1]),
         ('1', 'La Primera Día', '2025-12-31', [22, 15, 1]))
    data = web.get(SEARCH + '?numbers=22,15').json
    assert [(r['draw_date'], r['lottery_id'], r['numbers']) for r in data['results']] == [
        ('2026-05-01', '3', [15, 0, 22]), ('2026-03-14', '1', [22, 15, 3])]
    assert (data['total'], data['from'], data['to']) == (2, '2026-01-01', '2027-01-01')
    assert web.get(SEARCH + '?numbers=22').json['total'] == 3
    assert web.get(SEARCH + '?numbers=0').json['total'] == 1
    empty = web.get(SEARCH + '?numbers=98').json
    assert (empty['total'], empty['results']) == (0, [])
    # 3 insertados dentro del período y 2 de `populated`, en 5 días distintos.
    assert all((d['searched_draws'], d['searched_days']) == (5, 5) for d in (data, empty))


def test_loto_is_active_but_excluded_from_stats_and_search(web, rows):
    loto = db.ACTIVE_DRAWS['19']  # Sigue siendo un sorteo activo.
    rows(('19', loto, '2026-12-31', [31, 32, 33, 34, 35, 36]), ('1', 'La Primera Día', '2026-12-31', [31, 50, 60]))
    assert '19' in {r['lottery_id'] for r in db.get_results_by_date('2026-12-31')}
    stats = web.get(STATS).json
    counts = {n['number']: n['count'] for n in stats['numbers']}
    assert (counts['31'], counts['32'], stats['total_draws']) == (1, 0, 3)  # 2 de `populated` + La Primera
    found = web.get(SEARCH + '?numbers=31').json
    assert (found['total'], [r['lottery_id'] for r in found['results']]) == (1, ['1'])
    assert web.get(SEARCH + '?numbers=32').json['total'] == 0
    assert (found['searched_draws'], found['searched_days']) == (3, 2)  # Dos sorteos el mismo día.


def test_search_returns_fifty_rows_with_the_real_total(web, rows):
    rows(*[('1', 'La Primera Día', date(2026, 2, 1) + timedelta(days=i), [42, 1, 2]) for i in range(60)])
    data = web.get(SEARCH + '?numbers=42').json
    assert (data['total'], len(data['results']), data['limit']) == (60, 50, 50)
    assert data['results'][0]['draw_date'] == '2026-04-01'


@pytest.mark.parametrize('call', [lambda: db.get_number_stats(30), lambda: db.search_draws([8])])
def test_reads_respect_the_public_table_and_the_time_limit(rows, monkeypatch, call):
    with patch('db.limit_statement_time', wraps=db.limit_statement_time) as limit:
        for enabled in ('true', 'false'):
            monkeypatch.setenv('ENLOTERIA_READ_ENABLED', enabled)
            with patch('db.public_table', wraps=db.public_table) as table:
                assert call()
            table.assert_called_once()
    assert limit.call_count == 2
