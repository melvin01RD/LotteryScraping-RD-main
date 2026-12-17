import pytest

from services.lottery_normalizer import normalize


@pytest.mark.parametrize('external,slug,internal,hour', [
    (51, 'anguilla-10am', '2', '10:00'),
    (97, 'anguilla-6pm', '11', '18:00'),
    (32, 'anguilla-9pm', '14', '21:00'),
])
def test_anguila_confirmed_identity_and_business_time(external, slug, internal, hour):
    event = {'id': 'sanitized-event', 'type': 'drawing.published', 'created_at': '2026-11-18T23:00:00Z',
             'data': {'lottery': {'id': external, 'slug': slug, 'company': 'Anguilla Lottery', 'country': 'AI'},
                      'drawing': {'id': 123, 'date': '2026-11-18', 'closes_at': f'2026-11-18T{hour}:00-04:00',
                                  'numbers': ['00', '01', '09']}}}
    row, error = normalize(event)
    assert row is None and error == 'excluded_country'
    event['data']['drawing']['closes_at'] = '2026-11-18T12:00:00-04:00'
    assert normalize(event)[1] == 'excluded_country'


@pytest.mark.parametrize('external,slug', [(30, 'anguilla-12pm'), (93, 'anguilla-1pm'), (1000, 'loto'), (1001, 'mas'), (1002, 'super-mas')])
def test_ambiguous_draws_are_not_candidates(external, slug):
    event = {'id': 'sanitized', 'type': 'drawing.published', 'created_at': '2026-11-18T23:00:00Z',
             'data': {'lottery': {'id': external, 'slug': slug, 'company': 'Anguilla Lottery' if external in (30, 93) else 'Leidsa',
                                  'country': 'AI' if external in (30, 93) else 'DO'},
                      'drawing': {'id': 1, 'date': '2026-11-18', 'numbers': ['01', '02', '03']}}}
    assert normalize(event) == (None, 'excluded_country' if external in (30, 93) else 'unmapped')
