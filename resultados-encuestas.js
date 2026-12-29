import {auth,db} from './firebase-init.js';
import {collection,getDocs} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-firestore.js';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-auth.js';

const URLS={gestion:'https://obtenergestionencuestaviaje-r3llfis4wa-tl.a.run.app',actualizar:'https://actualizarencuestaviaje-r3llfis4wa-tl.a.run.app',ajustes:'https://us-central1-sist-op-rt.cloudfunctions.net/gestionarResultadosEncuestas'};
const $=id=>document.getElementById(id), str=v=>String(v??'').trim(), n=v=>Number.isFinite(Number(v))?Number(v):0;
const norm=v=>str(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
const esc=v=>str(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arr=v=>Array.isArray(v)?v:Object.values(v||{}), uniq=v=>[...new Set(v.filter(Boolean))];
const names={viaje:'Evaluación general del viaje',coordinador:'Coordinadores',hotel:'Hoteles',actividad:'Actividades',transporte:'Transportes y aerolíneas',medica:'Asistencia médica',otros:'Otros'};
const commentNames={positivos:'Lo mejor del viaje',mejoras:'Oportunidades de mejora',generales:'Comentario general',medica:'Asistencia médica'};
const DIM={activity:'actividad',coordinator:'coordinador',hotel:'hotel',transport:'transporte',provider:'actividad',medical:'medica'};
const filterIds=['year','destination','coordinator','group','hotel','activity','provider'];
const defaultPolicy={enabled:false,mode:'percent',rules:[{threshold:0,penalty:0},{threshold:10,penalty:10},{threshold:20,penalty:20},{threshold:30,penalty:40},{threshold:40,penalty:50}],categories:['viaje']};
const state={groups:[],surveys:[],catalog:[],data:[],adjustments:{},policy:{revision:0,policy:defaultPolicy},adjustReady:false,failed:[],tab:'overview',detail:'actividad',reports:[],chart:null,overviewChart:null,chartData:null,commentLimit:100,loading:false};
const fmt=(x,d=2)=>Number.isFinite(x)?x.toLocaleString('es-CL',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const pct=x=>Number.isFinite(x)?fmt(x,1)+'%':'—';
const iso=v=>{try{if(!v)return '';if(typeof v==='string')return v.slice(0,10);return (v.toDate?v.toDate():new Date(v)).toISOString().slice(0,10);}catch{return '';}};
const title=g=>str(g.nombreGrupo||g.aliasGrupo||[g.colegio||g.cliente,g.curso||g.subgrupo].filter(Boolean).join(' ')||g.numeroNegocio||g.id);
const destination=g=>str(g.destinoPrincipal||g.destino);
const serviceName=x=>str(x?.nombre||x?.name||x?.id);
const providerName=x=>typeof x==='object'?str(x?.nombre||x?.name||x?.id):str(x);
const choices=id=>[...$(id).selectedOptions].map(o=>o.value);
const match=(id,values)=>!choices(id).length||choices(id).some(v=>values.includes(v));
const actKey=a=>norm(a?.slug||a?.nombre||a?.id);
const displayKey=(name,id)=>norm(name)||str(id);
const currentYear=()=>new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'America/Santiago'}).format(new Date());
function status(s,error=false){$('status').textContent=s;$('status').classList.toggle('error',error);}
function busy(v){state.loading=v;['reload','clear','year'].forEach(id=>$(id).disabled=v);}
async function api(url,body){const user=auth.currentUser;if(!user)throw Error('Inicia sesión en el sistema.');const token=await user.getIdToken();const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});const d=await res.json().catch(()=>null);if(!res.ok||!d?.ok)throw Error(d?.message||'Error HTTP '+res.status);return d;}
const adjustApi=body=>api(URLS.ajustes,body);
function setOptions(id,values,keep=true){const el=$(id),old=keep?choices(id):[];const options=[...new Map(values.map(v=>typeof v==='string'?[v,v]:v)).entries()].filter(([v])=>v).sort((a,b)=>String(a[1]).localeCompare(String(b[1]),'es',{numeric:true}));el.replaceChildren(...options.map(([value,label])=>new Option(label,value,false,old.includes(value))));}
function getSurveyGroups(e){const ids=uniq([e.grupoDocId,...arr(e.grupoDocIds)].map(str));return state.groups.filter(g=>ids.includes(g.id));}
function getYear(e){return str(e.anoViaje||getSurveyGroups(e)[0]?.anoViaje||iso(e.fechaInicio).slice(0,4));}
function getDest(e){return destination(e)||destination(getSurveyGroups(e)[0]||{});}
function meta(e){const groups=getSurveyGroups(e), groupIds=groups.map(g=>g.id);return {id:e.id,year:getYear(e),dest:getDest(e),groups:groupIds,groupLabel:groups.map(title).join(' / ')||title(e),date:iso(e.fechaInicio||groups[0]?.fechaInicio),shared:groupIds.length>1};}
function buildCatalog(){
  // Última versión para cada grupo; encuesta compartida se contabiliza una sola vez.
  const sorted=[...state.surveys].sort((a,b)=>n(b.version||1)-n(a.version||1)||str(b.id).localeCompare(str(a.id)));
  const seen=new Set(),active=[];
  for(const e of sorted){const g=uniq([e.grupoDocId,...arr(e.grupoDocIds)].map(str));if(g.length&&g.some(id=>seen.has(id)))continue;g.forEach(id=>seen.add(id));if(norm(e.estado)!=='anulada')active.push(e);}
  state.catalog=active;
}
async function initBase(){
  const [groups,encuestas]=await Promise.all([getDocs(collection(db,'grupos')),getDocs(collection(db,'encuestas_viaje'))]);
  state.groups=groups.docs.map(d=>({...d.data(),id:d.id}));state.surveys=encuestas.docs.map(d=>({...d.data(),id:d.id}));
  buildCatalog();const years=uniq(state.catalog.map(getYear));setOptions('year',years,false);const selected=years.includes(currentYear())?currentYear():years.sort().at(-1);if(selected)$('year').value=selected;
}
async function loadAdjust(ids){
  state.adjustReady=false;state.adjustments={};state.policy={revision:0,policy:defaultPolicy};
  try{for(let i=0;i<Math.max(1,ids.length);i+=100){const r=await adjustApi({action:'load',ids:ids.slice(i,i+100)});Object.assign(state.adjustments,r.adjustments);state.policy=r.policy||state.policy;}state.adjustReady=true;}
  catch(e){$('view').value='original';return e.message;}return '';
}
async function load(){
  if(state.loading)return;busy(true);state.failed=[];state.data=[];let done=0;
  try{
    const selected=state.catalog.filter(e=>match('year',[getYear(e)]));status('Cargando '+selected.length+' encuestas...');
    // Gestión existente devuelve resultados agregados y seguimiento. Concurrencia acotada.
    let cursor=0;const workers=Array.from({length:Math.min(6,selected.length)},async()=>{while(cursor<selected.length){const e=selected[cursor++];try{const g=await api(URLS.gestion,{encuestaId:e.id});state.data.push(normalizeSurvey({...e,...g.encuesta,id:e.id},g));}catch(err){state.failed.push({id:e.id,name:meta(e).groupLabel,error:err.message});}finally{status('Cargando encuestas: '+(++done)+' / '+selected.length);}}});
    await Promise.all(workers);
    state.data.sort((a,b)=>a.groupLabel.localeCompare(b.groupLabel,'es'));
    const adjError=await loadAdjust(state.data.map(x=>x.id));refreshFilters();render();
    const errors=state.failed.map(x=>x.name+': '+x.error);
    status((state.failed.length?'CARGA PARCIAL. ':'')+state.data.length+' encuestas cargadas. '+(adjError?'Ajustes no disponibles: '+adjError+'. Solo resultados originales. ':'')+(errors.length?'No se cargaron: '+errors.join(' | '):''),!!(errors.length||adjError));
  }catch(e){status(e.message,true);}finally{busy(false);}
}
function normalizeSurvey(e,g){
  const m=meta(e), s=g.seguimiento||{}, participants=arr(s.participantes).map(x=>({name:str(x.nombre),type:norm(x.tipoPasajero),responded:x.respondio===true,groupId:str(x.grupoDocId||x.grupoId||'')}));
  const services={actividad:arr(e.actividades),hotel:arr(e.hoteles),coordinador:arr(e.coordinadores),transporte:arr(e.transportes)};
  const rows=Object.entries(g.resultados||{}).map(([q,r])=>{
    const [cat,...rest]=q.split(':'), qq=rest.join(':'),category=cat==='general'?'viaje':(names[cat]?cat:'otros');
    const a=services[category]?.find(x=>x.id===qq||x.preguntaId===q)||{};
    const name=category==='viaje'?names.viaje:serviceName(a)||str(r.nombre||r.pregunta||q);
    const subtype=category==='hotel'?(/aliment|comida/i.test(a.subtipo||q)?'alimentacion':'experiencia'):'';
    return {q,category,name,subtype,provider:providerName(a.proveedor),serviceId:actKey(a)||displayKey(name,q),raw:r};
  });
  const medical=g.asistenciaMedica||{};
  if(n(medical.evaluaron)||n(medical.utilizaron)||arr(medical.comentarios).length)rows.push({q:'medica:servicio',category:'medica',name:names.medica,subtype:'',provider:'',serviceId:'medica',raw:medical});
  const total=n(s.total),responded=n(s.respondieron);
  return {...m,e,services,rows,medical,comments:g.comentarios||{},commentsBy:g.comentariosPorSegmento||{},participants,total,responded,pending:s.pendientes==null?Math.max(0,total-responded):n(s.pendientes),historical:n(s.respuestasHistoricas),trackingKnown:s.total!=null&&s.respondieron!=null};
}
function counts(raw,segment){const x=segment==='general'?raw:raw?.segmentos?.[segment];if(!x)return null;const p=x.puntuaciones||{};const dist=[1,2,3,4,5].map(k=>Math.max(0,n(p[k]??x[k]??x[['','uno','dos','tres','cuatro','cinco'][k]]??x[['','muy_malo','malo','regular','bueno','excelente'][k]]??(k===5?x.muy_bueno:undefined))));const total=dist.reduce((a,b)=>a+b,0);const declared=n(x.total??x.evaluaron);if(declared&&declared!==total)return null;return {dist,total,sum:dist.reduce((a,b,i)=>a+b*(i+1),0)};}
function participantStats(d,segment=$('segment').value){
  if(segment==='general')return d.trackingKnown?{total:d.total,responded:d.responded,pending:d.pending}:null;
  if(!d.trackingKnown||d.participants.length!==d.total||d.participants.some(p=>!['estudiante','adulto','profesor'].includes(p.type)))return null;
  const pp=d.participants.filter(p=>segment==='estudiantes'?p.type==='estudiante':p.type!=='estudiante');return {total:pp.length,responded:pp.filter(p=>p.responded).length,pending:pp.filter(p=>!p.responded).length};
}
const adjustment=d=>state.adjustments[d.id]||{revision:0,corrections:{},override:null};
function correctionRows(d,mode=$('view').value){
  if(mode==='original'||!state.adjustReady)return d.rows;
  const corrections=adjustment(d).corrections||{};
  return d.rows.flatMap(r=>{const c=corrections[r.q];if(c?.action==='annul')return [];if(c?.action==='transfer')return [{...r,name:c.target.nombre,provider:c.target.proveedor,serviceId:actKey(c.target),transferred:true}];return [r];});
}
function penalty(d,cat){
  const policy=state.policy.policy||defaultPolicy;
  if(!state.adjustReady||!policy.enabled||!policy.categories.includes(cat)||!d.trackingKnown||!d.total)return 0;
  const override=adjustment(d).override;if(override!==null&&override!==undefined)return n(override);
  const value=policy.mode==='count'?d.pending:100*d.pending/d.total;
  return [...policy.rules].sort((a,b)=>a.threshold-b.threshold).filter(r=>value>=r.threshold).at(-1)?.penalty||0;
}
function dimensions(d,mode=$('view').value){
  const rows=correctionRows(d,mode);
  const services=(cat)=>uniq([...rows.filter(r=>r.category===cat).map(r=>r.name),...arr(d.services[cat]).filter(a=>cat!=='actividad'||!rows.some(r=>r.q==='actividad:'+a.id)&&!d.rows.some(r=>r.q==='actividad:'+a.id)).map(serviceName)]);
  return {year:[d.year],destination:[d.dest],group:d.groups.length?d.groups:[d.id],coordinator:services('coordinador'),hotel:services('hotel'),activity:services('actividad'),provider:uniq([...rows.map(r=>r.provider),...arr(d.services.actividad).filter(a=>!d.rows.some(r=>r.q==='actividad:'+a.id)).map(a=>providerName(a.proveedor))])};
}
function eligible(d,except){const dims=dimensions(d);return filterIds.every(id=>id==='year'||id===except||match(id,dims[id]))&&(!$('from').value||d.date&&d.date>=$('from').value)&&(!$('to').value||d.date&&d.date<=$('to').value);}
function refreshFilters(){
  for(const id of filterIds.filter(x=>x!=='year')){const pool=state.data.filter(d=>eligible(d,id));let opts=pool.flatMap(d=>dimensions(d)[id]);if(id==='group')setOptions(id,uniq(opts).map(v=>[v,state.groups.find(g=>g.id===v)?title(state.groups.find(g=>g.id===v)):state.data.find(d=>d.id===v)?.groupLabel||v]));else setOptions(id,uniq(opts));}
}
function filtered(){return state.data.filter(d=>eligible(d));}
function specific(r){if($('scope').value!=='specific')return true;const dims=[['coordinator','coordinador'],['hotel','hotel'],['activity','actividad'],['provider','actividad']].filter(([id])=>choices(id).length);if(!dims.length)return true;return dims.some(([id,cat])=>cat===r.category&&choices(id).includes(id==='provider'?r.provider:r.name))&&(!choices('provider').length||r.category!=='actividad'||choices('provider').includes(r.provider))&&(!choices('activity').length||r.category!=='actividad'||choices('activity').includes(r.name));}
function facts(ds,segment=$('segment').value,mode=$('view').value){return ds.flatMap(d=>correctionRows(d,mode).filter(specific).map(r=>{const c=counts(r.raw,segment);if(!c)return null;const p=mode==='weighted'?penalty(d,r.category):0;return {...r,...c,d,adjusted:c.sum*(1-p/100),penalty:p};}).filter(Boolean));}
function aggregate(rows){const dist=[0,0,0,0,0];let sum=0,total=0,adjusted=0;for(const r of rows){r.dist.forEach((v,i)=>dist[i]+=v);sum+=r.sum;total+=r.total;adjusted+=r.adjusted;}return {dist,total,sum,adjusted,score:total?adjusted/total:NaN,original:total?sum/total:NaN,satisfaction:total?100*(dist[3]+dist[4])/total:NaN,negative:total?100*(dist[0]+dist[1])/total:NaN,count:total};}
function grouped(rows,fn){const m=new Map();for(const r of rows){const k=fn(r);if(!k)continue;if(!m.has(k))m.set(k,[]);m.get(k).push(r);}return [...m].map(([name,rs])=>({name,...aggregate(rs),groups:new Set(rs.map(r=>r.d.id)).size})).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name,'es'));}
function table(headers,rows){return '<div class="table-wrap"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
function kpi(l,v){return '<div class="kpi"><small>'+esc(l)+'</small><strong>'+esc(v)+'</strong></div>';}
const ratingHeaders=['Elemento','Encuestas','Evaluaciones','Promedio','Original sin penalizar','4–5 estrellas','1–2 estrellas','1','2','3','4','5'];
const ratingRows=rs=>rs.map(r=>[r.name,r.groups,r.total,Number.isFinite(r.score)?+r.score.toFixed(3):'',Number.isFinite(r.original)?+r.original.toFixed(3):'',Number.isFinite(r.satisfaction)?+r.satisfaction.toFixed(1):'',Number.isFinite(r.negative)?+r.negative.toFixed(1):'',...r.dist]);
function snapshot(title,headers,rows,chart=null){return {title,headers,rows:rows.map(r=>[...r]),filters:filterText(),chart};}
function filterText(){return [...filterIds.map(id=>id+': '+(choices(id).map(v=>[...$(id).options].find(o=>o.value===v)?.text||v).join(', ')||'Todos')), 'Pasajeros: '+$('segment').selectedOptions[0].text,'Alcance: '+$('scope').selectedOptions[0].text,'Resultados: '+$('view').selectedOptions[0].text,'Desde: '+($('from').value||'—'),'Hasta: '+($('to').value||'—'),state.failed.length?'Carga parcial: '+state.failed.length+' encuestas no disponibles':'Carga completa', $('view').value==='weighted'?'Regla: '+JSON.stringify(state.policy.policy||defaultPolicy)+'; excepciones por encuesta: '+JSON.stringify(Object.fromEntries(filtered().filter(d=>adjustment(d).override!=null).map(d=>[d.groupLabel,adjustment(d).override]))):''].filter(Boolean).join(' | ');}
function addReport(s){state.reports.push(s);status('Sección agregada al informe: '+s.title);renderReports();}
function bindExport(id,s){$(id+'Excel')?.addEventListener('click',()=>exportExcel([s],s.title).catch(showError));$(id+'Report')?.addEventListener('click',()=>addReport(s));}
function exportButtons(id){return '<div class="toolbar"><button id="'+id+'Excel">Excel</button><button id="'+id+'Report">Agregar al informe</button></div>';}
function renderOverview(ds){
  const rs=facts(ds), all=aggregate(rs.filter(r=>r.category==='viaje')), stats=ds.map(d=>participantStats(d)), complete=stats.every(Boolean),total=stats.reduce((s,x)=>s+n(x?.total),0),responded=stats.reduce((s,x)=>s+n(x?.responded),0),pending=stats.reduce((s,x)=>s+n(x?.pending),0);
  const cat=grouped(rs,r=>names[r.category]||r.category);
  $('overview').innerHTML='<div class="kpis">'+kpi('Encuestas / unidades',ds.length)+kpi('Grupos identificados',new Set(ds.flatMap(d=>d.groups)).size)+kpi('Habilitados',complete?total:'—')+kpi('Respondieron',complete?responded:'—')+kpi('Pendientes',complete?pending:'—')+kpi('Participación',complete&&total?pct(100*responded/total):'—')+kpi('Evaluación general',fmt(all.score))+kpi('Satisfacción general',pct(all.satisfaction))+'</div><div class="panel"><h2>Resultados por categoría</h2><p class="muted">Las distribuciones y porcentajes de satisfacción corresponden siempre a respuestas reales. Los promedios ponderados son un indicador interno.</p>'+exportButtons('overview')+table(ratingHeaders,ratingRows(cat))+'<div class="chart"><canvas id="overviewChart"></canvas></div></div>';
  state.overviewChart?.destroy();if(window.Chart)state.overviewChart=new Chart($('overviewChart'),{type:'bar',data:{labels:cat.map(x=>x.name),datasets:[{label:'Promedio',data:cat.map(x=>Number.isFinite(x.score)?x.score:null),backgroundColor:'#5267a0'}]},options:{responsive:true,maintainAspectRatio:false,indexAxis:'y',scales:{x:{min:0,max:5}},plugins:{legend:{display:false}},animation:false}});
  const snap=snapshot('Resumen de resultados',ratingHeaders,ratingRows(cat),state.overviewChart?.toBase64Image()||null);bindExport('overview',snap);
}
function detailRows(ds,dim){const rs=facts(ds);if(dim==='destination'||dim==='group'||dim==='year')return grouped(rs.filter(r=>r.category==='viaje'),r=>dim==='destination'?r.d.dest:dim==='year'?r.d.year:r.d.groupLabel);return grouped(rs.filter(r=>r.category===DIM[dim]),r=>dim==='provider'?r.provider||'Sin proveedor identificado':dim==='hotel'?r.name+' · '+(r.subtype==='alimentacion'?'Alimentación':'Experiencia general'):r.name);}
function renderDetail(ds){
  const dim=state.detail, rows=detailRows(ds,dim), heading=({destination:'Destinos',group:'Grupos',year:'Años',hotel:'Hoteles',coordinator:'Coordinadores',activity:'Actividades',provider:'Proveedores',transport:'Transportes',medical:'Asistencia médica'})[dim];
  let extra='';if(dim==='medical'){const seg=$('segment').value, blocks=ds.map(d=>seg==='general'?d.medical:d.medical?.segmentos?.[seg]).filter(Boolean),used=blocks.reduce((s,x)=>s+n(x.utilizaron),0),evaluated=blocks.reduce((s,x)=>s+n(x.evaluaron),0);extra='<div class="kpis">'+kpi('Utilizaron asistencia',blocks.length?used:'—')+kpi('Evaluaron asistencia',blocks.length?evaluated:'—')+'</div>';}
  $('detail').innerHTML='<div class="panel"><h2>'+esc(heading)+'</h2>'+extra+'<p class="muted">Las evaluaciones se ponderan por cantidad de respuestas; los porcentajes de satisfacción se mantienen reales.</p>'+exportButtons('detail')+table(ratingHeaders,ratingRows(rows))+'</div>';bindExport('detail',snapshot(heading,ratingHeaders,ratingRows(rows)));
}
function renderTracking(ds){
  const headers=['Grupo / encuesta','Habilitados','Respondieron','Pendientes','Avance %','Históricas','Penalización de viaje'];
  const rows=ds.map(d=>{const s=participantStats(d);return [d.groupLabel+(d.shared?' (compartida)':''),s?.total??'',s?.responded??'',s?.pending??'',s?.total?+(100*s.responded/s.total).toFixed(1):'',d.historical,state.adjustReady?penalty(d,'viaje'):''];});
  $('tracking').innerHTML='<div class="panel"><h2>Seguimiento por grupo</h2><p class="muted">Las encuestas compartidas se muestran una vez. Las respuestas históricas de pasajeros dados de baja no se suman a la participación vigente.</p>'+exportButtons('tracking')+'<div class="toolbar"><button id="syncAll" class="primary">Sincronizar nóminas seleccionadas ('+ds.length+')</button></div><div class="table-wrap"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'<th>Acciones</th></tr></thead><tbody>'+rows.map((r,i)=>'<tr>'+r.map(c=>'<td>'+esc(c)+'</td>').join('')+'<td><button data-open="'+esc(ds[i].id)+'">Ver / configurar</button> <button data-sync="'+esc(ds[i].id)+'">Actualizar nómina</button></td></tr>').join('')+'</tbody></table></div></div>';
  const noSurvey=state.groups.filter(g=>match('year',[str(g.anoViaje)])&&match('destination',[destination(g)])&&match('group',[g.id])&&(!$( 'from').value||iso(g.fechaInicio)>=$( 'from').value)&&(!$( 'to').value||iso(g.fechaInicio)<=$( 'to').value)&&!state.catalog.some(e=>uniq([e.grupoDocId,...arr(e.grupoDocIds)].map(str)).includes(g.id)));
  if(noSurvey.length&&!['coordinator','hotel','activity','provider'].some(id=>choices(id).length))$('tracking').insertAdjacentHTML('beforeend','<div class="panel"><h2>Grupos sin encuesta vigente ('+noSurvey.length+')</h2><p class="muted">No se suman a los totales de participación porque no tienen nómina de encuesta habilitada.</p>'+table(['Grupo','Año','Destino'],noSurvey.map(g=>[title(g),g.anoViaje,destination(g)]))+'</div>');
  bindExport('tracking',snapshot('Seguimiento de participación',headers,rows));
  $('tracking').querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>openGroup(b.dataset.open));$('tracking').querySelectorAll('[data-sync]').forEach(b=>b.onclick=()=>sync([b.dataset.sync]));$('syncAll').onclick=()=>sync(ds.map(d=>d.id));
}
async function sync(ids){if(state.loading||!ids.length||!confirm('¿Sincronizar '+ids.length+' nóminas? Se conservan respuestas y enlaces.'))return;busy(true);let done=0;const errs=[];try{for(const id of ids){try{await api(URLS.actualizar,{encuestaId:id,modo:'sincronizar_nomina'});const old=state.data.find(d=>d.id===id);const g=await api(URLS.gestion,{encuestaId:id});if(old)state.data[state.data.indexOf(old)]=normalizeSurvey({...old.e,...g.encuesta,id},g);}catch(e){errs.push(id+': '+e.message);state.failed.push({id,name:state.data.find(d=>d.id===id)?.groupLabel||id,error:e.message});state.data=state.data.filter(d=>d.id!==id);}status('Sincronizando '+(++done)+' / '+ids.length);}refreshFilters();render();status('Sincronización terminada. '+(errs.length?errs.join(' | '):ids.length+' nóminas actualizadas.'),!!errs.length);}finally{busy(false);}}
function showError(e){status(e.message||String(e),true);}
function modal(html){$('modalBody').innerHTML=html;if(!$('modal').open)$('modal').showModal();}
function openGroup(id){
  const d=state.data.find(x=>x.id===id);if(!d)return;const a=adjustment(d),s=participantStats(d,'general');
  const activities=d.rows.filter(r=>r.category==='actividad');
  modal('<h2>'+esc(d.groupLabel)+'</h2><p>'+esc(d.dest)+' · '+esc(d.year)+(d.shared?' · Encuesta compartida':'')+'</p><div class="kpis">'+kpi('Habilitados',s?.total??'—')+kpi('Respondieron',s?.responded??'—')+kpi('Pendientes',s?.pending??'—')+kpi('Penalización viaje',state.adjustReady?pct(penalty(d,'viaje')):'—')+'</div><div class="toolbar"><button id="modalSync">Actualizar nómina (conservar respuestas)</button><button id="override" '+(!state.adjustReady?'disabled':'')+'>Excepción de ponderación</button><button id="history" '+(!state.adjustReady?'disabled':'')+'>Historial</button></div><h3>Participantes</h3><p class="muted">Solo seguimiento; no se vincula con notas ni comentarios.</p><div class="toolbar"><input id="participantSearch" placeholder="Buscar nombre"><select id="participantStatus"><option value="">Todos</option><option value="yes">Respondieron</option><option value="no">Pendientes</option></select></div><div id="participantsTable"></div><h3>Correcciones de actividades</h3><p class="muted">Se conservan los resultados originales. La transferencia se aplica a la encuesta completa, incluidas encuestas compartidas.</p><div class="table-wrap"><table><thead><tr><th>Actividad original</th><th>Evaluaciones</th><th>Nota</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>'+activities.map(r=>{const x=counts(r.raw,'general'),c=a.corrections?.[r.q];return '<tr><td>'+esc(r.name)+'</td><td>'+esc(x?.total??'—')+'</td><td>'+fmt(x?.total?x.sum/x.total:NaN)+'</td><td>'+esc(c?.action==='annul'?'Anulada':c?.action==='transfer'?'Transferida a '+c.target.nombre:'Vigente')+'</td><td><button data-annul="'+esc(r.q)+'" '+(!state.adjustReady?'disabled':'')+'>Anular</button> <button data-transfer="'+esc(r.q)+'" '+(!state.adjustReady?'disabled':'')+'>Transferir</button> '+(c?'<button data-restore="'+esc(r.q)+'">Restaurar</button>':'')+'</td></tr>';}).join('')+'</tbody></table></div>');
  function pp(){const q=norm($('participantSearch').value),s=$('participantStatus').value;const p=d.participants.filter(x=>norm(x.name).includes(q)&&(!s||x.responded===(s==='yes')));$('participantsTable').innerHTML=table(['Nombre','Tipo','Estado','Grupo (si identificado)'],p.map(x=>[x.name,x.type,x.responded?'Respondió':'Pendiente',state.groups.find(g=>g.id===x.groupId)?title(state.groups.find(g=>g.id===x.groupId)):d.shared?'No desglosado':'']));}
  pp();$('participantSearch').oninput=pp;$('participantStatus').onchange=pp;$('modalSync').onclick=()=>{$('modal').close();sync([id]);};
  $('override').onclick=()=>{const v=prompt('Reducción excepcional (%) de 0 a 100. Deja vacío para usar regla general.',a.override??'');if(v===null)return;const num=v.trim()===''?null:Number(v);if(num!==null&&(!Number.isFinite(num)||num<0||num>100))return alert('Porcentaje inválido');mutate(d,{action:'override',override:num});};
  $('history').onclick=async()=>{try{const r=await adjustApi({action:'history',encuestaId:id});modal('<h2>Historial · '+esc(d.groupLabel)+'</h2>'+table(['Fecha','Usuario','Acción','Motivo'],r.history.map(x=>[x.at,x.actor,x.action,x.motive]))+'<button id="backGroup">Volver</button>');$('backGroup').onclick=()=>openGroup(id);}catch(e){showError(e);}};
  $('modalBody').querySelectorAll('[data-annul]').forEach(b=>b.onclick=()=>mutate(d,{action:'annul',question:b.dataset.annul}));
  $('modalBody').querySelectorAll('[data-restore]').forEach(b=>b.onclick=()=>mutate(d,{action:'restore',question:b.dataset.restore}));
  $('modalBody').querySelectorAll('[data-transfer]').forEach(b=>b.onclick=()=>transferDialog(d,b.dataset.transfer));
}
function transferDialog(d,q){const original=d.rows.find(r=>r.q===q), catalog=new Map();
  for(const e of state.surveys.filter(e=>norm(getDest(e))===norm(d.dest)&&norm(e.estado)!=='anulada'))for(const a of arr(e.actividades)){if(!a.id||!serviceName(a)||actKey(a)===original.serviceId)continue;const k=actKey(a)+'|'+providerName(a.proveedor);if(!catalog.has(k))catalog.set(k,{e,a});}
  const items=[...catalog.values()].sort((a,b)=>serviceName(a.a).localeCompare(serviceName(b.a),'es'));
  modal('<h2>Transferir evaluación</h2><p>Origen: '+esc(original.name)+' · '+esc(d.groupLabel)+'</p><label>Actividad receptora del mismo destino</label><select id="targetActivity">'+items.map((x,i)=>'<option value="'+i+'">'+esc(serviceName(x.a)+(providerName(x.a.proveedor)?' · '+providerName(x.a.proveedor):''))+'</option>').join('')+'</select><p class="muted">No se combina con una evaluación receptora ya existente en este grupo.</p><div class="toolbar"><button id="doTransfer" class="primary" '+(!items.length?'disabled':'')+'>Confirmar transferencia</button><button id="backGroup">Volver</button></div>');
  $('backGroup').onclick=()=>openGroup(d.id);$('doTransfer').onclick=()=>{const x=items[Number($('targetActivity').value)];if(x)mutate(d,{action:'transfer',question:q,targetSurvey:x.e.id,targetQuestion:'actividad:'+x.a.id});};
}
async function mutate(d,body){if(!state.adjustReady)return;const reason=prompt('Motivo obligatorio del cambio (mínimo 5 caracteres):');if(reason===null)return;if(reason.trim().length<5)return alert('Escribe un motivo válido.');
  if(!confirm('¿Guardar este ajuste para '+d.groupLabel+'?'))return;
  try{const r=await adjustApi({...body,encuestaId:d.id,revision:adjustment(d).revision||0,reason});state.adjustments[d.id]=r.data;refreshFilters();render();openGroup(d.id);status('Ajuste registrado. Respuestas originales conservadas.');}catch(e){alert(e.message);showError(e);}
}
function policyDialog(){if(!state.adjustReady)return alert('El backend de ajustes debe estar disponible y autorizado.');const p=state.policy.policy||defaultPolicy;
  modal('<h2>Reglas de ponderación</h2><p>Configuración global. Solo se aplica en vista ponderada; no modifica las notas originales.</p><label><input type="checkbox" id="enablePolicy" style="width:auto" '+(p.enabled?'checked':'')+'> Activar ponderación</label><label>Criterio</label><select id="policyMode"><option value="percent">Porcentaje de pendientes</option><option value="count">Cantidad de pendientes</option></select><p>Desde el umbral (inclusive), se aplica la reducción correspondiente más alta por umbral.</p><label>Reglas (umbral : reducción %, una por línea)</label><textarea id="rules" rows="6">'+esc(p.rules.map(r=>r.threshold+': '+r.penalty).join('\n'))+'</textarea><h3>Categorías</h3>'+Object.entries(names).filter(([k])=>k!=='otros').map(([k,v])=>'<label><input name="policyCat" type="checkbox" value="'+k+'" style="width:auto" '+(p.categories.includes(k)?'checked':'')+'> '+esc(v)+'</label>').join('')+'<button class="primary" id="savePolicy">Guardar reglas</button>');
  $('policyMode').value=p.mode;$('savePolicy').onclick=async()=>{try{const lines=$('rules').value.split('\n').filter(x=>x.trim());const rules=lines.map(s=>{const a=s.split(':');if(a.length!==2||!a[0].trim()||!a[1].trim())throw Error('Cada línea debe tener umbral: reducción.');return {threshold:Number(a[0]),penalty:Number(a[1])};});const reason=prompt('Motivo del cambio:');if(reason===null)return;const policy={enabled:$('enablePolicy').checked,mode:$('policyMode').value,rules,categories:[...document.querySelectorAll('[name=policyCat]:checked')].map(x=>x.value)};const r=await adjustApi({action:'policy',policy,revision:state.policy.revision||0,reason});state.policy=r.data;$('modal').close();render();status('Reglas guardadas.');}catch(e){alert(e.message);}};
}
const synonyms=[['comida','alimentacion','almuerzo','cena','desayuno','menu','cocina','comidas','almuerzos','cenas','desayunos'],['habitacion','pieza','cuarto','habitaciones','piezas'],['limpieza','higiene','sucio','sucia','aseo'],['coordinador','coordinacion','guia'],['medica','medico','doctor','asistencia','enfermeria'],['bus','buses','transporte','traslado'],['espera','demora','retraso','atraso']];
function distance(a,b){if(Math.abs(a.length-b.length)>2)return 3;let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}return row[b.length];}
function broad(query,text){const q=norm(query),t=norm(text);if(t.includes(q))return true;const words=t.match(/[\p{L}\p{N}]+/gu)||[];return (q.match(/[\p{L}\p{N}]+/gu)||[]).every(w=>words.some(x=>x===w||(w.length>=4&&x.length>=4&&(x.startsWith(w)||w.startsWith(x)||distance(w,x)<=(w.length>=5?2:1)))||synonyms.some(g=>g.includes(w)&&g.includes(x))));}
function allComments(ds){const segment=$('segment').value;return ds.flatMap(d=>{
  const segments=segment==='general'?['estudiantes','noEstudiantes']:[segment], output=[];
  const segmented=segments.some(s=>Object.values(d.commentsBy[s]||{}).some(v=>arr(v).length));
  for(const s of (segmented?segments:segment==='general'?['general']:[])){
    const block=s==='general'?d.comments:d.commentsBy[s]||{};
    for(const type of ['positivos','mejoras','generales'])for(const value of arr(block[type])){const text=typeof value==='string'?value:str(value?.comentario||value?.texto);if(text.trim())output.push({text,type,segment:s,d});}
  }
  const medBlocks=segment==='general'&&(!d.medical.segmentos||!Object.keys(d.medical.segmentos).length)?['general']:segments;
  for(const s of medBlocks){const block=s==='general'?d.medical:d.medical.segmentos?.[s]||{};for(const value of arr(block.comentarios)){const text=typeof value==='string'?value:str(value?.comentario||value?.texto);if(text.trim())output.push({text,type:'medica',segment:s,d});}}
  return output;
});}
function commentRows(ds){const q=$('search').value.trim(),type=$('commentType').value,mode=$('searchMode').value;return allComments(ds).filter(c=>(!type||c.type===type)&&(!q||(mode==='exact'?c.text.toLocaleLowerCase('es').includes(q.toLocaleLowerCase('es')):broad(q,c.text+' '+c.d.groupLabel+' '+c.d.dest+' '+dimensions(c.d).coordinator.join(' ')))));}
const commentHeaders=['Grupo / encuesta','Año','Destino','Coordinadores','Tipo','Segmento','Comentario'];
const commentMatrix=cs=>cs.map(c=>[c.d.groupLabel,c.d.year,c.d.dest,dimensions(c.d).coordinator.join(', '),commentNames[c.type],c.segment==='estudiantes'?'Estudiantes':c.segment==='noEstudiantes'?'Adultos y profesores':'No desglosado',c.text]);
function renderComments(ds){const cs=commentRows(ds);$('commentResults').innerHTML='<p>'+cs.length+' coincidencias. Los filtros de servicios identifican el contexto del viaje, no el tema de cada comentario. Búsqueda amplia: similitud ortográfica y diccionario temático local.</p>'+cs.slice(0,state.commentLimit).map(c=>'<article class="comment"><span class="pill">'+esc(commentNames[c.type])+'</span> <small>'+esc(c.segment)+'</small><p>'+esc(c.text)+'</p><small>'+esc(c.d.groupLabel)+' · '+esc(c.d.year)+' · '+esc(c.d.dest)+' · '+esc(dimensions(c.d).coordinator.join(', '))+'</small></article>').join('');$('moreComments').hidden=cs.length<=state.commentLimit;}
function chartLabel(r,dim){if(dim==='category')return names[r.category];if(dim==='group')return r.d.groupLabel;if(dim==='destination')return r.d.dest;if(dim==='year')return r.d.year;if(dim==='provider')return r.provider||'Sin proveedor identificado';if(dim==='hotel')return r.name+' · '+(r.subtype==='alimentacion'?'Alimentación':'Experiencia');return r.name;}
function chartFacts(ds,segment,mode,dim){return facts(ds,segment,mode).filter(r=>dim==='category'||(['year','group','destination'].includes(dim)?r.category==='viaje':r.category===DIM[dim])).filter(r=>dim!=='hotel'||!$('chartHotel').value||r.subtype===$('chartHotel').value);}
function renderCompare(ds){
  if(!state.adjustReady&&$('chartSegment').value==='both')$('chartSegment').value='selected';
  const dim=$('chartDim').value, metric=$('chartMetric').value, kind=$('chartType').value, extra=$('chartSegment').value,mode=$('view').value,seg=$('segment').value, base=chartFacts(ds,seg,mode,dim);
  const values=uniq(base.map(r=>chartLabel(r,dim)));setOptions('chartItems',values);const selected=choices('chartItems');let labels=values.filter(x=>!selected.length||selected.includes(x)).sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
  const series=[];const palette=['#5267a0','#d6a600','#21816a','#a03b54','#6b5fa7','#3d8ab2','#a66b3c'];
  const add=(name,rs,m)=>{const x=labels.map(l=>aggregate(rs.filter(r=>chartLabel(r,dim)===l)));series.push({name,values:x.map(a=>metric==='distribution'?a.dist[m]:Number.isFinite(a[metric])?a[metric]:null)});};
  let effective=kind;
  if(metric==='distribution'){[0,1,2,3,4].forEach(i=>add((i+1)+' estrella(s)',base,i));effective='stack';}
  else if(kind==='pie'){if(metric!=='count'||extra!=='selected'){effective='bar';}add('Evaluaciones',base);}
  else if(extra==='passenger'){add('Estudiantes',chartFacts(ds,'estudiantes',mode,dim));add('Adultos y profesores',chartFacts(ds,'noEstudiantes',mode,dim));}
  else if(extra==='year'){for(const year of uniq(ds.map(d=>d.year)).sort())add(year,base.filter(r=>r.d.year===year));}
  else if(extra==='both'){add('Depurado sin penalizar',chartFacts(ds,seg,'corrected',dim));add('Ponderado',chartFacts(ds,seg,'weighted',dim));}
  else add($('chartMetric').selectedOptions[0].text,base);
  $('chartNote').textContent=(labels.length>30?'Vista gráfica limitada a los primeros 30 elementos; Excel incluye todos. ':'')+(extra==='both'&&metric!=='score'?'La ponderación no altera cantidades ni distribución. ':'')+(effective!==kind?'Tipo de gráfico ajustado a la métrica. ':'')+(!state.adjustReady?'Ajustes no disponibles. ':'');
  state.chart?.destroy();state.chart=null;
  if(window.Chart){const limit=labels.slice(0,30);state.chart=new Chart($('customChart'),{type:effective==='horizontal'||effective==='stack'?'bar':effective,data:{labels:limit,datasets:series.map((s,i)=>({label:s.name,data:s.values.slice(0,30),borderColor:palette[i%palette.length],backgroundColor:effective==='pie'?limit.map((_,j)=>palette[j%palette.length]):palette[i%palette.length],tension:.2}))},options:{responsive:true,maintainAspectRatio:false,animation:false,indexAxis:effective==='horizontal'?'y':'x',...(effective==='pie'?{}:{scales:{x:{stacked:effective==='stack',...(effective==='horizontal'?{min:0,max:metric==='score'?5:undefined}:{})},y:{stacked:effective==='stack',...(effective!=='horizontal'?{min:0,max:metric==='score'?5:['negative','satisfaction'].includes(metric)?100:undefined}:{})}}})}});}
  const headers=['Elemento',...series.map(x=>x.name)],rows=labels.map((l,i)=>[l,...series.map(x=>x.values[i]===null?'':+x.values[i].toFixed(3))]);$('chartTable').innerHTML=table(headers,rows);
  state.chartData=snapshot('Comparación · '+$('chartDim').selectedOptions[0].text+' · '+$('chartMetric').selectedOptions[0].text,headers,rows,state.chart?.toBase64Image()||null);state.chartData.filters+=' | Comparación: '+$('chartSegment').selectedOptions[0].text+' | Elementos: '+(selected.join(', ')||'Todos')+' | Hotel: '+$('chartHotel').selectedOptions[0].text+' | Tipo: '+effective;
}
function renderReports(){$('reportList').innerHTML=state.reports.map((r,i)=>'<div class="report-item"><h3>'+esc(r.title)+'</h3><small>'+esc(r.filters)+'</small><p>'+r.rows.length+' filas'+(r.chart?' · gráfico':'')+'</p><div class="toolbar"><button data-move="'+i+'" data-dir="-1" '+(i===0?'disabled':'')+'>Subir</button><button data-move="'+i+'" data-dir="1" '+(i===state.reports.length-1?'disabled':'')+'>Bajar</button><button data-remove="'+i+'">Quitar</button></div></div>').join('')||'<p class="muted">Todavía no agregas secciones.</p>';
  $('reportList').querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{state.reports.splice(+b.dataset.remove,1);renderReports();});$('reportList').querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>{const i=+b.dataset.move,j=i+ +b.dataset.dir;if(j>=0&&j<state.reports.length)[state.reports[i],state.reports[j]]=[state.reports[j],state.reports[i]];renderReports();});}
