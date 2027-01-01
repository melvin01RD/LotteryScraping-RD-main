import { formatNumber, generate, validCombination, combinationKey, loadFavorites, saveFavorites, answerQuestion, validateHistory, frequency, ranked, repeated, simulate } from './mi-loto-core.js';
import { mergeDraws, numberReport, uniformity, theoryPick, backtest, THEORIES, ODDS } from './mi-loto-theory.js';
const $ = id => document.getElementById(id);
// all: historial completo; draws: solo el período elegido. saved: sorteos de la base de datos.
let fixed = new Set(), current = null, all = null, draws = null, cutoff = '', years = '', archive = [], saved = [];
let storage; try { storage = window.localStorage; } catch { storage = null; }
function theme(value) { document.body.classList.toggle('light-mode', value === 'light'); $('theme').textContent = value === 'light' ? '☾' : '☀'; }
try { theme(storage?.getItem('color-mode') || 'dark'); } catch { theme('dark'); }
$('theme').onclick = () => { const mode = document.body.classList.contains('light-mode') ? 'dark' : 'light'; theme(mode); try { storage?.setItem('color-mode', mode); } catch {} };
document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => { document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b === button)); document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== button.dataset.tab); if (button.dataset.tab === 'favoritos') renderFavorites(); }));
const format = c => c.numbers.join(' ') + (c.mas ? ` · Más ${c.mas}` : '') + (c.superMas ? ` · Súper Más ${c.superMas}` : '');
function render() {
  $('selection').replaceChildren(); const values = current?.numbers || [...fixed].sort((a,b)=>a-b).map(formatNumber);
  for (let i=0;i<6;i++) { const ball=document.createElement('span'); ball.className='ball'; ball.textContent=values[i] || '–'; $('selection').append(ball); }
  for (const [kind,value] of [['extra',current?.mas],['super',current?.superMas]]) if(value){ const ball=document.createElement('span');ball.className=`ball ${kind}`;ball.textContent=value;ball.title=kind==='extra'?'Más':'Súper Más';$('selection').append(ball); }
  $('counter').textContent=`${fixed.size} de 6 números fijos`; document.querySelectorAll('#grid button').forEach(b=>b.setAttribute('aria-pressed',fixed.has(Number(b.dataset.number))));
  $('selected-frequency').textContent=draws && values.length ? `Frecuencia histórica de números seleccionados: ${values.map(n=>`${n}: ${frequency(draws)[Number(n)-1].count}`).join(' · ')}. Las frecuencias no afectan la generación.` : '';
}
for(let n=1;n<=40;n++){ const b=document.createElement('button'); b.type='button'; b.dataset.number=n; b.textContent=formatNumber(n); b.setAttribute('aria-label',`Fijar número ${formatNumber(n)}`); b.onclick=()=>{ if(fixed.has(n))fixed.delete(n);else if(fixed.size<6)fixed.add(n);else { $('message').textContent='Libera un número fijo antes de seleccionar otro.';return; } current=null; if(fixed.size===6 && $('mode').value==='0')current={numbers:[...fixed].sort((a,b)=>a-b).map(formatNumber),mas:null,superMas:null};$('message').textContent='';render(); }; $('grid').append(b); }
$('mode').onchange=()=>{current=null;render()};
$('clear').onclick=()=>{fixed.clear();current=null;$('message').textContent='Selección limpiada.';render()};
function fill(reset){try {if(reset)fixed.clear();current=generate([...fixed],Number($('mode').value));$('message').textContent='Combinación lista.';render();}catch(error){$('message').textContent=error.message;}}
$('fill').onclick=()=>fill(false);$('random').onclick=()=>fill(true);
async function copy(c, target){if(!c || !validCombination(c)){target.textContent='Completa la combinación primero.';return;}try{await navigator.clipboard.writeText(format(c));target.textContent='Combinación copiada.';}catch{target.textContent=`Copia este texto: ${format(c)}`;}}
$('copy').onclick=()=>copy(current,$('message'));
$('save').onclick=()=>{if(!validCombination(current)){$('message').textContent='Completa la combinación primero.';return;} const loaded=loadFavorites(storage);if(loaded.error){$('message').textContent=loaded.error;return;}if(loaded.items.some(c=>combinationKey(c)===combinationKey(current))){$('message').textContent='Esta combinación ya está guardada.';return;}let id;try{id=crypto.randomUUID();}catch{$('message').textContent='No se pudo crear un identificador seguro.';return;}const item={...current,id,name:$('name').value.trim().slice(0,60),createdAt:new Date().toISOString()};$('message').textContent=saveFavorites(storage,[...loaded.items,item])?'Combinación guardada.':'El almacenamiento no está disponible.';};
function renderFavorites(){const target=$('favorites'), status=$('favorites-message'), loaded=loadFavorites(storage);target.replaceChildren();status.textContent=loaded.error;if(!loaded.items.length&&!loaded.error){target.textContent='Aún no tienes combinaciones guardadas.';return;}for(const c of loaded.items){const card=document.createElement('article');card.className='favorite';const title=document.createElement('strong');title.textContent=c.name || 'Mi combinación';const detail=document.createElement('p');detail.textContent=`${format(c)} · ${new Date(c.createdAt).toLocaleDateString('es-DO')}`;const use=document.createElement('button');use.textContent='Usar en simulador';use.onclick=()=>{current={numbers:[...c.numbers],mas:c.mas,superMas:c.superMas};fixed=new Set(c.numbers.map(Number));$('mode').value=c.superMas?'2':c.mas?'1':'0';render();document.querySelector('[data-tab="simulador"]').click();$('simulation').textContent=`Combinación seleccionada: ${format(current)}.`;};const copyButton=document.createElement('button');copyButton.textContent='Copiar';copyButton.onclick=()=>copy(c,status);const del=document.createElement('button');del.textContent='Eliminar';del.onclick=()=>{const result=loadFavorites(storage);if(result.error){status.textContent=result.error;return;}if(saveFavorites(storage,result.items.filter(item=>item.id!==c.id)))renderFavorites();else status.textContent='El almacenamiento no está disponible.';};card.append(title,detail,use,copyButton,del);target.append(card);}}
$('ask').onsubmit=e=>{e.preventDefault();$('answer').textContent=answerQuestion($('question').value,draws);};
const months=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
months.forEach((m,i)=>$('period').add(new Option(m,String(i+1))));
function card(label,value){const a=document.createElement('article'),s=document.createElement('span'),v=document.createElement('strong');s.textContent=label;v.textContent=value;a.append(s,v);$('cards').append(a);}
const longDate=date=>new Intl.DateTimeFormat('es-DO',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}).format(new Date(`${date}T12:00:00Z`));
function displayStats(){if(!draws)return;$('years').textContent=years;$('date').min=all[0].date;$('date').max=cutoff;const rows=frequency(draws),high=ranked(rows),low=ranked(rows,'low');$('coverage').textContent=`${draws.length} sorteos individuales · ${$('year').value || years} · datos al ${longDate(draws.at(-1).date)}.`;$('cards').replaceChildren();card('Sorteos analizados',draws.length);card('Números principales',draws.length*6);card('Más frecuente',`${high[0].number} · ${high[0].count}`);card('Menos frecuente',`${low[0].number} · ${low[0].count}`);card('Inicio del historial',draws[0].date);card('Último sorteo',draws.at(-1).date);const even=rows.filter(x=>Number(x.number)%2===0).reduce((a,x)=>a+x.count,0),decades=[0,0,0,0];rows.forEach(x=>decades[Math.floor((Number(x.number)-1)/10)]+=x.count);$('distribution').textContent=`Pares: ${even} · Impares: ${draws.length*6-even} · Promedio por número: ${(draws.length*6/40).toFixed(1)} · Grupos 01–10 / 11–20 / 21–30 / 31–40: ${decades.join(' / ')}.`;const pairs=repeated(draws,2)[0],trios=repeated(draws,3)[0];$('repeats').textContent=`Pareja: ${pairs.numbers} (${pairs.count} veces) · Trío: ${trios.numbers} (${trios.count} veces).`;renderFrequency();}
function renderFrequency(){if(!draws)return;const month=Number($('period').value),subset=month?draws.filter(d=>Number(d.date.slice(5,7))===month):draws,game=$('game').value,rows=frequency(subset,game),order=ranked(rows,$('order').value),max=Math.max(...rows.map(x=>x.count),1);$('frequency-summary').textContent=`${subset.length} sorteos · ${$('game').selectedOptions[0].textContent} · porcentaje de sorteos.`;const list=$('frequency-list');list.replaceChildren();for(const row of order){const div=document.createElement('div'),label=document.createElement('span'),bar=document.createElement('i'),value=document.createElement('span');div.className='frequency-row';label.textContent=row.number;bar.style.width=`${row.count/max*100}%`;value.textContent=`${row.count} · ${(row.relative*100).toFixed(1)}%`;const track=document.createElement('span');track.className='bar';track.append(bar);div.append(label,track,value);list.append(div);}const map=$('heatmap');map.replaceChildren();for(const row of rows){const button=document.createElement('button');button.textContent=`${row.number} · ${row.count}`;button.style.setProperty('--heat',String(.10+.75*row.count/max));button.setAttribute('aria-label',`Número ${row.number}, ${row.count} apariciones`);button.onclick=()=>{const values=months.map((m,i)=>`${m}: ${frequency(draws.filter(d=>Number(d.date.slice(5,7))===i+1),game)[Number(row.number)-1].count}`);const last=[...draws].reverse().find(d=>(game==='loto'?d.numbers:[game==='mas'?d.mas:d.super_mas]).includes(row.number));const elapsed=last?draws.filter(d=>d.date>last.date).length:null;$('monthly').textContent=`${row.number} · ${values.join(' · ')}. ${last?`Última aparición: ${last.date}; ${elapsed} sorteos transcurridos.`:'Sin apariciones.'}`;};map.append(button);}}
['period','game','order'].forEach(id=>$(id).onchange=renderFrequency);
$('date').onchange=()=>{const d=all?.find(x=>x.date===$('date').value);$('date-result').textContent=d?`${d.date}: ${d.numbers.join(' ')} · Más ${d.mas} · Súper Más ${d.super_mas}`:'No hay un sorteo disponible para esta fecha.';};
$('simulate').onclick=()=>{if(!draws){$('simulation').textContent='Datos históricos no disponibles.';return;}if(!validCombination(current)){$('simulation').textContent='Genera o selecciona una combinación completa primero.';return;}const result=simulate(current,draws.map(d=>({...d,superMas:d.super_mas})));$('simulation').textContent=`Sorteos comparados: ${result.total}. ${result.counts.map((n,i)=>`${i} aciertos: ${n}`).join(' · ')}. Mejor coincidencia: ${result.best.hits} aciertos el ${result.best.date}. ${current.mas?`Más: ${result.mas} coincidencias en ${result.masCompared} sorteos. `:''}${current.superMas?`Súper Más: ${result.superMas} coincidencias en ${result.superCompared} sorteos.`:''}`;};

