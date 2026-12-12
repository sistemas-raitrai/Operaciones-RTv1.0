// encuestas.js
// Gestión interna de encuestas de viaje

import {
  auth,
  db
} from "./firebase-init.js";

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  query,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.7.3/firebase-firestore.js";

/* =========================================================
   URLS CLOUD FUNCTIONS

   Estas URLs corresponden al proyecto sist-op-rt.
   Después del despliegue verificaremos que Firebase haya
   entregado exactamente estos dominios.
========================================================= */

const FUNCTION_URLS = Object.freeze({
  guardar:
    "https://guardarencuestaviaje-r3llfis4wa-tl.a.run.app",

  publicar:
    "https://publicarencuestaviaje-r3llfis4wa-tl.a.run.app",

  actualizar:
    "https://actualizarencuestaviaje-r3llfis4wa-tl.a.run.app",

  reiniciar:
    "https://reiniciarencuestaviaje-r3llfis4wa-tl.a.run.app",

  cambiarEstado:
    "https://cambiarestadoencuestaviaje-r3llfis4wa-tl.a.run.app",

  gestion:
    "https://obtenergestionencuestaviaje-r3llfis4wa-tl.a.run.app"
});

/* =========================================================
   ESTADO
========================================================= */

const state = {
  grupos: [],
  encuestas: [],
  filas: [],

  grupoActual: null,
  encuestaActual: null,

  actividades: [],
  hoteles: [],
  transportes: [],
  coordinadores: [],

  modalidadCoordinadorPendiente:
    "obligatoria",

  asistenciaMedica: {
    modalidad:
      "obligatoria"
  },

  reglasGlobales: new Map(),
  reglasDestino: new Map(),

  seguimiento: null,
  resultados: {},

  segmentoResultados:
    "general",

  comentariosPorSegmento: {
    estudiantes: {
      positivos: [],
      mejoras: [],
      generales: []
    },

    noEstudiantes: {
      positivos: [],
      mejoras: [],
      generales: []
    }
  },
  comentarios: {
    positivos: [],
    mejoras: [],
    generales: []
  },
  resultadosAsistenciaMedica: {
    utilizaron: 0,
    evaluaron: 0,
    puntuaciones: {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0
    },
    total: 0,
    suma: 0,
    promedio: 0,
    comentarios: []
  }  
};

/* =========================================================
   DOM
========================================================= */

const $ = id =>
  document.getElementById(id);

const tbodyEncuestas =
  $("tbodyEncuestas");

const modalEncuesta =
  $("modalEncuesta");

const modalConfigGlobal =
  $("modalConfigGlobal");

/* =========================================================
   UTILIDADES
========================================================= */

function cleanText(value = "") {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizarTexto(value = "") {
  return cleanText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function slug(value = "") {
  return normalizarTexto(value)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 150);
}

function escapeHtml(value = "") {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function toISO(value) {
  if (!value) {
    return "";
  }

  if (
    typeof value === "object" &&
    typeof value.toDate === "function"
  ) {
    return value
      .toDate()
      .toISOString()
      .slice(0, 10);
  }

  if (
    typeof value === "object" &&
    typeof value.seconds === "number"
  ) {
    return new Date(
      value.seconds * 1000
    )
      .toISOString()
      .slice(0, 10);
  }

  const texto =
    cleanText(value);

  if (
    /^\d{4}-\d{2}-\d{2}$/.test(texto)
  ) {
    return texto;
  }

  if (
    /^\d{2}-\d{2}-\d{4}$/.test(texto)
  ) {
    const [d, m, y] =
      texto.split("-");

    return `${y}-${m}-${d}`;
  }

  const fecha =
    new Date(texto);

  if (
    Number.isNaN(
      fecha.getTime()
    )
  ) {
    return "";
  }

  return fecha
    .toISOString()
    .slice(0, 10);
}

function formatDate(value) {
  const iso =
    toISO(value);

  if (!iso) {
    return "—";
  }

  const [y, m, d] =
    iso.split("-").map(Number);

  return new Date(
    y,
    m - 1,
    d
  ).toLocaleDateString(
    "es-CL",
    {
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    }
  );
}

function fechaHoraLocalInput(value) {
  if (!value) {
    return "";
  }

  const fecha =
    typeof value?.toDate === "function"
      ? value.toDate()
      : new Date(value);

  if (
    Number.isNaN(
      fecha.getTime()
    )
  ) {
    return "";
  }

  const local =
    new Date(
      fecha.getTime() -
      fecha.getTimezoneOffset() * 60000
    );

  return local
    .toISOString()
    .slice(0, 16);
}

function sumarDiasISO(iso, dias) {
  if (!iso) {
    return "";
  }

  const fecha =
    new Date(`${iso}T12:00:00`);

  fecha.setDate(
    fecha.getDate() +
    Number(dias || 0)
  );

  return fecha
    .toISOString()
    .slice(0, 10);
}

function getNombreGrupo(grupo = {}) {
  return cleanText(
    grupo.nombreGrupo ||
    grupo.aliasGrupo ||
    [
      grupo.colegio ||
      grupo.cliente ||
      "",
      grupo.curso ||
      grupo.subgrupo ||
      ""
    ]
      .filter(Boolean)
      .join(" ") ||
    grupo.numeroNegocio ||
    grupo.id
  );
}

function getNumeroNegocio(grupo = {}) {
  return cleanText(
    grupo.numeroNegocio ||
    grupo.negocio_id ||
    grupo.numero ||
    ""
  );
}

function getDestino(grupo = {}) {
  return cleanText(
    grupo.destinoPrincipal ||
    grupo.destino ||
    ""
  );
}

function getEstadoEfectivo(encuesta = null) {
  if (!encuesta) {
    return "sin_crear";
  }

  const estado =
    normalizarTexto(
      encuesta.estado ||
      "borrador"
    );

  if (
    estado === "borrador" ||
    estado === "cerrada" ||
    estado === "anulada"
  ) {
    return estado;
  }

  const ahora =
    Date.now();

  const desde =
    encuesta.disponibleDesde?.toDate?.() ||
    (
      encuesta.disponibleDesde
        ? new Date(encuesta.disponibleDesde)
        : null
    );

  const hasta =
    encuesta.disponibleHasta?.toDate?.() ||
    (
      encuesta.disponibleHasta
        ? new Date(encuesta.disponibleHasta)
        : null
    );

  if (
    desde &&
    desde.getTime() > ahora
  ) {
    return "programada";
  }

  if (
    hasta &&
    hasta.getTime() < ahora
  ) {
    return "cerrada";
  }

  return estado || "activa";
}

function estadoLabel(estado = "") {
  const labels = {
    sin_crear: "Sin crear",
    borrador: "Borrador",
    programada: "Programada",
    activa: "Activa",
    cerrada: "Cerrada",
    anulada: "Anulada"
  };

  return labels[estado] || estado;
}

function mostrarMensaje(
  tipo,
  mensaje
) {
  const box =
    $("encMensaje");

  if (!box) return;

  box.className =
    `enc-alert ${tipo} open`;

  box.textContent =
    mensaje;
}

function ocultarMensaje() {
  const box =
    $("encMensaje");

  if (!box) return;

  box.className =
    "enc-alert";

  box.textContent =
    "";
}

function mostrarModalMensaje(
  tipo,
  mensaje
) {
  const box =
    $("modalMensaje");

  if (!box) return;

  box.className =
    `enc-alert ${tipo} open`;

  box.textContent =
    mensaje;
}

function ocultarModalMensaje() {
  const box =
    $("modalMensaje");

  if (!box) return;

  box.className =
    "enc-alert";

  box.textContent =
    "";
}

function setProgress(texto = "") {
  const el =
    $("encProgress");

  if (el) {
    el.textContent = texto;
  }
}

function progressSet(
  porcentaje,
  titulo,
  detalle = ""
) {
  setProgress(detalle || titulo);

  if (window.RaiProgress) {
    window.RaiProgress.set(
      porcentaje,
      titulo,
      detalle
    );
  }
}

function progressOk(detalle = "") {
  setProgress("");

  if (window.RaiProgress) {
    window.RaiProgress.ok(
      detalle ||
      "Proceso terminado."
    );
  }
}

function progressError(error) {
  setProgress("");

  if (window.RaiProgress) {
    window.RaiProgress.error(error);
  }
}

function fillSelect(
  element,
  values,
  placeholder = "Todos"
) {
  if (!element) {
    return;
  }

  const actual =
    element.value;

  element.innerHTML =
    `<option value="">${escapeHtml(placeholder)}</option>`;

  values.forEach(value => {
    const option =
      document.createElement("option");

    option.value =
      value;

    option.textContent =
      value;

    element.appendChild(option);
  });

  if (
    values.includes(actual)
  ) {
    element.value = actual;
  }
}

/* =========================================================
   LLAMADAS AL BACKEND
========================================================= */

async function getAuthToken() {
  const user =
    auth.currentUser;

  if (!user) {
    throw new Error(
      "Debe iniciar sesión nuevamente."
    );
  }

  return user.getIdToken();
}

async function postInterno(url, body = {}) {
  const token =
    await getAuthToken();

  const response =
    await fetch(
      url,
      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json",

          Authorization:
            `Bearer ${token}`
        },

        body:
          JSON.stringify(body)
      }
    );

  let data = null;

  try {
    data =
      await response.json();
  } catch {
    data = null;
  }

  if (
    !response.ok ||
    !data?.ok
  ) {
    const detalle =
      Array.isArray(data?.errores)
        ? ` ${data.errores.join(" ")}`
        : "";

    throw new Error(
      `${data?.message || "La operación no pudo completarse."}${detalle}`
    );
  }

  return data;
}

/* =========================================================
   CARGA GENERAL
========================================================= */

async function cargarDatosBase() {
  progressSet(
    10,
    "Cargando encuestas...",
    "Leyendo grupos y encuestas"
  );

  const [
    gruposSnap,
    encuestasSnap
  ] = await Promise.all([
    getDocs(
      collection(db, "grupos")
    ),

    getDocs(
      collection(
        db,
        "encuestas_viaje"
      )
    )
  ]);

  state.grupos =
    gruposSnap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));

  state.encuestas =
    encuestasSnap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));

  const anos =
    [...new Set(
      state.grupos
        .map(g =>
          cleanText(g.anoViaje)
        )
        .filter(Boolean)
    )].sort();

  const destinos =
    [...new Set(
      state.grupos
        .map(getDestino)
        .filter(Boolean)
    )].sort(
      (a, b) =>
        a.localeCompare(b, "es")
    );

  fillSelect(
    $("fAno"),
    anos
  );

  fillSelect(
    $("fDestino"),
    destinos
  );

  fillSelect(
    $("configDestino"),
    destinos,
    "Seleccionar"
  );

  progressOk(
    "Información de encuestas cargada."
  );
}

function getEncuestaGrupo(grupoId) {
  const id = cleanText(grupoId);

  const candidatas = state.encuestas
    .filter(encuesta =>
      cleanText(encuesta.grupoDocId) === id ||
      (
        Array.isArray(encuesta.grupoDocIds) &&
        encuesta.grupoDocIds.includes(id)
      )
    )
    .sort((a, b) => Number(b.version || 1) - Number(a.version || 1));

  return candidatas[0] || null;
}

/* =========================================================
   BÚSQUEDA Y TABLA
========================================================= */

function buscar() {
  ocultarMensaje();

  const textoGrupo =
    normalizarTexto(
      $("fGrupo")?.value
    );

  const codigo =
    normalizarTexto(
      $("fCodigo")?.value
    );

  const ano =
    cleanText(
      $("fAno")?.value
    );

  const destino =
    cleanText(
      $("fDestino")?.value
    );

  const estadoFiltro =
    cleanText(
      $("fEstado")?.value
    );

  const fechaDesde =
    toISO(
      $("fFechaInicio")?.value
    );

  const filas =
    state.grupos
      .map(grupo => {
        const encuesta =
          getEncuestaGrupo(
            grupo.id
          );

        return {
          grupo,
          encuesta,
          estado:
            getEstadoEfectivo(
              encuesta
            )
        };
      })
      .filter(({ grupo, estado }) => {
        if (
          textoGrupo &&
          !normalizarTexto(
            [
              getNombreGrupo(grupo),
              grupo.colegio,
              grupo.curso,
              grupo.aliasGrupo,
              grupo.nombreGrupo
            ]
              .filter(Boolean)
              .join(" ")
          ).includes(textoGrupo)
        ) {
          return false;
        }

        if (
          codigo &&
          !normalizarTexto(
            [
              getNumeroNegocio(grupo),
              grupo.id
            ].join(" ")
          ).includes(codigo)
        ) {
          return false;
        }

        if (
          ano &&
          cleanText(
            grupo.anoViaje
          ) !== ano
        ) {
          return false;
        }

        if (
          destino &&
          getDestino(grupo) !== destino
        ) {
          return false;
        }

        if (
          estadoFiltro &&
          estado !== estadoFiltro
        ) {
          return false;
        }

        if (
          fechaDesde &&
          toISO(grupo.fechaInicio) <
          fechaDesde
        ) {
          return false;
        }

        return true;
      })
      .sort((a, b) => {
        const fa =
          toISO(
            a.grupo.fechaInicio
          ) || "9999-12-31";

        const fb =
          toISO(
            b.grupo.fechaInicio
          ) || "9999-12-31";

        if (fa !== fb) {
          return fa.localeCompare(fb);
        }

        return getNombreGrupo(a.grupo)
          .localeCompare(
            getNombreGrupo(b.grupo),
            "es"
          );
      });

  state.filas =
    filas;

  renderTabla(filas);
  actualizarKpis(filas);
}

function actualizarKpis(filas) {
  const encuestasPorId = new Map();

  for (const fila of filas) {
    if (fila.encuesta?.id) {
      encuestasPorId.set(fila.encuesta.id, fila);
    }
  }

  const encuestas = [...encuestasPorId.values()];
  const activas = encuestas.filter(fila => fila.estado === "activa").length;
  const programadas = encuestas.filter(fila => fila.estado === "programada").length;

  const totalRespuestas = encuestas.reduce(
    (total, fila) => total + Number(fila.encuesta.totalRespuestasVigentes ?? fila.encuesta.totalRespuestas ?? 0),
    0
  );

  const totalParticipantes = encuestas.reduce(
    (total, fila) => total + Number(fila.encuesta.totalParticipantes || 0),
    0
  );

  const porcentaje = totalParticipantes
    ? Math.round((totalRespuestas / totalParticipantes) * 1000) / 10
    : 0;

  $("kpiGrupos").textContent = filas.length;
  $("kpiActivas").textContent = activas;
  $("kpiProgramadas").textContent = programadas;
  $("kpiRespuestas").textContent = totalRespuestas;
  $("kpiAvance").textContent = `${porcentaje}%`;
}

function renderTabla(filas) {
  if (!tbodyEncuestas) {
    return;
  }

  if (!filas.length) {
    tbodyEncuestas.innerHTML = `
      <tr>
        <td
          colspan="9"
          class="enc-empty"
        >
          No se encontraron grupos con los filtros seleccionados.
        </td>
      </tr>
    `;

    $("countHint").textContent =
      "0 grupos encontrados.";

    return;
  }

  tbodyEncuestas.innerHTML =
    filas.map(({ grupo, encuesta, estado }) => {
      const total =
        Number(
          encuesta
            ?.totalParticipantes ||
          0
        );

      const respondieron =
        Number(
          encuesta?.totalRespuestasVigentes ?? encuesta?.totalRespuestas ?? 0
        );

      const porcentaje =
        total
          ? Math.min(
              100,
              Math.round(
                respondieron /
                total *
                1000
              ) / 10
            )
          : 0;

      const accion =
        encuesta
          ? "Gestionar"
          : "Crear";

      return `
        <tr data-grupo-id="${escapeHtml(grupo.id)}">

          <td>
            ${formatDate(grupo.fechaInicio)}
          </td>

          <td>
            ${escapeHtml(grupo.anoViaje || "—")}
          </td>

          <td>
            <strong>
              ${escapeHtml(getNombreGrupo(grupo))}
            </strong>
          </td>

          <td>
            ${escapeHtml(getNumeroNegocio(grupo) || "—")}
          </td>

          <td>
            ${escapeHtml(getDestino(grupo) || "—")}
          </td>

          <td>
            <span class="enc-badge ${escapeHtml(estado)}">
              ${escapeHtml(estadoLabel(estado))}
            </span>
          </td>

          <td>
            ${respondieron} de ${total}
          </td>

          <td>
            <div class="enc-progress-track">
              <div
                class="enc-progress-value"
                style="width:${porcentaje}%"
              ></div>
            </div>

            <div class="enc-progress-label">
              ${porcentaje}%
            </div>
          </td>

          <td class="right">
            <div class="enc-actions">
              <button
                type="button"
                class="enc-btn primary small btnGestionarEncuesta"
              >
                ${accion}
              </button>
            </div>
          </td>

        </tr>
      `;
    }).join("");

  $("countHint").textContent =
    `${filas.length} grupo(s) encontrados.`;

  $("ultimaActualizacion").textContent =
    `Actualizado: ${
      new Date().toLocaleTimeString(
        "es-CL",
        {
          hour: "2-digit",
          minute: "2-digit"
        }
      )
    }`;

  tbodyEncuestas
    .querySelectorAll(
      ".btnGestionarEncuesta"
    )
    .forEach(button => {
      button.addEventListener(
        "click",
        async event => {
          const tr =
            event.currentTarget
              .closest("tr");

          const grupoId =
            tr?.dataset?.grupoId;

          if (!grupoId) {
            return;
          }

          await abrirGestionGrupo(
            grupoId
          );
        }
      );
    });
}

/* =========================================================
   ITINERARIO Y ACTIVIDADES
========================================================= */

function comienzaConPalabra(
  textoNormalizado,
  prefijo
) {
  return (
    textoNormalizado === prefijo ||
    textoNormalizado.startsWith(
      `${prefijo} `
    ) ||
    textoNormalizado.startsWith(
      `${prefijo}:`
    ) ||
    textoNormalizado.startsWith(
      `${prefijo} -`
    ) ||
    textoNormalizado.startsWith(
      `${prefijo} –`
    )
  );
}

function getMotivoOmisionAutomatica(
  nombre = ""
) {
  const texto =
    normalizarTexto(nombre);

  if (!texto) {
    return "";
  }

  const comidasHotel = [
    "desayuno hotel",
    "desayuno en hotel",
    "desayuno en el hotel",

    "almuerzo hotel",
    "almuerzo en hotel",
    "almuerzo en el hotel",

    "cena hotel",
    "cena en hotel",
    "cena en el hotel"
  ];

  if (
    comidasHotel.some(
      prefijo =>
        comienzaConPalabra(
          texto,
          prefijo
        )
    )
  ) {
    return (
      "Se evaluará dentro de la pregunta " +
      "de comidas del hotel."
    );
  }

  if (
    comienzaConPalabra(
      texto,
      "traslado"
    )
  ) {
    return (
      "Se evaluará dentro de la pregunta " +
      "general de transporte."
    );
  }

  if (
    comienzaConPalabra(
      texto,
      "salida"
    )
  ) {
    return (
      "Es un registro operativo y no corresponde " +
      "a una evaluación independiente."
    );
  }

  if (
    comienzaConPalabra(
      texto,
      "viaje a"
    )
  ) {
    return (
      "Es un registro operativo del desplazamiento " +
      "y no corresponde a una evaluación independiente."
    );
  }

  return "";
}

function esActividadOmitidaAutomaticamente(
  nombre = ""
) {
  return !!getMotivoOmisionAutomatica(
    nombre
  );
}

function extraerActividadesGrupo(
  grupo
) {
  const itinerario =
    grupo?.itinerario &&
    typeof grupo.itinerario === "object"
      ? grupo.itinerario
      : {};

  const actividades = [];
  const vistos = new Set();

  Object.entries(itinerario)
    .sort(
      ([a], [b]) =>
        toISO(a).localeCompare(
          toISO(b)
        )
    )
    .forEach(
      ([fechaRaw, raw]) => {
        const fecha =
          toISO(fechaRaw);

        const items =
          Array.isArray(raw)
            ? raw
            : (
                raw &&
                typeof raw === "object"
                  ? Object.values(raw)
                  : []
              );

        items.forEach(
          (item, index) => {
            if (!item) {
              return;
            }

            const nombre =
              cleanText(
                item.actividad ||
                item.servicio ||
                item.nombre ||
                item.titulo ||
                ""
              );

            if (!nombre) {
              return;
            }

            const actividadSlug =
              slug(nombre);

            if (
              !actividadSlug ||
              vistos.has(
                actividadSlug
              )
            ) {
              return;
            }

            vistos.add(
              actividadSlug
            );

            const motivoOmision =
              getMotivoOmisionAutomatica(
                nombre
              );

            const omitida =
              !!motivoOmision;

            actividades.push({
              id:
                cleanText(item.id) ||
                `actividad_${actividadSlug}`,

              slug:
                actividadSlug,

              nombre,

              fecha,

              horaInicio:
                cleanText(
                  item.horaInicio ||
                  item.hora ||
                  ""
                ),

              proveedor:
                cleanText(
                  item.proveedor ||
                  ""
                ),

              modalidad:
                omitida
                  ? "omitida_automatica"
                  : "sin_configurar",

              origenRegla:
                omitida
                  ? "automatica"
                  : "sin_configurar",

              guardarEn:
                omitida
                  ? "ninguno"
                  : "grupo",

              omitidaAutomaticamente:
                omitida,

              motivoOmision,

              orden:
                actividades.length +
                index
            });
          }
        );
      }
    );

  return actividades;
}

async function cargarProveedoresActividades(
  grupo,
  actividades
) {
  const destino =
    getDestino(grupo)
      .toUpperCase();

  const destinos = [];

  if (
    destino.includes("BRASIL")
  ) {
    destinos.push("BRASIL");
  }

  if (
    destino.includes("BARILOCHE")
  ) {
    destinos.push("BARILOCHE");
  }

  if (
    destino.includes("SUR DE CHILE")
  ) {
    destinos.push("SUR DE CHILE");
  }

  if (
    destino.includes("NORTE DE CHILE")
  ) {
    destinos.push("NORTE DE CHILE");
  }

  if (!destinos.length && destino) {
    destinos.push(destino);
  }

  const catalogo =
    new Map();

  for (const destinoKey of destinos) {
    try {
      const snap =
        await getDocs(
          collection(
            db,
            "Servicios",
            destinoKey,
            "Listado"
          )
        );

      snap.forEach(d => {
        const data =
          d.data() || {};

        const nombres = [
          data.servicio,
          data.nombre,
          d.id,
          ...(Array.isArray(data.aliases)
            ? data.aliases
            : [])
        ];

        nombres.forEach(nombre => {
          const key =
            slug(nombre);

          if (key) {
            catalogo.set(
              key,
              data
            );
          }
        });
      });
    } catch (error) {
      console.warn(
        "No se pudo leer catálogo",
        destinoKey,
        error
      );
    }
  }

  return actividades.map(item => {
    const catalogoItem =
      catalogo.get(item.slug);

    return {
      ...item,

      proveedor:
        item.proveedor ||
        cleanText(
          catalogoItem?.proveedor
        )
    };
  });
}

/* =========================================================
   REGLAS GLOBAL / DESTINO
========================================================= */

