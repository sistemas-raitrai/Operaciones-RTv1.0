import { abrirPagoRendicion } from './control-coordinadores-pago-rendicion-ui.js?v=20261229-cierre-equipo-v3';
import {instalarEdicion} from './control-coordinadores-edicion-ui.js?v=20261118-v18';
import {instalarFiltros} from './control-coordinadores-filtros-ui.js?v=20261204-diseno-raitrai';
import {accesoFirma} from './control-coordinadores-acceso-ui.js?v=20261118-v18';
import {instalarAgenda} from './control-coordinadores-agenda-ui.js?v=20261118-v18';
import {instalarDocumentos} from './control-coordinadores-documentos-ui.js?v=20261229-cierre-equipo-v3';
import {exportarExcelActivos} from './control-coordinadores-excel.js?v=20261118-v18';
// Control de Coordinadores · v11 · Modo prueba · Requiere controlCoordinadoresApi (backend incluido).
import {instalarContratos} from './control-coordinadores-contratos-ui.js?v=20261209-dias-operacion';
import {instalarOperacion} from './control-coordinadores-operacion-ui.js?v=20261202-anexo4';
import {app,db} from './firebase-init.js?v=20261118-v18';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-auth.js';
import {collection,query,where,getDocs,onSnapshot,doc,getDoc} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-firestore.js';
const auth=getAuth(app), $=id=>document.getElementById(id);
const HOST='https://southamerica-west1-sist-op-rt.cloudfunctions.net/';
const API=HOST+'controlCoordinadoresApi';
const SISTEMAS='sistemas@raitrai.cl';
const U=v=>String(v??'').trim().toLocaleUpperCase('es-CL'),T=v=>String(v??'').trim();
const norm=v=>U(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const A=v=>Array.isArray(v)?v:[], uuid=()=>crypto.randomUUID();
const MESES=['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
function iso(v){if(!v)return '';if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v))return v.slice(0,10);const d=v?.toDate?.()||new Date(v);if(!Number.isFinite(+d))return '';const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santiago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;}
const today=()=>iso(new Date());
function anoOperativo(f=today()){return Number(f.slice(0,4))-(Number(f.slice(5,7))<3?1:0);}
function fecha(f){const s=iso(f);return s?`${s.slice(8,10)} ${MESES[Number(s.slice(5,7))-1]}`:'Sin fecha';}
function hora(f){const d=f?.toDate?.()||new Date(f);return Number.isFinite(+d)?new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',hour:'2-digit',minute:'2-digit',hour12:false}).format(d):'';}
function node(tag,attrs={},...kids){const e=document.createElement(tag);for(const[k,v]of Object.entries(attrs)){if(k==='class')e.className=v;else if(k==='text')e.textContent=v;else if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else if(k in e)e[k]=v;else e.setAttribute(k,v);}for(const kid of kids.flat())if(kid!==null&&kid!==undefined)e.append(kid instanceof Node?kid:document.createTextNode(String(kid)));return e;}
const text=(tag,t,cls)=>node(tag,{text:t,class:cls||''});
function notice(target,message,type=''){target.textContent=message;target.hidden=!message;target.className='notice '+type;target.setAttribute('role',type==='error'?'alert':'status');}
let toastTimer;function toast(message){$('toast').textContent=message;$('toast').classList.remove('hide');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.add('hide'),4000);}
function button(label,fn,cls=''){const b=node('button',{type:'button',class:'btn '+cls,text:label});b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn();}catch(e){const d=b.closest('dialog');if(d?._status)notice(d._status,e.message,'error');else notice($('status'),e.message,'error');}finally{b.disabled=false;}};return b;}
function uniformarAcciones(container){
 const groups=new Map([['Descargar / subir',[]],['Firmas y enlaces',[]],['Correos enviados',[]]]),other=[];
 for(const b of [...container.querySelectorAll('button')]){if(b.closest('details'))continue;const t=b.textContent;if(/Borrar|borrado/i.test(t)){other.push(b);continue;}const key=/correo/i.test(t)?'Correos enviados':/estado de firma|copiar enlace|renovar enlace|generar enlace/i.test(t)?'Firmas y enlaces':/Word|PDF|Adjuntar|documento vigente|contrato \/ imprimir|Ver contrato|aceptación y firma|registro No aplica/i.test(t)?'Descargar / subir':null;if(key)groups.get(key).push(b);else other.push(b);}
 const row=node('div',{class:'row document-actions'});for(const [label,buttons]of groups)if(buttons.length){const menu=node('details',{class:'action-menu'},node('summary',{text:label}),node('div',{class:'action-menu-body'},...buttons));row.append(menu);}container.append(row);if(other.length)container.append(node('div',{class:'row'},...other.filter(b=>/Borrar|borrado/i.test(b.textContent))));
}
function continuidadNode(e){const box=node('div');if(!A(e.continuidad).length)return box;box.append(text('h3','Equipamiento en continuidad · ya en su poder'),text('p','Conserva la obligación y el saldo del folio original. No es otra entrega física.','mini'));const tb=node('table'),body=node('tbody');tb.append(node('thead',{},node('tr',{},...['Artículo','Talla','Cantidad','Folio original'].map(x=>text('th',x)))),body);for(const l of e.continuidad)body.append(node('tr',{},...[l.nombre,l.talla||'—',l.cantidad,l.entregaId].map(x=>text('td',x))));box.append(node('div',{class:'tablescroll'},tb));return box;}
function verDatos(c){
 const d=modal('Datos · '+U(c.nombre)),ficha=node('div',{class:'datos-ficha'}),foto=node('div'),lista=node('dl',{class:'datos-lista'});
 if(/^https:\/\//i.test(c.fotoURL||''))foto.append(node('img',{src:c.fotoURL,alt:c.nombre,class:'datos-foto'}));else foto.append(text('p','Sin foto','mini'));
 for(const[k,label]of PERSON_FIELDS.filter(([k])=>k!=='notas')){let value=k==='sexo'?({hombre:'Hombre',mujer:'Mujer',sin_informar:'Sin informar'})[c[k]]:k==='fechaNacimiento'&&iso(c[k])?iso(c[k]).split('-').reverse().join('/'):c[k];let content=value||'Sin informar';if(k==='correo'&&T(c.correo))content=node('a',{href:'mailto:'+T(c.correo).toLowerCase(),text:T(c.correo).toLowerCase()});if(k==='telefono'&&T(c.telefono)){let digits=T(c.telefono).replace(/\D/g,'');if(digits.length===9)digits='56'+digits;content=node('a',{href:'https://wa.me/'+digits,target:'_blank',rel:'noopener',text:T(c.telefono)+' · WhatsApp'});}lista.append(node('div',{},text('dt',label),node('dd',{},content)));}
 const bank=bancoFormulario(c);for(const[k,label]of [['banco','Banco'],['tipoCuenta','Tipo de cuenta'],['numeroCuenta','Número de cuenta']])lista.append(node('div',{},text('dt',label),text('dd',bank[k]||'Sin informar')));if(bank.pendiente)lista.append(node('div',{},text('dt','Datos para transferir'),text('dd',c.datosTransferir)));
 ficha.append(foto,lista);d._body.append(ficha,text('h3','Certificados e identificación'));const table=node('table'),rows=node('tbody');table.append(node('thead',{},node('tr',{},...['Documento','Estado','Vencimiento','Archivo'].map(x=>text('th',x)))),rows);
 for(const [k,label]of [['carnetAnverso','Carnet anverso'],['carnetReverso','Carnet reverso'],['antecedentes','Antecedentes'],['inhabilidad','Inhabilidades'],['primerosAuxilios','Primeros auxilios · opcional']]){const m=c.documentosControl?.[k],status=vigente(m),actions=node('div',{class:'row'});if(m?.ruta)actions.append(button('Ver',()=>viewAsset(c.id,k),'small'),button('Descargar',async()=>{const x=await api('fileRead',{coordinadorId:c.id,tipo:k}),url=URL.createObjectURL(blobFrom(x)),a=node('a',{href:url,download:k+'-'+c.id+({ 'application/pdf':'.pdf','image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'}[x.mime]||'')});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);},'small'));rows.append(node('tr',{},text('td',label),node('td',{},text('span',status.label,'pill '+status.cls)),text('td',m?.vence?m.vence.split('-').reverse().join('/'):'Sin informar'),node('td',{},actions)));}
 d._body.append(node('div',{class:'tablescroll'},table),text('h3','Información adicional'),text('p',T(c.notas)||'Sin información adicional.'));
}

