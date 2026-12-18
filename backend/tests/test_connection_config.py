from unittest.mock import MagicMock, patch

import db


def test_connection_has_timeout_without_pooler_startup_options():
    with patch('db.psycopg2.connect') as connect:
        db.get_connection()
    _, kwargs = connect.call_args
    assert kwargs['connect_timeout'] == 5
    assert 'options' not in kwargs


def test_read_sets_transaction_local_timeout_before_select():
    connection = MagicMock()
    cursor = connection.__enter__.return_value.cursor.return_value.__enter__.return_value
    cursor.fetchall.return_value = []
    with patch('db.get_connection', return_value=connection):
        assert db.get_results_by_date('2026-03-11') == []
    calls = cursor.execute.call_args_list
    assert calls[0].args[0] == "SET LOCAL statement_timeout = '5s'"
    assert 'SELECT' in calls[1].args[0]
    connection.close.assert_called_once()
