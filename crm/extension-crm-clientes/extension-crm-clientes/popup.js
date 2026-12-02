// Formulario para guardar un post en el Ideador. Se usa de dos formas:
//   - popup de la extensión (toma el link de la pestaña activa)
//   - ?embebido=1&url=…  dentro del panel que abre el botón de Instagram

const params = new URLSearchParams(location.search);
const EMBEBIDO = params.has('embebido');
const $ = (id) => document.getElementById(id);

// Los que más se usan van como botones; el resto, en "Otro…".
const FORMATOS_PRINCIPALES = ['Narrativo', 'Broll Texto', 'Carrusel', 'Clip/s Paisaje'];
// Por nombre, tal como está en el CRM (sin importar tildes ni mayúsculas).
const ANGULOS_PRINCIPALES = ['Paisaje', 'Itinerario', 'Peru no es solo Machupichu', 'Trekking'];

let formatoElegido = '';
let existentes = new Map(); // codigo -> idea ya guardada
let existentesHook = new Map(); // codigo -> hook ya guardado (es otra ficha del mismo post)
const esHook = () => $('es-hook').checked;
const guardadas = () => (esHook() ? existentesHook : existentes);
let vista = null;           // lo que devolvió /api/ig-datos para el link actual
let pedidoVista = 0;

// --- Comunicación con la página de Instagram (solo embebido) ---------------

function avisarPadre(msg) {
  if (!EMBEBIDO) return;
  const origen = location.ancestorOrigins?.[0] || '*';
  window.parent.postMessage({ crmExt: true, ...msg }, origen);
}

function cerrar() {
  if (EMBEBIDO) avisarPadre({ tipo: 'cerrar' });
  else window.close();
}

// --- Estado de conexión ----------------------------------------------------

function mostrarSinConexion(con) {
  $('form').hidden = true;
  $('sin-conexion').hidden = false;
  $('conexion').textContent = 'Sin conectar';
  $('conexion').classList.add('off');
  $('conexion').title = con?.crmNombre ? `Antes conectada a: ${con.crmNombre}` : 'Sin conectar';
}

function mostrarConexion(con) {
  const nombre = con.crmNombre || con.crmUrl;
  $('conexion').textContent = nombre;
  $('conexion').classList.remove('off');
  $('conexion').title = `Conectada a: ${nombre}`;
  if (con.avisoCambio) {
    $('aviso').textContent = `Cambió la conexión: antes estaba en ${con.avisoCambio}.`;
    $('aviso').hidden = false;
    chrome.storage.local.remove('avisoCambio');
  }
}

function manejarError(e) {
  if (e?.sinConexion) return leerConexion().then(mostrarSinConexion);
  $('estado').textContent = e?.message || 'No se pudo guardar';
  $('estado').className = 'estado error';
}

// --- Campos ----------------------------------------------------------------

function opcion(valor, texto) {
  const o = document.createElement('option');
  o.value = valor;
  o.textContent = texto;
  return o;
}

function chip(valor, texto, on) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip' + (on ? ' on' : '');
  b.dataset.valor = valor;
  b.textContent = texto;
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  return b;
}

// --- Formato ---------------------------------------------------------------

// Una idea puede servir en más de un formato: van juntos en `formato`, separados por coma.
const listaFormatos = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
function alternarFormato(f) {
  if (!f) return;
  const l = listaFormatos(formatoElegido);
  formatoElegido = (l.includes(f) ? l.filter((x) => x !== f) : [...l, f]).join(',');
}

function pintarFormatos() {
  const elegidos = listaFormatos(formatoElegido);
  // Los elegidos que no son principales (de "Otro…" o viejos) quedan como botones marcados.
  const botones = [...FORMATOS_PRINCIPALES, ...elegidos.filter((f) => !FORMATOS_PRINCIPALES.includes(f))];
  $('formato-chips').replaceChildren(...botones.map((f) => chip(f, f, elegidos.includes(f))));
  const sel = $('formato-otro');
  const otros = FORMATOS.filter((f) => !botones.includes(f));
  sel.replaceChildren(opcion('', 'Otro…'), ...otros.map((f) => opcion(f, f)));
  sel.value = '';
  sel.classList.remove('on');
}

