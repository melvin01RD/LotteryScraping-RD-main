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


def test_rejects_wrong_date_and_invalid_numbers(monkeypatch):
    raw = [
        {'id': 1, 'name': 'La Primera Día', 'date': '10-03-2026', 'number': '01-02-03'},
        {'id': 1, 'name': 'La Primera Día', 'date': '11-03-2026', 'number': '01-x-03'},
        {'id': 1, 'name': 'La Primera Día', 'date': '11-03-2026', 'number': '00-01-09'},
    ]
    monkeypatch.setattr(app, 'scraping', lambda _: raw)
    results = app.scrape_for_date('2026-03-11')
    assert len(results) == 1
    assert results[0]['numbers'] == [0, 1, 9]


def test_rejects_unknown_identity_and_incomplete(monkeypatch):
    monkeypatch.setattr(app, 'scraping', lambda _: [
        {'id': 1, 'name': 'Otra', 'date': '11-03-2026', 'number': '01-02-03'},
        {'id': 1, 'name': 'La Primera Día', 'date': '11-03-2026', 'number': '01-02'},
    ])
    assert app.scrape_for_date('2026-03-11') == []


def test_partial_source_preserves_other_section(monkeypatch):
    def fetch(path, date):
        if path == 'anguila':
            raise app.SourceError('http_403')
        return ['block']
    monkeypatch.setattr(app, 'fetch_blocks', fetch)
    app._source_state.partial = False
    assert app.load_html('11-03-2026') == ['block']
    assert app._source_state.partial is True


def test_health_is_lightweight(client):
    assert client.get('/health').get_json() == {'status': 'ok'}


def test_today_incrementally_refreshes_and_retains_on_failure(client, monkeypatch):
    day = app.business_date().isoformat()
    app._last_refresh.clear()
    clock = [1000]
    store = []
    published = [3]
    calls = []
    monkeypatch.setenv('RESULTS_TTL_SECONDS', '300')
    monkeypatch.setattr(app.time, 'monotonic', lambda: clock[0])
    monkeypatch.setattr(app, 'get_results_by_date', lambda _: list(store))
    def scrape(_):
        calls.append(1)
        if published[0] == -1:
            raise app.SourceError('timeout')
        return [{'lottery_id': str(i), 'draw_name': str(i), 'draw_date': day,
                 'numbers': [1, 2, 3], 'extra': None} for i in range(published[0])]
    def save(rows, source):
        for row in rows:
            if not any(existing['lottery_id'] == row['lottery_id'] for existing in store):
                store.append(row)
    monkeypatch.setattr(app, 'scrape_for_date', scrape)
    monkeypatch.setattr(app, 'save_results', save)
    for count in (3, 5, 9, 18):
        published[0] = count
        assert len(client.get('/api/results/today').get_json()['results']) == count
        assert len(client.get('/api/results/today').get_json()['results']) == count
        clock[0] += 301
    assert len(calls) == 4
    published[0] = -1
    response = client.get('/api/results/today')
    assert response.get_json()['refresh_status'] == 'stale'
    assert len(response.get_json()['results']) == 18
    app._last_refresh.clear()
