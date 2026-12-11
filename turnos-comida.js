// turnos-comida.js
// Asignador de turnos de comida (almuerzo / cena) para Bariloche.

import { app, db } from './firebase-init.js';
import {
  collection, getDocs, doc, getDoc, runTransaction,
  getDocsFromServer, query, where, orderBy, documentId
} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-firestore.js';

// =========================
// Estado en memoria
// =========================
const CONTROLES_TURNOS = { almuerzo: 'Alm', cena: 'Cen' };
const HORAS_PREDETERMINADAS = {
  almuerzo: ['12:30', '13:30', '14:30'],
  cena: ['19:30', '20:30', '21:30']
};

const state = {
  fechaISO: null,
  solicitudDia: 0,
  cargandoDia: false,
  guardandoDia: false,
  grupos: [],         // [{id, numeroNegocio, nombreGrupo, pax, coordinador}]
  config: {
    maxPax: 96,
    cantidadTurnos: { almuerzo: 2, cena: 2 },
    horas: { ...HORAS_PREDETERMINADAS }
  },
  asignacion: {
    almuerzo: { 1: [], 2: [], 3: [] },  // ids de grupos
    cena:     { 1: [], 2: [], 3: [] }
  }
};

// =========================
// Utilidades básicas
// =========================
function normDateISO(d = new Date()){
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,'0');
  const day = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}

function turnosHabilitados(cantidad){
  return [1, 2, 3].slice(0, cantidad);
}

function cantidadGuardada(config, tipo){
  const cantidad = config?.cantidadTurnos?.[tipo];
  return [1, 2, 3].includes(cantidad) ? cantidad : 3;
}

function actualizarBotonGuardar(){
  const boton = document.getElementById('btnGuardar');
  if (boton) boton.disabled = state.cargandoDia || state.guardandoDia;
}

function getGrupoById(id){
  return state.grupos.find(g => g.id === id) || null;
}

function sumPax(ids){
  return ids.reduce((acc,id)=>{
    const g = getGrupoById(id);
    return acc + (g ? g.pax : 0);
  },0);
}

// =========================
// Loader REAL desde Firestore
// =========================

// ¿El destino del grupo incluye BARILOCHE?
function incluyeBariloche(destinoRaw = '') {
  const txt = String(destinoRaw).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toUpperCase();
  // Ej: "BARILOCHE", "SUR DE CHILE Y BARILOCHE", etc.
  return txt.includes('BARILOCHE');
}

