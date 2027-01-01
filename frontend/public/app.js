document.addEventListener('DOMContentLoaded', () => {
  const $ = id => document.getElementById(id);
  const catalog = [
    [1,'La Primera','La Primera Día','#0f766e','card-primera'],
    [3,'La Suerte Dominicana','La Suerte 12:30','#7e22ce','card-suerte'],
    [5,'Lotería Real','Quiniela Real','#b91c1c','card-real'],
    [7,'LoteDom','Quiniela LoteDom','#b45309'],
    [9,'Lotería Nacional','Gana Más','#1d4ed8'],[10,'La Suerte Dominicana','La Suerte 18:00','#7e22ce'],
    [12,'Loteka','Quiniela Loteka','#c2410c','card-loteka'],
    [13,'Lotería Nacional','Lotería Nacional','#1d4ed8','card-nacional'],
    [15,'Leidsa','Quiniela Leidsa','#15803d','card-leidsa'],[16,'La Primera','Primera Noche','#0f766e']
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
  /** Cierra el menú móvil y luego ejecuta la acción: si se desplaza antes, el cierre mueve el destino. */
  let pendingAction=null;
  function afterMenu(action){
    const menu=$('navbarNav'), Collapse=globalThis.bootstrap?.Collapse;
    if(!Collapse || !menu?.matches('.show,.collapsing')){ action(); return; }
    const closing=pendingAction; pendingAction=action;
    if(closing) return; // Doble toque: el menú ya se está cerrando.
    const close=()=>{ menu.addEventListener('hidden.bs.collapse',()=>{ const run=pendingAction; pendingAction=null; run(); },{once:true}); Collapse.getOrCreateInstance(menu,{toggle:false}).hide(); };
    // Bootstrap ignora hide() mientras el menú todavía se está abriendo.
    if(menu.classList.contains('collapsing')) menu.addEventListener('shown.bs.collapse',close,{once:true}); else close();
  }
  document.querySelectorAll('.nav-scroll[data-target]').forEach(a=>a.addEventListener('click',e=>{ e.preventDefault(); afterMenu(()=>$(a.dataset.target)?.scrollIntoView({behavior:'smooth'})); }));
  function render(results, payload={}, date=null) {
    if (!grid) return;
    const byId=new Map(results.map(item=>[String(item.lottery_id),item])); grid.replaceChildren();
    for (const [id,operator,name,color,anchor] of catalog) {
      const item=byId.get(String(id)), col=el('div','col-md-6'), card=el('article','lottery-card'), header=el('div','card-header-custom'), body=el('div','card-body-custom');
      col.id=anchor || `card-draw-${id}`; col.dataset.drawId=String(id); header.style.setProperty('--gc1',color); header.style.setProperty('--gc2',color); header.append(el('span','card-name',operator));
      body.append(el('h2','draw-name',name)); const state=item?.result_status || item?.status;
      // Sin etiqueta: el resultado es normal. `date` solo llega si la consulta respondió.
      const label=states[state] || (payload.refresh_status==='stale' && item?'Desactualizado':item && Array.isArray(item.numbers) && item.numbers.length?'':date===today()?'Aún sin publicar':'Sin información');
      if(label) body.append(el('p','draw-status',label));
      if(item){ const when=[label || dateText(item.draw_date)!==dateText(date)?`Fecha del sorteo: ${dateText(item.draw_date)}`:'',item.draw_time].filter(Boolean).join(' · ');
        if(when) body.append(el('p','fecha-badge',when)); const balls=el('div','loto-balls');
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
    const promise=(async()=>{try{const data=await fetchDate(date); if(ticket!==serial)return; displayed=Array.isArray(data.results)?data.results.filter(inScope):[];displayedDate=date;render(displayed,data,date);
      if(!displayed.length){if(date===today())notice(data.latest_date?'Todavía no tenemos resultados de hoy.':'Todavía no tenemos resultados de hoy. Vuelve a intentarlo más tarde.',data.latest_date||null);else notice('Sin información histórica para esta fecha.',null);}
      if($('interface-updated'))$('interface-updated').textContent=`Consultado a las ${new Intl.DateTimeFormat('es-DO',{timeZone:'America/Santo_Domingo',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date())}${data.last_updated?` · Última sincronización: ${clock(data.last_updated)}`:''}`;
    }catch(e){if(ticket!==serial)return;if(displayedDate!==date){displayed=[];displayedDate=null;render([]);}if(e.status===404)notice('Sin información histórica para esta fecha.',null);else notice('Servicio temporalmente indisponible. Los resultados mostrados pueden estar desactualizados.');}
    finally{if(inFlight?.promise===promise)inFlight=null;}})(); inFlight={date,promise};return promise;
  }
  function updateArrows(){ if($('btn-anterior'))$('btn-anterior').disabled=!selected||selected<=minDate; if($('btn-siguiente'))$('btn-siguiente').disabled=!selected||selected>=maxDate(); }
  function select(date){if(!date||date<minDate||date>maxDate()){notice('Fecha fuera del período disponible.');return;}selected=date;updateArrows();if(picker){picker.value=date;picker.min=minDate;picker.max=maxDate();}if($('hero-title'))$('hero-title').textContent=date===today()?'Resultados de Hoy':`Resultados del ${dateText(date)}`;document.title=`TuNumeroLoteriaRD — Resultados del ${longDate(date)}`;return load(date);}
  updateArrows();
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
  const ready=!grid?Promise.resolve():fetch('/api/results/config',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(config=>{
    if(config?.min_date) minDate=config.min_date;
    const follow=selected===lastDay;
    lastDay=today();
    if(prior) prior.min=minDate;
    searchFrom();
    return select(follow || selected<minDate ? defaultDate() : selected);
  }).catch(()=>select(defaultDate()));
  const inputs=['num1','num2','num3'].map($).filter(Boolean);
  inputs.forEach((input,i)=>input.addEventListener('input',()=>{input.value=input.value.replace(/\D/g,'').slice(0,2);if(input.value.length===2)inputs[i+1]?.focus();}));
  const searchStatus=$('busqueda-estado'), searchRows=$('consultar-resultados');
  function searchFrom(){ if($('busqueda-desde')) $('busqueda-desde').textContent=`Busca en todos los resultados desde el ${dateText(minDate)}.`; }
  searchFrom();
  let searches=0;
  async function search(){
    if(!searchStatus||!searchRows) return;
    const ticket=++searches, query=[...new Set(inputs.map(i=>i.value).filter(Boolean).map(num))];
    searchRows.replaceChildren();
    if(!query.length){ searchStatus.textContent='Introduce al menos un número.'; return; }
    searchStatus.textContent='Buscando…';
    try{
      const response=await fetch(`/api/results/search?numbers=${query.join(',')}`);
      if(!response.ok) throw new Error('HTTP');
      const data=await response.json();
      if(ticket!==searches) return;
      const since=`desde el ${dateText(data.from)}`, asked=query.join(', ');
      if(!data.total){ searchStatus.textContent=`Ningún sorteo tiene ${asked} ${since}.`; return; }
      searchStatus.textContent=`${data.total} ${data.total===1?'sorteo tiene':'sorteos tienen'} ${asked} ${since}.${data.total>data.results.length?` Se muestran los ${data.results.length} más recientes.`:''}`;
      data.results.forEach(item=>{ const nums=item.numbers.map(num); searchRows.append(el('p','consultar-match',`${item.draw_name} · ${dateText(item.draw_date)} · ${nums.join(' - ')} · ${query.map(n=>`${n}: posición ${nums.indexOf(n)+1}`).join(', ')}`)); });
    }catch{ if(ticket===searches) searchStatus.textContent='No se pudo buscar. Inténtalo de nuevo.'; }
  }
  $('form-numeros')?.addEventListener('submit',e=>{ e.preventDefault(); search(); });
  // Enlace directo: ?consultar=22 o ?consultar=22,15
  const asked=globalThis.location?.search ? new URLSearchParams(globalThis.location.search).get('consultar') : null;
  if(asked!==null && inputs.length){
    if(/^\d{1,2}([ ,]\d{1,2}){0,2}$/.test(asked)){
      asked.split(/[ ,]/).forEach((n,i)=>{ inputs[i].value=num(n); });
      search();
    }else if(searchStatus) searchStatus.textContent='El enlace no trae números válidos. Escribe de 1 a 3 números de 00 a 99.';
    // Las tarjetas cambian la altura de la página: se desplaza cuando ya están puestas.
    ready.then(()=>$('seccion-consultar')?.scrollIntoView({behavior:'smooth'}));
  }
  // En móvil el botón flotante se oculta mientras el formulario está a la vista (ver styles.css).
  if($('form-numeros') && globalThis.IntersectionObserver) new IntersectionObserver(([entry])=>$('btn-refresh')?.classList.toggle('sobre-formulario',entry.isIntersecting)).observe($('form-numeros'));
  const panel=$('stats-panel');
  async function stats(tab){
    if(!panel) return;
    panel.hidden=false;
    document.querySelectorAll('.stats-tab').forEach(t=>t.classList.toggle('active',t.dataset.tab===tab));
    document.querySelectorAll('.stats-pane').forEach(p=>p.hidden=p.id!==`tab-${tab}`);
    const target=$(`${tab}-content`);
    if(tab==='anteriores' || !target) return;
    target.textContent='Cargando…';
    try{
      const response=await fetch('/api/stats/numbers?days=30');
      if(!response.ok) throw new Error('HTTP');
      const data=await response.json();
      if(!data.total_draws){ target.textContent='Sin datos disponibles.'; return; }
      const rows=[...data.numbers].sort((a,b)=>(tab==='calientes'?b.count-a.count:a.count-b.count)||a.number.localeCompare(b.number)).slice(0,10);
      target.replaceChildren(el('p','stats-period',`Del ${dateText(data.from)} al ${dateText(data.to)} · ${data.total_draws} ${data.total_draws===1?'sorteo':'sorteos'}`),
        ...rows.map(r=>el('p','',`${r.number}: ${r.count} ${r.count===1?'vez':'veces'}`)));
    }catch{ target.textContent='No se pudieron cargar las estadísticas. Inténtalo de nuevo.'; }
  }
  function openStats(tab){ stats(tab); if(panel){ panel.focus({preventScroll:true}); panel.scrollIntoView({behavior:'smooth'}); } }
  document.querySelectorAll('.stats-nav-link[data-stats]').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();afterMenu(()=>openStats(a.dataset.stats));}));document.querySelectorAll('.stats-tab').forEach(t=>t.addEventListener('click',()=>stats(t.dataset.tab)));$('btn-stats-close')?.addEventListener('click',()=>{if(panel)panel.hidden=true;});
  const prior=$('fecha-anteriores');if(prior){prior.value=defaultDate()||'';prior.min=minDate;prior.max=maxDate();}$('btn-buscar-anteriores')?.addEventListener('click',async()=>{const target=$('anteriores-content');if(!target||!prior)return;if(prior.value<minDate||prior.value>maxDate()){target.textContent='Fecha fuera del período disponible.';return;}target.textContent='Cargando…';try{const data=await fetchDate(prior.value);target.replaceChildren();(data.results||[]).filter(inScope).forEach(item=>target.append(el('p','anteriores-row',`${item.draw_name} · ${dateText(item.draw_date)} · ${(item.numbers||[]).map(num).join(' - ')}`)));if(!target.childNodes.length)target.textContent='Sin información histórica.';}catch{target.textContent='No se pudo consultar la fecha.';}});
});
