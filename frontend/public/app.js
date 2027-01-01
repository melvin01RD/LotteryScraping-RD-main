document.addEventListener('DOMContentLoaded', () => {
  const $ = id => document.getElementById(id);
  // Las tarjetas están en index.html: cada fila [data-draw-id] es un sorteo.
  // El ID 19 del proveedor sigue sin confirmar; la tarjeta de Loto usa los datos de Mi Loto AI.
  const drawRows = new Map([...document.querySelectorAll('[data-draw-id]')].map(row=>[row.dataset.drawId,row]));
  const drawName = row => row.querySelector('.draw-name').textContent;
  const grid = document.querySelector('main.main-content > .row'), picker = $('fecha-picker'), error = $('global-error');
  const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santo_Domingo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  let minDate='2026-01-01', maxDate=today, lastDay=today();
  const permitted=()=>maxDate()>=minDate;
  const defaultDate=()=>permitted()?maxDate():null;
  const shift = (date, days) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10); };
  /** AAAA-MM-DD a partir de ese formato o de "Fri, 01 Jan 2027 00:00:00 GMT"; '' si no es una fecha. */
  const isoDate = value => { const s=String(value || ''); if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const d=new Date(s); return Number.isNaN(d.valueOf()) ? '' : d.toISOString().slice(0,10); };
  const dateText = value => isoDate(value).split('-').reverse().join('/') || '—';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className=cls; if (text != null) n.textContent=text; return n; };
  const num = n => /^\d{1,2}$/.test(String(n)) ? String(n).padStart(2,'0') : String(n);
  const inScope = item => {
    const row=drawRows.get(String(item.lottery_id)), date=isoDate(item.draw_date);
    return !!row && drawName(row)===item.draw_name && date>=minDate && date<=maxDate();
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
  /** Una bola con su etiqueta visible; `spoken` la completa para lectores de pantalla. */
  function ball(label, value, cls='loto-ball', spoken=''){
    const li=el('li','ball-item'), tag=el('span','ball-label',label);
    tag.append(el('span','visually-hidden',`${spoken}: `)); li.append(tag,el('span',cls,num(value)));
    return li;
  }
  const ballList = items => { const list=el('ol','loto-balls'); list.setAttribute('role','list'); list.append(...items); return list; };
  function fill(row, item, payload, date){
    const info=el('div','draw-info'), state=item?.result_status || item?.status, numbers=Array.isArray(item?.numbers)?item.numbers:[];
    info.append(row.querySelector('.draw-name'));
    // Sin etiqueta: el resultado es normal. `date` solo llega si la consulta respondió.
    const label=states[state] || (payload.refresh_status==='stale' && item?'Desactualizado':numbers.length?'':date===today()?'Aún sin publicar':'Sin información');
    if(label) info.append(el('p','draw-status',label));
    if(!item){ row.replaceChildren(info); return; }
    const when=[label || isoDate(item.draw_date)!==date?`Fecha del sorteo: ${dateText(item.draw_date)}`:'',item.draw_time].filter(Boolean).join(' · ');
    if(when) info.append(el('p','fecha-badge',when));
    if(item.updated_at) info.append(el('p','draw-meta',`Actualización del resultado: ${item.updated_at}`));
    const extra=item.extra==null || item.extra===''?[]:[item.extra].flat();
    const balls=state==='deleted'?[]:[...numbers.map((n,i)=>ball(`${i+1}.º`,n,'loto-ball',' premio')),...extra.map(n=>ball('Extra',n,'loto-ball loto-ball-extra'))];
    row.replaceChildren(info,...(balls.length?[ballList(balls)]:[]));
  }
  function render(results, payload={}, date=null) {
    if (!grid) return;
    const byId=new Map(results.map(item=>[String(item.lottery_id),item]));
    drawRows.forEach((row,id)=>fill(row,byId.get(id),payload,date));
    grid.setAttribute('aria-busy','false');
  }
  /** Bolas de espera en las mismas filas, para que la página no cambie de altura. */
  function showWaiting(){
    if(!grid) return;
    drawRows.forEach(row=>{ const info=el('div','draw-info'); info.append(row.querySelector('.draw-name')); row.replaceChildren(info,ballList([])); });
    grid.setAttribute('aria-busy','true');
  }
  async function fetchDate(date){ const response=await fetch(date===today()?'/api/results/today':`/api/results/date/${encodeURIComponent(date)}`,{cache:'no-store'}); if(!response.ok){const e=new Error('HTTP');e.status=response.status;throw e;} return response.json(); }
  async function load(date,silent=false){
    if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<minDate||date>maxDate()){notice('Selecciona una fecha dentro del período disponible.');return;}
    if(inFlight?.date===date)return inFlight.promise;
    const ticket=++serial; if(error)error.hidden=true; if(!silent && displayedDate!==date)showWaiting();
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
  $('btn-refresh')?.addEventListener('click',()=>{ load(selected,true); loadLoto(); });
  const two=(value,max)=>/^\d{2}$/.test(value) && Number(value)>=1 && Number(value)<=max;
  const validLoto=d=>isoDate(d?.date)===d?.date && Array.isArray(d.numbers) && d.numbers.length===6 && d.numbers.every(n=>two(n,40)) && two(d.mas,12) && two(d.super_mas,15);
  let latestLoto=null;
  /** Último sorteo entre el archivo publicado y la base; con la misma fecha manda la base. */
  async function loadLoto(){
    const box=$('loto-ultimo'); if(!box) return;
    const read=async(url,fromDatabase)=>{
      try{
        const response=await fetch(url); if(!response.ok) return;
        const draw=((await response.json()).draws || []).filter(validLoto).reduce((a,b)=>!a || b.date>a.date?b:a,null);
        if(!draw || (latestLoto && (draw.date<latestLoto.date || (draw.date===latestLoto.date && !fromDatabase)))) return;
        latestLoto=draw;
        $('loto-fecha').textContent=`${longDate(draw.date)} de ${draw.date.slice(0,4)}`;
        $('loto-numeros').replaceChildren(...draw.numbers.map(n=>{ const li=el('li','ball-item'); li.append(el('span','loto-ball',n)); return li; }));
        $('loto-extras').replaceChildren(ball('Más',draw.mas,'loto-ball loto-ball-extra'),ball('Súper Más',draw.super_mas,'loto-ball loto-ball-extra'));
        box.setAttribute('aria-busy','false');
      }catch{ /* La otra fuente basta; si fallan las dos se avisa abajo. */ }
    };
    await Promise.all([read('/data/loto-2026.json',false),read('/api/loto/draws?limit=1',true)]);
    if(!latestLoto){ $('loto-fecha').textContent='No se pudo cargar el último sorteo.'; box.setAttribute('aria-busy','false'); }
  }
  loadLoto();
  function refreshDay(){
    if(document.hidden || !grid) return;
    const day=today();
    if(day!==lastDay){
      const follow=selected===lastDay;
      lastDay=day;
      loadLoto();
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
  function searchFrom(){ if($('busqueda-desde')) $('busqueda-desde').textContent=`Busca en los sorteos guardados desde el ${dateText(minDate)}.`; }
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
      const scope=`Buscamos en ${data.searched_draws} ${data.searched_draws===1?'sorteo guardado':'sorteos guardados'} de ${data.searched_days} ${data.searched_days===1?'día':'días'}. Faltan fechas.`;
      if(!data.total){ searchStatus.textContent=`No aparece en los sorteos que tenemos guardados. ${scope}`; return; }
      searchStatus.textContent=`${data.total} ${data.total===1?'sorteo tiene':'sorteos tienen'} ${query.join(', ')}.${data.total>data.results.length?` Se muestran los ${data.results.length} más recientes.`:''} ${scope}`;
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
      target.replaceChildren(el('p','stats-period',`Del ${dateText(data.from)} al ${dateText(data.to)} · ${data.total_draws} ${data.total_draws===1?'sorteo guardado':'sorteos guardados'}`),
        ...rows.map(r=>el('p','',`${r.number}: ${r.count} ${r.count===1?'vez':'veces'}`)));
    }catch{ target.textContent='No se pudieron cargar las estadísticas. Inténtalo de nuevo.'; }
  }
  function openStats(tab){ stats(tab); if(panel){ panel.focus({preventScroll:true}); panel.scrollIntoView({behavior:'smooth'}); } }
  document.querySelectorAll('.stats-nav-link[data-stats]').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();afterMenu(()=>openStats(a.dataset.stats));}));document.querySelectorAll('.stats-tab').forEach(t=>t.addEventListener('click',()=>stats(t.dataset.tab)));$('btn-stats-close')?.addEventListener('click',()=>{if(panel)panel.hidden=true;});
  const prior=$('fecha-anteriores');if(prior){prior.value=defaultDate()||'';prior.min=minDate;prior.max=maxDate();}$('btn-buscar-anteriores')?.addEventListener('click',async()=>{const target=$('anteriores-content');if(!target||!prior)return;if(prior.value<minDate||prior.value>maxDate()){target.textContent='Fecha fuera del período disponible.';return;}target.textContent='Cargando…';try{const data=await fetchDate(prior.value);target.replaceChildren();(data.results||[]).filter(inScope).forEach(item=>target.append(el('p','anteriores-row',`${item.draw_name} · ${dateText(item.draw_date)} · ${(item.numbers||[]).map(num).join(' - ')}`)));if(!target.childNodes.length)target.textContent='Sin información histórica.';}catch{target.textContent='No se pudo consultar la fecha.';}});
});
