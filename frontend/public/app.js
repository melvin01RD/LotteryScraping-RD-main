document.addEventListener('DOMContentLoaded', () => {
  const $ = id => document.getElementById(id);
  const catalog = [
    [1,'La Primera','La Primera Día','#14b8a6','card-primera'],
    [3,'La Suerte Dominicana','La Suerte 12:30','#a855f7','card-suerte'],
    [5,'Lotería Real','Quiniela Real','#ef4444','card-real'],
    [7,'LoteDom','Quiniela LoteDom','#d97706'],
    [9,'Lotería Nacional','Gana Más','#3b82f6'],[10,'La Suerte Dominicana','La Suerte 18:00','#a855f7'],
    [12,'Loteka','Quiniela Loteka','#f97316','card-loteka'],
    [13,'Lotería Nacional','Lotería Nacional','#3b82f6','card-nacional'],
    [15,'Leidsa','Quiniela Leidsa','#22c55e','card-leidsa'],[16,'La Primera','Primera Noche','#14b8a6']
    // Loto (19) queda oculto hasta confirmar sus IDs con el proveedor.
  ];
  const grid = document.querySelector('main.main-content > .row'), picker = $('fecha-picker'), error = $('global-error');
  const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santo_Domingo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  let minDate='2026-01-01', maxDate=today, lastDay=today();
  const permitted=()=>maxDate()>=minDate;
  const defaultDate=()=>permitted()?maxDate():null;
  const shift = (date, days) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10); };
  const dateText = value => { const s = String(value || ''); const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (m) return `${m[3]}/${m[2]}/${m[1]}`; const d = new Date(s); return Number.isNaN(d.valueOf()) ? '—' : new Intl.DateTimeFormat('es-DO',{timeZone:'UTC'}).format(d); };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className=cls; if (text != null) n.textContent=text; return n; };
  const num = n => /^\d{1,2}$/.test(String(n)) ? String(n).padStart(2,'0') : String(n);
  const inScope = item => {
    if (!catalog.some(c => String(c[0]) === String(item.lottery_id) && c[2] === item.draw_name)) return false;
    const value = String(item.draw_date || '');
    const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : (Number.isNaN(Date.parse(value)) ? '' : new Date(value).toISOString().slice(0,10));
    return d >= minDate && d <= maxDate();
  };
  const longDate = date => new Intl.DateTimeFormat('es-DO',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'}).format(new Date(`${date}T12:00:00Z`));
  const clock = value => { const d=new Date(value); return Number.isNaN(d.valueOf()) ? String(value) : new Intl.DateTimeFormat('es-DO',{timeZone:'America/Santo_Domingo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(d); };
  function notice(text, latest) {
    if(!error) return;
    error.classList.toggle('global-notice', latest!==undefined);
    error.textContent=text;
    if(latest){ const button=el('button','btn-hoy',`Ver resultados del ${dateText(latest)}`); button.type='button'; button.addEventListener('click',()=>select(latest)); error.append(button); }
    error.hidden=false;
  }
  let selected=defaultDate(), displayed=[], displayedDate=null, inFlight=null, serial=0;
  const states={pending:'Pendiente',not_scheduled:'No programado',corrected:'Corregido',stale:'Desactualizado',deleted:'Retirado',unavailable:'No disponible'};
  function mode(value) { document.body.classList.toggle('light-mode',value==='light'); if ($('toggleDarkMode')) { $('toggleDarkMode').textContent=value==='light'?'☾':'☀'; $('toggleDarkMode').setAttribute('aria-label',value==='light'?'Modo oscuro':'Modo claro'); } }
  mode(localStorage.getItem('color-mode') || 'dark');
  $('toggleDarkMode')?.addEventListener('click',()=>{ const v=document.body.classList.contains('light-mode')?'dark':'light'; localStorage.setItem('color-mode',v); mode(v); });
  if ($('footer-year')) $('footer-year').textContent=today().slice(0,4);
  document.querySelectorAll('.nav-scroll[data-target]').forEach(a=>a.addEventListener('click',e=>{ const target=$(a.dataset.target); if(target){e.preventDefault();target.scrollIntoView({behavior:'smooth'});} }));
  function render(results, payload={}) {
    if (!grid) return;
    const byId=new Map(results.map(item=>[String(item.lottery_id),item])); grid.replaceChildren();
    for (const [id,operator,name,color,anchor] of catalog) {
      const item=byId.get(String(id)), col=el('div','col-md-6'), card=el('article','lottery-card'), header=el('div','card-header-custom'), body=el('div','card-body-custom');
      col.id=anchor || `card-draw-${id}`; col.dataset.drawId=String(id); header.style.setProperty('--gc1',color); header.style.setProperty('--gc2',color); header.append(el('span','card-name',operator));
      body.append(el('h2','draw-name',name)); const state=item?.result_status || item?.status;
      const label=states[state] || (payload.refresh_status==='stale' && item?'Desactualizado':item && Array.isArray(item.numbers) && item.numbers.length?'Disponible':'Sin información');
      body.append(el('p','draw-status',label));
      if(item){ body.append(el('p','fecha-badge',`Fecha del sorteo: ${dateText(item.draw_date)}${item.draw_time?` · ${item.draw_time}`:''}`)); const balls=el('div','loto-balls');
        if(state!=='deleted' && Array.isArray(item.numbers)) item.numbers.forEach(n=>balls.append(el('span','loto-ball',num(n))));
        if(state!=='deleted' && item.extra!=null && item.extra!=='') (Array.isArray(item.extra)?item.extra:[item.extra]).forEach(n=>balls.append(el('span','loto-ball loto-ball-extra',num(n))));
        body.append(balls); if(item.updated_at) body.append(el('p','draw-meta',`Actualización del resultado: ${item.updated_at}`)); }
      card.append(header,body); col.append(card); grid.append(col);
    }
  }
  async function fetchDate(date){ const response=await fetch(date===today()?'/api/results/today':`/api/results/date/${encodeURIComponent(date)}`,{cache:'no-store'}); if(!response.ok){const e=new Error('HTTP');e.status=response.status;throw e;} return response.json(); }
  async function load(date,silent=false){
    if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<minDate||date>maxDate()){notice('Selecciona una fecha dentro del período disponible.');return;}
    if(inFlight?.date===date)return inFlight.promise;
    const ticket=++serial; if(error)error.hidden=true; if(!silent && displayedDate!==date && grid)grid.replaceChildren(el('p','draw-message','Cargando resultados…'));
    const promise=(async()=>{try{const data=await fetchDate(date); if(ticket!==serial)return; displayed=Array.isArray(data.results)?data.results.filter(inScope):[];displayedDate=date;render(displayed,data);
      if(!displayed.length){if(date===today())notice(data.latest_date?'Todavía no tenemos resultados de hoy.':'Todavía no tenemos resultados de hoy. Vuelve a intentarlo más tarde.',data.latest_date||null);else notice('Sin información histórica para esta fecha.',null);}
      if($('interface-updated'))$('interface-updated').textContent=`Consultado a las ${new Intl.DateTimeFormat('es-DO',{timeZone:'America/Santo_Domingo',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date())}${data.last_updated?` · Última sincronización: ${clock(data.last_updated)}`:''}`;
    }catch(e){if(ticket!==serial)return;if(displayedDate!==date){displayed=[];displayedDate=null;render([]);}if(e.status===404)notice('Sin información histórica para esta fecha.',null);else notice('Servicio temporalmente indisponible. Los resultados mostrados pueden estar desactualizados.');}
    finally{if(inFlight?.promise===promise)inFlight=null;}})(); inFlight={date,promise};return promise;
  }
  function select(date){if(!date||date<minDate||date>maxDate()){notice('Fecha fuera del período disponible.');return;}selected=date;if(picker){picker.value=date;picker.min=minDate;picker.max=maxDate();}if($('hero-title'))$('hero-title').textContent=date===today()?'Resultados de Hoy':`Resultados del ${dateText(date)}`;document.title=`TuNumeroLoteriaRD — Resultados del ${longDate(date)}`;load(date);}
  if(picker){picker.min=minDate;picker.max=maxDate();picker.value=selected||'';picker.addEventListener('change',()=>select(picker.value));}
  $('btn-hoy')?.addEventListener('click',()=>select(defaultDate())); $('btn-ayer')?.addEventListener('click',()=>select(shift(defaultDate()||minDate,-1)));
  $('btn-anterior')?.addEventListener('click',()=>select(shift(selected,-1))); $('btn-siguiente')?.addEventListener('click',()=>select(shift(selected,1)));
  $('btn-refresh')?.addEventListener('click',()=>load(selected,true));
  function refreshDay(){
    if(document.hidden || !grid) return;
    const day=today();
    if(day!==lastDay){
      const follow=selected===lastDay;
      lastDay=day;
      if(picker) picker.max=day;
      if(prior) prior.max=day;
      if($('footer-year')) $('footer-year').textContent=day.slice(0,4);
      if(follow){ select(day); return; }
    }
    if(selected===day) load(day,true);
  }
  setInterval(refreshDay,60000);
  document.addEventListener('visibilitychange',refreshDay);
  if(grid) fetch('/api/results/config',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(config=>{
    if(config?.min_date) minDate=config.min_date;
    const follow=selected===lastDay;
    lastDay=today();
    if(prior) prior.min=minDate;
    select(follow || selected<minDate ? defaultDate() : selected);
  }).catch(()=>select(defaultDate()));
  const inputs=['num1','num2','num3'].map($).filter(Boolean);
  inputs.forEach((input,i)=>input.addEventListener('input',()=>{input.value=input.value.replace(/\D/g,'').slice(0,2);if(input.value.length===2)inputs[i+1]?.focus();}));
  $('btn-consultar')?.addEventListener('click',()=>{const target=$('consultar-resultados');if(!target)return;target.replaceChildren();const query=inputs.map(i=>i.value).filter(Boolean).map(num);
    if(!query.length){target.textContent='Introduce al menos un número.';return;} if(displayedDate!==selected){target.textContent='No hay resultados disponibles para consultar.';return;}
    const matches=displayed.filter(item=>item.result_status!=='deleted'&&Array.isArray(item.numbers)&&query.every(n=>item.numbers.map(num).includes(n)));
    if(!matches.length){target.textContent='No se encontraron coincidencias para la fecha seleccionada.';return;}
    matches.forEach(item=>{const nums=item.numbers.map(num);target.append(el('p','consultar-match',`${item.draw_name} · ${dateText(item.draw_date)} · ${query.map(n=>`${n}: posición ${nums.indexOf(n)+1}`).join(', ')}`));});
  });
  const panel=$('stats-panel');
  function stats(tab){if(!panel)return;panel.hidden=false;document.querySelectorAll('.stats-tab').forEach(t=>t.classList.toggle('active',t.dataset.tab===tab));document.querySelectorAll('.stats-pane').forEach(p=>p.hidden=p.id!==`tab-${tab}`);if(tab==='anteriores')return;
    const target=$(`${tab}-content`);if(!target)return;target.replaceChildren();const counts=new Map();displayed.filter(x=>x.result_status!=='deleted').forEach(x=>(Array.isArray(x.numbers)?x.numbers:[]).forEach(n=>{const v=num(n);if(/^\d{2}$/.test(v))counts.set(v,(counts.get(v)||0)+1);}));const rows=[...counts].sort((a,b)=>tab==='calientes'?b[1]-a[1]:a[1]-b[1]).slice(0,10);if(!rows.length)target.textContent='Sin datos disponibles.';else rows.forEach(([n,c])=>target.append(el('p','',`${n}: ${c} veces`)));}
  document.querySelectorAll('.stats-nav-link[data-stats]').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();stats(a.dataset.stats);}));document.querySelectorAll('.stats-tab').forEach(t=>t.addEventListener('click',()=>stats(t.dataset.tab)));$('btn-stats-close')?.addEventListener('click',()=>{if(panel)panel.hidden=true;});
  const prior=$('fecha-anteriores');if(prior){prior.value=defaultDate()||'';prior.min=minDate;prior.max=maxDate();}$('btn-buscar-anteriores')?.addEventListener('click',async()=>{const target=$('anteriores-content');if(!target||!prior)return;if(prior.value<minDate||prior.value>maxDate()){target.textContent='Fecha fuera del período disponible.';return;}target.textContent='Cargando…';try{const data=await fetchDate(prior.value);target.replaceChildren();(data.results||[]).filter(inScope).forEach(item=>target.append(el('p','anteriores-row',`${item.draw_name} · ${dateText(item.draw_date)} · ${(item.numbers||[]).map(num).join(' - ')}`)));if(!target.childNodes.length)target.textContent='Sin información histórica.';}catch{target.textContent='No se pudo consultar la fecha.';}});
});