async function cargarReglas(
  destino
) {
  state.reglasGlobales =
    new Map();

  state.reglasDestino =
    new Map();

  try {
    const globalSnap =
      await getDocs(
        collection(
          db,
          "encuestas_config",
          "global",
          "actividades"
        )
      );

    globalSnap.forEach(d => {
      state.reglasGlobales.set(
        d.id,
        {
          id: d.id,
          ...d.data()
        }
      );
    });
  } catch (error) {
    console.warn(
      "No se pudieron cargar reglas globales",
      error
    );
  }

  const destinoSlug =
    slug(destino);

  if (!destinoSlug) {
    return;
  }

  try {
    const destinoSnap =
      await getDocs(
        collection(
          db,
          "encuestas_config_destinos",
          destinoSlug,
          "actividades"
        )
      );

    destinoSnap.forEach(d => {
      state.reglasDestino.set(
        d.id,
        {
          id: d.id,
          ...d.data()
        }
      );
    });
  } catch (error) {
    console.warn(
      "No se pudieron cargar reglas de destino",
      error
    );
  }
}

function aplicarReglas(
  actividades,
  encuesta
) {
  const configuracionGrupo =
    new Map(
      (
        encuesta?.actividades ||
        []
      )
        .filter(
          item =>
            (
              item.origenRegla ===
                "grupo" ||
              item.guardarEn ===
                "grupo"
            )
        )
        .map(
          item => [
            slug(
              item.slug ||
              item.nombre
            ),
            item
          ]
        )
    );

  return actividades.map(
    item => {
      /*
        Las omisiones automáticas tienen prioridad
        sobre cualquier regla antigua guardada.
      */
      if (
        item.omitidaAutomaticamente
      ) {
        return {
          ...item,
          modalidad:
            "omitida_automatica",
          origenRegla:
            "automatica",
          guardarEn:
            "ninguno"
        };
      }

      const key =
        item.slug;

      const grupoRegla =
        configuracionGrupo.get(
          key
        );

      if (grupoRegla) {
        return {
          ...item,
          ...grupoRegla,
          slug: key,
          omitidaAutomaticamente:
            false,
          motivoOmision: "",
          origenRegla:
            "grupo",
          guardarEn:
            "grupo"
        };
      }

      const destinoRegla =
        state.reglasDestino.get(
          key
        );

      if (destinoRegla) {
        return {
          ...item,
          modalidad:
            destinoRegla.modalidad,
          origenRegla:
            "destino",
          guardarEn:
            "destino"
        };
      }

      const globalRegla =
        state.reglasGlobales.get(
          key
        );

      if (globalRegla) {
        return {
          ...item,
          modalidad:
            globalRegla.modalidad,
          origenRegla:
            "global",
          guardarEn:
            "global"
        };
      }

      return {
        ...item,
        modalidad:
          "sin_configurar",
        origenRegla:
          "sin_configurar",
        guardarEn:
          "grupo"
      };
    }
  );
}

/* =========================================================
   HOTELES
========================================================= */

async function cargarHoteles(
  grupo
) {
  const asignacionesMap =
    new Map();

  function agregarAsignaciones(
    snap
  ) {
    snap.forEach(
      documento => {
        asignacionesMap.set(
          documento.id,
          {
            id:
              documento.id,
            ...documento.data()
          }
        );
      }
    );
  }

  try {
    const snap =
      await getDocs(
        query(
          collection(
            db,
            "hotelAssignments"
          ),
          where(
            "grupoId",
            "==",
            grupo.id
          )
        )
      );

    agregarAsignaciones(
      snap
    );
  } catch (error) {
    console.warn(
      "Búsqueda hotel por grupoId",
      error
    );
  }

  if (
    !asignacionesMap.size &&
    getNumeroNegocio(grupo)
  ) {
    try {
      const snap =
        await getDocs(
          query(
            collection(
              db,
              "hotelAssignments"
            ),
            where(
              "grupoNumero",
              "==",
              getNumeroNegocio(grupo)
            )
          )
        );

      agregarAsignaciones(
        snap
      );
    } catch (error) {
      console.warn(
        "Búsqueda hotel por negocio",
        error
      );
    }
  }

  const hotelesAgrupados =
    new Map();

  for (
    const asignacion of
    asignacionesMap.values()
  ) {
    let hotelData = null;

    const hotelId =
      cleanText(
        asignacion.hotelId ||
        asignacion.hotelDocId ||
        asignacion.hotel?.id ||
        ""
      );

    if (hotelId) {
      try {
        const snap =
          await getDoc(
            doc(
              db,
              "hoteles",
              hotelId
            )
          );

        if (snap.exists()) {
          hotelData = {
            id:
              snap.id,
            ...snap.data()
          };
        }
      } catch (error) {
        console.warn(
          "No se pudo leer hotel",
          hotelId,
          error
        );
      }
    }

    const nombre =
      cleanText(
        asignacion.hotelNombre ||
        asignacion.nombre ||
        hotelData?.nombre ||
        "Hotel"
      );

    const key =
      hotelId ||
      slug(nombre);

    const checkIn =
      toISO(
        asignacion.checkIn
      );

    const checkOut =
      toISO(
        asignacion.checkOut
      );

    const anterior =
      hotelesAgrupados.get(
        key
      );

    if (!anterior) {
      hotelesAgrupados.set(
        key,
        {
          key,
          hotelId,
          nombre,
          checkIn,
          checkOut
        }
      );

      continue;
    }

    if (
      checkIn &&
      (
        !anterior.checkIn ||
        checkIn < anterior.checkIn
      )
    ) {
      anterior.checkIn =
        checkIn;
    }

    if (
      checkOut &&
      (
        !anterior.checkOut ||
        checkOut > anterior.checkOut
      )
    ) {
      anterior.checkOut =
        checkOut;
    }
  }

  const preguntas = [];

  hotelesAgrupados.forEach(
    hotel => {
      let noches = 0;

      if (
        hotel.checkIn &&
        hotel.checkOut
      ) {
        noches =
          Math.max(
            0,
            Math.round(
              (
                new Date(
                  `${hotel.checkOut}T12:00:00`
                ) -
                new Date(
                  `${hotel.checkIn}T12:00:00`
                )
              ) /
              86400000
            )
          );
      }

      const baseSlug =
        slug(
          hotel.hotelId ||
          hotel.nombre
        );

      preguntas.push({
        id:
          `hotel_experiencia_${baseSlug}`,

        nombre:
          hotel.nombre,

        tipo:
          "hotel",

        subtipo:
          "experiencia_general",

        checkIn:
          hotel.checkIn,

        checkOut:
          hotel.checkOut,

        fechaInicio:
          hotel.checkIn,

        fechaFin:
          hotel.checkOut,

        noches,

        obligatorio: true
      });

      preguntas.push({
        id:
          `hotel_alimentacion_${baseSlug}`,

        nombre:
          hotel.nombre,

        tipo:
          "hotel",

        subtipo:
          "alimentacion",

        checkIn:
          hotel.checkIn,

        checkOut:
          hotel.checkOut,

        fechaInicio:
          hotel.checkIn,

        fechaFin:
          hotel.checkOut,

        noches,

        recordatorio:
          "Desayunos, almuerzos y cenas durante la estadía",

        obligatorio: true
      });
    }
  );

  return preguntas;
}

/* =========================================================
   TRANSPORTES
========================================================= */

async function cargarVuelosGrupo(grupo) {
  const encontrados =
    new Map();

  const agregar = snap => {
    snap.forEach(d => {
      encontrados.set(
        d.id,
        {
          id: d.id,
          ...d.data()
        }
      );
    });
  };

  const candidatos = [
    ["grupoIds", "array-contains", grupo.id],
    ["grupoId", "==", grupo.id],
    ["grupoDocId", "==", grupo.id]
  ];

  const numeroNegocio =
    getNumeroNegocio(grupo);

  if (numeroNegocio) {
    candidatos.push(
      [
        "grupoNumero",
        "==",
        numeroNegocio
      ]
    );

    const numero =
      Number(numeroNegocio);

    if (
      Number.isFinite(numero)
    ) {
      candidatos.push(
        [
          "grupoNumero",
          "==",
          numero
        ]
      );
    }
  }

  for (const [
    campo,
    operador,
    valor
  ] of candidatos) {
    try {
      const snap =
        await getDocs(
          query(
            collection(db, "vuelos"),
            where(
              campo,
              operador,
              valor
            )
          )
        );

      agregar(snap);
    } catch {
      // Compatibilidad con estructuras antiguas.
    }
  }

  return [...encontrados.values()];
}

function construirTransportes(
  vuelos
) {
  const lista =
    Array.isArray(vuelos)
      ? vuelos
      : [];

  const piernasAereas = [];
  let existeAereo = false;
  let existeTerrestrePrincipal = false;

  function esVerdadero(
    value
  ) {
    return (
      value === true ||
      value === 1 ||
      cleanText(value)
        .toLowerCase() ===
        "true"
    );
  }

  function agregarPiernaAerea({
    aerolinea,
    sentido,
    fecha
  }) {
    piernasAereas.push({
      aerolinea:
        cleanText(aerolinea) ||
        "Aerolínea",

      sentido:
        normalizarTexto(sentido),

      fecha:
        toISO(fecha)
    });
  }

  lista.forEach(
    vuelo => {
      const esTransfer =
        esVerdadero(
          vuelo.isTransfer
        ) ||
        [
          "ida",
          "vuelta",
          "ida+vuelta"
        ].includes(
          normalizarTexto(
            vuelo.transferLeg
          )
        );

      /*
        Los transfers no se convierten en preguntas
        individuales. Quedarán representados por
        BUSES DURANTE EL VIAJE.
      */
      if (esTransfer) {
        return;
      }

      const tipoTransporte =
        normalizarTexto(
          vuelo.tipoTransporte ||
          "aereo"
        );

      if (
        tipoTransporte &&
        tipoTransporte !== "aereo"
      ) {
        existeTerrestrePrincipal =
          true;

        return;
      }

      existeAereo = true;

      const proveedorPrincipal =
        cleanText(
          vuelo.proveedor ||
          vuelo.aerolinea ||
          vuelo.empresa ||
          ""
        );

      if (
        Array.isArray(
          vuelo.tramos
        ) &&
        vuelo.tramos.length
      ) {
        vuelo.tramos.forEach(
          tramo => {
            const aerolinea =
              cleanText(
                tramo.aerolinea ||
                tramo.proveedor ||
                proveedorPrincipal
              );

            const tipoTramo =
              normalizarTexto(
                tramo.tipoTramo
              );

            const fechaIda =
              toISO(
                tramo.fechaIda
              );

            const fechaVuelta =
              toISO(
                tramo.fechaVuelta
              );

            if (
              tipoTramo === "ida" ||
              tipoTramo === "ida+vuelta" ||
              (
                !tipoTramo &&
                fechaIda
              )
            ) {
              agregarPiernaAerea({
                aerolinea,
                sentido:
                  "ida",
                fecha:
                  fechaIda
              });
            }

            if (
              tipoTramo === "vuelta" ||
              tipoTramo === "ida+vuelta" ||
              (
                !tipoTramo &&
                fechaVuelta
              )
            ) {
              agregarPiernaAerea({
                aerolinea,
                sentido:
                  "vuelta",
                fecha:
                  fechaVuelta
              });
            }
          }
        );

        return;
      }

      if (
        toISO(
          vuelo.fechaIda
        )
      ) {
        agregarPiernaAerea({
          aerolinea:
            proveedorPrincipal,
          sentido:
            "ida",
          fecha:
            vuelo.fechaIda
        });
      }

      if (
        toISO(
          vuelo.fechaVuelta
        )
      ) {
        agregarPiernaAerea({
          aerolinea:
            proveedorPrincipal,
          sentido:
            "vuelta",
          fecha:
            vuelo.fechaVuelta
        });
      }
    }
  );

  const resultados = [];

  if (existeAereo) {
    const aerolineas =
      new Map();

    piernasAereas.forEach(
      pierna => {
        const key =
          slug(
            pierna.aerolinea
          ) ||
          "aerolinea";

        if (
          !aerolineas.has(key)
        ) {
          aerolineas.set(
            key,
            {
              key,
              nombre:
                pierna.aerolinea,
              sentidos:
                new Set(),
              fechas:
                []
            }
          );
        }

        const registro =
          aerolineas.get(key);

        if (pierna.sentido) {
          registro.sentidos.add(
            pierna.sentido
          );
        }

        if (pierna.fecha) {
          registro.fechas.push(
            pierna.fecha
          );
        }
      }
    );

    /*
      Si no se detectó la aerolínea, igualmente
      generamos una evaluación aérea general.
    */
    if (!aerolineas.size) {
      aerolineas.set(
        "aerolinea",
        {
          key:
            "aerolinea",
          nombre:
            "Aerolínea",
          sentidos:
            new Set([
              "ida",
              "vuelta"
            ]),
          fechas: []
        }
      );
    }

    aerolineas.forEach(
      aerolinea => {
        const tieneIda =
          aerolinea.sentidos.has(
            "ida"
          );

        const tieneVuelta =
          aerolinea.sentidos.has(
            "vuelta"
          );

        let subtipo =
          "aereo_general";

        let nombre =
          `Vuelos con ${aerolinea.nombre}`;

        let recordatorio =
          "Experiencia con la aerolínea";

        if (
          tieneIda &&
          tieneVuelta
        ) {
          subtipo =
            "ida_y_vuelta";

          nombre =
            `Vuelos con ${aerolinea.nombre}`;

          recordatorio =
            "Viaje de ida y regreso";
        } else if (tieneIda) {
          subtipo =
            "vuelo_ida";

          nombre =
            `Vuelo de ida con ${aerolinea.nombre}`;

          recordatorio =
            "Viaje de ida";
        } else if (tieneVuelta) {
          subtipo =
            "vuelo_regreso";

          nombre =
            `Vuelo de regreso con ${aerolinea.nombre}`;

          recordatorio =
            "Viaje de regreso";
        }

        resultados.push({
          id:
            `transporte_aereo_${aerolinea.key}`,

          tipo:
            "aereo",

          subtipo,

          nombre,

          aerolinea:
            aerolinea.nombre,

          fecha:
            aerolinea.fechas
              .filter(Boolean)
              .sort()[0] ||
            "",

          recordatorio,

          obligatorio: true
        });
      }
    );

    /*
      En todo viaje aéreo agregamos la evaluación
      general de los buses internos.
    */
    resultados.push({
      id:
        "transporte_buses_durante_viaje",

      tipo:
        "bus",

      subtipo:
        "buses_durante_viaje",

      nombre:
        "Buses durante el viaje",

      recordatorio:
        "Traslados realizados en el destino",

      obligatorio: true
    });

    return resultados;
  }

  if (
    existeTerrestrePrincipal
  ) {
    resultados.push({
      id:
        "transporte_bus_principal",

      tipo:
        "terrestre",

      subtipo:
        "bus_principal",

      nombre:
        "Bus principal",

      recordatorio:
        "Viaje de ida, recorrido principal y regreso",

      obligatorio: true
    });
  }

  return resultados;
}

/* =========================================================
   COORDINADORES
========================================================= */

function unificarCoordinadores(lista) {
  const perfiles = new Map();
  const nombresAntiguos = new Map();
  const clave = nombre => normalizarTexto(nombre).replace(/[^a-z0-9]/g, "");
  const palabras = nombre => normalizarTexto(nombre).match(/[a-z0-9]+/g) || [];

  for (const item of lista) {
    const id = cleanText(item.coordinadorId || item.idOriginal);
    const nombre = clave(item.nombre);
    if (id) {
      if (!perfiles.has(id)) perfiles.set(id, item);
    } else if (nombre && !nombresAntiguos.has(nombre)) {
      nombresAntiguos.set(nombre, item);
    }
  }

  const asignados = [...perfiles.values()];
  for (const [nombre, item] of nombresAntiguos) {
    const abreviado = palabras(item.nombre);
    const coincidencias = [...perfiles.values()].filter(perfil => {
      if (clave(perfil.nombre) === nombre) return true;

      const completo = palabras(perfil.nombre);
      if (abreviado.length < 2 || abreviado[0] !== completo[0]) return false;

      let posicion = 0;
      for (const palabra of completo) {
        if (palabra === abreviado[posicion]) posicion += 1;
      }
      return posicion === abreviado.length;
    });
    if (coincidencias.length !== 1) asignados.push(item);
  }

  return asignados;
}

async function cargarCoordinadores(
  grupo = {}
) {
  const grupoSeguro =
    grupo &&
    typeof grupo === "object"
      ? grupo
      : {};

  let ids =
    Array.isArray(
      grupoSeguro.coordinadorIds
    )
      ? grupoSeguro
          .coordinadorIds
          .map(
            item =>
              cleanText(item)
          )
          .filter(Boolean)
      : [];

  if (
    !ids.length &&
    cleanText(
      grupoSeguro.coordinadorId
    )
  ) {
    ids = [
      cleanText(
        grupoSeguro.coordinadorId
      )
    ];
  }

  /*
    Evitamos consultar dos veces un mismo ID.
  */
  ids = [
    ...new Set(ids)
  ];

  const coordinadores =
    [];

  const vistos =
    new Set();

  for (
    const id of
    ids
  ) {
    try {
      const snap =
        await getDoc(
          doc(
            db,
            "coordinadores",
            id
          )
        );

      if (
        !snap.exists()
      ) {
        continue;
      }

      const data =
        snap.data() ||
        {};

      const nombre =
        cleanText(
          data.nombre ||
          data.nombreCompleto ||
          data.name ||
          snap.id
        );

      if (!nombre) {
        continue;
      }

      const key = snap.id;

      if (
        vistos.has(key)
      ) {
        continue;
      }

      vistos.add(
        key
      );

      coordinadores.push({
        id:
          `coordinador_${snap.id}`,

        coordinadorId:
          snap.id,

        idOriginal:
          snap.id,

        nombre,

        tipo:
          "coordinador",

        subtipo:
          "coordinador",

        modalidad:
          "obligatoria",

        obligatorio:
          true
      });

    } catch (error) {
      console.warn(
        "No se pudo leer el coordinador",
        id,
        error
      );
    }
  }

  /*
    Compatibilidad con estructuras antiguas donde
    se guardaba el coordinador completo o solamente
    su nombre dentro del documento del grupo.

    Primero eliminamos null, undefined y strings vacíos.
  */
  const valoresLegacy = [
    ...(
      Array.isArray(
        grupoSeguro.coordinadores
      )
        ? grupoSeguro.coordinadores
        : []
    ),

    grupoSeguro.coordinador
  ].filter(
    item =>
      item !== null &&
      item !== undefined &&
      (
        typeof item === "object" ||
        cleanText(item)
      )
  );

  const nombresLegacy =
    valoresLegacy
      .map(
        item => {
          if (
            item &&
            typeof item ===
              "object"
          ) {
            return cleanText(
              item.nombre ||
              item.nombreCompleto ||
              item.name ||
              ""
            );
          }

          return cleanText(
            item
          );
        }
      )
      .filter(Boolean);

  nombresLegacy.forEach(
    nombre => {
      const key =
        normalizarTexto(
          nombre
        );

      if (
        !key ||
        vistos.has(key)
      ) {
        return;
      }

      vistos.add(
        key
      );

      coordinadores.push({
        id:
          `coordinador_${slug(nombre)}`,

        coordinadorId:
          "",

        idOriginal:
          "",

        nombre,

        tipo:
          "coordinador",

        subtipo:
          "coordinador",

        modalidad:
          "obligatoria",

        obligatorio:
          true
      });
    }
  );

  /*
    Si no existe ninguna asignación, devolvemos [].
    Esto NO es un error y NO bloquea la encuesta.
  */
  return coordinadores;
}

/* =========================================================
   ABRIR GESTIÓN
========================================================= */

function normalizarModalidadServicio(
  value = ""
) {
  return normalizarTexto(value) ===
    "excluida"
      ? "excluida"
      : "obligatoria";
}

function prepararServicioEvaluable(
  item = {},
  modalidadDefault =
    "obligatoria"
) {
  const modalidad =
    normalizarModalidadServicio(
      item.modalidad ||
      (
        item.obligatorio === false
          ? "excluida"
          : modalidadDefault
      )
    );

  return {
    ...item,

    modalidad,

    obligatorio:
      modalidad ===
      "obligatoria"
  };
}

function getClaveServicio(
  item = {}
) {
  const id =
    cleanText(
      item.id
    );

  if (id) {
    return id;
  }

  return [
    slug(item.tipo),
    slug(item.subtipo),
    slug(item.nombre)
  ]
    .filter(Boolean)
    .join("|");
}

function getClaveAlternativaServicio(
  item = {}
) {
  return [
    slug(item.tipo),
    slug(item.subtipo),
    slug(item.nombre)
  ]
    .filter(Boolean)
    .join("|");
}

function combinarServiciosDetectados(
  detectados = [],
  guardados = []
) {
  const configuracionPorId =
    new Map();

  const configuracionPorNombre =
    new Map();

  (
    Array.isArray(guardados)
      ? guardados
      : []
  ).forEach(
    item => {
      const preparado =
        prepararServicioEvaluable(
          item
        );

      const keyId =
        getClaveServicio(
          preparado
        );

      const keyNombre =
        getClaveAlternativaServicio(
          preparado
        );

      if (keyId) {
        configuracionPorId.set(
          keyId,
          preparado
        );
      }

      if (keyNombre) {
        configuracionPorNombre.set(
          keyNombre,
          preparado
        );
      }
    }
  );

  const resultado =
    (
      Array.isArray(detectados)
        ? detectados
        : []
    ).map(
      item => {
        const keyId =
          getClaveServicio(
            item
          );

        const keyNombre =
          getClaveAlternativaServicio(
            item
          );

        const guardado =
          configuracionPorId.get(
            keyId
          ) ||
          configuracionPorNombre.get(
            keyNombre
          );

        return prepararServicioEvaluable({
          ...item,

          modalidad:
            guardado?.modalidad ||
            item.modalidad,

          obligatorio:
            guardado
              ? guardado.obligatorio
              : item.obligatorio
        });
      }
    );

  const vistos =
    new Set(
      resultado.flatMap(
        item => [
          getClaveServicio(item),
          getClaveAlternativaServicio(
            item
          )
        ].filter(Boolean)
      )
    );

  /*
    Conservamos elementos históricos que ya estaban
    guardados solamente cuando no existe un equivalente
    actualmente detectado.
  */
  (
    Array.isArray(guardados)
      ? guardados
      : []
  ).forEach(
    item => {
      const keyId =
        getClaveServicio(
          item
        );

      const keyNombre =
        getClaveAlternativaServicio(
          item
        );

      if (
        vistos.has(keyId) ||
        vistos.has(keyNombre)
      ) {
        return;
      }

      resultado.push(
        prepararServicioEvaluable(
          item
        )
      );

      if (keyId) {
        vistos.add(keyId);
      }

      if (keyNombre) {
        vistos.add(keyNombre);
      }
    }
  );

  return resultado;
}

function contarServiciosPorModalidad(
  lista = [],
  modalidad = "obligatoria"
) {
  return (
    Array.isArray(lista)
      ? lista
      : []
  ).filter(
    item =>
      normalizarModalidadServicio(
        item.modalidad ||
        (
          item.obligatorio === false
            ? "excluida"
            : "obligatoria"
        )
      ) === modalidad
  ).length;
}

