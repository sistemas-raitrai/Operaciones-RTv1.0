// Revisión simplificada de custodia; las recepciones de stock conservan sus propios folios.
function el(tag,attrs={},...kids){
 const n=document.createElement(tag);
 for(const [k,v] of Object.entries(attrs)){if(k==='text')n.textContent=v;else if(k==='class')n.className=v;else n[k]=v;}
 for(const x of kids.flat())if(x!=null)n.append(x instanceof Node?x:document.createTextNode(String(x)));
 return n;
}
const pesos=n=>Number(n||0).toLocaleString('es-CL',{style:'currency',currency:'CLP'});
const btn=(text,fn)=>el('button',{type:'button',class:'btn',text,onclick:fn});
// Los estilos globales de los modales asignan width:100% a los inputs.
 // Encapsular cada control de selección y evitar que su ancho desplace la etiqueta.
function opcionMarcable(n,label){
 n.style.cssText='appearance:auto!important;display:inline-block!important;width:18px!important;min-width:18px!important;max-width:18px!important;height:18px!important;min-height:18px!important;max-height:18px!important;padding:0!important;margin:0!important;flex:none!important;justify-self:start!important;align-self:center!important;box-shadow:none!important;cursor:pointer;';
 const texto=el('span',{text:label,style:'display:block!important;min-width:0!important;width:auto!important;max-width:none!important;white-space:normal!important;text-align:left!important;line-height:1.45!important;'});
 return el('label',{style:'display:grid!important;grid-template-columns:18px minmax(0,1fr)!important;justify-content:start!important;justify-items:start!important;align-items:center!important;gap:10px!important;min-width:0!important;width:100%!important;max-width:100%!important;margin:0!important;padding:10px 2px!important;box-sizing:border-box!important;cursor:pointer;'},n,texto);
}
function campo(label,n){
 n.style.cssText='width:100%!important;max-width:100%!important;min-width:0!important;box-sizing:border-box!important;margin:0!important;';
 return el('label',{style:'display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:5px!important;width:100%!important;max-width:100%!important;margin:8px 0!important;box-sizing:border-box!important;'},el('span',{text:label,style:'font-weight:600;display:block;white-space:normal;'}),n);
}
function input(label,value,type='text'){
 const n=el('input',{type,value:value??''});
 if(type==='number'){n.min='0';n.step='1';}
 return {n,wrap:campo(label,n)};
}
function select(label,opts,value){
 const n=el('select');for(const [k,v]of opts)n.add(new Option(v,k));n.value=value;
 return {n,wrap:campo(label,n)};
}
async function archivo(file){
 if(file.size>5*1024*1024||!['image/jpeg','image/png','application/pdf'].includes(file.type))throw new Error('Adjunta JPG, PNG o PDF de hasta 5 MB.');
 const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(new Error('No se pudo leer el respaldo.'));r.readAsDataURL(file);});
 return {nombre:file.name,mime:file.type,base64:data};
}
// Formulario único: modal de documentos o edición voluntaria desde el pago.
export async function montarCierreEquipamiento({api,body,estadoMsg,coordinadorId,nombre,grupoId='',onSaved,isOpen=()=>true}){
 const ids={coordinadorId,alcance:'coordinador'};
 const msg=t=>{estadoMsg.textContent=t;};
 try{
  msg('Cargando devolución…');
  const {cierre}=await api('returnReviewRead',ids);
  if(!isOpen())return;
  msg('');
  if(cierre.version&&!cierre.vigente)body.append(el('p',{class:'notice warn',text:'Cambió el equipamiento entregado. Confirma nuevamente la devolución.'}));
  const pregunta=el('fieldset',{style:'display:block!important;width:100%!important;max-width:100%!important;min-width:0!important;box-sizing:border-box!important;padding:8px 12px!important;margin:0 0 12px!important;border:1px solid #d8e0e8;border-radius:8px;'});
  pregunta.append(el('legend',{text:'¿Devolvió todo el equipamiento?',style:'font-weight:700;font-size:1.1em'}));
  const opciones=[['todo','Sí, devolvió todo'],['faltantes','No, faltan implementos'],['continua','Mantiene equipamiento para otro viaje']];
  const name='custodia-'+crypto.randomUUID();
  const radios=opciones.map(([value,label])=>{
   const r=el('input',{type:'radio',name,value,checked:cierre.vigente&&cierre.estado===value});
   pregunta.append(opcionMarcable(r,label));
   return r;
  });
  const estado=()=>radios.find(r=>r.checked)?.value||'';
  body.append(pregunta);
  const resumen=el('p',{class:'notice'});
  const obs=el('textarea',{value:cierre.observacion||'',maxLength:2000,placeholder:'Observaciones generales (opcional)'});
  obs.style.cssText='display:block;width:100%!important;box-sizing:border-box;min-height:64px;';
  const observaciones=el('details',{style:'margin:12px 0'},el('summary',{text:'Observaciones generales (opcional)'}),obs);
  const excepciones=el('div');
  let confirmar=null,confirmacion=null;
  if(cierre.historico.length){
   const historico=el('details',{},el('summary',{text:'Cargos anteriores de equipamiento (no se vuelven a aplicar)'}));
   for(const x of cierre.historico)historico.append(el('p',{text:x.grupo+' · '+pesos(x.monto)+' · '+x.estado}));
   excepciones.append(historico);
   if(!cierre.version){confirmar=el('input',{type:'checkbox'});confirmacion=el('div',{},opcionMarcable(confirmar,'Confirmo que revisé los cargos históricos y no registraré cargos repetidos.'));excepciones.append(confirmacion);}
  }
  const list=el('div'),listaOpciones=el('datalist',{id:'equipo-'+crypto.randomUUID()});
  const precios=new Map();
  const norm=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const incluir=(n,v)=>{if(!n)return;if(![...listaOpciones.options].some(o=>o.value===n))listaOpciones.append(el('option',{value:n}));if(Number.isSafeInteger(v)&&v>=0)precios.set(norm(n),v);};
  for(const nombre of new Set([...cierre.articulos,'CORTAVIENTO','GORRO','JOCKEY','POLERA','BLUSA','POLAR','LANYARD']))incluir(nombre);
  let catalogo=null;
  function cargarCatalogo(){
   if(catalogo)return catalogo;
   catalogo=api('equipmentCatalog',ids).then(r=>{
    for(const item of r.kit||[]){if(item.cortesia)continue;incluir(item.nombre,item.valor);if(item.id)precios.set(norm(item.id),item.valor);}
   }).catch(()=>{/* Catálogo opcional: se conserva la edición manual. */});
   return catalogo;
  }
  const historial=el('details',{},el('summary',{text:'Implementos ya resueltos y cargos históricos'}));
  const historicoList=el('div');historial.append(historicoList);
  const rows=[];
  function crear(x=null){
   const old=!!x,id=x?.id||crypto.randomUUID();
   const box=el('section',{class:'doccard'});
   const a=input('Implemento faltante',x?.articulo||'');a.n.setAttribute('list',listaOpciones.id);a.n.maxLength=150;
   const cant=input('Cantidad',x?.cantidad??1,'number');cant.n.min='1';cant.n.max='999';
   const precio=input('Valor unitario (CLP)',x?.precio??'','number');precio.n.max='100000000';
   const decision=select('Resolución',[
    ['pendiente','No descontar ahora · mantener pendiente'],
    ['descontar','Descontar del pago'],
    ['devuelto','Devuelto'],
    ['condonado','Condonar']
   ],x?.estado||'pendiente');
   const comentario=el('textarea',{value:x?.observacion||'',maxLength:2000,placeholder:'Observación o motivo'});
   const adj=el('input',{type:'file',accept:'image/jpeg,image/png,application/pdf'});
   const readonly=!!x?.bloqueada || (!!x?.grupoCargo&&!!grupoId&&x.grupoCargo!==grupoId);
   const resuelto=!!x?.bloqueada||['devuelto','condonado'].includes(x?.estado);
   if(readonly)box.append(el('p',{class:'notice',text:x.situacionPago||'Cargo asignado a otro pago'}));
   if(!cierre.puedeCargos)for(const o of decision.n.options)if(['descontar','condonado'].includes(o.value))o.disabled=true;
   if(!grupoId&&!x?.grupoCargo)decision.n.querySelector('option[value="descontar"]').disabled=true;
   const bloquear=readonly||(!cierre.puedeCargos&&['descontar','condonado'].includes(x?.estado));
   if(bloquear)for(const n of [a.n,cant.n,precio.n,decision.n,comentario,adj])n.disabled=true;
   const detalle=el('div',{},cant.wrap,precio.wrap,decision.wrap,campo('Observación / motivo',comentario),campo('Foto o PDF (opcional)',adj));
   box.append(a.wrap,detalle);
   function visArticulo(){detalle.hidden=!a.n.value.trim();}
   let ultimo=norm(a.n.value),precioManual=old;
   precio.n.addEventListener('input',()=>{precioManual=true;actualizarTotal();});
   a.n.addEventListener('input',()=>{
    const key=norm(a.n.value);
    if(key!==ultimo){precioManual=false;ultimo=key;precio.n.value='';}
    const asignar=()=>{if(!precioManual&&norm(a.n.value)===key&&precios.has(key))precio.n.value=precios.get(key);actualizarTotal();};
    asignar();void cargarCatalogo().then(asignar);visArticulo();
   });
   for(const n of [cant.n,decision.n])n.addEventListener('input',actualizarTotal);
   if(x?.evidencia)detalle.append(btn('Ver respaldo',async()=>{
    try{
     const r=await api('returnEvidenceRead',{...ids,lineaId:id});
     const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(r.base64),ch=>ch.charCodeAt(0))],{type:r.mime}));
     const link=el('a',{href:url,download:'respaldo-equipamiento.'+(r.mime==='application/pdf'?'pdf':r.mime==='image/png'?'png':'jpg')});
     document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(e){msg(e.message);}
   }));
   const row={old,box,resuelto,a,cant,precio,decision,x,read:async()=>{
    if(bloquear)return {id,articulo:x.articulo,cantidad:x.cantidad,precio:x.precio,estado:x.estado,observacion:x.observacion};
    if(!a.n.value.trim()||cant.n.value===''||!cant.n.checkValidity()||!precio.n.checkValidity())throw new Error('Completa el implemento y su cantidad.');
    if(decision.n.value==='descontar'&&(!Number(precio.n.value)||!comentario.value.trim()))throw new Error('Indica el valor y el motivo del descuento.');
    const file=adj.files[0];
    return {id,articulo:a.n.value,cantidad:Number(cant.n.value),precio:Number(precio.n.value||0),estado:decision.n.value,observacion:comentario.value,...(file?{archivo:await archivo(file)}:{})};
   }};
   rows.push(row);(resuelto?historicoList:list).append(box);
   if(!old)box.append(btn('Quitar implemento',()=>{rows.splice(rows.indexOf(row),1);box.remove();actualizarTotal();}));
   visArticulo();actualizarTotal();
  }
  const total=el('p',{class:'notice'});
  function actualizarTotal(){
   const pendientes=rows.filter(r=>r.decision.n.value==='pendiente').reduce((n,r)=>n+Number(r.cant.n.value||0),0);
   const cargos=rows.filter(r=>r.decision.n.value==='descontar'&&!r.x?.bloqueada&&(!r.x?.grupoCargo||r.x.grupoCargo===grupoId)).reduce((n,r)=>n+Number(r.cant.n.value||0)*Number(r.precio.n.value||0),0);
   total.textContent='Pendientes sin descuento: '+pendientes+' · Descuento '+(grupoId?'de este pago':'seleccionado')+': '+pesos(cargos);
  }
  for(const x of cierre.filas)crear(x);
  const agregar=btn('Agregar implemento faltante',()=>crear());
  excepciones.append(el('h3',{text:'¿Qué implementos no devolvió?'}),listaOpciones,list,agregar,total);
  if(historicoList.childElementCount)excepciones.append(historial);
  body.append(resumen,excepciones,observaciones);
  const guardar=btn('Guardar',async()=>{
   if(guardar.disabled)return;
   guardar.disabled=true;for(const r of radios)r.disabled=true;
   try{
    const resultado=estado();
    if(!resultado)throw new Error('Selecciona el resultado de la devolución.');
    if(resultado!=='todo'&&confirmar&&!confirmar.checked)throw new Error('Confirma la revisión de cargos históricos.');
    const filas=resultado==='todo'?[]:await Promise.all(rows.filter(r=>resultado!=='continua'||r.old||r.a.n.value.trim()).map(r=>r.read()));
    if(filas.reduce((n,l)=>n+Math.ceil(String(l.archivo?.base64||'').length*3/4),0)>10*1024*1024)throw new Error('Máximo 10 MB de respaldos por operación.');
    await api('returnReviewSave',{...ids,grupoId,version:cierre.version,huella:cierre.huella,estado:resultado,observacion:obs.value,confirmarHistorico:!!confirmar?.checked,filas});
    await onSaved?.();
   }catch(e){msg(e.message);}
   finally{guardar.disabled=false;for(const r of radios)r.disabled=false;}
  });
  guardar.classList.add('primary');body.append(guardar);
  const vis=()=>{
   const resultado=estado();
   resumen.hidden=!resultado;observaciones.hidden=!resultado;
   excepciones.hidden=resultado!=='faltantes'&&resultado!=='continua';
   if(confirmacion)confirmacion.hidden=resultado==='todo';
   resumen.textContent=resultado==='todo'?'Devolución completa de todos los viajes. No necesitas completar anexos anteriores. Descuento de equipamiento: $0 (los pagos ya exportados o cobrados se conservan).':
    resultado==='continua'?'El equipo continúa bajo su responsabilidad. Registra solo faltantes conocidos, si los hay.':'Todo lo demás se considera devuelto. Registra únicamente las excepciones.';
   if(resultado==='faltantes'&&!rows.some(r=>!r.resuelto||['descontar','condonado'].includes(r.x?.estado)))crear();
   if(resultado==='faltantes'||resultado==='continua')void cargarCatalogo();
   guardar.hidden=!resultado;guardar.textContent=resultado==='todo'?'Confirmar devolución completa':resultado==='continua'?'Confirmar continuidad':'Guardar excepciones';
  };
  for(const r of radios)r.addEventListener('change',vis);
  vis();
 }catch(e){if(isOpen())msg(e.message);}
}
export async function abrirCierreEquipamiento({api,modal,coordinadorId,nombre,grupoId='',onSaved}){
 const d=modal('Cierre de equipamiento · '+nombre);
 return montarCierreEquipamiento({api,body:d._body,estadoMsg:d._status,coordinadorId,nombre,grupoId,isOpen:()=>d.open,onSaved:async()=>{if(d.open)d.close();await onSaved?.();}});
}
