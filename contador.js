// contador.js

// ———————————————————————————————
// 1️⃣ Importes de Firebase
// ———————————————————————————————
import { app, db } from './firebase-init.js';
import {
  getDocs,
  getDoc,
  collection,
  doc,
  updateDoc,
  setDoc,
  serverTimestamp,
  query,
  where,
  deleteField
} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-firestore.js';
import {
  getAuth, onAuthStateChanged, signOut
} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-auth.js';
import { sincronizarPaxGrupoDesdePagos } from './pax-sync.js';

// ———————————————————————————————
// 2️⃣ Estado global
// ———————————————————————————————
let grupos = [];               // documentos de 'grupos'
let fechasOrdenadas = [];      // ['YYYY-MM-DD', ...] con pax > 0
let proveedores = {};          // mapa proveedor -> {contacto, correo}
let reservaActualSnapshot = null;
let ultimaVerificacionPagos = null;
let revisionCambiosReservaActiva = null;
const API_PAGOS_URL = '/api/pagos';
let anoContadorActivo = obtenerAnoComercialContador();

const DESTINOS_CONTADOR = [
  'BRASIL',
  'BARILOCHE',
  'SUR DE CHILE',
  'NORTE DE CHILE'
];

const CACHE_GRUPOS_CONTADOR = new Map();

let proveedoresCargadosContador = false;
let idCargaContador = 0;

function obtenerAnoComercialContador(fecha = new Date()) {
  const ano = fecha.getFullYear();
  const mes = fecha.getMonth() + 1; // enero = 1

  // Año comercial cambia el 1 de marzo
  return mes >= 3 ? String(ano) : String(ano - 1);
}

function getAnoContadorActivo() {
  const sel = document.getElementById('filtroAnoContador');
  return String(sel?.value || anoContadorActivo || obtenerAnoComercialContador());
}

function actualizarProgresoContador(
  porcentaje,
  mensaje,
  visible = true
) {
  const contenedor =
    document.getElementById('cargaContador');

  const barra =
    document.getElementById('cargaContadorBarra');

  const texto =
    document.getElementById('cargaContadorTexto');

  const porcentajeEl =
    document.getElementById('cargaContadorPorcentaje');

  if (!contenedor || !barra || !texto || !porcentajeEl) {
    return;
  }

  const valor = Math.max(
    0,
    Math.min(100, Number(porcentaje) || 0)
  );

  contenedor.style.display =
    visible ? 'block' : 'none';

  barra.style.width = `${valor}%`;
  texto.textContent = mensaje || '';
  porcentajeEl.textContent = `${Math.round(valor)}%`;
}

function ocultarProgresoContador(demora = 0) {
  window.setTimeout(() => {
    const contenedor =
      document.getElementById('cargaContador');

    if (contenedor) {
      contenedor.style.display = 'none';
    }
  }, demora);
}

function mostrarErrorCargaContador(error) {
  const mensaje =
    error?.message || String(error);

  const contenedor =
    document.getElementById(
      'cargaContador'
    );

  const barra =
    document.getElementById(
      'cargaContadorBarra'
    );

  const texto =
    document.getElementById(
      'cargaContadorTexto'
    );

  const porcentajeEl =
    document.getElementById(
      'cargaContadorPorcentaje'
    );

  if (!contenedor || !barra || !texto) {
    return;
  }

  contenedor.style.display = 'block';

  barra.style.width = '100%';
  barra.style.background = '#b42318';

  texto.style.color = '#9d1c13';

  texto.innerHTML = `
    <div>
      <strong>No fue posible cargar el contador.</strong>
    </div>

    <div style="margin-top:6px; font-weight:400;">
      ${escapeHtmlReserva(mensaje)}
    </div>

    <button
      type="button"
      id="btnReintentarCargaContador"
      style="
        margin-top:10px;
        padding:7px 14px;
        cursor:pointer;
      "
    >
      Reintentar conexión
    </button>
  `;

  if (porcentajeEl) {
    porcentajeEl.textContent =
      'Error de conexión';
  }

  document.getElementById(
    'btnReintentarCargaContador'
  )?.addEventListener('click', () => {
    /*
     * Limpiamos únicamente la caché de grupos.
     * Así la nueva carga consulta otra vez Firestore.
     */
    CACHE_GRUPOS_CONTADOR.clear();

    init();
  });
}

function restaurarEstiloProgresoContador() {
  const barra =
    document.getElementById('cargaContadorBarra');

  const texto =
    document.getElementById('cargaContadorTexto');

  if (barra) {
    barra.style.background = '#2b73b9';
  }

  if (texto) {
    texto.style.color = '#24496d';
  }
}

function refServicioContador(destino, actividad) {
  // Opción B:
  // Las reservas, snapshots, verificaciones e historial operacional
  // siguen viviendo en la colección antigua Servicios.
  return doc(db, 'Servicios', destino, 'Listado', actividad);
}

async function guardarVerificacionPagosSeparada(
  refServicio,
  verificacion
) {
  if (
    !refServicio ||
    !verificacion
  ) {
    throw new Error(
      'No se puede guardar la verificación de pagos sin reserva o datos.'
    );
  }

  /*
   * =====================================================
   * NUEVA ESTRUCTURA
   * =====================================================
   *
   * La fotografía completa de la verificación NO se
   * guarda nuevamente dentro de cada fecha de reservas.
   *
   * Se guarda UNA SOLA VEZ en:
   *
   * Servicios/{DESTINO}/Listado/{ACTIVIDAD}/
   * VerificacionesPagos/{ID}
   *
   * Luego cada fecha conserva solamente el ID.
   */
  const coleccionVerificaciones =
    collection(
      refServicio,
      'VerificacionesPagos'
    );

  /*
   * doc(collection(...)) genera automáticamente
   * un ID único sin necesidad de addDoc().
   */
  const refVerificacion =
    doc(
      coleccionVerificaciones
    );

  const guardadoEn =
    verificacion.guardadoEn ||
    new Date().toISOString();

  await setDoc(
    refVerificacion,
    {
      ...verificacion,

      guardadoEn,

      createdAt:
        serverTimestamp()
    }
  );

  console.log(
    '[CONTADOR] Verificación de pagos guardada separadamente:',
    {
      id:
        refVerificacion.id,

      destino:
        verificacion.destino || '',

      actividad:
        verificacion.actividad || '',

      grupos:
        Array.isArray(
          verificacion.grupos
        )
          ? verificacion.grupos.length
          : 0
    }
  );

  return {
    id:
      refVerificacion.id,

    guardadoEn
  };
}


async function obtenerVerificacionPagosReserva(
  refServicio,
  reserva,
  cache = null
) {
  if (!reserva) {
    return null;
  }

  /*
   * =====================================================
   * CAMINO NUEVO
   * =====================================================
   *
   * Las reservas nuevas solamente tendrán:
   *
   * verificacionPagosId
   *
   * La fotografía completa vive en la subcolección.
   */
  const verificacionId =
    String(
      reserva.verificacionPagosId ||
      ''
    ).trim();

  if (verificacionId) {
    const claveCache =
      `NUEVA__${verificacionId}`;

    if (
      cache instanceof Map &&
      cache.has(claveCache)
    ) {
      return cache.get(
        claveCache
      );
    }

    try {
      const refVerificacion =
        doc(
          collection(
            refServicio,
            'VerificacionesPagos'
          ),
          verificacionId
        );

      const snapVerificacion =
        await getDoc(
          refVerificacion
        );

      if (
        snapVerificacion.exists()
      ) {
        const data = {
          id:
            snapVerificacion.id,

          ...snapVerificacion.data()
        };

        if (
          cache instanceof Map
        ) {
          cache.set(
            claveCache,
            data
          );
        }

        return data;
      }

      console.warn(
        '[CONTADOR] No existe la verificación referenciada:',
        verificacionId
      );

    } catch (error) {
      console.error(
        '[CONTADOR] Error cargando verificación separada:',
        verificacionId,
        error
      );
    }
  }

  /*
   * =====================================================
   * COMPATIBILIDAD CON RESERVAS ANTIGUAS
   * =====================================================
   *
   * Antes guardábamos:
   *
   * reservas.FECHA.verificacionPagos = { fotografía completa }
   *
   * No eliminamos esa compatibilidad.
   *
   * Por lo tanto todo lo antiguo continúa funcionando.
   */
  if (
    reserva.verificacionPagos &&
    Array.isArray(
      reserva.verificacionPagos.grupos
    )
  ) {
    return reserva.verificacionPagos;
  }

  return null;
}

async function asegurarDocumentoServicioContador(
  destino,
  actividad,
  proveedor = ''
) {
  if (!destino || !actividad) {
    throw new Error(
      'No se puede crear el documento operacional sin destino y actividad.'
    );
  }

  const ref = refServicioContador(
    destino,
    actividad
  );

  const snap = await getDoc(ref);

  /*
   * Si ya existe, no hacemos absolutamente nada.
   */
  if (snap.exists()) {
    return ref;
  }

  console.warn(
    '[CONTADOR] Documento operacional inexistente. Se creará:',
    destino,
    actividad
  );

  /*
   * Creamos únicamente la estructura mínima.
   *
   * Desde este momento updateDoc() podrá utilizar
   * campos como:
   *
   * reservas.2026-12-07.estado
   */
  await setDoc(
    ref,
    {
      servicio: actividad,
      proveedor: proveedor || '',
      reservas: {},
      creadoAutomaticamente: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    },
    {
      merge: true
    }
  );

  console.log(
    '[CONTADOR] Documento operacional creado:',
    destino,
    actividad
  );

  return ref;
}

function limpiarTablaContadorSiExiste() {
  if ($.fn.DataTable.isDataTable('#tablaConteo')) {
    $('#tablaConteo').DataTable().destroy();
  }

  thead.innerHTML = '';
  tbody.innerHTML = '';

  $('#buscador').off('.contador');
}

