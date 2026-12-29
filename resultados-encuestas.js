import {auth,db} from './firebase-init.js';
import {collection,getDocs} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-firestore.js';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-auth.js';

const URLS={gestion:'https://obtenergestionencuestaviaje-r3llfis4wa-tl.a.run.app',actualizar:'https://actualizarencuestaviaje-r3llfis4wa-tl.a.run.app',ajustes:'https://us-central1-sist-op-rt.cloudfunctions.net/gestionarResultadosEncuestas'};
// Aislar IDs de este módulo de los del encabezado compartido.
const RESULT_DIALOG_IDS={modal:'rtResultadosEncuestasDialog',modalBody:'rtResultadosEncuestasBody',modalClose:'rtResultadosEncuestasClose'};
const $=id=>{
  const root=document.getElementById('resultadosEncuestasRoot');
  if(root&&id===root.id)return root;
  const mapped=RESULT_DIALOG_IDS[id]||id;
  return root?.querySelector('#'+CSS.escape(mapped))||root?.querySelector('#'+CSS.escape(id))||document.getElementById(mapped)||document.getElementById(id);
}, str=v=>String(v??'').trim(), n=v=>Number.isFinite(Number(v))?Number(v):0;
const norm=v=>str(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
const upper=v=>typeof v==='string'?v.toLocaleUpperCase('es-CL'):v;
const esc=v=>str(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arr=v=>Array.isArray(v)?v:Object.values(v||{}), uniq=v=>[...new Set(v.filter(Boolean))];
const names={viaje:'Evaluación general del viaje',coordinador:'Coordinadores',hotel:'Hoteles',actividad:'Actividades',transporte:'Transportes y aerolíneas',medica:'Asistencia médica',otros:'Otros'};
const commentNames={positivos:'Lo mejor del viaje',mejoras:'Oportunidades de mejora',generales:'Comentario general',medica:'Asistencia médica'};
const DIM={activity:'actividad',coordinator:'coordinador',hotel:'hotel',transport:'transporte',provider:'actividad',medical:'medica'};
const filterIds=['year','destination','coordinator','vendor','group','hotel','activity','provider'];
const defaultPolicy={enabled:false,mode:'percent',rules:[{threshold:0,penalty:0},{threshold:10,penalty:10},{threshold:20,penalty:20},{threshold:30,penalty:40},{threshold:40,penalty:50}],categories:['viaje']};
const state={groups:[],surveys:[],catalog:[],data:[],adjustments:{},policy:{revision:0,policy:defaultPolicy},adjustReady:false,failed:[],tab:'overview',detail:'actividad',reports:[],chart:null,overviewChart:null,chartData:null,commentLimit:100,loading:false,geoCatalog:{activities:[],hotels:[]},geoWarnings:[],sorts:{},hotelMode:'compare',identities:{revision:0,aliases:[]},people:{},peopleWarning:''};
const fmt=(x,d=2)=>Number.isFinite(x)?x.toLocaleString('es-CL',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const pct=x=>Number.isFinite(x)?fmt(x,1)+'%':'—';
const iso=v=>{try{if(!v)return '';if(typeof v==='string')return v.slice(0,10);return (v.toDate?v.toDate():new Date(v)).toISOString().slice(0,10);}catch{return '';}};
const title=g=>str(g.nombreGrupo||g.aliasGrupo||[g.colegio||g.cliente,g.curso||g.subgrupo].filter(Boolean).join(' ')||g.numeroNegocio||g.id);
const destination=g=>str(g.destinoPrincipal||g.destino);
const serviceName=x=>str(x?.nombre||x?.name||x?.id);
const providerName=x=>typeof x==='object'?str(x?.nombre||x?.name||x?.id):str(x);
const identityKey=v=>norm(v).replace(/[^a-z0-9]+/g,' ').trim();
const canonicalIdentity=(category,name)=>state.identities.aliases.find(x=>x.category===category&&identityKey(x.alias)===identityKey(name))?.target||name;
const choices=id=>[...$(id).selectedOptions].map(o=>o.value);
const match=(id,values)=>!choices(id).length||choices(id).some(v=>values.includes(v));
const actKey=a=>norm(a?.slug||a?.nombre||a?.id);
const displayKey=(name,id)=>norm(name)||str(id);
const currentYear=()=>new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'America/Santiago'}).format(new Date());
function status(s,error=false){$('status').textContent=s;$('status').classList.toggle('error',error);}
function busy(v){state.loading=v;['reload','clear','year'].forEach(id=>$(id).disabled=v);}
async function api(url,body){const user=auth.currentUser;if(!user)throw Error('Inicia sesión en el sistema.');const token=await user.getIdToken();const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});const d=await res.json().catch(()=>null);if(!res.ok||!d?.ok)throw Error(d?.message||'Error HTTP '+res.status);return d;}
const adjustApi=body=>api(URLS.ajustes,body);
function setOptions(id,values,keep=true){const el=$(id),old=keep?choices(id):[];const options=[...new Map(values.map(v=>typeof v==='string'?[v,v]:v)).entries()].filter(([v])=>v).sort((a,b)=>String(a[1]).localeCompare(String(b[1]),'es',{numeric:true}));el.replaceChildren(...options.map(([value,label])=>new Option(upper(label),value,false,old.includes(value))));}
function getSurveyGroups(e){const ids=uniq([e.grupoDocId,...arr(e.grupoDocIds)].map(str));return state.groups.filter(g=>ids.includes(g.id));}
function personNames(values){const result=new Map();for(const v of values.flat(Infinity)){const value=str(v);if(value&&!result.has(identityKey(value)))result.set(identityKey(value),upper(value));}return [...result.values()].sort((a,b)=>a.localeCompare(b,'es'));}
const noVendor='SIN INFORMAR';
function vendorNames(d){const ids=d.groups?.length?d.groups:[d.id];const found=ids.flatMap(id=>state.people[id]?.vendedores||[state.peopleWarning?'NO DISPONIBLE':noVendor]);return personNames(found.map(name=>canonicalIdentity('vendedor',name)));}
function coordinatorNames(d){
  const saved=arr(d.services?.coordinador).map(a=>canonicalIdentity('coordinador',serviceName(a))).filter(Boolean);
  // Preferir la identidad consolidada de la encuesta histórica.
  const ids=d.groups?.length?d.groups:[d.id];return personNames(saved.length?saved:ids.flatMap(id=>state.people[id]?.coordinadores||[]));
}
const vendorLabel=d=>vendorNames(d).join(' / ')||noVendor;
const coordinatorLabel=d=>coordinatorNames(d).join(' / ')||'SIN INFORMAR';
async function loadGroupPeople(selected){
  state.people={};state.peopleWarning='';
  const ids=uniq([...state.groups.filter(g=>match('year',[str(g.anoViaje)])).map(g=>g.id),...selected.flatMap(e=>[e.grupoDocId,...arr(e.grupoDocIds)])].map(str));
  for(let i=0;i<ids.length;i+=250){
    try{const r=await adjustApi({action:'groupPeople',ids:ids.slice(i,i+250)});Object.assign(state.people,r.data||{});}
    catch(e){state.peopleWarning='No se pudieron consultar todos los vendedores. '+e.message;}
  }
}
function initVendorControls(){
  const coord=$('coordinator');
  if(!$('resultadosEncuestasRoot').querySelector('#vendor')){
    const wrapper=document.createElement('div'),label=document.createElement('label'),select=document.createElement('select');
    label.htmlFor='vendor';label.textContent='Vendedor';select.id='vendor';select.multiple=true;select.size=coord.size||5;
    wrapper.append(label,select);coord.closest('div').after(wrapper);
  }
  const chart=$('chartDim');
  if(![...chart.options].some(o=>o.value==='vendor'))chart.add(new Option('Vendedor (evaluación del viaje)','vendor'));
}
function getYear(e){return str(e.anoViaje||getSurveyGroups(e)[0]?.anoViaje||iso(e.fechaInicio).slice(0,4));}
const SOUTH='SUR DE CHILE',BAR='BARILOCHE',MIX='SUR DE CHILE Y BARILOCHE',UNKNOWN='SIN CLASIFICAR';
function canonicalDest(v){const t=norm(v),south=/\bsur (?:de )?chile\b/.test(t),bar=/\bbari(?:l)?oche\b/.test(t);return south&&bar?MIX:south?SOUTH:bar?BAR:upper(str(v))||'SIN DESTINO';}
function destParts(v){const d=canonicalDest(v);return d===MIX?[MIX,SOUTH,BAR]:[d];}
function serviceGeo(v){const c=canonicalDest(v);if(c===SOUTH||c===BAR)return c;const t=norm(v);
  if(/\b(villa la angostura|dina huapi|cerro catedral|nahuel huapi)\b/.test(t))return BAR;
  if(/\b(pucon|villarrica|huilo huilo|puerto varas|puerto montt|valdivia|frutillar|osorno|chiloe|temuco|panguipulli|lican ray|puyehue)\b/.test(t))return SOUTH;
  return ''; }
const geoKey=v=>norm(v).replace(/[^a-z0-9]+/g,' ').trim();
function getDest(e){return canonicalDest(destination(e)||destination(getSurveyGroups(e)[0]||{}));}
function catalogGeo(category,name,serviceId,meta={}){const keys=new Set([name,serviceId,meta.id,meta.slug,meta.hotelId,meta.hotelDocId].map(geoKey).filter(Boolean));
  const catalog=category==='hotel'?state.geoCatalog.hotels:state.geoCatalog.activities;
  const hits=uniq((catalog||[]).filter(x=>arr(x.aliases).some(a=>keys.has(geoKey(a)))).map(x=>x.destination));
  return hits.length===1?hits[0]:hits.length>1?UNKNOWN:'';
}
function itineraryGeo(d,r){if(r.category!=='actividad')return '';const hits=[];for(const g of state.groups.filter(g=>d.groups.includes(g.id)))for(const day of arr(g.itinerario))for(const item of arr(day)){
    if(geoKey(item?.actividad||item?.servicio||item?.nombre||item?.titulo)!==geoKey(r.name))continue;
    hits.push(serviceGeo(item.destino||item.ciudad||item.localidad||item.ubicacion?.ciudad));
  }const u=uniq(hits);return u.length===1?u[0]:u.length>1?UNKNOWN:'';
}
function locateService(d,r){if(d.dest!==MIX)return d.dest;
  if(!['actividad','hotel'].includes(r.category))return MIX;
  const manual=state.adjustReady?adjustment(d).locations?.[r.q]:null;
  if(manual&&geoKey(manual.name)===geoKey(r.name)&&[SOUTH,BAR].includes(manual.destination))return manual.destination;
  const meta=r.serviceMeta||{},explicit=uniq([meta.destino,meta.destinoPrincipal,meta.ciudad,meta.localidad,meta.ubicacion?.ciudad,meta.destination,r.targetDestination].map(serviceGeo));
  if(explicit.length===1)return explicit[0];if(explicit.length>1)return UNKNOWN;
  const itinerary=r.transferred?'':itineraryGeo(d,r),catalog=catalogGeo(r.category,r.name,r.serviceId,meta),named=serviceGeo(r.name);
  if(itinerary===UNKNOWN||catalog===UNKNOWN)return UNKNOWN;
  const hits=uniq([itinerary,catalog,named]);return hits.length===1?hits[0]:UNKNOWN;
}

