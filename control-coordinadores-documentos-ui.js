import {abrirCierreEquipamiento} from './control-coordinadores-equipamiento-cierre-ui.js?v=20261229-cierre-equipo-v3';
// Manual Anexo 2, revisión de equipamiento y copias por correo · v13.
export function instalarDocumentos(h){
 const {state,api,node,text,button,modal,field,formSave,requireOperator,copy,showFile,fileData,capturaFirma,uniformarAcciones,edicion}=h;
 const cid=c=>({coordinadorId:c.id}),admin=()=>['sistemas@raitrai.cl','administracion@raitrai.cl'].includes(String(state.user?.email||'').toLowerCase());
 const est={invalidado:'Documento eliminado o reemplazado · envío detenido',pendiente:'Pendiente',procesando:'Procesando',enviado:'Aceptado por el servicio de correo',error:'Error · permite reintento',sin_correo:'Sin correo válido',revision_manual:'Resultado incierto · revisar antes de reintentar'};
 function nombreEstado(m){return ({pendiente:'Pendiente de firma',firmado:'Firmado',firmado_externo:'Firmado externamente'})[m.estado]||m.estado;}
 function fechaFirma(v){if(!v)return '';const d=new Date(v);return Number.isFinite(+d)?new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',dateStyle:'medium',timeStyle:'short'}).format(d):String(v);}
 function panel(c){return vistaManuales(c,true);}
 function enlace(token){const u=new URL('./control-coordinadores.html',location.href);u.hash='firmar-manual='+token;return u.href;}
 function vistaManuales(c,soloAno){
  const box=node('section',{class:'doccard'},text('h3','Anexo 2 · Manual')),list=node('div'),status=text('p','','mini');let busy=false,closed=false,last='';
  const crear=button('Crear Anexo 2 / complemento',async()=>{requireOperator();const r=await api('manualCreate',{...cid(c),anoViaje:state.ano});await cargar();await copy(enlace(r.token));},'primary');
  box.append(node('div',{class:'row'},crear,...(soloAno?[button('Documentos enviados por correo',()=>correos(c,'manual'))]:[])),status,list);
  async function cargar(){if(busy||closed)return;busy=true;try{
   const [r,envios]=await Promise.all([api('manualList',cid(c)),api('documentEmails',cid(c))]);if(closed)return;const signature=JSON.stringify([r,envios]);if(last===signature)return;last=signature;
   const filas=r.filas.filter(m=>!soloAno||Number(m.anoViaje)===state.ano);list.replaceChildren();status.textContent='';
   if(!filas.length)list.append(text('p',soloAno?'Sin aceptación registrada para '+state.ano+'.':'Sin aceptaciones registradas.','mini'));
   for(const m of filas){
    const firmado=['firmado','firmado_externo'].includes(m.estado),card=node('div',{class:'doccard'},text('strong',nombreEstado(m),firmado?'pill ok':'pill warn'),text('p',m.anoViaje+' · '+m.manual.version+' · Revisión '+(m.revisionOnline||0)+(m.firmadoEn?' · '+fechaFirma(m.firmadoEn):''),'mini'));
    if(m.contratos?.length)card.append(node('ul',{},...m.contratos.map(v=>text('li',v.nombre+' · '+v.id))));
    const actions=node('div',{class:'row'},button('Ver manual PDF',async()=>showFile(await api('manualFile',{...cid(c),manualId:m.id}),'Manual · '+m.manual.version)));
    if(m.estado==='pendiente')actions.append(button('Copiar enlace',async()=>{const r=await api('manualLink',{...cid(c),manualId:m.id});await copy(enlace(r.token));}),button('Renovar enlace',async()=>{if(!confirm('Se invalidará el enlace anterior. ¿Generar uno nuevo?'))return;const r=await api('manualRenew',{...cid(c),manualId:m.id});await copy(enlace(r.token));}),button('Adjuntar aceptación firmada',()=>adjuntar(c,m,cargar)));
    else{
     actions.append(button('Ver aceptación y firma',()=>aceptacion(c,m)));
     const q=envios.filas.find(q=>q.origenId===m.id&&Number(q.revisionOnline||0)===Number(m.revisionOnline||0)&&['manual','manual_externo'].includes(q.tipo)&&q.tienePDF);
     if(m.adjunto)actions.append(button('Ver / descargar Anexo 2 firmado',async()=>showFile(await api('manualFile',{...cid(c),manualId:m.id,respaldo:true}),'Anexo 2 firmado'),'primary'));
     else if(q)actions.append(button('Ver / descargar Anexo 2 firmado',async()=>showFile(await api('documentEmailFile',{...cid(c),correoId:q.id}),'Anexo 2 firmado'),'primary'));
     else card.append(text('p','La firma está registrada. El PDF firmado se está preparando; aparecerá automáticamente.','mini'));
    }
    actions.append(button('Editar / enviar a firma',()=>edicion().editar('manual',m.id,c.id,cargar)),button('Versiones anteriores',()=>edicion().historial('manual',m.id,c.id)));
    actions.append(button('Ver estado de firma',async()=>{const r=await api('manualRead',{...cid(c),manualId:m.id});const aviso=modal('Estado de firma · Anexo 2');aviso._body.append(text('p',nombreEstado(r)+(r.firmadoEn?' · '+fechaFirma(r.firmadoEn):'')));}),...(m.estado==='pendiente'?[]:[button(m.adjunto?'Reemplazar PDF firmado':'Adjuntar PDF firmado',()=>adjuntar(c,m,cargar))]),button('Borrar Anexo 2',()=>borrarManual(c,m,cargar),'danger'));actions.append(button('Correos enviados',()=>correos(c,'manual',[m.id])));uniformarAcciones(actions);card.append(actions);list.append(card);
   }
  }catch(e){if(!closed)status.textContent=e.message;}finally{busy=false;}}
  // Se actualiza al volver de la pestaña de firma y mientras el modal permanece abierto.
  queueMicrotask(()=>{const d=box.closest('dialog');if(!d)return;const actualizar=()=>{if(d.open&&document.visibilityState!=='hidden')void cargar();},timer=setInterval(actualizar,8000);window.addEventListener('focus',actualizar);document.addEventListener('visibilitychange',actualizar);d.addEventListener('close',()=>{closed=true;clearInterval(timer);window.removeEventListener('focus',actualizar);document.removeEventListener('visibilitychange',actualizar);},{once:true});});
  void cargar();return box;
 }
 async function manuales(c){requireOperator();const d=modal('Anexo 2 · '+c.nombre);d._body.append(vistaManuales(c,false));}
 function adjuntar(c,m,done){requireOperator();const d=modal('Adjuntar PDF firmado · Anexo 2'),f=node('form'),archivo=field('PDF firmado · hasta 10 MB',{type:'file',accept:'application/pdf',required:true});f.append(text('p','Adjunta el PDF de aceptación firmado. Será la versión vigente y se invalidará el enlace anterior.'),archivo.wrap);formSave(d,f,async()=>{await api('manualAttach',{...cid(c),manualId:m.id,revisionEsperada:m.respaldoRevision||0,archivo:await fileData(archivo.input.files[0])});await done();},'Guardar PDF firmado');d._body.append(f);}
 function borrarManual(c,m,done){requireOperator();const d=modal('Borrar Anexo 2',{wide:false}),f=node('form'),clave=field('Clave de borrado',{type:'password',required:true,autocomplete:'off'}),motivo=field('Motivo',{multiline:true,required:true,maxLength:2000});f.append(text('p','Se invalidará el documento y su enlace. Se conserva la auditoría. No se permite borrar si existen movimientos o revisión de devolución asociados.'),clave.wrap,motivo.wrap);formSave(d,f,async()=>{try{await api('manualDelete',{...cid(c),manualId:m.id,claveBorrado:clave.input.value,motivo:motivo.input.value});await done();}finally{clave.input.value='';}},'Confirmar borrado');d._body.append(f);}

 async function aceptacion(c,m){const r=await api('manualRead',{...cid(c),manualId:m.id}),d=modal('Aceptación · Anexo 2');d._body.append(text('h3',r.persona.nombre+' · '+r.persona.rut),text('p',r.manual.nombre+' · '+r.manual.version),text('p',r.aceptacion),text('p','Firmado: '+String(r.firmadoEn||'')));if(r.firma)d._body.append(node('img',{src:r.firma,alt:'Firma de aceptación',class:'signimg'}));if(r.adjunto)d._body.append(button('Ver PDF firmado adjunto',async()=>showFile(await api('manualFile',{...cid(c),manualId:m.id,respaldo:true}),'Anexo 2 firmado')));const envios=await api('documentEmails',cid(c)),q=envios.filas.find(q=>q.origenId===m.id&&Number(q.revisionOnline||0)===Number(m.revisionOnline||0)&&['manual','manual_externo'].includes(q.tipo)&&q.tienePDF);if(q)d._body.append(button('Ver / descargar Anexo 2 firmado',async()=>showFile(await api('documentEmailFile',{...cid(c),correoId:q.id}),'Anexo 2 firmado'),'primary'));}
 async function correos(c,tipo='',origenIds=null){requireOperator();const d=modal('Documentos firmados y correo · '+c.nombre),list=node('div');async function cargar(){const r=await api('documentEmails',cid(c));if(!d.open)return;const filas=r.filas.filter(q=>(!tipo||q.tipo.startsWith(tipo))&&Number(q.anoViaje)===state.ano&&(!origenIds||origenIds.includes(q.documentoId||q.origenId)));list.replaceChildren();for(const q of filas){const b=node('section',{class:'doccard'},text('h3',q.tipo+' · '+(est[q.estado]||q.estado)),text('p',q.correo||'Sin correo válido'),text('p',q.error||''));if(q.tienePDF)b.append(button('Descargar / ver PDF firmado',async()=>showFile(await api('documentEmailFile',{...cid(c),correoId:q.id}),'Documento firmado')));if(['error','sin_correo','revision_manual'].includes(q.estado))b.append(button('Reintentar envío',async()=>{const incierto=q.estado==='revision_manual';if(!confirm(incierto?'El envío anterior podría haber salido. Verifica el correo antes de continuar. ¿Reintentar aceptando un posible duplicado?':'Se utilizará el correo actual de la ficha. ¿Reintentar?'))return;await api('documentEmailRetry',{...cid(c),correoId:q.id,confirmarPosibleDuplicado:incierto});await cargar();}));list.append(b);}if(!filas.length)list.append(text('p','Sin envíos registrados. Las nuevas firmas y adjuntos generarán su copia automáticamente.'));}d._body.append(text('p','La firma se guarda aunque falle el correo. “Aceptado” indica recepción por el servicio de correo; no confirma lectura ni entrega en la casilla.','mini'),button('Actualizar estado',cargar),list);await cargar();}
 function revisarGeneral(c,onSaved){requireOperator();return abrirCierreEquipamiento({api,modal,coordinadorId:c.id,nombre:c.nombre,onSaved});}
 async function revisar(e,continuar){requireOperator();const r=await api('returnReviewRead',{coordinadorId:e.coordinadorId,entregaId:e.id}),actual=r.entrega,prev=r.revision,d=modal('Cerrar equipamiento del viaje · '+actual.coordinador),f=node('form'),controls=[],cantidades=[];
  f.append(text('p','Revisión física por folio para Bodega. Registra cantidades acumuladas, no solo las de hoy. Lo aprobado puede volver a Bodega; observado o rechazado permanece apartado. Los descuentos de pago se gestionan desde el cierre general del coordinador.','notice'));
  for(const[l,i]of actual.lineas.map((x,i)=>[x,i])){
   const old=prev?.lineas?.[i],b=node('section',{class:'doccard'},text('h3',l.nombre+' · '+(l.talla||'Sin talla')+' · '+l.cantidad+' entregadas'));
   if(l.rectificacion){controls.push({read:()=>({})});continue;}
   if(l.cortesia){b.append(text('p','Cortesía · sin obligación de devolución'));controls.push({read:()=>({})});f.append(b);continue;}
   const recibido=l.devuelto||0,values=old||{aprobado:recibido,observado:0,rechazado:0,noDevuelto:0,pendiente:l.cantidad-recibido},inputs={},grid=node('div',{class:'formgrid'});
   for(const[k,label]of [['aprobado','Devuelto y aprobado'],['observado','Recibido con observaciones'],['rechazado','Recibido y rechazado por estado'],['noDevuelto','No devuelto / faltante confirmado'],['pendiente','Pendiente de revisar']]){const x=field(label,{type:'number',min:0,max:l.cantidad,step:1,required:true},values[k]||0);inputs[k]=x.input;grid.append(x.wrap);}
   cantidades.push({inputs,total:l.cantidad});
   const comment=field('Comentario / motivo',{multiline:true,maxLength:2000},old?.comentario||''),photo=field('Respaldo opcional · foto o PDF, hasta 5 MB',{type:'file',accept:'image/jpeg,image/png,application/pdf'}),propuesto=field('Monto propuesto CLP',{type:'number',min:0,step:1,required:true},old?.cargo?.montoPropuesto||0),decision=field('Decisión del cargo',{options:[['pendiente','Pendiente de decisión'],['aprobado','Cargo autorizado'],['descartado','Sin cargo / descartado']]},old?.cargo?.estado||'pendiente'),aut=field('Monto autorizado CLP',{type:'number',min:0,step:1,required:true},old?.cargo?.montoAutorizado||0),motivo=field('Motivo de decisión del cargo',{multiline:true,maxLength:2000},old?.cargo?.motivo||'');decision.input.disabled=!admin();aut.input.readOnly=!admin();
   const suma=text('p','','mini');function contar(){const n=Object.values(inputs).reduce((n,x)=>n+Number(x.value||0),0);suma.textContent=`Revisadas / pendientes: ${n} de ${l.cantidad} · Valor unitario firmado: $${Number(l.valor||0).toLocaleString('es-CL')}`;}Object.values(inputs).forEach(x=>x.oninput=contar);contar();
   b.append(grid,suma,comment.wrap,photo.wrap,propuesto.wrap,decision.wrap,aut.wrap,motivo.wrap);if(old?.evidencia)b.append(button('Ver respaldo actual',async()=>showFile(await api('returnEvidenceRead',{coordinadorId:e.coordinadorId,entregaId:e.id,linea:i}),'Respaldo devolución')));
   controls.push({read:async()=>{const file=photo.input.files[0];return {...Object.fromEntries(Object.entries(inputs).map(([k,x])=>[k,Number(x.value)])),comentario:comment.input.value,montoPropuesto:Number(propuesto.input.value),cargoEstado:decision.input.value,montoAutorizado:Number(aut.input.value),motivoCargo:motivo.input.value,...(file?{archivo:await fileData(file,5*1024*1024)}:{})};}});f.append(b);
  }
  f.prepend(button('Devolvió todo',()=>{
   if(cantidades.some(({inputs})=>['observado','rechazado','noDevuelto'].some(k=>Number(inputs[k].value))))
     throw new Error('Hay cantidades observadas, rechazadas o faltantes. Revisa esas líneas en el detalle.');
   for(const {inputs,total} of cantidades){
     inputs.aprobado.value=total;
     inputs.pendiente.value=0;
     inputs.aprobado.dispatchEvent(new Event('input'));
   }
  },'primary'));
  const siguiente=node('input',{type:'checkbox'});
  if (continuar) f.append(node('label',{},siguiente,' Después de guardar, preparar continuidad para el próximo viaje'));
  formSave(d,f,async()=>{const lineas=[];for(const c of controls)lineas.push(await c.read());if(lineas.reduce((n,l)=>n+Math.ceil(String(l.archivo?.base64||'').length*3/4),0)>10*1024*1024)throw new Error('Los respaldos superan 10 MB en total. Guarda menos archivos por vez.');await api('returnReviewSave',{coordinadorId:e.coordinadorId,entregaId:e.id,revision:prev?.revision||0,lineas});if(siguiente.checked) await continuar();},'Guardar devolución');d._body.append(f);
 }
 async function firmarManual(token){
  document.body.replaceChildren();const main=node('main',{class:'wrap'}),panel=node('section',{class:'panel'}),status=text('p','Cargando manual…','notice');status.id='status';main.append(panel,status);document.body.append(main);let objectURL;
  try{const r=await api('manualPublicGet',{token},undefined,true),archivo=await api('manualPublicFile',{token},undefined,true);const bytes=Uint8Array.from(atob(archivo.base64),c=>c.charCodeAt(0));objectURL=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
   panel.append(text('h1','Anexo 2 · Manual'),text('p',r.persona.nombre+' · RUT '+r.persona.rut),text('p','Año '+r.anoViaje+' · Versión '+r.manual.version),node('a',{href:objectURL,target:'_blank',rel:'noopener',class:'btn',text:'Abrir / descargar manual PDF'}),node('iframe',{src:objectURL,title:'Manual de coordinadores',style:'width:100%;height:60dvh;border:1px solid #dce3ed;margin:16px 0'}),text('p',r.aceptacion));
   if(r.contratos?.length)panel.append(text('h2','Contratos cubiertos'),node('ul',{},...r.contratos.map(v=>text('li',v.nombre+' · '+v.id))));
   if(r.estado!=='pendiente'){status.textContent='La aceptación ya fue registrada.';return;}
   const check=node('input',{type:'checkbox'}),firma=capturaFirma(),rid=crypto.randomUUID();panel.append(node('p',{},node('label',{},check,' He leído, comprendido y acepto el manual indicado.')),firma.element,button('Firmar aceptación del manual',async()=>{if(!check.checked||!firma.value())throw new Error('Confirma la aceptación y dibuja tu firma.');await api('manualPublicSign',{token,sha256:r.manual.sha256,acepto:true,firma:firma.value()},rid,true);panel.replaceChildren(text('h1','Aceptación firmada'),text('p','Se enviará una copia al correo '+r.persona.correo));status.textContent='Firma registrada correctamente.';URL.revokeObjectURL(objectURL);},'primary'));status.textContent='Abre el manual completo y revisa su contenido antes de firmar.';
  }catch(e){status.textContent=e.message;}
 }
 return {panel,revisar,revisarGeneral,firmarManual,correos};
}