function modal(title,{wide=true}={}){const d=node('dialog',{'aria-label':title});if(!wide)d.style.maxWidth='520px';const close=button('Cerrar',()=>{if(!d._busy)d.close();},'small');const body=node('div',{class:'modalbody'});const status=text('p','','modalstatus');status.setAttribute('role','status');d._status=status;d.append(node('div',{class:'modalhead'},text('h2',title),close),body,status);d._body=body;d._busy=false;d.addEventListener('cancel',e=>{if(d._busy)e.preventDefault();});d.addEventListener('close',()=>{d._cleanup?.();d.remove();});document.body.append(d);d.showModal();return d;}
function field(label,attrs={},value=''){const input=node(attrs.multiline?'textarea':attrs.options?'select':'input',{});if(attrs.options)for(const[v,t]of attrs.options)input.add(new Option(t,v));else if(!attrs.multiline)input.type=attrs.type||'text';for(const[k,v]of Object.entries(attrs))if(!['options','multiline'].includes(k))input[k]=v;input.value=value??'';if(input.type==='text'||input.tagName==='TEXTAREA')input.classList.add('upper');const wrap=node('label',{class:'field'},text('span',label),input);return {wrap,input};}
function upperValue(e){return (e.type==='text'||e.tagName==='TEXTAREA')?U(e.value):T(e.value);}
function formSave(d,form,fn,label='Guardar'){const submit=node('button',{type:'submit',class:'btn primary',text:label});form.append(node('div',{class:'modalfoot'},submit));form.onsubmit=async ev=>{ev.preventDefault();if(d._busy)return;try{requireOperator();d._busy=true;submit.disabled=true;notice(d._status,'Guardando…');await fn();if(d.open)d.close();toast('Guardado correctamente.');}catch(e){notice(d._status,e.message,'error');}finally{d._busy=false;submit.disabled=false;}};}
const state={user:null,ano:anoOperativo(),personas:[],perfiles:new Map(),viajes:[],stock:[],entregas:[],operador:null,load:0,travelError:'',loading:false,unsub:[],history:[],asignaciones:[]};
const isSystems=()=>String(state.user?.email||'').toLowerCase()===SISTEMAS;
async function api(action,data={},requestId=uuid(),publica=false){const headers={'Content-Type':'application/json'};if(!publica||['publicGet','publicSign','contractPublicGet','contractPublicSign','manualPublicGet','manualPublicFile','manualPublicSign'].includes(action)||['contractFile','documentDraftPDF'].includes(action)&&data.token){if(!state.user)throw new Error('Inicia sesión.');headers.Authorization='Bearer '+await state.user.getIdToken();}const operadorToken=state.operador?.token||'';let r;try{r=await fetch(API,{method:'POST',headers,body:JSON.stringify({action,data,requestId,operadorToken})});}catch{throw new Error('No se pudo conectar con el backend de Control de Coordinadores. Comprueba la conexión y que publicaste la función incluida.');}const body=await r.json().catch(()=>({error:'La función no está disponible. Publica controlCoordinadoresApi.'}));if(!r.ok||!body.ok){if(r.status===403&&operadorToken&&operadorToken===state.operador?.token&&/^Activa un operador para guardar cambios\.|^Sesión de operador inválida\.|^La sesión del operador (?:venció|fue desactivada)\./i.test(body.error||''))deactivateLocal();throw new Error(body.error||'No se pudo completar la operación.');}if(['savePerson','assetSave','assignmentSave','assignmentArchive','prepare','deliver','attachmentSave','deleteTrial','returnReviewSave','contractCreate','contractReplace','contractDelete','manualCreate','manualAttach','manualDelete','agendaBook','agendaCancel','agendaReschedule','agendaStatus','documentEditSave','honorariosPerfilSet'].includes(action))queueMicrotask(()=>void filtros.cargar());return body;}
async function postExisting(name,data){if(!state.user)throw new Error('Inicia sesión.');const token=await state.user.getIdToken();const r=await fetch(HOST+name,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)});const body=await r.json();if(!r.ok||!body.ok)throw new Error(body.error||'No se pudieron cargar los viajes.');return body;}
function requireOperator(){if(!state.user)throw new Error('Inicia sesión.');if(!state.operador||(!isSystems()&&state.operador.expires<=Date.now())){deactivateLocal();throw new Error('Pulsa Activar e ingresa tu clave antes de guardar cambios.');}}
function setOperator(op){
 state.operador=op;
 if(state.user&&!isSystems()){
   const key='rt-control-op-'+state.user.uid;
   try{
     if(op)sessionStorage.setItem(key,JSON.stringify(op));
     else sessionStorage.removeItem(key);
   }catch(err){console.warn('No se pudo guardar la sesión del operador en esta pestaña.',err);}
 }
 renderOperator();
 if(state.user&&$('cards'))queueMicrotask(()=>{
   try{render();}catch(err){console.error(err);notice($('status'),'No se pudo actualizar la vista: '+err.message,'error');}
 });
}
function deactivateLocal(){setOperator(null);}
function renderOperator(){const active=!!state.operador;$('operatorLabel').textContent=active?'Operador activo: '+state.operador.nombre:'Operador desactivado';$('operatorLabel').className='pill '+(active?'ok':'warn');$('operatorToggle').textContent=active?'Desactivar':'Activar';$('operatorToggle').disabled=isSystems();}
async function toggleOperator(){if(state.operador){await api('deactivate');deactivateLocal();toast('Operador desactivado.');return;}const d=modal('Activar operador',{wide:false}),form=node('form');const pin=field('Clave del operador',{type:'password',required:true,autocomplete:'off',maxLength:30});pin.input.inputMode='numeric';form.append(pin.wrap);const b=node('button',{type:'submit',class:'btn primary',text:'Activar'});form.append(node('div',{class:'modalfoot'},b));form.onsubmit=async e=>{e.preventDefault();b.disabled=true;try{const r=await api('activate',{clave:pin.input.value});setOperator({nombre:r.operador,token:r.token,expires:r.expires});d.close();}catch(err){notice(d._status,err.message,'error');}finally{pin.input.value='';b.disabled=false;}};d._body.append(form);pin.input.focus();}
let lastActivity=Date.now();document.addEventListener('pointerdown',()=>lastActivity=Date.now());document.addEventListener('keydown',()=>lastActivity=Date.now());setInterval(()=>{if(state.operador&&!isSystems()&&(Date.now()-lastActivity>15*60000||state.operador.expires<=Date.now())){deactivateLocal();toast('Operador desactivado por inactividad.');}},30000);
function tripTitle(g){return U(g.aliasGrupo||g.nombre||[g.colegio,g.curso].filter(Boolean).join(' ')||g.id).replace(/\s*\(20\d{2}\)\s*/g,' ').trim();}
function tripNode(g,assignment,equipo){
 const n=node('div',{class:'trip'},text('strong',tripTitle(g)),text('div',`ID ${g.id} · NEGOCIO ${g.numeroNegocio||'—'} · ${U(g.destino||g.destinoPrincipal)}`),text('div',`${fecha(g.fechaInicio||g.inicio)} a ${fecha(g.fechaFin||g.fin)}`));
 if(assignment){
  const estado=text('span',`${assignment.confirmado?'CONFIRMADO':'PLANIFICADO'} · ${U(assignment.estadoCoord||'pendiente')}`,'mini');
  if(equipo){
   const info=etiquetaEquipo(equipo);
   const marca=text('span',info.label,'');marca.title=info.title;
   marca.style.cssText='font-weight:700;color:'+info.color+';';
   estado.append(' // ',marca);
  }
  n.append(estado);
 }
 return n;
}
async function loadYear(){const gen=++state.load,ano=state.ano;state.loading=true;state.travelError='';state.viajes=[];render();notice($('status'),'Cargando viajes del año '+ano+'…');try{const [grupos,planes,perfiles,operativasAnuales]=await Promise.all([getDocs(query(collection(db,'coordinacion_grupos_resumen'),where('anoViaje','in',[ano,String(ano)]))),postExisting('cargarConjuntosCoordinadores',{anoViaje:ano}),getDocs(query(collection(db,'coordinacion_perfiles_anuales'),where('anoViaje','in',[ano,String(ano)]))),api('assignmentList',{anoViaje:ano})]);if(gen!==state.load||!state.user)return;const porGrupo=new Map();for(const s of A(planes.conjuntos)){const cid=s.owner==='_borradores'?s.coordinadorId:s.owner;if(!cid||cid==='_borradores')continue;for(const gid of A(s.viajes)){if(!porGrupo.has(String(gid)))porGrupo.set(String(gid),new Map());porGrupo.get(String(gid)).set(cid,s);}}state.asignaciones=operativasAnuales.asignaciones;state.perfiles=new Map(perfiles.docs.map(d=>[d.data().coordinadorId,d.data()]));state.viajes=grupos.docs.map(d=>({id:d.id,...d.data(),asignaciones:porGrupo.get(d.id)||new Map()})).sort((a,b)=>iso(a.fechaInicio).localeCompare(iso(b.fechaInicio)));state.loading=false;notice($('status'),'');render();void filtros.cargar();}catch(e){if(gen!==state.load)return;state.loading=false;state.travelError=e.message;state.perfiles=new Map();notice($('status'),'No se pudieron verificar los viajes: '+e.message+'. Pulsa Actualizar para reintentar.','error');render();}}
function vigente(meta){if(!meta?.ruta)return {label:'Faltante',cls:'bad'};if(!meta.vence)return {label:'Sin vigencia informada',cls:'warn'};if(meta.emision&&meta.emision>today())return {label:'Emisión futura',cls:'warn'};if(meta.vence<today())return {label:'Vencido',cls:'bad'};const dias=Math.round((Date.parse(meta.vence+'T12:00:00Z')-Date.parse(today()+'T12:00:00Z'))/86400000);return dias<=30?{label:'Por vencer',cls:'warn'}:{label:'Vigente',cls:'ok'};}
let estadosPago = [], claveSesionPago = '', consultaPagos = 0, exportandoReportePago=false;
const filtroPago = () => $('coordSoloPagos')?.value || '';
const pendientePago = x => ['por_revisar','postergado'].includes(x?.estado);
const equipoAprobado=e=>['aprobado','ajustes','continuidad'].includes(e);
function etiquetaEquipo(e){
 const tabla={
  aprobado:{label:'EQUIPAMIENTO APROBADO',color:'#166534',title:'Devolución completa; no hay pendientes de custodia.'},
  ajustes:{label:'EQUIPAMIENTO APROBADO CON AJUSTES',color:'#16558a',title:'Revisión vigente; existen excepciones registradas, con o sin descuento.'},
  continuidad:{label:'EQUIPAMIENTO APROBADO · CONTINUIDAD',color:'#16558a',title:'Revisión vigente; conserva implementos para un viaje posterior.'},
  pendiente:{label:'EQUIPAMIENTO PENDIENTE',color:'#92400e',title:'Debe confirmar o actualizar el cierre general del coordinador.'},
  sin_verificar:{label:'EQUIPAMIENTO SIN VERIFICAR',color:'#64748b',title:'No se pudo verificar el cierre. Actualiza la página.'}
 };
 return tabla[e]||tabla.sin_verificar;
}
const coincidePagoConFiltro=(x,f)=>{
 if(f==='pagado')return x.estado==='pagado';
 if(f==='exportado')return x.estado==='exportado';
 if(f==='equipo_aprobado')return pendientePago(x)&&!x.asignacionId&&equipoAprobado(x.equipamientoEstado);
 if(f==='equipo_pendiente')return pendientePago(x)&&!x.asignacionId&&x.equipamientoEstado==='pendiente';
 return pendientePago(x);
};
const coincideFiltroPago=x=>coincidePagoConFiltro(x,filtroPago());
function estadoPago(c,id,tipo){
  return estadosPago.find(x=>x.coordinadorId===c.id &&
    (tipo==='operativa'?x.asignacionId===id:!x.asignacionId&&x.grupoId===id));
}
function pagosDelAno(c){
  return [...state.viajes.filter(g=>g.asignaciones.has(c.id)).map(g=>estadoPago(c,g.id,'grupo')),
    ...state.asignaciones.filter(a=>a.coordinadorId===c.id&&Number(a.anoViaje)===state.ano)
      .map(a=>estadoPago(c,a.id,'operativa'))].filter(Boolean);
}
function abrirPagoGrupo(c,gs,viajes,modo='ejecutar'){
  return abrirPagoRendicion({api,modal,c,gs,modo,viajesContinuidad:viajes.map(g=>({
    id:g.id,inicio:iso(g.fechaInicio),nombre:tripTitle(g)
  })),actualizar:cargarEstadosPago,abrirEquipamiento:()=>documents(c)});
}
function verPagoAsignacion(pago){
  const d=modal('Pago registrado · Asignación operativa');
  d._body.append(text('p','Pagado'+resumenPago(pago)),
    text('p',pago.referencia||''));
}
function resumenPago(pago){
  const monto=typeof pago.monto==='number'?' · '+new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP'}).format(pago.monto):'';
  return monto+(pago.fecha?' · '+fecha(pago.fecha):'');
}
const puedeGestionarPagos = () => isSystems() ||
  (state.operador?.expires > Date.now() &&
    (norm(state.operador.nombre).trim() === 'ADMINISTRACION' ||
      (norm(state.operador.nombre).trim() === 'ADMINISTRADOR' &&
        String(state.user?.email||'').toLowerCase() === 'administracion@raitrai.cl')));
