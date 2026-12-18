from unittest.mock import Mock

import pytest
import requests

from services.enloteria_client import EnLoteriaClient, ProviderError
from services.lottery_normalizer import normalize


def response(status, payload=None, headers=None):
    obj = Mock(status_code=status, headers=headers or {})
    obj.json.return_value = payload
    return obj


def client(responses):
    session = Mock()
    session.get.side_effect = responses
    return EnLoteriaClient('secret', 'https://enloteria.com/api/v1', session=session, sleep=lambda _: None), session


def test_authentication_and_304():
    c, session = client([response(304)])
    assert c.recent('old') == (None, 'old')
    assert session.get.call_args.kwargs['headers']['Authorization'] == 'Bearer secret'
    assert session.get.call_args.kwargs['headers']['If-None-Match'] == 'old'


def test_pagination_and_synthetic_exclusion():
    c, session = client([response(200, {'events': [{'id': 'test', 'test': True}, {'id': 'real'}], 'has_more': True, 'next_cursor': '1'}),
                         response(200, {'events': [], 'has_more': False, 'next_cursor': '2'})])
    pages = list(c.pages(since_time='2026-03-10T00:00:00-04:00'))
    assert pages[0]['events'] == [{'id': 'real'}]
    assert session.get.call_args.kwargs['params']['since'] == '1'


def test_repeated_cursor_fails():
    c, _ = client([response(200, {'events': [], 'has_more': True, 'next_cursor': '1'}),
                   response(200, {'events': [], 'has_more': True, 'next_cursor': '1'})])
    with pytest.raises(ProviderError):
        list(c.pages(since_time='2026-03-10T00:00:00-04:00'))


def test_missing_terminal_cursor_fails_closed():
    c, _ = client([response(200, {'events': [{'id': 'one'}], 'has_more': False})])
    with pytest.raises(ProviderError, match='Cursor final ausente'):
        list(c.pages(since_time='2026-03-10T00:00:00-04:00'))


def test_invalid_event_does_not_silently_disappear():
    c, _ = client([response(200, {'events': [{'id': 'valid'}, None], 'has_more': False})])
    with pytest.raises(ProviderError, match='Evento del proveedor inválido'):
        list(c.pages(since_time='2026-03-10T00:00:00-04:00'))


def test_retry_after_is_respected_and_timeout_is_configurable(monkeypatch):
    monkeypatch.setenv('ENLOTERIA_CONNECT_TIMEOUT', '2')
    monkeypatch.setenv('ENLOTERIA_READ_TIMEOUT', '9')
    sleeps = []
    session = Mock()
    session.get.side_effect = [response(429, headers={'Retry-After': '3'}), response(200, {'events': []})]
    c = EnLoteriaClient('secret', 'https://enloteria.com/api/v1', session=session, sleep=sleeps.append, jitter=lambda *_: 0)
    c.recent()
    assert 3 in sleeps
    assert session.get.call_args.kwargs['timeout'] == (2, 9)


def test_connection_retry_uses_backoff_and_jitter():
    sleeps = []
    session = Mock()
    session.get.side_effect = [requests.Timeout(), requests.Timeout(), response(200, {'events': []})]
    c = EnLoteriaClient('secret', 'https://enloteria.com/api/v1', session=session, sleep=sleeps.append, jitter=lambda *_: 0.2)
    c.recent()
    assert 1.2 in sleeps and 2.2 in sleeps


def test_http_500_retries_then_succeeds():
    sleeps = []
    session = Mock()
    session.get.side_effect = [response(500), response(200, {'events': []})]
    c = EnLoteriaClient('secret', 'https://enloteria.com/api/v1', session=session, sleep=sleeps.append, jitter=lambda *_: 0)
    assert c.recent()[0]['events'] == []
    assert 1 in sleeps and session.get.call_count == 2


@pytest.mark.parametrize('value', ['0', '-1', 'nan', '100', 'bad'])
def test_invalid_timeout_is_rejected(monkeypatch, value):
    monkeypatch.setenv('ENLOTERIA_READ_TIMEOUT', value)
    with pytest.raises(ProviderError, match='Timeout'):
        EnLoteriaClient('secret', 'https://enloteria.com/api/v1')


def test_mapping_preserves_zeroes_and_does_not_use_provider_id():
    event = {'id': 'evt', 'type': 'drawing.published', 'created_at': '2026-03-11T15:00:00Z',
             'data': {'lottery': {'id': 0, 'slug': 'gana-mas', 'company': 'Lotería Nacional', 'country': 'DO'},
                      'drawing': {'id': 42, 'date': '2026-03-11', 'numbers': ['00', '01', '09']}}}
    row, error = normalize(event)
    assert error is None and row['lottery_id'] == '9' and row['numbers'] == ['00', '01', '09']
    event['data']['lottery']['slug'] = 'otra'
    assert normalize(event)[1] == 'unmapped'
