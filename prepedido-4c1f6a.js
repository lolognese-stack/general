/* Pre-pedido (#prepedido): el viaje día por día, Desde → Hasta + tours, antes de crear el pedido.
   Solo arma la base: una vez creado el pedido, todo cambio se hace en el Itinerario de la cotización.
   Lo que se ve acá es lo que se arma: el sistema solo agrega traslados (tabla de Rutas) y hoteles por Nivel.
   Una sola pantalla para el Inbox, la pestaña WhatsApp y Cotizaciones (nuevo pedido).
   Habla con /api/ct/pre-pedido/* (datos, precarga, previa, paquete) y /api/ct/pedidos.
   Uso: window.prePedido.abrir({ datos | cargando, plan, chat, aviso, extra, onListo }) */
(function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const clave = (c) => { const n = norm(c); return /aguas calientes|machu ?picchu pueblo/.test(n) ? 'aguas calientes' : n === 'cuzco' ? 'cusco' : n; };
  const misma = (a, b) => !!a && !!b && clave(a) === clave(b);
  const esLlegada = (c) => norm(c) === 'llegada';
  const esSalida = (c) => norm(c) === 'salida';
  const esLima = (c) => /^lima$/i.test(String(c || '').trim());
  const hoyPeru = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const usuario = () => { try { return localStorage.getItem('ct_usuario') || localStorage.getItem('op_usuario') || localStorage.getItem('ib_nombre') || ''; } catch { return ''; } };
  const avisar = (t, tipo) => { if (typeof window.toast === 'function') window.toast(t, tipo ? { tipo, ms: 5000 } : {}); };
  const confirmar = (t) => (typeof window.preguntar === 'function' ? window.preguntar(t) : Promise.resolve(confirm(t)));
  const ICO_OJO = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>';
  const ICO_X = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  const ICO_PLEGAR = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
  const ICO_CHAT = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  const ICO_TRES = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
  const usd = (c) => `US$ ${(c / 100).toLocaleString('es-PE', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  // Países más comunes de quienes escriben; si el chat trae otro, se agrega a la lista.
  const PAISES = ['Argentina', 'Bolivia', 'Brasil', 'Canadá', 'Chile', 'Colombia', 'Costa Rica', 'Ecuador', 'El Salvador', 'España', 'Estados Unidos',
    'Guatemala', 'Honduras', 'México', 'Nicaragua', 'Panamá', 'Paraguay', 'Perú', 'Puerto Rico', 'República Dominicana', 'Uruguay', 'Venezuela',
    'Alemania', 'Australia', 'Francia', 'Italia', 'Países Bajos', 'Portugal', 'Reino Unido', 'Suiza'];

  async function api(ruta, opt = {}) {
    const r = await fetch('/api/ct/' + ruta, {
      method: opt.method || (opt.body ? 'POST' : 'GET'),
      headers: { 'x-crm-token': localStorage.getItem('crm_token') || '', 'x-crm-usuario': encodeURIComponent(usuario()), ...(opt.body ? { 'content-type': 'application/json' } : {}) },
      body: opt.body ? JSON.stringify(opt.body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { const g = document.getElementById('gate'); if (g && !window.crmRol) g.style.display = 'flex'; throw new Error('unauthorized'); }
    if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.datos = j; throw e; }
    return j;
  }

  // Catálogo de la pantalla (ciudades, rutas, tours, paquetes, medios): una vez cada 5 minutos.
  let cache = null, cacheAt = 0;
  function cargarDatos() {
    if (!cache || Date.now() - cacheAt > 300e3) {
      cacheAt = Date.now();
      cache = Promise.all([api('pre-pedido/datos'), api('paquetes').then((r) => r.paquetes || []).catch(() => [])])
        .then(([d, paquetes]) => ({ ...d, paquetes }))
        .catch((e) => { cache = null; throw e; });
    }
    return cache;
  }

  // ---------- estado ----------
  let st = null;
  const llaveTour = (t) => (t.servicio_id ? 's' + t.servicio_id : t.web_id ? 'w' + t.web_id + (t.web_dia ? ':' + t.web_dia : '') : null);
  function infoDe(t) {
    const k = llaveTour(t);
    if (k && st.nombres.has(k)) return st.nombres.get(k);
    if (t.servicio_id || (t.web_id && !t.web_dia)) {
      const x = st.datos.tours.find((y) => (t.servicio_id ? y.servicio_id === t.servicio_id : y.web_id === t.web_id));
      if (x) return { nombre: x.nombre, ciudad: x.ciudad, dias: x.dias || 1, con_precio: x.con_precio, termina: x.termina };
    }
    return t.texto ? { nombre: t.texto, dias: 1 } : { nombre: 'Tour', dias: 1 };
  }

  // ---------- abrir / cerrar ----------
  const chatPlegado = () => { try { return localStorage.getItem('pp_chat_plegado') === '1'; } catch { return false; } };
  function abrir(o = {}) {
    cerrar(true);
    st = {
      o, extra: o.extra || {},
      viaje: null, dias: [], previa: null, seq: 0, timer: null, sucio: false, enviando: false,
      nombres: new Map(), reemplaza: null, foco: document.activeElement, datos: null, pop: null,
    };
    const raiz = document.createElement('div');
    raiz.className = 'pp' + (o.chat ? ' pp-con-chat' + (chatPlegado() ? ' pp-chat-plegado' : '') : '');
    raiz.id = 'pp';
    raiz.setAttribute('role', 'dialog');
    raiz.setAttribute('aria-modal', 'true');
    raiz.setAttribute('aria-labelledby', 'pp-tit');
    raiz.innerHTML = `
      ${o.chat ? `<aside class="pp-chat" aria-label="Chat con el cliente (solo lectura)">
        <header class="pp-chat-cab"><b>Chat${o.chat.titulo ? ' con ' + esc(o.chat.titulo) : ''}</b><span>solo lectura</span>
          <button type="button" class="pp-ico pp-chat-plegar" id="pp-chat-plegar" aria-label="Plegar el chat" aria-expanded="true" aria-controls="pp-chat-hilo">${ICO_PLEGAR}</button></header>
        <div class="pp-chat-hilo" id="pp-chat-hilo"></div>
        <button type="button" class="pp-riel" id="pp-chat-abrir" aria-label="Mostrar el chat" aria-expanded="false" aria-controls="pp-chat-hilo">${ICO_CHAT}<span>Chat</span></button></aside>` : ''}
      <div class="pp-main">
        <header class="pp-cab">
          <div><h2 id="pp-tit">Pre-pedido</h2>
            <p class="pp-sub">Arma la base del viaje. Después de crear el pedido, los cambios se hacen en el Itinerario.</p></div>
          ${o.chat ? '<button type="button" class="btn btn-ghost btn-sm pp-ver-chat" id="pp-ver-chat" aria-expanded="false">Ver el chat</button>' : ''}
          <button type="button" class="pp-cerrar" id="pp-cerrar" aria-label="Cerrar el Pre-pedido">${ICO_X}</button>
        </header>
        <div class="pp-cuerpo" id="pp-cuerpo"><div class="pp-cargando" role="status">${esc(o.cargandoTxt || 'Cargando…')}</div></div>
        <footer class="pp-pie">
          <div class="pp-estado" id="pp-estado" aria-live="polite"></div>
          <div class="pp-total" id="pp-total" aria-live="polite"><small>Total estimado</small><b>—</b></div>
          <button type="button" class="btn btn-ghost" id="pp-cancelar">Cancelar</button>
          <button type="button" class="btn btn-primary" id="pp-ok" disabled>Crear pedido</button>
        </footer>
      </div>
      ${o.chat ? '<div class="pp-velo" id="pp-velo" aria-hidden="true"></div>' : ''}`;
    document.body.appendChild(raiz);
    document.body.classList.add('pp-abierto');
    if (o.chat && o.chat.nodo) montarChat(o.chat.nodo);
    const verChat = raiz.querySelector('#pp-ver-chat');
    const ponerChat = (on) => { raiz.classList.toggle('pp-chat-on', on); if (verChat) { verChat.setAttribute('aria-expanded', String(on)); verChat.textContent = on ? 'Ocultar el chat' : 'Ver el chat'; } };
    if (verChat) verChat.addEventListener('click', () => ponerChat(!raiz.classList.contains('pp-chat-on')));
    // Celular: el chat es una hoja desde abajo; tocar afuera la cierra.
    const velo = raiz.querySelector('#pp-velo'); if (velo) velo.addEventListener('click', () => ponerChat(false));
    const plegar = (si) => {
      raiz.classList.toggle('pp-chat-plegado', si);
      try { localStorage.setItem('pp_chat_plegado', si ? '1' : '0'); } catch { /* sin almacenamiento */ }
      const b1 = raiz.querySelector('#pp-chat-plegar'), b2 = raiz.querySelector('#pp-chat-abrir');
      if (b1) b1.setAttribute('aria-expanded', String(!si));
      if (b2) { b2.setAttribute('aria-expanded', String(!si)); }
      (si ? b2 : b1) && (si ? b2 : b1).focus();
    };
    const bp = raiz.querySelector('#pp-chat-plegar'), ba = raiz.querySelector('#pp-chat-abrir');
    if (bp) bp.addEventListener('click', () => plegar(true));
    if (ba) ba.addEventListener('click', () => plegar(false));
    raiz.querySelector('#pp-cerrar').addEventListener('click', () => cerrar());
    raiz.querySelector('#pp-cancelar').addEventListener('click', () => cerrar());
    raiz.querySelector('#pp-ok').addEventListener('click', enviar);
    raiz.addEventListener('keydown', teclas);
    raiz.addEventListener('mousedown', (e) => { if (st && st.pop && !st.pop.caja.contains(e.target) && !st.pop.boton.contains(e.target)) cerrarPop(); });
    raiz.querySelector('#pp-cerrar').focus();
    iniciar(o).catch((e) => {
      if (!st) return;
      if (e.message === 'unauthorized') { cerrar(true); return; }
      raiz.querySelector('#pp-cuerpo').innerHTML = `<div class="pp-error" role="alert">No se pudo abrir el Pre-pedido: ${esc(e.message)}. <button type="button" class="btn btn-ghost btn-sm" id="pp-reint">Reintentar</button></div>`;
      raiz.querySelector('#pp-reint').addEventListener('click', () => abrir(o));
    });
  }

  function cerrar(forzar) {
    const raiz = document.getElementById('pp');
    if (!raiz) { st = null; return true; }
    if (!forzar && st && st.sucio && !st.enviando && !confirm('¿Cerrar el Pre-pedido? Se pierden los cambios.')) return false;
    const foco = st && st.foco, alCerrar = st && st.o.alCerrar;
    raiz.remove();
    document.body.classList.remove('pp-abierto');
    if (st) clearTimeout(st.timer);
    st = null;
    if (foco && document.body.contains(foco)) foco.focus();
    if (!forzar && alCerrar) alCerrar();
    return true;
  }

  function teclas(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (st && st.pop) { const b = st.pop.boton; cerrarPop(); b.focus(); return; }
    cerrar();
  }

  // El chat que ya está pintado en la pantalla, copiado y sin nada que se pueda tocar.
  function montarChat(nodo) {
    const caja = document.getElementById('pp-chat-hilo');
    if (!caja || !nodo) return;
    const c = nodo.cloneNode(true);
    c.removeAttribute('id');
    c.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    c.querySelectorAll('button, input, select, textarea, form, [contenteditable]').forEach((x) => x.remove());
    c.classList.add('pp-chat-copia');
    caja.appendChild(c);
    requestAnimationFrame(() => { c.scrollTop = c.scrollHeight; caja.scrollTop = caja.scrollHeight; });
  }

  async function iniciar(o) {
    const [datos, pre] = await Promise.all([cargarDatos(), o.cargando ? o.cargando : Promise.resolve({ datos: o.datos, aviso: o.aviso })]);
    if (!st || st.o !== o) return;
    st.datos = datos;
    for (const t of datos.tours) {
      const k = t.servicio_id ? 's' + t.servicio_id : 'w' + t.web_id;
      st.nombres.set(k, { nombre: t.nombre, ciudad: t.ciudad, dias: t.dias || 1, con_precio: t.con_precio, termina: t.termina });
    }
    for (const p of datos.paquetes_tarifario || []) if (!st.nombres.has('s' + p.servicio_id)) st.nombres.set('s' + p.servicio_id, { nombre: p.nombre, ciudad: p.inicio, dias: p.dias, con_precio: p.con_precio, termina: p.termina });
    const v = (pre && pre.datos) || {};
    st.aviso = [pre && pre.aviso, o.avisoExtra].filter(Boolean).join(' ');
    const menores = Array.isArray(v.menores) ? v.menores.join(', ') : String(v.menores || '');
    const nMen = edades(menores).length;
    const adultos = v.adultos != null && v.adultos !== '' ? Number(v.adultos) : Math.max(0, (Number(v.pasajeros) || 0) - nMen);
    let plan = o.plan || null;
    if (!plan) {
      plan = (await api('pre-pedido/precarga', { body: { destinos: v.destinos || [], excursiones: v.excursiones || [], dias: v.dias || null,
        paquete_web_id: v.paquete_web_id || null, categoria_hotel: v.categoria_hotel || 'confort' } })).plan;
      if (!st || st.o !== o) return;
    }
    st.viaje = {
      nombre: v.nombre || '', pais: PAISES.find((x) => norm(x) === norm(v.pais)) || v.pais || '', adultos: adultos || '', menores: edades(menores).join(', '),
      fecha_inicio: v.fecha_inicio || '', fecha_tentativa: !!v.fecha_tentativa, pedidos_especiales: v.pedidos_especiales || '',
      hoteles: plan.hoteles !== false, nivel: plan.nivel || 'confort', paquete_web_id: plan.paquete_web_id || null,
    };
    st.dias = (plan.dias || []).map((d) => ({ desde: d.desde || '', hasta: d.hasta || '', medio: d.medio || null, tours: (d.tours || []).map((t) => ({ ...t })) }));
    if (!st.dias.length) st.dias = [{ desde: 'Llegada', hasta: '', medio: 'avion', tours: [] }];
    // Cada fila de traslados pedidos en el chat queda visible como nota: el traslado lo pone la tabla de Rutas.
    st.traslados = (v.traslados || []).map((t) => t.que || t).filter(Boolean);
    pintarTodo();
    pedirPrevia(0);
  }

  const edades = (s) => String(s || '').split(/[,;\s]+/).filter((x) => /^\d{1,2}$/.test(x)).map(Number).filter((n) => n < 18);

  // ---------- pintar ----------
  const fechaDia = (i, opt = { weekday: 'short', day: 'numeric', month: 'numeric' }) => {
    const f = st.viaje.fecha_inicio;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return '';
    const d = new Date(Date.parse(f + 'T12:00:00Z') + i * 86400e3);
    return d.toLocaleDateString('es-PE', { ...opt, timeZone: 'UTC' });
  };
  // ¿La ciudad está en la lista? (Llegada y Salida también valen, donde corresponden)
  const enLista = (c) => !c || esLlegada(c) || esSalida(c) || (st.datos.ciudades || []).some((x) => norm(x) === norm(c));

  function pintarTodo() {
    const cuerpo = document.getElementById('pp-cuerpo');
    if (!cuerpo) return;
    const v = st.viaje, d = st.datos;
    const paises = PAISES.slice();
    if (v.pais && !paises.some((p) => norm(p) === norm(v.pais))) paises.unshift(v.pais);
    const paisSel = paises.find((p) => norm(p) === norm(v.pais)) || '';
    cuerpo.innerHTML = `
      ${st.aviso ? `<p class="pp-aviso">${esc(st.aviso)}</p>` : ''}
      <section class="pp-datos" aria-label="Datos del viaje">
        <div class="pp-campo pp-c-nombre"><label for="pp-nombre">Cliente</label>
          <input id="pp-nombre" data-v="nombre" value="${esc(v.nombre)}" maxlength="120" autocomplete="off" placeholder="Nombre del cliente"></div>
        <div class="pp-campo pp-c-adultos"><span class="pp-lbl" id="pp-ad-l">Adultos</span>
          <div class="pp-cont" role="group" aria-labelledby="pp-ad-l" id="pp-adultos-g">
            <button type="button" data-ad="-1" aria-label="Un adulto menos">−</button><output id="pp-adultos" aria-live="polite">${Number(v.adultos) || 0}</output><button type="button" data-ad="1" aria-label="Un adulto más">+</button></div></div>
        <div class="pp-campo pp-c-men"><span class="pp-lbl" id="pp-men-l">Menores (edad)</span>
          <div class="pp-chips" id="pp-chips" role="group" aria-labelledby="pp-men-l"></div></div>
        <div class="pp-campo pp-c-fecha"><label for="pp-fecha">Llega el</label>
          <div class="pp-fecha-fila"><input id="pp-fecha" type="date" data-v="fecha_inicio" value="${esc(v.fecha_inicio)}">
          <label class="pp-check"><input type="checkbox" data-v="fecha_tentativa" ${v.fecha_tentativa ? 'checked' : ''}> tentativa</label></div></div>
        <div class="pp-campo pp-c-pais"><label for="pp-pais">País</label>
          <select id="pp-pais" data-v="pais"><option value="">Elegí…</option>${paises.map((p) => `<option ${p === paisSel ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
        <div class="pp-campo pp-c-hotel"><label for="pp-nivel">Nivel de hotel</label>
          <select id="pp-nivel">${Object.entries(d.niveles || {}).map(([k, n]) => `<option value="${k}" ${v.hoteles && k === v.nivel ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="sin_hotel" ${v.hoteles ? '' : 'selected'}>Sin hotel (aloja por su cuenta)</option></select></div>
        <details class="pp-mas" ${v.pedidos_especiales ? 'open' : ''}><summary>Pedidos especiales</summary>
          <textarea id="pp-esp" data-v="pedidos_especiales" rows="2" maxlength="2000" aria-label="Pedidos especiales">${esc(v.pedidos_especiales)}</textarea></details>
        <p class="pp-ayuda pp-paq-nota" id="pp-paq-nota"></p>
      </section>
      ${st.traslados && st.traslados.length ? `<p class="pp-nota-tras">Pidió en el chat: ${esc(st.traslados.join(' · '))}. Los traslados salen solos de la tabla de Rutas al cambiar de ciudad; si falta alguno, se agrega después en el Itinerario.</p>` : ''}
      <section class="pp-dias-caja" aria-labelledby="pp-dias-tit">
        <div class="pp-dias-cab"><h3 id="pp-dias-tit">El viaje, día por día</h3><span class="pp-ayuda" id="pp-cuenta"></span></div>
        <div class="pp-cards" id="pp-dias"></div>
        <div class="pp-tl-pie"><button type="button" class="btn btn-ghost btn-sm" id="pp-mas-dia">+ Agregar un día antes del último</button>
          <div id="pp-previa" class="pp-resumen" aria-live="polite"><p class="pp-ayuda">Calculando…</p></div></div>
      </section>`;
    enlazarViaje(cuerpo);
    flotar(cuerpo);
    pintarChips();
    pintarDias();
    cuerpo.querySelector('#pp-mas-dia').addEventListener('click', () => {
      const pos = Math.max(1, st.dias.length - 1);
      agregarDespues(pos - 1);
    });
  }

  // Floating label: .pp-campo con su <label for> arriba del campo pasa a tener la etiqueta adentro, que sube al escribir.
  function flotar(cuerpo) {
    cuerpo.querySelectorAll('.pp-c-nombre, .pp-c-fecha, .pp-c-pais, .pp-c-hotel').forEach((c) => {
      const campo = c.querySelector('input:not([type=checkbox]), select');
      if (!campo) return;
      c.classList.add('pp-fl');
      if (campo.tagName === 'SELECT' || campo.type === 'date') c.classList.add('pp-fl-fijo');
      const marcar = () => c.classList.toggle('pp-fl-lleno', !!campo.value);
      campo.addEventListener('input', marcar); campo.addEventListener('change', marcar); marcar();
    });
  }

  function enlazarViaje(cuerpo) {
    cuerpo.querySelectorAll('[data-v]').forEach((x) => {
      const ev = x.type === 'checkbox' || x.tagName === 'SELECT' || x.type === 'date' ? 'change' : 'input';
      x.addEventListener(ev, () => {
        const k = x.dataset.v;
        st.viaje[k] = x.type === 'checkbox' ? x.checked : x.value;
        if (k === 'fecha_tentativa' && x.checked && !st.viaje.fecha_inicio) {
          // Sugerencia: el 1 del mes siguiente a 45 días; la persona la cambia.
          const f = new Date(Date.parse(hoyPeru() + 'T12:00:00Z') + 45 * 86400e3); f.setUTCDate(1); f.setUTCMonth(f.getUTCMonth() + 1);
          st.viaje.fecha_inicio = f.toISOString().slice(0, 10);
          cuerpo.querySelector('#pp-fecha').value = st.viaje.fecha_inicio;
        }
        if (k === 'fecha_inicio' || k === 'fecha_tentativa') { pintarFechas(); pintarCuenta(); }
        cambio();
      });
    });
    cuerpo.querySelector('#pp-nivel').addEventListener('change', (e) => {
      const x = e.target.value;
      st.viaje.hoteles = x !== 'sin_hotel';
      if (x !== 'sin_hotel') st.viaje.nivel = x;
      cambio();
    });
    cuerpo.querySelectorAll('[data-ad]').forEach((b) => b.addEventListener('click', () => {
      st.viaje.adultos = Math.min(60, Math.max(1, (Number(st.viaje.adultos) || 0) + Number(b.dataset.ad)));
      cuerpo.querySelector('#pp-adultos').textContent = st.viaje.adultos;
      pintarAdultos();
      cambio();
    }));
    pintarAdultos();
  }
  function pintarAdultos() {
    const n = Number(st.viaje.adultos) || 0;
    const menos = document.querySelector('#pp-adultos-g [data-ad="-1"]'), mas = document.querySelector('#pp-adultos-g [data-ad="1"]');
    if (menos) menos.disabled = n <= 1;
    if (mas) mas.disabled = n >= 60;
  }

  // Edades de menores como chips: × saca una, "+ Menor" agrega la que se escribió.
  function pintarChips() {
    const caja = document.getElementById('pp-chips');
    if (!caja) return;
    const xs = edades(st.viaje.menores);
    caja.innerHTML = xs.map((n, k) => `<span class="pp-chip">${n} ${n === 1 ? 'año' : 'años'}<button type="button" data-men="${k}" aria-label="Quitar el menor de ${n} ${n === 1 ? 'año' : 'años'}">${ICO_X}</button></span>`).join('')
      + `<span class="pp-chip-add"><input id="pp-men-in" type="number" min="0" max="17" inputmode="numeric" placeholder="edad" aria-label="Edad del menor a agregar"><button type="button" id="pp-men-add">+ Menor</button></span>`;
    caja.querySelectorAll('[data-men]').forEach((b) => b.addEventListener('click', () => {
      const ys = edades(st.viaje.menores); ys.splice(Number(b.dataset.men), 1);
      st.viaje.menores = ys.join(', '); pintarChips(); cambio();
      const inp = document.getElementById('pp-men-in'); if (inp) inp.focus();
    }));
    const inp = caja.querySelector('#pp-men-in');
    const agregar = () => {
      const n = Number(inp.value);
      if (inp.value === '' || !Number.isInteger(n) || n < 0 || n > 17) { avisar('Escribí la edad del menor (0 a 17)', 'error'); inp.focus(); return; }
      st.viaje.menores = [...edades(st.viaje.menores), n].join(', ');
      pintarChips(); cambio();
      const x = document.getElementById('pp-men-in'); if (x) x.focus();
    };
    caja.querySelector('#pp-men-add').addEventListener('click', agregar);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); agregar(); } });
  }

  function pintarFechas() {
    document.querySelectorAll('#pp-dias .pp-card').forEach((li) => { const f = li.querySelector('.pp-card-f'); if (f) f.textContent = fechaDia(Number(li.dataset.i)); });
  }

  // Lo que necesita el día para viajar: cambia de ciudad, o es la llegada / la salida.
  const viaja = (d) => esLlegada(d.desde) || esSalida(d.hasta) || (d.desde && d.hasta && !misma(d.desde, d.hasta));

  // <select> de ciudades del catálogo. Una ciudad que vino del chat y no está en la lista queda elegida, en ámbar.
  function selCiudad({ cls, k, valor, aria, primero = [], sinLima = false }) {
    const lista = (st.datos.ciudades || []).filter((c) => !(sinLima && esLima(c)));
    const fuera = valor && !enLista(valor);
    const opc = (c) => `<option value="${esc(c)}" ${norm(c) === norm(valor) ? 'selected' : ''}>${esc(c)}</option>`;
    return `<select class="${cls}${fuera || !valor ? ' pp-falta' : ''}" data-k="${k}" aria-label="${esc(aria)}">
      ${!valor ? '<option value="" selected>Elegí…</option>' : ''}${fuera ? `<option value="${esc(valor)}" selected>${esc(valor)} (no está en la lista)</option>` : ''}
      ${primero.map(opc).join('')}${primero.length ? '<option disabled>──────</option>' : ''}${lista.map(opc).join('')}</select>`;
  }

  function pintarDias() {
    const caja = document.getElementById('pp-dias');
    if (!caja) return;
    cerrarPop();
    const activo = document.activeElement && document.activeElement.closest && document.activeElement.closest('#pp-dias') ? { i: document.activeElement.closest('.pp-card') && document.activeElement.closest('.pp-card').dataset.i, k: document.activeElement.dataset.k } : null;
    // El Desde de cada día es el Hasta del anterior: así el recorrido nunca se corta.
    st.dias.forEach((d, i) => { if (i > 0) d.desde = st.dias[i - 1].hasta; });
    const n = st.dias.length;
    const medios = st.datos.medios || {};
    caja.innerHTML = st.dias.map((d, i) => {
      const ultimo = i === n - 1;
      const partes = d.tours.filter((t) => t.parte);
      const propios = d.tours.map((t, k) => ({ t, k })).filter((x) => !x.t.parte);
      const medioVal = d.medio || (st.previa && st.previa.medios && st.previa.medios[i]) || '';
      const va = viaja(d);
      const hastaSel = selCiudad({ cls: 'pp-hasta', k: 'hasta', valor: d.hasta, aria: `Día ${i + 1}: ${ultimo ? 'dónde termina (Lima para el vuelo de regreso, o Salida)' : 'dónde duerme'}`, primero: ultimo ? ['Salida', 'Lima'] : [], sinLima: ultimo });
      const medioSel = va ? `<span>en</span> <select class="pp-medio" data-k="medio" aria-label="Día ${i + 1}: cómo viaja"><option value="">¿cómo va?</option>${Object.entries(medios).map(([k, x]) => `<option value="${k}" ${k === medioVal ? 'selected' : ''}>${esc(String(x).toLowerCase())}</option>`).join('')}</select>` : '';
      const desde = i === 0
        ? selCiudad({ cls: 'pp-desde-in', k: 'desde', valor: d.desde, aria: 'Día 1: desde dónde sale (Llegada si llega desde afuera del país)', primero: ['Llegada'] })
        : `<b title="Sale de donde durmió la noche anterior">${esc(d.desde || '—')}</b>`;
      const ruta = va || i === 0
        ? `${i === 0 ? '' : '<span>De</span> '}${desde} <span aria-hidden="true">→</span> ${hastaSel} ${medioSel}`
        : `<span>Se queda en</span> ${hastaSel}`;
      const items = partes.map((t) => itemParte(i, t)).join('') + propios.map(({ t, k }) => tourHtml(t, i, k)).join('')
        + (!d.tours.length && !va && !ultimo && i > 0 ? '<div class="pp-libre">Día libre</div>' : '');
      return `<article class="pp-card${va ? ' pp-viaja' : ''}" data-i="${i}" aria-labelledby="pp-card-n-${i}">
        <header class="pp-card-cab">
          <span class="pp-card-n" id="pp-card-n-${i}">Día ${i + 1}</span><span class="pp-card-f">${esc(fechaDia(i))}</span>
          <div class="pp-ruta">${ruta}</div>
          <div class="pp-card-acc">
            <button type="button" class="btn btn-ghost btn-sm pp-dia-mas" data-dia-menu aria-haspopup="true" aria-expanded="false" aria-controls="pp-dia-menu-${i}"><span class="pp-ico3">${ICO_TRES}</span><span>Día ${i + 1}</span></button>
            <div class="pp-dia-menu" id="pp-dia-menu-${i}" role="group" aria-label="Opciones del día ${i + 1}" hidden>
              <button type="button" class="btn btn-ghost btn-sm" data-pop="paquete" aria-haspopup="listbox" aria-expanded="false">+ Paquete desde este día</button>
              ${n > 1 ? `<span class="pp-menu-sep" role="separator"></span><button type="button" class="btn btn-ghost btn-sm pp-mantener" data-acc="quitar" title="Mantené apretado para sacar el día" aria-label="Sacar el día ${i + 1} (mantener apretado)"><span>× Sacar día</span></button>` : ''}
            </div>
          </div>
        </header>
        <div class="pp-card-items">${items}</div>
        <div class="pp-dia-err" id="pp-err-${i}" role="alert"></div>
        <div class="pp-card-pie"><button type="button" class="pp-mas-tour" data-pop="tour" aria-haspopup="listbox" aria-expanded="false">+ Tour</button></div>
        <ul class="pp-arma" id="pp-arma-${i}" aria-label="Día ${i + 1}: lo que se va a armar"></ul>
      </article>${ultimo ? '' : `<div class="pp-entre"><button type="button" data-despues="${i}" aria-label="Agregar un día después del día ${i + 1}">+ Agregar un día acá</button></div>`}`;
    }).join('');
    caja.querySelectorAll('[data-despues]').forEach((b) => b.addEventListener('click', () => agregarDespues(Number(b.dataset.despues))));
    caja.querySelectorAll('.pp-card').forEach(enlazarDia);
    if (st.previa) pintarPrevia();
    pintarErrores();
    pintarCuenta();
    if (activo && activo.i != null && activo.k) {
      const x = caja.querySelector(`.pp-card[data-i="${activo.i}"] [data-k="${activo.k}"]`);
      if (x) x.focus();
    }
  }

  function parteInfo(i, t) {
    const ori = st.dias[i - (t.parte - 1)];
    if (!ori) return '';
    const o = ori.tours.find((y) => !y.parte && (infoDe(y).dias || 1) === t.de) || ori.tours.find((y) => !y.parte);
    return o ? infoDe(o).nombre : '';
  }
  const itemParte = (i, t) => `<div class="pp-item pp-parte"><span class="pp-item-ico" aria-hidden="true">↳</span>
    <div class="pp-item-que"><b>${esc(parteInfo(i, t))}</b><span class="pp-item-sub"><span class="pp-tag">Día ${t.parte} de ${t.de}</span>sigue del día ${i - t.parte + 2}</span></div><span></span></div>`;

  function tourHtml(t, i, k) {
    if (t.pendiente) {
      return `<div class="pp-item pp-ambar" data-k="t${k}"><span class="pp-item-ico">${ICO_OJO}</span>
        <div class="pp-item-que"><b>No lo reconozco: "${esc(t.texto)}"</b><span class="pp-item-sub">Elegí el tour o dejalo A confirmar</span></div>
        <div class="pp-item-acc"><button type="button" class="pp-link" data-tour="${k}" data-hacer="elegir">Elegir tour</button>
        <button type="button" class="pp-link" data-tour="${k}" data-hacer="confirmar">Dejar A confirmar</button>
        <button type="button" class="pp-x" data-tour="${k}" data-hacer="quitar" aria-label="Quitar ${esc(t.texto)}">${ICO_X}</button></div></div>`;
    }
    const x = infoDe(t);
    const tags = [];
    if (x.dias > 1) tags.push(`${x.dias} días`);
    if (t.sin_confirmar || (!t.servicio_id && !t.web_id)) tags.push('A confirmar');
    else if (x.con_precio === false) tags.push('Sin precio · A confirmar');
    if (t.web_dia) tags.push('del paquete');
    return `<div class="pp-item"><span class="pp-item-ico" aria-hidden="true">•</span>
      <div class="pp-item-que"><b>${esc(x.nombre)}</b>${tags.length || x.ciudad ? `<span class="pp-item-sub">${x.ciudad ? esc(x.ciudad) : ''}${tags.map((g) => `<span class="pp-tag${/confirmar/.test(g) ? ' pp-tag-conf' : ''}">${esc(g)}</span>`).join('')}</span>` : ''}</div>
      <button type="button" class="pp-x" data-tour="${k}" data-hacer="quitar" aria-label="Quitar ${esc(x.nombre)}">${ICO_X}</button></div>`;
  }

  function enlazarDia(li) {
    const i = Number(li.dataset.i);
    const d = st.dias[i];
    const hasta = li.querySelector('.pp-hasta');
    hasta.addEventListener('change', () => {
      d.hasta = hasta.value;
      d.medio = null;
      if (st.dias[i + 1]) st.dias[i + 1].medio = null;
      cambio();
      pintarDias();
    });
    const desde = li.querySelector('.pp-desde-in');
    if (desde) desde.addEventListener('change', () => { d.desde = desde.value || 'Llegada'; d.medio = null; cambio(); pintarDias(); });
    const medio = li.querySelector('.pp-medio');
    if (medio) medio.addEventListener('change', () => { d.medio = medio.value || null; cambio(); });
    li.querySelectorAll('[data-hacer]').forEach((b) => b.addEventListener('click', () => accionTour(i, Number(b.dataset.tour), b.dataset.hacer)));
    const mas = li.querySelector('[data-dia-menu]'), menuDia = li.querySelector('.pp-dia-menu');
    const cerrarMenuDia = () => { if (!menuDia || menuDia.hidden) return; menuDia.hidden = true; mas.setAttribute('aria-expanded', 'false'); li.classList.remove('pp-con-menu'); };
    if (mas) mas.addEventListener('click', () => {
      if (!menuDia.hidden) { cerrarMenuDia(); return; }
      document.querySelectorAll('#pp-dias .pp-dia-menu:not([hidden])').forEach((x) => { x.hidden = true; });
      cerrarPop();
      menuDia.hidden = false; mas.setAttribute('aria-expanded', 'true'); li.classList.add('pp-con-menu');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && menuDia.animate) menuDia.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.16,1,.3,1)' });
      const fuera = (e) => { if (!menuDia.contains(e.target) && !mas.contains(e.target)) { cerrarMenuDia(); document.removeEventListener('pointerdown', fuera, true); } };
      setTimeout(() => document.addEventListener('pointerdown', fuera, true), 0);
    });
    li.querySelectorAll('[data-pop]').forEach((b) => b.addEventListener('click', () => {
      // "+ Paquete desde este día" vive en el ⋯ del día: el menú se cierra y la lista sale desde el ⋯.
      const ancla = b.closest('.pp-dia-menu') ? mas : b;
      if (b.closest('.pp-dia-menu')) cerrarMenuDia();
      if (st.pop && st.pop.boton === ancla) { cerrarPop(); ancla.focus(); return; }
      abrirPop(ancla, i, b.dataset.pop);
    }));
    li.querySelectorAll('[data-acc="quitar"]').forEach((b) => mantener(b, () => { cerrarMenuDia(); sacarDia(i); }));
  }

  function sacarDia(i) {
    const d = st.dias[i];
    if (!d || st.dias.length < 2) return;
    // Un día con parte de un tour de varios días no se saca: primero se quita el tour.
    const largo = d.tours.find((t) => t.parte) || d.tours.find((t) => !t.parte && !t.pendiente && (infoDe(t).dias || 1) > 1);
    if (largo) {
      const nom = largo.parte ? parteInfo(i, largo) : infoDe(largo).nombre;
      avisar(`El día ${i + 1} tiene ${nom ? nom : 'un tour de varios días'}${largo.parte ? ` (día ${largo.parte} de ${largo.de})` : ''}. Quitá ese tour primero y después sacá el día.`, 'error');
      return;
    }
    const ultimoQuitado = i === st.dias.length - 1;
    const quitado = st.dias.splice(i, 1)[0];
    if (i === 0 && st.dias[0]) { st.dias[0].desde = 'Llegada'; st.dias[0].medio = null; }
    // Si se va el último día, el nuevo último termina igual que él (Salida o Lima para el vuelo de regreso).
    if (ultimoQuitado && st.dias.length) {
      const u = st.dias[st.dias.length - 1];
      if (esSalida(quitado.hasta) || esLima(quitado.hasta)) { u.hasta = quitado.hasta; u.medio = null; }
    }
    if (st.dias[i]) st.dias[i].medio = null;
    cambio(); pintarDias();
    const x = document.querySelector(`#pp-dias .pp-card[data-i="${Math.min(i, st.dias.length - 1)}"] .pp-hasta`);
    if (x) x.focus();
  }

  // "+ Agregar un día acá": un día vacío después del día i, durmiendo donde durmió ese día.
  function agregarDespues(i) {
    const d = st.dias[i];
    if (!d) return;
    const c = esSalida(d.hasta) ? d.desde : d.hasta;
    st.dias.splice(i + 1, 0, { desde: c, hasta: c, medio: null, tours: [] });
    if (esSalida(d.hasta) || (i === st.dias.length - 2 && esLima(d.hasta))) { st.dias[i + 1].hasta = d.hasta; d.hasta = c; }
    if (st.dias[i + 2]) st.dias[i + 2].medio = null;
    cambio(); pintarDias();
    const x = document.querySelector(`#pp-dias .pp-card[data-i="${i + 1}"] .pp-hasta`);
    if (x) x.focus();
  }

  // Mantener apretado para confirmar (Sacar día), en el mismo botón: una barra se llena y al completarse corre accion().
  function mantener(b, accion, ms = 1100) {
    b.style.setProperty('--mant', ms + 'ms');
    const span = b.querySelector('span'), txt = span ? span.textContent : '';
    let timer = null, aviso = null;
    const empezar = (e) => {
      if (b.disabled || timer) return;
      if (e && e.type === 'pointerdown') { if (e.button !== 0) return; try { b.setPointerCapture(e.pointerId); } catch (x) { /* sin captura */ } }
      b.classList.add('apretado');
      timer = setTimeout(() => { timer = null; b.classList.remove('apretado'); if (span) span.textContent = txt; if (navigator.vibrate) try { navigator.vibrate(18); } catch (x) { /* sin vibración */ } accion(); }, ms);
    };
    const soltar = () => {
      if (!timer) return;
      clearTimeout(timer); timer = null; b.classList.remove('apretado');
      if (span) { span.textContent = 'Mantené apretado'; clearTimeout(aviso); aviso = setTimeout(() => { span.textContent = txt; }, 1600); }
    };
    b.addEventListener('pointerdown', empezar);
    b.addEventListener('pointerup', soltar);
    b.addEventListener('pointercancel', soltar);
    b.addEventListener('lostpointercapture', soltar);
    b.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); empezar(e); } });
    b.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') soltar(); });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function quitarPartes(i, dias) {
    for (let k = 1; k < dias; k++) {
      const dd = st.dias[i + k];
      if (!dd) break;
      const idx = dd.tours.findIndex((t) => t.parte === k + 1 && t.de === dias);
      if (idx >= 0) dd.tours.splice(idx, 1);
    }
  }

  function accionTour(i, k, hacer) {
    const d = st.dias[i], t = d.tours[k];
    if (!t) return;
    if (hacer === 'quitar') {
      d.tours.splice(k, 1);
      if (!t.parte && !t.pendiente) quitarPartes(i, infoDe(t).dias || 1);
      cambio(); pintarDias();
      const x = document.querySelector(`#pp-dias .pp-card[data-i="${i}"] .pp-mas-tour`);
      if (x) x.focus();
    } else if (hacer === 'confirmar') {
      d.tours[k] = { texto: t.texto, sin_confirmar: true };
      cambio(); pintarDias();
    } else if (hacer === 'elegir') {
      st.reemplaza = { i, k };
      const b = document.querySelector(`#pp-dias .pp-card[data-i="${i}"] .pp-mas-tour`);
      if (b) abrirPop(b, i, 'tour', t.texto);
    }
  }

  // ---------- listas: "+ Tour" y "+ Paquete desde este día" ----------
  // Sin escribir: los tours de las ciudades del día. Escribiendo: busca en todos.
  function buscarTours(q, i) {
    const d = st.dias[i];
    const ciudades = [esLlegada(d.desde) ? d.hasta : d.desde, d.hasta].filter(Boolean).map(clave);
    const pal = norm(q).split(' ').filter((w) => w.length > 1);
    const todos = st.datos.tours;
    const enCiudad = (t) => (ciudades.includes(clave(t.ciudad)) ? 0 : 1);
    if (pal.length && window.cm) {
      // Lo más parecido primero; a igual parecido, los de la ciudad del día.
      const d0 = new Map(todos.map((t) => [t, window.cm.coincide(q, t.nombre + ' ' + (t.ciudad || ''))]));
      return todos.filter((t) => d0.get(t) !== null).sort((a, b) => d0.get(a) - d0.get(b) || enCiudad(a) - enCiudad(b) || (a.dias || 1) - (b.dias || 1) || a.nombre.localeCompare(b.nombre, 'es')).slice(0, 40);
    }
    const hits = pal.length ? todos.filter((t) => { const h = norm(t.nombre + ' ' + (t.ciudad || '')); return pal.every((w) => h.includes(w)); })
      : ciudades.length ? todos.filter((t) => ciudades.includes(clave(t.ciudad))) : todos.slice();   // sin ciudad elegida todavía: todos
    const lista = hits.sort((a, b) => enCiudad(a) - enCiudad(b) || (a.dias || 1) - (b.dias || 1) || a.nombre.localeCompare(b.nombre, 'es'));
    // Sin escribir: los últimos 5 usados en este aparato (en cualquier pedido) van primero.
    const rec = pal.length || !window.cm ? [] : window.cm.recientes.leer().map((r) => todos.find((t) => (t.servicio_id ? 's' + t.servicio_id : 'w' + t.web_id) === r.k)).filter(Boolean);
    todos.forEach((t) => { delete t._reciente; }); rec.forEach((t) => { t._reciente = true; });
    return [...rec, ...lista.filter((t) => !rec.includes(t))].slice(0, ciudades.length ? 40 : 300);
  }
  function buscarPaquetes(q, i) {
    const d = st.dias[i];
    const ciudad = clave(esLlegada(d.desde) || !d.desde ? d.hasta : d.desde);
    const pal = norm(q).split(' ').filter((w) => w.length > 1);
    const todos = st.datos.paquetes_tarifario || [];
    if (pal.length && window.cm) return window.cm.filtrar(todos, q, (p) => p.nombre + ' ' + (p.inicio || '')).slice(0, 60);
    const hits = pal.length ? todos.filter((p) => { const h = norm(p.nombre + ' ' + (p.inicio || '')); return pal.every((w) => h.includes(w)); }) : todos.slice();
    return hits.sort((a, b) => (clave(a.inicio) === ciudad ? 0 : 1) - (clave(b.inicio) === ciudad ? 0 : 1) || a.nombre.localeCompare(b.nombre, 'es')).slice(0, 60);
  }

  function cerrarPop() {
    if (!st || !st.pop) return;
    const { caja, boton, velo } = st.pop;
    caja.remove();
    if (velo) velo.remove();
    const card = boton.closest('.pp-card'); if (card) card.classList.remove('pp-con-pop');
    boton.setAttribute('aria-expanded', 'false');
    st.pop = null;
  }

  function abrirPop(boton, i, tipo, texto = '') {
    cerrarPop();
    const esPaq = tipo === 'paquete';
    const caja = document.createElement('div');
    // En el celular la lista es una hoja que sale de abajo: pegada al botón quedaba tapada por la barra de "Crear pedido".
    const hoja = !!(window.cm && window.cm.movil());
    caja.className = 'pp-pop' + (hoja ? ' pp-pop-hoja' : '');
    const idL = `pp-ops-${i}-${tipo}`;
    caja.innerHTML = `${hoja ? '<div class="pp-pop-cab">' : ''}<p class="pp-pop-tit">${esPaq ? `Paquete desde el día ${i + 1}: ocupa ese día y los siguientes` : `Tours para el día ${i + 1}`}</p>${hoja ? `<button type="button" class="pp-cerrar" data-cerrar-pop aria-label="Cerrar la lista">${ICO_X}</button></div>` : ''}
      <input type="search" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="${idL}" autocomplete="off"
        placeholder="${esPaq ? 'Buscar paquete (opcional)' : 'Buscar (opcional)'}" aria-label="${esPaq ? 'Buscar un paquete' : `Día ${i + 1}: buscar un tour`}" value="${esc(texto)}">
      <ul class="pp-ops" id="${idL}" role="listbox" aria-label="${esPaq ? 'Paquetes del tarifario' : 'Tours'}"></ul>`;
    let velo = null;
    if (hoja) {
      velo = document.createElement('div'); velo.className = 'pp-pop-velo';
      velo.addEventListener('click', cerrarPop);
      document.getElementById('pp').append(velo, caja);
      caja.querySelector('[data-cerrar-pop]').addEventListener('click', () => { cerrarPop(); boton.focus({ preventScroll: true }); });
    } else boton.parentElement.appendChild(caja);
    const card = boton.closest('.pp-card'); if (card) card.classList.add('pp-con-pop');
    boton.setAttribute('aria-expanded', 'true');
    st.pop = { caja, boton, velo };
    const inp = caja.querySelector('input'), ul = caja.querySelector('ul');
    let ops = [], act = 0;
    const pintar = () => {
      const q = inp.value.trim();
      ops = esPaq ? buscarPaquetes(q, i).map((p) => ({ tipo: 'paquete', p })) : buscarTours(q, i).map((t) => ({ tipo: 'tour', t }));
      if (!esPaq && q.length > 1) ops.push({ tipo: 'texto', q });
      act = Math.min(Math.max(act, 0), Math.max(0, ops.length - 1));
      ul.innerHTML = !ops.length ? `<li class="pp-ops-vacio" role="presentation">${esPaq ? 'No hay paquetes con ese nombre.' : 'No hay tours cargados para esta ciudad: escribí para buscar en todos.'}</li>`
        : ops.map((o, k) => {
          const sel = `role="option" id="${idL}-${k}" data-op="${k}" aria-selected="${k === act}"`;
          if (o.tipo === 'paquete') return `<li ${sel}><span class="pp-op-n">${esc(o.p.nombre)}</span><span class="pp-op-m">${o.p.dias} días · sale de ${esc(o.p.inicio || '')}${o.p.termina && !misma(o.p.termina, o.p.inicio) ? ' · termina en ' + esc(o.p.termina) : ''}${o.p.con_precio ? '' : ' · sin precio'}</span></li>`;
          if (o.tipo === 'tour') return `<li ${sel}${o.t._reciente && !inp.value.trim() ? ' class="pp-op-reciente"' : ''}><span class="pp-op-n">${esc(o.t.nombre)}</span><span class="pp-op-m">${o.t._reciente && !inp.value.trim() ? '<span class="pp-tag">Reciente</span> ' : ''}${esc(o.t.ciudad || '')}${o.t.dias > 1 ? ' · ' + o.t.dias + ' días' : ''}${o.t.con_precio ? '' : ' · sin precio'}${o.t.termina && !misma(o.t.termina, o.t.ciudad) ? ' · termina en ' + esc(o.t.termina) : ''}</span></li>`;
          return `<li ${sel} class="pp-op-texto"><span class="pp-op-n">Dejar "${esc(o.q)}" A confirmar</span><span class="pp-op-m">sin precio, fuera del total; se ve en la propuesta</span></li>`;
        }).join('');
      if (ops.length) inp.setAttribute('aria-activedescendant', `${idL}-${act}`); else inp.removeAttribute('aria-activedescendant');
      const x = ul.querySelector('[aria-selected="true"]'); if (x) x.scrollIntoView({ block: 'nearest' });
    };
    const elegir = (k) => { const o = ops[k]; if (!o) return; if (o.tipo === 'paquete') ponerPaquete(i, o.p); else ponerTour(i, o); };
    inp.addEventListener('input', () => { act = 0; pintar(); });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); act = Math.min(ops.length - 1, act + 1); pintar(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); act = Math.max(0, act - 1); pintar(); }
      else if (e.key === 'Enter') { e.preventDefault(); elegir(act); }
      else if (e.key === 'Tab') cerrarPop();
    });
    ul.addEventListener('mousedown', (e) => { const x = e.target.closest('[data-op]'); if (x) { e.preventDefault(); if (!hoja) elegir(Number(x.dataset.op)); } });
    // Con el dedo se elige al soltar: así se puede deslizar la lista sin elegir nada sin querer.
    if (hoja) ul.addEventListener('click', (e) => { const x = e.target.closest('[data-op]'); if (x) elegir(Number(x.dataset.op)); });
    pintar();
    // En el celular no se abre el teclado solo: primero se ven los tours del día y los recientes.
    if (!(window.cm && window.cm.movil())) inp.focus();
    if (window.cm) window.cm.escalonar(ul.querySelectorAll('[data-op]'), { paso: 30, max: 8 });
  }

  // Alarga el viaje hasta tener `total` días. Si el último día ya era el de salida (Salida, o Lima para el vuelo), lo sigue siendo.
  function estirar(total) {
    let n = 0;
    while (st.dias.length < total) {
      const k = st.dias.length - 1, u = st.dias[k];
      const sale = esSalida(u.hasta) || (k > 0 && esLima(u.hasta) && !esLima(u.desde));
      const duerme = !sale ? u.hasta : esLlegada(u.desde) ? '' : u.desde;
      st.dias.push({ desde: duerme, hasta: sale ? u.hasta : duerme, medio: null, tours: [] });
      if (sale) { u.hasta = duerme; u.medio = null; }
      n++;
    }
    return n;
  }

  function ponerTour(i, o) {
    const d = st.dias[i];
    if (o && o.t && window.cm) window.cm.recientes.sumar({ k: o.t.servicio_id ? 's' + o.t.servicio_id : 'w' + o.t.web_id, nombre: o.t.nombre, ciudad: o.t.ciudad });
    let pos = d.tours.length;
    if (st.reemplaza && st.reemplaza.i === i && d.tours[st.reemplaza.k] && d.tours[st.reemplaza.k].pendiente) { pos = st.reemplaza.k; d.tours.splice(pos, 1); }
    st.reemplaza = null;
    if (o.tipo === 'texto') d.tours.splice(pos, 0, { texto: o.q.slice(0, 160), sin_confirmar: true });
    else {
      const t = o.t, nuevo = t.servicio_id ? { servicio_id: t.servicio_id } : { web_id: t.web_id };
      const dias = Math.max(1, t.dias || 1);
      if (st.dias.slice(i + 1, i + dias).some((x) => x.tours.some((y) => !y.parte))) { avisar(`${t.nombre} dura ${dias} días y ocupa días que ya tienen tour.`, 'error'); return; }
      // Un tour más largo que lo que queda del viaje: se suman los días que faltan (como hace "Paquete desde este día").
      const antes = st.dias.length;
      if (estirar(i + dias)) avisar(`El viaje pasó de ${antes} a ${st.dias.length} días: ${t.nombre} dura ${dias}.`);
      d.tours.splice(pos, 0, nuevo);
      for (let k2 = 1; k2 < dias; k2++) st.dias[i + k2].tours.unshift({ parte: k2 + 1, de: dias });
      // Un tour que termina en otra ciudad (la Ruta del Sol deja en Puno): ese día duerme ahí.
      const u = st.dias[i + dias - 1];
      if (t.termina && dias === 1 && !misma(t.termina, u.hasta) && misma(u.hasta, u.desde) && i + dias - 1 < st.dias.length - 1) {
        u.hasta = (st.datos.ciudades || []).find((c) => norm(c) === norm(t.termina)) || t.termina; u.medio = null;
        if (st.dias[i + dias]) st.dias[i + dias].medio = null;
        avisar(`Día ${i + dias}: ahora duerme en ${u.hasta} (ahí termina el tour).`);
      }
    }
    cambio(); pintarDias();
    const x = document.querySelector(`#pp-dias .pp-card[data-i="${i}"] .pp-mas-tour`);
    if (x) x.focus();
  }

  // "+ Paquete desde este día": el servidor arma el plan (ponerPaqueteEnPlan); si pisa días con tours, se pregunta.
  async function ponerPaquete(i, p) {
    cerrarPop();
    try {
      const r = await api('pre-pedido/paquete', { body: { plan: planActual(false), dia: i + 1, servicio_id: p.servicio_id } });
      if (!st) return;
      if (r.ocupados.length) {
        const dias = r.ocupados.length === 1 ? `El día ${r.ocupados[0]} ya tiene tours` : `Los días ${r.ocupados.slice(0, -1).join(', ')} y ${r.ocupados[r.ocupados.length - 1]} ya tienen tours`;
        if (!await confirmar(`${dias}. ¿Reemplazarlos por ${p.nombre}?`)) return;
      }
      if (!st) return;
      st.dias = r.plan.dias.map((d) => ({ desde: d.desde || '', hasta: d.hasta || '', medio: d.medio || null, tours: (d.tours || []).map((t) => ({ ...t })) }));
      cambio(); pintarDias();
      if (r.a > r.de) avisar(`El viaje pasó de ${r.de} a ${r.a} días${st.viaje.fecha_inicio ? `: vuelve el ${fechaDia(r.a - 1, { weekday: 'long', day: 'numeric', month: 'long' })}` : ''}.`);
      for (const a of r.avisos || []) avisar(a);
      const x = document.querySelector(`#pp-dias .pp-card[data-i="${i}"]`);
      if (x) { x.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); const b = x.querySelector('[data-pop="paquete"]'); if (b) b.focus({ preventScroll: true }); }
    } catch (e) { if (e.message !== 'unauthorized') avisar('No se pudo poner el paquete: ' + e.message, 'error'); }
  }

  // ---------- validar, previa ----------
  function cambio() {
    st.sucio = true;
    pintarCuenta();
    pintarErrores();
    pedirPrevia();
  }

  function pintarCuenta() {
    const c = document.getElementById('pp-cuenta');
    if (!c) return;
    const n = st.dias.length;
    const vuelve = n > 1 && st.viaje.fecha_inicio ? ` · vuelve el ${fechaDia(n - 1, { weekday: 'short', day: 'numeric', month: 'numeric' })}` : '';
    c.textContent = `${n} ${n === 1 ? 'día' : 'días'}, ${Math.max(0, n - 1)} ${n - 1 === 1 ? 'noche' : 'noches'}${vuelve}`;
  }

  function planActual(conMedios) {
    const medios = (st.previa && st.previa.medios) || [];
    return {
      hoteles: !!st.viaje.hoteles, nivel: st.viaje.nivel, paquete_web_id: st.viaje.paquete_web_id || null,
      dias: st.dias.map((d, i) => ({ desde: d.desde, hasta: d.hasta, medio: d.medio || (conMedios && viaja(d) ? medios[i] || null : null) || null,
        tours: d.tours.map((t) => ({ ...t })) })),
    };
  }

  function pedirPrevia(ms = 350) {
    clearTimeout(st.timer);
    st.timer = setTimeout(previa, ms);
  }
  async function previa() {
    if (!st) return null;
    const seq = ++st.seq, plan = planActual(false);
    const caja = document.getElementById('pp-previa');
    if (caja) caja.classList.add('pp-viejo');
    document.querySelectorAll('.pp-arma').forEach((x) => x.classList.add('pp-viejo'));
    try {
      const r = await api('pre-pedido/previa', { body: { plan, pasajeros: pasajeros(), adultos: Number(st.viaje.adultos) || null, menores: edades(st.viaje.menores), pais: st.viaje.pais || '', fecha_inicio: st.viaje.fecha_inicio || null } });
      if (!st || seq !== st.seq) return null;
      // Nombres de lo elegido (días de paquete, partes): quedan guardados por tour.
      let nuevos = false;
      (r.tours || []).forEach((ts, i) => (ts || []).forEach((x, k) => { const t = plan.dias[i] && plan.dias[i].tours[k]; const kk = t && llaveTour(t); if (x && kk && !t.parte) { if (!st.nombres.has(kk)) nuevos = true; st.nombres.set(kk, { ...(st.nombres.get(kk) || {}), ...x }); } }));
      st.previa = r;
      actualizarMedios();
      pintarPrevia();
      pintarErrores();
      // Los nombres pueden haber llegado recién (días del paquete): se repinta, salvo que se esté eligiendo algo.
      if (nuevos && !st.pop && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#pp-dias select'))) pintarDias();
      return r;
    } catch (e) {
      if (!st || seq !== st.seq) return null;
      if (caja) caja.innerHTML = `<p class="pp-error" role="alert">No se pudo calcular: ${esc(e.message)}</p>`;
      return null;
    } finally { if (caja && st && seq === st.seq) { caja.classList.remove('pp-viejo'); document.querySelectorAll('.pp-arma').forEach((x) => x.classList.remove('pp-viejo')); } }
  }

  const pasajeros = () => (Number(st.viaje.adultos) || 0) + edades(st.viaje.menores).length;

  // El medio que propone la tabla de Rutas se muestra elegido; el que eligió la persona no se toca.
  function actualizarMedios() {
    const medios = (st.previa && st.previa.medios) || [];
    document.querySelectorAll('#pp-dias .pp-card').forEach((li) => {
      const i = Number(li.dataset.i), d = st.dias[i], sel = li.querySelector('.pp-medio');
      if (!sel || !d) return;
      if (!d.medio) sel.value = medios[i] || '';
    });
  }

  // Qué impide crear: datos del viaje, días sin ciudad o con una que no está en la lista, tours sin reconocer (ámbar)
  // y lo que dice el servidor.
  function bloqueos() {
    const v = st.viaje, out = [];
    if (!v.nombre.trim()) out.push({ txt: 'Falta el nombre del cliente', foco: '#pp-nombre' });
    if (!(Number(v.adultos) >= 1)) out.push({ txt: 'Falta cuántos adultos viajan', foco: '#pp-adultos-g button[data-ad="1"]' });
    if (!v.fecha_inicio) out.push({ txt: 'Falta la fecha de llegada (o una tentativa)', foco: '#pp-fecha' });
    else if (v.fecha_inicio < hoyPeru()) out.push({ txt: 'La fecha de llegada ya pasó: revisá el año', foco: '#pp-fecha' });
    st.dias.forEach((d, i) => {
      if (!d.hasta) out.push({ dia: i, txt: `Día ${i + 1}: falta dónde ${i === st.dias.length - 1 ? 'termina' : 'duerme'}`, foco: '.pp-hasta' });
      else if (!enLista(d.hasta)) out.push({ dia: i, txt: `Día ${i + 1}: "${d.hasta}" no está en la lista. Elegí de la lista`, foco: '.pp-hasta', ciudad: true });
      if (i === 0 && d.desde && !enLista(d.desde)) out.push({ dia: i, txt: `Día 1: "${d.desde}" no está en la lista. Elegí de la lista`, foco: '.pp-desde-in', ciudad: true });
      d.tours.forEach((t) => { if (t.pendiente) out.push({ dia: i, txt: `Día ${i + 1}: elegí un tour para "${t.texto}" o dejalo A confirmar`, foco: '.pp-ambar .pp-link', ambar: true }); });
    });
    for (const e of (st.previa && st.previa.errores) || []) {
      const m = String(e).match(/^d[ií]a (\d+):\s*(.*)$/i);
      const i = m ? Number(m[1]) - 1 : null;
      if (i != null && out.some((x) => x.dia === i && !x.ambar && /falta dónde/.test(x.txt)) && /falta/.test(m[2])) continue;
      out.push({ dia: i, txt: m ? `Día ${m[1]}: ${m[2]}` : String(e), foco: m && /cómo va/.test(m[2]) ? '.pp-medio' : '.pp-hasta', medio: m && /cómo va/.test(m[2]) });
    }
    return out;
  }

  function pintarErrores() {
    if (!document.getElementById('pp-dias')) return;
    const bs = bloqueos();
    // Al sacar un día, cambio() corre antes de repintar: la lista vieja tiene un día de más y ese se saltea.
    document.querySelectorAll('#pp-dias .pp-card').forEach((li) => {
      const i = Number(li.dataset.i);
      if (!st.dias[i]) return;
      const mios = bs.filter((b) => b.dia === i && !b.ambar);
      const err = li.querySelector('.pp-dia-err');
      err.innerHTML = mios.map((b) => `<p>${ICO_OJO}<span>${esc(b.txt.replace(/^Día \d+:\s*/, ''))}</span></p>`).join('');
      li.classList.toggle('pp-con-error', mios.length > 0 || bs.some((b) => b.dia === i && b.ambar));
      const sel = li.querySelector('.pp-medio');
      if (sel) sel.classList.toggle('pp-falta', mios.some((b) => b.medio));
      const h = li.querySelector('.pp-hasta');
      if (h) h.classList.toggle('pp-falta', !st.dias[i].hasta || !enLista(st.dias[i].hasta));
      const ds = li.querySelector('.pp-desde-in');
      if (ds) ds.classList.toggle('pp-falta', !enLista(st.dias[i].desde));
    });
    const v = st.viaje;
    const marca = (sel, mal) => { const x = document.querySelector(sel); if (x) { x.classList.toggle('pp-falta', mal); x.setAttribute('aria-invalid', String(mal)); } };
    marca('#pp-nombre', !v.nombre.trim());
    marca('#pp-fecha', !v.fecha_inicio || v.fecha_inicio < hoyPeru());
    const estado = document.getElementById('pp-estado'), ok = document.getElementById('pp-ok');
    if (!estado || !ok) return;
    ok.disabled = bs.length > 0 || st.enviando;
    if (!bs.length) { estado.innerHTML = '<span class="pp-listo">Listo para armar.</span>'; return; }
    estado.innerHTML = `<span class="pp-faltan">${ICO_OJO} Falta${bs.length > 1 ? 'n' : ''} ${bs.length} ${bs.length > 1 ? 'cosas' : 'cosa'}:</span>
      ${bs.slice(0, 3).map((b, k) => `<button type="button" class="pp-link" data-ir="${k}">${esc(b.txt)}</button>`).join('')}${bs.length > 3 ? `<span class="pp-ayuda">y ${bs.length - 3} más</span>` : ''}`;
    estado.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => {
      const x = bs[Number(b.dataset.ir)];
      const raiz = x.dia != null ? document.querySelector(`#pp-dias .pp-card[data-i="${x.dia}"]`) : document;
      const f = raiz && (raiz.querySelector(x.foco) || raiz.querySelector('select, input, button'));
      if (f) { f.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); f.focus({ preventScroll: true }); }
    }));
  }

  // Total estimado por persona en la barra de abajo: mismas cuentas que la cotización, sin guardar. Late una vez si cambia.
  function pintarTotal() {
    const caja = document.getElementById('pp-total');
    if (!caja || !st.previa) return;
    const e = st.previa.estimado, b = caja.querySelector('b'), sm = caja.querySelector('small');
    const antes = b.textContent;
    if (!st.viaje.fecha_inicio) { b.textContent = '—'; sm.textContent = 'Poné la fecha para el precio'; return; }
    if (!e || !e.total_cent) { b.textContent = '—'; sm.textContent = 'Total estimado'; return; }
    b.textContent = usd(e.por_persona_cent);
    sm.textContent = `Estimado p/p${e.sin_precio ? ` · ${e.sin_precio} sin precio` : ''}`;
    caja.title = `Total ${usd(e.total_cent)} para ${pasajeros()} ${pasajeros() === 1 ? 'pasajero' : 'pasajeros'}. Lo sin precio (A confirmar) queda afuera.`;
    if (antes !== b.textContent && antes !== '—' && window.cm) window.cm.pulso(b);
  }

  function pintarPrevia() {
    const caja = document.getElementById('pp-previa');
    if (!caja || !st.previa) return;
    const r = st.previa;
    pintarTotal();
    const nota = document.getElementById('pp-paq-nota');
    const paq = (st.datos.paquetes || []).find((p) => p.id === st.viaje.paquete_web_id);
    if (nota) nota.textContent = !st.viaje.paquete_web_id ? '' : r.precio_modo === 'paquete_web'
      ? `${paq ? paq.nombre + ': s' : 'S'}e cotiza con el precio del paquete${paq && paq.precio_web_cent ? ` (US$ ${(paq.precio_web_cent / 100).toLocaleString('es-PE')} por persona en la web)` : ''} mientras no cambies sus días.`
      : 'Cambiaste el paquete de la web: se cotiza por componentes.';
    const porDia = new Map();
    for (const l of r.lineas) (porDia.get(l.dia) || porDia.set(l.dia, []).get(l.dia)).push(l);
    const ico = (l) => (l.tipo === 'hotel' ? '☾' : /^(vuelo|avi[oó]n)/i.test(l.descripcion) ? '✈' : /^(traslado|recojo|tren|bus|auto)/i.test(l.descripcion) || ['traslado', 'tren'].includes(l.tipo) ? '⇢' : '•');
    st.dias.forEach((_, i) => {
      const ul = document.getElementById('pp-arma-' + i);
      if (!ul) return;
      const ls = porDia.get(i + 1) || [];
      ul.innerHTML = ls.map((l) => `<li class="pp-arma-${esc(l.tipo)}"><span class="pp-arma-ico" aria-hidden="true">${ico(l)}</span><span>${l.tipo === 'hotel' ? 'Noche en ' : ''}${esc(l.descripcion)}${l.cantidad > 1 && l.tipo === 'hotel' ? ` <span class="pp-ayuda">× ${l.cantidad}</span>` : ''}${l.sin_confirmar ? ' <span class="pp-tag pp-tag-conf">A confirmar</span>' : ''}</span></li>`).join('');
    });
    const conf = r.lineas.filter((l) => l.sin_confirmar).length;
    const cuenta = (f) => r.lineas.filter(f).length;
    const noches = r.lineas.filter((l) => l.tipo === 'hotel').reduce((a, l) => a + (Number(l.cantidad) || 1), 0);
    const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
    const tras = cuenta((l) => l.tipo === 'traslado' || l.tipo === 'tren' || /→/.test(l.descripcion));
    const resto = r.lineas.length - cuenta((l) => l.tipo === 'hotel') - tras;
    caja.innerHTML = !r.lineas.length ? '<p class="pp-ayuda">Completá los días para ver qué se arma.</p>'
      : `<p class="pp-ayuda">Se arman ${[plural(resto, 'tour o paquete', 'tours y paquetes'), plural(tras, 'traslado o tramo', 'traslados y tramos'), noches ? plural(noches, 'noche de hotel', 'noches de hotel') : 'sin hotel'].join(', ')}.</p>`
        + (r.precio_modo === 'paquete_web' ? '<p class="pp-ayuda">Precio: el del paquete de la web.</p>' : '')
        + (conf ? `<p class="pp-ayuda">${conf} ${conf === 1 ? 'cosa queda' : 'cosas quedan'} A confirmar: sin precio, fuera del total y visibles en la propuesta.</p>` : '');
  }

  // ---------- crear ----------
  async function enviar() {
    if (!st || st.enviando) return;
    const ok = document.getElementById('pp-ok'), estado = document.getElementById('pp-estado');
    st.enviando = true; ok.disabled = true;
    const txt0 = ok.textContent;
    ok.textContent = 'Revisando…';
    clearTimeout(st.timer);
    const r = await previa();
    if (!st) return;
    if (!r || bloqueos().length) { st.enviando = false; ok.textContent = txt0; pintarErrores(); return; }
    ok.textContent = 'Creando y armando…';
    const v = st.viaje;
    const body = {
      nombre: v.nombre.trim(), pais: String(v.pais || '').trim(), adultos: Number(v.adultos) || 0, menores: v.menores,
      fecha_inicio: v.fecha_inicio || null, fecha_tentativa: !!v.fecha_tentativa, pedidos_especiales: v.pedidos_especiales,
      plan: planActual(true), ...st.extra,
    };
    try {
      const res = await api('pedidos', { body });
      const o = st.o;
      st.sucio = false;
      cerrar(true);
      avisar('Pedido creado: versión 1 armada. Los cambios, desde el Itinerario.', 'ok');
      if (o.onListo) o.onListo(res);
    } catch (e) {
      if (!st) return;
      st.enviando = false; ok.textContent = txt0; ok.disabled = false;
      if (e.message === 'unauthorized') return;
      estado.innerHTML = `<span class="pp-error" role="alert">No se pudo crear: ${esc(e.message)}</span>`;
    }
  }

  window.prePedido = { abrir, cerrar, abierto: () => !!st };
})();