async function abrirGestionGrupo(
  grupoId
) {
  const ficha = state.grupos.find(item => item.id === grupoId);

  if (!ficha) {
    return;
  }

  const encuesta = getEncuestaGrupo(ficha.id);
  const esCompartida = Array.isArray(encuesta?.grupoDocIds) &&
    encuesta.grupoDocIds.length > 1;

  const grupo = esCompartida
    ? state.grupos.find(item => item.id === encuesta.grupoDocId) || ficha
    : ficha;

  try {
    progressSet(
      10,
      "Preparando encuesta...",
      "Leyendo actividades y servicios"
    );

    state.grupoActual =
      grupo;

    state.encuestaActual = encuesta;

    state.seguimiento =
      null;

    state.resultados =
      {};

    state.comentarios = {
      positivos: [],
      mejoras: [],
      generales: []
    };

    state.modalidadCoordinadorPendiente =
      normalizarModalidadServicio(
        state.encuestaActual
          ?.modalidadCoordinadorPendiente ||
        "obligatoria"
      );

    state.asistenciaMedica = {
      modalidad:
        normalizarModalidadServicio(
          state.encuestaActual
            ?.asistenciaMedica
            ?.modalidad ||
          "obligatoria"
        )
    };

    await cargarReglas(
      getDestino(grupo)
    );

    const gruposEncuesta = [grupo, ...(state.encuestaActual?.grupoDocIds || (Array.isArray(grupo.grupoDocIds) ? grupo.grupoDocIds : []))
      .map(id => state.grupos.find(item => item.id === id)).filter(Boolean)]
      .filter((item, i, lista) => lista.findIndex(g => g.id === item.id) === i);
    const listasActividades = await Promise.all(gruposEncuesta.map(item =>
      cargarProveedoresActividades(item, extraerActividadesGrupo(item))));
    const actividades = [...new Map(listasActividades.flat().reverse()
      .map(item => [item.slug || slug(item.nombre), item])).values()].reverse();

    state.actividades =
      aplicarReglas(
        actividades,
        state.encuestaActual
      );

    const [
      hotelesDetectados,
      vuelos,
      coordinadoresDetectados
    ] = await Promise.all([
      Promise.all(gruposEncuesta.map(cargarHoteles)).then(listas => {
        const mapa = new Map();
        for (const item of listas.flat()) {
          const clave = getClaveServicio(item) || getClaveAlternativaServicio(item);
          if (!mapa.has(clave)) mapa.set(clave, item);
        }
        return [...mapa.values()];
      }),
      Promise.all(gruposEncuesta.map(cargarVuelosGrupo)).then(listas =>
        [...new Map(listas.flat().map(item => [item.id, item])).values()]),
      Promise.all(gruposEncuesta.map(item => cargarCoordinadores(item)))
        .then(listas => unificarCoordinadores(listas.flat()))
    ]);

    const transportesDetectados =
      construirTransportes(
        vuelos
      );

    state.hoteles =
      combinarServiciosDetectados(
        hotelesDetectados,
        state.encuestaActual
          ?.hoteles ||
        []
      );

    state.transportes =
      combinarServiciosDetectados(
        transportesDetectados,
        state.encuestaActual
          ?.transportes ||
        []
      );

    const tieneRespuestas =
      Number(
        state.encuestaActual
          ?.totalRespuestas ||
        0
      ) > 0;

    /*
      Mientras no haya respuestas usamos la asignación
      vigente. Cuando ya existen respuestas mantenemos
      la fotografía guardada para no mezclar resultados
      de coordinadores diferentes.
    */
    state.coordinadores =
      tieneRespuestas
        ? combinarServiciosDetectados(
            state.encuestaActual
              ?.coordinadores ||
            [],
            state.encuestaActual
              ?.coordinadores ||
            []
          )
        : unificarCoordinadores(
            combinarServiciosDetectados(
              coordinadoresDetectados,
              state.encuestaActual?.coordinadores || []
            )
          );

    /*
      Un coordinador nuevo usa la modalidad definida
      cuando aún no existía una asignación.
    */
    state.coordinadores =
      state.coordinadores.map(
        item =>
          prepararServicioEvaluable(
            item,
            state
              .modalidadCoordinadorPendiente
          )
      );

    configurarModalGrupo();

    modalEncuesta
      .classList.add(
        "open"
      );

    modalEncuesta
      .setAttribute(
        "aria-hidden",
        "false"
      );

    if (
      state.encuestaActual
    ) {
      await cargarGestionActual();
    }

    progressOk(
      "Encuesta preparada."
    );

  } catch (error) {
    console.error(
      error
    );

    progressError(
      error
    );

    mostrarMensaje(
      "error",
      error.message ||
      "No fue posible preparar la encuesta."
    );
  }
}

function configurarModalGrupo() {
  const grupo =
    state.grupoActual;

  const encuesta =
    state.encuestaActual;

  const estado =
    getEstadoEfectivo(encuesta);

  $("modalEncuestaTitulo").textContent =
    encuesta
      ? "Gestionar encuesta"
      : "Crear encuesta";

  $("modalEncuestaSubtitulo").textContent =
    getNombreGrupo(grupo);

  $("resumenGrupo").textContent =
    getNombreGrupo(grupo);

  const fichasCompartidas = (encuesta?.grupoDocIds || [])
    .map(id => state.grupos.find(item => item.id === id)).filter(Boolean);
  $("resumenNegocio").textContent = [...new Set([grupo, ...fichasCompartidas]
    .map(getNumeroNegocio).filter(Boolean))].join(" / ") || "—";

  $("resumenDestino").textContent =
    getDestino(grupo) ||
    "—";

  $("resumenInicio").textContent =
    formatDate(
      grupo.fechaInicio
    );

  $("resumenFin").textContent =
    formatDate(
      grupo.fechaFin
    );

  $("resumenEstado").innerHTML = `
    <span class="enc-badge ${escapeHtml(estado)}">
      ${escapeHtml(estadoLabel(estado))}
    </span>
  `;

  $("cantidadAleatorias").value =
    Number(
      encuesta
        ?.cantidadAleatoriasPorPersona ??
      3
    );

  const fechaInicio =
    toISO(
      grupo.fechaInicio
    );

  const fechaFin =
    toISO(
      grupo.fechaFin
    );

  /*
    Apertura automática sugerida:
    penúltimo día a las 08:00.
  */
  const aperturaSugerida =
    fechaFin
      ? `${sumarDiasISO(fechaFin, -1)}T08:00`
      : "";

  /*
    Cierre sugerido:
    dos días después del regreso, a las 23:59.
  */
  const cierreSugerido =
    fechaFin
      ? `${sumarDiasISO(fechaFin, 2)}T23:59`
      : "";

  $("disponibleDesde").value =
    fechaHoraLocalInput(
      encuesta?.disponibleDesde
    ) ||
    aperturaSugerida;

  $("disponibleHasta").value =
    fechaHoraLocalInput(
      encuesta?.disponibleHasta
    ) ||
    cierreSugerido;

  const enlace =
    encuesta?.tokenPublico
      ? construirEnlacePublico(
          encuesta.tokenPublico
        )
      : "";

  $("enlaceEncuesta").value =
    enlace;

  $("btnCopiarEnlace").disabled =
    !enlace;

  $("btnAbrirEnlace").disabled =
    !enlace;

  renderActividades();
  renderServicios();
  actualizarResumenPreguntas();
  actualizarBotonesEstado();
  activarPanel("configuracion");
}

function construirEnlacePublico(token) {
  const url =
    new URL(
      "./encuesta.html",
      window.location.href
    );

  url.searchParams.set(
    "token",
    token
  );

  return url.toString();
}

/* =========================================================
   ACTIVIDADES
========================================================= */

function renderActividades() {
  const tbody =
    $("tbodyActividades");

  if (
    !state.actividades.length
  ) {
    tbody.innerHTML = `
      <tr>
        <td
          colspan="6"
          class="enc-empty"
        >
          El grupo no tiene actividades registradas
          en el itinerario.
        </td>
      </tr>
    `;

    return;
  }

  tbody.innerHTML =
    state.actividades
      .map(
        (item, index) => {
          const omitida =
            item.modalidad ===
              "omitida_automatica" ||
            item.omitidaAutomaticamente;

          return `
            <tr
              data-index="${index}"
              class="${
                omitida
                  ? "enc-activity-omitted"
                  : ""
              }"
            >

              <td>
                ${formatDate(item.fecha)}
              </td>

              <td>
                <strong>
                  ${escapeHtml(
                    cleanText(
                      item.nombre
                    ).toUpperCase()
                  )}
                </strong>

                ${
                  omitida &&
                  item.motivoOmision
                    ? `
                      <div class="enc-origin">
                        ${escapeHtml(item.motivoOmision)}
                      </div>
                    `
                    : ""
                }
              </td>

              <td>
                ${escapeHtml(item.proveedor || "—")}
              </td>

              <td>
                ${
                  omitida
                    ? `
                      <span class="enc-auto-rule">
                        Omitida automáticamente
                      </span>
                    `
                    : `
                      <select class="actividadModalidad">

                        <option
                          value="sin_configurar"
                          ${
                            item.modalidad ===
                            "sin_configurar"
                              ? "selected"
                              : ""
                          }
                        >
                          Sin configurar
                        </option>

                        <option
                          value="obligatoria"
                          ${
                            item.modalidad ===
                            "obligatoria"
                              ? "selected"
                              : ""
                          }
                        >
                          Obligatoria
                        </option>

                        <option
                          value="aleatoria"
                          ${
                            item.modalidad ===
                            "aleatoria"
                              ? "selected"
                              : ""
                          }
                        >
                          Aleatoria
                        </option>

                        <option
                          value="excluida"
                          ${
                            item.modalidad ===
                            "excluida"
                              ? "selected"
                              : ""
                          }
                        >
                          Excluida
                        </option>

                      </select>
                    `
                }
              </td>

              <td>
                <span class="enc-origin">
                  ${
                    omitida
                      ? "Automática"
                      : escapeHtml(
                          item.origenRegla ||
                          "—"
                        )
                  }
                </span>
              </td>

              <td>
                ${
                  omitida
                    ? `
                      <span class="enc-origin">
                        No requiere configuración
                      </span>
                    `
                    : `
                      <select class="actividadGuardarEn">

                        <option
                          value="grupo"
                          ${
                            item.guardarEn ===
                            "grupo"
                              ? "selected"
                              : ""
                          }
                        >
                          Solo este grupo
                        </option>

                        <option
                          value="destino"
                          ${
                            item.guardarEn ===
                            "destino"
                              ? "selected"
                              : ""
                          }
                        >
                          ${
                            escapeHtml(
                              getDestino(
                                state.grupoActual
                              ) ||
                              "Destino"
                            )
                          }
                        </option>

                        <option
                          value="global"
                          ${
                            item.guardarEn ===
                            "global"
                              ? "selected"
                              : ""
                          }
                        >
                          Todos los destinos
                        </option>

                      </select>
                    `
                }
              </td>

            </tr>
          `;
        }
      )
      .join("");

  tbody
    .querySelectorAll(
      "tr[data-index]"
    )
    .forEach(
      tr => {
        const index =
          Number(
            tr.dataset.index
          );

        const item =
          state.actividades[index];

        if (
          !item ||
          item.omitidaAutomaticamente
        ) {
          return;
        }

        const modalidad =
          tr.querySelector(
            ".actividadModalidad"
          );

        const guardarEn =
          tr.querySelector(
            ".actividadGuardarEn"
          );

        modalidad?.addEventListener(
          "change",
          () => {
            item.modalidad =
              modalidad.value;

            /*
              Si el usuario cambia una regla heredada,
              inicialmente la consideramos excepción
              particular del grupo.
            */
            if (
              item.origenRegla !==
              "grupo"
            ) {
              guardarEn.value =
                "grupo";

              item.guardarEn =
                "grupo";
            }

            item.origenRegla =
              item.guardarEn;

            actualizarResumenPreguntas();
          }
        );

        guardarEn?.addEventListener(
          "change",
          () => {
            item.guardarEn =
              guardarEn.value;

            item.origenRegla =
              guardarEn.value;
          }
        );
      }
    );
}

function actualizarResumenPreguntas() {
  const obligatorias =
    state.actividades.filter(
      item =>
        item.modalidad ===
        "obligatoria"
    ).length;

  const aleatorias =
    state.actividades.filter(
      item =>
        item.modalidad ===
        "aleatoria"
    ).length;

  const excluidas =
    state.actividades.filter(
      item =>
        item.modalidad ===
        "excluida"
    ).length;

  const sinConfigurar =
    state.actividades.filter(
      item =>
        item.modalidad ===
        "sin_configurar"
    ).length;

  const omitidas =
    state.actividades.filter(
      item =>
        item.modalidad ===
          "omitida_automatica" ||
        item.omitidaAutomaticamente
    ).length;

  $("cantidadObligatorias").textContent =
    obligatorias;

  $("cantidadAleatoriasDetectadas").textContent =
    aleatorias;

  $("cantidadExcluidas").textContent =
    excluidas;

  $("cantidadSinConfigurar").textContent =
    sinConfigurar;

  if ($("cantidadOmitidas")) {
    $("cantidadOmitidas").textContent =
      omitidas;
  }

  const cantidadPorPersona =
    Math.max(
      0,
      Number(
        $("cantidadAleatorias")
          ?.value ||
        0
      )
    );

  const aleatoriasReales =
    Math.min(
      cantidadPorPersona,
      aleatorias
    );

  const hotelesIncluidos =
    contarServiciosPorModalidad(
      state.hoteles,
      "obligatoria"
    );

  const transportesIncluidos =
    contarServiciosPorModalidad(
      state.transportes,
      "obligatoria"
    );

  const coordinadoresIncluidos =
    contarServiciosPorModalidad(
      state.coordinadores,
      "obligatoria"
    );

  const asistenciaIncluida =
    state.asistenciaMedica
      ?.modalidad ===
      "obligatoria";

  const evaluacionGeneral = 1;

  const preguntasAsistencia =
    asistenciaIncluida
      ? 1
      : 0;

  const total =
    evaluacionGeneral +
    obligatorias +
    aleatoriasReales +
    hotelesIncluidos +
    transportesIncluidos +
    coordinadoresIncluidos +
    preguntasAsistencia;

  if (sinConfigurar) {
    $("resumenCargaPasajero").textContent =
      (
        `Quedan ${sinConfigurar} actividades sin configurar. ` +
        `Se omitieron automáticamente ${omitidas}. ` +
        "No se puede publicar todavía."
      );

    return;
  }

  const desglose = [
    `${evaluacionGeneral} evaluación general`,

    `${obligatorias} ${
      obligatorias === 1
        ? "actividad obligatoria"
        : "actividades obligatorias"
    }`,

    `${aleatoriasReales} ${
      aleatoriasReales === 1
        ? "actividad aleatoria"
        : "actividades aleatorias"
    }`,

    `${hotelesIncluidos} ${
      hotelesIncluidos === 1
        ? "evaluación de hotel o alimentación"
        : "evaluaciones de hotel o alimentación"
    }`,

    `${transportesIncluidos} ${
      transportesIncluidos === 1
        ? "evaluación de transporte"
        : "evaluaciones de transporte"
    }`,

    `${coordinadoresIncluidos} ${
      coordinadoresIncluidos === 1
        ? "evaluación de coordinación"
        : "evaluaciones de coordinación"
    }`,

    `${preguntasAsistencia} ${
      preguntasAsistencia === 1
        ? "pregunta de asistencia médica"
        : "preguntas de asistencia médica"
    }`
  ];

  $("resumenCargaPasajero").textContent =
    (
      `Cada pasajero responderá aproximadamente ${total} preguntas: ` +
      `${desglose.join(", ")}.`
    );
}

/* =========================================================
   SERVICIOS
========================================================= */

function renderListaServicio(
  containerId,
  lista,
  categoria = ""
) {
  const container =
    $(containerId);

  const elementos =
    Array.isArray(lista)
      ? lista
      : [];

  if (!elementos.length) {
    container.innerHTML = `
      <div class="enc-empty">
        Sin información registrada.
      </div>
    `;

    return;
  }

  container.innerHTML =
    elementos
      .map(
        (item, index) => {
          const nombreBase =
            cleanText(
              item.nombre ||
              "—"
            );

          const subtipo =
            normalizarTexto(
              item.subtipo ||
              ""
            );

          let nombreMostrar =
            nombreBase;

          if (
            categoria ===
            "hotel"
          ) {
            nombreMostrar =
              (
                subtipo.includes(
                  "aliment"
                ) ||
                subtipo.includes(
                  "comida"
                )
              )
                ? `COMIDAS EN ${nombreBase}`
                : `EXPERIENCIA GENERAL EN ${nombreBase}`;
          }

          if (
            categoria ===
            "coordinador"
          ) {
            nombreMostrar =
              `COORDINACIÓN DE ${nombreBase}`;
          }

          return `
            <div
              class="enc-result-card enc-service-config"
              data-service-index="${index}"
            >

              <div>
                <strong class="enc-service-name">
                  ${escapeHtml(
                    nombreMostrar
                      .toUpperCase()
                  )}
                </strong>

                ${
                  item.recordatorio
                    ? `
                      <div class="enc-muted">
                        ${escapeHtml(
                          item.recordatorio
                        )}
                      </div>
                    `
                    : ""
                }

                ${
                  item.fechaInicio ||
                  item.checkIn
                    ? `
                      <div class="enc-muted">
                        ${
                          formatDate(
                            item.fechaInicio ||
                            item.checkIn
                          )
                        }
                        ${
                          item.fechaFin ||
                          item.checkOut
                            ? ` al ${
                                formatDate(
                                  item.fechaFin ||
                                  item.checkOut
                                )
                              }`
                            : ""
                        }
                      </div>
                    `
                    : ""
                }
              </div>

              <select
                class="servicioModalidad"
                aria-label="Modalidad de ${escapeHtml(nombreMostrar)}"
              >
                <option
                  value="obligatoria"
                  ${
                    normalizarModalidadServicio(
                      item.modalidad
                    ) ===
                    "obligatoria"
                      ? "selected"
                      : ""
                  }
                >
                  Obligatoria
                </option>

                <option
                  value="excluida"
                  ${
                    normalizarModalidadServicio(
                      item.modalidad
                    ) ===
                    "excluida"
                      ? "selected"
                      : ""
                  }
                >
                  Excluida
                </option>
              </select>

            </div>
          `;
        }
      )
      .join("");

  container
    .querySelectorAll(
      "[data-service-index]"
    )
    .forEach(
      card => {
        const index =
          Number(
            card.dataset
              .serviceIndex
          );

        const select =
          card.querySelector(
            ".servicioModalidad"
          );

        select?.addEventListener(
          "change",
          () => {
            const item =
              elementos[index];

            if (!item) {
              return;
            }

            item.modalidad =
              normalizarModalidadServicio(
                select.value
              );

            item.obligatorio =
              item.modalidad ===
              "obligatoria";

            actualizarResumenPreguntas();
          }
        );
      }
    );
}

function renderServicios() {
  const sinCoordinadores =
    !state.coordinadores.length;

  $("avisoCoordinadorPendiente")
    ?.classList.toggle(
      "open",
      sinCoordinadores
    );

  $("configCoordinadorPendiente")
    ?.classList.toggle(
      "hidden",
      !sinCoordinadores
    );

  if (
    $("modalidadCoordinadorPendiente")
  ) {
    $("modalidadCoordinadorPendiente")
      .value =
      state
        .modalidadCoordinadorPendiente;
  }

  if (
    $("modalidadAsistenciaMedica")
  ) {
    $("modalidadAsistenciaMedica")
      .value =
      state.asistenciaMedica
        .modalidad;
  }

  renderListaServicio(
    "listaHoteles",
    state.hoteles,
    "hotel"
  );

  renderListaServicio(
    "listaTransportes",
    state.transportes,
    "transporte"
  );

  renderListaServicio(
    "listaCoordinadores",
    state.coordinadores,
    "coordinador"
  );
}

/* =========================================================
   GUARDAR REGLAS
========================================================= */

async function guardarReglasSeleccionadas() {
  const batch =
    writeBatch(db);

  let operaciones = 0;

  for (
    const actividad of
    state.actividades
  ) {
    const modalidad =
      actividad.modalidad;

    if (
      actividad.omitidaAutomaticamente ||
      modalidad ===
        "omitida_automatica" ||
      modalidad ===
        "sin_configurar"
    ) {
      continue;
    }

    const key =
      actividad.slug ||
      slug(
        actividad.nombre
      );

    const data = {
      nombre:
        actividad.nombre,

      slug:
        key,

      modalidad,

      actualizadoEn:
        new Date().toISOString(),

      destino:
        getDestino(
          state.grupoActual
        )
    };

    if (
      actividad.guardarEn ===
      "global"
    ) {
      batch.set(
        doc(
          db,
          "encuestas_config",
          "global",
          "actividades",
          key
        ),
        data,
        {
          merge: true
        }
      );

      operaciones += 1;
    }

    if (
      actividad.guardarEn ===
      "destino"
    ) {
      batch.set(
        doc(
          db,
          "encuestas_config_destinos",
          slug(
            getDestino(
              state.grupoActual
            )
          ),
          "actividades",
          key
        ),
        data,
        {
          merge: true
        }
      );

      operaciones += 1;
    }
  }

  if (operaciones > 0) {
    await batch.commit();
  }
}

/* =========================================================
   GUARDAR BORRADOR
========================================================= */

function construirPayloadEncuesta() {
  const grupo =
    state.grupoActual;

  const actividadesEvaluables =
    state.actividades.map(
      item => ({
        id:
          item.id,

        slug:
          item.slug,

        nombre:
          item.nombre,

        fecha:
          item.fecha,

        horaInicio:
          item.horaInicio,

        proveedor:
          item.proveedor,

        modalidad:
          item.modalidad,

        origenRegla:
          item.guardarEn ||
          item.origenRegla ||
          "grupo",

        guardarEn:
          item.guardarEn ||
          "grupo",

        omitidaAutomaticamente:
          !!item
            .omitidaAutomaticamente,

        motivoOmision:
          item.motivoOmision ||
          ""
      })
    );

  const excepcionesGrupo =
    actividadesEvaluables.filter(
      item =>
        item.guardarEn ===
          "grupo" &&
        !item
          .omitidaAutomaticamente &&
        item.modalidad !==
          "sin_configurar"
    );

  const prepararLista =
    lista =>
      (
        Array.isArray(lista)
          ? lista
          : []
      ).map(
        item =>
          prepararServicioEvaluable(
            item
          )
      );

  return {
    encuestaId:
      state.encuestaActual?.id ||
      "",

    grupoDocId:
      grupo.id,

    idGrupoVentas:
      cleanText(
        state.encuestaActual
          ?.idGrupoVentas ||
        grupo.idGrupoVentas ||
        grupo.idGrupo ||
        ""
      ),

    numeroNegocio:
      getNumeroNegocio(
        grupo
      ),

    colegio:
      cleanText(
        grupo.colegio ||
        grupo.cliente
      ),

    curso:
      cleanText(
        grupo.curso ||
        grupo.subgrupo
      ),

    destino:
      getDestino(
        grupo
      ),

    programa:
      cleanText(
        grupo.programa
      ),

    anoViaje:
      grupo.anoViaje ||
      "",

    fechaInicio:
      toISO(
        grupo.fechaInicio
      ),

    fechaFin:
      toISO(
        grupo.fechaFin
      ),

    cantidadAleatoriasPorPersona:
      Math.max(
        0,
        Number(
          $("cantidadAleatorias")
            ?.value ||
          0
        )
      ),

    actividades:
      actividadesEvaluables,

    excepcionesActividades:
      excepcionesGrupo,

    hoteles:
      prepararLista(
        state.hoteles
      ),

    transportes:
      prepararLista(
        state.transportes
      ),

    coordinadores:
      prepararLista(
        state.coordinadores
      ),

    modalidadCoordinadorPendiente:
      state
        .modalidadCoordinadorPendiente,

    asistenciaMedica: {
      modalidad:
        state.asistenciaMedica
          .modalidad
    },

    escalaEvaluacion: {
      minimo: 1,
      maximo: 5,

      etiquetas: {
        1: "Muy malo",
        2: "Malo",
        3: "Regular",
        4: "Bueno",
        5: "Excelente"
      }
    }
  };
}

