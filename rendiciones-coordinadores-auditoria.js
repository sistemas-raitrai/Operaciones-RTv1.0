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
  if (!String(url || '').toLowerCase().startsWith('https:' + '/' + '/')) return nodo('span','—');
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

function estadoTabla(texto, tono) {
  return nodo('span',texto,'ren-estado ren-estado--'+tono);
}

function tabla(contenedor, encabezados, tipo = '') {
  const marco = nodo('div','','ren-tabla');
  const t = nodo('table','','ren-grilla'+(tipo ? ' ren-grilla--'+tipo : ''));
  const titulo = contenedor.querySelector('h3');
  if (titulo) {
    t.setAttribute('aria-label',titulo.textContent);
    if (tipo) {
      marco.tabIndex = 0;
      marco.setAttribute('role','region');
      marco.setAttribute('aria-label',titulo.textContent);
    }
  }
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
    valores.forEach((valor, indice) => {
      const celda = tr.insertCell();
      if (['Declarado','Aprobado','Monto original','Equivalente CLP'].includes(encabezados[indice])) {
        celda.classList.add('ren-cifra');
      }
      celda.append(valor);
    });
  };
}

export function instalarAuditoriaRendicion({auth, seleccionar, categorias, actualizarActa, personasAsignadas}) {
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
    let guardando = false;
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
    let actaActual;
    async function abrirActa(descargar, ventana) {
      const {seleccion} = actaActual;
      const version = Number(versionActa.value) || undefined;
      const archivo = await api('rendicionActaLeer',{...seleccion,version});
      const bytes = Uint8Array.from(atob(archivo.base64),caracter => caracter.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
      if (descargar) {
        const enlace = nodo('a');
        enlace.href = url;
        enlace.download = 'acta-rendicion-'+seleccion.grupoId+'-v'+archivo.version+'.pdf';
        enlace.click();
      } else ventana.location.replace(url);
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    const imprimir = boton('Imprimir acta',async () => {
      if (!actaActual) return document.getElementById('btnImprimirRendicion')?.click();
      const ventana = window.open('about:blank','_blank');
      if (!ventana) throw new Error('Permite las ventanas emergentes o usa Descargar PDF.');
      try { ventana.opener = null; await abrirActa(false,ventana); }
      catch (error) { ventana.close(); throw error; }
    });
    const descargar = boton('Descargar PDF',()=>abrirActa(true));
    descargar.hidden = true;
    const versionActa = nodo('select');
    versionActa.setAttribute('aria-label','Versión del acta');
    versionActa.hidden = true;
    imprimir.hidden = true;
    controles.append(select,boton('Actualizar',() => select.value ? cargar(true) : personas()),versionActa,imprimir,descargar);
    raiz.append(cabecera,contenido);
    select.onchange = () => { void cargar(true); };
    alActualizar = () => { void cargar(); };
    raiz.addEventListener('rendicionActualizada',alActualizar);
    await seleccionar?.('');
    if (grupo !== grupoId) return;

    async function personas() {
      const {personas:contratos} = await api('rendicionPersonas',{grupoId});
      const lista = [...new Map([...contratos,...(personasAsignadas?.(grupoId) || [])]
        .map(([id,nombre])=>[id,nombre])).entries()];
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

    async function cargar(sincronizar = false, conservar = false) {
      const turno = ++generacion;
      const seleccion = {grupoId,coordinadorId:select.value};
      if (!conservar) {
        if (extras) { extras.hidden = true; raiz.before(extras); }
        imprimir.hidden = descargar.hidden = versionActa.hidden = true;
        actaActual = null;
        contenido.replaceChildren();
        actualizarActa?.(null);
      }
      aviso.textContent = '';
      try {
        if (sincronizar) await seleccionar?.(seleccion.coordinadorId);
        if (!seleccion.coordinadorId || turno !== generacion) return;
        const {ficha,huella,aprobado,aprobacionVigente,actaRecuperable} = await api('rendicionConsultar',seleccion);
        if (turno !== generacion || grupoId !== grupo) return;
        const x = window.scrollX, y = window.scrollY;
        actualizarActa?.({ficha, aprobado:aprobado?.pago || aprobado?.lotePagoId || aprobacionVigente ? aprobado : null}, conservar);
        contenido.replaceChildren();
        pintar(ficha,huella,aprobado,seleccion,aprobacionVigente);
        actaActual = aprobado?.actaVersion || actaRecuperable ? {seleccion,version:aprobado?.actaVersion || 0} : null;
        versionActa.replaceChildren();
        for (let version = Number(actaActual?.version || 0); version >= 1; version--) {
          versionActa.append(new Option('Acta v'+version,String(version)));
        }
        versionActa.hidden = !actaActual || actaActual.version < 2;
        descargar.hidden = !actaActual;
        imprimir.textContent = actaActual ? 'Imprimir acta' : 'Vista previa (sin PDF archivado)';
        imprimir.hidden = false;
        if (conservar) {
          window.scrollTo({left:x,top:y,behavior:'instant'});
          aviso.textContent = 'Revisión guardada.';
        }
        return true;
      } catch (error) {
        if (turno === generacion) {
          aviso.textContent = conservar
            ? 'El cambio se guardó. Presiona Actualizar para ver el estado. '+error.message
            : error.message;
          if (conservar) imprimir.hidden = descargar.hidden = versionActa.hidden = true;
        }
      }
    }

    function pintar(ficha,huella,aprobado,seleccion,aprobacionVigente) {
      const seccion = titulo => {
        const s = nodo('section','','ren-seccion');
        s.append(nodo('h3',titulo));
        contenido.append(s);
        return s;
      };
      const pagado = Boolean(aprobado?.pago || aprobado?.lotePagoId);
      const pendientes = ficha.gastos.filter(g=>!g.aprobado && !g.anulado && !g.rechazado);
      const sinTasa = [...ficha.abonos,...ficha.gastos.filter(x=>x.aprobado)].filter(x=>x.moneda !== 'USD' && x.equivalenteCLP === null);
      const problemas = [];
      if (pendientes.length) problemas.push(pendientes.length+' gastos por revisar');
      if (ficha.sinAsignar.length) problemas.push(ficha.sinAsignar.length+' abonos por asignar');
      if(ficha.abonosCoordinadorPendientes?.length) problemas.push(ficha.abonosCoordinadorPendientes.length+' solicitudes de abono pendientes de confirmar o anular');
      if (sinTasa.length) problemas.push(sinTasa.length+' movimientos sin tipo de cambio');
      if (ficha.pax === null) problemas.push('pasajeros efectivos pendientes');
      const docs = ficha.documentos || {};
      if (ficha.viajeFuturo) problemas.push('el viaje aún no comienza');
      if (!['vigente','no_aplica','por_confirmar'].includes(ficha.contrato.estado)) problemas.push('bruto contractual pendiente');
      if (ficha.contrato.estado==='no_aplica' && !docs.boleta?.brutoAcordado) problemas.push('honorarios brutos pendientes');
      if (ficha.contrato.estado==='por_confirmar' && (!docs.boleta?.diasRemunerados || docs.boleta?.extraRegreso == null)) problemas.push('confirma días remunerados y adicional de regreso');
      if (!docs.boleta?.revisado || !ficha.boleta) problemas.push('boleta por revisar');
      for (const moneda of ['CLP','USD']) if (!docs[moneda]?.revisado) problemas.push('devolución '+moneda+' por revisar');
      if (!ficha.cerrado) problemas.push('cierre individual pendiente');

      const resumen = seccion(ficha.nombre+' · '+ficha.nombreGrupo+' · '+grupoId);
      resumen.append(nodo('p',(ficha.pax ?? 'Sin datos de')+' pasajeros efectivos'));
      if (!pagado && problemas.length) resumen.append(nodo('p','Pendiente: '+problemas.join(' · '),'ren-alerta'));
      const cambiar = async (accion,payload) => {
        if (guardando) return false;
        const turno = generacion;
        guardando = true;
        try {
          const datos = {...seleccion,huella,...payload};
          let resultado = await api(accion,datos);
          if (resultado.requiereConfirmarCoincidencia) {
            if (grupo !== grupoId || turno !== generacion || select.value !== seleccion.coordinadorId) return false;
            const lista = (resultado.coincidencias || []).map(x=>x.moneda+' '+numero.format(x.monto)).join(' · ');
            if (!confirm('ATENCIÓN: ya existe un abono efectuado por el mismo concepto y moneda en este grupo: '+lista+
              '. Solo continúa si este registro corresponde a OTRO pago realmente efectuado. ¿Confirmar igualmente?')) return false;
            resultado = await api(accion,{...datos,huellaCoincidencias:resultado.huellaCoincidencias});
            if (resultado.requiereConfirmarCoincidencia || resultado.guardado === false)
              throw new Error('Los abonos coincidentes cambiaron. Actualiza antes de confirmar.');
          }
          if (grupo === grupoId && turno === generacion && select.value === seleccion.coordinadorId) {
            return await cargar(false,true);
          }
          return false;
        } finally {
          guardando = false;
        }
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
        ...(hayCambio?['Tipo de cambio']:[]),'Equivalente CLP','Categoría','Estado','Comprobante','Acciones'],'gastos');
      for (const g of ficha.gastos.filter(gasto => !gasto.rechazado || gasto.anulado)) {
        const acciones = nodo('div','','ren-acciones');
        const excluido = g.anulado || g.rechazado;
        const estado = estadoTabla(g.anulado ? 'Anulado' :
          g.rechazado ? 'Rechazado en Portal' : g.aprobado ? 'Aprobado' : 'Pendiente',
          excluido ? 'neutro' : g.aprobado ? 'correcto' : 'pendiente');
        const detalleEstado = nodo('div','','ren-detalle-estado');
        detalleEstado.append(estado);
        if (g.anulado && g.motivo) detalleEstado.append(nodo('small',g.motivo));
        if (!pagado && !excluido) {
          const editor = nodo('div','','ren-edicion');
          const importe = campo('Monto '+g.moneda,g.aprobado ? g.monto : g.declarado);
          const factor = campo(g.moneda==='USD'?'CLP por USD (vacío: rendir en USD)':'CLP por '+g.moneda,g.tipoCambio);
          const categoria = nodo('select');
          categoria.setAttribute('aria-label','Categoría del gasto');
          categoria.append(...[...new Set([...(categorias || []),g.categoria])].filter(Boolean)
            .map(x=>new Option(x,x,x===g.categoria,x===g.categoria)));
          const etiquetaCategoria = nodo('label','Categoría');
          etiquetaCategoria.append(categoria);
          const eq = nodo('span');
          const calcular = () => {
            const tasa = g.moneda==='CLP'?1:Number(factor.input.value);
            eq.textContent = tasa>0 ? clp(Math.round(Number(importe.input.value)*tasa)) +
              (g.moneda==='USD' ? ' · Se rendirá en CLP' : '') :
              (g.moneda==='USD' ? 'Se rendirá en USD' : 'Tipo de cambio pendiente');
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
          const anular = boton('Anular',()=>{
            const motivo = prompt('Motivo de anulación del gasto');
            if (motivo?.trim()) return cambiar('rendicionGastoGuardar',{movimientoId:g.id,anular:true,motivo});
          });
          anular.classList.add('ren-anular');
          acciones.append(anular);
        }
        const fecha = g.fecha ? new Date(g.fecha).toLocaleDateString('es-CL',{timeZone:'America/Santiago'}) : '—';
        gastoFila(fecha,g.asunto,g.autor,nodo('span',g.moneda+' '+numero.format(g.declarado),'ren-importe'),
          g.aprobado?numero.format(g.monto):'—',...(hayCambio?[g.moneda==='CLP'?'—':g.tipoCambio?numero.format(g.tipoCambio):'Pendiente']:[]),
          excluido||g.equivalenteCLP===null?'—':clp(g.equivalenteCLP),g.categoria,detalleEstado,enlace('Ver',g.comprobante),acciones.childElementCount ? acciones : '—');
      }
      if (!ficha.gastos.length) gastos.append(nodo('p','Sin gastos registrados.'));
      if (extras && !pagado) { extras.hidden = false; gastos.append(extras); }
      const abonos = seccion('Abonos');
      const abonoFila = tabla(abonos,['Concepto','Monto original','Tipo de cambio','Equivalente CLP','Estado','Acciones'],'abonos');
      for (const a of [...ficha.abonos,...ficha.sinAsignar.map(x=>({...x,sinAsignar:true}))]) {
        const tipo = campo('CLP por '+a.moneda,a.tipoCambio);
        const eq = nodo('span',a.equivalenteCLP === null ? 'Pendiente' : clp(a.equivalenteCLP));
        tipo.input.oninput = () => {
          const v = Number(tipo.input.value);
          eq.textContent = v>0 ? clp(Math.round(v*a.monto)) : 'Pendiente';
        };
        const accion = !a.confirmado ? 'Sin confirmar en origen' : a.sinAsignar ? 'Efectuado · Por identificar' : 'Efectuado · Asignado';
        const estado = estadoTabla(accion,a.confirmado && !a.sinAsignar ? 'correcto' : 'pendiente');
        const acciones = nodo('div','','ren-acciones');
        if (a.sinAsignar && !pagado) acciones.append(boton('Asignar',() => {
          if (confirm('¿Confirmas que '+ficha.nombre+' recibió este abono?')) return cambiar('rendicionAsignarAbono',{abonoId:a.id});
        }));
        if (a.confirmado && !a.sinAsignar && !pagado && !a.asignacionFija) acciones.append(boton('Desasignar',() => {
          if (confirm('¿Quitar el destinatario de este abono efectuado?')) return cambiar('rendicionDesasignarAbono',{abonoId:a.id});
        }));
        if (a.confirmado && !a.sinAsignar && a.moneda!=='CLP' && !pagado) acciones.append(boton('Guardar tasa',
          () => cambiar('rendicionAbonoTasa',{movimientoId:a.id,tipoCambio:tipo.input.value})));
        abonoFila(a.asunto,a.moneda+' '+numero.format(a.monto),a.moneda==='CLP'?'—':
          a.sinAsignar||!a.confirmado||pagado?(a.tipoCambio?numero.format(a.tipoCambio):'—'):tipo.wrap,eq,estado,acciones.childElementCount ? acciones : '—');
      }
      if (!ficha.abonos.length && !ficha.sinAsignar.length) abonos.append(nodo('p','Sin abonos efectuados.'));
      // No mezclar movimientos no confirmados en origen con fondos recibidos.
      const noConfirmados = ficha.abonosPendientes || [];
      if (noConfirmados.length) {
        const detalle = nodo('details');
        detalle.append(nodo('summary','Abonos sin confirmar en origen ('+noConfirmados.length+')'));
        const filaPendiente = tabla(detalle,['Concepto','Monto original','Estado','Acciones'],'abonos');
        const abonoProtegido = pagado || Object.keys(aprobado?.transferenciasPago || {}).length > 0;
        for (const a of noConfirmados) {
          const acciones = nodo('div','','ren-acciones');
          if (!abonoProtegido && !a.asignacionFija) {
            acciones.append(boton('Confirmar y asignar',() => {
              if (!confirm('¿Confirmas que '+ficha.nombre+' recibió efectivamente '+a.moneda+' '+numero.format(a.monto)+
                ' por '+a.asunto+'? No confirmes si solo estaba planificado o si ya está registrado como efectuado.')) return;
              return cambiar('rendicionAsignarAbono',{abonoId:a.id,confirmarOrigen:true});
            }));
          }
          filaPendiente(a.asunto,a.moneda+' '+numero.format(a.monto),
            estadoTabla('Sin confirmar en origen','pendiente'),
            acciones.childElementCount ? acciones : (a.asignacionFija ? 'Confirmar en origen bancario' : '—'));
        }
        abonos.append(detalle);
      }

      if(ficha.anticiposHonorarios?.length){
        const anticipos=seccion('Anticipos de honorarios confirmados');
        const fila=tabla(anticipos,['Asunto','Monto CLP']);
        for(const a of ficha.anticiposHonorarios)fila(a.asunto,clp(a.monto));
        anticipos.append(nodo('p','Estos pagos descuentan honorarios, no fondos por rendir.'));
      }
      if(ficha.abonosCoordinadorPendientes?.length){
        const pendientes=seccion('Solicitudes de abono pendientes');
        const fila=tabla(pendientes,['Asunto','Aplicación','Monto']);
        for(const a of ficha.abonosCoordinadorPendientes)fila(a.asunto,a.aplicacion==='ANTICIPO_HONORARIOS'?'Anticipo':'Fondos por rendir',clp(a.monto));
      }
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
          const contrato = ficha.contrato;
          if (contrato.estado==='no_aplica' || contrato.estado==='por_confirmar') {
            add('diasRemunerados','Días remunerados',actual.diasRemunerados ?? contrato.diasSugeridos ?? ficha.diasSugeridos);
          }
          if (contrato.estado==='no_aplica') {
            add('brutoAcordado','Honorarios brutos acordados CLP',actual.brutoAcordado ?? ficha.brutoSugerido);
            valores.get('diasRemunerados').addEventListener('input',()=>{
              const dias = valores.get('diasRemunerados').valueAsNumber;
              valores.get('brutoAcordado').value = Number.isSafeInteger(dias) && dias>0 ? dias*73000 : '';
            });
          }
          if (contrato.estado==='por_confirmar') {
            const label = nodo('label','Adicional por regreso después de medianoche');
            const extra = nodo('select');
            extra.append(new Option('Confirma si corresponde',''),new Option('No corresponde','0'),
              new Option(clp(contrato.adicionalRegreso),String(contrato.adicionalRegreso)));
            extra.value = actual.extraRegreso ?? '';
            valores.set('extraRegreso',extra);
            label.append(extra);
            editor.append(label,nodo('p','Tarifa diaria del contrato: '+clp(contrato.tarifaDiaria)));
          }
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
      const documentos = seccion('Documentos del coordinador');
      const filaDocumento = tabla(documentos,['Documento','Respaldo','Monto','Estado','Acciones'],'documentos');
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
          historico ? enlace('Ver respaldo histórico',historico) : '—',importe,estadoTabla(estado,actual.revisado ? 'correcto' : 'pendiente'),acciones.childElementCount ? acciones : '—');
      }

      const cb = docs.boleta || {};
      const contrato = ficha.contrato;
      let bruto = contrato.totalBruto;
      if (contrato.estado==='no_aplica') bruto = cb.brutoAcordado;
      if (contrato.estado==='por_confirmar' && cb.diasRemunerados && cb.extraRegreso != null) {
        bruto = contrato.tarifaDiaria*cb.diasRemunerados + cb.extraRegreso;
      }
      const honorarios = nodo('div',bruto ? 'Bruto acordado '+clp(bruto) :
        ficha.brutoSugerido ? 'Bruto sugerido '+clp(ficha.brutoSugerido) : 'Bruto acordado pendiente');
      if (cb.bruto) honorarios.append(nodo('div','Bruto de boleta '+clp(cb.bruto)));
      if (cb.liquido) honorarios.append(nodo('div','Líquido de boleta '+clp(cb.liquido)));
      const accionesBoleta = nodo('div','','ren-acciones');
      controlesDocumento('boleta',cb,null,accionesBoleta);
      const respaldo = ficha.boleta ? archivoGuardado('boleta',ficha.boleta) :
        ficha.boletaGrupal ? enlace('Ver respaldo histórico',ficha.boletaGrupal) : '—';
      const estadoBoleta = cb.revisado ? 'Revisada' : ficha.boleta ? 'Por revisar' :
        ficha.boletaGrupal ? 'Histórico por asociar' : 'Sin respaldo localizado';
      filaDocumento('Boleta de honorarios',respaldo,honorarios,
        estadoTabla(estadoBoleta,cb.revisado ? 'correcto' : 'pendiente'),
        accionesBoleta.childElementCount ? accionesBoleta : '—');
      if (ficha.contrato.motivo) documentos.append(nodo('p',ficha.contrato.motivo,'ren-alerta'));

      const pago = seccion('Cierre de auditoría');
      const gastosAprobados = ficha.gastos.filter(gasto => gasto.aprobado);

      function saldo(moneda) {
        if ((pagado || aprobacionVigente || Object.keys(aprobado?.transferenciasPago || {}).length) &&
            Number.isFinite(aprobado?.saldos?.[moneda])) return aprobado.saldos[moneda];

        const suma = (items, sonGastos = false) => items.reduce((total, item) => {
          const convertido = sonGastos && item.moneda === 'USD' &&
            Number.isFinite(item.tipoCambio) && item.tipoCambio > 0 &&
            Number.isSafeInteger(item.equivalenteCLP) && item.equivalenteCLP >= 0;
          const esUSD = item.moneda === 'USD' && !convertido;
          return total + (moneda === 'USD' ? (esUSD ? item.monto : 0) :
            (esUSD ? 0 : (item.equivalenteCLP ?? 0)));
        }, 0);

        const devolucion = docs[moneda];
        const devuelto = devolucion?.revisado && !devolucion.noAplica
          ? Number(devolucion.monto)
          : 0;
        const ajustes = moneda === 'CLP'
          ? ficha.descuentos.reduce((total, ajuste) => total + ajuste.monto, 0)
          : 0;

        const resultado = suma(ficha.abonos) - suma(gastosAprobados, true) - devuelto + ajustes;
        return moneda === 'USD' ? Math.round(resultado * 100) / 100 : resultado;
      }

      const saldoCLP = saldo('CLP');
      const liquido = Number(cb.liquido || 0);
      const anticiposCLP=(ficha.anticiposHonorarios||[]).reduce((n,x)=>n+x.monto,0);
      const proyeccionCLP = cb.revisado && liquido > 0
        ? clp(Math.max(0, liquido-Math.max(0,saldoCLP)-anticiposCLP)+Math.max(0,-saldoCLP))
        : 'Pendiente de revisar boleta';

      const fila = tabla(pago, ['Concepto', 'Monto']);
      fila('Bruto acordado', clp(bruto || 0));
      fila('Líquido de boleta', clp(liquido));
      if(anticiposCLP)fila('Anticipos de honorarios ya pagados',clp(anticiposCLP));
      const saldoUSD = saldo('USD');
      function conceptoSaldo(moneda, valor) {
        if (valor > 0) return `Saldo ${moneda} a favor de Rai Trai`;
        if (valor < 0) return `Saldo ${moneda} a favor del coordinador`;
        return `Saldo ${moneda} sin diferencias`;
      }

      fila(conceptoSaldo('CLP', saldoCLP), clp(Math.abs(saldoCLP)));
      fila(conceptoSaldo('USD', saldoUSD), 'USD ' + numero.format(Math.abs(saldoUSD)));
      fila('Proyección CLP antes de revisión de pago', proyeccionCLP);
      if (aprobado?.pago) pago.append(nodo('p','Pago registrado · '+clp(aprobado.pago.monto),'ren-total'));
      else if (aprobado?.lotePagoId) pago.append(nodo('p','Incluido en lote bancario','ren-total'));
      else if (aprobacionVigente) pago.append(nodo('p','Rendición finalizada · disponible en Control Coordinadores','ren-total'));
      else {
        const listo = !problemas.length && bruto>0 && cb.bruto===bruto && cb.liquido>0 && cb.liquido<=bruto;
        if (!listo) pago.append(nodo('p',problemas.join(' · ') || 'Verifica el bruto y el líquido de boleta.','ren-alerta'));
        if (listo) pago.append(boton('Finalizar rendición',async()=>{
          if (!confirm('¿Finalizar la auditoría y dejarla disponible para revisión de pago?')) return;
          if (await cambiar('rendicionAprobar',{})) {
            aviso.textContent = 'Rendición finalizada. El acta quedó archivada en PDF.';
          }
        }));
      }
    }
    try { await personas(); } catch (error) { if (grupo===grupoId) aviso.textContent=error.message; }
  };
}
