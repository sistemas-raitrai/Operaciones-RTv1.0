import { apiPortal, descripcionCambio } from './itinerario-tiempo-real.js?v=2026121501';
// itinerario.js — Editor de Itinerarios (RT v1.0)

// —————————————————————————————————
// 0) Importes de Firebase
// —————————————————————————————————
import { app, db } from './firebase-init.js';
import { getAuth, onAuthStateChanged }
  from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-auth.js';
import {
  collection, query, where, getDocs,
  doc, getDoc, updateDoc, addDoc, runTransaction
} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-firestore.js';

const auth = getAuth(app);

// —————————————————————————————————
// 0.1) Utilidades de normalización (evita fallos por mayúsculas/tildes)
// —————————————————————————————————
const K = s => (s ?? '')
  .toString()
  .normalize('NFD').replace(/\p{Diacritic}/gu,'')
  .replace(/\s+/g,' ')
  .trim()
  .toUpperCase();

function getAnoTarifaGrupo(g) {
  return String(
    g?.anoViaje ||
    g?.anio ||
    g?.year ||
    new Date().getFullYear()
  );
}

// —————————————————————————————————
// Año operativo vigente
//
// Regla:
// 01 marzo YYYY → 28/29 febrero YYYY+1 = anoViaje YYYY
//
// Ejemplos:
// agosto 2026   -> 2026
// enero 2027    -> 2026
// febrero 2027  -> 2026
// marzo 2027    -> 2027
// —————————————————————————————————
function getAnoViajeOperativoActual() {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(new Date());

  const ano = Number(
    partes.find(p => p.type === 'year')?.value
  );

  const mes = Number(
    partes.find(p => p.type === 'month')?.value
  );

  return mes >= 3 ? ano : ano - 1;
}


// —————————————————————————————————
// Trae solamente grupos del año operativo.
//
// Se consulta tanto número como string porque pueden existir
// documentos antiguos con anoViaje: 2026 y otros con "2026".
// —————————————————————————————————
async function getGruposAnoOperativo() {
  const anoOperativo = getAnoViajeOperativoActual();
  const ref = collection(db, 'grupos');

  const [snapNumero, snapTexto] = await Promise.all([
    getDocs(
      query(
        ref,
        where('anoViaje', '==', anoOperativo)
      )
    ),
    getDocs(
      query(
        ref,
        where('anoViaje', '==', String(anoOperativo))
      )
    )
  ]);

  const gruposMap = new Map();

  [...snapNumero.docs, ...snapTexto.docs].forEach(d => {
    gruposMap.set(d.id, {
      ...d.data(),
      id: d.id
    });
  });

  return [...gruposMap.values()].sort((a, b) =>
    String(a.numeroNegocio || '').localeCompare(
      String(b.numeroNegocio || ''),
      'es',
      { numeric: true }
    )
  );
}

// —————————————————————————————————
// 1) Referencias DOM + estado
// —————————————————————————————————
const selectNum      = document.getElementById("grupo-select-num");
const selectName     = document.getElementById("grupo-select-name");
const titleGrupo     = document.getElementById("grupo-title");
const contItinerario = document.getElementById("itinerario-container");

const qaDia          = document.getElementById("qa-dia");
const qaHoraInicio   = document.getElementById("qa-horaInicio");
const qaAct          = document.getElementById("qa-actividad");
const qaAddBtn       = document.getElementById("qa-add");

const btnGuardarTpl  = document.getElementById("btnGuardarTpl");
const btnCargarTpl   = document.getElementById("btnCargarTpl");
const selPlantillas  = document.getElementById("sel-plantillas");

// —— Historial (modal + filtros)
const btnHistorial        = document.getElementById("btnHistorial");
const modalHistorial      = document.getElementById("modal-historial");
const btnCloseHistorial   = document.getElementById("historial-close");
const listHistorial       = document.getElementById("historial-list");
const filtroHistorial     = document.getElementById("historial-filter");

// —————————————————————————————————
// Estado del historial
// —————————————————————————————————
let historialCache = [];
let historialGeneralCache = [];

let historialModo = 'grupo'; // 'grupo' | 'general'

let historialUIReady = false;

let btnHistGrupoUI = null;
let btnHistGeneralUI = null;
let encabezadoHistorialUI = null;

// —— Estado revisión (banda)
const estadoBadge    = document.getElementById("estado-badge");

// —— Botón Alertas y badge
// —— Alertas
const btnAlertas =
  document.getElementById("btnAlertas");

const alertasBadge =
  document.getElementById("alertasBadge");

// —— Pendientes
const btnPendientes =
  document.getElementById("btnPendientes");

const modalPendientes =
  document.getElementById("modal-pendientes");

const btnClosePendientes =
  document.getElementById("pendientes-close");

const btnPendientesGrupo =
  document.getElementById("btnPendientesGrupo");

const btnPendientesGeneral =
  document.getElementById("btnPendientesGeneral");

const pendientesEncabezado =
  document.getElementById("pendientes-encabezado");

const pendientesList =
  document.getElementById("pendientes-list");

// —— Revisión del grupo
const revisionGrupoContainer =
  document.getElementById(
    "revision-grupo-container"
  );

// —— Modal actividad
const modalBg        = document.getElementById("modal-backdrop");
const modal          = document.getElementById("modal");
const formModal      = document.getElementById("modal-form");
const fldFecha       = document.getElementById("m-fecha");
const fldHi          = document.getElementById("m-horaInicio");
const fldHf          = document.getElementById("m-horaFin");
const fldAct         = document.getElementById("m-actividad");
const fldAdultos     = document.getElementById("m-adultos");
const fldEstudiantes = document.getElementById("m-estudiantes");
const fldPax         = document.getElementById("m-pax");
const fldNotas       = document.getElementById("m-notas");
const btnCancel      = document.getElementById("modal-cancel");

// [NUEVO] opciones de notas cuando el servicio usa voucher "TICKET"
const TICKET_NOTAS_OPCIONES = [
  "PEDIR TICKETS A CDRA. GENERAL",
  "COORDINADOR(A) LLEVA LOS TICKETS",
  "PEDIR TICKETS EN VENTANILLA",
  "OTRO"
];

let notasTicketSelect = null;  // se crea bajo demanda en el modal

// —— Modal Alertas
const modalAlertas       = document.getElementById("modal-alertas");
const btnCloseAlertas    = document.getElementById("alertas-close");
const listAlertasActual  = document.getElementById("alertas-actual");
const listAlertasOtros   = document.getElementById("alertas-otros");
const listAlertasLeidas   = document.getElementById("alertas-actual-leidas");
const listAlertasPend     = document.getElementById("alertas-pendientes");

const btnAlertasGrupo =
  document.getElementById(
    "btnAlertasGrupo"
  );

const btnAlertasGeneral =
  document.getElementById(
    "btnAlertasGeneral"
  );

const alertasEncabezado =
  document.getElementById(
    "alertas-encabezado"
  );

let alertasModo =
  'grupo';

/* [ADD] Refs Modal Estadísticas */
const modalStats   = document.getElementById("modal-estadisticas");
const bgStats      = document.getElementById("modal-backdrop-stats");
const btnStats     = document.getElementById("btnEstadisticas");
const btnStatsClose= document.getElementById("stats-close");
const selAno       = document.getElementById("fAno");
const selDestino   = document.getElementById("fDestino");
const selPrograma  = document.getElementById("fPrograma");
const inpDiaDesde  = document.getElementById("fDiaDesde");
const inpDiaHasta  = document.getElementById("fDiaHasta");
const selBaseGrupo = document.getElementById("fBaseGrupo");
const chkPares     = document.getElementById("fPares");
const rngWOrden    = document.getElementById("wOrden");
const rngWSet      = document.getElementById("wSet");
const rngWMeta     = document.getElementById("wMeta");
const btnRunStats  = document.getElementById("btnRunStats");
const btnExportCSV = document.getElementById("btnExportCSV");
const kpisDiv      = document.getElementById("stats-kpis");
const resultsDiv   = document.getElementById("stats-results");
const detailDiv    = document.getElementById("stats-detail");
const inpUmbral   = document.getElementById("fUmbral"); // ← NUEVO (0..1, ej: 0.70)

/* [ADD] Cache para estadísticas */
let STATS_GROUPS_CACHE = null;  // [{id, ...data}]
let STATS_SIGS_CACHE   = new Map(); // grupoId -> firma calculada
let STATS_LAST_ROWS    = [];    // última tabla para export CSV
let STATS_LAST_CONSENSUS = null; // ← NUEVO: última plantilla-consenso para exportar


let editData    = null;    // { fecha, idx, ...act }
let choicesDias = null;    // Choices.js instance
let choicesGrupoNum = null;
let choicesGrupoNom = null;
let editMode = false;
let revisionMode = false;

// Cambios temporales mientras el usuario revisa.
// No se escriben en Firestore hasta guardar al final.
let revisionDraft = {
  grupo: null,
  dias: new Map(),
  actividades: new Map()
};

let swapOrigin = null;
const hotelCache = new Map(); // hotelId -> { nombre, destino }

// —————————————————————————————————
// Helper: suma pax en el modal
// —————————————————————————————————
function actualizarPax() {
  const a = parseInt(fldAdultos.value, 10) || 0;
  const e = parseInt(fldEstudiantes.value, 10) || 0;
  fldPax.value = a + e;
}
fldAdultos.addEventListener('input', actualizarPax);
fldEstudiantes.addEventListener('input', actualizarPax);

// Evita submits/bubbling accidentales
function stopAll(e) {
  if (e) { e.preventDefault?.(); e.stopPropagation?.(); }
}

// ======================================================
// REVISIÓN A NIVEL DE DÍA
//
// grupos.revisionDias[fecha] = {
//   estado,
//   observacion,
//   usuario,
//   timestamp
// }
// ======================================================

function getRevisionDia(
  g,
  fecha
) {
  const rev =
    g?.revisionDias?.[fecha];

  if (!rev) {
    return {
      estado:
        'pendiente',

      observacion:
        '',

      usuario:
        '',

      timestamp:
        null
    };
  }

  return {
    estado:
      rev.estado ||
      'pendiente',

    observacion:
      rev.observacion ||
      rev.motivo ||
      '',

    usuario:
      rev.usuario ||
      '',

    timestamp:
      rev.timestamp ||
      null
  };
}


async function guardarRevisionDia(
  grupoId,
  fecha,
  nuevoEstado,
  observacion = ''
) {
  nuevoEstado =
    (
      nuevoEstado ||
      'pendiente'
    )
      .toString()
      .toLowerCase();

  observacion =
    (
      observacion ||
      ''
    ).trim();

  if (
    nuevoEstado ===
      'rechazado' &&
    !observacion
  ) {
    alert(
      "Debes escribir la justificación del rechazo del día."
    );

    return false;
  }

  const ref =
    doc(
      db,
      'grupos',
      grupoId
    );

  const snap =
    await getDoc(ref);

  const g =
    snap.data() || {};

  const anterior =
    getRevisionDia(
      g,
      fecha
    );

  const revisionDias = {
    ...(g.revisionDias || {})
  };

  revisionDias[fecha] = {
    estado:
      nuevoEstado,

    observacion,

    usuario:
      auth.currentUser?.email ||
      '',

    timestamp:
      new Date()
  };

  await updateDoc(
    ref,
    {
      revisionDias,
      revisionIniciada: true
    }
  );

  await logHist(
    grupoId,
    'CAMBIAR REVISION DIA',
    {
      _group:
        g,

      categoria:
        'REVISION',

      fecha,

      fechaActividad:
        fecha,

      tipoRevision:
        'dia',

      anterior:
        anterior.estado,

      nuevo:
        nuevoEstado,

      estadoAnterior:
        anterior.estado,

      estadoNuevo:
        nuevoEstado,

      motivo:
        observacion,

      detalle:
        `Revisión del día ${fecha}`
    }
  );

  // ==================================================
  // ALERTA DEL DÍA
  // ==================================================

  if (
    nuevoEstado ===
    'rechazado'
  ) {
    // Si existía un rechazo anterior de ESTE día,
    // cerramos solamente esa versión anterior.
    await resolverAlertasRevision(
      grupoId,
      {
        tipo:
          'dia',

        fecha
      },
      'Nueva revisión del día'
    );

    // Creamos el nuevo rechazo.
    await crearAlertaRevision(
      grupoId,
      {
        tipo:
          'dia',

        fecha,

        actividad:
          `DÍA ${fecha}`,

        motivo:
          observacion
      }
    );

  } else if (nuevoEstado === 'ok') {
    await resolverAlertasRevision(
      grupoId,
      {
        tipo: 'dia',
        fecha
      },
      'Día revisado y aprobado'
    );
  }

  // Cambiar la revisión de un día invalida
  // cualquier cierre general previo.
  //
  // Esto NO resuelve la alerta general.
  await marcarGrupoPendientePorCambio(
    grupoId,
    `Se modificó la revisión del día ${fecha}.`
  );

  await refreshAlertasCounts(
    grupoId
  );

  return true;
}

// ======================================================
// ALERTAS DE REVISIÓN
// ======================================================

async function crearAlertaRevision(
  grupoId,
  datos
) {
  await addDoc(
    collection(
      db,
      'grupos',
      grupoId,
      'alertas'
    ),
    {
      tipo:
        datos.tipo ||
        'actividad',

      fecha:
        datos.fecha ||
        '',

      idx:
        Number.isInteger(
          datos.idx
        )
          ? datos.idx
          : null,

      actividad:
        datos.actividad ||
        '',

      horaInicio:
        datos.horaInicio ||
        '',

      horaFin:
        datos.horaFin ||
        '',

      motivo:
        (
          datos.motivo ||
          ''
        ).trim(),

      creadoPor:
        auth.currentUser?.email ||
        '',

      creadoEn:
        new Date(),

      // NUEVO MODELO
      resuelta:
        false,

      resueltaPor:
        '',

      resueltaEn:
        null,

      resueltaMotivo:
        '',

      // Compatibilidad con registros anteriores
      visto:
        false
    }
  );
}


async function resolverAlertasRevision(
  grupoId,
  filtro,
  motivoResolucion = ''
) {
  try {
    const qs = await getDocs(
      collection(
        db,
        'grupos',
        grupoId,
        'alertas'
      )
    );

    const docs = qs.docs.filter(d => {
      const alerta = d.data() || {};

      if (alerta.resuelta === true) {
        return false;
      }

      const tipoAlerta =
        alerta.tipo ||
        'actividad';

      if (
        filtro.tipo &&
        tipoAlerta !== filtro.tipo
      ) {
        return false;
      }

      if (
        filtro.fecha &&
        alerta.fecha !== filtro.fecha
      ) {
        return false;
      }

      if (filtro.tipo === 'actividad') {
        if (Number.isInteger(filtro.idx)) {
          if (Number.isInteger(alerta.idx)) {
            if (alerta.idx !== filtro.idx) {
              return false;
            }

          } else if (
            filtro.actividad &&
            (alerta.actividad || '') !==
              filtro.actividad
          ) {
            return false;
          }

        } else if (
          filtro.actividad &&
          (alerta.actividad || '') !==
            filtro.actividad
        ) {
          return false;
        }
      }

      return true;
    });

    if (!docs.length) {
      return 0;
    }

    const ahora = new Date();
    const usuario =
      auth.currentUser?.email || '';

    await Promise.all(
      docs.map(d =>
        updateDoc(
          doc(
            db,
            'grupos',
            grupoId,
            'alertas',
            d.id
          ),
          {
            resuelta: true,
            resueltaPor: usuario,
            resueltaEn: ahora,

            resueltaMotivo:
              motivoResolucion ||
              'Revisión resuelta',

            // Compatibilidad con registros anteriores.
            visto: true,
            leidoPor: usuario,
            leidoEn: ahora
          }
        )
      )
    );

    // Las alertas ya quedaron resueltas.
    // Quitamos sus fichas del listado Pendientes.
    try {
      const grupoRef = doc(
        db,
        'grupos',
        grupoId
      );

      const grupoSnap =
        await getDoc(grupoRef);

      const pendientes =
        grupoSnap.data()
          ?.pendientesRechazosHistoricos ||
        [];

      const idsResueltos = new Set(
        docs.map(d => d.id)
      );

      if (
        pendientes.some(
          item =>
            idsResueltos.has(
              item.alertaId
            )
        )
      ) {
        await updateDoc(
          grupoRef,
          {
            pendientesRechazosHistoricos:
              pendientes.filter(
                item =>
                  !idsResueltos.has(
                    item.alertaId
                  )
              )
          }
        );
      }

    } catch (error) {
      // La resolución de la alerta ya se guardó.
      // Un fallo al limpiar la ficha se informa
      // sin fingir que la revisión fracasó.
      console.warn(
        'La alerta se resolvió, pero no se pudo retirar su ficha de Pendientes:',
        error
      );
    }

    return docs.length;

  } catch (error) {
    console.warn(
      'No se pudieron resolver alertas:',
      error
    );

    return 0;
  }
}

// ======================================================
// REGISTRAR CORRECCIONES SOBRE UNA ALERTA ACTIVA
//
// La alerta NO se resuelve.
//
// Solamente vamos agregando:
//
// correcciones: [
//   {
//     numero: 1,
//     usuario,
//     timestamp,
//     cambios: [
//       {
//         campo,
//         anterior,
//         nuevo
//       }
//     ]
//   }
// ]
//
// Esto permite mostrar:
//
// RECHAZO
// ↓
// CORRECCIÓN 1
// ↓
// CORRECCIÓN 2
// ↓
// PENDIENTE DE OK
//
// sin perder el motivo original.
// ======================================================

async function registrarCorreccionAlertaRevision(
  grupoId,
  filtro,
  cambios = [],
  rtStrict = false
) {
  try {
    if (
      !grupoId ||
      !Array.isArray(cambios) ||
      !cambios.length
    ) {
      return 0;
    }

    const snap =
      await getDocs(
        collection(
          db,
          'grupos',
          grupoId,
          'alertas'
        )
      );

    const candidatas =
      snap.docs.filter(d => {
        const a =
          d.data() || {};

        // Ya resuelta: no corresponde.
        if (
          a.resuelta ===
          true
        ) {
          return false;
        }

        const tipo =
          a.tipo ||
          'actividad';

        if (
          filtro.tipo &&
          tipo !==
            filtro.tipo
        ) {
          return false;
        }

        if (
          filtro.fecha &&
          a.fecha !==
            filtro.fecha
        ) {
          return false;
        }

        // ------------------------------------------
        // ACTIVIDAD
        // ------------------------------------------
        if (
          filtro.tipo ===
          'actividad'
        ) {
          // Nuevas alertas:
          // preferimos idx.
          if (
            Number.isInteger(
              filtro.idx
            ) &&
            Number.isInteger(
              a.idx
            )
          ) {
            return (
              a.idx ===
              filtro.idx
            );
          }

          // Alertas antiguas:
          // respaldo por nombre.
          if (
            filtro.actividad
          ) {
            return (
              (
                a.actividad ||
                ''
              ) ===
              filtro.actividad
            );
          }
        }

        return true;
      });

    if (
      !candidatas.length
    ) {
      return 0;
    }

    // Si hubiera más de una alerta antigua coincidente,
    // tomamos la más reciente.
    const getTime =
      value => {
        try {
          if (
            value?.toDate
          ) {
            return value
              .toDate()
              .getTime();
          }

          const d =
            new Date(value || 0);

          return Number.isNaN(
            d.getTime()
          )
            ? 0
            : d.getTime();

        } catch (_) {
          return 0;
        }
      };

    candidatas.sort(
      (a, b) =>
        getTime(
          b.data()?.creadoEn
        ) -
        getTime(
          a.data()?.creadoEn
        )
    );

    const docAlerta =
      candidatas[0];

    const alerta =
      docAlerta.data() ||
      {};

    const correccionesActuales =
      Array.isArray(
        alerta.correcciones
      )
        ? alerta.correcciones.slice()
        : [];

    const correccion = {
      numero:
        correccionesActuales.length +
        1,

      usuario:
        auth.currentUser?.email ||
        '',

      timestamp:
        new Date(),

      cambios:
        cambios.map(c => ({
          campo:
            c.campo ||
            '',

          anterior:
            c.anterior ??
            '—',

          nuevo:
            c.nuevo ??
            '—'
        }))
    };

    correccionesActuales.push(
      correccion
    );

    await updateDoc(
      doc(
        db,
        'grupos',
        grupoId,
        'alertas',
        docAlerta.id
      ),
      {
        correcciones:
          correccionesActuales,

        // Estado visual de la alerta.
        estadoCorreccion:
          'corregido_pendiente_ok',

        corregidaPor:
          auth.currentUser?.email ||
          '',

        corregidaEn:
          new Date()
      }
    );

    return 1;

  } catch (e) {
    if (rtStrict) throw e;
    console.warn(
      'No se pudo registrar la corrección de la alerta:',
      e
    );

    return 0;
  }
}

function fechaMillisRevision(valor) {
  if (typeof valor?.toMillis === 'function') {
    return valor.toMillis();
  }

  const fecha = new Date(valor || 0);
  return Number.isNaN(fecha.getTime())
    ? 0
    : fecha.getTime();
}

function buscarActividadDeAlertaRevision(grupo, alerta) {
  const actividades =
    grupo.itinerario?.[alerta.fecha] || [];

  if (
    Number.isInteger(alerta.idx) &&
    actividades[alerta.idx]
  ) {
    return alerta.idx;
  }

  const coincidencias = actividades
    .map((actividad, idx) => ({
      actividad,
      idx
    }))
    .filter(item =>
      K(item.actividad?.actividad) ===
      K(alerta.actividad)
    );

  return coincidencias.length === 1
    ? coincidencias[0].idx
    : -1;
}

/**
 * Quien corrige responde a UN rechazo concreto.
 * No marca la alerta como resuelta: queda esperando el OK.
 */
async function responderAlertaRevision(
  grupoId,
  alertaId,
  respuesta
) {
  const texto = String(respuesta || '').trim();

  if (!grupoId || !alertaId || !texto) {
    throw new Error(
      'Selecciona un rechazo y escribe cómo fue atendido.'
    );
  }

  const grupoRef = doc(
    db,
    'grupos',
    String(grupoId)
  );

  const alertaRef = doc(
    db,
    'grupos',
    String(grupoId),
    'alertas',
    String(alertaId)
  );

  const usuario = auth.currentUser?.email || '';
  const ahora = new Date();

  const resultado = await runTransaction(
    db,
    async transaction => {
      const [grupoSnap, alertaSnap] =
        await Promise.all([
          transaction.get(grupoRef),
          transaction.get(alertaRef)
        ]);

      if (!grupoSnap.exists()) {
        throw new Error('El grupo ya no existe.');
      }

      if (!alertaSnap.exists()) {
        throw new Error('El rechazo ya no existe.');
      }

      const grupo = grupoSnap.data() || {};
      const alerta = alertaSnap.data() || {};

      if (
        alerta.resuelta === true ||
        !alertaRevisionEstaActiva(alerta, grupo)
      ) {
        throw new Error(
          'Este rechazo ya fue resuelto. Recarga las alertas.'
        );
      }

      if (
        alerta.estadoCorreccion ===
        'enviado_revision'
      ) {
        throw new Error(
          'Esta respuesta ya fue enviada a revisión.'
        );
      }

      const tipo = alerta.tipo || 'actividad';
      const cambiosGrupo = {};

      if (tipo === 'actividad') {
        const idx = buscarActividadDeAlertaRevision(
          grupo,
          alerta
        );

        if (idx < 0) {
          throw new Error(
            'No pude identificar una única actividad para este rechazo. Revísala antes de responder.'
          );
        }

        const actividades = (
          grupo.itinerario?.[alerta.fecha] || []
        ).map(actividad => ({ ...actividad }));

        if (
          actividades[idx].revision === 'ok'
        ) {
          throw new Error(
            'La actividad ya figura aprobada. Recarga la revisión.'
          );
        }

        actividades[idx] = {
          ...actividades[idx],
          revision: 'pendiente',
          revisionObservacion: texto,
          revisionUsuario: usuario,
          revisionTimestamp: ahora
        };

        cambiosGrupo[
          `itinerario.${alerta.fecha}`
        ] = actividades;

      } else if (tipo === 'dia') {
        if (!grupo.itinerario?.[alerta.fecha]) {
          throw new Error(
            'El día rechazado ya no existe en el itinerario.'
          );
        }

        cambiosGrupo.revisionDias = {
          ...(grupo.revisionDias || {}),
          [alerta.fecha]: {
            estado: 'pendiente',
            observacion: texto,
            usuario,
            timestamp: ahora
          }
        };

      } else if (tipo === 'grupo') {
        cambiosGrupo.revisionGrupo = {
          estado: 'pendiente',
          observacion: texto,
          usuario,
          timestamp: ahora
        };

        cambiosGrupo.estadoRevisionItinerario =
          'PENDIENTE';

      } else {
        throw new Error(
          `Tipo de rechazo desconocido: ${tipo}`
        );
      }

      const respuestas = Array.isArray(
        alerta.respuestasRevision
      )
        ? alerta.respuestasRevision.slice()
        : [];

      respuestas.push({
        numero: respuestas.length + 1,
        texto,
        usuario,
        timestamp: ahora
      });

      const anteriores =
        Array.isArray(
          grupo.pendientesRechazosHistoricos
        )
          ? grupo.pendientesRechazosHistoricos
          : [];
      
      const vinculo = {
        alertaId:
          String(alertaId),
      
        tipo,
      
        fecha:
          alerta.fecha || '',
      
        idx:
          Number.isInteger(alerta.idx)
            ? alerta.idx
            : null,
      
        actividad:
          alerta.actividad || '',
      
        motivo:
          alerta.motivo || '',
      
        respuesta:
          texto,
      
        advertencia:
          'Comprobar que la respuesta atienda la observación original.',
      
        cambios:
          anteriores.find(
            item =>
              item.alertaId ===
              String(alertaId)
          )?.cambios || []
      };
      
      cambiosGrupo
        .pendientesRechazosHistoricos = [
          ...anteriores.filter(
            item =>
              item.alertaId !==
              String(alertaId)
          ),
      
          vinculo
        ];
      
      transaction.update(
        grupoRef,
        cambiosGrupo
      );

      transaction.update(alertaRef, {
        respuestasRevision: respuestas,
        respuestaRevision: texto,
        respondidaPor: usuario,
        respondidaEn: ahora,
        estadoCorreccion: 'enviado_revision'
        // resuelta permanece false: falta el OK.
      });

      return {
        grupo,
        alerta,
        tipo
      };
    }
  );

  await logHist(
    String(grupoId),
    'RESPONDER RECHAZO',
    {
      _group: resultado.grupo,
      categoria: 'REVISION',
      tipoRevision: resultado.tipo,
      fecha: resultado.alerta.fecha || '',
      fechaActividad:
        resultado.alerta.fecha || '',
      idx: Number.isInteger(
        resultado.alerta.idx
      )
        ? resultado.alerta.idx
        : null,
      actividad:
        resultado.alerta.actividad || '',
      motivo: texto,
      detalle:
        'Corrección enviada; pendiente de revisión',
      alertaId: String(alertaId)
    }
  );

  return {
    ok: true,
    grupoId: String(grupoId),
    alertaId: String(alertaId)
  };
}


// ======================================================
// OBTENER CAMBIOS REALES DE CONTENIDO
//
// Usa el helper que ya existe:
// obtenerCambiosActividadHistorial()
//
// pero eliminamos "Revisión", porque para esta lista
// queremos mostrar QUÉ se corrigió realmente.
//
// Ejemplo:
//
// 1. Hora inicio: 14:00 → 15:00
// 2. PAX: 30 → 32
// 3. Notas: — → PEDIR TICKETS...
// ======================================================

function obtenerCambiosCorreccionActividad(
  antes,
  despues
) {
  return obtenerCambiosActividadHistorial(
    antes,
    despues
  ).filter(
    c =>
      c.campo !==
      'Revisión'
  );
}

// ======================================================
// REVISIÓN GENERAL DEL GRUPO
// ======================================================

function getRevisionGrupo(g) {
  const rev =
    g?.revisionGrupo ||
    {};

  const estadoLegacy =
    (
      g?.estadoRevisionItinerario ||
      ''
    )
      .toString()
      .toUpperCase();

  let estado =
    rev.estado ||
    '';

  if (!estado) {
    if (
      estadoLegacy ===
      'OK'
    ) {
      estado =
        'ok';

    } else if (
      estadoLegacy ===
      'RECHAZADO'
    ) {
      estado =
        'rechazado';

    } else {
      estado =
        'pendiente';
    }
  }

  return {
    estado,

    observacion:
      rev.observacion ||
      '',

    usuario:
      rev.usuario ||
      '',

    timestamp:
      rev.timestamp ||
      null
  };
}


function validarGrupoPuedeAprobar(g) {
  const IT =
    g.itinerario ||
    {};

  for (
    const fecha
    of Object.keys(IT)
  ) {
    const revDia =
      getRevisionDia(
        g,
        fecha
      );

    if (
      revDia.estado !==
      'ok'
    ) {
      return {
        ok:
          false,

        motivo:
          `El día ${fecha} todavía no está aprobado.`
      };
    }

    for (
      const act
      of (IT[fecha] || [])
    ) {
      if (
        (
          act.revision ||
          'pendiente'
        ) !==
          'ok'
      ) {
        return {
          ok:
            false,

          motivo:
            `Todavía existen actividades sin aprobar en ${fecha}.`
        };
      }
    }
  }

  return {
    ok:
      true,

    motivo:
      ''
  };
}


async function guardarRevisionGrupo(
  grupoId,
  nuevoEstado,
  observacion = ''
) {
  nuevoEstado =
    (
      nuevoEstado ||
      'pendiente'
    )
      .toLowerCase();

  observacion =
    (
      observacion ||
      ''
    ).trim();

  const ref =
    doc(
      db,
      'grupos',
      grupoId
    );

  const snap =
    await getDoc(ref);

  const g =
    snap.data() || {};

  const anterior =
    getRevisionGrupo(g);

  if (
    nuevoEstado ===
      'rechazado' &&
    !observacion
  ) {
    alert(
      "Debes escribir la justificación del rechazo general."
    );

    return false;
  }

  if (
    nuevoEstado ===
    'ok'
  ) {
    const validacion =
      validarGrupoPuedeAprobar(
        g
      );

    if (
      !validacion.ok
    ) {
      alert(
        "No se puede aprobar todavía el itinerario.\n\n" +
        validacion.motivo
      );

      return false;
    }
  }

  const revisionGrupo = {
    estado:
      nuevoEstado,

    observacion,

    usuario:
      auth.currentUser?.email ||
      '',

    timestamp:
      new Date()
  };

  const estadoCompat =
    nuevoEstado ===
      'ok'
      ? 'OK'
      : nuevoEstado ===
          'rechazado'
        ? 'RECHAZADO'
        : 'PENDIENTE';

  await updateDoc(
    ref,
    {
      revisionGrupo,

      estadoRevisionItinerario:
        estadoCompat,

      revisionIniciada: true
    }
  );

  await logHist(
    grupoId,
    'CAMBIAR ESTADO REVISION GRUPO',
    {
      _group:
        g,

      categoria:
        'REVISION',

      tipoRevision:
        'grupo',

      anterior:
        anterior.estado,

      nuevo:
        nuevoEstado,

      estadoAnterior:
        anterior.estado,

      estadoNuevo:
        nuevoEstado,

      motivo:
        observacion,

      detalle:
        'Revisión general del itinerario'
    }
  );

  // ==================================================
  // ALERTA GENERAL
  // ==================================================

  if (
    nuevoEstado ===
    'rechazado'
  ) {
    // Si existía un rechazo general anterior activo,
    // cerramos solamente esa versión.
    await resolverAlertasRevision(
      grupoId,
      {
        tipo:
          'grupo'
      },
      'Nueva revisión general'
    );

    // Creamos el nuevo rechazo general.
    await crearAlertaRevision(
      grupoId,
      {
        tipo:
          'grupo',

        actividad:
          'REVISIÓN GENERAL DEL GRUPO',

        motivo:
          observacion
      }
    );

  } else if (nuevoEstado === 'ok') {
    await resolverAlertasRevision(
      grupoId,
      {
        tipo: 'grupo'
      },
      'Revisión general aprobada'
    );
  }

  setEstadoBadge(
    estadoCompat
  );

  await refreshAlertasCounts(
    grupoId
  );

  return true;
}


// ======================================================
// Si cambia contenido/revisión inferior,
// cualquier cierre general anterior vuelve a PENDIENTE.
// ======================================================

async function marcarGrupoPendientePorCambio(
  grupoId,
  observacion
) {
  const ref =
    doc(
      db,
      'grupos',
      grupoId
    );

  const snap =
    await getDoc(ref);

  const g =
    snap.data() || {};

  const rev =
    getRevisionGrupo(g);

  // Si ya está pendiente, no necesitamos cambiar
  // nuevamente el estado general.
  //
  // IMPORTANTE:
  // esto NO toca las alertas/rechazos existentes.
  if (
    rev.estado ===
    'pendiente'
  ) {
    return;
  }

  const nuevaRevision = {
    estado:
      'pendiente',

    observacion:
      observacion ||
      'El itinerario fue modificado y requiere nueva revisión.',

    usuario:
      auth.currentUser?.email ||
      '',

    timestamp:
      new Date()
  };

  await updateDoc(
    ref,
    {
      revisionGrupo:
        nuevaRevision,

      estadoRevisionItinerario:
        'PENDIENTE'
    }
  );

  // ==================================================
  // IMPORTANTE
  //
  // NO resolvemos aquí ninguna alerta del grupo.
  //
  // Una modificación del itinerario solamente hace que
  // el grupo vuelva a PENDIENTE.
  //
  // Si existía un rechazo general, ese rechazo continúa
  // ACTIVO hasta que alguien vuelva a revisar
  // explícitamente la revisión general.
  // ==================================================

  await logHist(
    grupoId,
    'GRUPO VUELVE A PENDIENTE',
    {
      _group:
        g,

      categoria:
        'REVISION',

      tipoRevision:
        'grupo',

      anterior:
        rev.estado,

      nuevo:
        'pendiente',

      estadoAnterior:
        rev.estado,

      estadoNuevo:
        'pendiente',

      motivo:
        nuevaRevision.observacion
    }
  );
}

// —————————————————————————————————
// HISTORIAL — clasificación de eventos
// —————————————————————————————————
function inferirCategoriaHistorial(accion = '') {
  const a = K(accion);

  if (
    a.includes('REVISION') ||
    a.includes('RECHAZAR') ||
    a.includes('APROBAR') ||
    a.includes('PENDIENTE') ||
    a.includes('ESTADO DEL GRUPO')
  ) {
    return 'REVISION';
  }

  if (
    a.includes('PLANTILLA')
  ) {
    return 'PLANTILLA';
  }

  if (
    a.includes('FECHA') ||
    a.includes('CONVERTIR ITINERARIO')
  ) {
    return 'FECHAS';
  }

  return 'ITINERARIO';
}


// —————————————————————————————————
// Etiqueta humana de estados de revisión
// —————————————————————————————————
function labelEstadoRevision(value) {
  const v =
    (
      value ||
      'pendiente'
    )
      .toString()
      .toLowerCase();

  if (
    v === 'ok' ||
    v === 'aprobado'
  ) {
    return 'APROBADO';
  }

  if (
    v === 'rechazado'
  ) {
    return 'RECHAZADO';
  }

  return 'PENDIENTE';
}


// —————————————————————————————————
// Devuelve diferencias reales entre antesObj/despuesObj.
//
// Esto permite interpretar también registros ANTIGUOS que
// ya tienen estos objetos guardados.
// —————————————————————————————————
function obtenerCambiosActividadHistorial(antes, despues) {
  if (!antes && !despues) return [];

  const out = [];

  const campos = [
    {
      key: 'actividad',
      label: 'Actividad'
    },
    {
      key: 'actividadNombrePersonalizado',
      label: 'Nombre personalizado'
    },
    {
      key: 'horaInicio',
      label: 'Hora inicio'
    },
    {
      key: 'horaFin',
      label: 'Hora fin'
    },
    {
      key: 'adultos',
      label: 'Adultos'
    },
    {
      key: 'estudiantes',
      label: 'Estudiantes'
    },
    {
      key: 'pasajeros',
      label: 'PAX'
    },
    {
      key: 'notas',
      label: 'Notas'
    },
    {
      key: 'revision',
      label: 'Revisión',
      formatter: labelEstadoRevision
    }
  ];

  campos.forEach(campo => {
    const oldRaw = antes?.[campo.key];
    const newRaw = despues?.[campo.key];

    const oldValue =
      campo.formatter
        ? campo.formatter(oldRaw)
        : (oldRaw ?? '').toString();

    const newValue =
      campo.formatter
        ? campo.formatter(newRaw)
        : (newRaw ?? '').toString();

    if (oldValue !== newValue) {
      out.push({
        campo: campo.label,
        anterior: oldValue || '—',
        nuevo: newValue || '—'
      });
    }
  });

  return out;
}

// —————————————————————————————————
/** Helper unificado para HISTORIAL **/
// —————————————————————————————————
async function logHist(grupoId, accion, extra = {}) {
  try {
    let g = extra._group;

    if (!g) {
      const s = await getDoc(
        doc(db, 'grupos', grupoId)
      );

      g = s.exists()
        ? s.data()
        : {};
    }

    const antesObj =
      extra.antesObj || null;

    const despuesObj =
      extra.despuesObj || null;

    const actividad =
      extra.actividad ||
      despuesObj?.actividad ||
      antesObj?.actividad ||
      '';

    const estadoAnterior =
      extra.estadoAnterior ||
      antesObj?.revision ||
      '';

    const estadoNuevo =
      extra.estadoNuevo ||
      despuesObj?.revision ||
      '';

    const base = {
      grupoId,

      numeroNegocio:
        g.numeroNegocio ||
        grupoId,

      nombreGrupo:
        (g.nombreGrupo || '')
          .toString(),

      anoViaje:
        g.anoViaje ??
        '',

      categoria:
        extra.categoria ||
        inferirCategoriaHistorial(
          accion
        ),

      accion,

      fechaActividad:
        extra.fechaActividad ||
        extra.fecha ||
        '',

      actividad,

      estadoAnterior,

      estadoNuevo,

      usuario:
        auth.currentUser?.email ||
        '',

      timestamp:
        new Date()
    };

    const payload = {
      ...base,
      ...extra
    };

    // Helpers internos: no se guardan como datos.
    delete payload._group;
    delete payload._tx;
    if (extra._tx) { extra._tx.set(doc(collection(db,'historial')),payload); return; }

    await addDoc(
      collection(db, 'historial'),
      payload
    );

  } catch (e) {
    if(extra._tx) throw e;
    console.warn(
      'Historial no registrado:',
      e
    );
  }
}

// —————————————————————————————————
// 2) Autenticación y arranque
// —————————————————————————————————
onAuthStateChanged(auth, user => {
  if (!user) location.href = "login.html";
  else initItinerario();
});

async function initItinerario() {
  instalarConsultaCambiosRT();
  // 2.1) Cargo solamente los grupos del año operativo vigente
  const grupos = await getGruposAnoOperativo();
  
  // 2.2) Poblamos selects
  selectNum.innerHTML  = grupos.map(g=>
    `<option value="${g.id}">${g.numeroNegocio}</option>`
  ).join('');
  selectName.innerHTML = grupos.map(g=>
    `<option value="${g.id}">${(g.nombreGrupo||'').toString().toUpperCase()}</option>`
  ).join('');
  
  // 2.2.1) Inicializa Choices.js
  if (!choicesGrupoNum) {
    choicesGrupoNum = new Choices(selectNum, {
      searchEnabled: true,
      itemSelectText: '',
      placeholderValue: 'Buscar número de negocio',
      shouldSort: false
    });
  } else {
    choicesGrupoNum.setChoices(grupos.map(g=>({value: g.id, label: g.numeroNegocio})), 'value', 'label', true);
  }
  
  if (!choicesGrupoNom) {
    choicesGrupoNom = new Choices(selectName, {
      searchEnabled: true,
      itemSelectText: '',
      placeholderValue: 'Buscar nombre de grupo',
      shouldSort: false
    });
  } else {
    choicesGrupoNom.setChoices(grupos.map(g=>({value: g.id, label: (g.nombreGrupo||'').toString().toUpperCase()})), 'value', 'label', true);
  }
  
  // 2.3) Sincronizo ambos selects
  choicesGrupoNum.passedElement.element.onchange =
    async () => {
      resetRevisionDraft();
  
      choicesGrupoNom.setChoiceByValue(
        selectNum.value
      );
  
      await renderItinerario();
    };
  
  
  choicesGrupoNom.passedElement.element.onchange =
    async () => {
      resetRevisionDraft();
  
      choicesGrupoNum.setChoiceByValue(
        selectName.value
      );
  
      await renderItinerario();
    };
  
  // 2.4) Quick-Add, Modal, Plantillas, Alertas
  qaAddBtn.onclick        = async (e)=>{ stopAll(e); if(qaAddBtn.disabled)return; qaAddBtn.disabled=true; try{await quickAddActivity();}catch(err){rtToast("No se completó el guardado: "+err.message,true);}finally{qaAddBtn.disabled=false;} };
  btnCancel.onclick       = (e)=>{ stopAll(e); closeModal(); };
  formModal.onsubmit      = async e=>{e.preventDefault();const btn=formModal.querySelector('[type="submit"]');if(btn?.disabled)return;if(btn)btn.disabled=true;try{await onSubmitModal(e);}catch(err){rtToast("No se completó el guardado: "+err.message,true);}finally{if(btn)btn.disabled=false;}};
  rtInstallBulk();
  btnGuardarTpl.onclick   = (e)=>{ stopAll(e); guardarPlantilla(); };
  btnCargarTpl.onclick    = async (e)=>{stopAll(e);if(btnCargarTpl.disabled)return;btnCargarTpl.disabled=true;try{await cargarPlantilla();}catch(err){rtToast("No se completó la carga: "+err.message,true);}finally{btnCargarTpl.disabled=editMode||revisionMode;}};

  if (btnAlertas) {
    btnAlertas.onclick =
      e => {
        stopAll(e);
  
        openAlertasPanel(
          'grupo'
        );
      };
  }
  
  
  if (btnAlertasGrupo) {
    btnAlertasGrupo.onclick =
      e => {
        stopAll(e);
  
        openAlertasPanel(
          'grupo'
        );
      };
  }
  
  
  if (btnAlertasGeneral) {
    btnAlertasGeneral.onclick =
      e => {
        stopAll(e);
  
        openAlertasPanel(
          'general'
        );
      };
  }
  // Pendientes
  if (btnPendientes) {
    btnPendientes.onclick =
      e => {
        stopAll(e);
  
        openPendientesPanel(
          'grupo'
        );
      };
  }
  
  if (btnClosePendientes) {
    btnClosePendientes.onclick =
      e => {
        stopAll(e);
  
        if (modalPendientes) {
          modalPendientes.style.display =
            'none';
        }
  
        if (modalBg) {
          modalBg.style.display =
            'none';
        }
  
        document.body.classList.remove(
          'modal-open'
        );
      };
  }
  
  if (btnPendientesGrupo) {
    btnPendientesGrupo.onclick =
      e => {
        stopAll(e);
  
        openPendientesPanel(
          'grupo'
        );
      };
  }
  
  if (btnPendientesGeneral) {
    btnPendientesGeneral.onclick =
      e => {
        stopAll(e);
  
        openPendientesPanel(
          'general'
        );
      };
  }
  if (btnCloseAlertas) {
    btnCloseAlertas.onclick = (e)=>{ 
      stopAll(e);
      modalAlertas.style.display = "none"; 
      document.getElementById("modal-backdrop").style.display="none";
      document.body.classList.remove('modal-open');
    };
  }

  // Historial
  if (btnHistorial) {
    btnHistorial.onclick = (e) => { stopAll(e); openHistorialPanel(); };
  }
  if (btnCloseHistorial) {
    btnCloseHistorial.onclick = (e) => {
      stopAll(e);
      if (modalHistorial) modalHistorial.style.display = "none";
      if (modalBg)        modalBg.style.display = "none";
      document.body.classList.remove('modal-open');  // <- importante
    };
  }
  // filtro en vivo
  if (filtroHistorial) {
    filtroHistorial.oninput = () => {
      aplicarFiltroHistorial();
    };
  }

  // ⬇️⬇️⬇️ PONER AQUÍ EL PUNTO 4 (listeners del modal de estadísticas) ⬇️⬇️⬇️
  if (btnStats) {
    btnStats.onclick = (e)=>{ stopAll(e); openStatsModal(); };
  }
  if (btnStatsClose) {
    btnStatsClose.onclick = (e)=>{ stopAll(e); closeStatsModal(); };
  }
  if (bgStats) {
    bgStats.onclick = (e)=>{ stopAll(e); closeStatsModal(); };
  }
  if (btnRunStats) {
    btnRunStats.onclick = async (e)=>{ stopAll(e); await runStats(); };
  }
  if (btnExportCSV) {
    btnExportCSV.onclick = (e)=>{ stopAll(e); exportStatsCSV(); };
  }
  // ⬆️⬆️⬆️ FIN PUNTO 4 ⬆️⬆️⬆️

  await cargarListaPlantillas();

  // 2.5) Primera carga
  selectNum.dispatchEvent(new Event('change'));
}

// ======================================================
// MODOS EDICIÓN / REVISIÓN
// Solo puede haber uno activo a la vez.
// ======================================================

const btnToggleEdit =
  document.getElementById(
    "btnToggleEdit"
  );

const btnToggleRevision =
  document.getElementById(
    "btnToggleRevision"
  );

function actualizarUIEstadoModos() {
  if (btnToggleEdit) {
    btnToggleEdit.textContent =
      editMode
        ? "🔒 Desactivar edición"
        : "🔓 Activar edición";
  }

  if (btnToggleRevision) {
    btnToggleRevision.textContent =
      revisionMode
        ? "🔒 Desactivar Revisión"
        : "🔎 Activar Revisión";
  }

  const quickAdd =
    document.getElementById(
      "quick-add"
    );

  if (quickAdd) {
    quickAdd.style.display =
      editMode
        ? ""
        : "none";
  }

  if (btnGuardarTpl) {
    btnGuardarTpl.disabled =
      editMode ||
      revisionMode;
  }

  if (btnCargarTpl) {
    btnCargarTpl.disabled =
      editMode ||
      revisionMode;
  }

  if (revisionGrupoContainer) {
    revisionGrupoContainer.style.display =
      revisionMode
        ? ""
        : "none";
  }
}

actualizarUIEstadoModos();

if (btnToggleEdit) {
  btnToggleEdit.onclick =
    async e => {
      stopAll(e);

      if (
        revisionMode &&
        contarCambiosRevisionDraft() > 0
      ) {
        const confirmar =
          confirm(
            "Hay cambios de revisión sin guardar.\n\n" +
            "¿Quieres descartarlos y entrar a edición?"
          );

        if (!confirmar) {
          return;
        }

        resetRevisionDraft();
      }

      editMode =
        !editMode;

      if (editMode) {
        revisionMode =
          false;
      }

      resetSwap();

      actualizarUIEstadoModos();

      await renderItinerario();
    };
}


if (btnToggleRevision) {
  btnToggleRevision.onclick =
    async e => {
      stopAll(e);

      // SALIR DE REVISIÓN
      if (revisionMode) {
        if (
          contarCambiosRevisionDraft() > 0
        ) {
          const confirmar =
            confirm(
              "Hay cambios de revisión sin guardar.\n\n" +
              "¿Quieres descartarlos y salir de revisión?"
            );

          if (!confirmar) {
            return;
          }
        }

        resetRevisionDraft();

        revisionMode =
          false;

      // ENTRAR A REVISIÓN
      } else {
        resetRevisionDraft();

        revisionMode =
          true;

        editMode =
          false;
      }

      resetSwap();

      actualizarUIEstadoModos();

      await renderItinerario();
    };
}


actualizarUIEstadoModos();

// —————————————————————————————————
// Autocomplete de actividades
// —————————————————————————————————
const DESTINOS_FIJOS_SERVICIOS = new Set([
  'BRASIL',
  'BARILOCHE',
  'SUR DE CHILE',
  'NORTE DE CHILE'
]);

async function obtenerDestinosServiciosItinerario(destinoStr, grupo = null) {
  const partes = (destinoStr || '')
    .toString()
    .split(/\s+Y\s+/i)
    .map(s => s.trim().toUpperCase())
    .filter(Boolean);

  if (!partes.includes('OTRO')) {
    return [...new Set(partes)];
  }

  const anoTarifa = getAnoTarifaGrupo(grupo);

  const snap = await getDocs(
    collection(
      db,
      'ServiciosPorAno',
      anoTarifa,
      'Destinos'
    )
  );

  const personalizados = snap.docs
    .map(ds => ds.id.trim().toUpperCase())
    .filter(destino =>
      destino &&
      destino !== 'OTRO' &&
      !DESTINOS_FIJOS_SERVICIOS.has(destino)
    );

  return [...new Set([
    ...partes.filter(destino => destino !== 'OTRO'),
    ...personalizados
  ])];
}

async function obtenerActividadesPorDestino(destino, grupo = null) {
  if (!destino) return [];

  const anoTarifa = getAnoTarifaGrupo(grupo);

  const destinos = await obtenerDestinosServiciosItinerario(
    destino,
    grupo
  );

  const resultados = await Promise.all(
    destinos.map(async destinoServicio => {
      try {
        const snap = await getDocs(
          collection(
            db,
            'ServiciosPorAno',
            anoTarifa,
            'Destinos',
            destinoServicio,
            'Listado'
          )
        );

        return snap.docs.map(ds =>
          (
            ds.data().nombre ||
            ds.data().servicio ||
            ds.id ||
            ''
          ).toString().trim().toUpperCase()
        );
      } catch (error) {
        console.warn(
          `No se pudieron cargar actividades de ${destinoServicio}:`,
          error
        );
        return [];
      }
    })
  );

  return [
    ...new Set(
      resultados
        .flat()
        .filter(Boolean)
    )
  ].sort((a, b) => a.localeCompare(b, 'es'));
}

async function prepararCampoActividad(inputId, destino, grupo = null) {
  const input = document.getElementById(inputId);
  const acts  = await obtenerActividadesPorDestino(destino, grupo);

  const oldList = document.getElementById("lista-" + inputId);
  if (oldList) oldList.remove();

  const dl = document.createElement("datalist");
  dl.id = "lista-" + inputId;

  acts.forEach(a => {
    const opt = document.createElement("option");
    opt.value = a;
    dl.appendChild(opt);
  });

  document.body.appendChild(dl);
  input.setAttribute("list", "lista-" + inputId);
}


function aplicarFiltroHistorial() {
  const q =
    (filtroHistorial?.value || '')
      .trim()
      .toLowerCase();

  const source =
    historialModo === 'general'
      ? historialGeneralCache
      : historialCache;

  if (!q) {
    renderHistorialList(
      source
    );
    return;
  }

  const filtrados =
    source.filter(h => {
      const campos = [
        h.numeroNegocio,
        h.nombreGrupo,
        h.categoria,
        h.accion,
        h.actividad,
        h.usuario,
        h.motivo,
        h.detalle,
        h.anterior,
        h.nuevo,
        h.fechaActividad,
        h.path
      ]
        .map(v =>
          (v ?? '')
            .toString()
            .toLowerCase()
        );

      return campos.some(
        value =>
          value.includes(q)
      );
    });

  renderHistorialList(
    filtrados
  );
}

// ======================================================
// Catálogo de servicios por destino (con alias + normalización)
// ======================================================
async function getServiciosMaps(destinoStr, grupo = null) {
  const anoTarifa = getAnoTarifaGrupo(grupo);

  const destinos = await obtenerDestinosServiciosItinerario(
    destinoStr,
    grupo
  );

  const byId = new Map();
  const byName = new Map();
  const packs = [];

  // Si el mismo ID o nombre aparece en destinos diferentes,
  // no se elige uno arbitrariamente.
  const idsAmbiguos = new Set();
  const nombresAmbiguos = new Set();

  const resultados = await Promise.all(
    destinos.map(async destinoServicio => {
      try {
        const snap = await getDocs(
          collection(
            db,
            'ServiciosPorAno',
            anoTarifa,
            'Destinos',
            destinoServicio,
            'Listado'
          )
        );

        return {
          destino: destinoServicio,
          docs: snap.docs
        };
      } catch (error) {
        console.warn(
          `No se pudieron cargar servicios de ${destinoServicio}:`,
          error
        );

        return {
          destino: destinoServicio,
          docs: []
        };
      }
    })
  );

  function agregarClave(mapa, ambiguos, clave, pack) {
    if (!clave || ambiguos.has(clave)) return;

    if (mapa.has(clave)) {
      const anterior = mapa.get(clave);

      if (
        anterior.id !== pack.id ||
        anterior.destino !== pack.destino
      ) {
        mapa.delete(clave);
        ambiguos.add(clave);
      }

      return;
    }

    mapa.set(clave, pack);
  }

  for (const resultado of resultados) {
    for (const ds of resultado.docs) {
      const id = ds.id;
      const data = ds.data() || {};

      const visible = (
        data.nombre ||
        data.servicio ||
        id
      ).toString().trim();

      const pack = {
        id,
        anoTarifa,
        destino: resultado.destino,
        nombre: visible.toUpperCase(),
        nombreK: K(visible),
        data
      };

      packs.push(pack);

      agregarClave(byId, idsAmbiguos, id, pack);
      agregarClave(byName, nombresAmbiguos, pack.nombreK, pack);
      agregarClave(byName, nombresAmbiguos, K(id), pack);

      if (data.servicio) {
        agregarClave(
          byName,
          nombresAmbiguos,
          K(data.servicio),
          pack
        );
      }

      if (Array.isArray(data.aliases)) {
        for (const alias of data.aliases) {
          agregarClave(
            byName,
            nombresAmbiguos,
            K(alias),
            pack
          );
        }
      }
    }
  }

  return {
    byId,
    byName,
    packs,
    idsAmbiguos,
    nombresAmbiguos
  };
}

// ===================================================================
/** Sincroniza actividades con Servicios (si aplica) y asegura campo revision **/
// ===================================================================
async function syncItinerarioServicios(grupoId, g, svcMaps) {
  const it = g.itinerario || {};
  const fechas = Object.keys(it).sort((a,b)=> new Date(a) - new Date(b));
  let hayCambios = false;
  const nuevo = {};

  for (const f of fechas) {
    const arr = (it[f] || []);
    const nuevoArr = arr.map(act => {
      const res = { ...act };
      const keyName = K(res.actividad || '');
      if(res.actividadManual===true)return res;

      if (res.servicioId && svcMaps.byId.has(res.servicioId)) {
        const sv = svcMaps.byId.get(res.servicioId);
        if (res.actividad !== sv.nombre || res.servicioNombre !== sv.nombre || res.servicioDestino !== sv.destino) {
          res.actividad = sv.nombre;
          res.servicioNombre = sv.nombre;
          res.servicioDestino = sv.destino;
          hayCambios = true;
        }
      } else if (svcMaps.byName.has(keyName)) {
        const sv = svcMaps.byName.get(keyName);
        if (res.servicioId !== sv.id || res.servicioNombre !== sv.nombre || res.servicioDestino !== sv.destino || res.actividad !== sv.nombre) {
          res.servicioId = sv.id;
          res.servicioNombre = sv.nombre;
          res.servicioDestino = sv.destino;
          res.actividad = sv.nombre;
          hayCambios = true;
        }
      }
      if (!res.revision) res.revision = 'pendiente'; // asegurar revisión
      return res;
    });
    nuevo[f] = nuevoArr;
  }

  if (hayCambios) {
    await updateDoc(doc(db,'grupos',grupoId), { itinerario: nuevo });
  }
  return { it: hayCambios ? nuevo : it, changed: hayCambios };
}

// —————————————————————————————————
// Estado Revisión + Alertas (helpers)
// —————————————————————————————————
function computeEstadoFromItinerario(IT) {
  let hayActividades = false;
  let hayRechazadas = false;
  let hayPendientes = false;

  for (const fecha of Object.keys(IT || {})) {
    for (const act of (IT[fecha] || [])) {
      hayActividades = true;

      const revision = act.revision || 'pendiente';

      if (revision === 'rechazado') {
        hayRechazadas = true;
      } else if (revision !== 'ok') {
        hayPendientes = true;
      }
    }
  }

  // Un itinerario sin actividades todavía no está revisado.
  if (!hayActividades) {
    return 'PENDIENTE';
  }

  // Basta una actividad rechazada para rechazar el grupo.
  if (hayRechazadas) {
    return 'RECHAZADO';
  }

  // Si no existen rechazadas, pero falta revisar alguna.
  if (hayPendientes) {
    return 'PENDIENTE';
  }

  // Todas las actividades están revisadas.
  return 'OK';
}

function setEstadoBadge(
  estado
) {
  if (!estadoBadge) {
    return;
  }

  const e =
    (
      estado ||
      'PENDIENTE'
    )
      .toString()
      .toUpperCase();

  estadoBadge.textContent =
    e === 'OK'
      ? 'APROBADO'
      : e;

  estadoBadge.classList.remove(
    'badge-ok',
    'badge-pendiente',
    'badge-rechazado'
  );

  if (
    e === 'OK'
  ) {
    estadoBadge.classList.add(
      'badge-ok'
    );

  } else if (
    e === 'RECHAZADO'
  ) {
    estadoBadge.classList.add(
      'badge-rechazado'
    );

  } else {
    estadoBadge.classList.add(
      'badge-pendiente'
    );
  }
}

// Reemplazo total de refreshAlertasBadge(...)
async function refreshAlertasCounts(
  grupoId
) {
  let activasGrupo =
    0;

  try {
    const qs =
      await getDocs(
        collection(
          db,
          'grupos',
          grupoId,
          'alertas'
        )
      );

    activasGrupo =
      qs.docs.filter(
        d => {
          const a =
            d.data() ||
            {};

          // Registro nuevo:
          if (
            a.resuelta !==
            undefined
          ) {
            return (
              a.resuelta !==
              true
            );
          }

          // Registro antiguo:
          return !a.visto;
        }
      ).length;

  } catch (_) {}

  if (btnAlertas) {
    btnAlertas.textContent =
      activasGrupo
        ? `⚠️ Alertas (${activasGrupo})`
        : '⚠️ Alertas';
  }

  if (alertasBadge) {
    alertasBadge.textContent =
      String(
        activasGrupo
      );
  }

  return {
    activasGrupo
  };
}

function pintarAlertasCountLocal(
  activasGrupo
) {
  activasGrupo =
    Math.max(
      0,
      Number(activasGrupo) || 0
    );

  if (btnAlertas) {
    btnAlertas.textContent =
      activasGrupo
        ? `⚠️ Alertas (${activasGrupo})`
        : '⚠️ Alertas';
  }

  if (alertasBadge) {
    alertasBadge.textContent =
      String(
        activasGrupo
      );
  }

  return {
    activasGrupo
  };
}

// Crea/actualiza una barrita de resumen dentro del modal
function upsertResumenOK(count){
  if (!modalAlertas) return;
  let bar = modalAlertas.querySelector('.alertas-resumen');
  if (!bar){
    bar = document.createElement('div');
    bar.className = 'alertas-resumen';
    // La insertamos al inicio del contenido del modal (debajo del título)
    modalAlertas.insertBefore(bar, modalAlertas.firstChild ? modalAlertas.firstChild.nextSibling : null);
  }
  bar.innerHTML = `<span class="pill pill-ok">Grupos OK: <b>${count}</b></span>`;
}

async function updateEstadoRevisionAndBadge(
  grupoId
) {
  const snap =
    await getDoc(
      doc(
        db,
        'grupos',
        grupoId
      )
    );

  const g =
    snap.data() || {};

  const revision =
    getRevisionGrupo(g);

  const estadoCompat =
    revision.estado ===
      'ok'
      ? 'OK'
      : revision.estado ===
          'rechazado'
        ? 'RECHAZADO'
        : 'PENDIENTE';

  setEstadoBadge(
    estadoCompat
  );

  await refreshAlertasCounts(
    grupoId
  );

  return estadoCompat;
}

// ======================================================
// PENDIENTES
// ======================================================

function obtenerPendientesGrupo(g) {
  const filas = [];
  const grupoId = String(
    g.id || g.idGrupo || ''
  );

  // Las actividades iniciales nacen pendientes,
  // pero aún no son trabajo de una segunda revisión.
  if (g.revisionIniciada !== true) {
    return filas;
  }

  const itinerario =
    g.itinerario || {};

  for (
    const fecha
    of Object.keys(itinerario)
      .sort(sortDiasItinerario)
  ) {
    const dia =
      g.revisionDias?.[fecha];

    if (
      dia?.estado === 'pendiente' &&
      dia?.timestamp &&
      dia?.usuario
    ) {
      filas.push({
        grupoId,
        tipo: 'DÍA',
        fecha,
        actividad: `Día ${fecha}`,
        observacion:
          dia.observacion || '',
        usuario: dia.usuario,
        timestamp: dia.timestamp
      });
    }

    (
      itinerario[fecha] ||
      []
    ).forEach((act, idx) => {
      if (
        (act.revision || 'pendiente') !==
        'pendiente'
      ) {
        return;
      }

      // Se agregó tras comenzar la revisión,
      // o fue editada y enviada nuevamente.
      if (
        !act.requiereRevision &&
        !act.revisionTimestamp
      ) {
        return;
      }

      filas.push({
        grupoId,
        tipo: 'ACTIVIDAD',
        fecha,
        idx,
        actividad:
          act.actividad ||
          '(actividad)',
        observacion:
          act.revisionObservacion ||
          '',
        usuario:
          act.revisionUsuario ||
          '',
        timestamp:
          act.revisionTimestamp ||
          null
      });
    });
  }

  return filas;
}

function renderPendientes(
  rows,
  mostrarGrupo = false
) {
  if (!pendientesList) return;

  const esc = valor =>
    String(valor ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');

  pendientesList.innerHTML =
    rows.length
      ? rows.map((p, indice) => {
          const grupo =
            mostrarGrupo
              ? `
                  <div>
                    <b>
                      #${esc(
                        p.numeroNegocio
                      )}
                      ·
                      ${esc(
                        p.nombreGrupo
                      )}
                    </b>
                  </div>
                `
              : '';

          if (p.alertaId) {
            const cambios = (
              p.cambios || []
            )
              .map(cambio => `
                <li>
                  <b>
                    ${esc(
                      cambio.accion
                    )}
                  </b>

                  ·

                  ${esc(
                    cambio.actividad ||
                    '(revisión)'
                  )}

                  <small>
                    ${esc(
                      cambio.usuario
                    )}

                    ${
                      cambio.timestamp
                        ? `
                            ·
                            ${esc(
                              fmtTS(
                                cambio.timestamp
                              )
                            )}
                          `
                        : ''
                    }
                  </small>
                </li>
              `)
              .join('');

            const tipo =
              p.tipoAlerta === 'dia'
                ? 'día'
                : p.tipoAlerta ===
                    'grupo'
                  ? 'grupo'
                  : 'actividad';

            return `
              <li
                class="alert-item"
                style="
                  padding:12px;
                  margin-bottom:10px;
                  line-height:1.45
                "
              >
                ${grupo}

                <div>
                  <strong>
                    🔎 Corrección de
                    ${tipo}
                    ·
                    ${esc(p.fecha)}
                  </strong>
                </div>

                <div>
                  <b>Elemento:</b>
                  ${esc(
                    p.actividad
                  )}
                </div>

                <div>
                  <b>Se pidió:</b>
                  ${esc(
                    p.motivo
                  )}
                </div>

                <div>
                  <b>Se hizo:</b>

                  <ol
                    style="
                      margin:4px 0 4px 22px
                    "
                  >
                    ${
                      cambios ||
                      '<li>Respuesta enviada; revisar el itinerario.</li>'
                    }
                  </ol>
                </div>

                ${
                  p.respuesta
                    ? `
                        <div>
                          <b>
                            Respuesta:
                          </b>

                          ${esc(
                            p.respuesta
                          )}
                        </div>
                      `
                    : ''
                }

                <div
                  style="
                    padding:6px;
                    background:#fffbeb
                  "
                >
                  <b>
                    ⚠️ Revisar:
                  </b>

                  ${esc(
                    p.advertencia
                  )}
                </div>

                <div
                  style="margin-top:9px"
                >
                  <button
                    type="button"
                    data-pendiente-indice="${indice}"
                    data-estado="ok"
                  >
                    Aprobar ${tipo}
                  </button>

                  <button
                    type="button"
                    data-pendiente-indice="${indice}"
                    data-estado="rechazado"
                  >
                    Volver a rechazar
                  </button>
                </div>
              </li>
            `;
          }

          return `
            <li
              class="alert-item"
              style="
                padding:12px;
                margin-bottom:10px;
                line-height:1.45
              "
            >
              ${grupo}

              <div>
                <strong>
                  🕒
                  ${esc(p.tipo)}
                  ·
                  ${esc(p.fecha)}
                </strong>
              </div>

              <div>
                ${esc(
                  p.actividad
                )}
              </div>

              <div>
                ${
                  p.observacion
                    ? `
                        <b>
                          Nota:
                        </b>

                        ${esc(
                          p.observacion
                        )}
                      `
                    : `
                        Cambio nuevo:
                        requiere revisión.
                      `
                }
              </div>

              <div
                style="margin-top:9px"
              >
                <button
                  type="button"
                  data-pendiente-indice="${indice}"
                  data-estado="ok"
                >
                  Aprobar
                </button>

                <button
                  type="button"
                  data-pendiente-indice="${indice}"
                  data-estado="rechazado"
                >
                  Rechazar
                </button>
              </div>
            </li>
          `;
        })
          .join('')

      : `
          <li class="alert-item">
            — No hay correcciones
            ni cambios enviados
            para revisión —
          </li>
        `;

  pendientesList
    .querySelectorAll(
      '[data-pendiente-indice]'
    )
    .forEach(boton => {
      boton.addEventListener(
        'click',
        async () => {
          const pendiente =
            rows[
              Number(
                boton.dataset
                  .pendienteIndice
              )
            ];

          const grupoId =
            pendiente.grupoId ||
            modalPendientes
              .dataset
              .exportarGrupo;

          if (!grupoId) {
            alert(
              'No se pudo identificar el grupo.'
            );

            return;
          }

          boton.disabled = true;

          try {
            let guardado;

            if (
              pendiente.alertaId
            ) {
              // Rechazo previo con cambios:
              // usa la función que ya tienes.
              guardado =
                await decidirRechazoDesdePendientes(
                  grupoId,
                  pendiente,
                  boton.dataset.estado
                );

            } else {
              // Actividad o día nuevo,
              // posterior a la primera revisión.
              const estado =
                boton.dataset.estado;

              const motivo =
                estado ===
                  'rechazado'
                  ? prompt(
                      'Motivo del rechazo:',
                      ''
                    )
                  : '';

              if (
                estado ===
                  'rechazado' &&
                !motivo?.trim()
              ) {
                return;
              }

              if (
                estado === 'ok' &&
                !confirm(
                  `¿Aprobar ${
                    pendiente.tipo
                      .toLowerCase()
                  } "${
                    pendiente.actividad
                  }"?`
                )
              ) {
                return;
              }

              guardado =
                pendiente.tipo ===
                  'DÍA'
                  ? await guardarRevisionDia(
                      grupoId,
                      pendiente.fecha,
                      estado,
                      motivo
                    )
                  : await guardarRevisionActividad(
                      grupoId,
                      pendiente.fecha,
                      pendiente.idx,
                      estado,
                      motivo
                    );
            }

            if (guardado) {
              await openPendientesPanel(
                'general'
              );
            }

          } catch (error) {
            console.error(error);

            alert(
              error.message ||
              'No se pudo guardar la revisión.'
            );

          } finally {
            boton.disabled = false;
          }
        }
      );
    });
}

async function openPendientesPanel(modo = 'grupo') {
  const grupoIdActual = selectNum.value;

  if (modo === 'grupo' && !grupoIdActual) {
    alert('Selecciona un grupo');
    return;
  }

  if (!modalPendientes || !pendientesList) {
    return;
  }

  modalPendientes.style.display = 'block';

  if (modalBg) {
    modalBg.style.display = 'block';
  }

  document.body.classList.add('modal-open');

  modalPendientes.dataset.exportarGrupo =
    modo === 'grupo'
      ? grupoIdActual
      : '';

  instalarExportacionRevision(
    modalPendientes,
    'pendientes'
  );

  pendientesList.innerHTML = `
    <li class="alert-item">Cargando…</li>
  `;

  const escapar = value =>
    (value ?? '')
      .toString()
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');

  // ==============================================
  // ESTE GRUPO
  // ==============================================
  if (modo === 'grupo') {
    try {
      const snap = await getDoc(
        doc(db, 'grupos', grupoIdActual)
      );

      const g = {
        id: grupoIdActual,
        ...(snap.data() || {})
      };

      if (pendientesEncabezado) {
        pendientesEncabezado.innerHTML = `
          <strong>
            #${escapar(g.numeroNegocio || grupoIdActual)}
            ·
            ${escapar(
              String(g.nombreGrupo || '').toUpperCase()
            )}
          </strong>

          <div>
            Pendientes actuales del grupo.
          </div>
        `;
      }

      const filasGrupo =
        pendientesConCorreccionesHistoricas(g);
      
      renderPendientes(
        filasGrupo,
        false
      );
      
      instalarBuscadorRevision(
        modalPendientes,
        'pendientes',
        'detalle',
        {
          listas: [{
            elemento: pendientesList,
            registros: filasGrupo
          }]
        }
      );

    } catch (error) {
      console.error(
        'Error cargando pendientes del grupo:',
        error
      );

      pendientesList.innerHTML = `
        <li class="alert-item">
          Error al cargar los pendientes.
        </li>
      `;
    }

    return;
  }

  // ==============================================
  // GENERAL: GRUPOS POR FECHA Y DESTINO
  // ==============================================
  try {
    const grupos = await getGruposAnoOperativo();

    const gruposConPendientes = grupos
      .map(g => ({
        grupoId: String(g.id),
        numeroNegocio: g.numeroNegocio || g.id,
        nombreGrupo: g.nombreGrupo || '',
        destino: g.destino || '',
        fechaInicio: g.fechaInicio || '',
        itinerario: g.itinerario || {},
        pendientes: pendientesConCorreccionesHistoricas(g)
      }))
      .filter(g => g.pendientes.length > 0)
      .sort(ordenarGruposRevision);

    const totalPendientes =
      gruposConPendientes.reduce(
        (total, grupo) =>
          total + grupo.pendientes.length,
        0
      );

    const bloques =
      agruparGruposPorFechaDestino(
        gruposConPendientes
      );

    let posicionLista = 0;

    const encabezadoGeneral = `
      <strong>
        PENDIENTES GENERALES
        ${getAnoViajeOperativoActual()}
      </strong>

      <div style="margin-top:4px">
        Grupos con pendientes:
        <b>${gruposConPendientes.length}</b>
        ·
        Pendientes totales:
        <b>${totalPendientes}</b>
      </div>
    `;

    
    const mostrarDetalle = grupoId => {
      modalPendientes.dataset.exportarGrupo =
        grupoId;
      const grupo = gruposConPendientes.find(
        g => g.grupoId === String(grupoId)
      );

      if (!grupo) return;

      posicionLista = modalPendientes.scrollTop;

      if (pendientesEncabezado) {
        pendientesEncabezado.innerHTML = `
          <button
            type="button"
            id="volver-grupos-pendientes"
            style="
              margin-bottom:10px;
              padding:6px 10px;
              border:0;
              border-radius:5px;
              background:#e5e7eb;
              cursor:pointer;
            "
          >
            ← Volver a grupos
          </button>

          <div>
            <strong>
              #${escapar(grupo.numeroNegocio)}
              ·
              ${escapar(
                String(grupo.nombreGrupo || '')
                  .toUpperCase()
              )}
            </strong>
          </div>

          <div style="margin-top:4px">
            Pendientes actuales:
            <b>${grupo.pendientes.length}</b>
          </div>
        `;

        document
          .getElementById('volver-grupos-pendientes')
          ?.addEventListener('click', mostrarLista);
      }

      renderPendientes(
        grupo.pendientes,
        false
      );
      
      instalarBuscadorRevision(
        modalPendientes,
        'pendientes',
        'detalle',
        {
          listas: [{
            elemento: pendientesList,
            registros: grupo.pendientes
          }]
        }
      );
      
      modalPendientes.scrollTop = 0;
    };

    const mostrarLista = () => {
      modalPendientes.dataset.exportarGrupo =
        '';
      if (pendientesEncabezado) {
        pendientesEncabezado.innerHTML =
          encabezadoGeneral;
      }

      if (!bloques.length) {
        pendientesList.innerHTML = `
          <li class="alert-item">
            — No existen grupos con pendientes —
          </li>
        `;
        return;
      }

      pendientesList.innerHTML = bloques
        .map(bloque => `
          <li
            style="
              list-style:none;
              margin:18px 0 8px;
              padding:8px 10px;
              border-radius:6px;
              background:#e8eef9;
              color:#1e3a5f;
              font-weight:700;
            "
          >
            ${escapar(bloque.titulo)}
            <span
              style="
                margin-left:6px;
                font-weight:400;
                font-size:.85em;
              "
            >
              (${bloque.grupos.length}
              ${
                bloque.grupos.length === 1
                  ? 'grupo'
                  : 'grupos'
              })
            </span>
          </li>

          ${bloque.grupos.map(grupo => {
            const cantidad =
              grupo.pendientes.length;
            
            const correcciones =
              grupo.pendientes.filter(
                pendiente => !!pendiente.alertaId
              ).length;
            
            const cambiosNuevos =
              cantidad - correcciones;

            return `
              <li
                class="alert-item"
                style="margin-bottom:10px"
              >
                <div style="padding:10px">
                  <strong>
                    #${escapar(grupo.numeroNegocio)}
                    ·
                    ${escapar(
                      String(grupo.nombreGrupo || '')
                        .toUpperCase()
                    )}
                  </strong>

                  <div
                    class="meta"
                    style="margin:6px 0 4px"
                  >
                    🕒 ${cantidad}
                    ${
                      cantidad === 1
                        ? 'caso por decidir'
                        : 'casos por decidir'
                    }
                  </div>
                  
                  <div
                    style="
                      margin:0 0 10px;
                      color:#92400e;
                      font-weight:700;
                    "
                  >
                    ${correcciones}
                    ${
                      correcciones === 1
                        ? 'corrección'
                        : 'correcciones'
                    }
                    ·
                    ${cambiosNuevos}
                    ${
                      cambiosNuevos === 1
                        ? 'cambio nuevo'
                        : 'cambios nuevos'
                    }
                  </div>
                    ${cantidad}
                    ${
                      cantidad === 1
                        ? 'pendiente'
                        : 'pendientes'
                    }
                  </div>

                  <button
                    type="button"
                    data-grupo-pendientes="${escapar(
                      grupo.grupoId
                    )}"
                    style="
                      padding:6px 10px;
                      border:0;
                      border-radius:5px;
                      background:#1d4ed8;
                      color:white;
                      font-weight:700;
                      cursor:pointer;
                    "
                  >
                    Ver detalle
                  </button>
                </div>
              </li>
            `;
          }).join('')}
        `)
        .join('');

      pendientesList
        .querySelectorAll(
          '[data-grupo-pendientes]'
        )
        .forEach(boton => {
          boton.addEventListener(
            'click',
            () => mostrarDetalle(
              boton.dataset.grupoPendientes
            )
          );
        });

      instalarBuscadorRevision(
        modalPendientes,
        'pendientes',
        'general',
        {
          grupos: gruposConPendientes,
          listas: [{
            elemento: pendientesList
          }]
        }
      );

      modalPendientes.scrollTop =
        posicionLista;
    };

    mostrarLista();

  } catch (error) {
    console.error(
      'Error cargando pendientes generales:',
      error
    );

    pendientesList.innerHTML = `
      <li class="alert-item">
        Error al cargar los pendientes generales.
      </li>
    `;
  }
}

// —————————————————————————————————
// Panel de Alertas
// —————————————————————————————————
function alertaRevisionEstaActiva(
  alerta,
  grupo
) {
  // ----------------------------------------------
  // Registros nuevos:
  // resuelta manda.
  // ----------------------------------------------
  if (
    alerta.resuelta !==
    undefined
  ) {
    return (
      alerta.resuelta !==
      true
    );
  }

  // ----------------------------------------------
  // Registros antiguos:
  // determinamos su estado mirando la revisión
  // REAL actual del elemento.
  // ----------------------------------------------
  const tipo =
    alerta.tipo ||
    'actividad';

  if (
    tipo ===
    'grupo'
  ) {
    return (
      getRevisionGrupo(grupo)
        .estado ===
      'rechazado'
    );
  }

  if (
    tipo ===
    'dia'
  ) {
    return (
      getRevisionDia(
        grupo,
        alerta.fecha
      ).estado ===
      'rechazado'
    );
  }

  const actividades =
    grupo.itinerario?.[
      alerta.fecha
    ] ||
    [];

  // Preferimos idx.
  if (
    Number.isInteger(
      alerta.idx
    ) &&
    actividades[
      alerta.idx
    ]
  ) {
    return (
      (
        actividades[
          alerta.idx
        ].revision ||
        'pendiente'
      ) ===
      'rechazado'
    );
  }

  // Compatibilidad alertas antiguas:
  // buscar por nombre.
  const encontrada =
    actividades.find(
      act =>
        (
          act.actividad ||
          ''
        ) ===
        (
          alerta.actividad ||
          ''
        )
    );

  return (
    (
      encontrada?.revision ||
      ''
    ) ===
    'rechazado'
  );
}


function etiquetaTipoAlerta(
  tipo
) {
  if (
    tipo ===
    'grupo'
  ) {
    return 'GRUPO';
  }

  if (
    tipo ===
    'dia'
  ) {
    return 'DÍA';
  }

  return 'ACTIVIDAD';
}


function ordenarAlertasDesc(
  a,
  b
) {
  const getTime =
    value => {
      try {
        if (
          value?.toDate &&
          typeof value.toDate ===
          'function'
        ) {
          return value
            .toDate()
            .getTime();
        }

        const d =
          new Date(
            value || 0
          );

        return Number.isNaN(
          d.getTime()
        )
          ? 0
          : d.getTime();

      } catch (_) {
        return 0;
      }
    };

  return (
    getTime(
      b.creadoEn
    ) -
    getTime(
      a.creadoEn
    )
  );
}


function renderListaAlertasRevision(
  contenedor,
  alertas,
  opciones = {}
) {
  if (
    !contenedor
  ) {
    return;
  }

  const mostrarGrupo =
    !!opciones.mostrarGrupo;

  const resueltas =
    !!opciones.resueltas;

  if (
    !Array.isArray(alertas) ||
    !alertas.length
  ) {
    contenedor.innerHTML = `
      <li class="alert-item">
        <div class="meta">
          ${
            resueltas
              ? '— Sin alertas resueltas —'
              : '— Sin alertas activas —'
          }
        </div>
      </li>
    `;

    return;
  }

  const escapeHTML =
    value =>
      (
        value ??
        ''
      )
        .toString()
        .replaceAll(
          '&',
          '&amp;'
        )
        .replaceAll(
          '<',
          '&lt;'
        )
        .replaceAll(
          '>',
          '&gt;'
        )
        .replaceAll(
          '"',
          '&quot;'
        )
        .replaceAll(
          "'",
          '&#039;'
        );

  contenedor.innerHTML =
    alertas.map(
      (a, indexAlerta) => {

        const tipo =
          etiquetaTipoAlerta(
            a.tipo ||
            'actividad'
          );

        const titulo =
          a.tipo ===
          'dia'
            ? `DÍA ${a.fecha || ''}`
            : a.tipo ===
                'grupo'
              ? 'REVISIÓN GENERAL'
              : (
                  a.actividad ||
                  'ACTIVIDAD'
                );

        const correcciones =
          Array.isArray(
            a.correcciones
          )
            ? a.correcciones
            : [];

        const tieneCorrecciones =
          correcciones.length >
          0;

        // --------------------------------------------
        // ESTADO VISUAL
        // --------------------------------------------

        let estadoHTML =
          '';

        if (
          resueltas ||
          a.resuelta ===
          true
        ) {
          estadoHTML = `
            <div
              style="
                display:inline-block;
                margin-top:6px;
                padding:4px 8px;
                border-radius:999px;
                background:#dcfce7;
                color:#166534;
                font-size:.82rem;
                font-weight:700;
              "
            >
              ✅ RESUELTO
            </div>
          `;

        } else if (
          alertaTieneRespuestaEnviada(a)
        ) {
          estadoHTML = `
            <div
              style="
                display:inline-block;
                margin-top:6px;
                padding:4px 8px;
                border-radius:999px;
                background:#ffedd5;
                color:#9a3412;
                font-size:.82rem;
                font-weight:700;
              "
            >
              🟠  RESPUESTA ENVIADA · PENDIENTE DE REVISIÓN
            </div>
          `;

        } else {
          estadoHTML = `
            <div
              style="
                display:inline-block;
                margin-top:6px;
                padding:4px 8px;
                border-radius:999px;
                background:#fee2e2;
                color:#991b1b;
                font-size:.82rem;
                font-weight:700;
              "
            >
              🔴 REQUIERE CORRECCIÓN
            </div>
          `;
        }

        // --------------------------------------------
        // CORRECCIONES ENUMERADAS
        // --------------------------------------------

        const correccionesHTML =
          tieneCorrecciones
            ? `
                <div
                  style="
                    margin-top:10px;
                    padding-top:8px;
                    border-top:1px solid #e5e7eb;
                  "
                >
                  <strong>
                    Cambios realizados
                  </strong>

                  ${correcciones.map(
                    (correccion, idxCorreccion) => {

                      const cambios =
                        Array.isArray(
                          correccion.cambios
                        )
                          ? correccion.cambios
                          : [];

                      return `
                        <div
                          style="
                            margin-top:8px;
                            padding:8px;
                            background:#fff7ed;
                            border-radius:7px;
                          "
                        >
                          <div>
                            <strong>
                              Corrección ${idxCorreccion + 1}
                            </strong>

                            ${
                              correccion.usuario
                                ? `
                                    <span class="meta">
                                      · ${escapeHTML(
                                        correccion.usuario
                                      )}
                                    </span>
                                  `
                                : ''
                            }

                            ${
                              correccion.timestamp
                                ? `
                                    <span class="meta">
                                      · ${fmtTS(
                                        correccion.timestamp
                                      )}
                                    </span>
                                  `
                                : ''
                            }
                          </div>

                          ${
                            cambios.length
                              ? `
                                  <ol
                                    style="
                                      margin:6px 0 0 20px;
                                      padding:0;
                                    "
                                  >
                                    ${cambios.map(
                                      c => `
                                        <li
                                          style="
                                            margin:3px 0;
                                          "
                                        >
                                          <strong>
                                            ${escapeHTML(
                                              c.campo
                                            )}:
                                          </strong>

                                          ${escapeHTML(
                                            c.anterior
                                          )}

                                          →

                                          ${escapeHTML(
                                            c.nuevo
                                          )}
                                        </li>
                                      `
                                    ).join('')}
                                  </ol>
                                `
                              : `
                                  <div class="meta">
                                    Actividad modificada después del rechazo.
                                  </div>
                                `
                          }
                        </div>
                      `;
                    }
                  ).join('')}
                </div>
              `
            : '';

        return `
          <li
            class="alert-item"
            style="
              margin-bottom:10px;
            "
          >
            <div
              style="
                padding:10px;
              "
            >

              ${
                mostrarGrupo
                  ? `
                      <div
                        class="meta"
                        style="
                          margin-bottom:5px;
                        "
                      >
                        <strong>
                          #${escapeHTML(
                            a.numeroNegocio ||
                            a.grupoId ||
                            ''
                          )}
                        </strong>

                        ${
                          a.nombreGrupo
                            ? `
                                ·
                                ${escapeHTML(
                                  (
                                    a.nombreGrupo ||
                                    ''
                                  )
                                    .toString()
                                    .toUpperCase()
                                )}
                              `
                            : ''
                        }
                      </div>
                    `
                  : ''
              }

              <div>
                <strong>
                  ${
                    resueltas
                      ? '✅'
                      : '❌'
                  }

                  ${escapeHTML(
                    tipo
                  )}

                  ·

                  ${escapeHTML(
                    titulo
                  )}
                </strong>
              </div>

              ${
                a.fecha
                  ? `
                      <div class="meta">
                        ${escapeHTML(
                          formatDiaItinerario(
                            a.fecha
                          )
                        )}

                        ${
                          a.horaInicio
                            ? `
                                ·
                                ${escapeHTML(
                                  a.horaInicio
                                )}${
                                  a.horaFin
                                    ? `–${escapeHTML(
                                        a.horaFin
                                      )}`
                                    : ''
                                }
                              `
                            : ''
                        }
                      </div>
                    `
                  : ''
              }

              ${estadoHTML}

              ${
                a.motivo
                  ? `
                      <div
                        class="motivo"
                        style="
                          margin-top:8px;
                        "
                      >
                        <strong>
                          Motivo original del rechazo:
                        </strong>

                        ${escapeHTML(
                          a.motivo
                        )}
                      </div>
                    `
                  : ''
              }

              ${
                a.creadoPor ||
                a.creadoEn
                  ? `
                      <div
                        class="meta"
                        style="
                          opacity:.72;
                          margin-top:5px;
                        "
                      >
                        Rechazado por:
                        ${escapeHTML(
                          a.creadoPor ||
                          '—'
                        )}

                        ${
                          a.creadoEn
                            ? `
                                ·
                                ${fmtTS(
                                  a.creadoEn
                                )}
                              `
                            : ''
                        }
                      </div>
                    `
                  : ''
              }

              ${correccionesHTML}

              ${
                resueltas
                  ? `
                      <div
                        style="
                          margin-top:10px;
                          padding-top:8px;
                          border-top:1px solid #d1d5db;
                        "
                      >
                        <strong>
                          Resolución
                        </strong>

                        <div class="meta">
                          ${
                            escapeHTML(
                              a.resueltaMotivo ||
                              (
                                a.visto &&
                                a.resuelta ===
                                  undefined
                                  ? 'Registro anterior'
                                  : 'Revisión aprobada'
                              )
                            )
                          }

                          ${
                            a.resueltaPor
                              ? `
                                  ·
                                  ${escapeHTML(
                                    a.resueltaPor
                                  )}
                                `
                              : ''
                          }

                          ${
                            a.resueltaEn
                              ? `
                                  ·
                                  ${fmtTS(
                                    a.resueltaEn
                                  )}
                                `
                              : ''
                          }
                        </div>
                      </div>
                    `
                  : ''
              }

            </div>
          </li>
        `;
      }
    ).join('');

  agregarBotonesRespuestaAlertas(
    contenedor,
    alertas,
    opciones
  );
}
function agregarBotonesRespuestaAlertas(
  contenedor,
  alertas,
  opciones = {}
) {
  if (
    !contenedor ||
    opciones.resueltas ||
    !Array.isArray(alertas)
  ) {
    return;
  }

  const tarjetas = [
    ...contenedor.querySelectorAll(
      'li.alert-item'
    )
  ];

  alertas.forEach((alerta, indice) => {
    const tarjeta = tarjetas[indice];

    if (
      !tarjeta ||
      !alerta.id ||
      alerta.resuelta === true
    ) {
      return;
    }

    const grupoId =
      alerta.grupoId ||
      selectNum.value;

    if (
      alerta.estadoCorreccion ===
      'enviado_revision'
    ) {
      const estado = document.createElement(
        'div'
      );

      estado.className = 'meta';
      estado.style.marginTop = '10px';

      estado.textContent =
        `📤 Enviado a revisión: ${
          alerta.respuestaRevision || ''
        }`;

      tarjeta.appendChild(estado);
      return;
    }

    const boton = document.createElement(
      'button'
    );

    boton.type = 'button';
    boton.textContent =
      'Responder rechazo';

    boton.style.cssText = `
      margin:10px 0 0 10px;
      padding:6px 10px;
      border:0;
      border-radius:5px;
      background:#1d4ed8;
      color:#fff;
      font-weight:700;
      cursor:pointer;
    `;

    boton.addEventListener(
      'click',
      async () => {
        const respuesta = prompt(
          'Explica qué corregiste o por qué la observación ya quedó atendida:',
          ''
        );

        if (respuesta === null) return;

        if (!respuesta.trim()) {
          alert(
            'Escribe una respuesta antes de enviarla.'
          );
          return;
        }

        boton.disabled = true;
        boton.textContent = 'Enviando…';

        try {
          await responderAlertaRevision(
            grupoId,
            alerta.id,
            respuesta
          );

          alerta.estadoCorreccion =
            'enviado_revision';

          alerta.respuestaRevision =
            respuesta.trim();

          renderListaAlertasRevision(
            contenedor,
            alertas,
            opciones
          );

          alert(
            'Respuesta enviada. Quedó pendiente del OK del revisor.'
          );

        } catch (error) {
          console.error(
            'Error respondiendo rechazo:',
            error
          );

          alert(
            error.message ||
            'No se pudo enviar la respuesta.'
          );

          boton.disabled = false;
          boton.textContent =
            'Responder rechazo';
        }
      }
    );

    tarjeta.appendChild(boton);
  });
}

function escapeHTMLAlertas(value) {
  return (value ?? '')
    .toString()
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function fechaInicioOrdenGrupo(g) {
  const fechasItinerario = Object.keys(g?.itinerario || {})
    .filter(fecha => /^\d{4}-\d{2}-\d{2}$/.test(fecha))
    .sort();

  const fecha = fechasItinerario[0] ||
    g?.fechaInicio ||
    '';

  return /^\d{4}-\d{2}-\d{2}$/.test(String(fecha))
    ? String(fecha)
    : '9999-12-31';
}

function ordenarGruposRevision(a, b) {
  const fechaA = fechaInicioOrdenGrupo(a);
  const fechaB = fechaInicioOrdenGrupo(b);

  if (fechaA !== fechaB) {
    return fechaA.localeCompare(fechaB);
  }

  const destino = String(a.destino || '').localeCompare(
    String(b.destino || ''),
    'es',
    { sensitivity: 'base' }
  );

  if (destino !== 0) return destino;

  return String(a.nombreGrupo || '').localeCompare(
    String(b.nombreGrupo || ''),
    'es',
    { sensitivity: 'base' }
  );
}

function etiquetaFechaDestinoRevision(fecha, destino) {
  const destinoTexto = String(destino || '')
    .trim()
    .toUpperCase() || 'SIN DESTINO';

  if (
    !fecha ||
    fecha === '9999-12-31' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(fecha)
  ) {
    return `SIN FECHA DEFINIDA · ${destinoTexto}`;
  }

  const [ano, mes, dia] = fecha.split('-');

  const meses = [
    'ENE', 'FEB', 'MAR', 'ABR',
    'MAY', 'JUN', 'JUL', 'AGO',
    'SEP', 'OCT', 'NOV', 'DIC'
  ];

  const nombreMes = meses[Number(mes) - 1];

  if (!nombreMes) {
    return `SIN FECHA DEFINIDA · ${destinoTexto}`;
  }

  return `${Number(dia)} ${nombreMes} ${ano} · ${destinoTexto}`;
}

function agruparGruposPorFechaDestino(grupos) {
  const bloques = [];

  for (const grupo of grupos) {
    const fecha = fechaInicioOrdenGrupo(grupo);
    const destino = String(grupo.destino || '')
      .trim()
      .toUpperCase() || 'SIN DESTINO';

    const clave = `${fecha}\u0000${destino}`;
    const ultimoBloque = bloques[bloques.length - 1];

    if (ultimoBloque?.clave === clave) {
      ultimoBloque.grupos.push(grupo);
    } else {
      bloques.push({
        clave,
        titulo: etiquetaFechaDestinoRevision(
          fecha,
          destino
        ),
        grupos: [grupo]
      });
    }
  }

  return bloques;
}

function alertaTieneRespuestaEnviada(alerta) {
  const respuesta = String(
    alerta.respuestaRevision || ''
  ).trim();

  return (
    alerta.estadoCorreccion === 'enviado_revision' &&
    respuesta.length > 0
  );
}

function resumenEnvioAlertas(alertas) {
  const lista = Array.isArray(alertas)
    ? alertas
    : [];

  const enviadas = lista.filter(
    alertaTieneRespuestaEnviada
  ).length;

  return {
    total: lista.length,
    enviadas,
    porResponder: lista.length - enviadas
  };
}

function agruparAlertasRevisionPorGrupo(alertas) {
  const grupos = new Map();

  for (const alerta of alertas) {
    const grupoId = String(alerta.grupoId || '');
    if (!grupoId) continue;

    if (!grupos.has(grupoId)) {
      grupos.set(grupoId, {
        grupoId,
        numeroNegocio: alerta.numeroNegocio || grupoId,
        nombreGrupo: alerta.nombreGrupo || '',
        destino: alerta._grupo?.destino || '',
        fechaInicio: alerta._grupo?.fechaInicio || '',
        itinerario: alerta._grupo?.itinerario || {},
        alertas: []
      });
    }

    grupos.get(grupoId).alertas.push(alerta);
  }

  return [...grupos.values()].sort(
    ordenarGruposRevision
  );
}

function renderGruposAlertasRevision(
  contenedor,
  grupos,
  tipo,
  alVerDetalle
) {
  if (!contenedor) return;

  if (!grupos.length) {
    contenedor.innerHTML = `
      <li class="alert-item">
        <div class="meta">
          ${
            tipo === 'resueltas'
              ? '— Sin grupos con rechazos resueltos —'
              : '— Sin grupos con rechazos activos —'
          }
        </div>
      </li>
    `;
    return;
  }

  const bloques = agruparGruposPorFechaDestino(
    grupos
  );

  contenedor.innerHTML = bloques.map(bloque => `
    <li
      style="
        list-style:none;
        margin:18px 0 8px;
        padding:8px 10px;
        border-radius:6px;
        background:#e8eef9;
        color:#1e3a5f;
        font-weight:700;
      "
    >
      ${escapeHTMLAlertas(bloque.titulo)}
      <span
        style="
          margin-left:6px;
          font-weight:400;
          font-size:.85em;
        "
      >
        (${bloque.grupos.length}
        ${
          bloque.grupos.length === 1
            ? 'grupo'
            : 'grupos'
        })
      </span>
    </li>

    ${bloque.grupos.map(grupo => {
      const cantidad = grupo.alertas.length;
      const avance = resumenEnvioAlertas(
        grupo.alertas
      );

      const estadoEnvio =
        tipo === 'resueltas'
          ? ''
          : avance.porResponder === 0
            ? `
              <div
                style="
                  margin:5px 0 10px;
                  color:#166534;
                  font-weight:700;
                "
              >
                ✅ Todo enviado a revisión
                (${avance.enviadas}/${avance.total})
              </div>
            `
            : `
              <div
                style="
                  margin:5px 0 10px;
                  color:#9a3412;
                  font-weight:700;
                "
              >
                📝 ${avance.enviadas} enviados a revisión
                · ${avance.porResponder} por responder
              </div>
            `;

      return `
        <li
          class="alert-item"
          style="margin-bottom:10px"
        >
          <div style="padding:10px">
            <strong>
              #${escapeHTMLAlertas(
                grupo.numeroNegocio
              )}
              ·
              ${escapeHTMLAlertas(
                String(
                  grupo.nombreGrupo || ''
                ).toUpperCase()
              )}
            </strong>

            <div
              class="meta"
              style="margin:6px 0 4px"
            >
              ${
                tipo === 'resueltas'
                  ? '✅'
                  : '❌'
              }
              ${cantidad}
              ${
                cantidad === 1
                  ? 'rechazo'
                  : 'rechazos'
              }
              ${
                tipo === 'resueltas'
                  ? 'resueltos'
                  : 'activos'
              }
            </div>

            ${estadoEnvio}

            <button
              type="button"
              data-grupo-alertas="${escapeHTMLAlertas(
                grupo.grupoId
              )}"
              style="
                padding:6px 10px;
                border:0;
                border-radius:5px;
                background:#1d4ed8;
                color:white;
                font-weight:700;
                cursor:pointer;
              "
            >
              Ver detalle
            </button>
          </div>
        </li>
      `;
    }).join('')}
  `).join('');

  contenedor
    .querySelectorAll('[data-grupo-alertas]')
    .forEach(boton => {
      boton.addEventListener('click', () => {
        alVerDetalle(
          boton.dataset.grupoAlertas
        );
      });
    });
}

async function openAlertasPanel(modo = 'grupo') {
  const grupoIdActual = selectNum.value;

  if (modo === 'grupo' && !grupoIdActual) {
    alert('Selecciona un grupo');
    return;
  }

  if (!modalAlertas) return;

  alertasModo = modo;
  modalAlertas.style.display = 'block';

  if (modalBg) {
    modalBg.style.display = 'block';
  }

  document.body.classList.add('modal-open');

  modalAlertas.dataset.exportarGrupo =
    modo === 'grupo'
      ? grupoIdActual
      : '';

  instalarExportacionRevision(
    modalAlertas,
    'alertas'
  );

  if (listAlertasOtros) {
    listAlertasOtros.style.display = 'none';
  }

  if (listAlertasPend) {
    listAlertasPend.style.display = 'none';
  }

  if (listAlertasActual) {
    listAlertasActual.innerHTML =
      '<li class="alert-item">Cargando…</li>';
  }

  if (listAlertasLeidas) {
    listAlertasLeidas.innerHTML = '';
  }

  // ESTE GRUPO
  if (modo === 'grupo') {
    try {
      const [grupoSnap, alertasSnap] =
        await Promise.all([
          getDoc(
            doc(
              db,
              'grupos',
              grupoIdActual
            )
          ),

          getDocs(
            collection(
              db,
              'grupos',
              grupoIdActual,
              'alertas'
            )
          )
        ]);

      const g = grupoSnap.data() || {};

      const todas = alertasSnap.docs
        .map(d => ({
          id: d.id,
          ...d.data()
        }))
        .sort(ordenarAlertasDesc);

      const activas = [];
      const resueltas = [];

      for (const alerta of todas) {
        if (
          alertaRevisionEstaActiva(
            alerta,
            g
          )
        ) {
          activas.push(alerta);
        } else {
          resueltas.push(alerta);
        }
      }

      if (alertasEncabezado) {
        alertasEncabezado.innerHTML = `
          <strong>
            #${escapeHTMLAlertas(
              g.numeroNegocio ||
              grupoIdActual
            )}
            ·
            ${escapeHTMLAlertas(
              (
                g.nombreGrupo ||
                ''
              )
                .toString()
                .toUpperCase()
            )}
          </strong>

          <div style="margin-top:4px">
            ❌ Rechazos activos:
            <b>${activas.length}</b>
            ·
            ✅ Resueltos:
            <b>${resueltas.length}</b>
          </div>
        `;
      }

      renderListaAlertasRevision(
        listAlertasActual,
        activas,
        {
          mostrarGrupo: false,
          resueltas: false
        }
      );

      renderListaAlertasRevision(
        listAlertasLeidas,
        resueltas,
        {
          mostrarGrupo: false,
          resueltas: true
        }
      );

      instalarBuscadorRevision(
        modalAlertas,
        'alertas',
        'detalle',
        {
          listas: [
            {
              elemento: listAlertasActual,
              registros: activas
            },
            {
              elemento: listAlertasLeidas,
              registros: resueltas
            }
          ]
        }
      );

      await refreshAlertasCounts(
        grupoIdActual
      );

    } catch (error) {
      console.error(
        'Error cargando alertas del grupo:',
        error
      );

      if (listAlertasActual) {
        listAlertasActual.innerHTML = `
          <li class="alert-item">
            Error al cargar las alertas.
          </li>
        `;
      }
    }

    return;
  }

  // GENERAL: una tarjeta por grupo
  try {
    const grupos =
      await getGruposAnoOperativo();

    const resultados =
      await Promise.all(
        grupos.map(async g => {
          try {
            const snap = await getDocs(
              collection(
                db,
                'grupos',
                g.id,
                'alertas'
              )
            );

            return snap.docs.map(d => ({
              id: d.id,
              ...d.data(),
              grupoId: g.id,
              numeroNegocio:
                g.numeroNegocio ||
                g.id,
              nombreGrupo:
                g.nombreGrupo ||
                '',
              _grupo: g
            }));

          } catch (error) {
            console.warn(
              `No se pudieron cargar alertas del grupo ${g.id}:`,
              error
            );

            return [];
          }
        })
      );

    const todas = resultados
      .flat()
      .sort(ordenarAlertasDesc);

    const activas = [];
    const resueltas = [];

    for (const alerta of todas) {
      if (
        alertaRevisionEstaActiva(
          alerta,
          alerta._grupo
        )
      ) {
        activas.push(alerta);
      } else {
        resueltas.push(alerta);
      }
    }

    const gruposActivos =
      agruparAlertasRevisionPorGrupo(
        activas
      );

    const gruposResueltos =
      agruparAlertasRevisionPorGrupo(
        resueltas
      );

    let posicionLista = 0;

    const volverALista = () => {
      modalAlertas.dataset.exportarGrupo =
        '';

      alertasModo = 'general';

      if (alertasEncabezado) {
        alertasEncabezado.innerHTML =
          encabezadoGeneral;
      }

      renderGruposAlertasRevision(
        listAlertasActual,
        gruposActivos,
        'activas',
        mostrarDetalle
      );

      renderGruposAlertasRevision(
        listAlertasLeidas,
        gruposResueltos,
        'resueltas',
        mostrarDetalle
      );

      instalarBuscadorRevision(
        modalAlertas,
        'alertas',
        'general',
        {
          grupos: [
            ...gruposActivos,
            ...gruposResueltos
          ],
          listas: [
            { elemento: listAlertasActual },
            { elemento: listAlertasLeidas }
          ]
        }
      );

      modalAlertas.scrollTop =
        posicionLista;
    };

    const mostrarDetalle = grupoId => {
      const activasGrupo =
        activas.filter(
          a =>
            String(a.grupoId) ===
            String(grupoId)
        );

      const resueltasGrupo =
        resueltas.filter(
          a =>
            String(a.grupoId) ===
            String(grupoId)
        );

      const primera =
        activasGrupo[0] ||
        resueltasGrupo[0];

      if (!primera) return;

      posicionLista =
        modalAlertas.scrollTop;

      alertasModo =
        'general_detalle';

      modalAlertas.dataset.exportarGrupo =
        grupoId;

      if (alertasEncabezado) {
        alertasEncabezado.innerHTML = `
          <button
            type="button"
            id="volver-grupos-alertas"
            style="
              margin-bottom:10px;
              padding:6px 10px;
              border:0;
              border-radius:5px;
              background:#e5e7eb;
              cursor:pointer;
            "
          >
            ← Volver a grupos
          </button>

          <div>
            <strong>
              #${escapeHTMLAlertas(
                primera.numeroNegocio ||
                grupoId
              )}
              ·
              ${escapeHTMLAlertas(
                (
                  primera.nombreGrupo ||
                  ''
                )
                  .toString()
                  .toUpperCase()
              )}
            </strong>
          </div>

          <div style="margin-top:4px">
            ❌ Rechazos activos:
            <b>${activasGrupo.length}</b>
            ·
            ✅ Resueltos:
            <b>${resueltasGrupo.length}</b>
          </div>
        `;

        document
          .getElementById(
            'volver-grupos-alertas'
          )
          ?.addEventListener(
            'click',
            volverALista
          );
      }

      renderListaAlertasRevision(
        listAlertasActual,
        activasGrupo,
        {
          mostrarGrupo: false,
          resueltas: false
        }
      );

      renderListaAlertasRevision(
        listAlertasLeidas,
        resueltasGrupo,
        {
          mostrarGrupo: false,
          resueltas: true
        }
      );

      instalarBuscadorRevision(
        modalAlertas,
        'alertas',
        'detalle',
        {
          listas: [
            {
              elemento: listAlertasActual,
              registros: activasGrupo
            },
            {
              elemento: listAlertasLeidas,
              registros: resueltasGrupo
            }
          ]
        }
      );

      modalAlertas.scrollTop = 0;
    };

    const avanceGeneral =
      resumenEnvioAlertas(activas);

    const gruposTodoEnviado =
      gruposActivos.filter(grupo =>
        resumenEnvioAlertas(
          grupo.alertas
        ).porResponder === 0
      ).length;

    const gruposConRespuestaPendiente =
      gruposActivos.length -
      gruposTodoEnviado;

    const encabezadoGeneral = `
      <strong>
        ALERTAS GENERALES
        ${getAnoViajeOperativoActual()}
      </strong>

      <div style="margin-top:4px">
        Grupos consultados:
        <b>${grupos.length}</b>
        ·
        Grupos con rechazos activos:
        <b>${gruposActivos.length}</b>
      </div>

      <div style="margin-top:4px">
        📝 Enviados a revisión:
        <b>${avanceGeneral.enviadas}</b>
        ·
        Por responder:
        <b>${avanceGeneral.porResponder}</b>
      </div>

      <div style="margin-top:4px">
        ✅ Grupos con todo enviado:
        <b>${gruposTodoEnviado}</b>
        ·
        Grupos que faltan responder:
        <b>${gruposConRespuestaPendiente}</b>
      </div>

      <div style="margin-top:4px">
        ❌ Rechazos activos:
        <b>${activas.length}</b>
        ·
        ✅ Rechazos resueltos:
        <b>${resueltas.length}</b>
      </div>
    `;

    volverALista();

  } catch (error) {
    console.error(
      'Error cargando alertas generales:',
      error
    );

    if (listAlertasActual) {
      listAlertasActual.innerHTML = `
        <li class="alert-item">
          Error al cargar las alertas generales.
        </li>
      `;
    }
  }
}
// —————————————————————————————————
/** 3) renderItinerario(): dibuja grilla (sincronizado) **/
// —————————————————————————————————

// —————————————————————————————————
// HOTELS: asignaciones por día para el grupo
// —————————————————————————————————

// Genera lista de días ISO en el rango [ini, fin) (excluye checkOut)
function isoDaysHalfOpen(checkInISO, checkOutISO) {
  const out = [];
  if (!checkInISO || !checkOutISO) return out;
  const start = new Date(checkInISO + 'T00:00:00');
  const end   = new Date(checkOutISO + 'T00:00:00');
  for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
    out.push(d.toISOString().slice(0,10));
  }
  return out;
}

// Carga nombres de hoteles faltantes al cache
async function loadHotelsByIds(ids) {
  const missing = [...ids].filter(id => id && !hotelCache.has(id));
  if (!missing.length) return;
  for (const hid of missing) {
    try {
      const snap = await getDoc(doc(db, 'hoteles', hid));
      const data = snap.data() || {};
      hotelCache.set(hid, { nombre: (data.nombre || '').toString(), destino: (data.destino || '').toString() });
    } catch (_) {
      hotelCache.set(hid, { nombre: '', destino: '' });
    }
  }
}

// Devuelve un mapa { 'YYYY-MM-DD': [ asignacionesDeEseDía ] } para el grupo
async function buildHotelDayMapForGroup(grupoId) {
  const qs = await getDocs(query(collection(db, 'hotelAssignments'), where('grupoId', '==', grupoId)));
  const assigns = qs.docs.map(d => ({ id: d.id, ...d.data() }));

  // Pre-cargar nombres de hoteles usados por este grupo
  const hotelIds = new Set(assigns.map(a => a.hotelId).filter(Boolean));
  await loadHotelsByIds(hotelIds);

  // Expandir a días
  const dayMap = {};
  for (const a of assigns) {
    const days = isoDaysHalfOpen(a.checkIn, a.checkOut);
    for (const iso of days) {
      if (!dayMap[iso]) dayMap[iso] = [];
      dayMap[iso].push(a);
    }
  }
  return dayMap;
}

async function renderItinerario(rtDates = null) {
  const rtPartial = Array.isArray(rtDates) && rtDates.length > 0;
  if (!rtPartial) contItinerario.innerHTML = "";

  const grupoId =
    selectNum.value;

  if (!grupoId) {
    return;
  }

  const snapG =
    await getDoc(
      doc(
        db,
        'grupos',
        grupoId
      )
    );

  const g =
    snapG.data() || {};

  // =================================================
  // TÍTULO
  // =================================================
  titleGrupo.textContent =
    (
      g.programa ||
      "–"
    ).toUpperCase();

  // =================================================
  // AUTOCOMPLETE
  // =================================================
  if (!rtPartial) await prepararCampoActividad(
    "qa-actividad",
    g.destino,
    g
  );

  // =================================================
  // INICIALIZAR ITINERARIO
  // =================================================
  if (!rtPartial && (
    !g.itinerario ||
    Object.keys(
      g.itinerario ||
      {}
    ).length === 0
  )) {
    let rango =
      getDateRange(
        g.fechaInicio,
        g.fechaFin
      );

    if (!rango.length) {
      rango =
        getDiasRelativos(g);
    }

    const init = {};

    rango.forEach(
      d => {
        init[d] = [];
      }
    );

    await updateDoc(
      doc(
        db,
        'grupos',
        grupoId
      ),
      {
        itinerario:
          init
      }
    );

    g.itinerario =
      init;
  }

  if (!rtPartial) g.itinerario =
    await convertirDiasRelativosAFechasSiCorresponde(
      grupoId,
      g
    );

  // =================================================
  // SERVICIOS
  // =================================================
  const svcMaps =
    await getServiciosMaps(
      g.destino ||
      '',
      g
    );

  const syncRes =
    rtPartial ? {it:g.itinerario||{}} : await syncItinerarioServicios(
      grupoId,
      g,
      svcMaps
    );

  const IT =
    syncRes.it;

  g.itinerario =
    IT;

  // =================================================
  // ESTADO GENERAL GUARDADO
  // =================================================
  await updateEstadoRevisionAndBadge(
    grupoId
  );

  // =================================================
  // REVISIÓN GENERAL + GUARDADO ÚNICO
  // =================================================
  renderRevisionGrupo(
    grupoId,
    g
  );

  // =================================================
  // FECHAS
  // =================================================
  const fechas =
    Object.keys(IT)
      .sort(
        sortDiasItinerario
      );

  // =================================================
  // HOTELES
  // =================================================
  const hotelByDay =
    await buildHotelDayMapForGroup(
      grupoId
    );

  if (selectNum.value !== grupoId) return;
  const lastFecha =
    fechas[
      fechas.length - 1
    ] || null;

  // =================================================
  // CHOICES — QUICK ADD
  // =================================================
  const opts =
    fechas.map(
      (d, i) => ({
        value:
          i,

        label:
          `Día ${i + 1} – ${formatDiaItinerario(d)}`
      })
    );

  if (!rtPartial) {
  if (choicesDias) {
    choicesDias.clearChoices();

    choicesDias.setChoices(
      opts,
      'value',
      'label',
      false
    );

  } else {
    choicesDias =
      new Choices(
        qaDia,
        {
          removeItemButton:
            true,

          placeholderValue:
            'Selecciona día(s)',

          choices:
            opts
        }
      );
  }

  // =================================================
  // SELECT FECHA MODAL
  // =================================================
  fldFecha.innerHTML =
    fechas.map(
      (d, i) =>
        `<option value="${d}">
          Día ${i + 1} – ${formatDiaItinerario(d)}
        </option>`
    ).join('');

  }

  // =================================================
  // HELPER BOTÓN EDICIÓN
  // =================================================
  function createBtn(
    icon,
    cls,
    title = ''
  ) {
    const b =
      document.createElement(
        "span"
      );

    b.className =
      cls;

    b.textContent =
      icon;

    b.title =
      title;

    b.style.cursor =
      "pointer";

    return b;
  }

  // =================================================
  // DÍAS
  // =================================================
  fechas.forEach(
    (fecha, idxDia) => {
      if (rtPartial && !rtDates.includes(fecha)) return;

      const sec =
        document.createElement(
          "section"
        );

      sec.className =
        "dia-seccion";

      sec.dataset.fecha =
        fecha;

      if (isFechaReal(fecha)) {
        const [
          yyyy,
          mm,
          dd
        ] =
          fecha
            .split('-')
            .map(Number);

        const d =
          new Date(
            yyyy,
            mm - 1,
            dd
          );

        if (
          d.getDay() ===
          0
        ) {
          sec.classList.add(
            'domingo'
          );
        }
      }

      sec.innerHTML = `
        <h3>
          Día ${idxDia + 1}
          –
          ${formatDiaItinerario(fecha)}
        </h3>

        <div class="revision-dia-slot"></div>

        <ul class="activity-list"></ul>

        <button
          type="button"
          class="btn-add"
          data-fecha="${fecha}"
        >
          + Añadir actividad
        </button>
      `;

      const h3 =
        sec.querySelector(
          "h3"
        );

      // =================================================
      // REVISIÓN DÍA — GUARDADA + BORRADOR
      // =================================================
      const revisionDiaGuardada =
        getRevisionDia(
          g,
          fecha
        );

      const revisionDiaDraft =
        revisionDraft.dias.get(
          fecha
        );

      const revisionDiaActual = {
        estado:
          revisionDiaDraft?.estado ||
          revisionDiaGuardada.estado,

        observacion:
          revisionDiaDraft?.observacion ??
          revisionDiaGuardada.observacion ??
          ''
      };

      // =================================================
      // BADGE DÍA
      // =================================================
      const badge =
        document.createElement(
          'span'
        );

      badge.style.marginLeft =
        '8px';

      badge.className =
        'badge ' +
        (
          revisionDiaActual.estado ===
            'rechazado'
            ? 'badge-rechazado'
            : revisionDiaActual.estado ===
                'ok'
              ? 'badge-ok'
              : 'badge-pendiente'
        );

      badge.textContent =
        labelEstadoRevision(
          revisionDiaActual.estado
        );

      h3.appendChild(
        badge
      );

      // =================================================
      // OBSERVACIÓN VISIBLE DE LA REVISIÓN DEL DÍA
      // =================================================
      
      if (
        revisionDiaActual.observacion &&
        revisionDiaActual.observacion.trim()
      ) {
        const observacionDia =
          document.createElement(
            'div'
          );
      
        observacionDia.className =
          `revision-motivo-visible ${
            revisionDiaActual.estado ===
              'rechazado'
              ? 'rechazado'
              : ''
          }`;
      
        observacionDia.style.margin =
          '6px 0 10px';
      
        observacionDia.innerHTML = `
          <strong>
            ${
              revisionDiaActual.estado ===
                'rechazado'
                ? '❌ Observación del rechazo del día:'
                : 'Observación del día:'
            }
          </strong>
      
          ${revisionDiaActual.observacion}
        `;
      
        h3.insertAdjacentElement(
          'afterend',
          observacionDia
        );
      }

      // =================================================
      // EDICIÓN DEL DÍA
      // =================================================
      if (editMode) {
        const btnSwapDay =
          createBtn(
            "🔄",
            "btn-swap-day",
            "Intercambiar día"
          );

        const btnEditDate =
          createBtn(
            "✏️",
            "btn-edit-date",
            "Editar fecha base"
          );

        btnSwapDay.dataset.fecha =
          fecha;

        btnEditDate.dataset.fecha =
          fecha;

        h3.appendChild(
          btnSwapDay
        );

        h3.appendChild(
          btnEditDate
        );

        btnSwapDay.onclick =
          e => {
            stopAll(e);

            handleSwapClick(
              "dia",
              fecha
            );
          };

        btnEditDate.onclick =
          e => {
            stopAll(e);

            handleDateEdit(
              fecha
            );
          };
      }

      // =================================================
      // REVISIÓN DEL DÍA — SOLO BORRADOR
      // =================================================
      if (revisionMode) {
        const slot =
          sec.querySelector(
            '.revision-dia-slot'
          );

        const controles =
          crearControlesRevision({
            estadoActual:
              revisionDiaActual.estado,

            observacionActual:
              revisionDiaActual.observacion,

            titulo:
              `Revisión Día ${idxDia + 1}`,

            onChange:
              data => {
                revisionDraft.dias.set(
                  fecha,
                  {
                    estado:
                      data.estado,

                    observacion:
                      data.observacion
                  }
                );

                actualizarTextoGuardarRevision();
              }
          });

        controles.classList.add(
          'revision-dia'
        );

        // ===============================================
        // RECHAZO COMPLETO
        // ===============================================
        const extra =
          document.createElement(
            'div'
          );

        extra.className =
          'revision-dia-acciones';

        const btnRejectAll =
          document.createElement(
            'button'
          );

        btnRejectAll.type =
          'button';

        btnRejectAll.className =
          'btn-rechazar-todo-dia';

        btnRejectAll.textContent =
          '❌ Rechazar todas las actividades';

        btnRejectAll.title =
          'Rechaza el día y todas sus actividades';

        btnRejectAll.onclick =
          async e => {
            stopAll(e);

            await handleRejectDayCompleto(
              fecha
            );
          };

        const btnApproveAll=document.createElement('button');
        btnApproveAll.type='button';
        btnApproveAll.className='btn-aprobar-todo-dia';
        btnApproveAll.textContent='✓ Aprobar día completo';
        btnApproveAll.title='Aprueba el día y todas sus actividades en el borrador';
        btnApproveAll.onclick=async e=>{
          stopAll(e);
          try{await handleApproveDayCompleto(fecha);}catch(err){rtToast('No se pudo aprobar el día: '+err.message,true);}
        };
        extra.appendChild(btnApproveAll);
        extra.appendChild(btnRejectAll);

        controles.appendChild(
          extra
        );

        slot.appendChild(
          controles
        );
      }

      // =================================================
      // ALOJAMIENTO
      // =================================================
      {
        const ulAnchor =
          sec.querySelector(
            ".activity-list"
          );

        const asigns =
          hotelByDay[fecha] ||
          [];

        const prefer =
          asigns.filter(
            a =>
              (
                a.status ||
                ''
              ).toLowerCase() ===
              'confirmado'
          );

        const use =
          prefer.length
            ? prefer
            : asigns;

        const names =
          [
            ...new Set(
              use.map(a => {
                const h =
                  hotelCache.get(
                    a.hotelId
                  ) || {};

                const nm =
                  (
                    h.nombre ||
                    ''
                  )
                    .toString()
                    .toUpperCase() ||
                  '(SIN NOMBRE)';

                return (
                  a.status &&
                  a.status.toLowerCase() !==
                    'confirmado'
                )
                  ? `${nm} (PENDIENTE)`
                  : nm;
              })
            )
          ];

        const box =
          document.createElement(
            'div'
          );

        box.className =
          'hotel-box';

        box.innerHTML = `
          <div>
            <strong>ALOJAMIENTO:</strong>
          </div>

          ${
            names.length
              ? names
                  .map(
                    n =>
                      `<div>– ${n}</div>`
                  )
                  .join('')
              : (
                  fecha ===
                  lastFecha
                    ? `<div>– ÚLTIMO DÍA DEL VIAJE</div>`
                    : `<div>– (SIN ASIGNACIÓN)</div>`
                )
          }
        `;

        sec.insertBefore(
          box,
          ulAnchor
        );
      }

      if (rtPartial) {
        const old = [...contItinerario.querySelectorAll('.dia-seccion')].find(el=>el.dataset.fecha===fecha);
        if (old) old.replaceWith(sec); else contItinerario.appendChild(sec);
      } else contItinerario.appendChild(sec);

      // =================================================
      // AÑADIR ACTIVIDAD
      // SOLO EN MODO EDICIÓN
      // =================================================
      const btnAdd =
        sec.querySelector(
          ".btn-add"
        );

      btnAdd.style.display =
        editMode
          ? ''
          : 'none';

      btnAdd.onclick =
        e => {
          stopAll(e);

          openModal(
            {
              fecha
            },
            false
          );
        };

      // =================================================
      // ACTIVIDADES
      // =================================================
      const ul =
        sec.querySelector(
          ".activity-list"
        );

      const original =
        IT[fecha] ||
        [];

      const withIndex =
        original.map(
          (
            act,
            originalIdx
          ) => ({
            act,
            originalIdx
          })
        );

      const sorted =
        withIndex
          .slice()
          .sort(
            (a, b) =>
              (
                a.act.horaInicio ||
                ''
              ).localeCompare(
                b.act.horaInicio ||
                ''
              )
          );

      const A =
        parseInt(
          g.adultos,
          10
        ) || 0;

      const E =
        parseInt(
          g.estudiantes,
          10
        ) || 0;

      const totalGrupo =
        (() => {
          const t =
            parseInt(
              g.cantidadgrupo,
              10
            );

          return Number.isFinite(t)
            ? t
            : A + E;
        })();

      if (!sorted.length) {
        ul.innerHTML =
          `<li class="empty">
            — Sin actividades —
          </li>`;

      } else {

        sorted.forEach(
          ({
            act,
            originalIdx
          }) => {

            let visibleName =
              act.actividad ||
              '';

            if (
              act.actividadManual!==true && act.servicioId &&
              svcMaps.byId.has(
                act.servicioId
              )
            ) {
              visibleName =
                svcMaps
                  .byId
                  .get(
                    act.servicioId
                  )
                  .nombre;

            } else {
              const key =
                K(
                  act.actividad ||
                  ''
                );

              if (
                act.actividadManual!==true && svcMaps.byName.has(
                  key
                )
              ) {
                visibleName =
                  svcMaps
                    .byName
                    .get(key)
                    .nombre;
              }
            }

            // ===========================================
            // REVISIÓN GUARDADA + BORRADOR
            // ===========================================
            const revisionGuardada =
              act.revision ||
              'pendiente';

            const observacionGuardada =
              act.revisionObservacion ||
              act.rechazoMotivo ||
              '';

            const keyDraft =
              keyRevisionActividad(
                fecha,
                originalIdx
              );

            const draftActividad =
              revisionDraft.actividades.get(
                keyDraft
              );

            const revisionActual =
              draftActividad?.estado ||
              revisionGuardada;

            const observacionActual =
              draftActividad?.observacion ??
              observacionGuardada;

            const li =
              document.createElement(
                "li"
              );

            li.className =
              "activity-card";
            li.dataset.rtIdx=String(originalIdx);

            li.innerHTML = `
              <h4>
                ${act.horaInicio || '--:--'}
                –
                ${act.horaFin || '--:--'}
              </h4>

              <p>
                <strong>
                  ${escapeHTMLAlertas(rtNombreVisible(act,visibleName))}
                </strong>

              </p>

              <p>
                👥 ${totalGrupo} pax
                (A:${A} E:${E})
              </p>

              <div class="estado-actividad">
                <span
                  class="badge ${
                    revisionActual ===
                      'rechazado'
                      ? 'badge-rechazado'
                      : revisionActual ===
                          'ok'
                        ? 'badge-ok'
                        : 'badge-pendiente'
                  }"
                >
                  ${labelEstadoRevision(
                    revisionActual
                  )}
                </span>
              </div>

              ${
                observacionActual
                  ? `
                      <div
                        class="
                          revision-motivo-visible
                          ${
                            revisionActual ===
                              'rechazado'
                              ? 'rechazado'
                              : ''
                          }
                        "
                      >
                        <strong>
                          Observación:
                        </strong>

                        ${observacionActual}
                      </div>
                    `
                  : ''
              }

              <div class="actions"></div>

              <div class="revision-actividad-slot"></div>
            `;

            // ==========================================
            // EDICIÓN
            // ==========================================
            if (editMode) {
              const actions =
                li.querySelector(
                  '.actions'
                );

              const btnEdit =
                document.createElement(
                  'button'
                );

              btnEdit.type =
                'button';

              btnEdit.className =
                'btn-edit';

              btnEdit.textContent =
                '✏️';

              const btnDel =
                document.createElement(
                  'button'
                );

              btnDel.type =
                'button';

              btnDel.className =
                'btn-del';

              btnDel.textContent =
                '🗑️';

              actions.appendChild(
                btnDel
              );

              actions.appendChild(
                btnEdit
              );

              btnEdit.onclick =
                e => {
                  stopAll(e);

                  openModal(
                    {
                      ...act,

                      fecha,

                      idx:
                        originalIdx
                    },
                    true
                  );
                };

              btnDel.onclick =
                async e => {
                  stopAll(e);

                  if (
                    !confirm(
                      "¿Eliminar actividad?"
                    )
                  ) {
                    return;
                  }

                  const beforeObj =
                    original[
                      originalIdx
                    ];

                  const arr =
                    original.slice();

                  arr.splice(
                    originalIdx,
                    1
                  );

                  await logHist(
                    grupoId,
                    'BORRAR ACTIVIDAD',
                    {
                      _group:
                        g,

                      fecha,

                      idx:
                        originalIdx,

                      actividad:
                        beforeObj?.actividad ||
                        '',

                      anterior:
                        beforeObj?.actividad ||
                        '',

                      nuevo:
                        '',

                      antesObj:
                        beforeObj ||
                        null,

                      despuesObj:
                        null,

                      path:
                        `itinerario.${fecha}[${originalIdx}]`
                    }
                  );

                  await updateDoc(
                    doc(
                      db,
                      'grupos',
                      grupoId
                    ),
                    {
                      [`itinerario.${fecha}`]:
                        arr
                    }
                  );

                  await marcarGrupoPendientePorCambio(
                    grupoId,
                    `Se eliminó una actividad del día ${fecha}.`
                  );

                  await rtRefreshDays([fecha], "Actividad eliminada: "+(beforeObj?.actividad||""));
                };

              const btnSwapAct =
                createBtn(
                  "🔄",
                  "btn-swap-act",
                  "Intercambiar actividad"
                );

              btnSwapAct.dataset.fecha =
                fecha;

              btnSwapAct.dataset.idx =
                originalIdx;

              actions.appendChild(
                btnSwapAct
              );

              btnSwapAct.onclick =
                e => {
                  stopAll(e);

                  handleSwapClick(
                    "actividad",
                    {
                      fecha,

                      idx:
                        originalIdx
                    }
                  );
                };
            }

            // ==========================================
            // REVISIÓN — SOLO BORRADOR
            // ==========================================
            if (revisionMode) {
              const slot =
                li.querySelector(
                  '.revision-actividad-slot'
                );

              const controles =
                crearControlesRevision({
                  estadoActual:
                    revisionActual,

                  observacionActual:
                    observacionActual,

                  titulo:
                    'Revisión de actividad',

                  onChange:
                    data => {
                      revisionDraft.actividades.set(
                        keyDraft,
                        {
                          fecha,

                          idx:
                            originalIdx,

                          estado:
                            data.estado,

                          observacion:
                            data.observacion,

                          actividad:
                            visibleName
                        }
                      );

                      actualizarTextoGuardarRevision();
                    }
                });

              slot.appendChild(
                controles
              );
            }

            ul.appendChild(
              li
            );
          }
        );
      }
    }
  );

  actualizarTextoGuardarRevision();
}

// —————————————————————————————————
/** 4) quickAddActivity(): añade en varios días (enlazando servicio) **/
// —————————————————————————————————
async function quickAddActivity() {
  const grupoId    = selectNum.value;
  const selIdx     = (choicesDias.getValue(true) || []).map(x => parseInt(x,10));
  const horaInicio = qaHoraInicio.value;
  const textRaw    = qaAct.value.trim();
  const textUpper  = textRaw.toUpperCase();
  if (!selIdx.length || !textUpper) return alert("Selecciona día(s) y escribe la actividad");

  const snapG   = await getDoc(doc(db,'grupos',grupoId));
  const g       = snapG.data()||{};
  const totalAdults   = parseInt(g.adultos, 10)     || 0;
  const totalStudents = parseInt(g.estudiantes, 10) || 0;

  const svcMaps = await getServiciosMaps(g.destino || '', g);
  const key = K(textUpper);
  const sv  = svcMaps.byName.get(key) || null;

  // ¿Este servicio usa voucher TICKET?
  const isTicketService = !!(sv && sv.data && String(sv.data.voucher || '').toUpperCase() === 'TICKET');
  const actNameUpperForTicket = ((sv ? sv.nombre : textUpper) || '').toString().toUpperCase();

  const fechas = Object.keys(g.itinerario).sort(sortDiasItinerario);

  for (let idx of selIdx) {
    const f   = fechas[idx];
    const arr = g.itinerario[f]||[];

    // Nota por defecto para servicios TICKET
    let notaDefault = "";
    if (isTicketService) {
      if (actNameUpperForTicket === 'BIG WHEEL (RUEDA GIGANTE)') {
        notaDefault = 'PEDIR TICKETS EN VENTANILLA';
      } else {
        notaDefault = 'PEDIR TICKETS A CDRA. GENERAL';
      }
    }

    const item = {
      horaInicio,
      horaFin:    sumarUnaHora(horaInicio),
      actividad:  sv ? sv.nombre : textUpper,
      pasajeros:  totalAdults + totalStudents,
      adultos:    totalAdults,
      estudiantes:totalStudents,
      notas:      notaDefault,
      servicioId:       sv ? sv.id : null,
      servicioNombre:   sv ? sv.nombre : null,
      servicioDestino:  sv ? sv.destino : null,
      revision: 'pendiente'
    };

    const newIdx = arr.length;
    await logHist(
      grupoId,
      'CREAR ACTIVIDAD',
      {
        _group: g,
    
        categoria:
          'ITINERARIO',
    
        fecha: f,
        fechaActividad: f,
    
        idx:
          newIdx,
    
        actividad:
          item.actividad,
    
        anterior:
          '',
    
        nuevo:
          item.actividad,
    
        estadoAnterior:
          '',
    
        estadoNuevo:
          'pendiente',
    
        antesObj:
          null,
    
        despuesObj:
          item,
    
        path:
          `itinerario.${f}[${newIdx}]`
      }
    );

    arr.push(item);
    await updateDoc(doc(db,'grupos',grupoId), { [`itinerario.${f}`]: arr });
  }

  const newSnap = await getDoc(doc(db,'grupos',grupoId));
  await updateEstadoRevisionAndBadge(grupoId, newSnap.data().itinerario || {});
  qaAct.value = "";
  await marcarGrupoPendientePorCambio(grupoId,"Se añadieron actividades.");
  await rtRefreshDays(selIdx.map(i=>fechas[i]), "Actividad añadida: "+textUpper+" · "+selIdx.length+" día(s)");
}

// —————————————————————————————————
// Notas especiales para servicios con voucher "TICKET"
// —————————————————————————————————

// Crea (una sola vez) el <select> con las 4 opciones y lo inserta después del input de notas.
function ensureNotasTicketSelect() {
  if (notasTicketSelect && notasTicketSelect.isConnected) return notasTicketSelect;
  if (!fldNotas) return null;

  const sel = document.createElement('select');
  sel.id = 'm-notas-ticket';
  sel.className = fldNotas.className || '';
  sel.style.marginTop = '0.25rem';

  // Opción placeholder
  const opt0 = document.createElement('option');
  opt0.value = '';
  opt0.textContent = '(selecciona una opción)';
  sel.appendChild(opt0);

  // Las 4 opciones requeridas
  TICKET_NOTAS_OPCIONES.forEach(txt => {
    const opt = document.createElement('option');
    opt.value = txt;
    opt.textContent = txt;
    sel.appendChild(opt);
  });

  // Insertar justo después del input de notas
  fldNotas.insertAdjacentElement('afterend', sel);
  sel.style.display = 'none';

  notasTicketSelect = sel;
  return notasTicketSelect;
}

/**
 * Activa / desactiva el modo "TICKET" en el modal:
 * - Si el servicio tiene voucher TICKET → se muestra el <select> y se oculta el input.
 * - Si no → solo se muestra el input normal.
 *
 * Reglas de default:
 * - TICKET + sin nota previa:
 *     - BIG WHEEL (RUEDA GIGANTE) → PEDIR TICKETS EN VENTANILLA
 *     - Otros TICKET → PEDIR TICKETS A CDRA. GENERAL
 */
async function applyNotasTicketMode(destino, actividad, servicioId, notasCrudas) {
  if (!fldNotas) return;

  const rawNota   = (notasCrudas || '').toString();
  const notaTrim  = rawNota.trim();
  const notaUpper = notaTrim.toUpperCase();
  const selNotas  = ensureNotasTicketSelect();

  let esTicket     = false;
  let actNameUpper = (actividad || '').toString().toUpperCase();

  try {
    const svcMaps = await getServiciosMaps(destino || '');
    let pack = null;

    // 1) Preferimos servicioId si viene en la actividad
    if (servicioId && svcMaps.byId.has(servicioId)) {
      pack = svcMaps.byId.get(servicioId);
    } else if (actividad) {
      // 2) Si no, buscamos por nombre normalizado
      const key = K(actividad);
      if (svcMaps.byName.has(key)) {
        pack = svcMaps.byName.get(key);
      }
    }

    if (pack) {
      actNameUpper = (pack.nombre || actNameUpper || '').toString().toUpperCase();
      if (pack.data && typeof pack.data.voucher !== 'undefined') {
        esTicket = (pack.data.voucher || '').toString().toUpperCase() === 'TICKET';
      }
    }
  } catch (_) {
    esTicket = false;
  }

  if (esTicket && selNotas) {
    // Mostrar el select y ocultar el input libre
    fldNotas.style.display = 'none';
    selNotas.style.display = '';

    let selValue;

    if (notaTrim) {
      // Ya había una nota guardada
      if (TICKET_NOTAS_OPCIONES.includes(notaUpper)) {
        selValue = notaUpper;
      } else {
        selValue = 'OTRO';
      }
    } else {
      // Sin nota previa → aplicar DEFAULT según actividad
      if (actNameUpper === 'BIG WHEEL (RUEDA GIGANTE)') {
        selValue = 'PEDIR TICKETS EN VENTANILLA';
      } else {
        selValue = 'PEDIR TICKETS A CDRA. GENERAL';
      }
    }

    selNotas.value = selValue;

    if (selValue === 'OTRO') {
      // Dejamos el texto libre como estaba (posiblemente vacío)
      fldNotas.value = notaTrim;
    } else {
      fldNotas.value = selValue;
    }
  } else {
    // Modo normal: sin select, solo input texto
    fldNotas.style.display = '';
    if (selNotas) selNotas.style.display = 'none';
    fldNotas.value = notaTrim;
  }
}

// —————————————————————————————————
/** 5) openModal(): precarga datos en el modal **/
// —————————————————————————————————
async function openModal(data, isEdit) {
  editData = isEdit ? data : null;
  fldFecha.disabled = !!isEdit;
  document.getElementById("modal-title").textContent = isEdit ? "Editar actividad" : "Nueva actividad";

  const snapG = await getDoc(doc(db,"grupos",selectNum.value));
  const g     = snapG.data()||{};
  const A = parseInt(g.adultos, 10) || 0;
  const E = parseInt(g.estudiantes, 10) || 0;
  const T = (() => {
    const t = parseInt(g.cantidadgrupo, 10);
    return Number.isFinite(t) ? t : (A + E);
  })();
  
  // Datos base del modal
  fldFecha.value    = data.fecha;
  fldHi.value       = data.horaInicio || "07:00";
  fldHf.value       = data.horaFin    || sumarUnaHora(fldHi.value);
  fldAct.value      = data.actividad  || "";
  await prepararCampoActividad("m-actividad", g.destino, g);

  // Notas (texto que venía en la actividad, si existía)
  const notasCrudas = (data.notas || "").toString();

  // Aplica modo "TICKET" (select) o modo normal según el servicio
  await applyNotasTicketMode(
    g.destino || '',
    data.actividad || '',
    data.servicioId || null,
    notasCrudas
  );

  // Además, si el usuario cambia la actividad dentro del modal,
  // volvemos a evaluar si corresponde usar el select de TICKET o no.
  fldAct.onchange = () => {
    applyNotasTicketMode(
      g.destino || '',
      fldAct.value || '',
      editData?.servicioId || null,
      fldNotas.value || ''
    );
  };

  // Pax
  fldAdultos.value     = A;
  fldEstudiantes.value = E;
  fldPax.value         = T;

  // Al cambiar hora inicio, ajustamos hora fin
  fldHi.onchange = () => { fldHf.value = sumarUnaHora(fldHi.value); };

  modalBg.style.display = modal.style.display = "block";
}

// —————————————————————————————————
/** 6) closeModal(): cierra el modal **/
// —————————————————————————————————
function closeModal() {
  modalBg.style.display = modal.style.display = "none";
}

// —————————————————————————————————
/** 7) onSubmitModal(): guarda/actualiza + historial (enlazando servicio) **/
// —————————————————————————————————
async function onSubmitModal(evt) {
  evt.preventDefault();

  const rtHistJobs=[];
  const rtAfterJobs=[];
  const grupoId =
    selectNum.value;

  const fecha =
    fldFecha.value;

  const a =
    parseInt(
      fldAdultos.value,
      10
    ) || 0;

  const e =
    parseInt(
      fldEstudiantes.value,
      10
    ) || 0;

  const pax =
    parseInt(
      fldPax.value,
      10
    ) || 0;

  const snapG =
    await getDoc(
      doc(
        db,
        'grupos',
        grupoId
      )
    );

  const g =
    snapG.data() || {};

  // ==================================================
  // VALIDACIÓN PASAJEROS
  // ==================================================

  const suma =
    a + e;

  if (
    pax !==
    suma
  ) {
    return alert(
      `La suma Adultos (${a}) + Estudiantes (${e}) = ${suma} debe ser igual a Total (${pax}).`
    );
  }

  if (
    a < 0 ||
    e < 0 ||
    pax < 0
  ) {
    return alert(
      "Los valores no pueden ser negativos."
    );
  }

  // ==================================================
  // RESOLVER ACTIVIDAD CONTRA SERVICIOS
  // ==================================================

  const svcMaps =
    await getServiciosMaps(
      g.destino || '',
      g
    );

  const typedUpper =
    (
      fldAct.value ||
      ''
    )
      .trim()
      .toUpperCase();

  const key =
    K(
      typedUpper
    );

  const sv = editData?.actividadManual===true ? null : (svcMaps.byName.get(key) || null);

  // ==================================================
  // NOTAS / TICKETS
  // ==================================================

  let notasValor =
    '';

  if (
    notasTicketSelect &&
    notasTicketSelect.style.display !==
      'none'
  ) {
    const selVal =
      (
        notasTicketSelect.value ||
        ''
      )
        .toString()
        .toUpperCase();

    if (
      selVal ===
      'OTRO'
    ) {
      const libre =
        (
          fldNotas.value ||
          ''
        )
          .trim()
          .toUpperCase();

      notasValor =
        libre ||
        'OTRO';

    } else {
      notasValor =
        selVal;

      fldNotas.value =
        selVal;
    }

  } else {
    notasValor =
      (
        fldNotas.value ||
        ''
      )
        .trim()
        .toUpperCase();
  }

  // ==================================================
  // DATOS BASE
  // ==================================================

  const payloadBase = {
    horaInicio:
      fldHi.value,

    horaFin:
      fldHf.value,

    actividad:
      sv
        ? sv.nombre
        : typedUpper,

    pasajeros:
      pax,

    adultos:
      a,

    estudiantes:
      e,

    notas:
      notasValor,

    servicioId:
      sv
        ? sv.id
        : (
            (K(typedUpper)===K(editData?.actividad) ? editData?.servicioId : null) ||
            null
          ),

    servicioNombre:
      sv
        ? sv.nombre
        : (
            (K(typedUpper)===K(editData?.actividad) ? editData?.servicioNombre : null) ||
            null
          ),

    servicioDestino:
      sv
        ? sv.destino
        : (
            (K(typedUpper)===K(editData?.actividad) ? editData?.servicioDestino : null) ||
            null
          )
  };

  const arr =
    (
      g.itinerario?.[fecha] ||
      []
    ).slice();

  // ==================================================
  // EDITAR ACTIVIDAD
  // ==================================================
  
  if (
    editData
  ) {
    const beforeObj =
      arr[
        editData.idx
      ];
  
    if (
      !beforeObj
    ) {
      return alert(
        "No se encontró la actividad que intentas editar."
      );
    }
  
    // ==================================================
    // CONSERVAR MOTIVO ORIGINAL
    //
    // Si venía rechazada, NO borramos el motivo.
    //
    // La actividad pasa a PENDIENTE porque fue corregida,
    // pero el rechazo original continúa disponible
    // hasta que el revisor entregue el OK.
    // ==================================================
  
    const motivoOriginal =
      (
        beforeObj.revisionMotivoOriginal ||
        beforeObj.revisionObservacion ||
        beforeObj.rechazoMotivo ||
        ''
      )
        .toString()
        .trim();
  
    const {fecha:rtOldDate,idx:rtOldIdx,...rtOriginal}=editData;
    if (rtOldDate!==fecha || rtFingerprint(rtOriginal)!==rtFingerprint(beforeObj)) {
      return alert("La actividad cambió desde que la abriste. Cierra y vuelve a consultar.");
    }
    if (!Object.entries(payloadBase).some(([k,v])=> (beforeObj[k]??null)!==(v??null))) {
      closeModal(); rtToast("Sin cambios que guardar."); return;
    }
    const afterObj = {
      ...beforeObj,
      ...payloadBase,
      ...(K(beforeObj.actividad)!==K(payloadBase.actividad) || String(beforeObj.servicioId||'')!==String(payloadBase.servicioId||'') || K(beforeObj.servicioDestino)!==K(payloadBase.servicioDestino) ? {actividadNombrePersonalizado:''} : {}),
  
      revision:
        'pendiente',
  
      // Texto de estado actual.
      revisionObservacion:
        motivoOriginal,
  
      // Motivo histórico del rechazo.
      revisionMotivoOriginal:
        motivoOriginal,
  
      revisionUsuario:
        auth.currentUser?.email ||
        '',
  
      revisionTimestamp:
        new Date(),
  
      // Compatibilidad con estructura antigua.
      //
      // NO lo eliminamos porque puede ser necesario
      // para reconstruir rechazos antiguos.
      rechazoMotivo:
        motivoOriginal
    };
  
    arr[
      editData.idx
    ] =
      afterObj;
  
    // ==================================================
    // DETECTAR QUÉ CAMBIÓ REALMENTE
    // ==================================================
  
    const cambiosCorreccion =
      obtenerCambiosCorreccionActividad(
        beforeObj,
        afterObj
      );
  
    // ==================================================
    // HISTORIAL
    // ==================================================
  
    rtHistJobs.push([
      'MODIFICAR ACTIVIDAD',
      {
        _group:
          g,
  
        categoria:
          'ITINERARIO',
  
        fecha,
  
        fechaActividad:
          fecha,
  
        idx:
          editData.idx,
  
        actividad:
          afterObj.actividad ||
          beforeObj.actividad ||
          '',
  
        anterior:
          beforeObj.actividad ||
          '',
  
        nuevo:
          afterObj.actividad ||
          '',
  
        estadoAnterior:
          beforeObj.revision ||
          'pendiente',
  
        estadoNuevo:
          'pendiente',
  
        antesObj:
          beforeObj,
  
        despuesObj:
          afterObj,
  
        // NUEVO:
        // queda explícito que esta edición
        // fue una corrección posterior al rechazo.
        esCorreccionRevision:
          (
            beforeObj.revision ===
            'rechazado'
          ) ||
          !!motivoOriginal,
  
        cambiosCorreccion,
  
        path:
          `itinerario.${fecha}[${editData.idx}]`
      }
    ]);
  
    // ==================================================
    // REGISTRAR CORRECCIÓN EN LA ALERTA
    //
    // IMPORTANTE:
    // esto NO resuelve la alerta.
    //
    // Solamente agrega:
    //
    // Corrección 1
    // Corrección 2
    // Corrección 3...
    // ==================================================
  
    if (
      cambiosCorreccion.length
    ) {
      rtAfterJobs.push(()=>registrarCorreccionAlertaRevision(
        grupoId,
        {
          tipo:
            'actividad',
  
          fecha,
  
          idx:
            editData.idx,
  
          // Para alertas antiguas sin idx usamos
          // el nombre ANTERIOR como respaldo.
          actividad:
            beforeObj.actividad ||
            afterObj.actividad ||
            ''
        },
        cambiosCorreccion,true
      ));
    }
  
    // ==================================================
    // MUY IMPORTANTE
    //
    // NO llamamos resolverAlertasRevision().
    //
    // Editar = corregir.
    // Editar NO = aprobar.
    //
    // La alerta continúa activa y queda visualmente como:
    //
    // 🟠 CORREGIDO · PENDIENTE DE OK
    // ==================================================
  
    rtAfterJobs.push(()=>marcarGrupoPendientePorCambio(
      grupoId,
      `Se modificó la actividad "${afterObj.actividad || ''}".`
    ));
  // ==================================================
  // CREAR ACTIVIDAD
  // ==================================================

  } else {
    const newIdx =
      arr.length;

    const afterObj = {
      ...payloadBase,
      rtActividadId:crypto.randomUUID(),

      revision:
        'pendiente'
    };

    arr.push(
      afterObj
    );

    rtHistJobs.push([
      'CREAR ACTIVIDAD',
      {
        _group:
          g,

        categoria:
          'ITINERARIO',

        fecha,

        fechaActividad:
          fecha,

        idx:
          newIdx,

        actividad:
          afterObj.actividad ||
          '',

        anterior:
          '',

        nuevo:
          afterObj.actividad ||
          '',

        estadoAnterior:
          '',

        estadoNuevo:
          'pendiente',

        antesObj:
          null,

        despuesObj:
          afterObj,

        path:
          `itinerario.${fecha}[${newIdx}]`
      }
    ]);

    // Crear contenido nuevo también obliga
    // a revisar nuevamente el grupo.
    rtAfterJobs.push(()=>marcarGrupoPendientePorCambio(
      grupoId,
      `Se agregó la actividad "${afterObj.actividad || ''}".`
    ));
  }

  // ==================================================
  // GUARDAR
  // ==================================================

  await runTransaction(db,async tx=>{
    const ref=doc(db,'grupos',grupoId);
    const fresh=await tx.get(ref);
    if(!fresh.exists()||rtFingerprint(fresh.data().itinerario?.[fecha]||[])!==rtFingerprint(g.itinerario?.[fecha]||[])) throw Error("El día fue modificado por otro usuario. Cierra y vuelve a consultar.");
    for(const [action,extra] of rtHistJobs) await logHist(grupoId,action,{...extra,_tx:tx});
    tx.update(ref,{[`itinerario.${fecha}`]:arr});
  });
  for(const job of rtAfterJobs)try{await job();}catch(err){rtToast("Actividad guardada; revisar estado/alerta: "+err.message,true);}

  await updateEstadoRevisionAndBadge(
    grupoId
  );

  const rtSavedIdx=editData?editData.idx:arr.length-1;
  const rtMessage=(editData?"Actividad actualizada: ":"Actividad añadida: ")+payloadBase.actividad+" · "+payloadBase.horaInicio+" – "+payloadBase.horaFin;
  closeModal();
  await rtRefreshDays([fecha],rtMessage,[[fecha,rtSavedIdx]]);
}
// —————————————————————————————————
// Cierra alertas abiertas de una actividad.
//
// Se usa cuando una actividad rechazada:
// - se corrige/editada
// - sale del estado RECHAZADO
// —————————————————————————————————
async function cerrarAlertasPendientesActividad(
  grupoId,
  fecha,
  actividad
) {
  try {
    const qs = await getDocs(
      collection(
        db,
        'grupos',
        grupoId,
        'alertas'
      )
    );

    const pendientes = qs.docs.filter(d => {
      const a = d.data() || {};

      return (
        !a.visto &&
        a.fecha === fecha &&
        (a.actividad || '') === actividad
      );
    });

    if (!pendientes.length) {
      return;
    }

    await Promise.all(
      pendientes.map(d =>
        updateDoc(
          doc(
            db,
            'grupos',
            grupoId,
            'alertas',
            d.id
          ),
          {
            visto: true,
            leidoPor:
              auth.currentUser?.email || '',
            leidoEn: new Date()
          }
        )
      )
    );
  } catch (e) {
    console.warn(
      'No se pudieron cerrar las alertas:',
      e
    );
  }
}

// ======================================================
// GUARDAR REVISIÓN DE UNA ACTIVIDAD
// ======================================================

async function guardarRevisionActividad(
  grupoId,
  fecha,
  idx,
  nuevoEstado,
  observacion = ''
) {
  nuevoEstado =
    (
      nuevoEstado ||
      'pendiente'
    )
      .toLowerCase();

  observacion =
    (
      observacion ||
      ''
    ).trim();

  if (
    nuevoEstado ===
      'rechazado' &&
    !observacion
  ) {
    alert(
      "Debes escribir la justificación del rechazo."
    );

    return false;
  }

  const ref =
    doc(
      db,
      'grupos',
      grupoId
    );

  const snap =
    await getDoc(ref);

  const g =
    snap.data() || {};

  const arr =
    (
      g.itinerario?.[fecha] ||
      []
    ).slice();

  const beforeObj =
    arr[idx];

  if (
    !beforeObj
  ) {
    alert(
      "No se encontró la actividad."
    );

    return false;
  }

  const oldEstado =
    beforeObj.revision ||
    'pendiente';

  const updated = {
    ...beforeObj,

    revision:
      nuevoEstado,

    revisionObservacion:
      observacion,

    revisionUsuario:
      auth.currentUser?.email ||
      '',

    revisionTimestamp:
      new Date()
  };

  updated.rechazoMotivo =
    nuevoEstado ===
      'rechazado'
      ? observacion
      : '';

  arr[idx] =
    updated;

  // ==================================================
  // GUARDAR ESTADO DE LA ACTIVIDAD
  // ==================================================

  await updateDoc(
    ref,
    {
      [`itinerario.${fecha}`]:
        arr,

      revisionIniciada: true
    }
  );

  // ==================================================
  // HISTORIAL
  // ==================================================

  await logHist(
    grupoId,
    nuevoEstado ===
      'ok'
      ? 'APROBAR ACTIVIDAD'
      : nuevoEstado ===
          'rechazado'
        ? 'RECHAZAR ACTIVIDAD'
        : 'DEJAR ACTIVIDAD PENDIENTE',
    {
      _group:
        g,

      categoria:
        'REVISION',

      tipoRevision:
        'actividad',

      fecha,

      fechaActividad:
        fecha,

      idx,

      actividad:
        updated.actividad ||
        '',

      anterior:
        oldEstado,

      nuevo:
        nuevoEstado,

      estadoAnterior:
        oldEstado,

      estadoNuevo:
        nuevoEstado,

      motivo:
        observacion,

      antesObj:
        beforeObj,

      despuesObj:
        updated,

      path:
        `itinerario.${fecha}[${idx}]`
    }
  );

  // ==================================================
  // ALERTA
  // ==================================================

  if (
    nuevoEstado ===
    'rechazado'
  ) {
    // Si existe un rechazo anterior para ESTA actividad,
    // cerramos solamente la versión anterior.
    await resolverAlertasRevision(
      grupoId,
      {
        tipo:
          'actividad',

        fecha,

        idx,

        actividad:
          beforeObj.actividad ||
          updated.actividad ||
          ''
      },
      'Nueva revisión de la actividad'
    );

    // Creamos el nuevo rechazo.
    await crearAlertaRevision(
      grupoId,
      {
        tipo:
          'actividad',

        fecha,

        idx,

        actividad:
          updated.actividad ||
          '',

        horaInicio:
          updated.horaInicio ||
          '',

        horaFin:
          updated.horaFin ||
          '',

        motivo:
          observacion
      }
    );
    
  } else if (nuevoEstado === 'ok') {
    await resolverAlertasRevision(
      grupoId,
      {
        tipo: 'actividad',
        fecha,
        idx,
        actividad:
          beforeObj.actividad ||
          updated.actividad ||
          ''
      },
      'Actividad revisada y aprobada'
    );
  }

  // Cambiar la revisión inferior deja
  // la revisión general pendiente.
  //
  // NO resuelve la alerta general.
  await marcarGrupoPendientePorCambio(
    grupoId,
    `Cambió la revisión de la actividad "${updated.actividad || ''}".`
  );

  await refreshAlertasCounts(
    grupoId
  );

  return true;
}
// ======================================================
// CONTROLES VISUALES DE REVISIÓN
// ======================================================

function resetRevisionDraft() {
  revisionDraft = {
    grupo: null,
    dias: new Map(),
    actividades: new Map()
  };
}

function keyRevisionActividad(fecha, idx) {
  return `${fecha}__${idx}`;
}

function crearControlesRevision({
  estadoActual,
  observacionActual,
  onChange,
  titulo = 'Revisión'
}) {
  const estado =
    estadoActual ||
    'pendiente';

  const wrapper =
    document.createElement(
      'div'
    );

  wrapper.className =
    `revision-box revision-${estado}`;

  const title =
    document.createElement(
      'strong'
    );

  title.textContent =
    titulo;

  wrapper.appendChild(
    title
  );

  const estados =
    document.createElement(
      'div'
    );

  estados.className =
    'revision-estados';

  const textarea =
    document.createElement(
      'textarea'
    );

  textarea.className =
    'revision-observacion';

  textarea.placeholder =
    'Observación de revisión...';

  textarea.rows =
    2;

  textarea.value =
    observacionActual ||
    '';

  let seleccionado =
    estado;

  function actualizarSeleccion() {
    estados
      .querySelectorAll(
        'button'
      )
      .forEach(btn => {
        btn.classList.remove(
          'activo-pendiente',
          'activo-ok',
          'activo-rechazado'
        );

        if (
          btn.dataset.estado ===
          seleccionado
        ) {
          btn.classList.add(
            `activo-${seleccionado}`
          );
        }
      });

    wrapper.classList.remove(
      'revision-pendiente',
      'revision-ok',
      'revision-rechazado'
    );

    wrapper.classList.add(
      `revision-${seleccionado}`
    );
  }

  function notificarCambio() {
    if (
      typeof onChange ===
      'function'
    ) {
      onChange({
        estado:
          seleccionado,

        observacion:
          textarea.value.trim()
      });
    }
  }

  [
    {
      estado: 'pendiente',
      texto: '🕒',
      title: 'Pendiente'
    },
    {
      estado: 'ok',
      texto: '✅',
      title: 'Aprobado'
    },
    {
      estado: 'rechazado',
      texto: '❌',
      title: 'Rechazado'
    }
  ].forEach(item => {
    const btn =
      document.createElement(
        'button'
      );

    btn.type =
      'button';

    btn.dataset.estado =
      item.estado;

    btn.textContent =
      item.texto;

    btn.title =
      item.title;

    btn.className =
      'revision-icon-btn';

    btn.onclick =
      e => {
        stopAll(e);

        seleccionado =
          item.estado;

        actualizarSeleccion();

        notificarCambio();
      };

    estados.appendChild(
      btn
    );
  });

  textarea.addEventListener(
    'input',
    () => {
      notificarCambio();
    }
  );

  wrapper.appendChild(
    estados
  );

  wrapper.appendChild(
    textarea
  );

  actualizarSeleccion();

  return wrapper;
}

function renderRevisionGrupo(
  grupoId,
  g
) {
  if (!revisionGrupoContainer) {
    return;
  }

  revisionGrupoContainer.innerHTML = '';

  if (!revisionMode) {
    revisionGrupoContainer.style.display = 'none';
    return;
  }

  revisionGrupoContainer.style.display = '';

  const revGuardada =
    getRevisionGrupo(g);

  const draft =
    revisionDraft.grupo;

  const estadoActual =
    draft?.estado ||
    revGuardada.estado;

  const observacionActual =
    draft?.observacion ??
    revGuardada.observacion ??
    '';

  // ==========================================
  // CONTROLES REVISIÓN GENERAL
  // ==========================================
  const controles =
    crearControlesRevision({
      estadoActual,
      observacionActual,

      titulo:
        'REVISIÓN GENERAL DEL ITINERARIO',

      onChange:
        data => {
          revisionDraft.grupo = {
            estado:
              data.estado,

            observacion:
              data.observacion
          };

          actualizarTextoGuardarRevision();
        }
    });

  revisionGrupoContainer.appendChild(
    controles
  );

  // ==========================================
  // BOTÓN ÚNICO DE GUARDADO
  // ==========================================
  const barra =
    document.createElement(
      'div'
    );

  barra.className =
    'revision-guardar-general';

  const btnGuardar =
    document.createElement(
      'button'
    );

  btnGuardar.type =
    'button';

  btnGuardar.id =
    'btnGuardarRevisionCompleta';

  btnGuardar.textContent =
    '💾 Guardar revisión';

  btnGuardar.onclick =
    async e => {
      stopAll(e);

      await guardarRevisionCompleta(
        grupoId
      );
    };

  barra.appendChild(
    btnGuardar
  );

  revisionGrupoContainer.appendChild(
    barra
  );

  actualizarTextoGuardarRevision();
}

function contarCambiosRevisionDraft() {
  let total = 0;

  if (revisionDraft.grupo) {
    total++;
  }

  total +=
    revisionDraft.dias.size;

  total +=
    revisionDraft.actividades.size;

  return total;
}


function actualizarTextoGuardarRevision() {
  const btn =
    document.getElementById(
      'btnGuardarRevisionCompleta'
    );

  if (!btn) {
    return;
  }

  const total =
    contarCambiosRevisionDraft();

  btn.textContent =
    total
      ? `💾 Guardar revisión (${total} cambios)`
      : '💾 Guardar revisión';

  btn.disabled =
    total === 0;
}

async function guardarRevisionCompleta(
  grupoId
) {
  if (!grupoId) {
    return;
  }

  const cambiosActividad = [
    ...revisionDraft.actividades.values()
  ];

  const cambiosDias = [
    ...revisionDraft.dias.entries()
  ];

  const cambioGrupo =
    revisionDraft.grupo;

  const totalCambios =
    cambiosActividad.length +
    cambiosDias.length +
    (
      cambioGrupo
        ? 1
        : 0
    );

  if (!totalCambios) {
    return alert(
      'No hay cambios de revisión para guardar.'
    );
  }

  // ==================================================
  // 1. VALIDACIONES PREVIAS
  // ==================================================

  for (const item of cambiosActividad) {
    const observacion =
      (
        item.observacion ||
        ''
      ).trim();

    if (
      item.estado === 'rechazado' &&
      !observacion
    ) {
      return alert(
        `Debes escribir la justificación del rechazo de:\n\n${item.actividad || 'Actividad'}`
      );
    }
  }

  for (
    const [
      fecha,
      item
    ] of cambiosDias
  ) {
    const observacion =
      (
        item.observacion ||
        ''
      ).trim();

    if (
      item.estado === 'rechazado' &&
      !observacion
    ) {
      return alert(
        `Debes escribir la justificación del rechazo del día ${fecha}.`
      );
    }
  }

  if (
    cambioGrupo?.estado === 'rechazado' &&
    !(
      cambioGrupo.observacion ||
      ''
    ).trim()
  ) {
    return alert(
      'Debes escribir la justificación del rechazo general del itinerario.'
    );
  }

  const btnGuardar =
    document.getElementById(
      'btnGuardarRevisionCompleta'
    );

  if (btnGuardar) {
    btnGuardar.disabled =
      true;

    btnGuardar.textContent =
      'Guardando revisión...';
  }

  try {

    const refGrupo =
      doc(
        db,
        'grupos',
        grupoId
      );

    // ==================================================
    // 2. LEER FIRESTORE UNA SOLA VEZ
    //
    // Antes:
    // cada actividad y cada día volvía a leer el grupo
    // y las alertas.
    //
    // Ahora:
    // grupo + alertas se leen una sola vez.
    // ==================================================

    const [
      snapGrupo,
      snapAlertas
    ] = await Promise.all([
      getDoc(
        refGrupo
      ),

      getDocs(
        collection(
          db,
          'grupos',
          grupoId,
          'alertas'
        )
      )
    ]);

    if (!snapGrupo.exists()) {
      throw new Error(
        'No se encontró el grupo.'
      );
    }

    const g =
      snapGrupo.data() || {};

    const usuario =
      auth.currentUser?.email ||
      '';

    const ahora =
      new Date();

    // ==================================================
    // 3. COPIAS DE TRABAJO EN MEMORIA
    // ==================================================

    const itinerarioTrabajo = {
      ...(g.itinerario || {})
    };

    const revisionDiasTrabajo = {
      ...(g.revisionDias || {})
    };

    // Sólo copiamos los arrays de días que realmente
    // vayamos modificando.
    const fechasActividadModificadas =
      new Set();

    const historialPendiente =
      [];

    const alertasCrear =
      [];

    const alertasResolver =
      new Map();

    const alertasActivasIniciales =
      new Set(
        snapAlertas.docs
          .filter(
            alertaDoc => {
              const alerta =
                alertaDoc.data() ||
                {};
    
              // Modelo nuevo
              if (
                alerta.resuelta !==
                undefined
              ) {
                return (
                  alerta.resuelta !==
                  true
                );
              }
    
              // Compatibilidad con alertas antiguas
              return !alerta.visto;
            }
          )
          .map(
            alertaDoc =>
              alertaDoc.id
          )
      );

    // ==================================================
    // 4. HELPER LOCAL PARA ENCONTRAR ALERTAS
    //
    // Mantiene la misma lógica de
    // resolverAlertasRevision(), pero usamos el snapshot
    // que YA descargamos.
    // ==================================================

    const alertaCoincide =
      (
        alerta,
        filtro
      ) => {

        if (
          alerta.resuelta === true
        ) {
          return false;
        }

        const tipoAlerta =
          alerta.tipo ||
          'actividad';

        if (
          filtro.tipo &&
          tipoAlerta !== filtro.tipo
        ) {
          return false;
        }

        if (
          filtro.fecha &&
          alerta.fecha !== filtro.fecha
        ) {
          return false;
        }

        if (
          filtro.tipo === 'actividad'
        ) {

          if (
            Number.isInteger(
              filtro.idx
            )
          ) {

            if (
              Number.isInteger(
                alerta.idx
              )
            ) {
              if (
                alerta.idx !== filtro.idx
              ) {
                return false;
              }

            } else if (
              filtro.actividad &&
              (
                alerta.actividad ||
                ''
              ) !==
                filtro.actividad
            ) {
              return false;
            }

          } else if (
            filtro.actividad &&
            (
              alerta.actividad ||
              ''
            ) !==
              filtro.actividad
          ) {
            return false;
          }
        }

        return true;
      };


    const programarResolucionAlertas =
      (
        filtro,
        motivo
      ) => {

        snapAlertas.docs.forEach(
          alertaDoc => {

            const alerta =
              alertaDoc.data() ||
              {};

            if (
              !alertaCoincide(
                alerta,
                filtro
              )
            ) {
              return;
            }

            alertasResolver.set(
              alertaDoc.id,
              motivo ||
              'Revisión resuelta'
            );
          }
        );
      };


    const programarNuevaAlerta =
      datos => {

        alertasCrear.push({
          tipo:
            datos.tipo ||
            'actividad',

          fecha:
            datos.fecha ||
            '',

          idx:
            Number.isInteger(
              datos.idx
            )
              ? datos.idx
              : null,

          actividad:
            datos.actividad ||
            '',

          horaInicio:
            datos.horaInicio ||
            '',

          horaFin:
            datos.horaFin ||
            '',

          motivo:
            (
              datos.motivo ||
              ''
            ).trim()
        });
      };


    // ==================================================
    // 5. APLICAR CAMBIOS DE ACTIVIDADES EN MEMORIA
    // ==================================================

    for (
      const item
      of cambiosActividad
    ) {
      const fecha =
        item.fecha;

      const idx =
        Number(item.idx);

      const nuevoEstado =
        (
          item.estado ||
          'pendiente'
        )
          .toString()
          .toLowerCase();

      const observacion =
        (
          item.observacion ||
          ''
        ).trim();

      if (
        !fechasActividadModificadas.has(
          fecha
        )
      ) {
        itinerarioTrabajo[fecha] =
          (
            g.itinerario?.[fecha] ||
            []
          ).map(
            act => ({
              ...act
            })
          );

        fechasActividadModificadas.add(
          fecha
        );
      }

      const arr =
        itinerarioTrabajo[fecha] ||
        [];

      const beforeObj =
        arr[idx];

      if (!beforeObj) {
        throw new Error(
          `No se encontró la actividad ${item.actividad || ''} del día ${fecha}.`
        );
      }

      const oldEstado =
        beforeObj.revision ||
        'pendiente';

      const updated = {
        ...beforeObj,

        revision:
          nuevoEstado,

        revisionObservacion:
          observacion,

        revisionUsuario:
          usuario,

        revisionTimestamp:
          ahora,

        // Compatibilidad con la estructura antigua.
        rechazoMotivo:
          nuevoEstado ===
            'rechazado'
            ? observacion
            : ''
      };

      arr[idx] =
        updated;

      // ----------------------------------------------
      // HISTORIAL
      // ----------------------------------------------

      historialPendiente.push({
        accion:
          nuevoEstado === 'ok'
            ? 'APROBAR ACTIVIDAD'
            : nuevoEstado === 'rechazado'
              ? 'RECHAZAR ACTIVIDAD'
              : 'DEJAR ACTIVIDAD PENDIENTE',

        extra: {
          categoria:
            'REVISION',

          tipoRevision:
            'actividad',

          fecha,

          fechaActividad:
            fecha,

          idx,

          actividad:
            updated.actividad ||
            '',

          anterior:
            oldEstado,

          nuevo:
            nuevoEstado,

          estadoAnterior:
            oldEstado,

          estadoNuevo:
            nuevoEstado,

          motivo:
            observacion,

          antesObj:
            beforeObj,

          despuesObj:
            updated,

          path:
            `itinerario.${fecha}[${idx}]`
        }
      });

      // ----------------------------------------------
      // ALERTA ACTIVIDAD
      // ----------------------------------------------

      const filtroAlerta = {
        tipo:
          'actividad',

        fecha,

        idx,

        actividad:
          updated.actividad ||
          ''
      };

      if (
        nuevoEstado ===
        'rechazado'
      ) {
        // Cierra cualquier versión previa
        // de este mismo rechazo.
        programarResolucionAlertas(
          filtroAlerta,
          'Nueva revisión de actividad'
        );

        programarNuevaAlerta({
          tipo:
            'actividad',

          fecha,

          idx,

          actividad:
            updated.actividad ||
            '',

          horaInicio:
            updated.horaInicio ||
            '',

          horaFin:
            updated.horaFin ||
            '',

          motivo:
            observacion
        });

      } else if (nuevoEstado === 'ok') {
        programarResolucionAlertas(
          filtroAlerta,
          'Actividad revisada y aprobada'
        );
      }
    }


    // ==================================================
    // 6. APLICAR CAMBIOS DE DÍA EN MEMORIA
    // ==================================================

    for (
      const [
        fecha,
        item
      ]
      of cambiosDias
    ) {
      const nuevoEstado =
        (
          item.estado ||
          'pendiente'
        )
          .toString()
          .toLowerCase();

      const observacion =
        (
          item.observacion ||
          ''
        ).trim();

      const anterior =
        getRevisionDia(
          g,
          fecha
        );

      revisionDiasTrabajo[fecha] = {
        estado:
          nuevoEstado,

        observacion,

        usuario,

        timestamp:
          ahora
      };

      historialPendiente.push({
        accion:
          'CAMBIAR REVISION DIA',

        extra: {
          categoria:
            'REVISION',

          fecha,

          fechaActividad:
            fecha,

          tipoRevision:
            'dia',

          anterior:
            anterior.estado,

          nuevo:
            nuevoEstado,

          estadoAnterior:
            anterior.estado,

          estadoNuevo:
            nuevoEstado,

          motivo:
            observacion,

          detalle:
            `Revisión del día ${fecha}`
        }
      });

      const filtroAlerta = {
        tipo:
          'dia',

        fecha
      };

      if (
        nuevoEstado ===
        'rechazado'
      ) {
        programarResolucionAlertas(
          filtroAlerta,
          'Nueva revisión del día'
        );

        programarNuevaAlerta({
          tipo:
            'dia',

          fecha,

          actividad:
            `DÍA ${fecha}`,

          motivo:
            observacion
        });

      } else if (nuevoEstado === 'ok') {
        programarResolucionAlertas(
          filtroAlerta,
          'Día revisado y aprobado'
        );
      }
    }


    // ==================================================
    // 7. REVISIÓN GENERAL
    //
    // Actividades/días modificados invalidan cualquier
    // cierre general anterior.
    //
    // PERO:
    // esto NO resuelve una alerta general.
    // ==================================================

    const hayCambioInferior =
      cambiosActividad.length > 0 ||
      cambiosDias.length > 0;

    const revisionGrupoOriginal =
      getRevisionGrupo(
        g
      );

    let revisionGrupoFinal =
      g.revisionGrupo
        ? {
            ...g.revisionGrupo
          }
        : null;

    let estadoCompatFinal =
      (
        g.estadoRevisionItinerario ||
        'PENDIENTE'
      )
        .toString()
        .toUpperCase();

    let estadoAnteriorGeneral =
      revisionGrupoOriginal.estado;

    let seModificaRevisionGeneral =
      false;

    // ----------------------------------------------
    // Primero simulamos lo mismo que hacía
    // marcarGrupoPendientePorCambio().
    // ----------------------------------------------

    if (
      hayCambioInferior &&
      revisionGrupoOriginal.estado !==
        'pendiente'
    ) {
      revisionGrupoFinal = {
        estado:
          'pendiente',

        observacion:
          'Se modificó una revisión del itinerario y requiere nueva revisión general.',

        usuario,

        timestamp:
          ahora
      };

      estadoCompatFinal =
        'PENDIENTE';

      seModificaRevisionGeneral =
        true;

      historialPendiente.push({
        accion:
          'GRUPO VUELVE A PENDIENTE',

        extra: {
          categoria:
            'REVISION',

          tipoRevision:
            'grupo',

          anterior:
            revisionGrupoOriginal.estado,

          nuevo:
            'pendiente',

          estadoAnterior:
            revisionGrupoOriginal.estado,

          estadoNuevo:
            'pendiente',

          motivo:
            revisionGrupoFinal.observacion
        }
      });

      estadoAnteriorGeneral =
        'pendiente';
    }


    // ==================================================
    // 8. SI HAY REVISIÓN GENERAL EXPLÍCITA,
    // SE APLICA AL FINAL
    // ==================================================

    if (cambioGrupo) {

      const nuevoEstado =
        (
          cambioGrupo.estado ||
          'pendiente'
        )
          .toString()
          .toLowerCase();

      const observacion =
        (
          cambioGrupo.observacion ||
          ''
        ).trim();

      // Construimos el grupo como quedaría finalmente
      // para validar una aprobación.
      const grupoParaValidar = {
        ...g,

        itinerario:
          itinerarioTrabajo,

        revisionDias:
          revisionDiasTrabajo
      };

      if (
        nuevoEstado ===
        'ok'
      ) {
        const validacion =
          validarGrupoPuedeAprobar(
            grupoParaValidar
          );

        if (
          !validacion.ok
        ) {
          throw new Error(
            "No se puede aprobar todavía el itinerario.\n\n" +
            validacion.motivo
          );
        }
      }

      revisionGrupoFinal = {
        estado:
          nuevoEstado,

        observacion,

        usuario,

        timestamp:
          ahora
      };

      estadoCompatFinal =
        nuevoEstado === 'ok'
          ? 'OK'
          : nuevoEstado === 'rechazado'
            ? 'RECHAZADO'
            : 'PENDIENTE';

      seModificaRevisionGeneral =
        true;

      historialPendiente.push({
        accion:
          'CAMBIAR ESTADO REVISION GRUPO',

        extra: {
          categoria:
            'REVISION',

          tipoRevision:
            'grupo',

          anterior:
            estadoAnteriorGeneral,

          nuevo:
            nuevoEstado,

          estadoAnterior:
            estadoAnteriorGeneral,

          estadoNuevo:
            nuevoEstado,

          motivo:
            observacion,

          detalle:
            'Revisión general del itinerario'
        }
      });


      // ----------------------------------------------
      // ALERTA GENERAL
      //
      // IMPORTANTE:
      // solamente se toca porque existe una revisión
      // general EXPLÍCITA.
      //
      // Un cambio de actividad/día por sí solo NO
      // resuelve la alerta general.
      // ----------------------------------------------

      if (
        nuevoEstado ===
        'rechazado'
      ) {
        programarResolucionAlertas(
          {
            tipo:
              'grupo'
          },
          'Nueva revisión general'
        );

        programarNuevaAlerta({
          tipo:
            'grupo',

          actividad:
            'REVISIÓN GENERAL DEL GRUPO',

          motivo:
            observacion
        });

      } else if (nuevoEstado === 'ok') {
        programarResolucionAlertas(
          {
            tipo: 'grupo'
          },
          'Revisión general aprobada'
        );
      }
    }


    // ==================================================
    // 9. ARMAR UNA SOLA ACTUALIZACIÓN DEL GRUPO
    //
    // No escribimos todo el itinerario completo.
    // Sólo las fechas que realmente cambiaron.
    // ==================================================

    const cambiosFirestore =
      {};

    for (
      const fecha
      of fechasActividadModificadas
    ) {
      cambiosFirestore[
        `itinerario.${fecha}`
      ] =
        itinerarioTrabajo[fecha];
    }

    for (
      const [
        fecha
      ]
      of cambiosDias
    ) {
      cambiosFirestore[
        `revisionDias.${fecha}`
      ] =
        revisionDiasTrabajo[fecha];
    }

    if (
      seModificaRevisionGeneral
    ) {
      cambiosFirestore.revisionGrupo =
        revisionGrupoFinal;

      cambiosFirestore.estadoRevisionItinerario =
        estadoCompatFinal;
    }

    if (
      Object.keys(
        cambiosFirestore
      ).length
    ) {
      cambiosFirestore.revisionIniciada = true;

      await updateDoc(
        refGrupo,
        cambiosFirestore
      );
    }


    // ==================================================
    // 10. HISTORIAL + ALERTAS EN PARALELO
    //
    // Aquí sí podemos usar Promise.all porque YA NO
    // estamos haciendo escrituras simultáneas sobre
    // el documento principal del grupo.
    // ==================================================

    const tareas =
      [];

    // ----------------------------------------------
    // HISTORIAL
    // ----------------------------------------------

    historialPendiente.forEach(
      item => {

        tareas.push(
          logHist(
            grupoId,
            item.accion,
            {
              _group:
                g,

              ...item.extra
            }
          )
        );
      }
    );


    // ----------------------------------------------
    // RESOLVER ALERTAS EXISTENTES
    // ----------------------------------------------

    alertasResolver.forEach(
      (
        motivoResolucion,
        alertaId
      ) => {

        tareas.push(
          updateDoc(
            doc(
              db,
              'grupos',
              grupoId,
              'alertas',
              alertaId
            ),
            {
              resuelta:
                true,

              resueltaPor:
                usuario,

              resueltaEn:
                ahora,

              resueltaMotivo:
                motivoResolucion ||
                'Revisión resuelta',

              // Compatibilidad con modelo antiguo
              visto:
                true,

              leidoPor:
                usuario,

              leidoEn:
                ahora
            }
          )
        );
      }
    );


    // ----------------------------------------------
    // CREAR NUEVAS ALERTAS
    // ----------------------------------------------

    alertasCrear.forEach(
      alerta => {

        tareas.push(
          addDoc(
            collection(
              db,
              'grupos',
              grupoId,
              'alertas'
            ),
            {
              tipo:
                alerta.tipo ||
                'actividad',

              fecha:
                alerta.fecha ||
                '',

              idx:
                Number.isInteger(
                  alerta.idx
                )
                  ? alerta.idx
                  : null,

              actividad:
                alerta.actividad ||
                '',

              horaInicio:
                alerta.horaInicio ||
                '',

              horaFin:
                alerta.horaFin ||
                '',

              motivo:
                (
                  alerta.motivo ||
                  ''
                ).trim(),

              creadoPor:
                usuario,

              creadoEn:
                ahora,

              resuelta:
                false,

              resueltaPor:
                '',

              resueltaEn:
                null,

              resueltaMotivo:
                '',

              visto:
                false
            }
          )
        );
      }
    );

    if (
      tareas.length
    ) {
      await Promise.all(
        tareas
      );
    }

    // Retirar de Pendientes las fichas históricas
    // de las alertas resueltas en este guardado.
    if (
      alertasResolver.size
    ) {
      try {
        const grupoActual =
          await getDoc(refGrupo);

        const pendientes =
          grupoActual.data()
            ?.pendientesRechazosHistoricos ||
          [];

        if (
          pendientes.some(
            item =>
              alertasResolver.has(
                item.alertaId
              )
          )
        ) {
          await updateDoc(
            refGrupo,
            {
              pendientesRechazosHistoricos:
                pendientes.filter(
                  item =>
                    !alertasResolver.has(
                      item.alertaId
                    )
                )
            }
          );
        }

      } catch (error) {
        // Las decisiones y alertas ya se guardaron.
        console.warn(
          'La revisión se guardó, pero no se pudo retirar una ficha de Pendientes:',
          error
        );
      }
    }


    // ==================================================
    // 11. TERMINAR — REFRESCO RÁPIDO
    //
    // IMPORTANTE:
    // NO hacemos renderItinerario().
    //
    // La pantalla ya tiene visibles los estados que
    // el usuario seleccionó.
    //
    // Sólo actualizamos:
    // - estado general
    // - badge superior
    // - contador de alertas
    // - botón Guardar revisión
    // ==================================================
    
    
    // --------------------------------------------------
    // CALCULAR ALERTAS ACTIVAS FINALES EN MEMORIA
    // --------------------------------------------------
    
    let activasGrupoFinal =
      alertasActivasIniciales.size;
    
    
    // Alertas existentes que acabamos de resolver.
    alertasResolver.forEach(
      (
        motivo,
        alertaId
      ) => {
    
        if (
          alertasActivasIniciales.has(
            alertaId
          )
        ) {
          activasGrupoFinal--;
        }
      }
    );
    
    
    // Cada nueva alerta creada queda activa.
    activasGrupoFinal +=
      alertasCrear.length;
    
    
    // Seguridad.
    activasGrupoFinal =
      Math.max(
        0,
        activasGrupoFinal
      );
    
    
    // --------------------------------------------------
    // ARMAR REPRESENTACIÓN FINAL DEL GRUPO
    //
    // No consultamos Firestore.
    // Ya sabemos exactamente cómo quedó.
    // --------------------------------------------------
    
    const grupoVisualFinal = {
      ...g,
    
      itinerario:
        itinerarioTrabajo,
    
      revisionDias:
        revisionDiasTrabajo,
    
      revisionGrupo:
        revisionGrupoFinal,
    
      estadoRevisionItinerario:
        estadoCompatFinal
    };
    
    
    // --------------------------------------------------
    // LIMPIAR BORRADOR
    // --------------------------------------------------
    
    resetRevisionDraft();
    
    
    // --------------------------------------------------
    // BADGE SUPERIOR
    // --------------------------------------------------
    
    setEstadoBadge(
      estadoCompatFinal
    );
    
    
    // --------------------------------------------------
    // CONTADOR ALERTAS
    //
    // Sin consultar nuevamente Firebase.
    // --------------------------------------------------
    
    pintarAlertasCountLocal(
      activasGrupoFinal
    );
    
    
    // --------------------------------------------------
    // REVISIÓN GENERAL
    //
    // Ésta sí conviene reconstruir porque una modificación
    // de actividad/día puede haber hecho que el grupo
    // vuelva automáticamente a PENDIENTE.
    //
    // Esto sólo reconstruye el pequeño bloque de revisión
    // general. NO reconstruye todo el itinerario.
    // --------------------------------------------------
    
    renderRevisionGrupo(
      grupoId,
      grupoVisualFinal
    );
    
    
    // --------------------------------------------------
    // BOTÓN GUARDAR
    // --------------------------------------------------
    
    actualizarTextoGuardarRevision();
    
    
    alert(
      'Revisión guardada correctamente.'
    );

  } catch (error) {

    console.error(
      'Error guardando revisión completa:',
      error
    );

    alert(
      'No se pudo completar el guardado de la revisión.\n\n' +
      (
        error?.message ||
        'Revisa la consola.'
      )
    );

    if (btnGuardar) {
      btnGuardar.disabled =
        false;

      actualizarTextoGuardarRevision();
    }
  }
}

// —————————————————————————————————
// Utilidades fecha/hora
// —————————————————————————————————
function normalizarFechaISO(value) {
  if (!value) return "";

  // Si viene como Timestamp de Firebase
  if (value?.toDate && typeof value.toDate === "function") {
    const d = value.toDate();
    return d.toISOString().slice(0, 10);
  }

  // Si viene como Date
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  // Si viene como string
  const txt = String(value).trim();

  // Ya viene bien: YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(txt)) {
    return txt;
  }

  // Si viene como ISO largo: 2026-12-01T00:00:00...
  if (/^\d{4}-\d{2}-\d{2}T/.test(txt)) {
    return txt.slice(0, 10);
  }

  return "";
}

function getDateRange(startStr, endStr) {
  const startISO = normalizarFechaISO(startStr);
  const endISO   = normalizarFechaISO(endStr);

  const out = [];

  if (!startISO || !endISO) return out;

  const [sy, sm, sd] = startISO.split("-").map(Number);
  const [ey, em, ed] = endISO.split("-").map(Number);

  if (!sy || !sm || !sd || !ey || !em || !ed) return out;

  const start = new Date(sy, sm - 1, sd);
  const end   = new Date(ey, em - 1, ed);

  if (end < start) return out;

  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const yyyy = d.getFullYear();
    const mm   = String(d.getMonth() + 1).padStart(2, "0");
    const dd   = String(d.getDate()).padStart(2, "0");
    out.push(`${yyyy}-${mm}-${dd}`);
  }

  return out;
}

function getDiasRelativos(g) {
  const noches = parseInt(
    g.cantidadNoches || g.noches || g.cantidadNochesViaje || 0,
    10
  );

  const dias = parseInt(
    g.cantidadDias || g.dias || g.cantidadDeDias || 0,
    10
  );

  let totalDias = 0;

  if (Number.isFinite(dias) && dias > 0) {
    totalDias = dias;
  } else if (Number.isFinite(noches) && noches > 0) {
    totalDias = noches + 1;
  }

  if (!totalDias) return [];

  return Array.from({ length: totalDias }, (_, i) => `DIA_${i + 1}`);
}

function isFechaReal(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

function sortDiasItinerario(a, b) {
  const aReal = isFechaReal(a);
  const bReal = isFechaReal(b);

  if (aReal && bReal) return new Date(a) - new Date(b);
  if (aReal) return -1;
  if (bReal) return 1;

  const na = parseInt(String(a).replace(/\D/g, ""), 10) || 0;
  const nb = parseInt(String(b).replace(/\D/g, ""), 10) || 0;
  return na - nb;
}

function formatDiaItinerario(key) {
  if (isFechaReal(key)) return formatDateReadable(key);

  const n = parseInt(String(key).replace(/\D/g, ""), 10) || "";
  return `Día ${n} (sin fecha)`;
}

async function convertirDiasRelativosAFechasSiCorresponde(grupoId, g) {
  const IT = g.itinerario || {};
  const keys = Object.keys(IT);

  if (!keys.length) return g.itinerario;

  const tieneDiasRelativos = keys.some(k => String(k).startsWith("DIA_"));
  const tieneFechasReales = keys.some(k => isFechaReal(k));

  // Solo convierte si TODOS los días son relativos.
  // Si ya hay fechas reales, no toca nada para evitar mezclar o perder datos.
  if (!tieneDiasRelativos || tieneFechasReales) return g.itinerario;

  const fechas = getDateRange(g.fechaInicio, g.fechaFin);
  if (!fechas.length) return g.itinerario;

  const diasRelativos = keys.sort(sortDiasItinerario);
  const nuevoItinerario = {};

  fechas.forEach((fechaReal, idx) => {
    const diaRelativo = diasRelativos[idx];
    nuevoItinerario[fechaReal] = IT[diaRelativo] || [];
  });

  await updateDoc(doc(db, "grupos", grupoId), {
    itinerario: nuevoItinerario
  });

  await logHist(grupoId, "CONVERTIR ITINERARIO A FECHAS REALES", {
    _group: g,
    anterior: diasRelativos.join(", "),
    nuevo: fechas.join(", ")
  });

  return nuevoItinerario;
}

function formatDateReadable(isoStr) {
  const [yyyy, mm, dd] = isoStr.split('-').map(Number);
  const d  = new Date(yyyy, mm - 1, dd);
  const wd = d.toLocaleDateString("es-CL", { weekday: "long" });
  const dayName = wd.charAt(0).toUpperCase() + wd.slice(1);
  const ddp = String(dd).padStart(2, '0');
  const mmp = String(mm).padStart(2, '0');
  return `${dayName} ${ddp}/${mmp}`;
}

function sumarUnaHora(hhmm) {
  const [h,m] = (hhmm||'00:00').split(":").map(Number);
  const d = new Date();
  d.setHours((h||0)+1, (m||0));
  return d.toTimeString().slice(0,5);
}

// —————————————————————————————————
/** Plantillas: guardar **/
// —————————————————————————————————
async function guardarPlantilla() {
  const nombre = prompt("Nombre de la plantilla:");
  if (!nombre) return;
  const grupoId = selectNum.value;
  const snapG   = await getDoc(doc(db,'grupos',grupoId));
  const g       = snapG.data()||{};

  // Guardar como objeto por día
  const actividadesPorDia = {};
  const fechas = Object.keys(g.itinerario || {})
    .sort(sortDiasItinerario);
  fechas.forEach((fecha, idx) => {
    actividadesPorDia[`dia${idx+1}`] =
      (g.itinerario[fecha]||[]).map(act => ({
        horaInicio: act.horaInicio,
        horaFin:    act.horaFin,
        actividad:  act.actividad,
        notas:      act.notas
      }));
  });

  await addDoc(collection(db,'plantillasItinerario'), {
    nombre,
    creador:   auth.currentUser.email,
    createdAt: new Date(),
    dias: actividadesPorDia
  });

  await logHist(grupoId, 'GUARDAR PLANTILLA ITINERARIO', {
    _group: g,
    anterior: '',
    nuevo: nombre
  });

  alert("Plantilla guardada");
  await cargarListaPlantillas();
}

// —————————————————————————————————
/** Plantillas: cargar **/
// —————————————————————————————————
async function cargarListaPlantillas() {
  selPlantillas.replaceChildren(new Option("Selecciona una plantilla…",""));
  const snap = await getDocs(collection(db, 'plantillasItinerario'));
  snap.docs.forEach(d => {
    const data = d.data() || {};
    const opt = document.createElement("option");
    opt.value = d.id;
    opt.textContent = data.nombre || d.id;
    selPlantillas.appendChild(opt);
  });
}

async function cargarPlantilla() {
  const tplId = selPlantillas.value;
  const grupoId = selectNum.value;
  const modeSelect = document.getElementById("rt-template-mode");
  const modo = modeSelect?.value || "";
  if (!grupoId) return alert("Selecciona un grupo.");
  if (!["agregar","reemplazar"].includes(modo)) return alert("Selecciona explícitamente AGREGAR o REEMPLAZAR.");
  if (!tplId) return alert("Selecciona una plantilla");

  const [tplSnap, grpSnap] = await Promise.all([
    getDoc(doc(db, 'plantillasItinerario', tplId)),
    getDoc(doc(db, 'grupos', grupoId))
  ]);
  if (!tplSnap.exists()) return alert("Plantilla no encontrada");

  const diasPlantilla = tplSnap.data().dias || {};
  const nombreTpl     = tplSnap.data().nombre || tplId;
  if (!grpSnap.exists()) return alert("Grupo no encontrado.");
  if (selectNum.value !== grupoId) return alert("Cambió el grupo seleccionado. Vuelve a consultar.");
  const g             = grpSnap.data() || {};

  const fechas = Object.keys(g.itinerario || {})
    .sort(sortDiasItinerario);

  const reemplazar = modo === "reemplazar";

  // Conteo anterior
  const countBefore = Object.values(g.itinerario||{}).reduce((acc,arr)=>acc+(arr?.length||0),0);

  const nuevoIt = {};
  if (reemplazar) {
    fechas.forEach((fecha, idx) => {
      const acts = Array.isArray(diasPlantilla[`dia${idx+1}`]) ? diasPlantilla[`dia${idx+1}`] : [];
      nuevoIt[fecha] = acts.map(act => ({
        horaInicio: act.horaInicio,
        horaFin:    act.horaFin,
        actividad:  act.actividad,
        notas:      act.notas,
        pasajeros:   (parseInt(g.adultos,10)||0) + (parseInt(g.estudiantes,10)||0),
        adultos:     parseInt(g.adultos,10) || 0,
        estudiantes: parseInt(g.estudiantes,10) || 0,
        revision:    'pendiente'
      }));
    });
  } else {
    for (const fecha in g.itinerario || {}) {
      nuevoIt[fecha] = (g.itinerario[fecha]||[]).slice();
    }
    fechas.forEach((fecha, idx) => {
      const extras = Array.isArray(diasPlantilla[`dia${idx+1}`]) ? diasPlantilla[`dia${idx+1}`] : [];
      nuevoIt[fecha] = (nuevoIt[fecha]||[]).concat(
        extras.map(act => ({
          horaInicio: act.horaInicio,
          horaFin:    act.horaFin,
          actividad:  act.actividad,
          notas:      act.notas,
          pasajeros:   (parseInt(g.adultos,10)||0) + (parseInt(g.estudiantes,10)||0),
          adultos:     parseInt(g.adultos,10) || 0,
          estudiantes: parseInt(g.estudiantes,10) || 0,
          revision:    'pendiente'
        }))
      );
    });
  }

  // Conteo nuevo
  const countAfter = Object.values(nuevoIt||{}).reduce((acc,arr)=>acc+(arr?.length||0),0);

  const nombreGrupo = g.nombreGrupo || grupoId;
  const detalle = reemplazar
    ? "REEMPLAZARÁ todas las actividades actuales y sus estados de revisión."
    : "AGREGARÁ las actividades de la plantilla a las existentes.";
  if (!confirm(`Grupo: ${g.numeroNegocio || grupoId} · ${nombreGrupo}\nPlantilla: ${nombreTpl}\n\n${detalle}\nActividades: ${countBefore} → ${countAfter}\n\n¿Confirmar carga? Cancelar no guarda ningún cambio.`)) return;
  if (selectNum.value !== grupoId) return alert("Cambió el grupo seleccionado. Vuelve a consultar.");
  await runTransaction(db,async tx=>{
    const ref=doc(db,'grupos',grupoId);
    const fresh=await tx.get(ref);
    if(!fresh.exists()||rtFingerprint(fresh.data().itinerario||{})!==rtFingerprint(g.itinerario||{}))throw Error("El itinerario cambió durante la consulta. Vuelve a abrir Plantillas.");
    await logHist(grupoId,`CARGAR PLANTILLA (${reemplazar?'REEMPLAZAR':'AGREGAR'})`,{
      _group:g,_tx:tx,anterior:`Actividades: ${countBefore}`,nuevo:`Actividades: ${countAfter}`,detalle:`Plantilla: ${nombreTpl}`
    });
    tx.update(ref,{itinerario:nuevoIt});
  });
  if(modeSelect)modeSelect.value="";
  selPlantillas.value="";
  const panel=document.querySelector(".rt-template-panel");
  if(panel)panel.open=false;
  rtToast("Plantilla aplicada al grupo "+(g.numeroNegocio||grupoId)+".");
  await updateEstadoRevisionAndBadge(grupoId, nuevoIt);
  await renderItinerario();
}

// —————————————————————————————————
// Calendario modal
// —————————————————————————————————
document.getElementById("btnAbrirCalendario")
  .addEventListener("click", (e) => {
    stopAll(e);
    const grupoTxt = selectNum.options[selectNum.selectedIndex].text;
    if (!selectNum.value) return alert("Selecciona un grupo");
    const iframe = document.getElementById("iframe-calendario");
    iframe.src = `calendario.html?busqueda=${encodeURIComponent(grupoTxt)}`;
    document.getElementById("modal-calendario").style.display   = "block";
    document.getElementById("modal-backdrop").style.display    = "block";
  });

window.cerrarCalendario = () => {
  document.getElementById("modal-calendario").style.display   = "none";
  document.getElementById("modal-backdrop").style.display    = "none";
  document.getElementById("iframe-calendario").src           = "";
};

// —————————————————————————————————
/** Swap (actividad o día) + historial **/
// —————————————————————————————————
async function handleSwapClick(type, info) {
  // 1) Selección origen
  if (!swapOrigin) {
    swapOrigin = { type, info };
    const fechaKey = (typeof info === 'string') ? info : info.fecha;
    const el = document.querySelector(`[data-fecha="${fechaKey}"]`);
    if (el) el.classList.add("swap-selected");
    return;
  }
  // 2) Debe coincidir el tipo
  if (swapOrigin.type !== type) {
    alert("Debe intercambiar dos elementos del mismo tipo.");
    resetSwap();
    return;
  }

  const grupoId = selectNum.value;
  const snapG   = await getDoc(doc(db,'grupos',grupoId));
  const g       = snapG.data() || {};
  const it      = { ...(g.itinerario || {}) };
  
  if (type === "dia") {
    const f1 = (typeof swapOrigin.info === 'string') ? swapOrigin.info : swapOrigin.info.fecha;
    const f2 = (typeof info === 'string') ? info : info.fecha;

    const antes = { f1, f2, a1Count: (it[f1]||[]).length, a2Count: (it[f2]||[]).length };
    [ it[f1], it[f2] ] = [ it[f2], it[f1] ];

    await updateDoc(doc(db,'grupos',grupoId), { itinerario: it });
    await logHist(grupoId, 'SWAP DIA', {
      _group: g,
      anterior: `${f1} ↔ ${f2} (antes a1:${antes.a1Count} a2:${antes.a2Count})`,
      nuevo:    `${f1} ↔ ${f2} (después a1:${(it[f1]||[]).length} a2:${(it[f2]||[]).length})`
    });
  } else {
    // actividad ↔ actividad
    const { fecha: f1, idx: i1 } = swapOrigin.info;
    const { fecha: f2, idx: i2 } = info;

    const a1 = (it[f1]||[])[i1];
    const a2 = (it[f2]||[])[i2];
    const antesStr = `${a1?.actividad || ''} ↔ ${a2?.actividad || ''}`;

    [ it[f1][i1], it[f2][i2] ] = [ it[f2][i2], it[f1][i1] ];

    const despuesStr = `${it[f1][i1]?.actividad || ''} ↔ ${it[f2][i2]?.actividad || ''}`;

    await updateDoc(doc(db,'grupos',grupoId), { itinerario: it });
    await logHist(grupoId, 'SWAP ACTIVIDAD', {
      _group: g,
      anterior: antesStr,
      nuevo:    despuesStr,
      detalle:  `A: ${f1}[${i1}] ↔ B: ${f2}[${i2}]`,
      antesObj: { A: a1 || null, B: a2 || null },
      despuesObj: { A: it[f1][i1] || null, B: it[f2][i2] || null }
    });
  }
  
  await updateEstadoRevisionAndBadge(grupoId, it);
  const affected = [swapOrigin.info,info].map(x=>typeof x==="string"?x:x.fecha);
  resetSwap();
  await rtRefreshDays(affected,"Intercambio guardado.");
}

function resetSwap() {
  swapOrigin = null;
  document.querySelectorAll(".swap-selected").forEach(el => el.classList.remove("swap-selected"));
}

// —————————————————————————————————
/** Editar fecha base (recalcula el rango) + historial **/
// —————————————————————————————————

// ======================================================
// CANTIDAD OFICIAL DE DÍAS DEL VIAJE
//
// PRIORIDAD:
// 1. cantidadDias / dias / cantidadDeDias
// 2. cantidadNoches / noches / cantidadNochesViaje + 1
// 3. fechaInicio → fechaFin
// 4. largo actual del itinerario como último respaldo
//
// Esto evita que restos antiguos del itinerario
// determinen artificialmente la duración del viaje.
// ======================================================

function getCantidadDiasOficialItinerario(
  g,
  fallbackItinerario = null
) {
  const candidatosDias = [
    g?.cantidadDias,
    g?.dias,
    g?.cantidadDeDias
  ];

  for (const value of candidatosDias) {
    const n =
      parseInt(
        value,
        10
      );

    if (
      Number.isFinite(n) &&
      n > 0
    ) {
      return n;
    }
  }

  const candidatosNoches = [
    g?.cantidadNoches,
    g?.noches,
    g?.cantidadNochesViaje
  ];

  for (const value of candidatosNoches) {
    const n =
      parseInt(
        value,
        10
      );

    if (
      Number.isFinite(n) &&
      n > 0
    ) {
      return n + 1;
    }
  }

  const rangoOficial =
    getDateRange(
      g?.fechaInicio,
      g?.fechaFin
    );

  if (
    rangoOficial.length
  ) {
    return rangoOficial.length;
  }

  const IT =
    fallbackItinerario ||
    g?.itinerario ||
    {};

  const cantidadActual =
    Object.keys(IT)
      .length;

  return Math.max(
    1,
    cantidadActual
  );
}

// ======================================================
// CREAR RANGO DE FECHAS DESDE UN INICIO + CANTIDAD DÍAS
// ======================================================

function crearRangoItinerarioDesdeInicio(
  fechaInicio,
  cantidadDias
) {
  const inicio =
    normalizarFechaISO(
      fechaInicio
    );

  const total =
    parseInt(
      cantidadDias,
      10
    );

  if (
    !inicio ||
    !Number.isFinite(total) ||
    total <= 0
  ) {
    return [];
  }

  const [
    y,
    m,
    d
  ] =
    inicio
      .split('-')
      .map(Number);

  const out =
    [];

  for (
    let i = 0;
    i < total;
    i++
  ) {
    const fecha =
      new Date(
        y,
        m - 1,
        d
      );

    fecha.setDate(
      fecha.getDate() +
      i
    );

    const yyyy =
      fecha.getFullYear();

    const mm =
      String(
        fecha.getMonth() + 1
      ).padStart(
        2,
        '0'
      );

    const dd =
      String(
        fecha.getDate()
      ).padStart(
        2,
        '0'
      );

    out.push(
      `${yyyy}-${mm}-${dd}`
    );
  }

  return out;
}


// ======================================================
// REALINEAR REVISIONES DE DÍA POR POSICIÓN
//
// Ejemplo:
//
// fechasAntes:
// 14/12, 15/12, 16/12...
//
// fechasDespues:
// 05/12, 06/12, 07/12...
//
// revisionDias["15/12"]
// pasa a
// revisionDias["06/12"]
//
// No cambia:
// - estado
// - observación
// - usuario
// - timestamp
// ======================================================

function realinearRevisionDiasPorIndice(
  revisionDiasOriginal,
  fechasAntes,
  fechasDespues
) {
  const originales =
    revisionDiasOriginal &&
    typeof revisionDiasOriginal ===
      'object'
      ? revisionDiasOriginal
      : {};

  const nuevo =
    {};

  const movimientos =
    [];

  const total =
    Math.min(
      fechasAntes.length,
      fechasDespues.length
    );

  for (
    let i = 0;
    i < total;
    i++
  ) {
    const fechaAnterior =
      fechasAntes[i];

    const fechaNueva =
      fechasDespues[i];

    const revision =
      originales[
        fechaAnterior
      ];

    if (!revision) {
      continue;
    }

    nuevo[
      fechaNueva
    ] = {
      ...revision
    };

    movimientos.push({
      dia:
        i + 1,

      fechaAnterior,

      fechaNueva,

      estado:
        revision.estado ||
        'pendiente',

      observacion:
        revision.observacion ||
        revision.motivo ||
        ''
    });
  }

  return {
    revisionDias:
      nuevo,

    movimientos
  };
}


// ======================================================
// REALINEAR ALERTAS EXISTENTES
//
// IMPORTANTE:
// NO resuelve alertas.
// NO crea alertas nuevas.
// NO borra alertas.
//
// Solamente cambia la fecha de la alerta para mantener
// el mismo número de día después del cambio de fechas.
//
// También corrige:
//
// tipo "dia":
// actividad: DÍA 2026-12-15
//
// a:
//
// actividad: DÍA 2026-12-06
// ======================================================

async function realinearAlertasRevisionPorIndice(
  grupoId,
  fechasAntes,
  fechasDespues,
  opciones = {}
) {
  const dryRun =
    opciones.dryRun ===
    true;

  const mapaFechas =
    new Map();

  const total =
    Math.min(
      fechasAntes.length,
      fechasDespues.length
    );

  for (
    let i = 0;
    i < total;
    i++
  ) {
    mapaFechas.set(
      fechasAntes[i],
      fechasDespues[i]
    );
  }

  const snap =
    await getDocs(
      collection(
        db,
        'grupos',
        grupoId,
        'alertas'
      )
    );

  const movimientos =
    [];

  for (
    const alertaDoc
    of snap.docs
  ) {
    const alerta =
      alertaDoc.data() ||
      {};

    const fechaAnterior =
      alerta.fecha ||
      '';

    if (
      !fechaAnterior ||
      !mapaFechas.has(
        fechaAnterior
      )
    ) {
      continue;
    }

    const fechaNueva =
      mapaFechas.get(
        fechaAnterior
      );

    if (
      fechaNueva ===
      fechaAnterior
    ) {
      continue;
    }

    const cambios = {
      fecha:
        fechaNueva
    };

    if (
      (
        alerta.tipo ||
        'actividad'
      ) ===
      'dia'
    ) {
      cambios.actividad =
        `DÍA ${fechaNueva}`;
    }

    movimientos.push({
      alertaId:
        alertaDoc.id,

      tipo:
        alerta.tipo ||
        'actividad',

      fechaAnterior,

      fechaNueva,

      actividad:
        alerta.actividad ||
        '',

      motivo:
        alerta.motivo ||
        '',

      resuelta:
        alerta.resuelta ===
        true
    });

    if (!dryRun) {
      await updateDoc(
        doc(
          db,
          'grupos',
          grupoId,
          'alertas',
          alertaDoc.id
        ),
        cambios
      );
    }
  }

  return movimientos;
}

// ======================================================
// EDITAR FECHA BASE DEL ITINERARIO
//
// REGLA:
//
// Día 1 anterior -> Día 1 nuevo
// Día 2 anterior -> Día 2 nuevo
// Día 3 anterior -> Día 3 nuevo
//
// Se trasladan juntos:
//
// - actividades
// - revisión de actividades
// - revisión del día
// - observación del día
// - alertas de revisión
//
// NO se pierde ninguna observación.
//
// La única revisión que vuelve a PENDIENTE es
// la REVISIÓN GENERAL DEL GRUPO.
// ======================================================

async function handleDateEdit(
  oldFecha
) {
  const nuevaInicio =
    prompt(
      'Nueva fecha de inicio del itinerario (YYYY-MM-DD):',
      oldFecha
    );

  if (!nuevaInicio) {
    return;
  }

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(
      nuevaInicio
    )
  ) {
    return alert(
      'Fecha inválida. Usa formato YYYY-MM-DD.'
    );
  }

  const grupoId =
    selectNum.value;

  if (!grupoId) {
    return alert(
      'Selecciona primero un grupo.'
    );
  }

  const refGrupo =
    doc(
      db,
      'grupos',
      grupoId
    );

  const snapG =
    await getDoc(
      refGrupo
    );

  if (!snapG.exists()) {
    return alert(
      'No se encontró el grupo.'
    );
  }

  const g =
    snapG.data() ||
    {};

  const IT =
    g.itinerario ||
    {};

  const fechasActuales =
    Object.keys(
      IT
    ).sort(
      sortDiasItinerario
    );

  if (!fechasActuales.length) {
    return alert(
      'El grupo no tiene itinerario.'
    );
  }

  // ==================================================
  // DURACIÓN OFICIAL
  // ==================================================

  const cantidadDias =
    getCantidadDiasOficialItinerario(
      g,
      IT
    );

  const nuevoRango =
    crearRangoItinerarioDesdeInicio(
      nuevaInicio,
      cantidadDias
    );

  if (!nuevoRango.length) {
    return alert(
      'No se pudo construir el nuevo rango de fechas.'
    );
  }

  // ==================================================
  // IMPORTANTE
  //
  // En un grupo sano las fechas actuales deberían tener
  // exactamente la duración oficial.
  //
  // Si tiene más días, NO intentamos adivinar:
  // primero debe repararse.
  // ==================================================

  if (
    fechasActuales.length !==
    cantidadDias
  ) {
    return alert(
      `Este itinerario tiene ${fechasActuales.length} días guardados, ` +
      `pero el viaje está configurado con ${cantidadDias} días.\n\n` +
      `Primero debes ejecutar la reparación del itinerario.`
    );
  }

  const continuar =
    confirm(
      `Se cambiarán las fechas del itinerario.\n\n` +

      `${fechasActuales[0]} → ${nuevoRango[0]}\n` +
      `${fechasActuales[fechasActuales.length - 1]} → ` +
      `${nuevoRango[nuevoRango.length - 1]}\n\n` +

      `Las actividades, revisiones, rechazos y observaciones ` +
      `se mantendrán en el mismo NÚMERO DE DÍA.\n\n` +

      `¿Continuar?`
    );

  if (!continuar) {
    return;
  }

  // ==================================================
  // 1. ITINERARIO
  //
  // IMPORTANTE:
  // copiamos las actividades completas.
  //
  // NO tocamos:
  // revision
  // revisionObservacion
  // revisionUsuario
  // revisionTimestamp
  // rechazoMotivo
  //
  // porque la actividad continúa siendo el mismo día
  // lógico del viaje.
  // ==================================================

  const nuevoItinerario =
    {};

  nuevoRango.forEach(
    (
      fechaNueva,
      idx
    ) => {
      const fechaAnterior =
        fechasActuales[
          idx
        ];

      nuevoItinerario[
        fechaNueva
      ] =
        (
          IT[
            fechaAnterior
          ] ||
          []
        ).map(
          act => ({
            ...act
          })
        );
    }
  );

  // ==================================================
  // 2. REVISIONES DE DÍA
  // ==================================================

  const resultadoRevision =
    realinearRevisionDiasPorIndice(
      g.revisionDias ||
        {},
      fechasActuales,
      nuevoRango
    );

  const revisionDiasNueva =
    resultadoRevision.revisionDias;

  // ==================================================
  // 3. REVISIÓN GENERAL
  // ==================================================

  const revisionGeneralAnterior =
    getRevisionGrupo(
      g
    );

  const usuario =
    auth.currentUser?.email ||
    '';

  const ahora =
    new Date();

  const revisionGrupoNueva = {
    estado:
      'pendiente',

    observacion:
      'Las fechas del itinerario fueron modificadas. ' +
      'Las revisiones de días y actividades se conservaron por número de día. ' +
      'Se requiere una nueva aprobación general.',

    usuario,

    timestamp:
      ahora
  };

  // ==================================================
  // 4. GUARDAR GRUPO
  // ==================================================

  const nuevaFechaFin =
    nuevoRango[
      nuevoRango.length - 1
    ];

  await updateDoc(
    refGrupo,
    {
      fechaInicio:
        nuevaInicio,

      fechaFin:
        nuevaFechaFin,

      itinerario:
        nuevoItinerario,

      revisionDias:
        revisionDiasNueva,

      revisionGrupo:
        revisionGrupoNueva,

      estadoRevisionItinerario:
        'PENDIENTE'
    }
  );

  // ==================================================
  // 5. REALINEAR ALERTAS
  //
  // Las alertas continúan con exactamente el mismo:
  //
  // - motivo
  // - estado
  // - correcciones
  // - creadoPor
  // - creadoEn
  //
  // solamente cambia la FECHA.
  // ==================================================

  const movimientosAlertas =
    await realinearAlertasRevisionPorIndice(
      grupoId,
      fechasActuales,
      nuevoRango,
      {
        dryRun:
          false
      }
    );

  // ==================================================
  // 6. HISTORIAL
  // ==================================================

  await logHist(
    grupoId,
    'REALINEAR FECHAS ITINERARIO',
    {
      _group:
        g,

      categoria:
        'FECHAS',

      anterior:
        `${fechasActuales[0]} → ` +
        `${fechasActuales[fechasActuales.length - 1]}`,

      nuevo:
        `${nuevoRango[0]} → ${nuevaFechaFin}`,

      detalle:
        `Se mantuvieron las actividades y revisiones por número de día. ` +
        `Revisiones de día trasladadas: ` +
        `${resultadoRevision.movimientos.length}. ` +
        `Alertas trasladadas: ${movimientosAlertas.length}.`
    }
  );

  if (
    revisionGeneralAnterior.estado !==
    'pendiente'
  ) {
    await logHist(
      grupoId,
      'GRUPO VUELVE A PENDIENTE',
      {
        _group:
          g,

        categoria:
          'REVISION',

        tipoRevision:
          'grupo',

        anterior:
          revisionGeneralAnterior.estado,

        nuevo:
          'pendiente',

        estadoAnterior:
          revisionGeneralAnterior.estado,

        estadoNuevo:
          'pendiente',

        motivo:
          revisionGrupoNueva.observacion
      }
    );
  }

  // ==================================================
  // 7. TERMINAR
  // ==================================================

  resetRevisionDraft();

  resetSwap();

  setEstadoBadge(
    'PENDIENTE'
  );

  await refreshAlertasCounts(
    grupoId
  );

  await renderItinerario();

  alert(
    `Fechas actualizadas correctamente.\n\n` +
    `${nuevoRango[0]} → ${nuevaFechaFin}\n\n` +
    `Las revisiones y observaciones se conservaron por número de día.\n` +
    `La revisión general quedó PENDIENTE.`
  );
}

// —————————————————————————————————
// Rechazar DÍA COMPLETO
//
// La revisión sigue siendo por ACTIVIDAD.
//
// Este botón solamente permite aplicar el mismo rechazo
// a todas las actividades de un día de una sola vez.
// —————————————————————————————————
async function handleApproveDayCompleto(fecha) {
  const grupoId=selectNum.value;
  if(!grupoId||!revisionMode)return;
  if(!confirm("¿Aprobar el día completo y todas sus actividades? Quedará en borrador hasta guardar la revisión."))return;
  const snap=await getDoc(doc(db,"grupos",grupoId));
  if(!snap.exists()||selectNum.value!==grupoId||!revisionMode)return;
  const actividades=snap.data().itinerario?.[fecha];
  if(!Array.isArray(actividades))return;
  revisionDraft.dias.set(fecha,{estado:"ok",observacion:""});
  actividades.forEach((act,idx)=>revisionDraft.actividades.set(keyRevisionActividad(fecha,idx),{fecha,idx,estado:"ok",observacion:"",actividad:act.actividad||"(actividad)"}));
  actualizarTextoGuardarRevision();
  await renderItinerario([fecha]);
  rtToast("Día aprobado en borrador. Guarda la revisión para confirmar.");
}

async function handleRejectDayCompleto(
  fecha
) {
  const grupoId =
    selectNum.value;

  if (!grupoId) {
    return alert(
      "Selecciona un grupo."
    );
  }

  const motivo =
    (
      prompt(
        "Justificación para rechazar el día completo y TODAS sus actividades:",
        ""
      ) ||
      ""
    ).trim();

  if (!motivo) {
    return alert(
      "La justificación es obligatoria."
    );
  }

  const snap =
    await getDoc(
      doc(
        db,
        'grupos',
        grupoId
      )
    );

  const g =
    snap.data() || {};

  const actividades =
    g.itinerario?.[fecha] ||
    [];

  if (!actividades.length) {
    return alert(
      "Este día no tiene actividades."
    );
  }

  // ===============================================
  // EL DÍA TAMBIÉN QUEDA RECHAZADO
  // ===============================================
  revisionDraft.dias.set(
    fecha,
    {
      estado:
        'rechazado',

      observacion:
        motivo
    }
  );

  // ===============================================
  // TODAS SUS ACTIVIDADES QUEDAN RECHAZADAS
  // EN BORRADOR
  // ===============================================
  actividades.forEach(
    (
      act,
      idx
    ) => {
      const key =
        keyRevisionActividad(
          fecha,
          idx
        );

      revisionDraft.actividades.set(
        key,
        {
          fecha,

          idx,

          estado:
            'rechazado',

          observacion:
            motivo,

          actividad:
            act.actividad ||
            '(actividad)'
        }
      );
    }
  );

  actualizarTextoGuardarRevision();

  // Solo vuelve a dibujar usando el borrador.
  // NO guarda todavía en Firestore.
  await renderItinerario();
}
// ===== MIGRACIÓN/UTILIDADES (se mantienen) =====

// Índices de reparación global (sin cambios de lógica principal)
const KNOWN_DESTINOS_REPAIR = ['BRASIL','BARILOCHE','SUR DE CHILE','SUR DE CHILE Y BARILOCHE','NORTE DE CHILE'];

async function buildServiciosIndex(includeAll = true, destinosStr = '') {
  const destinos = includeAll ? KNOWN_DESTINOS_REPAIR :
    (destinosStr ? destinosStr.split(/\s+Y\s+/i).map(s => s.trim().toUpperCase()) : []);
  const byId = new Map(), byName = new Map(), packs = [];
  for (const dest of destinos) {
    try {
      const snap = await getDocs(collection(db, 'ServiciosPorAno', getAnoTarifaItinerario(), 'Destinos', dest, 'Listado'));
      snap.forEach(ds => {
        const id   = ds.id;
        const data = ds.data() || {};
        const visible = ((data.nombre || data.servicio || id) || '').toString();
        const pack = { id, destino: dest, nombre: visible.toUpperCase(), nombreK: K(visible), data };
        byId.set(id, pack);
        byName.set(pack.nombreK, pack);
        byName.set(K(id), pack);
        if (data.servicio) byName.set(K(data.servicio), pack);
        if (Array.isArray(data.aliases)) data.aliases.forEach(a => { const key = K(a); if (key) byName.set(key, pack); });
        packs.push(pack);
      });
    } catch (_) { /* destino inexistente */ }
  }
  return { byId, byName, packs };
}

function fuzzyFindService(packs, rawName) {
  const tgt = K(rawName);
  const tset = new Set(tgt.split(' ').filter(w => w.length > 2));
  let best = null, bestScore = 0, second = 0;
  for (const p of packs) {
    const pset = new Set(p.nombreK.split(' ').filter(w => w.length > 2));
    const inter = [...tset].filter(x => pset.has(x)).length;
    if (!inter) continue;
    const union = new Set([...tset, ...pset]).size || 1;
    const score = inter / union;
    if (score > bestScore) { second = bestScore; bestScore = score; best = p; }
    else if (score > second) { second = score; }
  }
  if (best && (bestScore >= 0.8 || (bestScore >= 0.65 && (bestScore - second) >= 0.2))) return best;
  return null;
}

window.diagnosticarServicios = async function() {
  const out = [];
  const snapG = await getDocs(collection(db, 'grupos'));
  const idx = await buildServiciosIndex(true);

  for (const d of snapG.docs) {
    const g = { id: d.id, ...(d.data() || {}) };
    const it = g.itinerario || {};
    const fechas = Object.keys(it).sort((a,b)=> new Date(a) - new Date(b));
    for (const f of fechas) {
      (it[f] || []).forEach((act, i) => {
        const nameK = K(act.actividad || '');
        const hasId = !!act.servicioId && idx.byId.has(act.servicioId);
        const byNm  = idx.byName.get(nameK);
        if (!hasId && !byNm) {
          out.push({ grupoId: g.id, numeroNegocio: g.numeroNegocio || '', nombreGrupo: g.nombreGrupo || '', fecha: f, idx: i, actividad: act.actividad || '' });
        }
      });
    }
  }
  console.table(out);
  console.log(`Total sin resolver: ${out.length}`);
  return out;
};

window.repararServiciosAntiguos = async function(opts = {}) {
  const dryRun    = (opts.dryRun   !== undefined) ? opts.dryRun   : true;
  const includeAll= (opts.includeAll !== undefined) ? opts.includeAll : true;
  const fuzzy     = (opts.fuzzy    !== undefined) ? opts.fuzzy    : true;

  const idx = await buildServiciosIndex(includeAll);
  const packs = idx.packs;

  const qs = await getDocs(collection(db,'grupos'));
  let gruposProc = 0, gruposMod = 0, actsMod = 0, actsFuzzy = 0, actsNoMatch = 0;

  for (const docG of qs.docs) {
    const g   = { id: docG.id, ...(docG.data() || {}) };
    const it  = g.itinerario || {};
    const fechas = Object.keys(it).sort((a,b)=> new Date(a) - new Date(b));

    let cambiosEnGrupo = false;
    const nuevoIt = {};

    for (const f of fechas) {
      const arr = (it[f] || []);
      const nuevoArr = arr.map(act => {
        const out = { ...act };
        const nameK = K(out.actividad || '');
        if(out.actividadManual===true)return out;

        if (out.servicioId && idx.byId.has(out.servicioId)) {
          const sv = idx.byId.get(out.servicioId);
          const necesita = out.actividad !== sv.nombre || out.servicioNombre !== sv.nombre || out.servicioDestino !== sv.destino;
          if (necesita) { out.actividad = sv.nombre; out.servicioNombre = sv.nombre; out.servicioDestino = sv.destino; cambiosEnGrupo = true; actsMod++; }
          if (!out.revision) out.revision = 'pendiente';
          return out;
        }

        const byName = idx.byName.get(nameK);
        if (byName) {
          if (out.servicioId !== byName.id || out.servicioNombre !== byName.nombre || out.servicioDestino !== byName.destino || out.actividad !== byName.nombre) {
            out.servicioId = byName.id; out.servicioNombre = byName.nombre; out.servicioDestino = byName.destino; out.actividad = byName.nombre;
            cambiosEnGrupo = true; actsMod++;
          }
          if (!out.revision) out.revision = 'pendiente';
          return out;
        }

        if (fuzzy) {
          const guess = fuzzyFindService(packs, out.actividad || '');
          if (guess) {
            out.servicioId = guess.id; out.servicioNombre = guess.nombre; out.servicioDestino = guess.destino; out.actividad = guess.nombre;
            cambiosEnGrupo = true; actsMod++; actsFuzzy++;
            if (!out.revision) out.revision = 'pendiente';
            return out;
          }
        }

        if (!out.revision) out.revision = 'pendiente';
        actsNoMatch++;
        return out;
      });

      nuevoIt[f] = nuevoArr;
    }

    if (!dryRun && cambiosEnGrupo) {
      await updateDoc(doc(db,'grupos',g.id), { itinerario: nuevoIt });
      try {
        await logHist(g.id, 'REPARAR ITINERARIO SERVICIOS', {
          _group: g,
          anterior: '',
          nuevo: 'Se actualizaron actividades automáticamente'
        });
      } catch(_) {}
      gruposMod++;
    }

    gruposProc++;
    if (dryRun && cambiosEnGrupo) console.log(`(DRY) ${g.id} — actividades actualizadas (pendiente de escribir)`);
  }

  console.log(`FIN Reparación — grupos procesados: ${gruposProc}, grupos modificados: ${gruposMod}, acts modificadas: ${actsMod} (fuzzy:${actsFuzzy}), sin match: ${actsNoMatch}, dryRun: ${dryRun}`);
  return { gruposProc, gruposMod, actsMod, actsFuzzy, actsNoMatch, dryRun };
};

// ===========================================================
// APLICAR DEFAULT DE NOTAS PARA SERVICIOS CON VOUCHER "TICKET"
// - Rellena SOLO actividades TICKET que NO tengan nota.
// - BIG WHEEL (RUEDA GIGANTE) → PEDIR TICKETS EN VENTANILLA
// - Otros TICKET → PEDIR TICKETS A CDRA. GENERAL
// - Respeta actividades que ya tienen nota (aunque sea texto libre).
// Uso desde consola:
//   await aplicarNotasDefaultTickets({ dryRun: true  });  // solo muestra
//   await aplicarNotasDefaultTickets({ dryRun: false });  // escribe en Firestore
// ===========================================================
window.aplicarNotasDefaultTickets = async function(opts = {}) {
  const dryRun = (opts.dryRun !== undefined) ? !!opts.dryRun : true;

  const qs = await getDocs(collection(db,'grupos'));
  const gruposDocs = qs.docs;

  let gruposProc  = 0;
  let gruposMod   = 0;
  let actsModTot  = 0;

  for (const d of gruposDocs) {
    const g = { id: d.id, ...(d.data() || {}) };
    const it = g.itinerario || {};
    const fechas = Object.keys(it);
    if (!fechas.length) { gruposProc++; continue; }

    const svcMaps = await getServiciosMaps(g.destino || '', g);
    let cambiosEnGrupo = false;
    let actsModGrupo   = 0;
    const nuevoIt      = {};

    for (const f of fechas) {
      const arr = it[f] || [];
      const nuevoArr = arr.map(act => {
        if (!act) return act;

        // Localizar el servicio en el índice
        let pack = null;
        if (act.servicioId && svcMaps.byId.has(act.servicioId)) {
          pack = svcMaps.byId.get(act.servicioId);
        } else if (act.actividad || act.servicioNombre) {
          const nombreBase = (act.servicioNombre || act.actividad || '').toString();
          const key = K(nombreBase);
          if (svcMaps.byName.has(key)) {
            pack = svcMaps.byName.get(key);
          }
        }

        let esTicket = false;
        if (pack && pack.data && typeof pack.data.voucher !== 'undefined') {
          esTicket = (pack.data.voucher || '').toString().toUpperCase() === 'TICKET';
        }
        if (!esTicket) return act; // no es TICKET → no tocar

        const notaRaw   = (act.notas || '').toString().trim();
        const notaUpper = notaRaw.toUpperCase();

        // Si ya tiene una de las 4 opciones → respetar
        if (notaUpper && TICKET_NOTAS_OPCIONES.includes(notaUpper)) return act;

        // Si tiene otro texto libre → no tocar (solo rellenamos vacíos)
        if (notaUpper) return act;

        // Sin nota → aplicar default según actividad
        const nombreActUpper = ((act.servicioNombre || act.actividad || '') || '')
          .toString()
          .toUpperCase();

        let nuevaNota;
        if (nombreActUpper === 'BIG WHEEL (RUEDA GIGANTE)') {
          nuevaNota = 'PEDIR TICKETS EN VENTANILLA';
        } else {
          nuevaNota = 'PEDIR TICKETS A CDRA. GENERAL';
        }

        const nuevoAct = { ...act, notas: nuevaNota };
        cambiosEnGrupo = true;
        actsModGrupo++;
        actsModTot++;
        return nuevoAct;
      });

      nuevoIt[f] = nuevoArr;
    }

    gruposProc++;

    if (cambiosEnGrupo) {
      console.log(`${dryRun ? '[DRY] ' : '[APLICADO] '}Grupo ${g.id} (${g.numeroNegocio || ''}) — actividades TICKET actualizadas: ${actsModGrupo}`);

      if (!dryRun) {
        await updateDoc(doc(db,'grupos',g.id), { itinerario: nuevoIt });
        try {
          await logHist(g.id, 'APLICAR DEFAULT NOTAS TICKET', {
            _group: g,
            anterior: '',
            nuevo: `Actividades TICKET actualizadas: ${actsModGrupo}`
          });
        } catch (_) {}
        gruposMod++;
      }
    }
  }

  console.log(
    `FIN aplicarNotasDefaultTickets — ` +
    `grupos procesados: ${gruposProc}, grupos modificados: ${gruposMod}, ` +
    `actividades modificadas: ${actsModTot}, dryRun: ${dryRun}`
  );
  return { gruposProc, gruposMod, actsMod: actsModTot, dryRun };
};

// ===== UTILIDAD: Sincronizar TODOS los itinerarios con Servicios (concurrencia limitada) =====
// Ejecuta en consola:  await syncAllItinerariosConServicios(4)
window.syncAllItinerariosConServicios = async function(limit = 4) {
  try {
    const qs = await getDocs(collection(db, 'grupos'));
    const grupos = qs.docs.map(d => ({ id: d.id, ...(d.data() || {}) }));

    let ok = 0, changed = 0, fail = 0;

    async function worker(g) {
      try {
        const svcMaps = await getServiciosMaps(g.destino || '', g);
        const res = await syncItinerarioServicios(g.id, g, svcMaps); // { it, changed }
        ok++; if (res.changed) changed++;

        // Recalcular estado/badge con el itinerario resultante
        try { await updateEstadoRevisionAndBadge(g.id, res.it); } catch(_) {}

        console.log(`✓ ${g.id} — ${(g.nombreGrupo || g.numeroNegocio || '').toString()} ${res.changed ? '— actualizado' : ''}`);
      } catch (e) {
        fail++;
        console.error(`✗ ${g.id}`, e);
      }
    }

    // Concurrencia simple para no saturar Firestore
    const queue = grupos.slice();
    const n = Math.max(1, Math.min(limit, 6));
    const runners = Array.from({ length: n }, async () => {
      while (queue.length) {
        const g = queue.shift();
        await worker(g);
      }
    });

    await Promise.all(runners);
    console.log(`FIN — procesados:${ok}, actualizados:${changed}, errores:${fail}`);
    return { procesados: ok, actualizados: changed, errores: fail };
  } catch (e) {
    console.error('Error en syncAllItinerariosConServicios:', e);
    throw e;
  }
};


/** =========================
 *  HISTORIAL (UI + datos)
 *  ========================= */

/** Formatea timestamp Firestore/Date a 'dd/mm/yyyy HH:MM:ss' */
function fmtTS(ts) {
  try {
    const d = ts?.toDate ? ts.toDate() : (ts instanceof Date ? ts : new Date(ts));
    if (!d || isNaN(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  } catch { return ''; }
}

/** Renderiza la lista del historial */
function renderHistorialList(arr) {
  if (!listHistorial) {
    return;
  }

  if (!arr?.length) {
    listHistorial.innerHTML = `
      <li class="hist-item">
        <div class="meta">
          — Sin eventos —
        </div>
      </li>
    `;

    return;
  }

  // Agrupación por día
  const gruposDia = new Map();

  arr.forEach(h => {
    let d;

    try {
      d =
        h.timestamp?.toDate
          ? h.timestamp.toDate()
          : new Date(
              h.timestamp || 0
            );
    } catch (_) {
      d = null;
    }

    const key =
      d &&
      !Number.isNaN(
        d.getTime()
      )
        ? `${d.getFullYear()}-${String(
            d.getMonth() + 1
          ).padStart(2, '0')}-${String(
            d.getDate()
          ).padStart(2, '0')}`
        : 'SIN_FECHA';

    if (!gruposDia.has(key)) {
      gruposDia.set(
        key,
        []
      );
    }

    gruposDia
      .get(key)
      .push(h);
  });

  function tituloFecha(key) {
    if (key === 'SIN_FECHA') {
      return 'SIN FECHA';
    }

    const [y, m, d] =
      key.split('-')
        .map(Number);

    const fecha =
      new Date(
        y,
        m - 1,
        d
      );

    return fecha
      .toLocaleDateString(
        'es-CL',
        {
          weekday: 'long',
          day: '2-digit',
          month: 'long',
          year: 'numeric'
        }
      )
      .toUpperCase();
  }

  function iconoCategoria(cat) {
    const c =
      (cat || '')
        .toUpperCase();

    if (c === 'REVISION') {
      return '🔎';
    }

    if (c === 'PLANTILLA') {
      return '📋';
    }

    if (c === 'FECHAS') {
      return '📅';
    }

    return '✏️';
  }

  function construirDetalleEvento(h) {
    const bloques = [];

    // Para MODIFICAR ACTIVIDAD y registros antiguos
    // con antesObj/despuesObj mostramos cambios REALES.
    const cambios =
      obtenerCambiosActividadHistorial(
        h.antesObj,
        h.despuesObj
      );

    if (cambios.length) {
      bloques.push(
        cambios.map(c => `
          <div>
            <span class="meta">
              ${c.campo}:
            </span>
            <code>
              ${c.anterior}
            </code>
            →
            <code>
              ${c.nuevo}
            </code>
          </div>
        `).join('')
      );
    } else {
      const anterior =
        (h.anterior ?? '')
          .toString();

      const nuevo =
        (h.nuevo ?? '')
          .toString();

      if (
        anterior ||
        nuevo
      ) {
        bloques.push(`
          <div>
            <span class="meta">
              Cambio:
            </span>
            <code>
              ${anterior || '—'}
            </code>
            →
            <code>
              ${nuevo || '—'}
            </code>
          </div>
        `);
      }
    }

    if (h.motivo) {
      bloques.push(`
        <div>
          <span class="meta">
            Motivo:
          </span>
          ${h.motivo}
        </div>
      `);
    }

    if (
      h.detalle &&
      !cambios.length
    ) {
      bloques.push(`
        <div>
          <span class="meta">
            Detalle:
          </span>
          ${h.detalle}
        </div>
      `);
    }

    return bloques.join('');
  }

  let html = '';

  gruposDia.forEach(
    (items, key) => {

      html += `
        <li
          class="hist-day-title"
          style="
            list-style:none;
            margin:14px 0 6px;
            font-weight:700;
          "
        >
          ${tituloFecha(key)}
        </li>
      `;

      items.forEach(h => {
        const categoria =
          h.categoria ||
          inferirCategoriaHistorial(
            h.accion
          );

        const actividad =
          h.actividad ||
          h.despuesObj?.actividad ||
          h.antesObj?.actividad ||
          '';

        const grupoHtml =
          historialModo === 'general'
            ? `
                <div
                  style="
                    margin-bottom:3px;
                    font-weight:600;
                  "
                >
                  #${h.numeroNegocio || '—'}
                  ·
                  ${(
                    h.nombreGrupo ||
                    ''
                  )
                    .toString()
                    .toUpperCase()}
                </div>
              `
            : '';

        html += `
          <li
            class="hist-item"
            style="
              margin-bottom:10px;
            "
          >
            ${grupoHtml}

            <div class="line1">
              <strong>
                ${iconoCategoria(categoria)}
                ${(h.accion || '')
                  .toString()
                  .toUpperCase()}
              </strong>

              ${
                actividad
                  ? `
                      <span class="meta">
                        · ${actividad}
                      </span>
                    `
                  : ''
              }

              <span class="meta">
                · ${h.usuario || ''}
              </span>

              <span class="meta">
                · ${fmtTS(
                  h.timestamp
                )}
              </span>
            </div>

            <div class="line2">
              ${construirDetalleEvento(h)}

              ${
                h.fechaActividad
                  ? `
                      <div class="meta">
                        Fecha itinerario:
                        ${h.fechaActividad}
                      </div>
                    `
                  : ''
              }
            </div>
          </li>
        `;
      });
    }
  );

  listHistorial.innerHTML =
    html;
}
/** Abre el modal y consulta la colección 'historial' para el grupo actual */
async function openHistorialPanel() {
  const grupoId =
    selectNum?.value;

  if (
    !grupoId ||
    !modalHistorial
  ) {
    return;
  }

  modalHistorial.style.display =
    "block";

  if (modalBg) {
    modalBg.style.display =
      "block";
  }

  document.body.classList.add(
    'modal-open'
  );

  ensureHistorialUI();

  // Cada vez que abrimos desde un grupo,
  // comenzamos mostrando ESE grupo.
  historialModo =
    'grupo';

  await cargarHistorialGrupoActual();
}
  
// —————————————————————————————————
// Construye controles del Historial.
// No requiere cambios en el HTML.
// —————————————————————————————————
function ensureHistorialUI() {
  if (
    historialUIReady ||
    !modalHistorial
  ) {
    return;
  }

  const wrapper =
    document.createElement('div');

  wrapper.className =
    'historial-modos';

  wrapper.style.display =
    'flex';

  wrapper.style.gap =
    '8px';

  wrapper.style.margin =
    '8px 0';

  btnHistGrupoUI =
    document.createElement('button');

  btnHistGrupoUI.type =
    'button';

  btnHistGrupoUI.textContent =
    'Historial del grupo';

  btnHistGeneralUI =
    document.createElement('button');

  btnHistGeneralUI.type =
    'button';

  btnHistGeneralUI.textContent =
    `Historial general ${getAnoViajeOperativoActual()}`;

  wrapper.appendChild(
    btnHistGrupoUI
  );

  wrapper.appendChild(
    btnHistGeneralUI
  );

  encabezadoHistorialUI =
    document.createElement('div');

  encabezadoHistorialUI.className =
    'historial-encabezado';

  encabezadoHistorialUI.style.margin =
    '8px 0 12px';

  encabezadoHistorialUI.style.padding =
    '8px';

  encabezadoHistorialUI.style.border =
    '1px solid #ddd';

  encabezadoHistorialUI.style.borderRadius =
    '6px';

  // Insertar antes del filtro actual.
  if (filtroHistorial) {
    filtroHistorial
      .parentNode
      .insertBefore(
        wrapper,
        filtroHistorial
      );

    filtroHistorial
      .parentNode
      .insertBefore(
        encabezadoHistorialUI,
        filtroHistorial
      );
  } else {
    modalHistorial.appendChild(
      wrapper
    );

    modalHistorial.appendChild(
      encabezadoHistorialUI
    );
  }

  btnHistGrupoUI.onclick =
    async e => {
      stopAll(e);

      historialModo =
        'grupo';

      await cargarHistorialGrupoActual();
    };

  btnHistGeneralUI.onclick =
    async e => {
      stopAll(e);

      historialModo =
        'general';

      await cargarHistorialGeneral();
    };

  historialUIReady = true;
}

/* ===========================================================
   ESTADÍSTICAS DE ITINERARIOS — v1
   - Cálculo de similitud por orden (LCS), set (Jaccard) y meta.
   - Filtros por Año, Destino, Programa, rango de días.
   - Modos: uno vs muchos (base) y pares (top).
   =========================================================== */

/* Helpers UI modal */
function openStatsModal(){
  if (!modalStats) return;
  modalStats.style.display = "block";
  if (bgStats) bgStats.style.display = "block";
  document.body.classList.add("modal-open");
  hydrateStatsFilters().catch(console.warn);
}
function closeStatsModal(){
  if (!modalStats) return;
  modalStats.style.display = "none";
  if (bgStats) bgStats.style.display = "none";
  document.body.classList.remove("modal-open");
}

/* --- Lectura de grupos y armado de opciones --- */
async function getAllGroupsForStats() {
  if (STATS_GROUPS_CACHE) {
    return STATS_GROUPS_CACHE;
  }

  STATS_GROUPS_CACHE =
    await getGruposAnoOperativo();

  return STATS_GROUPS_CACHE;
}

function uniqueSorted(arr){
  return [...new Set(arr.filter(Boolean).map(x=>x.toString()))].sort((a,b)=> (a>b?1:-1));
}

async function hydrateStatsFilters(){
  const grupos = await getAllGroupsForStats();

  // Opciones Año/Destino/Programa
  const anos     = uniqueSorted(grupos.map(g=>g.anoViaje));
  const destinos = uniqueSorted(grupos.map(g=> (g.destino||'').toString().toUpperCase()));
  const programas= uniqueSorted(grupos.map(g=> (g.programa||'').toString().toUpperCase()));

  selAno.innerHTML = `<option value="">(todos)</option>` + anos.map(a=>`<option>${a}</option>`).join('');
  selDestino.innerHTML = `<option value="">(todos)</option>` + destinos.map(d=>`<option>${d}</option>`).join('');
  selPrograma.innerHTML = `<option value="">(todos)</option>` + programas.map(p=>`<option>${p}</option>`).join('');

  // Base (solo dentro del filtro actual básico: por ahora, todos)
  selBaseGrupo.innerHTML = `<option value="">(ninguno)</option>` +
    grupos.map(g=>`<option value="${g.id}">#${g.numeroNegocio||g.id} — ${(g.nombreGrupo||'').toString().toUpperCase()}</option>`).join('');

  // Ajuste rango de días por defecto
  const maxDias = Math.max(...grupos.map(g=> Object.keys(g.itinerario||{}).length || 0), 8);
  inpDiaHasta.value = Math.max(1, maxDias);
  // [CONSENSO-ADD] umbral por defecto si está vacío
  if (inpUmbral && !String(inpUmbral.value).trim()) inpUmbral.value = 0.70;
}

/* --------- Firma de un grupo (secuencias por día + meta) --------- */
function seqFromDayActivities(arr){
  // token preferente: servicioId; fallback a K(actividad)
  const ordered = (arr||[]).slice().sort((a,b)=> (a.horaInicio||'').localeCompare(b.horaInicio||''));
  return ordered.map(a => (a.servicioId || K(a.actividad||'')));
}

async function getFlightsSetForGroup(grupoId){
  // Opcional: estructura de vuelos puede variar; intentar 'vuelos' o 'horarios_publicos'
  const set = new Set();
  try {
    let qs = await getDocs(query(collection(db,'vuelos'), where('grupoId','==',grupoId)));
    if (!qs.empty) {
      qs.forEach(d => {
        const v = d.data()||{};
        const aer = (v.aerolinea || v.airline || '').toString().toUpperCase();
        if (aer) set.add(aer);
      });
      return set;
    }
  } catch(_) {}
  try {
    let qs = await getDocs(query(collection(db,'horarios_publicos'), where('grupoId','==',grupoId)));
    qs.forEach(d=>{
      const v = d.data()||{};
      const aer = (v.aerolinea || v.airline || '').toString().toUpperCase();
      if (aer) set.add(aer);
    });
  } catch(_) {}
  return set;
}

// ===================
// [CONSENSO-REPLACE] buildSignature(grupo)
// ===================
async function buildSignature(grupo){
  // Cache
  if (STATS_SIGS_CACHE.has(grupo.id)) return STATS_SIGS_CACHE.get(grupo.id);

  const it = grupo.itinerario || {};
  const fechas = Object.keys(it).sort(sortDiasItinerario);

  // Secuencias por día (tokens) y sus etiquetas visibles (labels)
  const diasSeq  = [];
  const diasLbls = [];
  for (const f of fechas){
    const arr  = (it[f]||[]).slice().sort((a,b)=> (a.horaInicio||'').localeCompare(b.horaInicio||''));
    const seq  = arr.map(a => (a.servicioId || K(a.actividad||'')));
    const lbls = arr.map(a => ((a.servicioNombre || a.actividad || '').toString().toUpperCase()));
    diasSeq.push(seq);
    diasLbls.push(lbls);
  }

  // Set global de servicios (tokens)
  const setGlobal = new Set();
  diasSeq.forEach(seq => seq.forEach(tok => setGlobal.add(tok)));

  // Hoteles (por viaje completo)
  const dayMap = await buildHotelDayMapForGroup(grupo.id);
  const hotelesSet = new Set();
  for (const iso of Object.keys(dayMap)){
    for (const a of (dayMap[iso]||[])){
      const h  = hotelCache.get(a.hotelId) || {};
      const nm = (h.nombre || '').toString().toUpperCase();
      if (nm) hotelesSet.add(nm);
    }
  }

  // Vuelos (aerolíneas)
  const vuelosSet = await getFlightsSetForGroup(grupo.id);

  const firma = {
    id: grupo.id,
    numeroNegocio: grupo.numeroNegocio || grupo.id,
    nombreGrupo: (grupo.nombreGrupo||'').toString(),
    destino: (grupo.destino||'').toString().toUpperCase(),
    programa: (grupo.programa||'').toString().toUpperCase(),
    coordinador: (grupo.coordinador || grupo.coordinadorNombre || grupo.asignadoCoordinador || '').toString().toUpperCase(),
    diasSeq,                           // Array<Array<token>>
    diasLbls,                          // Array<Array<label>>
    setGlobal,                         // Set<token>
    meta: { hotelesSet, vuelosSet }    // Set<string>, Set<string>
  };

  STATS_SIGS_CACHE.set(grupo.id, firma);
  return firma;
}

/* ------------- Métricas de similitud ------------- */
function jaccard(setA, setB){
  const a = setA || new Set();
  const b = setB || new Set();
  if (!a.size && !b.size) return 1;
  let inter = 0;
  a.forEach(x => { if (b.has(x)) inter++; });
  const union = a.size + b.size - inter;
  return union ? (inter/union) : 0;
}

function lcsLen(a, b){
  const n=a.length, m=b.length;
  if (!n && !m) return 1; // ambos vacíos = máximo parecido
  const dp = Array(n+1).fill(null).map(()=>Array(m+1).fill(0));
  for (let i=1;i<=n;i++){
    for (let j=1;j<=m;j++){
      dp[i][j] = (a[i-1]===b[j-1]) ? dp[i-1][j-1]+1 : Math.max(dp[i-1][j], dp[i][j-1]);
    }
  }
  const denom = Math.max(1, Math.max(n,m));
  return dp[n][m] / denom;
}

function avg(nums){
  if (!nums.length) return 0;
  return nums.reduce((s,x)=>s+x,0)/nums.length;
}

function clamp01(x){ return Math.max(0, Math.min(1, x)); }

function normalizeWeights(wOrden, wSet, wMeta){
  const s = Math.max(1, wOrden + wSet + wMeta);
  return { wO: wOrden/s, wS: wSet/s, wM: wMeta/s };
}

/* Cálculo entre dos firmas */
function computePairSimilarity(sigA, sigB, params){
  const d1 = Math.max(1, parseInt(params.diaDesde||1,10));
  const d2 = Math.max(d1, parseInt(params.diaHasta||999,10));

  const maxIdx = Math.max(sigA.diasSeq.length, sigB.diasSeq.length);
  const from = Math.max(1, Math.min(d1, maxIdx));
  const to   = Math.max(from, Math.min(d2, maxIdx));

  const orderScores = [];
  const setScores   = [];

  for (let day=from; day<=to; day++){
    const i = day-1;
    const sa = sigA.diasSeq[i] || [];
    const sb = sigB.diasSeq[i] || [];
    orderScores.push(lcsLen(sa, sb));
    setScores.push(jaccard(new Set(sa), new Set(sb)));
  }

  const orderAvg = avg(orderScores);
  const setAvg   = avg(setScores);

  // Meta: destino/programa/coordinador + Jaccard de vuelos/hoteles si existen
  const metaPieces = [];
  if (sigA.destino && sigB.destino)   metaPieces.push(sigA.destino===sigB.destino ? 1:0);
  if (sigA.programa && sigB.programa) metaPieces.push(sigA.programa===sigB.programa ? 1:0);
  if (sigA.coordinador && sigB.coordinador) metaPieces.push(sigA.coordinador===sigB.coordinador ? 1:0);
  if (sigA.meta && sigB.meta){
    const hJ = jaccard(sigA.meta.hotelesSet, sigB.meta.hotelesSet);
    const vJ = jaccard(sigA.meta.vuelosSet, sigB.meta.vuelosSet);
    if (!Number.isNaN(hJ)) metaPieces.push(hJ);
    if (!Number.isNaN(vJ)) metaPieces.push(vJ);
  }
  const metaAvg = metaPieces.length ? avg(metaPieces) : 0;

  const { wO, wS, wM } = normalizeWeights(params.wOrden, params.wSet, params.wMeta);
  const finalScore = clamp01(wO*orderAvg + wS*setAvg + wM*metaAvg);

  return {
    pair: [sigA, sigB],
    days: { from, to },
    orderAvg, setAvg, metaAvg,
    finalScore,
    perDay: orderScores.map((o,i)=>({ day: from+i, order:o, set:setScores[i] }))
  };
}

// ===========================================================
// [CONSENSO-ADD] CONSENSO / MODO "ITINERARIO QUE MÁS SE REPITE"
// ===========================================================

/** Construye corpus de etiquetas por token (serviceId o K(actividad)) */
function buildTokenLabelCorpus(sigs){
  const map = new Map(); // token -> Map<label, count>
  for (const sig of sigs){
    const L = sig.diasLbls || [];
    const S = sig.diasSeq  || [];
    for (let i=0;i<Math.max(L.length, S.length);i++){
      const labels = L[i] || [];
      const tokens = S[i] || [];
      const n = Math.min(tokens.length, labels.length);
      for (let j=0;j<n;j++){
        const tok = tokens[j];
        const lab = (labels[j] || String(tok)).toString().toUpperCase();
        if (!map.has(tok)) map.set(tok, new Map());
        const mm = map.get(tok);
        mm.set(lab, (mm.get(lab)||0)+1);
      }
    }
  }
  function best(token){
    const mm = map.get(token);
    if (!mm) return String(token);
    let bestL = '', bestC = -1;
    mm.forEach((c,lab)=>{ if (c>bestC){ bestC=c; bestL=lab; } });
    return bestL || String(token);
  }
  return { map, best };
}

/** Encuentra el medoide: la firma con menor suma de distancias (1-sim) */
function findMedoidSig(sigs, params){
  if (!sigs.length) return { index:-1, sig:null, avgSim:0 };
  let bestIdx = 0, bestSum = Infinity, bestAvg = 0;
  for (let i=0;i<sigs.length;i++){
    let sum = 0;
    for (let j=0;j<sigs.length;j++){
      if (i===j) continue;
      const r = computePairSimilarity(sigs[i], sigs[j], params);
      sum += (1 - r.finalScore);
    }
    if (sum < bestSum){
      bestSum = sum;
      bestIdx = i;
      bestAvg = 1 - (sum / Math.max(1, sigs.length-1));
    }
  }
  return { index: bestIdx, sig: sigs[bestIdx], avgSim: bestAvg };
}

/**
 * Consenso por día, basado en el medoide:
 * Para cada token del día D en el medoide, soporte = (#grupos con ese token en D)/N.
 * Mantiene tokens con soporte >= umbral (0..1). Orden del medoide.
 */
function buildConsensusFromMedoid(medoidSig, sigs, params, umbral, labeler){
  const N = sigs.length;
  const from = Math.max(1, parseInt(params.diaDesde||1,10));
  const to   = Math.max(from, parseInt(params.diaHasta||999,10));

  const days = [];
  for (let day=from; day<=to; day++){
    const i = day-1;
    const baseSeq = medoidSig.diasSeq[i] || [];
    const baseOrder = baseSeq.slice();
    const baseSet = new Set(baseSeq);

    // Conteo de soporte por token del medoide
    const supportMap = new Map(); // token -> count
    baseSet.forEach(tok => supportMap.set(tok, 0));
    for (const s of sigs){
      const sSet = new Set((s.diasSeq[i] || []));
      supportMap.forEach((cnt, tok)=>{
        if (sSet.has(tok)) supportMap.set(tok, cnt+1);
      });
    }

    // Filtrar por umbral y etiquetar con la mejor etiqueta
    const chosen = [];
    const supportArr = [];
    const labelArr = [];
    baseOrder.forEach(tok=>{
      const cnt = supportMap.get(tok)||0;
      const frac = cnt / N;
      if (frac >= umbral){
        chosen.push(tok);
        supportArr.push(frac);
        labelArr.push(labeler.best(tok));
      }
    });

    days.push({
      day,
      tokens: chosen,
      labels: labelArr,
      support: supportArr   // fracciones 0..1 por cada token en 'labels'
    });
  }

  // Cobertura global: promedio del soporte medio por día
  const dayMeans = days.map(d => d.support.length ? d.support.reduce((a,x)=>a+x,0)/d.support.length : 0);
  const coverage = dayMeans.length ? dayMeans.reduce((a,x)=>a+x,0)/dayMeans.length : 0;

  return { days, coverage, N, from, to, umbral };
}

/* Filtro de grupos */
function filterGroupsForStats(grupos, f){
  return grupos.filter(g=>{
    if (f.ano && String(g.anoViaje||'') !== String(f.ano)) return false;
    if (f.dest && (g.destino||'').toString().toUpperCase() !== f.dest) return false;
    if (f.prog && (g.programa||'').toString().toUpperCase() !== f.prog) return false;
    return true;
  });
}

/* Render UI */
function renderKPIs(info){
  const pills = [
    `Grupos: ${info.count}`,
    `Días: ${info.from}–${info.to}`,
    `Pesos → Orden:${Math.round(info.wO*100)}% Set:${Math.round(info.wS*100)}% Meta:${Math.round(info.wM*100)}%`
  ];
  kpisDiv.innerHTML = pills.map(t=>`<span class="pill">${t}</span>`).join('');
}

function renderResultsTable(rows, mode){
  STATS_LAST_CONSENSUS = null; // ← limpia consenso previo si se muestran pares/base
  STATS_LAST_ROWS = rows || [];
  btnExportCSV.disabled = !rows?.length;

  if (!rows?.length){
    resultsDiv.innerHTML = `<p>— Sin resultados —</p>`;
    detailDiv.innerHTML = '';
    return;
  }

  const thPair = (mode==='pares') ? 'Grupo A ↔ Grupo B' : 'Base ↔ Grupo';
  resultsDiv.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>${thPair}</th>
          <th>Score</th>
          <th>Orden</th>
          <th>Set</th>
          <th>Meta</th>
          <th>Acción</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((r,i)=>`
          <tr>
            <td>${i+1}</td>
            <td>
              <span class="badge">#${r.a.numeroNegocio}</span> ${(r.a.nombreGrupo||'').toUpperCase()} 
              &nbsp;↔&nbsp; 
              <span class="badge">#${r.b.numeroNegocio}</span> ${(r.b.nombreGrupo||'').toUpperCase()}
            </td>
            <td class="score">${(r.final*100).toFixed(1)}%</td>
            <td>${(r.order*100).toFixed(0)}%</td>
            <td>${(r.set*100).toFixed(0)}%</td>
            <td>${(r.meta*100).toFixed(0)}%</td>
            <td><button data-i="${i}" class="btnVerDetalle">Ver</button></td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  resultsDiv.querySelectorAll('.btnVerDetalle').forEach(btn=>{
    btn.onclick = (e)=>{
      const i = parseInt(btn.getAttribute('data-i'),10);
      showPairDetail(rows[i]);
    };
  });

  // Render del primer detalle por conveniencia
  showPairDetail(rows[0]);
}

function showPairDetail(row){
  if (!row){
    detailDiv.innerHTML = '';
    return;
  }
  const a = row.a, b=row.b;
  const pd = row.perDay || [];
  const daysHtml = pd.map(x=>{
    const seqA = (a.sig.diasSeq[x.day-1] || []).join(' · ') || '(sin actividades)';
    const seqB = (b.sig.diasSeq[x.day-1] || []).join(' · ') || '(sin actividades)';
    return `
      <div class="day">
        <div><strong>Día ${x.day}</strong> — Orden: ${(x.order*100).toFixed(0)}% · Set: ${(x.set*100).toFixed(0)}%</div>
        <div><span class="badge">A</span> <code>${seqA}</code></div>
        <div><span class="badge">B</span> <code>${seqB}</code></div>
      </div>
    `;
  }).join('');
  detailDiv.innerHTML = `
    <h4>Detalle</h4>
    <p><b>#${a.numeroNegocio}</b> ${(a.nombreGrupo||'').toUpperCase()} ↔ 
       <b>#${b.numeroNegocio}</b> ${(b.nombreGrupo||'').toUpperCase()}</p>
    <p>Score ${(row.final*100).toFixed(1)}% 
       — Orden ${(row.order*100).toFixed(0)}% 
       — Set ${(row.set*100).toFixed(0)}% 
       — Meta ${(row.meta*100).toFixed(0)}%</p>
    ${daysHtml}
  `;
}

/* Export CSV — ranking (base/pares) y, si existe, también PLANTILLA-CONSENSO */
function exportStatsCSV(){
  const haveRanking = STATS_LAST_ROWS && STATS_LAST_ROWS.length;
  const haveCons    = !!STATS_LAST_CONSENSUS;

  if (!haveRanking && !haveCons){
    alert('— No hay datos para exportar —');
    return;
  }

  // Helper para descargar
  function downloadCSV(text, filename){
    const blob = new Blob([text], { type:'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // 1) Export CONSENSO (si existe): un archivo con los días/actividades + metadatos
  if (haveCons){
    const C = STATS_LAST_CONSENSUS;
    const linesC = [];
    linesC.push('tipo,valor');
    linesC.push(`medoide_numero,${C.head.medoidNum}`);
    linesC.push(`medoide_nombre,"${(C.head.medoidNombre||'').replace(/"/g,'""')}"`);
    linesC.push(`grupos_analizados,${C.head.N}`);
    linesC.push(`umbral,${Math.round(C.head.umbral*100)}%`);
    linesC.push(`cobertura_promedio,${Math.round(C.head.coverage*100)}%`);
    linesC.push(`rango_dias,${C.head.from}-${C.head.to}`);
    linesC.push('');
    linesC.push('dia,orden,label,soporte_pct');

    (C.days||[]).forEach(d=>{
      if (!d.labels?.length){
        linesC.push(`${d.day},,,""`);
      } else {
        d.labels.forEach((lab,idx)=>{
          const pct = (d.support[idx]*100).toFixed(0);
          linesC.push(`${d.day},${idx+1},"${(lab||'').replace(/"/g,'""')}",${pct}%`);
        });
      }
    });

    downloadCSV(linesC.join('\n'), 'consenso_itinerarios.csv');
  }

  // 2) Export RANKING (si existe): como antes
  if (haveRanking){
    const headers = ['rank','A_numero','A_nombre','B_numero','B_nombre','score','orden','set','meta','dias_from','dias_to'];
    const lines = [headers.join(',')];
    STATS_LAST_ROWS.forEach((r,i)=>{
      lines.push([
        i+1,
        r.a.numeroNegocio, `"${(r.a.nombreGrupo||'').replace(/"/g,'""')}"`,
        r.b.numeroNegocio, `"${(r.b.nombreGrupo||'').replace(/"/g,'""')}"`,
        (r.final*100).toFixed(1),
        (r.order*100).toFixed(0),
        (r.set*100).toFixed(0),
        (r.meta*100).toFixed(0),
        r.days.from, r.days.to
      ].join(','));
    });
    downloadCSV(lines.join('\n'), 'estadisticas_itinerarios.csv');
  }
}

/* Run */
async function runStats(){
  resultsDiv.innerHTML = 'Calculando…';
  detailDiv.innerHTML = '';
  kpisDiv.innerHTML = '';

  const gruposAll = await getAllGroupsForStats();
  const f = {
    ano: (selAno?.value||'').trim(),
    dest: (selDestino?.value||'').trim().toUpperCase(),
    prog: (selPrograma?.value||'').trim().toUpperCase()
  };
  const candidatos = filterGroupsForStats(gruposAll, f);
  if (!candidatos.length){
    resultsDiv.innerHTML = '— No hay grupos que cumplan los filtros —';
    return;
  }

  const diaDesde = Math.max(1, parseInt(inpDiaDesde.value||1,10));
  const diaHasta = Math.max(diaDesde, parseInt(inpDiaHasta.value||999,10));

  const wOrden = Math.max(0, parseInt(rngWOrden.value||60,10));
  const wSet   = Math.max(0, parseInt(rngWSet.value||30,10));
  const wMeta  = Math.max(0, parseInt(rngWMeta.value||10,10));
  const weights = { wOrden, wSet, wMeta };
  const normW = normalizeWeights(wOrden,wSet,wMeta);

  renderKPIs({ count: candidatos.length, from: diaDesde, to: diaHasta, ...normW });

  // Construye firmas
  const sigs = [];
  for (const g of candidatos){
    sigs.push(await buildSignature(g));
  }

  const baseId = (selBaseGrupo?.value||'').trim();
  let rows = [];

  if (baseId){
    const base = sigs.find(s => s.id===baseId);
    if (!base){
      resultsDiv.innerHTML = '— El grupo base no está dentro del filtro actual —';
      return;
    }
    const others = sigs.filter(s => s.id!==baseId);
    for (const other of others){
      const res = computePairSimilarity(base, other, { diaDesde, diaHasta, ...weights });
      rows.push({
        a:{ numeroNegocio: base.numeroNegocio, nombreGrupo: base.nombreGrupo, sig: base },
        b:{ numeroNegocio: other.numeroNegocio, nombreGrupo: other.nombreGrupo, sig: other },
        order: res.orderAvg, set: res.setAvg, meta: res.metaAvg, final: res.finalScore, days: res.days, perDay: res.perDay
      });
    }
    rows.sort((x,y)=> y.final - x.final);
    rows = rows.slice(0, 50);
    renderResultsTable(rows, 'base');
    return;
  }

  // Pares (si está marcado)
  if (chkPares?.checked){
    const MAX = 150; // seguridad
    if (sigs.length > MAX){
      resultsDiv.innerHTML = `Demasiados grupos (${sigs.length}). Reduce filtros o desmarca "pares". (Límite ${MAX})`;
      return;
    }
    for (let i=0;i<sigs.length;i++){
      for (let j=i+1;j<sigs.length;j++){
        const A = sigs[i], B=sigs[j];
        const res = computePairSimilarity(A, B, { diaDesde, diaHasta, ...weights });
        rows.push({
          a:{ numeroNegocio: A.numeroNegocio, nombreGrupo: A.nombreGrupo, sig:A },
          b:{ numeroNegocio: B.numeroNegocio, nombreGrupo: B.nombreGrupo, sig:B },
          order: res.orderAvg, set: res.setAvg, meta: res.metaAvg, final: res.finalScore, days: res.days, perDay: res.perDay
        });
      }
    }
    rows.sort((x,y)=> y.final - x.final);
    rows = rows.slice(0, 50);
    renderResultsTable(rows, 'pares');
    return;
  }

  // ===================
  // [CONSENSO-REPLACE] Modo CONSENSO (itinerario que más se repite)
  // ===================
  
  // Si no hay base ni pares: calculamos el medoide y el consenso
  const umbral = Math.max(0, Math.min(1, parseFloat(String(inpUmbral?.value||'0.70')) || 0.70));
  
  // 1) Etiquetador: corpus para mostrar nombres legibles por token
  const labelCorpus = buildTokenLabelCorpus(sigs);
  
  // 2) Medoide en el rango y con los pesos
  const med = findMedoidSig(sigs, { diaDesde, diaHasta, ...weights });
  
  // 3) Plantilla-consenso (actividades que están en ≥ umbral de grupos por día)
  const consenso = buildConsensusFromMedoid(med.sig, sigs, { diaDesde, diaHasta, ...weights }, umbral, labelCorpus);
  
  // 4) Render cabecera + plantilla por día
  const baseInfo = {
    numero: med.sig?.numeroNegocio || '—',
    nombre: (med.sig?.nombreGrupo || '').toString().toUpperCase()
  };
  
  const headHtml = `
    <div class="consensus-box">
      <h3>Itinerario más representativo (Medoide)</h3>
      <p><b>#${baseInfo.numero}</b> ${baseInfo.nombre}</p>
      <p>Cobertura promedio ≥ ${Math.round(consenso.umbral*100)}%: <b>${Math.round(consenso.coverage*100)}%</b> 
         · Grupos analizados: <b>${consenso.N}</b> · Días: <b>${consenso.from}–${consenso.to}</b></p>
    </div>
  `;
  
  const daysHtml = consenso.days.map(d=>{
    if (!d.labels.length){
      return `<div class="day"><strong>Día ${d.day}:</strong> <em>(sin consenso suficiente)</em></div>`;
    }
    const line = d.labels.map((lab,i)=> `${lab} <span class="meta">(${Math.round(d.support[i]*100)}%)</span>`).join(' · ');
    return `<div class="day"><strong>Día ${d.day}:</strong> ${line}</div>`;
  }).join('');
  
  resultsDiv.innerHTML = headHtml + daysHtml;
  
  // 5) Ranking de grupos más parecidos al medoide (y cuántos superan el umbral)
  rows.length = 0; // reutiliza la 'rows' ya declarada arriba en runStats()
  for (const other of sigs){
    if (other.id === med.sig.id) continue;
    const r = computePairSimilarity(med.sig, other, { diaDesde, diaHasta, ...weights });
    rows.push({
      a:{ numeroNegocio: med.sig.numeroNegocio, nombreGrupo: med.sig.nombreGrupo, sig: med.sig },
      b:{ numeroNegocio: other.numeroNegocio,   nombreGrupo: other.nombreGrupo,   sig: other   },
      order: r.orderAvg, set: r.setAvg, meta: r.metaAvg, final: r.finalScore, days: r.days, perDay: r.perDay
    });
  }
  rows.sort((x,y)=> y.final - x.final);
  
  // 6) Estado para exportación
  STATS_LAST_ROWS = rows.slice(0, 50);  // ranking (para CSV)
  STATS_LAST_CONSENSUS = {
    head: {
      medoidNum: baseInfo.numero,
      medoidNombre: baseInfo.nombre,
      N: consenso.N,
      umbral: consenso.umbral,
      coverage: consenso.coverage,
      from: consenso.from,
      to: consenso.to
    },
    days: consenso.days  // [{ day, labels[], support[] }]
  };
  if (btnExportCSV) btnExportCSV.disabled = false;
  
  // 7) Render detalle compacto
  const sobreUmbral = rows.filter(r => r.final >= umbral);
  const listaSobre = sobreUmbral.map(r => `#${r.b.numeroNegocio} ${(r.b.nombreGrupo||'').toUpperCase()} — ${(r.final*100).toFixed(0)}%`).join('<br>');
  
  detailDiv.innerHTML = `
    <h4>Más parecidos al medoide</h4>
    <p><small>Grupos con similitud ≥ ${Math.round(umbral*100)}%: <b>${sobreUmbral.length}</b></small></p>
    ${sobreUmbral.length ? `<div class="box">${listaSobre}</div>` : ``}
    <table>
      <thead><tr><th>#</th><th>Grupo</th><th>Score</th><th>Orden</th><th>Set</th><th>Meta</th></tr></thead>
      <tbody>
        ${rows.slice(0, 10).map((r,i)=>`
          <tr>
            <td>${i+1}</td>
            <td><span class="badge">#${r.b.numeroNegocio}</span> ${(r.b.nombreGrupo||'').toUpperCase()}</td>
            <td class="score">${(r.final*100).toFixed(1)}%</td>
            <td>${(r.order*100).toFixed(0)}%</td>
            <td>${(r.set*100).toFixed(0)}%</td>
            <td>${(r.meta*100).toFixed(0)}%</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
  }

  async function cargarHistorialGrupoActual() {
  const grupoId =
    selectNum?.value;

  if (!grupoId) {
    return;
  }

  if (listHistorial) {
    listHistorial.innerHTML =
      `<li class="hist-item">
        <div class="meta">
          Cargando…
        </div>
      </li>`;
  }

  const grupoSnap =
    await getDoc(
      doc(
        db,
        'grupos',
        grupoId
      )
    );

  const g =
    grupoSnap.data() || {};

  if (encabezadoHistorialUI) {
    encabezadoHistorialUI.innerHTML = `
      <strong>
        #${g.numeroNegocio || grupoId}
        ·
        ${(
          g.nombreGrupo || ''
        )
          .toString()
          .toUpperCase()}
      </strong>

      <div>
        Año:
        ${g.anoViaje || '—'}
        · Estado revisión:
        <b>
          ${
            g.estadoRevisionItinerario ||
            'PENDIENTE'
          }
        </b>
      </div>
    `;
  }

  const qs = await getDocs(
    query(
      collection(
        db,
        'historial'
      ),
      where(
        'grupoId',
        '==',
        grupoId
      )
    )
  );

  historialCache =
    qs.docs
      .map(d => ({
        id: d.id,
        ...d.data()
      }))
      .sort(
        ordenarHistorialDesc
      );

  if (filtroHistorial) {
    filtroHistorial.value =
      '';
  }

  renderHistorialList(
    historialCache
  );
}

  function ordenarHistorialDesc(a, b) {
  const getTime = value => {
    try {
      const d =
        value?.toDate
          ? value.toDate()
          : new Date(
              value || 0
            );

      return Number.isNaN(
        d.getTime()
      )
        ? 0
        : d.getTime();

    } catch (_) {
      return 0;
    }
  };

  return (
    getTime(b.timestamp) -
    getTime(a.timestamp)
  );
}

async function cargarHistorialGeneral() {
  const ano =
    getAnoViajeOperativoActual();

  if (listHistorial) {
    listHistorial.innerHTML = `
      <li class="hist-item">
        <div class="meta">
          Cargando historial general ${ano}…
        </div>
      </li>
    `;
  }

  if (encabezadoHistorialUI) {
    encabezadoHistorialUI.innerHTML = `
      <strong>
        HISTORIAL GENERAL ${ano}
      </strong>

      <div>
        Todos los grupos del año operativo vigente.
      </div>
    `;
  }

  try {
    const [snapNumero, snapTexto] =
      await Promise.all([
        getDocs(
          query(
            collection(
              db,
              'historial'
            ),
            where(
              'anoViaje',
              '==',
              ano
            )
          )
        ),

        getDocs(
          query(
            collection(
              db,
              'historial'
            ),
            where(
              'anoViaje',
              '==',
              String(ano)
            )
          )
        )
      ]);

    const map =
      new Map();

    [
      ...snapNumero.docs,
      ...snapTexto.docs
    ].forEach(d => {
      map.set(
        d.id,
        {
          id: d.id,
          ...d.data()
        }
      );
    });

    historialGeneralCache =
      [...map.values()]
        .sort(
          ordenarHistorialDesc
        );

    if (filtroHistorial) {
      filtroHistorial.value =
        '';
    }

    renderHistorialList(
      historialGeneralCache
    );

  } catch (e) {
    console.warn(
      'Error cargando historial general:',
      e
    );

    if (listHistorial) {
      listHistorial.innerHTML = `
        <li class="hist-item">
          Error al cargar el historial general.
        </li>
      `;
    }
  }
}

  // ==========================================================
// MIGRACIÓN HISTORIAL EXISTENTE
//
// NO elimina ni reemplaza eventos.
// Solo completa metadatos faltantes:
//
// - grupoId
// - numeroNegocio
// - nombreGrupo
// - anoViaje
// - categoria
// - actividad
// - fechaActividad
// - estadoAnterior
// - estadoNuevo
//
// Uso:
//
// PRUEBA:
// await normalizarHistorialItinerario({ dryRun:true })
//
// APLICAR:
// await normalizarHistorialItinerario({ dryRun:false })
// ==========================================================
window.normalizarHistorialItinerario =
async function(opts = {}) {
  const dryRun =
    opts.dryRun !== undefined
      ? !!opts.dryRun
      : true;

  const gruposSnap =
    await getDocs(
      collection(db, 'grupos')
    );

  const byId =
    new Map();

  const byNumero =
    new Map();

  gruposSnap.docs.forEach(d => {
    const g = {
      id: d.id,
      ...d.data()
    };

    byId.set(
      d.id,
      g
    );

    const numero =
      String(
        g.numeroNegocio || ''
      ).trim();

    if (numero) {
      byNumero.set(
        numero,
        g
      );
    }
  });

  const histSnap =
    await getDocs(
      collection(
        db,
        'historial'
      )
    );

  let revisados = 0;
  let detectados = 0;
  let actualizados = 0;
  let sinGrupo = 0;

  const reporte = [];

  for (const d of histSnap.docs) {
    revisados++;

    const h =
      d.data() || {};

    let g = null;

    if (
      h.grupoId &&
      byId.has(h.grupoId)
    ) {
      g =
        byId.get(h.grupoId);
    }

    if (
      !g &&
      h.numeroNegocio
    ) {
      g =
        byNumero.get(
          String(
            h.numeroNegocio
          ).trim()
        ) || null;
    }

    if (!g) {
      sinGrupo++;
      continue;
    }

    const cambios = {};

    if (!h.grupoId) {
      cambios.grupoId =
        g.id;
    }

    if (!h.numeroNegocio) {
      cambios.numeroNegocio =
        g.numeroNegocio ||
        g.id;
    }

    if (!h.nombreGrupo) {
      cambios.nombreGrupo =
        g.nombreGrupo ||
        '';
    }

    if (
      h.anoViaje === undefined ||
      h.anoViaje === null ||
      h.anoViaje === ''
    ) {
      cambios.anoViaje =
        g.anoViaje || '';
    }

    if (!h.categoria) {
      cambios.categoria =
        inferirCategoriaHistorial(
          h.accion ||
          h.tipo ||
          h.campo ||
          ''
        );
    }

    if (!h.fechaActividad) {
      cambios.fechaActividad =
        h.fecha || '';
    }

    if (!h.actividad) {
      cambios.actividad =
        h.despuesObj?.actividad ||
        h.antesObj?.actividad ||
        '';
    }

    if (
      !h.estadoAnterior &&
      h.antesObj?.revision
    ) {
      cambios.estadoAnterior =
        h.antesObj.revision;
    }

    if (
      !h.estadoNuevo &&
      h.despuesObj?.revision
    ) {
      cambios.estadoNuevo =
        h.despuesObj.revision;
    }

    if (
      !Object.keys(cambios).length
    ) {
      continue;
    }

    detectados++;

    reporte.push({
      historialId:
        d.id,

      numeroNegocio:
        g.numeroNegocio ||
        g.id,

      nombreGrupo:
        g.nombreGrupo ||
        '',

      accion:
        h.accion ||
        '',

      cambios:
        Object.keys(cambios)
          .join(', ')
    });

    if (!dryRun) {
      await updateDoc(
        doc(
          db,
          'historial',
          d.id
        ),
        cambios
      );

      actualizados++;
    }
  }

  console.table(
    reporte
  );

  console.log({
    modo:
      dryRun
        ? 'PRUEBA / NO GUARDA'
        : 'REAL / GUARDA',

    revisados,
    detectados,
    actualizados,
    sinGrupo
  });

  return {
    modo:
      dryRun
        ? 'PRUEBA / NO GUARDA'
        : 'REAL / GUARDA',

    revisados,
    detectados,
    actualizados,
    sinGrupo,

    reporte
  };
};

// ======================================================
// REPARAR ITINERARIO DESFASADO POR CAMBIO DE FECHAS
//
// CASO TÍPICO:
//
// viaje original:
// 14/12 → 21/12
//
// luego se cambió a:
// 05/12 → 12/12
//
// itinerario quedó:
// 05/12 → 21/12
//
// mientras revisionDias siguió:
// 14/12 → 21/12
//
// Esta reparación:
//
// 1. deja solamente la duración oficial;
// 2. NO toca las actividades válidas actuales;
// 3. busca el rango antiguo de revisionDias;
// 4. mueve Día 1 antiguo → Día 1 actual;
// 5. mueve alertas con la misma lógica;
// 6. conserva estados/comentarios;
// 7. deja revisión general PENDIENTE.
//
// USAR SIEMPRE PRIMERO:
//
// await repararDuracionItinerarioGrupo({
//   dryRun: true
// });
//
// Y solamente después:
//
// await repararDuracionItinerarioGrupo({
//   dryRun: false
// });
//
// Si la detección automática del inicio viejo no fuera
// correcta se puede indicar:
//
// await repararDuracionItinerarioGrupo({
//   dryRun: true,
//   inicioRevisionAnterior: '2026-12-14'
// });
// ======================================================

window.repararDuracionItinerarioGrupo =
  async function(
    opts = {}
  ) {
    const dryRun =
      opts.dryRun !==
      undefined
        ? !!opts.dryRun
        : true;

    const grupoId =
      selectNum.value;

    if (!grupoId) {
      throw new Error(
        'Selecciona primero el grupo.'
      );
    }

    const refGrupo =
      doc(
        db,
        'grupos',
        grupoId
      );

    const [
      snapGrupo,
      snapAlertas
    ] =
      await Promise.all([
        getDoc(
          refGrupo
        ),

        getDocs(
          collection(
            db,
            'grupos',
            grupoId,
            'alertas'
          )
        )
      ]);

    if (!snapGrupo.exists()) {
      throw new Error(
        'No se encontró el grupo.'
      );
    }

    const g =
      snapGrupo.data() ||
      {};

    const IT =
      g.itinerario ||
      {};

    const fechasActuales =
      Object.keys(
        IT
      )
        .filter(
          isFechaReal
        )
        .sort(
          sortDiasItinerario
        );

    if (!fechasActuales.length) {
      throw new Error(
        'El itinerario no tiene fechas reales.'
      );
    }

    const cantidadOficial =
      getCantidadDiasOficialItinerario(
        g,
        IT
      );

    const inicioActual =
      normalizarFechaISO(
        g.fechaInicio
      ) ||
      fechasActuales[0];

    const rangoCorrecto =
      crearRangoItinerarioDesdeInicio(
        inicioActual,
        cantidadOficial
      );

    if (!rangoCorrecto.length) {
      throw new Error(
        'No se pudo construir el rango correcto.'
      );
    }

    // ==================================================
    // 1. DETECTAR FECHAS DONDE EXISTEN REVISIONES DE DÍA
    // ==================================================

    const revisionDiasOriginal =
      g.revisionDias &&
      typeof g.revisionDias ===
        'object'
        ? g.revisionDias
        : {};

    const fechasRevision =
      Object.keys(
        revisionDiasOriginal
      )
        .filter(
          isFechaReal
        )
        .sort(
          sortDiasItinerario
        );

    // ==================================================
    // 2. DETERMINAR INICIO DE LA REVISIÓN ANTIGUA
    //
    // Preferimos un valor manual si lo entregamos.
    //
    // Si no, usamos la primera fecha real existente
    // en revisionDias.
    // ==================================================

    const inicioRevisionAnterior =
      normalizarFechaISO(
        opts.inicioRevisionAnterior
      ) ||
      fechasRevision[0] ||
      '';

    if (!inicioRevisionAnterior) {
      throw new Error(
        'No pude detectar la fecha de inicio de la revisión anterior. ' +
        'Puedes indicarla con inicioRevisionAnterior.'
      );
    }

    const rangoRevisionAnterior =
      crearRangoItinerarioDesdeInicio(
        inicioRevisionAnterior,
        cantidadOficial
      );

    // ==================================================
    // 3. ITINERARIO CORRECTO
    //
    // IMPORTANTE:
    //
    // En este caso NO movemos nuevamente las actividades.
    //
    // El itinerario ya comienza correctamente en 05/12.
    // Solamente quitamos los días residuales posteriores.
    // ==================================================

    const nuevoItinerario =
      {};

    rangoCorrecto.forEach(
      fecha => {
        nuevoItinerario[
          fecha
        ] =
          (
            IT[
              fecha
            ] ||
            []
          ).map(
            act => ({
              ...act
            })
          );
      }
    );

    // ==================================================
    // 4. REALINEAR REVISIONES DE DÍA
    // ==================================================

    const resultadoRevision =
      realinearRevisionDiasPorIndice(
        revisionDiasOriginal,
        rangoRevisionAnterior,
        rangoCorrecto
      );

    const revisionDiasNueva =
      resultadoRevision.revisionDias;

    // ==================================================
    // 5. PREPARAR MOVIMIENTOS DE ALERTAS
    // ==================================================

    const mapaFechas =
      new Map();

    for (
      let i = 0;
      i < cantidadOficial;
      i++
    ) {
      mapaFechas.set(
        rangoRevisionAnterior[i],
        rangoCorrecto[i]
      );
    }

    const alertasMover =
      [];

    snapAlertas.docs.forEach(
      alertaDoc => {
        const alerta =
          alertaDoc.data() ||
          {};

        const fechaAnterior =
          alerta.fecha ||
          '';

        if (
          !fechaAnterior ||
          !mapaFechas.has(
            fechaAnterior
          )
        ) {
          return;
        }

        const fechaNueva =
          mapaFechas.get(
            fechaAnterior
          );

        if (
          fechaAnterior ===
          fechaNueva
        ) {
          return;
        }

        alertasMover.push({
          alertaId:
            alertaDoc.id,

          tipo:
            alerta.tipo ||
            'actividad',

          fechaAnterior,

          fechaNueva,

          actividad:
            alerta.actividad ||
            '',

          motivo:
            alerta.motivo ||
            '',

          resuelta:
            alerta.resuelta ===
            true
        });
      }
    );

    // ==================================================
    // 6. REPORTE DE REVISIONES
    // ==================================================

    const reporteRevision =
      [];

    for (
      let i = 0;
      i < cantidadOficial;
      i++
    ) {
      const fechaAnterior =
        rangoRevisionAnterior[i];

      const fechaNueva =
        rangoCorrecto[i];

      const rev =
        revisionDiasOriginal[
          fechaAnterior
        ];

      reporteRevision.push({
        dia:
          i + 1,

        fechaRevisionAnterior:
          fechaAnterior,

        fechaCorrecta:
          fechaNueva,

        tieneRevision:
          !!rev,

        estado:
          rev?.estado ||
          '—',

        observacion:
          rev?.observacion ||
          rev?.motivo ||
          ''
      });
    }

    const diasQueDesaparecen =
      fechasActuales.filter(
        fecha =>
          !rangoCorrecto.includes(
            fecha
          )
      );

    // ==================================================
    // 7. MOSTRAR DRY RUN
    // ==================================================

    console.log(
      dryRun
        ? '===== DRY RUN REPARACIÓN ====='
        : '===== REPARACIÓN REAL ====='
    );

    console.table([
      {
        grupo:
          g.numeroNegocio ||
          grupoId,

        diasActuales:
          fechasActuales.length,

        diasOficiales:
          cantidadOficial,

        inicioItinerario:
          inicioActual,

        finCorrecto:
          rangoCorrecto[
            rangoCorrecto.length - 1
          ],

        inicioRevisionDetectado:
          inicioRevisionAnterior,

        finRevisionDetectado:
          rangoRevisionAnterior[
            rangoRevisionAnterior.length - 1
          ],

        revisionesDiaAMover:
          resultadoRevision.movimientos.length,

        alertasAMover:
          alertasMover.length,

        diasSobrantes:
          diasQueDesaparecen.length
      }
    ]);

    console.log(
      '===== REALINEACIÓN DE REVISIONES ====='
    );

    console.table(
      reporteRevision
    );

    console.log(
      '===== ALERTAS QUE CAMBIARÁN DE FECHA ====='
    );

    console.table(
      alertasMover
    );

    console.log(
      '===== DÍAS QUE SALDRÁN DEL ITINERARIO ====='
    );

    console.log(
      diasQueDesaparecen
    );

    const reporte = {
      dryRun,

      grupoId,

      numeroNegocio:
        g.numeroNegocio ||
        '',

      nombreGrupo:
        g.nombreGrupo ||
        '',

      cantidadDiasActual:
        fechasActuales.length,

      cantidadDiasOficial:
        cantidadOficial,

      inicioActual,

      rangoCorrecto,

      inicioRevisionAnterior,

      rangoRevisionAnterior,

      revisionesMover:
        resultadoRevision.movimientos,

      alertasMover,

      diasQueDesaparecen
    };

    if (dryRun) {
      console.log(
        'DRY RUN: NO se modificó Firestore.'
      );

      return reporte;
    }

    // ==================================================
    // 8. CONFIRMACIÓN DE SEGURIDAD
    // ==================================================

    const confirmar =
      confirm(
        `REPARACIÓN DEL GRUPO ${g.numeroNegocio || grupoId}\n\n` +

        `Itinerario:\n` +
        `${fechasActuales.length} días → ${cantidadOficial} días\n\n` +

        `Revisión antigua detectada:\n` +
        `${rangoRevisionAnterior[0]} → ` +
        `${rangoRevisionAnterior[rangoRevisionAnterior.length - 1]}\n\n` +

        `Se moverán:\n` +
        `• ${resultadoRevision.movimientos.length} revisiones de día\n` +
        `• ${alertasMover.length} alertas\n\n` +

        `Los comentarios y estados NO se perderán.\n\n` +

        `¿Continuar?`
      );

    if (!confirmar) {
      console.log(
        'Reparación cancelada.'
      );

      return {
        ...reporte,

        cancelado:
          true
      };
    }

    const usuario =
      auth.currentUser?.email ||
      '';

    const ahora =
      new Date();

    // ==================================================
    // 9. GUARDAR GRUPO
    // ==================================================

    const revisionGrupoAnterior =
      getRevisionGrupo(
        g
      );

    const revisionGrupoNueva = {
      estado:
        'pendiente',

      observacion:
        'Se realinearon las fechas de revisión con el itinerario vigente. ' +
        'Los estados y observaciones de días y actividades fueron conservados. ' +
        'Se requiere nueva aprobación general.',

      usuario,

      timestamp:
        ahora
    };

    await updateDoc(
      refGrupo,
      {
        fechaInicio:
          rangoCorrecto[0],

        fechaFin:
          rangoCorrecto[
            rangoCorrecto.length - 1
          ],

        itinerario:
          nuevoItinerario,

        revisionDias:
          revisionDiasNueva,

        revisionGrupo:
          revisionGrupoNueva,

        estadoRevisionItinerario:
          'PENDIENTE'
      }
    );

    // ==================================================
    // 10. ACTUALIZAR ALERTAS
    // ==================================================

    await realinearAlertasRevisionPorIndice(
      grupoId,
      rangoRevisionAnterior,
      rangoCorrecto,
      {
        dryRun:
          false
      }
    );

    // ==================================================
    // 11. HISTORIAL
    // ==================================================

    await logHist(
      grupoId,
      'REPARAR DESFASE REVISION ITINERARIO',
      {
        _group:
          g,

        categoria:
          'REVISION',

        tipoRevision:
          'grupo',

        anterior:
          `${fechasActuales.length} días · ` +
          `revisión desde ${rangoRevisionAnterior[0]}`,

        nuevo:
          `${cantidadOficial} días · ` +
          `revisión realineada desde ${rangoCorrecto[0]}`,

        motivo:
          'La revisión había quedado asociada a las fechas anteriores del viaje.',

        detalle:
          `Revisiones de día realineadas: ` +
          `${resultadoRevision.movimientos.length}. ` +
          `Alertas realineadas: ${alertasMover.length}. ` +
          `Días residuales eliminados: ${diasQueDesaparecen.length}.`
      }
    );

    if (
      revisionGrupoAnterior.estado !==
      'pendiente'
    ) {
      await logHist(
        grupoId,
        'GRUPO VUELVE A PENDIENTE',
        {
          _group:
            g,

          categoria:
            'REVISION',

          tipoRevision:
            'grupo',

          anterior:
            revisionGrupoAnterior.estado,

          nuevo:
            'pendiente',

          estadoAnterior:
            revisionGrupoAnterior.estado,

          estadoNuevo:
            'pendiente',

          motivo:
            revisionGrupoNueva.observacion
        }
      );
    }

    // ==================================================
    // 12. REFRESCAR
    // ==================================================

    resetRevisionDraft();

    resetSwap();

    setEstadoBadge(
      'PENDIENTE'
    );

    await refreshAlertasCounts(
      grupoId
    );

    await renderItinerario();

    console.log(
      '✅ REPARACIÓN TERMINADA',
      reporte
    );

    return {
      ...reporte,

      reparado:
        true
    };
  };

function avisoCorrespondenciaRevision(motivo, cambios) {
  const pedido = K(motivo);
  const hechos = K(
    cambios.map(c => c.actividad).join(' ')
  );

  const avisos = [];

  if (
    pedido.includes('REGRES') &&
    hechos.includes('SALIDA') &&
    !hechos.includes('REGRES')
  ) {
    avisos.push(
      'Se pidió un regreso; los cambios encontrados mencionan salida, pero no regreso.'
    );
  }

  if (
    pedido.includes('TAMBO VIEJO') &&
    hechos.includes('REBENQUE') &&
    !hechos.includes('TAMBO VIEJO')
  ) {
    avisos.push(
      'La observación menciona Tambo Viejo; los cambios encontrados siguen mencionando Rebenque.'
    );
  }

  if (
    pedido.includes('TRASLAD') &&
    !/TRASLAD|BUS|TRANSFER|TRANSPORTE/.test(hechos)
  ) {
    avisos.push(
      'Se pidieron traslados; los nombres de los cambios no permiten identificarlos.'
    );
  }

  return avisos.join(' ') ||
    'Comprobar que los cambios atiendan la observación original.';
}


window.vincularRechazosAnteriores2026 =
  async function vincularRechazosAnteriores2026({
    confirmar = false,
    numeroNegocio = null
  } = {}) {
    const diagnostico =
      await window.diagnosticarRechazosAnteriores(
        numeroNegocio
      );

    const grupos = diagnostico.grupos || [];
    const porGrupo = new Map();

    for (const alerta of diagnostico.alertas || []) {
      if (!alerta.detalle?.length) continue;

      if (!porGrupo.has(alerta.idGrupo)) {
        porGrupo.set(alerta.idGrupo, []);
      }

      porGrupo.get(alerta.idGrupo).push(alerta);
    }

    const propuestas = [];
    const errores = [];

    for (const grupoResumen of grupos) {
      const casos =
        porGrupo.get(grupoResumen.idGrupo) || [];

      if (!casos.length) continue;

      try {
        const refGrupo = doc(
          db,
          'grupos',
          grupoResumen.idGrupo
        );

        const snap = await getDoc(refGrupo);

        if (!snap.exists()) continue;

        const grupo = snap.data() || {};

        const anteriores = Array.isArray(
          grupo.pendientesRechazosHistoricos
        )
          ? grupo.pendientesRechazosHistoricos
          : [];

        const idsAnteriores = new Set(
          anteriores.map(item => item.alertaId)
        );

        // Solo crea vínculos para alertas que todavía
        // no tienen uno. Permite ejecutar la función
        // nuevamente sin duplicarlos.
        const nuevos = casos
          .filter(
            alerta =>
              !idsAnteriores.has(
                alerta.alertaId
              )
          )
          .map(alerta => ({
            alertaId:
              alerta.alertaId,

            tipo:
              alerta.tipo,

            fecha:
              alerta.fecha,

            idx:
              alerta.idx,

            actividad:
              alerta.actividad,

            motivo:
              alerta.motivo,

            advertencia:
              avisoCorrespondenciaRevision(
                alerta.motivo,
                alerta.detalle
              ),

            cambios:
              alerta.detalle.map(cambio => ({
                historialId:
                  cambio.historialId,

                accion:
                  cambio.accion,

                actividad:
                  cambio.actividad,

                fecha:
                  cambio.fecha,

                usuario:
                  cambio.usuario,

                timestamp:
                  cambio.timestamp || null
              }))
          }));

        propuestas.push({
          numeroNegocio:
            grupoResumen.numeroNegocio,

          idGrupo:
            grupoResumen.idGrupo,

          nuevas:
            nuevos.length,

          existentes:
            casos.length - nuevos.length,

          detalles:
            nuevos.map(item => ({
              motivo:
                item.motivo,

              cambios:
                item.cambios
                  .map(c => c.actividad)
                  .join(' | '),

              advertencia:
                item.advertencia
            }))
        });

        if (!confirmar || !nuevos.length) {
          continue;
        }

        // Esto vincula evidencia al rechazo.
        // NO aprueba ni resuelve la alerta.
        await updateDoc(refGrupo, {
          revisionIniciada: true,

          pendientesRechazosHistoricos: [
            ...anteriores,
            ...nuevos
          ]
        });

        for (const nuevo of nuevos) {
          try {
            await updateDoc(
              doc(
                db,
                'grupos',
                grupoResumen.idGrupo,
                'alertas',
                nuevo.alertaId
              ),
              {
                estadoCorreccion:
                  'cambios_detectados'
              }
            );
          } catch (error) {
            errores.push({
              numeroNegocio:
                grupoResumen.numeroNegocio,

              alertaId:
                nuevo.alertaId,

              error:
                'Se guardó el vínculo; falló el estado visual: ' +
                error.message
            });
          }
        }
      } catch (error) {
        errores.push({
          numeroNegocio:
            grupoResumen.numeroNegocio,

          idGrupo:
            grupoResumen.idGrupo,

          error:
            error.message
        });
      }
    }

    console.table(
      propuestas.map(
        ({ detalles, ...fila }) => fila
      )
    );

    console.log(
      confirmar
        ? 'Vínculos registrados:'
        : 'VISTA PREVIA, SIN ESCRITURAS:',
      propuestas
    );

    if (errores.length) {
      console.warn('Errores:', errores);
    }

    return {
      confirmar,
      propuestas,
      errores
    };
  };


async function decidirRechazoDesdePendientes(
  grupoId,
  pendiente,
  estado
) {
  if (
    !pendiente?.alertaId ||
    !['ok', 'rechazado'].includes(estado)
  ) {
    return false;
  }

  const refGrupo = doc(
    db,
    'grupos',
    String(grupoId)
  );

  const snapGrupo = await getDoc(refGrupo);

  if (!snapGrupo.exists()) {
    throw new Error(
      'El grupo ya no existe.'
    );
  }

  const grupo = snapGrupo.data() || {};

  const snapAlerta = await getDoc(
    doc(
      db,
      'grupos',
      String(grupoId),
      'alertas',
      pendiente.alertaId
    )
  );

  if (
    !snapAlerta.exists() ||
    !alertaRevisionEstaActiva(
      snapAlerta.data(),
      grupo
    )
  ) {
    throw new Error(
      'Este rechazo ya no está activo. Recarga Pendientes.'
    );
  }

  const idx = pendiente.idx;

  if (pendiente.tipo === 'actividad') {
    const actual =
      grupo.itinerario?.[pendiente.fecha]?.[idx];

    // No usar ciegamente un índice antiguo si
    // se reordenaron o reemplazaron actividades.
    if (
      !actual ||
      K(actual.actividad) !==
        K(pendiente.actividad)
    ) {
      throw new Error(
        'La actividad cambió de posición o nombre. ' +
        'Resuélvela desde Activar revisión para identificarla correctamente.'
      );
    }
  }

  if (
    estado === 'ok' &&
    !confirm(
      `¿Aprobar ${pendiente.tipo} y cerrar el rechazo original?`
    )
  ) {
    return false;
  }

  const observacion =
    estado === 'rechazado'
      ? prompt(
          'Escribe el nuevo motivo del rechazo:',
          ''
        )
      : '';

  if (
    estado === 'rechazado' &&
    !observacion?.trim()
  ) {
    return false;
  }

  let guardado;

  if (pendiente.tipo === 'actividad') {
    guardado =
      await guardarRevisionActividad(
        grupoId,
        pendiente.fecha,
        idx,
        estado,
        observacion
      );

  } else if (pendiente.tipo === 'dia') {
    guardado =
      await guardarRevisionDia(
        grupoId,
        pendiente.fecha,
        estado,
        observacion
      );

  } else if (pendiente.tipo === 'grupo') {
    guardado =
      await guardarRevisionGrupo(
        grupoId,
        estado,
        observacion
      );

  } else {
    throw new Error(
      'Tipo de rechazo desconocido.'
    );
  }

  if (guardado !== true) {
    return false;
  }

  // Se retira la ficha solo después de guardar
  // la decisión del revisor.
  const actualizado = await getDoc(refGrupo);

  const lista =
    actualizado.data()
      ?.pendientesRechazosHistoricos || [];

  await updateDoc(refGrupo, {
    pendientesRechazosHistoricos:
      lista.filter(
        item =>
          item.alertaId !==
          pendiente.alertaId
      )
  });

  return true;
}


function pendientesConCorreccionesHistoricas(g) {
  const grupoId = String(
    g.id || g.idGrupo || ''
  );

  const historicos = Array.isArray(
    g.pendientesRechazosHistoricos
  )
    ? g.pendientesRechazosHistoricos
    : [];

  const nombresVinculados =
    new Set();

  for (const historico of historicos) {
    for (
      const cambio
      of historico.cambios || []
    ) {
      if (
        cambio.fecha &&
        cambio.actividad
      ) {
        nombresVinculados.add(
          `${cambio.fecha}|${K(
            cambio.actividad
          )}`
        );
      }
    }

    if (
      historico.tipo ===
        'actividad' &&
      historico.fecha &&
      historico.actividad
    ) {
      nombresVinculados.add(
        `${historico.fecha}|${K(
          historico.actividad
        )}`
      );
    }
  }

  const normales =
    obtenerPendientesGrupo(g)
      .filter(pendiente =>
        !nombresVinculados.has(
          `${pendiente.fecha}|${K(
            pendiente.actividad
          )}`
        ) &&
        !(
          pendiente.tipo ===
            'DÍA' &&
          historicos.some(
            historico =>
              historico.tipo ===
                'dia' &&
              historico.fecha ===
                pendiente.fecha
          )
        )
      );

  return [
    ...historicos.map(
      historico => ({
        grupoId,

        // Este tipo se usa para aprobar
        // el elemento correcto.
        tipo:
          historico.tipo,

        tipoAlerta:
          historico.tipo,

        alertaId:
          historico.alertaId,

        fecha:
          historico.fecha ||
          '',

        idx:
          historico.idx,

        actividad:
          historico.actividad ||
          'Revisión general',

        motivo:
          historico.motivo ||
          '',

        respuesta:
          historico.respuesta ||
          '',

        advertencia:
          historico.advertencia ||
          '',

        cambios:
          historico.cambios ||
          []
      })
    ),

    ...normales
  ].sort(
    (a, b) =>
      String(a.fecha)
        .localeCompare(
          String(b.fecha)
        )
  );
}

function normalizarBusquedaRevision(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function instalarBuscadorRevision(
  modal,
  tipo,
  vista,
  { grupos = [], listas = [] } = {}
) {
  if (!modal) return;

  const id = `buscador-${tipo}-revision`;
  let buscador = document.getElementById(id);

  if (!buscador) {
    buscador = document.createElement('input');
    buscador.id = id;
    buscador.type = 'search';
    buscador.autocomplete = 'off';
    buscador.style.cssText =
      'display:block;box-sizing:border-box;width:100%;' +
      'margin:8px 0;padding:8px 10px;border:1px solid #cbd5e1;' +
      'border-radius:5px;font:inherit';

    const botonExportar = document.getElementById(
      tipo === 'pendientes'
        ? 'exportar-pendientes-xls'
        : 'exportar-alertas-xls'
    );

    if (botonExportar && modal.contains(botonExportar)) {
      botonExportar.insertAdjacentElement(
        'afterend',
        buscador
      );
    } else {
      modal.insertBefore(
        buscador,
        modal.firstChild
      );
    }
  }

  // La búsqueda general se conserva al entrar y volver
  // del detalle. Cada grupo abre su detalle sin filtro previo.
  const grupoActual =
    modal.dataset.exportarGrupo || '';

  if (
    vista === 'detalle' &&
    modal._grupoBuscadorRevision !== grupoActual
  ) {
    modal._busquedaDetalleRevision = '';
    modal._grupoBuscadorRevision = grupoActual;
  }

  buscador.placeholder =
    vista === 'general'
      ? 'Buscar negocio, grupo, destino o fecha…'
      : 'Buscar actividad, fecha, motivo o respuesta…';

  buscador.value =
    vista === 'general'
      ? modal._busquedaGeneralRevision || ''
      : modal._busquedaDetalleRevision || '';

  const mapaGrupos = new Map(
    grupos.map(grupo => [
      String(grupo.grupoId || grupo.id),
      grupo
    ])
  );

  const aplicarFiltro = () => {
    const texto = normalizarBusquedaRevision(
      buscador.value
    );

    if (vista === 'general') {
      modal._busquedaGeneralRevision =
        buscador.value;

      const gruposVisibles = new Set();

      for (const { elemento } of listas) {
        if (!elemento) continue;

        let encabezado = null;
        let encabezadoTexto = '';
        let gruposEnBloque = 0;

        const cerrarBloque = () => {
          if (encabezado) {
            encabezado.style.display =
              gruposEnBloque ? '' : 'none';
          }
        };

        for (const fila of elemento.children) {
          const boton = fila.querySelector(
            '[data-grupo-pendientes], ' +
            '[data-grupo-alertas]'
          );

          if (!boton) {
            cerrarBloque();
            encabezado = fila;
            encabezadoTexto =
              fila.textContent || '';
            gruposEnBloque = 0;
            continue;
          }

          const grupoId = String(
            boton.dataset.grupoPendientes ||
            boton.dataset.grupoAlertas ||
            ''
          );

          const grupo =
            mapaGrupos.get(grupoId) || {};

          const textoGrupo =
            [
              grupo.numeroNegocio,
              grupo.nombreGrupo,
              grupo.destino,
              grupo.fechaInicio,
              fila.textContent,
              encabezadoTexto
            ].join(' ');

          const coincide =
            !texto ||
            normalizarBusquedaRevision(
              textoGrupo
            ).includes(texto);

          fila.style.display =
            coincide ? '' : 'none';

          if (coincide) {
            gruposVisibles.add(grupoId);
            gruposEnBloque++;
          }
        }

        cerrarBloque();
      }

      modal._gruposVisiblesRevision =
        gruposVisibles;

      modal._filasVisiblesRevision = null;

      buscador.title =
        `${gruposVisibles.size} grupos visibles`;

      return;
    }

    modal._busquedaDetalleRevision =
      buscador.value;

    const filasVisibles = [];

    for (
      const {
        elemento,
        registros = []
      } of listas
    ) {
      if (!elemento) continue;

      const tarjetas = [
        ...elemento.children
      ].filter(fila =>
        fila.classList.contains('alert-item')
      );

      tarjetas.forEach(
        (tarjeta, indice) => {
          const registro =
            registros[indice];

          if (!registro) return;

          const textoRegistro =
            [
              tarjeta.textContent,
              registro.actividad,
              registro.fecha,
              registro.motivo,
              registro.observacion,
              registro.respuesta,
              registro.respuestaRevision,
              registro.advertencia,
              ...(registro.cambios || []).map(
                cambio =>
                  [
                    cambio.accion,
                    cambio.actividad
                  ].join(' ')
              )
            ].join(' ');

          const coincide =
            !texto ||
            normalizarBusquedaRevision(
              textoRegistro
            ).includes(texto);

          tarjeta.style.display =
            coincide ? '' : 'none';

          if (coincide) {
            filasVisibles.push(
              registro
            );
          }
        }
      );
    }

    modal._filasVisiblesRevision =
      filasVisibles;

    modal._gruposVisiblesRevision =
      null;

    buscador.title =
      `${filasVisibles.length} casos visibles`;
  };

  buscador.oninput = aplicarFiltro;

  modal._vistaBuscadorRevision =
    vista;

  aplicarFiltro();
}

function instalarExportacionRevision(modal, tipo) {
  if (!modal) return;

  const id = tipo === 'pendientes'
    ? 'exportar-pendientes-xls'
    : 'exportar-alertas-xls';

  let boton = document.getElementById(id);

  if (!boton) {
    boton = document.createElement('button');
    boton.id = id;
    boton.type = 'button';
    boton.textContent = '📊 Exportar XLS';
    boton.style.cssText =
      'margin-left:8px;padding:6px 10px;background:#187c48;' +
      'color:white;border:0;border-radius:5px;cursor:pointer';

    const pestaña = tipo === 'pendientes'
      ? btnPendientesGeneral
      : btnAlertasGeneral;

    if (pestaña) {
      pestaña.insertAdjacentElement('afterend', boton);
    } else {
      modal.insertBefore(boton, modal.firstChild);
    }
  }

  boton.onclick = async () => {
    boton.disabled = true;

    try {
      const grupoId = modal.dataset.exportarGrupo || '';

      const grupos = grupoId
        ? [await getDoc(doc(db, 'grupos', grupoId))]
            .filter(s => s.exists())
            .map(s => ({ id: s.id, ...s.data() }))
        : await getGruposAnoOperativo();

      grupos.sort(ordenarGruposRevision);

      const gruposParaExportar =
        !grupoId &&
        modal._vistaBuscadorRevision ===
          'general' &&
        modal._gruposVisiblesRevision
          ? grupos.filter(grupo =>
              modal._gruposVisiblesRevision.has(
                String(grupo.id)
              )
            )
          : grupos;

      const hojas = [];
      const resumen = [];
      const nombresUsados = new Set();

      for (const grupo of gruposParaExportar) {
        const registrosCargados =
          tipo === 'pendientes'
          ? pendientesConCorreccionesHistoricas(grupo)
          : (
              await getDocs(
                collection(db, 'grupos', grupo.id, 'alertas')
              )
            ).docs.map(d => ({
              id: d.id,
              ...d.data(),
              estadoAlerta: alertaRevisionEstaActiva(
                d.data(),
                grupo
              ) ? 'ACTIVA' : 'RESUELTA'
            }));

        const registros =
          grupoId &&
          modal._vistaBuscadorRevision ===
            'detalle' &&
          Array.isArray(
            modal._filasVisiblesRevision
          )
            ? modal._filasVisiblesRevision
            : registrosCargados;

        if (!grupoId && registros.length === 0) {
          continue;
        }

        resumen.push({
          Negocio: grupo.numeroNegocio || grupo.id,
          Grupo: grupo.nombreGrupo || '',
          Destino: grupo.destino || '',
          Inicio: String(grupo.fechaInicio || ''),
          Casos: registros.length
        });

        const base = `N${grupo.numeroNegocio || grupo.id}`
          .replace(/[\\/:?*\[\]]/g, '')
          .slice(0, 26);

        let nombre = base;
        let numero = 2;

        while (nombresUsados.has(nombre)) {
          nombre = `${base.slice(0, 24)}_${numero++}`;
        }

        nombresUsados.add(nombre);

        hojas.push({
          nombre,
          filas: registros.map(registro => {
            const vinculo = (
              grupo.pendientesRechazosHistoricos || []
            ).find(h =>
              h.alertaId === registro.id ||
              h.alertaId === registro.alertaId
            );

            const cambios =
              registro.cambios ||
              vinculo?.cambios ||
              registro.correcciones ||
              [];

            return {
              Negocio: grupo.numeroNegocio || grupo.id,
              Grupo: grupo.nombreGrupo || '',
              Destino: grupo.destino || '',
              Inicio: String(grupo.fechaInicio || ''),
              Fecha: registro.fecha || '',
              Tipo:
                registro.tipoAlerta ||
                registro.tipo ||
                '',
              Actividad: registro.actividad || '',
              Estado:
                registro.estadoAlerta ||
                (
                  registro.alertaId
                    ? 'POR REVISAR'
                    : 'PENDIENTE'
                ),
              'Se pidió':
                registro.motivo ||
                registro.observacion ||
                '',
              'Se hizo': cambios.map(c =>
                `${c.accion || c.campo || ''}: ` +
                `${c.actividad || c.nuevo || ''}`
              ).join(' | '),
              Respuesta:
                registro.respuesta ||
                registro.respuestaRevision ||
                vinculo?.respuesta ||
                '',
              Advertencia:
                registro.advertencia ||
                vinculo?.advertencia ||
                ''
            };
          })
        });
      }

      if (!grupoId) {
        hojas.unshift({
          nombre: 'Resumen',
          filas: resumen
        });
      }

      exportarLibroRevisionXls(
        hojas,
        `${tipo}_${grupoId || getAnoViajeOperativoActual()}.xls`
      );
    } catch (error) {
      console.error('Error al exportar:', error);
      alert(error.message || 'No se pudo exportar.');
    } finally {
      boton.disabled = false;
    }
  };
}

function exportarLibroRevisionXls(hojas, nombreArchivo) {
  const escapar = valor =>
    String(valor ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&apos;');

  const generarHoja = ({ nombre, filas }) => {
    const columnas = nombre === 'Resumen'
      ? [
          'Negocio',
          'Grupo',
          'Destino',
          'Inicio',
          'Casos'
        ]
      : [
          'Negocio',
          'Grupo',
          'Destino',
          'Inicio',
          'Fecha',
          'Tipo',
          'Actividad',
          'Estado',
          'Se pidió',
          'Se hizo',
          'Respuesta',
          'Advertencia'
        ];

    const generarFila = valores =>
      `<Row>${valores.map(valor =>
        `<Cell><Data ss:Type="String">` +
        `${escapar(valor)}` +
        `</Data></Cell>`
      ).join('')}</Row>`;

    return (
      `<Worksheet ss:Name="${escapar(nombre)}">` +
      `<Table>` +
      generarFila(columnas) +
      filas.map(fila =>
        generarFila(
          columnas.map(columna => fila[columna])
        )
      ).join('') +
      `</Table></Worksheet>`
    );
  };

  const contenido =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<Workbook ' +
    'xmlns="urn:schemas-microsoft-com:office:spreadsheet" ' +
    'xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
    hojas.map(generarHoja).join('') +
    '</Workbook>';

  const url = URL.createObjectURL(
    new Blob(
      [contenido],
      {
        type: 'application/vnd.ms-excel;charset=utf-8'
      }
    )
  );

  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombreArchivo;

  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();

  setTimeout(
    () => URL.revokeObjectURL(url),
    30000
  );
}

function exportarFilasRevisionXls(
  filas,
  nombreArchivo
) {
  const columnas = [
    'N° negocio',
    'Grupo',
    'Destino',
    'Inicio',
    'Tipo',
    'Fecha',
    'Actividad',
    'Estado',
    'Solicitado / motivo',
    'Cambios realizados',
    'Respuesta',
    'Advertencia'
  ];

  const xml = valor =>
    String(valor ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');

  const fila = valores => `
    <Row>
      ${valores.map(
        valor => `
          <Cell>
            <Data ss:Type="String">
              ${xml(valor)}
            </Data>
          </Cell>
        `
      ).join('')}
    </Row>
  `;

  const contenido = `<?xml version="1.0" encoding="UTF-8"?>
    <Workbook
      xmlns="urn:schemas-microsoft-com:office:spreadsheet"
      xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
    >
      <Worksheet ss:Name="Revisión">
        <Table>
          ${fila(columnas)}

          ${filas.map(
            item =>
              fila(
                columnas.map(
                  columna =>
                    item[columna]
                )
              )
            ).join('')}
        </Table>
      </Worksheet>
    </Workbook>
  `;

  const url = URL.createObjectURL(
    new Blob(
      [contenido],
      {
        type:
          'application/vnd.ms-excel;charset=utf-8'
      }
    )
  );

  const enlace =
    document.createElement('a');

  enlace.href = url;
  enlace.download = nombreArchivo;

  document.body.append(enlace);
  enlace.click();
  enlace.remove();

  setTimeout(
    () => URL.revokeObjectURL(url),
    30000
  );
}


window.diagnosticarRechazosAnteriores =
  async function diagnosticarRechazosAnteriores(
    numeroNegocio = null
  ) {
    const anoViaje = 2026;

    // Se consultan ambos formatos usados en la base:
    // anoViaje: 2026 y anoViaje: "2026".
    const gruposRef = collection(db, 'grupos');

    const [snapNumero, snapTexto] = await Promise.all([
      getDocs(
        query(
          gruposRef,
          where('anoViaje', '==', anoViaje)
        )
      ),
      getDocs(
        query(
          gruposRef,
          where('anoViaje', '==', String(anoViaje))
        )
      )
    ]);

    const gruposMap = new Map();

    [...snapNumero.docs, ...snapTexto.docs].forEach(d => {
      gruposMap.set(d.id, {
        idGrupo: d.id,
        ...d.data()
      });
    });

    const filtroNegocio =
      numeroNegocio === null ||
      numeroNegocio === undefined ||
      String(numeroNegocio).trim() === ''
        ? null
        : String(numeroNegocio).trim();

    const grupos = [...gruposMap.values()]
      .filter(g =>
        !filtroNegocio ||
        String(g.numeroNegocio ?? '').trim() ===
          filtroNegocio
      )
      .sort((a, b) =>
        String(a.numeroNegocio ?? '').localeCompare(
          String(b.numeroNegocio ?? ''),
          'es',
          { numeric: true }
        )
      );

    if (filtroNegocio && !grupos.length) {
      throw new Error(
        `No encontré el negocio #${filtroNegocio} ` +
        `entre los grupos con año de viaje ${anoViaje}.`
      );
    }

    const resumenGrupos = [];
    const resultados = [];
    const errores = [];

    // Limita las consultas simultáneas para no cargar
    // todos los historiales de 2026 al mismo tiempo.
    let siguiente = 0;
    const trabajadores = Math.min(5, grupos.length);

    async function procesarGrupo() {
      while (siguiente < grupos.length) {
        const grupo = grupos[siguiente++];
        const idGrupo = grupo.idGrupo;
        const numero = String(
          grupo.numeroNegocio ?? ''
        );

        try {
          const alertasSnap = await getDocs(
            collection(
              db,
              'grupos',
              idGrupo,
              'alertas'
            )
          );

          const alertasActivas = alertasSnap.docs
            .map(d => ({
              id: d.id,
              ...d.data()
            }))
            .filter(alerta =>
              alertaRevisionEstaActiva(
                alerta,
                grupo
              )
            );

          resumenGrupos.push({
            numeroNegocio: numero,
            nombreGrupo:
              grupo.nombreGrupo || '',
            destino:
              grupo.destino || '',
            idGrupo,
            alertasTotales:
              alertasSnap.size,
            rechazosActivos:
              alertasActivas.length,
            conEvidencia:
              0,
            sinEvidencia:
              0
          });

          // Solo hace falta leer el historial cuando
          // existen rechazos que siguen activos.
          if (!alertasActivas.length) {
            continue;
          }

          const historialSnap = await getDocs(
            query(
              collection(db, 'historial'),
              where('grupoId', '==', idGrupo)
            )
          );

          const historial = historialSnap.docs.map(d => ({
            id: d.id,
            ...d.data()
          }));

          for (const alerta of alertasActivas) {
            const inicio = fechaMillisRevision(
              alerta.creadoEn
            );

            const candidatos = historial
              .filter(h =>
                fechaMillisRevision(
                  h.timestamp
                ) > inicio
              )
              .filter(h =>
                !alerta.fecha ||
                (
                  h.fechaActividad ||
                  h.fecha ||
                  ''
                ) === alerta.fecha
              )
              .filter(h => {
                const accion = String(
                  h.accion || ''
                ).toUpperCase();

                return [
                  'MODIFICAR ACTIVIDAD',
                  'CREAR ACTIVIDAD',
                  'CAMBIAR REVISION DIA',
                  'GRUPO VUELVE A PENDIENTE'
                ].includes(accion);
              })
              .map(h => ({
                historialId: h.id,
                accion: h.accion,
                actividad:
                  h.actividad || '',
                fecha:
                  h.fechaActividad ||
                  h.fecha ||
                  '',
                idx:
                  Number.isInteger(h.idx)
                    ? h.idx
                    : null,
                usuario:
                  h.usuario || '',
                timestamp:
                  h.timestamp || null,
                cambios:
                  h.cambiosCorreccion || []
              }));

            const exactos = candidatos.filter(h =>
              alerta.tipo === 'actividad' &&
              h.accion ===
                'MODIFICAR ACTIVIDAD' &&
              Number.isInteger(alerta.idx) &&
              h.idx === alerta.idx
            );

            const propuesta =
              exactos.length === 1
                ? 'REVISAR CAMBIO EXACTO'
                : candidatos.length
                  ? 'REVISAR MANUALMENTE'
                  : 'SIN EVIDENCIA EN HISTORIAL';

            resultados.push({
              numeroNegocio: numero,
              nombreGrupo:
                grupo.nombreGrupo || '',
              destino:
                grupo.destino || '',
              idGrupo,
              alertaId:
                alerta.id,
              tipo:
                alerta.tipo ||
                'actividad',
              fecha:
                alerta.fecha || '',
              idx:
                Number.isInteger(alerta.idx)
                  ? alerta.idx
                  : null,
              actividad:
                alerta.actividad || '',
              motivo:
                alerta.motivo || '',
              estadoActual:
                alerta.estadoCorreccion ||
                'requiere_correccion',
              coincidenciasExactas:
                exactos.length,
              candidatos:
                candidatos.length,
              propuesta,
              detalle:
                candidatos
            });

            const filaGrupo = resumenGrupos.find(
              fila => fila.idGrupo === idGrupo
            );

            if (candidatos.length) {
              filaGrupo.conEvidencia++;
            } else {
              filaGrupo.sinEvidencia++;
            }
          }
        } catch (error) {
          errores.push({
            numeroNegocio: numero,
            idGrupo,
            error:
              error?.message ||
              String(error)
          });
        }
      }
    }

    await Promise.all(
      Array.from(
        { length: trabajadores },
        () => procesarGrupo()
      )
    );

    resumenGrupos.sort((a, b) =>
      String(a.numeroNegocio).localeCompare(
        String(b.numeroNegocio),
        'es',
        { numeric: true }
      )
    );

    resultados.sort((a, b) =>
      String(a.numeroNegocio).localeCompare(
        String(b.numeroNegocio),
        'es',
        { numeric: true }
      )
    );

    const resumen = {
      anoViaje,
      gruposRevisados:
        resumenGrupos.length,
      gruposConRechazosActivos:
        resumenGrupos.filter(
          g => g.rechazosActivos > 0
        ).length,
      rechazosActivos:
        resultados.length,
      conEvidenciaPosterior:
        resultados.filter(
          r => r.candidatos > 0
        ).length,
      sinEvidenciaEnHistorial:
        resultados.filter(
          r => r.candidatos === 0
        ).length,
      gruposConError:
        errores.length
    };

    console.log(
      'RESUMEN DIAGNÓSTICO 2026 — SIN ESCRITURAS'
    );
    console.table([resumen]);

    console.log(
      'GRUPOS 2026 — IDENTIFICADOS POR NÚMERO DE NEGOCIO'
    );
    console.table(resumenGrupos);

    console.log(
      'RECHAZOS ACTIVOS Y POSIBLES CAMBIOS POSTERIORES'
    );
    console.table(
      resultados.map(
        ({ detalle, ...fila }) => fila
      )
    );

    if (errores.length) {
      console.warn(
        'Grupos que no se pudieron revisar:',
        errores
      );
    }

    return {
      resumen,
      grupos: resumenGrupos,
      alertas: resultados,
      errores
    };
  };

// ===== EDICIÓN MASIVA RT — sin alterar fechas ni estructura del itinerario =====
function rtToast(message, error = false) {
  let host = document.getElementById('rt-save-notices');
  if (!host) {
    host = document.createElement('div');
    host.id = 'rt-save-notices';
    host.setAttribute('aria-live','polite');
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:100000;max-width:min(420px,90vw);display:grid;gap:8px';
    document.body.append(host);
  }
  const item = document.createElement('div');
  item.style.cssText = 'background:white;color:#25264a;border:1px solid #ddd;border-left:5px solid '+(error?'#b45309':'#16803d')+';padding:12px;border-radius:8px;box-shadow:0 3px 15px #0002';
  item.textContent = message+' ';
  const close = document.createElement('button');
  close.type='button'; close.textContent='Cerrar'; close.onclick=()=>item.remove();
  item.append(close); host.append(item);
  if (!error) setTimeout(()=>item.remove(),6500);
}
function rtFingerprint(value) {
  return JSON.stringify(value, (_k,v) => v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
}
function rtNombreVisible(a, fallback='') {
  return String(fallback || a?.actividad || '').trim();
}
function rtDestParts(destino) {
  return [...new Set(String(destino||'').split(/\s+Y\s+/i).map(K).filter(Boolean))];
}
function rtResolveBulkService(a, maps) {
  if(a.actividadManual===true)return {dest:K(a.destinoActividadManual),pack:null};
  const explicit=K(a.servicioDestino);
  const pack=a.servicioId
    ? (explicit ? maps.packs.find(p=>K(p.destino)===explicit&&String(p.id)===String(a.servicioId)) : maps.byId.get(a.servicioId))
    : maps.byName.get(K(a.actividad));
  // An explicit stored destination is authoritative; never infer another despite a catalog collision.
  const resolved=pack && (!explicit||K(pack.destino)===explicit)?pack:null;
  return {dest:explicit||K(resolved?.destino),pack:resolved};
}
function rtBulkDestinationMatches(g, a, maps, selected) {
  const destinoGrupo = K(g.destino);
  const destinoFiltro = K(selected);
  const destinoActividad = rtResolveBulkService(a, maps).dest;

  if (rtDestParts(selected).length > 1) {
    return destinoGrupo === destinoFiltro;
  }

  const esBarilocheMixto =
    destinoFiltro === 'BARILOCHE' &&
    destinoGrupo === 'SUR DE CHILE Y BARILOCHE';

  if (esBarilocheMixto && (!destinoActividad || destinoActividad === destinoGrupo)) {
    return true;
  }

  if (destinoActividad) {
    return destinoActividad === destinoFiltro;
  }

  return destinoGrupo === destinoFiltro;
}
function rtServiceKey(a,resolved={},fallback='') {
  const p=resolved.pack, dest=resolved.dest||K(fallback);
  if(a.actividadManual===true)return JSON.stringify([dest,'manual',K(a.actividad)]);
  const id=a.servicioId||p?.id;
  return id ? JSON.stringify([dest,String(id)]) : JSON.stringify([dest,'nombre',K(a.actividad)]);
}
function rtHistory(tx, g, fecha, idx, before, after, batchId) {
  tx.set(doc(collection(db,'historial')), {
    grupoId:g.id, numeroNegocio:g.numeroNegocio||g.id, nombreGrupo:g.nombreGrupo||'',
    anoViaje:g.anoViaje??'', categoria:'ITINERARIO', accion:'MODIFICAR ACTIVIDAD',
    fecha, fechaActividad:fecha, idx, actividad:after.actividad||'',
    anterior:before.actividad||'', nuevo:after.actividad||'',
    antesObj:before, despuesObj:after, estadoAnterior:before.revision||'pendiente',
    estadoNuevo:'pendiente', usuario:auth.currentUser?.email||'', timestamp:new Date(),
    origen:'EDICION_MASIVA', operacionMasivaId:batchId,
    cambiosCorreccion:obtenerCambiosCorreccionActividad(before,after),
    esCorreccionRevision:before.revision==='rechazado'||!!before.revisionMotivoOriginal,
    path:'itinerario.'+fecha+'['+idx+']'
  });
}
function rtOverlap(a,b) {
  const mins=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s||'')?Number(s.slice(0,2))*60+Number(s.slice(3)):NaN;
  const segments=x=>{const s=mins(x.horaInicio),e=mins(x.horaFin);return !Number.isFinite(s+e)||s===e?[]:e>s?[[s,e]]:[[s,1440],[0,e]];};
  return segments(a).some(x=>segments(b).some(y=>x[0]<y[1]&&y[0]<x[1]));
}
async function rtBulkCommit(rows,batchId) {
  const gid=rows[0].g.id,ref=doc(db,'grupos',gid),affected=new Set();
  for(const r of rows){affected.add(rtDraftSource(r));affected.add(rtDraftTarget(r));}
  const structural=rows.some(r=>r.isNew||rtDraftSource(r)!==rtDraftTarget(r));
  const alertSnap=structural?await getDocs(collection(db,'grupos',gid,'alertas')):null;
  const committed=await runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    if(!snap.exists())throw Error('Grupo no disponible.');
    const g={...snap.data(),id:gid},patch={};
    if(K(g.destino)!==K(rows[0].g.destino)||getAnoTarifaGrupo(g)!==getAnoTarifaGrupo(rows[0].g))throw Error('Cambió el destino o año del grupo.');
    for(const fecha of affected){
      if(!Array.isArray(g.itinerario?.[fecha])||rtFingerprint(g.itinerario[fecha])!==rtFingerprint(rows[0].g.itinerario?.[fecha]))throw Error('La jornada '+fecha+' cambió desde la consulta.');
    }
    const alerts=[];
    if(alertSnap)for(const a of alertSnap.docs){const fresh=await tx.get(a.ref);if(fresh.exists())alerts.push(fresh);}
    const {days,positions}=rtDraftProjectGroup(g,rows);
    const results=[];
    for(const fecha of affected){
      const arr=days.get(fecha);
      patch['itinerario.'+fecha]=arr.map((item,idx)=>{
        if(!item.r)return item.a;
        const before=item.old,motivo=before?.revisionMotivoOriginal||before?.revisionObservacion||before?.rechazoMotivo||'';
        const after={...item.a,...(item.r.isNew?{rtActividadId:crypto.randomUUID()}:{}),revision:'pendiente',revisionObservacion:motivo,revisionMotivoOriginal:motivo,rechazoMotivo:motivo,revisionUsuario:auth.currentUser?.email||'',revisionTimestamp:new Date()};
        if(rtTimeMinutes(after.horaInicio)===null||rtTimeMinutes(after.horaFin)===null)throw Error('Quedan actividades sin horario.');
        results.push({r:item.r,fecha,idx,before,after});
        return after;
      });
      if(structural)patch['revisionDias.'+fecha]={...(g.revisionDias?.[fecha]||{}),estado:'pendiente',usuario:auth.currentUser?.email||'',timestamp:new Date()};
    }
    // Active activity alerts follow their original occurrence, even when indices shift.
    for(const alert of alerts){
      const a=alert.data();
      if(a.resuelta===true||(a.tipo||'actividad')!=='actividad'||!affected.has(a.fecha))continue;
      let idx=a.idx;
      const old=g.itinerario[a.fecha]||[];
      if(!Number.isInteger(idx)){
        const candidates=old.map((v,i)=>K(v.actividad)===K(a.actividad)?i:-1).filter(i=>i>=0);
        if(candidates.length!==1)throw Error('Hay una alerta antigua ambigua en '+a.fecha+'. Revisa primero esa alerta.');
        idx=candidates[0];
      }
      if(!old[idx]|| (a.actividad&&K(a.actividad)!==K(old[idx].actividad)))throw Error('Una alerta no coincide con su actividad en '+a.fecha+'.');
      const loc=positions.get(JSON.stringify([a.fecha,idx]));
      if(!loc)throw Error('No se pudo realinear una alerta.');
      if(loc.fecha!==a.fecha||loc.idx!==a.idx)tx.update(alert.ref,{fecha:loc.fecha,idx:loc.idx});
    }
    for(const x of results){
      if(x.r.isNew||rtDraftSource(x.r)!==x.fecha){
        tx.set(doc(collection(db,'historial')),{grupoId:gid,numeroNegocio:g.numeroNegocio||gid,nombreGrupo:g.nombreGrupo||'',anoViaje:g.anoViaje??'',categoria:'ITINERARIO',accion:x.r.isNew?'CREAR ACTIVIDAD':'MODIFICAR ACTIVIDAD',fecha:x.fecha,fechaActividad:x.fecha,fechaAnterior:x.r.isNew?'':rtDraftSource(x.r),fechaNueva:x.fecha,idx:x.idx,actividad:x.after.actividad||'',anterior:x.before?.actividad||'',nuevo:x.after.actividad||'',antesObj:x.before,despuesObj:x.after,estadoAnterior:x.before?.revision||'',estadoNuevo:'pendiente',usuario:auth.currentUser?.email||'',timestamp:new Date(),origen:'EDICION_MASIVA',operacionMasivaId:batchId,detalle:x.r.isNew?'Creación masiva':'Traslado de '+rtDraftSource(x.r)+' a '+x.fecha,path:'itinerario.'+x.fecha+'['+x.idx+']'});
      }else rtHistory(tx,g,x.fecha,x.idx,x.before,x.after,batchId);
    }
    if(getRevisionGrupo(g).estado!=='pendiente'){
      patch.revisionGrupo={estado:'pendiente',observacion:'Edición masiva de itinerario.',usuario:auth.currentUser?.email||'',timestamp:new Date()};
      patch.estadoRevisionItinerario='PENDIENTE';
      tx.set(doc(collection(db,'historial')),{grupoId:gid,numeroNegocio:g.numeroNegocio||gid,nombreGrupo:g.nombreGrupo||'',anoViaje:g.anoViaje??'',categoria:'REVISION',accion:'GRUPO VUELVE A PENDIENTE',tipoRevision:'grupo',anterior:getRevisionGrupo(g).estado,nuevo:'pendiente',estadoAnterior:getRevisionGrupo(g).estado,estadoNuevo:'pendiente',motivo:patch.revisionGrupo.observacion,usuario:auth.currentUser?.email||'',timestamp:new Date(),operacionMasivaId:batchId});
    }
    tx.update(ref,patch);return results;
  });
  STATS_SIGS_CACHE.delete(gid);
  const warnings=[];
  for(const x of committed){
    if(!x.before)continue;
    try{const changes=obtenerCambiosCorreccionActividad(x.before,x.after);if(rtDraftSource(x.r)!==x.fecha)changes.push({campo:'Fecha',anterior:rtDraftSource(x.r),nuevo:x.fecha});await registrarCorreccionAlertaRevision(gid,{tipo:'actividad',fecha:x.fecha,idx:x.idx,actividad:x.before.actividad},changes,true);}
    catch(e){warnings.push('Alerta '+x.fecha+' · '+x.after.actividad+': '+e.message);}
  }
  return warnings;
}
function rtInstallBulk(){
  if(document.getElementById('rt-bulk-trigger'))return;
  const trigger=document.createElement('button');
  trigger.type='button';trigger.id='rt-bulk-trigger';trigger.textContent='☷ Edición masiva';
  trigger.style.cssText='background:#efbc00;color:#25264a;border:0;border-radius:7px;padding:10px 15px;font-weight:700;cursor:pointer;margin:6px';
  (document.getElementById('btnToggleEdit')||btnHistorial).insertAdjacentElement('afterend',trigger);
  trigger.onclick=()=>rtOpenBulk().catch(e=>rtToast('No se pudo abrir: '+e.message,true));
}
// Planifica creación, traslado y edición usando índices originales estables.
function rtDraftSource(r){return r.originFecha||r.fecha;}
function rtDraftTarget(r){return r.targetFecha||r.fecha;}
function rtDraftKey(r){return JSON.stringify([r.g.id,rtDraftSource(r),r.idx]);}
function rtDraftUpsert(map,r,delta){
  const key=rtDraftKey(r),previous=map.get(key),source=rtDraftSource(r);
  if(previous&&previous.dayFingerprint!==r.dayFingerprint)throw Error('La jornada cambió; vuelve a consultar.');
  const {__targetFecha,...fields}=delta;
  const target=__targetFecha||previous?.targetFecha||r.targetFecha||r.fecha;
  if(!Array.isArray(r.g.itinerario?.[target])||!isFechaReal(target))throw Error('La fecha no pertenece al itinerario del grupo.');
  const patch={...(previous?.patch||{}),...fields};
  for(const k of Object.keys(patch))if((r.a[k]??'')===patch[k])delete patch[k];
  if(r.isNew||target!==source||Object.keys(patch).length)map.set(key,{...r,fecha:source,originFecha:source,targetFecha:target,patch});
  else map.delete(key);
}
function rtDraftProjectGroup(g,plans){
  const edits=new Map(plans.filter(r=>!r.isNew).map(r=>[JSON.stringify([rtDraftSource(r),r.idx]),r]));
  const days=new Map(),positions=new Map();
  for(const [fecha,arr] of Object.entries(g.itinerario||{})){
    if(!Array.isArray(arr))continue;
    days.set(fecha,[]);
    arr.forEach((a,idx)=>{
      const r=edits.get(JSON.stringify([fecha,idx]));
      if(r&&rtDraftTarget(r)!==fecha)return;
      const next=r?{...a,...r.patch}:a;
      positions.set(JSON.stringify([fecha,idx]),{fecha,idx:days.get(fecha).length});
      days.get(fecha).push({a:next,old:a,r,sourceFecha:fecha,sourceIdx:idx});
    });
  }
  for(const r of plans){
    const target=rtDraftTarget(r),source=rtDraftSource(r);
    if(!r.isNew&&target===source)continue;
    if(!days.has(target))throw Error('La fecha destino no existe.');
    const idx=days.get(target).length;
    if(!r.isNew)positions.set(JSON.stringify([source,r.idx]),{fecha:target,idx});
    days.get(target).push({a:{...r.a,...r.patch},old:r.isNew?null:r.a,r,sourceFecha:source,sourceIdx:r.idx});
  }
  return {days,positions};
}
function rtShiftEnd(start,oldStart,oldEnd){
  const minutes=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s||'')?Number(s.slice(0,2))*60+Number(s.slice(3)):NaN;
  const a=minutes(start),b=minutes(oldStart),c=minutes(oldEnd);
  if(!Number.isFinite(a+b+c))throw Error('No se puede conservar la duración: falta un horario válido.');
  const e=(a+(c-b+1440)%1440)%1440;
  return String(Math.floor(e/60)).padStart(2,'0')+':'+String(e%60).padStart(2,'0');
}
function rtTimeMinutes(value){
  const t=String(value||'');
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(t)?Number(t.slice(0,2))*60+Number(t.slice(3)):null;
}
function rtTimeHHMM(m){
  m=((Math.round(m)%1440)+1440)%1440;
  return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
}
function rtTimelineInterval(a){
  const start=rtTimeMinutes(a.horaInicio),end=rtTimeMinutes(a.horaFin);
  if(start===null||end===null)return null;
  return {start,end:end<start?end+1440:end};
}
function rtTimelineMove(interval,delta,resize=false){
  if(resize){
    // A single itinerary occurrence cannot represent 24 hours or more.
    const end=Math.min(interval.start+1439,Math.max(Math.ceil((interval.start+15)/15)*15,Math.round((interval.end+delta)/15)*15));
    return {horaFin:rtTimeHHMM(end)};
  }
  const start=Math.max(0,Math.min(1425,Math.round((interval.start+delta)/15)*15));
  return {horaInicio:rtTimeHHMM(start),horaFin:rtTimeHHMM(start+interval.end-interval.start)};
}
function rtTimelineColor(key){
  const palette=['#506399','#27786b','#a05d22','#734b91','#32638a','#9a4258','#5b7337','#395b83','#805d38'];
  let hash=0;for(const c of String(key))hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;
  return palette[hash%palette.length];
}

// Datos de grupo para el modal (solo lectura).
async function rtBulkCoordinatorDirectory(){
  const byId=new Map(),byEmail=new Map();
  try{
    const snap=await getDocs(collection(db,'coordinadores'));
    snap.forEach(d=>{
      const x=d.data()||{}, nombre=String(x.nombre||x.Nombre||x.coordinador||'').trim();
      const email=String(x.email||x.correo||x.mail||'').trim().toLowerCase();
      if(nombre){byId.set(d.id,nombre);if(x.uid||x.userId)byId.set(String(x.uid||x.userId),nombre);if(email)byEmail.set(email,nombre);}
    });
  }catch(e){console.warn('Directorio de coordinadores no disponible:',e);}
  return {byId,byEmail};
}
function rtBulkGroupInfo(g,directory){
  const names=new Map(),arr=v=>Array.isArray(v)?v:(v&&typeof v==='object'?Object.values(v):(v?[v]:[]));
  const id=v=>directory.byId.get(String(v??'').trim());
  const email=v=>directory.byEmail.get(String(v??'').trim().toLowerCase());
  const add=v=>{if(typeof v!=='string')return;const n=v.trim();if(n&&!n.includes('@'))names.set(K(n),n);};
  const resolve=v=>{
    if(!v)return;
    if(typeof v==='object'){add(id(v.id||v.coordinadorId||v.uid)||email(v.email||v.correo)||v.nombre||v.Nombre||v.nombreCompleto);return;}
    const direct=id(v)||email(v);if(direct)add(direct);
    else if(typeof v==='string'&&/\s/.test(v.trim())&&!v.includes('@'))add(v);
  };
  for(const v of [g.coordinadorId,...arr(g.coordinadorIds),...arr(g.coordinadoresIds)])add(id(v));
  for(const v of [g.coordinadorEmail,...arr(g.coordinadoresEmails),...Object.keys(g.coordinadoresEmailsObj||{})])add(email(v));
  for(const v of [g.coordinador,...arr(g.coordinadores),g.asignadoCoordinador])resolve(v);
  add(g.coordinadorNombre);add(g.nombreCoordinador);
  const count=v=>v===null||v===undefined||String(v).trim()===''?null:(Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null);
  const adultos=count(g.adultos),estudiantes=count(g.estudiantes);
  const plan=count(g.cantidadgrupo)??count(g.pax)??(adultos!==null||estudiantes!==null?(adultos||0)+(estudiantes||0):null);
  const real=count(g.paxViajando?.total);
  const pax=real!==null&&real>0?real:plan;
  return {coordinador:[...names.values()].join(' / ')||'Sin coordinador informado',pax:pax===null?'Pax: sin dato':'Pax: '+pax+(real>0&&plan!==null&&real!==plan?' (plan: '+plan+')':'')};
}
// Exportaciones de jornada: únicamente lectura, no modifican Firebase.
const RT_EXPORT_SCRIPTS=new Map();
function rtLoadExportScript(url,ready){
  if(ready())return Promise.resolve();
  if(!RT_EXPORT_SCRIPTS.has(url))RT_EXPORT_SCRIPTS.set(url,new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=url;script.async=true;
    const timer=setTimeout(()=>{script.remove();reject(Error('Tiempo de espera agotado al cargar exportación.'));},15000);
    script.onload=()=>{clearTimeout(timer);ready()?resolve():reject(Error('La herramienta de exportación no está disponible.'));};
    script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error('No se pudo cargar la herramienta de exportación.'));};
    document.head.append(script);
  }).catch(e=>{RT_EXPORT_SCRIPTS.delete(url);throw e;}));
  return RT_EXPORT_SCRIPTS.get(url);
}
function rtExportTurno(hora){
  const n=rtTimeMinutes(hora);
  if(n===null)return 'SIN HORA';
  if(n<240||n>=1200)return 'NOCHE';
  return n<780?'MAÑANA':'TARDE';
}
function rtExportPax(g){
  const count=v=>v===null||v===undefined||String(v).trim()===''?null:(Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null);
  const plan=count(g.cantidadgrupo)??count(g.pax)??(count(g.adultos)!==null||count(g.estudiantes)!==null?(count(g.adultos)||0)+(count(g.estudiantes)||0):null);
  const real=count(g.paxViajando?.total);
  return {plan,actual:real!==null&&real>0?real:null,pax:real!==null&&real>0?real:plan};
}
function rtExportIsBus(a){
  const n=K(a.actividad);
  return /\bSALIDA\s+(?:EN\s+)?BUS\b|\bTRASLADO\b.*\bBUS\b|\bBUS\s+(?:A|HACIA|DESDE)\b/.test(n);
}
function rtExportIsLunch(a){return /\bALMUERZO\b/.test(K(a.actividad))&&!rtExportIsBus(a);}
function rtExportBusDestination(a){
  return String(a.actividad||'').replace(/^\s*SALIDA\s+(?:EN\s+)?BUS\s*(?:A\s+|HACIA\s+|[-:–]\s*)?/i,'').trim()||String(a.actividad||'');
}
function rtExportGuide(a,activities){
  // A guide is included only when documented in departure notes/name or the immediately following activity.
  const explicit=x=>/\b(?:CON\s+GUIA(?:\s+LOCAL)?|GUIA\s+LOCAL)\b/.test(K((x?.actividad||'')+' '+(x?.notas||'')))&&!/\bSIN\s+GUIA\b/.test(K((x?.actividad||'')+' '+(x?.notas||'')));
  if(explicit(a))return true;
  const index=activities.indexOf(a),next=activities[index+1];
  if(!next||rtExportIsBus(next)||rtExportIsLunch(next)||!explicit(next))return false;
  const dest=K(rtExportBusDestination(a)).replace(/\bCON GUIA(?: LOCAL)?\b/g,'').trim();
  const n=K(next.actividad);
  const clean=n.replace(/\bCON GUIA(?: LOCAL)?\b/g,'').trim();
  return dest.length>=4&&(n.includes(dest)||(clean.length>=4&&dest.includes(clean)));
}
function rtExportBusRows(data){
  return data.groups.flatMap(g=>g.activities.filter(rtExportIsBus).map(a=>({
    fecha:data.fecha,turno:rtExportTurno(a.horaInicio),hora:a.horaInicio||'',destino:rtExportBusDestination(a),negocio:g.negocio,grupo:g.nombre,coord:g.coord,pax:g.pax,guia:rtExportGuide(a,g.activities),notas:a.notas||''
  }))).sort((a,b)=>{const order={MAÑANA:0,TARDE:1,NOCHE:2,'SIN HORA':3};return order[a.turno]-order[b.turno]||(a.turno==='NOCHE'?((rtTimeMinutes(a.hora)??0)+ (rtTimeMinutes(a.hora)<240?1440:0))-((rtTimeMinutes(b.hora)??0)+(rtTimeMinutes(b.hora)<240?1440:0)):a.hora.localeCompare(b.hora));});
}
function rtExportWhatsApp(data,opts={}){
  const bus=rtExportBusRows(data),lines=[data.destino+' · '+data.fecha.split('-').reverse().join('/'),...(data.borrador?['BORRADOR – NO CONFIRMADO']:[])];
  const name=x=>x&&x!=='Sin coordinador informado'?x:'Coordinador sin informar';
  for(const turno of ['MAÑANA','TARDE','NOCHE','SIN HORA']){
    const rows=opts.turnos&&!opts.turnos.includes(turno)?[]:bus.filter(x=>x.turno===turno);
    if(rows.length){lines.push('','*TURNO '+turno+'*');for(const x of rows){
      const coordCount=x.coord&&x.coord!=='Sin coordinador informado'?x.coord.split(' / ').length:0;
      const suffix=(x.pax===null?'pax sin dato':x.pax+' pax')+(coordCount?' + '+(coordCount>1?coordCount+' coordinadores':'coordinador'):' · coord. sin confirmar')+(x.guia?' + guía local':'');
      lines.push((x.hora||'Sin hora')+' – '+x.destino+' ('+suffix+')'+(opts.coord!==false?' · '+name(x.coord):'')+(x.notas?' · '+x.notas:''));
    }}
    if(turno==='MAÑANA'&&opts.lunch!==false){
      const lunches=data.groups.flatMap(g=>g.activities.filter(rtExportIsLunch).map(a=>({g,a}))).sort((x,y)=>String(x.a.horaInicio||'99:99').localeCompare(String(y.a.horaInicio||'99:99')));
      if(lunches.length){lines.push('','*ALMUERZOS*');for(const {g,a} of lunches)lines.push((a.horaInicio||'Sin hora')+' – '+a.actividad+' · '+name(g.coord));}
    }
  }
  if(!bus.length)lines.push('','No se encontraron salidas en bus explícitas.');
  return lines.join('\n');
}
function rtExportFileName(data,ext){return 'RaiTrai-'+data.destino.replace(/[^a-zA-Z0-9_-]+/g,'-')+'-'+data.fecha+(data.borrador?'-BORRADOR':'')+'.'+ext;}
async function rtExportXLS(data){
  await rtLoadExportScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',()=>!!window.XLSX);
  const X=window.XLSX,book=X.utils.book_new();
  const a=[['Fecha','Destino','Estado','Negocio','Grupo','Coordinador','Pax vigente','Pax plan','Inicio','Término','Actividad','Observaciones']];
  for(const g of data.groups)for(const r of g.activities)a.push([data.fecha,data.destino,data.borrador?'BORRADOR':'GUARDADO',String(g.negocio),g.nombre,g.coord,g.pax??'',g.plan??'',r.horaInicio||'',r.horaFin||'',r.actividad||'',r.notas||'']);
  const b=[['Fecha','Estado','Turno','Salida','Destino bus','Negocio','Grupo','Coordinador','Pax vigente','Guía local documentada','Observaciones']];
  for(const r of rtExportBusRows(data))b.push([r.fecha,data.borrador?'BORRADOR':'GUARDADO',r.turno,r.hora,r.destino,String(r.negocio),r.grupo,r.coord,r.pax??'',r.guia?'Sí':'No informado',r.notas]);
  for(const [title,arr,widths] of [['Jornada',a,[14,20,14,12,38,35,12,12,12,12,42,48]],['Buses',b,[14,14,13,12,42,12,38,35,12,24,48]]]){
    const sheet=X.utils.aoa_to_sheet(arr);sheet['!cols']=widths.map(w=>({wch:w}));sheet['!autofilter']={ref:sheet['!ref']};X.utils.book_append_sheet(book,sheet,title);
  }
  X.writeFile(book,rtExportFileName(data,'xlsx'),{bookType:'xlsx'});
}
async function rtExportPDF(data){
  await rtLoadExportScript('https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js',()=>!!window.jspdf?.jsPDF);
  await rtLoadExportScript('https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js',()=>!!window.jspdf?.jsPDF?.API?.autoTable);
  const pdf=new window.jspdf.jsPDF({orientation:'landscape',unit:'mm',format:'a3'}),W=pdf.internal.pageSize.getWidth(),H=pdf.internal.pageSize.getHeight();
  const title='PLANIFICACIÓN DIARIA · '+data.destino,body=[];
  for(const g of data.groups){
    body.push([{content:String(g.negocio)+' · '+g.nombre+'  |  Coordinador: '+g.coord+'  |  Pax: '+(g.pax??'Sin dato'),colSpan:4,styles:{fillColor:[232,237,247],textColor:[37,38,74],fontStyle:'bold'}}]);
    for(const a of g.activities)body.push([a.horaInicio||'Sin hora',a.horaFin||'—',a.actividad||'',a.notas||'']);
  }
  const header=()=>{
    pdf.setFillColor(37,38,74);pdf.rect(0,0,W,27,'F');
    pdf.setTextColor(246,200,107);pdf.setFont('helvetica','bold');pdf.setFontSize(11);pdf.text('RAI TRAI · OPERACIONES',12,9);
    pdf.setTextColor(255,255,255);pdf.setFontSize(19);pdf.text(title,12,19);
    pdf.setFontSize(11);pdf.text(data.fecha.split('-').reverse().join('/')+' · '+data.groups.length+' grupos'+(data.borrador?' · BORRADOR NO CONFIRMADO':''),W-12,19,{align:'right'});
  };
  pdf.autoTable({startY:31,margin:{top:31,left:12,right:12,bottom:12},head:[['Inicio','Término','Actividad','Observaciones']],body,theme:'striped',styles:{fontSize:10,cellPadding:2.3,overflow:'linebreak',textColor:[37,48,71]},headStyles:{fillColor:[80,99,153],textColor:255,fontStyle:'bold'},columnStyles:{0:{cellWidth:24},1:{cellWidth:24},2:{cellWidth:175}},rowPageBreak:'avoid',didDrawPage:header});
  const pages=pdf.getNumberOfPages();for(let i=1;i<=pages;i++){pdf.setPage(i);pdf.setFontSize(9);pdf.setTextColor(100,110,130);pdf.text('Rai Trai Operaciones · '+i+' / '+pages,W-12,H-5,{align:'right'});}
  pdf.save(rtExportFileName(data,'pdf'));
}

async function rtOpenBulk(){
  if(revisionMode){rtToast('Sal del modo revisión antes de editar masivamente.',true);return;}
  if(document.getElementById('rt-bulk-dialog'))return;
  const d=document.createElement('dialog');d.id='rt-bulk-dialog';
  d.style.cssText='width:min(1000px,94vw);max-height:90vh;border:0;border-radius:12px;padding:0;color:#25264a;box-shadow:0 12px 50px #0005';
  d.innerHTML=`
  <div class="rt-bulk-head"><div><strong>Edición masiva de itinerarios</strong><small>Selecciona grupos y revisa los cambios antes de guardarlos</small></div><button type="button" data-id="close">Cerrar ×</button></div>
  <div class="rt-bulk-body">
    <div data-id="status" role="status">Cargando grupos del año operativo…</div>
    <div data-id="savedBanner" hidden class="rt-saved-banner" role="status"></div>
    <div class="rt-selection-tools"><label class="rt-field-control">Modo de edición<select data-id="mode"><option value="actividad">Cambio masivo de horarios</option><option value="jornada">Edición por bloques de jornada</option></select></label><strong data-id="draftCount"></strong></div>
    <p class="rt-section-title">1. Buscar actividad o jornada</p>
    <div class="rt-fields">
      <label class="rt-field-control">Destino<select data-id="dest"></select></label>
      <label class="rt-field-control" data-id="activityFilter">Actividad<input data-id="searchAct" placeholder="Filtrar actividad"><select data-id="act"></select></label>
      <label class="rt-field-control">Fecha<select data-id="date"></select></label>
      <label class="rt-field-control">Grupo o negocio<input data-id="search" placeholder="Buscar colegio o número"></label>
    </div>
    <div class="rt-selection-tools"><button type="button" data-id="addActivity">+ Agregar actividad</button><button type="button" data-id="moveSelected">Trasladar seleccionadas a otro día</button></div>
    <div data-id="structPanel" hidden class="rt-struct-panel"></div>
    <div class="rt-selection-tools rt-export-tools"><button type="button" data-id="pdf">Descargar PDF</button><button type="button" data-id="excel">Exportar Excel</button><button type="button" data-id="buses">Buses · WhatsApp</button><small>Jornada seleccionada · incluye borrador si existe</small></div>
    <div data-id="busPanel" hidden class="rt-struct-panel"></div>
    <p class="rt-section-title">2. Seleccionar actividades</p>
    <div class="rt-selection-tools" data-id="selectTools"><button type="button" data-id="visible">Seleccionar visibles</button><button type="button" data-id="all">Todos los resultados</button><button type="button" data-id="clear">Limpiar</button><strong data-id="count"></strong></div>
    <label class="rt-check-title" data-id="durationToggle"><input type="checkbox" data-id="keepDuration"> Mantener duración original al cambiar inicio</label>
    <div data-id="matrixTools" hidden class="rt-tl-tools"><small>Arrastra horizontalmente en pasos de 15 min · extremo derecho: duración · doble clic o Enter: editar horario o trasladar · clic derecho: trasladar · arrastra los pendientes sin hora a la fila del grupo. Borde rojo = posible superposición.</small></div>
    <div data-id="rows"></div>
    <div data-id="blockFields">
    <p class="rt-section-title">3. Modificar únicamente los campos marcados</p>
    <div class="rt-fields rt-change-fields">
      <label class="rt-field-control"><span class="rt-check-title"><input type="checkbox" data-id="cStart"> Hora inicio</span><input type="time" data-id="start"></label>
      <label class="rt-field-control"><span class="rt-check-title"><input type="checkbox" data-id="cEnd"> Hora término</span><input type="time" data-id="end"></label>
      <label class="rt-field-control"><span class="rt-check-title"><input type="checkbox" data-id="cAct"> Reemplazar actividad</span><select data-id="replacement"></select></label>
    </div>
    <button type="button" data-id="apply">Añadir cambios seleccionados al borrador</button>
    </div>
    <details class="rt-draft-panel" data-id="draftPanel"><summary>Ver cambios acumulados</summary><div data-id="draftRows"></div><button type="button" data-id="resetDraft">Descartar todo el borrador</button></details>
    <p class="rt-note">Puedes cambiar actividad, fecha o modo sin perder el borrador. Nada se guarda hasta confirmar.</p>
    <div data-id="result" class="rt-result" role="status"></div>
    <div class="rt-bulk-actions"><button type="button" data-id="preview">Revisar planificación completa</button><button type="button" data-id="save" disabled>Confirmar y guardar</button></div>
  </div>`;
  document.body.append(d);d.showModal();
  const q=id=>d.querySelector('[data-id="'+id+'"]');
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let busy=false,groups=[],rows=[],selected=new Set(),plans=[],services=[],generation=0,loadingDest=false,finished=false;
  const draftMap=new Map();
  let baseRows=[],destRecords=[],nextRowId=0,exportBlocked=false;
  const ids=new Map();
  const stableId=r=>{const k=rtDraftKey(r);if(!ids.has(k))ids.set(k,nextRowId++);return ids.get(k);};
  function syncRows(){
    const result=[],seen=new Set();
    for(const r of [...baseRows,...draftMap.values()].filter(r=>destRecords.some(x=>x.g.id===r.g.id))){
      const key=rtDraftKey(r);if(seen.has(key))continue;seen.add(key);
      const draft=draftMap.get(key);if(r.isNew&&!draft)continue;
      const next={...r,...(draft||{}),originFecha:rtDraftSource(r),fecha:draft?rtDraftTarget(draft):r.fecha,id:stableId(r)};
      const a={...next.a,...(draft?.patch||{})};
      if(!rtBulkDestinationMatches(next.g,a,next.maps,q('dest').value))continue;
      if(draft?.patch&&Object.prototype.hasOwnProperty.call(draft.patch,'servicioId')){next.resolved=rtResolveBulkService(a,next.maps);next.key=rtServiceKey(a,next.resolved,next.g.destino);}
      result.push(next);
    }
    rows=result;
  }
  function availableDates(){return [...new Set(destRecords.flatMap(({g})=>Object.keys(g.itinerario||{}).filter(f=>isFechaReal(f)&&Array.isArray(g.itinerario[f]))))].sort(sortDiasItinerario);}
  function exportData(){
    if(busy||loadingDest||exportBlocked)throw Error('Espera a que finalice la consulta o vuelve a abrir el editor.');
    const fecha=q('date').value,dest=q('dest').value;
    if(!fecha||!dest)throw Error('Selecciona destino y una fecha específica.');
    if(!q('structPanel').hidden||d.querySelector('.rt-tl-exact'))throw Error('Aplica o cancela primero la edición abierta.');
    const result=[];
    const search=K(q('search').value);
    for(const {g,maps} of destRecords){
      if(!Array.isArray(g.itinerario?.[fecha])||!K(g.nombreGrupo+' '+g.numeroNegocio).includes(search))continue;
      const drafts=[...draftMap.values()].filter(r=>r.g.id===g.id);
      const projected=rtDraftProjectGroup(g,drafts).days.get(fecha)||[];
      const activities=projected.map(x=>x.a).filter(a=>rtBulkDestinationMatches(g,a,maps,dest)).sort((a,b)=>String(a.horaInicio||'99:99').localeCompare(String(b.horaInicio||'99:99')));
      if(!activities.length)continue;
      const pax=rtExportPax(g);
      result.push({negocio:g.numeroNegocio||g.id,nombre:g.nombreGrupo||'',coord:groupInfo(g).coordinador,pax:pax.pax,plan:pax.plan,activities});
    }
    if(!result.length)throw Error('No hay actividades para exportar en esta jornada.');
    const borrador=[...draftMap.values()].some(r=>destRecords.some(x=>x.g.id===r.g.id)&&K(r.g.nombreGrupo+' '+r.g.numeroNegocio).includes(search)&&[rtDraftSource(r),rtDraftTarget(r)].includes(fecha));
    return {fecha,destino:dest,groups:result,borrador};
  }
  async function exportClick(id,exporter){
    const button=q(id);
    try{const data=exportData();button.disabled=true;await exporter(data);rtToast('Archivo generado.');}
    catch(e){rtToast(e.message,true);}
    finally{button.disabled=busy||exportBlocked;}
  }
  q('pdf').onclick=()=>exportClick('pdf',rtExportPDF);
  q('excel').onclick=()=>exportClick('excel',rtExportXLS);
  q('buses').onclick=()=>{
    try{
      const data=exportData(),panel=q('busPanel');panel.hidden=false;
      panel.innerHTML='<strong>Texto operativo para WhatsApp · '+esc(data.fecha)+' '+esc(data.destino)+'</strong>'+(data.borrador?'<p>ATENCIÓN: incluye cambios sin guardar.</p>':'')+'<div class="rt-bus-options"><label><input type="checkbox" data-turno="MAÑANA" checked> Mañana</label><label><input type="checkbox" data-turno="TARDE" checked> Tarde</label><label><input type="checkbox" data-turno="NOCHE" checked> Noche</label><label><input type="checkbox" data-turno="SIN HORA" checked> Sin hora</label><label><input type="checkbox" data-bus-lunch checked> Almuerzos</label><label><input type="checkbox" data-bus-coord checked> Nombre coordinador</label></div><small>Turnos: mañana 04:00–12:59, tarde 13:00–19:59, noche 20:00–03:59. Edita el texto antes de copiar; agrega cantidad de buses o rebotes manualmente.</small><textarea data-bus-text rows="12" aria-label="Texto para WhatsApp"></textarea><div class="rt-selection-tools"><button type="button" data-bus-copy>Copiar texto</button><button type="button" data-bus-regenerate>Regenerar texto</button><button type="button" data-bus-close>Cerrar texto</button></div>';
      const textEl=panel.querySelector('[data-bus-text]');
      const generate=()=>{textEl.value=rtExportWhatsApp(data,{turnos:[...panel.querySelectorAll('[data-turno]:checked')].map(el=>el.dataset.turno),lunch:panel.querySelector('[data-bus-lunch]').checked,coord:panel.querySelector('[data-bus-coord]').checked});};
      generate();
      panel.querySelector('[data-bus-regenerate]').onclick=()=>{if(confirm('¿Regenerar el texto y reemplazar los ajustes manuales?'))generate();};
      panel.querySelector('[data-bus-close]').onclick=()=>{panel.hidden=true;panel.innerHTML='';};
      panel.querySelector('[data-bus-copy]').onclick=async()=>{try{await navigator.clipboard.writeText(textEl.value);rtToast('Texto copiado. Listo para pegar en WhatsApp.');}catch(e){textEl.focus();textEl.select();try{if(document.execCommand('copy'))rtToast('Texto copiado.');else rtToast('Seleccionado: presiona Ctrl+C para copiar.',true);}catch(_){rtToast('Seleccionado: presiona Ctrl+C para copiar.',true);}}};
      panel.scrollIntoView({block:'nearest'});
    }catch(e){rtToast(e.message,true);}
  };
  function showStruct(title,body){
    invalidate();const panel=q('structPanel');panel.hidden=false;panel.innerHTML='<strong>'+esc(title)+'</strong>'+body+'<button type="button" data-struct-cancel>Cancelar</button>';
    panel.querySelector('[data-struct-cancel]').onclick=()=>{panel.hidden=true;panel.innerHTML='';};
    panel.scrollIntoView({block:'nearest'});
    return panel;
  }
  function closeStruct(){q('structPanel').hidden=true;q('structPanel').innerHTML='';}
  function finishStruct(next){draftMap.clear();for(const [k,v] of next)draftMap.set(k,v);closeStruct();selected.clear();invalidate();syncRows();actOptions();drawDraft();}
  function newActivity(prefGroup='',prefStart=''){
    if(busy||loadingDest||finished)return;
    const date=q('date').value;if(!date){rtToast('Selecciona una fecha específica.',true);return;}
    const eligible=destRecords.filter(({g})=>Array.isArray(g.itinerario?.[date]));
    const destOptions=rtDestParts(q('dest').value);
    const panel=showStruct('Agregar actividad · '+date,
      '<div class="rt-fields"><label>Tipo de actividad<select data-add-type><option value="catalogo">Servicio del catálogo</option><option value="manual">Crear actividad nueva</option></select></label><label data-catalog-field>Servicio del catálogo<select data-add-service><option value="">Seleccionar servicio</option>'+services.map((v,i)=>'<option value="'+i+'">'+esc(v.nombre)+' · '+esc(v.destino)+'</option>').join('')+'</select></label><label data-manual-field hidden>Nombre de actividad<input data-add-name maxlength="180" placeholder="Ej. TRASLADO AL HOTEL"></label><label data-manual-dest hidden>Destino de ejecución<select data-add-dest>'+destOptions.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join('')+'</select></label></div><div class="rt-struct-groups"></div><label><input type="checkbox" data-add-all> Seleccionar todos los compatibles</label><div class="rt-fields"><label>Inicio (opcional)<input type="time" data-add-start value="'+esc(prefStart)+'"></label><label>Término (opcional)<input type="time" data-add-end value="'+esc(prefStart?rtTimeHHMM(rtTimeMinutes(prefStart)+60):'')+'"></label><label>Duración si queda pendiente (minutos)<input type="number" min="1" max="1439" value="60" data-add-duration></label></div><label>Observaciones<textarea data-add-notes rows="2" placeholder="Indicaciones opcionales"></textarea></label><button type="button" data-add-apply>Añadir al borrador</button>');
    const type=panel.querySelector('[data-add-type]'),svEl=panel.querySelector('[data-add-service]'),manualDest=panel.querySelector('[data-add-dest]'),list=panel.querySelector('.rt-struct-groups'),all=panel.querySelector('[data-add-all]');
    let candidates=[];
    function showGroups(){
      const manual=type.value==='manual',sv=svEl.value===''?null:services[Number(svEl.value)];
      panel.querySelector('[data-catalog-field]').hidden=manual;
      panel.querySelector('[data-manual-field]').hidden=!manual;
      panel.querySelector('[data-manual-dest]').hidden=!manual;
      candidates=manual?eligible.filter(({g})=>rtDestParts(g.destino).includes(manualDest.value)||K(g.destino)===manualDest.value):
        sv?eligible.filter(({g,maps})=>getAnoTarifaGrupo(g)===sv.anoTarifa&&maps.packs.some(x=>String(x.id)===String(sv.id)&&K(x.destino)===K(sv.destino))):[];
      list.innerHTML=candidates.map(({g},i)=>'<label><input type="checkbox" data-add-group="'+i+'" '+(g.id===prefGroup?'checked':'')+'> '+esc(g.numeroNegocio)+' · '+esc(g.nombreGrupo)+' · '+esc(groupInfo(g).pax)+'</label>').join('')||'Selecciona un servicio o actividad manual compatible.';
      all.checked=!!candidates.length&&[...list.querySelectorAll('input')].every(el=>el.checked);
    }
    type.onchange=showGroups;svEl.onchange=showGroups;manualDest.onchange=showGroups;all.onchange=()=>list.querySelectorAll('input').forEach(el=>el.checked=all.checked);
    showGroups();
    panel.querySelector('[data-add-apply]').onclick=()=>{
      try{
        const manual=type.value==='manual',sv=svEl.value===''?null:services[Number(svEl.value)];
        const manualName=panel.querySelector('[data-add-name]').value.trim().toUpperCase();
        const picked=[...list.querySelectorAll('input:checked')].map(el=>candidates[Number(el.dataset.addGroup)]);
        if((manual?!manualName:!sv)||!picked.length)throw Error('Completa la actividad y selecciona grupos.');
        const start=panel.querySelector('[data-add-start]').value,end=panel.querySelector('[data-add-end]').value,duration=Number(panel.querySelector('[data-add-duration]').value),notes=panel.querySelector('[data-add-notes]').value.trim();
        if(!!start!==!!end)throw Error('Completa ambas horas o déjalas vacías.');
        if(!Number.isInteger(duration)||duration<1||duration>1439)throw Error('Duración inválida.');
        const next=new Map(draftMap);
        for(const {g,maps} of picked){
          const adults=Number(g.adultos)||0,students=Number(g.estudiantes)||0;
          const pax=g.cantidadgrupo!==null&&g.cantidadgrupo!==undefined&&g.cantidadgrupo!==''?Number(g.cantidadgrupo):adults+students;
          const dest=manual?manualDest.value:K(sv.destino);
          const link=manual?{actividad:manualName,actividadManual:true,destinoActividadManual:dest,servicioId:null,servicioNombre:null,servicioDestino:null}:{actividad:sv.nombre,servicioId:sv.id,servicioNombre:sv.nombre,servicioDestino:sv.destino};
          const a={...link,horaInicio:start,horaFin:end,adultos:adults,estudiantes:students,pasajeros:Number.isFinite(pax)?pax:adults+students,notas:notes,revision:'pendiente'};
          const resolved={dest,pack:manual?null:sv};
          const r={g,maps,a,fecha:date,originFecha:date,idx:'new:'+crypto.randomUUID(),isNew:true,pendingDuration:duration,resolved,key:rtServiceKey(a,resolved,g.destino),dayFingerprint:rtFingerprint(g.itinerario[date])};
          rtDraftUpsert(next,r,{});
        }
        finishStruct(next);rtToast('Actividades añadidas al borrador.');
      }catch(e){rtToast(e.message,true);}
    };
  }
  function moveActivities(list){
    if(busy||loadingDest||finished||!list.length){rtToast('Selecciona actividades para trasladar.',true);return;}
    const dates=availableDates().filter(f=>list.every(r=>Array.isArray(r.g.itinerario?.[f])));
    const panel=showStruct('Trasladar '+list.length+' actividad(es)','<label>Día de destino<select data-move-date><option value="">Seleccionar fecha</option>'+dates.map(f=>'<option value="'+esc(f)+'">'+esc(formatDiaItinerario(f))+'</option>').join('')+'</select></label><label><input type="checkbox" data-keep-time> Conservar horario actual</label><button type="button" data-move-apply>Trasladar al borrador</button>');
    panel.querySelector('[data-move-apply]').onclick=()=>{
      try{
        const date=panel.querySelector('[data-move-date]').value,keep=panel.querySelector('[data-keep-time]').checked;
        if(!date||!dates.includes(date))throw Error('Selecciona una fecha válida para todos los grupos.');
        const next=new Map(draftMap);
        for(const r of list){
          if(r.fecha===date)continue;
          const current=effective(r),interval=rtTimelineInterval(current),duration=interval?Math.max(1,interval.end-interval.start):(r.pendingDuration||60);
          rtDraftUpsert(next,{...r,pendingDuration:duration},{__targetFecha:date,...(keep?{}:{horaInicio:'',horaFin:''})});
        }
        finishStruct(next);rtToast('Traslado incorporado al borrador.');
      }catch(e){rtToast(e.message,true);}
    };
  }
  q('addActivity').onclick=()=>newActivity();
  q('moveSelected').onclick=()=>moveActivities(matches().filter(r=>selected.has(r.id)));
  let coordDirectory={byId:new Map(),byEmail:new Map()};
  const groupInfo=g=>rtBulkGroupInfo(g,coordDirectory);
  const effective=r=>({...r.a,...(draftMap.get(rtDraftKey(r))?.patch||{})});
  const isMatrix=()=>q('mode').value==='jornada';
  const catalogCache=new Map();
  const catalogFor=g=>{const key=JSON.stringify([getAnoTarifaGrupo(g),K(g.destino)]);if(!catalogCache.has(key))catalogCache.set(key,getServiciosMaps(g.destino,g).catch(e=>{catalogCache.delete(key);throw e;}));return catalogCache.get(key);};
  const setOptions=(el,options)=>{el.replaceChildren(...options.map(([v,t])=>new Option(t,v)));};
  const invalidate=()=>{plans=[];q('save').disabled=true;q('result').textContent='';q('busPanel').hidden=true;q('busPanel').innerHTML='';};
  const close=()=>{if(!busy&&(!draftMap.size||confirm('Hay '+draftMap.size+' cambios sin guardar. ¿Descartar el borrador?'))){d.close();d.remove();}};
  function drawDraft(){
    q('draftCount').textContent=draftMap.size+' cambios sin guardar';
    q('draftPanel').querySelector('summary').textContent='Ver cambios acumulados ('+draftMap.size+')';
    q('draftRows').innerHTML=[...draftMap.values()].map((r,i)=>'<div class="rt-draft-line"><span><strong>'+esc(r.g.numeroNegocio)+' · '+esc(r.g.nombreGrupo)+'</strong><br>'+esc(r.isNew?'Nueva · '+rtDraftTarget(r):rtDraftSource(r)+(rtDraftSource(r)!==rtDraftTarget(r)?' → '+rtDraftTarget(r):''))+' · '+esc(rtNombreVisible(r.a))+' '+esc(r.a.horaInicio)+'–'+esc(r.a.horaFin)+' → '+esc(rtNombreVisible(effective(r)))+' '+esc(effective(r).horaInicio)+'–'+esc(effective(r).horaFin)+'</span><button type="button" data-undo="'+i+'">Quitar</button></div>').join('')||'<p>Sin cambios acumulados.</p>';
    const keys=[...draftMap.keys()];
    q('draftRows').querySelectorAll('[data-undo]').forEach(el=>el.onclick=()=>{draftMap.delete(keys[Number(el.dataset.undo)]);selected.clear();invalidate();actOptions();drawDraft();});
    q('resetDraft').disabled=!draftMap.size;
  }
  function updateMode(){
    d.querySelector('.rt-tl-exact')?.remove();closeStruct();q('moveSelected').hidden=isMatrix();q('activityFilter').hidden=isMatrix();q('selectTools').hidden=isMatrix();q('blockFields').hidden=isMatrix();q('matrixTools').hidden=!isMatrix();q('durationToggle').hidden=isMatrix();
    selected.clear();invalidate();draw();
  }
  q('resetDraft').onclick=()=>{if(draftMap.size&&confirm('¿Descartar todos los cambios del borrador?')){draftMap.clear();selected.clear();invalidate();actOptions();drawDraft();}};
  q('mode').onchange=updateMode;
  q('close').onclick=close;d.addEventListener('cancel',e=>{e.preventDefault();close();});
  function matches(){return isMatrix()?rows:rows.filter(r=>r.key===q('act').value);}
  function visible(){return matches().filter(r=>(!q('date').value||r.fecha===q('date').value)&&K(r.g.nombreGrupo+' '+r.g.numeroNegocio).includes(K(q('search').value)));}
  let timelineViewKey='';
  function drawTimeline(){
    const host=q('rows'),fecha=q('date').value;
    if(!fecha){host.innerHTML='<p class="rt-matrix-empty">Selecciona una fecha para planificar la jornada.</p>';timelineViewKey='';return;}
    const list=visible(), viewKey=q('dest').value+'|'+fecha;
    const eligible=destRecords.filter(({g})=>Array.isArray(g.itinerario?.[fecha])&&K(g.nombreGrupo+' '+g.numeroNegocio).includes(K(q('search').value)));
    if(!eligible.length){host.textContent='Sin grupos para esta jornada.';timelineViewKey='';return;}
    const scroll=timelineViewKey===viewKey?{left:host.scrollLeft,top:host.scrollTop}:null;
    timelineViewKey=viewKey;
    const sets=new Map(eligible.map(({g})=>[g.id,[]]));
    for(const r of list){if(!sets.has(r.g.id))sets.set(r.g.id,[]);sets.get(r.g.id).push(r);}
    const valid=list.map(r=>rtTimelineInterval(effective(r))).filter(Boolean);
    const maxEnd=Math.max(1440,...valid.map(i=>i.end));
    const slots=Math.ceil(maxEnd/30),slotPx=64,width=slots*slotPx,px=slotPx/30;
    const ticks=Array.from({length:slots},(_,i)=>'<span class="rt-tl-tick">'+rtTimeHHMM(i*30)+(i*30===1440?' +1':'')+'</span>').join('');
    const rowsHTML=[...sets.entries()].map(([gid,rs])=>{
      const group=eligible.find(({g})=>g.id===gid)?.g||rs[0]?.g;
      const lanes=[],items=[],invalid=[];
      const sorted=rs.map(r=>({r,interval:rtTimelineInterval(effective(r))})).sort((a,b)=>(a.interval?.start??Infinity)-(b.interval?.start??Infinity));
      for(const {r,interval} of sorted){
        if(!interval){invalid.push(r);continue;}
        let lane=lanes.findIndex(end=>end<=interval.start);
        if(lane<0)lane=lanes.length;
        lanes[lane]=Math.max(interval.end,interval.start+5);
        const conflict=sorted.some(x=>x.r.id!==r.id&&x.interval&&interval.start<x.interval.end&&x.interval.start<interval.end);
        const a=effective(r),changed=draftMap.has(rtDraftKey(r)),name=rtNombreVisible(a);
        const left=interval.start*px, blockWidth=Math.max(16,(interval.end-interval.start)*px);
        items.push('<div tabindex="0" role="button" aria-label="'+esc(name+' '+a.horaInicio+' a '+a.horaFin)+'" title="'+esc(name+' · '+a.horaInicio+' – '+a.horaFin+' · doble clic para editar')+'" class="rt-tl-block '+(changed?'rt-tl-changed ':'')+(conflict?'rt-tl-conflict':'')+'" data-tl-id="'+r.id+'" style="left:'+left+'px;top:'+(6+lane*55)+'px;width:'+blockWidth+'px;background:'+rtTimelineColor(r.key)+'"><span class="rt-tl-name">'+esc(name)+'</span><span class="rt-tl-hours">'+esc(a.horaInicio)+'–'+esc(a.horaFin)+'</span><span class="rt-tl-resize" title="Arrastra para cambiar término"></span></div>');
      }
      const height=Math.max(67,lanes.length*55+12);
      return '<div class="rt-tl-row"><div class="rt-tl-group"><strong>'+esc(group.numeroNegocio)+' · '+esc(group.nombreGrupo)+'</strong><small>'+esc(group.destino)+'</small><small class="rt-tl-coordinator">Coord.: '+esc(groupInfo(group).coordinador)+'</small><small class="rt-tl-pax">'+esc(groupInfo(group).pax)+'</small><button type="button" data-add-row="'+esc(gid)+'">+ Bloque</button>'+invalid.map(r=>'<button type="button" draggable="true" data-exact-id="'+r.id+'">Sin hora: '+esc(rtNombreVisible(effective(r)))+' · '+esc(draftMap.get(rtDraftKey(r))?.pendingDuration||r.pendingDuration||60)+' min</button>').join('')+'</div><div class="rt-tl-track" style="width:'+width+'px;min-height:'+height+'px">'+items.join('')+'</div></div>';
    }).join('');
    host.innerHTML='<div class="rt-timeline" style="--rt-slot:'+slotPx+'px;--rt-timewidth:'+width+'px"><div class="rt-tl-header"><div class="rt-tl-group">Grupo</div><div class="rt-tl-axis" style="width:'+width+'px">'+ticks+'</div></div>'+rowsHTML+'</div>';
    if(scroll){host.scrollLeft=scroll.left;host.scrollTop=scroll.top;}else{host.scrollLeft=Math.max(0,((valid.length?Math.min(...valid.map(i=>i.start)):480)-60)*px);host.scrollTop=0;}
    const findRow=id=>rows.find(r=>r.id===Number(id));
    function exact(r){
      if(!r||busy||finished)return;
      invalidate();
      const a=effective(r);
      const form=document.createElement('div');form.className='rt-tl-exact';
      form.innerHTML='<strong>'+esc(rtNombreVisible(a))+'</strong><label>Inicio<input type="time" value="'+esc(a.horaInicio)+'"></label><label>Término<input type="time" value="'+esc(a.horaFin)+'"></label><button type="button" data-action="apply">Aplicar al borrador</button><button type="button" data-action="move">Trasladar a otro día</button><button type="button" data-action="cancel">Cancelar</button>';
      d.querySelector('.rt-tl-exact')?.remove();q('matrixTools').append(form);
      const [start,end]=form.querySelectorAll('input');
      form.querySelector('[data-action="cancel"]').onclick=()=>form.remove();
      form.querySelector('[data-action="move"]').onclick=()=>{form.remove();moveActivities([r]);};
      form.querySelector('[data-action="apply"]').onclick=()=>{
        if(rtTimeMinutes(start.value)===null||rtTimeMinutes(end.value)===null){rtToast('Completa ambas horas.',true);return;}
        rtDraftUpsert(draftMap,r,{horaInicio:start.value,horaFin:end.value});form.remove();invalidate();drawDraft();drawTimeline();
      };
      start.focus();
    }
    host.querySelectorAll('[data-exact-id]').forEach(el=>{
      el.onclick=()=>exact(findRow(el.dataset.exactId));
      el.ondragstart=e=>{e.dataTransfer.setData('text/plain',el.dataset.exactId);e.dataTransfer.effectAllowed='move';};
    });
    host.querySelectorAll('[data-add-row]').forEach(el=>el.onclick=()=>newActivity(el.dataset.addRow));
    host.querySelectorAll('.rt-tl-row').forEach((row,index)=>{
      const gid=[...sets.keys()][index],track=row.querySelector('.rt-tl-track');
      track.ondblclick=e=>{if(e.target.closest('.rt-tl-block')||busy||finished)return;const start=Math.max(0,Math.min(1425,Math.floor((e.clientX-track.getBoundingClientRect().left)/px/15)*15));newActivity(gid,rtTimeHHMM(start));};
      track.ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='move';};
      track.ondrop=e=>{
        e.preventDefault();const r=findRow(e.dataTransfer.getData('text/plain'));
        if(!r||r.g.id!==gid||rtTimelineInterval(effective(r))||busy||finished)return;
        const start=Math.max(0,Math.min(1425,Math.round((e.clientX-track.getBoundingClientRect().left)/px/15)*15));
        const duration=draftMap.get(rtDraftKey(r))?.pendingDuration||r.pendingDuration||60;
        rtDraftUpsert(draftMap,r,{horaInicio:rtTimeHHMM(start),horaFin:rtTimeHHMM(start+duration)});
        invalidate();drawDraft();draw();
      };
    });
    host.querySelectorAll('[data-tl-id]').forEach(el=>{
      const r=findRow(el.dataset.tlId),a=effective(r),interval=rtTimelineInterval(a);
      el.ondblclick=e=>{e.preventDefault();exact(r);};
      el.oncontextmenu=e=>{e.preventDefault();moveActivities([r]);};
      el.onkeydown=e=>{
        if(e.key==='Enter'||e.key===' '){e.preventDefault();exact(r);return;}
        if(!['ArrowLeft','ArrowRight'].includes(e.key)||busy||finished)return;
        e.preventDefault();rtDraftUpsert(draftMap,r,rtTimelineMove(interval,e.key==='ArrowLeft'?-15:15,e.shiftKey));invalidate();drawDraft();drawTimeline();
        host.querySelector('[data-tl-id="'+r.id+'"]')?.focus({preventScroll:true});
      };
      el.onpointerdown=e=>{
        if(e.button!==0||busy||finished)return;
        const resize=!!e.target.closest('.rt-tl-resize'),x=e.clientX,initialScroll=host.scrollLeft,pid=e.pointerId;
        let moved=false,delta=0;
        el.setPointerCapture(pid);
        const cleanup=()=>{el.onpointermove=null;el.onpointerup=null;el.onpointercancel=null;el.onlostpointercapture=null;el.classList.remove('rt-tl-dragging');};
        el.onpointermove=ev=>{
          const raw=ev.clientX-x+host.scrollLeft-initialScroll;
          if(!moved&&Math.abs(raw)<5)return;
          moved=true;el.classList.add('rt-tl-dragging');
          delta=raw/px;
          const patch=rtTimelineMove(interval,delta,resize),next=rtTimelineInterval({...a,...patch});
          // Calculate relative to actual origin, not the 30-min grid position.
          if(resize)el.style.width=Math.max(16,(next.end-interval.start)*px)+'px';
          else el.style.left=next.start*px+'px';
          el.querySelector('.rt-tl-hours').textContent=(patch.horaInicio||a.horaInicio)+'–'+(patch.horaFin||a.horaFin);
        };
        el.onpointerup=()=>{
          cleanup();
          if(!moved){if(e.pointerType==='touch')exact(r);return;}
          try{rtDraftUpsert(draftMap,r,rtTimelineMove(interval,delta,resize));invalidate();drawDraft();drawTimeline();}catch(err){drawTimeline();rtToast(err.message,true);}
        };
        el.onpointercancel=()=>{cleanup();drawTimeline();};
        el.onlostpointercapture=()=>{cleanup();if(moved)drawTimeline();};
      };
    });
  }
  function draw(){
    syncRows();
    if(isMatrix()){drawTimeline();return;}
    const list=visible(),dates=[...new Set(list.map(r=>r.fecha))].sort(sortDiasItinerario);
    q('rows').innerHTML=dates.map(f=>{const rs=list.filter(r=>r.fecha===f);return '<div class="rt-date"><label><input type="checkbox" data-date="'+esc(f)+'" '+(rs.every(r=>selected.has(r.id))?'checked':'')+'> '+esc(formatDiaItinerario(f))+' · '+rs.length+' actividades</label></div>'+rs.map(r=>'<label class="rt-line"><input type="checkbox" data-row="'+r.id+'" '+(selected.has(r.id)?'checked':'')+'><span style="flex:1">'+esc(r.g.numeroNegocio)+' · '+esc(r.g.nombreGrupo)+'<br><small>'+esc(rtNombreVisible(effective(r)))+(draftMap.has(rtDraftKey(r))?' · BORRADOR':'')+' · '+esc(r.g.destino)+'</small><br><small class="rt-tl-coordinator">Coord.: '+esc(groupInfo(r.g).coordinador)+'</small><br><small class="rt-tl-pax">'+esc(groupInfo(r.g).pax)+'</small></span><span>'+esc(effective(r).horaInicio)+' – '+esc(effective(r).horaFin)+'</span></label>').join('');}).join('')||'Sin coincidencias.';
    q('count').textContent=selected.size+' seleccionadas / '+matches().length+' actividades';
    q('rows').querySelectorAll('[data-row]').forEach(el=>el.onchange=()=>{el.checked?selected.add(Number(el.dataset.row)):selected.delete(Number(el.dataset.row));invalidate();draw();});
    q('rows').querySelectorAll('[data-date]').forEach(el=>el.onchange=()=>{list.filter(r=>r.fecha===el.dataset.date).forEach(r=>el.checked?selected.add(r.id):selected.delete(r.id));invalidate();draw();});
  }
  function chooseActivity(){
    selected.clear();invalidate();
    const oldDate=q('date').value;
    setOptions(q('date'),[['','Todas las fechas'],...availableDates().map(f=>[f,formatDiaItinerario(f)])]);
    if([...q('date').options].some(o=>o.value===oldDate))q('date').value=oldDate;
    draw();
  }
  function actOptions(){
    syncRows();
    const map=new Map();rows.forEach(r=>map.set(r.key,(r.resolved.pack?.nombre||r.a.servicioNombre||r.a.actividad)+(r.resolved.dest?' · '+r.resolved.dest:'')));
    const old=q('act').value;
    setOptions(q('act'),[['','Selecciona actividad'],...[...map].filter(([key,n])=>K(n).includes(K(q('searchAct').value))||rows.some(r=>r.key===key&&K(rtNombreVisible(r.a)).includes(K(q('searchAct').value)))).sort((a,b)=>a[1].localeCompare(b[1],'es'))]);
    if([...q('act').options].some(o=>o.value===old))q('act').value=old;
    chooseActivity();
  }
  async function destination(){
    d.querySelector('.rt-tl-exact')?.remove();closeStruct();const gen=++generation;selected.clear();invalidate();rows=[];baseRows=[];destRecords=[];services=[];loadingDest=true;
    const dest=q('dest').value, combined=rtDestParts(dest).length>1;
    q('searchAct').value='';actOptions();
    q('status').textContent='Buscando actividades del destino y programas combinados…';
    setOptions(q('replacement'),[['','Cargando servicios…']]);
    try{
      const gs=groups.filter(g=>combined?K(g.destino)===dest:
        rtDestParts(g.destino).includes(dest)||Object.values(g.itinerario||{}).some(arr=>Array.isArray(arr)&&arr.some(a=>K(a?.servicioDestino)===dest||K(a?.destinoActividadManual)===dest)));
      const records=await Promise.all(gs.map(async g=>({g,maps:await catalogFor(g)})));
      if(gen!==generation||!d.isConnected)return;
      destRecords=records;
      const distinct=new Map();
      for(const {g,maps} of records){
        for(const [fecha,arr] of Object.entries(g.itinerario||{}))if(isFechaReal(fecha)&&Array.isArray(arr))arr.forEach((a,idx)=>{
          if(!a?.actividad||!rtBulkDestinationMatches(g,a,maps,dest))return;
          const resolved=rtResolveBulkService(a,maps);
          rows.push({id:rows.length,g,fecha,idx,a,resolved,maps,key:rtServiceKey(a,resolved,g.destino),dayFingerprint:rtFingerprint(arr)});
        });
        for(const p of maps.packs){
          if(!combined&&K(p.destino)!==dest)continue;
          distinct.set(JSON.stringify([p.anoTarifa,K(p.destino),String(p.id)]),p);
        }
      }
      // For unresolved legacy names, merge only if the same destination has a unique linked candidate.
      const linked=new Map();
      for(const r of rows)if(r.a.servicioId||r.resolved.pack){
        const name=JSON.stringify([r.resolved.dest||K(r.g.destino),K(r.a.actividad)]);
        if(!linked.has(name))linked.set(name,new Set());linked.get(name).add(r.key);
      }
      for(const r of rows)if(!r.a.actividadManual&&!r.a.servicioId&&!r.resolved.pack){
        const name=JSON.stringify([r.resolved.dest||K(r.g.destino),K(r.a.actividad)]);
        if(linked.get(name)?.size===1)r.key=[...linked.get(name)][0];
      }
      baseRows=rows.slice();
      services=[...distinct.values()].sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));
      setOptions(q('replacement'),[['','Selecciona servicio'],...services.map((p,i)=>[String(i),p.nombre+' · '+p.destino])]);
      actOptions();
      const groupCount=new Set(rows.map(r=>r.g.id)).size;
      q('status').textContent='Año operativo '+getAnoViajeOperativoActual()+' · '+groupCount+' grupos con actividades de '+(dest||'este destino')+' · incluye programas combinados cuando corresponde.';
    }finally{if(gen===generation)loadingDest=false;}
  }
  q('dest').onchange=()=>destination().catch(e=>rtToast(e.message,true));q('searchAct').oninput=actOptions;q('act').onchange=chooseActivity;
  q('date').onchange=()=>{closeStruct();d.querySelector('.rt-tl-exact')?.remove();selected.clear();invalidate();draw();};q('search').oninput=()=>{invalidate();draw();};
  q('visible').onclick=()=>{visible().forEach(r=>selected.add(r.id));invalidate();draw();};
  q('all').onclick=()=>{matches().filter(r=>!q('date').value||r.fecha===q('date').value).forEach(r=>selected.add(r.id));invalidate();draw();};
  q('clear').onclick=()=>{selected.clear();invalidate();draw();};
  for(const id of ['cStart','cEnd','start','end','replacement'])q(id).onchange=invalidate;
  q('cAct').onchange=invalidate;
  q('apply').onclick=()=>{
    if(busy||loadingDest||finished)return;invalidate();
    try{
      const list=matches().filter(r=>selected.has(r.id));
      if(!list.length)throw Error('Selecciona actividades.');
      if(!['cStart','cEnd','cAct'].some(id=>q(id).checked))throw Error('Marca al menos un campo.');
      if(q('cStart').checked&&!q('start').value||q('cEnd').checked&&!q('end').value)throw Error('Completa las horas marcadas.');
      const sv=q('cAct').checked?services[Number(q('replacement').value)]:null;
      if(q('cAct').checked&&(!q('replacement').value||!sv))throw Error('Selecciona un servicio válido.');
      if(sv&&list.some(r=>getAnoTarifaGrupo(r.g)!==sv.anoTarifa||!r.maps.packs.some(p=>String(p.id)===String(sv.id)&&K(p.destino)===K(sv.destino))))throw Error('El nuevo servicio no pertenece al catálogo de todos los grupos seleccionados.');
      const draft=list.map(r=>{
        const patch={};
        if(q('cStart').checked){patch.horaInicio=q('start').value;if(q('keepDuration').checked&&!q('cEnd').checked){const old=effective(r);patch.horaFin=rtShiftEnd(patch.horaInicio,old.horaInicio,old.horaFin);}}
        if(q('cEnd').checked)patch.horaFin=q('end').value;
        if(sv)Object.assign(patch,{actividad:sv.nombre,servicioId:sv.id,servicioNombre:sv.nombre,servicioDestino:sv.destino,actividadNombrePersonalizado:'',actividadManual:false,destinoActividadManual:''});
        return {...r,patch};
      });
      // Validate all before applying any changes to the local draft.
      const nextMap=new Map(draftMap);
      for(const r of draft)rtDraftUpsert(nextMap,r,r.patch);
      draftMap.clear();for(const [key,r] of nextMap)draftMap.set(key,r);
      selected.clear();draw();drawDraft();
      rtToast('Cambios incorporados al borrador. Aún no se guardan.');
    }catch(e){q('result').textContent=e.message;}
  };
  q('preview').onclick=()=>{
    if(busy||loadingDest||finished)return;invalidate();
    if(d.querySelector('.rt-tl-exact')){q('result').textContent='Aplica o cancela primero el horario exacto abierto.';return;}
    if(!draftMap.size){q('result').textContent='Primero incorpora cambios al borrador.';return;}
    if(!q('structPanel').hidden){q('result').textContent='Aplica o cancela primero la operación abierta.';return;}
    plans=[...draftMap.values()];
    const days=new Map(),byGroup=new Map();
    for(const r of plans){if(!byGroup.has(r.g.id))byGroup.set(r.g.id,[]);byGroup.get(r.g.id).push(r);for(const fecha of [rtDraftSource(r),rtDraftTarget(r)])days.set(JSON.stringify([r.g.id,fecha]),{g:r.g,fecha});}
    let missing=0;
    q('result').textContent=[...days.values()].map(({g,fecha})=>{
      const projected=rtDraftProjectGroup(g,byGroup.get(g.id)).days.get(fecha)||[];
      const acts=projected.map(x=>({...x,changed:!!x.r})).sort((a,b)=>String(a.a.horaInicio||'99:99').localeCompare(String(b.a.horaInicio||'99:99')));
      const conflicts=[];
      for(const x of acts)if(x.changed&&!rtTimelineInterval(x.a))missing++;
      for(let i=0;i<acts.length;i++)for(let j=i+1;j<acts.length;j++)if((acts[i].changed||acts[j].changed)&&rtOverlap(acts[i].a,acts[j].a))conflicts.push(rtNombreVisible(acts[i].a)+' / '+rtNombreVisible(acts[j].a));
      return g.numeroNegocio+' · '+g.nombreGrupo+' · '+fecha+'\n'+acts.map(x=>(x.changed?'✓ ':'  ')+(x.a.horaInicio||'SIN HORA')+'–'+(x.a.horaFin||'--:--')+' · '+rtNombreVisible(x.a)).join('\n')+(conflicts.length?'\n⚠ Posibles superposiciones: '+conflicts.join('; '):'');
    }).join('\n\n');
    if(missing){q('result').textContent='⚠ '+missing+' actividades del borrador sin horario. Asígnales hora antes de guardar.\n\n'+q('result').textContent;plans=[];return;}
    q('save').disabled=false;
  };
  q('save').onclick=async()=>{
    if(busy||!plans.length||!q('structPanel').hidden||d.querySelector('.rt-tl-exact')||!confirm('¿Guardar '+plans.length+' modificaciones? Revisa las advertencias antes de continuar.'))return;
    busy=true;const pending=plans.slice();const controls=[...d.querySelectorAll('button,input,select')];controls.forEach(el=>el.disabled=true);
    const batchId=crypto.randomUUID(),byGroup=new Map(),ok=[],errors=[],warnings=[];
    pending.forEach(r=>{if(!byGroup.has(r.g.id))byGroup.set(r.g.id,[]);byGroup.get(r.g.id).push(r);});
    for(const rs of byGroup.values()){
      q('status').textContent='Guardando '+rs[0].g.numeroNegocio+'…';
      try{const w=await rtBulkCommit(rs,batchId);ok.push(...rs);warnings.push(...w.map(msg=>rs[0].g.numeroNegocio+' · '+msg));}catch(e){errors.push(...rs.map(r=>({r,msg:e.message}))); }
    }
    // Keep the successful snapshot current for exports without reapplying the draft.
    if(!errors.length){
      try{for(const rs of byGroup.values()){
        const g=rs[0].g,projected=rtDraftProjectGroup(g,rs).days;
        g.itinerario={...g.itinerario,...Object.fromEntries([...projected].map(([fecha,items])=>[fecha,items.map(x=>x.a)]))};
        const record=destRecords.find(r=>r.g.id===g.id);if(record&&record.g!==g)record.g.itinerario=g.itinerario;
      }}catch(e){exportBlocked=true;warnings.push('Para exportar, vuelve a abrir la jornada: '+e.message);}
    }else exportBlocked=true;
    const affected=ok.filter(r=>r.g.id===selectNum.value);
    if(affected.length)await rtRefreshDays(affected.flatMap(r=>[rtDraftSource(r),rtDraftTarget(r)]),'',[]);
    q('status').textContent='Operación finalizada: '+ok.length+' actividades guardadas; '+errors.length+' sin guardar.';
    q('result').textContent=[...ok.map(r=>'✓ '+r.g.numeroNegocio+' · '+r.fecha+' · '+r.a.actividad),...errors.map(({r,msg})=>'⚠ '+r.g.numeroNegocio+' · '+r.fecha+' · '+msg),...warnings.map(w=>'⚠ Guardado, revisar alerta: '+w)].join('\n');
    rtToast(q('status').textContent+(warnings.length?' · '+warnings.length+' alertas por revisar.':''),!!(errors.length||warnings.length));
    plans=[];busy=false;finished=true;draftMap.clear();controls.forEach(el=>el.disabled=true);q('close').disabled=false;q('draftCount').textContent=ok.length+' guardadas · '+errors.length+' sin guardar';q('save').disabled=true;
    // No permitir repetir una operación ya aplicada sobre resultados desactualizados.
    q('preview').disabled=true;q('visible').disabled=true;q('all').disabled=true;
    q('dest').disabled=true;q('act').disabled=true;q('searchAct').disabled=true;
    q('close').textContent=errors.length?'Cerrar / volver a consultar':'Cerrar · guardado';
    const banner=q('savedBanner');banner.hidden=false;
    const complete=!errors.length;
    banner.className='rt-saved-banner '+(complete&&!warnings.length?'rt-save-ok':'rt-save-warning');
    banner.innerHTML='<strong>'+ (complete?(warnings.length?'Cambios guardados · revisar alertas':'¡Cambios guardados correctamente!'):'Guardado parcial')+'</strong><span>'+ok.length+' actividades guardadas · '+new Set(ok.map(r=>r.g.id)).size+' grupos · '+errors.length+' sin guardar'+(warnings.length?' · '+warnings.length+' alertas por revisar':'')+'</span><span>'+ (complete?(warnings.length?'Los horarios fueron guardados. Revisa los avisos antes de cerrar.':'Puedes cerrar esta ventana con tranquilidad.'):'Revisa el detalle de errores antes de cerrar. No se guardaron los grupos con conflictos.')+'</span><button type="button" data-finish-close>Cerrar ventana</button>';
    banner.querySelector('[data-finish-close]').onclick=close;
    q('draftPanel').open=false;
    for(const id of ['pdf','excel','buses'])q(id).disabled=exportBlocked;
    banner.scrollIntoView({block:'center',behavior:'smooth'});
    if(errors.length)q('result').textContent+='\n\nLos cambios sin guardar deben consultarse nuevamente antes de reintentar.';
  };
  try{[groups,coordDirectory]=await Promise.all([getGruposAnoOperativo(),rtBulkCoordinatorDirectory()]);if(!d.isConnected)return;
    const dests=new Map();
    for(const g of groups){
      if(g.destino)dests.set(K(g.destino),String(g.destino));
      for(const part of rtDestParts(g.destino))if(!dests.has(part))dests.set(part,part);
      for(const arr of Object.values(g.itinerario||{}))if(Array.isArray(arr))for(const a of arr)if(a?.servicioDestino&&!dests.has(K(a.servicioDestino)))dests.set(K(a.servicioDestino),String(a.servicioDestino));
    }
    setOptions(q('dest'),[['','Selecciona destino'],...[...dests].sort((a,b)=>a[1].localeCompare(b[1],'es'))]);
    q('dest').value=K(groups.find(g=>g.id===selectNum.value)?.destino);
    await destination();drawDraft();
  }catch(e){q('status').textContent='No se pudo consultar: '+e.message;}
}

async function rtRefreshDays(dates,message='',highlights=[]){
  const x=window.scrollX,y=window.scrollY;
  try{
    resetSwap();
    STATS_SIGS_CACHE.delete(selectNum.value);
    await renderItinerario([...new Set(dates.filter(Boolean))]);
    window.scrollTo(x,y);
    for(const [date,idx] of highlights){
      const sec=[...contItinerario.querySelectorAll('.dia-seccion')].find(el=>el.dataset.fecha===date);
      const el=sec?.querySelector('[data-rt-idx="'+idx+'"]');
      if(el){el.style.outline='2px solid #16a34a';el.style.backgroundColor='#eaf6ed';setTimeout(()=>{el.style.outline='';el.style.backgroundColor='';},5000);}
    }
    if(message)rtToast(message);
  }catch(e){rtToast("Guardado realizado; no se pudo actualizar la vista: "+e.message,true);}
}

// Vista de confirmaciones de Operaciones por grupo.
function instalarConsultaCambiosRT(){
  if(document.getElementById('rtConfirmacionesOperaciones'))return;
  const boton=document.createElement('button');boton.type='button';boton.id='rtConfirmacionesOperaciones';boton.className='btn-add';boton.textContent='Confirmaciones coordinadores';
  const acciones=document.querySelector('.rt-toolbar .rt-actions');
  if(acciones) acciones.append(boton);
  else (document.getElementById('rt-bulk-trigger')||document.getElementById('btnToggleEdit')).insertAdjacentElement('afterend',boton);
  boton.onclick=async()=>{
    const gid=selectNum.value;if(!gid){alert('Selecciona un grupo.');return;}
    const d=document.createElement('dialog');d.style.cssText='max-width:720px;width:92%;max-height:85vh;overflow:auto;padding:1rem;border-radius:10px';
    const titulo=document.createElement('h3');titulo.textContent='Control de cambios del itinerario';
    const cerrar=document.createElement('button');cerrar.type='button';cerrar.textContent='CERRAR';cerrar.onclick=()=>d.close();
    const cuerpo=document.createElement('div');cuerpo.textContent='Consultando…';d.append(titulo,cerrar,cuerpo);document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();
    try{
      const r=await apiPortal(auth,'portalItinerarioEstado',{grupoId:gid});cuerpo.replaceChildren();
      if(!r.cambios.length)cuerpo.textContent='No hay cambios registrados desde la activación.';
      for(const c of [...r.cambios].reverse()){
        const x=document.createElement('section');x.style.cssText='border-bottom:1px solid #ddd;padding:.7rem 0';
        const h=document.createElement('strong');h.textContent=(c.despues||c.antes).fecha+' · '+(c.despues||c.antes).p.actividad;
        const desc=document.createElement('div');desc.textContent=descripcionCambio(c);
        const estado=document.createElement('div');
        const acks=Object.values(c.confirmaciones||{});
        estado.textContent=acks.length?'Confirmaciones: '+acks.map(a=>a.nombre+' · '+new Date(a.fecha).toLocaleString('es-CL')).join('; '):'Pendiente de confirmación';
        estado.style.color=acks.length?'#21834c':'#895d12';x.append(h,desc,estado);cuerpo.append(x);
      }
    }catch(e){cuerpo.textContent=e.message;}
  };
}