async function guardarBorrador() {
  try {
    ocultarModalMensaje();

    progressSet(
      20,
      "Guardando encuesta...",
      "Guardando configuración"
    );

    const payload =
      construirPayloadEncuesta();

    await guardarReglasSeleccionadas();

    const respuesta =
      await postInterno(
        FUNCTION_URLS.guardar,
        payload
      );

    const encuestaSnap =
      await getDoc(
        doc(
          db,
          "encuestas_viaje",
          respuesta.encuestaId
        )
      );

    state.encuestaActual =
      encuestaSnap.exists()
        ? {
            id:
              encuestaSnap.id,
            ...encuestaSnap.data()
          }
        : {
            id:
              respuesta.encuestaId,
            ...payload,
            estado:
              "borrador"
          };

    reemplazarEncuestaState(
      state.encuestaActual
    );

    configurarModalGrupo();

    mostrarModalMensaje(
      "ok",
      "El borrador fue guardado correctamente."
    );

    progressOk(
      "Borrador guardado."
    );

    buscar();

    return state.encuestaActual;

  } catch (error) {
    console.error(error);

    progressError(error);

    mostrarModalMensaje(
      "error",
      error.message
    );

    throw error;
  }
}

function reemplazarEncuestaState(encuesta) {
  state.encuestas =
    state.encuestas.filter(
      item =>
        item.id !== encuesta.id
    );

  state.encuestas.push(
    encuesta
  );
}

async function refrescarEncuestaActual() {
  if (
    !state.encuestaActual?.id
  ) {
    return null;
  }

  const snap =
    await getDoc(
      doc(
        db,
        "encuestas_viaje",
        state.encuestaActual.id
      )
    );

  if (!snap.exists()) {
    return null;
  }

  state.encuestaActual = {
    id: snap.id,
    ...snap.data()
  };

  reemplazarEncuestaState(
    state.encuestaActual
  );

  return state.encuestaActual;
}

/* =========================================================
   PUBLICAR
========================================================= */

async function publicarEncuesta() {
  try {
    const sinConfigurar =
      state.actividades.filter(
        item =>
          item.modalidad ===
          "sin_configurar"
      );

    if (sinConfigurar.length) {
      mostrarModalMensaje(
        "error",
        `Debes configurar las ${sinConfigurar.length} actividades pendientes antes de publicar.`
      );

      activarPanel(
        "actividades"
      );

      return;
    }

    const aleatorias =
      state.actividades.filter(
        item =>
          item.modalidad ===
          "aleatoria"
      ).length;

    const cantidad =
      Number(
        document
          .querySelector(
            "#panel-configuracion input#cantidadAleatorias"
          )
          ?.value ||
        0
      );

    if (cantidad > aleatorias) {
      mostrarModalMensaje(
        "error",
        `Solicitaste ${cantidad} actividades aleatorias por persona, pero solamente hay ${aleatorias} disponibles.`
      );

      return;
    }

    if (
      !confirm(
        "¿Publicar esta encuesta y preparar toda la nómina del grupo?"
      )
    ) {
      return;
    }

    let encuesta =
      state.encuestaActual;

    if (!encuesta) {
      encuesta =
        await guardarBorrador();
    }

    progressSet(
      55,
      "Publicando encuesta...",
      "Preparando participantes de la nómina"
    );

    const respuesta =
      await postInterno(
        FUNCTION_URLS.publicar,
        {
          encuestaId:
            encuesta.id,

          disponibleDesde:
            $("disponibleDesde")
              .value
              ? new Date(
                  $("disponibleDesde").value
                ).toISOString()
              : "",

          disponibleHasta:
            $("disponibleHasta")
              .value
              ? new Date(
                  $("disponibleHasta").value
                ).toISOString()
              : ""
        }
      );

    const snap =
      await getDoc(
        doc(
          db,
          "encuestas_viaje",
          encuesta.id
        )
      );

    state.encuestaActual = {
      id: snap.id,
      ...snap.data()
    };

    reemplazarEncuestaState(
      state.encuestaActual
    );

    configurarModalGrupo();
    await cargarGestionActual();

    mostrarModalMensaje(
      "ok",
      `Encuesta ${estadoLabel(respuesta.estado).toLowerCase()}. Nómina habilitada: ${respuesta.resumenNomina.totalHabilitados}.`
    );

    progressOk(
      "Encuesta publicada."
    );

    buscar();

  } catch (error) {
    console.error(error);

    progressError(error);

    mostrarModalMensaje(
      "error",
      error.message
    );
  }
}

async function guardarCambiosEncuesta() {
  if (
    !state.encuestaActual?.id
  ) {
    return;
  }

  try {
    ocultarModalMensaje();

    const disponibleDesdeRaw =
      $("disponibleDesde")?.value ||
      "";

    const disponibleHastaRaw =
      $("disponibleHasta")?.value ||
      "";

    if (
      !disponibleDesdeRaw
    ) {
      mostrarModalMensaje(
        "error",
        "Debes indicar la fecha y hora de apertura."
      );

      return;
    }

    if (
      disponibleHastaRaw &&
      new Date(disponibleHastaRaw).getTime() <=
      new Date(disponibleDesdeRaw).getTime()
    ) {
      mostrarModalMensaje(
        "error",
        "La fecha de cierre debe ser posterior a la fecha de apertura."
      );

      return;
    }

    const sinConfigurar =
      state.actividades.filter(
        item =>
          item.modalidad ===
          "sin_configurar"
      );

    if (sinConfigurar.length) {
      mostrarModalMensaje(
        "error",
        `Existen ${sinConfigurar.length} actividades sin configurar.`
      );

      activarPanel(
        "actividades"
      );

      return;
    }

    const aleatoriasDisponibles =
      state.actividades.filter(
        item =>
          item.modalidad ===
          "aleatoria"
      ).length;

    const cantidadAleatorias =
      Math.max(
        0,
        Number(
          $("cantidadAleatorias")?.value ||
          0
        )
      );

    if (
      cantidadAleatorias >
      aleatoriasDisponibles
    ) {
      mostrarModalMensaje(
        "error",
        `Solicitaste ${cantidadAleatorias} actividades aleatorias, pero solamente existen ${aleatoriasDisponibles}.`
      );

      return;
    }

    progressSet(
      35,
      "Guardando cambios...",
      "Actualizando configuración de la encuesta"
    );

    await guardarReglasSeleccionadas();

    const payload =
      construirPayloadEncuesta();

    const respuesta =
      await postInterno(
        FUNCTION_URLS.actualizar,
        {
          ...payload,

          encuestaId:
            state.encuestaActual.id,

          disponibleDesde:
            new Date(
              disponibleDesdeRaw
            ).toISOString(),

          disponibleHasta:
            disponibleHastaRaw
              ? new Date(
                  disponibleHastaRaw
                ).toISOString()
              : ""
        }
      );

    await refrescarEncuestaActual();

    configurarModalGrupo();

    if (
      respuesta.configuracionBloqueada ===
      true
    ) {
      mostrarModalMensaje(
        "ok",
        "Las fechas fueron actualizadas. Las preguntas no se modificaron porque la encuesta ya tiene respuestas."
      );
    } else {
      mostrarModalMensaje(
        "ok",
        respuesta.estado === "activa"
          ? "Cambios guardados. La encuesta está activa."
          : "Los cambios fueron guardados correctamente."
      );
    }

    await cargarGestionActual();

    progressOk(
      "Cambios guardados."
    );

    buscar();

  } catch (error) {
    console.error(error);

    progressError(error);

    mostrarModalMensaje(
      "error",
      error.message ||
      "No fue posible guardar los cambios."
    );
  }
}

async function sincronizarNominaEncuesta() {
  if (!state.encuestaActual?.id) return;
  if (!confirm("¿Actualizar la nómina de esta encuesta? Se conservarán las respuestas y el enlace.")) return;
  const boton = $("btnSincronizarNomina");
  if (boton) boton.disabled = true;
  try {
    const respuesta = await postInterno(FUNCTION_URLS.actualizar, {
      encuestaId: state.encuestaActual.id, modo: "sincronizar_nomina"
    });
    await refrescarEncuestaActual();
    await cargarGestionActual();
    configurarModalGrupo();
    buscar();
    const r = respuesta.resumenNomina;
    mostrarModalMensaje("ok", `Nómina sincronizada: ${r.totalHabilitados} habilitados, ${r.altas} altas y ${r.bajas} bajas. Respuestas conservadas.${r.discrepanciasResumen?.length ? " Atención: el resumen de nómina no coincide con las inscripciones originales." : ""}`);
  } catch (error) {
    mostrarModalMensaje("error", error.message || "No se pudo sincronizar la nómina.");
  } finally {
    if (boton) boton.disabled = false;
  }
}

async function reiniciarEncuesta() {
  if (
    !state.encuestaActual?.id
  ) {
    return;
  }

  const clave =
    prompt(
      "Esta acción eliminará todas las respuestas y dejará nuevamente a toda la nómina como pendiente.\n\nIngresa la clave para continuar:"
    );

  if (clave === null) {
    return;
  }

  const confirmacion =
    prompt(
      "Para confirmar definitivamente, escribe REINICIAR:"
    );

  if (
    cleanText(confirmacion)
      .toUpperCase() !==
    "REINICIAR"
  ) {
    mostrarModalMensaje(
      "error",
      "El reinicio fue cancelado porque la confirmación no coincide."
    );

    return;
  }

  try {
    progressSet(
      30,
      "Reiniciando encuesta...",
      "Eliminando respuestas y restaurando participantes"
    );

    const respuesta =
      await postInterno(
        FUNCTION_URLS.reiniciar,
        {
          encuestaId:
            state.encuestaActual.id,

          clave,

          confirmacion:
            "REINICIAR"
        }
      );

    await refrescarEncuestaActual();
    await cargarGestionActual();

    configurarModalGrupo();

    mostrarModalMensaje(
      "ok",
      `Encuesta reiniciada. Se eliminaron ${respuesta.respuestasEliminadas} respuestas y ${respuesta.participantesRestaurados} integrantes quedaron pendientes.`
    );

    progressOk(
      "Encuesta reiniciada."
    );

    buscar();

  } catch (error) {
    console.error(error);

    progressError(error);

    mostrarModalMensaje(
      "error",
      error.message ||
      "No fue posible reiniciar la encuesta."
    );
  }
}

/* =========================================================
   CERRAR / REABRIR
========================================================= */

async function cambiarEstado(estado) {
  if (
    !state.encuestaActual
  ) {
    return;
  }

  const mensaje =
    estado === "cerrada"
      ? "¿Cerrar la encuesta? El enlace dejará de aceptar respuestas."
      : "¿Reabrir la encuesta para quienes todavía están pendientes?";

  if (!confirm(mensaje)) {
    return;
  }

  try {
    progressSet(
      40,
      "Actualizando encuesta...",
      "Cambiando estado"
    );

    await postInterno(
      FUNCTION_URLS.cambiarEstado,
      {
        encuestaId:
          state.encuestaActual.id,

        estado
      }
    );

    state.encuestaActual = {
      ...state.encuestaActual,
      estado
    };

    reemplazarEncuestaState(
      state.encuestaActual
    );

    configurarModalGrupo();

    mostrarModalMensaje(
      "ok",
      estado === "cerrada"
        ? "La encuesta fue cerrada."
        : "La encuesta fue reabierta."
    );

    progressOk(
      "Estado actualizado."
    );

    buscar();

  } catch (error) {
    console.error(error);

    progressError(error);

    mostrarModalMensaje(
      "error",
      error.message
    );
  }
}

function actualizarBotonesEstado() {
  const estado =
    getEstadoEfectivo(
      state.encuestaActual
    );

  const existeEncuesta =
    !!state.encuestaActual?.id;

  const esBorrador =
    estado === "borrador" ||
    estado === "sin_crear";

  const estaPublicada =
    estado === "activa" ||
    estado === "programada";

  const estaCerrada =
    estado === "cerrada";

  const estaAnulada =
    estado === "anulada";

  const guardar = $("btnGuardarCambios");
  if (guardar) {
    let sincronizar = $("btnSincronizarNomina");
    if (!sincronizar) {
      sincronizar = document.createElement("button");
      sincronizar.id = "btnSincronizarNomina";
      sincronizar.type = "button";
      sincronizar.className = guardar.className;
      sincronizar.classList.remove("hidden");
      sincronizar.textContent = "Actualizar nómina";
      sincronizar.addEventListener("click", sincronizarNominaEncuesta);
      guardar.insertAdjacentElement("afterend", sincronizar);
    }
    sincronizar.hidden = !existeEncuesta || !["programada", "activa", "cerrada"].includes(estado);
    sincronizar.style.display = sincronizar.hidden ? "none" : "";
  }

  $("btnGuardarBorrador")
    ?.classList.toggle(
      "hidden",
      !esBorrador
    );

  $("btnPublicarEncuesta")
    ?.classList.toggle(
      "hidden",
      !esBorrador
    );

  $("btnGuardarCambios")
    ?.classList.toggle(
      "hidden",
      !existeEncuesta ||
      esBorrador ||
      estaAnulada
    );

  $("btnCerrarEncuesta")
    ?.classList.toggle(
      "hidden",
      !estaPublicada
    );

  $("btnReabrirEncuesta")
    ?.classList.toggle(
      "hidden",
      !estaCerrada
    );

  $("btnReiniciarEncuesta")
    ?.classList.toggle(
      "hidden",
      !existeEncuesta ||
      esBorrador ||
      estaAnulada
    );

  /*
    Si ya existen respuestas, las fechas continúan
    editables, pero el backend protegerá las preguntas.
  */
  const tieneRespuestas =
    Number(
      state.encuestaActual
        ?.totalRespuestas ||
      0
    ) > 0;

  $("cantidadAleatorias").disabled =
    tieneRespuestas;

  document
    .querySelectorAll(
      ".actividadModalidad, .actividadGuardarEn"
    )
    .forEach(element => {
      element.disabled =
        tieneRespuestas;
    });

  document
    .querySelectorAll(
      ".servicioModalidad"
    )
    .forEach(
      element => {
        element.disabled =
          tieneRespuestas;
      }
    );

  if (
    $("modalidadCoordinadorPendiente")
  ) {
    $("modalidadCoordinadorPendiente")
      .disabled =
      tieneRespuestas;
  }

  if (
    $("modalidadAsistenciaMedica")
  ) {
    $("modalidadAsistenciaMedica")
      .disabled =
      tieneRespuestas;
  }
}

/* =========================================================
   SEGUIMIENTO Y RESULTADOS
========================================================= */

async function cargarGestionActual() {
  if (
    !state.encuestaActual?.id
  ) {
    return;
  }

  try {
    const respuesta =
      await postInterno(
        FUNCTION_URLS.gestion,
        {
          encuestaId:
            state.encuestaActual.id
        }
      );

    state.seguimiento =
      respuesta.seguimiento;

    state.resultados =
      respuesta.resultados || {};

    state.resultadosAsistenciaMedica =
      respuesta.asistenciaMedica || {
        utilizaron: 0,
        evaluaron: 0,
        puntuaciones: {
          1: 0,
          2: 0,
          3: 0,
          4: 0,
          5: 0
        },
        total: 0,
        suma: 0,
        promedio: 0,
        comentarios: []
      };

    state.comentarios =
      respuesta.comentarios || {
        positivos: [],
        mejoras: [],
        generales: []
      };

    state.comentariosPorSegmento =
      respuesta
        .comentariosPorSegmento || {
        estudiantes: {
          positivos: [],
          mejoras: [],
          generales: []
        },

        noEstudiantes: {
          positivos: [],
          mejoras: [],
          generales: []
        }
      };

    state.encuestaActual = {
      ...state.encuestaActual,
      ...respuesta.encuesta
    };

    reemplazarEncuestaState(
      state.encuestaActual
    );

    renderSeguimiento();
    renderResultados();

  } catch (error) {
    console.error(
      "No se pudo cargar seguimiento",
      error
    );

    mostrarModalMensaje(
      "error",
      error.message
    );
  }
}

function renderSeguimiento() {
  const seguimiento =
    state.seguimiento || {
      total: 0,
      respondieron: 0,
      pendientes: 0,
      porcentaje: 0,
      participantes: []
    };

  $("seguimientoTotal").textContent =
    seguimiento.total || 0;

  $("seguimientoRespondieron").textContent =
    seguimiento.respondieron || 0;

  $("seguimientoPendientes").textContent =
    seguimiento.pendientes || 0;

  $("seguimientoPorcentaje").textContent =
    `${seguimiento.porcentaje || 0}%`;
  const total = $("seguimientoTotal");
  if (total) {
    const historicas = Number(seguimiento.respuestasHistoricas || 0);
    total.title = historicas ? `${historicas} respuestas históricas de pasajeros ya no habilitados se conservan en Resultados.` : "";
  }


  const filtro =
    $("filtroSeguimiento")?.value ||
    "";

  let participantes =
    seguimiento.participantes ||
    [];

  if (filtro === "respondida") {
    participantes =
      participantes.filter(
        x => x.respondio
      );
  }

  if (filtro === "pendiente") {
    participantes =
      participantes.filter(
        x => !x.respondio
      );
  }

  if (
    [
      "estudiante",
      "adulto",
      "profesor"
    ].includes(
      filtro
    )
  ) {
    participantes =
      participantes.filter(
        participante =>
          normalizarTexto(
            participante.tipoPasajero
          ) === filtro
      );
  }

  const tbody =
    $("tbodySeguimiento");

  if (!participantes.length) {
    tbody.innerHTML = `
      <tr>
        <td
          colspan="4"
          class="enc-empty"
        >
          No hay pasajeros para el filtro seleccionado.
        </td>
      </tr>
    `;

    return;
  }

  tbody.innerHTML =
    participantes.map(item => `
      <tr>

        <td>
          <strong>
            ${escapeHtml(item.nombre || "—")}
          </strong>
        </td>

        <td>
          ${escapeHtml(
            String(
              item.documentoNormalizado ||
              ""
            )
              .replace(/^RUT_/, "")
          )}
        </td>

        <td>
          ${escapeHtml(
            item.tipoPasajero ||
            "—"
          )}
        </td>

        <td>
          ${
            item.respondio
              ? `
                <span class="enc-badge activa">
                  Respondida
                </span>
              `
              : `
                <span class="enc-badge programada">
                  Pendiente
                </span>
              `
          }
        </td>

      </tr>
    `).join("");
}

function getPreguntaNombre(
  preguntaId
) {
  if (
    preguntaId ===
    "general:viaje"
  ) {
    return (
      "EVALUACIÓN GENERAL DEL VIAJE"
    );
  }

  const separador =
    preguntaId.indexOf(":");

  const tipo =
    separador >= 0
      ? preguntaId.slice(
          0,
          separador
        )
      : "";

  const id =
    separador >= 0
      ? preguntaId.slice(
          separador + 1
        )
      : preguntaId;

  const listas = {
    actividad:
      state.actividades,

    hotel:
      state.hoteles,

    transporte:
      state.transportes,

    coordinador:
      state.coordinadores
  };

  const item =
    listas[tipo]
      ?.find(
        registro =>
          registro.id === id ||
          registro.preguntaId ===
            preguntaId
      );

  if (!item) {
    return cleanText(
      preguntaId
    ).toUpperCase();
  }

  const nombre =
    cleanText(
      item.nombre
    );

  const subtipo =
    normalizarTexto(
      item.subtipo
    );

  if (
    tipo === "hotel" &&
    (
      subtipo.includes(
        "aliment"
      ) ||
      subtipo.includes(
        "comida"
      )
    )
  ) {
    return (
      `COMIDAS EN ${nombre}`
    ).toUpperCase();
  }

  if (
    tipo === "hotel"
  ) {
    return (
      `EXPERIENCIA GENERAL EN ${nombre}`
    ).toUpperCase();
  }

  if (
    tipo === "coordinador"
  ) {
    return (
      `COORDINACIÓN DE ${nombre}`
    ).toUpperCase();
  }

  return (
    nombre ||
    preguntaId
  ).toUpperCase();
}

function crearResultadoVacioSegmento() {
  return {
    puntuaciones: {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0
    },

    total: 0,
    suma: 0,
    promedio: 0
  };
}

function getResultadoPorSegmento(
  data = {},
  segmento =
    state.segmentoResultados
) {
  if (
    segmento ===
    "general"
  ) {
    return data ||
      crearResultadoVacioSegmento();
  }

  return (
    data?.segmentos
      ?.[segmento] ||
    crearResultadoVacioSegmento()
  );
}

function getAsistenciaPorSegmento(
  data = {},
  segmento =
    state.segmentoResultados
) {
  if (
    segmento ===
    "general"
  ) {
    return data || {};
  }

  return (
    data?.segmentos
      ?.[segmento] ||
    {}
  );
}

function getComentariosPorSegmento() {
  if (
    state.segmentoResultados ===
    "general"
  ) {
    return state.comentarios || {
      positivos: [],
      mejoras: [],
      generales: []
    };
  }

  return (
    state.comentariosPorSegmento
      ?.[state.segmentoResultados] ||
    {
      positivos: [],
      mejoras: [],
      generales: []
    }
  );
}

function getEtiquetaSegmentoResultados(
  segmento =
    state.segmentoResultados
) {
  const etiquetas = {
    general:
      "Resultado general",

    estudiantes:
      "Estudiantes",

    noEstudiantes:
      "Adultos y profesores"
  };

  return (
    etiquetas[segmento] ||
    etiquetas.general
  );
}

function normalizarDatosResultado(
  data = {}
) {
  const puntuaciones =
    data.puntuaciones ||
    {};

  const valor1 =
    Number(
      puntuaciones["1"] ??
      data["1"] ??
      data.uno ??
      data.muy_malo ??
      0
    );

  const valor2 =
    Number(
      puntuaciones["2"] ??
      data["2"] ??
      data.dos ??
      data.malo ??
      0
    );

  const valor3 =
    Number(
      puntuaciones["3"] ??
      data["3"] ??
      data.tres ??
      data.regular ??
      0
    );

  const valor4 =
    Number(
      puntuaciones["4"] ??
      data["4"] ??
      data.cuatro ??
      data.bueno ??
      0
    );

  const valor5 =
    Number(
      puntuaciones["5"] ??
      data["5"] ??
      data.cinco ??
      data.excelente ??
      data.muy_bueno ??
      0
    );

  const total =
    Number(
      data.total
    ) ||
    (
      valor1 +
      valor2 +
      valor3 +
      valor4 +
      valor5
    );

  const promedioCalculado =
    total
      ? (
          (
            valor1 * 1 +
            valor2 * 2 +
            valor3 * 3 +
            valor4 * 4 +
            valor5 * 5
          ) /
          total
        )
      : 0;

  return {
    valor1,
    valor2,
    valor3,
    valor4,
    valor5,
    total,

    promedio:
      Number(
        data.promedio ??
        promedioCalculado
      )
  };
}

function renderResumenSegmentoResultado(
  etiqueta,
  data,
  segmento
) {
  const normalizado =
    normalizarDatosResultado(
      data
    );

  const activo =
    state.segmentoResultados ===
    segmento;

  return `
    <div
      class="enc-result-segment ${
        activo
          ? "active"
          : ""
      }"
    >
      <div class="segment-label">
        ${escapeHtml(etiqueta)}
      </div>

      <div class="segment-average">
        ${
          normalizado.total
            ? `${normalizado.promedio.toFixed(1)} ★`
            : "—"
        }
      </div>

      <div class="segment-total">
        ${normalizado.total} respuestas
      </div>
    </div>
  `;
}

function actualizarBotonesSegmentoResultados() {
  document
    .querySelectorAll(
      "[data-segmento-resultados]"
    )
    .forEach(
      button => {
        button.classList.toggle(
          "active",
          button.dataset
            .segmentoResultados ===
          state.segmentoResultados
        );
      }
    );
}