function normalizarActividadReserva(txt = '') {
  return String(txt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function actividadCoincideReserva(a, actividad) {
  return normalizarActividadReserva(a?.actividad) === normalizarActividadReserva(actividad);
}

function normalizarDestinoContador(valor = '') {
  return String(valor || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function obtenerValoresDestinoGrupoContador(grupo = {}) {
  const valores = [
    grupo.destino,
    grupo.destinoViaje,
    grupo.ciudad,
    grupo.ciudades,
    grupo.destinos,
    grupo.programaDestino
  ];

  return valores
    .flatMap(valor => {
      if (Array.isArray(valor)) {
        return valor;
      }

      if (
        valor &&
        typeof valor === 'object'
      ) {
        return Object.values(valor);
      }

      return [valor];
    })
    .map(valor =>
      normalizarDestinoContador(valor)
    )
    .filter(Boolean);
}

function grupoCoincideDestinoContador(
  grupo,
  destinoSeleccionado
) {
  if (
    !destinoSeleccionado ||
    destinoSeleccionado === '__TODOS__'
  ) {
    return true;
  }

  const destinoBuscado =
    normalizarDestinoContador(
      destinoSeleccionado
    );

  const valoresGrupo =
    obtenerValoresDestinoGrupoContador(grupo);

  return valoresGrupo.some(valor => {
    return (
      valor === destinoBuscado ||
      valor.includes(destinoBuscado) ||
      destinoBuscado.includes(valor)
    );
  });
}

function grupoPerteneceReservaContador(
  grupo,
  destino,
  actividad,
  fecha = null
) {
  if (!grupo) {
    return false;
  }

  /*
   * REGLA 1:
   * El grupo debe pertenecer al mismo destino
   * de la reserva.
   */
  if (
    !grupoCoincideDestinoContador(
      grupo,
      destino
    )
  ) {
    return false;
  }

  /*
   * REGLA 2:
   * Si se indica una fecha concreta,
   * buscamos la actividad únicamente en esa fecha.
   */
  if (fecha) {
    return (
      grupo.itinerario?.[fecha] || []
    ).some(item =>
      actividadCoincideReserva(
        item,
        actividad
      )
    );
  }

  /*
   * REGLA 3:
   * Si no se indica fecha,
   * basta con que tenga la actividad en alguna
   * fecha de su itinerario.
   */
  return Object.values(
    grupo.itinerario || {}
  ).some(actividades =>
    (actividades || []).some(item =>
      actividadCoincideReserva(
        item,
        actividad
      )
    )
  );
}

async function cargarGruposAnoContador(ano) {
  const claveCache = String(ano).trim();

  /*
   * Solo utilizamos caché cuando contiene grupos.
   * Nunca conservamos una carga vacía, porque puede
   * deberse a una desconexión temporal de Firestore.
   */
  if (CACHE_GRUPOS_CONTADOR.has(claveCache)) {
    const cache = CACHE_GRUPOS_CONTADOR.get(
      claveCache
    );

    if (Array.isArray(cache) && cache.length > 0) {
      console.log(
        `[CONTADOR] Usando caché de grupos ${claveCache}:`,
        cache.length
      );

      return cache;
    }

    CACHE_GRUPOS_CONTADOR.delete(claveCache);
  }

  const anoNumero = Number(claveCache);
  const anoTexto = claveCache;

  let resultado = [];

  /*
   * Camino principal:
   * consultar solamente el año solicitado.
   */
  try {
    const [snapNumero, snapTexto] =
      await Promise.all([
        getDocs(
          query(
            collection(db, 'grupos'),
            where(
              'anoViaje',
              '==',
              anoNumero
            )
          )
        ),

        getDocs(
          query(
            collection(db, 'grupos'),
            where(
              'anoViaje',
              '==',
              anoTexto
            )
          )
        )
      ]);

    const mapa = new Map();

    [
      ...snapNumero.docs,
      ...snapTexto.docs
    ].forEach(docSnap => {
      mapa.set(docSnap.id, {
        id: docSnap.id,
        ...docSnap.data()
      });
    });

    resultado = Array.from(
      mapa.values()
    );

    console.log(
      `[CONTADOR] Consulta directa año ${claveCache}:`,
      resultado.length
    );

  } catch (error) {
    console.warn(
      `[CONTADOR] Falló consulta directa por año ${claveCache}:`,
      error
    );
  }

  /*
   * Respaldo:
   * si la consulta directa no entregó documentos,
   * intentamos cargar la colección completa y filtrar
   * localmente. Esto también ayuda cuando Firestore
   * está usando una caché antigua.
   */
  if (!resultado.length) {
    console.warn(
      `[CONTADOR] Consulta por año sin resultados. Ejecutando respaldo para ${claveCache}.`
    );

    actualizarProgresoContador(
      20,
      `Reconectando y buscando grupos del año ${claveCache}...`
    );

    try {
      const snapCompleto = await getDocs(
        collection(db, 'grupos')
      );

      resultado = snapCompleto.docs
        .map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data()
        }))
        .filter(grupo =>
          String(
            grupo?.anoViaje ?? ''
          ).trim() === claveCache
        );

      console.log(
        `[CONTADOR] Respaldo colección completa año ${claveCache}:`,
        resultado.length
      );

    } catch (errorRespaldo) {
      console.error(
        `[CONTADOR] También falló la carga de respaldo para ${claveCache}:`,
        errorRespaldo
      );

      throw new Error(
        'No fue posible conectarse con Firestore para cargar los grupos. Revisa la conexión y vuelve a intentar.'
      );
    }
  }

  /*
   * Solamente guardamos caché cuando existen datos.
   */
  if (resultado.length > 0) {
    CACHE_GRUPOS_CONTADOR.set(
      claveCache,
      resultado
    );
  } else {
    CACHE_GRUPOS_CONTADOR.delete(
      claveCache
    );
  }

  return resultado;
}

async function cargarProveedoresContador() {
  if (proveedoresCargadosContador) {
    return proveedores;
  }

  const proveedoresLocal = {};

  const regionesSnap = await getDocs(
    collection(db, 'Proveedores')
  );

  const resultadosRegiones = await Promise.all(
    regionesSnap.docs.map(regionDoc =>
      getDocs(
        collection(
          db,
          'Proveedores',
          regionDoc.id,
          'Listado'
        )
      )
    )
  );

  resultadosRegiones.forEach(listadoSnap => {
    listadoSnap.docs.forEach(pSnap => {
      const data = pSnap.data() || {};

      if (!data.proveedor) return;

      proveedoresLocal[data.proveedor] = {
        contacto: data.contacto || '',
        correo: data.correo || ''
      };
    });
  });

  proveedores = proveedoresLocal;
  proveedoresCargadosContador = true;

  return proveedores;
}

async function cargarServiciosContador(
  ano,
  destinoSeleccionado
) {
  const destinos = destinoSeleccionado === '__TODOS__'
    ? [...DESTINOS_CONTADOR]
    : [destinoSeleccionado];

  const servicios = [];

  const resultados = await Promise.all(
    destinos.map(async destino => {
      const [opSnap, listadoSnap] =
        await Promise.all([
          getDocs(
            collection(
              db,
              'Servicios',
              destino,
              'Listado'
            )
          ),

          getDocs(
            collection(
              db,
              'ServiciosPorAno',
              String(ano),
              'Destinos',
              destino,
              'Listado'
            )
          )
        ]);

      const reservasDestino = new Map();

      opSnap.docs.forEach(docSnap => {
        const data = docSnap.data() || {};

        reservasDestino.set(
          docSnap.id,
          data.reservas || {}
        );
      });

      return listadoSnap.docs.map(sDoc => {
        const data = sDoc.data() || {};

        const nombreServicio =
          data.servicio || sDoc.id;

        const proveedorServicio =
          data.proveedor ||
          data.Proveedor ||
          '';

        return {
          destino,
          nombre: nombreServicio,
          proveedor: proveedorServicio,
          reservas:
            reservasDestino.get(nombreServicio) ||
            reservasDestino.get(sDoc.id) ||
            {}
        };
      });
    })
  );

  resultados.forEach(lista => {
    servicios.push(...lista);
  });

  return servicios;
}

async function recargarGruposContador(ids) {
  const setIds = new Set(ids.map(String));

  const actualizados = await Promise.all(
    Array.from(setIds).map(async id => {
      const snap = await getDoc(doc(db, 'grupos', id));
      return snap.exists() ? { id: snap.id, ...snap.data() } : null;
    })
  );

  const mapActualizados = new Map(
    actualizados.filter(Boolean).map(g => [String(g.id), g])
  );

  grupos = grupos.map(g => mapActualizados.get(String(g.id)) || g);
}

async function sincronizarGruposReservaConPagos(
  destino,
  actividad
) {
  const ids = grupos
    .filter(grupo =>
      grupoPerteneceReservaContador(
        grupo,
        destino,
        actividad
      )
    )
    .map(grupo => grupo.id);

  if (!ids.length) {
    return [];
  }

  const resultados = [];

  for (const grupoId of ids) {
    try {
      const resultado =
        await sincronizarPaxGrupoDesdePagos(
          grupoId
        );

      resultados.push(
        resultado
      );

    } catch (error) {
      console.error(
        'Error sincronizando PAX con pagos:',
        grupoId,
        error
      );

      resultados.push({
        ok: false,
        grupoId,
        error:
          error.message ||
          String(error)
      });
    }
  }

  await recargarGruposContador(
    ids
  );

  return resultados;
}

// ———————————————————————————————
// 3️⃣ Referencias DOM
// ———————————————————————————————
const thead = document.getElementById('thead-actividades');
const tbody = document.getElementById('tbody-actividades');
const mostrarDesglose = document.getElementById('mostrarDesgloseContador');
let actualizarDetalleActividad = null;

mostrarDesglose?.addEventListener('change', () => {
  document.getElementById('tablaConteo').classList.toggle(
    'mostrar-desglose-contador',
    mostrarDesglose.checked
  );

  if ($.fn.DataTable.isDataTable('#tablaConteo')) {
    $('#tablaConteo').DataTable().columns.adjust();
  }
});

// ———————————————————————————————
// 4️⃣ Sesión Firebase
// ———————————————————————————————
const auth = getAuth(app);
onAuthStateChanged(auth, user => {
  if (!user) location.href = 'login.html';
  else init();
});
document.getElementById('logoutBtn')?.addEventListener('click', () => signOut(auth));

// —————————————————————————————————————————————————————
// 5️⃣ Init: carga datos y arma tabla
// —————————————————————————————————————————————————————
async function init() {
  const cargaActual = ++idCargaContador;
  const timerCarga = `CONTADOR carga total ${cargaActual}`;

  console.time(timerCarga);

  restaurarEstiloProgresoContador();
  try {
    limpiarTablaContadorSiExiste();

    const selectorAno =
      document.getElementById('filtroAnoContador');

    const selectorDestino =
      document.getElementById('filtroDestino');

    if (selectorAno) {
      selectorAno.value = anoContadorActivo;

      selectorAno.onchange = () => {
        anoContadorActivo = selectorAno.value;
        init();
      };
    }

    if (selectorDestino) {
      selectorDestino.onchange = () => {
        init();
      };
    }

    const anoComercial =
      getAnoContadorActivo();

    const destinoSeleccionado =
      selectorDestino?.value || '';

    if (!destinoSeleccionado) {
      grupos = [];
      fechasOrdenadas = [];
    
      actualizarProgresoContador(
        0,
        `Año ${anoComercial}: selecciona un destino para cargar la información.`
      );
    
      console.timeEnd(timerCarga);
      return;
    }

    actualizarProgresoContador(
      5,
      `Preparando año ${anoComercial}...`
    );

    /*
     * 1. Grupos del año.
     * Se consultan tanto el número 2026 como el texto "2026".
     */
    actualizarProgresoContador(
      15,
      `Cargando grupos del año ${anoComercial}...`
    );

    const gruposAno =
      await cargarGruposAnoContador(
        anoComercial
      );

    if (cargaActual !== idCargaContador) {
      console.timeEnd(timerCarga);
      return;
    }

    if (!gruposAno.length) {
      CACHE_GRUPOS_CONTADOR.delete(
        String(anoComercial)
      );
    
      throw new Error(
        `No se encontraron grupos para ${anoComercial}. ` +
        'Esto puede deberse a una desconexión temporal de Firestore. ' +
        'Recarga la página para volver a intentar.'
      );
    }
    
    /*
     * Por ahora conservamos todos los grupos del año.
     * El filtro definitivo se hará después de cargar
     * los servicios del destino.
     */
    grupos = [...gruposAno];

    actualizarProgresoContador(
      35,
      destinoSeleccionado === '__TODOS__'
        ? `Grupos cargados. Cargando todos los destinos...`
        : `Grupos cargados. Cargando ${destinoSeleccionado}...`
    );

    /*
     * 2. Servicios y proveedores.
     * Se ejecutan simultáneamente.
     */
    const [
      serviciosCargados,
      resultadoProveedores
    ] = await Promise.all([
      cargarServiciosContador(
        anoComercial,
        destinoSeleccionado
      ),
    
      cargarProveedoresContador()
        .then(data => ({
          ok: true,
          data
        }))
        .catch(error => {
          console.warn(
            '[CONTADOR] No fue posible cargar proveedores:',
            error
          );
    
          return {
            ok: false,
            data: {}
          };
        })
    ]);
    
    if (!resultadoProveedores.ok) {
      /*
       * La tabla seguirá funcionando.
       * Solo faltarán temporalmente los correos/contactos.
       */
      proveedores = {};
    }

    if (cargaActual !== idCargaContador) {
      console.timeEnd(timerCarga);
      return;
    }

    const servicios = serviciosCargados;

    /*
     * Se filtran los grupos después de conocer las actividades
     * configuradas para el destino.
     *
     * 1. Si el grupo tiene destino informado, se usa ese destino.
     * 2. Si no tiene destino informado, se intenta reconocerlo por
     *    las actividades que aparecen en su itinerario.
     */
    if (destinoSeleccionado !== '__TODOS__') {
      const actividadesDestino = new Set(
        servicios.map(servicio =>
          normalizarActividadReserva(
            servicio.nombre
          )
        )
      );
    
      grupos = gruposAno.filter(grupo => {
        const valoresDestino =
          obtenerValoresDestinoGrupoContador(grupo);
    
        /*
         * Si tiene algún campo de destino informado,
         * debe coincidir con el destino seleccionado.
         */
        if (valoresDestino.length) {
          return grupoCoincideDestinoContador(
            grupo,
            destinoSeleccionado
          );
        }
    
        /*
         * Si el grupo no tiene destino informado,
         * buscamos una actividad perteneciente al destino.
         */
        return Object.values(
          grupo.itinerario || {}
        ).some(actividades =>
          (actividades || []).some(actividad =>
            actividadesDestino.has(
              normalizarActividadReserva(
                actividad?.actividad
              )
            )
          )
        );
      });
    } else {
      grupos = [...gruposAno];
    }
    
    console.log(
      '[CONTADOR] Grupos del año:',
      gruposAno.length,
      '| grupos usados para destino:',
      grupos.length,
      '| destino:',
      destinoSeleccionado
    );

    actualizarProgresoContador(
      60,
      'Calculando fechas y actividades...'
    );

    /*
     * 3. Fechas vigentes según los grupos cargados.
     */
    const fechasSet = new Set();

    grupos.forEach(grupo => {
      const itinerario =
        grupo.itinerario || {};

      Object.entries(itinerario).forEach(
        ([fecha, actividades]) => {
          const tienePax = (actividades || []).some(
            actividad =>
              (parseInt(actividad.adultos) || 0) +
              (parseInt(actividad.estudiantes) || 0) >
              0
          );

          if (tienePax) {
            fechasSet.add(fecha);
          }
        }
      );
    });

    fechasOrdenadas =
      Array.from(fechasSet).sort();

    servicios.sort((a, b) =>
      `${a.destino} ${a.nombre}`.localeCompare(
        `${b.destino} ${b.nombre}`,
        'es',
        { sensitivity: 'base' }
      )
    );

    const todosLosReservas =
      servicios.map(servicio =>
        servicio.reservas || {}
      );

    actualizarProgresoContador(
      75,
      `Construyendo tabla de ${servicios.length} actividades...`
    );

    thead.innerHTML = `
      <tr>
        <th class="sticky-col sticky-header">
          Actividad
        </th>
        <th>Destino</th>
        <th>Proveedor</th>
        <th>Reserva</th>
        ${fechasOrdenadas
          .map(fecha => `
            <th data-fecha="${fecha}">
              ${formatearFechaBonita(fecha)}
            </th>
          `)
          .join('')}
      </tr>
    `;

    const rowsHTML = servicios
      .map((servicio, indice) => {
        const reservas =
          todosLosReservas[indice];

        const fechasConPax =
          obtenerFechasConPaxActividad(
            servicio.destino,
            servicio.nombre
          );

        const textoBtn =
          obtenerTextoBotonReserva(
            reservas,
            fechasConPax
          );

        const requiereRevisionInicial =
          textoBtn === 'REVISAR CAMBIOS';
        
        const claseFila =
          requiereRevisionInicial
            ? 'fila-revisar-cambios'
            : '';
        
        const claseCelda =
          requiereRevisionInicial
            ? 'celda-revisar-cambios'
            : '';

        const provInfo =
          proveedores[servicio.proveedor] || {};

        const proveedorStr =
          provInfo.contacto
            ? servicio.proveedor
            : '-';

        const resumenPorFecha = fechasOrdenadas.map(fecha =>
          resumirAsistenciaActividad(servicio.nombre, servicio.destino, fecha)
        );
        const totalActividad = sumarAsistenciaActividad(resumenPorFecha);

        let fila = `
          <tr class="${claseFila}">
            <td class="sticky-col ${claseCelda}" data-search="${escapeHtmlReserva(servicio.nombre)}" data-order="${escapeHtmlReserva(servicio.nombre)}">
              <span class="nombre-actividad-contador">${escapeHtmlReserva(servicio.nombre)}</span>
              <div class="desglose-contador">
                <button type="button" class="btn-detalle-actividad" data-servicio="${indice}">
                  Ver todas las fechas · ${totalActividad.pax} PAX
                </button>
                <div>${textoDesgloseActividad(totalActividad)}</div>
              </div>
            </td>

            <td class="${claseCelda}">
              ${servicio.destino}
            </td>

            <td class="${claseCelda}">
              ${proveedorStr}
            </td>

            <td class="${claseCelda}">
              <button
                class="btn-reserva"
                data-destino="${servicio.destino}"
                data-actividad="${servicio.nombre}"
                data-proveedor="${servicio.proveedor}"
              >
                ${textoBtn}
              </button>
            </td>
        `;

        resumenPorFecha.forEach(({ fecha, pax, lista, estudiantes, adultos }) => {
          const totalCelda = `${pax} (${lista.length})`;
          fila += `
            <td
              class="celda-interactiva ${claseCelda}"
              data-servicio="${indice}"
              data-fecha="${fecha}"
              data-search="${totalCelda}"
              data-order="${String(pax).padStart(12, '0')}:${String(lista.length).padStart(8, '0')}"
              style="cursor:pointer;color:#0055a4;text-decoration:underline;"
            >
              <span class="total-fecha-contador">${totalCelda}</span>
              <div class="desglose-contador">${textoDesgloseActividad({ estudiantes, adultos })}</div>
            </td>
          `;
        });

        return `${fila}</tr>`;
      })
      .join('');

    tbody.innerHTML = rowsHTML;

    actualizarProgresoContador(
      88,
      'Preparando filtros y tabla...'
    );

    /*
     * Se usa onclick para no acumular listeners
     * cada vez que cambia el año o el destino.
     */
    tbody.onclick = event => {
      if (event.target.matches('.btn-reserva')) {
        abrirModalReserva({
          currentTarget: event.target
        });
      }

      const detalle = event.target.closest('.celda-interactiva, .btn-detalle-actividad');
      if (detalle) {
        const servicio = servicios[Number(detalle.dataset.servicio)];
        mostrarGruposCoincidentes(servicio.nombre, servicio.destino, detalle.dataset.fecha);
      }
    };

    function stripAccents(texto) {
      return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    }

    $.fn.dataTable.ext.type.search.string =
      data => stripAccents(data);

    const table =
      $('#tablaConteo').DataTable({
        scrollX: true,
    
        /*
         * La tabla tendrá un alto interno.
         * De esta manera la barra horizontal queda visible
         * en la parte inferior de la pantalla y no después
         * de todas las filas.
         */
        scrollY: 'calc(100vh - 255px)',
        scrollCollapse: true,
    
        paging: false,
    
        fixedHeader: false,

        fixedColumns: {
          leftColumns: 1
        },

        dom: 'Bfrtip',

        language: {
          url: 'https://cdn.datatables.net/plug-ins/1.13.4/i18n/es-ES.json'
        },

        buttons: [
          {
            extend: 'colvis',
            text: 'Ver columnas'
          },
          {
            extend: 'excelHtml5',
            text: 'Descargar Excel',
            exportOptions: {
              columns: ':visible',
              format: {
                body: (data, row, column, node) => {
                  const valor = node?.querySelector('.nombre-actividad-contador, .total-fecha-contador');
                  if (valor) return valor.textContent.trim();
                  const contenido = document.createElement('template');
                  contenido.innerHTML = String(data ?? '');
                  return contenido.content.textContent.trim();
                }
              },
              modifier: {
                search: 'applied'
              }
            }
          },
          {
            text: 'Estadísticas',
            action: () =>
              abrirModalEstadisticas(table)
          }
        ]
      });

    $('#buscador')
      .off('.contador')
      .on('keyup.contador', () => {
        const valor =
          stripAccents(
            $('#buscador').val()
          );

        const terminos = valor
          .split(/[,;]+/)
          .map(item => item.trim())
          .filter(Boolean);

        if (!terminos.length) {
          table.search('').draw();
          return;
        }

        const expresion =
          '(' +
          terminos
            .map(termino =>
              termino.replace(
                /[-[\]{}()*+?.,\\^$|#\s]/g,
                '\\$&'
              )
            )
            .join('|') +
          ')';

        table
          .search(expresion, true, false)
          .draw();
      });

    /*
     * Eventos de los modales.
     */
    document.getElementById(
      'btnCerrarReserva'
    ).onclick = () => {
      document.getElementById(
        'modalReserva'
      ).style.display = 'none';
    };

    document.getElementById(
      'btnGuardarPendiente'
    ).onclick = guardarPendiente;

    document.getElementById(
      'btnEnviarReserva'
    ).onclick = enviarReserva;

    const btnSincronizarPaxReserva =
      document.getElementById(
        'btnSincronizarPaxReserva'
      );

    if (btnSincronizarPaxReserva) {
      btnSincronizarPaxReserva.onclick =
        sincronizarPaxReservaManual;
    }

    document.getElementById(
      'btnVerificarPaxPagos'
    ).onclick = verificarPaxReservaConPagos;

    document.getElementById(
      'btnCerrarVerificacionPagos'
    ).onclick = () => {
      document.getElementById(
        'modalVerificacionPagos'
      ).style.display = 'none';
    };

    document.getElementById(
      'btnCerrarDetalleDiferenciaPagos'
    ).onclick = () => {
      document.getElementById(
        'modalDetalleDiferenciaPagos'
      ).style.display = 'none';
    };

    document.getElementById(
      'btnGuardarVerificacionPagos'
    ).onclick =
      abrirModalGuardarVerificacionPagos;

    document.getElementById(
      'btnCancelarGuardarVerificacion'
    ).onclick = () => {
      document.getElementById(
        'modalGuardarVerificacionPagos'
      ).style.display = 'none';
    };

    document.getElementById(
      'btnConfirmarGuardarVerificacion'
    ).onclick =
      guardarVerificacionPagosEnReserva;

    const btnActualizarModal =
      document.getElementById(
        'btnActualizarModal'
      );

    if (btnActualizarModal) {
      btnActualizarModal.onclick = () => {
        if (actualizarDetalleActividad) {
          actualizarDetalleActividad();
          return;
        }

        const estado =
          window.__ULTIMO_DETALLE_MODAL__;

        if (estado) {
          mostrarListaDeGrupos(
            estado.ids,
            estado.titulo,
            estado.dataset
          );
        }
      };
    }

    actualizarProgresoContador(
      100,
      `Tabla lista: ${servicios.length} actividades. Revisando cambios en segundo plano...`
    );

    console.timeEnd(timerCarga);

    /*
     * La revisión ocurre después de mostrar la tabla.
     */
    window.setTimeout(() => {
      if (cargaActual !== idCargaContador) {
        return;
      }
    
      revisarCambiosReservasEnviadas(
        servicios,
        todosLosReservas,
        ({ actual, total }) => {
          if (cargaActual !== idCargaContador) {
            return;
          }
    
          const porcentajeRevision =
            total > 0
              ? Math.round(
                  (actual / total) * 100
                )
              : 100;
    
          actualizarProgresoContador(
            porcentajeRevision,
            `Revisando reservas: ${actual} de ${total}...`
          );
        }
      )
        .then(() => {
          if (cargaActual !== idCargaContador) {
            return;
          }
    
          actualizarBotonesReservaTabla(
            servicios,
            todosLosReservas
          );
    
          actualizarProgresoContador(
            100,
            'Tabla y revisión de reservas listas.'
          );
    
          ocultarProgresoContador(1800);
        })
        .catch(error => {
          console.error(
            'Error revisando cambios de reservas:',
            error
          );
    
          actualizarProgresoContador(
            100,
            'Tabla lista. La revisión de reservas quedó pendiente por problemas de conexión.'
          );
    
          ocultarProgresoContador(4500);
        });
    
    }, 1000);

  } catch (error) {
    console.error(
      'Error cargando contador:',
      error
    );

    console.timeEnd(timerCarga);

    mostrarErrorCargaContador(error);
  }
}

// —————————————————————————————————————————————
// 6️⃣ Reserva (abrir/guardar/enviar)
// —————————————————————————————————————————————
function construirSnapshotReservaPorFecha(destino, actividad, perDateData) {
  const fechas = perDateData.map(({ fecha, lista }) => {
    const gruposFecha = lista.map(g => {
      const acts = g.itinerario?.[fecha] || [];
      const actsActividad = acts.filter(a => actividadCoincideReserva(a, actividad));

      const adultosActividad = actsActividad.reduce(
        (s, a) => s + (parseInt(a.adultos) || 0),
        0
      );

      const estudiantesActividad = actsActividad.reduce(
        (s, a) => s + (parseInt(a.estudiantes) || 0),
        0
      );

      const paxActividad = adultosActividad + estudiantesActividad;

      return {
        id: g.id,
        numeroNegocio: g.numeroNegocio || g.id,
        nombreGrupo: g.nombreGrupo || '',
        paxCorreo: paxActividad,
        totalAdultosCorreo: adultosActividad,
        totalEstudiantesCorreo: estudiantesActividad,
        adultosCorreo: { M: 0, F: 0, O: adultosActividad },
        estudiantesCorreo: { M: 0, F: 0, O: estudiantesActividad }
      };
    });

    return {
      fecha,
      totalPax: gruposFecha.reduce((s, g) => s + Number(g.paxCorreo || 0), 0),
      totalAdultos: gruposFecha.reduce((s, g) => s + Number(g.totalAdultosCorreo || 0), 0),
      totalEstudiantes: gruposFecha.reduce((s, g) => s + Number(g.totalEstudiantesCorreo || 0), 0),
      grupos: gruposFecha
    };
  });

  const gruposMap = new Map();

  fechas.forEach(f => {
    f.grupos.forEach(g => {
      const key = g.numeroNegocio || g.id;

      if (!gruposMap.has(key)) {
        gruposMap.set(key, {
          ...g,
          fechas: [f.fecha]
        });
      } else {
        const actual = gruposMap.get(key);
        actual.paxCorreo += Number(g.paxCorreo || 0);
        actual.totalAdultosCorreo += Number(g.totalAdultosCorreo || 0);
        actual.totalEstudiantesCorreo += Number(g.totalEstudiantesCorreo || 0);
        actual.adultosCorreo.O += Number(g.totalAdultosCorreo || 0);
        actual.estudiantesCorreo.O += Number(g.totalEstudiantesCorreo || 0);
        actual.fechas.push(f.fecha);
      }
    });
  });

  return {
    destino,
    actividad,
    fechas,
    grupos: Array.from(gruposMap.values()),
    resumenLogistico: {
      totalFechas: fechas.length,
      totalGruposFecha: fechas.reduce((s, f) => s + f.grupos.length, 0),
      totalPax: fechas.reduce((s, f) => s + Number(f.totalPax || 0), 0),
      totalAdultos: fechas.reduce((s, f) => s + Number(f.totalAdultos || 0), 0),
      totalEstudiantes: fechas.reduce((s, f) => s + Number(f.totalEstudiantes || 0), 0)
    }
  };
}

function construirSnapshotReservaActual(
  destino,
  actividad
) {
  const perDateData =
    fechasOrdenadas
      .map(fecha => {
        const lista =
          grupos.filter(grupo =>
            grupoPerteneceReservaContador(
              grupo,
              destino,
              actividad,
              fecha
            )
          );

        return {
          fecha,
          lista
        };
      })
      .filter(item =>
        item.lista.length > 0
      );

  return construirSnapshotReservaPorFecha(
    destino,
    actividad,
    perDateData
  );
}

function escapeHtmlReserva(txt = '') {
  return String(txt || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function obtenerFechasConPaxActividad(
  destino,
  actividad
) {
  return fechasOrdenadas.filter(fecha =>
    grupos.some(grupo =>
      grupoPerteneceReservaContador(
        grupo,
        destino,
        actividad,
        fecha
      )
    )
  );
}

function deduplicarCambiosReserva(cambios = []) {
  const vistos = new Set();

  return cambios.filter(c => {
    const key = [
      c.tipo || '',
      c.tipoControl || '',
      c.fecha || '',
      c.numeroNegocio || '',
      c.nombreGrupo || '',
      c.detalle || '',
      c.diferencia?.pax ?? '',
      c.diferencia?.adultos ?? '',
      c.diferencia?.estudiantes ?? ''
    ].join('__');

    if (vistos.has(key)) return false;
    vistos.add(key);
    return true;
  });
}

function consolidarCambiosReserva(cambios = []) {
  const lista = deduplicarCambiosReserva(cambios);
  const usados = new Set();
  const consolidados = [];

  lista.forEach((c, idx) => {
    if (usados.has(idx)) return;

    if (c.tipo !== 'GRUPO_SALE_DE_FECHA') {
      return;
    }

    const entradaIdx = lista.findIndex((x, j) =>
      !usados.has(j) &&
      j !== idx &&
      x.tipo === 'GRUPO_ENTRA_A_FECHA' &&
      String(x.numeroNegocio || '') === String(c.numeroNegocio || '') &&
      String(x.nombreGrupo || '') === String(c.nombreGrupo || '')
    );

    if (entradaIdx >= 0) {
      const entrada = lista[entradaIdx];

      consolidados.push({
        tipo: 'GRUPO_CAMBIA_DE_FECHA',
        numeroNegocio: c.numeroNegocio,
        nombreGrupo: c.nombreGrupo,
        fechaAntes: c.fecha,
        fechaAhora: entrada.fecha,
        antes: c.antes,
        ahora: entrada.ahora,
        diferencia: entrada.diferencia,
        detalle: `Cambia de ${formatearFechaBonita(c.fecha)} a ${formatearFechaBonita(entrada.fecha)}`
      });

      usados.add(idx);
      usados.add(entradaIdx);
    }
  });

  lista.forEach((c, idx) => {
    if (!usados.has(idx)) {
      consolidados.push(c);
    }
  });

  return consolidados;
}

function textoCambioReserva(c) {
  const grupo = [c.numeroNegocio, c.nombreGrupo].filter(Boolean).join(' · ');
  const fecha = c.fecha ? formatearFechaBonita(c.fecha) : '';

  if (c.tipo === 'GRUPO_CAMBIA_DE_FECHA') {
    return `${grupo}: cambió de fecha ${formatearFechaBonita(c.fechaAntes)} → ${formatearFechaBonita(c.fechaAhora)}.`;
  }

  if (c.tipo === 'CAMBIO_PAGOS_GRUPO') {
    return `${grupo}: cambio en sistema de pagos (${c.detalle || 'PAX actualizado'}).`;
  }

  if (c.tipo === 'GRUPO_ENTRA_A_FECHA') {
    return `${fecha}: se agregó ${grupo} con ${c.ahora?.pax || 0} PAX.`;
  }

  if (c.tipo === 'GRUPO_SALE_DE_FECHA') {
    return `${fecha}: se quitó ${grupo}. Antes tenía ${c.antes?.pax || 0} PAX.`;
  }

  if (c.tipo === 'CAMBIO_PAX_EN_FECHA') {
    return `${fecha}: ${grupo} cambia (${c.detalle || 'PAX actualizado'}).`;
  }

  return `${fecha ? fecha + ': ' : ''}${grupo} ${c.detalle || 'cambio detectado'}`.trim();
}

function construirBloqueCambiosReserva(revisionCambios) {
  const cambios = consolidarCambiosReserva(revisionCambios?.cambios || []);
  if (!cambios.length) return '';

  return cambios
    .map(c => `- ${textoCambioReserva(c)}`)
    .join('\n');
}

function construirBloqueHistorialCambiosReserva(historial = []) {
  if (!Array.isArray(historial) || !historial.length) return '';

  return historial
    .map((item, idx) => {
      const fecha = item.fecha
        ? new Date(item.fecha).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })
        : `Reenvío ${idx + 1}`;

      const cambios = consolidarCambiosReserva(item.cambios || []);

      if (!cambios.length) return '';

      return [
        `Reenvío anterior ${idx + 1} (${fecha}):`,
        ...cambios.map(c => `- ${textoCambioReserva(c)}`)
      ].join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
}

function pintarAlertaRevisionCambiosReserva(revisionCambios) {
  const box = document.getElementById('alertaRevisionCambiosReserva');
  if (!box) return;

  const cambios = consolidarCambiosReserva(revisionCambios?.cambios || []);

  if (!cambios.length) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  box.style.display = 'block';
  box.innerHTML = `
    <div style="margin:.75rem 0; padding:.75rem; border:1px solid #d89b00; background:#fff7e0; border-radius:8px;">
      <strong>⚠️ Esta reserva requiere reenvío.</strong>
      <div style="margin-top:.35rem;">
        Motivo: se detectaron cambios posteriores a la última confirmación enviada.
      </div>
      <ul style="margin:.5rem 0 0 1.25rem;">
        ${cambios.map(c => `<li>${escapeHtmlReserva(textoCambioReserva(c))}</li>`).join('')}
      </ul>
    </div>
  `;
}

async function obtenerRevisionCambiosReserva(destino, actividad) {
  const ref = refServicioContador(destino, actividad);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    return {
      requiereReenvio: false,
      cambios: [],
      historial: []
    };
  }

  const reservas = snap.data()?.reservas || {};
  const fechasActividad =
    obtenerFechasConPaxActividad(
      destino,
      actividad
    );

  let cambios = [];
  let historial = [];

  fechasActividad.forEach(fecha => {
    const r = reservas?.[fecha];

    if (r?.estado === 'REQUIERE_REENVIO' && r?.revisionCambios?.estado === 'CON_CAMBIOS') {
      cambios = cambios.concat(r.revisionCambios.cambios || []);
    }

    if (Array.isArray(r?.revisionCambiosHistorial)) {
      historial = historial.concat(r.revisionCambiosHistorial);
    }
  });

  cambios = deduplicarCambiosReserva(cambios);

  const historialMap = new Map();

  historial.forEach(item => {
    const key = [
      item.fecha || '',
      item.usuario || '',
      JSON.stringify(item.cambios || [])
    ].join('__');

    if (!historialMap.has(key)) {
      historialMap.set(key, item);
    }
  });

  historial = Array.from(historialMap.values());

  return {
    requiereReenvio: cambios.length > 0,
    cambios,
    historial
  };
}

async function construirVerificacionActualParaReenvio(destino, actividad) {
  const snapshot = reservaActualSnapshot || construirSnapshotReservaActual(destino, actividad);
  const resultados = [];

  for (const g of snapshot.grupos || []) {
    try {
      const numeroNegocio = g.numeroNegocio || g.id;
      const numerosPago = obtenerNumerosNegocioPago(numeroNegocio);
      const resumenPagos = await consultarResumenPagosFusionado(numerosPago);

      const paxPagos = Number(resumenPagos.totalViajan || 0);
      const paxCorreo = Number(g.paxCorreo || 0);

      resultados.push({
        numeroNegocio,
        numerosPago,
        nombreGrupo: g.nombreGrupo || '',
        paxCorreo,
        paxPagos,
        diferencia: paxPagos - paxCorreo,
        estado: paxPagos === paxCorreo ? 'OK' : 'DIFERENCIA',

        adultosCorreo: g.adultosCorreo || { M: 0, F: 0, O: 0 },
        estudiantesCorreo: g.estudiantesCorreo || { M: 0, F: 0, O: 0 },
        totalAdultosCorreo: Number(g.totalAdultosCorreo || 0),
        totalEstudiantesCorreo: Number(g.totalEstudiantesCorreo || 0),

        adultosPagos: resumenPagos.adultos,
        estudiantesPagos: resumenPagos.estudiantes,
        totalAdultosPagos: Number(resumenPagos.totalAdultos || 0),
        totalEstudiantesPagos: Number(resumenPagos.totalEstudiantes || 0),

        fechas: g.fechas || []
      });

    } catch (error) {
      resultados.push({
        numeroNegocio: g.numeroNegocio || g.id,
        numerosPago: obtenerNumerosNegocioPago(g.numeroNegocio || g.id),
        nombreGrupo: g.nombreGrupo || '',
        paxCorreo: Number(g.paxCorreo || 0),
        paxPagos: '',
        diferencia: '',
        estado: 'ERROR CONSULTA',
        fechas: g.fechas || []
      });
    }
  }

  const fechasVerificadas = (snapshot.fechas || []).map(f => ({
    ...f,
    grupos: (f.grupos || []).map(g => {
      const encontrado = resultados.find(r =>
        String(r.numeroNegocio) === String(g.numeroNegocio || g.id)
      );

      return {
        ...g,
        paxPagos: encontrado?.paxPagos ?? '',
        totalAdultosPagos: encontrado?.totalAdultosPagos ?? '',
        totalEstudiantesPagos: encontrado?.totalEstudiantesPagos ?? '',
        estadoPagos: encontrado?.estado || ''
      };
    })
  }));

  return {
    fecha: new Date().toISOString(),
    destino,
    actividad,
    grupos: resultados,
    snapshotLogistico: {
      destino,
      actividad,
      fechas: fechasVerificadas,
      resumenLogistico: snapshot.resumenLogistico || {}
    },
    resumen: calcularResumenVerificacion(resultados),
    comentario: 'Base actualizada automáticamente por reenvío de confirmación.',
    usuario: auth.currentUser?.email || '',
    guardadoEn: new Date().toISOString()
  };
}

function keyGrupoFecha(fecha, grupo) {
  return `${fecha}__${grupo.numeroNegocio || grupo.id}`;
}

function compararSnapshotLogisticoReserva(antesSnapshot, ahoraSnapshot) {
  const cambios = [];

  const antesFechas = Array.isArray(antesSnapshot?.fechas) ? antesSnapshot.fechas : [];
  const ahoraFechas = Array.isArray(ahoraSnapshot?.fechas) ? ahoraSnapshot.fechas : [];

  const antesMap = new Map();
  const ahoraMap = new Map();

  antesFechas.forEach(f => {
    (f.grupos || []).forEach(g => {
      antesMap.set(keyGrupoFecha(f.fecha, g), {
        fecha: f.fecha,
        grupo: g
      });
    });
  });

  ahoraFechas.forEach(f => {
    (f.grupos || []).forEach(g => {
      ahoraMap.set(keyGrupoFecha(f.fecha, g), {
        fecha: f.fecha,
        grupo: g
      });
    });
  });

  for (const [key, antes] of antesMap.entries()) {
    const ahora = ahoraMap.get(key);

    if (!ahora) {
      cambios.push({
        tipo: 'GRUPO_SALE_DE_FECHA',
        fecha: antes.fecha,
        numeroNegocio: antes.grupo.numeroNegocio || antes.grupo.id,
        nombreGrupo: antes.grupo.nombreGrupo || '',
        antes: {
          pax: Number(antes.grupo.paxCorreo || 0),
          adultos: Number(antes.grupo.totalAdultosCorreo || 0),
          estudiantes: Number(antes.grupo.totalEstudiantesCorreo || 0)
        },
        ahora: {
          pax: 0,
          adultos: 0,
          estudiantes: 0
        },
        diferencia: {
          pax: -Number(antes.grupo.paxCorreo || 0),
          adultos: -Number(antes.grupo.totalAdultosCorreo || 0),
          estudiantes: -Number(antes.grupo.totalEstudiantesCorreo || 0)
        },
        detalle: `Sale de ${formatearFechaBonita(antes.fecha)}`
      });

      continue;
    }

    const diffPax = Number(ahora.grupo.paxCorreo || 0) - Number(antes.grupo.paxCorreo || 0);
    const diffAdultos = Number(ahora.grupo.totalAdultosCorreo || 0) - Number(antes.grupo.totalAdultosCorreo || 0);
    const diffEstudiantes = Number(ahora.grupo.totalEstudiantesCorreo || 0) - Number(antes.grupo.totalEstudiantesCorreo || 0);

    if (diffPax !== 0 || diffAdultos !== 0 || diffEstudiantes !== 0) {
      cambios.push({
        tipo: 'CAMBIO_PAX_EN_FECHA',
        fecha: antes.fecha,
        numeroNegocio: antes.grupo.numeroNegocio || antes.grupo.id,
        nombreGrupo: antes.grupo.nombreGrupo || '',
        antes: {
          pax: Number(antes.grupo.paxCorreo || 0),
          adultos: Number(antes.grupo.totalAdultosCorreo || 0),
          estudiantes: Number(antes.grupo.totalEstudiantesCorreo || 0)
        },
        ahora: {
          pax: Number(ahora.grupo.paxCorreo || 0),
          adultos: Number(ahora.grupo.totalAdultosCorreo || 0),
          estudiantes: Number(ahora.grupo.totalEstudiantesCorreo || 0)
        },
        diferencia: {
          pax: diffPax,
          adultos: diffAdultos,
          estudiantes: diffEstudiantes
        },
        detalle: `${formatearFechaBonita(antes.fecha)} · ${construirTextoCambioReserva(diffAdultos, diffEstudiantes, diffPax)}`
      });
    }
  }

  for (const [key, ahora] of ahoraMap.entries()) {
    if (antesMap.has(key)) continue;

    cambios.push({
      tipo: 'GRUPO_ENTRA_A_FECHA',
      fecha: ahora.fecha,
      numeroNegocio: ahora.grupo.numeroNegocio || ahora.grupo.id,
      nombreGrupo: ahora.grupo.nombreGrupo || '',
      antes: {
        pax: 0,
        adultos: 0,
        estudiantes: 0
      },
      ahora: {
        pax: Number(ahora.grupo.paxCorreo || 0),
        adultos: Number(ahora.grupo.totalAdultosCorreo || 0),
        estudiantes: Number(ahora.grupo.totalEstudiantesCorreo || 0)
      },
      diferencia: {
        pax: Number(ahora.grupo.paxCorreo || 0),
        adultos: Number(ahora.grupo.totalAdultosCorreo || 0),
        estudiantes: Number(ahora.grupo.totalEstudiantesCorreo || 0)
      },
      detalle: `Entra a ${formatearFechaBonita(ahora.fecha)}`
    });
  }

  return cambios;
}

function esFechaSyncHoy(valor) {
  if (!valor) return false;

  let d = null;

  if (valor?.toDate) {
    d = valor.toDate();
  } else if (valor?.seconds) {
    d = new Date(valor.seconds * 1000);
  } else {
    d = new Date(valor);
  }

  if (!d || Number.isNaN(d.getTime())) return false;

  const hoy = new Date();

  return (
    d.getFullYear() === hoy.getFullYear() &&
    d.getMonth() === hoy.getMonth() &&
    d.getDate() === hoy.getDate()
  );
}

function formatearFechaHoraSync(valor) {
  if (!valor) return 'sin sincronización';

  let d = null;

  if (valor?.toDate) {
    d = valor.toDate();
  } else if (valor?.seconds) {
    d = new Date(valor.seconds * 1000);
  } else {
    d = new Date(valor);
  }

  if (!d || Number.isNaN(d.getTime())) return 'sin sincronización';

  return d.toLocaleString('es-CL', {
    dateStyle: 'short',
    timeStyle: 'short'
  });
}

function obtenerGruposActividadReserva(
  destino,
  actividad
) {
  return grupos.filter(grupo =>
    grupoPerteneceReservaContador(
      grupo,
      destino,
      actividad
    )
  );
}

function mostrarEstadoSyncPaxReserva(
  destino,
  actividad
) {
  const box =
    document.getElementById(
      'estadoSyncPaxReserva'
    );

  const btnSync =
    document.getElementById(
      'btnSincronizarPaxReserva'
    );

  if (!box) {
    return;
  }

  const lista =
    obtenerGruposActividadReserva(
      destino,
      actividad
    );

  const sincronizadosHoy =
    lista.filter(grupo =>
      esFechaSyncHoy(
        grupo.paxActualizadoEn
      )
    );

  const pendientes =
    lista.filter(grupo =>
      !esFechaSyncHoy(
        grupo.paxActualizadoEn
      )
    );

  box.innerHTML = `
    <div style="
      margin:.75rem 0;
      padding:.75rem;
      background:#f7f7f7;
      border:1px solid #ddd;
      border-radius:8px;
    ">
      <strong>Estado PAX pagos:</strong><br>

      Grupos de esta reserva:
      <strong>${lista.length}</strong><br>

      Sincronizados hoy:
      <strong>${sincronizadosHoy.length}</strong><br>

      Pendientes/no sincronizados hoy:
      <strong>${pendientes.length}</strong>

      ${
        lista.length
          ? `
            <div style="
              margin-top:.5rem;
              font-size:.9em;
            ">
              ${lista.map(grupo => `
                <div>
                  ${grupo.numeroNegocio || grupo.id}
                  —
                  ${grupo.nombreGrupo || ''}:
                  ${
                    esFechaSyncHoy(
                      grupo.paxActualizadoEn
                    )
                      ? '✅'
                      : '⚠️'
                  }

                  ${formatearFechaHoraSync(
                    grupo.paxActualizadoEn
                  )}
                </div>
              `).join('')}
            </div>
          `
          : ''
      }
    </div>
  `;

  if (btnSync) {
    btnSync.style.display =
      lista.length
        ? 'inline-block'
        : 'none';

    btnSync.textContent =
      pendientes.length
        ? `Sincronizar PAX pendientes (${pendientes.length})`
        : 'Forzar sincronización PAX';
  }
}

function reconstruirCorreoReserva(destino, actividad, proveedor, opciones = {}) {
  const provInfo = proveedores[proveedor] || { contacto: '', correo: '' };
  const revisionCambios = opciones.revisionCambios || null;
  const requiereReenvio = !!revisionCambios?.requiereReenvio;

  const perDateData = fechasOrdenadas
    .map(fecha => {
      const lista = grupos.filter(grupo =>
        grupoPerteneceReservaContador(
          grupo,
          destino,
          actividad,
          fecha
        )
      );

      const paxTotal = lista.reduce((sum, g) => {
        const acts = g.itinerario?.[fecha] || [];
        return sum + acts
          .filter(a => actividadCoincideReserva(a, actividad))
          .reduce((s, a) => s + ((parseInt(a.adultos) || 0) + (parseInt(a.estudiantes) || 0)), 0);
      }, 0);

      return { fecha, lista, paxTotal };
    })
    .filter(d => d.lista.length > 0);

  reservaActualSnapshot = construirSnapshotReservaPorFecha(destino, actividad, perDateData);

  const totalGlobal = reservaActualSnapshot.resumenLogistico.totalPax;
  const totalGrupos = reservaActualSnapshot.grupos.length;

  let cuerpo = `Estimado/a ${provInfo.contacto || ''}:\n\n`;

  if (requiereReenvio) {
    const bloqueActual = construirBloqueCambiosReserva(revisionCambios);
    const bloqueHistorial = construirBloqueHistorialCambiosReserva(revisionCambios.historial || []);

    cuerpo += `Junto con saludar, reenviamos la confirmación actualizada de la reserva, ya que hubo cambios posteriores al último envío.\n\n`;

    cuerpo += `Cambios de este reenvío:\n`;
    cuerpo += `${bloqueActual || '- Sin detalle disponible.'}\n\n`;

    if (bloqueHistorial) {
      cuerpo += `Historial de cambios anteriores desde la reserva original:\n`;
      cuerpo += `${bloqueHistorial}\n\n`;
    }

    cuerpo += `En cualquier caso, el detalle vigente y final de la reserva es el siguiente:\n\n`;
  } else {
    cuerpo += `A continuación se envía detalle de reserva para:\n\n`;
  }

  cuerpo += `Actividad: ${actividad}\n`;
  cuerpo += `Destino: ${destino}\n`;
  cuerpo += `Total Grupos: (${totalGrupos})\n`;
  cuerpo += `Total PAX: (${totalGlobal})\n\n`;
  cuerpo += `Fechas y grupos:\n\n`;

  reservaActualSnapshot.fechas.forEach(({ fecha, grupos, totalPax }) => {
    cuerpo += `➡️ Fecha ${formatearFechaBonita(fecha)} - Grupos (${grupos.length}) - PAX (${totalPax}):\n\n`;

    grupos.forEach(g => {
      cuerpo += `  - N°: ${g.numeroNegocio}, Colegio: ${g.nombreGrupo}, Cantidad de Pax: ${g.paxCorreo}\n`;
    });

    cuerpo += `\n`;
  });

  cuerpo += `Atte.\nEquipo de Operaciones RaiTrai`;

  document.getElementById('modalCuerpo').value = cuerpo;
}

async function sincronizarPaxReservaManual() {
  const btnSync =
    document.getElementById(
      'btnSincronizarPaxReserva'
    );

  if (!btnSync) {
    return;
  }

  const destino =
    btnSync.dataset.destino;

  const actividad =
    btnSync.dataset.actividad;

  const proveedor =
    btnSync.dataset.proveedor;

  btnSync.disabled = true;
  btnSync.textContent =
    'Sincronizando...';

  try {
    await sincronizarGruposReservaConPagos(
      destino,
      actividad
    );

    /*
     * IMPORTANTE:
     * Como acabamos de modificar / actualizar los PAX,
     * una eventual verificación anterior deja de ser válida.
     */
    ultimaVerificacionPagos = null;

    const revisionNueva =
      await obtenerRevisionCambiosReserva(
        destino,
        actividad
      );

    const revisionCambios =
      revisionCambiosReservaActiva
        ?.requiereReenvio
        ? revisionCambiosReservaActiva
        : revisionNueva;

    revisionCambiosReservaActiva =
      revisionCambios;

    pintarAlertaRevisionCambiosReserva(
      revisionCambios
    );

    reconstruirCorreoReserva(
      destino,
      actividad,
      proveedor,
      {
        revisionCambios
      }
    );

    const btnEnv =
      document.getElementById(
        'btnEnviarReserva'
      );

    if (btnEnv) {
      btnEnv.dataset.destino =
        destino;

      btnEnv.dataset.actividad =
        actividad;

      btnEnv.dataset.proveedor =
        proveedor;

      btnEnv.dataset.requiereReenvio =
        revisionCambios.requiereReenvio
          ? '1'
          : '0';
    }

    document.getElementById(
      'modalAsunto'
    ).value =
      revisionCambios.requiereReenvio
        ? `Reenvío de confirmación: ${actividad} en ${destino}`
        : `Reserva: ${actividad} en ${destino}`;

    mostrarEstadoSyncPaxReserva(
      destino,
      actividad
    );

    alert(
      'PAX sincronizado con pagos y correo actualizado. Debes verificar PAX nuevamente antes de enviar.'
    );

  } catch (error) {
    console.error(
      'Error sincronizando PAX manualmente:',
      error
    );

    alert(
      'No se pudo sincronizar PAX con pagos. Revisa la consola.'
    );

  } finally {
    btnSync.disabled = false;
  
    mostrarEstadoSyncPaxReserva(
      destino,
      actividad
    );
  }
}

// ———————————————————————————————
// Excel consolidado: DISCOS del proveedor ALLIANCE
// ———————————————————————————————

function esDiscoAllianceContador(actividad, proveedor) {
  const nombreActividad =
    normalizarActividadReserva(actividad || '');

  const nombreProveedor =
    normalizarActividadReserva(proveedor || '');

  return (
    nombreProveedor === 'alliance' &&
    /^disco(?:\s|$)/.test(nombreActividad)
  );
}

function configurarBotonTotalProveedorDisco(
  destino,
  actividad,
  proveedor
) {
  const boton = document.getElementById(
    'btnTotalProveedorDisco'
  );

  if (!boton) return;

  const habilitado = esDiscoAllianceContador(
    actividad,
    proveedor
  );

  boton.style.display = habilitado
    ? 'inline-block'
    : 'none';

  boton.disabled = false;
  boton.textContent = 'Total proveedor';
  boton.onclick = null;

  if (!habilitado) return;

  const ano = getAnoContadorActivo();

  boton.onclick = () => {
    exportarTotalProveedorDiscoAlliance({
      destino,
      ano
    });
  };
}

function formatearFechaExcelDiscoAlliance(fecha) {
  const partes = String(fecha || '').split('-');

  if (partes.length !== 3) return String(fecha || '');

  return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

function construirDatosDiscoAlliance(
  listaGrupos,
  servicios,
  destino
) {
  // Únicamente servicios DISCO asociados a ALLIANCE.
  const actividadesAlliance = new Set(
    servicios
      .filter(servicio =>
        esDiscoAllianceContador(
          servicio.nombre,
          servicio.proveedor
        )
      )
      .map(servicio =>
        normalizarActividadReserva(servicio.nombre)
      )
  );

  if (!actividadesAlliance.size) {
    throw new Error(
      'No se encontraron actividades DISCO de ALLIANCE ' +
      'en el catálogo del destino y año seleccionados.'
    );
  }

  const registros = [];
  const idsProcesados = new Set();

  listaGrupos.forEach(grupo => {
    // Si tiene destino informado, debe coincidir.
    // Si no lo tiene, se reconoce por las actividades
    // del catálogo del destino.
    const destinosGrupo =
      obtenerValoresDestinoGrupoContador(grupo);

    if (
      destinosGrupo.length &&
      !grupoCoincideDestinoContador(grupo, destino)
    ) {
      return;
    }

    // Se identifica por documento, no por número de negocio.
    const id = String(grupo.id || '').trim();

    if (!id) {
      throw new Error(
        'Hay un grupo sin ID. No se puede consolidar ' +
        'el Excel sin identificar correctamente los grupos.'
      );
    }

    if (idsProcesados.has(id)) return;
    idsProcesados.add(id);

    const porFecha = new Map();

    Object.entries(grupo.itinerario || {})
      .forEach(([fecha, actividades]) => {
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(fecha) ||
          !Array.isArray(actividades)
        ) {
          return;
        }

        const discos = actividades.filter(item =>
          actividadesAlliance.has(
            normalizarActividadReserva(
              item?.actividad || ''
            )
          )
        );

        if (!discos.length) return;

        // Misma fórmula de pasajeros que usa el contador.
        const adultos = discos.reduce(
          (total, item) =>
            total + (parseInt(item.adultos, 10) || 0),
          0
        );

        const estudiantes = discos.reduce(
          (total, item) =>
            total + (parseInt(item.estudiantes, 10) || 0),
          0
        );

        porFecha.set(fecha, {
          adultos,
          estudiantes,
          pax: adultos + estudiantes
        });
      });

    const fechas = [...porFecha.keys()].sort();

    if (!fechas.length) return;

    const primeraFecha = fechas[0];

    registros.push({
      id,
      numeroNegocio: String(grupo.numeroNegocio || id),
      nombreGrupo: String(grupo.nombreGrupo || ''),
      primeraFecha,
      fechas,
      noches: fechas.length,
      paxIngreso: porFecha.get(primeraFecha).pax,
      porFecha
    });
  });

  registros.sort((a, b) =>
    a.primeraFecha.localeCompare(b.primeraFecha) ||
    a.numeroNegocio.localeCompare(
      b.numeroNegocio,
      'es',
      { numeric: true }
    ) ||
    a.id.localeCompare(b.id)
  );

  const fechas = [
    ...new Set(
      registros.flatMap(registro => registro.fechas)
    )
  ].sort();

  // Una fila por día calendario.
  const resumenDiario = fechas.map(fecha => {
    const ingresos = registros.filter(
      registro => registro.primeraFecha === fecha
    );

    const asistentes = registros.filter(
      registro => registro.porFecha.has(fecha)
    );

    return [
      formatearFechaExcelDiscoAlliance(fecha),
      ingresos.length,
      ingresos.reduce(
        (total, registro) =>
          total + registro.paxIngreso,
        0
      ),
      asistentes.length,
      asistentes.reduce(
        (total, registro) =>
          total + registro.porFecha.get(fecha).pax,
        0
      )
    ];
  });

  // Se agrupan solamente los grupos que tienen
  // exactamente las mismas fechas de asistencia.
  const ingresosAgrupados = new Map();

  registros.forEach(registro => {
    const clave = registro.fechas.join('|');

    if (!ingresosAgrupados.has(clave)) {
      ingresosAgrupados.set(clave, {
        primeraFecha: registro.primeraFecha,
        fechas: registro.fechas,
        grupos: 0,
        paxIngreso: 0
      });
    }

    const ingreso = ingresosAgrupados.get(clave);

    ingreso.grupos += 1;
    ingreso.paxIngreso += registro.paxIngreso;
  });

  const ingresosNoches = [
    ...ingresosAgrupados.values()
  ]
    .sort((a, b) =>
      a.primeraFecha.localeCompare(b.primeraFecha) ||
      a.fechas.join('|').localeCompare(
        b.fechas.join('|')
      )
    )
    .map(ingreso => [
      formatearFechaExcelDiscoAlliance(
        ingreso.primeraFecha
      ),
      ingreso.grupos,
      ingreso.paxIngreso,
      ingreso.fechas.length,
      ingreso.fechas
        .map(formatearFechaExcelDiscoAlliance)
        .join(', ')
    ]);

  // Una fila por grupo y una columna por fecha.
  const calendarioGrupos = registros.map(registro => [
    registro.id,
    registro.numeroNegocio,
    registro.nombreGrupo,
    formatearFechaExcelDiscoAlliance(
      registro.primeraFecha
    ),
    registro.paxIngreso,
    registro.noches,
    ...fechas.map(fecha =>
      registro.porFecha.has(fecha)
        ? registro.porFecha.get(fecha).pax
        : ''
    )
  ]);

  const totalIngresos = registros.reduce(
    (total, registro) => total + registro.paxIngreso,
    0
  );

  const totalesPorDia = fechas.map(fecha =>
    registros.reduce(
      (total, registro) =>
        total + (registro.porFecha.get(fecha)?.pax || 0),
      0
    )
  );

  return {
    registros,
    fechas,
    resumenDiario,
    ingresosNoches,
    calendarioGrupos,
    totalIngresos,
    totalesPorDia
  };
}

function agregarHojaExcelDiscoAlliance(
  libro,
  nombre,
  filas,
  anchos
) {
  const hoja = XLSX.utils.aoa_to_sheet(filas);

  hoja['!cols'] = anchos.map(ancho => ({
    wch: ancho
  }));

  if (filas.length > 1) {
    hoja['!autofilter'] = {
      ref: XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: {
          r: filas.length - 1,
          c: filas[0].length - 1
        }
      })
    };
  }

  XLSX.utils.book_append_sheet(
    libro,
    hoja,
    nombre
  );

  return hoja;
}

async function exportarTotalProveedorDiscoAlliance({
  destino,
  ano
}) {
  const boton = document.getElementById(
    'btnTotalProveedorDisco'
  );

  // Captura los grupos cargados del año antes de las
  // consultas del catálogo.
  const gruposExportacion = [...grupos];

  try {
    if (typeof XLSX === 'undefined') {
      throw new Error(
        'No se cargó la librería XLSX. ' +
        'Recarga la página e intenta nuevamente.'
      );
    }

    if (String(ano) !== getAnoContadorActivo()) {
      throw new Error(
        'Cambió el año seleccionado. ' +
        'Cierra y vuelve a abrir la reserva.'
      );
    }

    if (boton) {
      boton.disabled = true;
      boton.textContent = 'Generando Excel...';
    }

    const servicios = await cargarServiciosContador(
      ano,
      destino
    );

    const datos = construirDatosDiscoAlliance(
      gruposExportacion,
      servicios,
      destino
    );

    if (!datos.registros.length) {
      throw new Error(
        'No hay grupos con actividades DISCO de ALLIANCE ' +
        'para el destino y año seleccionados.'
      );
    }

    const libro = XLSX.utils.book_new();

    agregarHojaExcelDiscoAlliance(
      libro,
      'Resumen diario',
      [
        [
          'Fecha',
          'Grupos nuevos (IN)',
          'Pasajeros nuevos (IN)',
          'Grupos que asisten ese día',
          'Pasajeros que asisten ese día'
        ],
        ...datos.resumenDiario
      ],
      [16, 22, 25, 30, 34]
    );

    agregarHojaExcelDiscoAlliance(
      libro,
      'Ingresos y noches',
      [
        [
          'Primer ingreso',
          'Grupos',
          'Pasajeros al ingreso',
          'Cantidad de noches',
          'Fechas de asistencia'
        ],
        ...datos.ingresosNoches
      ],
      [18, 12, 24, 23, 85]
    );

    const filasCalendario = [
      [
        'ID grupo',
        'Número de negocio',
        'Nombre del grupo',
        'Primer ingreso',
        'Pasajeros al ingreso',
        'Cantidad de noches',
        ...datos.fechas.map(
          formatearFechaExcelDiscoAlliance
        )
      ],
      ...datos.calendarioGrupos
    ];

    const hojaCalendario =
      agregarHojaExcelDiscoAlliance(
        libro,
        'Calendario grupos',
        filasCalendario,
        [
          22,
          22,
          45,
          18,
          24,
          23,
          ...datos.fechas.map(() => 14)
        ]
      );

    // Totales fuera del rango de autofiltro.
    XLSX.utils.sheet_add_aoa(
      hojaCalendario,
      [
        [
          '',
          '',
          'TOTAL ASISTENCIA DEL DÍA',
          '',
          datos.totalIngresos,
          '',
          ...datos.totalesPorDia
        ]
      ],
      { origin: -1 }
    );

    const destinoArchivo = String(destino)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase();

    XLSX.writeFile(
      libro,
      `ALLIANCE_DISCO_${destinoArchivo}_${ano}.xlsx`
    );
  } catch (error) {
    console.error(
      '[CONTADOR] Excel DISCOS ALLIANCE:',
      error
    );

    alert(
      'No se pudo generar el Excel.\n\n' +
      (error?.message || String(error))
    );
  } finally {
    if (boton) {
      boton.disabled = false;
      boton.textContent = 'Total proveedor';
    }
  }
}

async function abrirModalReserva(event) {
  const btn =
    event.currentTarget;

  const destino =
    btn.dataset.destino;

  const actividad =
    btn.dataset.actividad;

  const proveedor =
    btn.dataset.proveedor;

  configurarBotonTotalProveedorDisco(
    destino,
    actividad,
    proveedor
  );

  /*
   * Cada vez que abrimos una reserva nueva,
   * anulamos cualquier verificación anterior.
   *
   * De esta forma ENVIAR obligará a verificar
   * nuevamente esta reserva.
   */
  ultimaVerificacionPagos = null;

  const provInfo =
    proveedores[proveedor] || {
      contacto: '',
      correo: ''
    };

  const revisionCambios =
    await obtenerRevisionCambiosReserva(
      destino,
      actividad
    );

  revisionCambiosReservaActiva =
    revisionCambios;

  document.getElementById(
    'modalPara'
  ).value = provInfo.correo;

  document.getElementById(
    'modalAsunto'
  ).value =
    revisionCambios.requiereReenvio
      ? `Reenvío de confirmación: ${actividad} en ${destino}`
      : `Reserva: ${actividad} en ${destino}`;

  pintarAlertaRevisionCambiosReserva(
    revisionCambios
  );

  reconstruirCorreoReserva(
    destino,
    actividad,
    proveedor,
    {
      revisionCambios
    }
  );

  const btnPend =
    document.getElementById(
      'btnGuardarPendiente'
    );

  btnPend.dataset.destino =
    destino;

  btnPend.dataset.actividad =
    actividad;

  const btnEnv =
    document.getElementById(
      'btnEnviarReserva'
    );

  btnEnv.dataset.destino =
    destino;

  btnEnv.dataset.actividad =
    actividad;

  btnEnv.dataset.proveedor =
    proveedor;

  btnEnv.dataset.requiereReenvio =
    revisionCambios.requiereReenvio
      ? '1'
      : '0';

  const btnSync =
    document.getElementById(
      'btnSincronizarPaxReserva'
    );

  if (btnSync) {
    btnSync.dataset.destino =
      destino;

    btnSync.dataset.actividad =
      actividad;

    btnSync.dataset.proveedor =
      proveedor;
  }

  mostrarEstadoSyncPaxReserva(
    destino,
    actividad
  );

  document.getElementById(
    'modalReserva'
  ).style.display = 'block';
}

async function guardarPendiente() {
  const btn = document.getElementById(
    'btnGuardarPendiente'
  );

  const destino = btn.dataset.destino;
  const actividad = btn.dataset.actividad;

  const cuerpo = document
    .getElementById('modalCuerpo')
    .value;

  if (!destino || !actividad) {
    alert(
      'No se pudo identificar la reserva.'
    );
    return;
  }

  const fechasActividad =
    obtenerFechasConPaxActividad(
      destino,
      actividad
    );

  if (!fechasActividad.length) {
    alert(
      'Esta actividad no tiene fechas con grupos.'
    );
    return;
  }

  try {
    /*
     * IMPORTANTE:
     * Si el documento operacional todavía no existe,
     * lo creamos antes de usar updateDoc().
     */
    const ref =
      await asegurarDocumentoServicioContador(
        destino,
        actividad
      );

    const payload = {};

    fechasActividad.forEach(fecha => {
      payload[
        `reservas.${fecha}.estado`
      ] = 'PENDIENTE';

      payload[
        `reservas.${fecha}.cuerpo`
      ] = cuerpo;

      payload[
        `reservas.${fecha}.updatedAt`
      ] = serverTimestamp();
    });

    await updateDoc(
      ref,
      payload
    );

    const botonTabla =
      document.querySelector(
        `.btn-reserva[data-actividad="${CSS.escape(actividad)}"][data-destino="${CSS.escape(destino)}"]`
      );

    if (botonTabla) {
      botonTabla.textContent =
        'PENDIENTE';

      botonTabla
        .closest('tr')
        ?.classList
        .remove(
          'fila-revisar-cambios'
        );
    }

    document.getElementById(
      'modalReserva'
    ).style.display = 'none';

  } catch (error) {
    console.error(
      'Error guardando reserva pendiente:',
      error
    );

    alert(
      'No se pudo guardar la reserva como pendiente.'
    );
  }
}

async function enviarReserva() {
  const btn =
    document.getElementById(
      'btnEnviarReserva'
    );

  const destino =
    btn.dataset.destino;

  const actividad =
    btn.dataset.actividad;

  const proveedor =
    btn.dataset.proveedor;

  const requiereReenvio =
    btn.dataset.requiereReenvio === '1';

  const para =
    document
      .getElementById('modalPara')
      .value
      .trim();

  const asunto =
    document
      .getElementById('modalAsunto')
      .value
      .trim();

  const cuerpo =
    document
      .getElementById('modalCuerpo')
      .value;

  /*
   * =====================================================
   * 1. VALIDACIONES BÁSICAS
   * =====================================================
   */

  if (!destino || !actividad) {
    alert(
      'No se pudo identificar la reserva.'
    );
    return;
  }

  if (!para) {
    alert(
      'Debes indicar el correo del proveedor.'
    );
    return;
  }

  if (!asunto) {
    alert(
      'Debes indicar el asunto del correo.'
    );
    return;
  }

  /*
   * =====================================================
   * 2. OBLIGAR A VERIFICAR PAX ANTES DE ENVIAR
   * =====================================================
   */

  if (!ultimaVerificacionPagos) {
    alert(
      'Antes de enviar debes presionar "Verificar PAX con pagos".'
    );
    return;
  }

  if (
    ultimaVerificacionPagos.destino !== destino ||
    ultimaVerificacionPagos.actividad !== actividad
  ) {
    ultimaVerificacionPagos = null;

    alert(
      'La verificación de PAX no corresponde a esta reserva. Verifica PAX nuevamente antes de enviar.'
    );

    return;
  }

  /*
   * Si hubo errores consultando el sistema de pagos,
   * no permitimos enviar una fotografía incompleta.
   */
  if (
    Number(
      ultimaVerificacionPagos
        ?.resumen
        ?.gruposError || 0
    ) > 0
  ) {
    alert(
      'La verificación de PAX tiene errores de consulta. Debes verificar nuevamente antes de enviar.'
    );

    return;
  }

  /*
   * =====================================================
   * 3. ABRIR PESTAÑA DESDE EL CLIC DEL USUARIO
   * =====================================================
   *
   * Esto ocurre ANTES de cualquier await.
   *
   * De esta forma Chrome reconoce que la pestaña fue
   * solicitada directamente por el usuario y no bloquea
   * Gmail como popup.
   */

  const ventanaGmail =
    window.open(
      'about:blank',
      '_blank'
    );

  if (!ventanaGmail) {
    alert(
      'El navegador bloqueó la nueva pestaña. Debes permitir ventanas emergentes para este sitio.'
    );

    return;
  }

  ventanaGmail.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>Preparando Gmail...</title>
      </head>
      <body style="
        font-family:Arial,sans-serif;
        padding:30px;
      ">
        <h3>Preparando correo...</h3>
        <p>
          Estamos guardando la reserva antes de abrir Gmail.
        </p>
      </body>
    </html>
  `);

  btn.disabled = true;

  btn.textContent =
    requiereReenvio
      ? 'Preparando reenvío...'
      : 'Preparando envío...';

  try {
    /*
     * =====================================================
     * 4. USAR LA VERIFICACIÓN QUE EL USUARIO ACABA DE HACER
     * =====================================================
     */

    const verificacionActualizada = {
      ...ultimaVerificacionPagos,

      usuario:
        auth.currentUser?.email || '',

      guardadoEn:
        new Date().toISOString()
    };

    /*
     * =====================================================
     * 5. ASEGURAR QUE EXISTA EL DOCUMENTO OPERACIONAL
     * =====================================================
     */

    const ref =
      await asegurarDocumentoServicioContador(
        destino,
        actividad,
        proveedor
      );

    const snap =
      await getDoc(ref);

    const reservasActuales =
      snap.exists()
        ? snap.data()?.reservas || {}
        : {};

    let revisionActual = null;

    if (requiereReenvio) {
      revisionActual =
        revisionCambiosReservaActiva ||
        await obtenerRevisionCambiosReserva(
          destino,
          actividad
        );
    }

    /*
     * =====================================================
     * 6. USAR EXACTAMENTE EL SNAPSHOT VERIFICADO
     * =====================================================
     */
    
    const fechasSnapshot =
      Array.isArray(
        reservaActualSnapshot?.fechas
      )
        ? reservaActualSnapshot.fechas
        : [];
    
    if (!fechasSnapshot.length) {
      ventanaGmail.close();
    
      alert(
        'La reserva verificada no contiene fechas con grupos.'
      );
    
      return;
    }

    /*
     * =====================================================
     * GUARDAR FOTOGRAFÍA DE PAGOS UNA SOLA VEZ
     * =====================================================
     *
     * Antes esta misma fotografía se copiaba dentro de
     * todas las fechas de la reserva.
     *
     * Ahora queda una sola vez en VerificacionesPagos.
     */
    const verificacionSeparada =
      await guardarVerificacionPagosSeparada(
        ref,
        verificacionActualizada
      );
    
    const payload = {};
    
    for (
      const datosFecha of fechasSnapshot
    ) {
      const fecha =
        datosFecha.fecha;
    
      const totalEnviado =
        Number(
          datosFecha.totalPax || 0
        );
    
      if (
        !fecha ||
        totalEnviado <= 0
      ) {
        continue;
      }
    
      payload[
        `reservas.${fecha}.estado`
      ] = 'ENVIADA';
    
      payload[
        `reservas.${fecha}.cuerpo`
      ] = cuerpo;
    
      payload[
        `reservas.${fecha}.totalEnviado`
      ] = totalEnviado;
    
      payload[
        `reservas.${fecha}.updatedAt`
      ] = serverTimestamp();
    
      payload[
        `reservas.${fecha}.enviadaEn`
      ] = serverTimestamp();
    
      payload[
        `reservas.${fecha}.enviadaPor`
      ] =
        auth.currentUser?.email ||
        '';
    
      /*
       * =====================================================
       * REFERENCIA LIVIANA A LA VERIFICACIÓN
       * =====================================================
       *
       * La fotografía completa ya vive en:
       *
       * VerificacionesPagos/{ID}
       *
       * Dentro de cada fecha guardamos solamente su referencia.
       */
      payload[
        `reservas.${fecha}.verificacionPagosId`
      ] =
        verificacionSeparada.id;
      
      payload[
        `reservas.${fecha}.verificacionPagosGuardadaEn`
      ] =
        verificacionSeparada.guardadoEn;
      
      /*
       * Si esta fecha todavía utiliza el formato antiguo,
       * eliminamos la fotografía duplicada.
       *
       * Esto además hará que el documento Servicios se vaya
       * ACHICANDO automáticamente a medida que se vuelvan
       * a verificar/enviar las reservas.
       */
      payload[
        `reservas.${fecha}.verificacionPagos`
      ] =
        deleteField();
    
      payload[
        `reservas.${fecha}.revisionCambios`
      ] = {
        estado:
          requiereReenvio
            ? 'REENVIO_ENVIADO'
            : 'SIN_CAMBIOS',
    
        ultimaRevision:
          new Date().toISOString(),
    
        reenviadoEn:
          requiereReenvio
            ? new Date().toISOString()
            : null,
    
        cambios: []
      };
    
      payload[
        `reservas.${fecha}.estadoAntesRevision`
      ] = '';
    
      if (requiereReenvio) {
        const historialAnterior =
          Array.isArray(
            reservasActuales
              ?.[fecha]
              ?.revisionCambiosHistorial
          )
            ? reservasActuales[
                fecha
              ].revisionCambiosHistorial
            : [];
    
        const nuevoItemHistorial = {
          fecha:
            new Date().toISOString(),
    
          usuario:
            auth.currentUser?.email ||
            '',
    
          asunto,
    
          proveedor:
            proveedor || '',
    
          cambios:
            revisionActual?.cambios ||
            []
        };
    
        payload[
          `reservas.${fecha}.revisionCambiosHistorial`
        ] = [
          ...historialAnterior,
          nuevoItemHistorial
        ];
      }
    }
    
    if (!Object.keys(payload).length) {
      ventanaGmail.close();
    
      alert(
        'No hay fechas con PAX para guardar el envío.'
      );
    
      return;
    }

    /*
     * =====================================================
     * 7. GUARDAR RESERVA
     * =====================================================
     */

    await updateDoc(
      ref,
      payload
    );

    /*
     * =====================================================
     * 8. ABRIR GMAIL
     * =====================================================
     */

    const baseUrl =
      'https://mail.google.com/mail/u/0/?view=cm&fs=1';

    const params = [
      `to=${encodeURIComponent(para)}`,
      `su=${encodeURIComponent(asunto)}`,
      `body=${encodeURIComponent(cuerpo)}`
    ].join('&');

    ventanaGmail.location.href =
      `${baseUrl}&${params}`;

    /*
     * =====================================================
     * 9. ACTUALIZAR INTERFAZ
     * =====================================================
     */

    const botonTabla =
      document.querySelector(
        `.btn-reserva[data-actividad="${CSS.escape(actividad)}"][data-destino="${CSS.escape(destino)}"]`
      );

    if (botonTabla) {
      botonTabla.textContent =
        'ENVIADA';

      botonTabla
        .closest('tr')
        ?.classList
        .remove(
          'fila-revisar-cambios'
        );
    }

    revisionCambiosReservaActiva =
      null;

    ultimaVerificacionPagos =
      null;

    btn.dataset.requiereReenvio =
      '0';

    document.getElementById(
      'modalReserva'
    ).style.display = 'none';

  } catch (error) {
    console.error(
      'Error enviando o guardando reserva:',
      error
    );

    /*
     * Como Firestore falló, cerramos la pestaña
     * que habíamos reservado para Gmail.
     */
    try {
      ventanaGmail.close();
    } catch (_) {}

    alert(
      'No se pudo preparar y guardar la reserva. ' +
      'No se marcó como enviada y Gmail no fue abierto.'
    );

  } finally {
    btn.disabled = false;

    btn.textContent =
      'Enviar';
  }
}

// —————————————————————————————————————————————
// 7️⃣ Modal “Detalle de grupos” (click en celda)
//     → usa el mismo renderer DataTables que el de estadísticas
// —————————————————————————————————————————————
function sumarAsistenciaActividad(registros) {
  const estudiantes = registros.reduce((suma, registro) => suma + registro.estudiantes, 0);
  const adultos = registros.reduce((suma, registro) => suma + registro.adultos, 0);
  return { estudiantes, adultos, pax: estudiantes + adultos };
}

function resumirAsistenciaActividad(actividad, destino, fecha) {
  const lista = [];
  grupos.forEach(grupo => {
    const destinos = obtenerValoresDestinoGrupoContador(grupo);
    if (destinos.length && !grupoCoincideDestinoContador(grupo, destino)) return;

    const coincidencias = (grupo.itinerario?.[fecha] || []).filter(item =>
      actividadCoincideReserva(item, actividad)
    );
    if (!coincidencias.length) return;

    lista.push({
      grupo,
      ...sumarAsistenciaActividad(coincidencias.map(item => ({
        estudiantes: parseInt(item.estudiantes, 10) || 0,
        adultos: parseInt(item.adultos, 10) || 0
      })))
    });
  });
  return { fecha, lista, ...sumarAsistenciaActividad(lista) };
}

function textoDesgloseActividad({ estudiantes, adultos }) {
  return `Estudiantes: ${estudiantes} · Adultos: ${adultos}`;
}

function mostrarGruposCoincidentes(actividad, destino, fecha) {
  const verDesglose = Boolean(mostrarDesglose?.checked);
  const fechas = (fecha ? [fecha] : fechasOrdenadas)
    .map(dia => resumirAsistenciaActividad(actividad, destino, dia))
    .filter(resumen => fecha || resumen.lista.length);
  const total = sumarAsistenciaActividad(fechas);
  const gruposUnicos = new Set(fechas.flatMap(resumen => resumen.lista.map(item => item.grupo.id)));

  const modal = document.getElementById('modalDetalle');
  const periodo = fecha ? formatearFechaBonita(fecha) : 'Todas las fechas';
  const desglose = verDesglose ? ` · ${textoDesgloseActividad(total)}` : '';
  modal.querySelector('h3').textContent =
    `${actividad} · ${destino} · ${periodo} · Grupos: ${gruposUnicos.size} · Total PAX: ${total.pax}${desglose}`;

  const resumenFechas = document.getElementById('resumenFechasActividad');
  resumenFechas.replaceChildren();
  resumenFechas.hidden = Boolean(fecha) || !fechas.length;
  if (!resumenFechas.hidden) {
    for (const resumen of fechas) {
      const fila = document.createElement('li');
      const detalle = verDesglose ? ` · ${textoDesgloseActividad(resumen)}` : '';
      fila.textContent =
        `${formatearFechaBonita(resumen.fecha)} · Grupos: ${resumen.lista.length} · PAX: ${resumen.pax}${detalle}`;
      resumenFechas.append(fila);
    }
  }

  const columnas = [
    { data: 'negocio', title: 'N° Negocio' },
    { data: 'nombre', title: 'Nombre Grupo' },
    { data: 'pax', title: 'PAX', type: 'num' },
    { data: 'programa', title: 'Programa' }
  ];
  if (!fecha) {
    columnas.unshift({
      data: 'fecha',
      title: 'Fecha',
      render: (valor, tipo) => tipo === 'display' ? formatearFechaBonita(valor) : valor
    });
  }
  if (verDesglose) {
    columnas.push(
      { data: 'estudiantes', title: 'Estudiantes', type: 'num' },
      { data: 'adultos', title: 'Adultos / profesores', type: 'num' }
    );
  }

  const dataRows = fechas.flatMap(resumen => resumen.lista.map(item => ({
    fecha: resumen.fecha,
    negocio: escapeHtmlReserva(item.grupo.numeroNegocio || item.grupo.id),
    nombre: escapeHtmlReserva(item.grupo.nombreGrupo),
    pax: item.pax,
    programa: escapeHtmlReserva(item.grupo.programa),
    estudiantes: item.estudiantes,
    adultos: item.adultos
  })));

  modal.style.display = 'block';
  renderTablaModal(dataRows, columnas);
  actualizarDetalleActividad = () => mostrarGruposCoincidentes(actividad, destino, fecha);
  resumenFechas.hidden = Boolean(fecha) || !fechas.length;
}

// ————————————————————————————————————————
// 8️⃣ Utilidades varias
// ————————————————————————————————————————
function formatearFechaBonita(iso) {
  const [yyyy, mm, dd] = iso.split('-');
  return `${dd}/${mm}`;
}
function escapeRegExp(text) {
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

// ========== ESTADÍSTICAS (respetando filtros/visibles) ==========
function getContextoVisible(table) {
  // Filas visibles (por búsqueda/filtros)
  const rows = table.rows({ search: 'applied' }).nodes().toArray();
  const pares = rows.map(row => {
    const c0 = row.querySelector('.nombre-actividad-contador')?.textContent.trim() || '';
    const c1 = row.cells[1]?.textContent?.trim() || '';
    return { actividad: c0, destino: c1, key: `${c0}|||${c1}` };
  });
  const map = new Map();
  pares.forEach(p => { if (!map.has(p.key)) map.set(p.key, p); });

  // Fechas visibles = columnas visibles con data-fecha
  const fechasVisibles = [];
  table.columns().every(function () {
    const th = this.header();
    const iso = th?.dataset?.fecha;
    if (iso && this.visible()) fechasVisibles.push(iso);
  });

  return {
    paresVisibles: Array.from(map.values()),     // [{actividad, destino}]
    fechasVisibles,                              // ['YYYY-MM-DD', ...]
    actividadesSet: new Set(Array.from(map.values()).map(p => p.actividad))
  };
}

function sumarPaxDeActividadEnFechas(
  grupo,
  actividad,
  fechas
) {
  let total = 0;

  for (const fecha of fechas) {
    const actividades =
      grupo.itinerario?.[fecha] || [];

    total += actividades
      .filter(item =>
        actividadCoincideReserva(
          item,
          actividad
        )
      )
      .reduce(
        (suma, item) =>
          suma +
          (parseInt(item.adultos) || 0) +
          (parseInt(item.estudiantes) || 0),
        0
      );
  }

  return total;
}

// =====================================================
// ESTADÍSTICAS — SITUACIÓN DE ACTIVIDAD POR GRUPO
// =====================================================

function obtenerPaxGrupoContador(
  grupo,
  fechas = []
) {
  /*
   * Preferimos el PAX general vigente del grupo.
   */
  const candidatos = [
    grupo?.pax,
    grupo?.cantidadGrupo,
    grupo?.cantidadgrupo,
    (
      (parseInt(grupo?.adultos) || 0) +
      (parseInt(grupo?.estudiantes) || 0)
    )
  ];

  for (const valor of candidatos) {
    const numero = Number(valor);

    if (
      Number.isFinite(numero) &&
      numero > 0
    ) {
      return numero;
    }
  }

  /*
   * Respaldo:
   * buscamos el mayor PAX registrado en alguna
   * actividad del itinerario.
   *
   * Usamos MAX y no SUMA porque normalmente cada
   * actividad lleva el PAX completo del grupo.
   */
  let paxMaximo = 0;

  const fechasRevisar =
    Array.isArray(fechas) && fechas.length
      ? fechas
      : Object.keys(
          grupo?.itinerario || {}
        );

  fechasRevisar.forEach(fecha => {
    const actividades =
      grupo?.itinerario?.[fecha] || [];

    actividades.forEach(item => {
      const pax =
        (parseInt(item?.adultos) || 0) +
        (parseInt(item?.estudiantes) || 0);

      paxMaximo =
        Math.max(
          paxMaximo,
          pax
        );
    });
  });

  return paxMaximo;
}


function grupoPresenteEnFechaEstadisticas(
  grupo,
  fecha,
  destino
) {
  if (!grupo) {
    return false;
  }

  /*
   * Primero debe pertenecer al destino.
   */
  if (
    !grupoCoincideDestinoContador(
      grupo,
      destino
    )
  ) {
    return false;
  }

  const actividades =
    grupo.itinerario?.[fecha] || [];

  /*
   * Consideramos que el grupo está operativo ese día
   * si tiene al menos una actividad registrada.
   */
  return actividades.some(item => {
    const pax =
      (parseInt(item?.adultos) || 0) +
      (parseInt(item?.estudiantes) || 0);

    return (
      pax > 0 ||
      !!String(
        item?.actividad || ''
      ).trim()
    );
  });
}


function grupoPresenteEnFechasEstadisticas(
  grupo,
  fechas,
  destino
) {
  return (fechas || []).some(fecha =>
    grupoPresenteEnFechaEstadisticas(
      grupo,
      fecha,
      destino
    )
  );
}


function grupoTieneActividadEnFechaEstadisticas(
  grupo,
  actividad,
  fecha
) {
  return (
    grupo?.itinerario?.[fecha] || []
  ).some(item =>
    actividadCoincideReserva(
      item,
      actividad
    )
  );
}


function grupoTieneActividadEnFechasEstadisticas(
  grupo,
  actividad,
  fechas
) {
  return (fechas || []).some(fecha =>
    grupoTieneActividadEnFechaEstadisticas(
      grupo,
      actividad,
      fecha
    )
  );
}


function obtenerFechasActividadGrupoEstadisticas(
  grupo,
  actividad
) {
  return Object.entries(
    grupo?.itinerario || {}
  )
    .filter(([, actividades]) =>
      (actividades || []).some(item =>
        actividadCoincideReserva(
          item,
          actividad
        )
      )
    )
    .map(([fecha]) => fecha)
    .sort();
}


function analizarSituacionActividadGrupo(
  grupo,
  actividad,
  destino,
  fechasVisibles
) {
  const presente =
    grupoPresenteEnFechasEstadisticas(
      grupo,
      fechasVisibles,
      destino
    );

  if (!presente) {
    return null;
  }

  const fechasActividad =
    obtenerFechasActividadGrupoEstadisticas(
      grupo,
      actividad
    );

  const tieneActividadEnViaje =
    fechasActividad.length > 0;

  const tieneActividadPeriodo =
    grupoTieneActividadEnFechasEstadisticas(
      grupo,
      actividad,
      fechasVisibles
    );

  let estado;
  let corresponde;

  if (tieneActividadPeriodo) {
    estado =
      '✅ LA HACE';

    corresponde =
      'SÍ';
  } else if (tieneActividadEnViaje) {
    estado =
      '🗓️ OTRA FECHA';

    corresponde =
      'SÍ';
  } else {
    estado =
      '➖ NO FIGURA';

    /*
     * IMPORTANTE:
     * Esto NO significa todavía que contractualmente
     * no corresponda.
     *
     * Solo significa que no detectamos esta actividad
     * en el itinerario actual del grupo.
     */
    corresponde =
      'NO DETECTADO';
  }

  return {
    grupo,
    tieneActividadPeriodo,
    tieneActividadEnViaje,
    fechasActividad,
    estado,
    corresponde,

    pax:
      obtenerPaxGrupoContador(
        grupo,
        fechasVisibles
      )
  };
}

function abrirModalEstadisticas(table) {
  const ctx = getContextoVisible(table);
  window.__ctxStats = ctx;
  if (!ctx.paresVisibles.length || !ctx.fechasVisibles.length) {
    alert('No hay actividades o fechas visibles para calcular.');
    return;
  }

  // Defaults del UI
  const elModo    = document.getElementById('modoCombinacion');
  const elAlc     = document.getElementById('alcanceCombinacion');
  const elKMax    = document.getElementById('nivelMax');
  const elSoloMax = document.getElementById('soloTamMax');
  if (elModo) elModo.value = 'exacto';
  if (elAlc)  elAlc.value  = 'viaje';
  if (elKMax) elKMax.value = String(ctx.actividadesSet.size); // auto N
  if (elSoloMax) elSoloMax.checked = false;

  pintarStatsActividad(ctx);
  pintarStatsFecha(ctx);
  recalcularCombinaciones(ctx);

  document.getElementById('btnRecalcularStats').onclick = () => recalcularCombinaciones(ctx);
  document.getElementById('btnCerrarStats').onclick = () =>
    (document.getElementById('modalEstadisticas').style.display = 'none');
  document.getElementById('btnExportarStatsExcel').onclick = exportarEstadisticasExcel;

  document.getElementById('modalEstadisticas').style.display = 'block';
}

function pintarStatsActividad(ctx) {
  const tbody =
    document.getElementById(
      'statsActividadBody'
    );

  tbody.innerHTML = '';

  let totalPax = 0;

  const gruposUnicos =
    new Set();

  ctx.paresVisibles.forEach(
    ({
      actividad,
      destino
    }) => {
      /*
       * =================================================
       * 1. TODOS LOS GRUPOS PRESENTES
       * =================================================
       *
       * Este es el cambio importante:
       *
       * antes partíamos solamente de los grupos que
       * tenían la actividad.
       *
       * ahora primero obtenemos TODOS los grupos que
       * están operando en ese destino dentro de las
       * fechas visibles.
       */
      const situaciones =
        grupos
          .map(grupo =>
            analizarSituacionActividadGrupo(
              grupo,
              actividad,
              destino,
              ctx.fechasVisibles
            )
          )
          .filter(Boolean);

      /*
       * Grupos que efectivamente hacen esta actividad
       * dentro del período visible.
       */
      const gruposHacen =
        situaciones.filter(
          item =>
            item.tieneActividadPeriodo
        );

      /*
       * Grupos presentes que NO hacen la actividad
       * dentro del período visible.
       */
      const gruposNoHacen =
        situaciones.filter(
          item =>
            !item.tieneActividadPeriodo
        );

      /*
       * Dentro de los que no la hacen ahora,
       * algunos sí la tienen en otra fecha.
       */
      const gruposOtraFecha =
        gruposNoHacen.filter(
          item =>
            item.tieneActividadEnViaje
        );

      /*
       * Y estos no tienen la actividad en ninguna
       * parte de su itinerario.
       */
      const gruposNoFigura =
        gruposNoHacen.filter(
          item =>
            !item.tieneActividadEnViaje
        );

      let paxActividad = 0;

      gruposHacen.forEach(item => {
        const grupo =
          item.grupo;

        const pax =
          sumarPaxDeActividadEnFechas(
            grupo,
            actividad,
            ctx.fechasVisibles
          );

        paxActividad += pax;

        gruposUnicos.add(
          grupo.id
        );
      });

      totalPax +=
        paxActividad;

      /*
       * El botón ahora abre la situación COMPLETA,
       * no solamente los grupos que hacen la actividad.
       */
      const btn = `
        <button
          class="ver-situacion-actividad"
          data-actividad="${encodeURIComponent(
            actividad
          )}"
          data-destino="${encodeURIComponent(
            destino
          )}"
        >
          Ver situación
          (${situaciones.length})
        </button>

        <div style="
          margin-top:4px;
          font-size:.82em;
          line-height:1.35;
        ">
          <span style="color:#09832e;">
            Hacen: ${gruposHacen.length}
          </span>

          ·

          <span style="color:#b26b00;">
            Otra fecha: ${gruposOtraFecha.length}
          </span>

          ·

          <span style="color:#666;">
            No figura: ${gruposNoFigura.length}
          </span>
        </div>
      `;

      tbody.insertAdjacentHTML(
        'beforeend',
        `
          <tr>
            <td>
              ${escapeHtmlReserva(
                actividad
              )}
            </td>

            <td>
              ${escapeHtmlReserva(
                destino
              )}
            </td>

            <td>
              ${paxActividad}
            </td>

            <td>
              ${gruposHacen.length}
            </td>

            <td>
              ${btn}
            </td>
          </tr>
        `
      );
    }
  );

  document.getElementById(
    'statsActividadTotalPax'
  ).textContent =
    totalPax;

  document.getElementById(
    'statsActividadTotalGrupos'
  ).textContent =
    gruposUnicos.size;

  /*
   * Un solo listener para todos los botones.
   */
  tbody.onclick = event => {
    const boton =
      event.target.closest(
        '.ver-situacion-actividad'
      );

    if (!boton) {
      return;
    }

    const actividad =
      decodeURIComponent(
        boton.dataset.actividad || ''
      );

    const destino =
      decodeURIComponent(
        boton.dataset.destino || ''
      );

    mostrarSituacionActividadGrupos(
      actividad,
      destino,
      ctx
    );
  };
}

function mostrarSituacionActividadGrupos(
  actividad,
  destino,
  ctx
) {
  const fechasVisibles =
    ctx?.fechasVisibles || [];

  const situaciones =
    grupos
      .map(grupo =>
        analizarSituacionActividadGrupo(
          grupo,
          actividad,
          destino,
          fechasVisibles
        )
      )
      .filter(Boolean)
      .sort((a, b) => {
        /*
         * Orden operacional:
         *
         * 1. LA HACE
         * 2. OTRA FECHA
         * 3. NO FIGURA
         */

        const prioridad = item => {
          if (
            item.tieneActividadPeriodo
          ) {
            return 1;
          }

          if (
            item.tieneActividadEnViaje
          ) {
            return 2;
          }

          return 3;
        };

        const pa =
          prioridad(a);

        const pb =
          prioridad(b);

        if (pa !== pb) {
          return pa - pb;
        }

        return String(
          a.grupo?.numeroNegocio ||
          a.grupo?.id ||
          ''
        ).localeCompare(
          String(
            b.grupo?.numeroNegocio ||
            b.grupo?.id ||
            ''
          ),
          'es',
          {
            numeric: true
          }
        );
      });

  const hacen =
    situaciones.filter(
      item =>
        item.tieneActividadPeriodo
    );

  const otraFecha =
    situaciones.filter(
      item =>
        !item.tieneActividadPeriodo &&
        item.tieneActividadEnViaje
    );

  const noFigura =
    situaciones.filter(
      item =>
        !item.tieneActividadEnViaje
    );

  const totalPax =
    situaciones.reduce(
      (total, item) =>
        total +
        Number(item.pax || 0),
      0
    );

  const titulo =
    document.querySelector(
      '#modalDetalle h3'
    );

  if (titulo) {
    titulo.innerHTML = `
      ${escapeHtmlReserva(
        actividad
      )}
      —
      ${escapeHtmlReserva(
        destino
      )}

      <div style="
        margin-top:6px;
        font-size:.78em;
        font-weight:400;
        line-height:1.5;
      ">
        Grupos presentes:
        <strong>
          ${situaciones.length}
        </strong>

        ·

        Hacen:
        <strong style="color:#09832e;">
          ${hacen.length}
        </strong>

        ·

        Otra fecha:
        <strong style="color:#b26b00;">
          ${otraFecha.length}
        </strong>

        ·

        No figura:
        <strong style="color:#666;">
          ${noFigura.length}
        </strong>

        ·

        PAX grupos presentes:
        <strong>
          ${totalPax}
        </strong>

        <div style="
          margin-top:5px;
          color:#666;
          font-size:.92em;
        ">
          “Le corresponde” se infiere desde el
          itinerario actual: si la actividad aparece
          en algún día del viaje, se considera
          correspondiente.
        </div>
      </div>
    `;
  }

  const dataRows =
    situaciones.map(item => {
      const grupo =
        item.grupo;

      const fechasTexto =
        item.fechasActividad.length
          ? item.fechasActividad
              .map(fecha =>
                formatearFechaBonita(
                  fecha
                )
              )
              .join(', ')
          : '—';

      return [
        grupo.numeroNegocio ||
          grupo.id,

        grupo.nombreGrupo ||
          '',

        item.pax,

        grupo.programa ||
          '',

        item.tieneActividadPeriodo
          ? 'SÍ'
          : 'NO',

        item.corresponde,

        item.estado,

        fechasTexto
      ];
    });

  const columnas = [
    {
      data: 0,
      title: 'N° Negocio'
    },
    {
      data: 1,
      title: 'Nombre Grupo'
    },
    {
      data: 2,
      title: 'PAX'
    },
    {
      data: 3,
      title: 'Programa'
    },
    {
      data: 4,
      title: '¿La hace ahora?'
    },
    {
      data: 5,
      title: '¿Le corresponde?'
    },
    {
      data: 6,
      title: 'Situación'
    },
    {
      data: 7,
      title: 'Fecha actividad'
    }
  ];

  renderTablaModal(
    dataRows,
    columnas
  );

  const modalDetalle =
    document.getElementById(
      'modalDetalle'
    );

  modalDetalle.style.zIndex =
    '11000';

  modalDetalle.style.display =
    'block';
}

// =====================================================
// ESTADÍSTICAS — UNIVERSO DE GRUPOS / HACEN - NO HACEN
// =====================================================

function fechaISOValidaEstadisticas(valor) {
  return /^\d{4}-\d{2}-\d{2}$/.test(
    String(valor || '').trim()
  );
}


function grupoEstaDeViajeEnFechaEstadisticas(
  grupo,
  fecha
) {
  if (
    !grupo ||
    !fechaISOValidaEstadisticas(fecha)
  ) {
    return false;
  }

  const inicio =
    String(
      grupo.fechaInicio || ''
    ).trim();

  const fin =
    String(
      grupo.fechaFin || ''
    ).trim();

  /*
   * Camino principal:
   * fechaInicio / fechaFin del grupo.
   *
   * Esto es importante porque permite detectar
   * un grupo que está viajando ese día aunque
   * justamente tenga el itinerario vacío.
   */
  if (
    fechaISOValidaEstadisticas(inicio) &&
    fechaISOValidaEstadisticas(fin)
  ) {
    return (
      fecha >= inicio &&
      fecha <= fin
    );
  }

  /*
   * Si tenemos solamente una de las fechas,
   * usamos el dato disponible.
   */
  if (
    fechaISOValidaEstadisticas(inicio) &&
    !fechaISOValidaEstadisticas(fin)
  ) {
    return fecha >= inicio;
  }

  if (
    !fechaISOValidaEstadisticas(inicio) &&
    fechaISOValidaEstadisticas(fin)
  ) {
    return fecha <= fin;
  }

  /*
   * Respaldo para grupos antiguos:
   * si no hay fechaInicio / fechaFin,
   * consideramos presente al grupo si existe
   * ese día dentro del itinerario.
   */
  return Object.prototype.hasOwnProperty.call(
    grupo.itinerario || {},
    fecha
  );
}


function obtenerDestinosContextoEstadisticas(ctx) {
  return Array.from(
    new Set(
      (ctx?.paresVisibles || [])
        .map(item =>
          normalizarDestinoContador(
            item.destino
          )
        )
        .filter(Boolean)
    )
  );
}


function grupoCoincideDestinosContextoEstadisticas(
  grupo,
  destinos
) {
  if (
    !Array.isArray(destinos) ||
    !destinos.length
  ) {
    return true;
  }

  return destinos.some(destino =>
    grupoCoincideDestinoContador(
      grupo,
      destino
    )
  );
}


function obtenerGruposDestinoEnFechaEstadisticas(
  ctx,
  fecha
) {
  const destinos =
    obtenerDestinosContextoEstadisticas(
      ctx
    );

  return grupos.filter(grupo => {
    if (
      !grupoCoincideDestinosContextoEstadisticas(
        grupo,
        destinos
      )
    ) {
      return false;
    }

    return grupoEstaDeViajeEnFechaEstadisticas(
      grupo,
      fecha
    );
  });
}


function grupoTieneAlgunaActividadVisibleEnFecha(
  grupo,
  fecha,
  actividadesVisibles
) {
  const actividades =
    grupo.itinerario?.[fecha] || [];

  return actividades.some(item => {
    return Array.from(
      actividadesVisibles || []
    ).some(actividad =>
      actividadCoincideReserva(
        item,
        actividad
      )
    );
  });
}


function obtenerActividadesVisiblesGrupoEnFecha(
  grupo,
  fecha,
  actividadesVisibles
) {
  const resultado =
    new Set();

  const actividades =
    grupo.itinerario?.[fecha] || [];

  actividades.forEach(item => {
    Array.from(
      actividadesVisibles || []
    ).forEach(actividad => {
      if (
        actividadCoincideReserva(
          item,
          actividad
        )
      ) {
        resultado.add(
          actividad
        );
      }
    });
  });

  return Array.from(resultado);
}

function pintarStatsFecha(ctx) {
  const tbody =
    document.getElementById(
      'statsFechaBody'
    );

  tbody.innerHTML = '';

  const actividadesVisibles =
    ctx.actividadesSet;

  ctx.fechasVisibles.forEach(fecha => {
    /*
     * =================================================
     * UNIVERSO:
     * todos los grupos del destino que están viajando
     * ese día.
     * =================================================
     */
    const universo =
      obtenerGruposDestinoEnFechaEstadisticas(
        ctx,
        fecha
      );

    /*
     * =================================================
     * NUEVA REGLA
     * =================================================
     *
     * Si ese día no hay ningún grupo del destino,
     * no mostramos la fecha.
     */
    if (!universo.length) {
      return;
    }

    const hacen = [];
    const noHacen = [];

    let paxActividades = 0;

    universo.forEach(grupo => {
      const actividadesGrupo =
        grupo.itinerario?.[fecha] || [];

      const paxVisible =
        actividadesGrupo
          .filter(item =>
            Array.from(
              actividadesVisibles
            ).some(actividad =>
              actividadCoincideReserva(
                item,
                actividad
              )
            )
          )
          .reduce(
            (total, item) =>
              total +
              (parseInt(item.adultos) || 0) +
              (parseInt(item.estudiantes) || 0),
            0
          );

      const tiene =
        grupoTieneAlgunaActividadVisibleEnFecha(
          grupo,
          fecha,
          actividadesVisibles
        );

      if (tiene) {
        hacen.push(grupo);

        paxActividades +=
          paxVisible;
      } else {
        noHacen.push(grupo);
      }
    });

    const boton = `
      <button
        class="ver-situacion-fecha"
        data-fecha="${fecha}"
      >
        Ver situación
      </button>

      <div style="
        margin-top:4px;
        font-size:.82em;
        line-height:1.35;
      ">
        <span style="color:#09832e;">
          Hacen: ${hacen.length}
        </span>

        ·

        <span style="color:#b42318;">
          No hacen: ${noHacen.length}
        </span>

        ·

        <span style="color:#555;">
          Total destino: ${universo.length}
        </span>
      </div>
    `;

    tbody.insertAdjacentHTML(
      'beforeend',
      `
        <tr>
          <td>
            ${formatearFechaBonita(
              fecha
            )}
          </td>

          <td>
            ${paxActividades}
          </td>

          <td>
            ${hacen.length}

            <div style="
              font-size:.82em;
              margin-top:3px;
            ">
              No hacen:
              <strong>
                ${noHacen.length}
              </strong>
            </div>
          </td>

          <td>
            ${boton}
          </td>
        </tr>
      `
    );
  });

  tbody.onclick = event => {
    const boton =
      event.target.closest(
        '.ver-situacion-fecha'
      );

    if (!boton) {
      return;
    }

    mostrarSituacionFechaGrupos(
      boton.dataset.fecha,
      ctx
    );
  };
}

function mostrarSituacionFechaGrupos(
  fecha,
  ctx
) {
  const actividadesVisibles =
    ctx.actividadesSet;

  const universo =
    obtenerGruposDestinoEnFechaEstadisticas(
      ctx,
      fecha
    );

  const situaciones =
    universo
      .map(grupo => {
        const actividadesTiene =
          obtenerActividadesVisiblesGrupoEnFecha(
            grupo,
            fecha,
            actividadesVisibles
          );

        const hace =
          actividadesTiene.length > 0;

        const pax =
          obtenerPaxGrupoContador(
            grupo,
            [fecha]
          );

        return {
          grupo,
          hace,
          actividadesTiene,
          pax
        };
      })
      .sort((a, b) => {
        /*
         * Primero mostramos los que HACEN.
         * Después los que NO hacen.
         */
        if (
          a.hace !== b.hace
        ) {
          return a.hace
            ? -1
            : 1;
        }
      
        return String(
          a.grupo.numeroNegocio ||
          a.grupo.id
        ).localeCompare(
          String(
            b.grupo.numeroNegocio ||
            b.grupo.id
          ),
          'es',
          {
            numeric: true
          }
        );
      });

  const hacen =
    situaciones.filter(
      item => item.hace
    );

  const noHacen =
    situaciones.filter(
      item => !item.hace
    );

  const titulo =
    document.querySelector(
      '#modalDetalle h3'
    );

  if (titulo) {
    titulo.innerHTML = `
      Situación del
      ${formatearFechaBonita(fecha)}

      <div style="
        margin-top:6px;
        font-size:.8em;
        font-weight:400;
      ">
        Grupos en destino:
        <strong>${universo.length}</strong>

        ·

        <span style="color:#09832e;">
          Hacen alguna actividad visible:
          <strong>${hacen.length}</strong>
        </span>

        ·

        <span style="color:#b42318;">
          No hacen ninguna:
          <strong>${noHacen.length}</strong>
        </span>
      </div>
    `;
  }

  const dataRows =
    situaciones.map(item => [
      item.grupo.numeroNegocio ||
        item.grupo.id,

      item.grupo.nombreGrupo ||
        '',

      item.pax,

      item.grupo.programa ||
        '',

      item.hace
        ? '✅ HACE'
        : '⚠️ NO HACE',

      item.actividadesTiene.length
        ? item.actividadesTiene.join(
            ' + '
          )
        : 'NINGUNA ACTIVIDAD VISIBLE'
    ]);

  const columnas = [
    {
      data: 0,
      title: 'N° Negocio'
    },
    {
      data: 1,
      title: 'Nombre Grupo'
    },
    {
      data: 2,
      title: 'PAX'
    },
    {
      data: 3,
      title: 'Programa'
    },
    {
      data: 4,
      title: 'Situación'
    },
    {
      data: 5,
      title: 'Actividades que tiene'
    }
  ];

  renderTablaModal(
    dataRows,
    columnas
  );

  const modal =
    document.getElementById(
      'modalDetalle'
    );

  modal.style.zIndex =
    '11000';

  modal.style.display =
    'block';
}

// =====================================================
// ESTADÍSTICAS — ANÁLISIS DE COMBINACIONES
// =====================================================

function obtenerSetActividadesVisiblesGrupoViaje(
  grupo,
  ctx
) {
  const resultado =
    new Set();

  for (
    const fecha of
    ctx.fechasVisibles || []
  ) {
    const actividades =
      grupo.itinerario?.[fecha] || [];

    actividades.forEach(item => {
      Array.from(
        ctx.actividadesSet || []
      ).forEach(actividad => {
        if (
          actividadCoincideReserva(
            item,
            actividad
          )
        ) {
          resultado.add(
            actividad
          );
        }
      });
    });
  }

  return resultado;
}


function conjuntosExactamenteIguales(
  a,
  b
) {
  if (a.size !== b.size) {
    return false;
  }

  return Array.from(a).every(
    item => b.has(item)
  );
}


function conjuntoIncluyeOtro(
  grande,
  requerido
) {
  return Array.from(
    requerido
  ).every(item =>
    grande.has(item)
  );
}


function analizarGrupoContraCombinacion(
  grupo,
  comboActs,
  ctx,
  alcance,
  modo
) {
  const comboSet =
    new Set(comboActs);

  /*
   * =================================================
   * VIAJE COMPLETO
   * =================================================
   */
  if (alcance === 'viaje') {
    const tieneSet =
      obtenerSetActividadesVisiblesGrupoViaje(
        grupo,
        ctx
      );

    const cumple =
      modo === 'exacto'
        ? conjuntosExactamenteIguales(
            tieneSet,
            comboSet
          )
        : conjuntoIncluyeOtro(
            tieneSet,
            comboSet
          );

    const faltan =
      comboActs.filter(
        actividad =>
          !tieneSet.has(actividad)
      );

    const extras =
      Array.from(tieneSet)
        .filter(
          actividad =>
            !comboSet.has(actividad)
        );

    let motivo =
      'Cumple combinación';

    if (!cumple) {
      if (faltan.length) {
        motivo =
          `Falta: ${faltan.join(
            ' + '
          )}`;
      } else if (
        modo === 'exacto' &&
        extras.length
      ) {
        motivo =
          `Tiene además: ${extras.join(
            ' + '
          )}`;
      } else {
        motivo =
          'No cumple combinación';
      }
    }

    return {
      cumple,
      tiene:
        Array.from(tieneSet),

      faltan,
      extras,
      motivo
    };
  }

  /*
   * =================================================
   * MISMO DÍA
   * =================================================
   */

  let mejorResultado = null;

  for (
    const fecha of
    ctx.fechasVisibles || []
  ) {
    if (
      !grupoEstaDeViajeEnFechaEstadisticas(
        grupo,
        fecha
      )
    ) {
      continue;
    }

    const tiene =
      obtenerActividadesVisiblesGrupoEnFecha(
        grupo,
        fecha,
        ctx.actividadesSet
      );

    const tieneSet =
      new Set(tiene);

    const cumple =
      modo === 'exacto'
        ? conjuntosExactamenteIguales(
            tieneSet,
            comboSet
          )
        : conjuntoIncluyeOtro(
            tieneSet,
            comboSet
          );

    const faltan =
      comboActs.filter(
        actividad =>
          !tieneSet.has(actividad)
      );

    const extras =
      tiene.filter(
        actividad =>
          !comboSet.has(actividad)
      );

    if (cumple) {
      return {
        cumple: true,
        tiene,
        faltan: [],
        extras,
        fecha,
        motivo:
          `Cumple el ${formatearFechaBonita(
            fecha
          )}`
      };
    }

    /*
     * Para un grupo que no cumple guardamos
     * el día que estuvo más cerca de completar
     * la combinación.
     */
    const cantidadCoincidencias =
      comboActs.filter(
        actividad =>
          tieneSet.has(actividad)
      ).length;

    if (
      !mejorResultado ||
      cantidadCoincidencias >
        mejorResultado.cantidadCoincidencias
    ) {
      mejorResultado = {
        cumple: false,
        tiene,
        faltan,
        extras,
        fecha,
        cantidadCoincidencias
      };
    }
  }

  if (!mejorResultado) {
    return {
      cumple: false,
      tiene: [],
      faltan: [...comboActs],
      extras: [],
      fecha: '',
      motivo:
        'Sin actividades visibles'
    };
  }

  let motivo;

  if (
    mejorResultado.faltan.length
  ) {
    motivo =
      `Falta: ${mejorResultado.faltan.join(
        ' + '
      )}`;
  } else if (
    modo === 'exacto' &&
    mejorResultado.extras.length
  ) {
    motivo =
      `Tiene además: ${mejorResultado.extras.join(
        ' + '
      )}`;
  } else {
    motivo =
      'No coincide en un mismo día';
  }

  return {
    ...mejorResultado,
    motivo
  };
}


function obtenerUniversoCombinaciones(
  ctx
) {
  const destinos =
    obtenerDestinosContextoEstadisticas(
      ctx
    );

  return grupos.filter(grupo => {
    if (
      !grupoCoincideDestinosContextoEstadisticas(
        grupo,
        destinos
      )
    ) {
      return false;
    }

    return (
      ctx.fechasVisibles || []
    ).some(fecha =>
      grupoEstaDeViajeEnFechaEstadisticas(
        grupo,
        fecha
      )
    );
  });
}

// ———  Combinaciones observadas (EXACTO por defecto)
function recalcularCombinaciones(ctx) {
  const modoEl =
    document.getElementById(
      'modoCombinacion'
    );

  const alcanceEl =
    document.getElementById(
      'alcanceCombinacion'
    );

  const kMaxEl =
    document.getElementById(
      'nivelMax'
    );

  const soloMaxEl =
    document.getElementById(
      'soloTamMax'
    );

  const modo =
    modoEl?.value || 'exacto';

  const alcance =
    alcanceEl?.value || 'viaje';

  const kMax =
    parseInt(
      kMaxEl?.value || '999',
      10
    );

  const soloMax =
    !!soloMaxEl?.checked;

  const actividadesVisibles =
    new Set(
      ctx.actividadesSet
    );

  const nVisibles =
    actividadesVisibles.size;

  const cuerpo =
    document.getElementById(
      'statsCombosBody'
    );

  cuerpo.innerHTML = '';

  const combosMap =
    new Map();

  const keyFromSet = set =>
    Array.from(set)
      .sort((a, b) =>
        a.localeCompare(b)
      )
      .join(' + ');

  const addCombo = (
    key,
    id
  ) => {
    if (
      !combosMap.has(key)
    ) {
      combosMap.set(
        key,
        new Set()
      );
    }

    combosMap
      .get(key)
      .add(id);
  };

  const genSubsetsK = (
    arr,
    k,
    callback
  ) => {
    const n =
      arr.length;

    const idx = [];

    const back = (
      start,
      depth
    ) => {
      if (depth === k) {
        callback(
          idx
            .map(i => arr[i])
            .sort()
            .join(' + ')
        );

        return;
      }

      for (
        let i = start;
        i < n;
        i++
      ) {
        idx.push(i);

        back(
          i + 1,
          depth + 1
        );

        idx.pop();
      }
    };

    back(0, 0);
  };

  /*
   * =================================================
   * 1. CONSTRUIMOS LAS COMBINACIONES EXISTENTES
   * =================================================
   */
  for (const grupo of grupos) {
    if (alcance === 'viaje') {
      const setViaje =
        obtenerSetActividadesVisiblesGrupoViaje(
          grupo,
          ctx
        );

      if (!setViaje.size) {
        continue;
      }

      if (modo === 'exacto') {
        if (
          setViaje.size <= kMax
        ) {
          addCombo(
            keyFromSet(
              setViaje
            ),
            grupo.id
          );
        }
      } else {
        const arr =
          Array.from(setViaje);

        const maxK =
          Math.min(
            kMax,
            arr.length
          );

        const minK =
          soloMax
            ? nVisibles
            : 1;

        if (minK <= maxK) {
          for (
            let k = minK;
            k <= maxK;
            k++
          ) {
            genSubsetsK(
              arr,
              k,
              key =>
                addCombo(
                  key,
                  grupo.id
                )
            );
          }
        }
      }

    } else {
      /*
       * MISMO DÍA
       */
      for (
        const fecha of
        ctx.fechasVisibles
      ) {
        const setDia =
          new Set(
            obtenerActividadesVisiblesGrupoEnFecha(
              grupo,
              fecha,
              actividadesVisibles
            )
          );

        if (!setDia.size) {
          continue;
        }

        if (modo === 'exacto') {
          if (
            setDia.size <= kMax
          ) {
            addCombo(
              keyFromSet(
                setDia
              ),
              grupo.id
            );
          }

        } else {
          const arr =
            Array.from(setDia);

          const maxK =
            Math.min(
              kMax,
              arr.length
            );

          const minK =
            soloMax
              ? nVisibles
              : 1;

          if (
            minK <= maxK
          ) {
            for (
              let k = minK;
              k <= maxK;
              k++
            ) {
              genSubsetsK(
                arr,
                k,
                key =>
                  addCombo(
                    key,
                    grupo.id
                  )
              );
            }
          }
        }
      }
    }
  }

  /*
   * Solo combinaciones del tamaño máximo,
   * igual que antes.
   */
  if (
    soloMax &&
    modo === 'exacto'
  ) {
    for (
      const key of
      Array.from(
        combosMap.keys()
      )
    ) {
      const size =
        key
          .split(' + ')
          .length;

      if (
        size !== nVisibles
      ) {
        combosMap.delete(
          key
        );
      }
    }
  }

  const sorted =
    Array.from(
      combosMap.entries()
    ).sort(
      (a, b) => {
        const sa =
          a[0]
            .split(' + ')
            .length;

        const sb =
          b[0]
            .split(' + ')
            .length;

        if (sa !== sb) {
          return sa - sb;
        }

        return a[0]
          .localeCompare(
            b[0]
          );
      }
    );

  /*
   * =================================================
   * 2. UNIVERSO COMPLETO DEL DESTINO
   * =================================================
   */
  const universo =
    obtenerUniversoCombinaciones(
      ctx
    );

  /*
   * =================================================
   * 3. PINTAMOS CUMPLEN / NO CUMPLEN
   * =================================================
   */
  sorted.forEach(
    ([key]) => {
      const comboActs =
        key
          .split(' + ')
          .filter(Boolean);

      const evaluaciones =
        universo.map(grupo => {
          const analisis =
            analizarGrupoContraCombinacion(
              grupo,
              comboActs,
              ctx,
              alcance,
              modo
            );

          return {
            grupo,
            ...analisis
          };
        });

      const cumplen =
        evaluaciones.filter(
          item => item.cumple
        );

      const noCumplen =
        evaluaciones.filter(
          item => !item.cumple
        );

      const boton = `
        <button
          class="ver-situacion-combo"
          data-combo="${comboActs
            .map(encodeURIComponent)
            .join(',')}"
          data-alcance="${alcance}"
          data-modo="${modo}"
        >
          Ver situación
        </button>

        <div style="
          margin-top:4px;
          font-size:.82em;
          line-height:1.35;
        ">
          <span style="color:#09832e;">
            Cumplen: ${cumplen.length}
          </span>

          ·

          <span style="color:#b42318;">
            No cumplen: ${noCumplen.length}
          </span>
        </div>
      `;

      cuerpo.insertAdjacentHTML(
        'beforeend',
        `
          <tr>
            <td>
              ${escapeHtmlReserva(
                key
              )}
            </td>

            <td>
              ${cumplen.length}

              <div style="
                margin-top:3px;
                font-size:.82em;
              ">
                No cumplen:
                <strong>
                  ${noCumplen.length}
                </strong>
              </div>
            </td>

            <td>
              ${boton}
            </td>
          </tr>
        `
      );
    }
  );

  cuerpo.onclick = event => {
    const boton =
      event.target.closest(
        '.ver-situacion-combo'
      );

    if (!boton) {
      return;
    }

    const comboActs =
      (boton.dataset.combo || '')
        .split(',')
        .map(item =>
          decodeURIComponent(item)
        )
        .filter(Boolean);

    mostrarSituacionCombinacionGrupos(
      comboActs,
      ctx,
      boton.dataset.alcance ||
        'viaje',
      boton.dataset.modo ||
        'exacto'
    );
  };
}

function mostrarSituacionCombinacionGrupos(
  comboActs,
  ctx,
  alcance,
  modo
) {
  const universo =
    obtenerUniversoCombinaciones(
      ctx
    );

  const evaluaciones =
    universo
      .map(grupo => {
        const analisis =
          analizarGrupoContraCombinacion(
            grupo,
            comboActs,
            ctx,
            alcance,
            modo
          );

        return {
          grupo,
          ...analisis
        };
      })
      .sort((a, b) => {
        /*
         * Primero mostramos los que CUMPLEN.
         * Después los que NO cumplen.
         */
        if (
          a.cumple !== b.cumple
        ) {
          return a.cumple
            ? -1
            : 1;
        }
      
        return String(
          a.grupo.numeroNegocio ||
          a.grupo.id
        ).localeCompare(
          String(
            b.grupo.numeroNegocio ||
            b.grupo.id
          ),
          'es',
          {
            numeric: true
          }
        );
      });
  const cumplen =
    evaluaciones.filter(
      item => item.cumple
    );

  const noCumplen =
    evaluaciones.filter(
      item => !item.cumple
    );

  const titulo =
    document.querySelector(
      '#modalDetalle h3'
    );

  if (titulo) {
    titulo.innerHTML = `
      Combinación:
      ${escapeHtmlReserva(
        comboActs.join(' + ')
      )}

      <div style="
        margin-top:6px;
        font-size:.8em;
        font-weight:400;
      ">
        Modo:
        <strong>
          ${
            modo === 'exacto'
              ? 'EXACTO'
              : 'INCLUYE'
          }
        </strong>

        ·

        Alcance:
        <strong>
          ${
            alcance === 'viaje'
              ? 'VIAJE'
              : 'MISMO DÍA'
          }
        </strong>

        ·

        <span style="color:#09832e;">
          Cumplen:
          <strong>
            ${cumplen.length}
          </strong>
        </span>

        ·

        <span style="color:#b42318;">
          No cumplen:
          <strong>
            ${noCumplen.length}
          </strong>
        </span>
      </div>
    `;
  }

  const dataRows =
    evaluaciones.map(item => [
      item.grupo.numeroNegocio ||
        item.grupo.id,

      item.grupo.nombreGrupo ||
        '',

      obtenerPaxGrupoContador(
        item.grupo,
        ctx.fechasVisibles
      ),

      item.grupo.programa ||
        '',

      item.cumple
        ? '✅ CUMPLE'
        : '⚠️ NO CUMPLE',

      item.tiene.length
        ? item.tiene.join(' + ')
        : 'NINGUNA',

      item.motivo ||

        (
          item.cumple
            ? 'Cumple combinación'
            : 'No cumple'
        )
    ]);

  const columnas = [
    {
      data: 0,
      title: 'N° Negocio'
    },
    {
      data: 1,
      title: 'Nombre Grupo'
    },
    {
      data: 2,
      title: 'PAX'
    },
    {
      data: 3,
      title: 'Programa'
    },
    {
      data: 4,
      title: 'Situación'
    },
    {
      data: 5,
      title: 'Actividades que tiene'
    },
    {
      data: 6,
      title: 'Motivo'
    }
  ];

  renderTablaModal(
    dataRows,
    columnas
  );

  const modal =
    document.getElementById(
      'modalDetalle'
    );

  modal.style.zIndex =
    '11000';

  modal.style.display =
    'block';
}

// ———  Modal “Ver grupos” reutilizable desde Estadísticas
function mostrarListaDeGrupos(ids, titulo, dataset = {}) {
  // guardamos el último estado para el botón "Actualizar"
  window.__ULTIMO_DETALLE_MODAL__ = { ids, titulo, dataset };

  const lista = grupos.filter(g => ids.includes(g.id));
  const ctx = window.__ctxStats || { fechasVisibles: [], actividadesSet: new Set() };

  // PAX según contexto (actividad, fecha, combo)
  function paxSegunContexto(g) {
    const ctxType = dataset.context || '';
    if (ctxType === 'actividad') {
      const act = decodeURIComponent(dataset.actividad || '');
      return ctx.fechasVisibles.reduce((sum, f) => {
        const acts = g.itinerario?.[f] || [];
        return sum + acts
          .filter(a => a.actividad === act)
          .reduce((s, a) => s + ((parseInt(a.adultos)||0) + (parseInt(a.estudiantes)||0)), 0);
      }, 0);
    }
    if (ctxType === 'fecha') {
      const fsel = dataset.fecha;
      const acts = g.itinerario?.[fsel] || [];
      return acts
        .filter(a => ctx.actividadesSet.has(a.actividad))
        .reduce((s, a) => s + ((parseInt(a.adultos)||0) + (parseInt(a.estudiantes)||0)), 0);
    }
    if (ctxType === 'combo') {
      const comboActs = (dataset.combo || '').split(',').map(x => decodeURIComponent(x)).filter(Boolean);
      const alcance = dataset.alcance || 'viaje';
      const modo    = dataset.modo || 'exacto';

      if (alcance === 'viaje') {
        return ctx.fechasVisibles.reduce((sum, f) => {
          const acts = g.itinerario?.[f] || [];
          return sum + acts
            .filter(a => comboActs.includes(a.actividad))
            .reduce((s, a) => s + ((parseInt(a.adultos)||0) + (parseInt(a.estudiantes)||0)), 0);
        }, 0);
      } else {
        let total = 0;
        for (const f of ctx.fechasVisibles) {
          const acts = g.itinerario?.[f] || [];
          const setDia = new Set(acts.filter(a => ctx.actividadesSet.has(a.actividad)).map(a => a.actividad));
          const comboSet = new Set(comboActs);

          const cumpleExacto = () => (setDia.size === comboSet.size) && [...comboSet].every(a => setDia.has(a));
          const cumpleIncluye = () => [...comboSet].every(a => setDia.has(a));
          const ok = (modo === 'exacto') ? cumpleExacto() : cumpleIncluye();

          if (ok) {
            total += acts
              .filter(a => comboActs.includes(a.actividad))
              .reduce((s, a) => s + ((parseInt(a.adultos)||0) + (parseInt(a.estudiantes)||0)), 0);
          }
        }
        return total;
      }
    }
    return parseInt(g.cantidadgrupo, 10) || 0;
  }

  // Título con totales
  const totalPaxSeleccion = lista.reduce((sum, g) => sum + paxSegunContexto(g), 0);
  document.querySelector('#modalDetalle h3').textContent =
    `${titulo} — Total grupos: ${lista.length} — Total PAX: ${totalPaxSeleccion}`;

  // Filas para DataTables (agregamos "Vuelo" SOLO si el contexto es por fecha)
  const dataRows = !lista.length
    ? []
    : lista.map(grupo => {
        const pax =
          paxSegunContexto(grupo);
  
        return [
          grupo.id,
          grupo.nombreGrupo || '',
          pax,
          grupo.programa || ''
        ];
      });

  renderTablaModal(dataRows);  // DataTables pinta y permite ordenar
  const modalDet = document.getElementById('modalDetalle');
  modalDet.style.zIndex = '11000';
  modalDet.style.display = 'block';
}


// —————————————————————————————————————————————
// 9️⃣ Excel del modal de estadísticas (3 hojas)
// —————————————————————————————————————————————
function tableToAOA(tableEl, dropLast = false) {
  const aoa = [];
  const pushRow = (row) => {
    const cells = Array.from(row.cells).map(td => (td.innerText || '').trim());
    if (dropLast && cells.length) cells.pop(); // Quita "Ver grupos"
    aoa.push(cells);
  };
  if (tableEl.tHead)  Array.from(tableEl.tHead.rows).forEach(pushRow);
  if (tableEl.tBodies?.[0]) Array.from(tableEl.tBodies[0].rows).forEach(pushRow);
  if (tableEl.tFoot)  Array.from(tableEl.tFoot.rows).forEach(pushRow);
  return aoa;
}

function exportarEstadisticasExcel() {
  try {
    const modal = document.getElementById('modalEstadisticas');
    const tAct = modal.querySelector('#tablaStatsActividad');
    const tFec = modal.querySelector('#tablaStatsFecha');
    const tCom = modal.querySelector('#tablaStatsCombos');

    if (!tAct || !tFec || !tCom) {
      alert('No se encuentran las tablas de estadísticas en el DOM.');
      return;
    }

    const aoaAct = tableToAOA(tAct, true);
    const aoaFec = tableToAOA(tFec, true);
    const aoaCom = tableToAOA(tCom, true);

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoaAct), 'Resumen_Actividad');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoaFec), 'Totales_Fecha');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoaCom), 'Combinaciones');

    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth()+1).padStart(2,'0');
    const dd = String(d.getDate()).padStart(2,'0');
    const hh = String(d.getHours()).padStart(2,'0');
    const mi = String(d.getMinutes()).padStart(2,'0');
    XLSX.writeFile(wb, `Estadisticas_Actividades_${yyyy}-${mm}-${dd}_${hh}${mi}.xlsx`);
  } catch (err) {
    console.error('Error exportando estadísticas:', err);
    alert('No se pudo generar el Excel de estadísticas. Revisa la consola.');
  }
}

// —————————————————————————————————————————————
// 🔧 Renderer único para el modal “Ver grupos” con DataTables
//     - Evita manipular <tbody> manualmente.
//     - Soporta orden por click en encabezados.
// —————————————————————————————————————————————
function renderTablaModal(
  dataRows,
  columnasPersonalizadas = null
) {
  actualizarDetalleActividad = null;
  const resumenFechas = document.getElementById('resumenFechasActividad');
  if (resumenFechas) resumenFechas.hidden = true;

  const selector =
    '#tablaModal';

  const columnasDefault = [
    {
      data: 0,
      title: 'N° Negocio'
    },
    {
      data: 1,
      title: 'Nombre Grupo'
    },
    {
      data: 2,
      title: 'PAX'
    },
    {
      data: 3,
      title: 'Programa'
    }
  ];

  const columns =
    Array.isArray(
      columnasPersonalizadas
    ) &&
    columnasPersonalizadas.length
      ? columnasPersonalizadas
      : columnasDefault;

  /*
   * IMPORTANTE:
   *
   * Como ahora el mismo modal puede tener
   * 4 columnas u 8 columnas, destruimos la
   * instancia anterior antes de reconstruirla.
   *
   * Esto evita que DataTables conserve la
   * estructura anterior.
   */
  if (
    $.fn.DataTable.isDataTable(
      selector
    )
  ) {
    $(selector)
      .DataTable()
      .destroy();
  }

  /*
   * Limpiamos completamente encabezado y cuerpo.
   */
  const tabla =
    document.querySelector(
      selector
    );

  if (!tabla) {
    return;
  }

  tabla.innerHTML = '';

  $(selector).DataTable({
    data:
      Array.isArray(dataRows)
        ? dataRows
        : [],

    columns,

    paging: false,

    searching: true,

    info: false,

    order: [],

    scrollX: true,

    autoWidth: false,

    columnDefs: columns.some(columna => columna.data === 'pax')
      ? []
      : [{ targets: 2, type: 'num' }],

    language: {
      url:
        'https://cdn.datatables.net/plug-ins/1.13.4/i18n/es-ES.json'
    }
  });
}

// =====================================================
// DETECTAR CAMBIOS POSTERIORES A RESERVAS ENVIADAS
// =====================================================
function actualizarBotonesReservaTabla(
  servicios = [],
  todosLosReservas = []
) {
  const botones = Array.from(
    document.querySelectorAll('.btn-reserva')
  );

  servicios.forEach((servicio, indice) => {
    const reservas =
      todosLosReservas[indice] || {};

    const fechasConPax =
      obtenerFechasConPaxActividad(
        servicio.destino,
        servicio.nombre
      );

    const texto =
      obtenerTextoBotonReserva(
        reservas,
        fechasConPax
      );

    const boton = botones.find(item =>
      item.dataset.destino === servicio.destino &&
      item.dataset.actividad === servicio.nombre
    );

    if (!boton) return;

    boton.textContent = texto;

    const fila = boton.closest('tr');

    if (!fila) return;

    const requiereRevision =
      texto === 'REVISAR CAMBIOS';
    
    fila.classList.toggle(
      'fila-revisar-cambios',
      requiereRevision
    );
    
    fila.querySelectorAll('td').forEach(celda => {
      celda.classList.toggle(
        'celda-revisar-cambios',
        requiereRevision
      );
    });
  });
}

function obtenerTextoBotonReserva(reservas = {}, fechasConPax = []) {
  const fechas = Array.isArray(fechasConPax)
    ? fechasConPax
    : [];

  // Solo consideramos las fechas actualmente vigentes
  // para esta actividad.
  if (!fechas.length) {
    return 'CREAR';
  }

  const reservasVigentes = fechas
    .map(fecha => reservas?.[fecha])
    .filter(Boolean);

  // La actividad tiene fechas, pero aún no se ha guardado
  // ninguna reserva para ellas.
  if (!reservasVigentes.length) {
    return 'CREAR';
  }

  const requiereReenvio = fechas.some(fecha =>
    reservas?.[fecha]?.estado === 'REQUIERE_REENVIO'
  );

  if (requiereReenvio) {
    return 'REVISAR CAMBIOS';
  }

  const todasVerificadas = fechas.every(fecha =>
    reservas?.[fecha]?.estado === 'VERIFICADA'
  );

  if (todasVerificadas) {
    return 'VERIFICADA';
  }

  const todasEnviadas = fechas.every(fecha => {
    const estado = reservas?.[fecha]?.estado;

    return (
      estado === 'ENVIADA' ||
      estado === 'VERIFICADA'
    );
  });

  if (todasEnviadas) {
    return 'ENVIADA';
  }

  const existePendiente = fechas.some(fecha => {
    const estado = reservas?.[fecha]?.estado;

    return (
      estado === 'PENDIENTE' ||
      estado === 'PENDIENTE_VERIFICADA'
    );
  });

  if (existePendiente) {
    return 'PENDIENTE';
  }

  return 'PENDIENTE';
}

async function revisarCambiosReservasEnviadas(
  servicios,
  todosLosReservas,
  onProgreso = null
) {
  for (
    let i = 0;
    i < servicios.length;
    i++
  ) {
    const servicio =
      servicios[i];

    const reservas =
      todosLosReservas[i] || {};

    const payload = {};

    /*
     * Referencia al documento del servicio.
     *
     * También nos permitirá leer su subcolección
     * VerificacionesPagos.
     */
    const refServicio =
      refServicioContador(
        servicio.destino,
        servicio.nombre
      );

    /*
     * Solamente revisamos fechas actualmente vigentes.
     */
    const fechasVigentes =
      new Set(
        obtenerFechasConPaxActividad(
          servicio.destino,
          servicio.nombre
        )
      );

    /*
     * Una misma fotografía puede estar referenciada
     * por muchas fechas.
     *
     * Este caché evita volver a descargar el mismo
     * documento desde Firestore.
     */
    const cacheVerificacionesPagos =
      new Map();

    /*
     * Este segundo caché evita volver a consultar
     * Sistema de Pagos para una misma fotografía.
     */
    const cacheRevisiones =
      new Map();

    for (
      const [fecha, reserva]
      of Object.entries(reservas)
    ) {
      if (!reserva) {
        continue;
      }

      if (
        !fechasVigentes.has(fecha)
      ) {
        continue;
      }

      const estadosRevisables = [
        'ENVIADA',
        'VERIFICADA',
        'REQUIERE_REENVIO'
      ];

      if (
        !estadosRevisables.includes(
          reserva.estado
        )
      ) {
        continue;
      }

      /*
       * =================================================
       * OBTENER FOTOGRAFÍA
       * =================================================
       *
       * La función intenta primero:
       *
       * verificacionPagosId
       *
       * y si no existe usa automáticamente:
       *
       * verificacionPagos
       *
       * para mantener compatibilidad histórica.
       */
      const verificacion =
        await obtenerVerificacionPagosReserva(
          refServicio,
          reserva,
          cacheVerificacionesPagos
        );

      if (
        !verificacion ||
        !Array.isArray(
          verificacion.grupos
        )
      ) {
        continue;
      }

      /*
       * =================================================
       * PROTECCIÓN CONTRA FOTOGRAFÍAS CONTAMINADAS
       * =================================================
       */
      if (
        normalizarDestinoContador(
          verificacion.destino
        ) !==
          normalizarDestinoContador(
            servicio.destino
          ) ||
        normalizarActividadReserva(
          verificacion.actividad
        ) !==
          normalizarActividadReserva(
            servicio.nombre
          )
      ) {
        console.warn(
          '[CONTADOR] Verificación histórica incompatible ignorada:',
          {
            servicioDestino:
              servicio.destino,

            servicioActividad:
              servicio.nombre,

            verificacionDestino:
              verificacion.destino,

            verificacionActividad:
              verificacion.actividad,

            fecha
          }
        );

        continue;
      }

      /*
       * =================================================
       * IDENTIFICAR LA FOTOGRAFÍA
       * =================================================
       *
       * En las nuevas usamos preferentemente el ID.
       * En las antiguas mantenemos la clave histórica.
       */
      const claveRevision =
        reserva.verificacionPagosId
          ? `ID__${reserva.verificacionPagosId}`
          : [
              verificacion.guardadoEn || '',
              verificacion.fecha || '',
              verificacion.destino ||
                servicio.destino,
              verificacion.actividad ||
                servicio.nombre
            ].join('__');

      let cambios;

      if (
        cacheRevisiones.has(
          claveRevision
        )
      ) {
        cambios =
          cacheRevisiones.get(
            claveRevision
          );

      } else {
        cambios =
          await detectarCambiosEnVerificacionGuardada(
            verificacion
          );

        cacheRevisiones.set(
          claveRevision,
          cambios
        );
      }

      const fechaRevision =
        new Date().toISOString();

      /*
       * =================================================
       * SIN CAMBIOS
       * =================================================
       */
      if (!cambios.length) {
        payload[
          `reservas.${fecha}.revisionCambios`
        ] = {
          estado:
            'SIN_CAMBIOS',

          ultimaRevision:
            fechaRevision,

          cambios: []
        };

        /*
         * Si estaba esperando reenvío pero el cambio
         * desapareció, restauramos su estado anterior.
         */
        if (
          reserva.estado ===
            'REQUIERE_REENVIO'
        ) {
          const estadoRestaurado =
            reserva.estadoAntesRevision ||
            'ENVIADA';

          payload[
            `reservas.${fecha}.estado`
          ] =
            estadoRestaurado;

          payload[
            `reservas.${fecha}.estadoAntesRevision`
          ] = '';

          reserva.estado =
            estadoRestaurado;

          reserva.estadoAntesRevision =
            '';
        }

        reserva.revisionCambios = {
          estado:
            'SIN_CAMBIOS',

          ultimaRevision:
            fechaRevision,

          cambios: []
        };

        continue;
      }

      /*
       * =================================================
       * CON CAMBIOS
       * =================================================
       */
      if (
        reserva.estado !==
          'REQUIERE_REENVIO'
      ) {
        payload[
          `reservas.${fecha}.estadoAntesRevision`
        ] =
          reserva.estado;

        reserva.estadoAntesRevision =
          reserva.estado;
      }

      payload[
        `reservas.${fecha}.estado`
      ] =
        'REQUIERE_REENVIO';

      payload[
        `reservas.${fecha}.revisionCambios`
      ] = {
        estado:
          'CON_CAMBIOS',

        ultimaRevision:
          fechaRevision,

        cambios
      };

      /*
       * Actualizamos también memoria local.
       */
      reserva.estado =
        'REQUIERE_REENVIO';

      reserva.revisionCambios = {
        estado:
          'CON_CAMBIOS',

        ultimaRevision:
          fechaRevision,

        cambios
      };
    }

    /*
     * =====================================================
     * GUARDAR RESULTADOS DE LA REVISIÓN
     * =====================================================
     */
    if (
      Object.keys(payload).length
    ) {
      try {
        const ref =
          await asegurarDocumentoServicioContador(
            servicio.destino,
            servicio.nombre,
            servicio.proveedor
          );

        await updateDoc(
          ref,
          payload
        );

      } catch (error) {
        /*
         * Un servicio con problemas no debe impedir
         * revisar los siguientes.
         */
        console.error(
          `Error guardando revisión de ${servicio.nombre} / ${servicio.destino}:`,
          error
        );
      }
    }

    if (
      typeof onProgreso ===
        'function'
    ) {
      onProgreso({
        actual:
          i + 1,

        total:
          servicios.length,

        servicio
      });
    }
  }
}

async function detectarCambiosEnVerificacionGuardada(verificacion) {
  const cambios = [];

  for (const g of verificacion.grupos || []) {
    if (!g || g.estado === 'ERROR CONSULTA') continue;

    const numerosPago = Array.isArray(g.numerosPago) && g.numerosPago.length
      ? g.numerosPago
      : obtenerNumerosNegocioPago(g.numeroNegocio);

    const actual = await consultarResumenPagosFusionado(numerosPago);

    const antesPax = Number(g.paxPagos || 0);
    const ahoraPax = Number(actual.totalViajan || 0);

    const antesAdultos = Number(g.totalAdultosPagos || 0);
    const ahoraAdultos = Number(actual.totalAdultos || 0);

    const antesEstudiantes = Number(g.totalEstudiantesPagos || 0);
    const ahoraEstudiantes = Number(actual.totalEstudiantes || 0);

    const diffPax = ahoraPax - antesPax;
    const diffAdultos = ahoraAdultos - antesAdultos;
    const diffEstudiantes = ahoraEstudiantes - antesEstudiantes;

    if (diffPax !== 0 || diffAdultos !== 0 || diffEstudiantes !== 0) {
      cambios.push({
        tipo: 'CAMBIO_PAGOS_GRUPO',
        numeroNegocio: g.numeroNegocio,
        nombreGrupo: g.nombreGrupo || '',
        numerosPago,

        antes: {
          pax: antesPax,
          adultos: antesAdultos,
          estudiantes: antesEstudiantes
        },

        ahora: {
          pax: ahoraPax,
          adultos: ahoraAdultos,
          estudiantes: ahoraEstudiantes
        },

        diferencia: {
          pax: diffPax,
          adultos: diffAdultos,
          estudiantes: diffEstudiantes
        },

        detalle: construirTextoCambioReserva(diffAdultos, diffEstudiantes, diffPax)
      });
    }
  }

  if (verificacion.snapshotLogistico) {
    const ahoraSnapshot = construirSnapshotReservaActual(
      verificacion.destino,
      verificacion.actividad
    );

    const cambiosLogisticos = compararSnapshotLogisticoReserva(
      verificacion.snapshotLogistico,
      ahoraSnapshot
    );

    cambiosLogisticos.forEach(c => {
      cambios.push({
        ...c,
        tipoControl: 'LOGISTICA_POR_FECHA'
      });
    });
  }

  return cambios;
}

function construirTextoCambioReserva(diffAdultos, diffEstudiantes, diffPax) {
  const partes = [];

  if (diffAdultos !== 0) {
    partes.push(`Adultos ${diffAdultos > 0 ? '+' : ''}${diffAdultos}`);
  }

  if (diffEstudiantes !== 0) {
    partes.push(`Estudiantes ${diffEstudiantes > 0 ? '+' : ''}${diffEstudiantes}`);
  }

  if (!partes.length && diffPax !== 0) {
    partes.push(`PAX ${diffPax > 0 ? '+' : ''}${diffPax}`);
  }

  return partes.join(' · ');
}

// =====================================================
// VERIFICACIÓN PAX RESERVA vs SISTEMA DE PAGOS
// =====================================================

async function verificarPaxReservaConPagos() {
  if (!reservaActualSnapshot || !Array.isArray(reservaActualSnapshot.grupos)) {
    alert('Primero abre una reserva.');
    return;
  }

  const resumen = document.getElementById('verificacionPagosResumen');
  const tbody = document.getElementById('verificacionPagosBody');

  resumen.innerHTML = 'Consultando sistema de pagos...';
  tbody.innerHTML = '';

  document.getElementById('modalVerificacionPagos').style.display = 'block';

  const resultados = [];
  const cachePagos = new Map();

  async function obtenerResumenPagosGrupo(numeroNegocio) {
    const key = String(numeroNegocio || '').trim();

    if (cachePagos.has(key)) {
      return cachePagos.get(key);
    }

    const numerosPago = obtenerNumerosNegocioPago(key);
    const resumenPagos = await consultarResumenPagosFusionado(numerosPago);

    const data = {
      numerosPago,
      resumenPagos
    };

    cachePagos.set(key, data);
    return data;
  }

  for (const g of reservaActualSnapshot.grupos) {
    try {
      const numeroNegocio = g.numeroNegocio || g.id;
      const { numerosPago, resumenPagos } = await obtenerResumenPagosGrupo(numeroNegocio);

      const paxPagos = resumenPagos.totalViajan;
      const paxCorreo = Number(g.paxCorreo || 0);
      const diferencia = paxPagos - paxCorreo;

      const detalle = construirDetalleDiferencia(g, resumenPagos);

      resultados.push({
        numeroNegocio,
        numerosPago,
        nombreGrupo: g.nombreGrupo || '',
        paxCorreo,
        paxPagos,
        diferencia,
        estado: detalle.tieneDiferenciaReal ? 'DIFERENCIA' : 'OK',

        adultosCorreo: g.adultosCorreo || { M: 0, F: 0, O: 0 },
        estudiantesCorreo: g.estudiantesCorreo || { M: 0, F: 0, O: 0 },
        totalAdultosCorreo: Number(g.totalAdultosCorreo || 0),
        totalEstudiantesCorreo: Number(g.totalEstudiantesCorreo || 0),

        adultosPagos: resumenPagos.adultos,
        estudiantesPagos: resumenPagos.estudiantes,
        totalAdultosPagos: resumenPagos.totalAdultos,
        totalEstudiantesPagos: resumenPagos.totalEstudiantes,

        fechas: g.fechas || [],

        detalle
      });

    } catch (error) {
      console.error('Error verificando grupo con pagos:', g, error);

      resultados.push({
        numeroNegocio: g.numeroNegocio || g.id,
        numerosPago: obtenerNumerosNegocioPago(g.numeroNegocio || g.id),
        nombreGrupo: g.nombreGrupo || '',
        paxCorreo: Number(g.paxCorreo || 0),
        paxPagos: '',
        diferencia: '',
        estado: 'ERROR CONSULTA',
        fechas: g.fechas || [],
        detalle: null
      });
    }
  }

  const fechasVerificadas = reservaActualSnapshot.fechas.map(f => ({
    ...f,
    grupos: f.grupos.map(g => {
      const encontrado = resultados.find(r =>
        String(r.numeroNegocio) === String(g.numeroNegocio || g.id)
      );

      return {
        ...g,
        paxPagos: encontrado?.paxPagos ?? '',
        totalAdultosPagos: encontrado?.totalAdultosPagos ?? '',
        totalEstudiantesPagos: encontrado?.totalEstudiantesPagos ?? '',
        estadoPagos: encontrado?.estado || ''
      };
    })
  }));

  ultimaVerificacionPagos = {
    fecha: new Date().toISOString(),
    destino: reservaActualSnapshot.destino,
    actividad: reservaActualSnapshot.actividad,

    grupos: resultados,

    snapshotLogistico: {
      destino: reservaActualSnapshot.destino,
      actividad: reservaActualSnapshot.actividad,
      fechas: fechasVerificadas,
      resumenLogistico: reservaActualSnapshot.resumenLogistico
    },

    resumen: calcularResumenVerificacion(resultados)
  };

  renderVerificacionPagos(resultados);
}

function obtenerNumerosNegocioPago(numeroNegocio) {
  const raw = String(numeroNegocio || '').trim();

  if (!raw) return [];

  // Solo fusiona si es exactamente formato num-num, ejemplo: 1581-1582
  // Evita romper IDs tipo 1412-101.
  if (/^\d+\s*-\s*\d+$/.test(raw)) {
    return raw
      .split('-')
      .map(x => x.trim())
      .filter(Boolean);
  }

  return [raw];
}

async function consultarResumenPagosFusionado(numerosPago) {
  const acumulado = crearResumenPagosVacio();

  for (const numero of numerosPago) {
    const url = `${API_PAGOS_URL}?modo=detalle&numeroNegocio=${encodeURIComponent(numero)}`;
    const res = await fetch(url);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} consultando ${numero}`);
    }

    const data = await res.json();

    const pasajeros =
      data?.nominas?.data?.pasajeros ||
      data?.saldos?.data?.detalle_pasajeros ||
      [];

    const resumen = calcularResumenPagosContador(pasajeros);
    sumarResumenPagos(acumulado, resumen);
  }

  return acumulado;
}

