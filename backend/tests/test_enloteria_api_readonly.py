from unittest.mock import patch


def test_today_uses_database_without_scraping(client):
    with patch('app.scrape_for_date') as scrape, patch('app.save_results') as save:
        response = client.get('/api/results/today')
    assert response.status_code == 200
    assert response.json['source'] == 'database'
    assert response.json['refresh_status'] == 'unknown'
    scrape.assert_not_called()
    save.assert_not_called()


def test_missing_historical_day_does_not_scrape(client):
    with patch('app.get_results_by_date', return_value=[]), patch('app.scrape_for_date') as scrape:
        response = client.get('/api/results/date/2026-03-11')
    assert response.status_code == 404
    scrape.assert_not_called()