// ── Carga: archivos publicados primero, base de datos después ──

function setHistory() {
  ({ draws: all, cutoff, years } = validateHistory({ draws: mergeDraws(archive, saved), cutoff: [...archive, ...saved].map(d => d.date).sort().at(-1) }));
  const chosen = $('year').value, options = [...new Set(all.map(d => d.date.slice(0, 4)))].reverse();
  $('year').replaceChildren(new Option(`Todos (${years})`, ''), ...options.map(y => new Option(y, y)));
  $('year').value = options.includes(chosen) ? chosen : '';
  $('year').disabled = false;
  selectPeriod();
}
function selectPeriod() {
  const year = $('year').value;
  draws = year ? all.filter(d => d.date.startsWith(year)) : all;
  displayStats(); render(); renderDraws(); renderTheories();
}
$('year').onchange = selectPeriod;

const json = url => fetch(url).then(r => { if (!r.ok) throw Error(); return r.json(); });
async function load() {
  try {
    archive = (await Promise.all(['/data/loto-2023-2025.json', '/data/loto-2026.json'].map(json))).flatMap(d => validateHistory(d).draws);
    setHistory();
  } catch { archive = []; $('coverage').textContent = 'No se pudieron validar los datos históricos; estadísticas no disponibles.'; }
  try {
    saved = mergeDraws((await json('/api/loto/draws')).draws);
    if (saved.length) setHistory();
    $('origin').textContent = `Base de datos conectada: ${saved.length} sorteos guardados.`;
  } catch { saved = []; $('origin').textContent = 'Base de datos no disponible: se muestran solo los sorteos publicados con la página.'; }
}

