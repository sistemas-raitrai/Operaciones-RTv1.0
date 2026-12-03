const clp = new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP'});
const usd = new Intl.NumberFormat('es-CL',{minimumFractionDigits:2,maximumFractionDigits:2});
const normalizar = texto => String(texto || '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const bancos = new Map(Object.entries({
  '001':'BANCO DE CHILE','009':'BANCO INTERNACIONAL','012':'BANCO ESTADO','014':'BANCO SCOTIABANK',
  '016':'BANCO BCI','028':'BANCO BICE','031':'HSBC','037':'BANCO SANTANDER','039':'BANCO ITAU',
  '049':'BANCO SECURITY','051':'BANCO FALABELLA','053':'BANCO RIPLEY','055':'CONSORCIO',
  '504':'BANCO SCOTIABANK AZUL','059':'BANCO BTG PACTUAL','057':'BANCO PARIS','054':'RABOBANK',
  '017':'BANCO DO_BRASIL','041':'JP_MORGAN','043':'ARGENTINA','045':'MUFG_BANK',
  '060':'CHINA_CONSTRUCTION','061':'CHINA','671':'COOCRETAL','672':'COOPEUCH','673':'ORIENCOOP',
  '674':'CAPUAL','675':'DETACOOP','676':'AHORROCOOP','677':'LAUTARO_ROSAS','682':'ISWITCH',
  '267':'TRANSBANK','295':'RED_GLOBAL','729':'LOS_HEROES','730':'TENPO','732':'TAPP',
  '875':'MERCADO_PAGO','738':'GLOBAL66','741':'COPEC_PAY','697':'LA_POLAR_PREPAGO',
  '744':'SUMUP','699':'TRICARD','746':'FINTUAL','743':'PREX'
}));

