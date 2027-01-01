import datetime
from flask import Flask, jsonify, request
from flask_cors import CORS
import os
import hmac
import logging
import re
from urllib.parse import unquote
import result_scope
from result_scope import ACTIVE_DRAWS, RESULTS_COUNTRY, allowed_date, bounds, default_date
from db import (
    get_connection, sync_info,
    limit_statement_time,
    get_results_by_date,
    get_latest_date,
    get_number_stats,
    search_draws,
    shared_connection,
    archive_and_cleanup,
)
from services import loto

def business_date():
    return result_scope.business_date()

app = Flask(__name__)
CORS(app, origins=[x.strip() for x in os.getenv('CORS_ORIGINS', 'http://localhost:3000,http://127.0.0.1:3000').split(',') if x.strip()])
port = int(os.environ.get("PORT", 5000))

@app.route('/api/results/config')
def results_config():
    minimum, maximum = bounds()
    return jsonify({'year': maximum.year, 'country': RESULTS_COUNTRY,
                    'min_date': minimum.isoformat(), 'max_date': maximum.isoformat(),
                    'default_date': maximum.isoformat() if maximum >= minimum else None})

@app.before_request
def scoped_legacy_results():
    """Rutas antiguas (/, /search, /loteria-*). Responde aquí: no tienen vista propia."""
    paths = {'/loteria-gana-mas':['9'], '/loteria-primera':['1','16'], '/loteria-primera-12am':['1'],
             '/loteria-primera-noche':['16'], '/loteria-la-suerte':['3','10'], '/loteria-la-suerte-12am':['3'],
             '/loteria-la-suerte-tarde':['10'], '/loteria-lotedom':['7'], '/loterias-nacionales':['9','13'],
             '/loteria-nacional':['13'], '/loteria-leidsa':['15'], '/loteria-real':['5'],
             '/loteria-loteka':['12'], '/loteria-loto-leidsa':['19'], '/loteria-loto-mas':['19']}
    path = request.path
    if path.startswith(('/loteria-anguila', '/loteria-americana', '/loteria-florida', '/loteria-new-york')):
        return jsonify({'error':'not_available'}), 404
    if path not in paths and path not in ('/', '/search'):
        return None
    if path == '/search' and not request.args.get('name'):
        return jsonify({'error': "Missing 'name' parameter"}), 400
    try:
        value = request.args.get('date')
        day = datetime.datetime.strptime(value, '%d-%m-%Y').date() if value else default_date()
        if day is None or not allowed_date(day):
            return jsonify({'error':'date_out_of_range'}), 400
    except ValueError:
        return jsonify({'error':'invalid_date'}), 400
    ids = paths.get(path, list(ACTIVE_DRAWS))
    name = request.args.get('name', '').casefold()
    try:
        rows = get_results_by_date(day.isoformat())
        return jsonify([{'id': int(row['lottery_id']), 'name': row['draw_name'],
                         'date': day.strftime('%d-%m-%Y'),
                         'number': '-'.join(str(n).zfill(2) for n in row['numbers'])}
                        for row in rows if str(row['lottery_id']) in ids
                        and ACTIVE_DRAWS.get(str(row['lottery_id'])) == row['draw_name']
                        and (not name or name in row['draw_name'].casefold())])
    except Exception:
        return jsonify({'error':'database_unavailable'}), 503

@app.route('/health')
def health():
    return jsonify({'status': 'ok'})

@app.route('/ready')
def ready():
    try:
        conn = get_connection()
        try:
            with conn.cursor() as cursor:
                limit_statement_time(cursor)
                cursor.execute('SELECT 1')
        finally:
            conn.close()
        return jsonify({'status': 'ready'})
    except Exception:
        return jsonify({'status': 'not_ready'}), 503

# ============================================================
# ENDPOINT: Date Picker — Cache-First
# ============================================================

@app.route('/api/results/date/<date_str>')
def results_by_date(date_str):
    """
    GET /api/results/date/2025-03-11
    Consulta de solo lectura. El trabajador actualiza la base independientemente.
    """
    try:
        requested_date = datetime.datetime.strptime(date_str, '%Y-%m-%d')
    except ValueError:
        return jsonify({"error": "Formato de fecha inválido. Usa YYYY-MM-DD"}), 400

    local_day = business_date()
    days_ago = (local_day - requested_date.date()).days

    if not allowed_date(requested_date.date(), local_day):
        return jsonify({'error': 'date_out_of_range'}), 400

    if days_ago < 0:
        return jsonify({"error": "No se pueden consultar fechas futuras"}), 400

    if days_ago == 0:
        return results_today(local_day)

    try:
        results = [row for row in get_results_by_date(date_str) if ACTIVE_DRAWS.get(str(row.get('lottery_id'))) == row.get('draw_name')]
    except Exception:
        return jsonify({'error': 'database_unavailable', 'date': date_str}), 503
    if results:
        return jsonify({"date": date_str, "source": "database", "results": results})

    return jsonify({"error": "Sin resultados", "date": date_str}), 404


# ============================================================
# ENDPOINT: Resultados del día actual
# ============================================================

def latest_date_or_none():
    """Dato auxiliar: si falla, la respuesta principal sigue siendo válida."""
    try:
        return get_latest_date()
    except Exception:
        logging.warning('latest_date_unavailable')
        return None


