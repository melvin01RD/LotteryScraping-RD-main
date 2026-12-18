from datetime import date
from unittest.mock import Mock

import pytest

from scripts.backfill_enloteria import collect
from services.enloteria_client import ProviderError


def event(event_id='evt', draw_date='2026-03-11', numbers=None):
    return {'id': event_id, 'type': 'drawing.published', 'created_at': '2026-03-11T15:00:00Z',
            'data': {'lottery': {'id': 0, 'slug': 'gana-mas', 'company': 'Lotería Nacional', 'country': 'DO'},
                     'drawing': {'id': 42, 'date': draw_date, 'numbers': numbers or ['00', '01', '09']}}}


def test_collect_deduplicates_events_and_keeps_original_number_strings():
    client = Mock()
    client.pages.return_value = [{'events': [event(), event()]}, {'events': [event('evt2')]}]
    counts, rows = collect(client, date(2026, 3, 11), date(2026, 3, 11))
    assert counts['pages'] == 2 and counts['duplicates'] == 1 and counts['mapped'] == 2
    assert rows[0][1]['numbers'] == ['00', '01', '09']
    assert client.pages.call_args.kwargs['since_time'].startswith('2026-03-11T00:00:00')


def test_collect_rejects_missing_event_id():
    client = Mock()
    client.pages.return_value = [{'events': [{'type': 'drawing.published'}]}]
    with pytest.raises(ProviderError, match='identificador'):
        collect(client, date(2026, 3, 11), date(2026, 3, 11))


def test_collect_does_not_return_a_partial_batch_after_pagination_failure():
    client = Mock()
    def pages(**_):
        yield {'events': [event()]}
        raise ProviderError('interrupted')
    client.pages.side_effect = pages
    with pytest.raises(ProviderError, match='interrupted'):
        collect(client, date(2026, 3, 11), date(2026, 3, 11))