function renderResultadosAsistenciaMedica() {
  const section =
    $("resultadosAsistenciaMedica");

  if (!section) {
    return;
  }

  const configuracionIncluida =
    state.asistenciaMedica
      ?.modalidad ===
    "obligatoria";

  const dataGeneral =
    state
      .resultadosAsistenciaMedica ||
    {};

  const data =
    getAsistenciaPorSegmento(
      dataGeneral
    );

  const tieneDatos =
    Number(
      dataGeneral.utilizaron ||
      0
    ) > 0 ||
    Number(
      dataGeneral.evaluaron ||
      0
    ) > 0 ||
    (
      Array.isArray(
        dataGeneral.comentarios
      ) &&
      dataGeneral
        .comentarios
        .length > 0
    );

  section.classList.toggle(
    "hidden",
    !configuracionIncluida &&
    !tieneDatos
  );

  if (
    $("asistenciaUtilizaron")
  ) {
    $("asistenciaUtilizaron")
      .textContent =
      Number(
        data.utilizaron ||
        0
      );
  }

  if (
    $("asistenciaEvaluaron")
  ) {
    $("asistenciaEvaluaron")
      .textContent =
      Number(
        data.evaluaron ||
        0
      );
  }

  if (
    $("asistenciaPromedio")
  ) {
    $("asistenciaPromedio")
      .textContent =
      Number(
        data.evaluaron ||
        0
      )
        ? `${
            Number(
              data.promedio ||
              0
            ).toFixed(2)
          } ★`
        : "—";
  }

  const distribucion =
    $("distribucionAsistencia");

  if (distribucion) {
    distribucion.innerHTML =
      [1, 2, 3, 4, 5]
        .map(
          valor => `
            <div class="enc-result-value">
              <strong>
                ${
                  Number(
                    data
                      .puntuaciones
                      ?.[valor] ||
                    0
                  )
                }
              </strong>

              <span>
                ${valor} ${
                  valor === 1
                    ? "estrella"
                    : "estrellas"
                }
              </span>
            </div>
          `
        )
        .join("");
  }

  renderComentarios(
    "comentariosAsistencia",
    data.comentarios ||
    []
  );
}

function renderResultados() {
  actualizarBotonesSegmentoResultados();

  const container =
    $("listaResultados");

  const entries =
    Object.entries(
      state.resultados ||
      {}
    );

  if (!entries.length) {
    container.className =
      "enc-empty";

    container.textContent =
      "Todavía no existen respuestas.";
  } else {
    container.className = "";

    container.innerHTML =
      entries.map(
        ([preguntaId, dataRaw]) => {
          const dataGeneral =
            dataRaw ||
            {};

          const dataEstudiantes =
            getResultadoPorSegmento(
              dataGeneral,
              "estudiantes"
            );

          const dataNoEstudiantes =
            getResultadoPorSegmento(
              dataGeneral,
              "noEstudiantes"
            );

          const dataSeleccionada =
            getResultadoPorSegmento(
              dataGeneral
            );

          const resultado =
            normalizarDatosResultado(
              dataSeleccionada
            );

          return `
            <div class="enc-result-card">

              <h5>
                ${escapeHtml(
                  getPreguntaNombre(
                    preguntaId
                  )
                )}
              </h5>

              <div class="enc-result-segment-summary">

                ${renderResumenSegmentoResultado(
                  "General",
                  dataGeneral,
                  "general"
                )}

                ${renderResumenSegmentoResultado(
                  "Estudiantes",
                  dataEstudiantes,
                  "estudiantes"
                )}

                ${renderResumenSegmentoResultado(
                  "Adultos y profesores",
                  dataNoEstudiantes,
                  "noEstudiantes"
                )}

              </div>

              <div class="enc-results-detail-label">
                ${escapeHtml(
                  getEtiquetaSegmentoResultados()
                )}
              </div>

              <div class="enc-stars-summary">
                ${
                  resultado.total
                    ? `${resultado.promedio.toFixed(1)} ★`
                    : "Sin respuestas"
                }
              </div>

              <div class="enc-result-grid">

                ${resultadoCelda(
                  "1 estrella",
                  resultado.valor1
                )}

                ${resultadoCelda(
                  "2 estrellas",
                  resultado.valor2
                )}

                ${resultadoCelda(
                  "3 estrellas",
                  resultado.valor3
                )}

                ${resultadoCelda(
                  "4 estrellas",
                  resultado.valor4
                )}

                ${resultadoCelda(
                  "5 estrellas",
                  resultado.valor5
                )}

                ${resultadoCelda(
                  "Total",
                  resultado.total
                )}

              </div>

            </div>
          `;
        }
      ).join("");
  }

  const comentarios =
    getComentariosPorSegmento();

  renderComentarios(
    "comentariosPositivos",
    comentarios.positivos
  );

  renderComentarios(
    "comentariosMejoras",
    comentarios.mejoras
  );

  renderComentarios(
    "comentariosGenerales",
    comentarios.generales
  );

  renderResultadosAsistenciaMedica();
}

/* =========================================================
   EXPORTACIÓN DE RESULTADOS
========================================================= */

function getSegmentoExportacionResultados() {
  return (
    state.segmentoResultados ||
    "general"
  );
}

function getEtiquetaExportacionResultados() {
  const segmento =
    getSegmentoExportacionResultados();

  const etiquetas = {
    general:
      "GENERAL",

    estudiantes:
      "ESTUDIANTES",

    noEstudiantes:
      "ADULTOS Y PROFESORES"
  };

  return (
    etiquetas[segmento] ||
    "GENERAL"
  );
}

function getResultadoSegmentadoExportacion(
  resultado = {}
) {
  const segmento =
    getSegmentoExportacionResultados();

  if (
    segmento === "general"
  ) {
    return resultado || {};
  }

  return (
    resultado
      ?.segmentos
      ?.[segmento] ||
    {}
  );
}

function normalizarResultadoExportacion(
  resultado = {}
) {
  const data =
    resultado || {};

  const puntuaciones =
    data.puntuaciones ||
    {};

  const nota1 =
    Number(
      puntuaciones["1"] ??
      data["1"] ??
      data.uno ??
      data.muy_malo ??
      0
    );

  const nota2 =
    Number(
      puntuaciones["2"] ??
      data["2"] ??
      data.dos ??
      data.malo ??
      0
    );

  const nota3 =
    Number(
      puntuaciones["3"] ??
      data["3"] ??
      data.tres ??
      data.regular ??
      0
    );

  const nota4 =
    Number(
      puntuaciones["4"] ??
      data["4"] ??
      data.cuatro ??
      data.bueno ??
      0
    );

  const nota5 =
    Number(
      puntuaciones["5"] ??
      data["5"] ??
      data.cinco ??
      data.excelente ??
      data.muy_bueno ??
      0
    );

  const total =
    Number(
      data.total
    ) ||
    (
      nota1 +
      nota2 +
      nota3 +
      nota4 +
      nota5
    );

  const promedioCalculado =
    total
      ? (
          nota1 * 1 +
          nota2 * 2 +
          nota3 * 3 +
          nota4 * 4 +
          nota5 * 5
        ) /
        total
      : 0;

  const promedio =
    Number(
      data.promedio ??
      promedioCalculado
    ) ||
    0;

  return {
    nota1,
    nota2,
    nota3,
    nota4,
    nota5,
    total,
    promedio
  };
}

function getCategoriaPreguntaResultado(
  preguntaId = ""
) {
  const id =
    cleanText(
      preguntaId
    ).toLowerCase();

  if (
    id === "general:viaje"
  ) {
    return "Evaluación general";
  }

  if (
    id.startsWith(
      "actividad:"
    )
  ) {
    return "Actividades";
  }

  if (
    id.startsWith(
      "hotel:"
    )
  ) {
    return "Hoteles";
  }

  if (
    id.startsWith(
      "transporte:"
    )
  ) {
    return "Transportes y aerolíneas";
  }

  if (
    id.startsWith(
      "coordinador:"
    )
  ) {
    return "Coordinadores";
  }

  return "Otros";
}

function getFilasResultadosExportacion() {
  return Object
    .entries(
      state.resultados ||
      {}
    )
    .map(
      ([
        preguntaId,
        resultadoGeneral
      ]) => {
        const resultado =
          getResultadoSegmentadoExportacion(
            resultadoGeneral
          );

        const valores =
          normalizarResultadoExportacion(
            resultado
          );

        return {
          categoria:
            getCategoriaPreguntaResultado(
              preguntaId
            ),

          pregunta:
            getPreguntaNombre(
              preguntaId
            ),

          promedio:
            valores.total
              ? Number(
                  valores.promedio
                    .toFixed(2)
                )
              : "",

          nota1:
            valores.nota1,

          nota2:
            valores.nota2,

          nota3:
            valores.nota3,

          nota4:
            valores.nota4,

          nota5:
            valores.nota5,

          total:
            valores.total
        };
      }
    )
    .sort(
      (a, b) => {
        const categorias = [
          "Evaluación general",
          "Actividades",
          "Hoteles",
          "Transportes y aerolíneas",
          "Coordinadores",
          "Otros"
        ];

        const diferencia =
          categorias.indexOf(
            a.categoria
          ) -
          categorias.indexOf(
            b.categoria
          );

        if (diferencia) {
          return diferencia;
        }

        return a.pregunta
          .localeCompare(
            b.pregunta,
            "es"
          );
      }
    );
}

function getAsistenciaExportacion() {
  const segmento =
    getSegmentoExportacionResultados();

  const general =
    state
      .resultadosAsistenciaMedica ||
    {};

  if (
    segmento === "general"
  ) {
    return general;
  }

  return (
    general
      ?.segmentos
      ?.[segmento] ||
    {}
  );
}

function getComentariosExportacion() {
  const segmento =
    getSegmentoExportacionResultados();

  if (
    segmento === "general"
  ) {
    return (
      state.comentarios ||
      {
        positivos: [],
        mejoras: [],
        generales: []
      }
    );
  }

  return (
    state
      .comentariosPorSegmento
      ?.[segmento] ||
    {
      positivos: [],
      mejoras: [],
      generales: []
    }
  );
}

function getResumenParticipacionExportacion() {
  const seguimiento =
    state.seguimiento ||
    {};

  const segmento =
    getSegmentoExportacionResultados();

  if (
    segmento === "general"
  ) {
    return {
      total:
        Number(
          seguimiento.total ||
          0
        ),

      respondieron:
        Number(
          seguimiento.respondieron ||
          0
        ),

      pendientes:
        Number(
          seguimiento.pendientes ||
          0
        ),

      porcentaje:
        Number(
          seguimiento.porcentaje ||
          0
        )
    };
  }

  const resumenPorTipo =
    seguimiento.resumenPorTipo ||
    {};

  if (
    segmento === "estudiantes"
  ) {
    const estudiantes =
      resumenPorTipo.estudiante ||
      {};

    const total =
      Number(
        estudiantes.total ||
        0
      );

    const respondieron =
      Number(
        estudiantes.respondieron ||
        0
      );

    return {
      total,

      respondieron,

      pendientes:
        Number(
          estudiantes.pendientes ??
          Math.max(
            0,
            total -
            respondieron
          )
        ),

      porcentaje:
        total
          ? Math.round(
              (
                respondieron /
                total
              ) *
              1000
            ) /
            10
          : 0
    };
  }

  const adulto =
    resumenPorTipo.adulto ||
    {};

  const profesor =
    resumenPorTipo.profesor ||
    {};

  const total =
    Number(
      adulto.total ||
      0
    ) +
    Number(
      profesor.total ||
      0
    );

  const respondieron =
    Number(
      adulto.respondieron ||
      0
    ) +
    Number(
      profesor.respondieron ||
      0
    );

  const pendientes =
    Number(
      adulto.pendientes ||
      0
    ) +
    Number(
      profesor.pendientes ||
      0
    );

  return {
    total,
    respondieron,
    pendientes,

    porcentaje:
      total
        ? Math.round(
            (
              respondieron /
              total
            ) *
            1000
          ) /
          10
        : 0
  };
}

function getDatosEncabezadoExportacion() {
  const grupo =
    state.grupoActual ||
    {};

  const encuesta =
    state.encuestaActual ||
    {};

  return {
    grupo:
      getNombreGrupo(
        grupo
      ) ||
      encuesta.colegio ||
      "GRUPO",

    negocio:
      getNumeroNegocio(
        grupo
      ) ||
      encuesta.numeroNegocio ||
      "",

    destino:
      getDestino(
        grupo
      ) ||
      encuesta.destino ||
      "",

    fechaInicio:
      formatDate(
        grupo.fechaInicio ||
        encuesta.fechaInicio
      ),

    fechaFin:
      formatDate(
        grupo.fechaFin ||
        encuesta.fechaFin
      ),

    segmento:
      getEtiquetaExportacionResultados()
  };
}

function getNombreArchivoResultados(
  extension
) {
  const datos =
    getDatosEncabezadoExportacion();

  const grupo =
    cleanText(
      datos.grupo
    )
      .normalize("NFD")
      .replace(
        /[\u0300-\u036f]/g,
        ""
      )
      .replace(
        /[^a-zA-Z0-9]+/g,
        "_"
      )
      .replace(
        /^_+|_+$/g,
        ""
      )
      .slice(
        0,
        60
      ) ||
    "grupo";

  return (
    `resultados_encuesta_${grupo}.${extension}`
  );
}

function crearHojaResultadosXls(
  filas
) {
  return window.XLSX
    .utils
    .json_to_sheet(
      filas.map(
        fila => ({
          Categoría:
            fila.categoria,

          Pregunta:
            fila.pregunta,

          "Promedio estrellas":
            fila.promedio,

          "1 estrella":
            fila.nota1,

          "2 estrellas":
            fila.nota2,

          "3 estrellas":
            fila.nota3,

          "4 estrellas":
            fila.nota4,

          "5 estrellas":
            fila.nota5,

          "Total evaluaciones":
            fila.total
        })
      )
    );
}

function agregarHojaResultadosXls(
  libro,
  nombre,
  filas
) {
  const filtradas =
    filas.filter(
      fila =>
        fila.categoria === nombre
    );

  if (!filtradas.length) {
    return;
  }

  const nombresHoja = {
    "Evaluación general":
      "Evaluacion general",

    "Actividades":
      "Actividades",

    "Hoteles":
      "Hoteles",

    "Transportes y aerolíneas":
      "Transportes",

    "Coordinadores":
      "Coordinadores",

    "Otros":
      "Otros"
  };

  const hoja =
    crearHojaResultadosXls(
      filtradas
    );

  hoja["!cols"] = [
    {
      wch: 27
    },
    {
      wch: 65
    },
    {
      wch: 20
    },
    {
      wch: 12
    },
    {
      wch: 12
    },
    {
      wch: 12
    },
    {
      wch: 12
    },
    {
      wch: 12
    },
    {
      wch: 20
    }
  ];

  window.XLSX
    .utils
    .book_append_sheet(
      libro,
      hoja,
      nombresHoja[nombre] ||
      nombre.slice(
        0,
        31
      )
    );
}

function getResultadoExportacionPorSegmento(
  resultado = {},
  segmento = "general"
) {
  if (
    segmento === "general"
  ) {
    return resultado || {};
  }

  return (
    resultado
      ?.segmentos
      ?.[segmento] ||
    {}
  );
}

function crearDatosNumericosExportacion(
  resultado = {}
) {
  const normalizado =
    normalizarResultadoExportacion(
      resultado
    );

  return {
    promedio:
      normalizado.total
        ? Number(
            normalizado
              .promedio
              .toFixed(2)
          )
        : "",

    nota1:
      Number(
        normalizado.nota1 ||
        0
      ),

    nota2:
      Number(
        normalizado.nota2 ||
        0
      ),

    nota3:
      Number(
        normalizado.nota3 ||
        0
      ),

    nota4:
      Number(
        normalizado.nota4 ||
        0
      ),

    nota5:
      Number(
        normalizado.nota5 ||
        0
      ),

    total:
      Number(
        normalizado.total ||
        0
      ),

    suma:
      Number(
        normalizado.nota1 ||
        0
      ) * 1 +
      Number(
        normalizado.nota2 ||
        0
      ) * 2 +
      Number(
        normalizado.nota3 ||
        0
      ) * 3 +
      Number(
        normalizado.nota4 ||
        0
      ) * 4 +
      Number(
        normalizado.nota5 ||
        0
      ) * 5
  };
}

function getFilasComparativasResultados() {
  return Object
    .entries(
      state.resultados ||
      {}
    )
    .map(
      ([
        preguntaId,
        resultado
      ]) => {
        const general =
          crearDatosNumericosExportacion(
            getResultadoExportacionPorSegmento(
              resultado,
              "general"
            )
          );

        const estudiantes =
          crearDatosNumericosExportacion(
            getResultadoExportacionPorSegmento(
              resultado,
              "estudiantes"
            )
          );

        const adultos =
          crearDatosNumericosExportacion(
            getResultadoExportacionPorSegmento(
              resultado,
              "noEstudiantes"
            )
          );

        return {
          preguntaId,

          categoria:
            getCategoriaPreguntaResultado(
              preguntaId
            ),

          pregunta:
            getPreguntaNombre(
              preguntaId
            ),

          general,
          estudiantes,
          adultos
        };
      }
    )
    .sort(
      (a, b) => {
        const orden = [
          "Evaluación general",
          "Actividades",
          "Hoteles",
          "Transportes y aerolíneas",
          "Coordinadores",
          "Otros"
        ];

        const diferencia =
          orden.indexOf(
            a.categoria
          ) -
          orden.indexOf(
            b.categoria
          );

        if (diferencia) {
          return diferencia;
        }

        return a.pregunta
          .localeCompare(
            b.pregunta,
            "es"
          );
      }
    );
}

function getParticipacionPorSegmentoExportacion(
  segmento = "general"
) {
  const seguimiento =
    state.seguimiento ||
    {};

  if (
    segmento === "general"
  ) {
    return {
      total:
        Number(
          seguimiento.total ||
          0
        ),

      respondieron:
        Number(
          seguimiento.respondieron ||
          0
        ),

      pendientes:
        Number(
          seguimiento.pendientes ||
          0
        ),

      porcentaje:
        Number(
          seguimiento.porcentaje ||
          0
        )
    };
  }

  const resumen =
    seguimiento.resumenPorTipo ||
    {};

  if (
    segmento === "estudiantes"
  ) {
    const estudiantes =
      resumen.estudiante ||
      {};

    const total =
      Number(
        estudiantes.total ||
        0
      );

    const respondieron =
      Number(
        estudiantes.respondieron ||
        0
      );

    return {
      total,
      respondieron,

      pendientes:
        Number(
          estudiantes.pendientes ??
          Math.max(
            0,
            total -
            respondieron
          )
        ),

      porcentaje:
        total
          ? Math.round(
              (
                respondieron /
                total
              ) *
              1000
            ) /
            10
          : 0
    };
  }

  const adultos =
    resumen.adulto ||
    {};

  const profesores =
    resumen.profesor ||
    {};

  const total =
    Number(
      adultos.total ||
      0
    ) +
    Number(
      profesores.total ||
      0
    );

  const respondieron =
    Number(
      adultos.respondieron ||
      0
    ) +
    Number(
      profesores.respondieron ||
      0
    );

  return {
    total,
    respondieron,

    pendientes:
      Math.max(
        0,
        total -
        respondieron
      ),

    porcentaje:
      total
        ? Math.round(
            (
              respondieron /
              total
            ) *
            1000
          ) /
          10
        : 0
  };
}

function getAsistenciaPorSegmentoExportacion(
  segmento = "general"
) {
  const asistencia =
    state
      .resultadosAsistenciaMedica ||
    {};

  const datos =
    segmento === "general"
      ? asistencia
      : (
          asistencia
            ?.segmentos
            ?.[segmento] ||
          {}
        );

  return {
    utilizaron:
      Number(
        datos.utilizaron ||
        0
      ),

    evaluaron:
      Number(
        datos.evaluaron ||
        0
      ),

    ...crearDatosNumericosExportacion(
      datos
    ),

    comentarios:
      Array.isArray(
        datos.comentarios
      )
        ? datos.comentarios
        : []
  };
}

function getComentariosComparativosExportacion() {
  return {
    estudiantes:
      state
        .comentariosPorSegmento
        ?.estudiantes ||
      {
        positivos: [],
        mejoras: [],
        generales: []
      },

    adultos:
      state
        .comentariosPorSegmento
        ?.noEstudiantes ||
      {
        positivos: [],
        mejoras: [],
        generales: []
      }
  };
}