function meta(e){const groups=getSurveyGroups(e), groupIds=uniq([e.grupoDocId,...arr(e.grupoDocIds)].map(str));return {id:e.id,year:getYear(e),dest:getDest(e),originalDest:destination(e)||destination(groups[0]||{}),groups:groupIds,groupLabel:groups.map(title).join(' / ')||title(e),date:iso(e.fechaInicio||groups[0]?.fechaInicio),shared:groupIds.length>1};}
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
  state.adjustReady=false;state.adjustments={};state.policy={revision:0,policy:defaultPolicy};state.geoCatalog={activities:[],hotels:[]};state.geoWarnings=[];
  try{for(let i=0;i<Math.max(1,ids.length);i+=100){const r=await adjustApi({action:'load',ids:ids.slice(i,i+100)});Object.assign(state.adjustments,r.adjustments);state.policy=r.policy||state.policy;}state.adjustReady=true;try{const result=await adjustApi({action:'catalog'});state.geoCatalog=result.catalog||state.geoCatalog;state.geoWarnings=result.catalog?.warnings||[];}catch(e){state.geoWarnings=['Catálogo geográfico no disponible.'];}}
  catch(e){$('view').value='original';return e.message;}return '';
}
async function load(){
  if(state.loading)return;busy(true);state.failed=[];state.data=[];let done=0;
  try{
    state.identities=(await adjustApi({action:'identities'})).data;
    const selected=state.catalog.filter(e=>match('year',[getYear(e)]));status('Consultando vendedores de los grupos...');await loadGroupPeople(selected);status('Cargando '+selected.length+' encuestas...');
    // Gestión existente devuelve resultados agregados y seguimiento. Concurrencia acotada.
    let cursor=0;const workers=Array.from({length:Math.min(6,selected.length)},async()=>{while(cursor<selected.length){const e=selected[cursor++];try{const g=await api(URLS.gestion,{encuestaId:e.id,resultadosIdentidades:true});state.data.push(normalizeSurvey({...e,...g.encuesta,id:e.id},g));}catch(err){state.failed.push({id:e.id,name:meta(e).groupLabel,error:err.message});}finally{status('Cargando encuestas: '+(++done)+' / '+selected.length);}}});
    await Promise.all(workers);
    state.data.sort((a,b)=>a.groupLabel.localeCompare(b.groupLabel,'es'));
    const adjError=await loadAdjust(state.data.map(x=>x.id));refreshFilters();render();
    const errors=state.failed.map(x=>x.name+': '+x.error);
    status((state.failed.length?'CARGA PARCIAL. ':'')+state.data.length+' encuestas cargadas. '+(adjError?'Ajustes no disponibles: '+adjError+'. Solo resultados originales. ':'')+(errors.length?'No se cargaron: '+errors.join(' | '):'')+(state.geoWarnings.length?' '+state.geoWarnings.join(' | '):'')+(state.peopleWarning?' '+state.peopleWarning:''),!!(errors.length||adjError||state.geoWarnings.length||state.peopleWarning));
  }catch(e){state.data=[];refreshFilters();render();status(e.message,true);}finally{busy(false);}
}
function normalizeSurvey(e,g){
  const m=meta(e), s=g.seguimiento||{}, participants=arr(s.participantes).map(x=>({name:str(x.nombre),type:norm(x.tipoPasajero),responded:x.respondio===true,groupId:str(x.grupoDocId||x.grupoId||'')}));
  const services={actividad:arr(e.actividades),hotel:arr(e.hoteles),coordinador:arr(e.coordinadores),transporte:arr(e.transportes)};
  if(!g.identidadesResultados||g.identidadesResultados.revision!==state.identities.revision)throw Error('Falta consolidación de identidades o se modificaron las equivalencias. Recarga.');
  const consolidated=g.identidadesResultados;
  const rows=Object.entries(g.resultados||{}).filter(([q])=>!q.startsWith('coordinador:')).map(([q,r])=>{
    const [cat,...rest]=q.split(':'), qq=rest.join(':'),category=cat==='general'?'viaje':(names[cat]?cat:'otros');
    const a=services[category]?.find(x=>str(x.id)===qq||x.preguntaId===q)||{};
    const name=category==='viaje'?names.viaje:serviceName(a)||str(r.nombre||r.pregunta||q);
    const subtype=category==='hotel'?(/aliment|comida/i.test(a.subtipo||q)?'alimentacion':'experiencia'):'';
    return {q,category,name,subtype,provider:providerName(a.proveedor),serviceId:actKey(a)||displayKey(name,q),serviceMeta:a,raw:r};
  });
  services.coordinador=consolidated.coordinadores.map(x=>({nombre:x.nombre,id:x.key}));
  for(const x of consolidated.coordinadores)if(x.raw?.total)rows.push({q:'coordinador:consolidado:'+x.key,category:'coordinador',name:x.nombre,subtype:'',provider:'',serviceId:x.key,serviceMeta:{},raw:x.raw});
  const medical=g.asistenciaMedica||{};
  if(n(medical.evaluaron)||n(medical.utilizaron)||arr(medical.comentarios).length)rows.push({q:'medica:servicio',category:'medica',name:names.medica,subtype:'',provider:'',serviceId:'medica',raw:medical});
  const total=n(s.total),responded=n(s.respondieron);
  return {...m,e,services,rows,medical,identityResults:consolidated,comments:g.comentarios||{},commentsBy:g.comentariosPorSegmento||{},participants,total,responded,pending:s.pendientes==null?Math.max(0,total-responded):n(s.pendientes),historical:n(s.respuestasHistoricas),trackingKnown:s.total!=null&&s.respondieron!=null};
}
function counts(raw,segment){const x=segment==='general'?raw:raw?.segmentos?.[segment];if(!x)return null;const p=x.puntuaciones||{};const dist=[1,2,3,4,5].map(k=>Math.max(0,n(p[k]??x[k]??x[['','uno','dos','tres','cuatro','cinco'][k]]??x[['','muy_malo','malo','regular','bueno','excelente'][k]]??(k===5?x.muy_bueno:undefined))));const total=dist.reduce((a,b)=>a+b,0);const declared=n(x.total??x.evaluaron);if(declared&&declared!==total)return null;return {dist,total,sum:x.consolidada===true&&typeof x.suma==='number'&&x.suma>=total&&x.suma<=total*5?x.suma:dist.reduce((a,b,i)=>a+b*(i+1),0)};}
function participantStats(d,segment=$('segment').value){
  if(segment==='general')return d.trackingKnown?{total:d.total,responded:d.responded,pending:d.pending}:null;
  if(!d.trackingKnown||d.participants.length!==d.total||d.participants.some(p=>!['estudiante','adulto','profesor'].includes(p.type)))return null;
  const pp=d.participants.filter(p=>segment==='estudiantes'?p.type==='estudiante':p.type!=='estudiante');return {total:pp.length,responded:pp.filter(p=>p.responded).length,pending:pp.filter(p=>!p.responded).length};
}
const adjustment=d=>state.adjustments[d.id]||{revision:0,corrections:{},override:null,locations:{}};
function correctionRows(d,mode=$('view').value){
  const corrections=mode==='original'||!state.adjustReady?{}:adjustment(d).corrections||{};
  return d.rows.flatMap(r=>{const c=corrections[r.q];if(c?.action==='annul')return [];
    const active=c?.action==='transfer'?{...r,name:c.target.nombre,provider:c.target.proveedor,serviceId:actKey(c.target),serviceMeta:c.target,targetDestination:c.target.destination,transferred:true}:r;
    const destination=locateService(d,active);
    return [{...active,destination,name:canonicalIdentity(active.category,active.name),provider:canonicalIdentity('proveedor',active.provider)}];
  });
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
  const services=(cat)=>uniq([...rows.filter(r=>r.category===cat).map(r=>r.name),...arr(d.services[cat]).filter(a=>cat!=='actividad'||!rows.some(r=>r.q==='actividad:'+a.id)&&!d.rows.some(r=>r.q==='actividad:'+a.id)).map(a=>canonicalIdentity(cat,serviceName(a)))].map(upper));
  return {year:[d.year],destination:uniq([...destParts(d.dest),...rows.map(r=>r.destination)]),group:d.groups.length?d.groups:[d.id],coordinator:services('coordinador'),vendor:vendorNames(d),hotel:services('hotel'),activity:services('actividad'),provider:uniq([...rows.map(r=>r.provider),...arr(d.services.actividad).filter(a=>!d.rows.some(r=>r.q==='actividad:'+a.id)).map(a=>canonicalIdentity('proveedor',providerName(a.proveedor)))].map(upper))};
}
function eligible(d,except){const dims=dimensions(d);return filterIds.every(id=>id==='year'||id===except||match(id,dims[id]))&&(!$('from').value||d.date&&d.date>=$('from').value)&&(!$('to').value||d.date&&d.date<=$('to').value);}
function refreshFilters(){
  for(const id of filterIds.filter(x=>x!=='year')){const pool=state.data.filter(d=>eligible(d,id));let opts=pool.flatMap(d=>dimensions(d)[id]);if(id==='group')setOptions(id,uniq(opts).map(v=>[v,state.groups.find(g=>g.id===v)?title(state.groups.find(g=>g.id===v)):state.data.find(d=>d.id===v)?.groupLabel||v]));else setOptions(id,uniq(opts));}
}
function filtered(){return state.data.filter(d=>eligible(d));}
function specific(r){if($('scope').value!=='specific')return true;const dims=[['coordinator','coordinador'],['hotel','hotel'],['activity','actividad'],['provider','actividad']].filter(([id])=>choices(id).length);if(!dims.length)return true;return dims.some(([id,cat])=>cat===r.category&&choices(id).includes(upper(id==='provider'?r.provider:r.name)))&&(!choices('provider').length||r.category!=='actividad'||choices('provider').includes(upper(r.provider)))&&(!choices('activity').length||r.category!=='actividad'||choices('activity').includes(upper(r.name)));}
function matchesGeography(d,r,selected,scope){
  if(!selected.length)return true;
  if(selected.includes(d.dest)&&d.dest===MIX)return true;
  if(['actividad','hotel'].includes(r.category))return selected.includes(r.destination);
  if(d.dest===MIX)return scope==='context'&&selected.some(x=>[SOUTH,BAR].includes(x));
  return selected.includes(d.dest);
}
function facts(ds,segment=$('segment').value,mode=$('view').value){const selected=choices('destination'),scope=$('scope').value;
  return ds.flatMap(d=>correctionRows(d,mode).filter(r=>specific(r)&&matchesGeography(d,r,selected,scope)).map(r=>{const c=counts(r.raw,segment);if(!c||!c.total)return null;const p=mode==='weighted'?penalty(d,r.category):0;return {...r,...c,d,adjusted:c.sum*(1-p/100),penalty:p};}).filter(Boolean));
}
function aggregate(rows){const dist=[0,0,0,0,0];let sum=0,total=0,adjusted=0;for(const r of rows){r.dist.forEach((v,i)=>dist[i]+=v);sum+=r.sum;total+=r.total;adjusted+=r.adjusted;}return {dist,total,sum,adjusted,score:total?adjusted/total:NaN,original:total?sum/total:NaN,satisfaction:total?100*(dist[3]+dist[4])/total:NaN,negative:total?100*(dist[0]+dist[1])/total:NaN,neutral:total?100*dist[2]/total:NaN,count:total};}
function grouped(rows,fn){const m=new Map();for(const r of rows){const k=upper(fn(r));if(!k)continue;if(!m.has(k))m.set(k,[]);m.get(k).push(r);}return [...m].map(([name,rs])=>({name,...aggregate(rs),groups:new Set(rs.flatMap(r=>r.d.groups)).size})).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name,'es'));}
const sortCollator=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
function compareValues(a,b,dir){
  if(a==null||a==='')return b==null||b===''?0:1;
  if(b==null||b==='')return -1;
  return dir*(typeof a==='number'&&typeof b==='number'?a-b:sortCollator.compare(str(a),str(b)));
}
function ordered(rows,key){const rule=state.sorts[key];return rule?[...rows].sort((a,b)=>compareValues(a[rule.col],b[rule.col],rule.dir)):[...rows];}
function starHtml(v,showNumber=false){if(!Number.isFinite(v))return '—';const width=Math.max(0,Math.min(100,v/5*100));return '<span class="stars" title="PROMEDIO '+fmt(v)+' / 5" aria-label="PROMEDIO '+fmt(v)+' DE 5"><span class="stars-base">★★★★★</span><span class="stars-fill" style="width:'+width+'%">★★★★★</span></span>'+(showNumber?' <strong class="star-number">'+fmt(v)+'</strong>':'');}
const scoreClass=v=>v>=90?'score-high':v>=80?'score-mid':v>=60?'score-low':'score-bad';
function starHeader(h){return /(^| )ESTRELLAS$/.test(upper(h));}
function scoreHeader(h){return upper(h).includes('PUNTAJE');}
function visualCell(h,v){if(v===''||v==null)return '—';const hh=upper(h);
  if(typeof v==='number'){
    if(starHeader(h))return starHtml(v);
    if(scoreHeader(h))return '<span class="score-chip '+scoreClass(v)+'">'+fmt(v,1)+'</span>';
    if(hh==='POSICIÓN'||hh.startsWith('POS.'))return '<span class="rank-chip">'+v+'°</span>';
    if(hh.includes('%'))return '<span class="'+(hh.includes('INSATISFACCIÓN')?'bad':hh.includes('SATISFACCIÓN')?'ok':hh.includes('NEUTRALIDAD')?'neutral':'')+'">'+pct(v)+'</span>';
    if(/^([1-5])$/.test(hh))return '<span class="distribution d'+hh+'">'+v+'</span>';
    if(hh.includes('PROMEDIO'))return fmt(v,2);
    return Number.isInteger(v)?v.toLocaleString('es-CL'):fmt(v,2);
  }return esc(upper(v));
}
let tableSerial=0;
function table(headers,rows,key='table-'+(++tableSerial)){
  const rr=ordered(rows,key),rule=state.sorts[key];
  return '<div class="table-wrap"><table data-sort-id="'+esc(key)+'"><thead><tr>'+headers.map((h,i)=>'<th data-col="'+i+'" aria-sort="'+(rule?.col===i?(rule.dir===1?'ascending':'descending'):'none')+'"><button type="button" class="sort-head">'+esc(upper(h))+' <span aria-hidden="true" class="sort-icon">'+(rule?.col===i?(rule.dir===1?'▲':'▼'):'↕')+'</span></button></th>').join('')+'</tr></thead><tbody>'+rr.map(row=>'<tr>'+row.map((c,i)=>'<td data-sort-value="'+esc(c)+'" data-sort-number="'+(typeof c==='number'?'1':'0')+'">'+visualCell(headers[i],c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function enhanceTables(root){root.querySelectorAll('table').forEach((t,j)=>{
  if(!t.dataset.sortId)t.dataset.sortId=(root.id||'view')+'-manual-'+j;
  t.querySelectorAll('thead th').forEach((th,i)=>{if(th.querySelector('.sort-head')||/ACCIONES/i.test(th.textContent))return;
    const label=upper(th.textContent);th.dataset.col=i;th.setAttribute('aria-sort','none');th.innerHTML='<button type="button" class="sort-head">'+esc(label)+' <span aria-hidden="true" class="sort-icon">↕</span></button>';
  });
  t.querySelectorAll('tbody tr').forEach(row=>[...row.cells].forEach(c=>{if(c.hasAttribute('data-sort-value')||c.querySelector('button,input,select'))return;
    const text=str(c.textContent),isnum=/^-?\d+(?:[.,]\d+)?%?$/.test(text);c.dataset.sortNumber=isnum?'1':'0';c.dataset.sortValue=isnum?String(Number(text.replace('%','').replace(',','.'))):text;
  }));
});}
function applyDomSort(t,col,dir){const tbody=t.tBodies[0];if(!tbody)return;
  const read=c=>{const v=c?.dataset.sortValue;return v==null||v===''?'':c.dataset.sortNumber==='1'?Number(v):v;};
  [...tbody.rows].sort((a,b)=>compareValues(read(a.cells[col]),read(b.cells[col]),dir)).forEach(r=>tbody.append(r));
  t.querySelectorAll('th[data-col]').forEach(h=>{const active=+h.dataset.col===col;h.setAttribute('aria-sort',active?(dir===1?'ascending':'descending'):'none');const i=h.querySelector('.sort-icon');if(i)i.textContent=active?(dir===1?'▲':'▼'):'↕';});
}
function kpi(l,v){return '<div class="kpi"><small>'+esc(upper(l))+'</small><strong>'+esc(v)+'</strong></div>';}
const ratingHeaders=['POSICIÓN','ELEMENTO','GRUPOS','EVALUACIONES','ESTRELLAS','PROMEDIO ORIGINAL','PROMEDIO FINAL','PUNTAJE /100','SATISFACCIÓN %','NEUTRALIDAD %','INSATISFACCIÓN %','1','2','3','4','5'];
const finiteRound=(v,d=3)=>Number.isFinite(v)?+v.toFixed(d):'';
const ratingRows=rs=>rs.map((r,i)=>[i&&Math.abs(r.score-rs[i-1].score)<1e-9?rs.findIndex(x=>Math.abs(x.score-r.score)<1e-9)+1:i+1,r.name,r.groups,r.total,finiteRound(r.score),finiteRound(r.original),finiteRound(r.score),finiteRound(r.score*20,2),finiteRound(r.satisfaction,1),finiteRound(r.neutral,1),finiteRound(r.negative,1),...r.dist]);
function snapshot(title,headers,rows,chart=null,sortKey=null,kpis=null){return {title:upper(title),headers:headers.map(upper),rows:rows.map(r=>r.map(upper)),filters:filterText(),chart,sortKey,kpis};}
function freezeSnapshot(s){return {...s,rows:ordered(s.rows,s.sortKey).map(r=>[...r]),sortKey:null};}
function filterText(){const labels={year:'AÑO',destination:'DESTINO',coordinator:'COORDINADOR',vendor:'VENDEDOR',group:'GRUPO',hotel:'HOTEL',activity:'ACTIVIDAD',provider:'PROVEEDOR'};
  return [...filterIds.filter(id=>choices(id).length).map(id=>labels[id]+': '+choices(id).map(v=>[...$(id).options].find(o=>o.value===v)?.text||v).join(', ')),
    'PASAJEROS: '+$('segment').selectedOptions[0].text,'ALCANCE: '+$('scope').selectedOptions[0].text,'RESULTADOS: '+$('view').selectedOptions[0].text,
    $('from').value?'DESDE: '+$('from').value:'',$('to').value?'HASTA: '+$('to').value:'',state.failed.length?'CARGA PARCIAL: '+state.failed.length+' ENCUESTAS NO DISPONIBLES':''].filter(Boolean).map(upper).join(' | ');
}
function addReport(s){state.reports.push(freezeSnapshot(s));status('SECCIÓN AGREGADA AL INFORME: '+s.title);renderReports();}
function bindExport(id,s){$(id+'Excel')?.addEventListener('click',()=>exportExcel([freezeSnapshot(s)],s.title).catch(showError));$(id+'Report')?.addEventListener('click',()=>addReport(s));}
function exportButtons(id){return '<div class="toolbar"><button id="'+id+'Excel">EXCEL</button><button id="'+id+'Pdf">PDF</button><button id="'+id+'Report">AGREGAR AL INFORME</button></div>';}
const oldBindExport=bindExport;
bindExport=function(id,s){oldBindExport(id,s);$(id+'Pdf')?.addEventListener('click',()=>exportPdf([freezeSnapshot(s)],s.title).catch(showError));};
function renderOverview(ds){
  const rs=facts(ds), all=aggregate(rs.filter(r=>r.category==='viaje')), stats=ds.map(d=>participantStats(d)), complete=stats.every(Boolean),total=stats.reduce((s,x)=>s+n(x?.total),0),responded=stats.reduce((s,x)=>s+n(x?.responded),0),pending=stats.reduce((s,x)=>s+n(x?.pending),0);
  const cat=grouped(rs,r=>names[r.category]||r.category),rows=ratingRows(cat);
  const cards=[['ENCUESTAS / UNIDADES',ds.length],['GRUPOS IDENTIFICADOS',new Set(ds.flatMap(d=>d.groups)).size],['HABILITADOS',complete?total:'—'],['RESPONDIERON',complete?responded:'—'],['PENDIENTES',complete?pending:'—'],['PARTICIPACIÓN',complete&&total?pct(100*responded/total):'—'],['ESTRELLAS REALES',fmt(all.original)],['PUNTAJE /100',fmt(all.score*20,1)],['SATISFACCIÓN GENERAL',pct(all.satisfaction)]];
  $('overview').innerHTML='<div class="kpis">'+cards.map(x=>x[0]==='ESTRELLAS REALES'?'<div class="kpi"><small>ESTRELLAS REALES</small>'+starHtml(all.original,true)+'</div>':kpi(...x)).join('')+'</div><div class="panel"><h2>RESULTADOS POR CATEGORÍA</h2>'+exportButtons('overview')+table(ratingHeaders,rows,'overview')+'<div class="chart"><canvas id="overviewChart"></canvas></div></div>';
  state.overviewChart?.destroy();if(window.Chart)state.overviewChart=new Chart($('overviewChart'),{type:'bar',data:{labels:cat.map(x=>x.name),datasets:[{label:'PUNTAJE /100',data:cat.map(x=>Number.isFinite(x.score)?x.score*20:null),backgroundColor:'#12648e'}]},options:{responsive:true,maintainAspectRatio:false,indexAxis:'y',scales:{x:{min:0,max:100}},plugins:{legend:{display:false}},animation:false}});
  bindExport('overview',snapshot('RESUMEN DE RESULTADOS',ratingHeaders,rows,null,'overview',cards));
}
function detailRows(ds,dim){const rs=facts(ds);
  if(dim==='group'){
    const byId=new Map();for(const r of rs.filter(r=>r.category==='viaje')){if(!byId.has(r.d.id))byId.set(r.d.id,[]);byId.get(r.d.id).push(r);}
    return [...byId.values()].map(rows=>{const d=rows[0].d;return {name:upper(d.groupLabel),...aggregate(rows),groups:new Set(d.groups).size,coordinator:coordinatorLabel(d),vendor:vendorLabel(d)};}).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name,'es'));
  }
  if(dim==='vendor')return grouped(rs.filter(r=>r.category==='viaje'),r=>vendorLabel(r.d));
  if(dim==='destination'||dim==='year')return grouped(rs.filter(r=>r.category==='viaje'),r=>dim==='destination'?r.d.dest:r.d.year);
  return grouped(rs.filter(r=>r.category===DIM[dim]),r=>dim==='provider'?(r.provider||'SIN PROVEEDOR IDENTIFICADO')+' · '+r.destination:['activity','hotel'].includes(dim)?r.name+' · '+r.destination:r.name);
}
function hotelCompare(rs){
  const map=new Map();for(const r of rs){const key=upper(r.name+' · '+r.destination);if(!map.has(key))map.set(key,[]);map.get(key).push(r);}
  const sorted=[...map].map(([name,rows])=>({name,experience:aggregate(rows.filter(r=>r.subtype==='experiencia')),food:aggregate(rows.filter(r=>r.subtype==='alimentacion')),combined:aggregate(rows)})).sort((a,b)=>b.combined.score-a.combined.score||a.name.localeCompare(b.name,'es'));
  const expRank=[...sorted].filter(x=>x.experience.total).sort((a,b)=>b.experience.score-a.experience.score),foodRank=[...sorted].filter(x=>x.food.total).sort((a,b)=>b.food.score-a.food.score);
  const headers=['POSICIÓN','HOTEL / DESTINO','POS. EXPERIENCIA','EXPERIENCIA ESTRELLAS','EXPERIENCIA EVALUACIONES','EXPERIENCIA PUNTAJE /100','POS. ALIMENTACIÓN','ALIMENTACIÓN ESTRELLAS','ALIMENTACIÓN EVALUACIONES','ALIMENTACIÓN PUNTAJE /100','PUNTAJE CONJUNTO /100'];
  const rows=sorted.map((x,i)=>[sorted.findIndex(a=>Math.abs(a.combined.score-x.combined.score)<1e-9)+1,x.name,x.experience.total?expRank.findIndex(a=>Math.abs(a.experience.score-x.experience.score)<1e-9)+1:'',finiteRound(x.experience.score),x.experience.total,finiteRound(x.experience.score*20,2),x.food.total?foodRank.findIndex(a=>Math.abs(a.food.score-x.food.score)<1e-9)+1:'',finiteRound(x.food.score),x.food.total,finiteRound(x.food.score*20,2),finiteRound(x.combined.score*20,2)]);
  return {headers,rows};
}
function renderDetail(ds){
  const dim=state.detail, heading=({destination:'DESTINOS',group:'GRUPOS',year:'AÑOS',hotel:'HOTELES',coordinator:'COORDINADORES',vendor:'VENDEDORES',activity:'ACTIVIDADES',provider:'PROVEEDORES',transport:'TRANSPORTES',medical:'ASISTENCIA MÉDICA'})[dim];
  const data=detailRows(ds,dim);
  let headers=ratingHeaders,rows=ratingRows(data),extra='',controls='',key='detail-'+dim;
  if(dim==='group'){headers=[...ratingHeaders.slice(0,2),'COORDINADOR','VENDEDOR',...ratingHeaders.slice(2)];headers[1]='GRUPO';rows=rows.map((r,i)=>[...r.slice(0,2),data[i].coordinator,data[i].vendor,...r.slice(2)]);}
  if(dim==='vendor'){headers=[...ratingHeaders];headers[1]='VENDEDOR';extra='<p class="muted">Evaluación general de los viajes asociados a cada vendedor; no es una evaluación directa de su desempeño. Las encuestas con diferentes vendedores se muestran en una fila conjunta.</p>';}
  if(dim==='medical'){const seg=$('segment').value, blocks=ds.map(d=>seg==='general'?d.medical:d.medical?.segmentos?.[seg]).filter(Boolean),used=blocks.reduce((s,x)=>s+n(x.utilizaron),0),evaluated=blocks.reduce((s,x)=>s+n(x.evaluaron),0);extra='<div class="kpis">'+kpi('UTILIZARON ASISTENCIA',blocks.length?used:'—')+kpi('EVALUARON ASISTENCIA',blocks.length?evaluated:'—')+'</div>';}
  if(dim==='hotel'){
    const hr=facts(ds).filter(r=>r.category==='hotel');key+='-'+state.hotelMode;
    controls='<div class="toolbar"><label for="hotelMode">EVALUACIÓN</label><select id="hotelMode"><option value="compare">COMPARAR AMBAS</option><option value="experiencia">EXPERIENCIA GENERAL</option><option value="alimentacion">ALIMENTACIÓN</option></select></div>';
    if(state.hotelMode==='compare'){const h=hotelCompare(hr);headers=h.headers;rows=h.rows;}else rows=ratingRows(grouped(hr.filter(r=>r.subtype===state.hotelMode),r=>r.name+' · '+r.destination));
  }
  const unresolved=ds.flatMap(d=>correctionRows(d,'corrected').filter(r=>r.destination===UNKNOWN&&['actividad','hotel'].includes(r.category)).map(r=>({d,r})));
  if(dim==='destination')controls='<div class="toolbar"><button id="geoPending" '+(!state.adjustReady||!unresolved.length?'disabled':'')+'>DEFINIR DESTINOS PENDIENTES ('+unresolved.length+')</button></div>';
  $('detail').innerHTML='<div class="panel"><h2>'+esc(heading)+(dim==='destination'?' · EVALUACIÓN GENERAL DEL VIAJE':'')+'</h2>'+extra+controls+exportButtons('detail')+table(headers,rows,key)+'</div>';
  bindExport('detail',snapshot(heading+(dim==='hotel'?' · '+({compare:'EXPERIENCIA Y ALIMENTACIÓN',experiencia:'EXPERIENCIA',alimentacion:'ALIMENTACIÓN'})[state.hotelMode]:dim==='destination'?' · VIAJES':''),headers,rows,null,key));
  if(dim==='hotel'){$('hotelMode').value=state.hotelMode;$('hotelMode').onchange=()=>{state.hotelMode=$('hotelMode').value;renderDetail(ds);};}
  if(dim==='destination'){
    $('geoPending').onclick=()=>locationList(unresolved);
    const services=ratingRows(grouped(facts(ds).filter(r=>['actividad','hotel'].includes(r.category)),r=>r.destination));
    $('detail').insertAdjacentHTML('beforeend','<div class="panel"><h2>ACTIVIDADES Y HOTELES POR DESTINO REAL</h2>'+exportButtons('geoDetail')+table(ratingHeaders,services,'geoDetail')+'</div>');
    bindExport('geoDetail',snapshot('SERVICIOS POR DESTINO REAL',ratingHeaders,services,null,'geoDetail'));
  }
}
function renderTracking(ds){
  const headers=['Grupo / encuesta','Coordinador','Vendedor','Habilitados','Respondieron','Pendientes','Avance %','Históricas','Penalización de viaje'];
  const rows=ds.map(d=>{const s=participantStats(d);return [d.groupLabel+(d.shared?' (compartida)':''),coordinatorLabel(d),vendorLabel(d),s?.total??'',s?.responded??'',s?.pending??'',s?.total?+(100*s.responded/s.total).toFixed(1):'',d.historical,state.adjustReady?penalty(d,'viaje'):''];});
  $('tracking').innerHTML='<div class="panel"><h2>Seguimiento por grupo</h2><p class="muted">Las encuestas compartidas se muestran una vez. Las respuestas históricas de pasajeros dados de baja no se suman a la participación vigente.</p>'+exportButtons('tracking')+'<div class="toolbar"><button id="syncAll" class="primary">Sincronizar nóminas seleccionadas ('+ds.length+')</button></div><div class="table-wrap"><table data-sort-id="tracking"><thead><tr>'+headers.map(h=>'<th>'+esc(upper(h))+'</th>').join('')+'<th>Acciones</th></tr></thead><tbody>'+rows.map((r,i)=>'<tr>'+r.map(c=>'<td data-sort-value="'+esc(c)+'" data-sort-number="'+(typeof c==='number'?'1':'0')+'">'+esc(upper(c))+'</td>').join('')+'<td><button type="button" data-rt-survey-open="'+esc(ds[i].id)+'">Ver / configurar</button> <button type="button" data-rt-survey-sync="'+esc(ds[i].id)+'">Actualizar nómina</button></td></tr>').join('')+'</tbody></table></div></div>';
  const noSurvey=state.groups.filter(g=>match('year',[str(g.anoViaje)])&&match('destination',destParts(destination(g)))&&match('group',[g.id])&&match('vendor',vendorNames({id:g.id,groups:[g.id]}))&&(!$( 'from').value||iso(g.fechaInicio)>=$( 'from').value)&&(!$( 'to').value||iso(g.fechaInicio)<=$( 'to').value)&&!state.catalog.some(e=>uniq([e.grupoDocId,...arr(e.grupoDocIds)].map(str)).includes(g.id)));
  if(noSurvey.length&&!['coordinator','hotel','activity','provider'].some(id=>choices(id).length))$('tracking').insertAdjacentHTML('beforeend','<div class="panel"><h2>Grupos sin encuesta vigente ('+noSurvey.length+')</h2><p class="muted">No se suman a los totales de participación porque no tienen nómina de encuesta habilitada.</p>'+table(['Grupo','Coordinador','Vendedor','Año','Destino'],noSurvey.map(g=>[title(g),coordinatorLabel({id:g.id,groups:[g.id]}),vendorLabel({id:g.id,groups:[g.id]}),g.anoViaje,destination(g)]))+'</div>');
  bindExport('tracking',snapshot('SEGUIMIENTO DE PARTICIPACIÓN',headers,rows,null,'tracking'));
  $('syncAll').onclick=()=>sync(ds.map(d=>d.id));
}
async function sync(ids){if(state.loading||!ids.length||!confirm('¿Sincronizar '+ids.length+' nóminas? Se conservan respuestas y enlaces.'))return;busy(true);let done=0;const errs=[];try{for(const id of ids){try{await api(URLS.actualizar,{encuestaId:id,modo:'sincronizar_nomina'});const old=state.data.find(d=>d.id===id);const g=await api(URLS.gestion,{encuestaId:id,resultadosIdentidades:true});if(old)state.data[state.data.indexOf(old)]=normalizeSurvey({...old.e,...g.encuesta,id},g);}catch(e){errs.push(id+': '+e.message);state.failed.push({id,name:state.data.find(d=>d.id===id)?.groupLabel||id,error:e.message});state.data=state.data.filter(d=>d.id!==id);}status('Sincronizando '+(++done)+' / '+ids.length);}refreshFilters();render();status('Sincronización terminada. '+(errs.length?errs.join(' | '):ids.length+' nóminas actualizadas.'),!!errs.length);}finally{busy(false);}}
function showError(e){status(e.message||String(e),true);}
function prepareResultsDialog(){
  const root=$('resultadosEncuestasRoot');
  const dialog=root.querySelector('dialog#modal,dialog#'+RESULT_DIALOG_IDS.modal);
  if(!dialog)throw Error('No existe la ventana de configuración de encuestas.');
  // Evitar que las reglas globales del sistema o sus manejadores para #modal se apliquen aquí.
  for(const [oldId,newId] of Object.entries(RESULT_DIALOG_IDS)){
    const node=root.querySelector('#'+CSS.escape(oldId));
    if(node)node.id=newId;
  }
  if(!root.querySelector('#rtResultadosEncuestasDialogStyle')){
    const style=document.createElement('style');style.id='rtResultadosEncuestasDialogStyle';
    style.textContent=`
      #resultadosEncuestasRoot dialog#rtResultadosEncuestasDialog:not([open]){display:none!important}
      #resultadosEncuestasRoot dialog#rtResultadosEncuestasDialog[open]{
        display:block!important;visibility:visible!important;opacity:1!important;
        position:fixed!important;inset:0!important;margin:auto!important;
        width:min(1050px,95vw)!important;max-width:95vw!important;max-height:90vh!important;
        height:fit-content!important;overflow:auto!important;box-sizing:border-box!important;
        background:#fff!important;color:#182d45;border:1px solid #d7e3ef;border-radius:12px;
        padding:1rem;z-index:2147483000;pointer-events:auto!important;transform:none!important;
      }
      #resultadosEncuestasRoot dialog#rtResultadosEncuestasDialog::backdrop{background:#182d4580}
      @media print{#resultadosEncuestasRoot dialog#rtResultadosEncuestasDialog[open]{display:none!important}}
    `;
    root.append(style);
  }
  const close=$('modalClose');if(close)close.type='button';
  return dialog;
}
function modal(html){
  const dialog=prepareResultsDialog(),body=$('modalBody');
  if(!body)throw Error('Falta el contenido de la ventana de configuración.');
  body.innerHTML=html;enhanceTables(body);
  dialog.hidden=false;
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
}
function bindTrackingActions(){
  const tracking=$('tracking');
  // Delegación en un contenedor estable: funciona después de filtrar, ordenar y renderizar.
  tracking.addEventListener('click',ev=>{
    const button=ev.target.closest?.('button[data-rt-survey-open],button[data-rt-survey-sync]');
    if(!button||!tracking.contains(button))return;
    ev.preventDefault();ev.stopPropagation();
    const id=button.dataset.rtSurveyOpen||button.dataset.rtSurveySync;
    try{
      if(!state.data.some(d=>str(d.id)===str(id)))throw Error('No se encontró esta encuesta. Actualiza los datos y vuelve a intentarlo.');
      if(button.hasAttribute('data-rt-survey-open'))openGroup(id);
      else sync([id]).catch(showError);
    }catch(error){console.error('[RESULTADOS ENCUESTAS] Configuración de grupo:',error);showError(error);alert(error.message||String(error));}
  },true);
}
function openGroup(id){
  const d=state.data.find(x=>str(x.id)===str(id));if(!d)throw Error('No se encontró la encuesta seleccionada. Actualiza los datos.');const a=adjustment(d),s=participantStats(d,'general');
  const activities=d.rows.filter(r=>r.category==='actividad');
  modal('<h2>'+esc(d.groupLabel)+'</h2><p>'+esc(d.dest)+' · '+esc(d.year)+(d.shared?' · Encuesta compartida':'')+'</p><p><strong>COORDINADOR:</strong> '+esc(coordinatorLabel(d))+' · <strong>VENDEDOR:</strong> '+esc(vendorLabel(d))+'</p><div class="kpis">'+kpi('Habilitados',s?.total??'—')+kpi('Respondieron',s?.responded??'—')+kpi('Pendientes',s?.pending??'—')+kpi('Penalización viaje',state.adjustReady?pct(penalty(d,'viaje')):'—')+'</div><div class="toolbar"><button id="modalSync">Actualizar nómina (conservar respuestas)</button><button id="override" '+(!state.adjustReady?'disabled':'')+'>Excepción de ponderación</button><button id="history" '+(!state.adjustReady?'disabled':'')+'>Historial</button></div><h3>Participantes</h3><p class="muted">Solo seguimiento; no se vincula con notas ni comentarios.</p><div class="toolbar"><input id="participantSearch" placeholder="Buscar nombre"><select id="participantStatus"><option value="">Todos</option><option value="yes">Respondieron</option><option value="no">Pendientes</option></select></div><div id="participantsTable"></div><h3>Correcciones de actividades</h3><p class="muted">Se conservan los resultados originales. La transferencia se aplica a la encuesta completa, incluidas encuestas compartidas.</p><div class="table-wrap"><table><thead><tr><th>Actividad original</th><th>Evaluaciones</th><th>Nota</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>'+activities.map(r=>{const x=counts(r.raw,'general'),c=a.corrections?.[r.q];return '<tr><td>'+esc(r.name)+'</td><td>'+esc(x?.total??'—')+'</td><td>'+fmt(x?.total?x.sum/x.total:NaN)+'</td><td>'+esc(c?.action==='annul'?'Anulada':c?.action==='transfer'?'Transferida a '+c.target.nombre:'Vigente')+'</td><td><button data-annul="'+esc(r.q)+'" '+(!state.adjustReady?'disabled':'')+'>ANULAR ACTIVIDAD</button> <button data-transfer="'+esc(r.q)+'" '+(!state.adjustReady?'disabled':'')+'>TRANSFERIR EVALUACIÓN</button> '+(c?'<button data-restore="'+esc(r.q)+'">Restaurar</button>':'')+'</td></tr>';}).join('')+'</tbody></table></div>');
  if(d.dest===MIX){
    const rows=correctionRows(d,'corrected').filter(r=>['actividad','hotel'].includes(r.category));
    $('modalBody').insertAdjacentHTML('beforeend','<h3>DESTINO DE CADA SERVICIO</h3><div class="table-wrap"><table><thead><tr><th>SERVICIO</th><th>TIPO</th><th>DESTINO REAL</th><th>ACCIONES</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(upper(r.name))+'</td><td>'+esc(upper(r.category))+'</td><td>'+esc(r.destination)+'</td><td><button data-location="'+esc(r.q)+'" '+(!state.adjustReady?'disabled':'')+'>CAMBIAR DESTINO</button></td></tr>').join('')+'</tbody></table></div>');
    $('modalBody').querySelectorAll('[data-location]').forEach(b=>b.onclick=()=>locationDialog(d,b.dataset.location));
  }
  function pp(){const q=norm($('participantSearch').value),s=$('participantStatus').value;const p=d.participants.filter(x=>norm(x.name).includes(q)&&(!s||x.responded===(s==='yes')));$('participantsTable').innerHTML=table(['Nombre','Tipo','Estado','Grupo (si identificado)'],p.map(x=>[x.name,x.type,x.responded?'Respondió':'Pendiente',state.groups.find(g=>g.id===x.groupId)?title(state.groups.find(g=>g.id===x.groupId)):d.shared?'No desglosado':'']));enhanceTables($('participantsTable'));}
  pp();enhanceTables($('modalBody'));$('participantSearch').oninput=pp;$('participantStatus').onchange=pp;$('modalSync').onclick=()=>{$('modal').close();sync([id]);};
  $('override').onclick=()=>{const v=prompt('Reducción excepcional (%) de 0 a 100. Deja vacío para usar regla general.',a.override??'');if(v===null)return;const num=v.trim()===''?null:Number(v);if(num!==null&&(!Number.isFinite(num)||num<0||num>100))return alert('Porcentaje inválido');mutate(d,{action:'override',override:num});};
  $('history').onclick=async()=>{try{const r=await adjustApi({action:'history',encuestaId:id});modal('<h2>Historial · '+esc(d.groupLabel)+'</h2>'+table(['Fecha','Usuario','Acción','Motivo'],r.history.map(x=>[x.at,x.actor,x.action,x.motive]))+'<button id="backGroup">Volver</button>');$('backGroup').onclick=()=>openGroup(id);}catch(e){showError(e);}};
  $('modalBody').querySelectorAll('[data-annul]').forEach(b=>b.onclick=()=>mutate(d,{action:'annul',question:b.dataset.annul}));
  $('modalBody').querySelectorAll('[data-restore]').forEach(b=>b.onclick=()=>mutate(d,{action:'restore',question:b.dataset.restore}));
  $('modalBody').querySelectorAll('[data-transfer]').forEach(b=>b.onclick=()=>transferDialog(d,b.dataset.transfer));
}
function locationList(items){
  modal('<h2>SERVICIOS SIN DESTINO IDENTIFICADO</h2><div class="table-wrap"><table><thead><tr><th>GRUPO</th><th>SERVICIO</th><th>TIPO</th><th>ACCIÓN</th></tr></thead><tbody>'+items.map(({d,r},i)=>'<tr><td>'+esc(upper(d.groupLabel))+'</td><td>'+esc(upper(r.name))+'</td><td>'+esc(upper(r.category))+'</td><td><button data-geo-index="'+i+'">CAMBIAR DESTINO</button></td></tr>').join('')+'</tbody></table></div>');
  $('modalBody').querySelectorAll('[data-geo-index]').forEach(b=>b.onclick=()=>{const x=items[+b.dataset.geoIndex];locationDialog(x.d,x.r.q);});
}
function locationDialog(d,q){const r=correctionRows(d,'corrected').find(x=>x.q===q);if(!r)return;
  modal('<h2>CAMBIAR DESTINO DEL SERVICIO</h2><p>'+esc(upper(d.groupLabel))+' · '+esc(upper(r.name))+'</p><label for="actualGeo">DESTINO</label><select id="actualGeo"><option value="">DETECTAR DESTINO AUTOMÁTICAMENTE</option><option value="SUR DE CHILE">SUR DE CHILE</option><option value="BARILOCHE">BARILOCHE</option></select><div class="toolbar"><button id="saveGeo" class="primary">GUARDAR</button><button id="backGroup">VOLVER</button></div>');
  $('actualGeo').value=adjustment(d).locations?.[q]?.destination||'';
  $('saveGeo').onclick=()=>mutate(d,{action:'location',question:q,destination:$('actualGeo').value||null});
  $('backGroup').onclick=()=>openGroup(d.id);
}
function transferDialog(d,q){const original=d.rows.find(r=>r.q===q), catalog=new Map();
  for(const e of state.surveys.filter(e=>destParts(getDest(e)).some(v=>destParts(d.dest).includes(v))&&norm(e.estado)!=='anulada'))for(const a of arr(e.actividades)){if(!a.id||!serviceName(a)||actKey(a)===original.serviceId)continue;const k=actKey(a)+'|'+providerName(a.proveedor);if(!catalog.has(k))catalog.set(k,{e,a});}
  const items=[...catalog.values()].sort((a,b)=>serviceName(a.a).localeCompare(serviceName(b.a),'es'));
  modal('<h2>Transferir evaluación</h2><p>Origen: '+esc(original.name)+' · '+esc(d.groupLabel)+'</p><label>Actividad receptora del mismo destino</label><select id="targetActivity">'+items.map((x,i)=>'<option value="'+i+'">'+esc(upper(serviceName(x.a)+(providerName(x.a.proveedor)?' · '+providerName(x.a.proveedor):'')))+'</option>').join('')+'</select><p class="muted">No se combina con una evaluación receptora ya existente en este grupo.</p><div class="toolbar"><button id="doTransfer" class="primary" '+(!items.length?'disabled':'')+'>Confirmar transferencia</button><button id="backGroup">Volver</button></div>');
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
function commentRows(ds){const q=$('search').value.trim(),type=$('commentType').value,mode=$('searchMode').value;return allComments(ds).filter(c=>(!type||c.type===type)&&(!q||(mode==='exact'?c.text.toLocaleLowerCase('es').includes(q.toLocaleLowerCase('es')):broad(q,c.text+' '+c.d.groupLabel+' '+c.d.dest+' ' +coordinatorLabel(c.d)+' '+vendorLabel(c.d)))));}
const commentHeaders=['Grupo / encuesta','Coordinadores','Vendedores','Año','Destino','Tipo','Segmento','Comentario'];
const commentMatrix=cs=>cs.map(c=>[c.d.groupLabel,coordinatorLabel(c.d),vendorLabel(c.d),c.d.year,c.d.dest,commentNames[c.type],c.segment==='estudiantes'?'Estudiantes':c.segment==='noEstudiantes'?'Adultos y profesores':'No desglosado',c.text]);
function renderComments(ds){const cs=commentRows(ds);$('commentResults').innerHTML='<p>'+cs.length+' coincidencias. Los filtros de servicios identifican el contexto del viaje, no el tema de cada comentario. Búsqueda amplia: similitud ortográfica y diccionario temático local.</p>'+cs.slice(0,state.commentLimit).map(c=>'<article class="comment"><span class="pill">'+esc(commentNames[c.type])+'</span> <small>'+esc(c.segment)+'</small><p>'+esc(c.text)+'</p><small>'+esc(c.d.groupLabel)+' · '+esc(c.d.year)+' · '+esc(c.d.dest)+' · '+esc(coordinatorLabel(c.d))+' · '+esc(vendorLabel(c.d))+'</small></article>').join('');$('moreComments').hidden=cs.length<=state.commentLimit;}
function rawChartLabel(r,dim){if(dim==='category')return names[r.category];if(dim==='group')return r.d.groupLabel+' · '+coordinatorLabel(r.d)+' · '+vendorLabel(r.d);if(dim==='vendor')return vendorLabel(r.d);if(dim==='destination')return r.d.dest;if(dim==='serviceDestination')return r.destination;if(dim==='year')return r.d.year;if(dim==='provider')return (r.provider||'SIN PROVEEDOR IDENTIFICADO')+' · '+r.destination;if(dim==='hotel')return r.name+' · '+r.destination+' · '+(r.subtype==='alimentacion'?'ALIMENTACIÓN':'EXPERIENCIA');return dim==='activity'?r.name+' · '+r.destination:r.name;}
const chartLabel=(r,dim)=>upper(rawChartLabel(r,dim));
function chartFacts(ds,segment,mode,dim){return facts(ds,segment,mode).filter(r=>dim==='category'||(dim==='serviceDestination'?['actividad','hotel'].includes(r.category):(['year','group','destination','vendor'].includes(dim)?r.category==='viaje':r.category===DIM[dim]))).filter(r=>dim!=='hotel'||!$('chartHotel').value||r.subtype===$('chartHotel').value);}
function renderCompare(ds){
  if(!state.adjustReady&&$('chartSegment').value==='both')$('chartSegment').value='selected';
  const dim=$('chartDim').value, metric=$('chartMetric').value, kind=$('chartType').value, extra=$('chartSegment').value,mode=$('view').value,seg=$('segment').value, base=chartFacts(ds,seg,mode,dim);
  const values=uniq(base.map(r=>chartLabel(r,dim)));setOptions('chartItems',values);const selected=choices('chartItems');let labels=values.filter(x=>!selected.length||selected.includes(x)).sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
  const series=[];const palette=['#5267a0','#d6a600','#21816a','#a03b54','#6b5fa7','#3d8ab2','#a66b3c'];
  const add=(name,rs,m)=>{const x=labels.map(l=>aggregate(rs.filter(r=>chartLabel(r,dim)===l)));series.push({name,values:x.map(a=>metric==='distribution'?a.dist[m]:metric==='rank'?(Number.isFinite(a.score)?a.score*20:null):Number.isFinite(a[metric])?a[metric]:null)});};
  let effective=kind==='pie'&&(metric!=='count'||extra!=='selected')?'bar':kind;
  if(metric==='distribution'){[0,1,2,3,4].forEach(i=>add((i+1)+' estrella(s)',base,i));effective='stack';}
  else if(kind==='pie'&&metric==='count'&&extra==='selected'){add('EVALUACIONES',base);}
  else if(extra==='passenger'){add('Estudiantes',chartFacts(ds,'estudiantes',mode,dim));add('Adultos y profesores',chartFacts(ds,'noEstudiantes',mode,dim));}
  else if(extra==='year'){for(const year of uniq(ds.map(d=>d.year)).sort())add(year,base.filter(r=>r.d.year===year));}
  else if(extra==='both'){add('Depurado sin penalizar',chartFacts(ds,seg,'corrected',dim));add('Ponderado',chartFacts(ds,seg,'weighted',dim));}
  else add($('chartMetric').selectedOptions[0].text,base);
  $('chartNote').textContent=(labels.length>30?'Vista gráfica limitada a los primeros 30 elementos; Excel incluye todos. ':'')+(extra==='both'&&!['score','rank'].includes(metric)?'La ponderación no altera cantidades ni distribución. ':'')+(effective!==kind?'Tipo de gráfico ajustado a la métrica. ':'')+(!state.adjustReady?'Ajustes no disponibles. ':'');
  state.chart?.destroy();state.chart=null;
  if(window.Chart){const limit=labels.slice(0,30);state.chart=new Chart($('customChart'),{type:effective==='horizontal'||effective==='stack'?'bar':effective,data:{labels:limit,datasets:series.map((s,i)=>({label:upper(s.name),data:s.values.slice(0,30),borderColor:metric==='distribution'?['#dc2626','#ea580c','#eab308','#84cc16','#15803d'][i]:palette[i%palette.length],backgroundColor:metric==='distribution'?['#dc2626','#ea580c','#eab308','#84cc16','#15803d'][i]:effective==='pie'?limit.map((_,j)=>palette[j%palette.length]):palette[i%palette.length],tension:.2}))},options:{responsive:true,maintainAspectRatio:false,animation:false,indexAxis:effective==='horizontal'?'y':'x',...(effective==='pie'?{}:{scales:{x:{stacked:effective==='stack',...(effective==='horizontal'?{min:0,max:metric==='score'?5:['rank','negative','satisfaction','neutral'].includes(metric)?100:undefined}:{})},y:{stacked:effective==='stack',...(effective!=='horizontal'?{min:0,max:metric==='score'?5:['rank','negative','satisfaction','neutral'].includes(metric)?100:undefined}:{})}}})}});}
  const headers=['ELEMENTO',...series.map(x=>upper(x.name))],rows=labels.map((l,i)=>[l,...series.map(x=>x.values[i]===null?'':+x.values[i].toFixed(3))]);$('chartTable').innerHTML=table(headers,rows,'chartTable');
  state.chartData=snapshot('Comparación · '+$('chartDim').selectedOptions[0].text+' · '+$('chartMetric').selectedOptions[0].text,headers,rows,state.chart?.toBase64Image()||null,'chartTable');state.chartData.filters+=' | Comparación: '+$('chartSegment').selectedOptions[0].text+' | Elementos: '+(selected.join(', ')||'Todos')+' | Hotel: '+$('chartHotel').selectedOptions[0].text+' | TIPO: '+effective;state.chartData.filters=upper(state.chartData.filters);if(state.sorts.chartTable&&state.chart){const order=ordered(state.chartData.rows,'chartTable').slice(0,30);state.chart.data.labels=order.map(r=>r[0]);state.chart.data.datasets.forEach((d,i)=>d.data=order.map(r=>r[i+1]===''?null:r[i+1]));state.chart.update('none');state.chartData.chart=state.chart.toBase64Image();}
}
function renderReports(){$('reportList').innerHTML=state.reports.map((r,i)=>'<div class="report-item"><h3>'+esc(r.title)+'</h3><small>'+esc(r.filters)+'</small><p>'+r.rows.length+' filas'+(r.chart?' · gráfico':'')+'</p><div class="toolbar"><button data-move="'+i+'" data-dir="-1" '+(i===0?'disabled':'')+'>Subir</button><button data-move="'+i+'" data-dir="1" '+(i===state.reports.length-1?'disabled':'')+'>Bajar</button><button data-remove="'+i+'">Quitar</button></div></div>').join('')||'<p class="muted">Todavía no agregas secciones.</p>';
  $('reportList').querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{state.reports.splice(+b.dataset.remove,1);renderReports();});$('reportList').querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>{const i=+b.dataset.move,j=i+ +b.dataset.dir;if(j>=0&&j<state.reports.length)[state.reports[i],state.reports[j]]=[state.reports[j],state.reports[i]];renderReports();});}
const fileName=s=>norm(s).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70)||'resultados-encuestas';
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),2000);}
async function exportExcel(sections,title){
  if(!sections.length)throw Error('Agrega información al informe.');if(!window.ExcelJS)throw Error('ExcelJS no está disponible.');
  const wb=new ExcelJS.Workbook();wb.creator='RAI TRAI';
  for(const [i,raw] of sections.entries()){
    const s=freezeSnapshot(raw),ws=wb.addWorksheet((i+1)+' '+upper(s.title).replace(/[\\/?*\[\]:]/g,' ').slice(0,25));
    ws.addRow(s.headers.map(upper));ws.getRow(1).font={bold:true};
    s.rows.forEach(r=>ws.addRow(r.map(v=>typeof v==='number'?v:upper(v))));
    ws.columns.forEach((c,j)=>{c.width=j===0?30:s.headers[j]==='COMENTARIO'?95:/^(GRUPO|ELEMENTO|COORDINADOR|VENDEDOR)/.test(s.headers[j])?36:Math.max(13,Math.min(42,s.headers[j]?.length+4||15));
      if(starHeader(s.headers[j])||String(s.headers[j]).includes('PROMEDIO')||scoreHeader(s.headers[j]))c.numFmt='0.00';
    });
    ws.views=[{state:'frozen',ySplit:1}];if(s.headers.length)ws.autoFilter={from:{row:1,column:1},to:{row:1,column:s.headers.length}};
  }
  download(new Blob([await wb.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),fileName(title)+'.xlsx');
}
const pdfColors={ink:[24,45,69],blue:[18,100,142],cyan:[10,159,215],light:[237,244,251],border:[215,227,239],gold:[212,160,23],green:[22,128,67],red:[152,40,43],muted:[82,101,121]};
function pdfStar(pdf,x,y,r,value){
  const pts=Array.from({length:10},(_,i)=>{const angle=-Math.PI/2+i*Math.PI/5,rr=i%2?r*.45:r;return [x+Math.cos(angle)*rr,y+Math.sin(angle)*rr];});
  const draw=(points,color)=>{if(points.length<3)return;pdf.setFillColor(...color);pdf.lines(points.slice(1).map((p,i)=>[p[0]-points[i][0],p[1]-points[i][1]]),points[0][0],points[0][1],[1,1],'F',true);};
  draw(pts,[213,221,229]);
  if(value>0){const clip=x-r+2*r*Math.min(1,value),out=[];for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length],insideA=a[0]<=clip,insideB=b[0]<=clip;if(insideA)out.push(a);if(insideA!==insideB){const t=(clip-a[0])/(b[0]-a[0]);out.push([clip,a[1]+t*(b[1]-a[1])]);}}draw(out,pdfColors.gold);}
}
async function exportPdf(sections,title){
  if(!sections.length)throw Error('Agrega información al informe.');if(!window.jspdf?.jsPDF)throw Error('jsPDF no está disponible.');
  const pdf=new window.jspdf.jsPDF({orientation:'landscape',unit:'mm',format:sections.some(s=>s.headers.length>16)?'a3':'a4'});if(typeof pdf.autoTable!=='function')throw Error('Complemento de tablas PDF no disponible.');
  let logo=null;try{const image=new Image();image.src='./Logo%20Raitrai.png';await image.decode();logo=image;}catch{}
  const width=pdf.internal.pageSize.getWidth(),height=pdf.internal.pageSize.getHeight();
  function header(){pdf.setFillColor(...pdfColors.blue);pdf.rect(0,0,width,17,'F');pdf.setTextColor(255);pdf.setFontSize(12);pdf.setFont('helvetica','bold');pdf.text('RAI TRAI  |  RESULTADOS DE ENCUESTAS',12,10.5);if(logo){try{const w=Math.min(25,10*logo.naturalWidth/logo.naturalHeight);pdf.addImage(logo,'PNG',width-w-10,3,w,10);}catch{}}pdf.setFillColor(...pdfColors.cyan);pdf.rect(0,17,width,1.5,'F');}
  function cards(list,y){if(!list?.length)return y;const cols=5,gap=3,w=(width-24-(cols-1)*gap)/cols;for(const [i,c] of list.entries()){const x=12+(i%cols)*(w+gap),yy=y+Math.floor(i/cols)*23;pdf.setFillColor(...pdfColors.light);pdf.roundedRect(x,yy,w,20,2,2,'F');pdf.setTextColor(...pdfColors.muted);pdf.setFontSize(7);pdf.setFont('helvetica','normal');pdf.text(pdf.splitTextToSize(upper(c[0]),w-4),x+2,yy+5);pdf.setFont('helvetica','bold');pdf.setTextColor(...pdfColors.ink);pdf.setFontSize(13);pdf.text(str(c[1]),x+2,yy+16);}return y+Math.ceil(list.length/cols)*23+2;}
  function rankingChart(s,y){
    const scoreIdx=s.headers.map(scoreHeader).lastIndexOf(true),nameIdx=s.headers.findIndex(h=>/ELEMENTO|HOTEL|^GRUPO$|^VENDEDOR$/.test(h));
    if(scoreIdx<0||nameIdx<0)return y;const data=s.rows.filter(r=>typeof r[scoreIdx]==='number').slice(0,8);if(!data.length)return y;
    const chartH=13+data.length*5.5;if(y+chartH>height-27){pdf.addPage();header();y=23;}
    pdf.setFillColor(...pdfColors.light);pdf.roundedRect(12,y,width-24,chartH,2,2,'F');pdf.setFont('helvetica','bold');pdf.setTextColor(...pdfColors.ink);pdf.setFontSize(8);pdf.text(upper(s.headers[scoreIdx]),15,y+5);
    const barX=108,barW=width-barX-24;
    data.forEach((r,i)=>{const yy=y+9+i*5.5,v=Math.max(0,Math.min(100,r[scoreIdx]));pdf.setFont('helvetica','normal');pdf.setTextColor(...pdfColors.ink);pdf.setFontSize(7);let label=str(r[nameIdx]);while(pdf.getTextWidth(label)>barX-17&&label.length>4)label=label.slice(0,-2);if(label!==r[nameIdx])label+='…';pdf.text(label,15,yy+2.8);pdf.setFillColor(220,230,238);pdf.rect(barX,yy,barW,3,'F');pdf.setFillColor(...(v>=90?pdfColors.green:pdfColors.blue));pdf.rect(barX,yy,barW*v/100,3,'F');pdf.text(fmt(v,1),barX+barW+2,yy+2.6);});return y+chartH+4;
  }
  for(const [i,raw] of sections.entries()){
    const s=freezeSnapshot(raw);if(i)pdf.addPage();header();pdf.setTextColor(...pdfColors.ink);pdf.setFontSize(15);pdf.setFont('helvetica','bold');const heading=pdf.splitTextToSize(upper(title===s.title?s.title:title+' · '+s.title),width-24);pdf.text(heading,12,26);let y=28+heading.length*6;
    pdf.setFont('helvetica','normal');pdf.setFontSize(8);const lines=pdf.splitTextToSize(upper(s.filters),width-24);
    // Los filtros son metadatos compactos, no comentarios explicativos.
    for(const line of lines){if(y>height-18){pdf.addPage();header();y=24;}pdf.text(line,12,y);y+=3.8;}y+=3;
    if(s.kpis?.length){if(y+Math.ceil(s.kpis.length/5)*23>height-20){pdf.addPage();header();y=23;}y=cards(s.kpis,y);}
    if(s.chart){if(y+80>height-18){pdf.addPage();header();y=23;}try{const prop=pdf.getImageProperties(s.chart);const ch=Math.min(80,(width-24)*prop.height/prop.width);const cw=ch*prop.width/prop.height;pdf.addImage(s.chart,'PNG',12,y,cw,ch);y+=ch+5;}catch{}}
    else y=rankingChart(s,y);
    if(y>height-28){pdf.addPage();header();y=23;}
    const stars=s.headers.map((h,i)=>starHeader(h)?i:-1).filter(i=>i>=0),columnStyles={};
    for(const j of stars)columnStyles[j]={cellWidth:19,minCellHeight:8};
    pdf.autoTable({startY:y,head:[s.headers.map(upper)],body:s.rows.map(r=>r.map(v=>typeof v==='number'?v:upper(str(v)))),margin:{top:23,right:10,bottom:14,left:10},styles:{font:'helvetica',fontSize:s.headers.length>9?7:8,overflow:'linebreak',cellPadding:s.headers.length>13?1.1:2,textColor:pdfColors.ink,lineColor:pdfColors.border,lineWidth:.1},headStyles:{fillColor:pdfColors.light,textColor:pdfColors.ink,fontStyle:'bold'},alternateRowStyles:{fillColor:[248,251,254]},columnStyles,
      didParseCell:data=>{if(data.section!=='body')return;const h=s.headers[data.column.index],v=data.cell.raw;if(typeof v!=='number')return;
        if(starHeader(h)){data.cell.text=[''];}
        else if(scoreHeader(h)){data.cell.text=[fmt(v,1)];data.cell.styles.fontStyle='bold';data.cell.styles.textColor=v>=90?pdfColors.green:v>=80?pdfColors.blue:v>=60?[145,100,0]:pdfColors.red;}
        else if(h.includes('%'))data.cell.text=[pct(v)];
        else if(h.includes('PROMEDIO'))data.cell.text=[fmt(v)];
        else if(/^[1-5]$/.test(h))data.cell.styles.textColor=({1:pdfColors.red,2:[194,75,0],3:[145,100,0],4:[75,130,20],5:pdfColors.green})[h];
      },
      didDrawCell:data=>{if(data.section!=='body'||!stars.includes(data.column.index)||typeof data.cell.raw!=='number')return;const v=data.cell.raw,c=data.cell,rr=1.55,yy=c.y+c.height/2;
        for(let j=0;j<5;j++)pdfStar(pdf,c.x+2.2+j*3.2,yy,rr,Math.max(0,Math.min(1,v-j)));
        // Las estrellas son visuales; el promedio se muestra en su columna.
      },
      didDrawPage:()=>header()
    });
  }
  for(let i=1;i<=pdf.getNumberOfPages();i++){pdf.setPage(i);pdf.setTextColor(...pdfColors.muted);pdf.setFontSize(8);pdf.setFont('helvetica','normal');pdf.text(new Date().toLocaleDateString('es-CL')+' · '+i+' / '+pdf.getNumberOfPages(),width-12,height-6,{align:'right'});}
  pdf.save(fileName(title)+'.pdf');
}
function renderIdentities(){
  const a=state.identities.aliases||[],rows=a.map((x,i)=>[x.category,x.alias,x.target,i]);let editing=-1;
  const totals=state.data.reduce((n,d)=>n+(d.identityResults?.duplicates||0),0);
  const catLabels={coordinador:'COORDINADOR',hotel:'HOTEL',actividad:'ACTIVIDAD',proveedor:'PROVEEDOR',vendedor:'VENDEDOR'};
  const el=$('identities');
  el.innerHTML='<div class="panel"><h2>UNIFICACIONES DE IDENTIDAD</h2><p class="muted">EVALUACIONES DOBLES DE COORDINADORES CONSOLIDADAS EN LAS ENCUESTAS CARGADAS: '+totals+'. LAS RESPUESTAS ORIGINALES SE CONSERVAN. EL PROMEDIO INDIVIDUAL ES EXACTO; LA DISTRIBUCIÓN Y LOS PORCENTAJES USAN LA ESTRELLA ENTERA MÁS CERCANA. LOS GRUPOS COMPARTIDOS CUENTAN SUS FICHAS ÚNICAS ASOCIADAS, SIN ATRIBUIR RESPUESTAS ANÓNIMAS A UNA FICHA.</p><div class="filters"><div><label for="identityCategory">TIPO</label><select id="identityCategory">'+Object.entries(catLabels).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></div><div><label for="identityAlias">NOMBRE ALTERNATIVO</label><input id="identityAlias" list="identityNames" maxlength="200"></div><div><label for="identityTarget">NOMBRE OFICIAL</label><input id="identityTarget" list="identityNames" maxlength="200"></div></div><datalist id="identityNames"></datalist><div class="toolbar"><button id="saveIdentity" class="primary">GUARDAR / EDITAR EQUIVALENCIA</button> <button id="identityHistory">HISTORIAL</button></div><div class="table-wrap"><table><thead><tr><th>TIPO</th><th>NOMBRE ALTERNATIVO</th><th>NOMBRE OFICIAL</th><th>ACCIONES</th></tr></thead><tbody>'+rows.map(([cat,alias,target,i])=>'<tr><td>'+esc(catLabels[cat])+'</td><td>'+esc(upper(alias))+'</td><td>'+esc(upper(target))+'</td><td><button data-edit-identity="'+i+'">EDITAR</button> <button data-remove-identity="'+i+'">QUITAR</button></td></tr>').join('')+'</tbody></table></div></div>';
  const updateNames=()=>{const cat=$('identityCategory').value;
    const names=state.data.flatMap(d=>cat==='coordinador'?(d.identityResults?.coordinadores||[]).flatMap(x=>[x.nombre,...x.sourceNames]):cat==='vendedor'?d.groups.flatMap(id=>state.people[id]?.vendedores||[]):cat==='proveedor'?d.rows.map(r=>r.provider):d.rows.filter(r=>r.category===cat).map(r=>r.name));
    $('identityNames').innerHTML=uniq([...names,...a.filter(x=>x.category===cat).flatMap(x=>[x.alias,x.target])].map(upper)).sort().map(x=>'<option value="'+esc(x)+'"></option>').join('');
  };
  $('identityCategory').onchange=updateNames;updateNames();
  const save=async aliases=>{const reason=prompt('MOTIVO DE LA UNIFICACIÓN / REVERSIÓN:');if(!reason)return;try{
    const result=await adjustApi({action:'saveIdentities',aliases,revision:state.identities.revision,reason});
    state.identities=result.data;state.reports=[];state.chartData=null;await load();
  }catch(e){showError(e);alert(e.message);}};
  $('saveIdentity').onclick=()=>{const category=$('identityCategory').value,alias=$('identityAlias').value.trim(),target=$('identityTarget').value.trim();if(!alias||!target)return alert('INDICA AMBOS NOMBRES.');
    save([...a.filter((x,i)=>i!==editing&&(x.category!==category||identityKey(x.alias)!==identityKey(alias))),{category,alias,target}]);};
  el.querySelectorAll('[data-edit-identity]').forEach(b=>b.onclick=()=>{editing=+b.dataset.editIdentity;const x=a[editing];$('identityCategory').value=x.category;updateNames();$('identityAlias').value=x.alias;$('identityTarget').value=x.target;});
  $('identityHistory').onclick=async()=>{try{
    const h=(await adjustApi({action:'identityHistory'})).history;
    modal('<h2>HISTORIAL DE UNIFICACIONES</h2><p>RESTAURAR REVERSARÁ TODAS LAS EQUIVALENCIAS AL ESTADO ANTERIOR A ESA REVISIÓN.</p><div class="table-wrap"><table><thead><tr><th>REVISIÓN</th><th>FECHA</th><th>USUARIO</th><th>MOTIVO</th><th>ACCIÓN</th></tr></thead><tbody>'+h.map((x,i)=>'<tr><td>'+esc(x.revision)+'</td><td>'+esc(x.at)+'</td><td>'+esc(x.email)+'</td><td>'+esc(x.motive)+'</td><td><button data-restore-identities="'+i+'">RESTAURAR ANTERIOR</button></td></tr>').join('')+'</tbody></table></div>');
    $('modalBody').querySelectorAll('[data-restore-identities]').forEach(b=>b.onclick=()=>{if(confirm('¿RESTAURAR EL ESTADO ANTERIOR A ESTA REVISIÓN?')){$('modal').close();save(h[+b.dataset.restoreIdentities].aliases);}});
  }catch(e){showError(e);}};
  el.querySelectorAll('[data-remove-identity]').forEach(b=>b.onclick=()=>{if(confirm('¿QUITAR ESTA EQUIVALENCIA Y RECALCULAR LOS RESULTADOS?'))save(a.filter((_,i)=>i!==+b.dataset.removeIdentity));});
}
const tabs=[['overview','Resumen'],['destination','Destinos'],['coordinator','Coordinadores'],['vendor','Vendedores'],['activity','Actividades'],['provider','Proveedores'],['hotel','Hoteles'],['transport','Transportes'],['group','Grupos'],['medical','Asistencia médica'],['tracking','Seguimiento y ajustes'],['identities','Unificaciones'],['comments','Comentarios'],['compare','Comparar / gráficos'],['reports','Informes']];
function render(){const ds=filtered();$('filterCount').textContent=ds.length+' de '+state.data.length+' encuestas cargadas'+(state.failed.length?' · CARGA PARCIAL: '+state.failed.length+' no disponibles':'');$('view').querySelectorAll('option').forEach(o=>o.disabled=!state.adjustReady&&o.value!=='original');$('policy').disabled=!state.adjustReady;
  $('resultadosEncuestasRoot').querySelectorAll('.tab').forEach(x=>x.hidden=true);const basic=['overview','tracking','identities','comments','compare','reports'];const section=basic.includes(state.tab)?state.tab:'detail';$(section).hidden=false;
  $('tabs').querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.tab===state.tab));
  if(section==='overview')renderOverview(ds);else if(section==='detail'){state.detail=state.tab;renderDetail(ds);}else if(section==='tracking')renderTracking(ds);else if(section==='identities')renderIdentities();else if(section==='comments')renderComments(ds);else if(section==='compare')renderCompare(ds);else renderReports();
  enhanceTables($(section));
  $(section).querySelectorAll('table[data-sort-id]').forEach(t=>{const rule=state.sorts[t.dataset.sortId];if(rule)applyDomSort(t,rule.col,rule.dir);});
}
function setup(){
  prepareResultsDialog();bindTrackingActions();initVendorControls();
  $('resultadosEncuestasRoot').querySelectorAll('select option').forEach(o=>o.textContent=upper(o.textContent));
  $('resultadosEncuestasRoot').addEventListener('click',e=>{const button=e.target.closest('.sort-head');if(!button)return;const th=button.closest('th'),t=th?.closest('table');if(!t)return;const col=+th.dataset.col,key=t.dataset.sortId,old=state.sorts[key];const dir=old?.col===col?-old.dir:(col===0&&t.tBodies[0]?.rows[0]?.cells[col]?.dataset.sortNumber!=='1'?1:-1);state.sorts[key]={col,dir};applyDomSort(t,col,dir);if(key==='chartTable'&&state.chart&&state.chartData){const order=ordered(state.chartData.rows,key).slice(0,30),labels=order.map(r=>r[0]);state.chart.data.labels=labels;state.chart.data.datasets.forEach((d,i)=>{d.data=order.map(r=>r[i+1]===''?null:r[i+1]);});state.chart.update('none');state.chartData.chart=state.chart.toBase64Image();}});
  $('tabs').innerHTML=tabs.map(([id,label])=>'<button data-tab="'+id+'">'+esc(upper(label))+'</button>').join('');$('tabs').querySelectorAll('button').forEach(b=>b.onclick=()=>{state.tab=b.dataset.tab;render();});
  $('year').onchange=load;$('reload').onclick=async()=>{if(state.loading)return;const years=choices('year');try{busy(true);await initBase();if(years.length)[...$('year').options].forEach(o=>o.selected=years.includes(o.value));else [...$('year').options].forEach(o=>o.selected=false);}catch(e){showError(e);return;}finally{busy(false);}await load();};
  $('clear').onclick=()=>{for(const id of filterIds.filter(id=>id!=='year'))[...$(id).options].forEach(o=>o.selected=false);$('from').value='';$('to').value='';$('segment').value='general';$('scope').value='context';refreshFilters();render();};
  for(const id of [...filterIds.filter(id=>id!=='year'),'from','to','segment','scope','view'])$(id).onchange=()=>{refreshFilters();render();};
  $('modalClose').onclick=()=>$('modal').close();$('policy').onclick=policyDialog;
  for(const id of ['search','searchMode','commentType'])$(id)[id==='search'?'oninput':'onchange']=()=>{state.commentLimit=100;renderComments(filtered());};
  $('moreComments').onclick=()=>{state.commentLimit+=100;renderComments(filtered());};
  const commentSnap=()=>{const s=snapshot('Comentarios · '+($('search').value||'Todos'),commentHeaders,commentMatrix(commentRows(filtered())));s.filters+=' | Búsqueda: '+$('searchMode').selectedOptions[0].text+' | Tipo: '+$('commentType').selectedOptions[0].text;return s;};
  $('commentExcel').onclick=()=>exportExcel([commentSnap()],'Comentarios').catch(showError);$('commentReport').onclick=()=>addReport(commentSnap());
  for(const id of ['chartDim','chartMetric','chartType','chartSegment','chartHotel','chartItems'])$(id).onchange=()=>{if(id==='chartDim')$('chartItems').replaceChildren();renderCompare(filtered());};
  $('chartExcel').onclick=()=>state.chartData&&exportExcel([freezeSnapshot(state.chartData)],state.chartData.title).catch(showError);$('chartReport').onclick=()=>{if(state.chartData)addReport(state.chartData);};$('chartPdf').onclick=()=>{if(state.chartData)exportPdf([freezeSnapshot(state.chartData)],state.chartData.title).catch(showError);};
  $('reportPdf').onclick=()=>exportPdf(state.reports,$('reportTitle').value).catch(showError);$('reportExcel').onclick=()=>exportExcel(state.reports,$('reportTitle').value).catch(showError);$('reportClear').onclick=()=>{if(confirm('¿Vaciar el informe actual?')){state.reports=[];renderReports();}};
}
setup();
let initialized=false;
onAuthStateChanged(auth,async user=>{
  if(!user){initialized=false;state.data=[];state.reports=[];state.adjustments={};state.adjustReady=false;state.surveys=[];state.groups=[];state.catalog=[];state.people={};state.peopleWarning='';state.chartData=null;$('modal').close();['overview','detail','tracking','commentResults','chartTable','reportList'].forEach(id=>$(id).replaceChildren());status('Inicia sesión en Rai Trai para acceder.',true);return;}
  if(initialized)return;initialized=true;try{busy(true);await initBase();busy(false);await load();}catch(e){busy(false);showError(e);}
});
