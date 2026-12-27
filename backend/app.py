import datetime
from flask import Flask, jsonify, Response, request
from flask_cors import CORS, cross_origin
import re
import urllib.request
from bs4 import BeautifulSoup
from xml.etree import ElementTree as ET
import os
import json
import hmac
import logging
import threading
import time
import result_scope
import requests
from result_scope import ACTIVE_DRAWS, RESULTS_COUNTRY, allowed_date, bounds, default_date
from db import (
    get_connection, sync_info,
    limit_statement_time,
    get_results_by_date,
    get_latest_date,
    save_results,
    date_exists_in_db,
    archive_and_cleanup,
)

LOTTERY_JSON = os.path.join(os.path.dirname(__file__), 'lottery.json')

class SourceError(Exception):
    pass

def business_date():
    return result_scope.business_date()

def fetch_blocks(path, search_date=None):
    try:
        response = requests.get('https://loteriasdominicanas.com/' + path,
                                params={'date': search_date} if search_date else None,
                                timeout=(3, 8))
        response.raise_for_status()
        if 'html' not in response.headers.get('Content-Type', '').lower():
            raise SourceError('unexpected_content')
        blocks = BeautifulSoup(response.content, 'html.parser').select('div.game-block')
        if not blocks:
            raise SourceError('unexpected_structure')
        return blocks
    except requests.Timeout as exc:
        raise SourceError('timeout') from exc
    except requests.HTTPError as exc:
        raise SourceError('http_' + str(exc.response.status_code)) from exc
    except requests.RequestException as exc:
        raise SourceError('network') from exc


def load_html(search_date=None):
	blocks = []
	errors = []
	for path in ('', 'anguila'):
		try:
			blocks.extend(fetch_blocks(path, search_date))
		except SourceError as exc:
			errors.append(str(exc))
			logging.warning('source_section_failed section=%s reason=%s', path or 'main', exc)
	if errors:
		# A partial response is not eligible for a successful cache refresh.
		_source_state.partial = True
	if not blocks:
		raise SourceError('all_sections_failed')
	return blocks

def load_html_name(search_name,search_date=None):
	return fetch_blocks(search_name, search_date)

_source_state = threading.local()
_refresh_lock = threading.Lock()
_last_refresh = {}

def scraping(search_date=None, search_lotery=None):
	data = []
	loteries_parser = []
  # Cargar JSON en un Archivo
	with open(LOTTERY_JSON, 'r', encoding='utf-8') as file:
		json_data = file.read()
		data = json.loads(json_data)

	if search_lotery:
		data = [item for item in data if  search_lotery.lower() in item["name"].lower()]
	
	if len(data) == 0:
		return data

	# Load HTML 
	games_blocks = load_html(search_date)

	for game_block in games_blocks:
		block = {}
		title = game_block.find("a", "game-title").getText().strip().lower()
		 
		filtered_data = [item for item in data if item["name"].lower() == title]
		if len(filtered_data) == 0:
			continue  

		pather_score = game_block.find_all("span", "score")
		pather_date = game_block.find("div", "session-date").getText().strip()
		score = "-".join(span.text.strip() for span in pather_score)

		block['id'] = filtered_data[0]["id"]
		block['name'] = filtered_data[0]["name"]
		block['date'] = pather_date
		block['number'] = score
		loteries_parser.append(block)

	return sorted(loteries_parser, key=lambda k:k["id"])

def scrapingByName(search_name,search_date=None, search_lotery=None):
	data = []
	loteries_parser = []
  # Cargar JSON en un Archivo
	with open(LOTTERY_JSON, 'r', encoding='utf-8') as file:
		json_data = file.read()
		data = json.loads(json_data)

	
	if search_lotery:
		data = [item for item in data if  search_lotery.lower() in item["name"].lower()]
	
	if len(data) == 0:
		return data

	# Load HTML 
	games_blocks = load_html_name(search_name,search_date)

	for game_block in games_blocks:
		block = {}
		title = game_block.find("a", "game-title").getText().strip().lower()

		filtered_data = [item for item in data if item["name"].lower() == title]
		if len(filtered_data) == 0:
			continue  

		pather_score = game_block.find_all("span", "score")
		pather_date = game_block.find("div", "session-date").getText().strip()
		score = "-".join(span.text.strip() for span in pather_score)

		block['id'] = filtered_data[0]["id"]
		block['name'] = filtered_data[0]["name"]
		block['date'] = pather_date
		block['number'] = score
		loteries_parser.append(block)

	return sorted(loteries_parser, key=lambda k:k["id"])

