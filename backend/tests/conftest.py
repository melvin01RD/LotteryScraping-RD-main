import sys
import os
import pytest
from unittest.mock import patch

# Add backend/ to sys.path so 'import app' and 'import db' resolve correctly
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

import app as _app_module


SAMPLE_RESULTS = [
    {
        "lottery_id": "1",
        "draw_name": "La Primera Día",
        "draw_date": "2026-03-11",
        "numbers": [50, 15, 77],
        "extra": None,
        "source": "daily_job",
    },
    {
        "lottery_id": "10",
        "draw_name": "La Suerte 18:00",
        "draw_date": "2026-03-11",
        "numbers": [46, 60, 92],
        "extra": None,
        "source": "daily_job",
    },
    {
        "lottery_id": "11",
        "draw_name": "Anguila Tarde",
        "draw_date": "2026-03-11",
        "numbers": [37, 11, 6],
        "extra": None,
        "source": "daily_job",
    },
]


@pytest.fixture
def mock_db():
    """
    Reemplaza la lectura de BD para que los tests no hagan requests
    reales a Neon. Cualquier petición HTTP saliente es un fallo.
    """
    with patch("app.get_results_by_date", return_value=SAMPLE_RESULTS) as mock_get, \
         patch("db.save_results") as mock_save, \
         patch("requests.sessions.Session.request") as mock_http:
        yield {"get": mock_get, "save": mock_save, "http": mock_http}
        mock_save.assert_not_called()
        mock_http.assert_not_called()


@pytest.fixture
def client(mock_db):
    """Cliente Flask en modo testing con la BD mockeada."""
    _app_module.app.config["TESTING"] = True
    with _app_module.app.test_client() as c:
        yield c


def pytest_sessionfinish(session):
    """En CI (LOTTERY_FAIL_ON_SKIP=1) un test saltado cuenta como fallo."""
    reporter = session.config.pluginmanager.get_plugin("terminalreporter")
    if os.getenv("LOTTERY_FAIL_ON_SKIP") == "1" and reporter.stats.get("skipped"):
        reporter.write_line("LOTTERY_FAIL_ON_SKIP: hay tests saltados.", red=True)
        session.exitstatus = pytest.ExitCode.TESTS_FAILED
