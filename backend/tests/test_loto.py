"""Loto de Leidsa: validación, clave de escritura, tabla e importación."""
from datetime import date
from pathlib import Path
from unittest.mock import patch

import psycopg2
import pytest

import app
import db
from scripts import import_loto
from services import loto
from .test_sync_postgres import local_pg  # fixture compartida

KEY = 'clave-de-prueba-ñ-%41-larga'
HEADERS = {'X-Loto-Key': 'clave-de-prueba-%C3%B1-%2541-larga'}  # encodeURIComponent(KEY)
DRAW = {'date': '2026-12-30', 'numbers': ['34', '08', '16', '22', '25', '31'], 'mas': '03', 'super_mas': 13}
SAVED = {'date': '2026-12-30', 'numbers': ['08', '16', '22', '25', '31', '34'], 'mas': '03', 'super_mas': '13'}
URL = '/api/loto/draws'


@pytest.fixture(autouse=True)
def today(monkeypatch):
    monkeypatch.setattr('result_scope.business_date', lambda: date(2027, 1, 1))
    monkeypatch.setenv('LOTO_ADMIN_KEY', KEY)


@pytest.fixture
def web():
    return app.app.test_client()


@pytest.fixture
def table(local_pg):
    with db.get_connection() as conn, conn.cursor() as cur:
        cur.execute((Path(__file__).resolve().parents[1] / 'migrations/004_loto_draws.sql').read_text(encoding='utf8'))


@pytest.mark.parametrize('change,code', [
    ({'date': '2027-01-02'}, 'future_date'), ({'date': '2026-02-30'}, 'invalid_date'), ({'date': '20261230'}, 'invalid_date'),
    ({'date': None}, 'invalid_date'), ({'numbers': ['01'] * 6}, 'repeated_numbers'), ({'numbers': [1, 2, 3, 4, 5]}, 'invalid_numbers'),
    ({'numbers': [1, 2, 3, 4, 5, 41]}, 'invalid_numbers'), ({'numbers': [0, 2, 3, 4, 5, 6]}, 'invalid_numbers'),
    ({'numbers': [True, 2, 3, 4, 5, 6]}, 'invalid_numbers'), ({'numbers': [1.0, 2, 3, 4, 5, 6]}, 'invalid_numbers'),
    ({'numbers': '123456'}, 'invalid_numbers'), ({'mas': 13}, 'invalid_mas'), ({'super_mas': None}, 'invalid_super_mas')])
def test_invalid_draws_never_reach_the_database(web, change, code):
    with patch('services.loto.get_connection') as connect:
        response = web.post(URL, json={**DRAW, **change}, headers=HEADERS)
    assert (response.status_code, response.json) == (400, {'error': code})
    connect.assert_not_called()


@pytest.mark.parametrize('body', [b'', b'{', b'[]', b'null'])
def test_malformed_body(web, body):
    response = web.post(URL, data=body, content_type='application/json', headers=HEADERS)
    assert (response.status_code, response.json) == (400, {'error': 'invalid_body'})


def test_writes_require_the_key(web, monkeypatch):
    with patch('services.loto.get_connection') as connect:
        for headers in ({}, {'X-Loto-Key': 'otra'}):
            assert web.post(URL, json=DRAW, headers=headers).status_code == 401
            assert web.delete(URL + '/2026-12-30', headers=headers).status_code == 401
        for weak in ('', 'corta'):
            monkeypatch.setenv('LOTO_ADMIN_KEY', weak)
            assert web.post(URL, json=DRAW, headers={'X-Loto-Key': weak}).status_code == 503
            assert web.delete(URL + '/2026-12-30', headers={'X-Loto-Key': weak}).status_code == 503
    connect.assert_not_called()


def test_database_failure_is_reported_without_details(web):
    with patch('services.loto.get_connection', side_effect=RuntimeError('secreto')), \
         patch('db.get_connection', side_effect=RuntimeError('secreto')):
        for response in (web.get(URL), web.post(URL, json=DRAW, headers=HEADERS), web.delete(URL + '/2026-12-30', headers=HEADERS)):
            assert (response.status_code, response.json) == (503, {'error': 'database_unavailable'})


def test_save_correct_and_delete(web, table):
    assert web.get(URL).json == {'draws': []}
    created = web.post(URL, json=DRAW, headers=HEADERS)
    assert (created.status_code, created.json) == (201, {'status': 'created', 'draw': SAVED})
    fixed = {**DRAW, 'mas': 4}
    conflict = web.post(URL, json=fixed, headers=HEADERS)
    assert (conflict.status_code, conflict.json) == (409, {'status': 'exists', 'draw': SAVED})
    assert web.get(URL).json == {'draws': [SAVED]}
    replaced = web.post(URL, json={**fixed, 'replace': True}, headers=HEADERS)
    assert (replaced.status_code, replaced.json['draw']['mas']) == (200, '04')
    assert web.get(URL).json == {'draws': [{**SAVED, 'mas': '04'}]}
    assert web.delete(URL + '/2026-12-30', headers=HEADERS).status_code == 200
    assert web.delete(URL + '/2026-12-30', headers=HEADERS).status_code == 404
    assert web.delete(URL + '/ayer', headers=HEADERS).status_code == 400
    assert web.get(URL).json == {'draws': []}


@pytest.mark.parametrize('numbers', ['{1,2,3,4,5,41}', '{0,2,3,4,5,6}', '{1,1,3,4,5,6}', '{6,5,4,3,2,1}', '{1,2,3,4,5}',
                                     '{1,2,NULL,4,5,6}', '{}', '[0:5]={1,2,3,4,5,6}', '{{1,2,3},{4,5,6}}'])
def test_the_table_also_rejects_invalid_numbers(table, numbers):
    with pytest.raises(psycopg2.IntegrityError):
        with db.get_connection() as conn, conn.cursor() as cur:
            cur.execute("INSERT INTO loto_draws VALUES ('2026-12-30', %s, 1, 1, 'test')", (numbers,))


def test_import_is_repeatable_and_keeps_saved_draws(table, capsys):
    corrected = loto.parse_draw({**DRAW, 'mas': 9})
    loto.save_draw(corrected)
    with patch('scripts.import_loto.import_draws') as write:
        assert import_loto.main([]) == 0
        write.assert_not_called()
    assert import_loto.main(['--apply']) == 0
    draws = loto.list_draws()
    assert len(draws) == len(import_loto.load())
    assert next(d for d in draws if d['date'] == '2026-12-30')['mas'] == '09'
    capsys.readouterr()
    assert import_loto.main(['--apply']) == 0
    assert '"inserted": 0' in capsys.readouterr().out


def test_limit_returns_the_latest_draws_without_changing_the_normal_response(web, table):
    older = {**SAVED, 'date': '2026-12-26'}
    for draw in (SAVED, older):
        assert web.post(URL, json=draw, headers=HEADERS).status_code == 201
    assert web.get(URL).json == {'draws': [older, SAVED]}
    assert web.get(URL + '?limit=1').json == {'draws': [SAVED]}
    assert web.get(URL + '?limit=9').json == {'draws': [older, SAVED]}


@pytest.mark.parametrize('limit', ['', '0', '-1', 'a', '1.5', '99999'])
def test_invalid_limit(web, limit):
    with patch('services.loto.list_draws') as read:
        response = web.get(f'{URL}?limit={limit}')
    assert (response.status_code, response.json) == (400, {'error': 'invalid_limit'})
    read.assert_not_called()