function exportarResultadosXls() {
  try {
    if (
      !window.XLSX
    ) {
      throw new Error(
        "No se cargó la librería de Excel."
      );
    }

    const libro =
      window.XLSX
        .utils
        .book_new();

    const datosGrupo =
      getDatosEncabezadoExportacion();

    const filas =
      getFilasComparativasResultados();

    const participacionGeneral =
      getParticipacionPorSegmentoExportacion(
        "general"
      );

    const participacionEstudiantes =
      getParticipacionPorSegmentoExportacion(
        "estudiantes"
      );

    const participacionAdultos =
      getParticipacionPorSegmentoExportacion(
        "noEstudiantes"
      );

    /* =====================================================
       HOJA 1: RESUMEN
    ===================================================== */

    const hojaResumen =
      window.XLSX
        .utils
        .aoa_to_sheet([
          [
            "RESULTADOS DE ENCUESTA DE VIAJE"
          ],
          [],
          [
            "Grupo",
            datosGrupo.grupo
          ],
          [
            "Número de negocio",
            datosGrupo.negocio
          ],
          [
            "Destino",
            datosGrupo.destino
          ],
          [
            "Fecha de inicio",
            datosGrupo.fechaInicio
          ],
          [
            "Fecha de regreso",
            datosGrupo.fechaFin
          ],
          [],
          [
            "Segmento",
            "Nómina",
            "Respondieron",
            "Pendientes",
            "Avance %"
          ],
          [
            "General",
            participacionGeneral.total,
            participacionGeneral.respondieron,
            participacionGeneral.pendientes,
            participacionGeneral.porcentaje
          ],
          [
            "Estudiantes",
            participacionEstudiantes.total,
            participacionEstudiantes.respondieron,
            participacionEstudiantes.pendientes,
            participacionEstudiantes.porcentaje
          ],
          [
            "Adultos y profesores",
            participacionAdultos.total,
            participacionAdultos.respondieron,
            participacionAdultos.pendientes,
            participacionAdultos.porcentaje
          ]
        ]);

    hojaResumen["!cols"] = [
      {
        wch: 28
      },
      {
        wch: 55
      },
      {
        wch: 18
      },
      {
        wch: 18
      },
      {
        wch: 14
      }
    ];

    window.XLSX
      .utils
      .book_append_sheet(
        libro,
        hojaResumen,
        "Resumen"
      );

    /* =====================================================
       HOJA 2: DATOS NUMÉRICOS
    ===================================================== */

    const datosNumericos =
      filas.map(
        fila => ({
          "ID pregunta":
            fila.preguntaId,

          Categoría:
            fila.categoria,

          Pregunta:
            fila.pregunta,

          "General - promedio":
            fila.general.promedio,

          "General - nota 1":
            fila.general.nota1,

          "General - nota 2":
            fila.general.nota2,

          "General - nota 3":
            fila.general.nota3,

          "General - nota 4":
            fila.general.nota4,

          "General - nota 5":
            fila.general.nota5,

          "General - total":
            fila.general.total,

          "General - suma":
            fila.general.suma,

          "Estudiantes - promedio":
            fila.estudiantes.promedio,

          "Estudiantes - nota 1":
            fila.estudiantes.nota1,

          "Estudiantes - nota 2":
            fila.estudiantes.nota2,

          "Estudiantes - nota 3":
            fila.estudiantes.nota3,

          "Estudiantes - nota 4":
            fila.estudiantes.nota4,

          "Estudiantes - nota 5":
            fila.estudiantes.nota5,

          "Estudiantes - total":
            fila.estudiantes.total,

          "Estudiantes - suma":
            fila.estudiantes.suma,

          "Adultos - promedio":
            fila.adultos.promedio,

          "Adultos - nota 1":
            fila.adultos.nota1,

          "Adultos - nota 2":
            fila.adultos.nota2,

          "Adultos - nota 3":
            fila.adultos.nota3,

          "Adultos - nota 4":
            fila.adultos.nota4,

          "Adultos - nota 5":
            fila.adultos.nota5,

          "Adultos - total":
            fila.adultos.total,

          "Adultos - suma":
            fila.adultos.suma
        })
      );

    const hojaDatos =
      window.XLSX
        .utils
        .json_to_sheet(
          datosNumericos.length
            ? datosNumericos
            : [
                {
                  "ID pregunta":
                    "",

                  Categoría:
                    "",

                  Pregunta:
                    "Sin respuestas"
                }
              ]
        );

    hojaDatos["!cols"] = [
      {
        wch: 35
      },
      {
        wch: 28
      },
      {
        wch: 65
      },

      ...Array.from(
        {
          length: 24
        },
        () => ({
          wch: 20
        })
      )
    ];

    window.XLSX
      .utils
      .book_append_sheet(
        libro,
        hojaDatos,
        "Datos resultados"
      );

    /* =====================================================
       HOJA 3: ASISTENCIA MÉDICA
    ===================================================== */

    const asistenciaGeneral =
      getAsistenciaPorSegmentoExportacion(
        "general"
      );

    const asistenciaEstudiantes =
      getAsistenciaPorSegmentoExportacion(
        "estudiantes"
      );

    const asistenciaAdultos =
      getAsistenciaPorSegmentoExportacion(
        "noEstudiantes"
      );

    const filasAsistencia = [
      {
        Segmento:
          "General",

        "Utilizaron asistencia":
          asistenciaGeneral.utilizaron,

        "Evaluaron atención":
          asistenciaGeneral.evaluaron,

        Promedio:
          asistenciaGeneral.promedio,

        "Nota 1":
          asistenciaGeneral.nota1,

        "Nota 2":
          asistenciaGeneral.nota2,

        "Nota 3":
          asistenciaGeneral.nota3,

        "Nota 4":
          asistenciaGeneral.nota4,

        "Nota 5":
          asistenciaGeneral.nota5,

        Total:
          asistenciaGeneral.total,

        Suma:
          asistenciaGeneral.suma
      },

      {
        Segmento:
          "Estudiantes",

        "Utilizaron asistencia":
          asistenciaEstudiantes.utilizaron,

        "Evaluaron atención":
          asistenciaEstudiantes.evaluaron,

        Promedio:
          asistenciaEstudiantes.promedio,

        "Nota 1":
          asistenciaEstudiantes.nota1,

        "Nota 2":
          asistenciaEstudiantes.nota2,

        "Nota 3":
          asistenciaEstudiantes.nota3,

        "Nota 4":
          asistenciaEstudiantes.nota4,

        "Nota 5":
          asistenciaEstudiantes.nota5,

        Total:
          asistenciaEstudiantes.total,

        Suma:
          asistenciaEstudiantes.suma
      },

      {
        Segmento:
          "Adultos y profesores",

        "Utilizaron asistencia":
          asistenciaAdultos.utilizaron,

        "Evaluaron atención":
          asistenciaAdultos.evaluaron,

        Promedio:
          asistenciaAdultos.promedio,

        "Nota 1":
          asistenciaAdultos.nota1,

        "Nota 2":
          asistenciaAdultos.nota2,

        "Nota 3":
          asistenciaAdultos.nota3,

        "Nota 4":
          asistenciaAdultos.nota4,

        "Nota 5":
          asistenciaAdultos.nota5,

        Total:
          asistenciaAdultos.total,

        Suma:
          asistenciaAdultos.suma
      }
    ];

    const hojaAsistencia =
      window.XLSX
        .utils
        .json_to_sheet(
          filasAsistencia
        );

    hojaAsistencia["!cols"] =
      Array.from(
        {
          length: 11
        },
        (
          _,
          index
        ) => ({
          wch:
            index === 0
              ? 26
              : 20
        })
      );

    window.XLSX
      .utils
      .book_append_sheet(
        libro,
        hojaAsistencia,
        "Asistencia medica"
      );

    /* =====================================================
       HOJA 4: COMENTARIOS
    ===================================================== */

    const comentarios =
      getComentariosComparativosExportacion();

    const filasComentarios = [];

    function agregarComentarios(
      segmento,
      tipo,
      lista
    ) {
      (
        Array.isArray(lista)
          ? lista
          : []
      ).forEach(
        comentario => {
          filasComentarios.push({
            Segmento:
              segmento,

            Tipo:
              tipo,

            Comentario:
              cleanText(
                comentario
              )
          });
        }
      );
    }

    agregarComentarios(
      "Estudiantes",
      "Lo mejor del viaje",
      comentarios
        .estudiantes
        .positivos
    );

    agregarComentarios(
      "Estudiantes",
      "Oportunidad de mejora",
      comentarios
        .estudiantes
        .mejoras
    );

    agregarComentarios(
      "Estudiantes",
      "Comentario general",
      comentarios
        .estudiantes
        .generales
    );

    agregarComentarios(
      "Adultos y profesores",
      "Lo mejor del viaje",
      comentarios
        .adultos
        .positivos
    );

    agregarComentarios(
      "Adultos y profesores",
      "Oportunidad de mejora",
      comentarios
        .adultos
        .mejoras
    );

    agregarComentarios(
      "Adultos y profesores",
      "Comentario general",
      comentarios
        .adultos
        .generales
    );

    agregarComentarios(
      "Estudiantes",
      "Asistencia médica",
      asistenciaEstudiantes
        .comentarios
    );

    agregarComentarios(
      "Adultos y profesores",
      "Asistencia médica",
      asistenciaAdultos
        .comentarios
    );

    const hojaComentarios =
      window.XLSX
        .utils
        .json_to_sheet(
          filasComentarios.length
            ? filasComentarios
            : [
                {
                  Segmento:
                    "",

                  Tipo:
                    "Sin comentarios",

                  Comentario:
                    ""
                }
              ]
        );

    hojaComentarios["!cols"] = [
      {
        wch: 26
      },
      {
        wch: 28
      },
      {
        wch: 100
      }
    ];

    window.XLSX
      .utils
      .book_append_sheet(
        libro,
        hojaComentarios,
        "Comentarios"
      );

    window.XLSX.writeFile(
      libro,
      getNombreArchivoResultados(
        "xlsx"
      )
    );

    mostrarModalMensaje(
      "ok",
      "El archivo Excel comparativo fue descargado correctamente."
    );

  } catch (error) {
    console.error(
      "[ENCUESTAS][EXPORTAR_XLS]",
      error
    );

    mostrarModalMensaje(
      "error",
      error.message ||
      "No fue posible generar el archivo Excel."
    );
  }
}

function agregarTituloSeccionPdf(
  doc,
  titulo,
  y
) {
  let posicionY =
    y;

  if (
    posicionY > 260
  ) {
    doc.addPage();
    posicionY = 18;
  }

  doc.setTextColor(
    32,
    41,
    87
  );

  doc.setFontSize(
    12
  );

  doc.setFont(
    "helvetica",
    "bold"
  );

  doc.text(
    titulo,
    14,
    posicionY
  );

  return (
    posicionY +
    4
  );
}

function agregarComentariosPdf(
  doc,
  titulo,
  comentarios,
  yInicial
) {
  const lista =
    Array.isArray(
      comentarios
    )
      ? comentarios
          .map(cleanText)
          .filter(Boolean)
      : [];

  let y =
    agregarTituloSeccionPdf(
      doc,
      titulo,
      yInicial
    );

  const body =
    lista.length
      ? lista.map(
          (comentario, index) => [
            index + 1,
            comentario
          ]
        )
      : [
          [
            "",
            "Sin comentarios."
          ]
        ];

  doc.autoTable({
    startY:
      y,

    head: [
      [
        "N°",
        "Comentario"
      ]
    ],

    body,

    margin: {
      left:
        14,

      right:
        14
    },

    styles: {
      fontSize:
        8,

      cellPadding:
        3,

      overflow:
        "linebreak"
    },

    headStyles: {
      fillColor:
        [
          32,
          41,
          87
        ],

      textColor:
        255
    },

    columnStyles: {
      0: {
        cellWidth:
          12,

        halign:
          "center"
      },

      1: {
        cellWidth:
          "auto"
      }
    }
  });

  return (
    doc.lastAutoTable
      ?.finalY ||
    y
  ) +
  8;
}

function exportarResultadosPdf() {
  try {
    const jsPDF =
      window.jspdf
        ?.jsPDF;

    if (
      !jsPDF
    ) {
      throw new Error(
        "No se cargó la librería de PDF."
      );
    }

    const doc =
      new jsPDF({
        orientation:
          "landscape",

        unit:
          "mm",

        format:
          "a4"
      });

    const datosGrupo =
      getDatosEncabezadoExportacion();

    const filas =
      getFilasComparativasResultados();

    const participacionGeneral =
      getParticipacionPorSegmentoExportacion(
        "general"
      );

    const participacionEstudiantes =
      getParticipacionPorSegmentoExportacion(
        "estudiantes"
      );

    const participacionAdultos =
      getParticipacionPorSegmentoExportacion(
        "noEstudiantes"
      );

    doc.setTextColor(
      32,
      41,
      87
    );

    doc.setFont(
      "helvetica",
      "bold"
    );

    doc.setFontSize(
      17
    );

    doc.text(
      "RESULTADOS DE ENCUESTA DE VIAJE",
      14,
      16
    );

    doc.setTextColor(
      50,
      50,
      50
    );

    doc.setFontSize(
      10
    );

    doc.text(
      datosGrupo.grupo,
      14,
      24
    );

    doc.setFont(
      "helvetica",
      "normal"
    );

    doc.setFontSize(
      9
    );

    doc.text(
      `Negocio: ${datosGrupo.negocio || "—"} · Destino: ${datosGrupo.destino || "—"}`,
      14,
      31
    );

    doc.text(
      `Viaje: ${datosGrupo.fechaInicio || "—"} al ${datosGrupo.fechaFin || "—"}`,
      14,
      37
    );

    /* =====================================================
       PARTICIPACIÓN
    ===================================================== */

    doc.autoTable({
      startY:
        44,

      head: [
        [
          "Segmento",
          "Nómina",
          "Respondieron",
          "Pendientes",
          "Avance"
        ]
      ],

      body: [
        [
          "Resultado general",
          participacionGeneral.total,
          participacionGeneral.respondieron,
          participacionGeneral.pendientes,
          `${participacionGeneral.porcentaje}%`
        ],
        [
          "Estudiantes",
          participacionEstudiantes.total,
          participacionEstudiantes.respondieron,
          participacionEstudiantes.pendientes,
          `${participacionEstudiantes.porcentaje}%`
        ],
        [
          "Adultos y profesores",
          participacionAdultos.total,
          participacionAdultos.respondieron,
          participacionAdultos.pendientes,
          `${participacionAdultos.porcentaje}%`
        ]
      ],

      theme:
        "grid",

      styles: {
        fontSize:
          8,

        cellPadding:
          2.5,

        halign:
          "center"
      },

      headStyles: {
        fillColor:
          [
            32,
            41,
            87
          ],

        textColor:
          255
      },

      columnStyles: {
        0: {
          halign:
            "left",

          cellWidth:
            58
        }
      },

      margin: {
        left:
          14,

        right:
          14
      }
    });

    let y =
      (
        doc.lastAutoTable
          ?.finalY ||
        44
      ) +
      10;

    /* =====================================================
       RESULTADOS COMPARATIVOS
    ===================================================== */

    doc.setFont(
      "helvetica",
      "bold"
    );

    doc.setFontSize(
      12
    );

    doc.setTextColor(
      32,
      41,
      87
    );

    doc.text(
      "RESULTADOS COMPARATIVOS",
      14,
      y
    );

    doc.autoTable({
      startY:
        y +
        4,

      head: [
        [
          "Categoría",
          "Evaluación",
          "General",
          "Resp.",
          "Estudiantes",
          "Resp.",
          "Adultos y profesores",
          "Resp."
        ]
      ],

      body:
        filas.length
          ? filas.map(
              fila => [
                fila.categoria,
                fila.pregunta,

                fila.general.total
                  ? `${fila.general.promedio} ★`
                  : "—",

                fila.general.total,

                fila.estudiantes.total
                  ? `${fila.estudiantes.promedio} ★`
                  : "—",

                fila.estudiantes.total,

                fila.adultos.total
                  ? `${fila.adultos.promedio} ★`
                  : "—",

                fila.adultos.total
              ]
            )
          : [
              [
                "",
                "Todavía no existen respuestas.",
                "",
                "",
                "",
                "",
                "",
                ""
              ]
            ],

      theme:
        "grid",

      styles: {
        fontSize:
          7.5,

        cellPadding:
          2.2,

        valign:
          "middle",

        overflow:
          "linebreak"
      },

      headStyles: {
        fillColor:
          [
            32,
            41,
            87
          ],

        textColor:
          255,

        halign:
          "center"
      },

      columnStyles: {
        0: {
          cellWidth:
            31
        },

        1: {
          cellWidth:
            89
        },

        2: {
          cellWidth:
            24,

          halign:
            "center"
        },

        3: {
          cellWidth:
            15,

          halign:
            "center"
        },

        4: {
          cellWidth:
            25,

          halign:
            "center"
        },

        5: {
          cellWidth:
            15,

          halign:
            "center"
        },

        6: {
          cellWidth:
            34,

          halign:
            "center"
        },

        7: {
          cellWidth:
            15,

          halign:
            "center"
        }
      },

      margin: {
        left:
          14,

        right:
          14
      }
    });

    y =
      (
        doc.lastAutoTable
          ?.finalY ||
        y
      ) +
      10;

    /* =====================================================
       ASISTENCIA MÉDICA
    ===================================================== */

    if (
      y > 165
    ) {
      doc.addPage();
      y = 18;
    }

    const asistenciaGeneral =
      getAsistenciaPorSegmentoExportacion(
        "general"
      );

    const asistenciaEstudiantes =
      getAsistenciaPorSegmentoExportacion(
        "estudiantes"
      );

    const asistenciaAdultos =
      getAsistenciaPorSegmentoExportacion(
        "noEstudiantes"
      );

    doc.setFont(
      "helvetica",
      "bold"
    );

    doc.setFontSize(
      12
    );

    doc.setTextColor(
      32,
      41,
      87
    );

    doc.text(
      "ASISTENCIA MÉDICA",
      14,
      y
    );

    doc.autoTable({
      startY:
        y +
        4,

      head: [
        [
          "Segmento",
          "Utilizaron",
          "Evaluaron",
          "Promedio"
        ]
      ],

      body: [
        [
          "General",
          asistenciaGeneral.utilizaron,
          asistenciaGeneral.evaluaron,
          asistenciaGeneral.total
            ? `${asistenciaGeneral.promedio} ★`
            : "—"
        ],
        [
          "Estudiantes",
          asistenciaEstudiantes.utilizaron,
          asistenciaEstudiantes.evaluaron,
          asistenciaEstudiantes.total
            ? `${asistenciaEstudiantes.promedio} ★`
            : "—"
        ],
        [
          "Adultos y profesores",
          asistenciaAdultos.utilizaron,
          asistenciaAdultos.evaluaron,
          asistenciaAdultos.total
            ? `${asistenciaAdultos.promedio} ★`
            : "—"
        ]
      ],

      theme:
        "grid",

      styles: {
        fontSize:
          8,

        cellPadding:
          2.5,

        halign:
          "center"
      },

      headStyles: {
        fillColor:
          [
            86,
            109,
            168
          ],

        textColor:
          255
      },

      columnStyles: {
        0: {
          halign:
            "left",

          cellWidth:
            70
        }
      },

      margin: {
        left:
          14,

        right:
          14
      }
    });

    y =
      (
        doc.lastAutoTable
          ?.finalY ||
        y
      ) +
      10;

    /* =====================================================
       COMENTARIOS
    ===================================================== */

    const comentarios =
      getComentariosComparativosExportacion();

    y =
      agregarComentariosPdf(
        doc,
        "LO MEJOR DEL VIAJE · ESTUDIANTES",
        comentarios
          .estudiantes
          .positivos,
        y
      );

    y =
      agregarComentariosPdf(
        doc,
        "LO MEJOR DEL VIAJE · ADULTOS Y PROFESORES",
        comentarios
          .adultos
          .positivos,
        y
      );

    y =
      agregarComentariosPdf(
        doc,
        "OPORTUNIDADES DE MEJORA · ESTUDIANTES",
        comentarios
          .estudiantes
          .mejoras,
        y
      );

    y =
      agregarComentariosPdf(
        doc,
        "OPORTUNIDADES DE MEJORA · ADULTOS Y PROFESORES",
        comentarios
          .adultos
          .mejoras,
        y
      );

    y =
      agregarComentariosPdf(
        doc,
        "COMENTARIOS GENERALES · ESTUDIANTES",
        comentarios
          .estudiantes
          .generales,
        y
      );

    agregarComentariosPdf(
      doc,
      "COMENTARIOS GENERALES · ADULTOS Y PROFESORES",
      comentarios
        .adultos
        .generales,
      y
    );

    /* =====================================================
       PIE DE PÁGINA
    ===================================================== */

    const paginas =
      doc.getNumberOfPages();

    for (
      let pagina = 1;
      pagina <= paginas;
      pagina++
    ) {
      doc.setPage(
        pagina
      );

      doc.setFont(
        "helvetica",
        "normal"
      );

      doc.setFontSize(
        7
      );

      doc.setTextColor(
        110,
        110,
        110
      );

      doc.text(
        "Encuesta anónima de viaje · Rai Trai",
        14,
        202
      );

      doc.text(
        `Página ${pagina} de ${paginas}`,
        283,
        202,
        {
          align:
            "right"
        }
      );
    }

    doc.save(
      getNombreArchivoResultados(
        "pdf"
      )
    );

    mostrarModalMensaje(
      "ok",
      "El informe PDF comparativo fue descargado correctamente."
    );

  } catch (error) {
    console.error(
      "[ENCUESTAS][EXPORTAR_PDF]",
      error
    );

    mostrarModalMensaje(
      "error",
      error.message ||
      "No fue posible generar el informe PDF."
    );
  }
}

/* =========================================================
   EXPORTACIONES V2 · EXCELJS Y PDF VISUAL

   Este bloque reemplaza en ejecución las exportaciones
   antiguas basadas en SheetJS. Mantiene los mismos botones.
========================================================= */

const ENC_EXPORT_COLORS = Object.freeze({
  azul: "202957",
  azulMedio: "566DA8",
  azulClaro: "E9EEF9",
  amarillo: "F4C400",
  verde: "318455",
  rojo: "C62828",
  gris: "667085",
  grisClaro: "F4F6FB",
  blanco: "FFFFFF"
});

function verificarLibreriasExportacion() {
  if (!window.ExcelJS) {
    throw new Error("No se cargó ExcelJS. Recarga la página e inténtalo nuevamente.");
  }

  if (!window.saveAs) {
    throw new Error("No se cargó FileSaver. Recarga la página e inténtalo nuevamente.");
  }
}

function limpiarNombreArchivo(value = "") {
  return cleanText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 70) || "reporte";
}

async function guardarLibroExcel(libro, nombreArchivo) {
  const buffer = await libro.xlsx.writeBuffer();

  saveAs(
    new Blob(
      [buffer],
      {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      }
    ),
    nombreArchivo
  );
}

function aplicarTituloExcel(hoja, titulo, ultimaColumna) {
  hoja.mergeCells(`A1:${ultimaColumna}1`);

  const celda = hoja.getCell("A1");
  celda.value = titulo;
  celda.font = {
    bold: true,
    color: { argb: ENC_EXPORT_COLORS.blanco },
    size: 16
  };
  celda.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: ENC_EXPORT_COLORS.azul }
  };
  celda.alignment = {
    horizontal: "left",
    vertical: "middle"
  };
  hoja.getRow(1).height = 28;
}

function estilizarEncabezadoExcel(fila) {
  fila.eachCell(celda => {
    celda.font = {
      bold: true,
      color: { argb: ENC_EXPORT_COLORS.blanco }
    };
    celda.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: ENC_EXPORT_COLORS.azulMedio }
    };
    celda.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true
    };
    celda.border = {
      bottom: {
        style: "thin",
        color: { argb: ENC_EXPORT_COLORS.azul }
      }
    };
  });

  fila.height = 30;
}

function estilizarCuerpoExcel(hoja, filaInicial, filaFinal) {
  for (let numero = filaInicial; numero <= filaFinal; numero++) {
    const fila = hoja.getRow(numero);

    fila.eachCell({ includeEmpty: true }, celda => {
      celda.alignment = {
        vertical: "top",
        wrapText: true
      };

      if (numero % 2 === 0) {
        celda.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: ENC_EXPORT_COLORS.grisClaro }
        };
      }

      celda.border = {
        bottom: {
          style: "hair",
          color: { argb: "D5DBEA" }
        }
      };
    });
  }
}

function agregarTablaExcel({
  hoja,
  filaInicio,
  encabezados,
  filas,
  anchos = []
}) {
  const filaEncabezado = hoja.getRow(filaInicio);
  filaEncabezado.values = encabezados;
  estilizarEncabezadoExcel(filaEncabezado);

  filas.forEach((valores, indice) => {
    hoja.getRow(filaInicio + 1 + indice).values = valores;
  });

  const filaFinal = filaInicio + Math.max(1, filas.length);
  estilizarCuerpoExcel(hoja, filaInicio + 1, filaFinal);

  anchos.forEach((ancho, indice) => {
    hoja.getColumn(indice + 1).width = ancho;
  });

  hoja.views = [
    {
      state: "frozen",
      ySplit: filaInicio
    }
  ];

  hoja.autoFilter = {
    from: {
      row: filaInicio,
      column: 1
    },
    to: {
      row: filaFinal,
      column: encabezados.length
    }
  };
}

function agregarHojaResumenIndividual(libro) {
  const hoja = libro.addWorksheet("Resumen", {
    views: [{ showGridLines: false }]
  });

  aplicarTituloExcel(hoja, "RESULTADOS DE ENCUESTA DE VIAJE", "E");

  const datos = getDatosEncabezadoExportacion();
  const detalles = [
    ["Grupo", datos.grupo],
    ["Número de negocio", datos.negocio],
    ["Destino", datos.destino],
    ["Fecha de inicio", datos.fechaInicio],
    ["Fecha de regreso", datos.fechaFin]
  ];

  detalles.forEach((fila, indice) => {
    hoja.getRow(3 + indice).values = fila;
    hoja.getCell(3 + indice, 1).font = { bold: true };
  });

  const segmentos = [
    ["General", getParticipacionPorSegmentoExportacion("general")],
    ["Estudiantes", getParticipacionPorSegmentoExportacion("estudiantes")],
    ["Adultos y profesores", getParticipacionPorSegmentoExportacion("noEstudiantes")]
  ];

  agregarTablaExcel({
    hoja,
    filaInicio: 10,
    encabezados: ["Segmento", "Nómina", "Respondieron", "Pendientes", "Avance %"],
    filas: segmentos.map(([nombre, valor]) => [
      nombre,
      valor.total,
      valor.respondieron,
      valor.pendientes,
      valor.porcentaje
    ]),
    anchos: [28, 16, 18, 16, 16]
  });

  hoja.getColumn(5).numFmt = "0.0";
}

