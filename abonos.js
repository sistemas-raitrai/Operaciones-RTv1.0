import { app, db } from './firebase-init.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-functions.js';

import {
  collection,
  doc,
  getDoc,
  getDocs, query, where,
  setDoc,
  updateDoc,
  addDoc,
  writeBatch,
  runTransaction,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-firestore.js';

import {
  getAuth,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-auth.js';

import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL
} from 'https://www.gstatic.com/firebasejs/11.7.3/firebase-storage.js';

const auth = getAuth(app);
const storage = getStorage(app);

const EDITAR_ABONO_DESDE_FINANZAS = new URLSearchParams(location.search).get('editar');
const ES_VISTA_MOVIL = !EDITAR_ABONO_DESDE_FINANZAS &&
  document.documentElement.classList.contains(
    'abonos-mobile'
  );

const RUTA_ABONOS = 'AbonosOperaciones';
const RUTA_SERVICIOS_ANO = 'ServiciosPorAno';
const RUTA_GRUPOS = 'grupos';
const RUTA_HOTELES = 'hoteles';
const RUTA_HOTEL_ASSIGNMENTS = 'hotelAssignments';
const RUTA_HOTEL_ABONOS = 'FinanzasHotelesAbonos';
const RUTA_PROVEEDORES_PAGO = 'ProveedoresPago';
const RUTA_CONFIG_FINANZAS = 'ConfiguracionFinanzas';
const DOC_CONFIG_SOLICITUD = 'solicitudPago';
const RUTA_CONTADORES_ABONOS = 'ContadoresAbonos';

const MONEDAS = [
  'CLP',
  'USD',
  'BRL',
  'ARS',
  'EUR'
];

let SERVICIOS = [];
let HOTELES = [];
let ASIGNACIONES = [];
let GRUPOS = [];
let ABONOS = [];

let abonoEditandoId = null;
let comprobanteActualURL = '';

let ARCHIVOS_ACTUALES = [];
let ARCHIVOS_NUEVOS_CONFIG = [];

let ABONO_SOLICITUD_ACTUAL = null;

let ENTIDAD_SELECCIONADA = null;
let LIMITE_ABONOS = 10;
let ULTIMO_ABONO_GUARDADO = null;
let MOSTRAR_ARCHIVADOS = false;

const el = id => document.getElementById(id);

function getTipoSeleccionado() {
  return document.querySelector('input[name="abTipo"]:checked')?.value || 'actividad';
}

const TIPO_CAJA_COORDINADOR = 'caja_coordinador';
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
let cajaEditada = null;
let gruposCaja = [];
let coordinadoresCaja = [];
let cargaCaja = 0;

function esCajaCoordinador(abono) {
  return (abono ? abono.tipo : getTipoSeleccionado()) === TIPO_CAJA_COORDINADOR;
}

function opcionesCaja(select, placeholder, filas) {
  select.replaceChildren(new Option(placeholder, ''),
    ...filas.map(([label, value]) => new Option(label, value)));
}

async function cargarSelectoresCaja() {
  const secuencia = ++cargaCaja;
  const ano = el('abAno').value;
  const coordinador = el('abCajaCoordinador');
  const grupo = el('abCajaGrupo');
  const estado = el('abCajaEstado');
  gruposCaja = [];
  coordinadoresCaja = [];
  el('abDestino').replaceChildren();
  opcionesCaja(coordinador, 'Selecciona un coordinador', []);
  opcionesCaja(grupo, 'Selecciona un grupo', []);
  if (cajaEditada) {
    const { coordinadorId, coordinadorNombre, grupoId, numeroNegocio } = cajaEditada.cajaCoordinador;
    coordinador.add(new Option(coordinadorNombre, coordinadorId, true, true));
    grupo.add(new Option(numeroNegocio, grupoId, true, true));
    el('abDestino').add(new Option(cajaEditada.destino, cajaEditada.destino));
    estado.textContent = '';
    return;
  }
  if (!ano) return;
  estado.textContent = 'Cargando coordinadores y grupos…';
  try {
    const [personas, viajes] = await Promise.all([
      getDocs(collection(db, 'coordinadores')),
      getDocs(query(collection(db, 'coordinacion_grupos_resumen'),
        where('anoViaje', 'in', [Number(ano), ano])))
    ]);
    if (secuencia !== cargaCaja || !esCajaCoordinador()) return;
    coordinadoresCaja = personas.docs.map(d => ({ nombre: d.data().nombre, id: d.id }))
      .filter(c => c.id !== '_borradores' && c.nombre)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    gruposCaja = viajes.docs.map(d => ({ ...d.data(), id: d.id }))
      .filter(g => String(g.numeroNegocio ?? '').trim() && (g.destino || g.destinoPrincipal))
      .sort((a, b) => String(a.numeroNegocio).localeCompare(String(b.numeroNegocio), 'es', { numeric: true }));
    opcionesCaja(coordinador, 'Selecciona un coordinador',
      coordinadoresCaja.map(c => [c.nombre, c.id]));
    opcionesCaja(grupo, 'Selecciona un grupo', gruposCaja.map(g => [
      [g.numeroNegocio, g.nombreGrupo || g.colegio || g.nombre || g.destino || g.destinoPrincipal]
        .filter(Boolean).join(' · '), g.id
    ]));
    estado.textContent = coordinadoresCaja.length && gruposCaja.length
      ? '' : 'No se encontraron coordinadores o grupos con número de negocio para este año.';
  } catch (error) {
    if (secuencia === cargaCaja && esCajaCoordinador()) {
      estado.textContent = 'No se pudieron cargar los coordinadores o viajes. Revisa el acceso y vuelve a seleccionar el año.';
      console.warn(error);
    }
  }
}

function sincronizarGrupoCaja() {
  const grupo = gruposCaja.find(g => g.id === el('abCajaGrupo').value);
  const destino = grupo ? (grupo.destino || grupo.destinoPrincipal) : '';
  el('abDestino').replaceChildren(new Option(destino, destino));
  const referencia = el('abReferencia');
  const sugerencia = grupo ? `GASTOS GRUPOS ${grupo.numeroNegocio}` : '';
  if (!referencia.value || referencia.value === referencia.dataset.glosaCaja) {
    referencia.value = sugerencia;
  }
  referencia.dataset.glosaCaja = sugerencia;
}

function datosBancariosCaja(perfil = {}) {
  const texto = String(perfil.datosTransferir || '').trim();
  const legado = /^BANCO:\s*([^|\n]+?)\s*\|\s*TIPO DE CUENTA:\s*([^|\n]+?)\s*\|\s*N[ÚU]MERO DE CUENTA:\s*([^|\n]+?)\s*$/i.exec(texto);
  const bancoFicha = String(perfil.banco || '').trim();
  const cuentaFicha = String(perfil.numeroCuenta || '').trim();
  const usarLegado = !bancoFicha && !cuentaFicha && legado;
  const banco = usarLegado ? legado[1].trim() : bancoFicha;
  const clave = valor => norm(valor).replace(/[_\s]+/g, ' ');
  const codigoBanco = [...BANCOS_CAJA].find(([, nombre]) => clave(nombre) === clave(banco))?.[0] || '';
  return {
    banco,
    codigoBanco,
    cuentaDestino: limpiarIdentificadorPago(usarLegado ? legado[3] : cuentaFicha),
    rutBeneficiario: limpiarIdentificadorPago(perfil.rut).toUpperCase()
  };
}

function actualizarAvisoBancoCaja() {
  const selector = el('spBancoCaja');
  const aviso = el('spBancoCajaAviso');
  el('spCodigoBanco').value = selector.value;
  aviso.classList.toggle('hidden', Boolean(selector.value));
}

function validarEjecucionCaja(abono, solicitud = abono.solicitudPago || {}) {
  if (!esCajaCoordinador(abono)) return '';
  if (!BANCOS_CAJA.has(solicitud.codigoBanco)) return 'Confirma el banco del coordinador en la solicitud.';
  if (Number(solicitud.montoTotal) !== Number(abono.monto)) return 'Guarda la solicitud con el monto actualizado del abono.';
  if (normalizarMoneda(solicitud.moneda) !== normalizarMoneda(abono.moneda)) {
    return 'Guarda la solicitud con la moneda actualizada del abono.';
  }
  return validarSolicitudPago(solicitud);
}

function limpiarIdentificadorPago(valor) {
  return String(valor ?? '').replace(/[.\s\p{Dash_Punctuation}]/gu, '');
}

function slug(valor = '') {
  return String(valor || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function norm(valor = '') {
  return String(valor || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .trim();
}

function normalizarMoneda(moneda = 'CLP') {
  const m =
    norm(moneda);

  if (
    ['USD', 'US$', 'DOLAR', 'DOLLAR']
      .includes(m)
  ) {
    return 'USD';
  }

  if (
    ['BRL', 'R$', 'REAL', 'REALES']
      .includes(m)
  ) {
    return 'BRL';
  }

  if (
    [
      'ARS',
      'AR$',
      'PESO ARGENTINO',
      'PESOS ARGENTINOS'
    ].includes(m)
  ) {
    return 'ARS';
  }

  if (
    ['EUR', 'EURO', 'EUROS']
      .includes(m)
  ) {
    return 'EUR';
  }

  return 'CLP';
}

function obtenerFechaLocalPartes(fecha = new Date()) {
  const ano = fecha.getFullYear();

  const mes = String(
    fecha.getMonth() + 1
  ).padStart(2, '0');

  const dia = String(
    fecha.getDate()
  ).padStart(2, '0');

  return {
    ano,
    mes,
    dia,

    fechaISO:
      `${ano}-${mes}-${dia}`,

    codigoAAMMDD:
      `${String(ano).slice(-2)}${mes}${dia}`
  };
}

function nowISODate() {
  return obtenerFechaLocalPartes()
    .fechaISO;
}

async function reservarIdRegistroAbono() {
  const fecha =
    obtenerFechaLocalPartes();

  const refContador = doc(
    db,
    RUTA_CONTADORES_ABONOS,
    fecha.codigoAAMMDD
  );

  const resultado =
    await runTransaction(
      db,
      async transaction => {
        const snap =
          await transaction.get(
            refContador
          );

        const ultimoNumero =
          snap.exists()
            ? Number(
                snap.data()?.ultimoNumero ||
                0
              )
            : 0;

        const correlativo =
          ultimoNumero + 1;

        transaction.set(
          refContador,
          {
            fechaIngresoContable:
              fecha.fechaISO,

            codigoFecha:
              fecha.codigoAAMMDD,

            ultimoNumero:
              correlativo,

            updatedAt:
              serverTimestamp(),

            updatedByEmail:
              (
                auth.currentUser?.email ||
                ''
              ).toLowerCase()
          },
          {
            merge: true
          }
        );

        return {
          correlativo,

          idRegistro:
            `RT${String(correlativo).padStart(3, '0')}-${fecha.codigoAAMMDD}`,

          fechaIngresoContable:
            fecha.fechaISO,

          fechaIngresoContableCodigo:
            fecha.codigoAAMMDD
        };
      }
    );

  return resultado;
}

function getAnoComercialActual() {
  const hoy = new Date();
  const anoCalendario = hoy.getFullYear();
  const mes = hoy.getMonth() + 1;

  // Del 1 de marzo al último día de febrero siguiente.
  return mes >= 3
    ? String(anoCalendario)
    : String(anoCalendario - 1);
}

function esVistaMovil() {
  return ES_VISTA_MOVIL;
}

function fmtNumero(valor) {
  return Number(valor || 0).toLocaleString('es-CL', {
    maximumFractionDigits: 2
  });
}

function formatTimestamp(valor) {
  if (!valor) return '—';

  try {
    const fecha = typeof valor.toDate === 'function'
      ? valor.toDate()
      : new Date(valor);

    if (Number.isNaN(fecha.getTime())) return '—';

    return fecha.toLocaleString('es-CL');
  } catch (_) {
    return '—';
  }
}

function escapeHTML(valor = '') {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function normalizarTipoDocumento(tipo = '') {
  const valor = norm(tipo);

  if (valor === 'FACTURA') return 'FACTURA';
  if (valor === 'BOLETA') return 'BOLETA';
  if (valor === 'COMPROBANTE') return 'COMPROBANTE';

  return 'OTRO';
}

function obtenerArchivosAbono(abono = {}) {
  const archivos = Array.isArray(abono.archivos)
    ? abono.archivos
        .filter(archivo => archivo?.url)
        .map(archivo => ({
          ...archivo,

          tipoDocumento:
            normalizarTipoDocumento(
              archivo.tipoDocumento ||
              archivo.tipo ||
              'OTRO'
            )
        }))
    : [];

  if (archivos.length) {
    return archivos;
  }

  if (abono.comprobanteURL) {
    return [
      {
        nombre: 'Comprobante anterior',
        url: abono.comprobanteURL,
        tipoDocumento: 'COMPROBANTE',
        legado: true
      }
    ];
  }

  return [];
}

function sincronizarArchivosNuevos() {
  const files = [
    ...(el('abComprobantes')?.files || [])
  ];

  ARCHIVOS_NUEVOS_CONFIG =
    files.map((file, index) => {
      const anterior =
        ARCHIVOS_NUEVOS_CONFIG[index];

      return {
        file,

        tipoDocumento:
          anterior?.tipoDocumento ||
          'COMPROBANTE',

        numeroDocumento:
          anterior?.numeroDocumento ||
          ''
      };
    });
}

function cambiarTipoDocumentoNuevo(
  index,
  tipoDocumento
) {
  if (!ARCHIVOS_NUEVOS_CONFIG[index]) {
    return;
  }

  ARCHIVOS_NUEVOS_CONFIG[index].tipoDocumento =
    normalizarTipoDocumento(
      tipoDocumento
    );

  actualizarEstadoFacturaPorDocumentos();
}

function cambiarNumeroDocumentoNuevo(
  index,
  numeroDocumento
) {
  if (!ARCHIVOS_NUEVOS_CONFIG[index]) {
    return;
  }

  ARCHIVOS_NUEVOS_CONFIG[index]
    .numeroDocumento =
      limpiarIdentificadorPago(numeroDocumento);
}

function pintarArchivosFormulario() {
  sincronizarArchivosNuevos();

  const contenedor =
    el('abArchivosLista');

  if (!contenedor) {
    return;
  }

  const existentesHTML =
    ARCHIVOS_ACTUALES.map(
      (archivo, index) => {
        const tipo =
          normalizarTipoDocumento(
            archivo.tipoDocumento
          );

        const numero =
          String(
            archivo.numeroDocumento ||
            ''
          ).trim();

        return `
          <div class="archivo-item">
            <a
              href="${escapeHTML(archivo.url || '')}"
              target="_blank"
              rel="noopener"
            >
              ${escapeHTML(
                archivo.nombre ||
                `Archivo ${index + 1}`
              )}
            </a>

            <strong>
              ${escapeHTML(tipo)}
            </strong>

            <span class="numero-documento-existente">
              ${
                numero
                  ? `N.º ${escapeHTML(numero)}`
                  : 'SIN N.º'
              }
            </span>
          </div>
        `;
      }
    ).join('');

  const nuevosHTML =
    ARCHIVOS_NUEVOS_CONFIG.map(
      (config, index) => `
        <div class="archivo-item nuevo">
          <span>
            ${escapeHTML(config.file.name)}
          </span>

          <select
            class="tipo-documento-nuevo"
            data-index="${index}"
          >
            <option
              value="FACTURA"
              ${
                config.tipoDocumento ===
                'FACTURA'
                  ? 'selected'
                  : ''
              }
            >
              Factura
            </option>

            <option
              value="BOLETA"
              ${
                config.tipoDocumento ===
                'BOLETA'
                  ? 'selected'
                  : ''
              }
            >
              Boleta
            </option>

            <option
              value="COMPROBANTE"
              ${
                config.tipoDocumento ===
                'COMPROBANTE'
                  ? 'selected'
                  : ''
              }
            >
              Comprobante
            </option>

            <option
              value="OTRO"
              ${
                config.tipoDocumento ===
                'OTRO'
                  ? 'selected'
                  : ''
              }
            >
              Otro
            </option>
          </select>

          <input
            class="numero-documento"
            data-index="${index}"
            type="text"
            value="${escapeHTML(
              config.numeroDocumento || ''
            )}"
            placeholder="N.º documento"
          />
        </div>
      `
    ).join('');

  contenedor.innerHTML =
    existentesHTML ||
    nuevosHTML
      ? `${existentesHTML}${nuevosHTML}`
      : `
        <span class="form-state">
          Sin archivos adjuntos.
        </span>
      `;

  contenedor
    .querySelectorAll(
      '.tipo-documento-nuevo'
    )
    .forEach(select => {
      select.addEventListener(
        'change',
        event => {
          cambiarTipoDocumentoNuevo(
            Number(
              event.target.dataset.index
            ),
            event.target.value
          );
        }
      );
    });

  contenedor
    .querySelectorAll(
      '.numero-documento'
    )
    .forEach(input => {
      input.addEventListener('change', () => {
        input.value = limpiarIdentificadorPago(input.value);
      });
      input.addEventListener(
        'input',
        event => {
          cambiarNumeroDocumentoNuevo(
            Number(
              event.target.dataset.index
            ),
            event.target.value
          );
        }
      );
    });
}

function tieneDocumentoTributarioAbono(archivos = []) {
  return archivos.some(archivo =>
    ['FACTURA', 'BOLETA'].includes(
      normalizarTipoDocumento(
        archivo.tipoDocumento || archivo.tipo
      )
    )
  );
}

function obtenerEstadoFacturaAbono(abono = {}) {
  const noAplica =
    abono.estadoFactura === 'NO_APLICA' ||
    (!abono.estadoFactura && abono.facturaNoAplica);

  if (noAplica) {
    return 'NO_APLICA';
  }

  return tieneDocumentoTributarioAbono(obtenerArchivosAbono(abono))
    ? 'COMPLETA'
    : 'PENDIENTE';
}

function etiquetaEstadoFacturaAbono(abono) {
  const etiquetas = {
    PENDIENTE: 'Pendiente',
    COMPLETA: 'Recibida',
    NO_APLICA: 'No aplica'
  };

  return etiquetas[obtenerEstadoFacturaAbono(abono)];
}

function actualizarEstadoFacturaPorDocumentos() {
  const selector = el('abEstadoFactura');

  if (!selector || selector.value === 'NO_APLICA') {
    return;
  }

  const archivos = [
    ...ARCHIVOS_ACTUALES,
    ...ARCHIVOS_NUEVOS_CONFIG
  ];

  selector.value = tieneDocumentoTributarioAbono(archivos)
    ? 'COMPLETA'
    : 'PENDIENTE';
}

function normalizarNombreHotel(nombre = '') {
  return norm(nombre).replace(/\s+/g, ' ');
}

function hotelKeyNormalizado(nombre = '') {
  return slug(normalizarNombreHotel(nombre));
}

function hotelFinKey({ ano, destino, hotelKey }) {
  return `${ano}__${slug(destino || '')}__${hotelKey || ''}`;
}

function estadoClase(estado = '') {
  return String(estado || 'REGISTRADO').toLowerCase();
}

function getAnoGrupo(grupo = {}) {
  return String(
    grupo.anoViaje ||
    grupo.anio ||
    grupo.year ||
    new Date().getFullYear()
  );
}

function getDestinoServicio(servicio = {}) {
  return servicio.destino ||
    servicio.DESTINO ||
    servicio.ciudad ||
    servicio.CIUDAD ||
    '';
}

function getNombreServicio(servicio = {}) {
  return servicio.servicio ||
    servicio.nombre ||
    servicio.actividad ||
    servicio.id ||
    '';
}

function getNombreProveedor(servicio = {}) {
  return servicio.proveedor ||
    servicio.nombreProveedor ||
    '(sin proveedor)';
}

function getDestinoHotel(hotel = {}, asignacion = {}, grupo = {}) {
  return grupo.destino ||
    hotel.destino ||
    asignacion.destino ||
    '';
}

function setEstadoFormulario(texto = '', esError = false) {
  const estado = el('formEstado');

  if (!estado) {
    return;
  }

  estado.textContent = texto;
  estado.style.color = esError
    ? '#b91c1c'
    : '#166534';
}

function abrirModalAbono() {
  const modal = el('abonoModal');

  if (!modal) {
    console.error('No se encontró #abonoModal');
    return;
  }

  modal.classList.add('open');

  if (!ES_VISTA_MOVIL) {
    document.body.style.overflow = 'hidden';
  } else {
    document.body.style.overflow = '';
  }
}

function cerrarModalAbono({
  limpiar = true,
  forzar = false
} = {}) {
  const modal = el('abonoModal');

  if (!modal) {
    return;
  }

  /*
   * En móvil el formulario es la página principal.
   * No se cierra salvo que se indique forzar=true.
   */
  if (ES_VISTA_MOVIL && !forzar) {
    if (limpiar) {
      limpiarFormulario();
    }

    return;
  }

  modal.classList.remove('open');
  document.body.style.overflow = '';

  el('abResultadosBusqueda')
    ?.classList.add('hidden');

  if (limpiar) {
    limpiarFormulario();
  }
}

async function cargarGrupos() {
  const snap = await getDocs(collection(db, RUTA_GRUPOS));
  GRUPOS = snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function cargarServicios() {
  SERVICIOS = [];

  const anos = new Set(GRUPOS.map(getAnoGrupo).filter(Boolean));
  const actual = new Date().getFullYear();

  anos.add(String(actual - 1));
  anos.add(String(actual));
  anos.add(String(actual + 1));
  anos.add(String(actual + 2));

  for (const ano of anos) {
    try {
      const snapDestinos = await getDocs(
        collection(db, RUTA_SERVICIOS_ANO, String(ano), 'Destinos')
      );

      for (const destinoDoc of snapDestinos.docs) {
        const destinoId = destinoDoc.id;

        try {
          const snapServicios = await getDocs(
            collection(
              db,
              RUTA_SERVICIOS_ANO,
              String(ano),
              'Destinos',
              destinoId,
              'Listado'
            )
          );

          snapServicios.docs.forEach(servicioDoc => {
            SERVICIOS.push({
              id: servicioDoc.id,
              ano: String(ano),
              destino: destinoId,
              ...servicioDoc.data()
            });
          });
        } catch (error) {
          console.warn('No se pudieron leer servicios de', ano, destinoId, error);
        }
      }
    } catch (_) {
      // El año puede no existir todavía.
    }
  }
}

async function cargarHoteles() {
  const [snapHoteles, snapAsignaciones] = await Promise.all([
    getDocs(collection(db, RUTA_HOTELES)),
    getDocs(collection(db, RUTA_HOTEL_ASSIGNMENTS))
  ]);

  HOTELES = snapHoteles.docs.map(d => ({ id: d.id, ...d.data() }));
  ASIGNACIONES = snapAsignaciones.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function cargarAbonos() {
  const snap = await getDocs(
    collection(
      db,
      RUTA_ABONOS
    )
  );

  const prioridadEstado = {
    SOLICITADO: 1,
    EXPORTADO: 2,
    NO_SOLICITADO: 3,
    FINALIZADO: 4,
    PAGADO: 4,
    ANULADO: 5
  };

  ABONOS = snap.docs
    .map(documento => ({
      id: documento.id,
      ...documento.data()
    }))
    .sort((a, b) => {
      const estadoA =
        norm(
          a.estadoSolicitudPago ||
          'NO_SOLICITADO'
        );

      const estadoB =
        norm(
          b.estadoSolicitudPago ||
          'NO_SOLICITADO'
        );

      const prioridadA =
        prioridadEstado[estadoA] ||
        99;

      const prioridadB =
        prioridadEstado[estadoB] ||
        99;

      if (
        prioridadA !== prioridadB
      ) {
        return prioridadA - prioridadB;
      }

      const fechaA =
        a.createdAt?.toMillis?.() ||
        a.fechaRegistro?.toMillis?.() ||
        0;

      const fechaB =
        b.createdAt?.toMillis?.() ||
        b.fechaRegistro?.toMillis?.() ||
        0;

      return fechaB - fechaA;
    });
}

function construirCatalogoHoteles() {
  const mapaHoteles = new Map(HOTELES.map(h => [String(h.id), h]));
  const resultados = new Map();

  for (const asg of ASIGNACIONES) {
    const grupoRef = asg.grupoId || asg.numeroNegocio || asg.idGrupo || '';

    const grupo = GRUPOS.find(g =>
      String(g.id || '') === String(grupoRef) ||
      String(g.numeroNegocio || '') === String(grupoRef)
    ) || {};

    const hotel = mapaHoteles.get(String(asg.hotelId || '')) || {};

    const nombre = hotel.nombre ||
      asg.hotelNombre ||
      asg.hotel ||
      asg.hotelId ||
      '(hotel)';

    const ano = String(
      hotel.anoViaje ||
      asg.anoViaje ||
      getAnoGrupo(grupo)
    );

    const destino = getDestinoHotel(hotel, asg, grupo);
    const hotelKey = hotelKeyNormalizado(nombre);

    const key = `${ano}|${norm(destino)}|${hotelKey}`;

    if (!resultados.has(key)) {
      resultados.set(key, {
        ano,
        destino,
        hotelId: hotel.id || asg.hotelId || '',
        hotelKey,
        nombre: normalizarNombreHotel(nombre),
        moneda: normalizarMoneda(
          hotel.moneda || asg.moneda || 'CLP'
        )
      });
    }
  }

  for (const hotel of HOTELES) {
    const nombre = hotel.nombre || hotel.hotel || hotel.id;
    const ano = String(hotel.anoViaje || hotel.anio || new Date().getFullYear());
    const destino = hotel.destino || hotel.ciudad || '';
    const hotelKey = hotelKeyNormalizado(nombre);
    const key = `${ano}|${norm(destino)}|${hotelKey}`;

    if (!resultados.has(key)) {
      resultados.set(key, {
        ano,
        destino,
        hotelId: hotel.id,
        hotelKey,
        nombre: normalizarNombreHotel(nombre),
        moneda: normalizarMoneda(hotel.moneda || 'CLP')
      });
    }
  }

  return [...resultados.values()];
}

function obtenerAnosDisponibles() {
  const anos = new Set();

  SERVICIOS.forEach(s => anos.add(String(s.ano)));
  construirCatalogoHoteles().forEach(h => anos.add(String(h.ano)));
  GRUPOS.forEach(g => anos.add(getAnoGrupo(g)));
  ABONOS.forEach(a => anos.add(String(a.ano || '')));

  const actual = new Date().getFullYear();
  anos.add(String(actual));
  anos.add(String(actual + 1));

  return [...anos]
    .filter(Boolean)
    .sort((a, b) => Number(a) - Number(b));
}

function poblarAnos() {
  const anos = obtenerAnosDisponibles();
  const anoComercial = getAnoComercialActual();

  if (!anos.includes(anoComercial)) {
    anos.push(anoComercial);
    anos.sort((a, b) => Number(a) - Number(b));
  }

  el('abAno').innerHTML = anos
    .map(ano => `
      <option value="${escapeHTML(ano)}">
        ${escapeHTML(ano)}
      </option>
    `)
    .join('');

  el('abAno').value = anoComercial;

  el('filtroAno').innerHTML = `
    <option value="">Todos los años</option>

    ${anos
      .map(ano => `
        <option value="${escapeHTML(ano)}">
          ${escapeHTML(ano)}
        </option>
      `)
      .join('')}
  `;

  el('filtroAno').value = anoComercial;
}

function obtenerDestinosFormulario() {
  const tipo = getTipoSeleccionado();
  const ano = el('abAno').value;
  const destinos = new Set();

  if (tipo === 'actividad') {
    SERVICIOS
      .filter(servicio =>
        String(servicio.ano) === String(ano)
      )
      .forEach(servicio => {
        const destino = getDestinoServicio(servicio);

        if (destino) {
          destinos.add(destino);
        }
      });
  }

  if (tipo === 'hotel') {
    construirCatalogoHoteles()
      .filter(hotel =>
        String(hotel.ano) === String(ano)
      )
      .forEach(hotel => {
        if (hotel.destino) {
          destinos.add(hotel.destino);
        }
      });
  }

  if (tipo === 'otro') {
    SERVICIOS
      .filter(servicio =>
        String(servicio.ano) === String(ano)
      )
      .forEach(servicio => {
        const destino = getDestinoServicio(servicio);

        if (destino) {
          destinos.add(destino);
        }
      });

    construirCatalogoHoteles()
      .filter(hotel =>
        String(hotel.ano) === String(ano)
      )
      .forEach(hotel => {
        if (hotel.destino) {
          destinos.add(hotel.destino);
        }
      });

    destinos.add('OTRO');
  }

  return [...destinos]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'es'));
}

function poblarDestinosFormulario({
  conservarDestino = true,
  conservarSeleccion = false
} = {}) {
  const valorAnterior = conservarDestino
    ? el('abDestino').value
    : '';

  const destinos = obtenerDestinosFormulario();

  el('abDestino').innerHTML = destinos
    .map(destino => `
      <option value="${escapeHTML(destino)}">
        ${escapeHTML(destino)}
      </option>
    `)
    .join('');

  if (
    valorAnterior &&
    destinos.some(destino => norm(destino) === norm(valorAnterior))
  ) {
    const destinoEncontrado = destinos.find(
      destino => norm(destino) === norm(valorAnterior)
    );

    el('abDestino').value = destinoEncontrado;
  }

  if (!conservarSeleccion) {
    limpiarSeleccionEntidad();
  }

  actualizarVistaTipo();
  if (esCajaCoordinador()) void cargarSelectoresCaja();
}

function limpiarSeleccionEntidad() {
  ENTIDAD_SELECCIONADA = null;

  if (!abonoEditandoId) {
    establecerMonedaAbonoNuevo('');
  }

  el('abBuscarEntidad').value = '';
  el('abResultadosBusqueda').innerHTML = '';
  el('abResultadosBusqueda').classList.add('hidden');
  el('abSeleccionWrap').classList.add('hidden');

  el('selTipo').textContent = '—';
  el('selProveedorHotel').textContent = '—';
  el('selServicio').textContent = '—';
  el('selDestino').textContent = '—';
  el('selMoneda').textContent = '—';
}

function actualizarVistaTipo() {
  const tipo = getTipoSeleccionado();
  const esOtro = tipo === 'otro';
  const esCaja = esCajaCoordinador();
  el('abCajaCampos').classList.toggle('hidden', !esCaja);
  el('abAplicacionWrap').classList.toggle('hidden', esCaja);
  el('abCoberturaPax')?.classList.toggle('hidden', esCaja);
  el('abEstadoFactura').disabled = esCaja;
  el('abDestino').disabled = esCaja;
  el('abFormaPago').disabled = esCaja;
  if (esCaja) {
    el('abEstadoFactura').value = 'NO_APLICA';
    el('abFormaPago').value = 'transferencia';
  }
  el('abCajaCoordinador').disabled = Boolean(cajaEditada);
  el('abCajaGrupo').disabled = Boolean(cajaEditada);

  el('busquedaCatalogoWrap').classList.toggle(
    'hidden',
    esOtro || esCaja
  );

  el('otroManualWrap').classList.toggle(
    'hidden',
    !esOtro
  );

  if (esOtro) {
    limpiarSeleccionEntidad();
    refrescarOtros();
    void cargarGastosOtros();
  }
}

function obtenerResultadosBusqueda(texto = '') {
  const tipo = getTipoSeleccionado();
  const ano = el('abAno').value;
  const destino = el('abDestino').value;
  const termino = norm(texto);

  if (!termino || termino.length < 2) {
    return [];
  }

  if (tipo === 'actividad') {
    return SERVICIOS
      .filter(servicio => {
        if (String(servicio.ano) !== String(ano)) {
          return false;
        }

        if (
          destino &&
          norm(getDestinoServicio(servicio)) !== norm(destino)
        ) {
          return false;
        }

        const proveedor = getNombreProveedor(servicio);
        const nombreServicio = getNombreServicio(servicio);

        const bolsaBusqueda = norm([
          proveedor,
          nombreServicio,
          getDestinoServicio(servicio)
        ].join(' '));

        return bolsaBusqueda.includes(termino);
      })
      .map(servicio => ({
        tipo: 'actividad',

        ano: String(servicio.ano),
        destino: getDestinoServicio(servicio),

        proveedorId: slug(getNombreProveedor(servicio)),
        proveedorNombre: getNombreProveedor(servicio),

        servicioId: servicio.id,
        servicioNombre: getNombreServicio(servicio),

        hotelId: '',
        hotelKey: '',
        hotelNombre: '',

        moneda: monedaAplicacionAbono(
          servicio.moneda || servicio.MONEDA
        )
      }))
      .sort((a, b) => {
        const porProveedor = a.proveedorNombre.localeCompare(
          b.proveedorNombre,
          'es'
        );

        if (porProveedor !== 0) {
          return porProveedor;
        }

        return a.servicioNombre.localeCompare(
          b.servicioNombre,
          'es'
        );
      })
      .slice(0, 40);
  }

  if (tipo === 'hotel') {
    return construirCatalogoHoteles()
      .filter(hotel => {
        if (String(hotel.ano) !== String(ano)) {
          return false;
        }

        if (
          destino &&
          norm(hotel.destino) !== norm(destino)
        ) {
          return false;
        }

        const bolsaBusqueda = norm([
          hotel.nombre,
          hotel.destino
        ].join(' '));

        return bolsaBusqueda.includes(termino);
      })
      .map(hotel => ({
        tipo: 'hotel',

        ano: String(hotel.ano),
        destino: hotel.destino,

        proveedorId: '',
        proveedorNombre: '',

        servicioId: '',
        servicioNombre: 'ALOJAMIENTO',

        hotelId: hotel.hotelId || '',
        hotelKey: hotel.hotelKey,
        hotelNombre: hotel.nombre,

        moneda: normalizarMoneda(
          hotel.moneda ||
          'CLP'
        )
      }))
      .sort((a, b) =>
        a.hotelNombre.localeCompare(
          b.hotelNombre,
          'es'
        )
      )
      .slice(0, 40);
  }

  return [];
}

function pintarResultadosBusqueda(resultados = []) {
  const contenedor = el('abResultadosBusqueda');

  contenedor.innerHTML = '';

  if (!resultados.length) {
    contenedor.innerHTML = `
      <div class="search-result" style="cursor:default;">
        <strong>Sin resultados</strong>
        <small>
          Prueba escribiendo el proveedor, servicio, actividad o hotel.
        </small>
      </div>
    `;

    contenedor.classList.remove('hidden');
    return;
  }

  resultados.forEach(resultado => {
    const div = document.createElement('div');

    div.className = 'search-result';

    if (resultado.tipo === 'actividad') {
      div.innerHTML = `
        <strong>
          ${escapeHTML(resultado.servicioNombre)}
        </strong>

        <small>
          Proveedor: ${escapeHTML(resultado.proveedorNombre)}
          · Destino: ${escapeHTML(resultado.destino)}
          · ${escapeHTML(resultado.moneda)}
        </small>
      `;
    } else {
      div.innerHTML = `
        <strong>
          ${escapeHTML(resultado.hotelNombre)}
        </strong>

        <small>
          Hotel
          · Destino: ${escapeHTML(resultado.destino)}
          · ${escapeHTML(resultado.moneda)}
        </small>
      `;
    }

    div.addEventListener('click', () => {
      seleccionarEntidad(resultado);
    });

    contenedor.appendChild(div);
  });

  contenedor.classList.remove('hidden');
}

function seleccionarEntidad(resultado) {
  ENTIDAD_SELECCIONADA = { ...resultado };

  el('abResultadosBusqueda').classList.add('hidden');

  el('abBuscarEntidad').value = resultado.tipo === 'actividad'
    ? `${resultado.servicioNombre} — ${resultado.proveedorNombre}`
    : resultado.hotelNombre;

  el('selTipo').textContent = resultado.tipo === 'actividad'
    ? 'ACTIVIDAD'
    : 'HOTEL';

  el('selProveedorHotel').textContent = resultado.tipo === 'actividad'
    ? resultado.proveedorNombre
    : resultado.hotelNombre;

  el('selServicio').textContent = resultado.tipo === 'actividad'
    ? resultado.servicioNombre
    : 'ALOJAMIENTO';

  el('selDestino').textContent =
    resultado.destino || el('abDestino').value || '—';

  el('selMoneda').textContent = resultado.moneda || 'Por configurar';
  el('abSeleccionWrap').classList.remove('hidden');

  if (abonoEditandoId) {
    return;
  }

  if (resultado.tipo === 'hotel') {
    establecerMonedaAbonoNuevo('');
    cargarMonedaHotelAbonoNuevo(ENTIDAD_SELECCIONADA);
  } else {
    establecerMonedaAbonoNuevo(resultado.moneda);
  }
}

function establecerMonedaAbonoNuevo(moneda) {
  const codigo = monedaAplicacionAbono(moneda);

  el('abFinMoneda').value = codigo;
  el('abFinMoneda').disabled = Boolean(codigo);

  if (codigo) {
    el('abMoneda').value = codigo;
  }

  el('abFinModo').value = codigo
    ? 'MISMA_MONEDA'
    : 'PENDIENTE';

  el('abFinTC').value = '';
  el('abFinTCSentido').value = 'PAGO_A_DEUDA';
  el('abFinDetalle').value = '';

  actualizarAplicacionAbono();
}

async function cargarMonedaHotelAbonoNuevo(seleccion) {
  const ano = String(el('abAno').value);
  const hotelId = seleccion.hotelId;

  seleccion.cargandoMoneda = true;
  seleccion.errorMoneda = false;
  el('selMoneda').textContent = 'Consultando tarifa…';

  const sigueSeleccionado = () =>
    ENTIDAD_SELECCIONADA === seleccion &&
    !abonoEditandoId &&
    String(el('abAno').value) === ano;

  try {
    if (!hotelId || !ano) {
      throw new Error('Falta identificar el hotel o el año.');
    }

    const snap = await getDoc(
      doc(db, 'FinanzasHotelesTarifas', `${ano}__hotel__${hotelId}`)
    );

    if (!sigueSeleccionado()) return;

    const moneda = monedaAplicacionAbono(snap.data()?.moneda);

    seleccion.moneda = moneda;
    el('selMoneda').textContent = moneda || 'Por configurar';

    establecerMonedaAbonoNuevo(moneda);
  } catch (error) {
    if (!sigueSeleccionado()) return;

    seleccion.errorMoneda = true;
    el('selMoneda').textContent = 'Error al consultar';

    console.error('Error consultando la moneda del hotel:', error);

    setEstadoFormulario(
      'No se pudo consultar la moneda del hotel. Vuelve a seleccionarlo.',
      true
    );
  } finally {
    seleccion.cargandoMoneda = false;
  }
}

function cambiarTipoFormulario() {
  poblarDestinosFormulario({
    conservarDestino: true,
    conservarSeleccion: false
  });

  actualizarVistaTipo();
}

function poblarFiltrosGenerales() {
  const destinos = new Set();

  SERVICIOS.forEach(s => destinos.add(getDestinoServicio(s)));
  construirCatalogoHoteles().forEach(h => destinos.add(h.destino));
  ABONOS.forEach(a => destinos.add(a.destino));

  el('filtroDestino').innerHTML = `
    <option value="">Todos los destinos</option>
    ${[...destinos]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map(destino => `<option value="${escapeHTML(destino)}">${escapeHTML(destino)}</option>`)
      .join('')}
  `;
}

function validarFormulario() {
  const tipo = getTipoSeleccionado();
  const ano = el('abAno').value;
  const destino = el('abDestino').value;

  const fechaPago = el('abFechaPago').value;
  const moneda = normalizarMoneda(el('abMoneda').value);
  const monto = Number(el('abMonto').value || 0);
  const formaPago = el('abFormaPago').value;

  if (!ano) {
    return 'Debe seleccionar el año.';
  }

  if (!tipo) {
    return 'Debe indicar el tipo de abono.';
  }

  if (esCajaCoordinador() && !cajaEditada &&
      (!el('abCajaCoordinador').value || !el('abCajaGrupo').value)) {
    return 'Selecciona el coordinador y el grupo del viaje.';
  }

  if (!destino) {
    return 'Debe seleccionar el destino.';
  }

  if (
    (tipo === 'actividad' || tipo === 'hotel') &&
    !ENTIDAD_SELECCIONADA
  ) {
    return tipo === 'actividad'
      ? 'Debe buscar y seleccionar un proveedor o servicio.'
      : 'Debe buscar y seleccionar un hotel.';
  }

  if (tipo === 'actividad') {
    if (ENTIDAD_SELECCIONADA?.tipo !== 'actividad') {
      return 'La selección no corresponde a una actividad.';
    }

    if (!ENTIDAD_SELECCIONADA?.servicioId) {
      return 'Debe seleccionar el servicio o actividad.';
    }
  }

  if (tipo === 'hotel') {
    if (ENTIDAD_SELECCIONADA?.tipo !== 'hotel') {
      return 'La selección no corresponde a un hotel.';
    }

    if (!ENTIDAD_SELECCIONADA?.hotelKey) {
      return 'Debe seleccionar el hotel.';
    }
  }

  if (tipo === 'otro') {
    const destinatario =
      el('abOtroDestinatario').value.trim();

    const concepto =
      el('abOtroConcepto').value.trim();

    if (!destinatario) {
      return 'Debe indicar el proveedor o destinatario.';
    }

    if (!concepto) {
      return 'Debe indicar el concepto del abono.';
    }
  }

  if (!fechaPago) {
    return 'Debe indicar la fecha en que se realizó el pago.';
  }

  if (!MONEDAS.includes(moneda)) {
    return 'La moneda seleccionada no es válida.';
  }

  if (!(monto > 0)) {
    return 'El monto debe ser mayor que cero.';
  }

  if (!formaPago) {
    return 'Debe indicar la forma de pago.';
  }

  sincronizarArchivosNuevos();

  for (
    const configuracion
    of ARCHIVOS_NUEVOS_CONFIG
  ) {
    const tipo =
      normalizarTipoDocumento(
        configuracion.tipoDocumento
      );
  
    const numero =
      limpiarIdentificadorPago(configuracion.numeroDocumento);
  
    if (
      ['FACTURA', 'BOLETA', 'COMPROBANTE']
        .includes(tipo) &&
      !numero
    ) {
      return (
        `Debe indicar el número del documento ` +
        `${tipo}: ${configuracion.file.name}`
      );
    }
  }

  if (
    abonoEditandoId &&
    !el('abMotivoCambio').value.trim()
  ) {
    return 'Debe indicar el motivo del cambio.';
  }

  return '';
}

function obtenerEstadoFacturaFormulario() {
  const estado = el('abEstadoFactura').value;

  if (!['PENDIENTE', 'COMPLETA', 'NO_APLICA'].includes(estado)) {
    throw new Error('Selecciona un estado de factura válido.');
  }

  const archivos = [
    ...ARCHIVOS_ACTUALES,
    ...ARCHIVOS_NUEVOS_CONFIG
  ];

  if (
    estado === 'COMPLETA' &&
    !tieneDocumentoTributarioAbono(archivos)
  ) {
    throw new Error(
      'Adjunta una factura o boleta para marcarla como recibida.'
    );
  }

  return estado;
}

function prepararFormularioCoberturaPax() {
  if(el('abCoberturaEstado'))return;
  const base=el('abFinResumen');if(!base)return;
  const seccion=document.createElement('fieldset');seccion.id='abCoberturaPax';
  seccion.style.cssText='margin:16px 0;padding:14px;border:1px solid #d4dce5;border-radius:8px;background:#f8fafc';
  seccion.innerHTML=`<legend style="font-weight:bold">Pasajeros o cupos que cubre este pago</legend>
    <label for="abCoberturaEstado">Cobertura</label>
    <select id="abCoberturaEstado" style="width:100%;height:40px">
      <option value="PENDIENTE">Todavía no sé cuántos cubre</option>
      <option value="INFORMADA">Indicar la cantidad que cubre</option>
      <option value="NO_APLICA">Este pago no se registra como cobertura de pax</option>
    </select>
    <div id="abCoberturaCampos" hidden>
      <label for="abCoberturaCantidad">Cantidad cubierta por este abono</label>
      <input id="abCoberturaCantidad" type="number" min="0" step="1" style="width:100%;height:40px">
      <label for="abCoberturaUnidad">Unidad</label>
      <select id="abCoberturaUnidad" style="width:100%;height:40px"><option value="PAX">Pax / cupos de esta actividad</option><option value="PAX_NOCHE">Personas-noches del hotel</option></select>
      <p id="abCoberturaAyuda" style="font-size:13px;color:#475569"></p>
      <label for="abCoberturaNota">Detalle de la cobertura (opcional)</label>
      <textarea id="abCoberturaNota" rows="2" style="width:100%"></textarea>
    </div>
    <p style="font-size:13px;color:#475569">No modifica el dinero enviado ni los PAX operativos. La cobertura corresponde al servicio seleccionado; no se calcula dividiendo dinero por una tarifa.</p>`;
  const contenedor=base.closest('fieldset')||base.parentElement;contenedor.insertAdjacentElement('afterend',seccion);
  seccion.classList.toggle('hidden', esCajaCoordinador());
  el('abCoberturaEstado').addEventListener('change',actualizarFormularioCoberturaPax);
  el('abCoberturaUnidad').addEventListener('change',actualizarFormularioCoberturaPax);
}
function actualizarFormularioCoberturaPax() {
  if(!el('abCoberturaEstado'))return;
  const hotel=getTipoSeleccionado()==='hotel';
  el('abCoberturaCampos').hidden=el('abCoberturaEstado').value!=='INFORMADA';
  const unidad=el('abCoberturaUnidad');
  if(hotel)unidad.value='PAX_NOCHE';else unidad.value='PAX';
  unidad.disabled=true;
  el('abCoberturaAyuda').textContent=hotel
    ?'En hoteles se informa personas × noches. Ejemplo: 10 personas durante 3 noches = 30 personas-noches. No implica que se haya pagado la estadía completa de un grupo concreto.'
    :'Se informa la cantidad de pax/cupos cubierta en esta actividad. No suma pasajeros únicos de todo el viaje.';
}
function cargarFormularioCoberturaPax(abono) {
  prepararFormularioCoberturaPax();if(!el('abCoberturaEstado'))return;
  const c=abono?.coberturaPax||{};
  el('abCoberturaEstado').value=['INFORMADA','NO_APLICA'].includes(c.estado)?c.estado:'PENDIENTE';
  el('abCoberturaCantidad').value=c.cantidad??'';
  el('abCoberturaUnidad').value=c.unidad||(abono?.tipo==='hotel'?'PAX_NOCHE':'PAX');
  el('abCoberturaNota').value=c.detalle||'';actualizarFormularioCoberturaPax();
}
function leerCoberturaPaxAbono() {
  prepararFormularioCoberturaPax();
  const estado=el('abCoberturaEstado')?.value||'PENDIENTE';
  const tipo=getTipoSeleccionado();
  const unidad=tipo==='hotel'?'PAX_NOCHE':'PAX';
  const raw=el('abCoberturaCantidad')?.value.trim()||'';
  const cantidad=raw===''?null:Number(raw);
  if(estado==='INFORMADA'&&(cantidad===null||!Number.isInteger(cantidad)||cantidad<0))throw new Error('Indica una cantidad entera de pax/cupos cubierta por este pago, o déjala como pendiente.');
  if(estado==='INFORMADA'&&!['hotel','actividad'].includes(tipo))throw new Error('La cobertura requiere un hotel o actividad seleccionado.');
  return {versionEsquema:1,estado,unidad,cantidad:estado==='INFORMADA'?cantidad:null,
    servicioId:tipo==='actividad'?ENTIDAD_SELECCIONADA?.servicioId||'':'',
    detalle:el('abCoberturaNota')?.value.trim()||'',
    montoEnviadoBase:Number(el('abMonto').value||0),monedaEnviadaBase:normalizarMoneda(el('abMoneda').value),
    actualizadoPor:auth.currentUser?.email||'',actualizadoAt:serverTimestamp()};
}

function monedaAplicacionAbono(valor) {
  const codigo = norm(valor);

  const equivalencias = {
    CLP: 'CLP',
    '$': 'CLP',
    'PESO CHILENO': 'CLP',
    'PESOS CHILENOS': 'CLP',

    USD: 'USD',
    'US$': 'USD',
    US: 'USD',
    DOLAR: 'USD',
    DOLARES: 'USD',
    DOLLAR: 'USD',
    DOLLARS: 'USD',
    'DOLAR AMERICANO': 'USD',
    'DOLARES AMERICANOS': 'USD',
    'DOLAR ESTADOUNIDENSE': 'USD',
    'DOLARES ESTADOUNIDENSES': 'USD',

    BRL: 'BRL',
    'R$': 'BRL',
    REAL: 'BRL',
    REALES: 'BRL',

    ARS: 'ARS',
    'AR$': 'ARS',
    ARG: 'ARS',
    'PESO ARGENTINO': 'ARS',
    'PESOS ARGENTINOS': 'ARS'
  };

  return equivalencias[codigo] || '';
}

function numeroAplicacionAbono(valor) {
  if (
    valor === null ||
    valor === undefined ||
    String(valor).trim() === ''
  ) {
    return null;
  }

  const numero = Number(valor);

  return Number.isFinite(numero) && numero >= 0
    ? numero
    : null;
}

function redondearAplicacionAbono(valor) {
  return Math.round(
    (valor + Number.EPSILON) * 100
  ) / 100;
}

function obtenerTipoCambioAplicacionAbono() {
  const ingresado = numeroAplicacionAbono(el('abFinTC').value);

  if (ingresado === null || ingresado <= 0) {
    return null;
  }

  const sentido = el('abFinTCSentido').value;

  const factor = sentido === 'DEUDA_A_PAGO'
    ? 1 / ingresado
    : ingresado;

  return Number.isFinite(factor) && factor > 0
    ? factor
    : null;
}

function actualizarAplicacionAbono() {
  actualizarFormularioCoberturaPax();

  const enviada = monedaAplicacionAbono(el('abMoneda').value);
  const deuda = monedaAplicacionAbono(el('abFinMoneda').value);
  const modo = el('abFinModo').value;

  const monto = numeroAplicacionAbono(el('abMonto').value);
  const factor = obtenerTipoCambioAplicacionAbono();

  const monedasDistintas = Boolean(
    enviada && deuda && enviada !== deuda
  );

  const usaTipoCambio = modo === 'TC' && monedasDistintas;

  const sentidoInverso =
    el('abFinTCSentido').value === 'DEUDA_A_PAGO';

  const opcionesSentido = el('abFinTCSentido').options;

  opcionesSentido[0].textContent = enviada && deuda
    ? `1 ${enviada} = cuántos ${deuda}`
    : '1 unidad del pago en moneda de la deuda';

  opcionesSentido[1].textContent = enviada && deuda
    ? `1 ${deuda} = cuántos ${enviada}`
    : '1 unidad de la deuda en moneda del pago';

  el('abFinTCWrap').hidden = !usaTipoCambio;
  el('abFinTC').disabled = !usaTipoCambio;
  el('abFinTCSentido').disabled = !usaTipoCambio;

  el('abFinTCLabel').textContent = usaTipoCambio
    ? `1 ${sentidoInverso ? deuda : enviada} = ¿cuántos ${
        sentidoInverso ? enviada : deuda
      }?`
    : 'Tipo de cambio';

  el('abFinAplicado').readOnly = modo !== 'MANUAL';

  let aplicado = null;
  let mensaje = 'Aplicación pendiente de completar.';

  if (modo === 'MISMA_MONEDA') {
    if (enviada && enviada === deuda && monto !== null) {
      aplicado = monto;
    } else {
      mensaje = 'La moneda del pago y la moneda de la deuda deben coincidir.';
    }
  }

  if (modo === 'TC') {
    mensaje = 'Ingresa el tipo de cambio para calcular el monto aplicado.';

    if (!monedasDistintas) {
      mensaje = 'El tipo de cambio requiere dos monedas distintas.';
    } else if (monto !== null && factor !== null) {
      const calculado = monto * factor;

      if (Number.isFinite(calculado)) {
        aplicado = redondearAplicacionAbono(calculado);
      }
    }
  }

  if (modo === 'MANUAL') {
    aplicado = numeroAplicacionAbono(el('abFinAplicado').value);
  } else {
    el('abFinAplicado').value = aplicado ?? '';
  }

  if (
    modo !== 'PENDIENTE' &&
    enviada &&
    deuda &&
    monto !== null &&
    aplicado !== null
  ) {
    mensaje =
      `Pago: ${enviada} ${fmtNumero(monto)}. ` +
      `Aplicado a la deuda: ${deuda} ${fmtNumero(aplicado)}.`;
  }

  if (modo === 'MANUAL' && monedasDistintas) {
    mensaje +=
      ' Para guardar con monedas distintas, selecciona ' +
      'Calcular mediante tipo de cambio.';
  }

  el('abFinResumen').textContent = mensaje;
}

function prepararEventosAplicacionAbono() {
  const selector = el('abFinModo');

  if (selector.dataset.eventosAplicacion === '1') {
    return;
  }

  selector.dataset.eventosAplicacion = '1';

  for (const id of ['abMoneda', 'abFinMoneda']) {
    el(id).addEventListener('change', () => {
      const enviada = monedaAplicacionAbono(el('abMoneda').value);
      const deuda = monedaAplicacionAbono(el('abFinMoneda').value);

      if (!enviada || !deuda) {
        selector.value = 'PENDIENTE';
      } else {
        selector.value = enviada === deuda
          ? 'MISMA_MONEDA'
          : 'TC';
      }

      el('abFinTC').value = '';
      actualizarAplicacionAbono();
    });
  }

  el('abFinTCSentido').addEventListener('change', () => {
    el('abFinTC').value = '';
    actualizarAplicacionAbono();
  });

  selector.addEventListener('change', actualizarAplicacionAbono);

  for (const id of ['abMonto', 'abFinTC', 'abFinAplicado']) {
    el(id).addEventListener('input', actualizarAplicacionAbono);
    el(id).addEventListener('change', actualizarAplicacionAbono);
  }
}

function cargarAplicacionAbono(abono = null) {
  cargarFormularioCoberturaPax(abono);
  prepararEventosAplicacionAbono();

  const aplicacion = abono?.aplicacionFinanciera || {};

  el('abFinMoneda').disabled = false;

  el('abFinMoneda').value =
    monedaAplicacionAbono(aplicacion.monedaDeuda);

  const modos = [
    'PENDIENTE',
    'MISMA_MONEDA',
    'TC',
    'MANUAL'
  ];

  el('abFinModo').value = modos.includes(aplicacion.modo)
    ? aplicacion.modo
    : 'PENDIENTE';

  // Las aplicaciones antiguas guardan el TC en sentido pago → deuda.
  const tieneEntradaOriginal =
    numeroAplicacionAbono(aplicacion.tipoCambioIngresado) > 0;

  el('abFinTCSentido').value =
    tieneEntradaOriginal &&
    aplicacion.sentidoTipoCambio === 'DEUDA_A_PAGO'
      ? 'DEUDA_A_PAGO'
      : 'PAGO_A_DEUDA';

  el('abFinTC').value = tieneEntradaOriginal
    ? aplicacion.tipoCambioIngresado
    : aplicacion.tipoCambio ?? '';

  el('abFinAplicado').value = aplicacion.montoAplicado ?? '';
  el('abFinDetalle').value = aplicacion.detalle || '';

  actualizarAplicacionAbono();
}

function obtenerAplicacionFinancieraAbono() {
  if (!abonoEditandoId && ENTIDAD_SELECCIONADA?.cargandoMoneda) {
    throw new Error('Espera a que se cargue la moneda del hotel.');
  }

  if (!abonoEditandoId && ENTIDAD_SELECCIONADA?.errorMoneda) {
    throw new Error(
      'Vuelve a seleccionar el hotel para consultar su moneda.'
    );
  }

  actualizarAplicacionAbono();

  const modo = el('abFinModo').value;
  const monedaEnviada = monedaAplicacionAbono(el('abMoneda').value);
  const monedaDeuda = monedaAplicacionAbono(el('abFinMoneda').value);
  const montoEnviado = numeroAplicacionAbono(el('abMonto').value);
  const tipoCambio = obtenerTipoCambioAplicacionAbono();
  const montoAplicado = numeroAplicacionAbono(el('abFinAplicado').value);
  const detalle = el('abFinDetalle').value.trim();

  if (!['PENDIENTE', 'MISMA_MONEDA', 'TC', 'MANUAL'].includes(modo)) {
    throw new Error('Selecciona una forma de aplicación válida.');
  }

  if (
    monedaEnviada &&
    monedaDeuda &&
    monedaEnviada !== monedaDeuda &&
    modo === 'MANUAL'
  ) {
    throw new Error(
      'Cuando las monedas son distintas, debes ingresar un tipo de cambio.'
    );
  }

  if (modo !== 'PENDIENTE') {
    if (!monedaEnviada || !monedaDeuda) {
      throw new Error('Define la moneda del pago y la moneda de la deuda.');
    }

    if (montoEnviado === null) {
      throw new Error('El monto del pago no es válido.');
    }

    if (modo === 'MISMA_MONEDA' && monedaEnviada !== monedaDeuda) {
      throw new Error(
        'Las monedas deben coincidir para aplicar el mismo monto.'
      );
    }

    if (modo === 'TC') {
      if (monedaEnviada === monedaDeuda) {
        throw new Error('Selecciona Mismo monto y misma moneda.');
      }

      if (tipoCambio === null) {
        throw new Error('Ingresa un tipo de cambio válido mayor que cero.');
      }
    }

    if (montoAplicado === null) {
      throw new Error('El monto aplicado no es válido.');
    }

    if (modo === 'MANUAL' && !detalle) {
      throw new Error('Explica el monto reconocido por el proveedor.');
    }
  }

  return {
    versionEsquema: 1,
    modo,
    monedaDeuda: monedaDeuda || null,

    tipoCambio: modo === 'MISMA_MONEDA'
      ? 1
      : modo === 'TC'
        ? tipoCambio
        : null,

    sentidoTipoCambio: modo === 'TC'
      ? el('abFinTCSentido').value
      : null,

    tipoCambioIngresado: modo === 'TC'
      ? numeroAplicacionAbono(el('abFinTC').value)
      : null,

    montoAplicado: modo === 'PENDIENTE'
      ? null
      : redondearAplicacionAbono(montoAplicado),

    monedaEnviadaBase: monedaEnviada || null,
    montoEnviadoBase: montoEnviado,
    detalle,
    estado: modo === 'PENDIENTE' ? 'PENDIENTE' : 'CONFIGURADO',
    actualizadoPor: auth.currentUser?.email || '',
    actualizadoAt: serverTimestamp()
  };
}

function obtenerDatosFormulario() {
  const tipo = getTipoSeleccionado();
  const ano = el('abAno').value;
  const destino = el('abDestino').value;
  const moneda = normalizarMoneda(
    el('abMoneda').value
  );

  const datosComunes = {
    tipo,
    ano,
    destino,
    coberturaPax: esCajaCoordinador() ? { estado: 'NO_APLICA' } : leerCoberturaPaxAbono(),
  
    aplicacionFinanciera:
      esCajaCoordinador() ? null : obtenerAplicacionFinancieraAbono(),

    fechaPago: el('abFechaPago').value,
    moneda,
    monto: Number(el('abMonto').value || 0),

    formaPago: el('abFormaPago').value,
    referencia: el('abReferencia').value.trim(),
    nota: el('abNota').value.trim(),
    
    estadoFactura:
      obtenerEstadoFacturaFormulario(),
    
    pendienteFactura:
      obtenerEstadoFacturaFormulario() ===
      'PENDIENTE',
    
    facturaNoAplica:
      obtenerEstadoFacturaFormulario() ===
      'NO_APLICA',

    estado: abonoEditandoId
      ? 'EDITADO'
      : 'REGISTRADO'
  };

  if (tipo === 'actividad') {
    const seleccion = ENTIDAD_SELECCIONADA;

    if (!seleccion || seleccion.tipo !== 'actividad') {
      throw new Error(
        'No se encontró la actividad seleccionada.'
      );
    }

    return {
      ...datosComunes,

      proveedorId: seleccion.proveedorId,
      proveedorNombre: seleccion.proveedorNombre,

      servicioId: seleccion.servicioId,
      servicioNombre: seleccion.servicioNombre,

      hotelId: '',
      hotelKey: '',
      hotelNombre: '',

      categoriaOtro: '',
      ingresoManual: false,

      rutaDestino:
        `ServiciosPorAno/${ano}` +
        `/Destinos/${destino}` +
        `/Listado/${seleccion.servicioId}` +
        `/Abonos`
    };
  }

  if (tipo === 'hotel') {
    const seleccion = ENTIDAD_SELECCIONADA;

    if (!seleccion || seleccion.tipo !== 'hotel') {
      throw new Error(
        'No se encontró el hotel seleccionado.'
      );
    }

    return {
      ...datosComunes,

      proveedorId: '',
      proveedorNombre: '',

      servicioId: '',
      servicioNombre: 'ALOJAMIENTO',

      hotelId: seleccion.hotelId || '',
      hotelKey: seleccion.hotelKey,
      hotelNombre: seleccion.hotelNombre,

      categoriaOtro: '',
      ingresoManual: false,

      rutaDestino:
        `FinanzasHotelesAbonos/` +
        `${hotelFinKey({
          ano,
          destino,
          hotelKey: seleccion.hotelKey
        })}` +
        `/Abonos`
    };
  }

  if (esCajaCoordinador()) {
    const coordinador = coordinadoresCaja.find(c => c.id === el('abCajaCoordinador').value);
    const grupo = gruposCaja.find(g => g.id === el('abCajaGrupo').value);
    const cajaCoordinador = cajaEditada?.cajaCoordinador || {
      coordinadorId: coordinador.id,
      coordinadorNombre: String(coordinador.nombre).trim().toLocaleUpperCase('es-CL'),
      grupoId: grupo.id,
      numeroNegocio: String(grupo.numeroNegocio).trim()
    };
    const glosa = `GASTOS GRUPOS ${cajaCoordinador.numeroNegocio}`;
    return {
      ...datosComunes,
      cajaCoordinador,
      formaPago: 'transferencia',
      referencia: datosComunes.referencia || glosa,
      proveedorId: cajaCoordinador.coordinadorId,
      proveedorNombre: `${cajaCoordinador.coordinadorNombre} / ${cajaCoordinador.numeroNegocio}`,
      servicioNombre: glosa,
      rutaDestino: ''
    };
  }

  const destinatario =
    el('abOtroDestinatario').value.trim();

  const categoria =
    el('abOtroCategoria').value;

  const concepto =
    el('abOtroConcepto').value.trim();

  return {
    ...datosComunes,

    proveedorId: el('abOtroProveedorPrevio').value || otroEditado?.proveedorId || slug(destinatario),
    gastoOtroId: el('abOtroGastoPrevio').value || otroEditado?.vinculo || crypto.randomUUID(),
    proveedorNombre: destinatario,

    servicioId: '',
    servicioNombre: concepto,

    hotelId: '',
    hotelKey: '',
    hotelNombre: '',

    categoriaOtro: categoria,
    ingresoManual: true,

    rutaDestino: ''
  };
}

async function subirArchivosAbono(
  configuraciones,
  datos,
  abonoId,
  archivosExistentes = []
) {
  const archivosFinales = [
    ...archivosExistentes
  ];

  for (const configuracion of configuraciones) {
    const file = configuracion.file;

    if (!file) {
      continue;
    }

    const tipoDocumento =
      normalizarTipoDocumento(
        configuracion.tipoDocumento
      );

    const numeroDocumento =
      limpiarIdentificadorPago(configuracion.numeroDocumento);

    const nombreSeguro =
      file.name.replace(
        /[^\w.\-]+/g,
        '_'
      );

    const ruta = storageRef(
      storage,
      `abonos_operaciones/${datos.ano}/${datos.tipo}/${slug(datos.destino)}/${abonoId}/${Date.now()}_${nombreSeguro}`
    );

    await uploadBytes(
      ruta,
      file
    );

    const url =
      await getDownloadURL(ruta);

    archivosFinales.push({
      nombre: file.name,
      nombreStorage: nombreSeguro,

      tipoDocumento,
      numeroDocumento,

      url,

      mimeType:
        file.type || '',

      size:
        Number(file.size || 0),

      uploadedAtISO:
        new Date().toISOString(),

      uploadedByEmail:
        (
          auth.currentUser?.email ||
          ''
        ).toLowerCase()
    });
  }

  return archivosFinales;
}

function datosParaEspejo(
  datos,
  abonoId,
  archivos,
  email,
  esEdicion,
  version
) {
  const comprobanteURL =
    archivos[0]?.url || '';

  const datosBase = {
    abonoOperacionId: abonoId,
    coberturaPax:datos.coberturaPax || null,
  
    idRegistro:
      datos.idRegistro || '',
  
    correlativoRegistro:
      Number(
        datos.correlativoRegistro || 0
      ),
  
    fechaIngresoContable:
      datos.fechaIngresoContable || '',
  
    fechaIngresoContableCodigo:
      datos.fechaIngresoContableCodigo || '',

    fecha: datos.fechaPago,
    fechaPago: datos.fechaPago,

    moneda: datos.moneda,
    monto: datos.monto,
    formaPago: datos.formaPago,
    
    aplicacionFinanciera:
      datos.aplicacionFinanciera || null,
    
    referencia: datos.referencia,
    nota: datos.nota,

    estadoFactura:
      datos.estadoFactura ||
      (
        datos.facturaNoAplica
          ? 'NO_APLICA'
          : datos.pendienteFactura
            ? 'PENDIENTE'
            : 'COMPLETA'
      ),
    
    pendienteFactura:
      Boolean(datos.pendienteFactura),
    
    facturaNoAplica:
      Boolean(datos.facturaNoAplica),
    
    archivos,
    comprobanteURL,

    estadoSolicitudPago:
      datos.estadoSolicitudPago ||
      'NO_SOLICITADO',

    estado: esEdicion
      ? 'EDITADO'
      : 'ORIGINAL',

    version,

    updatedAt: esEdicion
      ? serverTimestamp()
      : null,

    updatedByEmail: esEdicion
      ? email
      : '',

    createdAt: esEdicion
      ? null
      : serverTimestamp(),

    createdByEmail: esEdicion
      ? ''
      : email
  };

  if (datos.tipo === 'actividad') {
    return {
      ...datosBase,

      anoTarifa: String(datos.ano),
      destinoId: datos.destino,

      servicioId: datos.servicioId,
      proveedorNombre: datos.proveedorNombre,
      servicioNombre: datos.servicioNombre
    };
  }

  return {
    ...datosBase,

    anoTarifa: String(datos.ano),
    destino: datos.destino,

    hotelId: datos.hotelId,
    hotelKey: datos.hotelKey,
    hotelNombre: datos.hotelNombre
  };
}

function limpiarNulosObjeto(objeto) {
  return Object.fromEntries(
    Object.entries(objeto).filter(([, valor]) => valor !== null)
  );
}

async function guardarEspejo(
  datos,
  abonoId,
  archivos,
  email,
  esEdicion,
  version
) {
  if (!datos.rutaDestino) {
    return;
  }

  if (
    datos.tipo !== 'actividad' &&
    datos.tipo !== 'hotel'
  ) {
    return;
  }

  const refEspejo = doc(
    db,
    `${datos.rutaDestino}/${abonoId}`
  );

  const espejo = limpiarNulosObjeto(
    datosParaEspejo(
      datos,
      abonoId,
      archivos,
      email,
      esEdicion,
      version
    )
  );

  await setDoc(
    refEspejo,
    espejo,
    { merge: true }
  );
}

function obtenerNombreEntidadAbono(abono = {}) {
  if (abono.tipo === 'hotel') {
    return abono.hotelNombre || '';
  }

  return abono.proveedorNombre || '';
}

function obtenerProveedorPagoId(abono = {}) {
  if (abono.tipo === 'hotel') {
    return `hotel__${slug(
      abono.hotelKey ||
      abono.hotelNombre
    )}`;
  }

  return `proveedor__${slug(
    abono.proveedorId ||
    abono.proveedorNombre
  )}`;
}

function obtenerTipoEjecucion(abono = {}) {
  const guardado =
    norm(
      abono.solicitudPago?.tipoEjecucion ||
      ''
    );

  if (
    [
      'TRANSFERENCIA',
      'AFEX',
      'EFECTIVO',
      'CHEQUE'
    ].includes(guardado)
  ) {
    return guardado;
  }

  const forma =
    norm(abono.formaPago || '');

  if (forma === 'AFEX') {
    return 'AFEX';
  }

  if (forma === 'EFECTIVO') {
    return 'EFECTIVO';
  }

  if (forma === 'CHEQUE') {
    return 'CHEQUE';
  }

  /*
   * Compatibilidad hacia atrás.
   * Todo lo antiguo que ya utilizaba el formulario
   * bancario se interpreta como transferencia.
   */
  return 'TRANSFERENCIA';
}


function normalizarEstadoEjecucion(estado = '') {
  const valor =
    norm(
      estado ||
      'NO_SOLICITADO'
    );

  /*
   * Compatibilidad con registros antiguos.
   */
  if (valor === 'PAGADO') {
    return 'FINALIZADO';
  }

  return valor;
}

function cerrarSolicitudPago() {
  el('solicitudPagoModal')
    ?.classList
    .remove('open');

  ABONO_SOLICITUD_ACTUAL = null;

  document.body.style.overflow = '';
}

async function abrirSolicitudPago(abono) {
  if (!abono?.id) {
    alert(
      'Primero debe guardar el abono.'
    );

    return;
  }

  ABONO_SOLICITUD_ACTUAL = abono;

  const proveedorPagoId =
    obtenerProveedorPagoId(abono);

  const esCaja = esCajaCoordinador(abono);
  let bancoCaja = '';
  let datosProveedor = {};
  let configuracion = {};

  try {
    const [
      snapProveedor,
      snapConfiguracion
    ] = await Promise.all([
      esCaja
        ? getDoc(doc(db, 'coordinadores', abono.cajaCoordinador.coordinadorId)).catch(error => {
          console.warn('No se pudo leer la ficha del coordinador:', error);
          return null;
        })
        : getDoc(doc(db, RUTA_PROVEEDORES_PAGO, proveedorPagoId)),

      getDoc(
        doc(
          db,
          RUTA_CONFIG_FINANZAS,
          DOC_CONFIG_SOLICITUD
        )
      )
    ]);

    if (snapProveedor?.exists()) {
      datosProveedor = esCaja
        ? datosBancariosCaja(snapProveedor.data())
        : snapProveedor.data() || {};
      bancoCaja = datosProveedor.banco || '';
    }

    if (snapConfiguracion.exists()) {
      configuracion =
        snapConfiguracion.data() || {};
    }

  } catch (error) {
    console.warn(
      'No se pudieron cargar datos anteriores:',
      error
    );
  }

  if (ABONO_SOLICITUD_ACTUAL !== abono) return;
  const solicitud = abono.solicitudPago || {};
  const bancoParaCuenta = esCaja && solicitud.cuentaDestino &&
    limpiarIdentificadorPago(solicitud.cuentaDestino) !== datosProveedor.cuentaDestino ? '' : datosProveedor.codigoBanco;

  const tipoEjecucion =
    obtenerTipoEjecucion(abono);

  const monedaAbono =
    normalizarMoneda(
      abono.moneda || 'CLP'
    );

  el('solicitudPagoResumen').textContent =
    `${obtenerNombreEntidadAbono(abono)} · ` +
    `${abono.servicioNombre || 'PAGO'} · ` +
    `${monedaAbono} ${fmtNumero(abono.monto)}`;

  el('solicitudTipoEjecucion').textContent =
    `Forma de ejecución: ${tipoEjecucion}`;

  [
    'solicitudTransferencia',
    'solicitudAfex',
    'solicitudEfectivo',
    'solicitudCheque'
  ].forEach(id => {
    el(id)?.classList.add('hidden');
  });

  el('spCodigoBanco').classList.toggle('hidden', esCaja);
  el('spBancoCaja').classList.toggle('hidden', !esCaja);
  el('spBancoCajaAviso').classList.add('hidden');
  el('spNombreBeneficiario').readOnly = esCaja;
  el('spMonedaDestino').disabled = esCaja;

  if (tipoEjecucion === 'TRANSFERENCIA') {
    el('solicitudTransferencia')
      ?.classList.remove('hidden');

    el('spCuentaOrigen').value =
      limpiarIdentificadorPago(solicitud.cuentaOrigen ||
      configuracion.cuentaOrigen ||
      '4109651');

    el('spMonedaOrigen').value =
      normalizarMoneda(
        solicitud.monedaOrigen ||
        configuracion.monedaOrigen ||
        monedaAbono
      );

    el('spCuentaDestino').value =
      limpiarIdentificadorPago(solicitud.cuentaDestino ||
      datosProveedor.cuentaDestino ||
      '');

    el('spMonedaDestino').value =
      normalizarMoneda(
        esCaja ? monedaAbono : (solicitud.monedaDestino || datosProveedor.monedaDestino || monedaAbono)
      );

    el('spCodigoBanco').value =
      solicitud.codigoBanco ||
      bancoParaCuenta ||
      '';

    if (esCaja) {
      const codigo = el('spCodigoBanco').value.padStart(3, '0');
      opcionesCaja(el('spBancoCaja'), 'Confirma el banco',
        [...BANCOS_CAJA].map(([id, nombre]) => [`${id} · ${nombre}`, id]));
      el('spBancoCaja').value = BANCOS_CAJA.has(codigo) ? codigo : '';
      el('spBancoCajaAviso').textContent = bancoCaja
        ? `Confirma el banco de la ficha: ${bancoCaja}.`
        : 'Confirma el banco. La ficha no tiene un nombre de banco disponible.';
      actualizarAvisoBancoCaja();
    }

    el('spRutBeneficiario').value =
      limpiarIdentificadorPago(solicitud.rutBeneficiario ||
      datosProveedor.rutBeneficiario ||
      '');

    el('spNombreBeneficiario').value =
      esCaja ? obtenerNombreEntidadAbono(abono)
        : solicitud.nombreBeneficiario || datosProveedor.nombreBeneficiario || obtenerNombreEntidadAbono(abono);

    el('spMontoTotal').value =
      Number(abono.monto || 0);

    el('spGlosaTef').value =
      solicitud.glosaTef ||
      datosProveedor.glosaTef ||
      abono.referencia ||
      '';

    el('spCorreo').value =
      solicitud.correo ||
      datosProveedor.correo ||
      (esCaja ? 'OPERACIONES@RAITRAI.CL' : '');

    el('spGlosaCorreo').value =
      solicitud.glosaCorreo ||
      datosProveedor.glosaCorreo ||
      abono.referencia ||
      '';
  }

  if (tipoEjecucion === 'AFEX') {
    el('solicitudAfex')
      ?.classList.remove('hidden');

    const afex =
      solicitud.afex ||
      datosProveedor.afex ||
      {};

    el('spAfexMoneda').value =
      afex.moneda ||
      monedaAbono ||
      'USD';

    el('spAfexMonto').value =
      Number(abono.monto || 0);

    el('spAfexPais').value =
      afex.pais || '';

    el('spAfexBancoIntermediario').value =
      afex.bancoIntermediario || '';

    el('spAfexSwiftIntermediario').value =
      afex.swiftIntermediario || '';

    el('spAfexCuentaIntermediario').value =
      limpiarIdentificadorPago(afex.cuentaIntermediario || '');

    el('spAfexBancoBeneficiario').value =
      afex.bancoBeneficiario || '';

    el('spAfexSwiftBeneficiario').value =
      afex.swiftBeneficiario || '';

    el('spAfexNombreBeneficiario').value =
      afex.nombreBeneficiario ||
      obtenerNombreEntidadAbono(abono);

    el('spAfexDireccionBeneficiario').value =
      afex.direccionBeneficiario || '';

    el('spAfexAgencia').value =
      afex.agencia || '';

    el('spAfexCuenta').value =
      limpiarIdentificadorPago(afex.cuenta || '');

    el('spAfexIban').value =
      limpiarIdentificadorPago(afex.iban || '');

    el('spAfexReferencia').value =
      afex.referencia ||
      abono.referencia ||
      '';
  }

  if (tipoEjecucion === 'EFECTIVO') {
    el('solicitudEfectivo')
      ?.classList.remove('hidden');

    const efectivo =
      solicitud.efectivo || {};

    el('spEfectivoResponsable').value =
      efectivo.responsable || '';

    el('spEfectivoMoneda').value =
      efectivo.moneda ||
      monedaAbono;

    el('spEfectivoMonto').value =
      Number(abono.monto || 0);

    el('spEfectivoFecha').value =
      efectivo.fechaRequerida ||
      abono.fechaPago ||
      nowISODate();

    el('spEfectivoConcepto').value =
      efectivo.concepto ||
      abono.referencia ||
      '';

    el('spEfectivoObservacion').value =
      efectivo.observacion ||
      abono.nota ||
      '';
  }

  if (tipoEjecucion === 'CHEQUE') {
    el('solicitudCheque')
      ?.classList.remove('hidden');

    const cheque =
      solicitud.cheque ||
      datosProveedor.cheque ||
      {};

    el('spChequeCuentaOrigen').value =
      limpiarIdentificadorPago(cheque.cuentaOrigen ||
      configuracion.cuentaOrigen ||
      '');

    el('spChequeNombreBeneficiario').value =
      cheque.nombreBeneficiario ||
      obtenerNombreEntidadAbono(abono);

    el('spChequeRutBeneficiario').value =
      limpiarIdentificadorPago(cheque.rutBeneficiario || '');

    el('spChequeMoneda').value =
      cheque.moneda ||
      monedaAbono;

    el('spChequeMonto').value =
      Number(abono.monto || 0);

    el('spChequeFecha').value =
      cheque.fechaRequerida ||
      abono.fechaPago ||
      nowISODate();

    el('spChequeNominativo').value =
      cheque.nominativo || 'SI';

    el('spChequeCruzado').value =
      cheque.cruzado || 'SI';

    el('spChequeObservacion').value =
      cheque.observacion || '';
  }

  const estadoSolicitud =
    normalizarEstadoEjecucion(
      abono.estadoSolicitudPago
    );

  el('btnCambiarEstadoSolicitud')
    ?.classList.toggle(
      'hidden',
      ![
        'SOLICITADO',
        'EXPORTADO',
        'FINALIZADO'
      ].includes(estadoSolicitud)
    );

  el('btnGuardarSolicitudPago').textContent =
    estadoSolicitud === 'NO_SOLICITADO'
      ? 'Guardar solicitud'
      : 'Guardar cambios';

  el('btnGuardarSolicitudPago').disabled = Boolean(abono.abonoMasivoCoordinador);
  if(abono.abonoMasivoCoordinador&&['FINALIZADO','ANULADO'].includes(estadoSolicitud))el('btnCambiarEstadoSolicitud')?.classList.add('hidden');
  el('solicitudPagoModal')
    .classList
    .add('open');

  document.body.style.overflow =
    'hidden';
}

function obtenerDatosSolicitudPago() {
  const abono =
    ABONO_SOLICITUD_ACTUAL || {};

  const tipoEjecucion =
    obtenerTipoEjecucion(abono);

  const base = {
    tipoEjecucion,

    montoTotal:
      Number(abono.monto || 0),

    moneda:
      normalizarMoneda(
        abono.moneda || 'CLP'
      )
  };

  if (tipoEjecucion === 'TRANSFERENCIA') {
    return {
      ...base,

      cuentaOrigen:
        limpiarIdentificadorPago(el('spCuentaOrigen').value),

      monedaOrigen:
        normalizarMoneda(
          el('spMonedaOrigen').value
        ),

      cuentaDestino:
        limpiarIdentificadorPago(el('spCuentaDestino').value),

      monedaDestino:
        normalizarMoneda(
          el('spMonedaDestino').value
        ),

      codigoBanco:
        el('spCodigoBanco').value.trim(),

      rutBeneficiario:
        limpiarIdentificadorPago(el('spRutBeneficiario').value),

      nombreBeneficiario:
        el('spNombreBeneficiario').value.trim(),

      glosaTef:
        el('spGlosaTef').value.trim(),

      correo:
        el('spCorreo').value.trim(),

      glosaCorreo:
        el('spGlosaCorreo').value.trim()
    };
  }

  if (tipoEjecucion === 'AFEX') {
    return {
      ...base,

      afex: {
        moneda:
          el('spAfexMoneda').value,

        monto:
          Number(
            el('spAfexMonto').value || 0
          ),

        pais:
          el('spAfexPais').value.trim(),

        bancoIntermediario:
          el('spAfexBancoIntermediario').value.trim(),

        swiftIntermediario:
          el('spAfexSwiftIntermediario').value.trim(),

        cuentaIntermediario:
          limpiarIdentificadorPago(el('spAfexCuentaIntermediario').value),

        bancoBeneficiario:
          el('spAfexBancoBeneficiario').value.trim(),

        swiftBeneficiario:
          el('spAfexSwiftBeneficiario').value.trim(),

        nombreBeneficiario:
          el('spAfexNombreBeneficiario').value.trim(),

        direccionBeneficiario:
          el('spAfexDireccionBeneficiario').value.trim(),

        agencia:
          el('spAfexAgencia').value.trim(),

        cuenta:
          limpiarIdentificadorPago(el('spAfexCuenta').value),

        iban:
          limpiarIdentificadorPago(el('spAfexIban').value),

        referencia:
          el('spAfexReferencia').value.trim()
      }
    };
  }

  if (tipoEjecucion === 'EFECTIVO') {
    return {
      ...base,

      efectivo: {
        responsable:
          el('spEfectivoResponsable').value.trim(),

        moneda:
          el('spEfectivoMoneda').value,

        monto:
          Number(
            el('spEfectivoMonto').value || 0
          ),

        fechaRequerida:
          el('spEfectivoFecha').value,

        concepto:
          el('spEfectivoConcepto').value.trim(),

        observacion:
          el('spEfectivoObservacion').value.trim()
      }
    };
  }

  return {
    ...base,

    cheque: {
      cuentaOrigen:
        limpiarIdentificadorPago(el('spChequeCuentaOrigen').value),

      nombreBeneficiario:
        el('spChequeNombreBeneficiario').value.trim(),

      rutBeneficiario:
        limpiarIdentificadorPago(el('spChequeRutBeneficiario').value),

      moneda:
        el('spChequeMoneda').value,

      monto:
        Number(
          el('spChequeMonto').value || 0
        ),

      fechaRequerida:
        el('spChequeFecha').value,

      nominativo:
        el('spChequeNominativo').value,

      cruzado:
        el('spChequeCruzado').value,

      observacion:
        el('spChequeObservacion').value.trim()
    }
  };
}

function validarSolicitudPago(datos, permitirPendienteCaja = false) {
  if (!(Number(datos.montoTotal || 0) > 0)) {
    return 'El monto debe ser mayor que cero.';
  }

  if (
    datos.tipoEjecucion ===
    'TRANSFERENCIA'
  ) {
    if (permitirPendienteCaja) return '';
    if (!datos.cuentaOrigen) {
      return 'Debe indicar la cuenta de origen.';
    }

    if (!datos.cuentaDestino) {
      return 'Debe indicar la cuenta de destino.';
    }

    if (!datos.codigoBanco) {
      return 'Debe indicar el código del banco.';
    }

    if (!datos.rutBeneficiario) {
      return 'Debe indicar el RUT del beneficiario.';
    }

    if (!datos.nombreBeneficiario) {
      return 'Debe indicar el nombre del beneficiario.';
    }

    if (!datos.glosaTef) {
      return 'Debe indicar la glosa TEF.';
    }

    if (!datos.correo) {
      return 'Debe indicar el correo.';
    }

    if (!datos.glosaCorreo) {
      return 'Debe indicar la glosa del correo.';
    }
  }

  if (datos.tipoEjecucion === 'AFEX') {
    const afex = datos.afex || {};

    if (!(Number(afex.monto || 0) > 0)) {
      return 'Debe indicar el monto AFEX.';
    }

    if (!afex.bancoBeneficiario) {
      return 'Debe indicar el banco beneficiario.';
    }

    if (!afex.swiftBeneficiario) {
      return 'Debe indicar el SWIFT del banco beneficiario.';
    }

    if (!afex.nombreBeneficiario) {
      return 'Debe indicar el beneficiario.';
    }

    if (!afex.cuenta && !afex.iban) {
      return 'Debe indicar la cuenta o el IBAN.';
    }
  }

  if (datos.tipoEjecucion === 'EFECTIVO') {
    const efectivo =
      datos.efectivo || {};

    if (!efectivo.responsable) {
      return 'Debe indicar quién será responsable del efectivo.';
    }

    if (!(Number(efectivo.monto || 0) > 0)) {
      return 'Debe indicar el monto.';
    }

    if (!efectivo.fechaRequerida) {
      return 'Debe indicar la fecha requerida.';
    }

    if (!efectivo.concepto) {
      return 'Debe indicar el concepto.';
    }
  }

  if (datos.tipoEjecucion === 'CHEQUE') {
    const cheque =
      datos.cheque || {};

    if (!cheque.nombreBeneficiario) {
      return 'Debe indicar el beneficiario.';
    }

    if (!cheque.rutBeneficiario) {
      return 'Debe indicar el RUT del beneficiario.';
    }

    if (!(Number(cheque.monto || 0) > 0)) {
      return 'Debe indicar el monto.';
    }

    if (!cheque.fechaRequerida) {
      return 'Debe indicar la fecha requerida.';
    }
  }

  return '';
}

async function guardarSolicitudPago() {
  const abono =
    ABONO_SOLICITUD_ACTUAL;

  if (!abono?.id) {
    alert(
      'No se encontró el abono seleccionado.'
    );

    return;
  }

  if (abono.abonoMasivoCoordinador) { alert("Usa Editar abono para cambiar monto, asunto o actualizar datos bancarios de la ficha."); return; }
  const solicitud =
    obtenerDatosSolicitudPago();

  const error =
    validarSolicitudPago(solicitud, esCajaCoordinador(abono));

  if (error) {
    alert(error);
    return;
  }

  const btn =
    el('btnGuardarSolicitudPago');

  btn.disabled = true;

  try {
    const email =
      (
        auth.currentUser?.email ||
        ''
      ).toLowerCase();

    if (!email) {
      throw new Error(
        'No se pudo identificar al usuario conectado.'
      );
    }

    /*
     * Leemos nuevamente el abono para trabajar
     * con la versión más reciente de Firestore.
     */
    const refAbono = doc(
      db,
      RUTA_ABONOS,
      abono.id
    );

    const snapAbono =
      await getDoc(refAbono);

    if (!snapAbono.exists()) {
      throw new Error(
        'El abono ya no existe.'
      );
    }

    const abonoActual =
      snapAbono.data() || {};

    const proveedorPagoId =
      obtenerProveedorPagoId({
        id: abono.id,
        ...abonoActual
      });

    const nombreEntidad =
      obtenerNombreEntidadAbono({
        id: abono.id,
        ...abonoActual
      });

    const estadoAnterior =
      norm(
        abonoActual.estadoSolicitudPago ||
        'NO_SOLICITADO'
      );

    /*
     * Si una solicitud ya había sido exportada y se
     * modifican sus datos, vuelve a SOLICITADO para
     * que se exporte nuevamente.
     *
     * Si ya fue pagada, conserva PAGADO.
     */
    const estadoNormalizadoAnterior =
      normalizarEstadoEjecucion(
        estadoAnterior
      );

    if (esCajaCoordinador(abonoActual) && estadoNormalizadoAnterior === 'FINALIZADO') {
      throw new Error('Esta transferencia ya se registró como ejecutada.');
    }
    
    const estadoNuevo =
      estadoNormalizadoAnterior ===
      'FINALIZADO'
        ? 'FINALIZADO'
        : 'SOLICITADO';

    const versionAnterior =
      Number(
        abonoActual.version || 1
      );

    const nuevaVersion =
      versionAnterior + 1;

    const solicitudAnterior =
      abonoActual.solicitudPago ||
      null;

    const solicitudCompleta = {
      ...solicitud,

      proveedorPagoId,

      proveedorNombre:
        nombreEntidad,

      estado:
        estadoNuevo,

      /*
       * Conservamos la primera fecha de solicitud
       * si ya existía.
       */
      solicitadoAt:
        solicitudAnterior?.solicitadoAt ||
        serverTimestamp(),

      solicitadoByEmail:
        solicitudAnterior?.solicitadoByEmail ||
        email,

      updatedAt:
        serverTimestamp(),

      updatedByEmail:
        email
    };

    const batch =
      writeBatch(db);

    /*
     * 1. Actualizar el abono.
     */
    batch.update(
      refAbono,
      {
        solicitudPago:
          solicitudCompleta,

        estadoSolicitudPago:
          estadoNuevo,

        updatedAt:
          serverTimestamp(),

        updatedByEmail:
          email,

        version:
          nuevaVersion
      }
    );

    /*
     * 2. Guardar solamente los datos reutilizables
     * del beneficiario/proveedor.
     *
     * Cada forma de ejecución tiene sus propios datos.
     */
    const refProveedor = doc(
      db,
      RUTA_PROVEEDORES_PAGO,
      proveedorPagoId
    );
    
    const datosProveedorGuardar = {
      proveedorPagoId,
    
      proveedorNombre:
        nombreEntidad,
    
      tipo:
        abonoActual.tipo || '',
    
      proveedorId:
        abonoActual.proveedorId || '',
    
      servicioId:
        abonoActual.servicioId || '',
    
      hotelId:
        abonoActual.hotelId || '',
    
      hotelKey:
        abonoActual.hotelKey || '',
    
      updatedAt:
        serverTimestamp(),
    
      updatedByEmail:
        email
    };
    
    
    /*
     * TRANSFERENCIA
     *
     * Conservamos exactamente los mismos datos que
     * ya utilizaba el sistema anterior.
     */
    if (
      solicitud.tipoEjecucion ===
      'TRANSFERENCIA'
    ) {
      Object.assign(
        datosProveedorGuardar,
        {
          cuentaDestino:
            solicitud.cuentaDestino,
    
          monedaDestino:
            solicitud.monedaDestino,
    
          codigoBanco:
            solicitud.codigoBanco,
    
          rutBeneficiario:
            solicitud.rutBeneficiario,
    
          nombreBeneficiario:
            solicitud.nombreBeneficiario,
    
          glosaTef:
            solicitud.glosaTef,
    
          correo:
            solicitud.correo,
    
          glosaCorreo:
            solicitud.glosaCorreo
        }
      );
    }
    
    
    /*
     * AFEX
     *
     * Guardamos los datos internacionales completos
     * para reutilizarlos la próxima vez que se pague
     * al mismo proveedor.
     */
    if (
      solicitud.tipoEjecucion ===
      'AFEX'
    ) {
      datosProveedorGuardar.afex = {
        ...(solicitud.afex || {})
      };
    }
    
    
    /*
     * CHEQUE
     *
     * Del proveedor solamente conservamos los datos
     * estables del beneficiario.
     *
     * El número de cheque NO se guarda aquí porque
     * corresponde a una ejecución concreta.
     */
    if (
      solicitud.tipoEjecucion ===
      'CHEQUE'
    ) {
      datosProveedorGuardar.cheque = {
        nombreBeneficiario:
          solicitud.cheque
            ?.nombreBeneficiario || '',
    
        rutBeneficiario:
          solicitud.cheque
            ?.rutBeneficiario || ''
      };
    }
    
    
    /*
     * EFECTIVO
     *
     * No guardamos el responsable en ProveedoresPago
     * porque puede cambiar en cada solicitud.
     */
    
    
    /*
     * Guardar datos reutilizables del proveedor.
     */
    if (!esCajaCoordinador(abonoActual)) {
      batch.set(refProveedor, datosProveedorGuardar, { merge: true });
    }
    
    
    /*
     * 3. Guardar configuración general de Rai Trai.
     *
     * La cuenta origen solamente corresponde a
     * transferencias.
     */
    if (
      solicitud.tipoEjecucion ===
      'TRANSFERENCIA' && (!esCajaCoordinador(abonoActual) || solicitud.cuentaOrigen)
    ) {
      const refConfiguracion = doc(
        db,
        RUTA_CONFIG_FINANZAS,
        DOC_CONFIG_SOLICITUD
      );
    
      batch.set(
        refConfiguracion,
        {
          cuentaOrigen:
            solicitud.cuentaOrigen,
    
          monedaOrigen:
            solicitud.monedaOrigen,
    
          updatedAt:
            serverTimestamp(),
    
          updatedByEmail:
            email
        },
        {
          merge: true
        }
      );
    }

    /*
     * 4. Registrar el cambio en el historial.
     */
    const refHistorial = doc(
      collection(
        db,
        RUTA_ABONOS,
        abono.id,
        'Historial'
      )
    );

    batch.set(
      refHistorial,
      {
        versionAnterior,

        datosAnteriores:
          abonoActual,

        solicitudAnterior,

        solicitudNueva:
          solicitudCompleta,

        tipoCambio:
          solicitudAnterior
            ? 'SOLICITUD_PAGO_EDITADA'
            : 'SOLICITUD_PAGO_CREADA',

        motivoCambio:
          solicitudAnterior
            ? 'Actualización de datos de solicitud de pago'
            : 'Creación de solicitud de ejecución de pago',

        changedAt:
          serverTimestamp(),

        changedByEmail:
          email
      }
    );

    /*
     * Todos los cambios se guardan juntos.
     */
    await batch.commit();

    await cargarAbonos();

    if (!ES_VISTA_MOVIL) {
      renderAbonos();
    }

    const abonoActualizado =
      ABONOS.find(
        item =>
          item.id === abono.id
      );

    if (abonoActualizado) {
      ABONO_SOLICITUD_ACTUAL =
        abonoActualizado;
    }

    /*
     * Actualizamos visualmente el botón del modal.
     */
    if (el('btnGuardarSolicitudPago')) {
      el('btnGuardarSolicitudPago')
        .textContent =
          estadoNuevo === 'PAGADO'
            ? 'Guardar cambios'
            : 'Guardar cambios';
    }

    alert(
      solicitudAnterior
        ? '✅ Solicitud de ejecución actualizada correctamente.'
        : '✅ Solicitud de ejecución guardada correctamente.'
    );

  } catch (error) {
    console.error(
      'Error guardando solicitud de pago:',
      error
    );

    alert(
      `No se pudo guardar la solicitud: ${
        error.message || error
      }`
    );

  } finally {
    btn.disabled = false;
  }
}

function construirFilaSolicitudExcel(
  abono,
  tipoEjecucion
) {
  const solicitud =
    abono.solicitudPago || {};

  if (tipoEjecucion === 'TRANSFERENCIA') {
    return {
      'Cta_origen':
        limpiarIdentificadorPago(solicitud.cuentaOrigen),

      'moneda_origen':
        solicitud.monedaOrigen || '',

      'Cta_destino':
        limpiarIdentificadorPago(solicitud.cuentaDestino),

      'moneda_destino':
        solicitud.monedaDestino || '',

      'Cod_banco':
        solicitud.codigoBanco || '',

      'RUT benef':
        limpiarIdentificadorPago(solicitud.rutBeneficiario),

      'Nombre benef':
        solicitud.nombreBeneficiario || '',

      'Mto Total':
        Number(
          solicitud.montoTotal ||
          abono.monto ||
          0
        ),

      'Glosa TEF':
        solicitud.glosaTef || '',

      'Correo':
        solicitud.correo || '',

      'Glosa correo':
        solicitud.glosaCorreo || ''
    };
  }

  if (tipoEjecucion === 'AFEX') {
    const afex =
      solicitud.afex || {};

    return {
      'Proveedor':
        obtenerNombreEntidadAbono(abono),

      'Moneda':
        afex.moneda ||
        abono.moneda ||
        '',

      'Monto':
        Number(
          afex.monto ||
          abono.monto ||
          0
        ),

      'País':
        afex.pais || '',

      'Banco intermediario':
        afex.bancoIntermediario || '',

      'SWIFT intermediario':
        afex.swiftIntermediario || '',

      'Cuenta intermediario':
        limpiarIdentificadorPago(afex.cuentaIntermediario),

      'Banco beneficiario':
        afex.bancoBeneficiario || '',

      'SWIFT beneficiario':
        afex.swiftBeneficiario || '',

      'Beneficiario':
        afex.nombreBeneficiario || '',

      'Dirección':
        afex.direccionBeneficiario || '',

      'Agencia':
        afex.agencia || '',

      'Cuenta':
        limpiarIdentificadorPago(afex.cuenta),

      'IBAN':
        limpiarIdentificadorPago(afex.iban),

      'Referencia':
        afex.referencia || ''
    };
  }

  if (tipoEjecucion === 'EFECTIVO') {
    const efectivo =
      solicitud.efectivo || {};

    return {
      'Responsable':
        efectivo.responsable || '',

      'Moneda':
        efectivo.moneda ||
        abono.moneda ||
        '',

      'Monto':
        Number(
          efectivo.monto ||
          abono.monto ||
          0
        ),

      'Fecha requerida':
        efectivo.fechaRequerida || '',

      'Concepto':
        efectivo.concepto || '',

      'Observación':
        efectivo.observacion || ''
    };
  }

  const cheque =
    solicitud.cheque || {};

  return {
    'Cuenta / banco':
      limpiarIdentificadorPago(cheque.cuentaOrigen),

    'Beneficiario':
      cheque.nombreBeneficiario || '',

    'RUT beneficiario':
      limpiarIdentificadorPago(cheque.rutBeneficiario),

    'Moneda':
      cheque.moneda ||
      abono.moneda ||
      '',

    'Monto':
      Number(
        cheque.monto ||
        abono.monto ||
        0
      ),

    'Fecha requerida':
      cheque.fechaRequerida || '',

    'Nominativo':
      cheque.nominativo || '',

    'Cruzado':
      cheque.cruzado || '',

    'Observación':
      cheque.observacion || ''
  };
}


function descargarArchivoSolicitudes(
  lista,
  nombreArchivo,
  tipoEjecucion
) {
  if (!window.XLSX) {
    alert(
      'No se pudo cargar la herramienta de exportación Excel.'
    );

    return;
  }

  const filas =
    lista.map(
      abono =>
        construirFilaSolicitudExcel(
          abono,
          tipoEjecucion
        )
    );

  const hoja =
    window.XLSX.utils.json_to_sheet(
      filas
    );

  const libro =
    window.XLSX.utils.book_new();

  window.XLSX.utils.book_append_sheet(
    libro,
    hoja,
    tipoEjecucion
  );

  window.XLSX.writeFile(
    libro,
    nombreArchivo
  );
}


function abrirExportarSolicitudes() {
  if (
    el('tipoSolicitudExportar')
  ) {
    el('tipoSolicitudExportar').value =
      'TRANSFERENCIA';
  }

  el('exportarSolicitudesModal')
    ?.classList.add('open');

  document.body.style.overflow =
    'hidden';
}


function cerrarExportarSolicitudes() {
  el('exportarSolicitudesModal')
    ?.classList.remove('open');

  document.body.style.overflow =
    '';
}


async function descargarSolicitudActual() {
  const abono =
    ABONO_SOLICITUD_ACTUAL;

  if (!abono?.solicitudPago) {
    alert(
      'Primero debe guardar la solicitud de ejecución.'
    );

    return;
  }

  const tipoEjecucion =
    obtenerTipoEjecucion(abono);

  if (abono.abonoMasivoCoordinador) { await exportarConAbonosCoordinadores([abono],tipoEjecucion,true); return; }
  const errorCaja = validarEjecucionCaja(abono);
  if (errorCaja) {
    alert(errorCaja);
    return;
  }
  if (esCajaCoordinador(abono) &&
      normalizarEstadoEjecucion(abono.estadoSolicitudPago) === 'FINALIZADO') {
    alert('Esta transferencia ya está finalizada.');
    return;
  }

  descargarArchivoSolicitudes(
    [abono],
    `solicitud_${tipoEjecucion.toLowerCase()}_${abono.id}.xlsx`,
    tipoEjecucion
  );

  const email =
    (
      auth.currentUser?.email ||
      ''
    ).toLowerCase();

  try {
    const refAbono =
      doc(
        db,
        RUTA_ABONOS,
        abono.id
      );

    const batch =
      writeBatch(db);

    batch.update(
      refAbono,
      {
        estadoSolicitudPago:
          'EXPORTADO',

        'solicitudPago.estado':
          'EXPORTADO',

        'solicitudPago.exportadoAt':
          serverTimestamp(),

        'solicitudPago.exportadoByEmail':
          email,

        updatedAt:
          serverTimestamp(),

        updatedByEmail:
          email
      }
    );

    const refHistorial =
      doc(
        collection(
          db,
          RUTA_ABONOS,
          abono.id,
          'Historial'
        )
      );

    batch.set(
      refHistorial,
      {
        tipoCambio:
          'SOLICITUD_PAGO_EXPORTADA',

        motivoCambio:
          `Solicitud ${tipoEjecucion} exportada individualmente`,

        estadoAnterior:
          normalizarEstadoEjecucion(
            abono.estadoSolicitudPago
          ),

        estadoNuevo:
          'EXPORTADO',

        tipoEjecucion,

        changedAt:
          serverTimestamp(),

        changedByEmail:
          email
      }
    );

    await batch.commit();

    await cargarAbonos();

    if (!ES_VISTA_MOVIL) {
      renderAbonos();
    }

  } catch (error) {
    console.warn(
      'El Excel se descargó, pero no se pudo actualizar el estado:',
      error
    );
  }
}


async function exportarSolicitudesPago() {
  const tipoEjecucion =
    el('tipoSolicitudExportar')?.value;

  if (!tipoEjecucion) {
    alert(
      'Debe seleccionar el tipo de solicitudes.'
    );

    return;
  }

  const lista =
    abonosFiltrados()
      .filter(abono =>
        Boolean(abono.solicitudPago) &&
        !validarEjecucionCaja(abono) &&
        normalizarEstadoEjecucion(
          abono.estadoSolicitudPago
        ) === 'SOLICITADO' &&
        obtenerTipoEjecucion(abono) ===
          tipoEjecucion
      );

  if (!lista.length) {
    alert(
      `No hay solicitudes ${tipoEjecucion} pendientes de exportar con los filtros seleccionados.`
    );

    return;
  }

  if (lista.some(x=>x.abonoMasivoCoordinador)) { await exportarConAbonosCoordinadores(lista,tipoEjecucion,false); return; }
  const fecha =
    new Date()
      .toISOString()
      .slice(0, 10);

  descargarArchivoSolicitudes(
    lista,
    `solicitudes_${tipoEjecucion.toLowerCase()}_${fecha}.xlsx`,
    tipoEjecucion
  );

  const email =
    (
      auth.currentUser?.email ||
      ''
    ).toLowerCase();

  try {
    const batch =
      writeBatch(db);

    lista.forEach(abono => {
      const refAbono =
        doc(
          db,
          RUTA_ABONOS,
          abono.id
        );

      batch.update(
        refAbono,
        {
          estadoSolicitudPago:
            'EXPORTADO',

          'solicitudPago.estado':
            'EXPORTADO',

          'solicitudPago.exportadoAt':
            serverTimestamp(),

          'solicitudPago.exportadoByEmail':
            email,

          updatedAt:
            serverTimestamp(),

          updatedByEmail:
            email
        }
      );

      const refHistorial =
        doc(
          collection(
            db,
            RUTA_ABONOS,
            abono.id,
            'Historial'
          )
        );

      batch.set(
        refHistorial,
        {
          tipoCambio:
            'SOLICITUD_PAGO_EXPORTADA',

          motivoCambio:
            `Solicitud ${tipoEjecucion} exportada`,

          estadoAnterior:
            'SOLICITADO',

          estadoNuevo:
            'EXPORTADO',

          tipoEjecucion,

          changedAt:
            serverTimestamp(),

          changedByEmail:
            email
        }
      );
    });

    await batch.commit();

    await cargarAbonos();

    if (!ES_VISTA_MOVIL) {
      renderAbonos();
    }

    cerrarExportarSolicitudes();

    alert(
      `✅ ${lista.length} solicitud(es) ${tipoEjecucion} exportada(s).`
    );

  } catch (error) {
    console.error(error);

    alert(
      `El archivo fue generado, pero no se pudieron actualizar todos los estados: ${
        error.message || error
      }`
    );
  }
}

function abrirConfirmarPago() {
  const abono =
    ABONO_SOLICITUD_ACTUAL;

  if (!abono?.id) {
    alert(
      'No se encontró el abono seleccionado.'
    );

    return;
  }

  const estadoActual =
    normalizarEstadoEjecucion(
      abono.estadoSolicitudPago
    );

  if (el('estadoSolicitudResumen')) {
    el('estadoSolicitudResumen').textContent =
      `Estado actual: ${
        estadoActual === 'SOLICITADO'
          ? 'PENDIENTE DE EXPORTAR'
          : estadoActual
      }`;
  }

  el('pagoNuevoEstado').value =
    estadoActual === 'NO_SOLICITADO'
      ? 'SOLICITADO'
      : estadoActual;

  for(const opcion of el('pagoNuevoEstado').options) opcion.disabled=Boolean(abono.abonoMasivoCoordinador)&&!(opcion.value==='ANULADO'||(estadoActual==='EXPORTADO'&&opcion.value==='FINALIZADO'));
  if(abono.abonoMasivoCoordinador)el('pagoNuevoEstado').value=estadoActual==='EXPORTADO'?'FINALIZADO':'ANULADO';
  el('pagoObservacionEstado').placeholder=abono.abonoMasivoCoordinador?'Referencia bancaria o motivo de anulación':'';
  el('pagoFechaEjecucion').value =
    nowISODate();

  el('pagoObservacionEstado').value =
    '';

  el('pagoTipoDocumento').value =
    '';

  el('pagoNumeroDocumento').value =
    '';

  el('pagoArchivo').value =
    '';

  if (el('pagoNumeroCheque')) {
    el('pagoNumeroCheque').value =
      abono.solicitudPago
        ?.cheque
        ?.numeroCheque ||
      '';
  }

  if (el('pagoFechaCheque')) {
    el('pagoFechaCheque').value =
      abono.solicitudPago
        ?.cheque
        ?.fechaEmision ||
      nowISODate();
  }

  actualizarCamposEstadoEjecucion();

  el('confirmarPagoModal')
    .classList
    .add('open');
}


function actualizarCamposEstadoEjecucion() {
  const nuevoEstado =
    el('pagoNuevoEstado')?.value;

  const tipoEjecucion =
    obtenerTipoEjecucion(
      ABONO_SOLICITUD_ACTUAL || {}
    );

  el('datosChequeEjecutado')
    ?.classList.toggle(
      'hidden',
      !(
        tipoEjecucion === 'CHEQUE' &&
        nuevoEstado === 'FINALIZADO'
      )
    );
}


function cerrarConfirmarPago() {
  el('confirmarPagoModal')
    ?.classList
    .remove('open');
}


async function confirmarPagoEjecutado() {
  const abono =
    ABONO_SOLICITUD_ACTUAL;

  if (!abono?.id) {
    alert(
      'No se encontró el abono seleccionado.'
    );

    return;
  }

  const nuevoEstado =
    el('pagoNuevoEstado').value;
  if (abono.abonoMasivoCoordinador) { await confirmarEstadoAbonoCoordinador(abono,nuevoEstado); return; }

  const observacion =
    el('pagoObservacionEstado')
      .value
      .trim();

  const fechaEjecucion =
    el('pagoFechaEjecucion').value;

  const tipoDocumento =
    el('pagoTipoDocumento').value;

  const numeroDocumento =
    limpiarIdentificadorPago(el('pagoNumeroDocumento').value);

  const file =
    el('pagoArchivo').files[0] ||
    null;

  if (
    tipoDocumento &&
    !file
  ) {
    alert(
      'Debe seleccionar el archivo del documento.'
    );

    return;
  }

  if (
    file &&
    !tipoDocumento
  ) {
    alert(
      'Debe indicar qué tipo de documento está adjuntando.'
    );

    return;
  }

  if (
    file &&
    [
      'FACTURA',
      'BOLETA',
      'COMPROBANTE'
    ].includes(
      normalizarTipoDocumento(
        tipoDocumento
      )
    ) &&
    !numeroDocumento
  ) {
    alert(
      'Debe indicar el número del documento.'
    );

    return;
  }

  const tipoEjecucion =
    obtenerTipoEjecucion(abono);

  const errorCaja = nuevoEstado === 'FINALIZADO' ? validarEjecucionCaja(abono) : '';
  if (errorCaja) {
    alert(errorCaja);
    return;
  }

  if (
    tipoEjecucion === 'CHEQUE' &&
    nuevoEstado === 'FINALIZADO' &&
    !el('pagoNumeroCheque')
      .value
      .trim()
  ) {
    alert(
      'Debe indicar el número del cheque.'
    );

    return;
  }

  if (
    nuevoEstado === 'ANULADO' &&
    !observacion
  ) {
    alert(
      'Debe indicar el motivo de la anulación.'
    );

    return;
  }

  const estadoActual =
    normalizarEstadoEjecucion(
      abono.estadoSolicitudPago
    );

  if (
    estadoActual === nuevoEstado &&
    !file &&
    !observacion &&
    !(
      tipoEjecucion === 'CHEQUE' &&
      nuevoEstado === 'FINALIZADO'
    )
  ) {
    alert(
      'No hay cambios para guardar.'
    );

    return;
  }

  if (
    !confirm(
      `¿Confirma cambiar el estado de ${estadoActual} a ${nuevoEstado}?`
    )
  ) {
    return;
  }

  const btn =
    el('btnConfirmarPagoEjecutado');

  btn.disabled = true;

  try {
    const email =
      (
        auth.currentUser?.email ||
        ''
      ).toLowerCase();

    if (!email) {
      throw new Error(
        'No se pudo identificar al usuario conectado.'
      );
    }

    const refAbono =
      doc(
        db,
        RUTA_ABONOS,
        abono.id
      );

    const snap =
      await getDoc(refAbono);

    if (!snap.exists()) {
      throw new Error(
        'El abono ya no existe.'
      );
    }

    const actual =
      snap.data() || {};

    const estadoAnterior =
      normalizarEstadoEjecucion(
        actual.estadoSolicitudPago
      );

    let archivos =
      obtenerArchivosAbono(actual);

    let estadoFactura = obtenerEstadoFacturaAbono(actual);

    let documentoAdjuntado =
      null;

    if (file) {
      archivos =
        await subirArchivosAbono(
          [
            {
              file,
              tipoDocumento,
              numeroDocumento
            }
          ],
          actual,
          abono.id,
          archivos
        );

      documentoAdjuntado =
        archivos[
          archivos.length - 1
        ];

      if (
        estadoFactura !== 'NO_APLICA' &&
        ['FACTURA', 'BOLETA'].includes(
          normalizarTipoDocumento(tipoDocumento)
        )
      ) {
        estadoFactura = 'COMPLETA';
      }
    }

    const actualizacion = {
      archivos,

      comprobanteURL:
        archivos[0]?.url ||
        actual.comprobanteURL ||
        '',

      estadoFactura,

      pendienteFactura:
        estadoFactura ===
        'PENDIENTE',

      facturaNoAplica:
        estadoFactura ===
        'NO_APLICA',

      estadoSolicitudPago:
        nuevoEstado,

      'solicitudPago.estado':
        nuevoEstado,

      updatedAt:
        serverTimestamp(),

      updatedByEmail:
        email,

      version:
        Number(actual.version || 1) + 1
    };

    if (nuevoEstado === 'SOLICITADO') {
      actualizacion[
        'solicitudPago.reabiertoAt'
      ] = serverTimestamp();

      actualizacion[
        'solicitudPago.reabiertoByEmail'
      ] = email;
    }

    if (nuevoEstado === 'EXPORTADO') {
      actualizacion[
        'solicitudPago.exportadoAt'
      ] = serverTimestamp();

      actualizacion[
        'solicitudPago.exportadoByEmail'
      ] = email;
    }

    if (nuevoEstado === 'FINALIZADO') {
      actualizacion[
        'solicitudPago.finalizadoAt'
      ] = serverTimestamp();

      actualizacion[
        'solicitudPago.finalizadoByEmail'
      ] = email;

      actualizacion[
        'solicitudPago.fechaEjecucion'
      ] =
        fechaEjecucion ||
        nowISODate();
    }

    if (nuevoEstado === 'ANULADO') {
      actualizacion[
        'solicitudPago.anuladoAt'
      ] = serverTimestamp();

      actualizacion[
        'solicitudPago.anuladoByEmail'
      ] = email;

      actualizacion[
        'solicitudPago.motivoAnulacion'
      ] = observacion;
    }

    if (
      tipoEjecucion === 'CHEQUE' &&
      nuevoEstado === 'FINALIZADO'
    ) {
      actualizacion[
        'solicitudPago.cheque.numeroCheque'
      ] =
        el('pagoNumeroCheque')
          .value
          .trim();

      actualizacion[
        'solicitudPago.cheque.fechaEmision'
      ] =
        el('pagoFechaCheque').value;
    }

    const batch =
      writeBatch(db);

    batch.update(
      refAbono,
      actualizacion
    );

    const refHistorial =
      doc(
        collection(
          db,
          RUTA_ABONOS,
          abono.id,
          'Historial'
        )
      );

    batch.set(
      refHistorial,
      {
        versionAnterior:
          Number(actual.version || 1),

        datosAnteriores:
          actual,

        tipoCambio:
          'ESTADO_EJECUCION_CAMBIADO',

        motivoCambio:
          observacion ||
          `Estado de ejecución cambiado de ${estadoAnterior} a ${nuevoEstado}`,

        estadoAnterior,

        estadoNuevo:
          nuevoEstado,

        tipoEjecucion,

        documentoAdjuntado,

        fechaEjecucion:
          fechaEjecucion || '',

        changedAt:
          serverTimestamp(),

        changedByEmail:
          email
      }
    );

    await batch.commit();

    await cargarAbonos();

    if (!ES_VISTA_MOVIL) {
      renderAbonos();
    }

    cerrarConfirmarPago();
    cerrarSolicitudPago();

    alert(
      '✅ Estado de ejecución actualizado correctamente.'
    );

  } catch (error) {
    console.error(
      'Error cambiando estado de ejecución:',
      error
    );

    alert(
      `No se pudo cambiar el estado: ${
        error.message || error
      }`
    );

  } finally {
    btn.disabled = false;
  }
}

function mostrarConfirmacionAbono(datos = {}) {
  el('confirmacionIdRegistro').textContent =
    datos.idRegistro ||
    '—';

  const proveedor =
    datos.tipo === 'hotel'
      ? datos.hotelNombre
      : datos.proveedorNombre;

  el('confirmacionProveedor').textContent =
    proveedor || '—';

  el('confirmacionServicio').textContent =
    datos.servicioNombre ||
    datos.nota ||
    '—';

  el('confirmacionMonto').textContent =
    `${datos.moneda || 'CLP'} ${fmtNumero(datos.monto || 0)}`;

  el('confirmacionAbonoModal')
    .classList.add('open');

  document.body.style.overflow = 'hidden';
}

function cerrarConfirmacionAbono() {
  el('confirmacionAbonoModal')
    .classList.remove('open');

  document.body.style.overflow = '';
}

function rutaEspejoValidadaAbono(datos, abonoId) {
  const ruta = String(datos.rutaDestino || '').replace(/\/+$/, '');
  if (!['actividad','hotel'].includes(datos.tipo)) return '';
  const ano = String(datos.ano || '');
  let esperada;
  if (datos.tipo === 'actividad') {
    if (!datos.servicioId || !datos.destino) throw new Error('Selecciona una actividad vigente.');
    esperada = `ServiciosPorAno/${ano}/Destinos/${datos.destino}/Listado/${datos.servicioId}/Abonos`;
  } else {
    if (!datos.hotelKey || !datos.destino) throw new Error('Selecciona un hotel vigente.');
    esperada = `FinanzasHotelesAbonos/${hotelFinKey({ano, destino:datos.destino, hotelKey:datos.hotelKey})}/Abonos`;
  }
  if (!/^\d{4}$/.test(ano) || ruta !== esperada) {
    throw new Error('La vinculación del abono no coincide con la selección. Vuelve a seleccionar el servicio u hotel.');
  }
  return `${ruta}/${abonoId}`;
}
async function validarActividadAbonoVigente(datos) {
  const ruta = rutaEspejoValidadaAbono(datos, 'validacion');
  if (datos.tipo !== 'actividad') return;
  const padre = ruta.split('/').slice(0,-2).join('/');
  const snap = await getDoc(doc(db, padre));
  if (!snap.exists()) throw new Error('El servicio vinculado ya no existe. Selecciona el servicio vigente antes de guardar; no registres un pago duplicado.');
}
async function guardarRegistroAbonoConEspejo(datos, abonoId, archivos, email, esEdicion, version, documento) {
  const ruta = rutaEspejoValidadaAbono(datos, abonoId);
  const central = doc(db, RUTA_ABONOS, abonoId);
  await runTransaction(db, async tx => {
    const actual = await tx.get(central);
    if (esEdicion && !actual.exists()) throw new Error('El abono ya no existe.');
    if (!esEdicion && actual.exists()) throw new Error('El abono ya fue registrado. Recarga antes de continuar.');
    if (esEdicion && Number(actual.data().version || 1) !== Number(version)-1) {
      throw new Error('Otra persona modificó este abono. Recarga y vuelve a editar.');
    }
    if (datos.tipo === 'actividad') {
      const servicio = await tx.get(doc(db, ruta.split('/').slice(0,-2).join('/')));
      if (!servicio.exists()) throw new Error('El servicio ya no existe. Vuelve a seleccionarlo.');
    }
    let anteriorRef = null;
    const viejo = actual.exists() ? actual.data() : null;
    if (viejo && esCajaCoordinador(viejo) &&
        normalizarEstadoEjecucion(viejo.estadoSolicitudPago) === 'FINALIZADO' &&
        (Number(viejo.monto) !== Number(datos.monto) || viejo.moneda !== datos.moneda)) {
      throw new Error('El monto y la moneda de una transferencia finalizada no se pueden editar.');
    }
    if (viejo?.rutaDestino && `${viejo.rutaDestino.replace(/\/+$/,'')}/${abonoId}` !== ruta) {
      // Solo se archiva una copia en una ruta reconocida; nunca un documento arbitrario.
      const anteriorPath = `${viejo.rutaDestino.replace(/\/+$/,'')}/${abonoId}`;
      if (/^(ServiciosPorAno\/[^/]+\/Destinos\/[^/]+\/Listado\/[^/]+\/Abonos|FinanzasHotelesAbonos\/[^/]+\/Abonos)\/[^/]+$/.test(anteriorPath)) {
        const ref = doc(db, anteriorPath);
        const snap = await tx.get(ref);
        if (snap.exists()) anteriorRef = ref;
      }
    }
    if (esEdicion) tx.update(central, documento);
    else tx.set(central, documento);
    if (ruta) {
      tx.set(doc(db, ruta), limpiarNulosObjeto(datosParaEspejo(
        datos, abonoId, archivos, email, esEdicion, version
      )), {merge:true});
      if (datos.tipo === 'hotel') {
        tx.set(doc(db, ruta.split('/').slice(0,-2).join('/')), {
          anoTarifa:String(datos.ano), destino:datos.destino,
          hotelKey:datos.hotelKey, hotelId:datos.hotelId || '', hotelNombre:datos.hotelNombre || '',
          updatedAt:serverTimestamp(), updatedByEmail:email
        }, {merge:true});
      }
    }
    if (anteriorRef) tx.update(anteriorRef, {
      estado:'ARCHIVADO', motivoArchivo:'VINCULACION_REEMPLAZADA',
      abonoOperacionId:abonoId, updatedAt:serverTimestamp(), updatedByEmail:email
    });
  });
}

async function guardarAbono({
  solicitarDespues = false
} = {}) {
  const error =
    validarFormulario();

  if (error) {
    alert(error);
    return null;
  }

  const btnGuardar =
    el('btnGuardarAbono');

  const btnGuardarYSolicitar =
    el('btnGuardarYSolicitar');

  const eraEdicion =
    Boolean(abonoEditandoId);

  btnGuardar.disabled = true;

  if (btnGuardarYSolicitar) {
    btnGuardarYSolicitar.disabled = true;
  }

  setEstadoFormulario(
    'Guardando...'
  );

  try {
    const datos =
      obtenerDatosFormulario();

    await validarActividadAbonoVigente(datos);

    const email =
      (
        auth.currentUser?.email ||
        ''
      ).toLowerCase();

    sincronizarArchivosNuevos();

    if (!email) {
      throw new Error(
        'No se pudo identificar al usuario conectado.'
      );
    }

    let abonoId = abonoEditandoId;
    let documentoFinal = null;

    if (!abonoId) {
      setEstadoFormulario(
        'Asignando ID de registro...'
      );
    
      const datosRegistro =
        await reservarIdRegistroAbono();
    
      const refCentral = doc(
        collection(
          db,
          RUTA_ABONOS
        )
      );
    
      abonoId = refCentral.id;
    
      setEstadoFormulario(
        `Subiendo documentos · ${datosRegistro.idRegistro}...`
      );
    
      const archivos =
        await subirArchivosAbono(
          ARCHIVOS_NUEVOS_CONFIG,
          datos,
          abonoId,
          []
        );

      const documento = {
        ...datos,
      
        idRegistro:
          datosRegistro.idRegistro,
      
        correlativoRegistro:
          datosRegistro.correlativo,
      
        fechaIngresoContable:
          datosRegistro.fechaIngresoContable,
      
        fechaIngresoContableCodigo:
          datosRegistro.fechaIngresoContableCodigo,
      
        archivos,

        comprobanteURL:
          archivos[0]?.url || '',

        estadoSolicitudPago:
          'NO_SOLICITADO',

        solicitudPago:
          null,

        fechaRegistro:
          serverTimestamp(),

        createdAt:
          serverTimestamp(),

        createdByEmail:
          email,

        updatedAt:
          null,

        updatedByEmail:
          '',

        archivedAt:
          null,

        archivedByEmail:
          '',

        version:
          1
      };

      await guardarRegistroAbonoConEspejo(
        documento, abonoId, archivos, email, false, 1, documento
      );

      documentoFinal = {
        id: abonoId,
        ...documento
      };

    } else {
      const refCentral = doc(
        db,
        RUTA_ABONOS,
        abonoId
      );

      const snapActual =
        await getDoc(refCentral);

      if (!snapActual.exists()) {
        throw new Error(
          'El abono que intenta editar ya no existe.'
        );
      }

      const anterior =
        snapActual.data() || {};

      const versionAnterior =
        Number(anterior.version || 1);

      const nuevaVersion =
        versionAnterior + 1;

      const motivoCambio =
        el('abMotivoCambio')
          .value
          .trim();

      await addDoc(
        collection(
          db,
          RUTA_ABONOS,
          abonoId,
          'Historial'
        ),
        {
          versionAnterior,
          datosAnteriores:
            anterior,

          motivoCambio,

          tipoCambio:
            'EDICION_ABONO',

          changedAt:
            serverTimestamp(),

          changedByEmail:
            email
        }
      );

      const archivosExistentes =
        obtenerArchivosAbono(
          anterior
        );

      const archivos =
        await subirArchivosAbono(
          ARCHIVOS_NUEVOS_CONFIG,
          datos,
          abonoId,
          archivosExistentes
        );

      const documentoActualizado = {
        ...datos,

        archivos,

        comprobanteURL:
          archivos[0]?.url ||
          anterior.comprobanteURL ||
          '',

        estado:
          'EDITADO',

        version:
          nuevaVersion,

        updatedAt:
          serverTimestamp(),

        updatedByEmail:
          email,

        motivoUltimoCambio:
          motivoCambio
      };

      await guardarRegistroAbonoConEspejo(
        {...anterior, ...documentoActualizado}, abonoId, archivos, email,
        true, nuevaVersion, documentoActualizado
      );

      documentoFinal = {
        id: abonoId,
        ...anterior,
        ...documentoActualizado
      };
    }

    ULTIMO_ABONO_GUARDADO = {
      ...documentoFinal
    };

    await cargarAbonos();

    const abonoGuardado =
      ABONOS.find(
        item =>
          item.id === abonoId
      ) || {
        ...documentoFinal,
        id: abonoId
      };

    poblarFiltrosGenerales();
    renderAbonos();

    if (solicitarDespues) {
      if (!ES_VISTA_MOVIL) {
        cerrarModalAbono({
          limpiar: false,
          forzar: true
        });
      }
    
      await abrirSolicitudPago(
        abonoGuardado
      );
    
      /*
       * En escritorio limpiamos el formulario que quedó
       * detrás del modal de solicitud.
       *
       * En móvil lo mantenemos estable hasta que termine
       * el proceso de solicitud.
       */
      if (!ES_VISTA_MOVIL) {
        limpiarFormulario();
      }
    
      return abonoGuardado;
    }

    const datosConfirmacion = {
      ...abonoGuardado
    };

    limpiarFormulario();

    if (!ES_VISTA_MOVIL) {
      cerrarModalAbono({
        limpiar: false,
        forzar: true
      });
    }

    if (esVistaMovil()) {
      mostrarConfirmacionAbono(
        datosConfirmacion
      );
    } else {
      alert(
        eraEdicion
          ? '✅ Abono actualizado correctamente.'
          : '✅ Abono registrado correctamente.'
      );
    }

    return abonoGuardado;

  } catch (error) {
    console.error(error);

    setEstadoFormulario(
      error.message ||
      'No se pudo guardar.',
      true
    );

    alert(
      `No se pudo guardar el abono: ${
        error.message || error
      }`
    );

    return null;

  } finally {
    btnGuardar.disabled = false;

    if (btnGuardarYSolicitar) {
      btnGuardarYSolicitar.disabled =
        false;
    }
  }
}

function limpiarFormulario() {
  cajaEditada = null;
  cargaCaja++;
  el('abTipoCaja').disabled = false;
  el('abAno').disabled = false;
  el('abTipoActividad').disabled = false;
  el('abTipoHotel').disabled = false;
  el('abTipoOtro').disabled = false;
  delete el('abReferencia').dataset.glosaCaja;
  abonoEditandoId = null;
  comprobanteActualURL = '';
  
  ARCHIVOS_ACTUALES = [];
  ARCHIVOS_NUEVOS_CONFIG = [];
  ABONO_SOLICITUD_ACTUAL = null;
  
  ENTIDAD_SELECCIONADA = null;

  if (el('abonoModalTitulo')) {
    el('abonoModalTitulo').textContent = 'Agregar abono';
  }

  el('btnGuardarAbono').innerHTML = `
    <span class="material-symbols-outlined">
      save
    </span>
  
    Guardar abono
  `;
  
  el('btnGuardarYSolicitar').innerHTML = `
    <span class="material-symbols-outlined">
      account_balance
    </span>
  
    Guardar y solicitar ejecución
  `;

  el('btnCancelarEdicion').classList.add('hidden');
  el('motivoCambioWrap').classList.add('hidden');

  el('abTipoActividad').checked = true;
  el('abTipoHotel').checked = false;
  el('abTipoOtro').checked = false;

  const anoComercial = getAnoComercialActual();
  const opcionesAno = [...el('abAno').options];
  
  if (
    opcionesAno.some(
      opcion => opcion.value === anoComercial
    )
  ) {
    el('abAno').value = anoComercial;
  }

  el('abIdRegistro').value =
    '---';
  el('abFechaPago').value = nowISODate();
  el('abMoneda').value = 'CLP';
  el('abMonto').value = '';
  el('abFormaPago').value = 'transferencia';
  el('abReferencia').value = '';
  el('abNota').value = '';
  
  cargarAplicacionAbono();
  
  el('abMotivoCambio').value = '';
  el('abComprobantes').value = '';
  el('abEstadoFactura').value = 'PENDIENTE';
  
  pintarArchivosFormulario();

  otroEditado=null;
  el('abOtroProveedorPrevio').value='';
  el('abOtroGastoPrevio').value='';
  el('abOtroDestinatario').value = '';
  el('abOtroCategoria').value = 'transporte';
  el('abOtroConcepto').value = '';

  poblarDestinosFormulario({
    conservarDestino: false,
    conservarSeleccion: false
  });

  actualizarVistaTipo();
  setEstadoFormulario('');
}

function asegurarFormaPagoDisponible(
  formaPago = ''
) {
  const select =
    el('abFormaPago');

  if (
    !select ||
    !formaPago
  ) {
    return;
  }

  /*
   * Quitamos opciones legacy agregadas durante
   * una edición anterior.
   */
  [...select.options]
    .filter(
      option =>
        option.dataset.legacy === 'true'
    )
    .forEach(
      option =>
        option.remove()
    );

  const existe =
    [...select.options]
      .some(
        option =>
          option.value === formaPago
      );

  if (existe) {
    return;
  }

  const option =
    document.createElement(
      'option'
    );

  option.value =
    formaPago;

  option.textContent =
    `${formaPago} (registro anterior)`;

  option.dataset.legacy =
    'true';

  select.appendChild(option);
}

function iniciarEdicion(abono) {
  if (abono.abonoMasivoCoordinador) { void editarAbonoCoordinador(abono); return; }
  abonoEditandoId = abono.id;

  comprobanteActualURL =
    abono.comprobanteURL || '';

  ARCHIVOS_ACTUALES =
    obtenerArchivosAbono(abono);
  
  ABONO_SOLICITUD_ACTUAL = abono;

  if (el('abonoModalTitulo')) {
    el('abonoModalTitulo').textContent =
      `Editar abono · versión ${Number(abono.version || 1)}`;
  }

  el('btnGuardarAbono').innerHTML = `
    <span class="material-symbols-outlined">
      save_as
    </span>
  
    Guardar cambios
  `;
  
  el('btnGuardarYSolicitar').innerHTML = `
    <span class="material-symbols-outlined">
      account_balance
    </span>
  
    Guardar cambios y solicitar ejecución
  `;

  el('btnCancelarEdicion').classList.remove('hidden');
  el('motivoCambioWrap').classList.remove('hidden');

  const tipo = abono.tipo || 'actividad';
  cajaEditada = esCajaCoordinador(abono) ? abono : null;
  el('abTipoCaja').checked = Boolean(cajaEditada);
  el('abTipoCaja').disabled = !cajaEditada;
  el('abTipoActividad').disabled = Boolean(cajaEditada);
  el('abTipoHotel').disabled = Boolean(cajaEditada);
  el('abTipoOtro').disabled = Boolean(cajaEditada);
  el('abAno').disabled = Boolean(cajaEditada);

  el('abTipoActividad').checked =
    tipo === 'actividad';

  el('abTipoHotel').checked =
    tipo === 'hotel';

  el('abTipoOtro').checked =
    tipo === 'otro';

  if (
    [...el('abAno').options].some(
      opcion =>
        opcion.value === String(abono.ano)
    )
  ) {
    el('abAno').value =
      String(abono.ano);
  }

  poblarDestinosFormulario({
    conservarDestino: false,
    conservarSeleccion: true
  });

  const opcionDestino =
    [...el('abDestino').options].find(
      opcion =>
        norm(opcion.value) ===
        norm(abono.destino)
    );

  if (opcionDestino) {
    el('abDestino').value =
      opcionDestino.value;
  }

  if (tipo === 'actividad') {
    ENTIDAD_SELECCIONADA = {
      tipo: 'actividad',

      ano: String(abono.ano || ''),
      destino: abono.destino || '',

      proveedorId:
        abono.proveedorId ||
        slug(abono.proveedorNombre),

      proveedorNombre:
        abono.proveedorNombre || '',

      servicioId:
        abono.servicioId || '',

      servicioNombre:
        abono.servicioNombre || '',

      hotelId: '',
      hotelKey: '',
      hotelNombre: '',

      moneda: normalizarMoneda(
        abono.moneda || 'CLP'
      )
    };

    seleccionarEntidad(
      ENTIDAD_SELECCIONADA
    );
  }

  if (tipo === 'hotel') {
    ENTIDAD_SELECCIONADA = {
      tipo: 'hotel',

      ano: String(abono.ano || ''),
      destino: abono.destino || '',

      proveedorId: '',
      proveedorNombre: '',

      servicioId: '',
      servicioNombre: 'ALOJAMIENTO',

      hotelId:
        abono.hotelId || '',

      hotelKey:
        abono.hotelKey ||
        hotelKeyNormalizado(
          abono.hotelNombre
        ),

      hotelNombre:
        abono.hotelNombre || '',

      moneda: normalizarMoneda(
        abono.moneda || 'CLP'
      )
    };

    seleccionarEntidad(
      ENTIDAD_SELECCIONADA
    );
  }

  if (tipo === 'otro') {
    otroEditado={proveedorId:abono.proveedorId,vinculo:abono.gastoOtroId||abono.id};
    el('abOtroProveedorPrevio').value='';
    el('abOtroGastoPrevio').value='';
    limpiarSeleccionEntidad();

    el('abOtroDestinatario').value =
      abono.proveedorNombre || '';

    el('abOtroCategoria').value =
      abono.categoriaOtro || 'otro';

    el('abOtroConcepto').value =
      abono.servicioNombre || '';
  }

  actualizarVistaTipo();

  el('abIdRegistro').value =
    abono.idRegistro ||
    'SIN ID REGISTRO';
  
  el('abFechaPago').value =
    abono.fechaPago ||
    abono.fecha ||
    nowISODate();

  el('abMoneda').value =
    normalizarMoneda(
      abono.moneda || 'CLP'
    );

  el('abMonto').value =
    Number(abono.monto || 0);

  const formaPagoActual =
    abono.formaPago ||
    'transferencia';
  
  asegurarFormaPagoDisponible(
    formaPagoActual
  );
  
  el('abFormaPago').value =
    formaPagoActual;

  el('abReferencia').value =
    abono.referencia || '';

  el('abNota').value =
    abono.nota || '';

  cargarAplicacionAbono(abono);

  el('abMotivoCambio').value = '';
  
  el('abComprobantes').value = '';
  
  el('abEstadoFactura').value = obtenerEstadoFacturaAbono(abono);
  
  pintarArchivosFormulario();
  
  abrirModalAbono();
}

async function archivarAbono(abono) {
  if (abono.abonoMasivoCoordinador) { await anularAbonoCoordinador(abono); return; }
  if (!confirm(`¿Archivar el abono de ${abono.moneda} ${fmtNumero(abono.monto)}?`)) {
    return;
  }

  const motivo = prompt('Indique el motivo del archivo:');

  if (!String(motivo || '').trim()) {
    alert('Debe indicar el motivo.');
    return;
  }

  try {
    const email = (auth.currentUser?.email || '').toLowerCase();
    const refCentral = doc(db, RUTA_ABONOS, abono.id);
    const snapActual = await getDoc(refCentral);

    if (!snapActual.exists()) {
      throw new Error('El abono ya no existe.');
    }

    const anterior = snapActual.data() || {};

    await addDoc(
      collection(db, RUTA_ABONOS, abono.id, 'Historial'),
      {
        versionAnterior: Number(anterior.version || 1),
        datosAnteriores: anterior,
        motivoCambio: String(motivo).trim(),
        tipoCambio: 'ARCHIVO',
        changedAt: serverTimestamp(),
        changedByEmail: email
      }
    );

    const nuevaVersion = Number(anterior.version || 1) + 1;

    await updateDoc(refCentral, {
      estado: 'ARCHIVADO',
      version: nuevaVersion,
      archivedAt: serverTimestamp(),
      archivedByEmail: email,
      motivoArchivo: String(motivo).trim()
    });

    if (anterior.rutaDestino) {
      await setDoc(
        doc(db, `${anterior.rutaDestino}/${abono.id}`),
        {
          estado: 'ARCHIVADO',
          version: nuevaVersion,
          archivedAt: serverTimestamp(),
          archivedByEmail: email
        },
        { merge: true }
      );
    }

    await cargarAbonos();
    renderAbonos();

    alert('✅ Abono archivado.');
  } catch (error) {
    console.error(error);
    alert(`No se pudo archivar: ${error.message || error}`);
  }
}

async function mostrarHistorial(abono) {
  const contenido = el('historialContenido');
  contenido.innerHTML = '<p class="muted">Cargando historial...</p>';
  el('historialModal').classList.add('open');

  try {
    const snap = await getDocs(
      collection(db, RUTA_ABONOS, abono.id, 'Historial')
    );

    const cambios = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => {
        const fa = a.changedAt?.toMillis?.() || 0;
        const fb = b.changedAt?.toMillis?.() || 0;
        return fb - fa;
      });

    if (!cambios.length) {
      contenido.innerHTML = `
        <div class="history-item">
          <strong>Creación del abono</strong>
    
          <div class="muted" style="margin-top:.25rem;">
            ${escapeHTML(
              formatTimestamp(
                abono.createdAt ||
                abono.fechaRegistro
              )
            )}
            ·
            ${escapeHTML(
              abono.createdByEmail ||
              'Usuario no identificado'
            )}
          </div>
    
          <div style="margin-top:.5rem;">
            Este abono no registra modificaciones posteriores.
          </div>
        </div>
      `;
    
      return;
    }

    const bloqueCreacion = `
      <div class="history-item">
        <strong>Creación del abono</strong>
    
        <div class="muted" style="margin-top:.25rem;">
          ${escapeHTML(
            formatTimestamp(
              abono.createdAt ||
              abono.fechaRegistro
            )
          )}
          ·
          ${escapeHTML(
            abono.createdByEmail ||
            'Usuario no identificado'
          )}
        </div>
    
        <div class="history-grid">
          <div>
            <span>ID registro</span>
            ${escapeHTML(
              abono.idRegistro ||
              'SIN ID'
            )}
          </div>
          
          <div>
            <span>Fecha ingreso contable</span>
            ${escapeHTML(
              abono.fechaIngresoContable ||
              '—'
            )}
          </div>
          
          <div>
            <span>Fecha pago</span>
            ${escapeHTML(
              abono.fechaPago ||
              abono.fecha ||
              '—'
            )}
          </div>
    
          <div>
            <span>Proveedor / hotel</span>
            ${escapeHTML(
              abono.proveedorNombre ||
              abono.hotelNombre ||
              '—'
            )}
          </div>
    
          <div>
            <span>Servicio</span>
            ${escapeHTML(
              abono.servicioNombre ||
              '—'
            )}
          </div>
    
          <div>
            <span>Moneda</span>
            ${escapeHTML(
              abono.moneda ||
              '—'
            )}
          </div>
    
          <div>
            <span>Monto</span>
            ${escapeHTML(
              fmtNumero(abono.monto || 0)
            )}
          </div>
    
          <div>
            <span>Forma de pago</span>
            ${escapeHTML(
              abono.formaPago ||
              '—'
            )}
          </div>
        </div>
      </div>
    `;

    contenido.innerHTML =
      bloqueCreacion +
      cambios.map(cambio => {
      const ant = cambio.datosAnteriores || {};

      return `
        <div class="history-item">
          <strong>
            Modificación posterior a la versión
            ${escapeHTML(cambio.versionAnterior || '')}
          
            ${
              cambio.tipoCambio
                ? `· ${escapeHTML(cambio.tipoCambio)}`
                : ''
            }
          </strong>

          <div class="muted" style="margin-top:.25rem;">
            Modificado el
            ${escapeHTML(
              formatTimestamp(cambio.changedAt)
            )}
          
            · por
            ${escapeHTML(
              cambio.changedByEmail ||
              'Usuario no identificado'
            )}
          </div>

          <div style="margin-top:.45rem;">
            <strong>Motivo:</strong>
            ${escapeHTML(cambio.motivoCambio || '—')}
          </div>

          <div class="history-grid">
            <div>
              <span>Fecha pago</span>
              ${escapeHTML(ant.fechaPago || ant.fecha || '—')}
            </div>
            <div>
              <span>Proveedor / hotel</span>
              ${escapeHTML(ant.proveedorNombre || ant.hotelNombre || '—')}
            </div>
            <div>
              <span>Servicio</span>
              ${escapeHTML(ant.servicioNombre || '—')}
            </div>
            <div>
              <span>Moneda</span>
              ${escapeHTML(ant.moneda || '—')}
            </div>
            <div>
              <span>Monto</span>
              ${escapeHTML(fmtNumero(ant.monto || 0))}
            </div>
            <div>
              <span>Forma</span>
              ${escapeHTML(ant.formaPago || '—')}
            </div>
            <div>
              <span>Referencia</span>
              ${escapeHTML(ant.referencia || '—')}
            </div>
            <div>
              <span>Estado</span>
              ${escapeHTML(ant.estado || '—')}
            </div>
          </div>

          <div style="margin-top:.5rem;">
            <strong>Nota anterior:</strong>
            ${escapeHTML(ant.nota || '—')}
          </div>
        </div>
      `;
    }).join('');
  } catch (error) {
    console.error(error);
    contenido.innerHTML = `
      <p style="color:#b91c1c;">No se pudo cargar el historial.</p>
    `;
  }
}

function abonosFiltrados() {
  const ano = el('filtroAno')?.value || '';
  const tipo = el('filtroTipo')?.value || '';
  const destino = el('filtroDestino')?.value || '';
  const estado = el('filtroEstado')?.value || '';
  const usuario = norm(el('filtroUsuario')?.value || '');
  const buscar = norm(el('filtroBuscar')?.value || '');

  return ABONOS.filter(abono => {
    const esArchivado =
      norm(abono.estado) === 'ARCHIVADO';

    /*
     * Vista normal: solamente abonos activos.
     * Vista archivados: solamente abonos archivados.
     */
    if (MOSTRAR_ARCHIVADOS && !esArchivado) {
      return false;
    }

    if (!MOSTRAR_ARCHIVADOS && esArchivado) {
      return false;
    }

    if (
      ano &&
      String(abono.ano) !== String(ano)
    ) {
      return false;
    }

    if (
      tipo &&
      abono.tipo !== tipo
    ) {
      return false;
    }

    if (
      destino &&
      norm(abono.destino) !== norm(destino)
    ) {
      return false;
    }

    /*
     * En la vista normal respeta el filtro de estado.
     * En archivados no hace falta, porque ya sabemos
     * que todos tienen estado ARCHIVADO.
     */
    if (
      !MOSTRAR_ARCHIVADOS &&
      estado &&
      norm(abono.estado) !== norm(estado)
    ) {
      return false;
    }

    if (
      usuario &&
      !norm(
        abono.updatedByEmail ||
        abono.createdByEmail ||
        ''
      ).includes(usuario)
    ) {
      return false;
    }

    if (buscar) {
      const bolsa = norm([
        abono.proveedorNombre,
        abono.hotelNombre,
        abono.servicioNombre,
        abono.destino,
        abono.nota,
        abono.referencia,
        abono.formaPago
      ].join(' '));

      if (!bolsa.includes(buscar)) {
        return false;
      }
    }

    return true;
  });
}

function aplicarLimiteAbonos(lista = []) {
  if (LIMITE_ABONOS === 'todos') {
    return lista;
  }

  const limite = Number(LIMITE_ABONOS || 10);

  return lista.slice(0, limite);
}

function renderResumen(lista = []) {
  const elementos = {
    CLP: el('sumCLP'),
    USD: el('sumUSD'),
    BRL: el('sumBRL'),
    ARS: el('sumARS')
  };

  if (
    !elementos.CLP ||
    !elementos.USD ||
    !elementos.BRL ||
    !elementos.ARS
  ) {
    return;
  }

  const totales = {
    CLP: 0,
    USD: 0,
    BRL: 0,
    ARS: 0
  };

  lista
    .filter(abono =>
      norm(abono.estado) !== 'ARCHIVADO' && !(abono.abonoMasivoCoordinador&&normalizarEstadoEjecucion(abono.estadoSolicitudPago)==='ANULADO')
    )
    .forEach(abono => {
      const moneda =
        normalizarMoneda(abono.moneda);

      totales[moneda] +=
        Number(abono.monto || 0);
    });

  elementos.CLP.textContent =
    `$${fmtNumero(totales.CLP)}`;

  elementos.USD.textContent =
    fmtNumero(totales.USD);

  elementos.BRL.textContent =
    fmtNumero(totales.BRL);

  elementos.ARS.textContent =
    fmtNumero(totales.ARS);
}

function alternarVistaArchivados() {
  MOSTRAR_ARCHIVADOS = !MOSTRAR_ARCHIVADOS;

  const boton = el('btnVerArchivados');
  const texto = el('textoBtnArchivados');
  const filtroEstado = el('filtroEstado');

  if (boton) {
    boton.classList.toggle(
      'activo',
      MOSTRAR_ARCHIVADOS
    );
  }

  if (texto) {
    texto.textContent = MOSTRAR_ARCHIVADOS
      ? 'Volver a activos'
      : 'Ver archivados';
  }

  /*
   * Al ver archivados, el filtro de estado deja
   * de ser necesario.
   */
  if (filtroEstado) {
    filtroEstado.disabled = MOSTRAR_ARCHIVADOS;

    if (MOSTRAR_ARCHIVADOS) {
      filtroEstado.value = '';
    }
  }

  LIMITE_ABONOS = 10;

  if (el('limiteAbonos')) {
    el('limiteAbonos').value = '10';
  }

  renderAbonos();
}

function formatearVersionAbono(version) {
  const numeroVersion = Math.max(
    1,
    Number(version || 1)
  );

  if (numeroVersion === 1) {
    return 'Original';
  }

  const cantidadCambios = numeroVersion - 1;

  return cantidadCambios === 1
    ? 'Modificado 1 vez'
    : `Modificado ${cantidadCambios} veces`;
}

let ordenTablaAbonos = {
  columna: null,
  direccion: 1
};

const comparadorTextoAbonos = new Intl.Collator('es-CL', {
  numeric: true,
  sensitivity: 'base'
});

function obtenerFechaOrdenAbono(valor) {
  if (!valor) return null;

  const milisegundos = typeof valor.toMillis === 'function'
    ? valor.toMillis()
    : valor instanceof Date
      ? valor.getTime()
      : Date.parse(valor);

  return Number.isFinite(milisegundos) ? milisegundos : null;
}

function obtenerNumeroOrdenAbono(valor) {
  if (valor === null || valor === undefined || String(valor).trim() === '') {
    return null;
  }

  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : null;
}

const COLUMNAS_ORDEN_ABONOS = [
  abono => abono.idRegistro,
  abono => obtenerFechaOrdenAbono(abono.fechaPago || abono.fecha),
  abono => abono.tipo,
  abono => abono.tipo === 'hotel' ? abono.hotelNombre : abono.proveedorNombre,
  abono => [abono.servicioNombre, abono.nota].filter(Boolean).join(' · '),
  abono => abono.destino,
  abono => obtenerNumeroOrdenAbono(abono.ano),
  abono => abono.moneda || 'CLP',
  abono => obtenerNumeroOrdenAbono(abono.monto),
  abono => abono.formaPago,
  abono => abono.referencia,
  abono => obtenerArchivosAbono(abono).length,
  abono => etiquetaEstadoFacturaAbono(abono),
  abono => {
    const estado = normalizarEstadoEjecucion(
      abono.estadoSolicitudPago || 'NO_SOLICITADO'
    );

    const etiquetas = {
      NO_SOLICITADO: 'No solicitada',
      SOLICITADO: 'Pendiente exportar',
      EXPORTADO: 'Exportada',
      FINALIZADO: 'Finalizada',
      ANULADO: 'Anulada'
    };

    return etiquetas[estado] || estado;
  },
  abono => abono.createdByEmail,
  abono => obtenerFechaOrdenAbono(abono.createdAt || abono.fechaRegistro),
  abono => abono.updatedByEmail,
  abono => obtenerFechaOrdenAbono(abono.updatedAt),
  abono => abono.estado || 'REGISTRADO',
  abono => obtenerNumeroOrdenAbono(abono.version || 1)
];

function ordenarAbonosParaTabla(lista) {
  const { columna, direccion } = ordenTablaAbonos;
  if (columna === null) return lista;

  const obtenerValor = COLUMNAS_ORDEN_ABONOS[columna];

  return lista
    .map(abono => ({ abono, valor: obtenerValor(abono) }))
    .sort((a, b) => {
      const faltaA = a.valor == null || a.valor === '';
      const faltaB = b.valor == null || b.valor === '';

      if (faltaA || faltaB) {
        return Number(faltaA) - Number(faltaB);
      }

      const comparacion =
        typeof a.valor === 'number' && typeof b.valor === 'number'
          ? a.valor - b.valor
          : comparadorTextoAbonos.compare(String(a.valor), String(b.valor));

      return comparacion * direccion;
    })
    .map(fila => fila.abono);
}

function prepararOrdenTablaAbonos(tabla) {
  const encabezados = tabla.tHead?.rows[0]?.cells;

  // El último encabezado corresponde a Acciones.
  if (encabezados?.length !== COLUMNAS_ORDEN_ABONOS.length + 1) return;

  COLUMNAS_ORDEN_ABONOS.forEach((_, columna) => {
    const encabezado = encabezados[columna];
    let boton = encabezado.querySelector('.abonos-orden-btn');

    if (!boton) {
      const titulo = encabezado.textContent.trim();
      boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'abonos-orden-btn';
      boton.textContent = titulo;

      const indicador = document.createElement('span');
      indicador.className = 'abonos-orden-indicador';
      indicador.setAttribute('aria-hidden', 'true');
      boton.append(' ', indicador);

      boton.addEventListener('click', () => {
        const mismaColumna = ordenTablaAbonos.columna === columna;

        ordenTablaAbonos = {
          columna,
          direccion: mismaColumna ? -ordenTablaAbonos.direccion : 1
        };

        renderAbonos();
      });

      encabezado.dataset.abonoOrden = String(columna);
      encabezado.replaceChildren(boton);
    }

    const activa = ordenTablaAbonos.columna === columna;
    const ascendente = ordenTablaAbonos.direccion === 1;
    const indicador = boton.querySelector('.abonos-orden-indicador');

    indicador.textContent = activa ? (ascendente ? '↑' : '↓') : '↕';

    if (activa) {
      encabezado.setAttribute('aria-sort', ascendente ? 'ascending' : 'descending');
    } else {
      encabezado.removeAttribute('aria-sort');
    }
  });
}

function renderAbonos() {
  const listaFiltrada = abonosFiltrados();
  const listaOrdenada = ordenarAbonosParaTabla(listaFiltrada);
  const listaVisible = aplicarLimiteAbonos(listaOrdenada);

  const tabla = el('tblAbonos');
  prepararOrdenTablaAbonos(tabla);

  const tbody = tabla.querySelector('tbody');
  tbody.innerHTML = '';

  for (const abono of listaVisible) {
    const proveedorHotel =
      abono.tipo === 'hotel'
        ? abono.hotelNombre || ''
        : abono.proveedorNombre || '';

    const servicioAsunto = [
      abono.servicioNombre,
      abono.nota
    ]
      .filter(Boolean)
      .join(' · ');

    const registradoPor =
      abono.createdByEmail ||
      '—';
    
    const registradoEl =
      formatTimestamp(
        abono.createdAt ||
        abono.fechaRegistro
      );
    
    const editadoPor =
      abono.updatedByEmail ||
      '—';
    
    const editadoEl =
      abono.updatedAt
        ? formatTimestamp(abono.updatedAt)
        : '—';

    const archivos =
      obtenerArchivosAbono(abono);

    const archivosAgrupados =
      archivos.reduce(
        (acumulador, archivo) => {
          const tipo = archivo.claseCaja === 'proveedor' ? 'Comprobante del proveedor'
            : archivo.claseCaja === 'bancario' ? 'Comprobante bancario'
            : normalizarTipoDocumento(archivo.tipoDocumento);
    
          if (!acumulador[tipo]) {
            acumulador[tipo] = [];
          }
    
          acumulador[tipo].push(
            archivo
          );
    
          return acumulador;
        },
        {}
      );
    
    const archivosHTML =
      archivos.length
        ? `
          <div class="documentos-links">
            ${
              Object.entries(
                archivosAgrupados
              )
                .map(
                  ([tipo, lista]) => `
                    <a
                      href="${escapeHTML(lista[0].url)}"
                      target="_blank"
                      rel="noopener"
                      title="${escapeHTML(
                        lista
                          .map(item => {
                            const numero =
                              item.numeroDocumento
                                ? ` N.º ${item.numeroDocumento}`
                                : ' SIN N.º';
                          
                            return `${item.nombre}${numero}`;
                          })
                          .join(' · ')
                      )}"
                    >
                      ${escapeHTML(tipo)}
                      
                      ${
                        lista[0]?.claseCaja ? '' : lista[0]?.numeroDocumento
                          ? ` N.º ${escapeHTML(
                              lista[0].numeroDocumento
                            )}`
                          : ' · SIN N.º'
                      }
                      
                      ${
                        lista.length > 1
                          ? ` (+${lista.length - 1})`
                          : ''
                      }
                    </a>
                  `
                )
                .join('')
            }
          </div>
        `
        : '—';

    const estadoFactura = obtenerEstadoFacturaAbono(abono);
    
    let facturaHTML = `
      <span class="badge-finanzas completo">
        RECIBIDA
      </span>
    `;
    
    if (estadoFactura === 'PENDIENTE') {
      facturaHTML = `
        <span class="badge-finanzas pendiente">
          PENDIENTE
        </span>
      `;
    }
    
    if (estadoFactura === 'NO_APLICA') {
      facturaHTML = `
        <span class="badge-finanzas no-solicitado">
          NO APLICA
        </span>
      `;
    }

    const estadoSolicitud =
      normalizarEstadoEjecucion(
        abono.estadoSolicitudPago ||
        'NO_SOLICITADO'
      );
    
    let claseSolicitud =
      'no-solicitado';
    
    let textoSolicitud =
      'No solicitada';
    
    if (estadoSolicitud === 'SOLICITADO') {
      claseSolicitud =
        'solicitado';
    
      textoSolicitud =
        'Pendiente exportar';
    }
    
    if (estadoSolicitud === 'EXPORTADO') {
      claseSolicitud =
        'exportado';
    
      textoSolicitud =
        'Exportada';
    }
    
    if (estadoSolicitud === 'FINALIZADO') {
      claseSolicitud =
        'pagado';
    
      textoSolicitud =
        'Finalizada';
    }
    
    if (estadoSolicitud === 'ANULADO') {
      claseSolicitud =
        'no-solicitado';
    
      textoSolicitud =
        'Anulada';
    }

    const tr =
      document.createElement('tr');

    tr.innerHTML = `
      <td>
        ${escapeHTML(
          abono.idRegistro ||
          'SIN ID'
        )}
      </td>
    
      <td>
        ${escapeHTML(
          abono.fechaPago ||
          abono.fecha ||
          ''
        )}
      </td>

      <td>
        ${escapeHTML(abono.abonoMasivoCoordinador ? etiquetaConceptoCoordinador(abono.conceptoCoordinador)+' · '+(aplicacionesCoordinador[abono.aplicacionCoordinador]||'') : esCajaCoordinador(abono) ? 'Fondos para gastos del viaje' : abono.tipo || '')}
      </td>

      <td>
        ${escapeHTML(proveedorHotel)}
      </td>

      <td
        class="abonos-servicio-asunto"
        title="${escapeHTML(servicioAsunto)}"
      >
        ${escapeHTML(servicioAsunto || '—')}
      </td>

      <td>
        ${escapeHTML(abono.destino || '')}
      </td>

      <td>
        ${escapeHTML(abono.ano || '')}
      </td>

      <td>
        ${escapeHTML(abono.moneda || 'CLP')}
      </td>

      <td class="right mono">
        ${escapeHTML(
          fmtNumero(abono.monto || 0)
        )}
      </td>

      <td>
        ${escapeHTML(abono.formaPago || '')}
      </td>

      <td>
        ${escapeHTML(abono.referencia || '—')}
      </td>

      <td>
        ${archivosHTML}
      </td>

      <td>
        ${facturaHTML}
      </td>

      <td>
        <span class="badge-finanzas ${claseSolicitud}">
          ${textoSolicitud}
        </span>
      </td>

      <td class="email-cell">
        ${escapeHTML(registradoPor)}
      </td>
      
      <td>
        ${escapeHTML(registradoEl)}
      </td>
      
      <td class="email-cell">
        ${escapeHTML(editadoPor)}
      </td>
      
      <td>
        ${escapeHTML(editadoEl)}
      </td>

      <td>
        <span class="estado ${estadoClase(abono.estado)}">
          ${escapeHTML(
            abono.estado ||
            'REGISTRADO'
          )}
        </span>
      </td>

      <td class="right">
        ${escapeHTML(
          formatearVersionAbono(
            abono.version
          )
        )}
      </td>

      <td>
        <div class="acciones">
          <button
            class="icon-btn btn-editar"
            type="button"
            title="Editar abono"
          >
            <span class="material-symbols-outlined">
              edit
            </span>
          </button>

          <button
            class="icon-btn btn-solicitar-pago"
            type="button"
            title="Solicitar o revisar ejecución del pago"
          >
            <span class="material-symbols-outlined">
              account_balance
            </span>
          </button>

          ${
            abono.solicitudPago
              ? `
                <button
                  class="icon-btn btn-xls-pago"
                  type="button"
                  title="Descargar solicitud XLS"
                >
                  <span class="material-symbols-outlined">
                    download
                  </span>
                </button>
              `
              : ''
          }

          <button
            class="icon-btn btn-historial"
            type="button"
            title="Ver historial"
          >
            <span class="material-symbols-outlined">
              history
            </span>
          </button>

          ${
            norm(abono.estado) !== 'ARCHIVADO'
              ? `
                <button
                  class="icon-btn danger btn-archivar"
                  type="button"
                  title="Archivar"
                >
                  <span class="material-symbols-outlined">
                    archive
                  </span>
                </button>
              `
              : ''
          }
        </div>
      </td>
    `;

    tbody.appendChild(tr);

    tr.querySelector('.btn-editar')
      .onclick = () =>
        iniciarEdicion(abono);

    tr.querySelector('.btn-solicitar-pago')
      .onclick = () =>
        abrirSolicitudPago(abono);

    tr.querySelector('.btn-historial')
      .onclick = () =>
        mostrarHistorial(abono);

    const btnXls =
      tr.querySelector('.btn-xls-pago');

    if (btnXls) {
      btnXls.onclick = async () => {
        ABONO_SOLICITUD_ACTUAL = abono;
        await descargarSolicitudActual();
      };
    }

    const btnArchivar =
      tr.querySelector('.btn-archivar');

    if (btnArchivar) {
      btnArchivar.onclick = () =>
        archivarAbono(abono);
    }
  }

  el('pagInfo').textContent =
    listaVisible.length ===
    listaFiltrada.length
      ? `${listaFiltrada.length} abono(s)`
      : `Mostrando ${listaVisible.length} de ${listaFiltrada.length}`;

  renderResumen(listaFiltrada);
}

function limpiarFiltros() {
  el('filtroAno').value =
    getAnoComercialActual();

  el('filtroTipo').value = '';
  el('filtroDestino').value = '';
  el('filtroEstado').value = '';
  if (el('filtroUsuario')) el('filtroUsuario').value = '';
  el('filtroBuscar').value = '';

  LIMITE_ABONOS = 10;

  if (el('limiteAbonos')) {
    el('limiteAbonos').value = '10';
  }

  renderAbonos();
}

function exportarAbonosExcel() {
  const lista = abonosFiltrados();

  if (!lista.length) {
    alert(
      'No hay abonos para exportar con los filtros seleccionados.'
    );
    return;
  }

  if (!window.XLSX) {
    alert(
      'No se pudo cargar la herramienta de exportación Excel.'
    );
    return;
  }

  const filas = lista.map(abono => {
    const proveedorHotel =
      abono.tipo === 'hotel'
        ? abono.hotelNombre || ''
        : abono.proveedorNombre || '';

    return {
      'ID registro':
        abono.idRegistro || '',
      
      'Fecha ingreso contable':
        abono.fechaIngresoContable || '',
      
      'Fecha pago':
        abono.fechaPago ||
        abono.fecha ||
        '',

      'Tipo':
        abono.tipo || '',

      'Proveedor / Hotel':
        proveedorHotel,

      'Servicio / Asunto':
        abono.servicioNombre || '',

      'Nota':
        abono.nota || '',

      'Destino':
        abono.destino || '',

      'Año':
        abono.ano || '',

      'Moneda':
        abono.moneda || 'CLP',

      'Monto':
        Number(abono.monto || 0),

      'Forma de pago':
        abono.formaPago || '',

      'Referencia':
        abono.referencia || '',

      'Cantidad de documentos':
        obtenerArchivosAbono(abono).length,
      
      'Documentos':
        obtenerArchivosAbono(abono)
          .map(archivo => archivo.url)
          .join(' | '),
      
      'Números de documentos':
        obtenerArchivosAbono(abono)
          .map(archivo => {
            const tipo =
              normalizarTipoDocumento(
                archivo.tipoDocumento
              );
      
            const numero =
              archivo.numeroDocumento ||
              'SIN N.º';
      
            return `${tipo}: ${numero}`;
          })
          .join(' | '),
      
      'Estado factura': etiquetaEstadoFacturaAbono(abono),
      
      'Estado solicitud de pago':
        abono.estadoSolicitudPago ||
        'NO_SOLICITADO',

      'Registrado por':
        abono.createdByEmail || '',

      'Fecha de registro':
        formatTimestamp(
          abono.createdAt ||
          abono.fechaRegistro
        ),

      'Última modificación por':
        abono.updatedByEmail || '',

      'Última modificación el':
        formatTimestamp(
          abono.updatedAt
        ),

      'Estado':
        abono.estado || 'REGISTRADO',

      'Versión':
        Number(abono.version || 1)
    };
  });

  const hoja =
    window.XLSX.utils.json_to_sheet(filas);

  const libro =
    window.XLSX.utils.book_new();

  window.XLSX.utils.book_append_sheet(
    libro,
    hoja,
    'Abonos'
  );

  const ano =
    el('filtroAno').value ||
    'todos';

  const tipo =
    el('filtroTipo').value ||
    'todos';

  const fecha =
    new Date()
      .toISOString()
      .slice(0, 10);

  window.XLSX.writeFile(
    libro,
    `abonos_${ano}_${tipo}_${fecha}.xlsx`
  );
}

async function mostrarHistorialMovil() {
  try {
    setEstadoFormulario(
      'Cargando historial...'
    );

    await cargarAbonos();

    poblarFiltrosGenerales();

    if (el('filtroAno')) {
      el('filtroAno').value =
        getAnoComercialActual();
    }

    LIMITE_ABONOS = 10;

    if (el('limiteAbonos')) {
      el('limiteAbonos').value = '10';
    }

    renderAbonos();

    /*
     * Salimos visualmente del formulario móvil
     * y mostramos la vista de historial.
     */
    document.documentElement.classList.remove(
      'abonos-mobile'
    );

    document.documentElement.classList.add(
      'abonos-mobile-historial'
    );

    el('abonoModal').classList.remove('open');
    el('abonosRoot').style.display = 'block';

    document.body.style.overflow = '';

    setEstadoFormulario('');
  } catch (error) {
    console.error(
      'No se pudo cargar el historial móvil:',
      error
    );

    alert(
      `No se pudo cargar el historial: ${
        error.message || error
      }`
    );
  }
}

function conectarEventos() {
  el('btnAbonoMasivoCoordinadores')?.addEventListener('click',()=>void abrirAbonoMasivoCoordinadores());
  for (const id of [
    'spCuentaOrigen', 'spCuentaDestino', 'spRutBeneficiario',
    'spChequeCuentaOrigen', 'spChequeRutBeneficiario',
    'spAfexCuentaIntermediario', 'spAfexCuenta', 'spAfexIban', 'pagoNumeroDocumento'
  ]) {
    const campo = el(id);
    campo?.addEventListener('change', () => {
      campo.value = limpiarIdentificadorPago(campo.value);
    });
  }
  eventosOtros();
  el('abCajaGrupo').addEventListener('change', sincronizarGrupoCaja);
  el('spBancoCaja').addEventListener('change', actualizarAvisoBancoCaja);
  document
    .querySelectorAll('input[name="abTipo"]')
    .forEach(radio => {
      radio.addEventListener(
        'change',
        cambiarTipoFormulario
      );
    });

  el('abAno').addEventListener(
    'change',
    () => {
      poblarDestinosFormulario({
        conservarDestino: false,
        conservarSeleccion: false
      });
    }
  );

  el('abDestino').addEventListener(
    'change',
    () => {
      limpiarSeleccionEntidad();
    }
  );

  el('abBuscarEntidad').addEventListener(
    'input',
    event => {
      const texto =
        event.target.value.trim();

      if (texto.length < 2) {
        el('abResultadosBusqueda')
          .classList.add('hidden');

        el('abResultadosBusqueda')
          .innerHTML = '';

        return;
      }

      const resultados =
        obtenerResultadosBusqueda(texto);

      pintarResultadosBusqueda(resultados);
    }
  );

  el('abBuscarEntidad').addEventListener(
    'focus',
    () => {
      const texto =
        el('abBuscarEntidad').value.trim();

      if (
        texto.length >= 2 &&
        !ENTIDAD_SELECCIONADA
      ) {
        pintarResultadosBusqueda(
          obtenerResultadosBusqueda(texto)
        );
      }
    }
  );

  el('btnCambiarSeleccion').addEventListener(
    'click',
    () => {
      limpiarSeleccionEntidad();
      el('abBuscarEntidad').focus();
    }
  );

  document.addEventListener(
    'click',
    event => {
      const searchWrap =
        el('abBuscarEntidad')
          .closest('.search-wrap');

      if (
        searchWrap &&
        !searchWrap.contains(event.target)
      ) {
        el('abResultadosBusqueda')
          .classList.add('hidden');
      }
    }
  );

  /* AGREGAR ABONO EN ESCRITORIO */
  
  if (!ES_VISTA_MOVIL) {
    el('btnAgregarAbono')?.addEventListener(
      'click',
      () => {
        limpiarFormulario();
        abrirModalAbono();
  
        setTimeout(() => {
          el('abAno')?.focus();
        }, 50);
      }
    );
  
    el('btnCerrarModalAbono')?.addEventListener(
      'click',
      () => {
        cerrarModalAbono({
          limpiar: true,
          forzar: true
        });
      }
    );
  
    el('abonoModal')?.addEventListener(
      'mousedown',
      event => {
        if (
          event.button === 0 &&
          event.target === event.currentTarget
        ) {
          cerrarModalAbono({
            limpiar: true,
            forzar: true
          });
        }
      }
    );
  }
  
  /* GUARDAR */
  
  el('btnGuardarAbono')
    ?.addEventListener(
      'click',
      () => {
        guardarAbono({
          solicitarDespues: false
        });
      }
    );
  
  el('btnGuardarYSolicitar')
    ?.addEventListener(
      'click',
      () => {
        guardarAbono({
          solicitarDespues: true
        });
      }
    );
  
  el('abComprobantes')
    ?.addEventListener(
      'change',
      () => {
        pintarArchivosFormulario();
        actualizarEstadoFacturaPorDocumentos();
      }
    );

  el('btnCambiarEstadoSolicitud')
    ?.addEventListener(
      'click',
      abrirConfirmarPago
    );
  
  el('pagoNuevoEstado')
    ?.addEventListener(
      'change',
      actualizarCamposEstadoEjecucion
    );
  
  el('btnCerrarConfirmarPago')
    ?.addEventListener(
      'click',
      cerrarConfirmarPago
    );
  
  el('btnConfirmarPagoEjecutado')
    ?.addEventListener(
      'click',
      confirmarPagoEjecutado
    );
  
  el('confirmarPagoModal')
    ?.addEventListener(
      'click',
      event => {
        if (
          event.target ===
          el('confirmarPagoModal')
        ) {
          cerrarConfirmarPago();
        }
      }
    );
  
  el('btnCerrarSolicitudPago')
    ?.addEventListener(
      'click',
      cerrarSolicitudPago
    );
  
  el('btnGuardarSolicitudPago')
    ?.addEventListener(
      'click',
      guardarSolicitudPago
    );
  
  el('btnDescargarSolicitud')
    ?.addEventListener(
      'click',
      descargarSolicitudActual
    );
  
  el('solicitudPagoModal')
    ?.addEventListener(
      'click',
      event => {
        if (
          event.target ===
          el('solicitudPagoModal')
        ) {
          cerrarSolicitudPago();
        }
      }
    );
  
  /* CANCELAR EDICIÓN */
  
  el('btnCancelarEdicion')?.addEventListener(
    'click',
    () => {
      if (ES_VISTA_MOVIL) {
        limpiarFormulario();
        return;
      }
  
      cerrarModalAbono({
        limpiar: true,
        forzar: true
      });
    }
  );
  
  /* CONTROLES SOLO DE ESCRITORIO */
  
  if (!ES_VISTA_MOVIL) {
    el('btnAplicarFiltros')?.addEventListener(
      'click',
      renderAbonos
    );
  
    el('btnLimpiarFiltros')?.addEventListener(
      'click',
      limpiarFiltros
    );
  
    el('filtroBuscar')?.addEventListener(
      'input',
      renderAbonos
    );
  
    el('filtroUsuario')?.addEventListener(
      'input',
      renderAbonos
    );
  
    el('limiteAbonos')?.addEventListener(
      'change',
      event => {
        LIMITE_ABONOS =
          event.target.value === 'todos'
            ? 'todos'
            : Number(event.target.value);
  
        renderAbonos();
      }
    );
  
    el('btnExportarExcel')?.addEventListener(
      'click',
      exportarAbonosExcel
    );

    el('btnExportarSolicitudes')
      ?.addEventListener(
        'click',
        abrirExportarSolicitudes
      );
    
    el('btnCerrarExportarSolicitudes')
      ?.addEventListener(
        'click',
        cerrarExportarSolicitudes
      );
    
    el('btnConfirmarExportarSolicitudes')
      ?.addEventListener(
        'click',
        exportarSolicitudesPago
      );
    
    el('exportarSolicitudesModal')
      ?.addEventListener(
        'click',
        event => {
          if (
            event.target ===
            el('exportarSolicitudesModal')
          ) {
            cerrarExportarSolicitudes();
          }
        }
      );

    el('btnVerArchivados')?.addEventListener(
      'click',
      alternarVistaArchivados
    );
  }
  
  /* CONFIRMACIÓN MÓVIL */
  
  el('btnAgregarOtroAbono')?.addEventListener(
    'click',
    () => {
      cerrarConfirmacionAbono();
      limpiarFormulario();
      abrirModalAbono();
    }
  );
  
  el('btnCerrarConfirmacion')?.addEventListener(
    'click',
    async () => {
      cerrarConfirmacionAbono();
  
      /*
       * Recién cuando el usuario pide ver el historial
       * cargamos los abonos.
       */
      if (ES_VISTA_MOVIL) {
        await mostrarHistorialMovil();
      }
    }
  );
  /* HISTORIAL */

  el('btnCerrarHistorial').addEventListener(
    'click',
    () => {
      el('historialModal')
        .classList.remove('open');
    }
  );

  el('historialModal').addEventListener(
    'click',
    event => {
      if (
        event.target ===
        el('historialModal')
      ) {
        el('historialModal')
          .classList.remove('open');
      }
    }
  );

  /* ESCAPE */

  document.addEventListener(
    'keydown',
    event => {
      if (event.key !== 'Escape') {
        return;
      }

      if (
        el('confirmarPagoModal')
          ?.classList
          .contains('open')
      ) {
        cerrarConfirmarPago();
        return;
      }

      if (
        el('solicitudPagoModal')
          ?.classList
          .contains('open')
      ) {
        cerrarSolicitudPago();
        return;
      }

      if (
        el('historialModal')
          .classList.contains('open')
      ) {
        el('historialModal')
          .classList.remove('open');

        return;
      }

      if (
        !ES_VISTA_MOVIL &&
        el('abonoModal')
          .classList.contains('open')
      ) {
        cerrarModalAbono({
          limpiar: true,
          forzar: true
        });
      }
    }
  );
}

async function cargarCatalogosFormulario() {
  await cargarGrupos();

  await Promise.all([
    cargarServicios(),
    cargarHoteles()
  ]);

  poblarAnos();

  el('abTipoActividad').checked = true;
  el('abTipoHotel').checked = false;
  el('abTipoOtro').checked = false;

  poblarDestinosFormulario({
    conservarDestino: false,
    conservarSeleccion: false
  });

  actualizarVistaTipo();
}

async function inicializarEscritorio() {
  el('abFechaPago').value = nowISODate();

  setEstadoFormulario(
    'Cargando datos del sistema...'
  );

  try {
    await cargarGrupos();

    await Promise.all([
      cargarServicios(),
      cargarHoteles(),
      cargarAbonos()
    ]);

    poblarAnos();

    el('abTipoActividad').checked = true;
    el('abTipoHotel').checked = false;
    el('abTipoOtro').checked = false;

    poblarDestinosFormulario({
      conservarDestino: false,
      conservarSeleccion: false
    });

    poblarFiltrosGenerales();
    conectarEventos();
    actualizarVistaTipo();

    LIMITE_ABONOS = 10;

    if (el('limiteAbonos')) {
      el('limiteAbonos').value = '10';
    }

    renderAbonos();

    setEstadoFormulario('');

    el('abonoModal')
      .classList.remove('open');

    document.body.style.overflow = '';

    if (EDITAR_ABONO_DESDE_FINANZAS) {
      const original=ABONOS.find(abono=>abono.id===EDITAR_ABONO_DESDE_FINANZAS);
      if (original) iniciarEdicion(original);
      else window.alert('No se encontró el abono original disponible para editar.');
    }

    console.log(
      '✅ Abonos escritorio inicializado'
    );
  } catch (error) {
    console.error(
      'Error inicializando escritorio:',
      error
    );

    setEstadoFormulario(
      `No se pudo cargar la página: ${
        error.message || error
      }`,
      true
    );
  }
}

async function inicializarMovil() {
  el('abFechaPago').value = nowISODate();

  /*
   * El formulario ya está visible por CSS desde antes
   * de cargar Firebase.
   */
  el('abonoModal').classList.add('open');

  if (el('abonoModalTitulo')) {
    el('abonoModalTitulo').textContent =
      'Registrar abono';
  }

  setEstadoFormulario(
    'Cargando proveedores y servicios...'
  );

  try {
    /*
     * En móvil NO cargamos:
     * - AbonosOperaciones
     * - Historial
     * - Tabla
     * - Resumen
     * - Filtros
     */
    await cargarCatalogosFormulario();

    conectarEventos();

    limpiarFormulario();

    el('abonoModal').classList.add('open');
    document.body.style.overflow = '';

    setEstadoFormulario('');

    console.log(
      '✅ Abonos móvil inicializado'
    );
  } catch (error) {
    console.error(
      'Error inicializando móvil:',
      error
    );

    setEstadoFormulario(
      `No se pudieron cargar los datos: ${
        error.message || error
      }`,
      true
    );
  }
}

window.migrarAbonosAntiguos = async function ({
  confirmar = false
} = {}) {
  if (!confirmar) {
    console.warn(`
Para ejecutar realmente la migración usa:

migrarAbonosAntiguos({ confirmar: true })
    `);

    return;
  }

  try {
    const email =
      (auth.currentUser?.email || '')
        .toLowerCase();

    const snap = await getDocs(
      collection(db, RUTA_ABONOS)
    );

    let revisados = 0;
    let actualizados = 0;
    let sinCambios = 0;
    let errores = 0;

    console.log(
      `🔎 Revisando ${snap.size} abono(s)...`
    );

    for (const documento of snap.docs) {
      revisados++;

      const abono = documento.data() || {};
      const cambios = {};

      if (!Array.isArray(abono.archivos)) {
        cambios.archivos =
          abono.comprobanteURL
            ? [
                {
                  nombre:
                    'Comprobante anterior',

                  url:
                    abono.comprobanteURL,

                  tipo:
                    'COMPROBANTE',

                  legado:
                    true
                }
              ]
            : [];
      }

      if (
        typeof abono.pendienteFactura !==
        'boolean'
      ) {
        cambios.pendienteFactura = false;
      }

      if (!abono.estadoFactura) {
        cambios.estadoFactura =
          abono.facturaNoAplica
            ? 'NO_APLICA'
            : abono.pendienteFactura
              ? 'PENDIENTE'
              : 'COMPLETA';
      }
      
      if (
        typeof abono.facturaNoAplica !==
        'boolean'
      ) {
        cambios.facturaNoAplica =
          false;
      }

      if (!abono.estadoSolicitudPago) {
        cambios.estadoSolicitudPago =
          'NO_SOLICITADO';
      }

      if (
        abono.solicitudPago === undefined
      ) {
        cambios.solicitudPago = null;
      }

      if (!Object.keys(cambios).length) {
        sinCambios++;

        console.log(
          `✓ ${documento.id}: sin cambios`
        );

        continue;
      }

      try {
        await updateDoc(
          doc(
            db,
            RUTA_ABONOS,
            documento.id
          ),
          {
            ...cambios,

            migradoNuevaEstructuraAt:
              serverTimestamp(),

            migradoNuevaEstructuraByEmail:
              email
          }
        );

        actualizados++;

        console.log(
          `✅ ${documento.id}`,
          cambios
        );

      } catch (error) {
        errores++;

        console.error(
          `❌ ${documento.id}`,
          error
        );
      }
    }

    console.table({
      revisados,
      actualizados,
      sinCambios,
      errores
    });

    await cargarAbonos();
    renderAbonos();

    alert(
      `Migración terminada.\n\n` +
      `Revisados: ${revisados}\n` +
      `Actualizados: ${actualizados}\n` +
      `Sin cambios: ${sinCambios}\n` +
      `Errores: ${errores}`
    );

  } catch (error) {
    console.error(
      'Error general migrando abonos:',
      error
    );

    alert(
      `No se pudo ejecutar la migración: ${
        error.message || error
      }`
    );
  }
};

window.repararAuditoriaAbonos = async function ({
  confirmar = false
} = {}) {
  if (!confirmar) {
    console.warn(`
Esta función revisará todos los abonos y completará
los campos de auditoría que puedan recuperarse.

Para ejecutarla realmente usa:

repararAuditoriaAbonos({ confirmar: true })
    `);

    return;
  }

  try {
    const snap = await getDocs(
      collection(db, RUTA_ABONOS)
    );

    let revisados = 0;
    let actualizados = 0;
    let sinCambios = 0;
    let noIdentificados = 0;
    let errores = 0;

    console.log(
      `🔎 Revisando ${snap.size} abono(s)...`
    );

    for (const documento of snap.docs) {
      revisados++;

      try {
        const abono =
          documento.data() || {};

        const cambios = {};

        /*
         * Fecha original.
         */
        if (
          !abono.createdAt &&
          abono.fechaRegistro
        ) {
          cambios.createdAt =
            abono.fechaRegistro;
        }

        /*
         * Recuperar creador desde campos alternativos,
         * solamente si existen realmente.
         */
        if (!abono.createdByEmail) {
          const creadorAlternativo =
            abono.registradoPor ||
            abono.usuarioRegistro ||
            abono.createdBy ||
            abono.emailUsuario ||
            '';

          if (creadorAlternativo) {
            cambios.createdByEmail =
              String(
                creadorAlternativo
              ).toLowerCase();
          } else {
            noIdentificados++;
          }
        }

        /*
         * Revisar historial para recuperar
         * la última modificación.
         */
        const snapHistorial =
          await getDocs(
            collection(
              db,
              RUTA_ABONOS,
              documento.id,
              'Historial'
            )
          );

        const historial =
          snapHistorial.docs
            .map(d => d.data() || {})
            .filter(item => item.changedAt)
            .sort((a, b) => {
              const fa =
                a.changedAt
                  ?.toMillis?.() ||
                0;

              const fb =
                b.changedAt
                  ?.toMillis?.() ||
                0;

              return fb - fa;
            });

        const ultimoCambio =
          historial[0] || null;

        if (
          ultimoCambio &&
          !abono.updatedAt
        ) {
          cambios.updatedAt =
            ultimoCambio.changedAt;
        }

        if (
          ultimoCambio &&
          !abono.updatedByEmail &&
          ultimoCambio.changedByEmail
        ) {
          cambios.updatedByEmail =
            String(
              ultimoCambio.changedByEmail
            ).toLowerCase();
        }

        /*
         * Si nunca fue editado, se dejan explícitamente
         * vacíos los datos de edición.
         */
        if (
          !ultimoCambio &&
          abono.updatedByEmail === undefined
        ) {
          cambios.updatedByEmail = '';
        }

        if (
          !ultimoCambio &&
          abono.updatedAt === undefined
        ) {
          cambios.updatedAt = null;
        }

        if (!Object.keys(cambios).length) {
          sinCambios++;

          console.log(
            `✓ ${documento.id}: sin cambios`
          );

          continue;
        }

        await updateDoc(
          doc(
            db,
            RUTA_ABONOS,
            documento.id
          ),
          {
            ...cambios,

            auditoriaReparadaAt:
              serverTimestamp(),

            auditoriaReparadaByEmail:
              (
                auth.currentUser?.email ||
                ''
              ).toLowerCase()
          }
        );

        actualizados++;

        console.log(
          `✅ ${documento.id}`,
          cambios
        );

      } catch (error) {
        errores++;

        console.error(
          `❌ Error en ${documento.id}`,
          error
        );
      }
    }

    console.table({
      revisados,
      actualizados,
      sinCambios,
      noIdentificados,
      errores
    });

    await cargarAbonos();
    renderAbonos();

    alert(
      `Reparación terminada.\n\n` +
      `Revisados: ${revisados}\n` +
      `Actualizados: ${actualizados}\n` +
      `Sin cambios: ${sinCambios}\n` +
      `Creadores no identificables: ${noIdentificados}\n` +
      `Errores: ${errores}`
    );

  } catch (error) {
    console.error(
      'Error general reparando auditoría:',
      error
    );

    alert(
      `No se pudo ejecutar la reparación: ${
        error.message || error
      }`
    );
  }
};

window.migrarIdsRegistroAbonos = async function ({
  confirmar = false
} = {}) {
  if (!confirmar) {
    console.warn(`
Esta función asignará ID registro a los abonos antiguos
que todavía no lo tengan.

Para ejecutarla realmente usa:

migrarIdsRegistroAbonos({ confirmar: true })
    `);

    return;
  }

  const obtenerFechaDocumento = abono => {
    const valor =
      abono.createdAt ||
      abono.fechaRegistro ||
      null;

    if (!valor) {
      return null;
    }

    try {
      const fecha =
        typeof valor.toDate === 'function'
          ? valor.toDate()
          : new Date(valor);

      if (
        Number.isNaN(fecha.getTime())
      ) {
        return null;
      }

      return fecha;

    } catch (_) {
      return null;
    }
  };

  try {
    const email =
      (
        auth.currentUser?.email ||
        ''
      ).toLowerCase();

    const snap =
      await getDocs(
        collection(
          db,
          RUTA_ABONOS
        )
      );

    const documentos =
      snap.docs
        .map(documento => ({
          ref: documento.ref,
          id: documento.id,
          ...documento.data()
        }))
        .sort((a, b) => {
          const fechaA =
            obtenerFechaDocumento(a)
              ?.getTime() || 0;

          const fechaB =
            obtenerFechaDocumento(b)
              ?.getTime() || 0;

          return fechaA - fechaB;
        });

    const maximosPorFecha =
      new Map();

    /*
     * Primero detectamos IDs que ya existen.
     */
    for (const abono of documentos) {
      const coincidencia =
        String(
          abono.idRegistro || ''
        ).match(
          /^RT(\d+)-(\d{6})$/
        );

      if (!coincidencia) {
        continue;
      }

      const numero =
        Number(coincidencia[1]);

      const codigoFecha =
        coincidencia[2];

      maximosPorFecha.set(
        codigoFecha,
        Math.max(
          maximosPorFecha.get(
            codigoFecha
          ) || 0,
          numero
        )
      );
    }

    let revisados = 0;
    let actualizados = 0;
    let sinFecha = 0;
    let yaTenianId = 0;
    let errores = 0;

    for (const abono of documentos) {
      revisados++;

      if (abono.idRegistro) {
        yaTenianId++;
        continue;
      }

      const fecha =
        obtenerFechaDocumento(abono);

      if (!fecha) {
        sinFecha++;

        console.warn(
          `⚠️ ${abono.id}: no tiene fecha recuperable`
        );

        continue;
      }

      const partes =
        obtenerFechaLocalPartes(fecha);

      const ultimo =
        maximosPorFecha.get(
          partes.codigoAAMMDD
        ) || 0;

      const correlativo =
        ultimo + 1;

      const idRegistro =
        `RT${String(correlativo).padStart(3, '0')}-${partes.codigoAAMMDD}`;

      try {
        await updateDoc(
          abono.ref,
          {
            idRegistro,

            correlativoRegistro:
              correlativo,

            fechaIngresoContable:
              partes.fechaISO,

            fechaIngresoContableCodigo:
              partes.codigoAAMMDD,

            idRegistroMigradoAt:
              serverTimestamp(),

            idRegistroMigradoByEmail:
              email
          }
        );

        maximosPorFecha.set(
          partes.codigoAAMMDD,
          correlativo
        );

        actualizados++;

        console.log(
          `✅ ${abono.id} → ${idRegistro}`
        );

      } catch (error) {
        errores++;

        console.error(
          `❌ ${abono.id}`,
          error
        );
      }
    }

    /*
     * Dejamos sincronizado el contador de cada fecha
     * para evitar que un nuevo abono repita un ID.
     */
    for (
      const [
        codigoFecha,
        ultimoNumero
      ]
      of maximosPorFecha.entries()
    ) {
      const ano =
        Number(
          `20${codigoFecha.slice(0, 2)}`
        );

      const mes =
        codigoFecha.slice(2, 4);

      const dia =
        codigoFecha.slice(4, 6);

      await setDoc(
        doc(
          db,
          RUTA_CONTADORES_ABONOS,
          codigoFecha
        ),
        {
          codigoFecha,

          fechaIngresoContable:
            `${ano}-${mes}-${dia}`,

          ultimoNumero,

          updatedAt:
            serverTimestamp(),

          updatedByEmail:
            email
        },
        {
          merge: true
        }
      );
    }

    console.table({
      revisados,
      actualizados,
      yaTenianId,
      sinFecha,
      errores
    });

    await cargarAbonos();
    renderAbonos();

    alert(
      `Migración de ID terminada.\n\n` +
      `Revisados: ${revisados}\n` +
      `Actualizados: ${actualizados}\n` +
      `Ya tenían ID: ${yaTenianId}\n` +
      `Sin fecha recuperable: ${sinFecha}\n` +
      `Errores: ${errores}`
    );

  } catch (error) {
    console.error(
      'Error migrando ID registro:',
      error
    );

    alert(
      `No se pudo ejecutar la migración: ${
        error.message || error
      }`
    );
  }
};

let gastosOtrosCatalogo=[];
let otroEditado=null;

function destinoComparableOtros(valor) {
  const d=norm(valor);
  if (d.includes('SUR DE CHILE') && d.includes('BARILOCHE')) return d;
  return ['BARILOCHE','BRASIL','NORTE DE CHILE','SUR DE CHILE'].find(destino=>d.includes(destino))||d;
}

function refrescarOtros() {
  if (getTipoSeleccionado()!=='otro') return;
  const proveedor=el('abOtroProveedorPrevio'), gasto=el('abOtroGastoPrevio');
  const categoria=slug(el('abOtroCategoria').value), ano=el('abAno').value, destino=destinoComparableOtros(el('abDestino').value);
  const registros=[...ABONOS.filter(a=>['OTRO','OTROS'].includes(norm(a.tipo)) && norm(a.estado)!=='ARCHIVADO' && norm(a.estadoSolicitudPago)!=='ANULADO')
    .map(a=>({...a,vinculo:a.gastoOtroId||a.id,asunto:a.servicioNombre,monedaDeuda:a.aplicacionFinanciera?.monedaDeuda||a.moneda})),
    ...gastosOtrosCatalogo.map(a=>({...a,ano:a.anoViaje,destino:a.destinoFinanciero,monedaDeuda:a.monedaObligacion}))]
    .filter(a=>slug(a.categoriaOtro||'otro')===categoria && a.proveedorNombre);
  const proveedores=new Map(registros.map(a=>[a.proveedorId||slug(a.proveedorNombre),a.proveedorNombre]));
  const anterior=proveedor.value;
  proveedor.replaceChildren(new Option('Escribir proveedor',''),...[...proveedores].sort((a,b)=>a[1].localeCompare(b[1],'es')).map(([id,n])=>new Option(n,id)));
  proveedor.value=proveedores.has(anterior)?anterior:'';
  const id=proveedor.value||otroEditado?.proveedorId||slug(el('abOtroDestinatario').value);
  const opciones=new Map(registros.filter(a=>String(a.ano)===ano && destinoComparableOtros(a.destino)===destino &&
    (a.proveedorId||slug(a.proveedorNombre))===id && a.vinculo && a.asunto).map(a=>[a.vinculo,a]));
  const vinculo=gasto.value || otroEditado?.vinculo;
  gasto.replaceChildren(new Option('Gasto nuevo / asunto libre',''),...[...opciones].map(([k,a])=>{
    const opcion=new Option(a.asunto+' · '+k.slice(-6),k);
    opcion.dataset.asunto=a.asunto;
    opcion.dataset.moneda=a.monedaDeuda||'';
    return opcion;
  }));
  gasto.value=opciones.has(vinculo)?vinculo:'';
  el('abOtroConcepto').readOnly=!!gasto.value;
  if(gasto.value) el('abOtroConcepto').value=opciones.get(gasto.value).asunto;
}

async function cargarGastosOtros() {
  const ano=el('abAno').value;
  try {
    const snap=await getDocs(query(collection(db,'finanzas_obligaciones'),where('anoViaje','==',Number(ano)),where('tipo','==','OTROS')));
    if (el('abAno').value!==ano) return;
    gastosOtrosCatalogo=snap.docs.map(d=>d.data()).filter(o=>o.fuente==='GASTO_OTROS');
    refrescarOtros();
  } catch(e) { console.warn('Catálogo de Otros no disponible.',e); }
}

function eventosOtros() {
  const proveedor=el('abOtroProveedorPrevio'), gasto=el('abOtroGastoPrevio');
  const limpiar=()=>{otroEditado=null;gasto.value='';refrescarOtros();};
  proveedor.onchange=()=>{
    if(proveedor.value) el('abOtroDestinatario').value=proveedor.selectedOptions[0].text;
    limpiar();
  };
  gasto.onchange=()=>{
    if(otroEditado) otroEditado={...otroEditado,vinculo:''};
    el('abOtroConcepto').readOnly=!!gasto.value;
    if(!gasto.value) return;
    const {asunto,moneda}=gasto.selectedOptions[0].dataset;
    el('abOtroConcepto').value=asunto;
    const deuda=monedaAplicacionAbono(moneda);
    if(deuda) {
      el('abFinMoneda').value=deuda;
      el('abFinModo').value=monedaAplicacionAbono(el('abMoneda').value)===deuda?'MISMA_MONEDA':'TC';
      el('abFinTC').value='';
      actualizarAplicacionAbono();
    }
  };
  for(const id of ['abOtroDestinatario','abOtroCategoria','abDestino','abAno']) {
    el(id).addEventListener(id==='abOtroDestinatario'?'input':'change',()=>{
      proveedor.value='';
      limpiar();
      if(id==='abAno') void cargarGastosOtros();
    });
  }
}


// ABONOS A COORDINADORES — alta individual/masiva y confirmación bancaria.
const apiAbonosCoordinadores = httpsCallable(getFunctions(app,'southamerica-west1'),'gestionarAbonosCoordinadores',{timeout:125000});
const conceptosCoordinador = {
  BONO:'Bono',ANTICIPO_HONORARIOS:'Anticipo de honorarios',REEMBOLSO:'Reembolso',
  MOVILIZACION:'Movilización',FONDOS_VIAJE:'Fondos para gastos de viaje',OTRO:'Otro concepto'
};
const aplicacionesCoordinador={INDEPENDIENTE:'Pago independiente',ANTICIPO_HONORARIOS:'Descontar de los honorarios',FONDOS_RENDICION:'Fondos por rendir'};
function etiquetaConceptoCoordinador(v){return conceptosCoordinador[v]||'Abono a coordinador';}
let masivoOcupado=false;
let masivoIntento=null;
const claveIntentoMasivo=()=> 'rt.abonoCoordinadores.pendiente.'+(auth.currentUser?.uid||'');
function leerIntentoMasivo(){try{return JSON.parse(sessionStorage.getItem(claveIntentoMasivo())||'null');}catch{return masivoIntento;}}
function guardarIntentoMasivo(x){masivoIntento=x;try{if(x)sessionStorage.setItem(claveIntentoMasivo(),JSON.stringify(x));else sessionStorage.removeItem(claveIntentoMasivo());}catch{}}
async function huellaIntentoMasivo(datos){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(datos)));return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');}
async function refrescarAbonosCoordinadores(){
  await cargarAbonos(); if(!ES_VISTA_MOVIL)renderAbonos();
}
function avisoAbonoCoordinador(error){alert(error?.message||String(error));}
function selectOpcionesMasivo(select,opciones){select.replaceChildren(...opciones.map(([v,t])=>new Option(t,v)));}
function gruposMasivo(ano){return GRUPOS.filter(g=>getAnoGrupo(g)===String(ano)).sort((x,y)=>String(x.numeroNegocio||x.id).localeCompare(String(y.numeroNegocio||y.id),'es',{numeric:true}));}
async function abrirAbonoMasivoCoordinadores(){
  if(masivoOcupado||document.getElementById('modalAbonosMasivos'))return;
  masivoOcupado=true;
  try{
    const [personas,config]=await Promise.all([getDocs(collection(db,'coordinadores')),getDoc(doc(db,RUTA_CONFIG_FINANZAS,DOC_CONFIG_SOLICITUD))]);
    const lista=personas.docs.map(d=>({id:d.id,...d.data()})).filter(p=>p.id!=='_borradores'&&p.nombre).sort((x,y)=>x.nombre.localeCompare(y.nombre,'es'));
    const modal=document.createElement('dialog');modal.id='modalAbonosMasivos';modal.className='abono-masivo-dialog';
    modal.innerHTML=`<form method="dialog" class="abono-masivo-cuerpo">
      <div class="abono-masivo-cab"><h2>Abono a coordinadores</h2><button type="button" id="mcCerrar" class="btn">Cerrar</button></div>
      <div class="abono-masivo-grid">
        <label>Año<select id="mcAno"></select></label><label>Concepto<select id="mcConcepto"></select></label>
        <label>Aplicación financiera<select id="mcAplicacion"></select></label>
        <label>Cuenta bancaria de origen<input id="mcOrigen" inputmode="numeric" /></label>
        <label class="mc-ancho">Asunto / glosa bancaria<input id="mcAsunto" maxlength="120" placeholder="Ej. Bono temporada 2026" /></label>
        <label>Monto general por persona (CLP)<input id="mcMonto" type="number" min="1" step="1" /></label>
        <button id="mcAplicar" type="button" class="btn">Aplicar monto a seleccionados</button>
      </div>
      <div class="abono-masivo-tools"><input id="mcBuscar" placeholder="Buscar coordinador" /><label><input id="mcTodos" type="checkbox" /> Seleccionar visibles</label></div>
      <div class="mc-tabla"><table><thead><tr><th>Seleccionar</th><th>Datos bancarios</th><th>Viaje (si corresponde)</th><th>Monto CLP</th></tr></thead><tbody id="mcFilas"></tbody></table></div>
      <p id="mcEstado" role="status"></p><div class="abono-masivo-cab"><strong id="mcTotal"></strong><button id="mcGuardar" type="button" class="btn primary">Generar solicitudes de pago</button></div>
    </form>`;
    document.body.append(modal);
    const $=i=>modal.querySelector('#'+i);
    selectOpcionesMasivo($('mcAno'),obtenerAnosDisponibles().map(x=>[x,x]));
    $('mcAno').value=el('filtroAno')?.value||getAnoComercialActual();
    selectOpcionesMasivo($('mcConcepto'),Object.entries(conceptosCoordinador));
    selectOpcionesMasivo($('mcAplicacion'),Object.entries(aplicacionesCoordinador));
    $('mcOrigen').value=config.data()?.cuentaOrigen||'4109651';
    const filas=new Map(lista.map(p=>[p.id,{p,seleccion:false,monto:'',grupoId:''}]));
    const bancoOk=p=>{const b=datosBancariosCaja(p),n=v=>norm(v).replace(/[^A-Z0-9]/g,'');const codigo=b.codigoBanco||[...BANCOS_CAJA].find(([k,x])=>n(x)===n(b.banco)||n(k)===n(b.banco))?.[0];return !!(codigo&&/^\d{1,25}$/.test(b.cuentaDestino)&&/^\d{6,8}[0-9K]$/.test(b.rutBeneficiario));};
    const visibles=()=>[...filas.values()].filter(f=>norm(f.p.nombre).includes(norm($('mcBuscar').value)));
    function actualizar(){
      const elegidas=[...filas.values()].filter(f=>f.seleccion),total=elegidas.reduce((s,f)=>s+(Number(f.monto)||0),0);
      $('mcTotal').textContent=elegidas.length+' seleccionado(s) · CLP $'+fmtNumero(total);
      $('mcTodos').checked=visibles().length>0&&visibles().every(f=>f.seleccion);
      $('mcTodos').indeterminate=!$('mcTodos').checked&&visibles().some(f=>f.seleccion);
    }
    function render(){
      const grupos=gruposMasivo($('mcAno').value);
      const opciones=[['','Sin grupo'],...grupos.map(g=>[g.id,[g.numeroNegocio,g.nombreGrupo||g.colegio||g.nombre||g.destino].filter(Boolean).join(' · ')])];
      $('mcFilas').replaceChildren();
      for(const f of visibles()){
        const tr=document.createElement('tr');
        const td=()=>tr.appendChild(document.createElement('td'));
        const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=f.seleccion;
        label.append(check,document.createTextNode(' '+f.p.nombre));td().append(label);
        const b=td();b.textContent=bancoOk(f.p)?'Disponibles':'Revisar ficha';b.className=bancoOk(f.p)?'mc-ok':'mc-warn';
        const g=document.createElement('select');selectOpcionesMasivo(g,opciones);g.value=f.grupoId;g.disabled=!f.seleccion;td().append(g);
        const m=document.createElement('input');m.type='number';m.min='1';m.step='1';m.value=f.monto;m.disabled=!f.seleccion;td().append(m);
        check.onchange=()=>{f.seleccion=check.checked;if(f.seleccion&&!f.monto)f.monto=$('mcMonto').value;m.value=f.monto;g.disabled=m.disabled=!f.seleccion;actualizar();};
        g.onchange=()=>{f.grupoId=g.value;};m.oninput=()=>{f.monto=m.value;actualizar();};
        $('mcFilas').append(tr);
      }
      actualizar();
    }
    $('mcConcepto').onchange=()=>{$('mcAplicacion').value=$('mcConcepto').value==='FONDOS_VIAJE'?'FONDOS_RENDICION':$('mcConcepto').value==='ANTICIPO_HONORARIOS'?'ANTICIPO_HONORARIOS':'INDEPENDIENTE';};
    $('mcAno').onchange=()=>{for(const f of filas.values())f.grupoId='';render();};
    $('mcBuscar').oninput=render;
    $('mcTodos').onchange=()=>{for(const f of visibles()){f.seleccion=$('mcTodos').checked;if(f.seleccion&&!f.monto)f.monto=$('mcMonto').value;}render();};
    $('mcAplicar').onclick=()=>{for(const f of filas.values())if(f.seleccion)f.monto=$('mcMonto').value;render();};
    let enviando=false;
    $('mcCerrar').onclick=()=>{if(!enviando)modal.close();};modal.addEventListener('cancel',e=>{if(enviando)e.preventDefault();});
    modal.addEventListener('close',()=>modal.remove(),{once:true});
    $('mcGuardar').onclick=async()=>{
      if(enviando)return;
      const elegidas=[...filas.values()].filter(f=>f.seleccion),aplicacion=$('mcAplicacion').value;
      const datos={accion:'crear',ano:$('mcAno').value,concepto:$('mcConcepto').value,aplicacion,asunto:$('mcAsunto').value.trim(),cuentaOrigen:$('mcOrigen').value,
        filas:elegidas.map(f=>({coordinadorId:f.p.id,grupoId:f.grupoId,monto:Number(f.monto)}))};
      if(!elegidas.length||elegidas.length>60||!datos.asunto||!datos.cuentaOrigen||datos.filas.some(f=>!Number.isSafeInteger(f.monto)||f.monto<=0||(aplicacion!=='INDEPENDIENTE'&&!f.grupoId))){$('mcEstado').textContent='Completa asunto, cuenta, montos y viajes requeridos. Máximo 60 por lote.';return;}
      if(elegidas.some(f=>!bancoOk(f.p))){$('mcEstado').textContent='Revisa los datos bancarios de: '+elegidas.filter(f=>!bancoOk(f.p)).map(f=>f.p.nombre).join(', ');return;}
      if(!confirm('¿Generar '+elegidas.length+' solicitudes por CLP $'+fmtNumero(datos.filas.reduce((s,f)=>s+f.monto,0))+'? No se marcarán como pagadas.'))return;
      enviando=true; $('mcGuardar').disabled=true;
      const huella=await huellaIntentoMasivo(datos);
      masivoIntento=leerIntentoMasivo();
      if(masivoIntento&&masivoIntento.huella!==huella){$('mcEstado').textContent='Hay un envío anterior sin confirmar. Reintenta con los mismos datos para evitar duplicados.';enviando=false;$('mcGuardar').disabled=false;return;}
      if(!masivoIntento)guardarIntentoMasivo({huella,lote:crypto.randomUUID()});
      enviando=true;$('mcGuardar').disabled=true;$('mcCerrar').disabled=true;$('mcEstado').textContent='Generando solicitudes…';
      try{
        const r=await apiAbonosCoordinadores({...datos,lote:masivoIntento.lote});
        guardarIntentoMasivo(null);modal.close();
        await refrescarAbonosCoordinadores();
        el('filtroAno').value=datos.ano;el('filtroTipo').value='caja_coordinador';el('filtroDestino').value='';el('filtroEstado').value='';el('filtroBuscar').value=r.data.lote;if(el('filtroUsuario'))el('filtroUsuario').value='';renderAbonos();
        alert(r.data.cantidad+' solicitudes generadas. Usa Exportar solicitudes.');
      }catch(error){
        if(['functions/failed-precondition','functions/invalid-argument','functions/permission-denied'].includes(error.code))guardarIntentoMasivo(null);
        $('mcEstado').textContent=error.message||'Error al registrar. Reintenta con los mismos datos.';
      }finally{enviando=false;$('mcGuardar').disabled=false;$('mcCerrar').disabled=false;}
    };
    render();modal.showModal();
  }catch(e){avisoAbonoCoordinador(e);}finally{masivoOcupado=false;}
}
async function editarAbonoCoordinador(a){
  if(normalizarEstadoEjecucion(a.estadoSolicitudPago)!=='SOLICITADO')return alert('Solo se edita antes de exportar. Para corregir una transferencia no realizada, anúlala y crea otra.');
  const asunto=prompt('Asunto del abono',a.asunto||a.servicioNombre);if(asunto===null)return;
  const valor=prompt('Monto CLP entero',String(a.monto));if(valor===null)return;
  const origen=prompt('Cuenta de origen',a.solicitudPago?.cuentaOrigen||'');if(origen===null)return;
  if(!confirm('Guardar y actualizar datos bancarios desde la ficha del coordinador.'))return;
  try{await apiAbonosCoordinadores({accion:'editar',abonoId:a.id,version:a.version,asunto,monto:Number(valor),cuentaOrigen:origen});await refrescarAbonosCoordinadores();}catch(e){avisoAbonoCoordinador(e);}
}
async function anularAbonoCoordinador(a){
  const estado=normalizarEstadoEjecucion(a.estadoSolicitudPago);
  if(!['SOLICITADO','EXPORTADO'].includes(estado))return alert('No se puede anular un pago confirmado.');
  const observacion=prompt(estado==='EXPORTADO'?'Confirma que el banco NO ejecutó esta transferencia. Indica el motivo de anulación:':'Motivo de anulación:');
  if(!observacion?.trim())return;
  if(!confirm('¿Anular definitivamente la solicitud?'))return;
  try{await apiAbonosCoordinadores({accion:'estado',abonoId:a.id,version:a.version,estado:'ANULADO',observacion});await refrescarAbonosCoordinadores();}catch(e){avisoAbonoCoordinador(e);}
}
async function confirmarEstadoAbonoCoordinador(a,nuevo){
  if(!['FINALIZADO','ANULADO'].includes(nuevo))return alert('Usa Exportar solicitudes para exportar. No se reabre un abono ya exportado; anúlalo solo si el banco no lo ejecutó.');
  const estado=normalizarEstadoEjecucion(a.estadoSolicitudPago);
  if(nuevo==='FINALIZADO'&&estado!=='EXPORTADO')return alert('Primero exporta y confirma la transferencia en el banco.');
  if(nuevo==='ANULADO'&&!['SOLICITADO','EXPORTADO'].includes(estado))return alert('Este abono no se puede anular.');
  const file=el('pagoArchivo')?.files?.[0];
  const tipoDocumento=el('pagoTipoDocumento').value?normalizarTipoDocumento(el('pagoTipoDocumento').value):'',numeroDocumento=limpiarIdentificadorPago(el('pagoNumeroDocumento').value);
  if(file&&(nuevo!=='FINALIZADO'||!tipoDocumento||(['FACTURA','BOLETA','COMPROBANTE'].includes(tipoDocumento)&&!numeroDocumento)||file.size>25*1024*1024))return alert('Para adjuntar comprobante, confirma el pago e identifica el documento (máximo 25 MB).');
  const obs=el('pagoObservacionEstado').value.trim();
  if(!obs)return alert('Ingresa referencia bancaria o motivo.');
  if(!confirm(nuevo==='FINALIZADO'?'¿Confirmas que el banco ejecutó la transferencia?':'¿Confirmas que el banco no ejecutó esta transferencia y deseas anularla?'))return;
  const btn=el('btnConfirmarPagoEjecutado');btn.disabled=true;
  try{const archivo=file?(await subirArchivosAbono([{file,tipoDocumento,numeroDocumento}],a,a.id,[]))[0]:null;await apiAbonosCoordinadores({accion:'estado',abonoId:a.id,version:a.version,estado:nuevo,observacion:obs,fecha:el('pagoFechaEjecucion').value,archivo});await refrescarAbonosCoordinadores();cerrarConfirmarPago();cerrarSolicitudPago();alert('Estado guardado.');}catch(e){avisoAbonoCoordinador(e);}finally{btn.disabled=false;}
}
let exportacionCoordinadoresEnCurso=false;
async function exportarConAbonosCoordinadores(lista,tipo,individual){
  if(exportacionCoordinadoresEnCurso)return;
  if(!window.XLSX)return alert('No se cargó Excel.');
  exportacionCoordinadoresEnCurso=true;
  try{
    const email=auth.currentUser?.email||'';
    if(individual&&normalizarEstadoEjecucion(lista[0].estadoSolicitudPago)==='EXPORTADO'){
      if(!confirm('Esta solicitud YA fue exportada. Descarga solo para recuperar el archivo; no la pagues dos veces.'))return;
      const s=await getDoc(doc(db,RUTA_ABONOS,lista[0].id));
      const x={...s.data(),id:s.id};
      if(normalizarEstadoEjecucion(x.estadoSolicitudPago)!=='EXPORTADO'||validarEjecucionCaja(x))throw Error('La solicitud cambió o no es válida.');
      descargarArchivoSolicitudes([x],'RECUPERACION_'+x.id+'.xlsx',tipo);return;
    }
    if(lista.length>200)throw Error('Filtra hasta 200 solicitudes por exportación.');
    const actualizadas=await runTransaction(db,async tx=>{
      const refs=lista.map(a=>doc(db,RUTA_ABONOS,a.id)),docs=await Promise.all(refs.map(r=>tx.get(r)));
      const actuales=docs.map((s,i)=>{const x={...s.data(),id:s.id};
        if(!s.exists()||x.estado==='ARCHIVADO'||normalizarEstadoEjecucion(x.estadoSolicitudPago)!=='SOLICITADO'||Number(x.version||1)!==Number(lista[i].version||1)||obtenerTipoEjecucion(x)!==tipo||validarEjecucionCaja(x)||!x.solicitudPago)throw Error('Una solicitud cambió. Recarga la lista antes de exportar.');
        return x;
      });
      for(const [i,x] of actuales.entries()){
        tx.update(refs[i],{estadoSolicitudPago:'EXPORTADO','solicitudPago.estado':'EXPORTADO','solicitudPago.exportadoAt':serverTimestamp(),'solicitudPago.exportadoByEmail':email,updatedAt:serverTimestamp(),updatedByEmail:email,version:Number(x.version||1)+1});
        tx.set(doc(collection(refs[i],'Historial')),{tipoCambio:'SOLICITUD_PAGO_EXPORTADA',estadoAnterior:'SOLICITADO',estadoNuevo:'EXPORTADO',tipoEjecucion:tipo,changedAt:serverTimestamp(),changedByEmail:email});
      }
      return actuales;
    });
    descargarArchivoSolicitudes(actualizadas,'solicitudes_'+tipo.toLowerCase()+'_'+nowISODate()+'.xlsx',tipo);
    await refrescarAbonosCoordinadores();if(!individual)cerrarExportarSolicitudes();
    alert(actualizadas.length+' solicitudes exportadas.');
  }catch(e){avisoAbonoCoordinador(e);try{await refrescarAbonosCoordinadores();}catch(_){}}
  finally{exportacionCoordinadoresEnCurso=false;}
}

async function inicializar() {
  if (ES_VISTA_MOVIL) {
    await inicializarMovil();
    return;
  }

  await inicializarEscritorio();
}

onAuthStateChanged(auth, user => {
  if (!user) {
    window.location.href = 'login.html';
    return;
  }

  inicializar();
});
