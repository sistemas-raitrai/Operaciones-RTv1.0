const formato = new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP'});
const limpiar = texto => String(texto || '').replace(/[.\s-]/g,'');
const claveBanco = texto => String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');

let cargaExcel;
function cargarExcel() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!cargaExcel) cargaExcel = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    script.onload = () => window.XLSX ? resolve(window.XLSX) : reject(new Error('No se pudo iniciar el generador de Excel.'));
    script.onerror = () => { script.remove(); reject(new Error('No se pudo cargar el generador de Excel.')); };
    document.head.append(script);
  }).catch(error => { cargaExcel = null; throw error; });
  return cargaExcel;
}

export function abrirPagoRendicion({api,modal,c,gs}) {
  const dlg = modal('Revisar y ejecutar pago · '+c.nombre);
  const viaje = document.createElement('select');
  viaje.setAttribute('aria-label','Viaje de la rendición');
  viaje.replaceChildren(new Option('Selecciona un viaje',''),
    ...gs.map(g => new Option(g.aliasGrupo || g.nombre || [g.colegio,g.curso].filter(Boolean).join(' ') || g.id,g.id)));
  const aviso = document.createElement('p');
  aviso.setAttribute('role','status');
  const detalle = document.createElement('div');
  dlg._body.append(viaje,aviso,detalle);
  function linea(texto) {
    const p = document.createElement('p');
    p.textContent = texto;
    detalle.append(p);
  }
  function campo(nombre, valor='') {
    const label = document.createElement('label');
    label.textContent = nombre+' ';
    const input = document.createElement('input');
    input.value = valor;
    label.append(input);
    const p = document.createElement('p');
    p.append(label);
    detalle.append(p);
    return input;
  }
  function boton(texto, accion) {
    const b = document.createElement('button');
    b.textContent = texto;
    b.onclick = async () => {
      b.disabled = true;
      try { await accion(); }
      catch (error) { aviso.textContent = error.message; }
      finally { b.disabled = false; }
    };
    detalle.append(b);
  }
  let secuencia = 0;
  async function cargar() {
    const turno = ++secuencia;
    detalle.replaceChildren();
    aviso.textContent = '';
    const datos = {grupoId:viaje.value, coordinadorId:c.id};
    if (!datos.grupoId) return;
    try {
      const {aprobado, beneficiario, actualizado} = await api('rendicionPagoConsultar',datos);
      if (turno !== secuencia) return;
      linea('Bruto: '+formato.format(aprobado.bruto)+' · Líquido: '+formato.format(aprobado.liquido));
      linea('Saldo de rendición: '+formato.format(Math.abs(aprobado.saldos.CLP))+
        (aprobado.saldos.CLP > 0 ? ' a favor de Rai Trai' : aprobado.saldos.CLP < 0 ? ' a favor del coordinador' : ' · cuadrado'));
      linea('Descuento de equipamiento: '+formato.format(aprobado.equipo));
      linea('Total a transferir: '+formato.format(aprobado.neto));
      linea('Aprobado por '+aprobado.aprobadoPor+' · '+new Date(aprobado.aprobadoEn).toLocaleString('es-CL',{timeZone:'America/Santiago'}));
      if (/^https:\/\//i.test(aprobado.boleta)) {
        const boleta = document.createElement('a');
        boleta.href = aprobado.boleta;
        boleta.target = '_blank';
        boleta.rel = 'noopener noreferrer';
        boleta.textContent = 'Abrir boleta revisada';
        detalle.append(boleta);
      }
      if (aprobado.pago) {
        linea('Pago registrado · '+aprobado.pago.referencia+' · '+aprobado.pago.operador);
        return;
      }
      if (!actualizado) {
        linea('La rendición cambió tras aprobarse. Solicita una nueva aprobación.');
        return;
      }
      linea('Beneficiario: '+beneficiario.nombre+' · '+beneficiario.banco+' · '+beneficiario.tipoCuenta);
      if (aprobado.neto > 0) {
        const cuentaOrigen = campo('Cuenta de origen');
        const codigo = campo('Código del banco de destino', codigoBanco(beneficiario.banco));
        boton('Descargar Excel bancario', async () => {
          const XLSX = await cargarExcel();
          const consulta = await api('rendicionPagoConsultar', datos);
          if (!consulta.actualizado || consulta.aprobado.pago || consulta.aprobado.aprobadoEn !== aprobado.aprobadoEn ||
              JSON.stringify(consulta.beneficiario) !== JSON.stringify(beneficiario)) {
            throw new Error('El pago o los datos bancarios cambiaron. Vuelve a abrir el viaje.');
          }
          const rut = limpiar(beneficiario.rut);
          const destino = limpiar(beneficiario.cuenta);
          const origen = limpiar(cuentaOrigen.value);
          const banco = codigo.value.trim().padStart(3,'0');
          if (!rut || !destino || !origen || !/^[0-9]{3}$/.test(banco) || banco === '000') throw new Error('Completa los datos bancarios.');
          const glosa = 'HONORARIOS '+beneficiario.numeroNegocio;
          const fila = {'Cta_origen':origen, moneda_origen:'CLP','Cta_destino':destino, moneda_destino:'CLP',
            Cod_banco:banco,'RUT benef':rut,'Nombre benef':beneficiario.nombre,'Mto Total':aprobado.neto,
            'Glosa TEF':glosa,Correo:beneficiario.correo,'Glosa correo':glosa};
          const libro = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(libro,XLSX.utils.json_to_sheet([fila]),'TRANSFERENCIA');
          XLSX.writeFile(libro,'honorarios_'+datos.grupoId+'_'+datos.coordinadorId+'.xlsx');
        });
      }
      const referencia = campo(aprobado.neto ? 'Referencia de transferencia realizada' : 'Referencia del cierre sin transferencia');
      boton(aprobado.neto ? 'Registrar pago efectuado' : 'Registrar cierre', async () => {
        if (!confirm(aprobado.neto ? '¿Confirmas que la transferencia ya se efectuó?' : '¿Confirmas el cierre por saldo cero?')) return;
        await api('rendicionPagoRegistrar',{...datos,huella:aprobado.huella,aprobadoEn:aprobado.aprobadoEn,referencia:referencia.value});
        await cargar();
      });
    } catch (error) {
      if (turno === secuencia) aviso.textContent = error.message;
    }
  }
  viaje.onchange = cargar;
}

