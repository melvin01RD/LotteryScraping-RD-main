"""Las consultas públicas no deben salir a internet ni escribir (lo comprueba conftest)."""
from unittest.mock import patch

import pytest

import app


@pytest.mark.parametrize('path', [
    '/api/results/today',
    '/api/results/date/2026-03-11',
    '/',
    '/search?name=Primera',
    '/loteria-nacional',
])
def test_public_read_does_not_scrape_or_write(client, mock_db, path):
    with patch('app.sync_info', return_value=('unknown', None)):
        response = client.get(path)
    assert response.status_code == 200
    mock_db['http'].assert_not_called()
    mock_db['save'].assert_not_called()


def test_empty_today_reports_latest_date_and_tolerates_its_failure():
    client = app.app.test_client()
    with patch('app.get_results_by_date', return_value=[]), \
         patch('app.sync_info', return_value=('unknown', None)), \
         patch('app.get_latest_date', side_effect=['2026-03-14', RuntimeError()]):
        assert client.get('/api/results/today').json['latest_date'] == '2026-03-14'
        response = client.get('/api/results/today')
    assert response.status_code == 200 and response.json['latest_date'] is None