$('formato-chips').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  alternarFormato(b.dataset.valor); // tocarlo de nuevo lo saca
  pintarFormatos();
});
$('formato-otro').addEventListener('change', () => {
  alternarFormato($('formato-otro').value);
  pintarFormatos();
});

// --- Ángulos ---------------------------------------------------------------
// La lista termina con "+ Nuevo ángulo…": un cliente nuevo arranca sin
// ángulos y los va creando desde acá (POST /api/angulos).

const NUEVO_ANGULO = '__nuevo';
let angulosActivos = [];
// Una idea puede tener varios ángulos: ids (texto) en el orden en que se tocaron.
let angulosElegidos = [];

const sinTildes = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('es').trim();
const anguloPorId = (id) => angulosActivos.find((a) => String(a.id) === String(id));
// Los principales se buscan por nombre en los ángulos de este CRM; si alguno no existe, no aparece.
const angulosPrincipales = () => ANGULOS_PRINCIPALES.map((n) => angulosActivos.find((a) => sinTildes(a.nombre) === sinTildes(n))).filter(Boolean);

// `sumar`: id de un ángulo recién creado, que se agrega a los elegidos.
async function cargarAngulos(sumar) {
  angulosActivos = (await apiCrm('/api/angulos')).filter((a) => a.activo === undefined || Number(a.activo) === 1);
  if (sumar != null && !angulosElegidos.includes(String(sumar))) angulosElegidos.push(String(sumar));
  angulosElegidos = angulosElegidos.filter((id) => anguloPorId(id));
  pintarAngulos();
}

function alternarAngulo(id) {
  id = String(id);
  angulosElegidos = angulosElegidos.includes(id) ? angulosElegidos.filter((x) => x !== id) : [...angulosElegidos, id];
}

function pintarAngulos() {
  const principales = angulosPrincipales();
  // Los elegidos que no son principales (de "Otro…") quedan como botones marcados.
  const extra = angulosElegidos.map(anguloPorId).filter((a) => a && !principales.includes(a));
  $('angulo-chips').replaceChildren(...[...principales, ...extra].map((a) => chip(a.id, a.nombre, angulosElegidos.includes(String(a.id)))));
  const b = $('angulo-otro');
  b.textContent = angulosActivos.length ? 'Otro…' : 'Elegí o creá uno…';
  b.classList.remove('on');
}

$('angulo-chips').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  alternarAngulo(b.dataset.valor); // tocarlo de nuevo lo saca
  pintarAngulos();
});

// --- Desplegable de ángulos con buscador -----------------------------------

let activo = -1; // índice resaltado con las flechas

function opcionesFiltradas() {
  const q = sinTildes($('angulo-buscar').value);
  return angulosActivos.filter((a) => !q || sinTildes(a.nombre).includes(q) || sinTildes(a.categoria).includes(q));
}

function itemLista(clase, texto, valor) {
  const li = document.createElement('li');
  li.className = clase;
  li.textContent = texto;
  if (valor !== undefined) {
    li.setAttribute('role', 'option');
    li.dataset.valor = valor;
    const on = angulosElegidos.includes(String(valor));
    li.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) li.textContent = '✓ ' + texto;
  } else {
    li.setAttribute('role', 'presentation');
  }
  return li;
}

function pintarLista() {
  const filtrados = opcionesFiltradas();
  const items = [];
  const categorias = new Set([...CATEGORIAS_ANGULO, ...filtrados.map((a) => a.categoria || 'Otros')]);
  for (const cat of categorias) {
    const delGrupo = filtrados.filter((a) => (a.categoria || 'Otros') === cat);
    if (!delGrupo.length) continue;
    items.push(itemLista('grupo', cat));
    for (const a of delGrupo) items.push(itemLista('op', a.nombre, String(a.id)));
  }
  if (!filtrados.length) items.push(itemLista('vacio-op', 'No hay ángulos con ese nombre.'));
  const q = $('angulo-buscar').value.trim();
  items.push(itemLista('op nuevo-op', q ? `+ Crear "${q}"` : '+ Nuevo ángulo…', NUEVO_ANGULO));
  $('angulo-lista').replaceChildren(...items);
  activo = Math.min(Math.max(activo, 0), $('angulo-lista').querySelectorAll('.op').length - 1);
  marcarActivo();
}

