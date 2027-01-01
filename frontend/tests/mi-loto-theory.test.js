import { readFileSync } from 'node:fs';
import { mergeDraws, chiSquareTail, hitProbability, ODDS, uniformity, numberReport, theoryPick, backtest, THEORIES, WARMUP } from '../public/js/mi-loto-theory.js';

const read = name => JSON.parse(readFileSync(new URL(`../public/data/${name}`, import.meta.url))).draws;
const history = mergeDraws(read('loto-2023-2025.json'), read('loto-2026.json'));
const draw = (date, numbers, mas = '01') => ({ date, numbers, mas, super_mas: '01' });
const A = ['01', '02', '03', '04', '05', '06'], B = ['01', '02', '03', '07', '08', '09'];
const day = i => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);

test('el historial publicado no tiene fechas repetidas ni días sin sorteo', () => {
  expect(history).toHaveLength(336);
  for (const d of history) expect([3, 6]).toContain(new Date(`${d.date}T00:00:00Z`).getUTCDay());
});
test('la última lista tiene prioridad al unir', () => {
  const merged = mergeDraws([draw('2026-01-03', A), draw('2026-01-07', A)], [draw('2026-01-03', B)]);
  expect(merged.map(d => d.numbers)).toEqual([B, A]);
  expect(() => mergeDraws([draw('2026-01-03', ['99'])])).toThrow();
});
test('probabilidades exactas', () => {
  expect(ODDS[0][1]).toBe(3838380);
  expect(ODDS[2][1]).toBe(690908400);
  expect([0, 1, 2, 3, 4, 5, 6].reduce((s, k) => s + hitProbability(k), 0)).toBeCloseTo(1, 12);
});
test('cola de chi-cuadrado contra valores de tabla', () => {
  expect(chiSquareTail(54.572, 39)).toBeCloseTo(0.05, 4);
  expect(chiSquareTail(19.675, 11)).toBeCloseTo(0.05, 4);
  expect(chiSquareTail(6.571, 14)).toBeCloseTo(0.95, 3);
  expect(chiSquareTail(0, 5)).toBe(1);
});
test('uniformidad detecta un sorteo trucado y no acusa al real', () => {
  expect(uniformity(Array.from({ length: 50 }, (_, i) => draw(day(i), A))).p).toBeLessThan(1e-6);
  expect(uniformity(history).p).toBeGreaterThan(0.05);
});
test('atraso y frecuencia por número', () => {
  const rows = numberReport([draw(day(0), A), draw(day(1), B)]);
  expect(rows[0]).toMatchObject({ number: '01', count: 2, gap: 0 });
  expect(rows[3]).toMatchObject({ number: '04', count: 1, gap: 1 });
  expect(rows[39]).toMatchObject({ number: '40', count: 0, gap: 2 });
});
test('cada teoría juega lo que dice', () => {
  const draws = [draw(day(0), A), draw(day(1), A), draw(day(2), B)];
  expect(theoryPick(draws, 'hot')).toEqual(A);
  expect(theoryPick(draws, 'hot', 1)).toEqual(B);
  expect(theoryPick(draws, 'cold')).toEqual(['10', '11', '12', '13', '14', '15']);
  expect(theoryPick(draws, 'overdue')).toEqual(['10', '11', '12', '13', '14', '15']);
  expect(theoryPick(draws, 'repeat')).toEqual(B);
  expect(() => theoryPick(draws, 'toString')).toThrow();
  for (const t of Object.keys(THEORIES)) expect(new Set(theoryPick(history, t)).size).toBe(6);
});
test('la prueba histórica nunca ve el sorteo que juega', () => {
  const sizes = [];
  const result = backtest(history, past => { sizes.push(past.length); return theoryPick(past, 'hot'); });
  expect(sizes[0]).toBe(WARMUP);
  expect(sizes.at(-1)).toBe(history.length - 1);
  expect(result.total).toBe(history.length - WARMUP);
  expect(result.counts.reduce((a, b) => a + b)).toBe(result.total);
});
test('la prueba se limita al período pedido y tolera historiales cortos', () => {
  expect(backtest(history, () => A, '2026-01-01').total).toBe(104);
  expect(backtest(history.slice(0, 10), () => A)).toMatchObject({ total: 0, average: 0, z: 0, best: null });
});
