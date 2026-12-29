// Revisión simplificada de custodia; las recepciones de stock conservan sus propios folios.
function el(tag,attrs={},...kids){
 const n=document.createElement(tag);
 for(const [k,v] of Object.entries(attrs)){if(k==='text')n.textContent=v;else if(k==='class')n.className=v;else n[k]=v;}
 for(const x of kids.flat())if(x!=null)n.append(x instanceof Node?x:document.createTextNode(String(x)));
 return n;
}
const pesos=n=>Number(n||0).toLocaleString('es-CL',{style:'currency',currency:'CLP'});
const btn=(text,fn)=>el('button',{type:'button',class:'btn',text,onclick:fn});
function input(label,value,type='text'){
 const n=el('input',{type,value:value??''});
 if(type==='number'){n.min='0';n.step='1';}
 return {n,wrap:el('label',{class:'pago-campo'},label,n)};
}
function select(label,opts,value){
 const n=el('select');for(const [k,v]of opts)n.add(new Option(v,k));n.value=value;
 return {n,wrap:el('label',{class:'pago-campo'},label,n)};
}
async function archivo(file){
 if(file.size>5*1024*1024||!['image/jpeg','image/png','application/pdf'].includes(file.type))throw new Error('Adjunta JPG, PNG o PDF de hasta 5 MB.');
 const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(new Error('No se pudo leer el respaldo.'));r.readAsDataURL(file);});
 return {nombre:file.name,mime:file.type,base64:data};
}
export async function abrirCierreEquipamiento({api,modal,coordinadorId,nombre,grupoId='',onSaved}){
 const d=modal('Cierre de equipamiento · '+nombre);
 const body=d._body,estadoMsg=d._status;
 const ids={coordinadorId,alcance:'coordinador'};
 const msg=t=>{estadoMsg.textContent=t;};
 try{
  msg('Cargando…');
  const {cierre}=await api('returnReviewRead',ids);
  if(!d.open)return;
  msg('');
  body.append(el('p',{text:'Una confirmación para todos los viajes. No suma entregas repetidas ni modifica firmas o existencias de Bodega.'}));
  if(cierre.version&&!cierre.vigente)body.append(el('p',{class:'notice warn',text:'Hay cambios en las entregas desde la última revisión. Confirma nuevamente.'}));
  const estado=select('¿Devolvió todo el equipamiento?',[['','Selecciona una respuesta'],['todo','Sí, devolvió todo'],['faltantes','No, existen implementos pendientes'],['continua','Mantiene equipo para un próximo viaje']],cierre.estado);
  const obs=el('textarea',{value:cierre.observacion,maxLength:2000,placeholder:'Observaciones generales'});
  body.append(estado.wrap,el('label',{},'Observaciones generales',obs));
  let confirmar=null;
  if(cierre.historico.length){
   const historico=el('details',{},el('summary',{text:'Cargos anteriores de equipamiento (no se vuelven a aplicar)'}));
   for(const x of cierre.historico)historico.append(el('p',{text:x.grupo+' · '+pesos(x.monto)+' · '+x.estado}));
   body.append(historico);
   if(!cierre.version){confirmar=el('input',{type:'checkbox'});body.append(el('label',{},confirmar,' Confirmo que revisé los cargos históricos y no registraré cargos repetidos.'));}
  }
  const list=el('div'),listaOpciones=el('datalist',{id:'equipo-'+crypto.randomUUID()});
  for(const nombre of new Set([...cierre.articulos,'CORTAVIENTO','GORRO','JOCKEY','POLERA','BLUSA','POLAR','LANYARD']))listaOpciones.append(el('option',{value:nombre}));
  body.append(listaOpciones);
  const rows=[];
  function crear(x=null){
   const old=!!x,id=x?.id||crypto.randomUUID();
   const box=el('section',{class:'doccard'});
   const a=input('Implemento',x?.articulo||'');a.n.setAttribute('list',listaOpciones.id);a.n.maxLength=150;
   const cant=input('Cantidad',x?.cantidad??1,'number');cant.n.min='1';
   const precio=input('Valor unitario (CLP)',x?.precio??0,'number');
   const decision=select('Resolución',[
    ['pendiente','No descontar ahora · mantener pendiente'],
    ['descontar','Descontar del pago'],
    ['devuelto','Devuelto'],
    ['condonado','Condonar']
   ],x?.estado||'pendiente');
   const comentario=el('textarea',{value:x?.observacion||'',maxLength:2000,placeholder:'Observación o motivo'});
   const adj=el('input',{type:'file',accept:'image/jpeg,image/png,application/pdf'});
   const readonly=!!x?.bloqueada || (!!x?.grupoCargo&&!!grupoId&&x.grupoCargo!==grupoId);
   if(readonly)box.append(el('p',{class:'notice',text:x.situacionPago||'Cargo asignado a otro pago'}));
   if(!cierre.puedeCargos){
     for(const o of decision.n.options)if(['descontar','condonado'].includes(o.value))o.disabled=true;
   }
   if(!grupoId&&!x?.grupoCargo)decision.n.querySelector('option[value="descontar"]').disabled=true;
   const bloquear=readonly||(!cierre.puedeCargos&&['descontar','condonado'].includes(x?.estado));
   if(bloquear)for(const n of [a.n,cant.n,precio.n,decision.n,comentario,adj])n.disabled=true;
   box.append(a.wrap,cant.wrap,precio.wrap,decision.wrap,el('label',{},'Observación / motivo',comentario),el('label',{},'Foto o PDF',adj));
   if(x?.evidencia)box.append(btn('Ver respaldo',async()=>{
    try{
     const r=await api('returnEvidenceRead',{...ids,lineaId:id});
     const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(r.base64),ch=>ch.charCodeAt(0))],{type:r.mime}));
     const link=el('a',{href:url,download:'respaldo-equipamiento.'+(r.mime==='application/pdf'?'pdf':r.mime==='image/png'?'png':'jpg')});
     document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(e){msg(e.message);}
   }));
   const row={old,box,read:async(todo)=>{
    if(!old&&todo)return null;
    if(bloquear)return {id,articulo:x.articulo,cantidad:x.cantidad,precio:x.precio,estado:x.estado,observacion:x.observacion};
    if(!a.n.value.trim()||cant.n.value===''||precio.n.value===''||!cant.n.checkValidity()||!precio.n.checkValidity())throw new Error('Completa nombre, cantidad y valor del implemento.');
    const file=adj.files[0];
    return {id,articulo:a.n.value,cantidad:Number(cant.n.value),precio:Number(precio.n.value),estado:todo?'devuelto':decision.n.value,observacion:comentario.value,...(file?{archivo:await archivo(file)}:{})};
   }};
   rows.push(row);list.append(box);
   if(!old)box.append(btn('Quitar nueva línea',()=>{rows.splice(rows.indexOf(row),1);box.remove();}));
  }
  for(const x of cierre.filas)crear(x);
  const agregar=btn('Agregar implemento pendiente',()=>crear());
  body.append(list,agregar);
  const nota=el('p',{class:'mini'});
  body.append(nota);
  const vis=()=>{
   const todo=estado.n.value==='todo';
   list.hidden=todo||!estado.n.value;
   agregar.hidden=todo||!estado.n.value;
   nota.textContent=todo?'Se regularizarán las obligaciones abiertas. Los cargos ya exportados o cobrados se conservan.':
    'Indica solo las excepciones. Mantener pendiente no descuenta del pago; se podrá resolver más adelante.';
   if(estado.n.value==='faltantes'&&!rows.length)crear();
  };
  estado.n.onchange=vis;vis();
  const guardar=btn('Guardar cierre de equipamiento',async()=>{
   if(d._busy)return;
   d._busy=true;guardar.disabled=true;
   try{
    if(!estado.n.value)throw new Error('Selecciona el resultado de la devolución.');
    if(confirmar&&!confirmar.checked)throw new Error('Confirma la revisión de cargos históricos.');
    if(estado.n.value==='todo'&&!confirm('¿Confirmas que devolvió todo el equipamiento pendiente?'))return;
    const filas=(await Promise.all(rows.map(r=>r.read(estado.n.value==='todo')))).filter(Boolean);
    if(filas.reduce((n,l)=>n+Math.ceil(String(l.archivo?.base64||'').length*3/4),0)>10*1024*1024)throw new Error('Máximo 10 MB de respaldos por operación.');
    await api('returnReviewSave',{...ids,grupoId,version:cierre.version,huella:cierre.huella,estado:estado.n.value,observacion:obs.value,confirmarHistorico:!!confirmar?.checked,filas});
    if(d.open)d.close();await onSaved?.();
   }catch(e){msg(e.message);}
   finally{d._busy=false;guardar.disabled=false;}
  });
  guardar.classList.add('primary');body.append(guardar);
 }catch(e){msg(e.message);}
}
