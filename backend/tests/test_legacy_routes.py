"""Contrato de las rutas antiguas: mismas URLs, códigos y formato, siempre desde la base."""
from unittest.mock import patch

import pytest

import app
from result_scope import ACTIVE_DRAWS

ROWS = [{'lottery_id': key, 'draw_name': name, 'numbers': [0, 7, int(key)]}
        for key, name in ACTIVE_DRAWS.items()]
ROWS.append({'lottery_id': '2', 'draw_name': 'Anguila Mañana', 'numbers': [1, 2, 3]})

ROUTES = {
    '/loteria-gana-mas': [9], '/loteria-primera': [1, 16], '/loteria-primera-12am': [1],
    '/loteria-primera-noche': [16], '/loteria-la-suerte': [3, 10], '/loteria-la-suerte-12am': [3],
    '/loteria-la-suerte-tarde': [10], '/loteria-lotedom': [7], '/loterias-nacionales': [9, 13],
    '/loteria-nacional': [13], '/loteria-leidsa': [15], '/loteria-real': [5], '/loteria-loteka': [12],
    '/loteria-loto-leidsa': [19], '/loteria-loto-mas': [19], '/': [int(key) for key in ACTIVE_DRAWS],
}
UNAVAILABLE = ['/loteria-anguila', '/loteria-anguila-10am', '/loteria-anguila-12am', '/loteria-anguila-6pm',
               '/loteria-anguila-9pm', '/loteria-americana', '/loteria-florida-tarde', '/loteria-florida-noche',
               '/loteria-new-york-12am', '/loteria-new-york-noche']


@pytest.fixture
def web():
    with patch('app.get_results_by_date', return_value=ROWS) as read:
        client = app.app.test_client()
        client.read = read
        yield client


@pytest.mark.parametrize('path,ids', ROUTES.items())
def test_route_returns_its_draws(web, path, ids):
    response = web.get(path + '?date=11-03-2026')
    assert response.status_code == 200
    assert response.content_type == 'application/json'
    assert response.json == [{'id': i, 'name': ACTIVE_DRAWS[str(i)], 'date': '11-03-2026',
                              'number': f'00-07-{i:02}'} for i in ids]
    web.read.assert_called_once_with('2026-03-11')


@pytest.mark.parametrize('path', UNAVAILABLE)
def test_foreign_draws_are_not_available(web, path):
    response = web.get(path)
    assert (response.status_code, response.json) == (404, {'error': 'not_available'})
    web.read.assert_not_called()


def test_search(web):
    assert [row['id'] for row in web.get('/search?name=PRIMERA&date=11-03-2026').json] == [1, 16]
    assert web.get('/search?name=inexistente&date=11-03-2026').json == []
    response = web.get('/search')
    assert (response.status_code, response.json) == (400, {'error': "Missing 'name' parameter"})


@pytest.mark.parametrize('path', ['/', '/search?name=real', '/loteria-nacional'])
def test_default_date_is_today_in_santo_domingo(web, path):
    assert web.get(path).status_code == 200
    web.read.assert_called_once_with(app.business_date().isoformat())


@pytest.mark.parametrize('date,error', [('2026-03-11', 'invalid_date'), ('31-02-2026', 'invalid_date'),
                                        ('31-12-2025', 'date_out_of_range'), ('01-01-2099', 'date_out_of_range')])
def test_bad_dates(web, date, error):
    response = web.get('/loteria-nacional?date=' + date)
    assert (response.status_code, response.json) == (400, {'error': error})


def test_database_failure(web):
    web.read.side_effect = RuntimeError('detalle interno')
    response = web.get('/loteria-nacional')
    assert (response.status_code, response.json) == (503, {'error': 'database_unavailable'})


def test_unknown_route_is_404(web):
    assert web.get('/loteria-inexistente').status_code == 404
