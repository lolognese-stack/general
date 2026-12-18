/* Pre-pedido (#prepedido): el viaje día por día, Desde → Hasta + tours, antes de crear el pedido.
   Lo que se ve acá es lo que se arma: el sistema solo agrega traslados (tabla de Rutas) y hoteles por Nivel.
   Una sola pantalla para el Inbox, la pestaña WhatsApp y Cotizaciones (nuevo pedido y "Rearmar desde el Pre-pedido").
   Habla con /api/ct/pre-pedido/* (datos, precarga, previa) y /api/ct/pedidos.
   Uso: window.prePedido.abrir({ datos | cargando, plan, chat, aviso, modo: 'crear'|'rearmar', pedidoId, extra, onListo }) */
(function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const clave = (c) => { const n = norm(c); return /aguas calientes|machu ?picchu pueblo/.test(n) ? 'aguas calientes' : n === 'cuzco' ? 'cusco' : n; };
  const misma = (a, b) => !!a && !!b && clave(a) === clave(b);
  const esLlegada = (c) => norm(c) === 'llegada';
  const esSalida = (c) => norm(c) === 'salida';
  const hoyPeru = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const usuario = () => { try { return localStorage.getItem('ct_usuario') || localStorage.getItem('op_usuario') || localStorage.getItem('ib_nombre') || ''; } catch { return ''; } };
  const avisar = (t, tipo) => { if (typeof window.toast === 'function') window.toast(t, tipo ? { tipo, ms: 5000 } : {}); };
  const ICO_OJO = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>';
  const ICO_X = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';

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

  // Catálogo de la pantalla (ciudades, rutas, tours, medios): una vez cada 5 minutos.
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
  function abrir(o = {}) {
    cerrar(true);
    st = {
      o, modo: o.modo || 'crear', pedidoId: o.pedidoId || null, extra: o.extra || {},
      viaje: null, dias: [], previa: null, seq: 0, timer: null, sucio: false, enviando: false,
      nombres: new Map(), reemplaza: null, foco: document.activeElement, datos: null,
    };
    const raiz = document.createElement('div');
    raiz.className = 'pp' + (o.chat ? ' pp-con-chat' : '');
    raiz.id = 'pp';
    raiz.setAttribute('role', 'dialog');
    raiz.setAttribute('aria-modal', 'true');
    raiz.setAttribute('aria-labelledby', 'pp-tit');
    raiz.innerHTML = `
      ${o.chat ? `<aside class="pp-chat" aria-label="Chat con el cliente (solo lectura)"><header class="pp-chat-cab"><b>Chat${o.chat.titulo ? ' con ' + esc(o.chat.titulo) : ''}</b><span>solo lectura</span></header><div class="pp-chat-hilo" id="pp-chat-hilo"></div></aside>` : ''}
      <div class="pp-main">
        <header class="pp-cab">
          <div><h2 id="pp-tit">${st.modo === 'rearmar' ? 'Rearmar desde el Pre-pedido' : 'Pre-pedido'}</h2>
            <p class="pp-sub">${st.modo === 'rearmar' ? 'Cambiá los días y se arma una versión nueva. La anterior queda en el historial.' : 'El viaje día por día. Lo que ves acá es lo que se arma: el sistema solo suma traslados y hoteles.'}</p></div>
          ${o.chat ? '<button type="button" class="btn btn-ghost btn-sm pp-ver-chat" id="pp-ver-chat" aria-expanded="false">Ver el chat</button>' : ''}
          <button type="button" class="pp-cerrar" id="pp-cerrar" aria-label="Cerrar el Pre-pedido">${ICO_X}</button>
        </header>
        <div class="pp-cuerpo" id="pp-cuerpo"><div class="pp-cargando" role="status">${esc(o.cargandoTxt || 'Cargando…')}</div></div>
        <footer class="pp-pie">
          <div class="pp-estado" id="pp-estado" aria-live="polite"></div>
          <button type="button" class="btn btn-ghost" id="pp-cancelar">Cancelar</button>
          <button type="button" class="btn btn-primary" id="pp-ok" disabled>${st.modo === 'rearmar' ? 'Armar versión nueva' : 'Crear pedido'}</button>
        </footer>
      </div>`;
    document.body.appendChild(raiz);
    document.body.classList.add('pp-abierto');
    if (o.chat && o.chat.nodo) montarChat(o.chat.nodo);
    const verChat = raiz.querySelector('#pp-ver-chat');
    if (verChat) verChat.addEventListener('click', () => { const on = raiz.classList.toggle('pp-chat-on'); verChat.setAttribute('aria-expanded', String(on)); verChat.textContent = on ? 'Ocultar el chat' : 'Ver el chat'; });
    raiz.querySelector('#pp-cerrar').addEventListener('click', () => cerrar());
    raiz.querySelector('#pp-cancelar').addEventListener('click', () => cerrar());
    raiz.querySelector('#pp-ok').addEventListener('click', enviar);
    raiz.addEventListener('keydown', teclas);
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
    const lista = e.target.closest && e.target.closest('.pp-busca');
    if (lista && !lista.querySelector('.pp-ops').hidden) { e.preventDefault(); cerrarOps(lista); return; }
    e.preventDefault();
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
    const v = (pre && pre.datos) || {};
    st.aviso = [pre && pre.aviso, o.avisoExtra].filter(Boolean).join(' ');
    const menores = Array.isArray(v.menores) ? v.menores.join(', ') : String(v.menores || '');
    const nMen = menores.split(/[,;\s]+/).filter((x) => /^\d+$/.test(x)).length;
    const adultos = v.adultos != null && v.adultos !== '' ? Number(v.adultos) : Math.max(0, (Number(v.pasajeros) || 0) - nMen);
    let plan = o.plan || null;
    if (!plan) {
      plan = (await api('pre-pedido/precarga', { body: { destinos: v.destinos || [], excursiones: v.excursiones || [], dias: v.dias || null,
        paquete_web_id: v.paquete_web_id || null, categoria_hotel: v.categoria_hotel || 'confort' } })).plan;
      if (!st || st.o !== o) return;
    }
    st.viaje = {
      nombre: v.nombre || '', pais: v.pais || '', adultos: adultos || '', menores,
      fecha_inicio: v.fecha_inicio || '', fecha_tentativa: !!v.fecha_tentativa, pedidos_especiales: v.pedidos_especiales || '',
      hoteles: plan.hoteles !== false, nivel: plan.nivel || 'confort', paquete_web_id: plan.paquete_web_id || null,
    };
    st.dias = (plan.dias || []).map((d) => ({ desde: d.desde || '', hasta: d.hasta || '', medio: d.medio || null, vuelo: d.vuelo ? { ...d.vuelo } : null, tours: (d.tours || []).map((t) => ({ ...t })) }));
    if (!st.dias.length) st.dias = [{ desde: 'Llegada', hasta: '', medio: 'avion', tours: [] }];
    // Cada fila de traslados pedidos en el chat queda visible como nota: el traslado lo pone la tabla de Rutas.
    st.traslados = (v.traslados || []).map((t) => t.que || t).filter(Boolean);
    pintarTodo();
    pedirPrevia(0);
  }

  // ---------- pintar ----------
  const fechaDia = (i) => {
    const f = st.viaje.fecha_inicio;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return '';
    const d = new Date(Date.parse(f + 'T12:00:00Z') + i * 86400e3);
    return d.toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  };

  function pintarTodo() {
    const cuerpo = document.getElementById('pp-cuerpo');
    if (!cuerpo) return;
    const v = st.viaje, d = st.datos;
    const paqs = d.paquetes || [];
    const opPaq = (p) => `<option value="${esc(p.id)}" ${p.id === v.paquete_web_id ? 'selected' : ''}>${esc(p.nombre)} · ${p.dias === 1 ? '1 día' : p.dias + ' días'}</option>`;
    const campoW = (id, k, val, extra = '') => `<input id="${id}" class="pp-w" data-v="${k}" value="${esc(val)}" ${extra}>`;
    cuerpo.innerHTML = `
      ${st.aviso ? `<p class="pp-aviso">${esc(st.aviso)}</p>` : ''}
      <section class="pp-frase" aria-label="Datos del viaje">
        ${campoW('pp-nombre', 'nombre', v.nombre, 'maxlength="120" autocomplete="off" placeholder="Nombre del cliente" aria-label="Cliente"')}
        <span>· viajan</span> ${campoW('pp-adultos', 'adultos', v.adultos, 'type="number" min="1" max="60" inputmode="numeric" placeholder="?" aria-label="Adultos" style="width:4.5ch"')} <span>adultos</span>
        <span>· edades de menores</span> ${campoW('pp-menores', 'menores', v.menores, 'maxlength="120" placeholder="ninguno" aria-label="Edades de menores (ej. 7, 3)"')}<span>.</span>
        <span>Llega el</span> ${campoW('pp-fecha', 'fecha_inicio', v.fecha_inicio, 'type="date" aria-label="Fecha de llegada"')}
        <label class="pp-check"><input type="checkbox" data-v="fecha_tentativa" ${v.fecha_tentativa ? 'checked' : ''}> tentativa</label><span>.</span>
        <span>Hoteles</span> <select id="pp-nivel" class="pp-w" aria-label="Nivel de hotel">${Object.entries(d.niveles || {}).map(([k, n]) => `<option value="${k}" ${v.hoteles && k === v.nivel ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="sin_hotel" ${v.hoteles ? '' : 'selected'}>sin hotel (aloja por su cuenta)</option></select><span>,</span>
        <span>viaje</span> <select id="pp-paq" class="pp-w" aria-label="Paquete de la web"><option value="">a medida</option>${paqs.filter((p) => p.tipo !== 'tour').length ? `<optgroup label="Paquetes">${paqs.filter((p) => p.tipo !== 'tour').map(opPaq).join('')}</optgroup>` : ''}${paqs.filter((p) => p.tipo === 'tour').length ? `<optgroup label="Tours">${paqs.filter((p) => p.tipo === 'tour').map(opPaq).join('')}</optgroup>` : ''}</select><span>.</span>
        <span class="pp-ayuda" id="pp-paq-nota"></span>
        <details class="pp-mas"><summary>País y pedidos especiales</summary>
          <div class="pp-mas-in">
            <div class="pp-campo"><label for="pp-pais">País</label><input id="pp-pais" data-v="pais" maxlength="60" value="${esc(v.pais)}"></div>
            <div class="pp-campo"><label for="pp-esp">Pedidos especiales</label><textarea id="pp-esp" data-v="pedidos_especiales" rows="2" maxlength="2000">${esc(v.pedidos_especiales)}</textarea></div>
          </div></details>
      </section>
      ${st.traslados && st.traslados.length ? `<p class="pp-nota-tras">Pidió en el chat: ${esc(st.traslados.join(' · '))}. Los traslados salen solos de la tabla de Rutas al cambiar de ciudad; si falta alguno, se agrega después en la cotización.</p>` : ''}
      <section class="pp-dias-caja" aria-labelledby="pp-dias-tit">
        <div class="pp-dias-cab"><h3 id="pp-dias-tit">El viaje, día por día</h3><span class="pp-ayuda" id="pp-cuenta"></span>
          <span class="pp-ayuda">Lo subrayado se cambia ahí mismo. Debajo de cada día, lo que se va a armar.</span></div>
        <ol class="pp-dias pp-tl" id="pp-dias"></ol>
        <div class="pp-tl-pie"><button type="button" class="btn btn-ghost btn-sm" id="pp-mas-dia">+ Agregar un día antes del último</button>
          <div id="pp-previa" class="pp-resumen" aria-live="polite"><p class="pp-ayuda">Calculando…</p></div></div>
      </section>
      <datalist id="pp-ciudades">${(d.ciudades || []).map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <datalist id="pp-ciudades-ini"><option value="Llegada">${(d.ciudades || []).map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <datalist id="pp-ciudades-fin"><option value="Salida"><option value="Lima">${(d.ciudades || []).filter((c) => !/^lima$/i.test(c)).map((c) => `<option value="${esc(c)}">`).join('')}</datalist>`;
    enlazarViaje(cuerpo);
    pintarDias();
    cuerpo.querySelector('#pp-mas-dia').addEventListener('click', () => {
      const n = st.dias.length;
      const pos = Math.max(1, n - 1);
      const base = st.dias[pos - 1] || st.dias[0];
      const ciudad = esLlegada(base.hasta) ? '' : base.hasta;
      st.dias.splice(pos, 0, { desde: ciudad, hasta: ciudad, medio: null, tours: [] });
      if (st.dias[pos + 1]) st.dias[pos + 1].medio = null;
      cambio();
      pintarDias();
      const inp = document.querySelector(`#pp-dias [data-i="${pos}"] .pp-hasta`);
      if (inp) inp.focus();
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
        if (k === 'fecha_inicio' || k === 'fecha_tentativa') pintarFechas();
        cambio();
      });
    });
    cuerpo.querySelector('#pp-nivel').addEventListener('change', (e) => {
      const x = e.target.value;
      st.viaje.hoteles = x !== 'sin_hotel';
      if (x !== 'sin_hotel') st.viaje.nivel = x;
      cambio();
    });
    cuerpo.querySelector('#pp-paq').addEventListener('change', async (e) => {
      const id = e.target.value || null;
      if (!id) { st.viaje.paquete_web_id = null; cambio(); return; }
      const hayTours = st.dias.some((d) => d.tours.length);
      if (hayTours && !await preguntar('¿Cargar los días del paquete? Reemplaza los días y tours que hay ahora.')) { e.target.value = st.viaje.paquete_web_id || ''; return; }
      try {
        const r = await api('pre-pedido/precarga', { body: { paquete_web_id: id, categoria_hotel: st.viaje.hoteles ? st.viaje.nivel : 'sin_hotel' } });
        if (!st) return;
        st.viaje.paquete_web_id = r.plan.paquete_web_id || id;
        st.dias = r.plan.dias.map((d) => ({ desde: d.desde, hasta: d.hasta, medio: d.medio || null, tours: d.tours.map((t) => ({ ...t })) }));
        pintarDias();
        cambio();
      } catch (x) { avisar('No se pudo cargar el paquete: ' + x.message, 'error'); }
    });
  }

  function pintarFechas() {
    document.querySelectorAll('#pp-dias .pp-dia').forEach((li) => { const f = li.querySelector('.pp-dia-f'); if (f) f.textContent = fechaDia(Number(li.dataset.i)); });
  }

  // Lo que necesita el día para viajar: cambia de ciudad, o es la llegada / la salida.
  const viaja = (d) => esLlegada(d.desde) || esSalida(d.hasta) || (d.desde && d.hasta && !misma(d.desde, d.hasta));

  function pintarDias() {
    const ol = document.getElementById('pp-dias');
    if (!ol) return;
    const activo = document.activeElement && document.activeElement.closest && document.activeElement.closest('#pp-dias') ? { i: document.activeElement.closest('.pp-dia') && document.activeElement.closest('.pp-dia').dataset.i, k: document.activeElement.dataset.k } : null;
    // El Desde de cada día es el Hasta del anterior: así el recorrido nunca se corta.
    st.dias.forEach((d, i) => { if (i > 0) d.desde = st.dias[i - 1].hasta; });
    const n = st.dias.length;
    const medios = st.datos.medios || {};
    const medioTx = (k) => String(medios[k] || k).toLowerCase();
    ol.innerHTML = st.dias.map((d, i) => {
      const ultimo = i === n - 1;
      const partes = d.tours.filter((t) => t.parte);
      const propios = d.tours.map((t, k) => ({ t, k })).filter((x) => !x.t.parte);
      const medioVal = d.medio || (st.previa && st.previa.medios && st.previa.medios[i]) || '';
      const va = viaja(d);
      const hastaIn = `<input class="pp-hasta pp-w" data-k="hasta" list="${ultimo ? 'pp-ciudades-fin' : 'pp-ciudades'}" value="${esc(d.hasta)}" aria-label="Día ${i + 1}: ${ultimo ? 'dónde termina (Lima para el vuelo de regreso, o Salida)' : 'dónde duerme'}" placeholder="${ultimo ? 'Lima o Salida' : 'dónde duerme'}">`;
      const medioSel = va ? `<span>en</span> <select class="pp-medio pp-w" data-k="medio" aria-label="Día ${i + 1}: cómo viaja"><option value="">¿cómo va?</option>${Object.entries(medios).map(([k]) => `<option value="${k}" ${k === medioVal ? 'selected' : ''}>${esc(medioTx(k))}</option>`).join('')}</select>` : '';
      const desdeTx = i === 0
        ? `${esLlegada(d.desde) ? '' : '<span>De</span> '}<input class="pp-desde-in pp-w" data-k="desde" list="pp-ciudades-ini" value="${esc(d.desde)}" aria-label="Día 1: desde dónde sale (Llegada si llega desde afuera del país)" placeholder="Llegada">`
        : `<span>De</span> <span class="pp-desde" title="Sale de donde durmió la noche anterior">${esc(d.desde || '—')}</span>`;
      // Cada día es una frase: "De Cusco a Aguas Calientes en tren", "Se queda en Cusco", "Llegada a Cusco en avión".
      const titular = va || i === 0
        ? `${desdeTx} <span>${esSalida(d.hasta) ? '→' : 'a'}</span> ${hastaIn} ${medioSel}${ultimo && va ? ' <span>y se va</span>' : ''}`
        : `<span>Se queda en</span> ${hastaIn}`;
      const v = d.vuelo || {};
      const vuelo = va ? `<div class="pp-fila pp-vuelo" ${medioVal === 'avion' ? '' : 'hidden'}><span class="pp-que">Vuelo</span>
          <input class="pp-w pp-v" data-vk="aerolinea" maxlength="40" value="${esc(v.aerolinea || '')}" placeholder="aerolínea" aria-label="Día ${i + 1}: aerolínea">
          <input class="pp-w pp-v" data-vk="numero" maxlength="12" value="${esc(v.numero || '')}" placeholder="n.º de vuelo" aria-label="Día ${i + 1}: número de vuelo">
          <input class="pp-w pp-v" data-vk="hora" type="time" value="${esc(v.hora || '')}" aria-label="Día ${i + 1}: hora de ${esLlegada(d.desde) ? 'llegada' : 'salida'} del vuelo">
          <span class="pp-ayuda">${esLlegada(d.desde) ? 'hora en que aterriza' : 'hora en que sale'} · opcional, pasa al traslado y a la propuesta</span></div>` : '';
      return `<li class="pp-dia${va ? ' pp-viaja' : ''}" data-i="${i}">
        <div class="pp-dia-n"><b>Día ${i + 1}</b><span class="pp-dia-f">${esc(fechaDia(i))}</span></div>
        <div class="pp-eje" aria-hidden="true"><i></i></div>
        <div class="pp-dia-cuerpo">
          <div class="pp-ruta pp-titular">${titular}</div>
          ${vuelo}
          <div class="pp-fila"><span class="pp-que">Hace</span><div class="pp-tours">
            ${partes.map((t) => { const x = parteInfo(i, t); return `<span class="pp-tour pp-parte"><span class="pp-tag">Día ${t.parte} de ${t.de}</span>${esc(x)}</span>`; }).join('')}
            ${propios.map(({ t, k }) => tourHtml(t, i, k)).join('')}
            ${!d.tours.length && !va && !ultimo && i > 0 ? '<span class="pp-libre">Día libre</span>' : ''}
            <div class="pp-busca">
              <input class="pp-buscar" data-k="buscar" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="pp-ops-${i}" aria-label="Día ${i + 1}: agregar un tour" placeholder="+ Tour" autocomplete="off">
              <ul class="pp-ops" id="pp-ops-${i}" role="listbox" hidden></ul>
            </div>
          </div></div>
          <div class="pp-dia-err" id="pp-err-${i}" role="alert"></div>
          <ul class="pp-arma" id="pp-arma-${i}" aria-label="Día ${i + 1}: lo que se va a armar"></ul>
          ${n > 1 ? `<div class="pp-dia-acc"><button type="button" class="btn btn-ghost btn-sm pp-mantener" data-acc="quitar" title="Mantené apretado para sacar el día" aria-label="Sacar el día ${i + 1} (mantener apretado)"><span>× Sacar día</span></button></div>` : ''}
        </div>
      </li>${ultimo ? '' : `<li class="pp-entre"><button type="button" data-despues="${i}" aria-label="Agregar un día después del día ${i + 1}">+ Agregar un día acá</button></li>`}`;
    }).join('');
    ol.querySelectorAll('[data-despues]').forEach((b) => b.addEventListener('click', () => agregarDespues(Number(b.dataset.despues))));
    ol.querySelectorAll('.pp-dia').forEach(enlazarDia);
    pintarErrores();
    pintarCuenta();
    if (activo && activo.i != null && activo.k) {
      const x = ol.querySelector(`.pp-dia[data-i="${activo.i}"] [data-k="${activo.k}"]`);
      if (x) x.focus();
    }
  }

  function parteInfo(i, t) {
    const ori = st.dias[i - (t.parte - 1)];
    if (!ori) return '';
    const o = ori.tours.find((y) => !y.parte && (infoDe(y).dias || 1) === t.de) || ori.tours.find((y) => !y.parte);
    return o ? infoDe(o).nombre : '';
  }

  function tourHtml(t, i, k) {
    if (t.pendiente) {
      return `<span class="pp-tour pp-ambar" data-k="t${k}"><span class="pp-ambar-ico">${ICO_OJO}</span>
        <span class="pp-ambar-tx">No lo reconozco: <b>"${esc(t.texto)}"</b></span>
        <button type="button" class="pp-link" data-tour="${k}" data-hacer="elegir">Elegir tour</button>
        <button type="button" class="pp-link" data-tour="${k}" data-hacer="confirmar">Dejar A confirmar</button>
        <button type="button" class="pp-x" data-tour="${k}" data-hacer="quitar" aria-label="Quitar "${esc(t.texto)}"">${ICO_X}</button></span>`;
    }
    const x = infoDe(t);
    const tags = [];
    if (x.dias > 1) tags.push(`${x.dias} días`);
    if (t.sin_confirmar || (!t.servicio_id && !t.web_id)) tags.push('A confirmar');
    else if (x.con_precio === false) tags.push('Sin precio · A confirmar');
    if (t.web_dia) tags.push('del paquete');
    return `<span class="pp-tour${tags.some((g) => /confirmar/.test(g)) ? ' pp-sin' : ''}"><span class="pp-tour-n">${esc(x.nombre)}</span>${tags.map((g) => `<span class="pp-tag">${esc(g)}</span>`).join('')}
      <button type="button" class="pp-x" data-tour="${k}" data-hacer="quitar" aria-label="Quitar ${esc(x.nombre)}">${ICO_X}</button></span>`;
  }

  function enlazarDia(li) {
    const i = Number(li.dataset.i);
    const d = st.dias[i];
    const hasta = li.querySelector('.pp-hasta');
    hasta.addEventListener('input', () => {
      d.hasta = hasta.value.trim();
      const sig = document.querySelector(`#pp-dias .pp-dia[data-i="${i + 1}"] .pp-desde`);
      if (sig) sig.textContent = d.hasta || '—';
    });
    hasta.addEventListener('change', () => {
      d.hasta = canon(hasta.value);
      d.medio = null;
      if (st.dias[i + 1]) st.dias[i + 1].medio = null;
      cambio();
      pintarDias();
    });
    const desde = li.querySelector('.pp-desde-in');
    if (desde) desde.addEventListener('change', () => { d.desde = canon(desde.value) || 'Llegada'; d.medio = null; cambio(); pintarDias(); });
    const medio = li.querySelector('.pp-medio');
    if (medio) medio.addEventListener('change', () => { d.medio = medio.value || null; mostrarVuelo(li, d.medio); cambio(); });
    li.querySelectorAll('[data-vk]').forEach((x) => x.addEventListener('change', () => {
      d.vuelo = { ...(d.vuelo || {}), [x.dataset.vk]: x.value.trim() };
      st.sucio = true;
    }));
    li.querySelectorAll('[data-hacer]').forEach((b) => b.addEventListener('click', () => accionTour(i, Number(b.dataset.tour), b.dataset.hacer)));
    li.querySelectorAll('[data-acc="quitar"]').forEach((b) => mantener(b, () => {
      {
        if (st.dias.length < 2) return;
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
          if (esSalida(quitado.hasta) || /^lima$/i.test(quitado.hasta || '')) { u.hasta = quitado.hasta; u.medio = null; }
        }
        if (st.dias[i]) st.dias[i].medio = null;
        cambio(); pintarDias();
        const x = document.querySelector(`#pp-dias .pp-dia[data-i="${Math.min(i, st.dias.length - 1)}"] .pp-hasta`);
        if (x) x.focus();
      }
    }));
    montarBuscador(li, i);
  }

  // "+ Agregar un día acá": un día vacío después del día i, durmiendo donde durmió ese día.
  function agregarDespues(i) {
    const d = st.dias[i];
    if (!d) return;
    const c = esSalida(d.hasta) ? d.desde : d.hasta;
    st.dias.splice(i + 1, 0, { desde: c, hasta: c, medio: null, tours: [] });
    if (esSalida(d.hasta) || (i === st.dias.length - 2 && /^lima$/i.test(d.hasta))) { st.dias[i + 1].hasta = d.hasta; d.hasta = c; }
    if (st.dias[i + 2]) st.dias[i + 2].medio = null;
    cambio(); pintarDias();
    const x = document.querySelector(`#pp-dias .pp-dia[data-i="${i + 1}"] .pp-hasta`);
    if (x) x.focus();
  }

  function mostrarVuelo(li, medio) { const f = li.querySelector('.pp-vuelo'); if (f) f.hidden = medio !== 'avion'; }

  // Mantener apretado para confirmar (Sacar día), en el mismo botón: una barra se llena y al completarse corre accion().
  function mantener(b, accion, ms = 1100) {
    b.style.setProperty('--mant', ms + 'ms');
    const span = b.querySelector('span'), txt = span ? span.textContent : '';
    let timer = null, aviso = null;
    const empezar = (e) => {
      if (b.disabled || timer) return;
      if (e && e.type === 'pointerdown') { if (e.button !== 0) return; try { b.setPointerCapture(e.pointerId); } catch (x) {} }
      b.classList.add('apretado');
      timer = setTimeout(() => { timer = null; b.classList.remove('apretado'); if (span) span.textContent = txt; if (navigator.vibrate) try { navigator.vibrate(18); } catch (x) {} accion(); }, ms);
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

  // La ciudad tal como está en la lista (mayúsculas y tildes), si la escribieron parecida.
  function canon(v) {
    const s = String(v || '').trim();
    if (!s) return '';
    if (esLlegada(s)) return 'Llegada';
    if (esSalida(s)) return 'Salida';
    const x = (st.datos.ciudades || []).find((c) => norm(c) === norm(s));
    return x || s;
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
      const x = document.querySelector(`#pp-dias .pp-dia[data-i="${i}"] .pp-buscar`);
      if (x) x.focus();
    } else if (hacer === 'confirmar') {
      d.tours[k] = { texto: t.texto, sin_confirmar: true };
      cambio(); pintarDias();
    } else if (hacer === 'elegir') {
      st.reemplaza = { i, k };
      const inp = document.querySelector(`#pp-dias .pp-dia[data-i="${i}"] .pp-buscar`);
      if (inp) { inp.value = t.texto; inp.focus(); inp.dispatchEvent(new Event('input')); }
    }
  }

  // ---------- buscador de tours (combobox) ----------
  function buscarTours(q, i) {
    const d = st.dias[i];
    const ciudades = [esLlegada(d.desde) ? d.hasta : d.desde, d.hasta].filter(Boolean).map(clave);
    const pal = norm(q).split(' ').filter((w) => w.length > 1);
    const todos = st.datos.tours;
    const hits = pal.length ? todos.filter((t) => { const h = norm(t.nombre + ' ' + (t.ciudad || '')); return pal.every((w) => h.includes(w)); })
      : todos.filter((t) => ciudades.includes(clave(t.ciudad)));
    const enCiudad = (t) => (ciudades.includes(clave(t.ciudad)) ? 0 : 1);
    return hits.sort((a, b) => enCiudad(a) - enCiudad(b) || (norm(a.nombre).startsWith(norm(q)) ? 0 : 1) - (norm(b.nombre).startsWith(norm(q)) ? 0 : 1) || a.nombre.localeCompare(b.nombre, 'es')).slice(0, 8);
  }

  function cerrarOps(caja) {
    const ul = caja.querySelector('.pp-ops'), inp = caja.querySelector('.pp-buscar');
    ul.hidden = true; ul.innerHTML = '';
    inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant');
  }

  function montarBuscador(li, i) {
    const caja = li.querySelector('.pp-busca'), inp = caja.querySelector('.pp-buscar'), ul = caja.querySelector('.pp-ops');
    let ops = [], act = -1;
    const pintar = () => {
      const q = inp.value.trim();
      const hits = buscarTours(q, i);
      ops = hits.map((t) => ({ tipo: 'tour', t }));
      if (q.length > 1) ops.push({ tipo: 'texto', q });
      if (!ops.length) { cerrarOps(caja); return; }
      act = Math.min(Math.max(act, 0), ops.length - 1);
      ul.innerHTML = ops.map((o, k) => o.tipo === 'tour'
        ? `<li role="option" id="pp-op-${i}-${k}" data-op="${k}" aria-selected="${k === act}"><span class="pp-op-n">${esc(o.t.nombre)}</span><span class="pp-op-m">${esc(o.t.ciudad || '')}${o.t.dias > 1 ? ' · ' + o.t.dias + ' días' : ''}${o.t.con_precio ? '' : ' · sin precio'}${o.t.termina && !misma(o.t.termina, o.t.ciudad) ? ' · termina en ' + esc(o.t.termina) : ''}</span></li>`
        : `<li role="option" id="pp-op-${i}-${k}" data-op="${k}" aria-selected="${k === act}" class="pp-op-texto"><span class="pp-op-n">Dejar "${esc(o.q)}" A confirmar</span><span class="pp-op-m">sin precio, fuera del total; se ve en la propuesta</span></li>`).join('');
      ul.hidden = false;
      inp.setAttribute('aria-expanded', 'true');
      inp.setAttribute('aria-activedescendant', `pp-op-${i}-${act}`);
    };
    const elegir = (k) => {
      const o = ops[k]; if (!o) return;
      const d = st.dias[i];
      let pos = d.tours.length;
      if (st.reemplaza && st.reemplaza.i === i && d.tours[st.reemplaza.k] && d.tours[st.reemplaza.k].pendiente) { pos = st.reemplaza.k; d.tours.splice(pos, 1); }
      st.reemplaza = null;
      if (o.tipo === 'texto') d.tours.splice(pos, 0, { texto: o.q.slice(0, 160), sin_confirmar: true });
      else {
        const t = o.t, nuevo = t.servicio_id ? { servicio_id: t.servicio_id } : { web_id: t.web_id };
        const dias = Math.max(1, t.dias || 1);
        if (i + dias > st.dias.length) { avisar(`${t.nombre} dura ${dias} días y el viaje termina antes: agregá días primero.`, 'error'); return; }
        if (st.dias.slice(i + 1, i + dias).some((x) => x.tours.some((y) => !y.parte))) { avisar(`${t.nombre} dura ${dias} días y ocupa días que ya tienen tour.`, 'error'); return; }
        d.tours.splice(pos, 0, nuevo);
        for (let k2 = 1; k2 < dias; k2++) st.dias[i + k2].tours.unshift({ parte: k2 + 1, de: dias });
        // Un tour que termina en otra ciudad (la Ruta del Sol deja en Puno): ese día duerme ahí.
        const u = st.dias[i + dias - 1];
        if (t.termina && dias === 1 && !misma(t.termina, u.hasta) && misma(u.hasta, u.desde) && i + dias - 1 < st.dias.length - 1) {
          u.hasta = canon(t.termina); u.medio = null;
          if (st.dias[i + dias]) st.dias[i + dias].medio = null;
          avisar(`Día ${i + dias}: ahora duerme en ${u.hasta} (ahí termina el tour).`);
        }
      }
      inp.value = '';
      cerrarOps(caja);
      cambio(); pintarDias();
      const x = document.querySelector(`#pp-dias .pp-dia[data-i="${i}"] .pp-buscar`);
      if (x) x.focus();
    };
    inp.addEventListener('input', () => { act = 0; pintar(); });
    inp.addEventListener('focus', () => { if (!inp.value) { act = -1; } });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (ul.hidden) { act = 0; pintar(); return; } act = Math.min(ops.length - 1, act + 1); pintar(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); act = Math.max(0, act - 1); pintar(); }
      else if (e.key === 'Enter') { if (!ul.hidden && act >= 0) { e.preventDefault(); elegir(act); } }
      else if (e.key === 'Tab') cerrarOps(caja);
    });
    ul.addEventListener('mousedown', (e) => { const x = e.target.closest('[data-op]'); if (x) { e.preventDefault(); elegir(Number(x.dataset.op)); } });
    inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) cerrarOps(caja); }, 120));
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
    c.textContent = `${n} ${n === 1 ? 'día' : 'días'}, ${Math.max(0, n - 1)} ${n - 1 === 1 ? 'noche' : 'noches'}`;
  }

  function planActual(conMedios) {
    const medios = (st.previa && st.previa.medios) || [];
    return {
      hoteles: !!st.viaje.hoteles, nivel: st.viaje.nivel, paquete_web_id: st.viaje.paquete_web_id || null,
      dias: st.dias.map((d, i) => ({ desde: d.desde, hasta: d.hasta, medio: d.medio || (conMedios && viaja(d) ? medios[i] || null : null) || null,
        ...(d.vuelo && viaja(d) ? { vuelo: { ...d.vuelo } } : {}), tours: d.tours.map((t) => ({ ...t })) })),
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
      const r = await api('pre-pedido/previa', { body: { plan, pasajeros: pasajeros(), fecha_inicio: st.viaje.fecha_inicio || null } });
      if (!st || seq !== st.seq) return null;
      // Nombres de lo elegido (días de paquete, partes): quedan guardados por tour.
      (r.tours || []).forEach((ts, i) => (ts || []).forEach((x, k) => { const t = plan.dias[i] && plan.dias[i].tours[k]; const kk = t && llaveTour(t); if (x && kk && !t.parte) st.nombres.set(kk, { ...(st.nombres.get(kk) || {}), ...x }); }));
      st.previa = r;
      actualizarMedios();
      pintarPrevia();
      pintarErrores();
      // Los nombres pueden haber llegado recién (días del paquete): se repintan sin perder el foco.
      if ((r.tours || []).some((ts) => (ts || []).length)) refrescarNombres();
      return r;
    } catch (e) {
      if (!st || seq !== st.seq) return null;
      if (caja) caja.innerHTML = `<p class="pp-error" role="alert">No se pudo calcular: ${esc(e.message)}</p>`;
      return null;
    } finally { if (caja && st && seq === st.seq) { caja.classList.remove('pp-viejo'); document.querySelectorAll('.pp-arma').forEach((x) => x.classList.remove('pp-viejo')); } }
  }

  function refrescarNombres() {
    document.querySelectorAll('#pp-dias .pp-dia').forEach((li) => {
      const i = Number(li.dataset.i), d = st.dias[i];
      if (!d) return;
      const tours = li.querySelector('.pp-tours');
      const busca = tours.querySelector('.pp-busca');
      const libre = !d.tours.length && !viaja(d) && i < st.dias.length - 1 && i > 0;
      const html = d.tours.filter((t) => t.parte).map((t) => `<span class="pp-tour pp-parte"><span class="pp-tag">Día ${t.parte} de ${t.de}</span>${esc(parteInfo(i, t))}</span>`).join('')
        + d.tours.map((t, k) => ({ t, k })).filter((x) => !x.t.parte).map(({ t, k }) => tourHtml(t, i, k)).join('') + (libre ? '<span class="pp-libre">Día libre</span>' : '');
      [...tours.children].forEach((x) => { if (x !== busca) x.remove(); });
      busca.insertAdjacentHTML('beforebegin', html);
      tours.querySelectorAll('[data-hacer]').forEach((b) => b.addEventListener('click', () => accionTour(i, Number(b.dataset.tour), b.dataset.hacer)));
    });
  }

  const pasajeros = () => (Number(st.viaje.adultos) || 0) + String(st.viaje.menores || '').split(/[,;\s]+/).filter((x) => /^\d+$/.test(x)).length;

  // El medio que propone la tabla de Rutas se muestra elegido; el que eligió la persona no se toca.
  function actualizarMedios() {
    const medios = (st.previa && st.previa.medios) || [];
    document.querySelectorAll('#pp-dias .pp-dia').forEach((li) => {
      const i = Number(li.dataset.i), d = st.dias[i], sel = li.querySelector('.pp-medio');
      if (!sel || !d) return;
      if (!d.medio) sel.value = medios[i] || '';
      mostrarVuelo(li, d.medio || medios[i] || '');
    });
  }

  // Qué impide crear: datos del viaje, días sin ciudad, tours sin reconocer (ámbar) y lo que dice el servidor.
  function bloqueos() {
    const v = st.viaje, out = [];
    if (!v.nombre.trim()) out.push({ txt: 'Falta el nombre del cliente', foco: '#pp-nombre' });
    if (!(Number(v.adultos) >= 1)) out.push({ txt: 'Falta cuántos adultos viajan', foco: '#pp-adultos' });
    if (!v.fecha_inicio) out.push({ txt: 'Falta la fecha de llegada (o una tentativa)', foco: '#pp-fecha' });
    else if (v.fecha_inicio < hoyPeru()) out.push({ txt: 'La fecha de llegada ya pasó: revisá el año', foco: '#pp-fecha' });
    st.dias.forEach((d, i) => {
      if (!d.hasta) out.push({ dia: i, txt: `Día ${i + 1}: falta dónde ${i === st.dias.length - 1 ? 'termina' : 'duerme'}`, foco: '.pp-hasta' });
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
    // Al sacar un día, cambio() corre antes de repintar: la lista vieja tiene un día de más y ese se saltea
    // (antes rompía acá y el día nunca se iba de la pantalla).
    document.querySelectorAll('#pp-dias .pp-dia').forEach((li) => {
      const i = Number(li.dataset.i);
      if (!st.dias[i]) return;
      const mios = bs.filter((b) => b.dia === i && !b.ambar);
      const err = li.querySelector('.pp-dia-err');
      err.innerHTML = mios.map((b) => `<p>${ICO_OJO}<span>${esc(b.txt.replace(/^Día \d+:\s*/, ''))}</span></p>`).join('');
      li.classList.toggle('pp-con-error', mios.length > 0 || bs.some((b) => b.dia === i && b.ambar));
      const sel = li.querySelector('.pp-medio');
      if (sel) sel.classList.toggle('pp-falta', mios.some((b) => b.medio));
      const h = li.querySelector('.pp-hasta');
      if (h) h.classList.toggle('pp-falta', !st.dias[i].hasta);
    });
    const v = st.viaje;
    const marca = (sel, mal) => { const x = document.querySelector(sel); if (x) { x.classList.toggle('pp-falta', mal); x.setAttribute('aria-invalid', String(mal)); } };
    marca('#pp-nombre', !v.nombre.trim());
    marca('#pp-adultos', !(Number(v.adultos) >= 1));
    marca('#pp-fecha', !v.fecha_inicio || v.fecha_inicio < hoyPeru());
    const estado = document.getElementById('pp-estado'), ok = document.getElementById('pp-ok');
    if (!estado || !ok) return;
    ok.disabled = bs.length > 0 || st.enviando;
    if (!bs.length) { estado.innerHTML = '<span class="pp-listo">Listo para armar.</span>'; return; }
    estado.innerHTML = `<span class="pp-faltan">${ICO_OJO} Falta${bs.length > 1 ? 'n' : ''} ${bs.length} ${bs.length > 1 ? 'cosas' : 'cosa'}:</span>
      ${bs.slice(0, 3).map((b, k) => `<button type="button" class="pp-link" data-ir="${k}">${esc(b.txt)}</button>`).join('')}${bs.length > 3 ? `<span class="pp-ayuda">y ${bs.length - 3} más</span>` : ''}`;
    estado.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => {
      const x = bs[Number(b.dataset.ir)];
      const raiz = x.dia != null ? document.querySelector(`#pp-dias .pp-dia[data-i="${x.dia}"]`) : document;
      const f = raiz && (raiz.querySelector(x.foco) || raiz.querySelector('input'));
      if (f) { f.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); f.focus({ preventScroll: true }); }
    }));
  }

  function pintarPrevia() {
    const caja = document.getElementById('pp-previa');
    if (!caja || !st.previa) return;
    const r = st.previa;
    const nota = document.getElementById('pp-paq-nota');
    const paq = (st.datos.paquetes || []).find((p) => p.id === st.viaje.paquete_web_id);
    if (nota) nota.textContent = !st.viaje.paquete_web_id ? '' : r.precio_modo === 'paquete_web'
      ? `Se cotiza con el precio del paquete${paq && paq.precio_web_cent ? ` (US$ ${(paq.precio_web_cent / 100).toLocaleString('es-PE')} por persona en la web)` : ''} mientras no cambies sus días.`
      : 'Cambiaste el paquete: se cotiza por componentes.';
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
    caja.innerHTML = !r.lineas.length ? '<p class="pp-ayuda">Completá los días para ver qué se arma.</p>'
      : (r.precio_modo === 'paquete_web' ? '<p class="pp-ayuda">Precio: el del paquete de la web.</p>' : '')
        + (conf ? `<p class="pp-ayuda">${conf} ${conf === 1 ? 'cosa queda' : 'cosas quedan'} A confirmar: sin precio, fuera del total y visibles en la propuesta.</p>` : '');
  }

  // ---------- crear / rearmar ----------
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
    ok.textContent = st.modo === 'rearmar' ? 'Armando la versión…' : 'Creando y armando…';
    const v = st.viaje;
    const body = {
      nombre: v.nombre.trim(), pais: v.pais.trim(), adultos: Number(v.adultos) || 0, menores: v.menores,
      fecha_inicio: v.fecha_inicio || null, fecha_tentativa: !!v.fecha_tentativa, pedidos_especiales: v.pedidos_especiales,
      plan: planActual(true), ...(st.modo === 'crear' ? st.extra : {}),
    };
    try {
      const res = st.modo === 'rearmar'
        ? await api(`pedidos/${st.pedidoId}/rearmar`, { body })
        : await api('pedidos', { body });
      const o = st.o;
      st.sucio = false;
      cerrar(true);
      avisar(o.modo === 'rearmar' ? 'Versión nueva armada desde el Pre-pedido' : 'Pedido creado: versión 1 armada', 'ok');
      if (o.onListo) o.onListo(res);
    } catch (e) {
      if (!st) return;
      st.enviando = false; ok.textContent = txt0; ok.disabled = false;
      if (e.message === 'unauthorized') return;
      estado.innerHTML = `<span class="pp-error" role="alert">No se pudo ${st.modo === 'rearmar' ? 'armar' : 'crear'}: ${esc(e.message)}</span>`;
    }
  }

  window.prePedido = { abrir, cerrar, abierto: () => !!st };
})();