// ── Sorteos ──

const PAGE = 20;
let shown = PAGE;
function element(tag, text, className) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; }
function balls(draw, highlight = []) {
  const box = element('div', undefined, 'selection');
  draw.numbers.forEach(n => box.append(element('span', n, highlight.includes(n) ? 'ball hit' : 'ball')));
  for (const [kind, value, title] of [['extra', draw.mas, 'Más'], ['super', draw.super_mas, 'Súper Más']]) if (value) { const b = element('span', value, `ball ${kind}`); b.title = title; box.append(b); }
  return box;
}
function renderDraws() {
  if (!draws) return;
  const wanted = [...new Set(($('draw-search').value.match(/\d+/g) || []).map(n => formatNumber(Number(n))))];
  const found = draws.filter(d => wanted.every(n => d.numbers.includes(n))).reverse();
  $('draw-summary').textContent = wanted.length ? `${found.length} de ${draws.length} sorteos tienen ${wanted.join(', ')}.` : `${draws.length} sorteos.`;
  $('draw-list').replaceChildren(...found.slice(0, shown).map(d => { const row = element('article', undefined, 'draw'); row.append(element('strong', weekday(d.date)), balls(d, wanted)); return row; }));
  $('draw-more').hidden = found.length <= shown;
}
const weekday = date => new Intl.DateTimeFormat('es-DO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00:00Z`));
$('draw-search').oninput = () => { shown = PAGE; renderDraws(); };
$('draw-more').onclick = () => { shown += PAGE; renderDraws(); };

const saveErrors = { unauthorized: 'Clave incorrecta.', writes_disabled: 'El guardado está apagado: falta LOTO_ADMIN_KEY en el servidor (16 caracteres o más).', future_date: 'Esa fecha todavía no ha llegado.', invalid_date: 'La fecha no es válida.', not_found: 'Esa fecha no está guardada en la base de datos.' };
const saveError = body => saveErrors[body?.error] || (body?.error?.startsWith('invalid') ? 'Revisa los números.' : 'No se pudo conectar con la base de datos. No se guardó nada.');
/** Lee "08 16 22 25 31 34 03 13". Devuelve el sorteo o el motivo por el que no vale. */
function readForm() {
  const date = $('draw-date').value, values = ($('draw-numbers').value.match(/\d+/g) || []).map(n => formatNumber(Number(n)));
  if (!date) return { error: 'Elige la fecha.' };
  if (values.length !== 8) return { error: `Escribe ocho números: seis de la Loto, Más y Súper Más. Van ${values.length}.` };
  const draw = { date, numbers: values.slice(0, 6).sort(), mas: values[6], super_mas: values[7] };
  if (!validCombination({ numbers: draw.numbers, mas: draw.mas, superMas: draw.super_mas })) return { error: 'Loto va de 01 a 40 sin repetir, Más de 01 a 12 y Súper Más de 01 a 15.' };
  return { draw };
}
function preview() {
  const { draw, error } = readForm();
  const unusual = draw && ![3, 6].includes(new Date(`${draw.date}T12:00:00Z`).getUTCDay()) ? ' ⚠ La Loto se sortea miércoles y sábado: revisa la fecha.' : '';
  $('draw-preview').textContent = draw ? `${weekday(draw.date)}: ${draw.numbers.join(' ')} · Más ${draw.mas} · Súper Más ${draw.super_mas}.${unusual}` : error;
}
$('draw-date').oninput = $('draw-numbers').oninput = preview;
async function send(url, options) {
  const buttons = $('draw-form').querySelectorAll('button');
  buttons.forEach(b => { b.disabled = true; });
  try {
    // encodeURIComponent: una cabecera no admite tildes ni ñ.
    const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', 'X-Loto-Key': encodeURIComponent($('draw-key').value) } });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch { return { status: 0, body: null }; }
  finally { buttons.forEach(b => { b.disabled = false; }); }
}
$('draw-form').onsubmit = async event => {
  event.preventDefault();
  const { draw, error } = readForm();
  if (error) { $('draw-message').textContent = error; return; }
  const { status, body } = await send('/api/loto/draws', { method: 'POST', body: JSON.stringify({ ...draw, replace: $('draw-replace').checked }) });
  if (status === 409) { const d = body.draw; $('draw-message').textContent = `Esa fecha ya está guardada con ${d.numbers.join(' ')} · ${d.mas} · ${d.super_mas}. Marca "Corregir" para cambiarla.`; return; }
  if (status !== 200 && status !== 201) { $('draw-message').textContent = saveError(body); return; }
  saved = mergeDraws(saved, [body.draw]); setHistory();
  $('draw-message').textContent = `${status === 201 ? 'Sorteo guardado' : 'Sorteo corregido'}: ${weekday(draw.date)}.`;
  $('draw-numbers').value = ''; $('draw-replace').checked = false; $('draw-preview').textContent = '';
};
$('draw-delete').onclick = async () => {
  const date = $('draw-date').value;
  if (!date) { $('draw-message').textContent = 'Elige la fecha.'; return; }
  if (!confirm(`¿Eliminar de la base de datos el sorteo del ${weekday(date)}?`)) return;
  const { status, body } = await send(`/api/loto/draws/${date}`, { method: 'DELETE' });
  if (status !== 200) { $('draw-message').textContent = saveError(body); return; }
  saved = saved.filter(d => d.date !== date);
  if (archive.length || saved.length) setHistory();
  $('draw-message').textContent = archive.some(d => d.date === date) ? 'Eliminado de la base de datos. Sigue visible porque viene en el archivo publicado.' : 'Sorteo eliminado.';
};

// ── Teorías ──

const decimal = (n, digits = 2) => n.toLocaleString('es-DO', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const signed = n => (n > 0 ? '+' : '') + decimal(n, 1);
const windowName = { 0: 'todo el historial', 20: 'últimos 20', 50: 'últimos 50', 100: 'últimos 100' };
const usesWindow = theory => theory === 'hot' || theory === 'cold';
for (const [id, name] of Object.entries(THEORIES)) $('theory').add(new Option(name, id));
$('theory').add(new Option('Mi combinación del generador', 'mine'));
ODDS.forEach(([name, odds]) => $('odds').append(element('li', `${name}: 1 en ${Math.round(odds).toLocaleString('es-DO')}`)));
let picked = null;

/** Evalúa el período elegido, pero la teoría puede aprender de los años anteriores. */
function evaluate(pick) {
  const year = $('year').value;
  return backtest(year ? all.filter(d => d.date.slice(0, 4) <= year) : all, pick, year ? `${year}-01-01` : '');
}
function verdict(z) {
  if (Math.abs(z) < 2) return 'No se distingue de jugar al azar.';
  if (Math.abs(z) < 2.8) return `Quedó ${z > 0 ? 'por encima' : 'por debajo'} del azar, pero dentro de lo que se ve por suerte al probar varias teorías. Compruébala con sorteos nuevos.`;
  return 'Se aleja bastante del azar en este historial. Aun así, lo que cuenta es si se repite en sorteos nuevos.';
}
function renderTheory() {
  if (!all) return;
  const theory = $('theory').value, size = Number($('window').value);
  $('window').disabled = !usesWindow(theory);
  picked = theory === 'mine' ? (validCombination(current) ? [...current.numbers] : null) : theoryPick(all, theory, size);
  $('theory-pick').replaceChildren(...(picked || []).map(n => element('span', n, 'ball')));
  $('theory-use').disabled = !picked || theory === 'mine';
  if (!picked) { $('theory-result').textContent = 'Crea primero una combinación en el Generador.'; return; }
  const r = evaluate(theory === 'mine' ? () => picked : past => theoryPick(past, theory, size));
  $('theory-result').textContent = r.total ? `En ${r.total} sorteos acertó ${decimal(r.average)} números por sorteo; al azar se esperan 0.90. ${r.counts.map((n, i) => `${i} aciertos: ${n}`).join(' · ')}. Su mejor resultado fue ${r.best.hits} aciertos el ${r.best.date}. ${verdict(r.z)}` : 'Este período no tiene sorteos suficientes: los primeros 50 del historial solo sirven para aprender.';
}
function renderTheories() {
  if (!all) return;
  renderTheory();
  const variants = Object.keys(THEORIES).flatMap(t => (usesWindow(t) ? [0, 20, 50, 100] : [0]).map(w => [t, w]));
  const row = cells => { const tr = element('tr'); cells.forEach(c => tr.append(element('td', c))); return tr; };
  $('theory-table').replaceChildren(...variants.map(([t, w]) => {
    const r = evaluate(past => theoryPick(past, t, w));
    return row([THEORIES[t].split(':')[0] + (usesWindow(t) ? ` · ${windowName[w]}` : ''), ...(r.total ? [decimal(r.average), r.counts.slice(3).reduce((a, b) => a + b, 0), signed(r.z)] : ['–', '–', '–'])]);
  }));
  $('uniformity').replaceChildren(...[['loto', 'Loto'], ['mas', 'Más'], ['super', 'Súper Más']].map(([game, name]) => {
    const u = uniformity(draws, game);
    // Con menos de 5 apariciones esperadas la prueba no es fiable.
    if (u.expected < 5) return element('p', `${name}: faltan sorteos para saberlo.`);
    const chance = decimal(u.p * 100, 1);
    return element('p', `${name}: ${u.p >= 0.05 ? 'sí, las diferencias son las normales del azar' : u.p >= 0.01 ? 'hay algo más de diferencia de lo habitual, sin llegar a ser prueba de nada' : 'las diferencias son mayores de lo que explica el azar; revisa primero si hay errores en los datos'}. Un sorteo perfecto daría diferencias así o mayores el ${chance} % de las veces.`);
  }));
  renderNumbers();
}
function renderNumbers() {
  if (!draws) return;
  const order = $('number-order').value, sort = { gap: (a, b) => b.gap - a.gap, high: (a, b) => b.count - a.count, low: (a, b) => a.count - b.count }[order];
  $('number-table').replaceChildren(...numberReport(draws).sort(sort).map(n => { const tr = element('tr'); [n.number, n.count, decimal(n.expected, 1), signed(n.z), n.gap].forEach(c => tr.append(element('td', c))); return tr; }));
}
$('theory').onchange = $('window').onchange = renderTheory;
$('number-order').onchange = renderNumbers;
$('theory-use').onclick = () => {
  fixed = new Set(picked.map(Number)); $('mode').value = '0';
  current = { numbers: [...picked], mas: null, superMas: null };
  render(); document.querySelector('[data-tab="generador"]').click(); $('message').textContent = 'Jugada de la teoría lista.';
};
document.querySelector('[data-tab="teorias"]').addEventListener('click', renderTheory);

render();
load();