function marcarActivo() {
  const ops = [...$('angulo-lista').querySelectorAll('.op')];
  ops.forEach((li, i) => li.classList.toggle('activo', i === activo));
  ops[activo]?.scrollIntoView({ block: 'nearest' });
}

function abrirCombo() {
  $('angulo-pop').hidden = false;
  $('angulo-otro').setAttribute('aria-expanded', 'true');
  $('angulo-buscar').value = '';
  activo = 0;
  pintarLista();
  $('angulo-buscar').focus();
}

function cerrarCombo() {
  $('angulo-pop').hidden = true;
  $('angulo-otro').setAttribute('aria-expanded', 'false');
}

// Marcar o desmarcar desde la lista no la cierra: se pueden tildar varios
// seguidos. Se cierra con Escape o tocando afuera.
function elegirDeLista(valor) {
  const q = $('angulo-buscar').value.trim();
  if (valor === NUEVO_ANGULO) { cerrarCombo(); return abrirNuevoAngulo(q); }
  alternarAngulo(valor);
  pintarAngulos();
  pintarLista();
  $('angulo-buscar').focus();
}

$('angulo-otro').addEventListener('click', () => ($('angulo-pop').hidden ? abrirCombo() : cerrarCombo()));
$('angulo-buscar').addEventListener('input', () => { activo = 0; pintarLista(); });
$('angulo-buscar').addEventListener('keydown', (e) => {
  const ops = [...$('angulo-lista').querySelectorAll('.op')];
  if (e.key === 'ArrowDown') { e.preventDefault(); activo = Math.min(activo + 1, ops.length - 1); marcarActivo(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); activo = Math.max(activo - 1, 0); marcarActivo(); }
  else if (e.key === 'Enter') { e.preventDefault(); if (ops[activo]) elegirDeLista(ops[activo].dataset.valor); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrarCombo(); $('angulo-otro').focus(); }
});
$('angulo-lista').addEventListener('mousedown', (e) => e.preventDefault()); // que el buscador no pierda el foco
$('angulo-lista').addEventListener('click', (e) => {
  const li = e.target.closest('.op');
  if (li) elegirDeLista(li.dataset.valor);
});
document.addEventListener('click', (e) => {
  if (!$('angulo-pop').hidden && !e.target.closest('#angulo-pop, #angulo-otro')) cerrarCombo();
});

function abrirNuevoAngulo(nombre = '') {
  $('nuevo-angulo').hidden = false;
  $('nuevo-estado').textContent = '';
  $('nuevo-nombre').value = nombre;
  $('nuevo-nombre').focus();
}

function cerrarNuevoAngulo() {
  $('nuevo-angulo').hidden = true;
  $('nuevo-nombre').value = '';
  $('nuevo-estado').textContent = '';
}

const mismoNombre = (a, b) => a.trim().toLocaleLowerCase('es') === b.trim().toLocaleLowerCase('es');

async function agregarAngulo() {
  const nombre = $('nuevo-nombre').value.trim();
  if (!nombre) {
    $('nuevo-estado').textContent = 'Escribí el nombre del ángulo.';
    $('nuevo-nombre').focus();
    return;
  }
  $('nuevo-agregar').disabled = true;
  try {
    const existente = angulosActivos.find((a) => mismoNombre(a.nombre, nombre));
    if (existente) {
      await cargarAngulos(existente.id);
    } else {
      try {
        const { id } = await apiCrm('/api/angulos', { method: 'POST', body: { nombre, categoria: $('nuevo-categoria').value } });
        await cargarAngulos(id);
      } catch (e) {
        // Ya existe (quizás inactivo o creado desde otra pestaña): se elige ese.
        if (e.status !== 409) throw e;
        await cargarAngulos();
        const igual = angulosActivos.find((a) => mismoNombre(a.nombre, nombre));
        if (!igual) throw new Error('Ya existe un ángulo con ese nombre, pero está desactivado en el CRM.');
        await cargarAngulos(igual.id);
      }
    }
    cerrarNuevoAngulo();
  } catch (e) {
    if (e.sinConexion) return manejarError(e);
    $('nuevo-estado').textContent = e.message || 'No se pudo agregar el ángulo.';
  } finally {
    $('nuevo-agregar').disabled = false;
  }
}