async function cargarEstadosPago() {
  const consulta = ++consultaPagos;
  if (!puedeGestionarPagos()) return false;
  const sesion = state.user?.uid;
  if ($('coordPagosEstado')) $('coordPagosEstado').textContent = 'Consultando estados de pago…';
  try {
    const {estados} = await api('rendicionPagoEstados');
    if (consulta !== consultaPagos || state.user?.uid !== sesion || !puedeGestionarPagos()) return false;
    if(!Array.isArray(estados))throw new Error('Respuesta de estados de pago inválida.');
    estadosPago = estados;
    if ($('coordPagosEstado')) $('coordPagosEstado').textContent = estados.some(x=>pendientePago(x)&&x.grupoId&&!x.asignacionId&&(!x.equipamientoEstado||x.equipamientoEstado==='sin_verificar'))
      ?'Algunos cierres de equipamiento no pudieron verificarse. Pulsa Actualizar para reintentar.':'';
    render();
    return true;
  } catch(error) {
    if (consulta === consultaPagos && $('coordPagosEstado')) $('coordPagosEstado').textContent = error.message;
    return false;
  }
}
// Reporte administrativo de solo lectura; no genera una orden bancaria ni modifica lotes.
const nombresFiltroReporte={'':'Todos',pendiente:'Pendientes de pago',exportado:'Pagos por confirmar',pagado:'Ya pagados',equipo_aprobado:'Pendientes de pago · equipamiento aprobado',equipo_pendiente:'Pendientes de pago · equipamiento pendiente'};
const estadosReportePago={por_revisar:'LISTO PARA REVISAR',postergado:'PENDIENTE DE EXPORTAR',exportado:'EXPORTADO · PENDIENTE DE CONFIRMACIÓN',pagado:'PAGADO'};
const funcionesReporte={coordinador_general:'COORDINADOR GENERAL',asistente_general:'ASISTENTE DE COORDINACIÓN GENERAL',monitor:'MONITOR DE ENTRETENIMIENTO'};
function construirReportePago(personas,viajes,asignaciones,ano,valor,obtenerPago){
 const filas=[];
 for(const c of personas){
  const grupos=viajes.filter(g=>g.asignaciones.has(c.id));
  const operativas=asignaciones.filter(o=>o.coordinadorId===c.id&&Number(o.anoViaje)===ano);
  let encontrados=0;
  const agregar=(tipo,item,asignacion,pago)=>{
   if(valor&&(!pago||!coincidePagoConFiltro(pago,valor)))return;
   if(!valor&&tipo==='operativa'&&(item.activo===false||item.archivada)&&pago?.estado!=='pagado')return;
   const grupo=tipo==='grupo';
   const registro={
    'Coordinador':U(c.nombre),'ID coordinador':String(c.id),'Tipo':grupo?'VIAJE':tipo==='operativa'?'ASIGNACIÓN OPERATIVA':'SIN ASIGNACIÓN',
    'Grupo / asignación':grupo?tripTitle(item):tipo==='operativa'?(funcionesReporte[item.funcion]||U(item.funcion||'ASIGNACIÓN OPERATIVA')):'',
    'ID grupo / asignación':String(item?.id||''),'Negocio':grupo?String(item.numeroNegocio||''):'',
    'Destino':U(item?.destino||item?.destinoPrincipal||''),'Fecha inicio':iso(item?.fechaInicio||item?.inicio),'Fecha término':iso(item?.fechaFin||item?.fin),
    'Estado asignación':grupo?(asignacion?.confirmado?'CONFIRMADO':'PLANIFICADO')+' · '+U(asignacion?.estadoCoord||'PENDIENTE'):tipo==='operativa'?(item.activo===false||item.archivada?'INACTIVA':'ACTIVA'):'',
    'Estado de pago':pago?(estadosReportePago[pago.estado]||U(pago.estado)):'SIN ESTADO DE PAGO',
    'Equipamiento':grupo&&pendientePago(pago)?etiquetaEquipo(pago.equipamientoEstado).label:tipo==='operativa'?'NO APLICA':'NO DISPONIBLE EN ESTE ESTADO DE PAGO',
    'Monto pagado CLP':pago?.estado==='pagado'&&typeof pago.monto==='number'&&Number.isFinite(pago.monto)?pago.monto:null,
    'Monto preparado/exportado CLP':null,'Fecha de pago':pago?.estado==='pagado'?iso(pago.fecha):'',
    'Referencia de pago':pago?.estado==='pagado'?T(pago.referencia):'',
    'Lote de pago':'','Partidas confirmadas':'','Partidas rechazadas':'','Observaciones de revisión':''
   };
   filas.push({registro,grupoId:grupo?String(item.id):'',coordinadorId:String(c.id),estado:pago?.estado||''});
   encontrados++;
  };
  for(const g of grupos)agregar('grupo',g,g.asignaciones.get(c.id),obtenerPago(c,g.id,'grupo'));
  for(const o of operativas)agregar('operativa',o,null,obtenerPago(c,o.id,'operativa'));
  if(!valor&&!encontrados)agregar('sin_asignacion',{},null,null);
 }
 return filas;
}
async function idRendicionReporte(gid,cid){
 const bytes=new TextEncoder().encode(JSON.stringify([gid,cid]));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function enriquecerReportePago(filas){
 const relevantes=filas.filter(x=>x.grupoId&&['postergado','exportado','pagado'].includes(x.estado));
 if(!relevantes.length)return '';
 try{
  const r=await api('rendicionPagoBandeja');
  if(!Array.isArray(r.filas))throw new Error('Respuesta inválida.');
  const porId=new Map(r.filas.map(x=>[x.id,x]));
  await Promise.all(relevantes.map(async x=>{
   const info=porId.get(await idRendicionReporte(x.grupoId,x.coordinadorId));
   if(!info)return;
   // Si el pago cambió desde la consulta del listado, no mezclar estados ni montos.
   const compatible=x.estado==='pagado'?info.pagado===true:
    x.estado==='exportado'?!!info.loteId&&!info.pagado:!info.loteId&&!info.pagado;
   if(!compatible)return;
   const reg=x.registro;
   if(x.estado!=='pagado'&&typeof info.monto==='number'&&Number.isFinite(info.monto))reg['Monto preparado/exportado CLP']=info.monto;
   reg['Lote de pago']=T(info.loteId);
   reg['Partidas confirmadas']=A(info.confirmadas).map(U).join(' · ');
   reg['Partidas rechazadas']=Object.entries(info.rechazadas||{}).map(([k,v])=>U(k)+(v?' · '+T(v):'')).join(' | ');
  }));
  return '';
 }catch(error){
  return 'No se pudo consultar el detalle de lotes y montos preparados; esos campos pueden estar vacíos.';
 }
}
async function exportarReportePago(){
 if(exportandoReportePago)return;
 if(!puedeGestionarPagos())throw new Error('No tienes permiso para exportar estados de pago.');
 if(state.loading||state.travelError)throw new Error('Espera a que se carguen los viajes antes de exportar.');
 const X=window.XLSX;
 if(!X)throw new Error('No se cargó Excel. Recarga la página.');
 const uid=state.user?.uid,ano=state.ano,valor=filtroPago(),boton=$('coordExportarReportePago');
 exportandoReportePago=true;
 if(boton){boton.disabled=true;boton.textContent='Preparando Excel…';}
 try{
  if(!await cargarEstadosPago())throw new Error('No se pudieron actualizar los estados de pago. Intenta nuevamente.');
  if(uid!==state.user?.uid||ano!==state.ano||valor!==filtroPago()||!puedeGestionarPagos()||state.loading||state.travelError)throw new Error('Cambió el filtro o la sesión. Vuelve a exportar.');
  const filas=construirReportePago(state.filtrados||[],state.viajes,state.asignaciones,ano,valor,estadoPago);
  if(!filas.length)throw new Error('No hay registros para el filtro seleccionado.');
  const avisoDetalle=await enriquecerReportePago(filas);
  if(uid!==state.user?.uid||ano!==state.ano||valor!==filtroPago()||!puedeGestionarPagos()||state.loading||state.travelError)throw new Error('Cambió el filtro o la sesión. Vuelve a exportar.');
  const detalle=filas.map(x=>x.registro);
  const columnas=Object.keys(detalle[0]);
  const hoja=X.utils.json_to_sheet(detalle,{header:columnas});
  hoja['!autofilter']={ref:hoja['!ref']};
  hoja['!cols']=[{wch:34},{wch:29},{wch:24},{wch:44},{wch:23},{wch:12},{wch:20},{wch:15},{wch:15},{wch:28},{wch:34},{wch:47},{wch:20},{wch:28},{wch:15},{wch:35},{wch:38},{wch:30},{wch:50},{wch:45}];
  const contar=(campo)=>{const m=new Map();for(const r of detalle)m.set(r[campo],(m.get(r[campo])||0)+1);return [...m.entries()];};
  const sumar=campo=>detalle.reduce((n,r)=>n+(typeof r[campo]==='number'?r[campo]:0),0);
  const filtro=nombresFiltroReporte[valor]||nombresFiltroReporte.pendiente;
  const resumen=[['REPORTE ADMINISTRATIVO DE COORDINADORES',''],['Filtro',filtro],['Año operativo',ano],['Fecha de exportación',today()],
   ['Coordinadores únicos',new Set(detalle.map(x=>x['ID coordinador'])).size],['Registros',detalle.length],
   ['Total pagado CLP',sumar('Monto pagado CLP')],['Total preparado/exportado CLP (no incluye pagados)',sumar('Monto preparado/exportado CLP')],
   ['Nota','Los montos vacíos no están registrados o no pudieron verificarse; no significan $0. No es un archivo bancario.'],
   ['Detalle adicional',avisoDetalle||'Los lotes se muestran cuando están disponibles.'],[],['ESTADO DE PAGO','REGISTROS'],...contar('Estado de pago'),[],['EQUIPAMIENTO','REGISTROS'],...contar('Equipamiento')];
  const hojaResumen=X.utils.aoa_to_sheet(resumen);hojaResumen['!cols']=[{wch:54},{wch:100}];
  const libro=X.utils.book_new();X.utils.book_append_sheet(libro,hoja,'Detalle');X.utils.book_append_sheet(libro,hojaResumen,'Resumen');
  X.writeFile(libro,'coordinadores_'+(valor||'todos')+'_'+ano+'_'+today()+'.xlsx');
  toast('Excel exportado: '+detalle.length+' registros.'+(avisoDetalle?' '+avisoDetalle:''));
 }finally{
  exportandoReportePago=false;
  if(boton){boton.disabled=!puedeGestionarPagos()||state.loading||!!state.travelError;boton.textContent='Exportar Excel';}
 }
}
// Separa el estado de pago del filtro de equipamiento sin cambiar la lógica de filtrado.
const filtrosEquipoPago=new Set(['equipo_aprobado','equipo_pendiente']);
function pagoPrincipal(valor){
 return filtrosEquipoPago.has(valor)?'pendiente':valor==='pagado'||valor==='exportado'||!valor?valor:'pendiente';
}
function instalarBarraPagos(){
 const cont=$('coordFiltroPagos'),control=$('coordSoloPagos');
 if(!cont||!control||cont.querySelector('[data-cc-pago-barra]'))return;
 const opciones=[['','Todos'],['pendiente','Pendientes de pago'],['exportado','Pagos por confirmar'],['pagado','Ya pagados']];
 if(control.tagName==='SELECT'){
  for(const [valor,titulo] of [...opciones,['equipo_aprobado','Equipamiento aprobado'],['equipo_pendiente','Equipamiento pendiente']]){
   if(![...control.options].some(o=>o.value===valor))control.add(new Option(titulo,valor));
  }
 }
 // Sustituye solo los botones anteriores, preservando el control de valor y demás contenido.
 for(const anterior of cont.querySelectorAll('[data-pago-filtro]'))anterior.remove();
 const barra=node('div',{class:'cc-pay-tabs-v42','data-cc-pago-barra':'true',role:'group','aria-label':'Estado del pago'});
 for(const [valor,titulo]of opciones){
  const b=node('button',{type:'button',class:'cc-pay-tab-v42',text:titulo,'data-pago-filtro':valor,'aria-pressed':'false'});
  barra.append(b);
 }
 const selector=node('select',{id:'coordFiltroEquipoPago','aria-label':'Estado del equipamiento'});
 selector.append(new Option('Todos',''),new Option('Aprobado','equipo_aprobado'),new Option('Pendiente','equipo_pendiente'));
 const sub=node('div',{id:'coordFiltroEquipoFila',class:'cc-pay-sub-v42',hidden:true},
  node('label',{htmlFor:'coordFiltroEquipoPago',text:'Equipamiento'}),selector);
 const reporte=node('button',{id:'coordExportarReportePago',type:'button',class:'cc-pay-report-v43',text:'Exportar Excel',title:'Descargar reporte del filtro actual (no genera pagos)'});
 reporte.addEventListener('click',()=>exportarReportePago().catch(e=>notice($('status'),e.message,'error')));
 const acciones=node('div',{class:'cc-pay-acciones-v43'},barra,reporte);
 cont.classList.add('cc-pay-filtros-v42');
 cont.append(acciones,sub);
 if(!$('ccPagoEstilosV42')){
  const estilo=node('style',{id:'ccPagoEstilosV42',text:`
#coordFiltroPagos.cc-pay-filtros-v42{display:flex!important;flex-direction:column!important;align-items:flex-start!important;justify-content:flex-start!important;gap:8px!important;width:100%!important;max-width:100%!important;box-sizing:border-box!important;margin:10px 0!important;}
#coordFiltroPagos .cc-pay-acciones-v43{display:flex!important;align-items:center!important;justify-content:space-between!important;flex-wrap:wrap!important;gap:8px!important;width:100%!important;max-width:100%!important;}
#coordFiltroPagos .cc-pay-report-v43{display:inline-flex!important;align-items:center!important;width:auto!important;min-height:32px!important;margin:0!important;padding:7px 12px!important;border:1px solid #9dc9b0!important;border-radius:7px!important;background:#eef8f1!important;color:#166534!important;font:inherit!important;font-size:12px!important;font-weight:600!important;cursor:pointer!important;white-space:nowrap!important;}
#coordFiltroPagos .cc-pay-report-v43:disabled{opacity:.5!important;cursor:not-allowed!important;}
#coordFiltroPagos .cc-pay-report-v43[hidden]{display:none!important;}
#coordFiltroPagos .cc-pay-tabs-v42{display:flex!important;align-items:center!important;justify-content:flex-start!important;flex-wrap:wrap!important;gap:6px!important;max-width:100%!important;}
#coordFiltroPagos .cc-pay-tab-v42{appearance:none!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:auto!important;min-width:0!important;max-width:100%!important;height:auto!important;min-height:32px!important;margin:0!important;padding:7px 12px!important;box-sizing:border-box!important;border:1px solid #d7dfe8!important;border-radius:7px!important;background:#fff!important;color:#26354a!important;font:inherit!important;font-size:12px!important;font-weight:500!important;line-height:1.25!important;white-space:normal!important;box-shadow:none!important;cursor:pointer!important;}
#coordFiltroPagos .cc-pay-tab-v42:hover:not(:disabled){background:#edf2f8!important;border-color:#a8b6c8!important;}
#coordFiltroPagos .cc-pay-tab-v42[aria-pressed="true"]{background:#20284b!important;border-color:#20284b!important;color:#fff!important;font-weight:600!important;}
#coordFiltroPagos .cc-pay-tab-v42:disabled{opacity:.5!important;cursor:not-allowed!important;}
#coordFiltroPagos .cc-pay-sub-v42{display:flex!important;align-items:center!important;justify-content:flex-start!important;flex-wrap:wrap!important;gap:8px!important;background:#fff!important;border:1px solid #dce4ed!important;border-radius:7px!important;padding:6px 10px!important;box-sizing:border-box!important;max-width:100%!important;}
#coordFiltroPagos .cc-pay-sub-v42[hidden]{display:none!important;}
#coordFiltroPagos .cc-pay-sub-v42 label{display:block!important;width:auto!important;margin:0!important;color:#475569!important;font-size:12px!important;font-weight:600!important;white-space:nowrap!important;}
#coordFiltroPagos .cc-pay-sub-v42 select{display:block!important;width:auto!important;min-width:118px!important;max-width:100%!important;margin:0!important;padding:5px 8px!important;min-height:29px!important;box-sizing:border-box!important;border:1px solid #cbd5e1!important;border-radius:5px!important;background:#fff!important;color:#26354a!important;font:inherit!important;font-size:12px!important;}
#coordFiltroPagos .cc-pay-tab-v42:focus-visible,#coordFiltroPagos .cc-pay-sub-v42 select:focus-visible{outline:2px solid #0d9488!important;outline-offset:2px!important;}
`});
  document.head.append(estilo);
 }
 barra.addEventListener('click',event=>{
  const b=event.target.closest('[data-pago-filtro]');
  if(!b||b.disabled||!barra.contains(b))return;
  control.value=b.dataset.pagoFiltro;
  render();
 });
 selector.addEventListener('change',()=>{control.value=selector.value||'pendiente';render();});
}
function prepararFiltroPagos() {
  const activo = puedeGestionarPagos();
  $('pagosPendientesExportar').hidden = !activo;
  $('lotesPago').hidden = !activo;
  const clave = activo ? state.user?.uid + ':' + (state.operador?.expires || '') : '';
  if (claveSesionPago !== clave) {
    claveSesionPago = clave;
    estadosPago = [];
    if (activo) void cargarEstadosPago();
  }
  if (!activo) {
    if ($('coordSoloPagos')) $('coordSoloPagos').value = '';
    if ($('coordPagosEstado')) $('coordPagosEstado').textContent = state.operador
      ? 'Tu operador está activo. Los filtros de pago requieren permisos de Administración.'
      : 'Activa tu operador. Los filtros de pago requieren permisos de Administración.';
  }
  const valor=filtroPago(),principal=pagoPrincipal(valor);
  for (const opcion of ($('coordFiltroPagos')?.querySelectorAll('[data-pago-filtro]') || [])) {
    opcion.disabled = !activo && Boolean(opcion.dataset.pagoFiltro);
    opcion.setAttribute('aria-pressed', String(opcion.dataset.pagoFiltro === principal));
  }
  const botonReporte=$('coordExportarReportePago');
  if(botonReporte){botonReporte.hidden=!activo;botonReporte.disabled=!activo||exportandoReportePago||state.loading||!!state.travelError;}
  const filaEquipo=$('coordFiltroEquipoFila'),selectorEquipo=$('coordFiltroEquipoPago');
  if(filaEquipo)filaEquipo.hidden=!activo||principal!=='pendiente';
  if(selectorEquipo){
   selectorEquipo.disabled=!activo||principal!=='pendiente';
   selectorEquipo.value=filtrosEquipoPago.has(valor)?valor:'';
  }
}
function render(){if(!state.user||!$('cards'))return;prepararFiltroPagos();$('period').textContent=`Período: 01 MARZO ${state.ano} a 01 MARZO ${state.ano+1} (fecha final excluida)`;const filtro=norm($('coordBuscar').value),all=$('showAll').checked;const visibles=filtros.filtrar(state.personas.filter(c=>all||state.travelError||state.loading||operacion.activo(c)||
   (!!filtroPago()&&pagosDelAno(c).some(coincideFiltroPago))),$('coordBuscar').value)
 .filter(c=>!filtroPago()||pagosDelAno(c).some(coincideFiltroPago))
 .sort((a,b)=>U(a.nombre).localeCompare(U(b.nombre),'es'));
 state.filtrados=visibles;filtros.pintar();$('cards').replaceChildren();$('count').textContent=`${visibles.length} coordinadores${all||state.travelError||state.loading?' del catálogo':' del año seleccionado'}`;
 for(const c of visibles){const card=node('article',{class:'person'}),photo=node('div',{class:'thumb'});if(/^https:\/\//i.test(c.fotoURL||'')){const img=node('img',{src:c.fotoURL,alt:U(c.nombre),loading:'lazy'});img.onerror=()=>photo.replaceChildren(text('span','Sin foto'));photo.append(img);}else photo.append(text('span','Sin foto'));const info=node('div',{class:'person-info'},text('strong',U(c.nombre)));
  card.append(node('div',{class:'person-top'},photo,info,button('Ver ficha',()=>verDatos(c),'small')));
  const agenda=node('div',{class:'agenda'},text('h3','Viajes y asignaciones'));const gs=state.viajes.filter(g=>g.asignaciones.has(c.id));if(state.loading)agenda.append(text('p','Cargando viajes…','mini'));else if(state.travelError)agenda.append(text('p','Viajes sin verificar.','mini'));else if(!gs.length)agenda.append(text('p','Sin viajes asignados registrados.','mini'));else gs.forEach(g=>{
    const pago=estadoPago(c,g.id,'grupo');
    const equipo=puedeGestionarPagos()&&pendientePago(pago)?(pago.equipamientoEstado||'sin_verificar'):'';
    const viaje=tripNode(g,g.asignaciones.get(c.id),equipo);
    if(pago && puedeGestionarPagos()){
      const exportado=pago.estado==='exportado', pagado=pago.estado==='pagado';
      viaje.classList.add(pagado?'trip-pago-pagado':exportado?'trip-pago-exportado':'trip-pago-listo');
      const acciones=node('div',{class:'cc-trip-actions'},
        text('span',pagado?'Pagado'+resumenPago(pago):
          exportado?'Exportado · pendiente de confirmación':
          pago.estado==='postergado'?'Pendiente de exportar':'Listo para pagar','pill '+(exportado?'warn':'ok')));
      if(pagado||exportado)acciones.append(button(pagado?'Ver pago':'Confirmar',
        ()=>abrirPagoGrupo(c,[g],gs,pagado?'consulta':'confirmar'),'small'));
      else if(pendientePago(pago))acciones.append(button('Revisar pago',
        ()=>abrirPagoGrupo(c,[g],gs),'small cc-pay-primary'));
      viaje.append(acciones);
    }
    agenda.append(viaje);
  });
  const asignaciones=operacion.agenda(c);
  if(puedeGestionarPagos()){
    // agenda() genera una tarjeta por cada asignación activa, en el mismo orden.
    const activas=operacion.operativas(c);
    for(const a of state.asignaciones.filter(x=>x.coordinadorId===c.id&&Number(x.anoViaje)===state.ano)){
      const pago=estadoPago(c,a.id,'operativa');
      if(pago?.estado!=='pagado')continue;
      const fila=asignaciones.children[activas.findIndex(x=>x.id===a.id)]||
        node('div',{class:'op-box'},text('strong',a.destino||'Asignación operativa'),
          text('p',fecha(a.inicio)+' a '+fecha(a.fin)));
      if(!fila.parentNode)asignaciones.append(fila);
      fila.classList.add('trip-pago-pagado');
      fila.append(text('span','Pagado'+resumenPago(pago),'pill ok'),
        button('Ver pago registrado',()=>verPagoAsignacion(pago),'small blue'));
    }
  }
  agenda.append(asignaciones,filtros.tarjeta(c));
  const docs=c.documentosControl||{};
  const faltan=['antecedentes','inhabilidad'].filter(k=>vigente(docs[k]).cls!=='ok').length;
  if(faltan)agenda.append(text('p',faltan===1?'1 certificado obligatorio por revisar':faltan+' certificados obligatorios por revisar','mini'));
  const menu=node('details',{class:'cc-card-menu'},node('summary',{class:'btn small',text:'Más acciones'}),
    node('div',{class:'cc-popover cc-menu'},button('Editar datos',()=>editPerson(c),'small'),
      button('Preparar entrega',()=>prepare(c),'small'),button('Ver viajes anteriores',()=>pastTrips(c),'small')));
  card.append(agenda,node('div',{class:'actions'},button('Documentos y anexos',()=>documents(c),'small'),menu));
  $('cards').append(card);
 }if(!visibles.length&&!state.loading)$('cards').append(text('p','No hay coordinadores para este filtro. Puedes activar «Mostrar todo el catálogo».','notice'));}
async function pastTrips(c){const d=modal('Viajes anteriores · '+U(c.nombre));notice(d._status,'Cargando historial…');try{const snap=await getDocs(query(collection(db,'coordinacion_grupos_resumen'),where('coordinadorIds','array-contains',c.id)));if(!d.open)return;const rows=snap.docs.map(x=>({id:x.id,...x.data()})).filter(g=>Number(g.anoViaje||anoOperativo(iso(g.fechaInicio)))<state.ano).sort((a,b)=>iso(b.fechaInicio).localeCompare(iso(a.fechaInicio)));const anos=[...new Set(rows.map(g=>Number(g.anoViaje||anoOperativo(iso(g.fechaInicio)))))].sort((a,b)=>b-a);for(const ano of anos){d._body.append(text('h3','Año operativo '+ano));rows.filter(g=>Number(g.anoViaje||anoOperativo(iso(g.fechaInicio)))===ano).forEach(g=>d._body.append(tripNode(g)));}notice(d._status,rows.length?`${rows.length} viajes registrados. Son las mismas asignaciones históricas que consulta coordinadores.js.`:'Sin viajes anteriores registrados.');}catch(e){notice(d._status,e.message,'error');}}
function latest(cid){return state.personas.find(c=>c.id===cid);}
const TALLAS_POLERA=['XS','S','M','L','XL','XXL'];
function bancoFormulario(c){
 const raw=T(c.datosTransferir),guardado={banco:U(c.banco),tipoCuenta:U(c.tipoCuenta),numeroCuenta:T(c.numeroCuenta)};
 const unido=`BANCO: ${guardado.banco} | TIPO DE CUENTA: ${guardado.tipoCuenta} | NUMERO DE CUENTA: ${guardado.numeroCuenta}`;
 if(!raw||U(raw)===U(unido))return {...guardado,pendiente:false};
 const m=/^BANCO:\s*([^|\n]+?)\s*\|\s*TIPO DE CUENTA:\s*([^|\n]+?)\s*\|\s*N[ÚU]MERO DE CUENTA:\s*([^|\n]+?)\s*$/i.exec(raw);
 if(m)return {banco:U(m[1]),tipoCuenta:U(m[2]),numeroCuenta:T(m[3]),pendiente:false};
 return {banco:'',tipoCuenta:'',numeroCuenta:'',pendiente:!!raw};
}
const PERSON_FIELDS=[
 ['nombre','Nombre','text'],['rut','RUT','text'],['fechaNacimiento','Fecha de nacimiento','date'],
 ['telefono','Teléfono','tel'],['correo','Correo','email'],
 ['direccion','Dirección','text'],['ciudadResidencia','Ciudad de residencia','text'],
 ['celularMarcaModelo','Marca y modelo del celular','text'],
 ['tallaPolera','Talla de polera','talla'],['sexo','Dato para conteos de hoteles','sexo'],
 ['notas','Información adicional','textarea']
];
function editPerson(c){
 const d=modal('Editar datos · '+U(c.nombre)),form=node('form'),grid=node('div',{class:'formgrid'}),inputs={},requestId=uuid(),before={};
 for(const[k,label,type]of PERSON_FIELDS){
  const val=c[k]??'';before[k]=val;
  const attrs=type==='sexo'?{options:[['sin_informar','Sin informar'],['hombre','Hombre'],['mujer','Mujer']]}:
    type==='talla'?{options:[['','Sin informar'],...TALLAS_POLERA.map(t=>[t,t])]}:
    type==='textarea'?{multiline:true}:{type,required:k==='nombre'};
  const f=field(label,attrs,type==='date'?iso(val):type==='sexo'?val||'sin_informar':type==='talla'?U(val):val);
  inputs[k]=f.input;if(type==='textarea')f.wrap.classList.add('wide');grid.append(f.wrap);
  if(type==='talla'&&T(val)&&!TALLAS_POLERA.includes(U(val)))grid.append(text('p','Talla anterior: '+U(val)+'. Selecciona una talla del listado para actualizarla.','mini'));
 }
 const banco=bancoFormulario(c),bancarios=node('div',{class:'formgrid'});
 for(const[k,label]of [['banco','Banco'],['tipoCuenta','Tipo de cuenta'],['numeroCuenta','Número de cuenta']]){
  before[k]=c[k]??'';
  const f=field(label,{type:'text',maxLength:200},banco[k]);
  if(k==='numeroCuenta')f.input.setAttribute('inputmode','text');
  inputs[k]=f.input;bancarios.append(f.wrap);
 }
 before.datosTransferir=c.datosTransferir??'';
 form.append(grid,text('h3','Datos para transferir'),bancarios);
 if(banco.pendiente)form.append(text('p','Datos bancarios actuales (se conservarán mientras no cambies los tres campos):','mini'),text('pre',T(c.datosTransferir),'historypre'),text('p','El texto anterior no tiene un formato que permita separarlo con certeza. Completa banco, tipo y número de cuenta si quieres actualizarlo.','notice warn'));
 else form.append(text('p','Banco, tipo y número de cuenta se guardan juntos en el mismo campo que utiliza Gestionar coordinadores. El número se guarda como texto para conservar sus ceros iniciales.','mini'));
 formSave(d,form,async()=>{
  const valores=Object.fromEntries(Object.entries(inputs).map(([k,input])=>[k,upperValue(input)]));
  const bancoEditado=['banco','tipoCuenta','numeroCuenta'].some(k=>T(valores[k])!==T(banco[k]));
  if(bancoEditado){const n=['banco','tipoCuenta','numeroCuenta'].filter(k=>T(valores[k])).length;if(n!==0&&n!==3)throw new Error('Completa banco, tipo de cuenta y número de cuenta, o deja los tres vacíos.');}
  await api('savePerson',{coordinadorId:c.id,valores,antes:before,bancoEditado},requestId);
 });
 d._body.append(form,text('h2','Foto y documentos'));
 const media=node('div');d._body.append(media);function renderMedia(){const current=latest(c.id)||c;media.replaceChildren();const photo=node('div',{class:'doccard'},text('h3','Foto del coordinador'));if(current.fotoURL)photo.append(node('img',{src:current.fotoURL,alt:'Foto de '+U(current.nombre)}));photo.append(button('Cargar o cambiar foto',()=>uploadAsset(current,'foto',renderMedia)));media.append(photo);
  const labels={antecedentes:'Certificado de antecedentes',inhabilidad:'Certificado de inhabilidad para trabajar con menores',primerosAuxilios:'Certificado de primeros auxilios',carnetAnverso:'Carnet · anverso',carnetReverso:'Carnet · reverso'};
  for(const[tipo,label]of Object.entries(labels)){const meta=current.documentosControl?.[tipo],s=vigente(meta),box=node('div',{class:'doccard'},text('h3',label),text('span',s.label,'pill '+s.cls));if(meta?.ruta)box.append(text('p',`${meta.nombre||'Archivo cargado'}${meta.emision?' · Emitido '+fecha(meta.emision):''}${meta.vence?' · Vence / renovar '+fecha(meta.vence):''}`,'mini'),button('Ver archivo',()=>viewAsset(current.id,tipo)));
   box.append(node('div',{class:'row'},button(tipo.startsWith('carnet')?'Cargar y ajustar imagen':'Cargar / actualizar certificado',()=>tipo.startsWith('carnet')?pickCarnet(current,tipo,renderMedia):uploadAsset(current,tipo,renderMedia))));media.append(box);
  }media.append(text('p','La vigencia se controla según las fechas ingresadas. El aviso «Por vencer» aparece durante los últimos 30 días.','mini'));}
 renderMedia();const stop=onSnapshot(doc(db,'coordinadores',c.id),snap=>{if(snap.exists()){const i=state.personas.findIndex(p=>p.id===c.id);if(i>=0)state.personas[i]={id:c.id,...snap.data()};renderMedia();}},e=>notice(d._status,e.message,'error'));d._cleanup=stop;
}
async function fileData(file,max=10*1024*1024){if(!file||file.size>max)throw new Error(`Selecciona un archivo de hasta ${Math.round(max/1024/1024)} MB.`);const base64=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(new Error('No se pudo leer el archivo.'));r.readAsDataURL(file);});return {nombre:file.name,mime:file.type,base64};}
function blobFrom(data){const bytes=Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0));return new Blob([bytes],{type:data.mime});}
async function showFile(data,title){const blob=blobFrom(data),url=URL.createObjectURL(blob),d=modal(title);d._cleanup=()=>URL.revokeObjectURL(url);if(data.mime.startsWith('image/'))d._body.append(node('img',{src:url,alt:title,style:'max-width:100%;max-height:65vh;display:block;margin:auto'}));else d._body.append(node('iframe',{src:url,title,style:'width:100%;height:65vh;border:0'}));d._body.append(node('p',{},node('a',{href:url,target:'_blank',rel:'noopener noreferrer',text:'Abrir archivo en otra pestaña'})));}
async function viewAsset(cid,tipo){const data=await api('fileRead',{coordinadorId:cid,tipo});await showFile(data,'Documento del coordinador');}
function uploadAsset(c,tipo,onSaved){requireOperator();const d=modal(tipo==='foto'?'Cargar foto':'Cargar certificado',{wide:false}),form=node('form'),actual=c.documentosControl?.[tipo]||{},requestId=uuid();const file=field('Archivo'+(actual.ruta?' (opcional si solo cambias las fechas)':''),{type:'file',accept:tipo==='foto'?'image/jpeg,image/png,image/webp':'application/pdf,image/jpeg,image/png,image/webp',required:tipo==='foto'||!actual.ruta});form.append(file.wrap);let emision,vence;if(tipo!=='foto'){emision=field('Fecha de emisión',{type:'date',required:true},actual.emision);vence=field('Fecha de vencimiento o próxima renovación',{type:'date',required:true},actual.vence);form.append(node('div',{class:'formgrid'},emision.wrap,vence.wrap));}formSave(d,form,async()=>{const f=file.input.files[0];const data={coordinadorId:c.id,tipo,emision:emision?.input.value||'',vence:vence?.input.value||'',antesRuta:tipo==='foto'?c.fotoPath||'':actual.ruta||''};if(f)data.archivo=await fileData(f,tipo==='foto'?5*1024*1024:10*1024*1024);await api('assetSave',data,requestId);await refreshPerson(c.id);onSaved?.();});d._body.append(form,text('p',tipo==='foto'?'JPG, PNG o WEBP de hasta 5 MB.':'PDF, JPG, PNG o WEBP de hasta 10 MB.','mini'));}
async function refreshPerson(cid){const snap=await getDoc(doc(db,'coordinadores',cid));if(snap.exists()){const i=state.personas.findIndex(c=>c.id===cid);if(i>=0)state.personas[i]={id:cid,...snap.data()};render();}}
function pickCarnet(c,tipo,onSaved){requireOperator();const picker=node('input',{type:'file',accept:'image/jpeg,image/png,image/webp'});picker.onchange=async()=>{const file=picker.files[0];if(!file)return;try{if(file.size>12*1024*1024)throw new Error('Selecciona una imagen de hasta 12 MB.');const url=URL.createObjectURL(file),img=new Image();try{await new Promise((ok,fail)=>{img.onload=ok;img.onerror=()=>fail(new Error('No se pudo abrir la imagen.'));img.src=url;});}finally{URL.revokeObjectURL(url);}cropCarnet(c,tipo,img,onSaved);}catch(e){notice($('status'),e.message,'error');}};picker.click();}
function cropCarnet(c,tipo,img,onSaved){const d=modal('Ajustar carnet · '+(tipo==='carnetAnverso'?'anverso':'reverso')),canvas=node('canvas',{width:856,height:540,class:'cropcanvas'}),ctx=canvas.getContext('2d');const form=node('form'),requestId=uuid(),controls=node('div',{class:'formgrid'});let angle=0,x=0,y=0,zoom=1,drag=null;
 const z=field('Acercar / alejar',{type:'range',min:.2,max:4,step:.01},1),brightness=field('Brillo',{type:'range',min:50,max:150,step:1},100),contrast=field('Contraste',{type:'range',min:50,max:160,step:1},100),expires=field('Fecha de vencimiento del carnet',{type:'date',required:true},c.carnetVence||c.documentosControl?.[tipo]?.vence||'');
 function draw(){ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#fff';ctx.fillRect(0,0,856,540);ctx.save();ctx.translate(428+x,270+y);ctx.rotate(angle*Math.PI/180);const swapped=Math.abs(angle/90)%2===1;const base=Math.min(856/(swapped?img.height:img.width),540/(swapped?img.width:img.height));ctx.filter=`brightness(${brightness.input.value}%) contrast(${contrast.input.value}%)`;ctx.scale(base*zoom,base*zoom);ctx.drawImage(img,-img.width/2,-img.height/2);ctx.restore();}
 for(const f of[z,brightness,contrast]){f.input.oninput=()=>{zoom=Number(z.input.value);draw();};controls.append(f.wrap);}controls.append(expires.wrap);
 canvas.onpointerdown=e=>{drag={id:e.pointerId,x:e.clientX,y:e.clientY,ox:x,oy:y};canvas.setPointerCapture(e.pointerId);};canvas.onpointermove=e=>{if(!drag||e.pointerId!==drag.id)return;const r=canvas.getBoundingClientRect();x=drag.ox+(e.clientX-drag.x)*856/r.width;y=drag.oy+(e.clientY-drag.y)*540/r.height;draw();};canvas.onpointerup=canvas.onpointercancel=()=>{drag=null;};
 form.append(text('p','Arrastra para centrar la imagen. Ajusta el tamaño, giro, brillo y contraste. El marco será la imagen que se guardará.','mini'),canvas,node('div',{class:'row toolbar'},button('Girar 90°',()=>{angle=(angle+90)%360;draw();}),button('Centrar',()=>{x=0;y=0;draw();}),button('Restablecer',()=>{angle=x=y=0;zoom=1;z.input.value=1;brightness.input.value=contrast.input.value=100;draw();})),controls);
 formSave(d,form,async()=>{draw();let quality=.88,dataURL=canvas.toDataURL('image/jpeg',quality);while(atob(dataURL.split(',')[1]).length>175000&&quality>.35){quality-=.1;dataURL=canvas.toDataURL('image/jpeg',quality);}if(atob(dataURL.split(',')[1]).length>175000)throw new Error('La imagen aún es muy grande. Prueba con una foto más simple.');await api('assetSave',{coordinadorId:c.id,tipo,vence:expires.input.value,antesRuta:c.documentosControl?.[tipo]?.ruta||'',archivo:{nombre:tipo+'.jpg',mime:'image/jpeg',base64:dataURL.split(',')[1]}},requestId);await refreshPerson(c.id);onSaved?.();},'Guardar imagen ajustada');d._body.append(form);draw();}
function inventory(){return operacion.inventario();}
async function prepare(c){return operacion.preparar(c);}
function entregaAno(e){if(e.anoViaje)return Number(e.anoViaje);return anoOperativo(iso(A(e.viajes)[0]?.inicio)||today());}
function tablaEquipamiento(e){
 const table=node('table',{class:'equipment-table'}),head=node('tr');for(const x of ['Artículo','Talla','Cantidad','Valor unitario','Total','Devolución','Estado'])head.append(text('th',x));table.append(node('thead',{},head));const body=node('tbody');let total=0;
 for(const[i,l]of A(e.lineas).entries()){if(l.rectificacion)continue;const valor=Number(l.valor||0),subtotal=valor*l.cantidad;total+=subtotal;const estado=e.estado==='preparada'?'Por entregar':l.cortesia?'Cortesía':e.revisionDevolucion?`${e.devolucionAprobados?.[i]||0} aprobadas · ${e.devolucionObservados?.[i]||0} observadas · ${e.devolucionRechazados?.[i]||0} rechazadas · ${l.cantidad-(l.devuelto||0)} no recibidas`:`${l.devuelto||0} recibidas · ${l.cantidad-(l.devuelto||0)} pendientes`;body.append(node('tr',{},...[(l.nombre||'').toUpperCase(),l.talla||'—',l.cantidad,'$'+valor.toLocaleString('es-CL'),'$'+subtotal.toLocaleString('es-CL'),l.cortesia?'No · cortesía':'Sí',estado].map(x=>text('td',x))));}
 table.append(body,node('tfoot',{},node('tr',{},node('td',{colSpan:4,text:'Total valorizado'}),text('td','$'+total.toLocaleString('es-CL')),node('td',{colSpan:2,text:''}))));return node('div',{class:'tablescroll'},table);
}
async function descargarWord(tipo,documentoId,coordinadorId){requireOperator();const r=await api('documentWord',{tipo,documentoId,coordinadorId});if(r.advertencia&&!confirm(r.advertencia+' ¿Descargar el texto base?'))return;const bytes=Uint8Array.from(atob(r.base64),x=>x.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:r.mime})),a=node('a',{href:url,download:r.nombre});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function rectificarEntrega(c,e) {
 requireOperator();
 const d=modal('Rectificar entrega · '+U(c.nombre)),f=node('form');
 const motivo=field('Motivo de rectificación',{required:true,multiline:true,maxLength:1000});
 const checks=[];
 f.append(text('p','Selecciona solo las líneas nuevas que nunca se entregaron físicamente. El equipo en continuidad se conserva.','notice'));
 for(const [i,l] of A(e.lineas).entries()){
  if(l.rectificacion||!l.cantidad)continue;
  const cb=node('input',{type:'checkbox'});
  checks.push({cb,i});
  f.append(node('p',{},node('label',{},cb,' '+l.nombre+' · '+(l.talla||'Sin talla')+' · '+l.cantidad)));
 }
 f.append(motivo.wrap);
 formSave(d,f,async()=>{
  const lineas=checks.filter(x=>x.cb.checked).map(x=>x.i);
  if(!lineas.length)throw new Error('Selecciona las líneas duplicadas.');
  if(!confirm('¿Confirmas que las líneas seleccionadas no se entregaron físicamente?'))throw new Error('Rectificación cancelada.');
  await api('rectificarLineasEntrega',{entregaId:e.id,coordinadorId:c.id,lineas,motivo:motivo.input.value,confirmarSinEntrega:true});
 },'Guardar rectificación');
 d._body.append(f);
}
function destinosContinuidad(c,e){
 const enlaces=A(e.continuidades).filter(x=>x.confirmadaEn);
 const cubiertos=[...A(e.viajes),...enlaces.flatMap(x=>A(x.viajes))];
 const fin=cubiertos.map(v=>iso(v.fin)).sort().at(-1);
 if(!fin || cubiertos.some(v=>!iso(v.fin)))return [];
 return state.viajes.filter(g=>g.asignaciones.has(c.id) && iso(g.fechaInicio)>fin)
   .sort((a,b)=>iso(a.fechaInicio).localeCompare(iso(b.fechaInicio)));
}
function continuarSaldoAnexo(c,e,destinos){
 requireOperator();
 const d=modal('Continúa con todo el equipo',{wide:false}), f=node('form'),requestId=uuid();
 const destino=field('Próximo viaje',{required:true,options:destinos.map(g=>[
   g.id,tripTitle(g)+' · '+fecha(g.fechaInicio)
 ])},destinos[0].id);
 f.append(text('p','Se asociará el saldo que sigue en poder del coordinador con el viaje seleccionado. El folio firmado se conserva.'),destino.wrap);
 formSave(d,f,async()=>{
   const r=await api('continuarSaldoAnexo',{
     coordinadorId:c.id,entregaId:e.id,anoViaje:state.ano,viajeId:destino.input.value
   },requestId);
   toast('Continuidad registrada · '+r.unidades+' unidades.');
 },'Confirmar continuidad');
 d._body.append(f);
}
function documents(c,focusId=''){
 const d=modal('Documentos y anexos · '+U(c.nombre)),top=panelContratos(c),year=field('Año operativo · contratos y anexos',{options:[...$('coordAno').options].map(x=>[x.value,x.textContent])},String(state.ano)),list=node('div');
 year.input.onchange=async()=>{const ano=Number(year.input.value);d.close();state.ano=ano;$('coordAno').value=String(ano);await loadYear();if(!state.travelError)documents(latest(c.id)||c);};
 const estadoCierre=node('div',{class:'delivery'});
 const historial=node('details',{},text('summary','Anexos individuales y movimientos de Bodega · historial'),list);
 historial.open=!!focusId;
 const editarCierre=button('Confirmar devolución del coordinador',()=>documentosNuevos.revisarGeneral(latest(c.id)||c,async()=>{await cargarCierre();if(puedeGestionarPagos())await cargarEstadosPago();}),'primary');
 let cierreGeneral=null,turnoCierre=0;
 async function cargarCierre(){
  const turno=++turnoCierre;
  try{
   const {cierre}=await api('returnReviewRead',{coordinadorId:c.id,alcance:'coordinador'});
   if(!d.open||turno!==turnoCierre)return;
   cierreGeneral=cierre;
   const estado=({todo:'Devolución completa',faltantes:'Revisión con excepciones',continua:'En continuidad'})[cierre.estado]||'Sin revisión general';
   estadoCierre.replaceChildren(text('h3','Custodia del coordinador · '+estado),text('p',cierre.vigente?'Cierre vigente':'Requiere confirmación general','mini'));
   editarCierre.textContent=cierre.vigente?'Editar cierre de equipamiento':'Confirmar devolución del coordinador';
   if(cierre.vigente&&cierre.estado==='todo'){
    estadoCierre.append(text('p','Todos los viajes regularizados. No se requieren devoluciones individuales para el pago.'),text('p','Implementos pendientes: 0 · Descuento por equipamiento: $0','pill ok'));
    renderDeliveries();return;
   }
   if(cierre.vigente&&cierre.estado==='faltantes')estadoCierre.append(text('p','El resto del equipamiento se considera devuelto. Solo se revisan las excepciones.'));
   if(!cierre.vigente)estadoCierre.append(text('p','Primero confirma si devolvió todo el equipamiento.'));
   const pendientes=cierre.filas.filter(l=>l.estado==='pendiente'||l.estado==='descontar'&&!l.bloqueada);
   if(!pendientes.length&&cierre.vigente)estadoCierre.append(text('p','Sin implementos pendientes de resolución.','mini'));
   for(const l of pendientes)estadoCierre.append(text('p',l.articulo+' · '+l.cantidad+' · '+(l.estado==='pendiente'?'Pendiente sin descuento':'Descuento asignado al grupo '+l.grupoCargo)));
   renderDeliveries();
  }catch(e){if(d.open&&turno===turnoCierre){cierreGeneral=null;estadoCierre.replaceChildren(text('p','No se pudo consultar el cierre general: '+e.message,'mini'));renderDeliveries();}}
 }
 d._body.append(year.wrap,top,text('h2','Anexo 1 · Equipamiento y devolución'),estadoCierre,node('div',{class:'row'},editarCierre,button('Preparar entrega',()=>prepare(latest(c.id)||c)),button('Correos enviados',()=>documentosNuevos.correos(c,'equipamiento'))),historial,documentosNuevos.panel(c));
 const renderDeliveries=()=>{
  list.replaceChildren();const rows=state.entregas.filter(e=>e.coordinadorId===c.id&&entregaAno(e)===state.ano).sort((a,b)=>(b.creado?.seconds||0)-(a.creado?.seconds||0));historial.querySelector('summary').textContent='Anexos individuales y movimientos de Bodega · '+rows.length+' folio(s)'+(rows.some(e=>e.estado==='preparada')?' · '+rows.filter(e=>e.estado==='preparada').length+' entrega(s) preparada(s)':'');if(!rows.length)list.append(text('p','Sin entregas registradas.','mini'));
  for(const e of rows){const box=node('section',{class:'delivery'});box.id='entrega-'+e.id;const estado=e.estado==='eliminando'?'Limpieza pendiente':e.estado==='preparada'?'Preparada':cierreGeneral?.vigente&&e.estado==='entregada'&&cierreGeneral.estado==='todo'?'Regularizada por cierre general':cierreGeneral?.vigente&&e.estado==='entregada'&&cierreGeneral.estado==='faltantes'?'Custodia revisada · ver excepciones generales':e.revisionDevolucion?(e.devolucionEstado==='en_revision'?'Devolución en revisión':'Devolución revisada'):'Entregada';box.append(text('h3',estado),text('p',`Folio ${e.id} · Año ${entregaAno(e)} · Devolución ${fecha(e.plazoOperativo||e.plazo)}`,'mini'));A(e.viajes).forEach(g=>box.append(text('p',`${tripTitle(g)} · ${fecha(g.inicio)} a ${fecha(g.fin)}`,'mini')));if(cierreGeneral?.vigente&&e.estado==='entregada')box.append(text('p','Detalle histórico físico del folio; no determina el saldo de custodia ni bloquea el pago.','mini'));
   box.append(continuidadNode(e),tablaEquipamiento(e));if(A(e.continuidades).length)box.append(text('p','Continúa en '+e.continuidades.length+' viaje(s) / anexo(s) posteriores. Fecha operativa de devolución: '+fecha(e.plazoOperativo||e.plazo)+'. El anexo firmado original se conserva.','mini'));
   if(e.origen==='continuidad_anexo'){
    box.append(text('p','Continuidad confirmada · los artículos conservan el folio firmado de origen.','pill ok'));
    list.append(box);
    continue;
   }
   if(e.estado==='entregada' && (e.firmado||e.respaldoRuta) && A(e.viajes).length>1)
     box.append(text('p','La firma cubre los viajes indicados. El saldo sigue vigente hasta el último viaje cubierto.','mini'));
   if(e.estado!=='eliminando'){
    box.append(text('p',e.respaldoRuta?'Firmado externamente · PDF adjunto vigente':e.firmado?'Firmado por enlace':'Pendiente de firma','pill '+(e.firmado||e.respaldoRuta?'ok':'warn')));
    const actions=node('div',{class:'row'},button('Ver documento vigente',()=>previewAnexo(e)),button('Descargar Word sin firmas',()=>descargarWord('equipamiento',e.id,c.id)),button(e.respaldoRuta?'Reemplazar PDF firmado':'Adjuntar PDF firmado',()=>attachment(e)),button('Ver estado de firma',async()=>{const f=await api('signatureRead',{entregaId:e.id});notice(d._status,f.externo?'Firmado externamente · PDF adjunto vigente':f.firma?'Firmado por enlace el '+fecha(f.firmadoEn)+' a las '+hora(f.firmadoEn):'Pendiente de firma.');}));
    if(!e.respaldoRuta&&!e.firmado){if(e.firmaId)actions.append(button('Copiar enlace',async()=>{const url=new URL('./control-coordinadores.html',location.href);url.hash='firmar-guia='+e.firmaId;await copy(url.href);}));actions.append(button(e.firmaId?'Renovar enlace':'Generar enlace',async()=>{requireOperator();if(e.firmaId&&!confirm('¿Invalidar el enlace anterior y generar uno nuevo por siete días?'))return;await api('renewLink',{coordinadorId:c.id,entregaId:e.id});}));}
    if(e.firmado||e.respaldoRuta)actions.append(button('Descargar PDF firmado',async()=>showFile(await api('documentSignedPDF',{tipo:'equipamiento',documentoId:e.id,coordinadorId:c.id}),'Anexo 1 firmado')));
    actions.append(button('Editar / enviar a firma',()=>edicion.editar('equipamiento',e.id,c.id)),button('Versiones anteriores',()=>edicion.historial('equipamiento',e.id,c.id)));
    if(e.estado==='preparada')actions.append(button(e.lineas.length?'Confirmar entrega física':'Confirmar continuidad',async()=>{requireOperator();if(!confirm(e.lineas.length?'¿Confirmar que entregaste físicamente estos artículos?':'¿Confirmar que el equipo ya en custodia continúa, sin una nueva entrega física?'))return;await api('deliver',{coordinadorId:c.id,entregaId:e.id});},'primary'));
    else if(e.flujoStock!==2)actions.append(button('Adaptar entrega anterior',()=>api('adoptDelivery',{coordinadorId:c.id,entregaId:e.id})));else if(e.lineas.some(l=>!l.rectificacion&&!l.cortesia))actions.append(button('Revisión por folio · Bodega',
      ()=>documentosNuevos.revisar(e,()=>operacion.preparar(latest(c.id)||c,{soloContinuidad:true})),'primary'));
    if(e.estado==='entregada' && (e.firmado||e.respaldoRuta) &&
       A(e.lineas).some(l=>!l.cortesia&&!l.rectificacion&&Number(l.cantidad)>Number(l.devuelto||0))){
      const destinos=destinosContinuidad(c,e);
      if(destinos.length) actions.prepend(button('Continúa con todo el equipo',()=>continuarSaldoAnexo(c,e,destinos),'primary'));
    }
    if(e.flujoStock===2&&!e.firmado&&!e.respaldoRuta&&e.lineas.some(l=>l.cantidad>0&&!l.rectificacion))
      actions.append(button('Rectificar entrega',()=>rectificarEntrega(c,e)));
    if(e.ultimaRectificacion)box.append(text('p','Rectificado · '+e.ultimaRectificacion.motivo,'mini'));actions.append(button('Correos enviados',()=>documentosNuevos.correos(c,'equipamiento',[e.id])));uniformarAcciones(actions);box.append(actions);
   }
   box.append(node('div',{class:'row'},button(e.estado==='eliminando'?'Reintentar borrado':'Borrar entrega',()=>deleteWithPassword(c,e),'danger')));list.append(box);
  }
  if(focusId)list.querySelectorAll('section').forEach(x=>{if(x.id==='entrega-'+focusId)x.style.outline='2px solid #0d9488';});
 };
 void cargarCierre();renderDeliveries();const stop=onSnapshot(query(collection(db,'bodega_guia_entregas'),where('coordinadorId','==',c.id)),snap=>{state.entregas=state.entregas.filter(e=>e.coordinadorId!==c.id).concat(snap.docs.map(s=>({id:s.id,...s.data()})));renderDeliveries();void cargarCierre();},e=>notice(d._status,e.message,'error'));d._cleanup=stop;
}

