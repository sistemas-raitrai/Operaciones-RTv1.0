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

export function abrirPagoRendicion({api,modal,c,gs,viajesContinuidad=[],actualizar,abrirEquipamiento,modo='ejecutar'}) {
  const dlg = modal(({ejecutar:'Revisar y ejecutar pago',consulta:'Pago registrado',confirmar:'Confirmar pago realizado'})[modo]+' · '+c.nombre);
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
  let urlActa = '';
  dlg.addEventListener('close',()=>{if(urlActa)URL.revokeObjectURL(urlActa);},{once:true});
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
      finally { ocupado = viaje.disabled = false; if(b.isConnected)b.disabled = false; }
    };
    seccion.append(b);
    return b;
  }
  async function cargar() {
    const turno = ++secuencia;
    if(urlActa)URL.revokeObjectURL(urlActa);
    urlActa='';
    detalle.replaceChildren();
    seccion = detalle;
    aviso.textContent = '';
    const ids = {grupoId:viaje.value,coordinadorId:c.id};
    if (!ids.grupoId) return;
    try {
      const {aprobado,beneficiario,actualizado,base,huella,material,rendicionId} = await api('rendicionPagoConsultar',ids);
      if (turno !== secuencia || !dlg.open) return;
      const datos = {...ids,aprobadoEn:aprobado.aprobadoEn};
      seccion=bloque('Acta de rendición');
      const actaSeccion=seccion;
      try{
        const version=aprobado.pago?.actaVersion||aprobado.pagoExportado?.actaVersion;
        const acta=await api('rendicionPagoActaLeer',{...ids,...(version?{version}:{})});
        if(turno!==secuencia||!dlg.open)return;
        urlActa=URL.createObjectURL(new Blob([Uint8Array.from(atob(acta.base64),x=>x.charCodeAt(0))],{type:'application/pdf'}));
        const marco=document.createElement('iframe');
        marco.src=urlActa;marco.title='Acta de rendición, versión '+acta.version;marco.className='pago-acta';
        const enlace=document.createElement('a');
        enlace.href=urlActa;enlace.target='_blank';enlace.rel='noopener noreferrer';enlace.textContent='Abrir acta PDF · versión '+acta.version;
        actaSeccion.append(enlace,marco);
      }catch(e){
        if(turno!==secuencia||!dlg.open)return;
        linea(e.message);
      }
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
      if (modo==='consulta' || (modo==='confirmar'&&!aprobado.lotePagoId) ||
          (modo==='ejecutar'&&aprobado.lotePagoId)) {
        linea('El estado del pago cambió. Actualiza la ficha y vuelve a abrirlo.');
        void actualizar?.();
        return;
      }
      if (aprobado.lotePagoId) {
        seccion=bloque('Resultado del banco');
        const x = aprobado.pagoExportado;
        linea('Total incluido en lote: '+clp.format(x.neto));
        linea('Lote: '+aprobado.lotePagoId);
        boton('Descargar XLS del lote',()=>exportar({}));
        const fecha=campo('Fecha efectiva del pago','','date');
        const pendientes=[];
        for(const [concepto,monto] of (Number.isSafeInteger(x.honorarios)
          ? [['honorarios',x.honorarios],['reembolso',x.reembolso]]:[['honorarios',x.neto]])){
          if(!(monto>0))continue;
          const pago=aprobado.transferenciasPago?.[concepto];
          linea(concepto+' · '+clp.format(monto)+(pago?' · Confirmada: '+pago.referencia:' · Pendiente'));
          if(!pago){
            const confirmar=campo('Confirmar '+concepto,'','checkbox');
            const referencia=campo('Referencia bancaria · '+concepto);
            pendientes.push({concepto,confirmar,referencia});
          }
        }
        boton('Confirmar pago realizado',async()=>{
          const seleccion=pendientes.filter(x=>x.confirmar.checked).map(x=>({
            id:rendicionId,concepto:x.concepto,referencia:x.referencia.value,estado:'confirmada'
          }));
          if(!seleccion.length)throw new Error('Marca las transferencias efectuadas.');
          if(!confirm('¿Confirmas que el banco completó las transferencias marcadas?'))return;
          await api('rendicionPagoConfirmarLote',{loteId:aprobado.lotePagoId,fecha:fecha.value,seleccion});
          await cargar();void actualizar?.();
        });
        return;
      }
      if (!actualizado) {
        linea('La rendición cambió. Vuelve a finalizarla desde Auditoría.');
        return;
      }
      seccion=bloque('Datos del beneficiario');
      linea(beneficiario.nombre+' · RUT '+beneficiario.rut);
      const banco=campo('Banco',beneficiario.banco);
      const tipoCuenta=campo('Tipo de cuenta',beneficiario.tipoCuenta);
      const numeroCuenta=campo('Número de cuenta',beneficiario.cuenta);
      const correo=campo('Correo del coordinador',beneficiario.correo,'email');
      const datosEditables=[banco,tipoCuenta,numeroCuenta,correo];
      const guardados=datosEditables.map(x=>x.value);
      const datosModificados=()=>datosEditables.some((x,i)=>x.value!==guardados[i]);
      const guardar=boton('Guardar también en la ficha',async()=>{
        await api('rendicionPagoDatosGuardar',{...datos,banco:banco.value,tipoCuenta:tipoCuenta.value,
          numeroCuenta:numeroCuenta.value,correo:correo.value,rut:beneficiario.rut,original:beneficiario});
        await cargar();
        aviso.textContent='Datos bancarios guardados en la ficha del coordinador.';
      });
      guardar.disabled=true;
      const anexo=bloque('Equipamiento y Anexo 1');
      seccion=anexo;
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
        boton('Cobrar · '+item.articulo,()=>resolver(true));
        boton('Omitir · '+item.articulo,()=>resolver(false));
        if(siguientes.length){
          const destino=document.createElement('select');
          destino.setAttribute('aria-label','Viaje para postergar cargo de '+item.articulo);
          destino.append(new Option('Selecciona otro viaje',''),...siguientes.map(g=>new Option(g.nombre,g.id)));
          seccion.append(destino);
          boton('Postergar cargo · '+item.articulo,async()=>{
            if(!destino.value)throw new Error('Selecciona el viaje que recibirá el cargo pendiente.');
            const motivo=prompt('Motivo de la postergación')?.trim();
            if(!motivo)return;
            await api('rendicionCargoResolver',{...ids,huella,folio:item.folio,indice:item.indice,
              cobrar:false,monto:0,motivo,confirmarFaltante:false,decision:'postergar',destino:destino.value});
            await cargar();void actualizar?.();
          });
        }
      }
      seccion=bloque('Preparar transferencias');
      const guardado=aprobado.pagoPreparado||{};
      const pendienteUSD=Math.round((base.saldos.USD-base.devoluciones.USD)*100)/100;
      const recibidoUSD=pendienteUSD>0?campo('USD adicionales recibidos en efectivo',
        Math.max(0,(guardado.recibidoUSD??base.devoluciones.USD)-base.devoluciones.USD),'number','0.01'):null;
      if(recibidoUSD)recibidoUSD.max=String(pendienteUSD);
      const tipoCambioUSD=pendienteUSD?campo('Tipo de cambio Rai Trai · CLP por USD',guardado.tipoCambioUSD??'','number','any'):null;
      const saldo=pendienteUSD?linea(''):null;
      const total=linea('');
      total.className='pago-total';
      const sugerido=[...bancos].find(([,nombre])=>normalizar(nombre)===normalizar(beneficiario.banco))?.[0];
      const codigo=campo('Código de banco de destino',sugerido||(guardado.beneficiario?.banco===beneficiario.banco?guardado.codigo:'')||'');
      let netoPrevisto, recibido;
      const payload=()=>({netoPrevisto,recibidoUSD:recibido,recibidoCLP:base.devoluciones.CLP,
        tipoCambioUSD:tipoCambioUSD?.value||'',autorizarUSD:!!Number(tipoCambioUSD?.value),
        codigoBanco:codigo.value});
      const postergar=boton('Guardar en pendientes de exportar',async()=>{
        await api('rendicionPagoPostergar',{...datos,...payload()});
        await cargar();void actualizar?.();
      });
      const descargar=boton('Ejecutar pago · exportar XLS',()=>exportar(payload()));
      const referencia=campo('Referencia del cierre sin transferencia');
      const botonCero=boton('Confirmar cierre sin transferencia',async()=>{
        if(!confirm('¿Confirmas el cierre sin transferencia?'))return;
        await api('rendicionPagoRegistrar',{...datos,...payload(),referencia:referencia.value});
        await cargar();void actualizar?.();
      });
      function previsualizar(){
        recibido=Math.round((base.devoluciones.USD+Number(recibidoUSD?.value||0))*100)/100;
        const saldoUSD=Math.round((base.saldos.USD-recibido)*100)/100;
        if(tipoCambioUSD)tipoCambioUSD.closest('p').hidden=saldoUSD===0;
        const valido=!recibidoUSD||recibidoUSD.checkValidity()&&recibidoUSD.value!=='';
        const tc=Number(tipoCambioUSD?.value);
        const autorizado=!saldoUSD||tc>0&&Number.isFinite(tc);
        const ajuste=saldoUSD&&autorizado?Math.sign(saldoUSD)*Math.round(Math.abs(saldoUSD)*tc):0;
        const saldoCLP=base.saldos.CLP-base.devoluciones.CLP;
        const extra=Math.max(0,-saldoCLP)+Math.max(0,-ajuste);
        const descuento=Math.max(0,saldoCLP)+base.equipo+Math.max(0,ajuste);
        const reembolso=Math.max(0,extra-descuento);
        const saldoHonorarios=aprobado.liquido-Math.max(0,descuento-extra)-(base.anticiposHonorarios||0);
        const honorarios=Math.max(0,saldoHonorarios);
        netoPrevisto=honorarios+reembolso;
        if(saldo)saldo.textContent='Saldo USD: '+usd.format(saldoUSD)+(saldoUSD&&autorizado?' · Ajuste CLP: '+clp.format(ajuste):'');
        const sucio=datosModificados();
        total.textContent=sucio?'Guarda los cambios de la ficha para continuar.':!valido||!autorizado?'Total pendiente de revisión':
          (base.anticiposHonorarios?'Anticipos ya pagados: '+clp.format(base.anticiposHonorarios)+' · ':'')+
          'Honorarios: '+clp.format(honorarios)+' · Reembolso: '+clp.format(reembolso)+' · Total: '+clp.format(netoPrevisto)+
          (saldoHonorarios<0?' · Saldo por regularizar: '+clp.format(-saldoHonorarios):'');
        const bloqueado=sucio||!valido||!autorizado||base.equipoPendiente||!urlActa;
        guardar.disabled=!sucio;
        postergar.disabled=descargar.disabled=bloqueado||netoPrevisto===0;
        botonCero.hidden=referencia.closest('p').hidden=bloqueado||netoPrevisto!==0;
      }
      for(const control of [...datosEditables,recibidoUSD,tipoCambioUSD].filter(Boolean))control.addEventListener('input',previsualizar);
      previsualizar();
    } catch (error) {
      if (turno === secuencia) aviso.textContent = error.message;
    }
  }
  viaje.onchange = cargar;
  if (gs.length === 1) { viaje.value = gs[0].id; void cargar(); }
}
