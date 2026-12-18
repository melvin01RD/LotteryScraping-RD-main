import pytest

from services.qa_isolation import QAIsolationError, validate_qa_destination

QA = 'postgresql://example:example@ep-qa-123.region.aws.neon.tech/neondb?sslmode=require'
PROD = 'postgresql://example:example@ep-prod-123-pooler.region.aws.neon.tech/neondb?sslmode=require'
HOST = 'ep-qa-123.region.aws.neon.tech'


def test_explicit_verified_distinct_direct_qa_is_accepted():
    assert validate_qa_destination(QA, PROD, HOST) == QA


def test_direct_endpoint_with_multiple_region_labels_is_accepted():
    hostname = 'ep-example-123.c-2.us-east-1.aws.neon.tech'
    url = 'postgresql://example:example@' + hostname + '/neondb?sslmode=require'
    assert validate_qa_destination(url, PROD, hostname) == url


def test_pooler_requires_explicit_opt_in():
    hostname = 'ep-qa-123-pooler.region.aws.neon.tech'
    pooled = QA.replace('ep-qa-123.', 'ep-qa-123-pooler.')
    with pytest.raises(QAIsolationError):
        validate_qa_destination(pooled, PROD, hostname)
    assert validate_qa_destination(pooled, PROD, hostname, allow_pooler=True) == pooled


@pytest.mark.parametrize('qa,prod,host', [
    ('', PROD, HOST),
    (QA, '', HOST),
    (QA, PROD, ''),
    (QA, PROD, 'ep-other.region.aws.neon.tech'),
    (PROD.replace('-pooler.', '.'), PROD, 'ep-prod-123.region.aws.neon.tech'),
    (QA.replace('.region.', '-pooler.region.'), PROD, 'ep-qa-123-pooler.region.aws.neon.tech'),
    (QA.replace('/neondb', '/other'), PROD, HOST),
])
def test_invalid_or_unverified_destinations_fail_closed(qa, prod, host):
    with pytest.raises(QAIsolationError):
        validate_qa_destination(qa, prod, host)


def test_error_message_never_contains_connection_string():
    with pytest.raises(QAIsolationError) as error:
        validate_qa_destination('postgresql://secret:secret@bad/db', PROD, HOST)
    assert 'secret' not in str(error.value)


@pytest.mark.parametrize('field', ['branch', 'project', 'database', 'schema'])
def test_sql_identity_rejects_mismatched_environment(field):
    from scripts.sync_neon_qa import BRANCH, PROJECT, verify_identity
    identity = {'branch': BRANCH, 'project': PROJECT, 'database': 'neondb', 'schema': 'public'}
    verify_identity(identity)
    identity[field] = 'incorrect'
    with pytest.raises(ValueError, match='Identidad QA incorrecta'):
        verify_identity(identity)