function deleteWithPassword(c,e){
 requireOperator();
 const d=modal(e.estado==='eliminando'?'Reintentar borrado':'Borrar entrega de prueba',{wide:false}),form=node('form'),requestId=uuid();
 form.append(text('p',U(c.nombre)+' · Folio '+e.id),text('p','Se borrarán la entrega, su enlace de firma y los archivos asociados. Si tiene cajas de origen identificadas, primero deben anularse esas asociaciones. Si hay devoluciones ubicadas, se conserva el registro para regularizarlo sin duplicar stock. Las copias descargadas o impresas quedan fuera del sistema.','notice warn'));
 const motivo=field('Motivo del borrado',{multiline:true,required:true,maxLength:2000});form.append(motivo.wrap);
 const clave=field('Clave de borrado',{type:'password',required:true,autocomplete:'off',maxLength:100});
 form.append(clave.wrap);
 formSave(d,form,async()=>{
  try{await api('deleteTrial',{coordinadorId:c.id,entregaId:e.id,claveBorrado:clave.input.value,motivo:motivo.input.value},requestId);}
  finally{clave.input.value='';}
 },e.estado==='eliminando'?'Terminar borrado':'Confirmar borrado');
 d._body.append(form);clave.input.focus();
}
function returnDelivery(e){return documentosNuevos.revisar(e);}

