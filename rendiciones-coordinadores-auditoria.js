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

export function instalarAuditoriaRendicion({auth, seleccionar, categorias, guardarCategoria, actualizarActa}) {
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
        const {ficha,huella,aprobado,puedeResolverCargo} = await api('rendicionConsultar',seleccion);
        if (turno !== generacion || grupoId !== grupo) return;
        actualizarActa?.({ficha, aprobado:aprobado?.pago || aprobado?.huella === huella ? aprobado : null});
        pintar(ficha,huella,aprobado,puedeResolverCargo,seleccion);
        imprimir.hidden = false;
      } catch (error) {
        if (turno === generacion) aviso.textContent = error.message;
      }
    }

    let borrador = null;

    function pintar(ficha,huella,aprobado,puedeResolverCargo,seleccion) {
      const seccion = titulo => {
        const s = nodo('section','','ren-seccion');
        s.append(nodo('h3',titulo));
        contenido.append(s);
        return s;
      };
      const pagado = Boolean(aprobado?.pago);
      const pendientes = ficha.gastos.filter(g=>!g.aprobado && !g.anulado && !g.rechazado);
      const materialPendiente = ficha.material.filter(x=>x.pendiente);
      const sinTasa = [...ficha.abonos,...ficha.gastos.filter(x=>x.aprobado)].filter(x=>x.equivalenteCLP === null);
      const problemas = [];
      if (pendientes.length) problemas.push(pendientes.length+' gastos por revisar');
      if (ficha.sinAsignar.length) problemas.push(ficha.sinAsignar.length+' abonos por asignar');
      if (sinTasa.length) problemas.push(sinTasa.length+' movimientos sin tipo de cambio');
      if (materialPendiente.length) problemas.push(materialPendiente.length+' líneas de equipamiento pendientes');
      if (ficha.pax === null) problemas.push('pasajeros efectivos pendientes');
      if (ficha.contrato.estado !== 'vigente') problemas.push('bruto contractual pendiente');
      if (!ficha.boleta) problemas.push('boleta individual pendiente');
      if (!ficha.cerrado) problemas.push('cierre individual pendiente');

      const resumen = seccion(ficha.nombre+' · '+ficha.nombreGrupo+' · '+grupoId);
      resumen.append(nodo('p',(ficha.pax ?? 'Sin datos de')+' pasajeros efectivos'));
      if (pagado) resumen.append(nodo('p','Pago registrado · '+clp(aprobado.neto),'ren-total'));
      else if (aprobado?.huella === huella) resumen.append(nodo('p','Monto aprobado a pagar · '+clp(aprobado.neto),'ren-total'));
      else if (problemas.length) resumen.append(nodo('p','Pendiente: '+problemas.join(' · '),'ren-alerta'));
      const cambiar = async (accion,payload) => {
        await api(accion,{...seleccion,huella,...payload});
        if (grupo === grupoId && select.value === seleccion.coordinadorId) await cargar(true);
      };

      const gastos = seccion('Gastos declarados · '+ficha.gastos.length);
      const gastoFila = tabla(gastos,['Fecha','Gasto','Autor','Declarado','Monto a aprobar','Tipo de cambio','Equivalente CLP','Categoría','Estado y acciones','Comprobante']);
      for (const g of ficha.gastos) {
        const importe = campo('Monto '+g.moneda,g.aprobado ? g.monto : g.declarado);
        const tipo = campo('CLP por '+g.moneda,g.tipoCambio);
        const eq = nodo('span');
        const calcular = () => {
          const factor = g.moneda==='CLP' ? 1 : Number(tipo.input.value);
          eq.textContent = factor > 0 ? clp(Math.round(Number(importe.input.value)*factor)) : 'Pendiente';
        };
        importe.input.oninput = tipo.input.oninput = calcular;
        calcular();
        const acciones = nodo('div');
        const excluido = g.anulado || g.rechazado;
        acciones.append(nodo('div',g.anulado ? 'Anulado · '+g.motivo :
          g.rechazado ? 'Rechazado en Portal · Excluido' : g.aprobado ? 'Aprobado' : 'Pendiente'));
        if (!pagado && !excluido) acciones.append(
          boton(g.aprobado?'Guardar ajuste':'Aprobar',() => {
            if (!importe.input.value || !importe.input.checkValidity()) throw new Error('Indica el monto aprobado.');
            return cambiar('rendicionGastoGuardar',{movimientoId:g.id,monto:importe.input.value,tipoCambio:tipo.input.value});
          }),
          boton('Anular',() => {
            const motivo = prompt('Motivo de anulación del gasto');
            if (motivo?.trim()) return cambiar('rendicionGastoGuardar',{movimientoId:g.id,anular:true,motivo});
          })
        );
        const editable = !pagado && !excluido;
        const categoria = nodo('select');
        categoria.setAttribute('aria-label','Categoría del gasto '+g.asunto);
        const opciones = [...new Set([...(categorias || []),g.categoria])].filter(Boolean);
        categoria.append(...opciones.map(x => new Option(x,x,x===g.categoria,x===g.categoria)));
        categoria.disabled = pagado || excluido;
        categoria.onchange = async () => {
          try {
            await guardarCategoria(seleccion,g,categoria.value);
            await cargar();
          } catch (error) { aviso.textContent = error.message; categoria.value = g.categoria; }
        };
        const fecha = g.fecha ? new Date(g.fecha).toLocaleDateString('es-CL',{timeZone:'America/Santiago'}) : '—';
        gastoFila(fecha,g.asunto,g.autor,g.moneda+' '+numero.format(g.declarado),editable?importe.wrap:g.aprobado?numero.format(g.monto):'—',
          g.moneda==='CLP'?'—':editable?tipo.wrap:g.tipoCambio?numero.format(g.tipoCambio):'—',
          excluido?'—':eq,categoria,acciones,enlace('Ver',g.comprobante));
      }
      if (!ficha.gastos.length) gastos.append(nodo('p','Sin gastos registrados para este coordinador y viaje.'));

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
        const equipoFila = tabla(detalle,['Artículo','Devuelto','Traspasado','Faltante / daño','Cargo']);
        for (const x of items) {
          const cargo = nodo('div',x.pendiente ? (x.porClasificar ? 'Devolución por clasificar' : x.maxCargo ? 'Pendiente de decisión de cobro' : 'Devolución pendiente de revisar') :
            x.transferido===x.unidades ? 'Continuidad · $0' :
            x.estadoCargo === 'descartado' ? 'No cobrar · $0' : clp(x.cargo));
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

      const cierre = seccion('Boleta y aprobación');
      cierre.append(nodo('p','Bruto del contrato: '+(ficha.contrato.totalBruto ? clp(ficha.contrato.totalBruto) : 'Pendiente')));
      if (pagado) cierre.append(enlace('Abrir boleta individual',ficha.boleta));
      if (!ficha.boleta && ficha.boletaGrupal) cierre.append(nodo('p','Hay una boleta grupal histórica.'),enlace('Ver respaldo histórico',ficha.boletaGrupal));
      if (ficha.contrato.motivo) cierre.append(nodo('p',ficha.contrato.motivo,'ren-alerta'));
      if (extras && !pagado) { extras.hidden = false; cierre.append(extras); }
      if (pagado) return;
      if (aprobado) cierre.append(nodo('p',aprobado.huella===huella ? 'Rendición aprobada por '+aprobado.aprobadoPor : 'Datos modificados. Requiere nueva aprobación.'));
      const clave = grupoId+'|'+seleccion.coordinadorId;
      if (borrador?.clave !== clave) borrador = {clave,bruto:aprobado?.bruto ?? ficha.contrato.totalBruto ?? '',liquido:aprobado?.liquido ?? '',
        devoluciones:Array.isArray(aprobado?.devoluciones) ? aprobado.devoluciones.map(x=>({...x})) :
          ['CLP','USD'].flatMap(moneda => {
            const monto = aprobado?.devoluciones?.[moneda] || ficha.docsOk?.['montoDevuelto'+moneda];
            const registro = ficha.devolucionesPortal?.find(x=>x.moneda===moneda);
            const respaldo = registro?.respaldo || (moneda==='CLP'?ficha.transfer:ficha.cashUsd);
            return registro || monto ? [{moneda,monto:registro?.monto ?? monto ?? '',tipoCambio:moneda==='CLP'?1:'',
              respaldo,desdePortal:Boolean(registro)}] : [];
          })};
      const bruto = campo('Bruto constatado en la boleta',borrador.bruto);
      const liquido = campo('Líquido constatado en la boleta',borrador.liquido);
      const campos = nodo('div','','ren-campos');
      campos.append(bruto.wrap,liquido.wrap);
      cierre.append(campos);
      const dev = nodo('div');
      const total = nodo('p','','ren-total');
      const suma = xs => xs.reduce((n,x)=>n+(x.equivalenteCLP ?? 0),0);
      function calcularTotal() {
        const gasto = suma(ficha.gastos.filter(x=>x.aprobado));
        const abono = suma(ficha.abonos);
        const cargos = ficha.material.reduce((n,x)=>n+x.cargo,0);
        const ajustes = ficha.descuentos.reduce((n,x)=>n+x.monto,0);
        const devuelto = borrador.devoluciones.reduce((n,x)=>n+Math.round(Number(x.monto || 0)*(x.moneda==='CLP'?1:Number(x.tipoCambio || 0))),0);
        const saldo = abono-gasto-devuelto+ajustes;
        const neto = Number(liquido.input.value || 0)-saldo-cargos;
        total.textContent = 'Gastos aprobados '+clp(gasto)+' · Abonos '+clp(abono)+' · Devoluciones '+clp(devuelto)+
          ' · Ajustes '+clp(ajustes)+' · '+(problemas.length?'Saldo parcial ':'Saldo de rendición ')+clp(Math.abs(saldo))+
          (saldo>0?' a favor de Rai Trai':saldo<0?' a favor del coordinador':' · cuadrado')+' · Equipamiento '+clp(cargos)+
          (problemas.length || !liquido.input.value ? ' · Pago pendiente' : ' · Monto estimado a pagar '+clp(neto));
      }
      function pintarDevoluciones() {
        dev.replaceChildren(nodo('h4','Devoluciones de dinero'));
        borrador.devoluciones.forEach((x,i) => {
          const fila = nodo('div','','ren-campos');
          if (x.desdePortal) fila.append(nodo('span',x.monto ? 'Informado en el Portal' : 'Monto por verificar'));
          if (x.respaldo) fila.append(enlace('Ver comprobante',x.respaldo));
          for (const [prop,label] of [['moneda','Moneda'],['monto','Monto'],['tipoCambio','CLP por unidad'],['respaldo','Comprobante o referencia']]) {
            const f = campo(label,x[prop],prop==='monto'||prop==='tipoCambio');
            if (prop === 'tipoCambio') {
              f.wrap.hidden = x.moneda === 'CLP';
              f.wrap.dataset.tasa = '';
            }
            f.input.oninput = () => { x[prop] = prop==='moneda'?f.input.value.toUpperCase().trim():f.input.value;
              if (prop === 'moneda') fila.querySelector('[data-tasa]')?.toggleAttribute('hidden',x.moneda==='CLP');
              calcularTotal(); };
            fila.append(f.wrap);
          }
          fila.append(boton('Quitar devolución',()=>{borrador.devoluciones.splice(i,1);pintarDevoluciones();}));
          dev.append(fila);
        });
        dev.append(boton('Agregar devolución',()=>{borrador.devoluciones.push({moneda:'CLP',monto:'',tipoCambio:1,respaldo:''});pintarDevoluciones();}));
        calcularTotal();
      }
      bruto.input.oninput=()=>{borrador.bruto=bruto.input.value;};
      liquido.input.oninput=()=>{borrador.liquido=liquido.input.value; calcularTotal();};
      cierre.append(dev,total);
      pintarDevoluciones();
      if (!problemas.length) cierre.append(boton('Aprobar monto a pagar',async () => {
        if (!confirm('¿Confirmas la revisión y el monto a pagar en CLP?')) return;
        await cambiar('rendicionAprobar',{brutoBoleta:bruto.input.value,liquido:liquido.input.value,devoluciones:borrador.devoluciones});
      }));
    }
    try { await personas(); } catch (error) { if (grupo===grupoId) aviso.textContent=error.message; }
  };
}