def JsonUFT8(data=None):
	json_string = json.dumps(data,ensure_ascii = False)
	return Response(json_string, content_type='application/json; charset=utf-8')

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

@app.errorhandler(SourceError)
def source_error_handler(error):
    return jsonify({'error': 'source_unavailable'}), 503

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

@app.route("/", methods=['GET'])
def search_lotery():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	data = scraping(search_date)
	return JsonUFT8(data)
	 
@app.route("/search", methods=['GET'])
def search_lotery_by_name():
	search_query = request.args.get('name', None)
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))

	if not search_query:
		return jsonify({"error": "Missing 'name' parameter"}), 400
	
	data =  scraping(search_date, search_query) 
	return JsonUFT8(data)

@app.route("/loteria-gana-mas", methods=['GET'])
def search_lotery1():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))

	data = scrapingByName("loteria-nacional/gana-mas",search_date,"Gana Más")
	return JsonUFT8(data)


@app.route("/loteria-primera", methods=['GET'])
def search_lotery2():
	search_query = request.args.get('name', "primera")
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("la-primera",search_date, search_query) 
	return JsonUFT8(data)

@app.route("/loteria-primera-12am", methods=['GET'])
def search_lotery3():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("la-primera/quiniela-medio-dia",search_date, "la primera Día")
	return JsonUFT8(data)


@app.route("/loteria-primera-noche", methods=['GET'])
def search_lotery4():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("la-primera/quiniela-noche",search_date, "Primera Noche")
	return JsonUFT8(data)

@app.route("/loteria-la-suerte", methods=['GET'])
def search_lotery6():
	search_query = request.args.get('name', "La Suerte")
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("la-suerte-dominicana",search_date, search_query)
	return JsonUFT8(data)


@app.route("/loteria-la-suerte-12am", methods=['GET'])
def search_lotery7():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("la-suerte-dominicana/quiniela",search_date, "La Suerte 12:30")
	return JsonUFT8(data)

@app.route("/loteria-la-suerte-tarde", methods=['GET'])
def search_lotery8():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("la-suerte-dominicana/quiniela-tarde",search_date, "La Suerte 18:00")
	return JsonUFT8(data)


@app.route("/loteria-lotedom", methods=['GET'])
def search_lotery9():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("lotedom",search_date, "Quiniela LoteDom")
	return JsonUFT8(data)


@app.route("/loteria-anguila", methods=['GET'])
def search_lotery10():
	search_query = request.args.get('name', "Anguila")
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("anguila",search_date, search_query)
	return JsonUFT8(data)

@app.route("/loteria-anguila-10am", methods=['GET'])
def search_loteryAng():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("anguila/anguila-manana",search_date, "Anguila Mañana")
	return JsonUFT8(data)

@app.route("/loteria-anguila-12am", methods=['GET'])
def search_loteryAng12():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("anguila/anguila-medio-dia",search_date, "Anguila Medio Día")
	return JsonUFT8(data)

@app.route("/loteria-anguila-6pm", methods=['GET'])
def search_loteryAng6pm():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("anguila/anguila-tarde",search_date, "Anguila Tarde")
	return JsonUFT8(data)

@app.route("/loteria-anguila-9pm", methods=['GET'])
def search_loteryAng9pm():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("anguila/anguila-noche",search_date, "Anguila Noche")
	return JsonUFT8(data)

@app.route("/loterias-nacionales", methods=['GET'])
def search_lotery11():
	search_query = request.args.get('name', None)
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("loteria-nacional",search_date, search_query)	
	return JsonUFT8(data)

@app.route("/loteria-nacional", methods=['GET'])
def search_lotery12():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("loteria-nacional/quiniela",search_date, "Lotería Nacional")
	return JsonUFT8(data)


