import {abrirCierreEquipamiento} from './control-coordinadores-equipamiento-cierre-ui.js?v=20261229-cierre-equipo-v3';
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
  async function cargar(borrador=null) {
    const turno = ++secuencia;
    if(urlActa)URL.revokeObjectURL(urlActa);
    urlActa='';
    detalle.replaceChildren();
    seccion = detalle;
    aviso.textContent = '';
    const ids = {grupoId:viaje.value,coordinadorId:c.id};
    if (!ids.grupoId) return;
    try {
      const {aprobado,beneficiario,actualizado,base,rendicionId,cierreEquipamiento} = await api('rendicionPagoConsultar',ids);
      if (turno !== secuencia || !dlg.open) return;
      const datos = {...ids,aprobadoEn:aprobado.aprobadoEn};
      const recuperar=borrador?.grupoId===ids.grupoId&&borrador.aprobadoEn===aprobado.aprobadoEn?borrador:null;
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
      function detalleAjustesRegistrados(p){
        if(!p?.ajustesManuales?.length&&!p?.cargosEquipamiento?.length)return;
        seccion=bloque('Ajustes registrados en el pago');
        for(const x of p.cargosEquipamiento||[])linea('Equipamiento · '+x.articulo+' · '+x.cantidad+' × '+clp.format(x.precio)+' · '+x.observacion);
        for(const x of p.ajustesManuales||[])linea((x.tipo==='adicional'?'Adicional líquido':'Descuento')+' · '+clp.format(x.monto)+' · '+x.motivo);
      }
      if (aprobado.pago) {
        linea('Pago registrado · '+clp.format(aprobado.pago.monto)+' · '+aprobado.pago.referencia);
        detalleAjustesRegistrados(aprobado.pago);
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
        const x = aprobado.pagoExportado;
        detalleAjustesRegistrados(x);
        seccion=bloque('Resultado del banco');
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
      if(recuperar&&JSON.stringify(guardados)===JSON.stringify(recuperar.bancoOriginal)){
        datosEditables.forEach((x,i)=>{x.value=recuperar.bancoEditado[i];});
      }
      const datosModificados=()=>datosEditables.some((x,i)=>x.value!==guardados[i]);
      const guardar=boton('Guardar también en la ficha',async()=>{
        await api('rendicionPagoDatosGuardar',{...datos,banco:banco.value,tipoCuenta:tipoCuenta.value,
          numeroCuenta:numeroCuenta.value,correo:correo.value,rut:beneficiario.rut,original:beneficiario});
        await cargar();
        aviso.textContent='Datos bancarios guardados en la ficha del coordinador.';
      });
      guardar.disabled=true;
      const anexo=bloque('Equipamiento del coordinador');
      seccion=anexo;
      const estadoEquipo=cierreEquipamiento?.estado;
      const porRevisar=base.equipoPendiente&&!base.historicoParcial;
      const estadoTexto=base.historicoParcial?'Cargos del pago parcialmente confirmado':porRevisar
        ?(cierreEquipamiento?.version?'Revisión de equipamiento por actualizar':'Sin revisión de devolución')
        :estadoEquipo==='todo'?'Devolución completa':estadoEquipo==='continua'?'Equipamiento en continuidad':estadoEquipo==='faltantes'?'Existen excepciones de equipamiento':'Custodia revisada';
      const etiqueta=linea(estadoTexto);
      etiqueta.className='pill '+(porRevisar?'warn':estadoEquipo==='todo'?'ok':'');
      if(porRevisar)linea('Puedes revisar todos los datos de este pago. Antes de ejecutar o guardar el pago, confirma la devolución aquí mismo.');
      if(!porRevisar&&estadoEquipo==='todo'&&!base.historicoParcial)linea('Sin implementos pendientes. No se requieren devoluciones individuales.');
      const excepciones=base.historicoParcial
        ?(base.cargosEquipamiento||[])
        :(cierreEquipamiento?.filas||[]).filter(x=>!x.bloqueada&&['pendiente','descontar'].includes(x.estado));
      if(excepciones.length&&(estadoEquipo!=='todo'||base.historicoParcial)){
        const tabla=document.createElement('table');
        tabla.style.cssText='width:100%;border-collapse:collapse;font-size:inherit';
        const tr=(valores,head=false)=>{
          const fila=document.createElement('tr');
          for(const [i,v]of valores.entries()){const celda=document.createElement(head?'th':'td');celda.textContent=v;celda.style.cssText='padding:6px 4px;text-align:'+(i===2?'right':'left')+';vertical-align:top';fila.append(celda);}
          return fila;
        };
        const thead=document.createElement('thead'),tbody=document.createElement('tbody');
        thead.append(tr(['Implemento','Resolución','Descuento'],true));tabla.append(thead,tbody);
        for(const item of excepciones){
          const aplicar=base.historicoParcial||item.estado==='descontar'&&item.grupoCargo===ids.grupoId;
          const resolucion=base.historicoParcial?'Registrado':aplicar?'Descontar en este pago':item.grupoCargo?'Asignado a otro pago':'Mantener pendiente';
          tbody.append(tr([item.articulo+' · '+item.cantidad,resolucion,clp.format(aplicar?item.precio*item.cantidad:0)]));
        }
        anexo.append(tabla);
      }
      linea((porRevisar?'Descuento de equipamiento previsto · por confirmar: ':'Descuento de equipamiento en este pago: ')+clp.format(base.equipo));
      if(base.historicoParcial)linea('Pago parcialmente confirmado: se conservan las cifras del registro anterior.');
      const editarCustodia=()=>abrirCierreEquipamiento({
          api,modal,coordinadorId:c.id,nombre:c.nombre,grupoId:ids.grupoId,
          onSaved:async()=>{if(!dlg.open||turno!==secuencia)return;const borradorActual=capturarBorrador();await cargar(borradorActual);void actualizar?.();}
        });
      if(!base.historicoParcial){
        const editarEquipo=boton(porRevisar?'Configurar devolución':'Editar equipamiento y descuentos',editarCustodia);
        if(porRevisar)editarEquipo.classList.add('primary');
      }
      if(abrirEquipamiento){const historial=document.createElement('details'),sum=document.createElement('summary');sum.textContent='Historial de anexos y Bodega';historial.append(sum);seccion.append(historial);const anterior=seccion;seccion=historial;boton('Consultar historial',async()=>{dlg.close();abrirEquipamiento();});seccion=anterior;}
      seccion=bloque('Ajustes manuales del pago');
      linea('No modifican los gastos ni la boleta archivada. Registra motivo y monto en CLP; si corresponde cambiar honorarios brutos, corrige la boleta antes de pagar.');
      const ajustesGuardados=aprobado.pagoPreparado?.ajustesManuales||aprobado.pagoExportado?.ajustesManuales||[];
      const ajustes=[];
      const listaAjustes=document.createElement('div');seccion.append(listaAjustes);
      const bloqueoParcial=Object.keys(aprobado.transferenciasPago||{}).length>0;
      function agregarAjuste(x={}){
        const row=document.createElement('p');
        const tipo=document.createElement('select');tipo.setAttribute('aria-label','Tipo de ajuste');tipo.append(new Option('Adicional líquido','adicional'),new Option('Descuento','descuento'));tipo.value=x.tipo||'adicional';
        const monto=document.createElement('input');monto.type='number';monto.min='1';monto.max='100000000';monto.step='1';monto.placeholder='Monto CLP';monto.setAttribute('aria-label','Monto CLP');monto.value=x.monto??'';
        const motivo=document.createElement('input');motivo.placeholder='Motivo obligatorio';motivo.setAttribute('aria-label','Motivo');motivo.maxLength=2000;motivo.value=x.motivo||'';
        const quitar=document.createElement('button');quitar.type='button';quitar.className='btn';quitar.textContent='Quitar';
        const item={tipo,monto,motivo};ajustes.push(item);row.append(tipo,monto,motivo,quitar);listaAjustes.append(row);
        quitar.onclick=()=>{ajustes.splice(ajustes.indexOf(item),1);row.remove();previsualizar();};
        for(const n of [tipo,monto,motivo])n.addEventListener('input',previsualizar);
        if(bloqueoParcial)for(const n of [tipo,monto,motivo,quitar])n.disabled=true;
      }
      for(const x of (recuperar?.ajustes||ajustesGuardados))agregarAjuste(x);
      const agregarBoton=boton('Agregar ajuste manual',async()=>{if(ajustes.length>=30)throw new Error('Máximo 30 ajustes.');agregarAjuste();previsualizar();});
      agregarBoton.disabled=bloqueoParcial;
      const valoresAjustes=()=>ajustes.map(x=>({tipo:x.tipo.value,monto:Number(x.monto.value),motivo:x.motivo.value.trim()}));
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
        codigoBanco:codigo.value,cierreEquipoVersion:base.cierreEquipoVersion,ajustesManuales:valoresAjustes()});
      const postergar=boton('Guardar en pendientes de exportar',async()=>{
        await api('rendicionPagoPostergar',{...datos,...payload()});
        await cargar();void actualizar?.();
      });
      const descargar=boton('Ejecutar pago · exportar XLS',()=>exportar(payload()));
      const referencia=campo('Referencia del cierre sin transferencia');
      if(recuperar&&!base.historicoParcial){
        if(recibidoUSD&&recuperar.recibidoUSD!==null)recibidoUSD.value=recuperar.recibidoUSD;
        if(tipoCambioUSD&&recuperar.tipoCambioUSD!==null)tipoCambioUSD.value=recuperar.tipoCambioUSD;
        if(JSON.stringify(guardados)===JSON.stringify(recuperar.bancoOriginal))codigo.value=recuperar.codigo;
        referencia.value=recuperar.referencia;
      }
      function capturarBorrador(){
        return {grupoId:ids.grupoId,aprobadoEn:aprobado.aprobadoEn,bancoOriginal:guardados.slice(),
          bancoEditado:datosEditables.map(x=>x.value),ajustes:valoresAjustes(),
          recibidoUSD:recibidoUSD?.value??null,tipoCambioUSD:tipoCambioUSD?.value??null,codigo:codigo.value,referencia:referencia.value};
      }
      if(porRevisar){
        linea('Para habilitar el pago, confirma el estado del equipamiento. No es necesario salir de esta ventana.');
        boton('Configurar devolución ahora',editarCustodia);
      }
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
        const manuales=valoresAjustes();
        const ajustesValidos=manuales.every(x=>Number.isSafeInteger(x.monto)&&x.monto>0&&x.monto<=100000000&&x.motivo);
        const adicionales=manuales.filter(x=>x.tipo==='adicional').reduce((n,x)=>n+x.monto,0);
        const descuentosManuales=manuales.filter(x=>x.tipo==='descuento').reduce((n,x)=>n+x.monto,0);
        const descuento=Math.max(0,saldoCLP)+base.equipo+Math.max(0,ajuste)+descuentosManuales;
        const reembolso=Math.max(0,extra-descuento);
        const saldoHonorarios=aprobado.liquido+adicionales-Math.max(0,descuento-extra)-(base.anticiposHonorarios||0);
        const honorarios=Math.max(0,saldoHonorarios);
        netoPrevisto=honorarios+reembolso;
        if(saldo)saldo.textContent='Saldo USD: '+usd.format(saldoUSD)+(saldoUSD&&autorizado?' · Ajuste CLP: '+clp.format(ajuste):'');
        const sucio=datosModificados();
        total.textContent=sucio?'Guarda los cambios de la ficha para continuar.':!valido||!autorizado||!ajustesValidos?'Total pendiente de revisión':
          (base.anticiposHonorarios?'Anticipos ya pagados: '+clp.format(base.anticiposHonorarios)+' · ':'')+
          (adicionales||descuentosManuales?'Adicionales: '+clp.format(adicionales)+' · Descuentos manuales: '+clp.format(descuentosManuales)+' · ':'')+
          'Honorarios: '+clp.format(honorarios)+' · Reembolso: '+clp.format(reembolso)+' · '+(porRevisar?'Total previsto':'Total')+': '+clp.format(netoPrevisto)+
          (saldoHonorarios<0?' · Saldo por regularizar: '+clp.format(-saldoHonorarios):'');
        const bloqueado=sucio||!valido||!autorizado||!ajustesValidos||base.equipoPendiente||!urlActa||(!base.historicoParcial&&base.equipo>0&&saldoHonorarios<0);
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