function attachment(e){requireOperator();const d=modal('Adjuntar PDF firmado · Anexo 1'),form=node('form'),requestId=uuid(),f=field('PDF firmado · hasta 10 MB',{type:'file',accept:'application/pdf',required:true}),check=node('input',{type:'checkbox',required:true});form.append(text('p','El PDF adjunto será el documento vigente y se invalidará cualquier enlace de firma pendiente.'),f.wrap,node('p',{},node('label',{},check,' Confirmo que el PDF firmado corresponde a los artículos, tallas y cantidades registrados en esta entrega.')));formSave(d,form,async()=>{if(!check.checked)throw new Error('Confirma los artículos y cantidades.');await api('attachmentSave',{coordinadorId:e.coordinadorId,entregaId:e.id,revisionEsperada:e.respaldoRevision||0,confirmaArticulos:true,archivo:await fileData(f.input.files[0])},requestId);},'Guardar PDF firmado');d._body.append(form);}

async function copy(value){if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(value);return;}catch{}}const d=modal('Copiar enlace',{wide:false}),input=node('textarea',{value});d._body.append(text('p','Selecciona y copia el enlace:'),input);input.focus();input.select();}
function anexoNode(e){const a=node('article',{class:'printdoc'},text('h1','Anexo 1 · Entrega de equipamiento'),text('p',`Año operativo ${e.anoViaje||entregaAno(e)} · Folio ${e.folio||e.id}`),text('p',`Coordinador(a): ${U(e.coordinador)} · RUT: ${U(e.rut)||'—'}`),text('p','Devolución prevista: '+fecha(e.plazo)));for(const v of A(e.viajes))a.append(text('p',`${tripTitle(v)} · ${U(v.destino)} · ${fecha(v.inicio)} a ${fecha(v.fin)}`));a.append(continuidadNode(e));const table=node('table'),header=node('tr');['Artículo','Talla','Cantidad','Valor unitario CLP','Devolución'].forEach(t=>header.append(text('th',t)));table.append(node('thead',{},header));const body=node('tbody');for(const l of A(e.lineas))body.append(node('tr',{},...[U(l.nombre),U(l.talla)||'—',l.cantidad,Number(l.valor).toLocaleString('es-CL'),l.cortesia?'Cortesía':'Sí'].map(t=>text('td',t))));table.append(body);a.append(node('div',{class:'tablescroll'},table),text('p',e.textoAnexo||'Los artículos marcados para devolución deben entregarse al término del último viaje indicado. Los artículos de cortesía quedan con el coordinador.'));const images=e.carnetSnapshot||{};if(images.carnetAnverso||images.carnetReverso){a.append(text('h2','Identificación del coordinador(a)'));const row=node('div',{class:'idimages'});for(const [key,label]of[['carnetAnverso','Anverso'],['carnetReverso','Reverso']])if(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(images[key]||''))row.append(node('figure',{},node('img',{src:images[key],alt:'Carnet '+label}),text('figcaption',label)));a.append(row);}else a.append(text('p','Este anexo no tiene una copia del carnet asociada. La entrega y la firma están habilitadas igualmente.','mini'));return a;}
async function previewAnexo(e){if(e.pdfParaFirma?.ruta&&!e.respaldoRuta){const d=modal('Anexo 1 · '+U(e.coordinador));await edicion.pdfInline(d._body,{tipo:'equipamiento',documentoId:e.id,coordinadorId:e.coordinadorId});const f=await api('signatureRead',{entregaId:e.id});if(f.firma)d._body.append(node('img',{src:f.firma,alt:'Firma registrada',class:'signimg'}),button('Descargar PDF firmado',async()=>showFile(await api('documentSignedPDF',{tipo:'equipamiento',documentoId:e.id,coordinadorId:e.coordinadorId}),'Anexo 1 firmado')));return;}if(e.respaldoRuta){await showFile(await api('attachmentRead',{entregaId:e.id}),'Anexo 1 vigente');return;}const result=await api('signatureRead',{entregaId:e.id}),d=modal('Anexo · '+U(e.coordinador));const a=anexoNode({...result.documento,folio:e.id});if(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(result.firma||''))a.append(text('h3','Firma del coordinador(a)'),node('img',{src:result.firma,alt:'Firma del coordinador',class:'signimg'}),text('p','Firmado '+fecha(result.firmadoEn)+' a las '+hora(result.firmadoEn)));else a.append(text('p','Firma del coordinador(a): ______________________________'));d._body.append(a,node('div',{class:'modalfoot'},button('Imprimir / Guardar como PDF',async()=>{const area=$('printArea');area.replaceChildren(a.cloneNode(true));await Promise.all([...area.querySelectorAll('img')].map(img=>img.decode?.().catch(()=>{})));window.print();})));}
async function showHistory(){const d=modal('Historial de Control de Coordinadores'),filters=node('div',{class:'historyfilters'});const who=field('Operador',{options:[['','Todos'],['ISABEL','Isabel'],['ANDREA','Andrea'],['MARITZA','Maritza'],['RICARDO','Ricardo'],['ADMINISTRADOR','Administrador'],['SISTEMAS','Sistemas'],['EXTERNO / SIN OPERADOR','Otros módulos'],['FIRMA_COORDINADOR','Firmas de coordinadores']]}),from=field('Desde',{type:'date'}),to=field('Hasta',{type:'date'}),person=field('Coordinador',{options:[['','Todos'],...state.personas.slice().sort((a,b)=>U(a.nombre).localeCompare(U(b.nombre),'es')).map(c=>[c.id,U(c.nombre)])]}),order=field('Ordenar',{options:[['desc','Más reciente primero'],['asc','Más antiguo primero'],['user','Operador y fecha']]}),action=field('Acción (opcional)',{type:'search'});filters.append(who.wrap,from.wrap,to.wrap,person.wrap,order.wrap,action.wrap);const list=node('div'),more=button('Cargar más registros',()=>load(false));let cursor=null,rows=[];function renderHistory(){const selected=who.input.value;let r=rows.filter(x=>(!selected||(selected==='FIRMA_COORDINADOR'?['FIRMA_ANEXO','FIRMA_CONTRATO','FIRMA_MANUAL'].includes(x.accion):x.operador===selected))&&(!person.input.value||x.coordinadorId===person.input.value)&&(!action.input.value||norm(x.accion).includes(norm(action.input.value))));r.sort((a,b)=>order.input.value==='user'?String(a.operador).localeCompare(String(b.operador),'es')||String(b.fecha).localeCompare(String(a.fecha)):order.input.value==='asc'?String(a.fecha).localeCompare(String(b.fecha)):String(b.fecha).localeCompare(String(a.fecha)));list.replaceChildren(text('p',`${r.length} coincidencias entre ${rows.length} registros cargados.`,'mini'));let lastGroup='';for(const x of r){const group=(order.input.value==='user'?x.operador+' · ':'')+'Año '+iso(x.fecha).slice(0,4);if(group!==lastGroup){list.append(text('h3',group));lastGroup=group;}const name=state.personas.find(c=>c.id===x.coordinadorId)?.nombre||x.coordinadorId||'General';const details=node('details',{},node('summary',{},`${fecha(x.fecha)} · ${hora(x.fecha)} · ${x.operador} · ${U(x.accion)} · ${U(name)}`),text('p','Cuenta: '+(x.cuenta||'No informada')+' · Origen: '+(x.origen||'control-coordinadores'),'mini'),text('pre',JSON.stringify({fecha:x.fecha,antes:x.antes,despues:x.despues},null,2),'historypre'));list.append(node('div',{class:'doccard'},details));}more.classList.toggle('hide',!cursor);}
 async function load(reset){if(reset){rows=[];cursor=null;}notice(d._status,'Cargando historial…');const r=await api('history',{desde:from.input.value,hasta:to.input.value,cursor});if(!d.open)return;rows=rows.concat(r.filas);cursor=r.cursor;renderHistory();notice(d._status,cursor?'Hay más registros. Usa Cargar más para ampliar la búsqueda.':'Fin de los registros para las fechas seleccionadas.');}
 const search=button('Buscar / actualizar',()=>load(true),'primary');for(const f of[who,person,order])f.input.onchange=renderHistory;action.input.oninput=renderHistory;d._body.append(filters,node('div',{class:'row toolbar'},search),text('p','Los años se muestran por grupos en los viajes. En este historial, abre el detalle para consultar las fechas completas. Los registros anteriores a la instalación no se reconstruyen.','mini'),list,more);await load(true);}
