const endpoint = 'https://southamerica-west1-sist-op-rt.cloudfunctions.net/controlCoordinadoresApi';
const moneda = new Intl.NumberFormat('es-CL', {maximumFractionDigits:2});

export function instalarAuditoriaRendicion({auth, seleccionar}) {
  let grupo = '';
  const panel = () => document.getElementById('auditoriaIndividual');
  async function api(action, data) {
    const token = await auth.currentUser.getIdToken();
    const respuesta = await fetch(endpoint, {
      method:'POST',
      headers:{'Content-Type':'application/json', Authorization:'Bearer '+token},
      body:JSON.stringify({action, data})
    });
    const json = await respuesta.json();
    if (!respuesta.ok || !json.ok) throw new Error(json.error || 'No se pudo consultar Rendición.');
    return json;
  }

  return async function actualizar(grupoId) {
    const raiz = panel();
    if (!raiz || grupoId === grupo) return;
    grupo = grupoId;
    raiz.hidden = !grupoId;
    raiz.replaceChildren();
    await seleccionar('');
    if (!grupoId || grupo !== grupoId) return;
    const titulo = document.createElement('h2');
    titulo.textContent = 'Auditoría individual';
    const select = document.createElement('select');
    select.setAttribute('aria-label','Coordinador de la rendición');
    const estado = document.createElement('p');
    estado.setAttribute('role','status');
    const fichaPanel = document.createElement('div');
    const recargar = document.createElement('button');
    recargar.textContent = 'Actualizar auditoría';
    const datos = () => ({grupoId, coordinadorId:select.value});
    raiz.append(titulo, select, recargar, estado, fichaPanel);
    const linea = texto => {
      const p = document.createElement('p');
      p.textContent = texto;
      fichaPanel.append(p);
    };
    const enlace = (texto, url) => {
      if (!/^https:\/\//i.test(url)) return;
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = texto;
      const p = document.createElement('p');
      p.append(a);
      fichaPanel.append(p);
    };
    const boton = (texto, tarea) => {
      const b = document.createElement('button');
      b.textContent = texto;
      b.onclick = async () => {
        b.disabled = true;
        estado.textContent = '';
        try { await tarea(); }
        catch (error) { estado.textContent = error.message; }
        finally { b.disabled = false; }
      };
      fichaPanel.append(b);
    };
    const campo = (texto, valor, step = '1') => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.step = step;
      input.value = valor ?? '';
      label.textContent = texto+' ';
      label.append(input);
      const p = document.createElement('p');
      p.append(label);
      fichaPanel.append(p);
      return input;
    };
    let revision = 0;
    async function cargar() {
      const turno = ++revision;
      fichaPanel.replaceChildren();
      estado.textContent = '';
      const seleccion = datos();
      if (!seleccion.coordinadorId) return;
      try {
        const {ficha, aprobado, huella} = await api('rendicionConsultar', seleccion);
        if (turno !== revision || grupo !== grupoId || select.value !== seleccion.coordinadorId) return;
        linea('Pasajeros efectivos declarados: '+(ficha.pax ?? 'Pendiente'));
        linea('Cierre individual: '+(ficha.cerrado ? 'Realizado' : 'Pendiente'));
        linea('Bruto contractual: '+(ficha.contrato.totalBruto ? '$'+moneda.format(ficha.contrato.totalBruto) : 'Pendiente'));
        enlace('Abrir boleta individual', ficha.boleta);
        enlace('Abrir respaldo de devolución CLP', ficha.transfer);
        enlace('Abrir constancia de devolución USD', ficha.cashUsd);
        if (!ficha.boleta && ficha.boletaGrupal) enlace('Abrir boleta histórica del grupo para identificar al emisor', ficha.boletaGrupal);
        for (const gasto of ficha.gastos) {
          linea(gasto.asunto+' · '+gasto.moneda+' '+moneda.format(gasto.monto)+' · '+(gasto.aprobado?'Aprobado':'Sin aprobar'));
          enlace('Revisar comprobante', gasto.comprobante);
        }
        for (const abono of ficha.abonos) linea('Abono · '+abono.asunto+' · '+abono.moneda+' '+moneda.format(abono.monto));
        for (const abono of ficha.sinAsignar) {
          boton('Asignar a '+ficha.nombre+' · '+abono.asunto+' · '+abono.moneda+' '+moneda.format(abono.monto), async () => {
            if (!confirm('¿Confirmas que '+ficha.nombre+' recibió este abono?')) return;
            await api('rendicionAsignarAbono',{...seleccion, abonoId:abono.id});
            await seleccionar(seleccion.coordinadorId);
            await cargar();
          });
        }
        for (const item of ficha.material) {
          linea(item.articulo+' · Folio '+item.folio+' · '+(item.pendiente ? 'Pendiente de resolución' : item.transferido ? 'Continuidad confirmada' : 'Resuelto')+
            ' · Cargo $'+moneda.format(item.cargo)+(item.motivo ? ' · '+item.motivo : ''));
        }
        if (aprobado) linea((aprobado.pago ? 'Pago registrado' : aprobado.huella === huella ? 'Rendición aprobada' : 'Requiere nueva aprobación')+
          ' · Neto $'+moneda.format(aprobado.neto));
        if (aprobado?.pago) return;
        const bruto = campo('Bruto constatado en la boleta', aprobado?.bruto);
        const liquido = campo('Líquido constatado en la boleta', aprobado?.liquido);
        const devoluciones = Object.fromEntries(Object.entries(ficha.saldo).map(([codigo, saldo]) => [
          codigo, campo('Devolución confirmada '+codigo+' · saldo previo '+moneda.format(saldo), aprobado?.devoluciones?.[codigo] ?? ficha.docsOk?.['montoDevuelto'+codigo] ?? 0, codigo==='CLP'?'1':'0.01')
        ]));
        boton('Aprobar rendición', async () => {
          if (!confirm('¿Confirmas la revisión de gastos, pasajeros efectivos, boleta y respaldos?')) return;
          await api('rendicionAprobar',{...seleccion, huella, brutoBoleta:bruto.value, liquido:liquido.value,
            devoluciones:Object.fromEntries(Object.entries(devoluciones).map(([codigo, input]) => [codigo,input.value]))});
          await cargar();
        });
      } catch (error) {
        if (turno === revision) estado.textContent = error.message;
      }
    }
    recargar.onclick = cargar;
    select.onchange = async () => {
      const cid = select.value;
      await seleccionar(cid);
      await cargar();
    };
    try {
      const {personas} = await api('rendicionPersonas',{grupoId});
      if (grupo === grupoId) select.replaceChildren(new Option('Selecciona al coordinador',''),
        ...personas.map(([cid,nombre]) => new Option(nombre,cid)));
    } catch (error) { estado.textContent = error.message; }
  };
}