$('nuevo-agregar').addEventListener('click', agregarAngulo);
$('nuevo-cancelar').addEventListener('click', cerrarNuevoAngulo);
$('nuevo-nombre').addEventListener('input', () => { $('nuevo-estado').textContent = ''; });
// Enter en el nombre agrega el ángulo en vez de guardar la idea.
$('nuevo-nombre').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); agregarAngulo(); }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrarNuevoAngulo(); }
});
for (const c of CATEGORIAS_ANGULO) $('nuevo-categoria').append(opcion(c, c));

async function cargarExistentes() {
  const ideas = (await apiCrm('/api/ideas')).filter((i) => i.codigo && i.tipo !== 'audio');
  existentes = new Map(ideas.filter((i) => i.tipo !== 'hook').map((i) => [i.codigo, i]));
  existentesHook = new Map(ideas.filter((i) => i.tipo === 'hook').map((i) => [i.codigo, i]));
}

// Por defecto se guarda una idea. Tildando "hook" se guarda aparte, en la
// sección Hooks del CRM, con el mismo formulario (formato, ángulo, aplicación).
function pintarModo() {
  const hook = esHook();
  $('guardar').textContent = hook ? 'Guardar hook' : 'Guardar';
  const codigo = codigoIg($('url').value);
  $('ya-guardada').textContent = hook ? 'Ya está como hook. Al guardar se actualiza.' : 'Ya está en el ideador. Al guardar se actualiza.';
  $('ya-guardada').hidden = !(codigo && guardadas().has(codigo));
  if (codigo && guardadas().has(codigo)) precargar(guardadas().get(codigo));
}
$('es-hook').addEventListener('change', pintarModo);

// Si el post ya estaba, el formulario arranca con lo que tiene en el CRM.
function precargar(idea) {
  formatoElegido = idea?.formato || '';
  pintarFormatos();
  angulosElegidos = (idea?.angulo_ids || []).map(String).filter((id) => anguloPorId(id));
  pintarAngulos();
  $('aplicacion').value = idea?.aplicacion || '';
}

// --- Vista previa ----------------------------------------------------------

function numero(n) {
  return n == null ? null : Number(n).toLocaleString('es-AR');
}

async function actualizarVista() {
  const codigo = codigoIg($('url').value);
  const pedido = ++pedidoVista;
  vista = null;
  $('ya-guardada').hidden = !(codigo && guardadas().has(codigo));
  if (!codigo) { $('vista').hidden = true; return; }

  if (guardadas().has(codigo)) precargar(guardadas().get(codigo));
  $('vista').hidden = false;
  $('vista').classList.add('cargando');
  $('vista-img').removeAttribute('src');
  $('vista-creador').textContent = 'Cargando vista previa…';
  $('vista-metricas').textContent = '';
  $('vista-caption').textContent = '';

  // Portada (y números de respaldo) del CRM; números exactos y views de la
  // pestaña de Instagram, con la sesión de quien usa la extensión.
  let datos = null;
  const [delCrm, deSesion] = await Promise.all([
    apiCrm('/api/ig-datos', { method: 'POST', body: { url: $('url').value } }).catch((e) => (e.sinConexion ? e : null)),
    datosDeSesion(codigo),
  ]);
  if (delCrm instanceof Error) return manejarError(delCrm);
  if (pedido !== pedidoVista) return; // cambió el link mientras esperaba
  datos = delCrm;
  if (deSesion) {
    datos = { ...(datos || {}), ok: true };
    for (const k of ['views', 'likes', 'comentarios']) if (deSesion[k] != null) datos[k] = deSesion[k];
    if (deSesion.creador) datos.creador = deSesion.creador;
    if (deSesion.caption) datos.caption = deSesion.caption;
  }

  $('vista').classList.remove('cargando');
  if (!datos?.ok) {
    $('vista-creador').textContent = 'Sin vista previa';
    $('vista-caption').textContent = 'Instagram no devolvió datos de este post. Se puede guardar igual.';
    return;
  }
  vista = datos;
  if (datos.image) $('vista-img').src = datos.image;
  $('vista-creador').textContent = datos.creador ? `@${datos.creador}` : 'Post de Instagram';
  $('vista-metricas').textContent = [
    datos.views != null && `${numero(datos.views)} views`,
    datos.likes != null && `${numero(datos.likes)} me gusta`,
    datos.comentarios != null && `${numero(datos.comentarios)} comentarios`,
  ].filter(Boolean).join(' · ');
  $('vista-caption').textContent = datos.caption || '';
}

