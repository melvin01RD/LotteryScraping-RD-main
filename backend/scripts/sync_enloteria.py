"""Inspección de eventos del proveedor sin escritura en la base existente."""
import argparse
import json
import sys
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from services.enloteria_client import EnLoteriaClient, ProviderError
from services.lottery_normalizer import normalize


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--days', type=int, choices=(1, 7, 30), default=7)
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--incremental', action='store_true')
    args = parser.parse_args()
    if args.apply or args.incremental:
        parser.error('Persistencia incremental aún no disponible; no se ha autorizado ni validado una base aislada.')
    start = (datetime.now(ZoneInfo('America/Santo_Domingo')) - timedelta(days=args.days)).isoformat()
    try:
        pages = EnLoteriaClient().pages(since_time=start)
        counts = Counter()
        providers = set()
        mapped = set()
        pending = Counter()
        seen = set()
        normalized = []
        for page in pages:
            counts['pages'] += 1
            for event in page['events']:
                counts['events'] += 1
                event_id = event.get('id')
                if event_id in seen:
                    counts['duplicate_events'] += 1
                    continue
                seen.add(event_id)
                lottery = (event.get('data') or {}).get('lottery') or {}
                key = (lottery.get('id'), lottery.get('slug'))
                providers.add(key)
                row, error = normalize(event)
                if error:
                    counts[error] += 1
                    if error == 'unmapped':
                        pending[str(key)] += 1
                else:
                    counts['mapped_events'] += 1
                    counts[row['event_type']] += 1
                    mapped.add(row['lottery_id'])
                    normalized.append(row)
        # Read-only comparison against current rows; event history is unavailable
        # until a dedicated migration and isolated QA validation exist.
        estimate = Counter()
        try:
            from db import get_results_by_date
            days = {row['draw_date'] for row in normalized}
            stored = {}
            for day in days:
                for row in get_results_by_date(day):
                    stored[(str(row['lottery_id']), row['draw_name'], day)] = row
            latest = {}
            for row in sorted(normalized, key=lambda item: item['provider_event_created_at']):
                latest[(row['lottery_id'], row['draw_name'], row['draw_date'])] = row
            for key, row in latest.items():
                if row['event_type'] == 'drawing.deleted':
                    estimate['deletions_requiring_review'] += 1
                elif key not in stored:
                    estimate['would_insert'] += 1
                elif [str(n).zfill(2) for n in stored[key]['numbers']] == row['numbers']:
                    estimate['existing_equal'] += 1
                else:
                    estimate['existing_different_requiring_review'] += 1
        except Exception:
            estimate = {'unavailable': 'No fue posible comparar con PostgreSQL de solo lectura'}
        report = {'mode': 'dry-run', 'start': start, 'counts': dict(counts),
                  'provider_lotteries': len(providers), 'mapped_internal_ids': sorted(mapped, key=int),
                  'pending_provider_lotteries': len(pending), 'pending': dict(pending),
                  'read_only_comparison': dict(estimate),
                  'insert_update_estimate': 'aproximación por identidad y fecha; no hay ledger de eventos ni se autorizan escrituras'}
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0
    except ProviderError as exc:
        print(f'Consulta incompleta: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