async function publicSign(token){
 document.body.replaceChildren();const main=node('main',{class:'wrap'}),panel=node('section',{class:'panel'}),status=text('p','Cargando anexo…','notice');status.id='status';main.append(panel,status);document.body.append(main);
 try{
  const r=await api('publicGet',{token},uuid(),true);if(r.documento.pdfParaFirma?.ruta)await edicion.pdfInline(panel,{tipo:'equipamiento',token},true);else panel.append(anexoNode(r.documento));if(r.firmado){notice(status,'La firma ya fue registrada.','good');return;}
  const firma=capturaFirma(),check=node('input',{type:'checkbox'}),requestId=uuid();
  panel.append(text('h2','Firma del coordinador(a)'),text('p','Revisa el equipamiento y la identificación antes de firmar.'),firma.element,node('p',{},node('label',{},check,' He revisado el anexo y confirmo mi firma.')),button('Guardar firma',async()=>{
   try{if(!firma.value()||!check.checked)throw new Error('Dibuja tu firma y confirma que revisaste el anexo.');await api('publicSign',{token,firma:firma.value(),acepto:true},requestId,true);panel.replaceChildren(text('h1','Firma registrada'),text('p','Folio '+r.documento.folio));notice(status,'Anexo firmado correctamente.','good');}catch(e){notice(status,e.message,'error');}
  },'primary'));notice(status,'Abre el panel amplio para dibujar tu firma.');
 }catch(e){notice(status,e.message,'error');}
}
function cleanup(){consultaPagos++;estadosPago=[];claveSesionPago='';if($('coordSoloPagos')) $('coordSoloPagos').value='';state.unsub.forEach(fn=>fn());state.unsub=[];state.load++;document.querySelectorAll('dialog').forEach(d=>d.close());state.personas=[];state.entregas=[];state.viajes=[];state.stock=[];state.asignaciones=[];state.perfiles.clear();state.operador=null;filtros.limpiar();}
function init(){
 instalarBarraPagos();

 if(matchMedia('(max-width:690px)').matches&&$('ccFilters'))$('ccFilters').open=false;
 const menus='.cc-dropdown,.cc-card-menu';
 document.addEventListener('click',event=>{
   for(const menu of document.querySelectorAll(menus))if(menu.open&&!menu.contains(event.target))menu.open=false;
   const accion=event.target.closest('.cc-menu button,.cc-menu a');
   if(accion){const menu=accion.closest(menus);if(menu)menu.open=false;}
 });
 document.addEventListener('keydown',event=>{
   const menu=event.target.closest?.(menus);
   if(event.key==='Escape'&&menu?.open){menu.open=false;menu.querySelector('summary').focus();}
 });
$('pagosPendientesExportar').onclick=()=>bandejaPagos('exportar').catch(e=>notice($('status'),e.message,'error'));$('lotesPago').onclick=()=>bandejaPagos('lotes').catch(e=>notice($('status'),e.message,'error'));for(let ano=2025;ano<=Math.max(state.ano+3,2030);ano++)$('coordAno').add(new Option(String(ano),String(ano)));$('coordAno').value=String(state.ano);$('coordAno').onchange=()=>{state.ano=Number($('coordAno').value);void loadYear();};$('coordBuscar').oninput=render;$('showAll').onchange=render;if($('coordSoloPagos')) $('coordSoloPagos').onchange=()=>{render();void cargarEstadosPago();};$('refresh').onclick=()=>{void loadYear();void actualizarModo();void filtros.cargar();void cargarEstadosPago();};$('inventory').onclick=()=>inventory().catch(e=>notice($('status'),e.message,'error'));$('exportActive').onclick=async()=>{const b=$('exportActive');b.disabled=true;try{const total=await exportarExcelActivos({state,operacion,bancoFormulario,vigente});toast('Excel exportado: '+total+' coordinadores activos.');}catch(e){notice($('status'),e.message,'error');}finally{b.disabled=false;}};$('emailActive').onclick=()=>{try{operacion.correo()}catch(e){notice($('status'),e.message,'error')}};$('manageAssignments').onclick=()=>{try{operacion.elegirPersona()}catch(e){notice($('status'),e.message,'error')}};$('manageAgenda').onclick=()=>agendaTurnos.abrir().catch(e=>notice($('status'),e.message,'error'));$('history').onclick=()=>showHistory().catch(e=>notice($('status'),e.message,'error'));$('operatorToggle').onclick=()=>toggleOperator().catch(e=>notice($('status'),e.message,'error'));$('logout').onclick=async()=>{if(state.operador&&!isSystems()){try{await api('deactivate');}catch{}}if(state.user)sessionStorage.removeItem('rt-control-op-'+state.user.uid);await signOut(auth).catch(e=>toast(e.message));};$('loginForm').onsubmit=async e=>{e.preventDefault();const submit=e.target.querySelector('button');submit.disabled=true;try{await signInWithEmailAndPassword(auth,$('loginEmail').value.trim(),$('loginPassword').value);$('loginPassword').value='';}catch{$('loginStatus').textContent='No se pudo ingresar. Revisa el correo y la contraseña.';}finally{submit.disabled=false;}};
 onAuthStateChanged(auth,user=>{cleanup();state.user=user;if(String(user?.email||'').toLowerCase()==='coordinador@raitrai.cl'){$('loginView').classList.add('hide');$('appView').classList.add('hide');$('cards').replaceChildren();$('operatorToggle').classList.add('hide');$('logout').classList.remove('hide');$('userEmail').textContent=user.email;$('operatorLabel').textContent='Cuenta de firma';if($('modeLabel'))$('modeLabel').hidden=true;if($('modeToggle'))$('modeToggle').hidden=true;if(!$('firmaOnly'))document.querySelector('main').append(node('section',{id:'firmaOnly',class:'panel'},text('h1','Firma de documentos'),text('p','Abre el enlace de firma que te enviaron.')));return;}$('firmaOnly')?.remove();void actualizarModo();$('loginView').classList.toggle('hide',!!user);$('appView').classList.toggle('hide',!user);$('operatorToggle').classList.toggle('hide',!user);$('logout').classList.toggle('hide',!user);$('userEmail').textContent=user?.email||'Sin sesión';if(!user){$('cards').replaceChildren();renderOperator();return;}lastActivity=Date.now();if(isSystems())setOperator({nombre:'SISTEMAS',token:'',expires:Infinity});else{let op;try{op=JSON.parse(sessionStorage.getItem('rt-control-op-'+user.uid)||'null');}catch{}setOperator(op?.expires>Date.now()?op:null);}state.unsub.push(onSnapshot(collection(db,'coordinadores'),snap=>{state.personas=snap.docs.filter(d=>d.id!=='_borradores').map(d=>({id:d.id,...d.data()}));render();},e=>notice($('status'),e.message,'error')));void loadYear();});
}
const operacion=instalarOperacion({state,api,render,loadYear,requireOperator,documents,catalogoBodegas:async()=>{const q=await getDocs(collection(db,'bodegas'));return q.docs.map(s=>({id:s.id,...s.data()}));},catalogoItems:async bid=>{const q=await getDocs(collection(db,'bodegas',bid,'items'));return q.docs.map(s=>({id:s.id,...s.data()}));}});
const {panelContratos,firmarContrato,capturaFirma,actualizarModo}=instalarContratos({
 api,node,text,button,modal,field,formSave,requireOperator,state,latest,edicion:()=>edicion,
 tripTitle,fecha,hora,today,uuid,copy,toast,fileData,showFile,descargarWord,uniformarAcciones,correosDocumento:(...args)=>documentosNuevos.correos(...args)
});
const documentosNuevos=instalarDocumentos({state,api,node,text,button,modal,field,formSave,requireOperator,copy,showFile,fileData,capturaFirma,uniformarAcciones,edicion:()=>edicion});
const edicion=instalarEdicion({state,api,node,text,button,modal,field,formSave,requireOperator,fileData,showFile,copy});
const agendaTurnos=instalarAgenda({state,api,node,text,button,modal,field,formSave,requireOperator,copy});
const filtros=instalarFiltros({state,api,node,text,button,render,operacion,today});
function descargarLoteRendiciones(r){
 const X=window.XLSX;
 if(!X)throw new Error('No se cargó Excel. Recarga la página.');
 if(!r.filas?.length)throw new Error('El lote no contiene transferencias.');
 const libro=X.utils.book_new();
 X.utils.book_append_sheet(libro,X.utils.json_to_sheet(r.filas),'TRANSFERENCIA');
 X.writeFile(libro,'honorarios_'+r.loteId+'.xlsx');
}
async function bandejaPagos(modo){
 requireOperator();
 const d=modal(modo==='exportar'?'Pendientes de exportar':'Lotes de pago');
 const {filas}=await api('rendicionPagoBandeja');
 if(!d.open)return;
 if(modo==='exportar'){
   const filasPago=filas.filter(x=>!x.loteId), controles=[];
   for(const f of filasPago){
     const check=node('input',{type:'checkbox'});
     controles.push({check,id:f.id});
     d._body.append(node('p',{},node('label',{},check,' '+f.nombre+' · '+f.grupo+' · $'+f.monto.toLocaleString('es-CL'))));
   }
   if(!controles.length){d._body.append(text('p','Sin pagos pendientes de exportar.'));return;}
   d._body.append(button('Exportar seleccionados',async()=>{
     if(!window.XLSX)throw new Error('Recarga Excel antes de exportar.');
     const seleccion=controles.filter(x=>x.check.checked).map(({id})=>({id}));
     descargarLoteRendiciones(await api('rendicionPagoExportarLote',{seleccion}));
     d.close();void cargarEstadosPago();
   },'primary'));
   return;
 }
 const grupos=new Map();
 for(const f of filas.filter(x=>x.loteId)){
   if(!grupos.has(f.loteId))grupos.set(f.loteId,[]);
   grupos.get(f.loteId).push(f);
 }
 if(!grupos.size)d._body.append(text('p','Sin lotes de pago registrados.'));
 for(const [loteId,items] of grupos){
   const box=node('details',{},text('summary','Lote '+loteId+' · '+items.length+' rendición(es)'+(items.every(x=>x.pagado)?' · Confirmado':'')));
   const fecha=field('Fecha efectiva de transferencia',{type:'date',required:true});
   const controles=[];
   box.append(fecha.wrap,button('Descargar XLS del lote',async()=>descargarLoteRendiciones(await api('rendicionPagoDescargarLote',{loteId}))));
   for(const f of items){
     for(const [concepto,monto] of Object.entries(f.partidas)){
       if(f.confirmadas.includes(concepto))continue;
       const resultado=field('Resultado',{options:[['','Pendiente'],['confirmada','Confirmada'],['rechazada','Rechazada']]},f.rechazadas[concepto]?'rechazada':'');
       const referencia=field('Referencia bancaria o motivo',{maxLength:200},f.rechazadas[concepto]||'');
       controles.push({id:f.id,concepto,resultado,referencia});
       box.append(node('section',{class:'doccard'},text('strong',f.nombre+' · '+f.grupo+' · '+concepto+' · $'+monto.toLocaleString('es-CL')),resultado.wrap,referencia.wrap));
     }
   }
   if(controles.length)box.append(button('Guardar resultado del banco',async()=>{
     const seleccion=controles.filter(x=>x.resultado.input.value).map(x=>({id:x.id,
       concepto:x.concepto,estado:x.resultado.input.value,referencia:x.referencia.input.value}));
     await api('rendicionPagoConfirmarLote',{loteId,fecha:fecha.input.value,seleccion});
     d.close();void cargarEstadosPago();
   },'primary'));
   d._body.append(box);
 }
}
const manualToken=location.hash.match(/^#firmar-manual=([a-f0-9]{48})$/)?.[1];
const contratoToken=location.hash.match(/^#firmar-contrato=([a-f0-9]{48})$/)?.[1];
const token=location.hash.match(/^#firmar-guia=([a-f0-9]{32,64})$/)?.[1];if(manualToken||contratoToken||token)accesoFirma({auth,onAuthStateChanged,signInWithEmailAndPassword,signOut,state,node,text,button},async()=>{await api('firmaAcceso');if(manualToken)await documentosNuevos.firmarManual(manualToken);else if(contratoToken)await firmarContrato(contratoToken);else await publicSign(token);});else init();
