// Contenido de Luna Llena para el celular (contenido-4c1f6a.html).
// Mismas APIs y mismo token que el panel: lo que se cambia acá se ve en la compu.
// Reglas copiadas del panel (panel-4c1f6a.html) para que den igual:
//   - semana de una pieza = pzSemanaInfo(fecha).labelSemana
//   - idea -> pieza = pzCrearDesdeIdea; pieza -> Ideas = pzVolverAIdeas
//   - etiqueta sugerida = pzEtiquetaSugerida
//   - Filtro = rvMarcar / rvGuardar
(function () {
'use strict';

/* ================= constantes ================= */
const ESTADOS = ['En planificador', 'Definido', 'Guionando', 'Guionado', 'Editando', 'Editado', 'Subido'];
const FORMATOS = ['Narrativo', 'Broll Texto', 'Clip/s Paisaje', 'Carrusel', 'Foto con copy', 'Versus Victor H', 'Animado Clasico', 'Animado talking'];
const LUGARES = ['Destino 1', 'Destino 2', 'Destino 3', 'Destino 4', 'Destino 5', 'Destino 6', 'Destino 7', 'Destino 8', 'Destino 9', 'Destino 10'];
const CATEGORIAS = ['Problema', 'Solución', 'Producto', 'Otros'];
const RELEVANCIAS = ['Baja', 'Media', 'Alta', 'Muy alta'];
const FORMATOS_ANGULO = ['Reel', 'Historias', 'Carrusel'];
const TEMA_SIN_ASOCIAR = '(importado, sin clasificar)';
const ID_TIPOS_APARTE = ['audio', 'hook', 'sin_insp'];
const SECCIONES_IDEAS = [['post', 'Ideas'], ['hook', 'Hooks'], ['audio', 'Audios'], ['sin_insp', 'Sin inspiración']];
const USOS = [['todas', 'Todas'], ['usar', 'Para usar'], ['usado', 'Usadas'], ['sin', 'Sin usar'], ['plan', 'En planificador']];
const ID_FMT_NO_VIDEO = ['Carrusel', 'Foto con copy'];
const RV_FORMATOS = ['Narrativo', 'Broll Texto', 'Carrusel', 'Clip/s Paisaje'];
const RV_ANGULOS = ['Paisaje', 'Itinerario', 'Peru no es solo Machupichu', 'Trekking'];
const HS_TIPOS = [['gancho', 'Gancho'], ['contexto', 'Contexto'], ['valor', 'Valor'], ['prueba', 'Prueba'], ['cta', 'CTA']];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DIAS_LARGO = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

const ICO = {
  mas: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  atras: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  izq: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  der: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
  arriba: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15l-6-6-6 6"/></svg>',
  abajo: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  puntos: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>',
  filtro: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M7 12h10M10 17h4"/></svg>',
  buscar: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/></svg>',
  basura: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  copiar: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  nota: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  ojo: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
};

/* ================= utilidades ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const numAbrev = (n) => { n = Number(n) || 0; if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.0', '') + 'M'; if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace('.0', '') + 'K'; return String(n); };
const fmtFecha = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const lunesDe = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return fmtFecha(d); };
const hoyISO = () => fmtFecha(new Date());
const soloFecha = (v) => String(v || '').slice(0, 10);
const fechaCorta = (iso) => { if (!iso) return ''; const d = new Date(soloFecha(iso) + 'T12:00:00'); return `${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`; };
const esLink = (v) => /^https?:\/\/\S+$/i.test(String(v || '').trim());
const codigoIg = (url) => String(url || '').match(/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]+)/)?.[1] || null;
const idFormatos = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
const toggleEn = (cur, f) => { const l = idFormatos(cur); return (l.includes(f) ? l.filter((x) => x !== f) : [...l, f]).join(','); };

function semanaInfo(fechaStr) {
  const d = new Date(soloFecha(fechaStr) + 'T12:00:00');
  const lunes = lunesDe(d);
  const lunesPrimera = lunesDe(new Date(d.getFullYear(), d.getMonth(), 1));
  const n = Math.round((lunes - lunesPrimera) / (7 * 86400000)) + 1;
  const mes = MESES[d.getMonth()][0].toUpperCase() + MESES[d.getMonth()].slice(1);
  return { n, labelSemana: `Semana ${n} de ${mes}`, labelMes: `${mes} ${d.getFullYear()}`, claveMes: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` };
}
const estVar = (e) => `var(--est-${Math.max(0, ESTADOS.indexOf(e))})`;
const catVar = (c) => ({ 'Problema': 'var(--cat-problema)', 'Solución': 'var(--cat-solucion)', 'Producto': 'var(--cat-producto)' }[c] || 'var(--cat-otros)');

function guardarLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function leerLS(k, def) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? def : v; } catch (e) { return def; } }

/* ================= tema ================= */
function aplicarTema() {
  const t = localStorage.getItem('crm_tema');
  const oscuro = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = oscuro ? 'dark' : 'light';
}
aplicarTema();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', aplicarTema);

/* ================= API ================= */
const token = () => localStorage.getItem('crm_token') || '';
async function api(ruta, opt = {}) {
  const r = await fetch(ruta, { ...opt, headers: { 'content-type': 'application/json', 'x-crm-token': token(), ...(opt.headers || {}) } });
  if (r.status === 401) { mostrarLogin(); throw new Error('unauthorized'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}
const post = (ruta, body) => api(ruta, { method: 'POST', body: JSON.stringify(body || {}) });
const patch = (ruta, body) => api(ruta, { method: 'PATCH', body: JSON.stringify(body || {}) });
const del = (ruta) => api(ruta, { method: 'DELETE' });
const fallo = (e, txt) => { if (e.message !== 'unauthorized') toast(txt + ': ' + e.message, { error: true }); };

/* ================= estado ================= */
const S = {
  piezas: [], ideas: [], historias: [], angulos: [], recursos: [], vistas: [],
  rv: null, rvConteo: {},
  cargado: { piezas: false, ideas: false, historias: false, angulos: false },
};
const UI = {
  tab: leerLS('ct_tab', 'piezas'),
  pz: leerLS('ct_pz', { modo: 'dia', per: 'semana', lunes: null, mes: null, formato: '', lugar: '', angulo: '' }),
  diaSel: null,
  kbCol: 0,
  id: leerLS('ct_id', { tipo: 'post', uso: 'todas', q: '', formato: '', angulo: '', orden: 'recientes', vista: null }),
  idMostrar: 40,
  rvPaso: 'descarte',
  rvDraft: { formato: '', angulo: '', aplicacion: '', hook: false },
  rvUltimo: null,
  angCat: '',
};
if (!UI.pz.lunes) UI.pz.lunes = fmtFecha(lunesDe(new Date()));
if (!UI.pz.mes) UI.pz.mes = hoyISO().slice(0, 7);
// Al abrir la app, arranca en la semana de hoy (el filtro de formato/lugar se recuerda).
UI.pz.lunes = fmtFecha(lunesDe(new Date()));
UI.pz.mes = hoyISO().slice(0, 7);

const angulo = (id) => S.angulos.find((a) => a.id === Number(id));
const piezaDeIdea = (i) => (i.pieza_id ? S.piezas.find((p) => p.id === i.pieza_id) : null);

async function cargar(que) {
  const tareas = [];
  if (que.includes('piezas')) tareas.push(api('/api/piezas').then((r) => { S.piezas = r; S.cargado.piezas = true; }));
  if (que.includes('ideas')) tareas.push(api('/api/ideas').then((r) => { S.ideas = r; S.cargado.ideas = true; }));
  if (que.includes('historias')) tareas.push(api('/api/historias').then((r) => { S.historias = r; S.cargado.historias = true; }));
  if (que.includes('angulos')) tareas.push(api('/api/angulos').then((r) => { S.angulos = r; S.cargado.angulos = true; }));
  if (que.includes('recursos')) tareas.push(api('/api/recursos').then((r) => { S.recursos = r; }).catch(() => {}));
  if (que.includes('vistas')) tareas.push(api('/api/ideas-vistas').then((r) => { S.vistas = r; }).catch(() => {}));
  if (que.includes('rv')) tareas.push(api('/api/revisar').then((r) => { S.rv = r.cola; S.rvConteo = r.conteo || {}; }));
  await Promise.all(tareas);
}

/* ================= toast ================= */
let toastT = null;
function toast(txt, { error = false, accion = null, ms = 3200 } = {}) {
  const t = $('#toast');
  t.querySelector('span').textContent = txt;
  t.classList.toggle('error', !!error);
  const b = t.querySelector('button');
  b.hidden = !accion;
  if (accion) { b.textContent = accion.label; b.onclick = () => { t.classList.remove('ver'); accion.fn(); }; }
  t.classList.add('ver');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('ver'), accion ? 5500 : ms);
}

async function copiar(txt, que = 'Copiado') {
  try { await navigator.clipboard.writeText(txt); toast(que + '.'); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(que + '.'); } catch (e2) { toast('No se pudo copiar.', { error: true }); }
    ta.remove();
  }
}

/* ================= navegación atrás (Android / gesto) ================= */
// Cada ficha u hoja abierta suma una entrada al historial: el gesto de "atrás"
// cierra lo de arriba en vez de salir de la app.
const pila = [];
function apilar(cerrar) { pila.push(cerrar); history.pushState({ capa: pila.length }, ''); }
// Cierra la capa de arriba y espera a que el historial la saque, así lo que se
// abra después no se cruza con el "atrás" pendiente.
const esperando = [];
function cerrarArriba() { return new Promise((r) => { esperando.push(r); history.back(); }); }
window.addEventListener('popstate', () => { const c = pila.pop(); if (c) c(); const r = esperando.shift(); if (r) r(); });

/* ================= hojas desde abajo ================= */
function hoja({ titulo = '', html = '', items = null, alAbrir = null, alCerrar = null }) {
  const fondo = document.createElement('div'); fondo.className = 'hoja-fondo';
  const h = document.createElement('div'); h.className = 'hoja'; h.setAttribute('role', 'dialog');
  let cuerpo = html;
  if (items) {
    cuerpo = items.map((it, i) => {
      if (it.grupo) return `<div class="grupo">${esc(it.grupo)}</div>`;
      if (it.sep) return '<div class="sep"></div>';
      return `<button type="button" class="op ${it.sel ? 'sel' : ''} ${it.rojo ? 'rojo' : ''}" data-i="${i}" ${it.color ? `style="--est:${it.color}"` : ''}>${it.color ? '<span class="dot"></span>' : ''}<span>${esc(it.texto)}</span>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</button>`;
    }).join('');
  }
  h.innerHTML = `<div class="tirador"></div>${titulo ? `<h3>${esc(titulo)}</h3>` : ''}<div class="hoja-c">${cuerpo}</div>`;
  document.body.append(fondo, h);
  requestAnimationFrame(() => { fondo.classList.add('abierta'); h.classList.add('abierta'); });
  let cerrada = false;
  const quitar = () => {
    if (cerrada) return; cerrada = true;
    fondo.classList.remove('abierta'); h.classList.remove('abierta');
    setTimeout(() => { fondo.remove(); h.remove(); }, 260);
    if (alCerrar) alCerrar();
  };
  apilar(quitar);
  const cerrar = () => (cerrada ? Promise.resolve() : cerrarArriba());
  fondo.addEventListener('click', () => cerrar());
  // Deslizar la hoja hacia abajo la cierra.
  let y0 = null;
  h.querySelector('.tirador').addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  h.addEventListener('touchmove', (e) => { if (y0 != null && e.touches[0].clientY - y0 > 70) { y0 = null; cerrar(); } }, { passive: true });
  if (items) $$('.op[data-i]', h).forEach((b) => b.addEventListener('click', async () => { const it = items[Number(b.dataset.i)]; await cerrar(); if (it.fn) it.fn(); }));
  if (alAbrir) alAbrir(h, cerrar);
  return { el: h, cerrar };
}

function confirmar(texto, siTexto = 'Eliminar') {
  return new Promise((res) => {
    let si = false;
    hoja({ titulo: texto, items: [{ texto: siTexto, rojo: true, fn: () => {} }, { texto: 'Cancelar', fn: () => {} }],
      alAbrir: (h) => { $('.op[data-i="0"]', h).addEventListener('click', () => { si = true; }, true); },
      alCerrar: () => setTimeout(() => res(si), 0) });
  });
}

/* ================= ficha a pantalla completa ================= */
let fichaActual = null;
function abrirFicha({ titulo, cuerpo, pie = '', menu = null, alCerrar = null, sucia = null }) {
  const f = document.createElement('section'); f.className = 'ficha'; f.setAttribute('role', 'dialog');
  f.innerHTML = `<div class="ficha-top">
      <button type="button" class="ib" data-a="atras" aria-label="Volver">${ICO.atras}</button>
      <h2>${esc(titulo)}</h2>
      ${menu ? `<button type="button" class="ib" data-a="menu" aria-label="Más opciones">${ICO.puntos}</button>` : ''}
    </div>
    <div class="ficha-c">${cuerpo}</div>
    ${pie ? `<div class="ficha-pie">${pie}</div>` : ''}`;
  document.body.appendChild(f);
  requestAnimationFrame(() => f.classList.add('abierta'));
  const anterior = fichaActual;
  fichaActual = f;
  let cerrada = false;
  const quitar = () => {
    if (cerrada) return; cerrada = true;
    f.classList.remove('abierta');
    setTimeout(() => f.remove(), 280);
    fichaActual = anterior;
    if (alCerrar) alCerrar();
  };
  apilar(quitar);
  const cerrar = async (forzar = false) => {
    if (!forzar && sucia && sucia() && !(await confirmar('Hay cambios sin guardar', 'Salir sin guardar'))) return;
    if (!cerrada) await cerrarArriba();
  };
  f.querySelector('[data-a="atras"]').addEventListener('click', () => cerrar());
  if (menu) f.querySelector('[data-a="menu"]').addEventListener('click', () => hoja({ items: menu() }));
  autoAlto(f);
  return { el: f, cerrar };
}

// Textareas que crecen con el texto.
function autoAlto(host) {
  $$('textarea', host).forEach((t) => {
    const ajustar = () => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
    t.addEventListener('input', ajustar);
    requestAnimationFrame(ajustar);
  });
}

/* ================= login ================= */
function mostrarLogin() {
  if ($('.login')) return;
  const d = document.createElement('div'); d.className = 'login';
  d.innerHTML = `<h1>Contenido</h1>
    <p>Luna Llena · Planificador, ideas, filtro, historias y ángulos.<br>Entrá con el mismo token del CRM.</p>
    <input type="password" id="lg-token" placeholder="Token del CRM" autocomplete="current-password">
    <div class="err" id="lg-err"></div>
    <button type="button" class="btn ancho" id="lg-btn">Entrar</button>`;
  document.body.appendChild(d);
  const entrar = async () => {
    const v = $('#lg-token').value.trim(); if (!v) return;
    const r = await fetch('/api/angulos', { headers: { 'x-crm-token': v } });
    if (r.status === 401) { $('#lg-err').textContent = 'Ese token no entra.'; return; }
    localStorage.setItem('crm_token', v);
    d.remove();
    arrancar();
  };
  $('#lg-btn').addEventListener('click', entrar);
  $('#lg-token').addEventListener('keydown', (e) => { if (e.key === 'Enter') entrar(); });
}

/* ================= pestañas ================= */
function irTab(t) {
  UI.tab = t; guardarLS('ct_tab', t);
  $$('#tabs button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.tab === t)));
  $('#vista').scrollTop = 0;
  render();
}
$$('#tabs button').forEach((b) => b.addEventListener('click', () => { if (UI.tab === b.dataset.tab) { $('#vista').scrollTo({ top: 0, behavior: 'smooth' }); return; } irTab(b.dataset.tab); }));

function render() {
  const t = UI.tab;
  $('#vista').classList.toggle('sin-pad', t === 'piezas' && UI.pz.modo === 'estado');
  if (t === 'piezas') renderPiezas();
  else if (t === 'ideas') renderIdeas();
  else if (t === 'filtro') renderFiltro();
  else if (t === 'historias') renderHistorias();
  else renderAngulos();
  pintarBadgeFiltro();
}
function pintarBadgeFiltro() {
  const n = S.rv ? S.rv.filter((f) => f.estado === 'pendiente' || f.estado === 'pasa').length : 0;
  const b = $('#tab-n-filtro'); b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
}

/* =====================================================================
   PIEZAS
   ===================================================================== */
function pzPeriodo() {
  const f = UI.pz;
  if (f.per === 'todo') return null;
  if (f.per === 'mes') { const [y, m] = f.mes.split('-').map(Number); return { desde: fmtFecha(new Date(y, m - 1, 1)), hasta: fmtFecha(new Date(y, m, 0)) }; }
  return { desde: f.lunes, hasta: sumarDias(f.lunes, 6) };
}
function pzLista({ conSinFecha = false } = {}) {
  const per = pzPeriodo(); const f = UI.pz;
  return S.piezas.filter((p) => {
    if (p.tema === TEMA_SIN_ASOCIAR) return false;
    if (f.formato && p.formato !== f.formato) return false;
    if (f.lugar && p.lugar !== f.lugar) return false;
    if (f.angulo && String(p.angulo_id) !== String(f.angulo)) return false;
    const fe = soloFecha(p.fecha);
    if (!fe) return conSinFecha;
    if (per && (fe < per.desde || fe > per.hasta)) return false;
    return true;
  });
}
const pzSinAsociar = () => S.piezas.filter((p) => p.tema === TEMA_SIN_ASOCIAR).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
const pzFiltrosN = () => ['formato', 'lugar', 'angulo'].filter((k) => UI.pz[k]).length;

function pzTituloPeriodo() {
  const f = UI.pz;
  if (f.per === 'todo') return 'Todas las fechas<small>' + pzLista({ conSinFecha: true }).length + ' piezas</small>';
  if (f.per === 'mes') return esc(semanaInfo(f.mes + '-01').labelMes) + '<small>mes</small>';
  const l = new Date(f.lunes + 'T12:00:00'); const d = new Date(sumarDias(f.lunes, 6) + 'T12:00:00');
  return `${esc(semanaInfo(f.lunes).labelSemana)}<small>${l.getDate()} ${MESES[l.getMonth()].slice(0, 3)} – ${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}</small>`;
}
function pzMover(dir) {
  const f = UI.pz;
  if (dir === 0) { f.lunes = fmtFecha(lunesDe(new Date())); f.mes = hoyISO().slice(0, 7); }
  else if (f.per === 'mes') { const [y, m] = f.mes.split('-').map(Number); const d = new Date(y, m - 1 + dir, 1); f.mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
  else f.lunes = sumarDias(f.lunes, 7 * dir);
  UI.diaSel = null;
  guardarLS('ct_pz', f); renderPiezas(); $('#vista').scrollTop = 0;
}

function pzThumb(p) {
  if (p.foto_v) return `<img src="/api/foto-pieza/${p.id}?v=${p.foto_v}" alt="" loading="lazy">`;
  if (p.drive_miniatura_id) return `<img src="https://drive.google.com/thumbnail?id=${encodeURIComponent(p.drive_miniatura_id)}&sz=w200" alt="" loading="lazy" referrerpolicy="no-referrer">`;
  const code = codigoIg(p.inspiracion);
  const idea = S.ideas.find((i) => i.pieza_id === p.id && i.foto_v) || (code && S.ideas.find((i) => i.codigo === code && i.foto_v));
  if (idea) return `<img src="/api/foto-idea/${idea.id}?v=${idea.foto_v}" alt="" loading="lazy" style="opacity:.75">`;
  return esc((p.formato || 'Sin formato').split(' ')[0]);
}
function pzCardHtml(p, { conFecha = false } = {}) {
  const a = angulo(p.angulo_id);
  const meta = [p.formato ? `<b>${esc(p.formato)}</b>` : '', a ? esc(a.nombre) : '', conFecha && p.fecha ? fechaCorta(p.fecha) : ''].filter(Boolean);
  const nums = p.estado === 'Subido' && (p.views != null || p.comentarios != null)
    ? `<span class="marca-chica">${ICO.ojo}${numAbrev(p.views)} · ${numAbrev(p.comentarios)} com.${p.leads_n ? ' · ' + p.leads_n + ' leads' : ''}</span>` : '';
  return `<div class="card" style="--est:${estVar(p.estado)}" data-pz="${p.id}" role="button" tabindex="0">
    <div class="thumb">${pzThumb(p)}</div>
    <div class="card-c">
      <div class="card-t">${esc(p.tema || 'Sin tema')}</div>
      ${meta.length ? `<div class="card-m">${meta.join('<span>·</span>')}</div>` : ''}
      <div class="card-pie"><button type="button" class="est boton" data-est="${p.id}" style="--est:${estVar(p.estado)}">${esc(p.estado || ESTADOS[0])}</button>${nums}</div>
    </div>
  </div>`;
}

function renderPiezas() {
  const f = UI.pz;
  const top = $('#top');
  const lista = pzLista();
  const semana = f.per === 'semana';
  const conteoDia = {};
  lista.forEach((p) => { const k = soloFecha(p.fecha); conteoDia[k] = (conteoDia[k] || 0) + 1; });
  top.innerHTML = `<div class="top-fila">
      <h1>Piezas</h1>
      <div class="seg mini" id="pz-modo"><button data-m="dia" aria-current="${f.modo === 'dia'}">Día</button><button data-m="estado" aria-current="${f.modo === 'estado'}">Estado</button></div>
      <button type="button" class="top-btn" id="pz-filtros" aria-label="Filtros">${ICO.filtro}${pzFiltrosN() ? '<span class="marca"></span>' : ''}</button>
      <button type="button" class="top-btn mas" id="pz-nueva" aria-label="Nueva pieza">${ICO.mas}</button>
    </div>
    <div class="top-extra">
      <div class="nav-per">
        <button type="button" data-d="-1" aria-label="Anterior" ${f.per === 'todo' ? 'disabled style="opacity:.3"' : ''}>${ICO.izq}</button>
        <button type="button" class="per-t" id="pz-per">${pzTituloPeriodo()}</button>
        <button type="button" data-d="1" aria-label="Siguiente" ${f.per === 'todo' ? 'disabled style="opacity:.3"' : ''}>${ICO.der}</button>
      </div>
      ${semana && f.modo === 'dia' ? `<div class="semana">${[0, 1, 2, 3, 4, 5, 6].map((i) => {
        const iso = sumarDias(f.lunes, i); const d = new Date(iso + 'T12:00:00'); const n = conteoDia[iso] || 0;
        return `<button type="button" data-dia="${iso}" class="${iso === hoyISO() ? 'hoy' : ''} ${UI.diaSel === iso ? 'sel' : ''}"><span>${DIAS[i]}</span><b>${d.getDate()}</b><i>${'<u></u>'.repeat(Math.min(n, 4))}</i></button>`;
      }).join('')}</div>` : ''}
    </div>`;
  $('#pz-nueva').onclick = () => pzNueva(UI.diaSel || (semana && f.lunes <= hoyISO() && hoyISO() <= sumarDias(f.lunes, 6) ? hoyISO() : (semana ? f.lunes : '')));
  $('#pz-filtros').onclick = pzHojaFiltros;
  $('#pz-per').onclick = pzHojaPeriodo;
  $$('.nav-per [data-d]', top).forEach((b) => b.onclick = () => pzMover(Number(b.dataset.d)));
  $$('#pz-modo button', top).forEach((b) => b.onclick = () => { f.modo = b.dataset.m; guardarLS('ct_pz', f); render(); $('#vista').scrollTop = 0; });
  $$('.semana [data-dia]', top).forEach((b) => b.onclick = () => {
    UI.diaSel = b.dataset.dia;
    $$('.semana button', top).forEach((x) => x.classList.toggle('sel', x === b));
    const sec = document.getElementById('dia-' + b.dataset.dia);
    if (sec) $('#vista').scrollTo({ top: sec.offsetTop - 8, behavior: 'smooth' });
  });

  const v = $('#vista');
  if (!S.cargado.piezas) { v.innerHTML = '<div class="cargando">Cargando piezas…</div>'; return; }
  const sueltos = pzSinAsociar();
  const avisoSueltos = sueltos.length ? `<button type="button" class="aviso" id="pz-sueltos"><span><b>${sueltos.length}</b> ${sueltos.length === 1 ? 'posteo de Instagram sin asociar' : 'posteos de Instagram sin asociar'}</span>${ICO.der}</button>` : '';
  const sinFecha = S.piezas.filter((p) => !p.fecha && p.tema !== TEMA_SIN_ASOCIAR && (!f.formato || p.formato === f.formato) && (!f.lugar || p.lugar === f.lugar) && (!f.angulo || String(p.angulo_id) === String(f.angulo)));

  if (f.modo === 'estado') {
    const todas = [...lista, ...sinFecha];
    const cols = ESTADOS.map((e) => ({ e, items: todas.filter((p) => (p.estado || ESTADOS[0]) === e).sort((a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999')) }));
    v.innerHTML = `<div style="padding:0 12px">${avisoSueltos}</div>
      <div class="kb-pista">${cols.map((c, i) => `<i class="${i === UI.kbCol ? 'on' : ''}"></i>`).join('')}</div>
      <div class="kb" id="kb">${cols.map((c) => `<section class="kb-col" style="--est:${estVar(c.e)}">
        <div class="kb-h">${esc(c.e)} <small>${c.items.length}</small></div>
        ${c.items.length ? c.items.map((p) => pzCardHtml(p, { conFecha: true })).join('') : '<div class="dia-vacio">Vacío</div>'}
      </section>`).join('')}</div>`;
    const kb = $('#kb');
    requestAnimationFrame(() => { const c = kb.children[UI.kbCol]; if (c) kb.scrollLeft = c.offsetLeft - 12; });
    kb.addEventListener('scroll', () => {
      const i = Math.round(kb.scrollLeft / (kb.children[0].offsetWidth + 10));
      if (i !== UI.kbCol) { UI.kbCol = i; $$('.kb-pista i').forEach((x, k) => x.classList.toggle('on', k === i)); }
    }, { passive: true });
  } else {
    let html = avisoSueltos;
    if (semana) {
      for (let i = 0; i < 7; i++) {
        const iso = sumarDias(f.lunes, i); const d = new Date(iso + 'T12:00:00');
        const items = lista.filter((p) => soloFecha(p.fecha) === iso);
        html += `<section class="dia" id="dia-${iso}">
          <div class="dia-h ${iso === hoyISO() ? 'hoy' : ''}"><h2>${DIAS_LARGO[i]} ${d.getDate()}</h2><small>${iso === hoyISO() ? 'hoy' : items.length ? items.length + (items.length === 1 ? ' pieza' : ' piezas') : ''}</small>
            <button type="button" class="agregar" data-nueva="${iso}">+ Agregar</button></div>
          ${items.length ? items.map((p) => pzCardHtml(p)).join('') : ''}
        </section>`;
      }
    } else {
      const porDia = {};
      lista.forEach((p) => { (porDia[soloFecha(p.fecha)] = porDia[soloFecha(p.fecha)] || []).push(p); });
      const dias = Object.keys(porDia).sort(f.per === 'todo' ? (a, b) => b.localeCompare(a) : undefined);
      if (!dias.length) html += `<div class="vacio">No hay piezas en este período.</div>`;
      dias.forEach((iso) => {
        const d = new Date(iso + 'T12:00:00');
        html += `<section class="dia" id="dia-${iso}"><div class="dia-h ${iso === hoyISO() ? 'hoy' : ''}"><h2>${DIAS_LARGO[(d.getDay() + 6) % 7]} ${d.getDate()} de ${MESES[d.getMonth()]}</h2><small>${iso === hoyISO() ? 'hoy' : ''}</small></div>${porDia[iso].map((p) => pzCardHtml(p)).join('')}</section>`;
      });
    }
    if (sinFecha.length) html += `<section class="dia" id="dia-sin"><div class="dia-h"><h2>Sin fecha</h2><small>${sinFecha.length}</small></div>${sinFecha.map((p) => pzCardHtml(p)).join('')}</section>`;
    v.innerHTML = html;
    $$('[data-nueva]', v).forEach((b) => b.onclick = () => pzNueva(b.dataset.nueva));
    // Al abrir la semana de hoy, arranca en hoy.
    if (semana && !UI.diaSel && hoyISO() >= f.lunes && hoyISO() <= sumarDias(f.lunes, 6) && v.scrollTop === 0) {
      const sec = document.getElementById('dia-' + hoyISO());
      if (sec && sec.offsetTop > 40) v.scrollTop = sec.offsetTop - 8;
    }
  }
  const s = $('#pz-sueltos'); if (s) s.onclick = pzHojaSueltos;
  $$('[data-pz]', v).forEach((c) => c.addEventListener('click', (e) => { if (e.target.closest('[data-est]')) return; abrirPieza(Number(c.dataset.pz)); }));
  $$('[data-est]', v).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); pzHojaEstado(Number(b.dataset.est)); }));
}

function pzHojaPeriodo() {
  const f = UI.pz;
  hoja({ titulo: 'Ver', items: [
    { texto: 'Semana', sel: f.per === 'semana', fn: () => { f.per = 'semana'; guardarLS('ct_pz', f); render(); } },
    { texto: 'Mes', sel: f.per === 'mes', fn: () => { f.per = 'mes'; guardarLS('ct_pz', f); render(); } },
    { texto: 'Todas las fechas', sel: f.per === 'todo', fn: () => { f.per = 'todo'; guardarLS('ct_pz', f); render(); } },
    { sep: true },
    { texto: 'Ir a hoy', fn: () => { if (f.per === 'todo') f.per = 'semana'; pzMover(0); } },
  ] });
}

function pzHojaFiltros() {
  const f = UI.pz;
  const sel = (id, ops, v, todos) => `<div class="campo"><label for="${id}">${todos}</label><select id="${id}"><option value="">Todos</option>${ops.map(([k, t]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
  hoja({ titulo: 'Filtrar piezas', html: `<div class="pad">
      ${sel('pf-formato', FORMATOS.map((x) => [x, x]), f.formato, 'Formato')}
      ${sel('pf-angulo', S.angulos.map((a) => [a.id, a.nombre]), f.angulo, 'Ángulo')}
      ${sel('pf-lugar', LUGARES.map((x) => [x, x]), f.lugar, 'Lugar')}
      <div style="display:flex;gap:8px"><button type="button" class="btn" id="pf-limpiar">Limpiar</button><button type="button" class="btn pri" id="pf-ok">Aplicar</button></div>
    </div>`, alAbrir: (h, cerrar) => {
      $('#pf-ok', h).onclick = () => { f.formato = $('#pf-formato', h).value; f.angulo = $('#pf-angulo', h).value; f.lugar = $('#pf-lugar', h).value; guardarLS('ct_pz', f); cerrar(); render(); };
      $('#pf-limpiar', h).onclick = () => { f.formato = f.angulo = f.lugar = ''; guardarLS('ct_pz', f); cerrar(); render(); };
    } });
}

function pzHojaEstado(id) {
  const p = S.piezas.find((x) => x.id === id); if (!p) return;
  hoja({ titulo: p.tema || 'Estado', items: [
    ...ESTADOS.map((e) => ({ texto: e, color: estVar(e), sel: (p.estado || ESTADOS[0]) === e, fn: () => pzCambiarEstado(p, e) })),
    { sep: true },
    { texto: 'Volver a Ideas', fn: () => pzVolverAIdeas(p.id) },
  ] });
}
async function pzCambiarEstado(p, e) {
  const antes = p.estado; if (antes === e) return;
  p.estado = e; render();
  try { await patch('/api/piezas/' + p.id, { estado: e }); toast(`«${(p.tema || '').slice(0, 40)}» → ${e}`); }
  catch (er) { p.estado = antes; render(); fallo(er, 'No se pudo cambiar el estado'); }
}

function pzHojaSueltos() {
  const sueltos = pzSinAsociar();
  hoja({ titulo: 'Posteos sin asociar', html: `<p class="pad" style="color:var(--ink-3);margin:0 0 6px;font-size:14px">Tocá uno y elegí a qué pieza corresponde. La pieza toma el link, la fecha y las métricas.</p>` +
    sueltos.map((p) => `<button type="button" class="op" data-s="${p.id}"><span class="thumb" style="width:44px;height:58px">${pzThumb(p)}</span><span>${esc(p.formato || 'Posteo')}<br><small style="margin:0">${fechaCorta(p.fecha)}${p.views != null ? ' · ' + numAbrev(p.views) + ' views' : ''}</small></span></button>`).join(''),
    alAbrir: (h, cerrar) => $$('[data-s]', h).forEach((b) => b.onclick = async () => { await cerrar(); pzElegirDestino(Number(b.dataset.s)); }) });
}
function pzElegirDestino(importadaId) {
  const libres = S.piezas.filter((p) => p.tema !== TEMA_SIN_ASOCIAR && p.estado !== 'Subido' && !p.video_url).sort((a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999'));
  const it = (p) => ({ texto: p.etiqueta_manychat || p.tema, sub: p.fecha ? fechaCorta(p.fecha) : 'sin fecha', fn: () => pzAsociar(importadaId, p.id) });
  const ed = libres.filter((p) => p.estado === 'Editado'); const otras = libres.filter((p) => p.estado !== 'Editado');
  hoja({ titulo: '¿De qué pieza es?', items: [...(ed.length ? [{ grupo: 'Editadas' }, ...ed.map(it)] : []), ...(otras.length ? [{ grupo: 'Otras sin link' }, ...otras.map(it)] : [])] });
}
async function pzAsociar(importada_id, destino_id) {
  try { await post('/api/piezas/asociar', { importada_id, destino_id }); toast('Posteo asociado. La pieza quedó como Subido.'); await cargar(['piezas']); render(); }
  catch (e) { fallo(e, 'No se pudo asociar'); }
}

function etiquetaSugerida(p) {
  if (!p.fecha) return '';
  const f = soloFecha(p.fecha);
  const a = angulo(p.angulo_id);
  const base = `${p.formato === 'Carrusel' ? 'CARRUSEL' : 'REEL'} | ${(a ? a.nombre : 'Sin ángulo').replace(/\//g, '-')} | ${f.slice(8, 10)}-${f.slice(5, 7)}`;
  const usadas = new Set(S.piezas.filter((x) => x.id !== p.id && x.etiqueta_manychat).map((x) => x.etiqueta_manychat));
  let e = base, n = 2; while (usadas.has(e)) e = `${base} ${n++}`;
  return e;
}

function opcionesAngulo(sel) {
  return `<option value="">Sin ángulo</option>` + CATEGORIAS.map((c) => {
    const as = S.angulos.filter((a) => (a.categoria || 'Otros') === c).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return as.length ? `<optgroup label="${c}">${as.map((a) => `<option value="${a.id}" ${String(a.id) === String(sel) ? 'selected' : ''}>${esc(a.nombre)}${a.activo === 0 ? ' (inactivo)' : ''}</option>`).join('')}</optgroup>` : '';
  }).join('');
}
const opciones = (lista, sel, vacio = '—') => `<option value="">${vacio}</option>` + [...new Set([...lista, ...(sel && !lista.includes(sel) ? [sel] : [])])].map((x) => `<option ${x === sel ? 'selected' : ''}>${esc(x)}</option>`).join('');

async function pzNueva(fecha) {
  hoja({ titulo: 'Nueva pieza', html: `<div class="pad">
      <div class="campo"><label for="np-tema">Tema</label><textarea id="np-tema" rows="2" placeholder="De qué va la pieza"></textarea></div>
      <div class="dos"><div class="campo"><label for="np-fecha">Fecha</label><input type="date" id="np-fecha" value="${esc(fecha || '')}"></div>
      <div class="campo"><label for="np-formato">Formato</label><select id="np-formato">${opciones(FORMATOS, '', 'Elegir')}</select></div></div>
      <button type="button" class="btn pri ancho" id="np-ok">Crear y abrir</button>
    </div>`, alAbrir: (h, cerrar) => {
      setTimeout(() => $('#np-tema', h).focus(), 250);
      $('#np-ok', h).onclick = async () => {
        const tema = $('#np-tema', h).value.trim(); if (!tema) { $('#np-tema', h).focus(); return; }
        const fe = $('#np-fecha', h).value;
        try {
          const { id } = await post('/api/piezas', { tema, fecha: fe || null, semana: fe ? semanaInfo(fe).labelSemana : null, formato: $('#np-formato', h).value || null, estado: ESTADOS[0] });
          await cerrar(); await cargar(['piezas']); render(); abrirPieza(id);
        } catch (e) { fallo(e, 'No se pudo crear'); }
      };
    } });
}

/* ---------- ficha de pieza ---------- */
const CAMPOS_PZ = ['tema', 'fecha', 'estado', 'formato', 'lugar', 'angulo_id', 'recurso_id', 'hook', 'descripcion', 'cta', 'drive_url', 'video_url', 'inspiracion', 'diseno_url', 'etiqueta_manychat', 'link_manychat',
  'views', 'alcance', 'likes', 'compartidos', 'seguimientos', 'comentarios', 'guardados', 'tiempo_prom', 'hora_publicacion', 'duracion_seg', 'retencion_3s'];
const NUM_PZ = ['views', 'alcance', 'likes', 'compartidos', 'seguimientos', 'comentarios', 'guardados', 'duracion_seg', 'retencion_3s'];

function abrirPieza(id) {
  const p = S.piezas.find((x) => x.id === id); if (!p) return;
  const leadsN = p.leads_n || 0;
  const etq = p.etiqueta_manychat || etiquetaSugerida(p);
  const linkCampo = (k, lbl, ph) => `<div class="campo"><label for="f-${k}">${lbl}</label><div class="link-fila"><input id="f-${k}" data-k="${k}" type="url" inputmode="url" value="${esc(p[k] || '')}" placeholder="${ph}">${esLink(p[k]) ? `<a href="${esc(p[k])}" target="_blank" rel="noopener">Abrir</a>` : ''}</div></div>`;
  const num = (k, lbl, extra = '') => `<div class="campo"><label for="f-${k}">${lbl}</label><input id="f-${k}" data-k="${k}" type="number" inputmode="decimal" value="${p[k] ?? ''}" ${extra}></div>`;
  const hero = p.video_url && p.foto_v
    ? `<a class="hero" href="${esc(p.video_url)}" target="_blank" rel="noopener"><img src="/api/foto-pieza/${p.id}?v=${p.foto_v}" alt=""><span>Ver en Instagram ↗</span></a>`
    : p.drive_miniatura_id ? `<a class="hero" ${esLink(p.drive_url) ? `href="${esc(p.drive_url)}" target="_blank" rel="noopener"` : ''}><img src="https://drive.google.com/thumbnail?id=${encodeURIComponent(p.drive_miniatura_id)}&sz=w800" alt="" referrerpolicy="no-referrer">${esLink(p.drive_url) ? '<span>Abrir en Drive ↗</span>' : ''}</a>` : '';
  const subido = p.estado === 'Subido' && (p.views != null || p.comentarios != null);

  const cuerpo = `${hero}
    ${subido ? `<div class="metricas-res"><div><b>${numAbrev(p.views)}</b><small>views</small></div><div><b>${numAbrev(p.comentarios)}</b><small>comentarios</small></div><div><b>${leadsN}</b><small>leads${p.ventas_n ? ' · ' + p.ventas_n + ' ventas' : ''}</small></div></div>` : ''}
    <div class="bloque">
      <h3>Estado</h3>
      <div class="estados" id="f-estados">${ESTADOS.map((e) => `<button type="button" data-e="${esc(e)}" style="--est:${estVar(e)}" aria-pressed="${(p.estado || ESTADOS[0]) === e}">${esc(e)}</button>`).join('')}</div>
    </div>
    <div class="bloque">
      <div class="campo"><label for="f-tema">Tema / estructura</label><textarea id="f-tema" data-k="tema" rows="1">${esc(p.tema)}</textarea></div>
      <div class="dos">
        <div class="campo"><label for="f-fecha">Fecha</label><input id="f-fecha" data-k="fecha" type="date" value="${esc(soloFecha(p.fecha))}"></div>
        <div class="campo"><label for="f-formato">Formato</label><select id="f-formato" data-k="formato">${opciones(FORMATOS, p.formato)}</select></div>
      </div>
      <div class="campo"><label for="f-angulo_id">Ángulo</label><select id="f-angulo_id" data-k="angulo_id">${opcionesAngulo(p.angulo_id)}</select></div>
      <div class="dos">
        <div class="campo"><label for="f-recurso_id">Recurso del CTA</label><select id="f-recurso_id" data-k="recurso_id"><option value="">—</option>${S.recursos.map((r) => `<option value="${r.id}" ${r.id === p.recurso_id ? 'selected' : ''}>${esc(r.nombre)}</option>`).join('')}</select></div>
        <div class="campo"><label for="f-lugar">Lugar</label><select id="f-lugar" data-k="lugar">${opciones(LUGARES, p.lugar)}</select></div>
      </div>
    </div>
    <div class="bloque">
      <h3>Contenido</h3>
      <div class="campo"><label for="f-hook">Hook / apertura <button type="button" class="acc-mini" data-copiar="f-hook">${ICO.copiar}Copiar</button></label><textarea id="f-hook" data-k="hook" rows="1" placeholder="Lo primero que se ve o se dice">${esc(p.hook)}</textarea></div>
      <div class="campo"><label for="f-descripcion">Descripción (caption) <button type="button" class="acc-mini" data-copiar="f-descripcion">${ICO.copiar}Copiar</button></label><textarea id="f-descripcion" data-k="descripcion" rows="3">${esc(p.descripcion)}</textarea></div>
      <div class="campo"><label for="f-cta">CTA <button type="button" class="acc-mini" data-copiar="f-cta">${ICO.copiar}Copiar</button></label><input id="f-cta" data-k="cta" value="${esc(p.cta || '')}"></div>
    </div>
    <div class="bloque">
      <h3>Links</h3>
      ${linkCampo('drive_url', 'Archivo en Drive', 'Link de Drive del posteo listo')}
      ${linkCampo('video_url', 'Publicado en Instagram', 'Link del post cuando se sube')}
      ${linkCampo('inspiracion', 'Inspiración', 'Reel o post que la inspira')}
      <div id="f-insp"></div>
      ${linkCampo('diseno_url', 'Diseño en Claude Design', 'Chat donde se arma el carrusel')}
      <label class="toggle">Es portada de destacada<input type="checkbox" id="f-portada" ${p.portada ? 'checked' : ''}></label>
    </div>
    <div class="bloque">
      <h3>ManyChat</h3>
      <div class="campo"><label for="f-etiqueta_manychat">Etiqueta <button type="button" class="acc-mini" data-copiar="f-etiqueta_manychat">${ICO.copiar}Copiar</button></label><input id="f-etiqueta_manychat" data-k="etiqueta_manychat" value="${esc(etq)}" ${leadsN ? 'readonly' : ''}>
        <div class="hint">${leadsN ? `${leadsN} lead${leadsN === 1 ? '' : 's'} con esta etiqueta (${p.leads_si || 0} calificados). Queda fija para no romper el cruce.` : 'Se cruza por texto exacto con los leads.'}</div></div>
      ${linkCampo('link_manychat', 'Link al flujo', 'https://app.manychat.com/…')}
    </div>
    <details class="bloque" ${p.estado === 'Subido' ? 'open' : ''}>
      <summary>Métricas</summary>
      <div class="dos">
        <div class="campo"><label for="f-hora_publicacion">Hora publicación</label><input id="f-hora_publicacion" data-k="hora_publicacion" type="time" value="${esc(p.hora_publicacion || '')}"></div>
        <div class="campo"><label for="f-tiempo_prom">Tiempo prom.</label><input id="f-tiempo_prom" data-k="tiempo_prom" value="${esc(p.tiempo_prom || '')}" placeholder="0:12"></div>
        ${num('views', 'Views')}${num('alcance', 'Alcance')}${num('likes', 'Me gusta')}${num('comentarios', 'Comentarios')}
        ${num('compartidos', 'Compartidos')}${num('guardados', 'Guardados')}${num('seguimientos', 'Seguimientos')}${num('duracion_seg', 'Duración (seg)')}
        ${num('retencion_3s', 'Retención 3 s (%)', 'step="0.1"')}
      </div>
    </details>`;

  let sucio = false;
  const marcar = () => { if (!sucio) { sucio = true; const b = $('#f-guardar', ficha.el); if (b) b.disabled = false; } };
  const ficha = abrirFicha({
    titulo: p.tema || 'Pieza', cuerpo,
    pie: `<button type="button" class="btn pri" id="f-guardar" disabled>Guardar</button>`,
    sucia: () => sucio,
    menu: () => [
      ...(esLink(p.video_url) ? [{ texto: 'Abrir en Instagram', fn: () => window.open(p.video_url, '_blank') }] : []),
      ...(esLink(p.drive_url) ? [{ texto: 'Abrir en Drive', fn: () => window.open(p.drive_url, '_blank') }] : []),
      { texto: 'Volver a Ideas', fn: async () => { await ficha.cerrar(true); pzVolverAIdeas(p.id); } },
      { texto: 'Eliminar pieza', rojo: true, fn: async () => { if (!(await confirmar('¿Eliminar esta pieza?'))) return; try { await del('/api/piezas/' + p.id); S.piezas = S.piezas.filter((x) => x.id !== p.id); ficha.cerrar(true); render(); toast('Pieza eliminada.'); } catch (e) { fallo(e, 'No se pudo eliminar'); } } },
    ],
  });
  const host = ficha.el;
  let estado = p.estado || ESTADOS[0];
  $$('#f-estados button', host).forEach((b) => b.onclick = () => { estado = b.dataset.e; $$('#f-estados button', host).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); marcar(); });
  $$('[data-k]', host).forEach((n) => n.addEventListener('input', marcar));
  $$('[data-k]', host).forEach((n) => n.addEventListener('change', marcar));
  $('#f-portada', host).addEventListener('change', marcar);
  $$('[data-copiar]', host).forEach((b) => b.onclick = (e) => { e.preventDefault(); const v = $('#' + b.dataset.copiar, host).value.trim(); if (v) copiar(v); });
  // Si cambia fecha/formato/ángulo y la etiqueta era la sugerida, se vuelve a sugerir.
  let etqSugerida = !p.etiqueta_manychat;
  $('#f-etiqueta_manychat', host).addEventListener('input', () => { etqSugerida = false; });
  ['f-fecha', 'f-formato', 'f-angulo_id'].forEach((id) => $('#' + id, host).addEventListener('change', () => {
    if (!etqSugerida || leadsN) return;
    $('#f-etiqueta_manychat', host).value = etiquetaSugerida({ ...p, fecha: $('#f-fecha', host).value, formato: $('#f-formato', host).value, angulo_id: Number($('#f-angulo_id', host).value) || null });
  }));
  pzPintarInspiracion(p, host);

  $('#f-guardar', host).onclick = async () => {
    const body = {};
    CAMPOS_PZ.forEach((k) => { const n = $(`[data-k="${k}"]`, host); if (n) body[k] = n.value.trim(); });
    body.estado = estado;
    body.portada = $('#f-portada', host).checked;
    NUM_PZ.forEach((k) => { body[k] = body[k] === '' || body[k] == null ? null : Number(body[k]); });
    body.angulo_id = body.angulo_id ? Number(body.angulo_id) : null;
    body.recurso_id = body.recurso_id ? Number(body.recurso_id) : null;
    body.semana = body.fecha ? semanaInfo(body.fecha).labelSemana : null;
    if (!body.tema) { $('#f-tema', host).focus(); toast('Falta el tema.', { error: true }); return; }
    const b = $('#f-guardar', host); b.disabled = true; b.textContent = 'Guardando…';
    try {
      await patch('/api/piezas/' + p.id, body);
      sucio = false;
      await cargar(['piezas']);
      ficha.cerrar(true); render(); toast('Guardado.');
    } catch (e) { b.disabled = false; b.textContent = 'Guardar'; fallo(e, 'No se pudo guardar'); }
  };
}

// La inspiración: foto del post y transcripción, de la idea que tiene ese link.
async function pzPintarInspiracion(p, host) {
  const caja = $('#f-insp', host); const url = (p.inspiracion || '').trim();
  if (!esLink(url) || !codigoIg(url)) return;
  const code = codigoIg(url);
  let idea = S.ideas.find((i) => i.pieza_id === p.id && (!code || i.codigo === code)) || S.ideas.find((i) => i.codigo === code);
  const pintar = () => {
    if (!idea) { caja.innerHTML = ''; return; }
    caja.innerHTML = `<div class="campo" style="display:flex;gap:12px;align-items:flex-start">
      ${idea.foto_v ? `<a href="${esc(url)}" target="_blank" rel="noopener" class="thumb" style="width:64px;height:84px"><img src="/api/foto-idea/${idea.id}?v=${idea.foto_v}" alt=""></a>` : ''}
      <div style="flex:1;min-width:0">
        <div class="lbl" style="font-size:12.5px;font-weight:600;color:var(--ink-3);display:flex;justify-content:space-between">Transcripción <button type="button" class="acc-mini" id="f-trans-btn">${idea.transcripcion ? 'Volver a transcribir' : 'Transcribir'}</button></div>
        <div style="font-size:14px;color:var(--ink-2);white-space:pre-wrap;max-height:180px;overflow:auto">${idea.transcripcion ? esc(idea.transcripcion) : '<span style="color:var(--ink-3)">Sin transcribir todavía.</span>'}</div>
      </div></div>`;
    $('#f-trans-btn', caja).onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Transcribiendo… (~20 s)';
      try { const r = await post('/api/transcribir-idea/' + idea.id, {}); idea.transcripcion = r.transcripcion; pintar(); }
      catch (er) { b.disabled = false; b.textContent = 'Transcribir'; fallo(er, 'No se pudo transcribir'); }
    };
  };
  pintar();
  if (!S.cargado.ideas) { try { await cargar(['ideas']); idea = S.ideas.find((i) => i.codigo === code); pintar(); } catch (e) {} }
}

/* ---------- idea <-> pieza ---------- */
async function pzCrearDesdeIdea(idea, fecha) {
  const tema = (idea.tipo === 'audio' && idea.audio_nombre ? 'Con el audio: ' + [idea.audio_nombre, idea.audio_artista].filter(Boolean).join(' · ').slice(0, 90) : (idea.texto || idea.aplicacion || idea.transcripcion || 'Idea del ideador')).split('\n')[0].slice(0, 120);
  const { id } = await post('/api/piezas', {
    tema, estado: ESTADOS[0], formato: idFormatos(idea.formato).find((f) => FORMATOS.includes(f)) || null,
    angulo_id: idea.angulo_ids[0] || null, inspiracion: idea.url || null,
    hook: idea.texto || null, descripcion: idea.aplicacion || null,
    fecha: fecha || null, semana: fecha ? semanaInfo(fecha).labelSemana : null,
  });
  idReemplazar(await patch('/api/ideas/' + idea.id, { pieza_id: id, uso: idea.uso || 'usar' }));
  await cargar(['piezas']);
  return id;
}

const pzVolviendo = new Set();
async function pzVolverAIdeas(id) {
  const p = S.piezas.find((x) => x.id === id);
  if (!p || pzVolviendo.has(id)) return;
  pzVolviendo.add(id);
  try {
    if (!S.cargado.ideas) await cargar(['ideas']);
    let idea = S.ideas.find((i) => i.pieza_id === id);
    if (!idea) {
      idea = await post('/api/ideas', {
        url: p.inspiracion || null, texto: p.hook || p.tema || null,
        aplicacion: p.descripcion || (p.hook && p.tema !== p.hook ? p.tema : null),
        formato: p.formato || null, angulo_ids: p.angulo_id ? [p.angulo_id] : [],
        tipo: esLink(p.inspiracion || '') ? undefined : 'sin_insp', origen: 'planificador',
      });
    }
    idReemplazar(await patch('/api/ideas/' + idea.id, { pieza_id: null, uso: '' }));
    await del('/api/piezas/' + id);
    S.piezas = S.piezas.filter((x) => x.id !== id);
    render();
    toast(`«${(p.tema || 'Pieza').slice(0, 40)}» volvió a Ideas.`, { accion: { label: 'Ver', fn: () => irTab('ideas') } });
  } catch (e) { fallo(e, 'No se pudo volver a Ideas'); await cargar(['piezas']); render(); }
  finally { pzVolviendo.delete(id); }
}

/* =====================================================================
   IDEAS
   ===================================================================== */
const idEnSeccion = (i, tipo) => ID_TIPOS_APARTE.includes(tipo) ? i.tipo === tipo : !ID_TIPOS_APARTE.includes(i.tipo);
function idReemplazar(row) { const k = S.ideas.findIndex((x) => x.id === row.id); if (k === -1) S.ideas.unshift(row); else S.ideas[k] = row; }
const idCoincideFormato = (fmt, sel) => { const l = idFormatos(fmt), el = idFormatos(sel); return !el.length || el.some((s) => s === 'Video' ? l.some((f) => !ID_FMT_NO_VIDEO.includes(f)) : l.includes(s)); };

function idLista(f = UI.id) {
  const enPlan = new Set(S.piezas.map((p) => p.id));
  const agendada = (i) => i.uso !== 'usado' && i.pieza_id && enPlan.has(i.pieza_id);
  const q = norm(f.q || '').trim();
  const l = S.ideas.filter((i) =>
    idEnSeccion(i, f.tipo || 'post') &&
    idCoincideFormato(i.formato, f.formato) &&
    (!f.angulo || i.angulo_ids.includes(Number(f.angulo))) &&
    (f.uso !== 'plan' || agendada(i)) &&
    (['', 'todas', 'plan', undefined].includes(f.uso) ? true : (i.uso || '') === (f.uso === 'sin' ? '' : f.uso)) &&
    (!q || norm([i.texto, i.aplicacion, i.caption, i.transcripcion, i.creador, i.formato, i.audio_nombre, i.audio_artista, ...i.angulo_ids.map((id) => (angulo(id) || {}).nombre)].join(' ')).includes(q)));
  const desc = (k) => (a, b) => (b[k] ?? -1) - (a[k] ?? -1);
  const orden = {
    recientes: (a, b) => (b.creado_en || '').localeCompare(a.creado_en || '') || b.id - a.id,
    views: desc('views'), likes: desc('likes'), comentarios: desc('comentarios'),
    valoradas: (a, b) => ((b.formato_score || 0) + (b.angulo_score || 0)) - ((a.formato_score || 0) + (a.angulo_score || 0)),
  };
  return l.sort(orden[f.orden] || orden.recientes);
}
const idFiltrosN = () => ['formato', 'angulo'].filter((k) => UI.id[k]).length + (UI.id.orden && UI.id.orden !== 'recientes' ? 1 : 0);

function idCardHtml(i) {
  const titulo = i.tipo === 'audio' ? [i.audio_nombre || 'Audio sin nombre', i.audio_artista].filter(Boolean).join(' · ')
    : (i.tipo === 'hook' ? i.texto || i.aplicacion : i.aplicacion || i.texto) || (i.transcripcion || '').slice(0, 140);
  const pz = i.uso === 'usado' ? null : piezaDeIdea(i);
  const tag = pz ? `<span class="ic-tag plan">${pz.fecha ? 'Agendada ' + fechaCorta(pz.fecha) : 'En planificador'}</span>`
    : i.uso === 'usado' ? '<span class="ic-tag usado">Usada</span>' : i.uso === 'usar' ? '<span class="ic-tag">Para usar</span>' : '';
  const media = i.foto_v ? `<img src="/api/foto-idea/${i.id}?v=${i.foto_v}" alt="" loading="lazy">`
    : i.tipo === 'audio' ? `<span style="opacity:.5">${ICO.nota.replace(/13/g, '36')}</span>`
    : `<span class="txt">${i.url ? 'Sin portada todavía' : esc((i.aplicacion || i.texto || 'Idea suelta').slice(0, 120))}</span>`;
  const n = (v, t) => v != null ? `<span><b>${numAbrev(v)}</b> ${t}</span>` : '';
  const estrellas = (i.formato_score || 0) + (i.angulo_score || 0);
  return `<button type="button" class="ic" data-idea="${i.id}">
    <div class="ic-media">${media}${tag}${i.tipo === 'hook' ? '<span class="ic-tag tipo">Hook</span>' : ''}</div>
    <div class="ic-b">
      ${i.formato ? `<div class="ic-fmt">${esc(idFormatos(i.formato).join(' · '))}</div>` : ''}
      <div class="ic-t ${titulo ? '' : 'vacio'}">${esc(titulo || 'Sin texto')}</div>
      <div class="ic-n">${n(i.views, 'views')}${n(i.likes, 'likes')}${!i.views && !i.likes && i.creador ? '@' + esc(i.creador) : ''}${estrellas ? `<span style="color:var(--brand-ink)">${'★'.repeat(Math.min(5, estrellas))}</span>` : ''}</div>
    </div>
  </button>`;
}

function renderIdeas() {
  const f = UI.id;
  const top = $('#top');
  const cuenta = (t) => S.ideas.filter((i) => idEnSeccion(i, t)).length;
  const vista = S.vistas.find((v) => v.id === f.vista);
  top.innerHTML = `<div class="top-fila">
      <h1>Ideas${vista ? `<small>Vista: ${esc(vista.nombre)}</small>` : ''}</h1>
      <button type="button" class="top-btn" id="id-filtros" aria-label="Filtros">${ICO.filtro}${idFiltrosN() || vista ? '<span class="marca"></span>' : ''}</button>
      <button type="button" class="top-btn mas" id="id-nueva" aria-label="Nueva">${ICO.mas}</button>
    </div>
    <label class="buscar">${ICO.buscar}<input type="search" id="id-q" placeholder="Buscar texto, creador, ángulo…" value="${esc(f.q)}" enterkeyhint="search"></label>
    <nav class="top-sub" id="id-secs">${SECCIONES_IDEAS.map(([t, l]) => `<button data-t="${t}" aria-current="${(f.tipo || 'post') === t}">${l}<i>${S.cargado.ideas ? cuenta(t) : ''}</i></button>`).join('')}</nav>`;
  $('#id-nueva').onclick = () => hoja({ titulo: 'Guardar', items: [
    { texto: 'Idea (con link de referencia)', fn: () => abrirIdea(null, 'post') },
    { texto: 'Hook', fn: () => abrirIdea(null, 'hook') },
    { texto: 'Idea sin inspiración', fn: () => abrirIdea(null, 'sin_insp') },
    { texto: 'Audio', fn: () => abrirIdea(null, 'audio') },
  ] });
  $('#id-filtros').onclick = idHojaFiltros;
  const q = $('#id-q');
  q.addEventListener('input', () => { f.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { UI.idMostrar = 40; guardarLS('ct_id', f); idPintarLista(); }, 200); });
  $$('#id-secs button', top).forEach((b) => b.onclick = () => { f.tipo = b.dataset.t; f.vista = null; UI.idMostrar = 40; guardarLS('ct_id', f); renderIdeas(); $('#vista').scrollTop = 0; });
  if (!S.cargado.ideas) { $('#vista').innerHTML = '<div class="cargando">Cargando ideas…</div>'; return; }
  idPintarLista();
}

function idPintarLista() {
  const f = UI.id; const v = $('#vista');
  const lista = idLista();
  const nSec = S.ideas.filter((i) => idEnSeccion(i, f.tipo || 'post')).length;
  const nombre = { post: ['idea', 'ideas'], hook: ['hook', 'hooks'], audio: ['audio', 'audios'], sin_insp: ['idea', 'ideas'] }[f.tipo || 'post'];
  const faltan = S.ideas.filter(idFaltanDatos).length;
  v.innerHTML = `<div class="chips" id="id-usos">${USOS.map(([k, l]) => `<button type="button" class="chip" data-u="${k}" aria-pressed="${(f.uso || 'todas') === k}">${l}</button>`).join('')}</div>
    <div class="resumen"><span><b style="color:var(--ink)">${lista.length}</b> ${nombre[lista.length === 1 ? 0 : 1]}${lista.length !== nSec ? ` de ${nSec}` : ''}</span>${faltan ? `<button type="button" id="id-traer-todo">Traer datos de ${faltan}</button>` : ''}</div>
    ${lista.length ? `<div class="grid">${lista.slice(0, UI.idMostrar).map(idCardHtml).join('')}</div>${lista.length > UI.idMostrar ? `<button type="button" class="ver-mas" id="id-mas">Ver ${Math.min(40, lista.length - UI.idMostrar)} más</button>` : ''}`
      : `<div class="vacio">${S.ideas.length ? 'Ninguna con ese filtro.' : 'Todavía no hay ideas.'}</div>`}`;
  $$('#id-usos .chip', v).forEach((b) => b.onclick = () => { f.uso = b.dataset.u; UI.idMostrar = 40; guardarLS('ct_id', f); idPintarLista(); });
  $$('[data-idea]', v).forEach((b) => b.onclick = () => abrirIdea(Number(b.dataset.idea)));
  const mas = $('#id-mas', v); if (mas) mas.onclick = () => { UI.idMostrar += 40; idPintarLista(); };
  const tt = $('#id-traer-todo', v); if (tt) tt.onclick = idTraerTodos;
  idTraerFotosFaltantes(lista.slice(0, UI.idMostrar));
}

function idHojaFiltros() {
  const f = UI.id;
  const fmts = [...new Set([...FORMATOS, ...S.ideas.flatMap((i) => idFormatos(i.formato))])].filter((x) => x !== 'Carrusel');
  const elegidos = idFormatos(f.formato);
  const vistasSec = S.vistas;
  hoja({ titulo: 'Filtrar ideas', html: `<div class="pad">
      ${vistasSec.length ? `<div class="campo"><div class="lbl">Vistas guardadas</div><div class="opciones" id="if-vistas"><button type="button" data-v="" aria-pressed="${!f.vista}">Ninguna</button>${vistasSec.map((v) => `<button type="button" data-v="${v.id}" aria-pressed="${f.vista === v.id}">${esc(v.nombre)}</button>`).join('')}</div></div>` : ''}
      <div class="campo"><div class="lbl">Formato (cualquiera de los marcados)</div><div class="opciones" id="if-fmt">${['Video', 'Carrusel', ...fmts].map((x) => `<button type="button" data-f="${esc(x)}" aria-pressed="${elegidos.includes(x)}">${esc(x)}</button>`).join('')}</div></div>
      <div class="campo"><label for="if-ang">Ángulo</label><select id="if-ang">${opcionesAngulo(f.angulo).replace('Sin ángulo', 'Todos')}</select></div>
      <div class="campo"><label for="if-orden">Orden</label><select id="if-orden">${[['recientes', 'Más recientes'], ['views', 'Más views'], ['likes', 'Más likes'], ['comentarios', 'Más comentarios'], ['valoradas', 'Mejor puntuadas']].map(([k, l]) => `<option value="${k}" ${f.orden === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div style="display:flex;gap:8px"><button type="button" class="btn" id="if-limpiar">Limpiar</button><button type="button" class="btn pri" id="if-ok">Aplicar</button></div>
      <button type="button" class="btn ancho" id="if-guardar" style="margin-top:8px">Guardar este filtro como vista</button>
    </div>`, alAbrir: (h, cerrar) => {
      let fmt = f.formato;
      $$('#if-fmt button', h).forEach((b) => b.onclick = () => { fmt = toggleEn(fmt, b.dataset.f); b.setAttribute('aria-pressed', String(idFormatos(fmt).includes(b.dataset.f))); });
      $$('#if-vistas button', h).forEach((b) => b.onclick = () => {
        const v = S.vistas.find((x) => x.id === Number(b.dataset.v));
        Object.assign(f, { formato: '', angulo: '', orden: 'recientes', uso: 'todas', q: '' }, v ? v.filtro : {}, { vista: v ? v.id : null });
        if (v && !v.filtro.tipo) f.tipo = 'post';
        guardarLS('ct_id', f); cerrar(); renderIdeas();
      });
      $('#if-ok', h).onclick = () => { f.formato = fmt; f.angulo = $('#if-ang', h).value; f.orden = $('#if-orden', h).value; guardarLS('ct_id', f); cerrar(); renderIdeas(); };
      $('#if-limpiar', h).onclick = () => { Object.assign(f, { formato: '', angulo: '', orden: 'recientes', vista: null }); guardarLS('ct_id', f); cerrar(); renderIdeas(); };
      $('#if-guardar', h).onclick = async () => {
        f.formato = fmt; f.angulo = $('#if-ang', h).value; f.orden = $('#if-orden', h).value;
        const nombre = prompt('Nombre de la vista'); if (!nombre || !nombre.trim()) return;
        const filtro = {}; ['q', 'uso', 'formato', 'angulo', 'orden', 'tipo'].forEach((k) => { const v = f[k]; if (v && !(k === 'orden' && v === 'recientes') && !(k === 'uso' && v === 'todas') && !(k === 'tipo' && v === 'post')) filtro[k] = String(v); });
        try { const v = await post('/api/ideas-vistas', { nombre: nombre.trim(), filtro }); S.vistas.push(v); f.vista = v.id; guardarLS('ct_id', f); cerrar(); renderIdeas(); toast('Vista guardada.'); }
        catch (e) { fallo(e, 'No se pudo guardar la vista'); }
      };
    } });
}

const idFotoPedida = new Set();
function idFaltanDatos(i) {
  if (!/instagram\.com/.test(i.url || '') || idFotoPedida.has(i.id)) return false;
  if (i.tipo === 'audio') return !i.foto_v || !i.audio_nombre;
  return !i.foto_v || i.likes == null || i.comentarios == null || !i.creador || !i.caption;
}
async function idTraerFotosFaltantes(lista) {
  const faltan = lista.filter((i) => !i.foto_v && /instagram\.com/.test(i.url || '') && !idFotoPedida.has(i.id)).slice(0, 6);
  let alguna = false;
  for (const i of faltan) {
    idFotoPedida.add(i.id);
    try { const r = await post('/api/foto-idea/' + i.id, {}); Object.assign(i, { foto_v: r.foto_v, likes: r.likes ?? i.likes, comentarios: r.comentarios ?? i.comentarios, creador: r.creador ?? i.creador, caption: r.caption ?? i.caption, views: r.views ?? i.views }); alguna = true; }
    catch (e) { if (e.message === 'unauthorized') return; }
  }
  if (alguna && UI.tab === 'ideas' && !fichaActual) idPintarLista();
}
let idTrayendo = false;
async function idTraerTodos() {
  if (idTrayendo) return; idTrayendo = true;
  const pend = S.ideas.filter(idFaltanDatos); let ok = 0, mal = 0;
  for (let n = 0; n < pend.length; n++) {
    const i = pend[n]; idFotoPedida.add(i.id);
    const b = $('#id-traer-todo'); if (b) b.textContent = `Trayendo ${n + 1} de ${pend.length}…`;
    try { const r = await post('/api/foto-idea/' + i.id, {}); Object.assign(i, { foto_v: r.foto_v, views: r.views ?? i.views, likes: r.likes, comentarios: r.comentarios, creador: r.creador, caption: r.caption, audio_nombre: r.audio_nombre, audio_artista: r.audio_artista }); ok++; }
    catch (e) { if (e.message === 'unauthorized') break; mal++; }
  }
  idTrayendo = false;
  toast(`Datos de ${ok} ${ok === 1 ? 'idea' : 'ideas'}${mal ? ` · ${mal} sin respuesta de Instagram` : ''}.`);
  if (UI.tab === 'ideas') idPintarLista();
}

/* ---------- ficha de idea ---------- */
function abrirIdea(id, tipoNuevo = 'post') {
  const orig = id ? S.ideas.find((x) => x.id === id) : null;
  const d = orig ? { ...orig, angulo_ids: [...orig.angulo_ids] }
    : { id: null, tipo: tipoNuevo, url: '', formato: '', formato_score: 0, angulo_ids: [], angulo_score: 0, texto: '', aplicacion: '', views: null, likes: null, comentarios: null, uso: '', creador: '', audio_nombre: '', audio_artista: '', audio_url: '' };
  // "Texto / gancho" ya no existe salvo en hooks: pasa a "Cómo lo aplicaría yo" (igual que el panel).
  if (d.tipo !== 'hook' && d.tipo !== 'audio' && d.texto) { d.aplicacion = [d.texto, d.aplicacion].filter(Boolean).join('\n\n'); d.texto = null; }
  let sucio = false;
  let ficha = null;
  const titulo = () => d.tipo === 'audio' ? (d.id ? 'Audio' : 'Nuevo audio') : d.tipo === 'hook' ? (d.id ? 'Hook' : 'Nuevo hook') : (d.id ? 'Idea' : 'Nueva idea');

  const estrellas = (campo) => `<div class="estrellas" data-campo="${campo}">${[1, 2, 3].map((n) => `<button type="button" data-n="${n}" class="${(d[campo] || 0) >= n ? 'on' : ''}" aria-label="${n} estrellas">★</button>`).join('')}</div>`;
  const angsHtml = () => `<div class="opciones" id="i-angs">${d.angulo_ids.map((aid) => { const a = angulo(aid); return `<button type="button" class="quitar" data-quitar="${aid}" aria-pressed="true">${esc(a ? a.nombre : '#' + aid)} ✕</button>`; }).join('')}<button type="button" id="i-ang-add">+ Ángulo</button></div>`;

  const cuerpo = () => {
    const pz = piezaDeIdea(d);
    const hero = d.id && d.foto_v
      ? `<a class="hero" ${d.url ? `href="${esc(d.url)}" target="_blank" rel="noopener"` : ''}><img src="/api/foto-idea/${d.id}?v=${d.foto_v}" alt="">${d.url ? `<span>${d.tipo === 'audio' ? 'Escuchar en el reel' : 'Ver en Instagram'} ↗</span>` : ''}</a>`
      : d.tipo !== 'audio' && d.id ? `<label class="hero hero-subir">Sin portada. Tocá para subir una captura, o usá «Traer datos».<input type="file" accept="image/*" hidden id="i-archivo"></label>` : '';
    const uso = `<div class="bloque"><h3>¿Se usó?</h3><div class="opciones" id="i-uso">${[['', 'Sin marcar'], ['usar', 'Para usar'], ['usado', 'Usada']].map(([k, l]) => `<button type="button" data-u="${k}" aria-pressed="${(d.uso || '') === k}">${l}</button>`).join('')}</div>${pz ? `<div class="campo" style="border:0"><div class="hint">En el Planificador: ${esc(pz.tema)}${pz.fecha ? ' · ' + fechaCorta(pz.fecha) : ''} · ${esc(pz.estado)}</div></div>` : ''}<div style="height:8px"></div></div>`;
    if (d.tipo === 'audio') return `${hero}
      <div class="bloque">
        <div class="campo"><label for="i-url">Reel que lo usa ${d.id && d.url ? '<button type="button" class="acc-mini" id="i-traer">Traer datos</button>' : ''}</label><input id="i-url" type="url" inputmode="url" value="${esc(d.url || '')}" placeholder="https://www.instagram.com/reel/..."></div>
        <div class="campo"><label for="i-audio_nombre">Nombre del audio</label><input id="i-audio_nombre" value="${esc(d.audio_nombre || '')}"></div>
        <div class="campo"><label for="i-audio_artista">Artista / creador</label><input id="i-audio_artista" value="${esc(d.audio_artista || '')}"></div>
        <div class="campo"><label for="i-audio_url">Link del audio</label><div class="link-fila"><input id="i-audio_url" type="url" value="${esc(d.audio_url || '')}">${esLink(d.audio_url) ? `<a href="${esc(d.audio_url)}" target="_blank" rel="noopener">Abrir</a>` : ''}</div></div>
        <div class="campo"><div class="lbl">Ángulos</div>${angsHtml()}</div>
        <div class="campo"><label for="i-aplicacion">Cómo lo usaría</label><textarea id="i-aplicacion" rows="2">${esc(d.aplicacion || '')}</textarea></div>
      </div>${uso}`;
    const fmts = [...new Set([...FORMATOS, ...idFormatos(d.formato)])];
    return `${hero}
      <div class="bloque">
        <div class="campo"><label for="i-url">Link ${d.id && d.url ? '<button type="button" class="acc-mini" id="i-traer">Traer datos</button>' : ''}</label><div class="link-fila"><input id="i-url" type="url" inputmode="url" value="${esc(d.url || '')}" placeholder="https://www.instagram.com/reel/...">${esLink(d.url) ? `<a href="${esc(d.url)}" target="_blank" rel="noopener">Abrir</a>` : ''}</div></div>
        ${d.audio_nombre ? `<div class="campo"><div class="lbl">Audio del reel <button type="button" class="acc-mini" id="i-guardar-audio">Guardar este audio</button></div><div style="font-size:14px">${ICO.nota} ${esc([d.audio_nombre, d.audio_artista].filter(Boolean).join(' · '))}</div></div>` : ''}
        <div class="campo"><div class="lbl">Guardar como</div><div class="opciones" id="i-tipo">${[['post', 'Idea'], ['hook', 'Hook'], ['sin_insp', 'Sin inspiración']].map(([k, l]) => `<button type="button" data-t="${k}" aria-pressed="${(['hook', 'sin_insp'].includes(d.tipo) ? d.tipo : 'post') === k}">${l}</button>`).join('')}</div></div>
        <div class="campo"><div class="lbl">Formato</div><div class="opciones" id="i-fmt">${fmts.map((x) => `<button type="button" data-f="${esc(x)}" aria-pressed="${idFormatos(d.formato).includes(x)}">${esc(x)}</button>`).join('')}</div>${estrellas('formato_score')}</div>
        <div class="campo"><div class="lbl">Ángulos</div>${angsHtml()}${estrellas('angulo_score')}</div>
        <div class="campo"><label for="i-creador">Creador</label><input id="i-creador" value="${esc(d.creador || '')}" placeholder="usuario" autocapitalize="off"></div>
      </div>
      <div class="bloque">
        <h3>${d.tipo === 'hook' ? 'Hook' : 'Idea'}</h3>
        ${d.tipo === 'hook' ? `<div class="campo"><label for="i-texto">El hook: qué dice o muestra al principio</label><textarea id="i-texto" rows="2">${esc(d.texto || '')}</textarea></div>` : ''}
        <div class="campo"><label for="i-aplicacion">Cómo lo aplicaría yo</label><textarea id="i-aplicacion" rows="3" placeholder="Adaptación a la marca, qué cambiaría…">${esc(d.aplicacion || '')}</textarea></div>
      </div>
      <div class="bloque">
        <h3>Transcripción</h3>
        <div class="campo"><textarea id="i-transcripcion" rows="2" placeholder="Lo que se dice en el reel">${esc(d.transcripcion || '')}</textarea>
          ${d.id && /instagram\.com/.test(d.url || '') ? `<button type="button" class="btn chico" id="i-transcribir" style="margin-top:6px">${d.transcripcion ? 'Volver a transcribir' : 'Transcribir audio'}</button><div class="hint">Unos 20 segundos. Solo reels con voz.</div>` : ''}</div>
      </div>
      <details class="bloque">
        <summary>Números y caption</summary>
        <div class="dos" style="grid-template-columns:1fr 1fr 1fr">
          <div class="campo"><label for="i-views">Views</label><input id="i-views" type="number" inputmode="numeric" value="${d.views ?? ''}"></div>
          <div class="campo"><label for="i-likes">Likes</label><input id="i-likes" type="number" inputmode="numeric" value="${d.likes ?? ''}"></div>
          <div class="campo"><label for="i-comentarios">Coment.</label><input id="i-comentarios" type="number" inputmode="numeric" value="${d.comentarios ?? ''}"></div>
        </div>
        ${d.caption ? `<div class="campo"><div class="lbl">Caption original</div><div style="white-space:pre-wrap;font-size:14px;color:var(--ink-2)">${esc(d.caption)}</div></div>` : ''}
      </details>
      ${uso}`;
  };

  const leer = () => {
    if (!ficha) return;
    const h = ficha.el; const v = (s) => { const n = $(s, h); return n ? n.value.trim() : undefined; };
    const nro = (s) => { const x = v(s); return x === '' || x === undefined ? null : Number(x); };
    if ($('#i-url', h)) d.url = v('#i-url') || null;
    if ($('#i-creador', h)) d.creador = (v('#i-creador') || '').replace(/^@/, '') || null;
    if ($('#i-texto', h)) d.texto = v('#i-texto') || null;
    if ($('#i-aplicacion', h)) d.aplicacion = v('#i-aplicacion') || null;
    if ($('#i-transcripcion', h)) d.transcripcion = v('#i-transcripcion') || null;
    if ($('#i-views', h)) Object.assign(d, { views: nro('#i-views'), likes: nro('#i-likes'), comentarios: nro('#i-comentarios') });
    if ($('#i-audio_nombre', h)) Object.assign(d, { audio_nombre: v('#i-audio_nombre') || null, audio_artista: v('#i-audio_artista') || null, audio_url: v('#i-audio_url') || null });
  };
  const repintar = () => {
    leer();
    const c = $('.ficha-c', ficha.el); const y = c.scrollTop;
    c.innerHTML = cuerpo(); c.scrollTop = y;
    $('.ficha-top h2', ficha.el).textContent = titulo();
    cablear();
  };
  const marcar = () => { sucio = true; };
  const cablear = () => {
    const h = ficha.el;
    autoAlto(h);
    $$('input,textarea', $('.ficha-c', h)).forEach((n) => n.addEventListener('input', marcar));
    $$('#i-uso [data-u]', h).forEach((b) => b.onclick = () => { leer(); d.uso = b.dataset.u; marcar(); repintar(); });
    $$('#i-tipo [data-t]', h).forEach((b) => b.onclick = () => { leer(); d.tipo = b.dataset.t; marcar(); repintar(); });
    $$('#i-fmt [data-f]', h).forEach((b) => b.onclick = () => { leer(); d.formato = toggleEn(d.formato, b.dataset.f) || null; marcar(); repintar(); });
    $$('.estrellas', h).forEach((g) => $$('button', g).forEach((b) => b.onclick = () => { leer(); const n = Number(b.dataset.n); d[g.dataset.campo] = d[g.dataset.campo] === n ? 0 : n; marcar(); repintar(); }));
    $$('[data-quitar]', h).forEach((b) => b.onclick = () => { leer(); d.angulo_ids = d.angulo_ids.filter((x) => x !== Number(b.dataset.quitar)); marcar(); repintar(); });
    const add = $('#i-ang-add', h);
    if (add) add.onclick = () => { leer(); hoja({ titulo: 'Agregar ángulo', items: CATEGORIAS.flatMap((c) => { const as = S.angulos.filter((a) => (a.categoria || 'Otros') === c && a.activo !== 0 && !d.angulo_ids.includes(a.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')); return as.length ? [{ grupo: c }, ...as.map((a) => ({ texto: a.nombre, color: catVar(c), fn: () => { d.angulo_ids = [...d.angulo_ids, a.id]; marcar(); repintar(); } }))] : []; }) }); };
    const tr = $('#i-traer', h); if (tr) tr.onclick = traerDatos;
    const ts = $('#i-transcribir', h); if (ts) ts.onclick = transcribir;
    const ga = $('#i-guardar-audio', h); if (ga) ga.onclick = guardarAudio;
    const ar = $('#i-archivo', h); if (ar) ar.onchange = () => subirCaptura(ar.files[0]);
  };

  const cuerpoApi = () => { const { url, formato, formato_score, angulo_ids, angulo_score, texto, aplicacion, transcripcion, views, likes, comentarios, uso, creador, tipo, audio_nombre, audio_artista, audio_url } = d; return { url, formato, formato_score, angulo_ids, angulo_score, texto, aplicacion, transcripcion, views, likes, comentarios, uso, creador, tipo: tipo || 'post', audio_nombre, audio_artista, audio_url }; };
  async function guardar({ cerrar = true, avisar = true } = {}) {
    leer();
    if (!d.url && !d.texto && !d.aplicacion && !d.audio_nombre) { toast(d.tipo === 'audio' ? 'Pegá un reel o escribí el nombre del audio.' : 'Poné un link o escribí la idea.', { error: true }); return null; }
    const b = $('#i-guardar', ficha.el); if (b) b.disabled = true;
    try {
      const row = d.id ? await patch('/api/ideas/' + d.id, cuerpoApi()) : await post('/api/ideas', { ...cuerpoApi(), origen: 'crm' });
      idReemplazar(row);
      const nueva = !d.id;
      Object.assign(d, row, { angulo_ids: [...row.angulo_ids] });
      sucio = false;
      if (nueva && row.url && !row.foto_v) traerDatos({ silencioso: true });
      if (avisar) toast(row.actualizada ? 'Ese post ya estaba: se actualizó.' : (row.tipo === 'hook' ? 'Hook guardado.' : row.tipo === 'audio' ? 'Audio guardado.' : 'Idea guardada.'));
      if (cerrar) { ficha.cerrar(true); if (UI.tab === 'ideas') renderIdeas(); }
      else repintar();
      return row;
    } catch (e) { fallo(e, 'No se pudo guardar'); return null; }
    finally { if (b) b.disabled = false; }
  }
  async function traerDatos({ silencioso = false } = {}) {
    if (!d.id) return; leer();
    const b = $('#i-traer', ficha.el); if (b) { b.disabled = true; b.textContent = 'Trayendo…'; }
    try {
      const guardada = S.ideas.find((x) => x.id === d.id);
      if (guardada && d.url !== guardada.url) idReemplazar(await patch('/api/ideas/' + d.id, { url: d.url }));
      const r = await post('/api/foto-idea/' + d.id, {});
      const datos = { foto_v: r.foto_v, views: r.views ?? d.views, likes: r.likes, comentarios: r.comentarios, creador: r.creador, caption: r.caption, audio_nombre: r.audio_nombre, audio_artista: r.audio_artista };
      Object.assign(d, datos); const i = S.ideas.find((x) => x.id === d.id); if (i) Object.assign(i, datos);
      if (document.body.contains(ficha.el)) repintar();
      if (!silencioso) toast(r.likes != null || r.views != null ? 'Datos traídos de Instagram.' : 'Trajo la portada; Instagram no dio números.');
    } catch (e) { if (!silencioso) fallo(e, 'Instagram no devolvió datos'); if (b) { b.disabled = false; b.textContent = 'Traer datos'; } }
  }
  async function transcribir() {
    leer();
    const guardada = (S.ideas.find((x) => x.id === d.id) || {}).transcripcion || '';
    if (d.transcripcion && d.transcripcion !== guardada && !(await confirmar('Se reemplaza lo que escribiste', 'Transcribir igual'))) return;
    const b = $('#i-transcribir', ficha.el); b.disabled = true; b.textContent = 'Transcribiendo…';
    try { const r = await post('/api/transcribir-idea/' + d.id, {}); d.transcripcion = r.transcripcion; const i = S.ideas.find((x) => x.id === d.id); if (i) i.transcripcion = r.transcripcion; repintar(); }
    catch (e) { fallo(e, 'No se pudo transcribir'); b.disabled = false; b.textContent = 'Transcribir audio'; }
  }
  async function guardarAudio() {
    leer();
    try { const row = await post('/api/ideas', { tipo: 'audio', url: d.url, audio_nombre: d.audio_nombre, audio_artista: d.audio_artista, origen: 'crm' }); idReemplazar(row); toast(row.actualizada ? 'Ese audio ya estaba guardado.' : 'Audio guardado en Audios.'); }
    catch (e) { fallo(e, 'No se pudo guardar el audio'); }
  }
  function subirCaptura(file) {
    if (!file || !d.id) return;
    const lector = new FileReader();
    lector.onload = async () => {
      try {
        const [, mime, data] = String(lector.result).match(/^data:([^;]+);base64,(.*)$/) || [];
        const r = await post('/api/foto-idea/' + d.id, { mime, data });
        d.foto_v = r.foto_v; const i = S.ideas.find((x) => x.id === d.id); if (i) i.foto_v = r.foto_v; repintar();
      } catch (e) { fallo(e, 'No se pudo subir'); }
    };
    lector.readAsDataURL(file);
  }
  async function aPieza() {
    if (d.pieza_id && S.piezas.some((p) => p.id === d.pieza_id)) { const pid = d.pieza_id; await ficha.cerrar(true); abrirPieza(pid); return; }
    const row = await guardar({ cerrar: false, avisar: false }); if (!row) return;
    hoja({ titulo: 'Pasar al Planificador', html: `<div class="pad"><div class="campo"><label for="ap-fecha">¿Para qué día? (podés dejarlo sin fecha)</label><input type="date" id="ap-fecha"></div><button type="button" class="btn pri ancho" id="ap-ok">Crear pieza</button></div>`,
      alAbrir: (h, cerrar) => {
        $('#ap-ok', h).onclick = async () => {
          const fecha = $('#ap-fecha', h).value || null;
          try {
            const pid = await pzCrearDesdeIdea(S.ideas.find((x) => x.id === row.id) || row, fecha);
            await cerrar(); await ficha.cerrar(true); toast('Pieza creada en el Planificador.', { accion: { label: 'Ver', fn: () => abrirPieza(pid) } }); if (UI.tab === 'ideas') renderIdeas();
          } catch (e) { fallo(e, 'No se pudo crear la pieza'); }
        };
      } });
  }
  async function duplicar() {
    const o = await guardar({ cerrar: false, avisar: false }); if (!o) return;
    try {
      const copia = { ...cuerpoApi(), angulo_ids: [], angulo_score: 0, aplicacion: null, texto: o.tipo === 'hook' ? o.texto : null, uso: null, caption: o.caption || null, origen: 'crm', duplicar: true };
      const row = await post('/api/ideas', copia); idReemplazar(row);
      if (row.url && /instagram\.com/.test(row.url)) post('/api/foto-idea/' + row.id, {}).then((r) => { row.foto_v = r.foto_v; }).catch(() => {});
      await ficha.cerrar(true); abrirIdea(row.id); toast('Duplicada: elegí ángulo y cómo la aplicarías.');
    } catch (e) { fallo(e, 'No se pudo duplicar'); }
  }

  const enPlan = d.pieza_id && S.piezas.some((p) => p.id === d.pieza_id);
  ficha = abrirFicha({
    titulo: titulo(), cuerpo: cuerpo(),
    pie: `${d.id ? `<button type="button" class="btn naranja" id="i-pieza">${enPlan ? 'Ver pieza' : 'Al Planificador'}</button>` : ''}<button type="button" class="btn pri" id="i-guardar">Guardar</button>`,
    sucia: () => sucio,
    menu: d.id ? () => [
      { texto: 'Duplicar (para otro ángulo)', fn: duplicar },
      ...(esLink(d.url) ? [{ texto: 'Abrir el link', fn: () => window.open(d.url, '_blank') }] : []),
      { texto: 'Eliminar', rojo: true, fn: async () => { if (!(await confirmar('¿Eliminar esta idea?'))) return; try { await del('/api/ideas/' + d.id); S.ideas = S.ideas.filter((x) => x.id !== d.id); ficha.cerrar(true); if (UI.tab === 'ideas') renderIdeas(); toast('Eliminada.'); } catch (e) { fallo(e, 'No se pudo eliminar'); } } },
    ] : null,
  });
  cablear();
  $('#i-guardar', ficha.el).onclick = () => guardar();
  const bp = $('#i-pieza', ficha.el); if (bp) bp.onclick = aPieza;
  if (!d.id) setTimeout(() => { const n = $('#i-url', ficha.el) || $('#i-aplicacion', ficha.el); if (n && d.tipo !== 'sin_insp') n.focus(); else if ($('#i-aplicacion', ficha.el)) $('#i-aplicacion', ficha.el).focus(); }, 320);
}

/* =====================================================================
   FILTRO (CSV de Instagram)
   ===================================================================== */
const rvDe = (estado) => (S.rv || []).filter((f) => f.estado === estado);
const rvActual = () => rvDe(UI.rvPaso === 'descarte' ? 'pendiente' : 'pasa')[0] || null;

function renderFiltro() {
  const top = $('#top');
  const nP = rvDe('pendiente').length, nC = rvDe('pasa').length;
  top.innerHTML = `<div class="top-fila"><h1>Filtro<small>${S.rvConteo.guardado || 0} pasados a Ideas · ${S.rvConteo.descartado || 0} descartados</small></h1>
      <label class="top-btn mas" aria-label="Subir CSV">${ICO.mas}<input type="file" accept=".csv,text/csv" hidden id="rv-csv"></label></div>
    <nav class="top-sub"><button data-p="descarte" aria-current="${UI.rvPaso === 'descarte'}">1 · Descarte rápido<i>${nP}</i></button><button data-p="clasificar" aria-current="${UI.rvPaso === 'clasificar'}">2 · Clasificar<i>${nC}</i></button></nav>`;
  $('#rv-csv').onchange = (e) => { rvSubirCsv(e.target.files[0]); e.target.value = ''; };
  $$('.top-sub button', top).forEach((b) => b.onclick = () => { UI.rvPaso = b.dataset.p; renderFiltro(); });
  const v = $('#vista');
  if (S.rv === null) { v.innerHTML = '<div class="cargando">Cargando el filtro…</div>'; cargar(['rv']).then(() => { if (UI.tab === 'filtro') renderFiltro(); pintarBadgeFiltro(); }).catch((e) => fallo(e, 'No se pudo cargar')); return; }
  if (UI.rvPaso === 'clasificar' && !S.cargado.angulos) cargar(['angulos']).then(() => UI.tab === 'filtro' && renderFiltro());
  const f = rvActual();
  const deshacer = UI.rvUltimo ? `<div class="rv-barra"><span>Último: ${UI.rvUltimo.estado === 'descartado' ? 'descartado' : UI.rvUltimo.estado === 'pasa' ? 'pasó' : 'a Ideas'}</span><button type="button" id="rv-deshacer">Deshacer</button></div>` : '';
  if (!f) {
    v.innerHTML = deshacer + `<div class="vacio">${UI.rvPaso === 'descarte'
      ? (nC ? `No queda nada por descartar.<br>Seguí con <b>2 · Clasificar</b> (${nC}).` : 'Subí un CSV de Instagram con el <b>+</b> de arriba (el reporte con POST URL, LIKES, VIEWS, USERNAME y POST CAPTION).<br><br>Primero descartás rápido; después clasificás lo que quedó y pasa a Ideas.')
      : (nP ? `Nada para clasificar todavía.<br>Pasá primero por <b>1 · Descarte rápido</b> (${nP}).` : 'Nada para clasificar. Subí otro CSV para seguir.')}</div>`;
    const d = $('#rv-deshacer', v); if (d) d.onclick = rvDeshacer;
    return;
  }
  const n = (x, t) => x != null ? `<span><b>${numAbrev(x)}</b> ${t}</span>` : '';
  const fecha = f.publicado_en ? new Date(f.publicado_en).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const info = `<div class="rv-info"><a href="${esc(f.url)}" target="_blank" rel="noopener">@${esc(f.usuario || 'sin usuario')} ↗</a><small>${fecha}</small></div>
    <div class="rv-nums">${n(f.views, 'views')}${n(f.likes, 'likes')}${n(f.comentarios, 'com.')}${n(f.reposts, 'reposts')}</div>`;
  const video = `<div class="rv-video"><iframe src="https://www.instagram.com/p/${esc(f.codigo)}/embed/" title="Post de @${esc(f.usuario || '')}" allowfullscreen scrolling="no" loading="eager"></iframe></div>`;
  if (UI.rvPaso === 'descarte') {
    v.innerHTML = deshacer + video + info + `<div class="rv-sino"><button type="button" id="rv-no">✕ No va</button><button type="button" class="si" id="rv-si">✓ Va</button></div>`;
    $('#rv-no', v).onclick = () => rvMarcar(f, 'descartado');
    $('#rv-si', v).onclick = () => rvMarcar(f, 'pasa');
  } else {
    const d = UI.rvDraft;
    const fmtSel = idFormatos(d.formato);
    const fmtBtns = [...RV_FORMATOS, ...fmtSel.filter((x) => !RV_FORMATOS.includes(x))];
    const angPrinc = RV_ANGULOS.map((nm) => S.angulos.find((a) => norm(a.nombre) === norm(nm))).filter(Boolean);
    v.innerHTML = deshacer + video + info + `<div class="bloque">
      <div class="campo"><div class="lbl">Formato</div><div class="opciones" id="rv-fmt">${fmtBtns.map((x) => `<button type="button" data-f="${esc(x)}" aria-pressed="${fmtSel.includes(x)}">${esc(x)}</button>`).join('')}<button type="button" id="rv-fmt-otro">Otro…</button></div></div>
      <div class="campo"><div class="lbl">Ángulo</div><div class="opciones" id="rv-ang">${angPrinc.map((a) => `<button type="button" data-a="${a.id}" aria-pressed="${String(d.angulo) === String(a.id)}">${esc(a.nombre)}</button>`).join('')}<button type="button" id="rv-ang-otro" aria-pressed="${!!d.angulo && !angPrinc.some((a) => String(a.id) === String(d.angulo))}">${d.angulo && !angPrinc.some((a) => String(a.id) === String(d.angulo)) ? esc((angulo(d.angulo) || {}).nombre || 'Otro') : 'Otro…'}</button></div></div>
      <div class="campo"><label for="rv-apl">Cómo lo aplicaríamos</label><textarea id="rv-apl" rows="2">${esc(d.aplicacion)}</textarea></div>
      <label class="toggle">Guardar como hook (no como idea)<input type="checkbox" id="rv-hook" ${d.hook ? 'checked' : ''}></label>
    </div>
    <div class="rv-sino"><button type="button" id="rv-desc">Descartar</button><button type="button" class="si" id="rv-ok">${d.hook ? 'A Hooks' : 'A Ideas'}</button></div>`;
    autoAlto(v);
    const leerRv = () => { d.aplicacion = $('#rv-apl', v).value; d.hook = $('#rv-hook', v).checked; };
    $$('#rv-fmt [data-f]', v).forEach((b) => b.onclick = () => { leerRv(); d.formato = toggleEn(d.formato, b.dataset.f); renderFiltro(); });
    $('#rv-fmt-otro', v).onclick = () => { leerRv(); hoja({ titulo: 'Otro formato', items: FORMATOS.filter((x) => !fmtBtns.includes(x)).map((x) => ({ texto: x, fn: () => { d.formato = toggleEn(d.formato, x); renderFiltro(); } })) }); };
    $$('#rv-ang [data-a]', v).forEach((b) => b.onclick = () => { leerRv(); d.angulo = String(d.angulo) === b.dataset.a ? '' : b.dataset.a; renderFiltro(); });
    $('#rv-ang-otro', v).onclick = () => { leerRv(); hoja({ titulo: 'Ángulo', items: CATEGORIAS.flatMap((c) => { const as = S.angulos.filter((a) => (a.categoria || 'Otros') === c && a.activo !== 0); return as.length ? [{ grupo: c }, ...as.map((a) => ({ texto: a.nombre, color: catVar(c), sel: String(d.angulo) === String(a.id), fn: () => { d.angulo = String(a.id); renderFiltro(); } }))] : []; }) }); };
    $('#rv-hook', v).onchange = () => { leerRv(); renderFiltro(); };
    $('#rv-desc', v).onclick = () => rvMarcar(f, 'descartado');
    $('#rv-ok', v).onclick = () => { leerRv(); rvGuardar(f); };
  }
  const dh = $('#rv-deshacer', v); if (dh) dh.onclick = rvDeshacer;
}

function rvParsearCsv(txt) {
  txt = txt.replace(/^﻿/, '');
  const filas = []; let fila = [], campo = '', comillas = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (comillas) { if (c === '"') { if (txt[i + 1] === '"') { campo += '"'; i++; } else comillas = false; } else campo += c; }
    else if (c === '"') comillas = true;
    else if (c === ',') { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; fila.push(campo); campo = ''; if (fila.some((x) => x !== '')) filas.push(fila); fila = []; }
    else campo += c;
  }
  fila.push(campo); if (fila.some((x) => x !== '')) filas.push(fila);
  if (!filas.length) return [];
  const cab = filas[0].map((h) => norm(h).replace(/[^a-z]/g, ''));
  const col = (...ns) => cab.findIndex((h) => ns.includes(h));
  const ix = { url: col('posturl', 'url', 'link', 'permalink'), publicado_en: col('postat', 'fecha', 'date', 'timestamp'), likes: col('likes', 'like'), comentarios: col('comments', 'comentarios'), reposts: col('repost', 'reposts', 'shares'), views: col('views', 'plays', 'reproducciones'), usuario: col('username', 'usuario', 'owner'), caption: col('postcaption', 'caption', 'texto') };
  if (ix.url === -1) throw new Error('El CSV no tiene columna de link (POST URL).');
  return filas.slice(1).map((f) => Object.fromEntries(Object.entries(ix).filter(([, k]) => k !== -1).map(([n, k]) => [n, (f[k] || '').trim()]))).filter((f) => /instagram\.com/.test(f.url));
}
async function rvSubirCsv(file) {
  if (!file) return;
  try {
    const filas = rvParsearCsv(await file.text());
    if (!filas.length) { toast('El CSV no tiene posts de Instagram.', { error: true }); return; }
    const r = await post('/api/revisar', { filas, lote: file.name });
    const n = r.nuevos - (r.pocos_likes || 0);
    toast(`${n} ${n === 1 ? 'post nuevo' : 'posts nuevos'} para filtrar${r.pocos_likes ? ` · ${r.pocos_likes} descartados solos (pocos likes)` : ''}${r.repetidos ? ` · ${r.repetidos} ya estaban` : ''}.`);
    UI.rvPaso = 'descarte'; await cargar(['rv']); renderFiltro(); pintarBadgeFiltro();
  } catch (e) { fallo(e, 'No se pudo subir el CSV'); }
}
let rvOcupado = false;
function rvMover(f, estado, idea_id = null) {
  const antes = f.estado;
  S.rvConteo[antes] = Math.max(0, (S.rvConteo[antes] || 1) - 1);
  S.rvConteo[estado] = (S.rvConteo[estado] || 0) + 1;
  if (estado === 'pasa' || estado === 'pendiente') f.estado = estado; else S.rv = S.rv.filter((x) => x.codigo !== f.codigo);
  UI.rvUltimo = { fila: { ...f, estado: antes }, estado, antes, idea_id };
  if (UI.rvPaso === 'clasificar') UI.rvDraft = { formato: '', angulo: '', aplicacion: '', hook: false };
}
async function rvMarcar(f, estado) {
  if (rvOcupado) return; rvOcupado = true;
  try { await patch('/api/revisar/' + encodeURIComponent(f.codigo), { estado }); rvMover(f, estado); renderFiltro(); pintarBadgeFiltro(); }
  catch (e) { fallo(e, 'No se pudo guardar'); } finally { rvOcupado = false; }
}
async function rvGuardar(f) {
  if (rvOcupado) return; rvOcupado = true;
  const d = UI.rvDraft;
  try {
    const row = await post('/api/ideas', { url: f.url, tipo: d.hook ? 'hook' : 'post', formato: d.formato || null, angulo_ids: d.angulo ? [Number(d.angulo)] : [], aplicacion: d.aplicacion.trim() || null, caption: f.caption || null, creador: f.usuario || null, likes: f.likes, comentarios: f.comentarios, views: f.views, origen: 'csv' });
    idReemplazar(row);
    await patch('/api/revisar/' + encodeURIComponent(f.codigo), { estado: 'guardado', idea_id: row.id });
    if (!row.foto_v) post('/api/foto-idea/' + row.id, {}).then((r) => { row.foto_v = r.foto_v; }).catch(() => {});
    const hook = d.hook;
    rvMover(f, 'guardado', row.id); renderFiltro(); pintarBadgeFiltro();
    toast(hook ? 'Pasó a Hooks.' : 'Pasó a Ideas.');
  } catch (e) { fallo(e, 'No se pudo pasar a Ideas'); } finally { rvOcupado = false; }
}
async function rvDeshacer() {
  const u = UI.rvUltimo; if (!u || rvOcupado) return; rvOcupado = true;
  try {
    if (u.idea_id) { await del('/api/ideas/' + u.idea_id); S.ideas = S.ideas.filter((i) => i.id !== u.idea_id); }
    await patch('/api/revisar/' + encodeURIComponent(u.fila.codigo), { estado: u.antes });
    S.rv = [u.fila, ...S.rv.filter((x) => x.codigo !== u.fila.codigo)];
    S.rvConteo[u.estado] = Math.max(0, (S.rvConteo[u.estado] || 1) - 1);
    S.rvConteo[u.antes] = (S.rvConteo[u.antes] || 0) + 1;
    UI.rvPaso = u.antes === 'pendiente' ? 'descarte' : 'clasificar';
    UI.rvUltimo = null; renderFiltro(); pintarBadgeFiltro();
  } catch (e) { fallo(e, 'No se pudo deshacer'); } finally { rvOcupado = false; }
}

/* =====================================================================
   HISTORIAS
   ===================================================================== */
const hsGuionDe = (h) => { try { const g = JSON.parse((h && h.guion) || '[]'); return Array.isArray(g) ? g : []; } catch (e) { return []; } };

function renderHistorias() {
  const top = $('#top');
  top.innerHTML = `<div class="top-fila"><h1>Historias<small>${S.historias.length} secuencias</small></h1><button type="button" class="top-btn mas" id="hs-nueva" aria-label="Nueva secuencia">${ICO.mas}</button></div>`;
  $('#hs-nueva').onclick = () => hsNueva(hoyISO());
  const v = $('#vista');
  if (!S.cargado.historias) { v.innerHTML = '<div class="cargando">Cargando historias…</div>'; return; }
  const card = (h) => {
    const g = hsGuionDe(h); const an = angulo(h.angulo_id);
    const tasa = h.aperturas ? Math.round((h.respuestas || 0) / h.aperturas * 100) : null;
    const fe = soloFecha(h.fecha); const d = fe ? new Date(fe + 'T12:00:00') : null;
    return `<div class="card" data-hs="${h.id}" role="button" tabindex="0" style="--est:${an ? catVar(an.categoria) : 'var(--line)'}">
      <div class="thumb" style="background:linear-gradient(160deg,#2B2622,#161616);color:#F5B57A;font-size:20px;line-height:1.05">${d ? d.getDate() : '—'}<br><span style="font-size:10px;color:#bbb;text-transform:uppercase">${d ? DIAS_LARGO[(d.getDay() + 6) % 7].slice(0, 3) : ''}</span></div>
      <div class="card-c"><div class="card-t">${esc(h.tema || 'Sin tema')}</div>
        <div class="card-m">${g.length ? `<b>${g.length} placa${g.length === 1 ? '' : 's'}</b>` : '<span>Sin guion</span>'}${an ? `<span>${esc(an.nombre)}</span>` : ''}${h.palabra_clave ? `<span>«${esc(h.palabra_clave)}»</span>` : ''}</div>
        ${h.aperturas != null ? `<div class="card-pie"><span class="marca-chica">${numAbrev(h.aperturas)} aperturas · ${h.respuestas || 0} resp.${tasa != null ? ' (' + tasa + '%)' : ''}${h.calificados ? ' · ' + h.calificados + ' calif.' : ''}</span></div>` : ''}
      </div></div>`;
  };
  // Lista entera por semana, lo más nuevo arriba (son pocas secuencias: con una
  // semana por pantalla casi siempre se veía vacío).
  const sinFecha = S.historias.filter((h) => !h.fecha);
  const grupos = {};
  S.historias.filter((h) => h.fecha).forEach((h) => { const l = fmtFecha(lunesDe(new Date(soloFecha(h.fecha) + 'T12:00:00'))); (grupos[l] = grupos[l] || []).push(h); });
  const lunesHoy = fmtFecha(lunesDe(new Date()));
  let html = '';
  if (sinFecha.length) html += `<section class="dia"><div class="dia-h"><h2>Sin fecha</h2><small>${sinFecha.length}</small></div>${sinFecha.map(card).join('')}</section>`;
  Object.keys(grupos).sort((a, b) => b.localeCompare(a)).forEach((l) => {
    const a = new Date(l + 'T12:00:00'); const b = new Date(sumarDias(l, 6) + 'T12:00:00');
    html += `<section class="dia"><div class="dia-h ${l === lunesHoy ? 'hoy' : ''}"><h2>${esc(semanaInfo(l).labelSemana)}</h2><small>${a.getDate()} ${MESES[a.getMonth()].slice(0, 3)} – ${b.getDate()} ${MESES[b.getMonth()].slice(0, 3)}${l === lunesHoy ? ' · esta semana' : ''}</small></div>
      ${grupos[l].sort((x, y) => soloFecha(y.fecha).localeCompare(soloFecha(x.fecha))).map(card).join('')}</section>`;
  });
  v.innerHTML = html || `<div class="vacio">Sin secuencias todavía.<br>Tocá <b>+</b> para armar la primera.</div>`;
  $$('[data-hs]', v).forEach((c) => c.onclick = () => abrirHistoria(Number(c.dataset.hs)));
}

function hsNueva(fecha) {
  hoja({ titulo: 'Nueva secuencia', html: `<div class="pad">
      <div class="campo"><label for="nh-tema">Tema</label><input id="nh-tema" placeholder="De qué va la secuencia"></div>
      <div class="campo"><label for="nh-fecha">Fecha</label><input type="date" id="nh-fecha" value="${typeof fecha === 'string' ? esc(fecha) : ''}"></div>
      <button type="button" class="btn pri ancho" id="nh-ok">Crear y abrir</button></div>`,
    alAbrir: (h, cerrar) => {
      setTimeout(() => $('#nh-tema', h).focus(), 250);
      $('#nh-ok', h).onclick = async () => {
        const tema = $('#nh-tema', h).value.trim(); if (!tema) { $('#nh-tema', h).focus(); return; }
        const fe = $('#nh-fecha', h).value;
        try { const { id } = await post('/api/historias', { tema, fecha: fe || undefined, semana: fe ? semanaInfo(fe).labelSemana : undefined }); await cerrar(); await cargar(['historias']); renderHistorias(); abrirHistoria(id); }
        catch (e) { fallo(e, 'No se pudo crear'); }
      };
    } });
}

function abrirHistoria(id) {
  const h = S.historias.find((x) => x.id === id); if (!h) return;
  let guion = hsGuionDe(h).map((f) => ({ tipo: f.tipo || 'gancho', texto: f.texto || '', nota: f.nota || '' }));
  let sel = 0; let sucio = false; let ficha = null;
  const marcar = () => { sucio = true; const b = $('#h-guardar', ficha.el); if (b) b.disabled = false; };
  const palabra = () => (ficha && $('#h-palabra_clave', ficha.el) ? $('#h-palabra_clave', ficha.el).value : h.palabra_clave) || '';
  const kicker = (t) => (HS_TIPOS.find((x) => x[0] === t) || HS_TIPOS[0])[1];
  const placasHtml = () => `<div class="placas" id="h-placas">${guion.map((f, i) => `<button type="button" class="placa-prev ${i === sel ? 'sel' : ''}" data-p="${i}"><span class="k">${i + 1} · ${kicker(f.tipo)}</span><span class="t">${esc(f.texto) || '<i style="opacity:.5">Sin texto</i>'}</span>${f.tipo === 'cta' && palabra() ? `<span class="c">Respondé «${esc(palabra())}»</span>` : ''}</button>`).join('')}<button type="button" class="placa-prev nueva" id="h-add">+ Placa</button></div>`;
  const edHtml = () => { const f = guion[sel]; if (!f) return ''; return `<div class="placa-ed">
      <div class="fila"><b>Placa ${sel + 1}</b><span class="sp"></span>
        <button type="button" data-mov="-1" aria-label="Mover antes" ${sel === 0 ? 'disabled' : ''}>${ICO.izq}</button>
        <button type="button" data-mov="1" aria-label="Mover después" ${sel === guion.length - 1 ? 'disabled' : ''}>${ICO.der}</button>
        <button type="button" data-borrar aria-label="Borrar placa">${ICO.basura}</button></div>
      <select id="h-p-tipo" style="margin-bottom:6px">${HS_TIPOS.map(([k, l]) => `<option value="${k}" ${f.tipo === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <textarea id="h-p-texto" placeholder="Texto de la placa…">${esc(f.texto)}</textarea>
      <input id="h-p-nota" placeholder="Nota visual: qué se ve, sticker, audio" value="${esc(f.nota)}">
    </div>`; };
  const num = (k, l) => `<div class="campo"><label for="h-${k}">${l}</label><input id="h-${k}" data-k="${k}" type="number" inputmode="numeric" value="${h[k] ?? ''}"></div>`;
  const cuerpo = `
    <div class="bloque">
      <div class="campo"><label for="h-tema">Tema</label><input id="h-tema" data-k="tema" value="${esc(h.tema || '')}"></div>
      <div class="dos"><div class="campo"><label for="h-fecha">Fecha</label><input id="h-fecha" data-k="fecha" type="date" value="${esc(soloFecha(h.fecha))}"></div>
      <div class="campo"><label for="h-angulo_id">Ángulo</label><select id="h-angulo_id" data-k="angulo_id">${opcionesAngulo(h.angulo_id)}</select></div></div>
      <div class="campo"><label for="h-idea">Idea</label><textarea id="h-idea" data-k="idea" rows="2" placeholder="De qué va y qué querés que pase al final">${esc(h.idea || '')}</textarea></div>
    </div>
    <div class="bloque"><h3>Guion</h3><div id="h-guion">${placasHtml()}${edHtml()}</div></div>
    <div class="bloque"><h3>ManyChat</h3>
      <div class="dos"><div class="campo"><label for="h-palabra_clave">Palabra clave</label><input id="h-palabra_clave" data-k="palabra_clave" value="${esc(h.palabra_clave || '')}"></div>
      <div class="campo"><label for="h-etiqueta_manychat">Etiqueta</label><input id="h-etiqueta_manychat" data-k="etiqueta_manychat" value="${esc(h.etiqueta_manychat || '')}"></div></div>
      <div class="campo"><label for="h-recurso_id">Recurso</label><select id="h-recurso_id" data-k="recurso_id"><option value="">—</option>${S.recursos.map((r) => `<option value="${r.id}" ${r.id === h.recurso_id ? 'selected' : ''}>${esc(r.nombre)}</option>`).join('')}</select></div>
      <div class="campo"><label for="h-link_manychat">Link al flujo</label><input id="h-link_manychat" data-k="link_manychat" type="url" value="${esc(h.link_manychat || '')}"></div>
    </div>
    <details class="bloque" ${h.aperturas != null ? 'open' : ''}><summary>Números</summary><div class="dos">${num('aperturas', 'Aperturas')}${num('respuestas', 'Respuestas')}${num('calificados', 'Calificados')}${num('formularios', 'Formularios')}</div></details>
    <details class="bloque"><summary>Abridores outbound</summary>${[1, 2, 3, 4].map((n) => `<div class="campo"><label for="h-abridor_${n}">Abridor ${'ABCD'[n - 1]} <button type="button" class="acc-mini" data-copiar="h-abridor_${n}">${ICO.copiar}Copiar</button></label><textarea id="h-abridor_${n}" data-k="abridor_${n}" rows="2">${esc(h['abridor_' + n] || '')}</textarea></div>`).join('')}</details>`;

  ficha = abrirFicha({
    titulo: h.tema || 'Secuencia', cuerpo,
    pie: `<button type="button" class="btn pri" id="h-guardar" disabled>Guardar</button>`,
    sucia: () => sucio,
    menu: () => [{ texto: 'Eliminar secuencia', rojo: true, fn: async () => { if (!(await confirmar('¿Eliminar esta secuencia?'))) return; try { await del('/api/historias/' + h.id); S.historias = S.historias.filter((x) => x.id !== h.id); ficha.cerrar(true); renderHistorias(); toast('Eliminada.'); } catch (e) { fallo(e, 'No se pudo eliminar'); } } }],
  });
  const host = ficha.el;
  const pintarGuion = () => { $('#h-guion', host).innerHTML = placasHtml() + edHtml(); cablearGuion(); autoAlto($('#h-guion', host)); };
  const cablearGuion = () => {
    $$('[data-p]', host).forEach((b) => b.onclick = () => { sel = Number(b.dataset.p); pintarGuion(); });
    $('#h-add', host).onclick = () => { guion.push({ tipo: guion.length ? 'valor' : 'gancho', texto: '', nota: '' }); sel = guion.length - 1; marcar(); pintarGuion(); setTimeout(() => { const t = $('#h-p-texto', host); if (t) t.focus(); const pl = $('#h-placas', host); pl.scrollLeft = pl.scrollWidth; }, 50); };
    const t = $('#h-p-texto', host); if (!t) return;
    t.oninput = () => { guion[sel].texto = t.value; marcar(); const prev = $(`[data-p="${sel}"] .t`, host); if (prev) prev.textContent = t.value || 'Sin texto'; };
    $('#h-p-nota', host).oninput = (e) => { guion[sel].nota = e.target.value; marcar(); };
    $('#h-p-tipo', host).onchange = (e) => { guion[sel].tipo = e.target.value; marcar(); pintarGuion(); };
    $$('[data-mov]', host).forEach((b) => b.onclick = () => { const j = sel + Number(b.dataset.mov); [guion[sel], guion[j]] = [guion[j], guion[sel]]; sel = j; marcar(); pintarGuion(); });
    $('[data-borrar]', host).onclick = async () => { if (guion[sel].texto && !(await confirmar('¿Borrar esta placa?', 'Borrar'))) return; guion.splice(sel, 1); sel = Math.max(0, sel - 1); marcar(); pintarGuion(); };
  };
  cablearGuion();
  $$('[data-k]', host).forEach((n) => { n.addEventListener('input', marcar); n.addEventListener('change', marcar); });
  $$('[data-copiar]', host).forEach((b) => b.onclick = (e) => { e.preventDefault(); const v = $('#' + b.dataset.copiar, host).value.trim(); if (v) copiar(v); });
  $('#h-guardar', host).onclick = async () => {
    const body = {};
    $$('[data-k]', host).forEach((n) => { body[n.dataset.k] = n.value.trim(); });
    ['aperturas', 'respuestas', 'calificados', 'formularios', 'angulo_id', 'recurso_id'].forEach((k) => { body[k] = body[k] === '' ? null : Number(body[k]); });
    body.semana = body.fecha ? semanaInfo(body.fecha).labelSemana : null;
    body.guion = JSON.stringify(guion.filter((f) => f.texto.trim() || f.nota.trim()));
    if (!body.tema) { toast('Falta el tema.', { error: true }); return; }
    const b = $('#h-guardar', host); b.disabled = true; b.textContent = 'Guardando…';
    try { await patch('/api/historias/' + h.id, body); sucio = false; await cargar(['historias']); ficha.cerrar(true); renderHistorias(); toast('Guardado.'); }
    catch (e) { b.disabled = false; b.textContent = 'Guardar'; fallo(e, 'No se pudo guardar'); }
  };
}

/* =====================================================================
   ÁNGULOS
   ===================================================================== */
function renderAngulos() {
  const top = $('#top');
  const c = UI.angCat;
  top.innerHTML = `<div class="top-fila"><h1>Ángulos</h1><button type="button" class="top-btn mas" id="an-nuevo" aria-label="Nuevo ángulo">${ICO.mas}</button></div>
    <nav class="top-sub">${[['', 'Todos'], ...CATEGORIAS.map((x) => [x, x])].map(([k, l]) => `<button data-c="${esc(k)}" aria-current="${c === k}">${l}<i>${S.angulos.filter((a) => !k || (a.categoria || 'Otros') === k).length}</i></button>`).join('')}</nav>`;
  $$('.top-sub button', top).forEach((b) => b.onclick = () => { UI.angCat = b.dataset.c; renderAngulos(); });
  $('#an-nuevo').onclick = () => abrirAngulo(null);
  const v = $('#vista');
  if (!S.cargado.angulos) { v.innerHTML = '<div class="cargando">Cargando…</div>'; return; }
  const uso = {}; S.piezas.forEach((p) => { if (p.angulo_id) uso[p.angulo_id] = (uso[p.angulo_id] || 0) + 1; });
  const usoI = {}; S.ideas.forEach((i) => i.angulo_ids.forEach((a) => { usoI[a] = (usoI[a] || 0) + 1; }));
  const rel = (a) => RELEVANCIAS.indexOf(a.relevancia);
  let html = '';
  (c ? [c] : CATEGORIAS).forEach((cat) => {
    const as = S.angulos.filter((a) => (a.categoria || 'Otros') === cat).sort((a, b) => (b.activo !== 0) - (a.activo !== 0) || rel(b) - rel(a) || a.nombre.localeCompare(b.nombre, 'es'));
    if (!as.length) return;
    if (!c) html += `<div class="cat-h" style="--cat:${catVar(cat)}">${cat}</div>`;
    html += as.map((a) => `<button type="button" class="ang ${a.activo === 0 ? 'off' : ''}" data-an="${a.id}" style="--cat:${catVar(cat)}"><span class="ang-dot"></span>
      <span class="ang-c"><b>${esc(a.nombre)}</b><small>${[a.relevancia, a.lugar, a.formatos_sugeridos, a.activo === 0 ? 'inactivo' : ''].filter(Boolean).map(esc).join(' · ')}</small></span>
      <span class="ang-n"><b>${uso[a.id] || 0}</b>piezas${usoI[a.id] ? `<br>${usoI[a.id]} ideas` : ''}</span></button>`).join('');
  });
  v.innerHTML = html || '<div class="vacio">Sin ángulos todavía.</div>';
  $$('[data-an]', v).forEach((b) => b.onclick = () => abrirAngulo(Number(b.dataset.an)));
}

function abrirAngulo(id) {
  const a = id ? S.angulos.find((x) => x.id === id) : { nombre: '', categoria: UI.angCat || 'Problema', relevancia: 'Media', lugar: '', formatos_sugeridos: '', activo: 1 };
  if (!a) return;
  let fmts = a.formatos_sugeridos || '';
  const ficha = abrirFicha({
    titulo: id ? a.nombre : 'Nuevo ángulo',
    cuerpo: `<div class="bloque">
      <div class="campo"><label for="a-nombre">Nombre</label><input id="a-nombre" value="${esc(a.nombre)}"></div>
      <div class="campo"><div class="lbl">Categoría</div><div class="opciones" id="a-cat">${CATEGORIAS.map((c) => `<button type="button" data-v="${c}" aria-pressed="${(a.categoria || 'Otros') === c}">${c}</button>`).join('')}</div></div>
      <div class="campo"><div class="lbl">Relevancia</div><div class="opciones" id="a-rel">${RELEVANCIAS.map((c) => `<button type="button" data-v="${c}" aria-pressed="${a.relevancia === c}">${c}</button>`).join('')}</div></div>
      <div class="campo"><label for="a-lugar">Lugar</label><select id="a-lugar">${opciones(LUGARES, a.lugar)}</select></div>
      <div class="campo"><div class="lbl">Formatos sugeridos</div><div class="opciones" id="a-fmt">${FORMATOS_ANGULO.map((c) => `<button type="button" data-v="${c}" aria-pressed="${idFormatos(fmts).includes(c)}">${c}</button>`).join('')}</div></div>
      <label class="toggle">Activo<input type="checkbox" id="a-activo" ${a.activo !== 0 ? 'checked' : ''}></label>
    </div>`,
    pie: `<button type="button" class="btn pri" id="a-guardar">Guardar</button>`,
    menu: id ? () => [{ texto: 'Eliminar ángulo', rojo: true, fn: async () => { if (!(await confirmar('¿Eliminar? Las piezas que lo usan quedan sin ángulo.'))) return; try { await del('/api/angulos/' + id); S.angulos = S.angulos.filter((x) => x.id !== id); ficha.cerrar(true); renderAngulos(); toast('Eliminado.'); } catch (e) { fallo(e, 'No se pudo eliminar'); } } }] : null,
  });
  const h = ficha.el; let cat = a.categoria || 'Otros', rel = a.relevancia || '';
  $$('#a-cat button', h).forEach((b) => b.onclick = () => { cat = b.dataset.v; $$('#a-cat button', h).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
  $$('#a-rel button', h).forEach((b) => b.onclick = () => { rel = b.dataset.v; $$('#a-rel button', h).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
  $$('#a-fmt button', h).forEach((b) => b.onclick = () => { fmts = toggleEn(fmts, b.dataset.v); b.setAttribute('aria-pressed', String(idFormatos(fmts).includes(b.dataset.v))); });
  $('#a-guardar', h).onclick = async () => {
    const body = { nombre: $('#a-nombre', h).value.trim(), categoria: cat, relevancia: rel, lugar: $('#a-lugar', h).value, formatos_sugeridos: fmts, activo: $('#a-activo', h).checked ? 1 : 0 };
    if (!body.nombre) { toast('Falta el nombre.', { error: true }); return; }
    try { if (id) await patch('/api/angulos/' + id, body); else await post('/api/angulos', body); await cargar(['angulos']); ficha.cerrar(true); renderAngulos(); toast('Guardado.'); }
    catch (e) { fallo(e, 'No se pudo guardar'); }
  };
}

/* ================= arranque ================= */
let arrancado = false;
async function arrancar() {
  if (!token()) { mostrarLogin(); return; }
  $$('#tabs button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.tab === UI.tab)));
  render();
  try {
    await cargar(['angulos', 'piezas', 'recursos']);
    render();
    await cargar(['ideas', 'historias', 'vistas']);
    render();
    cargar(['rv']).then(pintarBadgeFiltro).catch(() => {});
  } catch (e) { if (e.message !== 'unauthorized') $('#vista').innerHTML = `<div class="vacio">No se pudo conectar.<br><button type="button" class="btn" style="margin-top:14px" onclick="location.reload()">Reintentar</button></div>`; }
  if (!arrancado) {
    arrancado = true;
    // Al volver a la app (estaba en segundo plano), trae lo nuevo sin tocar una ficha abierta.
    let ultima = Date.now();
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible' || Date.now() - ultima < 30000) return;
      ultima = Date.now();
      try { await cargar(['piezas', 'ideas', 'historias', 'angulos']); if (!fichaActual && !document.querySelector('.hoja')) render(); } catch (e) {}
    });
  }
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
arrancar();
})();