function agregarHojaDatosIndividual(libro) {
  const hoja = libro.addWorksheet("Datos resultados", {
    views: [{ showGridLines: false }]
  });

  aplicarTituloExcel(hoja, "DATOS NUMÉRICOS PARA ANÁLISIS", "AA");

  const encabezados = [
    "ID pregunta", "Categoría", "Pregunta",
    "General promedio", "General 1", "General 2", "General 3", "General 4", "General 5", "General total", "General suma",
    "Estudiantes promedio", "Estudiantes 1", "Estudiantes 2", "Estudiantes 3", "Estudiantes 4", "Estudiantes 5", "Estudiantes total", "Estudiantes suma",
    "Adultos promedio", "Adultos 1", "Adultos 2", "Adultos 3", "Adultos 4", "Adultos 5", "Adultos total", "Adultos suma"
  ];

  const filas = getFilasComparativasResultados().map(fila => [
    fila.preguntaId,
    fila.categoria,
    fila.pregunta,
    fila.general.promedio, fila.general.nota1, fila.general.nota2, fila.general.nota3, fila.general.nota4, fila.general.nota5, fila.general.total, fila.general.suma,
    fila.estudiantes.promedio, fila.estudiantes.nota1, fila.estudiantes.nota2, fila.estudiantes.nota3, fila.estudiantes.nota4, fila.estudiantes.nota5, fila.estudiantes.total, fila.estudiantes.suma,
    fila.adultos.promedio, fila.adultos.nota1, fila.adultos.nota2, fila.adultos.nota3, fila.adultos.nota4, fila.adultos.nota5, fila.adultos.total, fila.adultos.suma
  ]);

  agregarTablaExcel({
    hoja,
    filaInicio: 3,
    encabezados,
    filas: filas.length ? filas : [["", "", "Sin respuestas"]],
    anchos: [35, 27, 60, ...Array(24).fill(17)]
  });

  for (let columna = 4; columna <= 27; columna++) {
    hoja.getColumn(columna).numFmt = columna === 4 || columna === 12 || columna === 20
      ? "0.00"
      : "0";
  }
}

function agregarHojaAsistenciaIndividual(libro) {
  const hoja = libro.addWorksheet("Asistencia médica", {
    views: [{ showGridLines: false }]
  });

  aplicarTituloExcel(hoja, "ASISTENCIA MÉDICA", "K");

  const segmentos = [
    ["General", getAsistenciaPorSegmentoExportacion("general")],
    ["Estudiantes", getAsistenciaPorSegmentoExportacion("estudiantes")],
    ["Adultos y profesores", getAsistenciaPorSegmentoExportacion("noEstudiantes")]
  ];

  agregarTablaExcel({
    hoja,
    filaInicio: 3,
    encabezados: ["Segmento", "Utilizaron", "Evaluaron", "Promedio", "Nota 1", "Nota 2", "Nota 3", "Nota 4", "Nota 5", "Total", "Suma"],
    filas: segmentos.map(([nombre, valor]) => [
      nombre, valor.utilizaron, valor.evaluaron, valor.promedio,
      valor.nota1, valor.nota2, valor.nota3, valor.nota4, valor.nota5,
      valor.total, valor.suma
    ]),
    anchos: [28, 17, 17, 16, 13, 13, 13, 13, 13, 13, 13]
  });
}

function agregarHojaComentariosIndividual(libro) {
  const hoja = libro.addWorksheet("Comentarios", {
    views: [{ showGridLines: false }]
  });

  aplicarTituloExcel(hoja, "COMENTARIOS ANÓNIMOS", "C");

  const comentarios = getComentariosComparativosExportacion();
  const asistenciaEstudiantes = getAsistenciaPorSegmentoExportacion("estudiantes");
  const asistenciaAdultos = getAsistenciaPorSegmentoExportacion("noEstudiantes");
  const filas = [];

  function sumar(segmento, tipo, lista) {
    (Array.isArray(lista) ? lista : []).forEach(comentario => {
      filas.push([segmento, tipo, cleanText(comentario)]);
    });
  }

  [
    ["Estudiantes", comentarios.estudiantes],
    ["Adultos y profesores", comentarios.adultos]
  ].forEach(([segmento, bloque]) => {
    sumar(segmento, "Lo mejor del viaje", bloque.positivos);
    sumar(segmento, "Oportunidad de mejora", bloque.mejoras);
    sumar(segmento, "Comentario general", bloque.generales);
  });

  sumar("Estudiantes", "Asistencia médica", asistenciaEstudiantes.comentarios);
  sumar("Adultos y profesores", "Asistencia médica", asistenciaAdultos.comentarios);

  agregarTablaExcel({
    hoja,
    filaInicio: 3,
    encabezados: ["Segmento", "Tipo", "Comentario"],
    filas: filas.length ? filas : [["", "Sin comentarios", ""]],
    anchos: [28, 30, 100]
  });
}

exportarResultadosXls = async function exportarResultadosXlsV2() {
  try {
    verificarLibreriasExportacion();
    mostrarModalMensaje("info", "Preparando Excel comparativo...");

    const libro = new window.ExcelJS.Workbook();
    libro.creator = "Rai Trai";
    libro.created = new Date();

    agregarHojaResumenIndividual(libro);
    agregarHojaDatosIndividual(libro);
    agregarHojaAsistenciaIndividual(libro);
    agregarHojaComentariosIndividual(libro);

    await guardarLibroExcel(
      libro,
      getNombreArchivoResultados("xlsx")
    );

    mostrarModalMensaje("ok", "El Excel comparativo fue descargado correctamente.");
  } catch (error) {
    console.error("[ENCUESTAS][EXPORTAR_XLS_V2]", error);
    mostrarModalMensaje("error", error.message || "No fue posible generar el Excel.");
  }
};

function getFiltrosReporteConsolidado() {
  return {
    grupo: cleanText($("fGrupo")?.value),
    numeroNegocio: cleanText($("fCodigo")?.value),
    anoViaje: cleanText($("fAno")?.value),
    destino: cleanText($("fDestino")?.value),
    estado: cleanText($("fEstado")?.value),
    fechaInicio: cleanText($("fFechaInicio")?.value)
  };
}

function getEncuestaIdsReporteConsolidado() {
  return [...new Set(
    (state.filas || [])
      .map(item => cleanText(item.encuesta?.id))
      .filter(Boolean)
  )];
}

async function cargarReporteConsolidado() {
  const encuestaIds = getEncuestaIdsReporteConsolidado();

  if (!encuestaIds.length) {
    throw new Error("Los filtros actuales no contienen encuestas creadas para exportar.");
  }

  const respuesta = await postInterno(
    FUNCTION_URLS.gestion,
    {
      modo: "reporte_consolidado",
      encuestaIds,
      filtros: getFiltrosReporteConsolidado()
    }
  );

  return respuesta.reporte || respuesta;
}

function listaDesdeContenedor(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return Object.values(value);
  return [];
}

function normalizarSegmentoReporte(resultado = {}, segmento = "general") {
  const origen = segmento === "general"
    ? resultado
    : resultado?.segmentos?.[segmento] || {};

  return crearDatosNumericosExportacion(origen);
}

function getFilasContenedorReporte(contenedor = {}) {
  return Object.values(contenedor.resultados || {})
    .map(item => ({
      id: cleanText(item.preguntaId || item.id),
      categoria: cleanText(item.categoria || "Otros"),
      pregunta: cleanText(item.nombre || item.pregunta || item.preguntaId || "Evaluación"),
      general: normalizarSegmentoReporte(item, "general"),
      estudiantes: normalizarSegmentoReporte(item, "estudiantes"),
      adultos: normalizarSegmentoReporte(item, "noEstudiantes")
    }))
    .sort((a, b) =>
      a.categoria.localeCompare(b.categoria, "es") ||
      a.pregunta.localeCompare(b.pregunta, "es")
    );
}

function getResumenSegmentoContenedor(contenedor = {}, segmento = "general") {
  if (segmento === "general") {
    const total = Number(contenedor.participantes || 0);
    const respuestas = Number(contenedor.respuestas || 0);

    return {
      total,
      respuestas,
      pendientes: Math.max(0, total - respuestas),
      avance: Number(contenedor.avance || (total ? respuestas / total * 100 : 0))
    };
  }

  const bloque = contenedor[segmento] || {};
  const total = Number(bloque.participantes || bloque.total || 0);
  const respuestas = Number(bloque.respuestas || bloque.respondieron || 0);

  return {
    total,
    respuestas,
    pendientes: Math.max(0, total - respuestas),
    avance: total ? Math.round(respuestas / total * 1000) / 10 : 0
  };
}

function nombreGrupoReporte(grupo = {}) {
  return cleanText(
    grupo.nombre ||
    grupo.nombreGrupo ||
    grupo.grupo ||
    grupo.colegio ||
    grupo.encuesta?.colegio ||
    "GRUPO"
  );
}

function destinoGrupoReporte(grupo = {}) {
  return cleanText(
    grupo.destino ||
    grupo.encuesta?.destino ||
    "SIN DESTINO"
  );
}

function agregarHojaResumenConsolidado(libro, reporte) {
  const hoja = libro.addWorksheet("Resumen general", {
    views: [{ showGridLines: false }]
  });

  aplicarTituloExcel(hoja, "REPORTE CONSOLIDADO DE ENCUESTAS", "F");

  const filtros = getFiltrosReporteConsolidado();
  hoja.getRow(3).values = ["Filtros aplicados", Object.entries(filtros).filter(([, valor]) => valor).map(([clave, valor]) => `${clave}: ${valor}`).join(" · ") || "Todos"];
  hoja.getCell("A3").font = { bold: true };

  const total = reporte.total || reporte.resumen || {};
  const segmentos = [
    ["General", getResumenSegmentoContenedor(total, "general")],
    ["Estudiantes", getResumenSegmentoContenedor(total, "estudiantes")],
    ["Adultos y profesores", getResumenSegmentoContenedor(total, "noEstudiantes")]
  ];

  agregarTablaExcel({
    hoja,
    filaInicio: 6,
    encabezados: ["Segmento", "Grupos", "Nómina", "Respondieron", "Pendientes", "Avance %"],
    filas: segmentos.map(([nombre, valor]) => [
      nombre,
      Number(total.cantidadGrupos || listaDesdeContenedor(reporte.grupos).length || 0),
      valor.total,
      valor.respuestas,
      valor.pendientes,
      Number(valor.avance.toFixed(1))
    ]),
    anchos: [28, 14, 16, 18, 16, 16]
  });
}

function agregarHojaGruposConsolidado(libro, reporte) {
  const hoja = libro.addWorksheet("Por grupo", {
    views: [{ showGridLines: false }]
  });
  aplicarTituloExcel(hoja, "RESULTADOS POR GRUPO", "L");

  const grupos = listaDesdeContenedor(reporte.grupos);
  const filas = [];

  grupos.forEach(grupo => {
    const base = grupo.total || grupo;
    const general = getResumenSegmentoContenedor(base, "general");
    const estudiantes = getResumenSegmentoContenedor(base, "estudiantes");
    const adultos = getResumenSegmentoContenedor(base, "noEstudiantes");

    filas.push([
      nombreGrupoReporte(grupo),
      cleanText(grupo.numeroNegocio || grupo.negocio || grupo.encuesta?.numeroNegocio),
      destinoGrupoReporte(grupo),
      general.total,
      general.respuestas,
      Number(general.avance.toFixed(1)),
      estudiantes.total,
      estudiantes.respuestas,
      Number(estudiantes.avance.toFixed(1)),
      adultos.total,
      adultos.respuestas,
      Number(adultos.avance.toFixed(1))
    ]);
  });

  agregarTablaExcel({
    hoja,
    filaInicio: 3,
    encabezados: ["Grupo", "Negocio", "Destino", "Nómina", "Respuestas", "Avance %", "Estudiantes nómina", "Estudiantes respuestas", "Estudiantes avance %", "Adultos nómina", "Adultos respuestas", "Adultos avance %"],
    filas: filas.length ? filas : [["Sin grupos"]],
    anchos: [45, 16, 32, 14, 16, 14, 20, 23, 22, 18, 21, 20]
  });
}

function agregarHojaDestinosConsolidado(libro, reporte) {
  const hoja = libro.addWorksheet("Por destino", {
    views: [{ showGridLines: false }]
  });
  aplicarTituloExcel(hoja, "RESULTADOS POR DESTINO", "L");

  const destinos = listaDesdeContenedor(reporte.destinos);
  const filas = destinos.map(item => {
    const base = item.total || item;
    const general = getResumenSegmentoContenedor(base, "general");
    const estudiantes = getResumenSegmentoContenedor(base, "estudiantes");
    const adultos = getResumenSegmentoContenedor(base, "noEstudiantes");

    return [
      cleanText(item.nombre || item.destino || "SIN DESTINO"),
      Number(base.cantidadGrupos || item.cantidadGrupos || 0),
      general.total,
      general.respuestas,
      Number(general.avance.toFixed(1)),
      estudiantes.total,
      estudiantes.respuestas,
      Number(estudiantes.avance.toFixed(1)),
      adultos.total,
      adultos.respuestas,
      Number(adultos.avance.toFixed(1)),
      Number((base.promedio || 0).toFixed?.(2) || 0)
    ];
  });

  agregarTablaExcel({
    hoja,
    filaInicio: 3,
    encabezados: ["Destino", "Grupos", "Nómina", "Respuestas", "Avance %", "Estudiantes nómina", "Estudiantes respuestas", "Estudiantes avance %", "Adultos nómina", "Adultos respuestas", "Adultos avance %", "Promedio"],
    filas: filas.length ? filas : [["Sin destinos"]],
    anchos: [35, 14, 14, 16, 14, 20, 23, 22, 18, 21, 20, 14]
  });
}

function agregarHojaResultadosConsolidado(libro, reporte) {
  const hoja = libro.addWorksheet("Resultados consolidados", {
    views: [{ showGridLines: false }]
  });
  aplicarTituloExcel(hoja, "RESULTADOS CONSOLIDADOS NUMÉRICOS", "Z");

  const total = reporte.total || reporte.resumen || {};
  const filas = getFilasContenedorReporte(total).map(fila => [
    fila.id, fila.categoria, fila.pregunta,
    fila.general.promedio, fila.general.nota1, fila.general.nota2, fila.general.nota3, fila.general.nota4, fila.general.nota5, fila.general.total,
    fila.estudiantes.promedio, fila.estudiantes.nota1, fila.estudiantes.nota2, fila.estudiantes.nota3, fila.estudiantes.nota4, fila.estudiantes.nota5, fila.estudiantes.total,
    fila.adultos.promedio, fila.adultos.nota1, fila.adultos.nota2, fila.adultos.nota3, fila.adultos.nota4, fila.adultos.nota5, fila.adultos.total
  ]);

  agregarTablaExcel({
    hoja,
    filaInicio: 3,
    encabezados: [
      "ID", "Categoría", "Evaluación",
      "General promedio", "General 1", "General 2", "General 3", "General 4", "General 5", "General total",
      "Estudiantes promedio", "Estudiantes 1", "Estudiantes 2", "Estudiantes 3", "Estudiantes 4", "Estudiantes 5", "Estudiantes total",
      "Adultos promedio", "Adultos 1", "Adultos 2", "Adultos 3", "Adultos 4", "Adultos 5", "Adultos total"
    ],
    filas: filas.length ? filas : [["", "", "Sin respuestas"]],
    anchos: [36, 28, 62, ...Array(21).fill(17)]
  });
}

function agregarHojaComentariosConsolidado(libro, reporte) {
  const hoja = libro.addWorksheet("Comentarios consolidados", {
    views: [{ showGridLines: false }]
  });
  aplicarTituloExcel(hoja, "COMENTARIOS CONSOLIDADOS", "C");

  const total = reporte.total || reporte.resumen || {};
  const filas = [];

  function sumar(segmento, bloque = {}) {
    [
      ["Lo mejor del viaje", bloque.positivos],
      ["Oportunidad de mejora", bloque.mejoras],
      ["Comentario general", bloque.generales]
    ].forEach(([tipo, lista]) => {
      (Array.isArray(lista) ? lista : []).forEach(comentario => {
        filas.push([segmento, tipo, cleanText(comentario)]);
      });
    });
  }

  sumar("Estudiantes", total.comentarios?.estudiantes);
  sumar("Adultos y profesores", total.comentarios?.noEstudiantes);

  agregarTablaExcel({
    hoja,
    filaInicio: 3,
    encabezados: ["Segmento", "Tipo", "Comentario"],
    filas: filas.length ? filas : [["", "Sin comentarios", ""]],
    anchos: [28, 30, 100]
  });
}

async function exportarConsolidadoXls() {
  const boton = $("btnExportarConsolidadoXls");

  try {
    verificarLibreriasExportacion();
    if (boton) boton.disabled = true;
    mostrarMensaje("info", "Preparando el reporte general en Excel...");

    const reporte = await cargarReporteConsolidado();
    const libro = new window.ExcelJS.Workbook();
    libro.creator = "Rai Trai";
    libro.created = new Date();

    agregarHojaResumenConsolidado(libro, reporte);
    agregarHojaGruposConsolidado(libro, reporte);
    agregarHojaDestinosConsolidado(libro, reporte);
    agregarHojaResultadosConsolidado(libro, reporte);
    agregarHojaComentariosConsolidado(libro, reporte);

    await guardarLibroExcel(
      libro,
      `reporte_general_encuestas_${new Date().toISOString().slice(0, 10)}.xlsx`
    );

    mostrarMensaje("ok", "El Excel general fue descargado correctamente.");
  } catch (error) {
    console.error("[ENCUESTAS][XLS_CONSOLIDADO]", error);
    mostrarMensaje("error", error.message || "No fue posible generar el Excel general.");
  } finally {
    if (boton) boton.disabled = false;
  }
}

function pdfColor(doc, color) {
  doc.setTextColor(...color);
}