function crearResumenPagosVacio() {
  return {
    adultos: { M: 0, F: 0, O: 0 },
    estudiantes: { M: 0, F: 0, O: 0 },
    totalAdultos: 0,
    totalEstudiantes: 0,
    totalViajan: 0,
    totalNoViajan: 0,
    totalLeidos: 0
  };
}

function sumarResumenPagos(base, add) {
  ['M', 'F', 'O'].forEach(k => {
    base.adultos[k] += Number(add.adultos?.[k] || 0);
    base.estudiantes[k] += Number(add.estudiantes?.[k] || 0);
  });

  base.totalAdultos += Number(add.totalAdultos || 0);
  base.totalEstudiantes += Number(add.totalEstudiantes || 0);
  base.totalViajan += Number(add.totalViajan || 0);
  base.totalNoViajan += Number(add.totalNoViajan || 0);
  base.totalLeidos += Number(add.totalLeidos || 0);
}

function construirDetalleDiferencia(g, resumenPagos) {
  const totalAdultosCorreo = Number(g.totalAdultosCorreo || 0);
  const totalEstudiantesCorreo = Number(g.totalEstudiantesCorreo || 0);
  const totalCorreo = Number(g.paxCorreo || 0);

  const totalAdultosPagos = Number(resumenPagos.totalAdultos || 0);
  const totalEstudiantesPagos = Number(resumenPagos.totalEstudiantes || 0);
  const totalPagos = Number(resumenPagos.totalViajan || 0);

  const filas = [
    {
      categoria: 'Adultos',
      correo: totalAdultosCorreo,
      pagos: totalAdultosPagos
    },
    {
      categoria: 'Estudiantes',
      correo: totalEstudiantesCorreo,
      pagos: totalEstudiantesPagos
    },
    {
      categoria: 'TOTAL',
      correo: totalCorreo,
      pagos: totalPagos,
      total: true
    }
  ];

  filas.forEach(f => {
    f.diferencia = f.pagos - f.correo;
  });

  return {
    filas,

    desglosePagos: {
      adultos: resumenPagos.adultos || { M: 0, F: 0, O: 0 },
      estudiantes: resumenPagos.estudiantes || { M: 0, F: 0, O: 0 }
    },

    tieneDiferenciaDetalle: filas.some(f => Number(f.diferencia || 0) !== 0),
    tieneDiferenciaReal: filas.some(f => Number(f.diferencia || 0) !== 0)
  };
}

