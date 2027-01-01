"""Refresco automático con eventos controlados y PostgreSQL Docker aislado."""
from datetime import datetime
from pathlib import Path
from threading import Thread
from unittest.mock import Mock

import pytest
from werkzeug.middleware.shared_data import SharedDataMiddleware
from werkzeug.serving import make_server

import db
from services.sync import synchronize
from .test_sync_postgres import event, local_pg, populated  # fixtures compartidas


def test_automatic_refresh_renders_new_docker_result_without_losing_previous(populated, monkeypatch):
    api = pytest.importorskip('playwright.sync_api')
    import os
    import app

    monkeypatch.setattr(app, 'get_results_by_date', db.get_results_by_date)
    monkeypatch.setattr(app, 'sync_info', db.sync_info)
    provider = Mock()
    provider.pages.return_value = [{'events': [event(1)], 'next_cursor': 'cursor-1'}]
    synchronize(provider)

    public = Path(__file__).resolve().parents[2] / 'frontend' / 'public'
    server = make_server('127.0.0.1', 0, SharedDataMiddleware(app.app, {'/': str(public)}), threaded=True)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with api.sync_playwright() as pw:
            executable = os.getenv('QA_CHROMIUM') or pw.chromium.executable_path
            if not Path(executable).is_file():
                pytest.skip('Chromium no disponible')
            browser = pw.chromium.launch(executable_path=executable)
            page = browser.new_page()
            page.clock.install(time=datetime.fromisoformat('2027-01-01T12:00:00-04:00'))
            page.goto(f'http://127.0.0.1:{server.server_port}/index.html')
            api.expect(page.locator('[data-draw-id="9"]')).to_contain_text('00')
            api.expect(page.locator('[data-draw-id="1"]')).to_contain_text('Aún sin publicar')
            # Respuesta real de Flask: la fecha elegida no se repite en la tarjeta.
            api.expect(page.locator('[data-draw-id="9"] .fecha-badge')).to_have_count(0)

            new = event(2, first='04')
            new['data']['lottery'] = {'id': 27, 'slug': 'la-primera', 'company': 'La Primera', 'country': 'DO'}
            new['data']['drawing']['id'] = 2
            provider.pages.return_value = [{'events': [new], 'next_cursor': 'cursor-2'}]
            assert synchronize(provider)['drawing.published'] == 1
            assert provider.pages.call_args.kwargs == {'cursor': 'cursor-1'}

            with page.expect_response('**/api/results/today', timeout=5000):
                page.clock.fast_forward(60000)
            api.expect(page.locator('[data-draw-id="1"]')).to_contain_text('04')
            api.expect(page.locator('[data-draw-id="9"]')).to_contain_text('00')
            api.expect(page.locator('[data-draw-id]')).to_have_count(10)
            browser.close()
    finally:
        server.shutdown()
        thread.join(timeout=5)