function dibujarCabeceraPdf(doc, titulo, subtitulo = "") {
  const ancho = doc.internal.pageSize.getWidth();
  doc.setFillColor(32, 41, 87);
  doc.rect(0, 0, ancho, 26, "F");
  doc.setFillColor(244, 196, 0);
  doc.rect(0, 26, ancho, 2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(titulo, 14, 12);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(subtitulo, 14, 20);
}

function dibujarTarjetaPdf(doc, x, y, ancho, titulo, valor, color = [32, 41, 87]) {
  doc.setFillColor(248, 249, 252);
  doc.setDrawColor(213, 219, 234);
  doc.roundedRect(x, y, ancho, 23, 2, 2, "FD");
  doc.setTextColor(102, 112, 133);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.text(String(titulo).toUpperCase(), x + 4, y + 7);
  doc.setTextColor(...color);
  doc.setFontSize(15);
  doc.text(String(valor), x + 4, y + 17);
}

function puntosEstrella(cx, cy, radioExterior, radioInterior) {
  const puntos = [];

  for (let indice = 0; indice < 10; indice++) {
    const radio = indice % 2 === 0 ? radioExterior : radioInterior;
    const angulo = -Math.PI / 2 + indice * Math.PI / 5;
    puntos.push([
      cx + Math.cos(angulo) * radio,
      cy + Math.sin(angulo) * radio
    ]);
  }

  return puntos;
}

function dibujarEstrellaPdf(doc, cx, cy, radio, rellena) {
  const puntos = puntosEstrella(cx, cy, radio, radio * 0.45);
  const lineas = [];

  for (let indice = 1; indice < puntos.length; indice++) {
    lineas.push([
      puntos[indice][0] - puntos[indice - 1][0],
      puntos[indice][1] - puntos[indice - 1][1]
    ]);
  }

  lineas.push([
    puntos[0][0] - puntos[puntos.length - 1][0],
    puntos[0][1] - puntos[puntos.length - 1][1]
  ]);

  doc.setDrawColor(217, 173, 0);
  doc.setFillColor(rellena ? 244 : 255, rellena ? 196 : 255, rellena ? 0 : 255);
  doc.lines(lineas, puntos[0][0], puntos[0][1], [1, 1], rellena ? "FD" : "S", true);
}

function dibujarPromedioEstrellasPdf(doc, x, y, promedio, etiqueta) {
  const valor = Number(promedio || 0);
  doc.setTextColor(32, 41, 87);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text(etiqueta, x, y);

  for (let indice = 0; indice < 5; indice++) {
    dibujarEstrellaPdf(doc, x + 4 + indice * 7, y + 8, 2.7, valor >= indice + 0.5);
  }

  doc.setFontSize(11);
  doc.text(valor ? valor.toFixed(2) : "—", x + 39, y + 10);
}

function dibujarGraficoBarrasPdf(doc, { x, y, ancho, alto, titulo, items }) {
  doc.setTextColor(32, 41, 87);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text(titulo, x, y);

  const lista = (items || []).slice(0, 8);
  const maximo = Math.max(1, ...lista.map(item => Number(item.valor || 0)));
  const altoFila = Math.max(8, (alto - 8) / Math.max(1, lista.length));

  lista.forEach((item, indice) => {
    const filaY = y + 7 + indice * altoFila;
    const etiqueta = cleanText(item.etiqueta).slice(0, 28);
    const valor = Number(item.valor || 0);
    const anchoBarra = (ancho - 55) * valor / maximo;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(70, 70, 75);
    doc.text(etiqueta, x, filaY + 3, { maxWidth: 48 });
    doc.setFillColor(233, 238, 249);
    doc.roundedRect(x + 50, filaY, ancho - 55, 4, 1, 1, "F");
    doc.setFillColor(86, 109, 168);
    doc.roundedRect(x + 50, filaY, Math.max(0.6, anchoBarra), 4, 1, 1, "F");
    doc.setTextColor(32, 41, 87);
    doc.text(String(valor), x + ancho - 1, filaY + 3.2, { align: "right" });
  });
}

function promedioPorCategoria(filas, campo = "general") {
  const mapa = new Map();

  filas.forEach(fila => {
    const datos = fila[campo] || {};
    if (!Number(datos.total || 0)) return;

    const actual = mapa.get(fila.categoria) || { suma: 0, total: 0 };
    actual.suma += Number(datos.suma || 0);
    actual.total += Number(datos.total || 0);
    mapa.set(fila.categoria, actual);
  });

  return [...mapa.entries()].map(([etiqueta, valor]) => ({
    etiqueta,
    valor: valor.total ? Number((valor.suma / valor.total).toFixed(2)) : 0
  }));
}

function agregarPiePaginasPdf(doc) {
  const paginas = doc.getNumberOfPages();
  const alto = doc.internal.pageSize.getHeight();
  const ancho = doc.internal.pageSize.getWidth();

  for (let pagina = 1; pagina <= paginas; pagina++) {
    doc.setPage(pagina);
    doc.setDrawColor(213, 219, 234);
    doc.line(14, alto - 11, ancho - 14, alto - 11);
    doc.setTextColor(102, 112, 133);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.text("Encuesta anónima de viaje · Rai Trai", 14, alto - 6);
    doc.text(`Página ${pagina} de ${paginas}`, ancho - 14, alto - 6, { align: "right" });
  }
}

exportarResultadosPdf = async function exportarResultadosPdfV2() {
  try {
    const jsPDF = window.jspdf?.jsPDF;
    if (!jsPDF) throw new Error("No se cargó la librería de PDF.");

    mostrarModalMensaje("info", "Preparando informe PDF visual...");

    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const datos = getDatosEncabezadoExportacion();
    const filas = getFilasComparativasResultados();
    const general = getParticipacionPorSegmentoExportacion("general");
    const estudiantes = getParticipacionPorSegmentoExportacion("estudiantes");
    const adultos = getParticipacionPorSegmentoExportacion("noEstudiantes");

    dibujarCabeceraPdf(
      doc,
      "RESULTADOS DE ENCUESTA DE VIAJE",
      `${datos.grupo} · Negocio ${datos.negocio || "—"} · ${datos.destino || "—"}`
    );

    dibujarTarjetaPdf(doc, 14, 34, 48, "Nómina", general.total);
    dibujarTarjetaPdf(doc, 66, 34, 48, "Respondieron", general.respondieron, [49, 132, 85]);
    dibujarTarjetaPdf(doc, 118, 34, 48, "Pendientes", general.pendientes, [198, 40, 40]);
    dibujarTarjetaPdf(doc, 170, 34, 48, "Avance", `${general.porcentaje}%`, [86, 109, 168]);
    dibujarTarjetaPdf(doc, 222, 34, 61, "Período", `${datos.fechaInicio} – ${datos.fechaFin}`);

    const generalViaje = filas.find(fila => fila.preguntaId === "general:viaje") || {};
    dibujarPromedioEstrellasPdf(doc, 16, 69, generalViaje.general?.promedio, "RESULTADO GENERAL");
    dibujarPromedioEstrellasPdf(doc, 106, 69, generalViaje.estudiantes?.promedio, "ESTUDIANTES");
    dibujarPromedioEstrellasPdf(doc, 196, 69, generalViaje.adultos?.promedio, "ADULTOS Y PROFESORES");

    dibujarGraficoBarrasPdf(doc, {
      x: 14,
      y: 94,
      ancho: 128,
      alto: 72,
      titulo: "PROMEDIO GENERAL POR CATEGORÍA",
      items: promedioPorCategoria(filas, "general")
    });

    dibujarGraficoBarrasPdf(doc, {
      x: 154,
      y: 94,
      ancho: 129,
      alto: 72,
      titulo: "PARTICIPACIÓN POR SEGMENTO",
      items: [
        { etiqueta: "Estudiantes", valor: estudiantes.respondieron },
        { etiqueta: "Adultos y profesores", valor: adultos.respondieron },
        { etiqueta: "Pendientes", valor: general.pendientes }
      ]
    });

    doc.addPage();
    dibujarCabeceraPdf(doc, "DETALLE COMPARATIVO", `${datos.grupo} · resultados expresados de 1 a 5 estrellas`);
    doc.autoTable({
      startY: 35,
      head: [["Categoría", "Evaluación", "General", "Resp.", "Estudiantes", "Resp.", "Adultos y profesores", "Resp."]],
      body: filas.length
        ? filas.map(fila => [
            fila.categoria,
            fila.pregunta,
            fila.general.total ? fila.general.promedio.toFixed(2) : "—",
            fila.general.total,
            fila.estudiantes.total ? fila.estudiantes.promedio.toFixed(2) : "—",
            fila.estudiantes.total,
            fila.adultos.total ? fila.adultos.promedio.toFixed(2) : "—",
            fila.adultos.total
          ])
        : [["", "Sin respuestas", "", "", "", "", "", ""]],
      theme: "grid",
      styles: { fontSize: 7.2, cellPadding: 2.2, overflow: "linebreak" },
      headStyles: { fillColor: [32, 41, 87], textColor: 255, halign: "center" },
      alternateRowStyles: { fillColor: [244, 246, 251] },
      columnStyles: {
        0: { cellWidth: 32 },
        1: { cellWidth: 91 },
        2: { halign: "center" }, 3: { halign: "center" },
        4: { halign: "center" }, 5: { halign: "center" },
        6: { halign: "center" }, 7: { halign: "center" }
      },
      margin: { left: 14, right: 14 }
    });

    const comentarios = getComentariosComparativosExportacion();
    doc.addPage();
    dibujarCabeceraPdf(doc, "COMENTARIOS ANÓNIMOS", `${datos.grupo} · separados por tipo de pasajero`);
    let y = 36;
    y = agregarComentariosPdf(doc, "LO MEJOR · ESTUDIANTES", comentarios.estudiantes.positivos, y);
    y = agregarComentariosPdf(doc, "LO MEJOR · ADULTOS Y PROFESORES", comentarios.adultos.positivos, y);
    y = agregarComentariosPdf(doc, "OPORTUNIDADES DE MEJORA · ESTUDIANTES", comentarios.estudiantes.mejoras, y);
    agregarComentariosPdf(doc, "OPORTUNIDADES DE MEJORA · ADULTOS Y PROFESORES", comentarios.adultos.mejoras, y);

    agregarPiePaginasPdf(doc);
    doc.save(getNombreArchivoResultados("pdf"));
    mostrarModalMensaje("ok", "El informe PDF visual fue descargado correctamente.");
  } catch (error) {
    console.error("[ENCUESTAS][EXPORTAR_PDF_V2]", error);
    mostrarModalMensaje("error", error.message || "No fue posible generar el PDF.");
  }
};

async function exportarConsolidadoPdf() {
  const boton = $("btnExportarConsolidadoPdf");

  try {
    const jsPDF = window.jspdf?.jsPDF;
    if (!jsPDF) throw new Error("No se cargó la librería de PDF.");
    if (boton) boton.disabled = true;
    mostrarMensaje("info", "Preparando el reporte general en PDF...");

    const reporte = await cargarReporteConsolidado();
    const total = reporte.total || reporte.resumen || {};
    const filas = getFilasContenedorReporte(total);
    const general = getResumenSegmentoContenedor(total, "general");
    const estudiantes = getResumenSegmentoContenedor(total, "estudiantes");
    const adultos = getResumenSegmentoContenedor(total, "noEstudiantes");
    const grupos = listaDesdeContenedor(reporte.grupos);
    const destinos = listaDesdeContenedor(reporte.destinos);
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

    const filtrosTexto = Object.entries(getFiltrosReporteConsolidado())
      .filter(([, valor]) => valor)
      .map(([clave, valor]) => `${clave}: ${valor}`)
      .join(" · ") || "Todos los grupos y destinos visibles";

    dibujarCabeceraPdf(doc, "REPORTE GENERAL DE ENCUESTAS", filtrosTexto);
    dibujarTarjetaPdf(doc, 14, 34, 48, "Grupos", Number(total.cantidadGrupos || grupos.length || 0));
    dibujarTarjetaPdf(doc, 66, 34, 48, "Nómina", general.total);
    dibujarTarjetaPdf(doc, 118, 34, 48, "Respuestas", general.respuestas, [49, 132, 85]);
    dibujarTarjetaPdf(doc, 170, 34, 48, "Pendientes", general.pendientes, [198, 40, 40]);
    dibujarTarjetaPdf(doc, 222, 34, 61, "Avance", `${Number(general.avance).toFixed(1)}%`, [86, 109, 168]);

    dibujarGraficoBarrasPdf(doc, {
      x: 14,
      y: 68,
      ancho: 128,
      alto: 90,
      titulo: "PROMEDIO POR CATEGORÍA",
      items: promedioPorCategoria(filas, "general")
    });

    dibujarGraficoBarrasPdf(doc, {
      x: 154,
      y: 68,
      ancho: 129,
      alto: 90,
      titulo: "RESPUESTAS POR DESTINO",
      items: destinos.map(item => ({
        etiqueta: cleanText(item.nombre || item.destino || "SIN DESTINO"),
        valor: Number((item.total || item).respuestas || 0)
      })).sort((a, b) => b.valor - a.valor)
    });

    doc.setTextColor(32, 41, 87);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(
      `Estudiantes: ${estudiantes.respuestas}/${estudiantes.total} · Adultos y profesores: ${adultos.respuestas}/${adultos.total}`,
      14,
      180
    );

    doc.addPage();
    dibujarCabeceraPdf(doc, "RESULTADOS POR GRUPO", "Comparación de participación según los filtros aplicados");
    doc.autoTable({
      startY: 35,
      head: [["Grupo", "Destino", "Nómina", "Respuestas", "Avance", "Estudiantes", "Adultos y profesores"]],
      body: grupos.length
        ? grupos.map(grupo => {
            const base = grupo.total || grupo;
            const g = getResumenSegmentoContenedor(base, "general");
            const e = getResumenSegmentoContenedor(base, "estudiantes");
            const a = getResumenSegmentoContenedor(base, "noEstudiantes");
            return [
              nombreGrupoReporte(grupo),
              destinoGrupoReporte(grupo),
              g.total,
              g.respuestas,
              `${Number(g.avance).toFixed(1)}%`,
              `${e.respuestas}/${e.total}`,
              `${a.respuestas}/${a.total}`
            ];
          })
        : [["Sin grupos", "", "", "", "", "", ""]],
      theme: "grid",
      styles: { fontSize: 7.5, cellPadding: 2.3, overflow: "linebreak" },
      headStyles: { fillColor: [32, 41, 87], textColor: 255, halign: "center" },
      alternateRowStyles: { fillColor: [244, 246, 251] },
      columnStyles: { 0: { cellWidth: 75 }, 1: { cellWidth: 45 } },
      margin: { left: 14, right: 14 }
    });

    doc.addPage();
    dibujarCabeceraPdf(doc, "DETALLE CONSOLIDADO", "Resultados generales, estudiantes y adultos/profesores");
    doc.autoTable({
      startY: 35,
      head: [["Categoría", "Evaluación", "General", "Resp.", "Estudiantes", "Resp.", "Adultos", "Resp."]],
      body: filas.length
        ? filas.map(fila => [
            fila.categoria,
            fila.pregunta,
            fila.general.total ? fila.general.promedio.toFixed(2) : "—",
            fila.general.total,
            fila.estudiantes.total ? fila.estudiantes.promedio.toFixed(2) : "—",
            fila.estudiantes.total,
            fila.adultos.total ? fila.adultos.promedio.toFixed(2) : "—",
            fila.adultos.total
          ])
        : [["", "Sin respuestas", "", "", "", "", "", ""]],
      theme: "grid",
      styles: { fontSize: 7.2, cellPadding: 2.2, overflow: "linebreak" },
      headStyles: { fillColor: [32, 41, 87], textColor: 255, halign: "center" },
      alternateRowStyles: { fillColor: [244, 246, 251] },
      columnStyles: { 0: { cellWidth: 34 }, 1: { cellWidth: 92 } },
      margin: { left: 14, right: 14 }
    });

    agregarPiePaginasPdf(doc);
    doc.save(`reporte_general_encuestas_${new Date().toISOString().slice(0, 10)}.pdf`);
    mostrarMensaje("ok", "El PDF general fue descargado correctamente.");
  } catch (error) {
    console.error("[ENCUESTAS][PDF_CONSOLIDADO]", error);
    mostrarMensaje("error", error.message || "No fue posible generar el PDF general.");
  } finally {
    if (boton) boton.disabled = false;
  }
}


function resultadoCelda(
  label,
  value
) {
  return `
    <div class="enc-result-value">
      <strong>
        ${Number(value || 0)}
      </strong>

      <span>
        ${escapeHtml(label)}
      </span>
    </div>
  `;
}

function renderComentarios(
  containerId,
  comentarios
) {
  const container =
    $(containerId);

  const lista =
    Array.isArray(comentarios)
      ? comentarios.filter(Boolean)
      : [];

  if (!lista.length) {
    container.className =
      "enc-empty";

    container.textContent =
      "Sin comentarios.";

    return;
  }

  container.className = "";

  container.innerHTML =
    lista.map(
      comentario => `
        <div class="enc-comment">
          ${escapeHtml(comentario)}
        </div>
      `
    ).join("");
}

/* =========================================================
   PESTAÑAS Y MODALES
========================================================= */

function activarPanel(nombre) {
  document
    .querySelectorAll(".enc-tab")
    .forEach(tab => {
      tab.classList.toggle(
        "active",
        tab.dataset.panel === nombre
      );
    });

  document
    .querySelectorAll(".enc-panel")
    .forEach(panel => {
      panel.classList.toggle(
        "active",
        panel.id ===
        `panel-${nombre}`
      );
    });

  if (
    nombre === "seguimiento"
  ) {
    renderSeguimiento();
  }

  if (
    nombre === "resultados"
  ) {
    renderResultados();
  }
}

function cerrarModalEncuesta() {
  modalEncuesta
    .classList.remove("open");

  modalEncuesta
    .setAttribute(
      "aria-hidden",
      "true"
    );
}

/* =========================================================
   CONFIGURACIÓN GLOBAL
========================================================= */

async function abrirConfigGlobal() {
  modalConfigGlobal
    .classList.add("open");

  modalConfigGlobal
    .setAttribute(
      "aria-hidden",
      "false"
    );

  await renderConfigGlobal();
}

function cerrarConfigGlobal() {
  modalConfigGlobal
    .classList.remove("open");

  modalConfigGlobal
    .setAttribute(
      "aria-hidden",
      "true"
    );
}

async function getReglasNivelActual() {
  const nivel =
    $("configNivel").value;

  if (nivel === "global") {
    const snap =
      await getDocs(
        collection(
          db,
          "encuestas_config",
          "global",
          "actividades"
        )
      );

    return snap.docs.map(d => ({
      id: d.id,
      nivel: "global",
      ...d.data()
    }));
  }

  const destino =
    $("configDestino").value;

  if (!destino) {
    return [];
  }

  const snap =
    await getDocs(
      collection(
        db,
        "encuestas_config_destinos",
        slug(destino),
        "actividades"
      )
    );

  return snap.docs.map(d => ({
    id: d.id,
    nivel: "destino",
    destino,
    ...d.data()
  }));
}

async function renderConfigGlobal() {
  const tbody =
    $("tbodyConfigGlobal");

  const buscarTexto =
    normalizarTexto(
      $("configBuscarActividad")
        .value
    );

  const reglas =
    (await getReglasNivelActual())
      .filter(
        item =>
          !buscarTexto ||
          normalizarTexto(
            item.nombre
          ).includes(buscarTexto)
      )
      .sort(
        (a, b) =>
          cleanText(a.nombre)
            .localeCompare(
              cleanText(b.nombre),
              "es"
            )
      );

  if (!reglas.length) {
    tbody.innerHTML = `
      <tr>
        <td
          colspan="5"
          class="enc-empty"
        >
          No existen reglas configuradas para esta selección.
        </td>
      </tr>
    `;

    return;
  }

  tbody.innerHTML =
    reglas.map(item => `
      <tr>

        <td>
          <strong>
            ${escapeHtml(item.nombre)}
          </strong>
        </td>

        <td>
          ${escapeHtml(item.destino || "Todos")}
        </td>

        <td>
          ${escapeHtml(estadoModalidadLabel(item.modalidad))}
        </td>

        <td>
          ${escapeHtml(item.actualizadoEn || "—")}
        </td>

        <td class="right">
          <button
            type="button"
            class="enc-btn secondary small btnEditarRegla"
            data-id="${escapeHtml(item.id)}"
          >
            Editar
          </button>
        </td>

      </tr>
    `).join("");

  tbody
    .querySelectorAll(
      ".btnEditarRegla"
    )
    .forEach(button => {
      button.addEventListener(
        "click",
        async () => {
          const regla =
            reglas.find(
              item =>
                item.id ===
                button.dataset.id
            );

          if (regla) {
            await editarRegla(
              regla
            );
          }
        }
      );
    });
}

function estadoModalidadLabel(value) {
  return {
    obligatoria: "Obligatoria",
    aleatoria: "Aleatoria",
    excluida: "Excluida"
  }[value] || value;
}

async function nuevaRegla() {
  const nombre =
    prompt(
      "Nombre exacto de la actividad:"
    );

  if (!cleanText(nombre)) {
    return;
  }

  const modalidad =
    prompt(
      "Escribe: obligatoria, aleatoria o excluida"
    );

  const valor =
    normalizarTexto(
      modalidad
    );

  if (
    ![
      "obligatoria",
      "aleatoria",
      "excluida"
    ].includes(valor)
  ) {
    alert(
      "La modalidad no es válida."
    );

    return;
  }

  await guardarReglaManual(
    cleanText(nombre),
    valor
  );

  await renderConfigGlobal();
}

async function editarRegla(regla) {
  const modalidad =
    prompt(
      "Nueva modalidad: obligatoria, aleatoria o excluida",
      regla.modalidad
    );

  const valor =
    normalizarTexto(
      modalidad
    );

  if (
    ![
      "obligatoria",
      "aleatoria",
      "excluida"
    ].includes(valor)
  ) {
    return;
  }

  await guardarReglaManual(
    regla.nombre,
    valor
  );

  await renderConfigGlobal();
}

async function guardarReglaManual(
  nombre,
  modalidad
) {
  const nivel =
    $("configNivel").value;

  let referencia = null;
  let destino = "";

  if (nivel === "global") {
    referencia =
      doc(
        db,
        "encuestas_config",
        "global",
        "actividades",
        slug(nombre)
      );
  } else {
    destino =
      $("configDestino").value;

    if (!destino) {
      alert(
        "Selecciona un destino."
      );

      return;
    }

    referencia =
      doc(
        db,
        "encuestas_config_destinos",
        slug(destino),
        "actividades",
        slug(nombre)
      );
  }

  await setDoc(
    referencia,
    {
      nombre,
      modalidad,
      destino,
      actualizadoEn:
        new Date().toISOString()
    },
    {
      merge: true
    }
  );
}

/* =========================================================
   EVENTOS
========================================================= */

function conectarEventos() {
  $("btnBuscar")
    ?.addEventListener(
      "click",
      buscar
    );

  $("btnActualizar")
    ?.addEventListener(
      "click",
      async () => {
        await cargarDatosBase();
        buscar();
      }
    );

  $("btnLimpiar")
    ?.addEventListener(
      "click",
      () => {
        [
          "fGrupo",
          "fCodigo",
          "fAno",
          "fDestino",
          "fEstado",
          "fFechaInicio"
        ].forEach(id => {
          if ($(id)) {
            $(id).value = "";
          }
        });

        buscar();
      }
    );

  [
    "fGrupo",
    "fCodigo"
  ].forEach(id => {
    $(id)?.addEventListener(
      "keyup",
      event => {
        if (
          event.key === "Enter"
        ) {
          buscar();
        }
      }
    );
  });

  document
    .querySelectorAll(".enc-tab")
    .forEach(tab => {
      tab.addEventListener(
        "click",
        () => {
          activarPanel(
            tab.dataset.panel
          );
        }
      );
    });

  $("btnCerrarModalEncuesta")
    ?.addEventListener(
      "click",
      cerrarModalEncuesta
    );

  $("btnCerrarModalAbajo")
    ?.addEventListener(
      "click",
      cerrarModalEncuesta
    );

  modalEncuesta
    ?.addEventListener(
      "click",
      event => {
        if (
          event.target ===
          modalEncuesta
        ) {
          cerrarModalEncuesta();
        }
      }
    );

  $("btnGuardarBorrador")
    ?.addEventListener(
      "click",
      guardarBorrador
    );

  $("btnPublicarEncuesta")
    ?.addEventListener(
      "click",
      publicarEncuesta
    );

  $("btnGuardarCambios")
    ?.addEventListener(
      "click",
      guardarCambiosEncuesta
    );

  $("btnReiniciarEncuesta")
    ?.addEventListener(
      "click",
      reiniciarEncuesta
    );

  $("btnCerrarEncuesta")
    ?.addEventListener(
      "click",
      () =>
        cambiarEstado(
          "cerrada"
        )
    );

  $("btnReabrirEncuesta")
    ?.addEventListener(
      "click",
      () =>
        cambiarEstado(
          "activa"
        )
    );

  $("btnCopiarEnlace")
    ?.addEventListener(
      "click",
      async () => {
        const enlace =
          $("enlaceEncuesta").value;

        if (!enlace) return;

        await navigator
          .clipboard
          .writeText(enlace);

        mostrarModalMensaje(
          "ok",
          "Enlace copiado."
        );
      }
    );

  $("btnAbrirEnlace")
    ?.addEventListener(
      "click",
      () => {
        const enlace =
          $("enlaceEncuesta").value;

        if (enlace) {
          window.open(
            enlace,
            "_blank",
            "noopener"
          );
        }
      }
    );

  document
    .querySelector(
      "#panel-configuracion input#cantidadAleatorias"
    )
    ?.addEventListener(
      "input",
      actualizarResumenPreguntas
    );

  $("btnAplicarAleatoriaTodas")
    ?.addEventListener(
      "click",
      () => {
        state.actividades =
          state.actividades.map(
            item =>
              item.modalidad ===
                "sin_configurar" &&
              !item.omitidaAutomaticamente
                ? {
                    ...item,
        
                    modalidad:
                      "aleatoria",
        
                    origenRegla:
                      "grupo",
        
                    guardarEn:
                      "grupo"
                  }
                : item
          );
        
        renderActividades();
        actualizarResumenPreguntas();
      }
    );

  $("filtroSeguimiento")
    ?.addEventListener(
      "change",
      renderSeguimiento
    );

  $("btnExportarResultadosXls")
    ?.addEventListener(
      "click",
      exportarResultadosXls
    );

  $("btnExportarResultadosPdf")
    ?.addEventListener(
      "click",
      exportarResultadosPdf
    );

  $("btnExportarConsolidadoXls")
    ?.addEventListener(
      "click",
      exportarConsolidadoXls
    );

  $("btnExportarConsolidadoPdf")
    ?.addEventListener(
      "click",
      exportarConsolidadoPdf
    );

  $("btnConfigGlobal")
    ?.addEventListener(
      "click",
      abrirConfigGlobal
    );

  $("btnCerrarConfigGlobal")
    ?.addEventListener(
      "click",
      cerrarConfigGlobal
    );

  $("btnCerrarConfigGlobalAbajo")
    ?.addEventListener(
      "click",
      cerrarConfigGlobal
    );

  modalConfigGlobal
    ?.addEventListener(
      "click",
      event => {
        if (
          event.target ===
          modalConfigGlobal
        ) {
          cerrarConfigGlobal();
        }
      }
    );

  $("configNivel")
    ?.addEventListener(
      "change",
      async () => {
        const esDestino =
          $("configNivel").value ===
          "destino";

        $("configDestinoWrap")
          .classList.toggle(
            "hidden",
            !esDestino
          );

        await renderConfigGlobal();
      }
    );

  $("configDestino")
    ?.addEventListener(
      "change",
      renderConfigGlobal
    );

  $("configBuscarActividad")
    ?.addEventListener(
      "input",
      renderConfigGlobal
    );

  $("btnNuevaRegla")
    ?.addEventListener(
      "click",
      nuevaRegla
    );

  $("modalidadCoordinadorPendiente")
    ?.addEventListener(
      "change",
      event => {
        state
          .modalidadCoordinadorPendiente =
          normalizarModalidadServicio(
            event.target.value
          );

        actualizarResumenPreguntas();
      }
    );

  $("modalidadAsistenciaMedica")
    ?.addEventListener(
      "change",
      event => {
        state.asistenciaMedica = {
          modalidad:
            normalizarModalidadServicio(
              event.target.value
            )
        };

        actualizarResumenPreguntas();
      }
    );
    document
    .querySelectorAll(
      "[data-segmento-resultados]"
    )
    .forEach(
      button => {
        button.addEventListener(
          "click",
          () => {
            const segmento =
              cleanText(
                button.dataset
                  .segmentoResultados
              );

            if (
              ![
                "general",
                "estudiantes",
                "noEstudiantes"
              ].includes(
                segmento
              )
            ) {
              return;
            }

            state.segmentoResultados =
              segmento;

            renderResultados();
          }
        );
      }
    );
}

/* =========================================================
   INICIO
========================================================= */

async function init() {
  try {
    conectarEventos();

    await cargarDatosBase();

    /*
      Dejamos el año actual seleccionado si existe.
    */
    const anoActual =
      String(
        new Date().getFullYear()
      );

    const selectAno =
      $("fAno");

    if (
      selectAno &&
      [...selectAno.options]
        .some(
          option =>
            option.value ===
            anoActual
        )
    ) {
      selectAno.value =
        anoActual;
    }

    buscar();

  } catch (error) {
    console.error(error);

    progressError(error);

    mostrarMensaje(
      "error",
      error.message ||
      "No fue posible iniciar Gestión de Encuestas."
    );
  }
}

document.addEventListener(
  "DOMContentLoaded",
  () => {
    init();
  }
);
