"""Las consultas públicas no deben activar scraping ni persistencia."""
from unittest.mock import patch

import pytest


@pytest.mark.parametrize('path', [
    '/api/results/today',
    '/api/results/date/2026-03-11',
    '/',
    '/search?name=Primera',
    '/loteria-nacional',
])
def test_public_read_does_not_scrape_or_write(client, path):
    with patch('app.sync_info', return_value=('unknown', None)), \
         patch('app.scrape_for_date') as scrape, \
         patch('app.scraping') as legacy_scrape, \
         patch('app.scrapingByName') as legacy_search, \
         patch('app.save_results') as save:
        response = client.get(path)
    assert response.status_code == 200
    for operation in (scrape, legacy_scrape, legacy_search, save):
        operation.assert_not_called()
