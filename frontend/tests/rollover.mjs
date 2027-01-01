import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { setImmediate } from 'node:timers/promises';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
for (const [start,end] of [['2026-12-31','2027-01-01'],['2027-01-31','2027-02-01'],
  ['2027-02-28','2027-03-01'],['2029-12-31','2030-01-01'],
  ['2028-02-28','2028-02-29'],['2028-02-29','2028-03-01']]) {
  test('Medianoche dominicana '+start, async () => {
    let now=Date.parse(start+'T23:59:40-04:00'), tick;
    class Clock extends Date {
      constructor(...args){ super(...(args.length ? args : [now])); }
    }
    const element=()=>({dataset:{},style:{setProperty(){}},setAttribute(){},append(){},replaceChildren(){},
      addEventListener(type,fn){this[type]=fn;}});
    const picker=element(),prior=element(),grid=element();
    const nodes={'fecha-picker':picker,'fecha-anteriores':prior};
    const document={...element(),getElementById:id=>nodes[id],querySelector:()=>grid,
      querySelectorAll:()=>[],createElement:element,body:{classList:{toggle(){}}}};
    const calls=[];
    runInNewContext(source,{Date:Clock,document,localStorage:{getItem:()=>null},
      setInterval(fn){tick=fn;},fetch:async url=>{
        calls.push(url);
        return {ok:true,json:async()=>({min_date:'2026-01-01',max_date:start,results:[]})};
      }});
    document.DOMContentLoaded();
    await setImmediate();
    assert.equal(picker.value,start);
    now+=60000;
    document.hidden=true;
    tick();
    document.hidden=false;
    document.visibilitychange();
    await setImmediate();
    assert.equal(picker.value,end);
    assert.equal(picker.max,end);
    assert.equal(prior.max,end);
    assert.equal(calls.filter(url=>url.endsWith('/today')).length,2);
    picker.value=start;
    picker.change();
    await setImmediate();
    now+=86400000;
    tick();
    assert.equal(picker.value,start);
    assert.equal(calls.at(-1),'/api/results/date/'+start);
  });
}