function renderVerificacionPagos(resultados) {
  const resumen = document.getElementById('verificacionPagosResumen');
  const tbody = document.getElementById('verificacionPagosBody');

  const conDiferencia = resultados.filter(r => r.estado !== 'OK');

  const resumenCalc = calcularResumenVerificacion(resultados);
  
  if (resumenCalc.estadoGeneral === 'OK') {
    resumen.innerHTML = `✅ Todos los grupos coinciden con el sistema de pagos. Total grupos revisados: ${resultados.length}.`;
  } else if (resumenCalc.estadoGeneral === 'REDISTRIBUCION') {
    resumen.innerHTML = `
      ⚠️ Redistribución detectada: hay ${resumenCalc.gruposConDiferencia} grupo(s) con diferencia,
      pero la diferencia neta total es 0.
      <br><small>El total general coincide, pero cambió la distribución por grupo.</small>
    `;
  } else {
    resumen.innerHTML = `
      ⚠️ Hay ${resumenCalc.gruposConDiferencia} grupo(s) con diferencia o error de consulta.
      Diferencia neta total: ${resumenCalc.totalDiferencia}.
    `;
  }

  tbody.innerHTML = resultados.map((r, idx) => {
    const color = r.estado === 'OK' ? '#09832e' : '#ca0a1f';
    const diffTxt = r.diferencia === '' ? '' : (r.diferencia > 0 ? `+${r.diferencia}` : r.diferencia);

    const diffHtml = r.estado === 'DIFERENCIA'
      ? `<button class="btn-diff-pagos"
                 data-idx="${idx}"
                 style="border:0; background:transparent; color:${color}; font-weight:bold; text-decoration:underline; cursor:pointer;">
           ${diffTxt}
         </button>`
      : `<span style="font-weight:bold; color:${color};">${diffTxt}</span>`;

    return `
      <tr>
        <td>${r.numeroNegocio}</td>
        <td>${r.nombreGrupo}</td>
        <td>${r.paxCorreo}</td>
        <td>${r.paxPagos}</td>
        <td>${diffHtml}</td>
        <td style="font-weight:bold; color:${color};">${r.estado}</td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('.btn-diff-pagos').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      abrirDetalleDiferenciaPagos(resultados[idx]);
    });
  });
}

function abrirDetalleDiferenciaPagos(r) {
  if (!r || !r.detalle) return;

  document.getElementById('detalleDiffTitulo').textContent =
    `Detalle diferencia - ${r.numeroNegocio}`;

  document.getElementById('detalleDiffResumen').innerHTML = `
    <div>${r.nombreGrupo}</div>
    <div style="margin-top:.5rem;">
      PAX correo: ${r.paxCorreo} ·
      PAX pagos: ${r.paxPagos} ·
      Diferencia: <span style="color:${r.diferencia === 0 ? '#09832e' : '#ca0a1f'};">
        ${r.diferencia > 0 ? '+' + r.diferencia : r.diferencia}
      </span>
    </div>
    <div style="font-size:.9em; color:#555; margin-top:.35rem;">
      Información calculada solo con pasajeros activos que viajan.
      ${r.numerosPago?.length > 1 ? ` Se sumaron negocios: ${r.numerosPago.join(' + ')}.` : ''}
    </div>
  `;

  const tbody = document.getElementById('detalleDiffBody');

  tbody.innerHTML = r.detalle.filas.map(f => {
    const color = f.diferencia === 0 ? '#09832e' : '#ca0a1f';
    const diffTxt = f.diferencia > 0 ? `+${f.diferencia}` : f.diferencia;
  
    return `
      <tr style="${f.total ? 'font-weight:bold; background:#f7f7f7;' : ''}">
        <td>${f.categoria}</td>
        <td>${f.correo}</td>
        <td>${f.pagos}</td>
        <td style="color:${color}; font-weight:bold;">${diffTxt}</td>
      </tr>
    `;
  }).join('');
  
  const d = r.detalle.desglosePagos || {};
  const adultos = d.adultos || { M: 0, F: 0, O: 0 };
  const estudiantes = d.estudiantes || { M: 0, F: 0, O: 0 };
  
  tbody.innerHTML += `
    <tr>
      <td colspan="4" style="background:#f7f7f7; font-weight:bold;">
        Desglose informativo del sistema de pagos
      </td>
    </tr>
    <tr>
      <td>Adultos en pagos</td>
      <td colspan="3">Masculino: ${adultos.M} · Femenino: ${adultos.F} · Sin dato: ${adultos.O}</td>
    </tr>
    <tr>
      <td>Estudiantes en pagos</td>
      <td colspan="3">Masculino: ${estudiantes.M} · Femenino: ${estudiantes.F} · Sin dato: ${estudiantes.O}</td>
    </tr>
  `;

  document.getElementById('modalDetalleDiferenciaPagos').style.display = 'block';
}

function calcularResumenVerificacion(resultados) {
  const gruposConDiferencia = resultados.filter(r => r.estado === 'DIFERENCIA').length;
  const gruposError = resultados.filter(r => r.estado === 'ERROR CONSULTA').length;
  const totalDiferencia = resultados.reduce((s, r) => s + (Number(r.diferencia) || 0), 0);

  let estadoGeneral = 'OK';
  let tipoDiferencia = 'SIN_DIFERENCIAS';

  if (gruposError > 0) {
    estadoGeneral = 'CON_DIFERENCIAS';
    tipoDiferencia = 'ERROR_CONSULTA';
  } else if (gruposConDiferencia > 0 && totalDiferencia === 0) {
    estadoGeneral = 'REDISTRIBUCION';
    tipoDiferencia = 'REDISTRIBUCION_ENTRE_GRUPOS';
  } else if (gruposConDiferencia > 0 && totalDiferencia !== 0) {
    estadoGeneral = 'CON_DIFERENCIAS';
    tipoDiferencia = 'CAMBIO_TOTAL_PAX';
  }

  return {
    totalGrupos: resultados.length,
    gruposConDiferencia,
    gruposError,
    totalDiferencia,
    estadoGeneral,
    tipoDiferencia
  };
}

function calcularResumenPagosContador(items) {
  const resumen = crearResumenPagosVacio();

  const pasajeros = Array.isArray(items) ? items : [];

  pasajeros.forEach(item => {
    const p = item?.pasajero || item || {};
    resumen.totalLeidos++;

    const viaja = pasajeroViajaContador(p);

    if (!viaja) {
      resumen.totalNoViajan++;
      return;
    }

    resumen.totalViajan++;

    const tipo = tipoPasajeroPagosContador(p);
    const sexo = sexoPasajeroPagosContador(p);

    if (tipo === 'estudiante') {
      resumen.estudiantes[sexo]++;
      resumen.totalEstudiantes++;
    } else {
      resumen.adultos[sexo]++;
      resumen.totalAdultos++;
    }
  });

  return resumen;
}

function pasajeroViajaContador(p) {
  const v =
    p.viaja ??
    p.estado_viaje ??
    p.estado ??
    p.activo ??
    '';

  if (typeof v === 'number') {
    return Number(v) === 1;
  }

  const txt = normalizarTextoContador(v);

  if (!txt) return true;

  if (
    txt === '1' ||
    txt === 'si' ||
    txt === 'sí' ||
    txt === 'viaja' ||
    txt === 'activo' ||
    txt === 'activa'
  ) {
    return true;
  }

  if (
    txt === '0' ||
    txt === 'no' ||
    txt === 'no viaja' ||
    txt === 'anulado' ||
    txt === 'anulada' ||
    txt === 'baja'
  ) {
    return false;
  }

  return true;
}

function tipoPasajeroPagosContador(p) {
  const categoria = normalizarTextoContador(
    p.ocupacion_categoria ||
    p.categoria ||
    p.tipo_pasajero ||
    p.tipo ||
    p.ocupacion ||
    ''
  );

  if (
    categoria.includes('estudiante') ||
    categoria.includes('alumno') ||
    categoria.includes('alumna')
  ) {
    return 'estudiante';
  }

  return 'adulto';
}

function sexoPasajeroPagosContador(p) {
  const sexo = normalizarTextoContador(
    p.sexo ||
    p.genero ||
    p.gender ||
    ''
  );

  if (
    sexo === 'm' ||
    sexo.includes('masculino') ||
    sexo.includes('hombre')
  ) {
    return 'M';
  }

  if (
    sexo === 'f' ||
    sexo.includes('femenino') ||
    sexo.includes('mujer')
  ) {
    return 'F';
  }

  return 'O';
}

function normalizarTextoContador(txt) {
  return String(txt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

// =====================================================
// GUARDAR HISTORIAL DE VERIFICACIÓN EN RESERVA
// =====================================================

function abrirModalGuardarVerificacionPagos() {
  if (!ultimaVerificacionPagos) {
    alert('Primero debes verificar PAX con pagos.');
    return;
  }

  const r = ultimaVerificacionPagos.resumen;

  let estadoTexto = 'OK, sin diferencias';
  
  if (r.estadoGeneral === 'REDISTRIBUCION') {
    estadoTexto = 'Redistribución entre grupos';
  } else if (r.estadoGeneral === 'CON_DIFERENCIAS') {
    estadoTexto = 'Con diferencias / pendientes';
  }
  
  document.getElementById('guardarVerificacionResumen').innerHTML = `
    <div><strong>Actividad:</strong> ${ultimaVerificacionPagos.actividad}</div>
    <div><strong>Destino:</strong> ${ultimaVerificacionPagos.destino}</div>
    <div><strong>Grupos revisados:</strong> ${r.totalGrupos}</div>
    <div><strong>Estado:</strong> ${estadoTexto}</div>
    <div><strong>Grupos con diferencia:</strong> ${r.gruposConDiferencia}</div>
    <div><strong>Diferencia neta total:</strong> ${r.totalDiferencia}</div>
    ${
      r.estadoGeneral === 'REDISTRIBUCION'
        ? `<div style="margin-top:.5rem; color:#b26b00; font-weight:bold;">
            ⚠️ El total general coincide, pero hay diferencias por grupo.
          </div>`
        : ''
    }
  `;

  document.getElementById('guardarVerificacionComentario').value = '';

  document.getElementById('modalGuardarVerificacionPagos').style.display = 'block';
}

async function guardarVerificacionPagosEnReserva() {
  if (
    !ultimaVerificacionPagos ||
    !reservaActualSnapshot
  ) {
    alert(
      'No hay verificación para guardar.'
    );
    return;
  }

  const destino =
    reservaActualSnapshot.destino;

  const actividad =
    reservaActualSnapshot.actividad;

  /*
   * =====================================================
   * PROTECCIÓN CRÍTICA
   * =====================================================
   *
   * La verificación debe pertenecer exactamente
   * a la reserva actualmente abierta.
   */
  if (
    ultimaVerificacionPagos.destino !==
      destino ||
    ultimaVerificacionPagos.actividad !==
      actividad
  ) {
    ultimaVerificacionPagos = null;

    alert(
      'La verificación de PAX pertenece a otra reserva. ' +
      'Debes verificar PAX nuevamente.'
    );

    return;
  }

  const comentario =
    document
      .getElementById(
        'guardarVerificacionComentario'
      )
      .value
      .trim();

  const resumen =
    ultimaVerificacionPagos.resumen;

  /*
   * Si existen diferencias o redistribución,
   * seguimos exigiendo justificación.
   */
  if (
    resumen.estadoGeneral !== 'OK' &&
    !comentario
  ) {
    alert(
      'Hay diferencias o redistribución entre grupos. ' +
      'Debes escribir una justificación antes de guardar.'
    );

    return;
  }

  /*
   * Usamos exactamente las fechas incluidas
   * en el snapshot que el usuario verificó.
   */
  const fechasSnapshot =
    Array.isArray(
      reservaActualSnapshot.fechas
    )
      ? reservaActualSnapshot.fechas
      : [];

  if (!fechasSnapshot.length) {
    alert(
      'La reserva verificada no contiene fechas con grupos.'
    );
    return;
  }

  const cuerpo =
    document
      .getElementById(
        'modalCuerpo'
      )
      .value;

  /*
   * Nos aseguramos de que exista el documento
   * operacional del servicio.
   */
  const ref =
    await asegurarDocumentoServicioContador(
      destino,
      actividad
    );

  const guardadoEn =
    new Date().toISOString();

  /*
   * =====================================================
   * FOTOGRAFÍA COMPLETA
   * =====================================================
   *
   * Esta estructura contiene todos los grupos,
   * sistema de pagos, resumen y snapshot logístico.
   *
   * IMPORTANTE:
   * Ya NO se insertará repetidamente en cada fecha.
   */
  const verificacionGuardada = {
    ...ultimaVerificacionPagos,

    comentario,

    usuario:
      auth.currentUser?.email ||
      '',

    guardadoEn,

    snapshotLogistico:
      ultimaVerificacionPagos
        .snapshotLogistico || {
        destino,
        actividad,

        fechas:
          reservaActualSnapshot.fechas ||
          [],

        resumenLogistico:
          reservaActualSnapshot
            .resumenLogistico ||
          {}
      }
  };

  /*
   * =====================================================
   * GUARDAR HISTORIAL EN DOCUMENTO INDEPENDIENTE
   * =====================================================
   *
   * Una verificación = un documento.
   */
  const verificacionSeparada =
    await guardarVerificacionPagosSeparada(
      ref,
      verificacionGuardada
    );

  const payload = {};

  fechasSnapshot.forEach(
    datosFecha => {
      const fecha =
        datosFecha.fecha;

      const totalEnviado =
        Number(
          datosFecha.totalPax || 0
        );

      if (
        !fecha ||
        totalEnviado <= 0
      ) {
        return;
      }

      payload[
        `reservas.${fecha}.estado`
      ] =
        resumen.estadoGeneral === 'OK'
          ? 'VERIFICADA'
          : 'PENDIENTE_VERIFICADA';

      payload[
        `reservas.${fecha}.cuerpo`
      ] = cuerpo;

      payload[
        `reservas.${fecha}.totalEnviado`
      ] = totalEnviado;

      /*
       * =================================================
       * NUEVA REFERENCIA LIVIANA
       * =================================================
       */
      payload[
        `reservas.${fecha}.verificacionPagosId`
      ] =
        verificacionSeparada.id;

      payload[
        `reservas.${fecha}.verificacionPagosGuardadaEn`
      ] =
        verificacionSeparada.guardadoEn;

      /*
       * Eliminamos la antigua fotografía completa
       * solamente si existía.
       *
       * Esto achica progresivamente el documento.
       */
      payload[
        `reservas.${fecha}.verificacionPagos`
      ] =
        deleteField();

      payload[
        `reservas.${fecha}.updatedAt`
      ] =
        serverTimestamp();
    }
  );

  if (!Object.keys(payload).length) {
    alert(
      'No hay fechas con PAX para guardar esta verificación.'
    );
    return;
  }

  /*
   * Esta escritura ahora contiene solamente información
   * liviana por fecha.
   */
  await updateDoc(
    ref,
    payload
  );

  document.getElementById(
    'modalGuardarVerificacionPagos'
  ).style.display = 'none';

  alert(
    'Verificación guardada como historial de la reserva.'
  );
}