@app.route("/loteria-leidsa", methods=['GET'])
def search_lotery13():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("leidsa", search_date, "Quiniela Leidsa")
	return JsonUFT8(data)

@app.route("/loteria-real", methods=['GET'])
def search_lotery14():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("loto-real", search_date, "Quiniela Real")
	return JsonUFT8(data)


@app.route("/loteria-loteka", methods=['GET'])
def search_lotery15():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("loteka", search_date, "Quiniela Loteka")
	return JsonUFT8(data)


@app.route("/loteria-loto-leidsa", methods=['GET'])
def search_lotery_loto_leidsa():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))

	data = scrapingByName("leidsa", search_date, "Loto - Super Loto Más")
	return JsonUFT8(data)


@app.route("/loteria-loto-mas", methods=['GET'])
def search_lotery_loto_mas():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))

	data = scrapingByName("leidsa", search_date, "Loto - Super Loto Más")
	return JsonUFT8(data)


@app.route("/loteria-americana", methods=['GET'])
def search_lotery16():
	search_query = request.args.get('name', None)
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("americanas",search_date, search_query)
	return JsonUFT8(data)

@app.route("/loteria-florida-tarde", methods=['GET'])
def search_lotery17():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("americanas/florida-tarde",search_date, "Florida Día")
	return JsonUFT8(data)

@app.route("/loteria-florida-noche", methods=['GET'])
def search_lotery18():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("americanas/florida-noche",search_date, "Florida Noche")
	return JsonUFT8(data)	

@app.route("/loteria-new-york-12am", methods=['GET'])
def search_lotery19():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("americanas/new-york-medio-dia",search_date, "New York Tarde")
	return JsonUFT8(data)

@app.route("/loteria-new-york-noche", methods=['GET']) 
def search_lotery20():
	search_date = request.args.get('date', datetime.datetime.now().strftime("%d-%m-%Y"))
	
	data = scrapingByName("americanas/new-york-noche",search_date, "New York Noche")
	return JsonUFT8(data)


# ============================================================
# ADAPTADOR: conecta scraping() existente con el formato de BD
# ============================================================

def scrape_for_date(date_str):
    """
    Llama a scraping() con la fecha en formato DD-MM-YYYY y convierte
    el resultado al formato de BD: {lottery_id, draw_name, draw_date, numbers, extra}.
    """
    dt = datetime.datetime.strptime(date_str, '%Y-%m-%d')
    formatted = dt.strftime('%d-%m-%Y')
    raw = scraping(formatted)
    with open(LOTTERY_JSON, encoding='utf-8') as catalog_file:
        catalog = {str(row['id']): row['name'] for row in json.load(catalog_file)}
    seen = set()
    results = []
    for item in raw:
        key = (str(item.get('id', '')), item.get('name', ''))
        if key in seen:
            continue
        try:
            actual_date = datetime.datetime.strptime(item.get('date', ''), '%d-%m-%Y').date()
            nums_raw = item.get('number', '').split('-')
            if actual_date.isoformat() != date_str or not all(re.fullmatch(r'\d{1,2}', n.strip()) for n in nums_raw):
                raise ValueError('date or number')
            nums = [int(n) for n in nums_raw]
            # The combined Loto block requires separate, verified game rules.
            if catalog.get(key[0]) != key[1] or not key[0].isdigit() or not 1 <= int(key[0]) <= 18 or len(nums) != 3 or any(n > 99 for n in nums):
                raise ValueError('unverified draw or incomplete result')
        except (ValueError, TypeError):
            logging.warning('result_rejected lottery_id=%s reason=invalid_or_unverified', key[0])
            continue
        seen.add(key)
        results.append({
            'lottery_id': key[0],
            'draw_name':  key[1],
            'draw_date':  date_str,
            'numbers':    nums,
            'extra':      None,
        })
    return results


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
def results_today(local_day=None):
    day = default_date(local_day)
    if day is None:
        return jsonify({'error': 'date_out_of_range'}), 400
    today_str = day.isoformat()
    try:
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
