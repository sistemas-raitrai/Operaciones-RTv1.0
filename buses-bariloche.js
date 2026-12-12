import { app, db } from './firebase-init.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-auth.js';
import { collection, getDocs, doc, getDoc, runTransaction, serverTimestamp, onSnapshot } from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-firestore.js';

const $ = id => document.getElementById(id);
const turns = { manana: 'Mañana', tarde: 'Tarde', noche: 'Noche' };
const clean = value => String(value ?? '').trim();
const norm = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const esc = value => clean(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => crypto.randomUUID();
let stopPlan = () => {};
let stopOthers = [];
let otherPlans = {};
const state = { date:'', turn:'manana', groups:[], buses:[], moves:[], revision:0, dirty:false, busy:false, ready:false, user:null, busEdit:null, moveEdit:null };

function dateISO(value = new Date()) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.000)?Z$/.test(value)) return value.slice(0,10);
  const d = value?.toDate ? value.toDate() : new Date(value);
  if (value?.toDate && Number.isFinite(d.getTime()) && d.getUTCHours()===0 && d.getUTCMinutes()===0) return d.toISOString().slice(0,10);
  if (!Number.isFinite(d.getTime())) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(d).map(p=>[p.type,p.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
}
function mins(value) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value || '')) return NaN;
  const [h,m] = value.split(':').map(Number);
  return h*60+m;
}
function turnFor(value) {
  const m = mins(value);
  return !Number.isFinite(m) ? '' : m >= 360 && m < 720 ? 'manana' : m >= 720 && m < 1140 ? 'tarde' : 'noche';
}
function extractActivities(data, date) {
  const day = data?.[date];
  if (!day || typeof day !== 'object') return [];
  const regex = /([01]\d|2[0-3]):[0-5]\d/;
  return Object.entries(day).filter(([,a]) => a && typeof a === 'object').map(([id,a]) => {
    const candidates = [a.hora,a.horario,a.horaInicio,a.horaSalida,a.horaTexto,a.horaLabel,...Object.values(a)];
    const hour = candidates.find(v => typeof v === 'string' && regex.test(v))?.match(regex)?.[0] || '';
    return {id, hour, name:clean(a.actividad || a.act || a.titulo || a.nombre || '(sin nombre)'), place:clean(a.lugar || a.ciudad)};
  }).sort((a,b) => (a.hour ? mins(a.hour) : 9999)-(b.hour ? mins(b.hour) : 9999));
}
async function loadGroups(date) {
  const snap = await getDocs(collection(db,'grupos'));
  return snap.docs.flatMap(item => {
    const g = item.data();
    if (!norm(g.destinoPrincipal || g.destino || g.destinoBase).includes('BARILOCHE')) return [];
    const start = dateISO(g.fechaInicioViaje || g.fechaInicio || g.fechaSalida || g.inicioViaje || g.inicio || '');
    const end = dateISO(g.fechaFinViaje || g.fechaFin || g.fechaRegreso || g.finViaje || g.fin || '');
    if (!start || !end || date < start || date > end) return [];
    const pax = Number(g.cantidadGrupo ?? g.pax?.total ?? g.paxTotal ?? g.pax ?? 0);
    return [{id:item.id, number:clean(g.numeroNegocio || g.numNegocio || g.numero || item.id),
      name:clean(g.aliasGrupo || g.nombreGrupo || g.grupo || g.nombre || [g.colegio,g.curso].filter(Boolean).join(' ') || '(sin nombre)'),
      coord:clean(g.coordinadorNombre || (Array.isArray(g.coordinadores)?g.coordinadores.map(c=>c?.nombre||c).filter(Boolean).join(' / '):'') || g.coordinador || g.coordNombre || 'Sin coordinador'),
      pax:Number.isFinite(pax) ? pax : 0, activities:extractActivities(g.itinerario,date)}];
  }).sort((a,b) => a.coord.localeCompare(b.coord,'es') || a.name.localeCompare(b.name,'es'));
}
const refFor = (date,turn) => doc(db,'busesTurnos','bariloche_'+date+'_'+turn);
function status(message,kind='') {
  $('status').textContent = message;
  $('status').className = 'status '+kind;
}
function setBusy(value) {
  state.busy = value;
  for (const el of document.querySelectorAll('#appMain button,#appMain input')) el.disabled = value || (!state.ready && !el.matches('#fechaMov,[data-turno]'));
}
function markDirty() {
  state.dirty = true;
  status('Cambios pendientes de guardar.','warn');
}
async function openPlan(date,turn) {
  if (state.busy || !date || !turns[turn]) return;
  if (state.dirty && !confirm('Hay cambios pendientes. ¿Cambiar de planificación sin guardarlos?')) {
    $('fechaMov').value = state.date;
    return;
  }
  setBusy(true);
  status('Cargando grupos, itinerarios y planificación…');
  try {
    const [groups,snap] = await Promise.all([loadGroups(date),getDoc(refFor(date,turn))]);
    const plan = snap.exists() ? snap.data() : {};
    state.date = date;
    state.turn = turn;
    state.groups = groups;
    state.buses = Array.isArray(plan.buses) ? plan.buses : [];
    state.moves = Array.isArray(plan.movimientos) ? plan.movimientos : [];
    state.revision = Number(plan.revision || 0);
    state.dirty = false;
    state.ready = true;
    resetBusForm();
    stopPlan(); stopOthers.forEach(fn=>fn()); otherPlans={};
    stopOthers=Object.keys(turns).filter(t=>t!==turn).map(t=>onSnapshot(refFor(date,t),snap=>{
      if(state.date!==date||state.turn!==turn)return;
      otherPlans[t]=snap.data()||{};
      render();
    },err=>console.error('Otro turno',err)));
    stopPlan=onSnapshot(refFor(date,turn),snap=>{
      if(state.date!==date||state.turn!==turn)return;
      const p=snap.data()||{},revision=Number(p.revision||0);
      if(revision===state.revision)return;
      if(state.dirty||state.busy||state.busEdit||$('movementDialog').open){
        status('Otra persona cambió el turno. Guarda o vuelve a cargar antes de continuar.','warn');return;
      }
      state.buses=p.buses||[];state.moves=p.movimientos||[];state.revision=revision;
      render();status('Actualizado desde Coordinación General.','ok');
    },err=>status(err.message,'error'));
    render();
    status('Planificación cargada.','ok');
  } catch (err) {
    console.error(err);
    $('fechaMov').value = state.date || date;
    status('No se pudo cargar la planificación. Comprueba la conexión y los permisos de Firestore.','error');
  } finally { setBusy(false); }
}
async function savePlan() {
  if (!state.ready || state.busy) return;
  setBusy(true);
  status('Guardando planificación…');
  const ref = refFor(state.date,state.turn);
  try {
    const revision = await runTransaction(db,async tx => {
      const all=Object.keys(turns);
      const snaps=await Promise.all(all.map(t=>tx.get(refFor(state.date,t))));
      const plans=Object.fromEntries(all.map((t,i)=>[t,snaps[i].data()||{}]));
      const current=plans[state.turn];
      const actual = Number(current.revision || 0);
      if (actual !== state.revision) throw new Error('REVISION_CONFLICT');
      for(const m of state.moves) {
        const old=(current.movimientos||[]).find(x=>x.id===m.id);
        if(old&&JSON.stringify(old)===JSON.stringify(m))continue;
        const numbers=m.busIds.map(id=>norm(busBy(id)?.number)).filter(Boolean);
        if(state.moves.some(other=>other.id!==m.id&&other.busIds.some(id=>m.busIds.includes(id))&&blockOverlap(m,other)))throw new Error('SAME_TURN_CONFLICT');
        for(const t of all) {
          if(t===state.turn)continue;
          const p=plans[t];
          for(const other of p.movimientos||[]) {
            const shared=other.busIds.some(id=>numbers.includes(norm((p.buses||[]).find(b=>b.id===id)?.number)));
            if(shared&&blockOverlap(m,other))throw new Error('CROSS_TURN_CONFLICT');
          }
        }
      }
      tx.set(ref,{...current,fecha:state.date,destino:'BARILOCHE',turno:state.turn,buses:state.buses,movimientos:state.moves,
        revision:actual+1,updatedAt:serverTimestamp(),updatedBy:state.user.uid});
      return actual+1;
    });
    state.revision = revision;
    state.dirty = false;
    status('Planificación guardada.','ok');
  } catch(err) {
    console.error(err);
    status(err.message==='SAME_TURN_CONFLICT'?'Dos movimientos del turno utilizan el mismo bus al mismo tiempo.':err.message==='CROSS_TURN_CONFLICT'?'El bus ya está ocupado en otro turno. Revisa los horarios.':err.message==='REVISION_CONFLICT'?'Otra persona guardó este turno. Conserva tus cambios y recarga cuando puedas reconciliarlos.':'No se pudo guardar. Tus cambios siguen en pantalla. Revisa los permisos de Firestore.','error');
  } finally { setBusy(false); }
}
function groupBy(id) { return state.groups.find(g => g.id === id); }
function busBy(id) { return state.buses.find(b => b.id === id); }
function moveBy(id) { return state.moves.find(m => m.id === id); }
function groupLabel(g) { return g ? g.coord+' · '+g.name+' ('+g.number+')' : ''; }
function sortedMoves() { return state.moves.slice().sort((a,b) => a.pickup.localeCompare(b.pickup)); }
function busLabel(m) { return m.busIds.map(id => busBy(id)?.number || 'Bus no disponible').join(' + '); }
function currentGroupLabel(m) { return groupBy(m.groupId)?.coord || m.coord || m.groupName || 'Sin coordinador'; }
function blockStart(m){return mins(m.approachStart||m.pickup);}
function blockEnd(m){return m.estado==='liberado'&&m.releaseActual?mins(m.releaseActual):m.espera||m.estado==='espera'?1440:m.release?mins(m.release):1440;}
function blockOverlap(a,b){return blockStart(a)<blockEnd(b)&&blockStart(b)<blockEnd(a);}
function effectiveNext(m) {
  if (!m.next) {
    const names=m.busIds.map(id=>norm(busBy(id)?.number)).filter(Boolean);
    const candidates=[...state.moves.map(item=>({item,buses:state.buses})),...Object.values(otherPlans).flatMap(p=>(p.movimientos||[]).map(item=>({item,buses:p.buses||[]})))].filter(({item,buses})=>item.id!==m.id&&item.pickup>m.pickup&&item.busIds.some(id=>names.includes(norm(buses.find(b=>b.id===id)?.number)))).sort((a,b)=>a.item.pickup.localeCompare(b.item.pickup));
    const n=candidates[0]?.item;
    return n?{time:n.pickup,activity:n.origin,coord:n.coord,groupName:n.groupName,linked:true}:null;
  }
  const linked = m.next.linkId && moveBy(m.next.linkId);
  if (linked) return {time:linked.pickup, activity:linked.origin, coord:currentGroupLabel(linked), groupName:groupBy(linked.groupId)?.name || linked.groupName, linked:true};
  return {time:m.next.time,activity:m.next.activity,coord:groupBy(m.next.groupId)?.coord || m.next.coord,groupName:groupBy(m.next.groupId)?.name || m.next.groupName,linked:false};
}
function rowValues(m) {
  const next = effectiveNext(m);
  return [busLabel(m),m.pickup,currentGroupLabel(m),m.origin,m.activity,[m.notes,m.estado==='liberado'?'Liberado '+(m.releaseActual||''):m.espera?'En espera':''].filter(Boolean).join(' · '),
    next?.time || '',next?.activity || '',[next?.coord,next?.groupName].filter(Boolean).join(' · ')];
}
function warnings(m) {
  const result = [];
  const buses = m.busIds.map(busBy).filter(Boolean);
  const pax = groupBy(m.groupId)?.pax ?? m.pax;
  const capacity = buses.reduce((sum,b)=>sum+b.capacity,0);
  if (!buses.length || buses.length!==m.busIds.length) result.push('Bus sin asignar o eliminado');
  if (capacity < pax) result.push('Capacidad insuficiente ('+capacity+'/'+pax+' pax)');
  if (!pax) result.push('Cantidad de pasajeros sin informar');
  if (m.arrival && m.activityTime && mins(m.arrival)>mins(m.activityTime)) result.push('Llegada posterior al inicio de actividad');
  if (!m.release && !m.releaseActual && !m.espera) result.push('Falta hora de liberación; no es posible comprobar todos los cruces');
  if (m.next?.linkId && !moveBy(m.next.linkId)) result.push('Próximo movimiento eliminado');
  if (m.next && !m.next.linkId) result.push('Próximo servicio pendiente de vincular');
  const linked = m.next?.linkId && moveBy(m.next.linkId);
  if (linked && !m.busIds.every(id => linked.busIds.includes(id))) result.push('El próximo servicio no incluye todos los buses asignados');
  if (m.release && effectiveNext(m)?.time && mins(effectiveNext(m).time)<mins(m.release)) result.push('Próximo servicio antes de la liberación');
  for (const other of state.moves) {
    if (other.id===m.id || !other.busIds.some(id=>m.busIds.includes(id))) continue;
    if (blockOverlap(m,other)) {
      result.push('Cruce con '+other.pickup+' · '+currentGroupLabel(other));
    }
  }
  return result;
}
function render() {
  $('fechaMov').value=state.date;
  document.querySelectorAll('[data-turno]').forEach(b=>{b.classList.toggle('active',b.dataset.turno===state.turn);b.setAttribute('aria-pressed',String(b.dataset.turno===state.turn));});
  $('summary').textContent=state.groups.length+' grupos · '+state.groups.reduce((s,g)=>s+g.pax,0)+' pax · '+state.buses.length+' buses · '+state.moves.length+' movimientos';
  $('busRows').innerHTML=state.buses.map(b=>'<tr><td>'+esc(b.number)+'</td><td>'+esc(b.driver)+'</td><td>'+b.capacity+'</td><td class="actions"><button data-edit-bus="'+esc(b.id)+'">Editar</button> <button data-delete-bus="'+esc(b.id)+'">Eliminar</button></td></tr>').join('') || '<tr><td colspan="4" class="muted">Agrega los buses disponibles.</td></tr>';
  $('groupRows').innerHTML=state.groups.map(g=>'<tr>'+[g.name,g.number,g.coord,g.pax,g.activities.filter(a=>!a.hour || turnFor(a.hour)===state.turn).map(a=>(a.hour?a.hour+' · ':'')+a.name).join(' / ') || '—'].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('') || '<tr><td colspan="5">No hay grupos para esta fecha.</td></tr>';
  $('moveRows').innerHTML=sortedMoves().map(m=>{
    const w=warnings(m);
    return '<tr>'+rowValues(m).map(v=>'<td>'+esc(v)+'</td>').join('')+'<td class="actions"><button data-edit-move="'+esc(m.id)+'">Editar</button> <button data-delete-move="'+esc(m.id)+'">Eliminar</button>'+(w.length?'<div class="warn" title="'+esc(w.join('; '))+'">Revisar</div>':'')+'</td></tr>';
  }).join('') || '<tr><td colspan="10" class="muted">Todavía no hay movimientos programados.</td></tr>';
  $('alerts').textContent=sortedMoves().flatMap(m=>warnings(m).map(w=>busLabel(m)+' · '+m.pickup+' · '+w)).join('\n');
}
function resetBusForm() {
  state.busEdit=null;
  $('busForm').reset();
  $('busSubmit').textContent='Agregar bus';
  $('busCancel').hidden=true;
}
function saveBus(e) {
  e.preventDefault();
  const number=clean($('busNumero').value),driver=clean($('busConductor').value),capacity=Number($('busCapacidad').value);
  if (!number || !driver || !Number.isInteger(capacity) || capacity<=0) return alert('Completa número, conductor y capacidad.');
  if (state.buses.some(b=>norm(b.number)===norm(number)&&b.id!==state.busEdit)) return alert('El número de bus ya existe.');
  const edited=busBy(state.busEdit);
  if (edited) Object.assign(edited,{number,driver,capacity});
  else state.buses.push({id:uid(),number,driver,capacity});
  resetBusForm(); markDirty(); render();
}
async function copyBuses() {
  if (!state.ready || state.busy) return;
  const selected=prompt('Turno de origen: manana, tarde o noche.','manana');
  const turn=norm(selected).toLowerCase();
  if (!selected) return;
  if (!turns[turn] || turn===state.turn) return alert('Selecciona otro turno válido.');
  setBusy(true);
  try {
    const snap=await getDoc(refFor(state.date,turn));
    const source=snap.data()?.buses || [];
    let added=0;
    for (const b of source) {
      if (state.buses.some(current=>norm(current.number)===norm(b.number))) continue;
      state.buses.push({...b,id:uid()}); added++;
    }
    if (added) {markDirty();render();}
    else status('No hay buses nuevos para copiar.');
  } catch(err) { console.error(err);status('No se pudieron copiar los buses.','error'); }
  finally {setBusy(false);}
}
function setOptions(id,items,placeholder='Seleccionar') {
  $(id).replaceChildren(new Option(placeholder,''));
  for (const item of items) $(id).add(new Option(item.label,item.value));
}
function groupOptions(id,selected='') {
  const items=state.groups.map(g=>({value:g.id,label:groupLabel(g)+' · '+g.pax+' pax'}));
  if (selected && !items.some(g=>g.value===selected)) items.push({value:selected,label:'Grupo guardado (fuera del listado actual)'});
  setOptions(id,items); $(id).value=selected;
}
function actOptions(groupId,field,selected='') {
  const group=groupBy(groupId);
  setOptions(field,(group?.activities||[]).map(a=>({value:a.id,label:[a.hour,a.name,a.place].filter(Boolean).join(' · ')})),'Destino manual / seleccionar');
  if (selected && Array.from($(field).options).some(o=>o.value===selected)) $(field).value=selected;
}
function selectedActivity(groupField,actField) {
  return groupBy($(groupField).value)?.activities.find(a=>a.id===$(actField).value);
}
function updateActivity() {
  const a=selectedActivity('moveGroup','activity');
  if (a) { $('manualActivity').value=''; $('activityTime').value=a.hour; }
  else $('activityTime').value='';
}
function updateCapacity() {
  const g=groupBy($('moveGroup').value);
  const selected=Array.from($('busChecks').querySelectorAll('input:checked')).map(el=>busBy(el.value)).filter(Boolean);
  const capacity=selected.reduce((s,b)=>s+b.capacity,0);
  $('capacityHint').textContent=g?g.pax+' pax · '+capacity+' asientos · '+(capacity>=g.pax?'Capacidad suficiente':'Faltan '+(g.pax-capacity)+' asientos'):'Selecciona un grupo.';
}
function populateLinks(selected='') {
  const busIds=Array.from($('busChecks').querySelectorAll('input:checked')).map(el=>el.value);
  const items=sortedMoves().filter(m=>m.id!==state.moveEdit && busIds.every(id=>m.busIds.includes(id)) && m.pickup>$('pickup').value).map(m=>({value:m.id,label:m.pickup+' · '+currentGroupLabel(m)+' · '+m.origin}));
  setOptions('nextLink',items,'Sin vincular (planificar pendiente)');
  if (items.some(i=>i.value===selected)) $('nextLink').value=selected;
}
function syncNextLink() {
  const linked=moveBy($('nextLink').value);
  for (const id of ['nextGroup','nextActivity','nextManual','nextTime']) $(id).disabled=!!linked;
  if (linked) {
    groupOptions('nextGroup',linked.groupId); actOptions(linked.groupId,'nextActivity');
    $('nextManual').value=linked.origin; $('nextTime').value=linked.pickup;
  }
}
function openMove(id=null) {
  const m=moveBy(id);
  state.moveEdit=id;
  $('moveForm').reset();
  $('moveTitle').textContent=m?'Editar movimiento':'Programar movimiento';
  groupOptions('moveGroup',m?.groupId || '');
  groupOptions('nextGroup',m?.next?.groupId || '');
  $('busChecks').innerHTML=state.buses.map(b=>'<label><input type="checkbox" value="'+esc(b.id)+'" '+(m?.busIds.includes(b.id)?'checked':'')+'>'+esc(b.number)+' · '+esc(b.driver)+' ('+b.capacity+' pax)</label>').join('') || '<span class="muted">Primero agrega buses.</span>';
  const places=new Set(state.groups.flatMap(g=>g.activities.flatMap(a=>[a.name,a.place])).filter(Boolean));
  $('originOptions').replaceChildren(...Array.from(places).map(p=>new Option(p)));
  actOptions($('moveGroup').value,'activity',m?.activityId);
  actOptions($('nextGroup').value,'nextActivity',m?.next?.activityId);
  $('pickup').value=m?.pickup||'';
  $('origin').value=m?.origin||'';
  $('activityTime').value=m?.activityTime||'';
  $('manualActivity').value=$('activity').value?'':m?.activity||'';
  $('arrival').value=m?.arrival||'';
  $('release').value=m?.release||'';
  $('notes').value=m?.notes||'';
  $('hasNext').checked=!!m?.next;
  $('nextFields').hidden=!m?.next;
  $('nextManual').value=$('nextActivity').value?'':m?.next?.activity||'';
  $('nextTime').value=m?.next?.time||'';
  populateLinks(m?.next?.linkId);
  syncNextLink(); updateCapacity();
  $('movementDialog').showModal();
}
function saveMove(e) {
  e.preventDefault();
  const previous=moveBy(state.moveEdit);
  const group=groupBy($('moveGroup').value);
  if (!group && (!previous || previous.groupId!==$('moveGroup').value)) return alert('Selecciona un grupo.');
  const busIds=Array.from($('busChecks').querySelectorAll('input:checked')).map(el=>el.value);
  const act=selectedActivity('moveGroup','activity');
  const activity=clean($('manualActivity').value)||act?.name||'';
  const pickup=$('pickup').value,origin=clean($('origin').value),arrival=$('arrival').value,release=$('release').value;
  if (!busIds.length || !activity || !origin || !pickup) return alert('Completa bus, grupo, origen, hora y destino.');
  if (turnFor(pickup)!==state.turn && !confirm('La recogida está fuera del turno seleccionado. ¿Mantenerla en este turno?')) return;
  if ((arrival && mins(arrival)<mins(pickup)) || (release && mins(release)<mins(arrival||pickup))) return alert('Revisa la secuencia de horas. Para una operación después de medianoche, regístrala en la fecha siguiente.');
  let next=null;
  if ($('hasNext').checked) {
    const linked=moveBy($('nextLink').value);
    const nextGroup=groupBy($('nextGroup').value);
    const nextAct=selectedActivity('nextGroup','nextActivity');
    const nextActivity=clean($('nextManual').value)||nextAct?.name||'';
    const time=$('nextTime').value;
    if (linked) {
      if (linked.pickup<=pickup || !busIds.every(id=>linked.busIds.includes(id))) return alert('El próximo movimiento debe utilizar los mismos buses y ser posterior.');
      next={linkId:linked.id,groupId:linked.groupId,activity:linked.origin,time:linked.pickup,coord:linked.coord,groupName:linked.groupName};
    } else {
      if (!nextGroup || !nextActivity || !time || time<=pickup) return alert('Completa grupo, actividad y hora posterior del próximo servicio.');
      next={linkId:'',groupId:nextGroup.id,coord:nextGroup.coord,groupName:nextGroup.name,activity:nextActivity,activityId:nextAct?.id||'',time};
    }
  }
  if(previous?.estado && previous.estado!=='programado')return alert('Este movimiento ya comenzó. Actualiza su estado desde el portal.');
  const m={...previous,id:previous?.id||uid(),busIds,groupId:$('moveGroup').value,coord:group?.coord||previous.coord,groupName:group?.name||previous.groupName,
    pax:group?.pax??previous.pax,pickup,origin,activity,activityId:act?.id||'',activityTime:$('activityTime').value,
    arrival,release,notes:clean($('notes').value),next};
  if(previous?.approachStart) {
    const approach=Number(previous.approachMin||0), start=mins(pickup)-approach;
    if(start<0)return alert('El desplazamiento previo comienza el día anterior.');
    m.approachStart=String(Math.floor(start/60)).padStart(2,'0')+':'+String(start%60).padStart(2,'0');
  }
  if(previous?.historial)m.historial=[...previous.historial,{accion:'Orden modificada desde escritorio',uid:state.user.uid,fecha:new Date().toISOString()}];
  if (previous) state.moves=state.moves.map(item=>item.id===m.id?m:item);
  else state.moves.push(m);
  for (const item of state.moves) {
    if (!item.next || item.next.linkId) continue;
    const candidates=state.moves.filter(other=>other.id!==item.id &&
      other.pickup===item.next.time && other.groupId===item.next.groupId &&
      norm(other.origin)===norm(item.next.activity) &&
      item.busIds.every(id=>other.busIds.includes(id)));
    if (candidates.length===1) item.next.linkId=candidates[0].id;
  }
  $('movementDialog').close();markDirty();render();
}
const headers=['Bus','Hora de recogida','Coordinador(a)','Origen','Actividad / destino','Indicaciones','Hora de llegada al otro destino','Qué actividad','Qué grupo'];
function exportData() {
  return {
    buses:state.buses.map(b=>[b.number,b.driver,b.capacity]),
    grupos:state.groups.map(g=>[g.name,g.coord,g.number,g.pax]),
    movimientos:sortedMoves().map(rowValues)
  };
}
function htmlTable(head,rows,minRows=0) {
  const body=rows.slice();
  while (body.length<minRows) body.push(head.map(()=> ''));
  return '<table><thead><tr>'+head.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+
    body.map(row=>'<tr>'+row.map(v=>'<td>'+ (esc(v)||'&nbsp;')+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
}
function printPlan() {
  const data=exportData();
  $('printArea').innerHTML='<h1>Planificación de buses | Bariloche</h1><div class="meta">Fecha: '+esc(state.date)+' · Turno: '+esc(turns[state.turn])+' · RAI TRAI / OPERACIONES</div>'+
    '<div class="twocol"><section><h2>Buses disponibles</h2>'+htmlTable(['Bus','Conductor','Capacidad'],data.buses,7)+'</section>'+
    '<section><h2>Grupos del turno</h2>'+htmlTable(['Grupo','Coordinador','N.º negocio','Pax'],data.grupos,7)+'</section></div>'+
    '<h2>Movimientos del turno</h2>'+htmlTable(headers,data.movimientos,15);
  window.print();
}
function excelPlan() {
  if (!window.XLSX) return alert('No se cargó la librería Excel. Comprueba tu conexión y vuelve a abrir la página.');
  const data=exportData();
  const book=XLSX.utils.book_new();
  for (const [name,head,rows,widths] of [
    ['Buses',['Bus','Conductor','Capacidad'],data.buses,[14,30,14]],
    ['Grupos',['Grupo','Coordinador','N.º negocio','Pax'],data.grupos,[36,30,17,10]],
    ['Movimientos',headers,data.movimientos,[15,17,26,28,32,50,23,32,35]]
  ]) {
    const sheet=XLSX.utils.aoa_to_sheet([head,...rows]);
    sheet['!cols']=widths.map(wch=>({wch}));
    XLSX.utils.book_append_sheet(book,sheet,name);
  }
  XLSX.writeFile(book,'buses-bariloche-'+state.date+'-'+state.turn+'.xlsx');
}
async function copyWhats() {
  const lines=['*BARILOCHE · '+state.date+' · '+turns[state.turn].toUpperCase()+'*'];
  for (const b of state.buses) {
    lines.push('\n*BUS '+b.number+' · '+b.driver+' · '+b.capacity+' pax*');
    const moves=sortedMoves().filter(m=>m.busIds.includes(b.id));
    if (!moves.length) lines.push('Sin servicios programados.');
    for (const m of moves) {
      const next=effectiveNext(m);
      lines.push(m.pickup+' · '+currentGroupLabel(m)+' · '+m.origin+' → '+m.activity);
      if (m.activityTime) lines.push('Inicio actividad: '+m.activityTime);
      if (m.release) lines.push('Disponible: '+m.release);
      if (m.notes) lines.push('Indicaciones: '+m.notes);
      if (next) lines.push('Siguiente: '+next.time+' · '+next.activity+' · '+next.coord);
    }
  }
  try { await navigator.clipboard.writeText(lines.join('\n'));status('Itinerario copiado al portapapeles.','ok'); }
  catch(err) { console.error(err);status('El navegador no permitió copiar al portapapeles.','error'); }
}
function bindEvents() {
  $('fechaMov').addEventListener('change',()=>openPlan($('fechaMov').value,state.turn));
  document.querySelectorAll('[data-turno]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.turno!==state.turn)openPlan(state.date,b.dataset.turno);}));
  $('save').addEventListener('click',savePlan);
  $('busForm').addEventListener('submit',saveBus);
  $('busCancel').addEventListener('click',resetBusForm);
  $('copyBuses').addEventListener('click',copyBuses);
  $('pdf').addEventListener('click',printPlan);
  $('excel').addEventListener('click',excelPlan);
  $('whats').addEventListener('click',copyWhats);
  $('newMove').addEventListener('click',()=>openMove());
  $('moveForm').addEventListener('submit',saveMove);
  for (const id of ['cancelMove','closeMove']) $(id).addEventListener('click',()=>$('movementDialog').close());
  $('moveGroup').addEventListener('change',()=>{actOptions($('moveGroup').value,'activity');$('manualActivity').value='';updateActivity();updateCapacity();});
  $('activity').addEventListener('change',updateActivity);
  $('nextGroup').addEventListener('change',()=>{actOptions($('nextGroup').value,'nextActivity');$('nextManual').value='';});
  $('nextActivity').addEventListener('change',()=>{if($('nextActivity').value)$('nextManual').value='';});
  $('hasNext').addEventListener('change',()=>{$('nextFields').hidden=!$('hasNext').checked;});
  $('nextLink').addEventListener('change',syncNextLink);
  $('pickup').addEventListener('change',()=>{populateLinks($('nextLink').value);syncNextLink();});
  $('busChecks').addEventListener('change',()=>{updateCapacity();populateLinks($('nextLink').value);syncNextLink();});
  $('busRows').addEventListener('click',event=>{
    const button=event.target.closest('button');
    if (!button) return;
    if (button.dataset.editBus) {
      const b=busBy(button.dataset.editBus);
      if (!b) return;
      state.busEdit=b.id;
      $('busNumero').value=b.number;$('busConductor').value=b.driver;$('busCapacidad').value=b.capacity;
      $('busSubmit').textContent='Guardar bus';$('busCancel').hidden=false;$('busNumero').focus();
    }
    if (button.dataset.deleteBus) {
      const id=button.dataset.deleteBus;
      if (state.moves.some(m=>m.busIds.includes(id))) return alert('Este bus tiene movimientos asignados. Modifícalos primero.');
      if (!confirm('¿Eliminar este bus?')) return;
      state.buses=state.buses.filter(b=>b.id!==id);
      if(state.busEdit===id)resetBusForm();
      markDirty();render();
    }
  });
  $('moveRows').addEventListener('click',event=>{
    const button=event.target.closest('button');
    if (!button) return;
    if (button.dataset.editMove) openMove(button.dataset.editMove);
    if (button.dataset.deleteMove) {
      const id=button.dataset.deleteMove;
      const selected=moveBy(id);
      if(selected?.estado && selected.estado!=='programado')return alert('Este movimiento ya comenzó y tiene historial operativo.');
      const linked=state.moves.some(m=>m.next?.linkId===id);
      if (!confirm(linked?'Este servicio está vinculado. ¿Eliminarlo y dejar pendiente la próxima asignación?':'¿Eliminar este movimiento?')) return;
      for (const m of state.moves) {
        if (m.next?.linkId===id) {
          const n=effectiveNext(m);
          m.next={...m.next,linkId:'',time:n.time,activity:n.activity,coord:n.coord,groupName:n.groupName};
        }
      }
      state.moves=state.moves.filter(m=>m.id!==id);
      markDirty();render();
    }
  });
  window.addEventListener('beforeunload',event=>{if(state.dirty){event.preventDefault();event.returnValue='';}});
}
bindEvents();
$('fechaMov').value=dateISO();
setBusy(true);
status('Comprobando sesión…');
onAuthStateChanged(getAuth(app),async user=>{
  state.user=user;
  if (!user) {
    stopPlan();stopOthers.forEach(fn=>fn());stopOthers=[];otherPlans={};
    state.ready=false;
    setBusy(true);
    status('Inicia sesión en el Sistema de Operaciones para acceder.','error');
    return;
  }
  setBusy(false);
  await openPlan(state.date||$('fechaMov').value,state.turn);
});
