"""Carga en loto_draws el historial de frontend/public/data/loto-*.json.

Por defecto solo valida los archivos. --apply escribe en DATABASE_URL; puede repetirse
sin duplicar y nunca modifica un sorteo que ya esté en la base.
"""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'backend'))
from services.loto import import_draws, parse_draw

DATA = ROOT / 'frontend' / 'public' / 'data'


def load(folder=DATA):
    draws = []
    for path in sorted(folder.glob('loto-*.json')):
        draws += [parse_draw(item) for item in json.loads(path.read_text(encoding='utf-8'))['draws']]
    if not draws:
        raise ValueError('sin_sorteos')
    if len({draw[0] for draw in draws}) != len(draws):
        raise ValueError('fechas_repetidas')
    return sorted(draws)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true', help='Escribe en la base configurada')
    args = parser.parse_args(argv)
    try:
        draws = load()
        report = {'mode': 'apply' if args.apply else 'dry-run', 'draws': len(draws),
                  'from': draws[0][0].isoformat(), 'to': draws[-1][0].isoformat()}
        if args.apply:
            report['inserted'] = import_draws(draws, 'rdlotto')
            report['already_saved'] = len(draws) - report['inserted']
    except Exception as exc:
        # Solo el tipo: el mensaje de psycopg2 puede incluir datos de conexión.
        print('Importación cancelada: ' + type(exc).__name__, file=sys.stderr)
        return 1
    print(json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