// Le pide los números del post a la pestaña de Instagram activa (instagram.js).
// Si la pestaña no es de Instagram o no hay sesión, null: quedan los del CRM.
async function datosDeSesion(codigo) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return null;
    const r = await chrome.tabs.sendMessage(tab.id, { tipo: 'datos-ig', codigo });
    return r?.ok ? r.datos : null;
  } catch { return null; }
}

let esperaUrl;
$('url').addEventListener('input', () => {
  clearTimeout(esperaUrl);
  esperaUrl = setTimeout(actualizarVista, 400);
});

// --- Guardar ---------------------------------------------------------------

function urlCanonica(url) {
  const codigo = codigoIg(url);
  const tipo = /\/reels?\//.test(url) ? 'reel' : 'p';
  return `https://www.instagram.com/${tipo}/${codigo}/`;
}

async function guardarPortada(idea) {
  const m = vista?.image?.match(/^data:([^;,]+);base64,(.+)$/);
  if (!m || idea.foto_v) return true;
  try {
    await apiCrm(`/api/foto-idea/${idea.id}`, { method: 'POST', body: { mime: m[1], data: m[2] } });
    return true;
  } catch (e) {
    if (e.sinConexion) throw e;
    return false;
  }
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = $('url').value.trim();
  const codigo = codigoIg(url);
  if (!codigo) {
    $('estado').textContent = 'Pegá un link de un post o reel de Instagram.';
    $('estado').className = 'estado error';
    return;
  }

  $('guardar').disabled = true;
  $('estado').textContent = 'Guardando…';
  $('estado').className = 'estado';
  try {
    const hook = esHook();
    const idea = await apiCrm('/api/ideas', {
      method: 'POST',
      body: {
        url: urlCanonica(url),
        tipo: hook ? 'hook' : 'post',
        formato: formatoElegido,
        angulo_ids: angulosElegidos.map(Number).filter(Boolean),
        // La lista va completa (arranca con los que ya tenía): reemplaza, así
        // sacar un ángulo acá también lo saca en el CRM.
        angulos_completos: true,
        aplicacion: $('aplicacion').value.trim(),
        caption: vista?.caption || undefined,
        creador: vista?.creador || undefined,
        views: vista?.views ?? undefined,
        likes: vista?.likes ?? undefined,
        comentarios: vista?.comentarios ?? undefined,
        origen: 'extension',
      },
    });
    const conPortada = await guardarPortada(idea);
    guardadas().set(codigo, idea);
    $('ya-guardada').hidden = false;
    $('estado').textContent = (hook
      ? (idea.actualizada ? 'Hook actualizado' : 'Hook guardado')
      : (idea.actualizada ? 'Actualizada en el ideador' : 'Guardada en el ideador'))
      + (conPortada ? '' : ' (sin portada)');
    $('estado').className = 'estado ok';
    // El content script de Instagram escucha esto para marcar el botón.
    // (un hook no marca el botón: el botón dice si el post está como idea)
    if (!hook) {
      chrome.storage.local.set({ ultimaGuardada: { codigo, t: Date.now() } });
      avisarPadre({ tipo: 'guardada', codigo });
    }
    if (EMBEBIDO) setTimeout(cerrar, 1400);
  } catch (err) {
    manejarError(err);
  } finally {
    $('guardar').disabled = false;
  }
});