// Convierte diferentes formatos de fecha (Timestamp, string ISO, Date) a Date
function toDateSafe(v) {
  if (!v) return null;
  // Firestore Timestamp
  if (typeof v.toDate === 'function') return v.toDate();
  // String tipo "2025-12-09"
  if (typeof v === 'string') {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  // Date
  if (v instanceof Date) return v;
  return null;
}

// ¿La fecha objetivo está dentro del rango [inicio, fin]?
function dentroRangoFechas(targetDate, inicioRaw, finRaw) {
  const ini = toDateSafe(inicioRaw);
  const fin = toDateSafe(finRaw);
  if (!ini || !fin) return false;
  const t = targetDate.getTime();
  return t >= ini.setHours(0,0,0,0) && t <= fin.setHours(23,59,59,999);
}

/**
 * Carga grupos que:
 *  - Están en BARILOCHE (por destino)
 *  - Están "en viaje" en la fecha seleccionada (entre fechaInicioViaje y fechaFinViaje)
 */
async function cargarGruposDelDia(fechaISO) {
  const fechaObj = new Date(`${fechaISO}T00:00:00`);
  if (isNaN(fechaObj.getTime())) return [];

  const gruposRef = collection(db, 'grupos');
  const snap = await getDocs(gruposRef);

  const resultados = [];

  snap.forEach(docSnap => {
    const data = docSnap.data() || {};

    // 1) Destino debe incluir BARILOCHE
    if (!incluyeBariloche(data.destino || data.destinoBase || '')) return;

    // 2) Rango de fechas: ajusta a tus nombres reales
    //   - aquí supongo campos "fechaInicioViaje" y "fechaFinViaje"
    const ini = data.fechaInicioViaje || data.fechaInicio || data.inicioViaje;
    const fin = data.fechaFinViaje    || data.fechaFin    || data.finViaje;

    if (!dentroRangoFechas(fechaObj, ini, fin)) return;

    // 3) Campos visibles en el módulo
    const pax = Number(
      data.cantidadGrupo ??
      data.pax ??
      data.paxTotal ??
      0
    );

    const grupo = {
      id: docSnap.id,
      numeroNegocio: data.numeroNegocio || data.numNegocio || data.numero || docSnap.id,
      nombreGrupo: data.nombreGrupo || data.grupo || data.nombre || `(sin nombre)`,
      pax,
      coordinador:
        data.coordinadorNombre ||
        data.coordinador ||
        data.coordNombre ||
        data.coordinadorPrincipal ||
        ''
    };

    resultados.push(grupo);
  });

  return resultados;
}

// =========================
// Itinerario por grupo / día
// =========================

/**
 * Extrae las actividades de un día específico desde el campo "itinerario"
 * de grupos/{gid}.
 *
 * Estructura esperada aproximada:
 * itinerario: {
 *   "2025-12-06": {
 *      "0": { hora:"09:00", actividad:"City tour", ... },
 *      "1": { hora:"14:00", actividad:"Cerro Otto", ... },
 *      ...
 *   },
 *   ...
 * }
 */
function extraerItinerarioDia(itinerarioRaw, fechaISO){
  if (!itinerarioRaw || typeof itinerarioRaw !== 'object') return [];

  const dia = itinerarioRaw[fechaISO];
  if (!dia || typeof dia !== 'object') return [];

  // Helpers internos para detectar y ordenar por hora
  const regexHora = /([01]\d|2[0-3]):[0-5]\d/;

  function pickHoraFromAct(act){
    if (!act || typeof act !== 'object') return '';

    // 1) Candidatos típicos que podrías estar usando
    const candidatos = [
      act.hora,
      act.horario,
      act.horaInicio,
      act.horaSalida,
      act.horaTexto,
      act.horaLabel
    ];

    for (const c of candidatos){
      if (typeof c === 'string' && regexHora.test(c)) return c.match(regexHora)[0];
    }

    // 2) Si lo anterior no sirvió, buscar en TODOS los valores string del objeto
    for (const val of Object.values(act)){
      if (typeof val === 'string' && regexHora.test(val)){
        return val.match(regexHora)[0];
      }
    }

    return '';
  }

  function horaToMinutos(horaStr){
    if (!horaStr || !regexHora.test(horaStr)) return 9999; // al final si no hay hora
    const m = horaStr.match(regexHora);
    if (!m) return 9999;
    const [hh, mm] = m[0].split(':').map(n => parseInt(n, 10));
    if (Number.isNaN(hh) || Number.isNaN(mm)) return 9999;
    return hh * 60 + mm;
  }

  const actividades = [];

  // Recorremos todas las claves (0,1,2...) pero luego ordenamos por hora real
  for (const k of Object.keys(dia)){
    const act = dia[k];
    if (!act || typeof act !== 'object') continue;

    const horaStr = pickHoraFromAct(act);

    actividades.push({
      hora:       horaStr,
      actividad:  act.actividad  || act.titulo  || act.nombre || '(sin nombre)',
      lugar:      act.lugar      || act.ciudad  || '',
      notas:      act.notas      || act.detalle || act.obs || '',
      _orden:     horaToMinutos(horaStr)
    });
  }

  // Ordenar por hora (las sin hora quedan al final)
  actividades.sort((a,b)=> a._orden - b._orden);

  // Devolver sin el campo interno _orden
  return actividades.map(({ _orden, ...rest }) => rest);
}


/**
 * Devuelve un texto legible para pegar en textarea o alert()
 */
function formatearItinerarioGrupo(lista){
  if (!lista.length){
    return 'No hay actividades registradas para este día.';
  }

  const lineas = [];
  lineas.push('ITINERARIO DEL DÍA');
  lineas.push('');

  lista.forEach((item, idx)=>{
    const hora = item.hora || '--:--';
    let linea = `${idx+1}) ${hora} · ${item.actividad}`;
    const extras = [];

    if (item.lugar) extras.push(item.lugar);
    if (item.notas) extras.push(item.notas);

    if (extras.length){
      linea += ` (${extras.join(' · ')})`;
    }
    lineas.push(linea);
  });

  return lineas.join('\n');
}

/**
 * Lee grupos/{gid}, extrae itinerario[state.fechaISO] y lo muestra.
 * - Si existe <textarea id="itinerarioGrupo"> lo rellena ahí.
 * - Si no existe, usa alert().
 */
async function mostrarItinerarioGrupo(gid, nombreGrupo){
  if (!state.fechaISO){
    alert('Primero selecciona una fecha.');
    return;
  }

  try{
    const ref = doc(db, 'grupos', gid);
    const snap = await getDoc(ref);

    if (!snap.exists()){
      alert('No se encontró el grupo en la base de datos.');
      return;
    }

    const data = snap.data() || {};
    const lista = extraerItinerarioDia(data.itinerario || {}, state.fechaISO);
    const texto = `GRUPO: ${nombreGrupo}\nFECHA: ${formatearFechaHumana(state.fechaISO)}\n\n`
      + formatearItinerarioGrupo(lista);

    const textarea = document.getElementById('itinerarioGrupo');
    if (textarea){
      textarea.value = texto;
      textarea.scrollIntoView({ behavior:'smooth', block:'center' });
    }else{
      alert(texto);
    }
  }catch(err){
    console.error('[TurnosComidas] Error al leer itinerario', err);
    alert('No se pudo leer el itinerario de este grupo.');
  }
}


// =========================
// Render tabla de grupos
// =========================
function renderTablaGrupos(){
  const tbody = document.getElementById('tablaGruposBody');
  if(!tbody) return;
  tbody.innerHTML = '';

  let totalPax = 0;
  for(const g of state.grupos){
    totalPax += g.pax;

    const tr = document.createElement('tr');

    const tdNeg = document.createElement('td');
    tdNeg.textContent = g.numeroNegocio;
    tdNeg.style.fontWeight = '600';
    tdNeg.style.fontSize = '.75rem';

    const tdNombre = document.createElement('td');
    const linkNombre = document.createElement('span');
    linkNombre.textContent = g.nombreGrupo;
    linkNombre.className = 'link-itinerario';
    linkNombre.addEventListener('click', () => {
      mostrarItinerarioGrupo(g.id, g.nombreGrupo);
    });
    tdNombre.appendChild(linkNombre);


    const tdPax = document.createElement('td');
    tdPax.textContent = g.pax;
    tdPax.style.textAlign = 'right';

    const tdCoord = document.createElement('td');
    const spanCoord = document.createElement('span');
    spanCoord.className = 'coord-tag';
    spanCoord.innerHTML = `<span class="coord-dot"></span><span>${g.coordinador || '—'}</span>`;
    tdCoord.appendChild(spanCoord);

    const tdAlm = document.createElement('td');
    const selAlm = document.createElement('select');
    selAlm.className = 'select-turno sel-almuerzo';
    selAlm.dataset.gid = g.id;
    selAlm.add(new Option('Sin asignar', '0'));
    for (const turno of turnosHabilitados(state.config.cantidadTurnos.almuerzo)){
      selAlm.add(new Option(`T${turno}`, String(turno)));
    }
    tdAlm.appendChild(selAlm);

    const tdCen = document.createElement('td');
    const selCen = document.createElement('select');
    selCen.className = 'select-turno sel-cena';
    selCen.dataset.gid = g.id;
    selCen.add(new Option('Sin asignar', '0'));
    for (const turno of turnosHabilitados(state.config.cantidadTurnos.cena)){
      selCen.add(new Option(`T${turno}`, String(turno)));
    }
    tdCen.appendChild(selCen);

    tr.appendChild(tdNeg);
    tr.appendChild(tdNombre);
    tr.appendChild(tdPax);
    tr.appendChild(tdCoord);
    tr.appendChild(tdAlm);
    tr.appendChild(tdCen);

    tbody.appendChild(tr);
  }

  const resumen = document.getElementById('resumenGrupos');
  if(resumen){
    resumen.textContent = `${state.grupos.length} grupo(s) · ${totalPax} pax`;
  }

  // Eventos de cambio en select almuerzo/cena
  tbody.querySelectorAll('.sel-almuerzo').forEach(sel=>{
    sel.addEventListener('change', ()=>{
      reconstruirAsignacionDesdeSelects();
      renderTurnos();
      renderTextoWhats();
    });
  });
  tbody.querySelectorAll('.sel-cena').forEach(sel=>{
    sel.addEventListener('change', ()=>{
      reconstruirAsignacionDesdeSelects();
      renderTurnos();
      renderTextoWhats();
    });
  });
}

// =========================
// Asignación automática
// =========================
function resetAsignacionVacia(){
  state.asignacion = {
    almuerzo: { 1: [], 2: [], 3: [] },
    cena:     { 1: [], 2: [], 3: [] }
  };
}

/**
 * Algoritmo "greedy balanceado":
 * - Ordena grupos por pax DESC.
 * - Va poniendo cada grupo en el turno con menos pax,
 *   respetando maxPax cuando se pueda.
 */
function sugerirTurnos(tipo){
  const maxPax = state.config.maxPax;
  const asign = state.asignacion[tipo];
  const turnos = turnosHabilitados(state.config.cantidadTurnos[tipo]);

  asign[1] = [];
  asign[2] = [];
  asign[3] = [];

  const gruposOrdenados = [...state.grupos].sort((a,b)=>b.pax - a.pax);

  for(const g of gruposOrdenados){
    const opciones = turnos.map(turno => ({ turno, total: sumPax(asign[turno]) }))
      .sort((a,b)=>a.total - b.total);

    let elegido = null;

    // Intentar no superar el máximo
    for(const op of opciones){
      if(op.total + g.pax <= maxPax){
        elegido = op.turno;
        break;
      }
    }
    // Si no cabe "limpio", tirarlo al más vacío de todas formas
    if(!elegido){
      elegido = opciones[0].turno;
    }

    asign[elegido].push(g.id);
  }
}

/**
 * Sincroniza los <select> con state.asignacion
 */
function syncSelectsConAsignacion(){
  document.querySelectorAll('.sel-almuerzo').forEach(sel=> sel.value = '0');
  document.querySelectorAll('.sel-cena').forEach(sel=> sel.value = '0');

  for(const turno of turnosHabilitados(state.config.cantidadTurnos.almuerzo)){
    for(const gid of state.asignacion.almuerzo[turno]){
      const sel = document.querySelector(`.sel-almuerzo[data-gid="${gid}"]`);
      if(sel) sel.value = String(turno);
    }
  }
  for(const turno of turnosHabilitados(state.config.cantidadTurnos.cena)){
    for(const gid of state.asignacion.cena[turno]){
      const sel = document.querySelector(`.sel-cena[data-gid="${gid}"]`);
      if(sel) sel.value = String(turno);
    }
  }
}

/**
 * Reconstruye state.asignacion leyendo lo que el usuario
 * cambió manualmente en los selects.
 */
function reconstruirAsignacionDesdeSelects(){
  resetAsignacionVacia();

  document.querySelectorAll('.sel-almuerzo').forEach(sel=>{
    const turno = Number(sel.value);
    if(!turno) return;
    const gid = sel.dataset.gid;
    state.asignacion.almuerzo[turno].push(gid);
  });

  document.querySelectorAll('.sel-cena').forEach(sel=>{
    const turno = Number(sel.value);
    if(!turno) return;
    const gid = sel.dataset.gid;
    state.asignacion.cena[turno].push(gid);
  });
}

// =========================
// Persistencia de turnos (turnosCasino/{fechaISO})
// =========================

/**
 * Construye un mapa por grupo:
 * grupos[gid] = { numeroNegocio, nombreGrupo, pax, coordinador, almuerzoTurno, cenaTurno }
 * leyendo directamente los <select> del DOM.
 */
function buildAsignacionPorGrupo(){
  const resultado = {};

  for (const g of state.grupos){
    const selAlm = document.querySelector(`.sel-almuerzo[data-gid="${g.id}"]`);
    const selCen = document.querySelector(`.sel-cena[data-gid="${g.id}"]`);

    resultado[g.id] = {
      numeroNegocio: g.numeroNegocio,
      nombreGrupo:   g.nombreGrupo,
      pax:           g.pax,
      coordinador:   g.coordinador || '',
      almuerzoTurno: Number(selAlm?.value || 0),
      cenaTurno:     Number(selCen?.value || 0)
    };
  }

  return resultado;
}

/**
 * Aplica al state.asignacion lo que viene guardado en Firestore.
 * Espera un objeto:
 * {
 *   gid: { almuerzoTurno:1..3, cenaTurno:1..3, ... },
 *   ...
 * }
 */
function aplicarAsignacionGuardada(gruposGuardados){
  resetAsignacionVacia();

  if (!gruposGuardados || typeof gruposGuardados !== 'object') return;

  for (const [gid, cfg] of Object.entries(gruposGuardados)){
    if (!cfg) continue;

    const alm = Number(cfg.almuerzoTurno || 0);
    const cen = Number(cfg.cenaTurno     || 0);

    if (turnosHabilitados(state.config.cantidadTurnos.almuerzo).includes(alm)){
      state.asignacion.almuerzo[alm].push(gid);
    }
    if (turnosHabilitados(state.config.cantidadTurnos.cena).includes(cen)){
      state.asignacion.cena[cen].push(gid);
    }
  }
}

function minutosHoraTurno(hora){
  if (typeof hora !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return null;
  const [horas, minutos] = hora.split(':').map(Number);
  return horas * 60 + minutos;
}

function sincronizarComidasDelDia(actividades, comidas){
  const dia = Array.isArray(actividades) ? actividades.slice() : [];
  const pendientes = [];
  let actualizadas = 0;

  for (const { nombre, hora } of comidas){
    const indices = [];
    dia.forEach((actividad, indice) => {
      const titulo = String(actividad?.actividad || actividad?.servicioNombre || '')
        .trim().replace(/\s+/g, ' ').toUpperCase();
      if (titulo === nombre) indices.push(indice);
    });

    if (indices.length !== 1){
      pendientes.push(`${nombre}: ${indices.length ? 'actividad duplicada' : 'actividad no encontrada'}`);
      continue;
    }

    const indice = indices[0];
    const actividad = dia[indice];
    const nuevoInicio = minutosHoraTurno(hora);
    if (nuevoInicio === null){
      pendientes.push(`${nombre}: horario de turno inválido`);
      continue;
    }
    if (actividad.horaInicio === hora) continue;

    const inicio = minutosHoraTurno(actividad.horaInicio);
    const fin = minutosHoraTurno(actividad.horaFin);
    const actualizada = { ...actividad, horaInicio: hora };
    if (inicio !== null && fin !== null){
      const duracion = (fin - inicio + 1440) % 1440;
      const nuevoFin = (nuevoInicio + duracion) % 1440;
      actualizada.horaFin = [
        Math.floor(nuevoFin / 60),
        nuevoFin % 60
      ].map(valor => String(valor).padStart(2, '0')).join(':');
    } else if (actividad.horaFin){
      pendientes.push(`${nombre}: no se pudo calcular la duración anterior`);
      continue;
    }

    dia[indice] = actualizada;
    actualizadas++;
  }

  return { dia, actualizadas, pendientes };
}

async function guardarTurnosDia(){
  const fecha = state.fechaISO;
  if (!fecha){
    alert('Selecciona una fecha antes de guardar.');
    return;
  }
  if (!state.grupos.length){
    alert('No hay grupos para este día.');
    return;
  }

  leerConfigDesdeUI();
  reconstruirAsignacionDesdeSelects();
  const grupos = buildAsignacionPorGrupo();
  const { maxPax, horas, cantidadTurnos } = state.config;
  const payload = { fecha, config: { maxPax, horas, cantidadTurnos: { ...cantidadTurnos } }, grupos, updatedAt: new Date().toISOString() };
  const refTurnos = doc(db, 'turnosCasino', fecha);
  const servicios = [
    ['almuerzo', 'ALMUERZO HOTEL'],
    ['cena', 'CENA HOTEL']
  ];
  const asignaciones = Object.entries(grupos).flatMap(([id, grupo]) => {
    const comidas = servicios.flatMap(([tipo, nombre]) => {
      const turno = grupo[`${tipo}Turno`];
      return turnosHabilitados(cantidadTurnos[tipo]).includes(turno) ? [{ nombre, hora: horas[tipo][turno - 1] }] : [];
    });
    return comidas.length ? [{ ref: doc(db, 'grupos', id), grupo, comidas }] : [];
  });

  try {
    // Los turnos y las actualizaciones válidas se confirman en la misma operación.
    const resultado = await runTransaction(db, async transaccion => {
      const snapshots = await Promise.all(asignaciones.map(({ ref }) => transaccion.get(ref)));
      let totalActualizadas = 0;
      const pendientes = [];
      asignaciones.forEach(({ ref, grupo, comidas }, indice) => {
        const snapshot = snapshots[indice];
        const nombre = [grupo.numeroNegocio, grupo.nombreGrupo].filter(Boolean).join(' · ') || ref.id;
        if (!snapshot.exists()){
          pendientes.push(`${nombre}: grupo no encontrado`);
          return;
        }

        const actividades = snapshot.data().itinerario?.[fecha];
        const { dia, actualizadas, pendientes: avisos } = sincronizarComidasDelDia(actividades, comidas);
        if (actualizadas){
          transaccion.update(ref, { [`itinerario.${fecha}`]: dia });
          totalActualizadas += actualizadas;
        }
        pendientes.push(...avisos.map(aviso => `${nombre} · ${aviso}`));
      });
      transaccion.set(refTurnos, payload);
      return { totalActualizadas, pendientes };
    });

    const lineas = [
      `Turnos guardados para el ${formatearFechaHumana(fecha)}.`,
      `Actividades actualizadas: ${resultado.totalActualizadas}.`
    ];
    if (resultado.pendientes.length){
      lineas.push('', 'Revisar en el itinerario:', ...resultado.pendientes);
    }
    alert(lineas.join('\n'));
  } catch (error){
    console.error('[TurnosComidas] Error al guardar turnos e itinerarios', error);
    alert(error.code === 'permission-denied'
      ? 'No se guardaron los cambios. Tu cuenta necesita permiso para guardar los turnos y editar los itinerarios de los grupos asignados.'
      : 'No se guardaron los cambios. Intenta guardar los turnos nuevamente.');
  }
}


// =========================
// Render de tarjetas de turnos
// =========================
function renderTurnos(){
  const grid = document.getElementById('turnosGrid');
  if(!grid) return;
  grid.innerHTML = '';

  const horasA = state.config.horas.almuerzo;
  const horasC = state.config.horas.cena;
  const maxPax = state.config.maxPax;

  function getEstadoClass(total){
    if(total === 0) return '';
    if(total <= maxPax) return 'turno-status-ok';
    if(total <= maxPax * 1.1) return 'turno-status-warn';
    return 'turno-status-danger';
  }
  function getEstadoText(total){
    if(total === 0) return 'Sin grupos';
    if(total <= maxPax) return 'Dentro de capacidad';
    if(total <= maxPax * 1.1) return 'Al límite';
    return 'Sobrecupo';
  }

  const bloques = [
    { tipo:'almuerzo', label:'Almuerzo', horas:horasA },
    { tipo:'cena',     label:'Cena',     horas:horasC }
  ];

  for(const bloque of bloques){
    const tipo = bloque.tipo;
    for(const t of turnosHabilitados(state.config.cantidadTurnos[tipo])){
      const ids = state.asignacion[tipo][t] || [];
      const total = sumPax(ids);
      const hora = bloque.horas[t-1] || '—';
      const estClass = getEstadoClass(total);
      const estText = getEstadoText(total);

      const card = document.createElement('div');
      card.className = 'turno-card';

      const header = document.createElement('div');
      header.className = 'turno-header';
      header.innerHTML = `
        <span>${bloque.label.toUpperCase()} · TURNO ${t} · ${hora} H</span>
        <span class="turno-pill">
          <span class="turno-badge ${estClass}">${total} pax</span>
          <span class="${estClass}" style="font-size:.7rem;">${estText}</span>
        </span>
      `;

      const ul = document.createElement('ul');
      ul.className = 'turno-list';

      if(ids.length === 0){
        const li = document.createElement('li');
        li.innerHTML = `<span style="color:#9ca3af;">— Sin grupos asignados —</span><span></span>`;
        ul.appendChild(li);
      }else{
        for(const gid of ids){
          const g = getGrupoById(gid);
          if(!g) continue;
          const li = document.createElement('li');
          li.innerHTML = `
            <span>${g.nombreGrupo}</span>
            <span>${g.pax} pax</span>
          `;
          ul.appendChild(li);
        }
      }

      card.appendChild(header);
      card.appendChild(ul);
      grid.appendChild(card);
    }
  }

  const resumenCap = document.getElementById('resumenCapacidad');
  if(resumenCap){
    resumenCap.textContent = `Máx ${maxPax} pax por turno`;
  }
}

// =========================
// Texto para WhatsApp / correo
// =========================
function renderTextoWhats(){
  const horasA = state.config.horas.almuerzo;
  const horasC = state.config.horas.cena;
  const maxPax = state.config.maxPax;
  const fechaLabel = formatearFechaHumana(state.fechaISO);

  const lineas = [];
  lineas.push(`TURNO COMIDAS · FECHA ${fechaLabel}`);
  lineas.push(`Capacidad referencia: ${maxPax} pax por turno`);
  lineas.push('');

  function pushBloque(tipo,label,horas){
    lineas.push(`➡️ ${label.toUpperCase()}:`);
    for(const t of turnosHabilitados(state.config.cantidadTurnos[tipo])){
      const ids = state.asignacion[tipo][t] || [];
      const total = sumPax(ids);
      const hora = horas[t-1] || '—';
      lineas.push('');
      lineas.push(`${label.toUpperCase()} - TURNO ${hora} H (${total} pax)`);

      if(ids.length === 0){
        lineas.push(`- (sin grupos asignados)`);
      }else{
        for(const gid of ids){
          const g = getGrupoById(gid);
          if(!g) continue;
          lineas.push(`- ${g.nombreGrupo} – ${g.pax} pax`);
        }
      }
    }
    lineas.push('');
  }

  pushBloque('almuerzo','Almuerzo',horasA);
  pushBloque('cena','Cena',horasC);

  const textarea = document.getElementById('whatsText');
  if(textarea){
    textarea.value = lineas.join('\n');
  }
}

function formatearFechaHumana(fechaISO){
  if(!fechaISO) return 'SIN FECHA';
  const [y,m,d] = fechaISO.split('-').map(Number);
  const date = new Date(y,m-1,d);
  const dia = String(d).padStart(2,'0');
  const meses = ['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'];
  return `${dia}-${meses[date.getMonth()]}-${y}`;
}

// =========================
// Config desde UI + eventos
// =========================
function leerConfigDesdeUI(){
  const maxInput = document.getElementById('maxPaxTurno');
  const alm1 = document.getElementById('horaAlm1');
  const alm2 = document.getElementById('horaAlm2');
  const alm3 = document.getElementById('horaAlm3');
  const cen1 = document.getElementById('horaCen1');
  const cen2 = document.getElementById('horaCen2');
  const cen3 = document.getElementById('horaCen3');

  const maxPax = Number(maxInput?.value) || 96;
  state.config.maxPax = maxPax;

  state.config.horas.almuerzo = [
    alm1?.value || '12:30',
    alm2?.value || '13:30',
    alm3?.value || '14:30'
  ];
  state.config.horas.cena = [
    cen1?.value || '19:30',
    cen2?.value || '20:30',
    cen3?.value || '21:30'
  ];
}

function renderControlesCantidadTurnos(){
  for (const [tipo, sufijo] of Object.entries(CONTROLES_TURNOS)){
    const cantidad = state.config.cantidadTurnos[tipo];
    document.getElementById(`cantidadTurnos${sufijo}`).value = String(cantidad);
    for (const turno of [1, 2, 3]){
      const input = document.getElementById(`hora${sufijo}${turno}`);
      input.hidden = turno > cantidad;
      input.disabled = turno > cantidad;
    }
  }
}

function cambiarCantidadTurnos(tipo, cantidad){
  reconstruirAsignacionDesdeSelects();
  const turnoAnterior = state.config.cantidadTurnos[tipo];
  const desplazados = [];
  for (let turno = cantidad + 1; turno <= turnoAnterior; turno++){
    desplazados.push(...state.asignacion[tipo][turno]);
    state.asignacion[tipo][turno] = [];
  }
  state.config.cantidadTurnos[tipo] = cantidad;
  renderControlesCantidadTurnos();
  renderTablaGrupos();
  syncSelectsConAsignacion();
  renderTurnos();
  renderTextoWhats();

  if (desplazados.length){
    const nombres = desplazados.map(id => {
      const grupo = getGrupoById(id);
      return grupo ? [grupo.numeroNegocio, grupo.nombreGrupo].filter(Boolean).join(' · ') : id;
    });
    alert(`Grupos que quedaron sin turno de ${tipo}:\n${nombres.join('\n')}`);
  }
}

async function cargarDia(fechaISO){
  const solicitud = ++state.solicitudDia;
  state.cargandoDia = true;
  actualizarBotonGuardar();

  try {
    const [grupos, guardado] = await Promise.all([
      cargarGruposDelDia(fechaISO),
      getDoc(doc(db, 'turnosCasino', fechaISO))
    ]);
    if (solicitud !== state.solicitudDia) return;

    const data = guardado.exists() ? guardado.data() : null;
    const config = data?.config;
    state.fechaISO = fechaISO;
    state.grupos = grupos;
    state.config.maxPax = typeof config?.maxPax === 'number' ? config.maxPax : 96;

    for (const [tipo, sufijo] of Object.entries(CONTROLES_TURNOS)){
      state.config.cantidadTurnos[tipo] = data ? cantidadGuardada(config, tipo) : 2;
      state.config.horas[tipo] = HORAS_PREDETERMINADAS[tipo].map((hora, indice) =>
        config?.horas?.[tipo]?.[indice] || hora);
      state.config.horas[tipo].forEach((hora, indice) => {
        document.getElementById(`hora${sufijo}${indice + 1}`).value = hora;
      });
    }
    document.getElementById('maxPaxTurno').value = state.config.maxPax;

    if (data){
      aplicarAsignacionGuardada(data.grupos || {});
    } else {
      resetAsignacionVacia();
      sugerirTurnos('almuerzo');
      sugerirTurnos('cena');
    }

    renderControlesCantidadTurnos();
    renderTablaGrupos();
    syncSelectsConAsignacion();
    renderTurnos();
    renderTextoWhats();
  } catch (error){
    if (solicitud !== state.solicitudDia) return;
    console.error('[TurnosComidas] Error al cargar el día', error);
    document.getElementById('fechaTurno').value = state.fechaISO || '';
    alert('No se pudieron cargar los turnos de esa fecha. Vuelve a seleccionarla.');
  } finally {
    if (solicitud === state.solicitudDia){
      state.cargandoDia = false;
      actualizarBotonGuardar();
    }
  }
}


// Exporta la planificación persistida, usando los horarios de cada fecha.
function prepararTurnosExportacion(documentos){
  return documentos.map(documento => {
    const guardado = documento.data();
    const capacidad = guardado.config?.maxPax ?? '';
    const grupos = Object.entries(guardado.grupos || {})
      .filter(([, grupo]) => grupo)
      .sort(([, a], [, b]) => String(a.nombreGrupo || '').localeCompare(String(b.nombreGrupo || ''), 'es'));
    const servicios = [
      ['almuerzo', 'Almuerzo'],
      ['cena', 'Cena']
    ];
    const bloques = servicios.flatMap(([tipo, servicio]) => {
      const horas = guardado.config?.horas?.[tipo];
      const turnos = turnosHabilitados(cantidadGuardada(guardado.config, tipo));
      return [...turnos, 0].map(turno => {
        const asignados = grupos.filter(([, grupo]) => {
          const numero = Number(grupo[`${tipo}Turno`]);
          return turno ? numero === turno : !turnos.includes(numero);
        }).map(([idGrupo, grupo]) => ({
          negocio: String(grupo.numeroNegocio ?? ''),
          nombre: String(grupo.nombreGrupo || idGrupo),
          coordinador: String(grupo.coordinador || ''),
          pax: Number(grupo.pax) || 0
        }));
        return {
          servicio,
          turno: turno || 'Sin asignar',
          hora: turno ? horas?.[turno - 1] || '' : '',
          grupos: asignados,
          total: asignados.reduce((suma, grupo) => suma + grupo.pax, 0)
        };
      }).filter(bloque => bloque.turno !== 'Sin asignar' || bloque.grupos.length);
    });
    return { fecha: documento.id, capacidad, bloques };
  });
}

function descargarTurnosExcel(dias, nombre){
  const xlsx = window.XLSX;
  if (!xlsx) throw new Error('No se pudo cargar el generador de Excel.');

  const resumen = [['Fecha', 'Servicio', 'Turno', 'Hora', 'Grupos', 'Pax', 'Capacidad por turno']];
  const detalle = [['Fecha', 'Servicio', 'Turno', 'Hora', 'N.º negocio', 'Grupo', 'Coordinador', 'Pax']];

  for (const { fecha, capacidad, bloques } of dias){
    for (const { servicio, turno, hora, grupos, total } of bloques){
      resumen.push([fecha, servicio, turno, hora, grupos.length, total, turno === 'Sin asignar' ? '' : capacidad]);
      for (const grupo of grupos){
        detalle.push([fecha, servicio, turno, hora, grupo.negocio, grupo.nombre, grupo.coordinador, grupo.pax]);
      }
    }
  }

  const libro = xlsx.utils.book_new();
  for (const [titulo, filas, anchos] of [
    ['Resumen por turno', resumen, [13, 14, 14, 10, 10, 10, 22]],
    ['Detalle por grupo', detalle, [13, 14, 14, 10, 15, 42, 30, 10]]
  ]){
    const hoja = xlsx.utils.aoa_to_sheet(filas);
    hoja['!cols'] = anchos.map(wch => ({ wch }));
    hoja['!autofilter'] = { ref: hoja['!ref'] };
    xlsx.utils.book_append_sheet(libro, hoja, titulo);
  }
  xlsx.writeFile(libro, `${nombre}.xlsx`);
}

function descargarTurnosPdf(dias, desde, hasta, nombre){
  const JsPdf = window.jspdf?.jsPDF;
  if (!JsPdf) throw new Error('No se pudo cargar el generador de PDF.');

  const pdf = new JsPdf({ orientation: 'landscape', format: 'a4' });
  const autoTable = window.jspdfAutoTable?.autoTable;
  if (!pdf.autoTable && !autoTable) throw new Error('No se pudo cargar el componente de tablas del PDF.');
  const tabla = options => autoTable ? autoTable(pdf, options) : pdf.autoTable(options);

  dias.forEach(({ fecha, capacidad, bloques }, indice) => {
    if (indice) pdf.addPage();
    const filas = [];

    for (const { servicio, turno, hora, grupos, total } of bloques){
      const titulo = turno === 'Sin asignar' ? `${servicio} · Sin asignar` : `${servicio} · Turno ${turno}${hora ? ` · ${hora}` : ''}`;
      filas.push([
        { content: titulo, colSpan: 3, styles: { fillColor: [229, 234, 246], fontStyle: 'bold' } },
        { content: String(total), styles: { fillColor: [229, 234, 246], fontStyle: 'bold' } }
      ]);
      if (!grupos.length) filas.push([{ content: 'Sin grupos asignados', colSpan: 4 }]);
      for (const grupo of grupos){
        filas.push([grupo.negocio, grupo.nombre, grupo.coordinador, grupo.pax]);
      }
    }

    tabla({
      margin: { top: 37, right: 14, bottom: 15, left: 14 },
      head: [['N.º negocio', 'Grupo', 'Coordinador', 'Pax']],
      body: filas,
      headStyles: { fillColor: [37, 38, 74] },
      rowPageBreak: 'avoid',
      styles: { fontSize: 9, cellPadding: 2 },
      columnStyles: { 0: { cellWidth: 26 }, 3: { cellWidth: 18, halign: 'right' } },
      willDrawPage: () => {
        pdf.setFontSize(16);
        pdf.text('Rai Trai | Turnos de comida · Bariloche', 14, 15);
        pdf.setFontSize(10);
        pdf.text(`Período: ${formatearFechaHumana(desde)} al ${formatearFechaHumana(hasta)}`, 14, 22);
        pdf.text(`Servicio: ${formatearFechaHumana(fecha)}${capacidad !== '' ? ` · Capacidad: ${capacidad} pax por turno` : ''}`, 14, 29);
      }
    });
  });

  const totalPaginas = pdf.getNumberOfPages();
  for (let pagina = 1; pagina <= totalPaginas; pagina++){
    pdf.setPage(pagina);
    pdf.setFontSize(9);
    pdf.text(`${pagina} / ${totalPaginas}`, 283, 201, { align: 'right' });
  }
  pdf.save(`${nombre}.pdf`);
}

function iniciarExportacionTurnos(hoyISO){
  const desdeInput = document.getElementById('exportTurnosDesde');
  const hastaInput = document.getElementById('exportTurnosHasta');
  const mensaje = document.getElementById('exportTurnosEstado');
  const botones = document.querySelectorAll('[data-export-turnos]');
  if (!desdeInput || !hastaInput || !mensaje) return;

  desdeInput.value = hoyISO;
  hastaInput.value = hoyISO;

  async function exportar(formato){
    const desde = desdeInput.value;
    const hasta = hastaInput.value;
    const fechaISO = /^\d{4}-\d{2}-\d{2}$/;
    if (!fechaISO.test(desde) || !fechaISO.test(hasta) || desde > hasta){
      mensaje.textContent = 'Selecciona un rango válido. La fecha Desde debe ser igual o anterior a Hasta.';
      return;
    }

    botones.forEach(boton => { boton.disabled = true; });
    mensaje.textContent = 'Consultando turnos guardados…';
    try {
      const consulta = query(collection(db, 'turnosCasino'),
        where(documentId(), '>=', desde),
        where(documentId(), '<=', hasta),
        orderBy(documentId()));
      const resultado = await getDocsFromServer(consulta);
      if (resultado.empty){
        mensaje.textContent = 'No hay turnos guardados en el rango seleccionado.';
        return;
      }

      const dias = prepararTurnosExportacion(resultado.docs);
      const nombre = `turnos-comida-bariloche_${desde}_${hasta}`;
      if (formato === 'pdf') descargarTurnosPdf(dias, desde, hasta, nombre);
      else descargarTurnosExcel(dias, nombre);
      mensaje.textContent = `Descarga iniciada. Fechas exportadas: ${dias.length}.`;
    } catch (error){
      console.error('[TurnosComidas] Error al exportar', error);
      mensaje.textContent = error.code === 'permission-denied'
        ? 'Tu cuenta no tiene permiso para consultar el rango de turnos guardados.'
        : error.code
          ? 'No se pudieron consultar los turnos guardados. Intenta nuevamente.'
          : `No se pudo generar el archivo. ${error.message}`;
    } finally {
      botones.forEach(boton => { boton.disabled = false; });
    }
  }

  botones.forEach(boton => {
    boton.addEventListener('click', () => exportar(boton.dataset.exportTurnos));
  });
}

// Inicialización principal
function initTurnosComidas(){
  const hoyISO = normDateISO();
  iniciarExportacionTurnos(hoyISO);

  const inputFecha = document.getElementById('fechaTurno');
  if(inputFecha){
    inputFecha.value = hoyISO;
    inputFecha.addEventListener('change', ()=>{
      const f = inputFecha.value || hoyISO;
      cargarDia(f);
    });
  }

  for (const [tipo, sufijo] of Object.entries(CONTROLES_TURNOS)){
    const selector = document.getElementById(`cantidadTurnos${sufijo}`);
    selector.addEventListener('change', () => cambiarCantidadTurnos(tipo, Number(selector.value)));
  }

  const maxPaxInput = document.getElementById('maxPaxTurno');
  if(maxPaxInput){
    maxPaxInput.addEventListener('change', ()=>{
      leerConfigDesdeUI();
      sugerirTurnos('almuerzo');
      sugerirTurnos('cena');
      syncSelectsConAsignacion();
      renderTurnos();
      renderTextoWhats();
    });
  }

  ['horaAlm1','horaAlm2','horaAlm3','horaCen1','horaCen2','horaCen3'].forEach(id=>{
    const el = document.getElementById(id);
    if(!el) return;
    el.addEventListener('change', ()=>{
      leerConfigDesdeUI();
      renderTurnos();
      renderTextoWhats();
    });
  });

  const btnRecalcular = document.getElementById('btnRecalcular');
  if(btnRecalcular){
    btnRecalcular.addEventListener('click', ()=>{
      // 1) Leer config actual (máx pax + horarios)
      leerConfigDesdeUI();

      // 2) Ignorar cualquier selección manual anterior
      resetAsignacionVacia();

      // 3) Volver a sugerir desde cero usando TODOS los grupos del día
      sugerirTurnos('almuerzo');
      sugerirTurnos('cena');

      // 4) Reflejar esa nueva asignación en los <select>
      syncSelectsConAsignacion();

      // 5) Redibujar tarjetas + texto WhatsApp
      renderTurnos();
      renderTextoWhats();

      // 6) Pequeño log para confirmar que se ejecutó
      console.log('[TurnosComidas] Recalcular ejecutado con maxPax =', state.config.maxPax);
    });
  }


  const btnGuardar = document.getElementById('btnGuardar');
  if(btnGuardar){
    btnGuardar.addEventListener('click', async ()=>{
      if (state.cargandoDia || state.guardandoDia) return;
      state.guardandoDia = true;
      actualizarBotonGuardar();
      try {
        await guardarTurnosDia();
      } finally {
        state.guardandoDia = false;
        actualizarBotonGuardar();
      }
    });
  }

  const btnCopiar = document.getElementById('btnCopiarWhats');
  if(btnCopiar){
    btnCopiar.addEventListener('click', ()=>{
      const txt = document.getElementById('whatsText')?.value || '';
      if(!txt) return;
      navigator.clipboard.writeText(txt)
        .then(()=> alert('Texto copiado al portapapeles.'))
        .catch(()=> alert('No se pudo copiar automáticamente, copia manualmente.'));
    });
  }

  leerConfigDesdeUI();
  cargarDia(hoyISO);
}

// Como este módulo se carga al final del body, inicializamos directo
initTurnosComidas();
