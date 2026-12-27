"""Prueba del ciclo del worker sin red ni PostgreSQL."""
import sys
from unittest.mock import Mock

import pytest

from scripts import sync_enloteria as cli
from services import sync


def test_worker_retries_after_failure_without_exposing_error(monkeypatch, capsys):
    provider = object()
    run = Mock(side_effect=[RuntimeError('sensitive test detail'), {'pages': 1}])
    sleeps = []

    def stop_after_second_cycle(seconds):
        sleeps.append(seconds)
        if len(sleeps) == 2:
            raise KeyboardInterrupt

    monkeypatch.setattr(cli, 'EnLoteriaClient', lambda: provider)
    monkeypatch.setattr(sync, 'synchronize', run)
    monkeypatch.setattr(cli.time, 'sleep', stop_after_second_cycle)
    monkeypatch.setattr(sys, 'argv', ['sync_enloteria.py', '--apply', '--watch'])
    with pytest.raises(KeyboardInterrupt):
        cli.main()

    assert run.call_count == 2
    assert all(call.args[0] is provider for call in run.call_args_list)
    assert sleeps == [300, 300]
    output = capsys.readouterr()
    assert 'RuntimeError' in output.err
    assert 'sensitive test detail' not in output.err
    assert '"pages": 1' in output.out


@pytest.mark.parametrize('report,code', [({'pages': 1}, 0), ({'pages': 1, 'rejected': 2}, 2)])
def test_worker_exit_code_reports_rejected_events(monkeypatch, capsys, report, code):
    monkeypatch.setattr(cli, 'EnLoteriaClient', object)
    monkeypatch.setattr(sync, 'synchronize', lambda *_: report)
    monkeypatch.setattr(sys, 'argv', ['sync_enloteria.py', '--apply'])
    assert cli.main() == code
    assert ('rechazados: 2' in capsys.readouterr().err) == (code == 2)
