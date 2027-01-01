import { generate, randomBelow, validCombination, combinationKey, loadFavorites, saveFavorites, simulate, answerQuestion, frequency, validateDraws, validateHistory } from '../public/js/mi-loto-core.js';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';

test('genera números válidos sin duplicados y conserva los fijos y ceros', () => {
  for(let i=0;i<100;i++){const c=generate([1,9],2,webcrypto);expect(validCombination(c)).toBe(true);expect(c.numbers).toEqual(expect.arrayContaining(['01','09']));}
});
test('rechaza el sesgo de módulo',()=>{let calls=0;const source={getRandomValues(a){a[0]=calls++ ? 7 : 4294967295;}};expect(randomBelow(10,source)).toBe(7);expect(calls).toBe(2);});
test('favoritos se recuperan y números en distinto orden son duplicados',()=>{const store={value:null,getItem(){return this.value},setItem(k,v){this.value=v}};const c={...generate([1],0,webcrypto),id:'1',createdAt:'2026-01-01',name:''};expect(saveFavorites(store,[c])).toBe(true);expect(loadFavorites(store).items).toEqual([c]);expect(combinationKey(c)).toBe(combinationKey({...c,numbers:[...c.numbers].reverse()}));store.value='{';expect(loadFavorites(store).error).toBeTruthy();expect(saveFavorites({setItem(){throw Error()}},[])).toBe(false);});
test('simula únicamente sorteos individuales proporcionados',()=>{const c={numbers:['01','02','03','04','05','06'],mas:'01',superMas:null};const result=simulate(c,[{date:'2026-01-03',numbers:['01','02','07','08','09','10'],mas:'01'}]);expect(result.total).toBe(1);expect(result.counts[2]).toBe(1);expect(result.best).toEqual({hits:2,date:'2026-01-03'});expect(result.mas).toBe(1);expect(simulate(c,[]).best).toBeNull();});
test('asistente informa datos insuficientes y rechaza predicciones',()=>{expect(answerQuestion('¿Cuál salió más?')).toMatch(/insuficientes/);expect(answerQuestion('Predice el ganador')).toMatch(/no permiten predecir/);});
test('historial individual coincide con todas las frecuencias anuales y mensuales del HTML original',()=>{const data=JSON.parse(readFileSync(new URL('../public/data/loto-2026.json',import.meta.url))), html=readFileSync(new URL('../../backend/Loto-RD-2026.html',import.meta.url),'utf8'), aggregate=JSON.parse(html.match(/const stats=(\[.*\]);/)[1]),draws=validateDraws(data.draws).filter(d=>d.date<='2026-12-16');expect(draws).toHaveLength(100);for(let m=0;m<=12;m++){const subset=m?draws.filter(d=>Number(d.date.slice(5,7))===m):draws;expect(subset).toHaveLength(aggregate[m][0]);for(const [i,game] of ['loto','mas','super'].entries())expect(frequency(subset,game).map(r=>r.count)).toEqual(aggregate[m][i+1]);}expect(answerQuestion('¿Cuántas veces salió el 10?',draws)).toMatch(/27 veces/);expect(answerQuestion('¿Cuántos sorteos se han analizado?',draws)).toMatch(/100 sorteos/);});

describe('validación del historial por estructura y rangos', () => {
  const draw = (date, extra = {}) => ({ date, numbers: ['01','02','03','04','05','06'], mas: '12', super_mas: '15', ...extra });
  const history = (...draws) => ({ cutoff: '2027-01-31', draws });
  test('acepta cualquier cantidad de sorteos y otros años', () => {
    expect(validateHistory(history(draw('2027-01-02'))).years).toBe('2027');
    const result = validateHistory(history(draw('2027-01-02'), draw('2026-12-30')));
    expect(result.years).toBe('2026–2027');
    expect(result.cutoff).toBe('2027-01-31');
    expect(result.draws.map(d => d.date)).toEqual(['2026-12-30', '2027-01-02']);
    expect(simulate({ numbers: draw('').numbers, mas: null, superMas: null }, result.draws).total).toBe(2);
  });
  test('acepta el archivo publicado', () => {
    const data = JSON.parse(readFileSync(new URL('../public/data/loto-2026.json', import.meta.url)));
    expect(validateHistory(data).cutoff).toBe(data.cutoff);
  });
  test.each([
    ['vacío', history()],
    ['sin datos', null],
    ['registro nulo', history(null)],
    ['fecha imposible', history(draw('2027-02-30'))],
    ['fecha duplicada', history(draw('2027-01-02'), draw('2027-01-02'))],
    ['número fuera de rango', history(draw('2027-01-02', { numbers: ['01','02','03','04','05','41'] }))],
    ['número repetido', history(draw('2027-01-02', { numbers: ['01','01','03','04','05','06'] }))],
    ['Más fuera de rango', history(draw('2027-01-02', { mas: '13' }))],
    ['Súper Más fuera de rango', history(draw('2027-01-02', { super_mas: '16' }))],
    ['corte anterior al último sorteo', { cutoff: '2027-01-01', draws: [draw('2027-01-02')] }],
    ['sin fecha de corte', { draws: [draw('2027-01-02')] }],
  ])('rechaza: %s', (_, data) => expect(() => validateHistory(data)).toThrow());
});
