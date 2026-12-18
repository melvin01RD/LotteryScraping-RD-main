"""Pruebas opcionales de calendario con Chromium y respuestas controladas."""
from datetime import datetime
import os
from pathlib import Path
import pytest

@pytest.mark.parametrize('start,end', [
    ('2026-12-31','2027-01-01'), ('2027-01-31','2027-02-01'),
    ('2027-02-28','2027-03-01'), ('2028-02-28','2028-02-29'),
    ('2028-02-29','2028-03-01'), ('2029-12-31','2030-01-01')])
def test_midnight(start,end):
    api = pytest.importorskip('playwright.sync_api')
    public = Path(__file__).resolve().parents[2]/'frontend'/'public'
    with api.sync_playwright() as pw:
        chromium = os.getenv('QA_CHROMIUM') or pw.chromium.executable_path
        if not Path(chromium).is_file():
            pytest.skip('Instala Chromium con Playwright o define QA_CHROMIUM')
        browser = pw.chromium.launch(executable_path=chromium)
        page = browser.new_page(timezone_id='Asia/Tokyo')
        page.clock.install(time=datetime.fromisoformat(start+'T23:59:40-04:00'))
        calls = []
        def route(r):
            url = r.request.url
            if url=='https://local.test/':
                return r.fulfill(path=public/'index.html')
            if url.endswith('/app.js'):
                return r.fulfill(path=public/'app.js')
            if '/api/results/' in url:
                calls.append(url)
                return r.fulfill(json={'min_date':'2026-01-01','max_date':start,'results':[]})
            r.abort()
        page.route('**/*',route)
        page.goto('https://local.test/')
        picker = page.locator('#fecha-picker')
        api.expect(page.locator('[data-draw-id]')).to_have_count(11)
        api.expect(picker).to_have_value(start)
        with page.expect_response('**/api/results/today', timeout=5000):
            page.clock.fast_forward(60000)
        api.expect(picker).to_have_value(end)
        api.expect(picker).to_have_attribute('max',end)
        api.expect(page.locator('#fecha-anteriores')).to_have_attribute('max',end)
        with page.expect_response('**/api/results/date/'+start, timeout=5000):
            picker.fill(start)
            picker.dispatch_event('change')
        page.clock.fast_forward(86400000)
        api.expect(picker).to_have_value(start)
        assert calls[-1].endswith('/date/'+start)
        browser.close()
