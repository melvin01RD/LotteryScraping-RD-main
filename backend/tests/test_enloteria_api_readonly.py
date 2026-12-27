from unittest.mock import patch


def test_today_uses_database_without_scraping(client, mock_db):
    response = client.get('/api/results/today')
    assert response.status_code == 200
    assert response.json['source'] == 'database'
    assert response.json['refresh_status'] == 'unknown'
    mock_db['http'].assert_not_called()
    mock_db['save'].assert_not_called()


def test_missing_historical_day_does_not_scrape(client, mock_db):
    with patch('app.get_results_by_date', return_value=[]):
        response = client.get('/api/results/date/2026-03-11')
    assert response.status_code == 404
    mock_db['http'].assert_not_called()
