from unittest.mock import patch
import app


def test_archive_missing_secret_never_runs(client, monkeypatch):
    monkeypatch.delenv('ADMIN_SECRET', raising=False)
    with patch('app.archive_and_cleanup') as archive:
        assert client.post('/api/admin/archive').status_code == 401
        archive.assert_not_called()


def test_archive_invalid_secret_never_runs(client, monkeypatch):
    monkeypatch.setenv('ADMIN_SECRET', 'correct')
    with patch('app.archive_and_cleanup') as archive:
        assert client.post('/api/admin/archive', headers={'X-Admin-Secret': 'wrong'}).status_code == 401
        archive.assert_not_called()


def test_archive_authorized_uses_mock(client, monkeypatch):
    monkeypatch.setenv('ADMIN_SECRET', 'correct')
    with patch('app.archive_and_cleanup', return_value={'archived': 0}) as archive:
        assert client.post('/api/admin/archive', headers={'X-Admin-Secret': 'correct'}).status_code == 200
        archive.assert_called_once()


def test_health_is_lightweight(client):
    assert client.get('/health').get_json() == {'status': 'ok'}


def test_today_retains_results_during_worker_outage(client, monkeypatch):
    rows = [{'lottery_id':'9','draw_name':'Gana Más','numbers':[0,1,9]}]
    monkeypatch.setattr(app, 'get_results_by_date', lambda _: rows)
    monkeypatch.setattr(app, 'sync_info', lambda: ('stale','2026-12-17T10:00:00-04:00'))
    response = client.get('/api/results/today').get_json()
    assert response['results'] == rows
    assert response['refresh_status'] == 'stale'
    assert response['last_updated'] == '2026-12-17T10:00:00-04:00'


def test_today_incrementally_refreshes_and_retains_on_failure(client, mock_db, monkeypatch):
    day = app.business_date().isoformat()
    store = []
    sync_state = ['fresh', '2026-12-17T10:00:00-04:00']
    monkeypatch.setattr(app, 'get_results_by_date', lambda _: list(store))
    monkeypatch.setattr(app, 'sync_info', lambda: tuple(sync_state))
    rows = [{'lottery_id': key, 'draw_name': name, 'draw_date': day,
             'numbers': [1, 2, 3], 'extra': None}
            for key, name in app.ACTIVE_DRAWS.items()]
    # Un worker independiente publica progresivamente los resultados.
    for count in (3, 5, 9, len(rows)):
        store[:] = rows[:count]
        for _ in range(2):
            response = client.get('/api/results/today')
            assert response.status_code == 200
            assert response.get_json()['results'] == rows[:count]
            assert response.get_json()['refresh_status'] == 'fresh'
    # Una caída del worker conserva el último lote y marca la información obsoleta.
    sync_state[0] = 'stale'
    response = client.get('/api/results/today')
    assert response.get_json()['refresh_status'] == 'stale'
    assert response.get_json()['results'] == rows
    mock_db['http'].assert_not_called()
    mock_db['save'].assert_not_called()
