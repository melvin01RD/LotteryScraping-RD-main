"""Sincronización explícita para la rama Neon QA confirmada por el propietario."""
import argparse
from contextlib import closing
from pathlib import Path
import json
import os
import sys

import certifi
from dotenv import dotenv_values
import psycopg2
from psycopg2.extras import RealDictCursor

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from services.qa_isolation import validate_qa_destination

BRANCH = 'br-aged-dream-adz4im2w'
PROJECT = 'wild-lake-42586864'
QA_HOST = 'ep-damp-union-adfwvt4l-pooler.c-2.us-east-1.aws.neon.tech'
HISTORY = 'd41452b9efe9268b46e7d14fdef7463f'


def verify_identity(ident):
    if (ident.get('branch'), ident.get('project'), ident.get('database'), ident.get('schema')) != (BRANCH, PROJECT, 'neondb', 'public'):
        raise ValueError('Identidad QA incorrecta')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file', type=Path, required=True)
    parser.add_argument('--provider-env-file', type=Path, required=True)
    parser.add_argument('--days', type=int, choices=(1, 7, 30), default=7)
    parser.add_argument('--apply', action='store_true', required=True)
    args = parser.parse_args()
    try:
        root_env = dotenv_values(args.env_file)
        provider_env = dotenv_values(args.provider_env_file)
        qa = root_env.get('DATABASE_URL_QA') or ''
        for production in (root_env.get('DATABASE_URL'), provider_env.get('DATABASE_URL')):
            validate_qa_destination(qa, production, QA_HOST, allow_pooler=True)
        for key in ('ENLOTERIA_API_TOKEN', 'ENLOTERIA_API_URL'):
            value = provider_env.get(key)
            if not value:
                raise ValueError('Configuración del proveedor incompleta')
            os.environ[key] = value

        def connection():
            c = psycopg2.connect(qa, sslmode='verify-full', sslrootcert=certifi.where(),
                                 connect_timeout=8, cursor_factory=RealDictCursor)
            try:
                with c.cursor() as cur:
                    cur.execute("""SELECT current_setting('neon.branch_id', true) AS branch,
                                   current_setting('neon.project_id', true) AS project,
                                   current_database() AS database, current_schema() AS schema""")
                    ident = cur.fetchone()
                    verify_identity(ident)
                    cur.execute("""SELECT count(*) AS n,
                                   md5(string_agg(row_to_json(t)::text,E'\\n'
                                                  ORDER BY row_to_json(t)::text)) AS digest
                                   FROM public.lottery_results t""")
                    old = cur.fetchone()
                    if old['n'] != 144 or old['digest'] != HISTORY:
                        raise ValueError('El histórico original cambió')
                c.rollback()
                return c
            except Exception:
                c.close()
                raise

        def snapshot():
            with closing(connection()) as c, c, c.cursor() as cur:
                cur.execute("""SELECT (SELECT count(*) FROM public.enloteria_events) AS events,
                               (SELECT count(*) FROM public.enloteria_results) AS results,
                               (SELECT count(*) FROM public.public_draw_results) AS visible,
                               (SELECT count(*) FROM (SELECT lottery_id,draw_date FROM public.public_draw_results
                                 GROUP BY 1,2 HAVING count(*)>1) d) AS duplicates,
                               (SELECT synchronization_cursor IS NOT NULL FROM public.enloteria_sync_state
                                WHERE provider='enloteria') AS cursor_present,
                               (SELECT last_synced_at FROM public.enloteria_sync_state
                                WHERE provider='enloteria') AS last_synced_at""")
                return dict(cur.fetchone())

        import services.sync as sync
        from services.enloteria_client import EnLoteriaClient
        before = snapshot()
        if before['duplicates']:
            raise ValueError('Existen duplicados en la vista')
        sync.get_connection = connection
        report = sync.synchronize(EnLoteriaClient(), args.days)
        after = snapshot()
        if after['duplicates']:
            raise ValueError('La vista contiene duplicados después de la sincronización')
        print(json.dumps({'before': before, 'report': report, 'after': after}, default=str))
        return 0
    except Exception as exc:
        print('Sincronización QA fallida: ' + type(exc).__name__, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