export function abrirPagoRendicion({api,modal,c,gs,viajesContinuidad=[],actualizar,abrirEquipamiento}) {
  const dlg = modal('Revisar y ejecutar pago · '+c.nombre);
  dlg.classList.add('pago-rendicion');
  const viaje = document.createElement('select');
  viaje.setAttribute('aria-label','Viaje de la rendición');
  viaje.replaceChildren(new Option('Selecciona un viaje',''),
    ...gs.map(g=>new Option(g.aliasGrupo || g.nombre || [g.colegio,g.curso].filter(Boolean).join(' ') || g.id,g.id)));
  const aviso = document.createElement('p');
  aviso.setAttribute('role','status');
  const detalle = document.createElement('div');
  const selector = document.createElement('label');
  selector.className = 'pago-viaje';
  selector.append('Viaje de la rendición',viaje);
  aviso.className = 'pago-aviso';
  detalle.className = 'pago-detalle';
  dlg._body.append(selector,aviso,detalle);
  let seccion = detalle;
  const bloque = (titulo,principal=false)=>{
    const panel = document.createElement('section');
    panel.className = 'pago-bloque';
    const encabezado = document.createElement('h3');
    encabezado.textContent = titulo;
    panel.append(encabezado);
    if (principal) detalle.prepend(panel);
    else detalle.append(panel);
    return panel;
  };
  let secuencia = 0;
  let ocupado = false;

  function linea(texto) {
    const p = document.createElement('p');
    p.textContent = texto;
    seccion.append(p);
    return p;
  }
  function campo(nombre,valor='',tipo='text',paso='1') {
    const p = document.createElement('p');
    const etiqueta = document.createElement('label');
    p.className = 'pago-campo';
    etiqueta.textContent = nombre;
    const input = document.createElement('input');
    input.type = tipo;
    if (tipo === 'number') { input.min = '0'; input.step = paso; }
    input.value = valor;
    etiqueta.append(input);
    p.append(etiqueta);
    seccion.append(p);
    return input;
  }
  function boton(texto,accion) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = texto;
    b.onclick = async()=>{
      if (ocupado) return;
      ocupado = viaje.disabled = b.disabled = true;
      aviso.textContent = '';
      try { await accion(); }
      catch (error) { aviso.textContent = error.message; }
      finally { ocupado = viaje.disabled = b.disabled = false; }
    };
    seccion.append(b);
    return b;
  }
  async function cargar() {
    const turno = ++secuencia;
    detalle.replaceChildren();
    seccion = detalle;
    aviso.textContent = '';
    const ids = {grupoId:viaje.value,coordinadorId:c.id};
    if (!ids.grupoId) return;
    try {
      const {aprobado,beneficiario,actualizado,base,huella,material,liquidacionEstado} = await api('rendicionPagoConsultar',ids);
      if (turno !== secuencia || !dlg.open) return;
      const datos = {...ids,aprobadoEn:aprobado.aprobadoEn};
      const documentos = bloque('Boleta y respaldos');
      seccion = documentos;
      linea('Bruto: '+clp.format(aprobado.bruto)+' · Líquido: '+clp.format(aprobado.liquido));
      for (const [tipo,respaldo,nombre] of [
        ['boleta',aprobado.boleta,'Boleta revisada'],
        ...(aprobado.devoluciones || []).map(x=>[x.moneda,x.respaldo,'Respaldo devolución '+x.moneda])
      ]) {
        if (respaldo?.startsWith('privado:')) {
          boton('Descargar '+nombre,async()=>{
            const {base64,mime} = await api('rendicionArchivoLeer',{...ids,tipo});
            const archivo = new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:mime});
            const url = URL.createObjectURL(archivo);
            const link = document.createElement('a');
            link.href = url;
            link.download = nombre+'.'+(mime.split('/')[1] || 'bin');
            link.click();
            setTimeout(()=>URL.revokeObjectURL(url),60000);
          });
        } else if (/^https:\/\//i.test(respaldo || '')) {
          const link = document.createElement('a');
          link.href = respaldo;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = 'Abrir '+nombre;
          const fila = linea('');
          fila.append(link);
        }
      }
      if (aprobado.pago) {
        linea('Pago registrado · '+clp.format(aprobado.pago.monto)+' · '+aprobado.pago.referencia);
        return;
      }
      async function exportar(payload) {
        const XLSX = window.XLSX;
        if (!XLSX) throw new Error('No se cargó el generador Excel.');
        const {loteId,filas,pendientesPorRevisar} = await api('rendicionPagoExportar',{...datos,...payload});
        const libro = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(libro,XLSX.utils.json_to_sheet(filas),'TRANSFERENCIA');
        XLSX.writeFile(libro,'honorarios_'+loteId+'.xlsx');
        await cargar();
        void actualizar?.();
        aviso.textContent = filas.length+' transferencias en el Excel.' +
          (pendientesPorRevisar ? ' '+pendientesPorRevisar+' pagos postergados requieren revisión.' : '');
      }
      function registrar(cero,payload,concepto='') {
        const referencia = campo(cero?'Referencia del cierre sin transferencia':'Referencia de transferencia '+(concepto || 'realizada'));
        boton(cero?'Registrar cierre sin transferencia':'Confirmar '+(concepto || 'pago efectuado'),async()=>{
          if (!confirm(cero?'¿Confirmas el cierre por saldo cero?':'¿Confirmas que el banco efectuó esta transferencia?')) return;
          await api('rendicionPagoRegistrar',{...datos,...payload(),concepto,referencia:referencia.value});
          await cargar();
          void actualizar?.();
        });
        return referencia;
      }
      if (aprobado.lotePagoId) {
        linea('Total incluido en lote bancario: '+clp.format(aprobado.pagoExportado.neto));
        linea('Lote: '+aprobado.lotePagoId);
        boton('Volver a descargar el mismo lote',()=>exportar({}));
        const x = aprobado.pagoExportado;
        const partidas = Number.isSafeInteger(x.honorarios)
          ? [['honorarios',x.honorarios],['reembolso',x.reembolso]] : [['honorarios',x.neto]];
        for (const [concepto,monto] of partidas) {
          if (!(monto>0)) continue;
          const registro = aprobado.transferenciasPago?.[concepto];
          linea(concepto+' · '+clp.format(monto)+(registro?' · Confirmada: '+registro.referencia:''));
          if (!registro && !x.liquidacionId) registrar(false,()=>({}),concepto);
        }
        return;
      }
      if (!actualizado) {
        linea('La rendición cambió. Vuelve a finalizarla desde Auditoría.');
        return;
      }
      linea('Beneficiario: '+beneficiario.nombre+' · '+beneficiario.banco+' · '+beneficiario.tipoCuenta);
      linea('RUT '+beneficiario.rut+' · Cuenta '+beneficiario.cuenta+' · '+beneficiario.correo);
      linea('Devolución esperada antes de lo recibido: '+clp.format(base.saldos.CLP)+' · USD '+usd.format(base.saldos.USD));
      const anexo = bloque('1. Equipamiento y Anexo 1',true);
      seccion = anexo;
      documentos.querySelector('h3').textContent = '2. Boleta y respaldos';
      linea('Descuento de equipamiento: '+clp.format(base.equipo));
      if (base.equipoPendiente && abrirEquipamiento) {
        linea('El pago queda en espera mientras haya equipamiento por resolver. Revisa el Anexo 1 o decide el cargo en el detalle.');
        if(aprobado.esperaEquipamiento)linea('En espera de devolución · '+aprobado.esperaEquipamiento.fecha.slice(0,10));
        else boton('Dejar en espera de devolución',async()=>{
          await api('rendicionPagoEsperarEquipo',datos);
          await cargar();
          void actualizar?.();
        });
        boton('Abrir equipamiento del coordinador',async()=>{dlg.close();abrirEquipamiento();});
      }
      const inicio = viajesContinuidad.find(g=>g.id === ids.grupoId)?.inicio;
      const siguientes = inicio ? viajesContinuidad.filter(g=>g.id!==ids.grupoId && g.inicio>inicio) : [];
      if (siguientes.length) {
        const porFolio = new Map();
        for (const item of material) {
          if (!item.pendiente || !item.disponible || item.transferido || item.cargo ||
              item.faltante || item.rechazado || item.observado) continue;
          if (!porFolio.has(item.folio)) porFolio.set(item.folio,[]);
          porFolio.get(item.folio).push(item);
        }
        for (const [folio,items] of porFolio) {
          const bloque = document.createElement('details');
          const titulo = document.createElement('summary');
          titulo.textContent = 'Continúa en otro viaje · folio '+folio;
          const destino = document.createElement('select');
          destino.setAttribute('aria-label','Viaje siguiente');
          destino.append(new Option('Selecciona viaje siguiente',''),
            ...siguientes.map(g=>new Option(g.nombre,g.id)));
          bloque.append(titulo,destino);
          const checks = items.map(item=>{
            const etiqueta = document.createElement('label');
            const check = document.createElement('input');
            check.type = 'checkbox';
            etiqueta.append(check,' '+item.articulo+' · '+item.disponible);
            const fila = document.createElement('p');
            fila.append(etiqueta);
            bloque.append(fila);
            return {check,indice:item.indice};
          });
          const marcarTodos = document.createElement('button');
          marcarTodos.type = 'button';
          marcarTodos.className = 'btn';
          marcarTodos.textContent = 'Seleccionar todo el saldo disponible';
          marcarTodos.onclick = ()=>{ for (const item of checks) item.check.checked = true; };
          bloque.append(marcarTodos);
          bloque.append(boton('Confirmar continuidad',async()=>{
            const lineas = checks.filter(x=>x.check.checked).map(x=>x.indice);
            if (!destino.value || !lineas.length) throw new Error('Selecciona un viaje y los artículos que continúan.');
            await api('rendicionContinuidad',{...ids,huella,folio,destino:destino.value,lineas});
            await cargar();
            void actualizar?.();
          }));
          seccion.append(bloque);
        }
      }
      if (material.length) {
        const detalleEquipo = document.createElement('details');
        const tituloEquipo = document.createElement('summary');
        tituloEquipo.textContent = 'Ver artículos y decisiones de cargo';
        detalleEquipo.append(tituloEquipo);
        anexo.append(detalleEquipo);
        seccion = detalleEquipo;
      }
      for (const item of material) {
        linea(item.articulo+' · '+item.devuelto+' de '+item.unidades+' devueltos · '+
          item.transferido+' en continuidad · cargo '+clp.format(item.cargo));
        if (!item.revision || !(item.maxCargo > 0 || item.porClasificar > 0)) continue;
        const resolver = async cobrar=>{
          const confirmarFaltante = item.porClasificar > 0;
          if (confirmarFaltante && !confirm('¿Confirmas que las '+item.porClasificar+' unidades pendientes no se devolvieron?')) return;
          const limite = item.maxCargo + (confirmarFaltante ? item.porClasificar*item.valorUnitario : 0);
          const monto = cobrar ? prompt('Cargo máximo: '+clp.format(limite),String(item.cargo || limite)) : 0;
          if (monto === null) return;
          const motivo = prompt('Motivo de la decisión',item.motivo || '')?.trim();
          if (!motivo) return;
          await api('rendicionCargoResolver',{...ids,huella,folio:item.folio,indice:item.indice,
            cobrar,monto,motivo,confirmarFaltante});
          await cargar();
        };
        boton('Confirmar cargo · '+item.articulo,()=>resolver(true));
        boton('No cobrar · '+item.articulo,()=>resolver(false));
      }
      seccion = bloque('3. Preparar transferencias');
      const guardado = aprobado.pagoPreparado || {};
      if (aprobado.pagoPreparado) linea('Pago postergado · incluido en la próxima exportación si sigue vigente.');
      const recibidoCLP = campo('CLP recibidos y confirmados',guardado.recibidoCLP ?? base.devoluciones.CLP,'number');
      const recibidoUSD = campo('USD recibidos físicamente',guardado.recibidoUSD ?? base.devoluciones.USD,'number','0.01');
      const tipoCambioUSD = campo('Tipo de cambio CLP por USD',guardado.tipoCambioUSD ?? '','number','any');
      const autorizarUSD = campo('Autorizar ajuste del saldo USD aplicado al pago','','checkbox');
      autorizarUSD.checked = Boolean(guardado.tipoCambioUSD);
      const saldo = linea('');
      const total = linea('');
      total.className = 'pago-total';
      linea('Cuenta de origen · Transferencia Nacional de Abonos: '+base.cuentaOrigen);
      const codigoSugerido = [...bancos].find(([,nombre])=>normalizar(nombre)===normalizar(beneficiario.banco))?.[0];
      const codigo = campo('Código de banco de destino',guardado.codigo ?? codigoSugerido ?? '');
      let netoPrevisto;
      const payload = () => ({netoPrevisto,recibidoCLP:recibidoCLP.value,recibidoUSD:recibidoUSD.value,
        tipoCambioUSD:tipoCambioUSD.value,autorizarUSD:autorizarUSD.checked,
        codigoBanco:codigo.value});
      const postergar = boton('Postergar para el siguiente lote',async()=>{
        await api('rendicionPagoPostergar',{...datos,...payload()});
        await cargar();
        void actualizar?.();
      });
      const prepararFirma = boton('Generar enlace de firma',async()=>{
        const r=await api('rendicionPagoFirmaPreparar',{...datos,...payload()});
        if(r.firmado){aviso.textContent='Esta versión ya está firmada.';return;}
        const url=new URL(location.href);
        url.hash='firmar-liquidacion='+r.token;
        const enlace=campo('Enlace para enviar al coordinador',url.href);
        enlace.readOnly=true;
        enlace.select();
        try{await navigator.clipboard.writeText(url.href);aviso.textContent='Enlace copiado. Envíalo al coordinador.';}
        catch{aviso.textContent='Copia el enlace desde el campo de firma.';}
      });
      linea(liquidacionEstado==='firmado'?'Liquidación firmada. Si cambias datos, vuelve a generar el enlace.':
        liquidacionEstado==='pendiente'?'Liquidación pendiente de firma. Vuelve a abrir el viaje después de que se firme.':
        'Genera el enlace de firma antes de exportar.');
      const descargar = boton('Exportar esta liquidación',()=>exportar(payload()));
      const referencia = registrar(true,payload);
      const botonCero = seccion.lastElementChild;
      function previsualizar() {
        const saldoUSD = Math.round((base.saldos.USD-Number(recibidoUSD.value))*100)/100;
        const requiereTC = saldoUSD !== 0;
        tipoCambioUSD.closest('p').hidden = autorizarUSD.closest('p').hidden = !requiereTC;
        const valido = [recibidoCLP,recibidoUSD].every(x=>x.value!=='' && x.checkValidity());
        const autorizado = !requiereTC || (autorizarUSD.checked && Number(tipoCambioUSD.value)>0);
        const ajuste = requiereTC && autorizado ? Math.sign(saldoUSD)*Math.round(Math.abs(saldoUSD)*Number(tipoCambioUSD.value)) : 0;
        const saldoCLP = base.saldos.CLP-Number(recibidoCLP.value);
        const extra = Math.max(0,-saldoCLP)+Math.max(0,-ajuste);
        const descuento = Math.max(0,saldoCLP)+base.equipo+Math.max(0,ajuste);
        const reembolso = Math.max(0,extra-descuento);
        const honorarios = aprobado.bruto-Math.max(0,descuento-extra);
        const neto = honorarios+reembolso;
        netoPrevisto = neto;
        saldo.textContent = 'Saldo USD: '+usd.format(saldoUSD)+(autorizado && requiereTC?' · ajuste CLP: '+clp.format(ajuste):'');
        total.textContent = !valido || !autorizado ? 'Total pendiente de confirmación'
          : neto<0 ? 'Los descuentos superan el monto a pagar. La rendición queda pendiente.'
          : 'Honorarios: '+clp.format(honorarios)+' · Reembolso: '+clp.format(reembolso)+' · Total: '+clp.format(neto);
        prepararFirma.disabled = !valido || !autorizado || neto<0 || base.equipoPendiente;
        postergar.disabled = descargar.disabled = prepararFirma.disabled || neto===0 || liquidacionEstado!=='firmado';
        botonCero.hidden = referencia.closest('p').hidden = !valido || !autorizado || neto!==0 || base.equipoPendiente || liquidacionEstado!=='firmado';
      }
      for (const input of [recibidoCLP,recibidoUSD,tipoCambioUSD,autorizarUSD]) input.addEventListener('input',previsualizar);
      previsualizar();
    } catch (error) {
      if (turno === secuencia) aviso.textContent = error.message;
    }
  }
  viaje.onchange = cargar;
  if (gs.length === 1) { viaje.value = gs[0].id; void cargar(); }
}
