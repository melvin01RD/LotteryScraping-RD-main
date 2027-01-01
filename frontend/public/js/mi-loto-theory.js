// Pone a prueba las teorías sobre números con matemática exacta. Sin DOM.
import { formatNumber, frequency, ranked, validateDraws } from './mi-loto-core.js';

export const NUMBERS = 40, PICK = 6, WARMUP = 50;

/** Une varias listas por fecha; las últimas tienen prioridad. */
export function mergeDraws(...lists) {
  const byDate = new Map();
  for (const list of lists) for (const draw of validateDraws(list)) byDate.set(draw.date, draw);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function choose(n, k) {
  let result = 1;
  for (let i = 1; i <= k; i++) result = result * (n - k + i) / i;
  return Math.round(result);
}
/** Probabilidad exacta de acertar k de los seis números con una jugada cualquiera. */
export const hitProbability = k => choose(PICK, k) * choose(NUMBERS - PICK, PICK - k) / choose(NUMBERS, PICK);

export const COMBINATIONS = choose(NUMBERS, PICK);
export const ODDS = [
  ['Loto: 6 aciertos', COMBINATIONS],
  ['Loto + Más', COMBINATIONS * 12],
  ['Loto + Más + Súper Más', COMBINATIONS * 12 * 15],
  ['5 aciertos', 1 / hitProbability(5)],
  ['4 aciertos', 1 / hitProbability(4)],
  ['3 aciertos', 1 / hitProbability(3)],
];

export const EXPECTED_HITS = PICK * PICK / NUMBERS;
const HIT_VARIANCE = EXPECTED_HITS * (1 - PICK / NUMBERS) * (NUMBERS - PICK) / (NUMBERS - 1);

function logGamma(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
  let y = x, sum = 1.000000000190015;
  for (const value of c) sum += value / ++y;
  const t = x + 5.5;
  return (x + 0.5) * Math.log(t) - t + Math.log(2.5066282746310005 * sum / x);
}
/** P(X² ≥ value) con df grados de libertad: gamma incompleta regularizada superior. */
export function chiSquareTail(value, df) {
  if (value <= 0) return 1;
  const a = df / 2, x = value / 2, factor = Math.exp(a * Math.log(x) - x - logGamma(a));
  if (x < a + 1) {
    let term = 1 / a, sum = term;
    for (let n = a + 1; term > sum * 1e-14; n++) { term *= x / n; sum += term; }
    return 1 - sum * factor;
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2; d = 1 / (an * d + b); c = b + an / c;
    h *= d * c;
    if (Math.abs(d * c - 1) < 1e-14) break;
  }
  return factor * h;
}

/** ¿Salen todos los números por igual? En la Loto los seis de un sorteo son distintos, y eso corrige la varianza. */
export function uniformity(draws, game = 'loto') {
  const rows = frequency(draws, game), size = rows.length, p = (game === 'loto' ? PICK : 1) / size;
  const expected = draws.length * p, variance = draws.length * p * (1 - p);
  const value = draws.length ? rows.reduce((sum, r) => sum + (r.count - expected) ** 2, 0) / variance * (size - 1) / size : 0;
  return { value, df: size - 1, p: chiSquareTail(value, size - 1), expected, sd: Math.sqrt(variance) };
}

/** Por número: veces, desviación frente al azar y sorteos desde la última vez. */
export function numberReport(draws) {
  const { expected, sd } = uniformity(draws), last = Array(NUMBERS + 1).fill(-1);
  draws.forEach((draw, i) => draw.numbers.forEach(n => { last[Number(n)] = i; }));
  return frequency(draws).map(row => ({ ...row, expected, z: sd ? (row.count - expected) / sd : 0,
    gap: draws.length - 1 - last[Number(row.number)] }));
}

export const THEORIES = {
  hot: 'Calientes: los que más salen',
  cold: 'Fríos: los que menos salen',
  overdue: 'Atrasados: los que llevan más sin salir',
  repeat: 'Repetir el sorteo anterior',
};

/** Los seis números que jugaría la teoría con los sorteos dados. window=0 usa todos. */
export function theoryPick(draws, theory, window = 0) {
  if (!Object.hasOwn(THEORIES, theory)) throw new Error('Teoría desconocida.');
  if (!draws.length) throw new Error('No hay sorteos para aplicar la teoría.');
  if (theory === 'repeat') return [...draws.at(-1).numbers].sort();
  const rows = theory === 'overdue'
    ? numberReport(draws).sort((a, b) => b.gap - a.gap || Number(a.number) - Number(b.number))
    : ranked(frequency(window ? draws.slice(-window) : draws), theory === 'cold' ? 'low' : 'high');
  return rows.slice(0, PICK).map(r => r.number).sort();
}

/**
 * Juega la teoría en cada sorteo usando solo los anteriores, como en la vida real.
 * Los primeros WARMUP sorteos solo sirven para aprender. `from` limita los sorteos evaluados.
 */
export function backtest(draws, pick, from = '') {
  const counts = Array(PICK + 1).fill(0);
  let best = null;
  for (let i = WARMUP; i < draws.length; i++) {
    if (draws[i].date < from) continue;
    const played = pick(draws.slice(0, i)), hits = draws[i].numbers.filter(n => played.includes(n)).length;
    counts[hits]++;
    if (!best || hits > best.hits) best = { hits, date: draws[i].date };
  }
  const total = counts.reduce((a, b) => a + b, 0);
  const average = total ? counts.reduce((sum, n, hits) => sum + n * hits, 0) / total : 0;
  return { counts, total, average, best, z: total ? (average - EXPECTED_HITS) / Math.sqrt(HIT_VARIANCE / total) : 0 };
}