@app.route('/api/results/today')
def results_today_cached():
    response = app.make_response(results_today())
    if response.status_code == 200:
        response.headers['Cache-Control'] = 'public, max-age=0, s-maxage=30, stale-while-revalidate=60'
    return response


def results_today(local_day=None):
    day = default_date(local_day)
    if day is None:
        return jsonify({'error': 'date_out_of_range'}), 400
    today_str = day.isoformat()
    try:
        with shared_connection():
            results = [row for row in get_results_by_date(today_str) if ACTIVE_DRAWS.get(str(row.get('lottery_id'))) == row.get('draw_name')]
            status, updated = sync_info()
            payload = {"date": today_str, "source": "database", "results": results,
                       "refresh_status": status, "last_updated": updated}
            if not results:
                payload["latest_date"] = latest_date_or_none()
        return jsonify(payload)
    except Exception:
        return jsonify({"error": "database_unavailable", "date": today_str}), 503


# ============================================================
# ENDPOINTS: Estadísticas y búsqueda de números (solo lectura)
# ============================================================

@app.route('/api/stats/numbers')
def number_stats():
    """GET /api/stats/numbers?days=30 — de 1 a 365 días, hoy incluido."""
    value = request.args.get('days', '30')
    if not re.fullmatch('[0-9]{1,3}', value) or not 1 <= int(value) <= 365:
        return jsonify({'error': 'invalid_days'}), 400
    try:
        return jsonify({'days': int(value), **get_number_stats(int(value))})
    except Exception:
        logging.warning('number_stats_unavailable')
        return jsonify({'error': 'database_unavailable'}), 503


@app.route('/api/results/search')
def results_search():
    """GET /api/results/search?numbers=22,15 — de 1 a 3 números de 00 a 99."""
    value = request.args.get('numbers', '')
    if not re.fullmatch('[0-9]{1,2}(,[0-9]{1,2}){0,2}', value):
        return jsonify({'error': 'invalid_numbers'}), 400
    numbers = list(dict.fromkeys(int(n) for n in value.split(',')))
    try:
        return jsonify({'numbers': [f'{n:02d}' for n in numbers], **search_draws(numbers)})
    except Exception:
        logging.warning('results_search_unavailable')
        return jsonify({'error': 'database_unavailable'}), 503


# ============================================================
# ENDPOINT: Sorteos de la Loto (lectura pública, escritura con clave)
# ============================================================

def loto_write_error():
    """None si la petición trae LOTO_ADMIN_KEY. Una clave corta equivale a no tenerla."""
    expected = os.getenv('LOTO_ADMIN_KEY', '')
    if len(expected) < 16:
        return jsonify({'error': 'writes_disabled'}), 503
    # El navegador la envía con encodeURIComponent: una cabecera no admite tildes ni ñ.
    given = unquote(request.headers.get('X-Loto-Key', ''))
    if not hmac.compare_digest(given.encode('utf-8'), expected.encode('utf-8')):
        return jsonify({'error': 'unauthorized'}), 401
    return None


@app.route('/api/loto/draws')
def loto_draws():
    """Todos los sorteos, o solo los últimos con ?limit=1."""
    limit = request.args.get('limit')
    if limit is not None and (not re.fullmatch('[0-9]{1,4}', limit) or int(limit) < 1):
        return jsonify({'error': 'invalid_limit'}), 400
    try:
        return jsonify({'draws': loto.list_draws(int(limit) if limit else None)})
    except Exception:
        logging.warning('loto_draws_unavailable')
        return jsonify({'error': 'database_unavailable'}), 503


@app.route('/api/loto/draws', methods=['POST'])
def loto_save():
    denied = loto_write_error()
    if denied:
        return denied
    data = request.get_json(silent=True)
    try:
        draw = loto.parse_draw(data)
    except loto.InvalidDraw as exc:
        return jsonify({'error': str(exc)}), 400
    try:
        status, saved = loto.save_draw(draw, replace=data.get('replace') is True)
    except Exception:
        logging.error('loto_save_failed')
        return jsonify({'error': 'database_unavailable'}), 503
    return jsonify({'status': status, 'draw': saved}), {'created': 201, 'replaced': 200, 'exists': 409}[status]


@app.route('/api/loto/draws/<day>', methods=['DELETE'])
def loto_delete(day):
    denied = loto_write_error()
    if denied:
        return denied
    try:
        parsed = loto.parse_date(day)
    except loto.InvalidDraw as exc:
        return jsonify({'error': str(exc)}), 400
    try:
        deleted = loto.delete_draw(parsed)
    except Exception:
        logging.error('loto_delete_failed')
        return jsonify({'error': 'database_unavailable'}), 503
    return (jsonify({'status': 'deleted'}), 200) if deleted else (jsonify({'error': 'not_found'}), 404)


# ============================================================
# ENDPOINT: Job de archivado (protegido, solo desde cron)
# ============================================================

@app.route('/api/admin/archive', methods=['POST'])
def run_archive():
    secret = request.headers.get('X-Admin-Secret')
    expected = os.getenv('ADMIN_SECRET')
    if not expected or not secret or not hmac.compare_digest(secret.encode('utf-8'), expected.encode('utf-8')):
        return jsonify({"error": "No autorizado"}), 401
    try:
        result = archive_and_cleanup(months_to_keep=12)
        return jsonify(result)
    except Exception:
        app.logger.error('Archive operation failed')
        return jsonify({"error": "Error interno"}), 500


if __name__ == '__main__':
    app.run(port=port)
