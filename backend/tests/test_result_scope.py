from datetime import date
from unittest.mock import patch
import pytest
from result_scope import ACTIVE_DRAWS, allowed_date, default_date
from services.lottery_normalizer import normalize


def event(day, country='DO'):
    return {'id':'e', 'type':'drawing.updated', 'created_at':'2027-01-02T00:00:00Z',
            'data':{'lottery':{'id':0,'slug':'gana-mas','company':'Lotería Nacional','country':country},
                    'drawing':{'id':1,'date':day,'numbers':['00','01','09']}}}


@pytest.mark.parametrize('day,now,expected', [
    (date(2025,12,31), date(2026,12,31), False),
    (date(2026,1,1), date(2026,1,1), True),
    (date(2026,12,31), date(2026,12,30), False),
    (date(2026,12,31), date(2027,1,1), True),
    (date(2027,1,1), date(2027,1,1), True),
])
def test_date_bounds(day, now, expected):
    assert allowed_date(day, now) is expected


def test_default_outside_year():
    assert default_date(date(2027,1,1)) == date(2027,1,1)
    assert default_date(date(2025,12,31)) is None
    assert len(ACTIVE_DRAWS) == 11


@patch('result_scope.business_date', return_value=date(2026,12,31))
def test_normalizer_country_zero_and_real_draw_date(clock):
    row, error = normalize(event('2026-01-01'))
    assert error is None and row['lottery_id'] == '9' and row['numbers'][0] == '00'
    assert normalize(event('2025-12-31'))[1] == 'invalid_result'
    assert normalize(event('2027-01-01'))[1] == 'invalid_result'
    assert normalize(event('2026-01-01','US'))[1] == 'excluded_country'
    assert normalize({**event('2026-01-01'), 'test':True})[1] == 'synthetic_or_invalid'


@patch('result_scope.business_date', return_value=date(2026,12,31))
def test_public_routes_reject_outside_year_and_international(clock, client):
    assert client.get('/api/results/date/2025-12-31').status_code == 400
    assert client.get('/api/results/date/2027-01-01').status_code == 400
    with patch('app.scraping') as scrape:
        assert client.get('/loteria-anguila').status_code == 404
        scrape.assert_not_called()


def test_public_today_filters_international_even_when_db_is_mocked(client):
    rows = [{'lottery_id':'2','draw_name':'Anguila Mañana','numbers':[1,2,3]},
            {'lottery_id':'9','draw_name':'Gana Más','numbers':[0,1,9]}]
    with patch('app.get_results_by_date', return_value=rows):
        assert [r['lottery_id'] for r in client.get('/api/results/today').json['results']] == ['9']


@pytest.mark.parametrize('day', [date(2027,1,1),date(2027,2,1),date(2028,2,29),date(2028,3,1)])
def test_rolling_config(client, day):
    with patch('result_scope.business_date', return_value=day):
        config = client.get('/api/results/config').json
        assert config['min_date']=='2026-01-01'
        assert config['year']==day.year
        assert config['max_date']==config['default_date']==day.isoformat()
        assert client.get('/api/results/today').json['date']==day.isoformat()
        assert normalize(event(day.isoformat()))[1] is None
