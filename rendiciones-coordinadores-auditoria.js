const endpoint = 'https://southamerica-west1-sist-op-rt.cloudfunctions.net/controlCoordinadoresApi';
const numero = new Intl.NumberFormat('es-CL',{maximumFractionDigits:6});
const clp = valor => '$'+numero.format(valor)+' CLP';

function nodo(tag, texto, clase) {
  const el = document.createElement(tag);
  if (texto) el.textContent = texto;
  if (clase) el.className = clase;
  return el;
}

function enlace(texto, url) {
  if (!/^https:\/\//i.test(url || '')) return nodo('span','—');
  const a = nodo('a',texto);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function campo(label, valor, numerico = true) {
  const wrap = nodo('label',label);
  const input = nodo('input');
  input.type = numerico ? 'number' : 'text';
  if (numerico) { input.min = '0'; input.step = 'any'; }
  input.value = valor ?? '';
  wrap.append(input);
  return {wrap,input};
}

function tabla(contenedor, encabezados) {
  const marco = nodo('div','','ren-tabla');
  const t = nodo('table');
  const fila = t.createTHead().insertRow();
  for (const titulo of encabezados) {
    const th = nodo('th',titulo);
    th.scope = 'col';
    fila.append(th);
  }
  const cuerpo = t.createTBody();
  marco.append(t);
  contenedor.append(marco);
  return (...valores) => {
    const tr = cuerpo.insertRow();
    valores.forEach(valor => tr.insertCell().append(valor));
  };
}

export function instalarAuditoriaRendicion({auth, seleccionar, categorias, viajesDelCoord, actualizarActa}) {
  let grupo = '';
  let preferencia = '';
  let generacion = 0;
  let alActualizar = null;
  async function api(action,data) {
    const usuario = auth.currentUser;
    if (!usuario) throw new Error('Inicia sesión.');
    let operadorToken = '';
    try { operadorToken = JSON.parse(sessionStorage.getItem('rt-control-op-'+usuario.uid))?.token || ''; }
    catch { /* La sesión de operador es opcional para consultar. */ }
    const token = await usuario.getIdToken();
    const respuesta = await fetch(endpoint,{
      method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({action,data,operadorToken})
    });
    const json = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok || !json.ok) throw new Error(json.error || 'No se pudo completar la consulta.');
    return json;
  }

  return async function actualizar(grupoId, coordinadorPreferido = '') {
    const raiz = document.getElementById('auditoriaIndividual');
    const extras = document.getElementById('ajustesYDocumentos');
    if (!raiz || (grupo === grupoId && preferencia === coordinadorPreferido)) return;
    grupo = grupoId;
    preferencia = coordinadorPreferido;
    if (alActualizar) raiz.removeEventListener('rendicionActualizada',alActualizar);
    actualizarActa?.(null);
    ++generacion;
    if (extras) { extras.hidden = true; raiz.before(extras); }
    raiz.replaceChildren();
    raiz.hidden = !grupo;
    if (!grupo) return;

    const cabecera = nodo('div','','ren-seccion');
    const controles = nodo('div','','ren-linea');
    const select = nodo('select');
    select.setAttribute('aria-label','Coordinador de la rendición');
    select.append(new Option('Selecciona al coordinador',''));
    const aviso = nodo('p');
    aviso.setAttribute('role','status');
    const contenido = nodo('div');
    const boton = (texto,accion) => {
      const b = nodo('button',texto);
      b.type = 'button';
      b.onclick = async () => {
        b.disabled = true;
        aviso.textContent = '';
        try { await accion(); } catch (error) { aviso.textContent = error.message; }
        finally { b.disabled = false; }
      };
      return b;
    };
    cabecera.append(nodo('h2','Rendición individual'),controles,aviso);
    const imprimir = boton('Imprimir acta',() => document.getElementById('btnImprimirRendicion')?.click());
    imprimir.hidden = true;
    controles.append(select,boton('Actualizar',() => select.value ? cargar(true) : personas()),imprimir);
    raiz.append(cabecera,contenido);
    select.onchange = () => { void cargar(true); };
    alActualizar = () => { void cargar(); };
    raiz.addEventListener('rendicionActualizada',alActualizar);
    await seleccionar?.('');
    if (grupo !== grupoId) return;

    async function personas() {
      const {personas:lista} = await api('rendicionPersonas',{grupoId});
      if (grupo !== grupoId) return;
      select.replaceChildren(new Option('Selecciona al coordinador',''),
        ...lista.map(([id,nombre])=>new Option(nombre,id)));
      const elegido = lista.find(([id])=>id===coordinadorPreferido);
      if (elegido || lista.length === 1 && !coordinadorPreferido) {
        select.value = (elegido || lista[0])[0];
        await cargar(true);
      } else if (coordinadorPreferido && lista.length) {
        aviso.textContent = 'Elige al coordinador de este grupo.';
      }
      if (!lista.length) aviso.textContent = 'No hay coordinadores disponibles para este grupo.';
    }

    async function cargar(sincronizar = false) {
      const turno = ++generacion;
      const seleccion = {grupoId,coordinadorId:select.value};
      if (extras) { extras.hidden = true; raiz.before(extras); }
      imprimir.hidden = true;
      contenido.replaceChildren();
      actualizarActa?.(null);
      aviso.textContent = '';
      try {
        if (sincronizar) await seleccionar?.(seleccion.coordinadorId);
        if (!seleccion.coordinadorId || turno !== generacion) return;
        const {ficha,huella,aprobado,puedeResolverCargo,aprobacionVigente} = await api('rendicionConsultar',seleccion);
        if (turno !== generacion || grupoId !== grupo) return;
        actualizarActa?.({ficha, aprobado:aprobado?.pago || aprobado?.lotePagoId || aprobacionVigente ? aprobado : null});
        pintar(ficha,huella,aprobado,puedeResolverCargo,seleccion,aprobacionVigente);
        imprimir.hidden = false;
      } catch (error) {
        if (turno === generacion) aviso.textContent = error.message;
      }
    }

    function pintar(ficha,huella,aprobado,puedeResolverCargo,seleccion,aprobacionVigente) {
      const seccion = titulo => {
        const s = nodo('section','','ren-seccion');
        s.append(nodo('h3',titulo));
        contenido.append(s);
        return s;
      };
      const pagado = Boolean(aprobado?.pago || aprobado?.lotePagoId);
      const pendientes = ficha.gastos.filter(g=>!g.aprobado && !g.anulado && !g.rechazado);
      const materialPendiente = ficha.material.filter(x=>x.pendiente);
      const sinTasa = [...ficha.abonos,...ficha.gastos.filter(x=>x.aprobado)].filter(x=>x.moneda !== 'USD' && x.equivalenteCLP === null);
      const problemas = [];
      if (pendientes.length) problemas.push(pendientes.length+' gastos por revisar');
      if (ficha.sinAsignar.length) problemas.push(ficha.sinAsignar.length+' abonos por asignar');
      if (sinTasa.length) problemas.push(sinTasa.length+' movimientos sin tipo de cambio');
      if (ficha.pax === null) problemas.push('pasajeros efectivos pendientes');
      const docs = ficha.documentos || {};
      if (!['vigente','no_aplica'].includes(ficha.contrato.estado)) problemas.push('bruto contractual pendiente');
      if (ficha.contrato.estado==='no_aplica' && !docs.boleta?.brutoAcordado) problemas.push('honorarios brutos pendientes');
      if (!docs.boleta?.revisado || !ficha.boleta) problemas.push('boleta por revisar');
      for (const moneda of ['CLP','USD']) if (!docs[moneda]?.revisado) problemas.push('devolución '+moneda+' por revisar');
      if (!ficha.cerrado) problemas.push('cierre individual pendiente');

      const resumen = seccion(ficha.nombre+' · '+ficha.nombreGrupo+' · '+grupoId);
      resumen.append(nodo('p',(ficha.pax ?? 'Sin datos de')+' pasajeros efectivos'));
      if (!pagado && problemas.length) resumen.append(nodo('p','Pendiente: '+problemas.join(' · '),'ren-alerta'));
      const cambiar = async (accion,payload) => {
        await api(accion,{...seleccion,huella,...payload});
        if (grupo === grupoId && select.value === seleccion.coordinadorId) await cargar(true);
      };

      let editorActivo = null;
      function abrirEditor(editor) {
        if (editorActivo && editorActivo!==editor) editorActivo.hidden = true;
        editorActivo = editor;
        editor.hidden = false;
        editor.querySelector('input:not([type=checkbox]),select')?.focus();
      }
      function editarEnFila(acciones,editor) {
        editor.hidden = true;
        acciones.append(boton('Editar',()=>abrirEditor(editor)),editor);
        editor.append(boton('Cancelar',()=>{editor.hidden=true;}));
      }

      const gastos = seccion('Gastos y abonos del viaje');
      const hayCambio = ficha.gastos.some(g=>g.moneda!=='CLP');
      const gastoFila = tabla(gastos,['Fecha','Gasto','Autor','Declarado','Aprobado',
        ...(hayCambio?['Tipo de cambio']:[]),'Equivalente CLP','Categoría','Estado y acciones','Comprobante']);
      for (const g of ficha.gastos.filter(gasto => !gasto.rechazado || gasto.anulado)) {
        const acciones = nodo('div','','ren-acciones');
        const excluido = g.anulado || g.rechazado;
        acciones.append(nodo('div',g.anulado ? 'Anulado · '+g.motivo :
          g.rechazado ? 'Rechazado en Portal · Excluido' : g.aprobado ? 'Aprobado' : 'Pendiente'));
        if (!pagado && !excluido) {
          const editor = nodo('div','','ren-edicion');
          const importe = campo('Monto '+g.moneda,g.aprobado ? g.monto : g.declarado);
          const factor = campo('CLP por '+g.moneda,g.tipoCambio);
          const categoria = nodo('select');
          categoria.setAttribute('aria-label','Categoría del gasto');
          categoria.append(...[...new Set([...(categorias || []),g.categoria])].filter(Boolean)
            .map(x=>new Option(x,x,x===g.categoria,x===g.categoria)));
          const etiquetaCategoria = nodo('label','Categoría');
          etiquetaCategoria.append(categoria);
          const eq = nodo('span');
          const calcular = () => {
            const tasa = g.moneda==='CLP'?1:Number(factor.input.value);
            eq.textContent = tasa>0 ? clp(Math.round(Number(importe.input.value)*tasa)) : 'Tipo de cambio pendiente';
          };
          importe.input.oninput = factor.input.oninput = calcular;
          calcular();
          const guardar = (valor,tipoCambio,nuevaCategoria) => cambiar('rendicionGastoGuardar',{
            movimientoId:g.id,monto:valor,tipoCambio,categoria:nuevaCategoria
          });
          if (!g.aprobado && (g.moneda==='CLP' || g.moneda==='USD' || g.tipoCambio)) {
            acciones.append(boton('Aprobar',()=>guardar(g.declarado,g.tipoCambio,g.categoria)));
          }
          editarEnFila(acciones,editor);
          editor.append(importe.wrap,...(g.moneda==='CLP'?[]:[factor.wrap]),etiquetaCategoria,eq,
            boton(g.aprobado?'Guardar ajuste':'Guardar y aprobar',()=>{
              if (!importe.input.value || !importe.input.checkValidity()) throw new Error('Indica el monto aprobado.');
              return guardar(importe.input.value,factor.input.value,categoria.value);
            }));
          const mas = nodo('details');
          mas.append(nodo('summary','Más acciones'),boton('Anular',()=>{
            const motivo = prompt('Motivo de anulación del gasto');
            if (motivo?.trim()) return cambiar('rendicionGastoGuardar',{movimientoId:g.id,anular:true,motivo});
          }));
          acciones.append(mas);
        }
        const fecha = g.fecha ? new Date(g.fecha).toLocaleDateString('es-CL',{timeZone:'America/Santiago'}) : '—';
        gastoFila(fecha,g.asunto,g.autor,nodo('span',g.moneda+' '+numero.format(g.declarado),'ren-importe'),
          g.aprobado?numero.format(g.monto):'—',...(hayCambio?[g.moneda==='CLP'?'—':g.tipoCambio?numero.format(g.tipoCambio):'Pendiente']:[]),
          excluido||g.equivalenteCLP===null?'—':clp(g.equivalenteCLP),g.categoria,acciones,enlace('Ver',g.comprobante));
      }
      if (!ficha.gastos.length) gastos.append(nodo('p','Sin gastos registrados.'));
      if (extras && !pagado) { extras.hidden = false; gastos.append(extras); }
      const abonos = seccion('Abonos');
      const abonoFila = tabla(abonos,['Concepto','Monto original','Tipo de cambio','Equivalente CLP','Acción']);
      for (const a of [...ficha.abonos,...ficha.sinAsignar.map(x=>({...x,sinAsignar:true})),...(ficha.abonosPendientes || [])]) {
        const tipo = campo('CLP por '+a.moneda,a.tipoCambio);
        const eq = nodo('span',a.equivalenteCLP === null ? 'Pendiente' : clp(a.equivalenteCLP));
        tipo.input.oninput = () => {
          const v = Number(tipo.input.value);
          eq.textContent = v>0 ? clp(Math.round(v*a.monto)) : 'Pendiente';
        };
        const accion = !a.confirmado ? 'Sin confirmar en origen' : a.sinAsignar ? 'Efectuado · Por identificar' : 'Efectuado · Asignado';
        const acciones = nodo('div',accion);
        if (a.sinAsignar && !pagado) acciones.append(boton('Asignar',() => {
          if (confirm('¿Confirmas que '+ficha.nombre+' recibió este abono?')) return cambiar('rendicionAsignarAbono',{abonoId:a.id});
        }));
        if (a.confirmado && !a.sinAsignar && !pagado) acciones.append(boton('Desasignar',() => {
          if (confirm('¿Quitar el destinatario de este abono efectuado?')) return cambiar('rendicionDesasignarAbono',{abonoId:a.id});
        }));
        if (a.confirmado && !a.sinAsignar && a.moneda!=='CLP' && !pagado) acciones.append(boton('Guardar tasa',
          () => cambiar('rendicionAbonoTasa',{movimientoId:a.id,tipoCambio:tipo.input.value})));
        abonoFila(a.asunto,a.moneda+' '+numero.format(a.monto),a.moneda==='CLP'?'—':
          a.sinAsignar||!a.confirmado||pagado?(a.tipoCambio?numero.format(a.tipoCambio):'—'):tipo.wrap,eq,acciones);
      }
      if (!ficha.abonos.length && !ficha.sinAsignar.length && !ficha.abonosPendientes?.length) abonos.append(nodo('p','Sin abonos registrados.'));

      function archivoGuardado(tipo,respaldo) {
        if (!respaldo?.startsWith('privado:')) return enlace('Ver respaldo',respaldo);
        return boton('Abrir respaldo',async ()=>{
          const {base64,mime} = await api('rendicionArchivoLeer',{...seleccion,tipo});
          const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:mime}));
          const a = nodo('a');
          a.href = url;
          a.download = tipo+(mime==='application/pdf'?'.pdf':'.'+mime.split('/').pop());
          a.click();
          setTimeout(()=>URL.revokeObjectURL(url),60000);
        });
      }
      async function leerArchivo(input) {
        const archivo = input.files[0];
        if (!archivo) return undefined;
        if (archivo.size>5*1024*1024) throw new Error('El respaldo debe pesar hasta 5 MB.');
        const base64 = await new Promise((resolve,reject)=>{
          const reader = new FileReader();
          reader.onload = ()=>resolve(String(reader.result).split(',')[1]);
          reader.onerror = ()=>reject(new Error('No se pudo leer el archivo.'));
          reader.readAsDataURL(archivo);
        });
        return {base64,mime:archivo.type,nombre:archivo.name};
      }
      function controlesDocumento(tipo,actual,origen,acciones) {
        if (pagado) return;
        const editor = nodo('div','','ren-edicion');
        const archivo = nodo('input');
        archivo.type = 'file';
        archivo.accept = 'application/pdf,image/jpeg,image/png,image/webp';
        const etiqueta = nodo('label','Adjuntar o reemplazar respaldo');
        etiqueta.append(archivo);
        const payload = {tipo,noAplica:actual.noAplica===true};
        const valores = new Map();
        const add = (clave,label,valor) => {
          const f = campo(label,valor);
          valores.set(clave,f.input);
          editor.append(f.wrap);
        };
        let historico;
        if (tipo==='boleta') {
          if (ficha.contrato.estado==='no_aplica') add('brutoAcordado','Honorarios brutos acordados CLP',actual.brutoAcordado ?? ficha.brutoSugerido);
          add('bruto','Bruto constatado CLP',actual.bruto ?? ficha.contrato.totalBruto ?? ficha.brutoSugerido);
          add('liquido','Líquido constatado CLP',actual.liquido);
        } else {
          add('monto','Monto real '+tipo,actual.monto ?? origen?.monto);
          if (tipo==='USD' && actual.tipoCambio) payload.tipoCambio = actual.tipoCambio;
        }
        const respaldoHistorico = tipo==='boleta' ? (!ficha.boleta && ficha.boletaGrupal) :
          (!actual.respaldo && !origen?.respaldo && ficha.devolucionesHistoricas?.[tipo]);
        if (respaldoHistorico) {
          historico = nodo('input');
          historico.type = 'checkbox';
          const label = nodo('label','Asociar el respaldo histórico a este coordinador');
          label.append(historico);
          editor.append(label,enlace('Ver respaldo histórico',respaldoHistorico));
        }
        editarEnFila(acciones,editor);
        editor.append(etiqueta,boton('Guardar',async()=>{
          await cambiar('rendicionDocumentoGuardar',{tipo,archivo:await leerArchivo(archivo),
            usarHistorica:historico?.checked || false,
            ...Object.fromEntries([...valores].map(([clave,input])=>[clave,input.value]))});
        }));
        if (tipo!=='boleta' && !actual.noAplica) acciones.append(boton('No hubo devolución',()=>{
          if (confirm('¿Confirmas que no hubo devolución en '+tipo+'?')) return cambiar('rendicionDocumentoGuardar',{tipo,noAplica:true});
        }));
        if (!actual.revisado && (actual.respaldo || actual.noAplica)) acciones.append(boton('Marcar revisado',()=>
          cambiar('rendicionDocumentoGuardar',{...actual,...payload,respaldo:undefined,revisado:true})));
      }
      const equipo = seccion('Equipamiento');
      if (!ficha.material.length) equipo.append(nodo('p','Sin registro de equipamiento para este viaje.'));
      if (materialPendiente.length && !puedeResolverCargo && !pagado) equipo.append(nodo('p','Para decidir cargos, activa Administración en Control Coordinadores en este sitio o ingresa como Sistemas.'));
      const porFolio = new Map();
      for (const item of ficha.material) {
        if (!porFolio.has(item.folio)) porFolio.set(item.folio,[]);
        porFolio.get(item.folio).push(item);
      }
      for (const [folio,items] of porFolio) {
        const detalle = nodo('details');
        detalle.open = items.some(x=>x.pendiente || x.cargo || x.faltante);
        detalle.append(nodo('summary','Folio '+folio+' · '+items.filter(x=>x.pendiente).length+' pendientes'));
        equipo.append(detalle);
        const disponibles = items.filter(x=>x.pendiente && x.disponible && !x.transferido && !x.cargo && !x.faltante && !x.rechazado && !x.observado);
        const destinos = (viajesDelCoord?.(seleccion.coordinadorId) || []).filter(v=>v.id!==grupoId && v.inicio>ficha.fechaViaje);
        if (disponibles.length && destinos.length && puedeResolverCargo && !pagado) {
          const acciones = nodo('div');
          const editor = nodo('div','','ren-edicion');
          const elegir = nodo('select');
          elegir.setAttribute('aria-label','Viaje siguiente');
          elegir.append(new Option('Selecciona viaje siguiente',''),...destinos.map(v=>new Option(v.nombre+' · '+v.id,v.id)));
          const checks = disponibles.map(x=>{
            const check = nodo('input'); check.type = 'checkbox'; check.value = String(x.indice);
            const label = nodo('label',x.articulo+' · '+x.disponible);
            label.append(check); editor.append(label);
            return check;
          });
          editarEnFila(acciones,editor);
          acciones.firstElementChild.textContent = 'Continúa en otro viaje';
          editor.prepend(elegir);
          editor.append(boton('Marcar todos',()=>{checks.forEach(x=>x.checked=true);}),
            boton('Confirmar continuidad',()=>cambiar('rendicionContinuidad',{folio,destino:elegir.value,
              lineas:checks.filter(x=>x.checked).map(x=>Number(x.value))})));
          detalle.append(acciones);
        }
        const equipoFila = tabla(detalle,['Artículo','Devuelto','Traspasado','Faltante / daño','Cargo']);
        for (const x of items) {
          const cargo = nodo('div',x.pendiente ? (x.porClasificar ? 'Devolución por clasificar' : x.maxCargo ? 'Pendiente de decisión de cobro' : 'Devolución pendiente de revisar') :
            x.transferido>0 && x.transferido+x.devuelto>=x.unidades ? 'En custodia · $0' :
            x.estadoCargo === 'descartado' ? 'No cobrar · $0' : clp(x.cargo));
          if (x.destinos?.length) cargo.append(nodo('div','Continúa en '+[...new Set(x.destinos)].join(', ')));
          if (x.motivo) cargo.append(nodo('div',x.motivo));
          if ((x.maxCargo > 0 || x.porClasificar > 0) && x.revision && puedeResolverCargo && !pagado) {
            const guardar = cobrar => {
              const confirmarFaltante = x.porClasificar > 0;
              if (confirmarFaltante && !confirm('¿Confirmas que '+x.porClasificar+' unidades pendientes no fueron devueltas?')) return;
              const maximo = x.maxCargo + (confirmarFaltante ? x.porClasificar*x.valorUnitario : 0);
              const monto = cobrar ? prompt('Cargo máximo '+clp(maximo),String(x.cargo || maximo)) : 0;
              if (monto === null) return;
              const motivo = prompt(cobrar?'Motivo del cargo':'Motivo para no cobrar',x.motivo || '');
              if (motivo?.trim()) return cambiar('rendicionCargoResolver',{folio:x.folio,indice:x.indice,cobrar,monto,motivo,confirmarFaltante});
            };
            cargo.append(boton(x.cargo?'Modificar cargo':'Cobrar',()=>guardar(true)),boton('No cobrar',()=>guardar(false)));
          }
          equipoFila(x.articulo,String(x.devuelto)+' de '+x.unidades,String(x.transferido),
            [x.faltante+' no recibidos',x.rechazado+' rechazados',x.observado+' observados',...(x.porClasificar?[x.porClasificar+' por clasificar']:[])].join(' · '),cargo);
        }
      }

      const documentos = seccion('Documentos del coordinador');
      const filaDocumento = tabla(documentos,['Documento','Respaldo','Monto','Estado','Acciones']);
      for (const [moneda,titulo] of [['CLP','Transferencia de devolución CLP'],['USD','Foto de billetes USD']]) {
        const actual = docs[moneda] || {};
        const origen = ficha.devolucionesPortal?.find(x=>x.moneda===moneda);
        const respaldo = actual.noAplica ? '' : actual.respaldo || origen?.respaldo;
        const historico = !actual.noAplica && !respaldo && ficha.devolucionesHistoricas?.[moneda];
        const esperado = ficha.devolucionEsperada?.[moneda];
        const verificado = actual.revisado
          ? (actual.noAplica ? 0 : Number(actual.monto || 0)) : null;
        const formato = valor => moneda + ' ' + numero.format(valor);
        const importe = nodo('div');
        importe.append(nodo('div', esperado == null ? 'Saldo del cierre sin informar' : 'Saldo del cierre: ' + formato(esperado)));
        if (origen?.monto != null) importe.append(nodo('div', 'Informado por el coordinador: ' + formato(origen.monto)));
        if (!actual.revisado && actual.monto != null) importe.append(nodo('div', 'Ingresado en Auditoría: ' + formato(actual.monto)));
        if (verificado != null) {
          importe.append(nodo('div', 'Verificado: ' + formato(verificado)));
          if (esperado != null) importe.append(nodo('div',
            'Saldo del cierre sin devolver: ' + formato(Math.max(0, esperado - verificado))));
        }
        if (!actual.noAplica && moneda==='USD' && actual.tipoCambio) {
          importe.append(nodo('div',numero.format(actual.tipoCambio)+' CLP por USD'));
        }
        const estado = actual.noAplica ? 'No hubo devolución'+(actual.revisado?' · Revisado':' · Por revisar') :
          actual.revisado ? 'Revisado' : historico ? 'Histórico por asociar' :
          respaldo && !(actual.monto ?? origen?.monto) ? 'Monto por verificar' : respaldo ? 'Por revisar' : 'Sin respaldo localizado';
        const acciones = nodo('div','','ren-acciones');
        controlesDocumento(moneda,actual,origen,acciones);
        filaDocumento(titulo,respaldo ? archivoGuardado(moneda,respaldo) :
          historico ? enlace('Ver respaldo histórico',historico) : '—',importe,estado,acciones);
      }

      const cb = docs.boleta || {};
      const bruto = ficha.contrato.estado==='no_aplica' ? cb.brutoAcordado : ficha.contrato.totalBruto;
      const honorarios = nodo('div',bruto ? 'Bruto acordado '+clp(bruto) :
        ficha.brutoSugerido ? 'Bruto sugerido '+clp(ficha.brutoSugerido) : 'Bruto acordado pendiente');
      if (cb.bruto) honorarios.append(nodo('div','Bruto de boleta '+clp(cb.bruto)));
      if (cb.liquido) honorarios.append(nodo('div','Líquido de boleta '+clp(cb.liquido)));
      const accionesBoleta = nodo('div','','ren-acciones');
      controlesDocumento('boleta',cb,null,accionesBoleta);
      const respaldo = ficha.boleta ? archivoGuardado('boleta',ficha.boleta) :
        ficha.boletaGrupal ? enlace('Ver respaldo histórico',ficha.boletaGrupal) : '—';
      filaDocumento('Boleta de honorarios',respaldo,honorarios,cb.revisado ? 'Revisada' :
        ficha.boleta ? 'Por revisar' : ficha.boletaGrupal ? 'Histórico por asociar' : 'Sin respaldo localizado',accionesBoleta);
      if (ficha.contrato.motivo) documentos.append(nodo('p',ficha.contrato.motivo,'ren-alerta'));

      const pago = seccion('Cierre de auditoría');
      const gastosAprobados = ficha.gastos.filter(x=>x.aprobado);
      const saldo = moneda => {
        const suma = items => items.reduce((n,x) => n +
          (moneda === 'USD' ? (x.moneda === 'USD' ? x.monto : 0) :
            (x.moneda === 'USD' ? 0 : x.equivalenteCLP ?? 0)),0);
        const devuelto = docs[moneda]?.revisado && !docs[moneda].noAplica ? Number(docs[moneda].monto) : 0;
        const ajustes = moneda === 'CLP' ? ficha.descuentos.reduce((n,x)=>n+x.monto,0) : 0;
        return suma(ficha.abonos)-suma(gastosAprobados)-devuelto+ajustes;
      };
      const fila = tabla(pago,['Concepto','Monto']);
      fila('Bruto acordado',clp(bruto || 0));
      fila('Líquido de boleta',clp(cb.liquido || 0));
      fila('Saldo CLP (positivo a favor de Rai Trai)',clp(saldo('CLP')));
      fila('Saldo USD (positivo a favor de Rai Trai)','USD '+numero.format(saldo('USD')));
      fila('Proyección CLP antes de revisión de pago',clp(Number(cb.liquido || 0)-saldo('CLP')));
      if (aprobado?.pago) pago.append(nodo('p','Pago registrado · '+clp(aprobado.pago.monto),'ren-total'));
      else if (aprobado?.lotePagoId) pago.append(nodo('p','Incluido en lote bancario','ren-total'));
      else if (aprobacionVigente) pago.append(nodo('p','Rendición finalizada · disponible en Control Coordinadores','ren-total'));
      else {
        const listo = !problemas.length && bruto>0 && cb.bruto===bruto && cb.liquido>0 && cb.liquido<=bruto;
        if (!listo) pago.append(nodo('p',problemas.join(' · ') || 'Verifica el bruto y el líquido de boleta.','ren-alerta'));
        if (listo) pago.append(boton('Finalizar rendición',async()=>{
          if (!confirm('¿Finalizar la auditoría y dejarla disponible para revisión de pago?')) return;
          await cambiar('rendicionAprobar',{});
          document.getElementById('btnImprimirRendicion')?.click();
        }));
      }
    }
    try { await personas(); } catch (error) { if (grupo===grupoId) aviso.textContent=error.message; }
  };
}