// --- Números de todas las ideas ---------------------------------------------
// El trabajo lo hace el background (sigue aunque se cierre el popup); acá solo
// se muestra cómo va y se arranca o se frena.

function hace(ts) {
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
}

function pintarAct(a) {
  const texto = $('act-texto'), btn = $('act-btn');
  // Si el background se cortó (se cerró Chrome), el estado queda en
  // "corriendo" sin moverse: pasado un rato se ofrece seguir.
  const cortado = a?.estado === 'corriendo' && Date.now() - a.ts > 3 * 60 * 1000;
  if (!a) {
    texto.textContent = 'Trae views, likes y comentarios exactos de todas las ideas, con tu sesión de Instagram. Va despacio (un post cada 5-8 s); podés cerrar esto y frenarlo cuando quieras.';
    btn.textContent = 'Actualizar números';
  } else if (a.estado === 'corriendo' && !cortado) {
    texto.textContent = a.total
      ? `Actualizando ${a.hechas} de ${a.total}${a.sinDatos ? ` · ${a.sinDatos} sin datos` : ''}. Dejá Chrome abierto.`
      : (a.mensaje || 'Preparando…');
    btn.textContent = 'Frenar';
  } else if (a.estado === 'listo') {
    texto.textContent = a.mensaje || `Listo ${hace(a.ts)}: ${a.ok} actualizadas${a.sinDatos ? `, ${a.sinDatos} sin datos (borradas o privadas)` : ''}.`;
    btn.textContent = 'Actualizar de nuevo';
  } else {
    const avance = a.total ? ` Van ${a.hechas} de ${a.total}.` : '';
    texto.textContent = (cortado ? 'Se cortó (¿se cerró Chrome?).' : a.mensaje || 'Frenado.') + avance;
    btn.textContent = 'Seguir';
  }
  btn.dataset.accion = a?.estado === 'corriendo' && !cortado ? 'frenar' : 'iniciar';
  btn.disabled = false;
}

$('act-btn').addEventListener('click', async () => {
  const btn = $('act-btn');
  btn.disabled = true;
  if (btn.dataset.accion === 'frenar') {
    await chrome.runtime.sendMessage({ tipo: 'act-ideas-frenar' });
    return;
  }
  // Si estás en una pestaña de Instagram, usa esa; si no, abre una aparte.
  let tabId;
  try { [{ id: tabId }] = await chrome.tabs.query({ active: true, currentWindow: true }); } catch {}
  await chrome.runtime.sendMessage({ tipo: 'act-ideas-iniciar', tabId });
});

chrome.storage.onChanged.addListener((cambios, area) => {
  if (area === 'local' && cambios.actIdeas) pintarAct(cambios.actIdeas.newValue);
});

// --- Arranque --------------------------------------------------------------

async function urlInicial() {
  if (params.get('url')) return params.get('url');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return codigoIg(tab?.url) ? tab.url : '';
  } catch { return ''; }
}

$('cerrar').addEventListener('click', cerrar);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && EMBEBIDO) cerrar(); });
$('conexion').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

(async function iniciar() {
  if (EMBEBIDO) {
    document.body.classList.add('embebido');
    $('cerrar').hidden = false;
  }
  const con = await leerConexion();
  aplicarPaleta(document.documentElement, con.colores);
  if (!con.crmToken) return mostrarSinConexion(con);

  mostrarConexion(con);
  $('form').hidden = false;
  $('act').hidden = false;
  chrome.storage.local.get('actIdeas').then(({ actIdeas }) => pintarAct(actIdeas));
  pintarFormatos();
  $('url').value = await urlInicial();

  try {
    await Promise.all([cargarAngulos(), cargarExistentes()]);
  } catch (e) {
    return manejarError(e);
  }
  actualizarVista();
})();