const fileName=s=>norm(s).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70)||'resultados-encuestas';
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),2000);}
async function exportExcel(sections,title){
  if(!sections.length)throw Error('Agrega información al informe.');if(!window.ExcelJS)throw Error('ExcelJS no está disponible.');
  const wb=new ExcelJS.Workbook();wb.creator='Rai Trai';
  for(const [i,s] of sections.entries()){
    const ws=wb.addWorksheet((i+1)+' '+s.title.replace(/[\\/?*\[\]:]/g,' ').slice(0,25));
    ws.addRow([s.title]);ws.getRow(1).font={bold:true,size:15,color:{argb:'FF1E2559'}};ws.addRow([s.filters]);ws.getRow(2).alignment={wrapText:true};ws.addRow(s.headers);
    ws.getRow(3).eachCell(c=>{c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF1E2559'}};c.font={bold:true,color:{argb:'FFFFFFFF'}};});
    s.rows.forEach(r=>ws.addRow(r));ws.columns.forEach((c,j)=>{c.width=j===0?36:s.headers[j]==='Comentario'?95:Math.max(15,Math.min(36,s.headers[j]?.length+3||15));});ws.views=[{state:'frozen',ySplit:3}];if(s.headers.length)ws.autoFilter={from:{row:3,column:1},to:{row:3,column:s.headers.length}};
  }
  download(new Blob([await wb.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),fileName(title)+'.xlsx');
}
async function exportPdf(sections,title){
  if(!sections.length)throw Error('Agrega información al informe.');if(!window.jspdf?.jsPDF)throw Error('jsPDF no está disponible.');
  const pdf=new window.jspdf.jsPDF({orientation:'landscape',unit:'mm',format:'a4'});if(typeof pdf.autoTable!=='function')throw Error('Complemento de tablas PDF no disponible.');
  let logo=null;try{const image=new Image();image.src='./Logo%20Raitrai.png';await image.decode();logo=image;}catch{}
  const width=pdf.internal.pageSize.getWidth(),height=pdf.internal.pageSize.getHeight();
  function header(){pdf.setFillColor(30,37,89);pdf.rect(0,0,width,16,'F');pdf.setTextColor(255);pdf.setFontSize(12);pdf.text('RAI TRAI  |  Resultados de encuestas',12,10);if(logo){try{const w=Math.min(25,10*logo.naturalWidth/logo.naturalHeight);pdf.addImage(logo,'PNG',width-w-10,3,w,10);}catch{}}pdf.setFillColor(238,191,0);pdf.rect(0,16,width,1.5,'F');}
  for(const [i,s] of sections.entries()){
    if(i)pdf.addPage();header();pdf.setTextColor(30,37,89);pdf.setFontSize(16);const heading=pdf.splitTextToSize(title+' · '+s.title,width-24);pdf.text(heading,12,26);let y=28+heading.length*6;
    pdf.setFontSize(8);const lines=pdf.splitTextToSize(s.filters,width-24);pdf.text(lines,12,y);y+=lines.length*4+4;
    if(s.chart){if(y+90>height-18){pdf.addPage();header();y=23;}try{const prop=pdf.getImageProperties(s.chart);const ch=Math.min(90,(width-24)*prop.height/prop.width);const cw=ch*prop.width/prop.height;pdf.addImage(s.chart,'PNG',12,y,cw,ch);y+=ch+5;}catch{}}
    if(y>height-30){pdf.addPage();header();y=23;}
    pdf.autoTable({startY:y,head:[s.headers],body:s.rows.map(r=>r.map(v=>str(v))),margin:{top:23,right:10,bottom:14,left:10},styles:{fontSize:s.headers.length>9?6.8:8,overflow:'linebreak',cellPadding:2},headStyles:{fillColor:[30,37,89]},didDrawPage:()=>header()});
  }
  for(let i=1;i<=pdf.getNumberOfPages();i++){pdf.setPage(i);pdf.setTextColor(80);pdf.setFontSize(8);pdf.text('Generado '+new Date().toLocaleDateString('es-CL')+' · '+i+' / '+pdf.getNumberOfPages(),width-12,height-6,{align:'right'});}
  pdf.save(fileName(title)+'.pdf');
}
const tabs=[['overview','Resumen'],['destination','Destinos'],['coordinator','Coordinadores'],['activity','Actividades'],['provider','Proveedores'],['hotel','Hoteles'],['transport','Transportes'],['group','Grupos'],['medical','Asistencia médica'],['tracking','Seguimiento y ajustes'],['comments','Comentarios'],['compare','Comparar / gráficos'],['reports','Informes']];
function render(){const ds=filtered();$('filterCount').textContent=ds.length+' de '+state.data.length+' encuestas cargadas'+(state.failed.length?' · CARGA PARCIAL: '+state.failed.length+' no disponibles':'');$('view').querySelectorAll('option').forEach(o=>o.disabled=!state.adjustReady&&o.value!=='original');$('policy').disabled=!state.adjustReady;
  document.querySelectorAll('.tab').forEach(x=>x.hidden=true);const basic=['overview','tracking','comments','compare','reports'];const section=basic.includes(state.tab)?state.tab:'detail';$(section).hidden=false;
  $('tabs').querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.tab===state.tab));
  if(section==='overview')renderOverview(ds);else if(section==='detail'){state.detail=state.tab;renderDetail(ds);}else if(section==='tracking')renderTracking(ds);else if(section==='comments')renderComments(ds);else if(section==='compare')renderCompare(ds);else renderReports();
}
function setup(){
  $('tabs').innerHTML=tabs.map(([id,label])=>'<button data-tab="'+id+'">'+esc(label)+'</button>').join('');$('tabs').querySelectorAll('button').forEach(b=>b.onclick=()=>{state.tab=b.dataset.tab;render();});
  $('year').onchange=load;$('reload').onclick=async()=>{if(state.loading)return;const years=choices('year');try{busy(true);await initBase();if(years.length)[...$('year').options].forEach(o=>o.selected=years.includes(o.value));else [...$('year').options].forEach(o=>o.selected=false);}catch(e){showError(e);return;}finally{busy(false);}await load();};
  $('clear').onclick=()=>{for(const id of filterIds.filter(id=>id!=='year'))[...$(id).options].forEach(o=>o.selected=false);$('from').value='';$('to').value='';$('segment').value='general';$('scope').value='context';refreshFilters();render();};
  for(const id of [...filterIds.filter(id=>id!=='year'),'from','to','segment','scope','view'])$(id).onchange=()=>{refreshFilters();render();};
  $('modalClose').onclick=()=>$('modal').close();$('policy').onclick=policyDialog;
  for(const id of ['search','searchMode','commentType'])$(id)[id==='search'?'oninput':'onchange']=()=>{state.commentLimit=100;renderComments(filtered());};
  $('moreComments').onclick=()=>{state.commentLimit+=100;renderComments(filtered());};
  const commentSnap=()=>{const s=snapshot('Comentarios · '+($('search').value||'Todos'),commentHeaders,commentMatrix(commentRows(filtered())));s.filters+=' | Búsqueda: '+$('searchMode').selectedOptions[0].text+' | Tipo: '+$('commentType').selectedOptions[0].text;return s;};
  $('commentExcel').onclick=()=>exportExcel([commentSnap()],'Comentarios').catch(showError);$('commentReport').onclick=()=>addReport(commentSnap());
  for(const id of ['chartDim','chartMetric','chartType','chartSegment','chartHotel','chartItems'])$(id).onchange=()=>{if(id==='chartDim')$('chartItems').replaceChildren();renderCompare(filtered());};
  $('chartExcel').onclick=()=>state.chartData&&exportExcel([state.chartData],state.chartData.title).catch(showError);$('chartReport').onclick=()=>{if(state.chartData)addReport(state.chartData);};
  $('reportPdf').onclick=()=>exportPdf(state.reports,$('reportTitle').value).catch(showError);$('reportExcel').onclick=()=>exportExcel(state.reports,$('reportTitle').value).catch(showError);$('reportClear').onclick=()=>{if(confirm('¿Vaciar el informe actual?')){state.reports=[];renderReports();}};
}
setup();
let initialized=false;
onAuthStateChanged(auth,async user=>{
  if(!user){initialized=false;state.data=[];state.reports=[];state.adjustments={};state.adjustReady=false;state.surveys=[];state.groups=[];state.catalog=[];state.chartData=null;$('modal').close();['overview','detail','tracking','commentResults','chartTable','reportList'].forEach(id=>$(id).replaceChildren());status('Inicia sesión en Rai Trai para acceder.',true);return;}
  if(initialized)return;initialized=true;try{busy(true);await initBase();busy(false);await load();}catch(e){busy(false);showError(e);}
});
