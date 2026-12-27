"""Ningún dato extraño del proveedor debe bloquear los eventos válidos del lote."""
from unittest.mock import Mock

import pytest

import db
from services.sync import synchronize
from .test_sync_postgres import event, local_pg, populated  # fixtures compartidas


def invalid(**fields):
    return {'id': 'raro', 'type': 'drawing.published', 'data': 'texto', **fields}


@pytest.mark.parametrize('odd', [
    invalid(data='barra literal \\u0000'),
    invalid(data='surrogate suelto \ud800'),
    invalid(data=['nulo \x00', float('nan')]),
    invalid(id='id \ud800'),
    invalid(id='x' * 5000 + ''.join(map(str, range(3000)))),
    invalid(created_at='2027-01-01T00:00:00+23:59'),
    invalid(created_at='0001-01-01T00:00:00+10:00'),
    {**event(3), 'created_at': '2027-01-01T04:03:00+23:59'},
], ids=['barra', 'surrogate', 'nan', 'id-surrogate', 'id-largo', 'zona', 'año-1', 'zona-mapeado'])
def test_odd_event_never_blocks_valid_ones(populated, odd):
    provider = Mock()
    provider.pages.return_value = [{'events': [odd, event(1)], 'next_cursor': 'c1'}]
    report = synchronize(provider)
    assert report['rejected'] == 1 and report['drawing.published'] == 1
    assert db.get_results_by_date('2027-01-01')[0]['numbers'] == [0, 1, 9]
    provider.pages.return_value = [{'events': [odd], 'next_cursor': 'c2'}]
    assert 'rejected' not in synchronize(provider)
    assert provider.pages.call_args.kwargs == {'cursor': 'c1'}


def test_valid_event_with_odd_text_is_saved(populated):
    odd = event(1)
    odd['data']['drawing']['nota'] = 'nulo \x00 y surrogate \ud800'
    provider = Mock()
    provider.pages.return_value = [{'events': [odd], 'next_cursor': 'c1'}]
    assert synchronize(provider)['drawing.published'] == 1
