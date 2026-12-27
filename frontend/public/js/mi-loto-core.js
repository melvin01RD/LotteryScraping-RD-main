export const formatNumber = n => String(n).padStart(2, '0');
export function randomBelow(n, source = globalThis.crypto) {
  if (!Number.isInteger(n) || n < 1 || n > 4294967296 || !source?.getRandomValues) throw new Error('No hay un generador aleatorio seguro disponible.');
  const limit = 4294967296 - (4294967296 % n), value = new Uint32Array(1);
  do { source.getRandomValues(value); } while (value[0] >= limit);
  return value[0] % n;
}
export function generate(fixed = [], mode = 0, source = globalThis.crypto) {
  if (!Number.isInteger(mode) || mode < 0 || mode > 2 || fixed.length > 6 || new Set(fixed).size !== fixed.length || fixed.some(n => !Number.isInteger(n) || n < 1 || n > 40)) throw new Error('Selección inválida.');
  const numbers = [...fixed], pool = Array.from({length: 40}, (_, i) => i + 1).filter(n => !numbers.includes(n));
  while (numbers.length < 6) numbers.push(pool.splice(randomBelow(pool.length, source), 1)[0]);
  numbers.sort((a,b) => a-b);
  return { numbers: numbers.map(formatNumber), mas: mode >= 1 ? formatNumber(1 + randomBelow(12, source)) : null, superMas: mode >= 2 ? formatNumber(1 + randomBelow(15, source)) : null };
}
export function validCombination(c) {
  const inRange = (n,max) => typeof n === 'string' && /^\d{2}$/.test(n) && Number(n) >= 1 && Number(n) <= max;
  return !!c && Array.isArray(c.numbers) && c.numbers.length === 6 && c.numbers.every(n => inRange(n,40)) && new Set(c.numbers).size === 6 && (c.mas == null || inRange(c.mas,12)) && (c.superMas == null || (c.mas != null && inRange(c.superMas,15)));
}
export function combinationKey(c) { return [...c.numbers].sort().join('-') + '|' + (c.mas || '') + '|' + (c.superMas || ''); }
const KEY = 'mi-loto-ai-favorites-v1';
export function loadFavorites(storage) {
  try { const value = JSON.parse(storage.getItem(KEY) || '[]'); if (!Array.isArray(value) || !value.every(c => validCombination(c) && typeof c.id === 'string' && typeof c.createdAt === 'string' && typeof c.name === 'string')) return { items: [], error: 'Los favoritos guardados están dañados; no se modificarán.' }; return { items: value, error: '' }; }
  catch { return {items: [], error:'No se pueden leer los favoritos en este navegador.'}; }
}
export function saveFavorites(storage, items) { try { storage.setItem(KEY, JSON.stringify(items)); return true; } catch { return false; } }
export function simulate(combination, draws) {
  if (!validCombination(combination)) throw new Error('Selecciona seis números válidos.');
  const counts = Array(7).fill(0); let best = null, mas = 0, superMas = 0, masCompared = 0, superCompared = 0;
  for (const draw of draws) { if (!validCombination({...draw, mas:null, superMas:null}) || !isDate(draw.date)) continue;
    const hits = draw.numbers.filter(n => combination.numbers.includes(n)).length; counts[hits]++; if (!best || hits > best.hits) best = { hits, date: draw.date };
    if (combination.mas && draw.mas) { masCompared++; if (combination.mas === draw.mas) mas++; }
    if (combination.superMas && draw.superMas) { superCompared++; if (combination.superMas === draw.superMas) superMas++; }
  }
  return { counts, total: counts.reduce((a,b)=>a+b,0), best, mas, superMas, masCompared, superCompared };
}
export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0,10) === value;
}
export function validateDraws(draws) {
  if (!Array.isArray(draws)) throw new Error('El historial no es válido.');
  const dates = new Set();
  for (const d of draws) {
    if (!isDate(d?.date) || dates.has(d.date) || !validCombination({numbers:d.numbers,mas:d.mas,superMas:d.super_mas}) || !d.mas || !d.super_mas) throw new Error('El historial contiene registros inválidos.');
    dates.add(d.date);
  }
  return [...draws].sort((a,b)=>a.date.localeCompare(b.date));
}
export function validateHistory(data) {
  const draws = validateDraws(data?.draws);
  if (!draws.length || !isDate(data.cutoff) || data.cutoff < draws.at(-1).date) throw new Error('El historial está vacío o su fecha de corte no es válida.');
  const first = draws[0].date.slice(0,4), last = data.cutoff.slice(0,4);
  return { draws, cutoff: data.cutoff, years: first === last ? first : `${first}–${last}` };
}
export function frequency(draws, game='loto') {
  const max = game==='mas'?12:game==='super'?15:40, counts=Array(max).fill(0);
  for (const d of draws) for (const n of (game==='loto'?d.numbers:[game==='mas'?d.mas:d.super_mas])) counts[Number(n)-1]++;
  return counts.map((count,i)=>({number:formatNumber(i+1),count,relative:draws.length ? count/draws.length : 0}));
}
export function ranked(rows,order='high') { return [...rows].sort((a,b)=>order==='number'?Number(a.number)-Number(b.number):((order==='high'?b.count-a.count:a.count-b.count) || Number(a.number)-Number(b.number))); }
export function repeated(draws,size=2) {
  const counts=new Map();
  function combinations(values,start,chosen){if(chosen.length===size){const key=chosen.join(' ');counts.set(key,(counts.get(key)||0)+1);return;}for(let i=start;i<values.length;i++)combinations(values,i+1,[...chosen,values[i]]);}
  for(const draw of draws)combinations([...draw.numbers].sort(),0,[]);
  return [...counts].map(([numbers,count])=>({numbers,count})).sort((a,b)=>b.count-a.count||a.numbers.localeCompare(b.numbers));
}
export function answerQuestion(question, stats = null) {
  const q = question.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  if (/predec|ganador|ganar|pronostic/.test(q)) return 'Los resultados anteriores no permiten predecir un sorteo independiente.';
  if (!stats) return 'Datos insuficientes: no está disponible la fuente estadística original.';
  const months=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const month=months.findIndex(m=>q.includes(m)), draws=month<0?stats:stats.filter(d=>Number(d.date.slice(5,7))===month+1);
  if(!draws.length)return 'No hay sorteos disponibles para ese período.';
  if(/pareja|par de numeros/.test(q)){const pair=repeated(draws)[0];return pair?`La pareja más frecuente es ${pair.numbers}: ${pair.count} veces en ${draws.length} sorteos.`:'Datos insuficientes para calcular parejas.';}
  if(/cuantos sorteos/.test(q))return `Se han analizado ${draws.length} sorteos${month<0?'':' en '+months[month]}.`;
  const number=q.match(/\b([0-9]{1,2})\b/), rows=frequency(draws), item=number?rows[Number(number[1])-1]:null;
  if(/ultima vez|ultima aparicion/.test(q) && item){const last=[...draws].reverse().find(d=>d.numbers.includes(item.number));return last?`El ${item.number} apareció por última vez el ${last.date} en el período consultado.`:`El ${item.number} no aparece en el período consultado.`;}
  if(item && /cuantas veces|salio|aparecio/.test(q))return `El ${item.number} apareció ${item.count} veces en ${draws.length} sorteos.`;
  if(/mas frecuente|mas ha salido|salio mas|mas han salido/.test(q)){const r=ranked(rows), n=/cinco|\b5\b/.test(q)?5:1;return `Más frecuentes: ${r.slice(0,n).map(x=>`${x.number} (${x.count})`).join(', ')}. ${draws.length} sorteos.`;}
  if(/menos frecuente|menos ha salido|salio menos/.test(q)){const r=ranked(rows,'low'), min=r[0].count;return `Menos frecuentes: ${r.filter(x=>x.count===min).map(x=>x.number).join(', ')} (${min} apariciones).`;}
  return 'No puedo interpretar esa pregunta con las reglas disponibles.';
}