const BANCOS_CAJA = new Map(Object.entries({
  '001':'BANCO DE CHILE', '009':'BANCO INTERNACIONAL', '012':'BANCO ESTADO',
  '014':'BANCO SCOTIABANK', '016':'BANCO BCI', '028':'BANCO BICE', '031':'HSBC',
  '037':'BANCO SANTANDER', '039':'BANCO ITAU', '049':'BANCO SECURITY',
  '051':'BANCO FALABELLA', '053':'BANCO RIPLEY', '055':'CONSORCIO',
  '504':'BANCO SCOTIABANK AZUL', '059':'BANCO BTG PACTUAL', '057':'BANCO PARIS',
  '054':'RABOBANK', '017':'BANCO DO_BRASIL', '041':'JP_MORGAN', '043':'ARGENTINA',
  '045':'MUFG_BANK', '060':'CHINA_CONSTRUCTION', '061':'CHINA', '671':'COOCRETAL',
  '672':'COOPEUCH', '673':'ORIENCOOP', '674':'CAPUAL', '675':'DETACOOP',
  '676':'AHORROCOOP', '677':'LAUTARO_ROSAS', '682':'ISWITCH', '267':'TRANSBANK',
  '295':'RED_GLOBAL', '729':'LOS_HEROES', '730':'TENPO', '732':'TAPP',
  '875':'MERCADO_PAGO', '738':'GLOBAL66', '741':'COPEC_PAY',
  '697':'LA_POLAR_PREPAGO', '744':'SUMUP', '699':'TRICARD', '746':'FINTUAL',
  '743':'PREX'
}));

function codigoBanco(nombre) {
  return [...BANCOS_CAJA].find(([, banco]) => claveBanco(banco) === claveBanco(nombre))?.[0] || '';
}
