/* Finanzas (para el dueño) u Operación (para el resto): posventa y plata (ideas del manual de Hub de Viajes, código propio).
   Sección del panel #/op/<pestaña> y #/op/venta/<id>[/<pestaña>]. Habla solo con /api/op/*.
   El rol 'operativo' (guías y choferes) ve Ventas y Ayuda, sin montos.
   Lo de operar en destino (servicios del día, hojas, guía, chofer, punto de recojo, cartel y
   recordatorio antes del viaje) se sacó de la pantalla el 16/12/2026: las columnas siguen en la base. */
(function () {
  'use strict';
  const R = () => document.getElementById('view-op');
  const rol = () => window.crmRol || 'cliente';
  const esOp = () => rol() === 'operativo';
  const esEquipo = () => rol() === 'admin' || rol() === 'cliente';
  let ruta = { tab: '', venta: null, sub: '' };
  let cfg = null;
  let fichaActual = null;
  const estado = { ventasFiltro: 'proximas', ventasQ: '', mesNum: '', finTab: 'revisar', cliQ: '' };

  // ---------- utilidades ----------
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const token = () => localStorage.getItem('crm_token') || '';
  const usuario = () => (window.crmSoy && window.crmSoy.nombre()) || localStorage.getItem('op_usuario') || localStorage.getItem('ct_usuario') || '';
  async function api(r, opt = {}) {
    const res = await fetch('/api/op/' + r, {
      method: opt.method || (opt.body ? 'POST' : 'GET'),
      headers: { 'x-crm-token': token(), 'x-crm-usuario': encodeURIComponent(usuario()), ...(opt.body ? { 'content-type': 'application/json' } : {}) },
      body: opt.body ? JSON.stringify(opt.body) : undefined,
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(d.error || 'HTTP ' + res.status); e.datos = d; e.status = res.status; throw e; }
    return d;
  }
  const hoyISO = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const sumarDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dias = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const fc = (f) => { if (!f) return '—'; const [y, m, d] = String(f).slice(0, 10).split('-').map(Number); return `${d} ${MESES[m - 1]}${y !== new Date().getFullYear() ? ' ' + y : ''}`; };
  const money = (c, mon = 'USD') => { const n = Math.round(Number(c) || 0); const neg = n < 0 ? '-' : ''; const a = Math.abs(n); return `${mon === 'PEN' ? 'S/' : mon === 'USD' ? 'US$' : mon} ${neg}${String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${a % 100 ? ',' + String(a % 100).padStart(2, '0') : ''}`; };
  // Acepta 1500 · 1500,50 · 1,500.50 · 1.500,50 · 1.500 (el último separador es decimal, salvo que lo sigan 3 cifras).
  const aCent = (v) => { const s = String(v ?? '').trim().replace(/\s/g, ''); if (!s) return null; const i = Math.max(s.lastIndexOf(','), s.lastIndexOf('.')); const miles = /^-?[1-9]\d{0,2}([.,]\d{3})+$/.test(s); const n = Number(i < 0 || miles ? s.replace(/[.,]/g, '') : s.slice(0, i).replace(/[.,]/g, '') + '.' + s.slice(i + 1)); return Number.isFinite(n) ? Math.round(n * 100) : null; };
  const deCent = (c) => (c == null ? '' : (c / 100).toFixed(2));
  const telWa = (t) => String(t || '').replace(/\D/g, '');
  const waUrl = (tel, texto) => `https://wa.me/${telWa(tel)}?text=${encodeURIComponent(texto)}`;
  // Textos de WhatsApp: los de fábrica, pisados por Ajustes › Mensajes. {nombre} {viaje} {link} {monto} {fecha} {servicios}
  const MSJ = {
    confirmacion: ['Confirmación de reserva', 'Hola {nombre}! Te comparto la confirmación de tu reserva. Revisa los nombres, las fechas y los servicios, y si está todo bien toca "Confirmo que todo está correcto":\n{link}'],
    travel: ['Travel Book', 'Hola {nombre}! Tu viaje ya está listo 🌕 Aquí tienes tu Travel Book con el itinerario, los horarios de recojo y tus documentos:\n{link}'],
    recordatorio: ['Recordatorio antes del viaje', 'Hola {nombre}! Ya falta poco para tu viaje 🌕 Te dejo tus servicios confirmados:\n{servicios}\n\nRecuerda llevar tu pasaporte (lo piden en el tren y en Machu Picchu).\nTodo está en tu Travel Book: {link}'],
    cobro: ['Recordatorio de pago', 'Hola {nombre}! Te recuerdo el pago de {monto} de tu viaje {viaje}{fecha}. Aquí ves tu avance de pago: {link}'],
    link_pago: ['Link de pago con tarjeta', 'Hola {nombre}! Aquí tienes el link para pagar {monto} con tarjeta de tu viaje {viaje}:\n{link}'],
    resena: ['Pedir la reseña', 'Hola {nombre}! Esperamos que hayas disfrutado tu viaje 🌕 ¿Nos cuentas cómo te fue? Al final de tu link puedes dejarnos de 1 a 5 estrellas:\n{link}#resena'],
    cumple: ['Saludo de cumpleaños', '¡Feliz cumpleaños, {nombre}! 🌕 Te desea todo el equipo de Luna Llena Travel.'],
  };
  const msg = (k, vars = {}) => String(((cfg && cfg.mensajes) || {})[k] || MSJ[k][1]).replace(/\{(\w+)\}/g, (m, x) => (vars[x] ?? ''));
  // Manda por el número del CRM (chat abierto o puente); si no se puede, abre wa.me con el texto listo.
  async function enviarWa(v, texto, tipo) {
    if (!v.whatsapp) return aviso('La venta no tiene WhatsApp', true);
    try {
      const r = await api(`ventas/${v.id}/whatsapp`, { body: { texto, tipo, marcar_igual: true } });
      if (r.ok) { aviso('Enviado por el WhatsApp de Luna Llena'); return true; }
      window.open(r.wa_url || waUrl(v.whatsapp, texto), '_blank');
      if (r.motivo === 'fuera_de_ventana') aviso('El chat lleva más de 24 h cerrado: se abrió WhatsApp para mandarlo a mano');
      return true;
    } catch (e) { window.open(waUrl(v.whatsapp, texto), '_blank'); return true; }
  }
  function aviso(t, malo) {
    const d = document.createElement('div');
    d.className = 'op-toast' + (malo ? ' malo' : '');
    d.textContent = t; document.body.appendChild(d);
    setTimeout(() => d.remove(), malo ? 5000 : 2600);
  }
  const falla = (e) => aviso(e.message || String(e), true);
  const ICON = { tour: '🥾', hotel: '🏨', tren: '🚆', entrada: '🎟️', traslado: '🚐', vuelo: '✈️', paquete: '🧭', otro: '•' };
  const EST_SERV = { pendiente: 'Pendiente', reservado: 'Reservado', confirmado: 'Confirmado', cancelado: 'Cancelado' };
  const EST_VENTA = { pendiente_pago: 'Sin pagos', sena_pagada: 'Seña pagada', confirmada: 'Confirmada', pagada: 'Pagada', finalizada: 'Finalizada', cancelada: 'Cancelada' };

  // Comprime fotos antes de subir (la D1 guarda hasta ~1,4 MB por archivo).
  function leerArchivo(file, maxLado = 1700) {
    return new Promise((res, rej) => {
      if (!file) return rej(new Error('Elige un archivo'));
      const fr = new FileReader();
      fr.onerror = () => rej(new Error('No se pudo leer el archivo'));
      if (/^image\//.test(file.type) && file.type !== 'image/gif') {
        fr.onload = () => {
          const img = new Image();
          img.onload = () => {
            const k = Math.min(1, maxLado / Math.max(img.width, img.height));
            const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            const url = c.toDataURL('image/jpeg', 0.82);
            res({ nombre: file.name.replace(/\.\w+$/, '') + '.jpg', mime: 'image/jpeg', b64: url.split(',')[1] });
          };
          img.onerror = () => rej(new Error('La imagen no se pudo abrir'));
          img.src = fr.result;
        };
      } else {
        if (file.size > 1400000) return rej(new Error('El PDF pesa más de 1,4 MB'));
        fr.onload = () => res({ nombre: file.name, mime: file.type || 'application/pdf', b64: String(fr.result).split(',')[1] });
      }
      fr.readAsDataURL(file);
    });
  }

  // ---------- adjuntar varios archivos a una venta (alta de venta y ficha) ----------
  // Cada "Qué es" va a su categoría; solo "viaje" la ve el cliente, en su Travel Book.
  const TIPOS_ARCHIVO = [['Captura de pago', 'pagos'], ['Voucher de pago', 'pagos'], ['Entrada Machu Picchu', 'viaje'], ['Ticket de tren', 'viaje'], ['Boleto turístico', 'viaje'],
    ['Voucher de hotel', 'viaje'], ['Voucher de tour', 'viaje'], ['E-ticket / boarding pass', 'viaje'], ['Seguro de viaje', 'viaje'], ['Pasaporte', 'identidad'], ['Visa', 'identidad'], ['Otro', 'otros']];
  const categoriaDe = (tipo) => (TIPOS_ARCHIVO.find(([t]) => t === tipo) || [, 'otros'])[1];
  const ES_CATEGORIA = { pagos: 'Solo lo ve el equipo', viaje: 'El cliente lo ve en su Travel Book', identidad: 'Solo lo ve el equipo', otros: 'Solo lo ve el equipo' };
  function tipoProbable(file) {
    const n = file.name.toLowerCase();
    if (/machu|entrada|\bmapi\b/.test(n)) return 'Entrada Machu Picchu';
    if (/tren|train|perurail|incarail|rail/.test(n)) return 'Ticket de tren';
    if (/pasaporte|passport/.test(n)) return 'Pasaporte';
    if (/pago|voucher|yape|plin|transfer|comprobante/.test(n) || /^image\//.test(file.type)) return 'Captura de pago';
    return 'Otro';
  }
  // Guarda la lista aunque la pantalla se repinte: montar() la dibuja de nuevo en el contenedor que haya.
  // Con estilo propio: también se usa en el panel de Ventas, sin haber abierto Operación.
  const CSS_ADJ = `.op-adj{display:grid;gap:8px}.op-adj-mas{display:grid;gap:2px;padding:12px;border:1px dashed var(--line);border-radius:10px;cursor:pointer;font-size:14px}.op-adj-mas:focus-within{outline:2px solid var(--accent);outline-offset:2px}.op-adj-mas input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}.op-adj small{color:var(--ink-3);font-size:12px;font-weight:400}.op-adj-f{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:2px 8px;align-items:center}.op-adj-f small{grid-column:2/-1}.op-adj-n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}.op-adj-f select{width:100%;min-width:0;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);font:inherit;font-size:14px}`;
  function adjuntador() {
    if (!document.getElementById('op-adj-css')) { const st = document.createElement('style'); st.id = 'op-adj-css'; st.textContent = CSS_ADJ; document.head.appendChild(st); }
    const lista = []; let caja = null;
    const pintar = () => {
      if (!caja || !caja.isConnected) return;
      caja.innerHTML = `<label class="op-adj-mas"><input type="file" multiple accept="image/*,application/pdf"><b>+ Adjuntar archivos</b><small>Capturas de pago, vouchers, PDF de Machu Picchu, trenes… Fotos o PDF de hasta 1,4 MB.</small></label>
        ${lista.map((x, i) => `<div class="op-adj-f"><span class="op-adj-n" title="${esc(x.nombre)}">${esc(x.nombre)}</span><select data-adj-t="${i}" aria-label="Qué es ${esc(x.nombre)}">${TIPOS_ARCHIVO.map(([t]) => `<option${t === x.tipo ? ' selected' : ''}>${t}</option>`).join('')}</select><button type="button" class="btn btn-sm btn-ghost" data-adj-q="${i}" aria-label="Quitar ${esc(x.nombre)}">Quitar</button><small>${ES_CATEGORIA[categoriaDe(x.tipo)]}</small></div>`).join('')}`;
      caja.querySelector('input[type="file"]').onchange = async (e) => {
        for (const file of [...e.target.files]) {
          try { const a = await leerArchivo(file); lista.push({ ...a, tipo: tipoProbable(file) }); } catch (err) { aviso(`${file.name}: ${err.message}`, true); }
        }
        pintar();
      };
      caja.querySelectorAll('[data-adj-t]').forEach((s) => { s.onchange = () => { lista[Number(s.dataset.adjT)].tipo = s.value; pintar(); }; });
      caja.querySelectorAll('[data-adj-q]').forEach((q) => { q.onclick = () => { lista.splice(Number(q.dataset.adjQ), 1); pintar(); }; });
    };
    return {
      montar(el) { caja = el; if (caja) { caja.classList.add('op-adj'); pintar(); } },
      get cuantos() { return lista.length; },
      // Sube de a uno; lo que falla queda en la lista y se avisa cuál fue. Devuelve cuántos subió.
      async subir(ventaId) {
        const fallas = []; let subidos = 0;
        for (const x of lista.splice(0)) {
          try { await api(`ventas/${ventaId}/archivos`, { body: { nombre: x.nombre, mime: x.mime, b64: x.b64, tipo: x.tipo, categoria: categoriaDe(x.tipo) } }); subidos++; }
          catch (e) { lista.push(x); fallas.push(`${x.nombre} (${e.message})`); }
        }
        pintar();
        if (fallas.length) aviso(`No se pudo subir: ${fallas.join(', ')}. Súbelo desde Documentos.`, true);
        return subidos;
      },
    };
  }

  // Ventana modal simple: devuelve los valores del formulario o null.
  function modal(titulo, cuerpo, { ok = 'Guardar', ancho = 560, alAbrir } = {}) {
    return new Promise((res) => {
      const d = document.createElement('dialog');
      d.className = 'op-dlg'; d.style.maxWidth = ancho + 'px';
      d.innerHTML = `<form method="dialog"><h3>${esc(titulo)}</h3><div class="op-dlg-b">${cuerpo}</div>
        <div class="op-dlg-a"><button type="button" value="no" class="btn btn-ghost" data-cerrar>${ok ? 'Cancelar' : 'Cerrar'}</button>${ok ? `<button value="si" class="btn btn-primary">${esc(ok)}</button>` : ''}</div></form>`;
      document.body.appendChild(d);
      const form = d.querySelector('form');
      d.querySelector('[data-cerrar]').onclick = () => d.close('no');
      form.addEventListener('submit', (e) => { e.preventDefault(); if (form.reportValidity && !form.reportValidity()) return; d.close('si'); });
      d.addEventListener('close', () => {
        if (d.returnValue !== 'si') { d.remove(); return res(null); }
        const o = {};
        d.querySelectorAll('[name]').forEach((x) => { o[x.name] = x.type === 'checkbox' ? x.checked : x.type === 'file' ? x.files[0] : x.value; });
        d.remove(); res(o);
      });
      d.showModal();
      if (alAbrir) alAbrir(d);
    });
  }
  const campo = (lbl, html, ayuda) => `<label class="op-f"><span>${esc(lbl)}</span>${html}${ayuda ? `<small>${ayuda}</small>` : ''}</label>`;
  const inp = (name, val = '', extra = '') => `<input name="${name}" value="${esc(val)}" ${extra}>`;
  const sel = (name, opts, val) => `<select name="${name}">${opts.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${String(v) === String(val ?? '') ? ' selected' : ''}>${esc(t)}</option>`; }).join('')}</select>`;

  // Ventana para imprimir / guardar como PDF con la marca de Luna Llena.
  function imprimir(titulo, cuerpo, { horizontal = false } = {}) {
    const w = window.open('', '_blank');
    if (!w) return aviso('El navegador bloqueó la ventana: permite ventanas emergentes', true);
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,700&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<style>@page{size:A4 ${horizontal ? 'landscape' : 'portrait'};margin:14mm}body{font:13px/1.5 Inter,Arial,sans-serif;color:#161616;margin:0}
.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #FF7A00;padding-bottom:10px;margin-bottom:16px}
.marca{font:700 22px Fraunces,Georgia,serif}.marca span{color:#FF7A00}h1{font:700 22px Fraunces,Georgia,serif;margin:0 0 6px}h2{font:700 15px Inter;margin:18px 0 6px;text-transform:uppercase;letter-spacing:.04em;color:#6b6258}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e6ddd2;vertical-align:top}th{font-size:11px;text-transform:uppercase;color:#6b6258}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}.tot{background:#161616;color:#fff;font-weight:700}.tot td{border:0}
.muted{color:#6b6258}.box{border:1px solid #e6ddd2;border-radius:8px;padding:10px 12px;margin:8px 0}.pie{margin-top:28px;color:#6b6258;font-size:11px}
.np{position:fixed;top:10px;right:10px}@media print{.np{display:none}}</style></head><body>
<button class="np" onclick="print()">Imprimir / Guardar PDF</button>${cuerpo}</body></html>`);
    w.document.close();
  }
  const cabeceraDoc = (titulo, sub) => `<div class="top"><div class="marca">Luna <span>Llena</span> Travel</div><div style="text-align:right"><h1>${esc(titulo)}</h1><div class="muted">${sub || ''}</div></div></div>`;

  // ---------- esqueleto ----------
  const TABS = [['mi-parte', 'Mi parte'], ['ventas', 'Ventas'], ['clientes', 'Clientes'], ['finanzas', 'Pagos'], ['numeros', 'Cómo voy'], ['gastos', 'Gastos'], ['ajustes', 'Ajustes'], ['ayuda', 'Ayuda']];
  // Ayuda vive dentro de Ajustes (selector Ajustes | Ayuda). Quien no tiene Ajustes (guías, cotizador) la sigue viendo como pestaña.
  // Mi parte (lo que gana y recoge el dueño) es solo del admin, y es donde abre Operación.
  const tabsBase = () => (esOp() ? TABS.filter(([k]) => ['ventas', 'ayuda'].includes(k)) : rol() === 'cotizador' ? TABS.filter(([k]) => !['mi-parte', 'finanzas', 'numeros', 'gastos', 'ajustes'].includes(k)) : rol() === 'admin' ? TABS : TABS.filter(([k]) => !['mi-parte', 'gastos'].includes(k)));
  const conAjustes = () => tabsBase().some(([k]) => k === 'ajustes');
  const tabsVisibles = () => (conAjustes() ? tabsBase().filter(([k]) => k !== 'ayuda') : tabsBase());
  const selectorAjustes = (k) => (conAjustes() ? `<div class="cv-vswitch op-ajsw">${[['ajustes', 'Ajustes'], ['ayuda', 'Ayuda']].map(([v, t]) => `<button type="button" data-op-ir="${v}" aria-current="${v === k}">${t}</button>`).join('')}</div>` : '');
  const conectarSelector = (b) => b.querySelectorAll('[data-op-ir]').forEach((x) => { x.onclick = () => ir(x.dataset.opIr); });
  // El dueño ve tres pestañas y el resto en "Más"; los demás roles las ven todas.
  const PRINCIPALES = ['mi-parte', 'ventas', 'numeros'];
  const esAdmin = () => rol() === 'admin';
  const irPagos = (k) => { estado.finTab = k; if (ruta.tab === 'finanzas' && !ruta.venta) mostrar(); else ir('finanzas'); };
  // Menú que cuelga de un botón: [[texto, acción, clase]]. Se cierra al elegir, al tocar afuera o con Escape.
  function menu(boton, items) {
    const viejo = document.querySelector('.op-menu'); if (viejo) { const mismo = viejo.boton === boton; viejo.cerrar(); if (mismo) return; }
    const m = document.createElement('div'); m.className = 'op-menu'; m.setAttribute('role', 'menu'); m.boton = boton;
    m.innerHTML = items.map(([t, , c], i) => `<button type="button" role="menuitem" class="${c || ''}" data-i="${i}">${t}</button>`).join('');
    document.body.appendChild(m);
    const q = boton.getBoundingClientRect(); m.style.top = q.bottom + 6 + 'px'; m.style.left = Math.max(8, Math.min(q.left, innerWidth - m.offsetWidth - 8)) + 'px';
    const afuera = (e) => { if (!m.contains(e.target) && !boton.contains(e.target)) m.cerrar(); };
    const tecla = (e) => {
      const xs = [...m.children]; const paso = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (e.key === 'Escape') { m.cerrar(); boton.focus(); } else if (paso) { e.preventDefault(); xs[(xs.indexOf(document.activeElement) + paso + xs.length) % xs.length].focus(); }
    };
    m.cerrar = () => { m.remove(); boton.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', afuera, true); document.removeEventListener('keydown', tecla); window.removeEventListener('hashchange', m.cerrar); window.removeEventListener('scroll', m.cerrar, true); };
    document.addEventListener('pointerdown', afuera, true); document.addEventListener('keydown', tecla); window.addEventListener('hashchange', m.cerrar); window.addEventListener('scroll', m.cerrar, true);
    m.querySelectorAll('button').forEach((x) => { x.onclick = () => { m.cerrar(); items[x.dataset.i][1](); }; });
    boton.setAttribute('aria-expanded', 'true'); m.children[0].focus();
  }
  function esqueleto() {
    R().innerHTML = `<style>${CSS}</style><div class="op-tabs" id="op-tabs"></div><div id="op-quien"></div><div id="op-body"><div class="ag-empty">Cargando…</div></div>`;
  }
  function pintarTabs() {
    const t = ruta.venta ? 'ventas' : ruta.tab === 'ayuda' && conAjustes() ? 'ajustes' : ruta.tab;
    const el = document.getElementById('op-tabs'); const vis = tabsVisibles(); const fijas = esAdmin() ? vis.filter(([k]) => PRINCIPALES.includes(k)) : vis;
    el.innerHTML = fijas.map(([k, n]) => `<a href="#/op/${k}" aria-current="${k === t}">${n}</a>`).join('') + (esAdmin() ? `<button type="button" id="op-mas" aria-haspopup="menu" aria-current="${!PRINCIPALES.includes(t)}">Más ▾</button>` : '');
    const mas = document.getElementById('op-mas');
    if (mas) mas.onclick = () => menu(mas, [['Gastos y equipo', () => ir('gastos')], ['Clientes', () => ir('clientes')], ['Revisar pagos', () => irPagos('revisar')], ['Exportar', () => irPagos('exportar')], ['Ajustes', () => ir('ajustes')], ['Ayuda', () => ir('ayuda')]]);
    const q = document.getElementById('op-quien');
    q.innerHTML = usuario() ? '' : `<div class="op-aviso">¿Quién eres en este dispositivo? <select id="op-soy"><option value="">Elegir…</option>${((cfg && cfg.equipo) || []).concat((cfg && cfg.guias) || [], (cfg && cfg.choferes) || []).map((n) => `<option>${esc(n)}</option>`).join('')}<option value="__otro">Otro…</option></select> <small>Queda en el historial de cada cambio.</small></div>`;
    const s = document.getElementById('op-soy');
    if (s) s.onchange = () => { let v = s.value; if (v === '__otro') v = prompt('Tu nombre') || ''; if (v) { if (window.crmSoy) window.crmSoy.poner(v.trim()); else localStorage.setItem('op_usuario', v.trim()); pintarTabs(); } };
  }
  async function mostrar() {
    if (!R()) return;
    if (!document.getElementById('op-body')) esqueleto();
    if (!cfg) { try { cfg = await api('config'); } catch (e) { cfg = { equipo: [] }; } }
    if (window.equipo) { try { await window.equipo.arrancarFondo(); } catch (e) {} }   // para saber si el viaje lleva la pestaña Conversación
    if (!tabsVisibles().some(([k]) => k === ruta.tab) && !(ruta.tab === 'ayuda' && conAjustes())) ruta.tab = tabsVisibles()[0][0];
    pintarTabs();
    const b = document.getElementById('op-body');
    try {
      if (ruta.venta) return await vistaVenta(b);
      await ({ 'mi-parte': vistaMiParte, ventas: vistaVentas, clientes: vistaClientes, finanzas: vistaFinanzas, numeros: vistaNumeros, gastos: vistaGastos, ajustes: vistaAjustes, ayuda: vistaAyuda }[ruta.tab] || vistaVentas)(b);
    } catch (e) { b.innerHTML = `<div class="ag-empty">No se pudo cargar: ${esc(e.message)}</div>`; }
  }
  function setRuta(s) {
    const p = String(s || '').split('/').filter(Boolean);
    if (p[0] === 'venta' && p[1]) ruta = { tab: 'ventas', venta: p[1], sub: p[2] || (esAdmin() && ruta.venta !== p[1] ? '' : ruta.sub) || '' };   // al dueño cada venta le abre en Resumen
    else ruta = { tab: p[0] || '', venta: null, sub: '', excel: p[0] === 'mi-parte' && p[1] ? decodeURIComponent(p[1]) : null };
  }
  const rutaTxt = () => (ruta.venta ? `venta/${ruta.venta}/${ruta.sub}` : ruta.excel ? `mi-parte/${encodeURIComponent(ruta.excel)}` : ruta.tab);
  const ir = (r) => { location.hash = '#/op/' + r; };

  async function nuevaTarea(ventaId) {
    const equipo = [...new Set([...(cfg.equipo || []), ...(cfg.guias || []), ...(cfg.choferes || [])])];
    const o = await modal('Nueva tarea', `${campo('Qué hay que hacer', inp('titulo', '', 'required'))}
      ${campo('Para quién', sel('para', equipo.length ? equipo : [usuario() || 'yo'], usuario()))}
      <div class="op-2">${campo('Vence', inp('vence', hoyISO(), 'type="date"'))}${campo('Prioridad', sel('prioridad', [['urgente', 'Urgente · hoy'], ['alta', 'Alta'], ['media', 'Media']], 'media'))}</div>
      ${campo('Nota', '<textarea name="nota" rows="2"></textarea>')}
      <div class="op-2">${campo('Repetir cada (días)', inp('repetir_dias', '', 'type="number" min="0"'))}${campo('Hasta', inp('repetir_hasta', '', 'type="date"'))}</div>`);
    if (!o) return;
    try { await api('tareas', { body: { ...o, venta_id: ventaId || null } }); aviso('Tarea creada'); mostrar(); } catch (e) { falla(e); }
  }

  // ---------- VENTAS (lista) ----------
  async function vistaVentas(b) {
    b.innerHTML = `<div class="op-hdr"><h2>Ventas</h2><div class="op-acc">
      <input id="op-vq" class="op-q" placeholder="Buscar cliente, viaje o #número" value="${esc(estado.ventasQ)}">
      ${sel('f', [['proximas', 'Próximas y en curso'], ['pasadas', 'Ya viajaron'], ['todas', 'Todas'], ['canceladas', 'Canceladas']], estado.ventasFiltro).replace('<select', '<select id="op-vf"')}
      ${esEquipo() || rol() === 'cotizador' ? '<button class="btn btn-sm btn-primary" id="op-nueva">+ Nueva venta</button>' : ''}</div></div><div id="op-vl"><div class="ag-empty">Cargando…</div></div>`;
    const cargarLista = async () => {
      const l = await api(`ventas?filtro=${estado.ventasFiltro}&q=${encodeURIComponent(estado.ventasQ)}`);
      const el = document.getElementById('op-vl'); if (!el) return;
      if (!l.length) { el.innerHTML = '<div class="ag-empty">No hay ventas con ese filtro.</div>'; return; }
      if (esAdmin()) return listaDelDueno(el, l);
      const porAtender = l.filter((v) => v.que_sigue.faltan.some((f) => f.urgente)).length;
      el.innerHTML = `${porAtender ? `<div class="op-aviso">${porAtender} venta${porAtender === 1 ? '' : 's'} con algo urgente.</div>` : ''}<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>#</th><th>Cliente</th>${esOp() ? '' : '<th></th>'}<th>Viaje</th><th>Fechas</th><th>Pax</th>${esOp() ? '' : '<th class="n">Total</th><th class="n">Saldo</th>'}<th>Reservas</th><th>Qué sigue</th><th>Operativo</th></tr></thead><tbody>
        ${l.map((v) => { const q = v.que_sigue.principal; const urg = v.que_sigue.faltan.find((f) => f.tipo === q.tipo); return `<tr data-id="${v.id}"><td><b>${v.nro_ver ? '#' + v.nro_ver : '—'}</b></td><td><b>${esc(v.nombre)}</b>${v.venta_padre_id ? ' <span class="op-chip">agregado</span>' : ''}</td>${esOp() ? '' : `<td><button class="btn btn-sm btn-ghost" data-chat="${esc(v.id)}" title="Abrir el chat de WhatsApp de ${esc(v.nombre)}">Chat</button></td>`}<td>${esc(v.producto_nombre)}</td><td>${fc(v.fecha_inicio)}${v.fecha_fin ? ' – ' + fc(v.fecha_fin) : ''}</td><td>${v.adultos + v.menores}</td>
          ${esOp() ? '' : `<td class="n">${money(v.plata.total)}</td><td class="n">${v.plata.saldo > 0 ? money(v.plata.saldo) : '✓'}</td>`}<td>${v.servicios_n ? `${v.servicios_conf}/${v.servicios_n}` : '—'}</td>
          <td><span class="op-qs ${q.tipo} ${urg && urg.urgente ? 'urg' : ''}">${esc(q.texto)}</span>${v.que_sigue.faltan.length > 1 ? ` <small class="op-mut">+${v.que_sigue.faltan.length - 1}</small>` : ''}</td><td>${esc(v.operativo || '')}</td></tr>`; }).join('')}</tbody></table></div>`;
      el.querySelectorAll('tr[data-id]').forEach((tr) => { tr.onclick = () => ir('venta/' + tr.dataset.id); });
      el.querySelectorAll('[data-chat]').forEach((x) => { x.onclick = (e) => { e.stopPropagation(); window.irAlChatDeVenta(x.dataset.chat, x); }; });
    };
    let t; b.querySelector('#op-vq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { estado.ventasQ = e.target.value; cargarLista().catch(falla); }, 250); };
    b.querySelector('#op-vf').onchange = (e) => { estado.ventasFiltro = e.target.value; cargarLista().catch(falla); };
    const bn = b.querySelector('#op-nueva'); if (bn) bn.onclick = () => ventaDesdeCotizacion();
    await cargarLista();
  }
  // La lista del dueño: plata y su ganancia. Lo de las reservas está en cada venta, en "Lo de Álvaro".
  async function listaDelDueno(el, l) {
    const gan = new Map((await api('ganancias')).ventas.map((x) => [x.id, x]));
    el.innerHTML = `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Cliente y viaje</th><th class="op-gan-t">Fecha</th><th class="n">Total</th><th class="n op-gan-t">Falta cobrar</th><th class="n">Mi ganancia</th><th class="op-gan-t"></th></tr></thead><tbody>${l.map((v) => { const g = gan.get(v.id); return `<tr data-id="${esc(v.id)}"><td><a href="#/op/venta/${encodeURIComponent(v.id)}"><b>${v.nro_ver ? `#${v.nro_ver} · ` : ''}${esc(v.nombre)}</b></a>${v.venta_padre_id ? ' <span class="op-chip">agregado</span>' : ''}${v.estado === 'cancelada' ? ' <span class="op-chip cancelada">Cancelada</span>' : ''}<br><small class="op-mut">${esc(v.producto_nombre)}</small></td><td class="op-gan-t">${fc(v.fecha_inicio)}</td><td class="n">${money(v.plata.total, v.moneda)}</td><td class="n op-gan-t">${v.plata.saldo > 0 ? money(v.plata.saldo, v.moneda) : '<span class="op-mut">Cobrada</span>'}</td><td class="n">${!g ? '—' : g.ganancia_cent === null ? '<span class="op-mut">Sin cargar</span>' : `<b>${money(g.ganancia_cent)}</b>`}</td><td class="n op-gan-t"><button class="btn btn-sm btn-ghost" data-chat="${esc(v.id)}">Chat</button></td></tr>`; }).join('')}</tbody></table></div>`;
    el.querySelectorAll('tr[data-id]').forEach((tr) => { tr.onclick = () => ir('venta/' + tr.dataset.id); });
    el.querySelectorAll('[data-chat]').forEach((x) => { x.onclick = (e) => { e.stopPropagation(); window.irAlChatDeVenta(x.dataset.chat, x); }; });
  }
  async function ventaDesdeCotizacion(cotizacionId) {
    let lista = [];
    try { lista = await api('cotizaciones'); } catch (e) { return falla(e); }
    if (!lista.length && !cotizacionId) return aviso('No hay cotizaciones aprobadas sin vender. Apruébala primero en Cotizaciones.', true);
    const pre = cotizacionId ? lista.find((c) => c.id === Number(cotizacionId)) : null;
    const adj = adjuntador();
    const crear = async (body) => { const f = await api('ventas/desde-cotizacion', { body }); aviso('Venta creada'); if (adj.cuantos) await adj.subir(f.venta.id); ir('venta/' + f.venta.id); };
    const o = await modal('Confirmar venta', `
      ${campo('Cotización aprobada', sel('cotizacion_id', lista.map((c) => [c.id, `${c.nombre} · ${c.variante ? 'Opción ' + c.variante + ' · ' : ''}${fc(c.fecha_inicio)} · ${money(c.total_venta_cent)}${c.estado !== 'aprobada' ? ' (sin aprobar)' : ''}`]), pre ? pre.id : ''))}
      ${campo('Nombre del viaje (lo ve el cliente)', inp('producto_nombre', '', 'placeholder="Ej: Cusco y Machu Picchu 6D/5N"'))}
      ${campo('Total de la venta (USD)', inp('total', '', 'inputmode="decimal" autocomplete="off" required'), '<span id="op-nv-cot"></span>')}
      <label class="op-check"><input type="checkbox" name="con_tarjeta"> Este total ya incluye el ${cfg.recargo_tarjeta_pct}% de recargo por tarjeta</label>
      <div class="op-2">${campo('Ya recibido (USD)', inp('recibido', '', 'inputmode="decimal" autocomplete="off"'), 'Queda registrado como pago. Si entró solo una parte, pon esa parte; si no entró nada, 0.')}${campo('Por dónde llegó', sel('medio', cfg.pasarelas || ['Transferencia'], (cfg.pasarelas || [])[0]))}</div>
      <div class="op-f"><span>Archivos</span><div id="op-nv-adj"></div></div>
      <label class="op-check"><input type="checkbox" name="usar_eleccion" checked> Sumar lo que el cliente eligió en la propuesta (hotel y opcionales), si eligió algo</label>
      <details><summary>Más opciones: seña, cuotas, menores, asesor</summary>
      <div class="op-2">${campo('Cómo paga', sel('modalidad', [['sena_saldo', 'Seña + saldo'], ['total', 'Pago total'], ['cuotas', 'En cuotas']], 'sena_saldo'))}${campo('Seña %', inp('sena_pct', cfg.sena_pct ?? 50, 'type="number" min="0" max="100"'))}</div>
      <div class="op-2">${campo('Saldo hasta', inp('saldo_limite', '', 'type="date"'), 'Vacío = 20 días antes de viajar')}${campo('Menores en el grupo', inp('menores', 0, 'type="number" min="0"'))}</div>
      <div class="op-2">${campo('Cuotas (si es en cuotas)', inp('cuotas_n', 3, 'type="number" min="1" max="24"'))}${campo('Primera cuota', inp('primera_cuota', sumarDias(hoyISO(), 30), 'type="date"'))}</div>
      <div class="op-3">${campo('Asesor', sel('asesor', [''].concat(cfg.equipo || []), usuario()))}${campo('Lo trajo (intermediario)', inp('intermediario', '', 'placeholder="Hotel, promotor, amigo…"'))}${campo('Comisión %', inp('comision_pct', '', 'type="number" min="0" max="50" step="0.5"'))}</div></details>
      <p class="op-mut">Cada línea de la cotización pasa a ser un servicio con estado Pendiente. El lead queda como ganado y la venta recibe su número (#3, #4…).</p>`, {
      ok: 'Crear venta',
      alAbrir: (d) => {
        adj.montar(d.querySelector('#op-nv-adj'));
        const q = (n) => d.querySelector(`[name="${n}"]`);
        let tocado = false; let recTocado = false;
        const deLaCot = () => { const c = lista.find((x) => String(x.id) === q('cotizacion_id').value); return c ? c.total_venta_cent + (q('usar_eleccion').checked ? c.eleccion_extra_cent || 0 : 0) : 0; };
        const pintar = () => {
          const base = deLaCot();
          if (!tocado) q('total').value = base ? deCent(base) : '';
          if (!recTocado) q('recibido').value = q('total').value;
          const t = aCent(q('total').value) || 0; const r = aCent(q('recibido').value) || 0;
          q('total').setCustomValidity(t > 0 ? '' : 'Pon un total mayor a 0');
          q('recibido').setCustomValidity(r < 0 ? 'Pon 0 o más' : r > t ? 'No puede ser más que el total' : '');
          d.querySelector('#op-nv-cot').textContent = t !== base ? `La cotización da ${money(base)}. Vale el total que pones acá; la cotización no se toca.` : 'Es el de la cotización. Puedes cambiarlo.';
        };
        q('total').oninput = () => { tocado = true; pintar(); };
        q('recibido').oninput = () => { recTocado = true; pintar(); };
        q('cotizacion_id').onchange = () => { tocado = false; recTocado = false; pintar(); };
        q('usar_eleccion').onchange = pintar;
        pintar();
      },
    });
    if (!o) return;
    o.total_centavos = aCent(o.total); delete o.total;
    o.recibido_centavos = aCent(o.recibido) || 0; delete o.recibido;
    try { await crear(o); }
    catch (e) {
      if (e.datos && e.datos.venta_id) return ir('venta/' + e.datos.venta_id);
      if (e.datos && e.datos.no_aprobada && await preguntar('La cotización no está aprobada. ¿Crear la venta igual?')) { try { await crear({ ...o, forzar: true }); } catch (e2) { falla(e2); } return; }
      falla(e);
    }
  }

  // ---------- FICHA DE VENTA ----------
  const SUBS = [['guia', 'Guía'], ['servicios', 'Servicios'], ['viajeros', 'Viajeros'], ['cobros', 'Cobros'], ['documentos', 'Documentos'], ['historial', 'Historial']];
  async function vistaVenta(b, recargar = true) {
    if (recargar || !fichaActual || fichaActual.venta.id !== ruta.venta) {
      if (!fichaActual || fichaActual.venta.id !== ruta.venta) b.innerHTML = '<div class="ag-empty">Cargando venta…</div>';
      fichaActual = await api('ventas/' + ruta.venta);
    }
    const f = fichaActual; const v = f.venta;
    const subs = SUBS.filter(([k]) => !(esOp() && k === 'cobros')).concat(window.equipo && window.equipo.activo ? [['equipo', 'Conversación']] : []);
    // El dueño ve Resumen, Cobros y Documentos; el trabajo de la operación va junto en "Lo de Álvaro".
    const adm = esAdmin(); const DUENO = [['resumen', 'Resumen'], ['cobros', 'Cobros'], ['documentos', 'Documentos']];
    const operar = adm ? subs.filter(([k]) => !DUENO.some(([z]) => z === k)) : [];
    if (![...(adm ? DUENO : []), ...subs].some(([k]) => k === ruta.sub)) ruta.sub = adm ? 'resumen' : 'guia';
    const enOperar = operar.some(([k]) => k === ruta.sub);
    const pestanas = adm ? [...DUENO.map(([k, n]) => [k, n, k === ruta.sub]), ['guia', 'Lo de Álvaro', enOperar]] : subs.map(([k, n]) => [k, n, k === ruta.sub]);
    const pax = v.adultos + v.menores;
    const diasViaje = v.fecha_inicio ? dias(hoyISO(), v.fecha_inicio) : null;
    b.innerHTML = `<div class="op-venta">
      <div class="op-vh"><a href="#/op/ventas" class="op-mut">← Ventas</a>
        <div class="op-vh-t"><div><h2>${v.nro_ver ? `#${v.nro_ver} ` : ''}${esc(v.nombre)} <span class="op-chip ${v.estado}">${EST_VENTA[v.estado] || v.estado}</span></h2>
          <div class="op-mut">${esc(v.producto_nombre)} · ${fc(v.fecha_inicio)}${v.fecha_fin ? ' – ' + fc(v.fecha_fin) : ''} · ${pax} pax${v.whatsapp ? ` · <a href="${waUrl(v.whatsapp, '')}" target="_blank" rel="noopener">${esc(v.whatsapp)}</a>` : ''}${diasViaje !== null && diasViaje >= 0 ? ` · <b>viaja en ${diasViaje} día${diasViaje === 1 ? '' : 's'}</b>` : ''}</div>
          ${(() => { const et = (() => { try { return JSON.parse(v.etiquetas || '[]'); } catch (e) { return []; } })(); const bits = [v.grupo_nombre && `Grupo <b>${esc(v.grupo_nombre)}</b>${v.grupo_encargado ? ' (encargado ' + esc(v.grupo_encargado) + ')' : ''}`, v.asesor && 'Asesor ' + esc(v.asesor), !esOp() && v.intermediario && `Lo trajo ${esc(v.intermediario)}${v.comision_pct ? ' · ' + v.comision_pct + '%' : ''}`].filter(Boolean); return bits.length || et.length ? `<div class="op-mut">${bits.join(' · ')} ${et.map((t) => `<span class="op-chip">${esc(t)}</span>`).join(' ')}</div>` : ''; })()}
          ${f.saldo_cliente > 0 ? `<div class="op-aviso ok">El cliente tiene ${money(f.saldo_cliente)} a favor: úsalo en Cobros con el medio "Saldo a favor".</div>` : ''}
          ${f.padre ? `<div class="op-mut">Complementaria de <a href="#/op/venta/${f.padre.id}">${esc(f.padre.producto_nombre)}</a></div>` : ''}
          ${f.complementarias.length ? `<div class="op-mut">Agregados: ${f.complementarias.map((c) => `<a href="#/op/venta/${c.id}">${esc(c.producto_nombre)}</a>`).join(', ')}</div>` : ''}
          ${v.reprogramada_json ? `<div class="op-aviso">Reprogramada: ${JSON.parse(v.reprogramada_json).map((r) => `${fc(r.antes_inicio)} → ${fc(r.ahora_inicio)}`).join(' · ')}</div>` : ''}
          ${v.cliente_corregir && !v.cliente_confirmo_en ? `<div class="op-aviso rojo">El cliente pidió corregir: ${esc(v.cliente_corregir)}</div>` : ''}</div>
        <div class="op-acc">${esOp() ? '' : adm ? '<button class="btn btn-sm btn-primary" id="op-ir-chat">Ir al chat</button><button class="btn btn-sm btn-ghost" id="op-vmas" aria-haspopup="menu">Más ▾</button>' : `<button class="btn btn-sm btn-primary" id="op-ir-chat" title="Abre el chat del cliente en la pestaña WhatsApp">Ir al chat</button><button class="btn btn-sm btn-ghost" id="op-editar">Editar datos</button><button class="btn btn-sm btn-ghost" id="op-tarea-v">+ Tarea</button>${v.estado !== 'cancelada' ? '<button class="btn btn-sm btn-ghost" id="op-compl">+ Agregar servicios (venta aparte)</button>' : ''}${rol() === 'admin' || rol() === 'cliente' ? '<button class="btn btn-sm btn-ghost rojo" id="op-borrar-v">Borrar venta</button>' : ''}`}</div></div>
        ${adm && !enOperar ? '' : f.que_sigue.faltan.length ? `<div class="op-faltan"><b>Faltan ${f.que_sigue.faltan.length} cosa${f.que_sigue.faltan.length === 1 ? '' : 's'}:</b> ${f.que_sigue.faltan.map((x) => `<button class="op-qs ${x.tipo} ${x.urgente ? 'urg' : ''}" data-ir="${{ cobrar: 'cobros', reservas: 'servicios', viajeros: 'viajeros', confirmacion: 'documentos', documentos: 'documentos', resena: 'documentos' }[x.tipo] || 'guia'}">${esc(x.texto)}</button>`).join(' ')}</div>` : (v.estado !== 'cancelada' ? '<div class="op-faltan ok">Todo al día ✓</div>' : '')}
      </div>
      <div class="op-subtabs">${pestanas.map(([k, n, ya]) => `<a href="#/op/venta/${v.id}/${k}" aria-current="${ya}">${n}</a>`).join('')}</div>
      ${enOperar ? `<div class="cv-vswitch op-ajsw" id="op-operar">${operar.map(([k, n]) => `<button type="button" data-ir="${k}" aria-current="${k === ruta.sub}">${n}</button>`).join('')}</div>` : ''}
      <div id="op-sub"></div></div>`;
    b.querySelectorAll('[data-ir]').forEach((x) => { x.onclick = () => ir(`venta/${v.id}/${x.dataset.ir}`); });
    const be = b.querySelector('#op-editar'); if (be) be.onclick = () => editarDatos(v);
    const bch = b.querySelector('#op-ir-chat'); if (bch) bch.onclick = () => window.irAlChatDeVenta(v.id, bch);
    const bt = b.querySelector('#op-tarea-v'); if (bt) bt.onclick = () => nuevaTarea(v.id);
    const bc = b.querySelector('#op-compl'); if (bc) bc.onclick = () => complementaria(v);
    const bb = b.querySelector('#op-borrar-v'); if (bb) bb.onclick = () => borrarVenta(v, f);
    const bm = b.querySelector('#op-vmas');
    if (bm) bm.onclick = () => menu(bm, [['Editar datos', () => editarDatos(v)], ['Crear tarea', () => nuevaTarea(v.id)], ...(v.estado !== 'cancelada' ? [['Agregar servicios (venta aparte)', () => complementaria(v)]] : []), ['Borrar venta', () => borrarVenta(v, f), 'rojo']]);
    const s = b.querySelector('#op-sub');
    // Conversación: el hilo de este viaje en el chat del equipo (lo ven también guías y choferes; nunca lleva montos).
    if (ruta.sub === 'equipo' && window.equipo) { s.style.maxWidth = '760px'; window.equipo.montar(s, 'venta', v.id); return; }
    s.style.maxWidth = '';
    ({ resumen: subResumen, guia: subGuia, servicios: subServicios, viajeros: subViajeros, cobros: subCobros, documentos: subDocumentos, historial: subHistorial }[ruta.sub] || subGuia)(s, f);
  }
  const recargar = (f) => { fichaActual = f; vistaVenta(document.getElementById('op-body'), false); };
  async function borrarVenta(v, f) {
    const nombre = (v.nombre || '').trim(); const cobrado = f.plata ? f.plata.pagado : 0;
    const o = await modal('Borrar la venta para siempre', `<p>Se borran la venta, ${cobrado > 0 ? `sus pagos (<b>${money(cobrado)}</b> cobrados), ` : ''}sus servicios, viajeros y archivos. No se puede deshacer.</p>
      ${campo(`Para confirmar, escribe: ${nombre}`, inp('confirmar', '', 'required autocomplete="off"'))}`, {
      ok: 'Borrar venta',
      alAbrir: (d) => { const i = d.querySelector('[name="confirmar"]'); const ver = () => i.setCustomValidity(i.value.trim().toLowerCase() === nombre.toLowerCase() ? '' : 'El nombre no coincide'); i.oninput = ver; ver(); },
    });
    if (!o) return;
    try { await api('ventas/' + v.id, { method: 'DELETE', body: { confirmar: o.confirmar } }); fichaActual = null; aviso('Venta borrada'); ir('ventas'); } catch (e) { falla(e); }
  }
  async function editarDatos(v) {
    const o = await modal('Editar datos de la venta', `
      ${campo('Cliente', inp('nombre', v.nombre))}<div class="op-2">${campo('WhatsApp', inp('whatsapp', v.whatsapp || ''))}${campo('Email', inp('email', v.email || ''))}</div>
      ${campo('Nombre del viaje', inp('producto_nombre', v.producto_nombre))}
      <div class="op-2">${campo('Salida', inp('fecha_inicio', v.fecha_inicio, 'type="date"'))}${campo('Regreso', inp('fecha_fin', v.fecha_fin || '', 'type="date"'))}</div>
      <label class="op-check"><input type="checkbox" name="correr_servicios" checked> Si cambian las fechas, correr también los servicios los mismos días</label>
      <div class="op-2">${campo('Adultos', inp('adultos', v.adultos, 'type="number" min="1"'))}${campo('Menores', inp('menores', v.menores, 'type="number" min="0"'))}</div>
      <div class="op-2">${campo('Total del viaje (USD)', inp('total', deCent(v.total_centavos)))}${campo('Encargado operativo', sel('operativo', [''].concat(cfg.equipo || [], cfg.guias || []), v.operativo || ''))}</div>
      <div class="op-3">${campo('Infantes (0-2)', inp('infantes', v.infantes || 0, 'type="number" min="0"'))}${campo('Asesor', sel('asesor', [''].concat(cfg.equipo || []), v.asesor || ''))}${campo('Colaboradores (coma)', inp('colaboradores', (() => { try { return JSON.parse(v.colaboradores || '[]').join(', '); } catch (e) { return ''; } })()))}</div>
      <div class="op-2">${campo('Grupo (nombre)', inp('grupo_nombre', v.grupo_nombre || '', 'placeholder="Promo 2026 Colegio X"'))}${campo('Encargado del grupo', inp('grupo_encargado', v.grupo_encargado || ''))}</div>
      ${campo('Etiquetas (separadas por coma)', inp('etiquetas', (() => { try { return JSON.parse(v.etiquetas || '[]').join(', '); } catch (e) { return ''; } })(), `list="op-dl-et" placeholder="luna de miel, corporativo…"`))}<datalist id="op-dl-et">${(cfg.etiquetas || []).map((t) => `<option>${esc(t)}</option>`).join('')}</datalist>
      <div class="op-3">${campo('Lo trajo (intermediario)', inp('intermediario', v.intermediario || ''))}${campo('Comisión %', inp('comision_pct', v.comision_pct ?? '', 'type="number" min="0" max="50" step="0.5"'))}<label class="op-check"><input type="checkbox" name="comision_pagada" ${v.comision_pagada_en ? 'checked' : ''}> Comisión pagada</label></div>
      <div class="op-2">${campo('Cliente del CRM (#)', inp('lead_id', v.lead_id || '', 'type="number" min="1"'), 'Para corregir a quién pertenece la venta. El número sale en Clientes.')}<label class="op-check"><input type="checkbox" name="copiar_contacto"> Copiar nombre y contacto de ese cliente</label></div>
      ${campo('Notas internas', `<textarea name="notas_internas" rows="3">${esc(v.notas_internas || '')}</textarea>`)}
      <label class="op-check"><input type="checkbox" name="ocultar_montos" ${v.ocultar_montos ? 'checked' : ''}> Ocultar montos en el link del cliente (regalo o corporativo)</label>`, { ancho: 680 });
    if (!o) return;
    const body = { ...o, total_centavos: aCent(o.total) };
    delete body.total;
    if (body.fecha_inicio === v.fecha_inicio && (body.fecha_fin || null) === (v.fecha_fin || null)) { delete body.fecha_inicio; delete body.fecha_fin; }
    if (body.total_centavos === v.total_centavos) delete body.total_centavos;
    if (String(body.lead_id || '') === String(v.lead_id || '')) { delete body.lead_id; delete body.copiar_contacto; }
    if (!!v.comision_pagada_en === !!body.comision_pagada) delete body.comision_pagada;
    try { recargar(await api('ventas/' + v.id, { method: 'PATCH', body })); aviso('Guardado'); } catch (e) { falla(e); }
  }
  async function complementaria(v) {
    const o = await modal('Agregar servicios después de vender', `<p class="op-mut">Se crea una venta aparte, vinculada a esta: tiene sus propios pagos y el cliente la ve junto en su link.</p>
      ${campo('Qué se agrega', inp('producto_nombre', '', 'placeholder="Ej: Montaña de Colores + Humantay" required'))}${campo('Total (USD)', inp('total', '', 'required'))}`, { ok: 'Crear' });
    if (!o) return;
    try { const f = await api(`ventas/${v.id}/complementaria`, { body: { producto_nombre: o.producto_nombre, total_centavos: aCent(o.total) } }); ir('venta/' + f.venta.id + '/servicios'); } catch (e) { falla(e); }
  }

  // ----- Resumen (solo el dueño): plata, su ganancia y qué compró -----
  async function subResumen(s, f) {
    const v = f.venta; const p = f.plata; const pax = v.adultos + v.menores;
    const g = (await api('ganancias')).ventas.find((x) => x.id === v.id);
    if (!s.isConnected) return;
    const k = (t, val, sub, boton) => `<div class="op-kpi"><small>${t}</small><b>${val}</b><small>${sub}</small>${boton || ''}</div>`;
    const xs = f.servicios.filter((x) => x.estado !== 'cancelado' && !x.del_pasajero);
    s.innerHTML = `<div class="op-grid op-grid3">
        ${k('Total', money(p.total, v.moneda), `${pax} ${pax === 1 ? 'pasajero' : 'pasajeros'}`)}
        ${k('Cobrado', money(p.pagado, v.moneda), p.saldo > 0 ? `falta cobrar ${money(p.saldo, v.moneda)}` : 'no falta nada', `<a class="btn btn-sm btn-ghost" href="#/op/venta/${encodeURIComponent(v.id)}/cobros">${p.saldo > 0 ? 'Registrar pago' : 'Ver pagos'}</a>`)}
        ${g ? k('Mi ganancia', g.ganancia_cent === null ? 'Sin cargar' : money(g.ganancia_cent), g.general_cent === null ? 'el 50 % de la ganancia general' : `ganancia general ${money(g.general_cent)}`, `<a class="btn btn-sm btn-ghost" href="#/op/mi-parte${g.servicios_n ? '/' + encodeURIComponent(v.id) : ''}">${g.servicios_n ? 'Ver Excel' : 'Cargarla'}</a>`) : k('Mi ganancia', '—', v.estado === 'cancelada' ? 'la venta está cancelada' : 'todavía no tiene pagos')}</div>
      <div class="op-card"><div class="op-card-h"><b>Qué compró</b></div>${xs.length ? `<table class="op-tabla"><thead><tr><th>Fecha</th><th>Servicio</th><th class="n">Precio</th></tr></thead><tbody>${xs.map((x) => `<tr><td>${fc(x.fecha)}</td><td>${esc(x.descripcion)}</td><td class="n">${x.venta_cent ? money(x.venta_cent) : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="op-vacio">No hay servicios cargados.</div>'}</div>`;
  }

  // ----- Guía: 8 pasos -----
  function subGuia(s, f) {
    const v = f.venta; const p = f.plata || { pagado: 0, total: 0, saldo: 0 };
    const pax = v.adultos + v.menores;
    const completos = f.viajeros.filter((w) => w.nombre_completo && w.doc_numero && w.fecha_nacimiento && w.nacionalidad).length;
    const noConf = f.servicios.filter((x) => !x.del_pasajero && (x.estado === 'pendiente' || x.estado === 'reservado')).length;
    const hoy = hoyISO(); const fin = v.fecha_fin || v.fecha_inicio;
    const pasos = [
      ['Cobrar la seña', esOp() ? null : p.pagado >= (v.sena_centavos || 0) && p.pagado > 0, esOp() ? 'Lo ve el equipo de ventas' : `${money(p.pagado)} de ${money(p.total)}`, esOp() ? null : ['Registrar pago', () => ir(`venta/${v.id}/cobros`)]],
      ['Datos de los viajeros', completos >= pax, `${completos} de ${pax} completos (pasaporte para tren y Machu Picchu)`, ['Cargar viajeros', () => ir(`venta/${v.id}/viajeros`)]],
      ['Enviar la confirmación al cliente', v.link_etapa !== 'propuesta', v.link_etapa === 'propuesta' ? 'El link todavía muestra la propuesta' : 'El link muestra ' + (v.link_etapa === 'viaje' ? 'el Travel Book' : 'la Confirmación'), esOp() ? null : ['Abrir link del cliente', () => ir(`venta/${v.id}/documentos`)]],
      ['El cliente confirma sus datos', !!v.cliente_confirmo_en, v.cliente_confirmo_en ? 'Confirmó el ' + fc(v.cliente_confirmo_en) : 'Lo hace desde su link con un botón', null],
      ['Comprar y confirmar las reservas', f.servicios.length > 0 && noConf === 0, f.servicios.length ? (noConf ? `Faltan ${noConf} de ${f.servicios.length}` : 'Todas confirmadas') : 'No hay servicios cargados', ['Ir a servicios', () => ir(`venta/${v.id}/servicios`)]],
      ['Enviar el Travel Book', !!v.travel_enviado_en, v.travel_enviado_en ? 'Enviado el ' + fc(v.travel_enviado_en) : v.travel_activo_en ? 'Activo, falta avisar al cliente' : 'Se activa cuando todo está confirmado', esOp() ? null : ['Documentos', () => ir(`venta/${v.id}/documentos`)]],
      ['Cerrar el viaje y pedir la reseña', v.estado === 'finalizada', v.estado === 'finalizada' ? 'Viaje finalizado' : 'Cuando el cliente vuelve', !esOp() && v.estado !== 'finalizada' && v.estado !== 'cancelada' && fin && fin < hoy ? ['Pasar a Finalizada', async () => { try { recargar(await api(`ventas/${v.id}/estado`, { body: { estado: 'finalizada' } })); } catch (e) { falla(e); } }] : null],
    ];
    const actual = pasos.findIndex((x) => x[1] === false);
    s.innerHTML = `<ol class="op-guia">${pasos.map(([t, ok, det, acc], i) => `<li class="${ok ? 'ok' : i === actual ? 'act' : ''}"><div><b>${i + 1} · ${t}</b><small>${esc(det)}</small></div>${acc ? `<button class="btn btn-sm ${i === actual ? 'btn-primary' : 'btn-ghost'}" data-p="${i}">${acc[0]}</button>` : ''}</li>`).join('')}</ol>`;
    s.querySelectorAll('[data-p]').forEach((x) => { x.onclick = pasos[x.dataset.p][3][1]; });
  }

  // ----- Servicios -----
  function subServicios(s, f) {
    const v = f.venta;
    const filas = f.servicios.map((x) => `<tr class="${x.estado}"><td>${fc(x.fecha)}${x.tipo === 'hotel' && x.fecha_fin ? ' → ' + fc(x.fecha_fin) : ''}<br><input class="op-hora-in" data-sid="${x.id}" data-k="hora" value="${esc(x.hora || '')}" placeholder="hh:mm" size="5"></td>
      <td>${ICON[x.tipo] || ''} <b>${esc(x.descripcion)}</b>${x.detalle ? `<br><small class="op-mut">${esc(x.detalle)}</small>` : ''}${x.del_pasajero ? ' <span class="op-chip">lo compró el pasajero</span>' : ''}${x.nota ? `<br><small class="op-mut">📝 ${esc(x.nota)}</small>` : ''}</td>
      <td>${esc(x.proveedor_nombre || '')}</td>
      <td><select data-sid="${x.id}" data-k="estado" class="op-est-sel ${x.estado}">${Object.entries(EST_SERV).map(([k, n]) => `<option value="${k}"${k === x.estado ? ' selected' : ''}>${n}</option>`).join('')}</select><br><input data-sid="${x.id}" data-k="codigo" value="${esc(x.codigo || '')}" placeholder="código" size="10"></td>
      <td><button class="btn btn-sm btn-ghost" data-ed="${x.id}">Editar</button></td></tr>`).join('');
    s.innerHTML = `<div class="op-hdr"><h3>Servicios y reservas</h3><div class="op-acc">${esOp() ? '' : '<button class="btn btn-sm btn-ghost" id="op-vuelo">+ Vuelo del pasajero</button><button class="btn btn-sm btn-primary" id="op-add-s">+ Servicio</button>'}</div></div>
      <p class="op-mut">Cada servicio pasa de Pendiente (no se pidió) a Reservado (se pidió) a Confirmado (el proveedor confirmó, con código). Se guarda solo al cambiar.</p>
      ${f.servicios.length ? `<div class="op-tabla-w"><table class="op-tabla op-serv"><thead><tr><th>Fecha / hora</th><th>Servicio</th><th>Proveedor</th><th>Estado / código</th><th></th></tr></thead><tbody>${filas}</tbody></table></div>` : '<div class="ag-empty">No hay servicios cargados.</div>'}`;
    s.querySelectorAll('[data-sid]').forEach((x) => {
      x.onchange = async () => {
        try { recargar(await api('servicios/' + x.dataset.sid, { method: 'PATCH', body: { [x.dataset.k]: x.value } })); aviso('Guardado'); } catch (e) { falla(e); }
      };
    });
    s.querySelectorAll('[data-ed]').forEach((x) => { x.onclick = () => editarServicio(f, f.servicios.find((z) => z.id === Number(x.dataset.ed))); });
    const ba = s.querySelector('#op-add-s'); if (ba) ba.onclick = () => editarServicio(f, null);
    const bv = s.querySelector('#op-vuelo'); if (bv) bv.onclick = () => editarServicio(f, null, true);
  }
  async function editarServicio(f, x, vueloPasajero) {
    const v = f.venta; x = x || { tipo: vueloPasajero ? 'vuelo' : 'tour', estado: vueloPasajero ? 'confirmado' : 'pendiente', fecha: v.fecha_inicio, del_pasajero: vueloPasajero ? 1 : 0, pasajeros: v.adultos + v.menores };
    const o = await modal(x.id ? 'Editar servicio' : vueloPasajero ? 'Vuelo que compró el pasajero' : 'Nuevo servicio', `
      <div class="op-2">${campo('Tipo', sel('tipo', Object.keys(ICON).map((k) => [k, `${ICON[k]} ${k}`]), x.tipo))}${campo('Estado', sel('estado', Object.entries(EST_SERV), x.estado))}</div>
      ${campo('Qué es', inp('descripcion', x.descripcion || '', 'required placeholder="Ej: Machu Picchu full day · Tren Vistadome"'))}
      ${campo('Detalle', inp('detalle', x.detalle || '', 'placeholder="Clase, coche y asiento, habitación, vuelo LA2204…"'))}
      <div class="op-3">${campo('Fecha', inp('fecha', x.fecha || '', 'type="date"'))}${campo('Hora', inp('hora', x.hora || '', 'type="time"'))}${campo(x.tipo === 'hotel' ? 'Check-out' : 'Hasta', inp('fecha_fin', x.fecha_fin || '', 'type="date"'))}</div>
      ${campo('Código de reserva', inp('codigo', x.codigo || ''))}
      ${campo('Nota', inp('nota', x.nota || ''))}
      <label class="op-check"><input type="checkbox" name="del_pasajero" ${x.del_pasajero ? 'checked' : ''}> Lo compró el pasajero (sale en su itinerario, no suma)</label>
      ${x.id && !esOp() ? '<label class="op-check rojo"><input type="checkbox" name="_borrar"> Quitar este servicio</label>' : ''}`);
    if (!o) return;
    try {
      if (o._borrar) { recargar(await api('servicios/' + x.id, { method: 'DELETE' })); return; }
      const body = { ...o }; delete body._borrar;
      if (esOp()) ['proveedor_id', 'costo_cent', 'pagar_antes', 'tipo', 'descripcion', 'fecha', 'fecha_fin', 'del_pasajero'].forEach((k) => { if (x.id) delete body[k]; });
      recargar(x.id ? await api('servicios/' + x.id, { method: 'PATCH', body }) : await api(`ventas/${v.id}/servicios`, { body }));
      aviso('Guardado');
    } catch (e) { falla(e); }
  }

  // ----- Viajeros -----
  function subViajeros(s, f) {
    const v = f.venta; const pax = v.adultos + v.menores;
    const ws = Array.from({ length: pax }, (_, i) => f.viajeros.find((w) => w.orden === i + 1) || { orden: i + 1, es_menor: i >= v.adultos ? 1 : 0 });
    const edad = (nac) => { if (!nac || !/^\d{4}/.test(nac)) return null; const h = new Date(v.fecha_inicio || hoyISO()); const n = new Date(nac); let e = h.getFullYear() - n.getFullYear(); if (h < new Date(h.getFullYear(), n.getMonth(), n.getDate())) e--; return e; };
    const avisoEdad = (w) => {
      const e = edad(w.fecha_nacimiento); if (e === null) return '';
      if (w.es_menor && e >= 12) return `<div class="op-aviso">Está como menor pero viaja con ${e} años: corresponde tarifa de adulto.</div>`;
      if (!w.es_menor && e < 12) return `<div class="op-aviso">Va como adulto y tiene ${e} años: revisa si va como menor.</div>`;
      if (v.fecha_fin) { const e2 = (() => { const h = new Date(v.fecha_fin); const n = new Date(w.fecha_nacimiento); let x = h.getFullYear() - n.getFullYear(); if (h < new Date(h.getFullYear(), n.getMonth(), n.getDate())) x--; return x; })(); if (w.es_menor && e < 12 && e2 >= 12) return '<div class="op-aviso">Cumple 12 antes del regreso: en el tren de vuelta pueden cobrarlo como adulto.</div>'; }
      return '';
    };
    s.innerHTML = `<div class="op-hdr"><h3>Viajeros${v.grupo_nombre ? ' · ' + esc(v.grupo_nombre) : ''}</h3><div class="op-acc"><button class="btn btn-sm btn-ghost" id="op-imp-v">Importar lista</button><button class="btn btn-sm btn-ghost" id="op-emitir">Datos para emitir (CSV)</button><button class="btn btn-sm btn-primary" id="op-gv">Guardar viajeros</button></div></div>
      <p class="op-mut">Nombre tal cual el pasaporte: así se compran el tren y la entrada a Machu Picchu. El documento y la fecha de nacimiento se guardan cifrados. Con "Leer con IA" subes la foto del pasaporte y se llena solo; revisa antes de guardar.</p>
      ${ws.map((w) => `<div class="op-card op-viajero" data-o="${w.orden}"><div class="op-card-h"><b>Viajero ${w.orden}${w.orden === 1 ? ' (titular)' : ''}</b><label class="btn btn-sm btn-ghost">Leer pasaporte con IA<input type="file" accept="image/*,application/pdf" data-ia="${w.orden}" hidden></label></div>
        <div class="op-3">${campo('Nombre completo', inp('nombre_completo', w.nombre_completo || ''))}${campo('Nacionalidad', inp('nacionalidad', w.nacionalidad || ''))}${campo('Sexo', sel('sexo', [['', '—'], ['F', 'F'], ['M', 'M'], ['X', 'X']], w.sexo || ''))}</div>
        <div class="op-3">${campo('Documento', sel('doc_tipo', [['pasaporte', 'Pasaporte'], ['dni', 'DNI'], ['ce', 'Carné de extranjería'], ['otro', 'Otro']], w.doc_tipo || 'pasaporte'))}${campo('Número', inp('doc_numero', w.doc_numero || ''))}${campo('Nacimiento', inp('fecha_nacimiento', w.fecha_nacimiento || '', 'type="date"'))}</div>
        <div class="op-3">${campo('Tipo de pasajero', sel('tipo_pax', [['adulto', 'Adulto'], ['nino', 'Niño'], ['infante', 'Infante (0-2)'], ['liberado', 'Liberado (no paga)']], w.tipo_pax || (w.es_menor ? 'nino' : 'adulto')))}${campo('Teléfono', inp('telefono', w.telefono || ''))}${campo('Email', inp('email', w.email || ''))}</div>
        ${campo('Notas (alergias, dieta, millas, talla de bici…)', inp('notas', w.notas || ''))}${avisoEdad(w)}</div>`).join('')}`;
    s.querySelectorAll('[data-ia]').forEach((x) => {
      x.onchange = async () => {
        const card = s.querySelector(`.op-viajero[data-o="${x.dataset.ia}"]`);
        try {
          aviso('Leyendo el documento…');
          const a = await leerArchivo(x.files[0], 1600);
          const d = await api('ia/pasaporte', { body: a });
          if (!d.legible) return aviso('No se pudo leer: prueba con una foto más nítida', true);
          ['nombre_completo', 'nacionalidad', 'doc_numero', 'fecha_nacimiento', 'sexo', 'doc_tipo'].forEach((k) => { if (d[k]) { const el = card.querySelector(`[name="${k}"]`); if (el) el.value = d[k]; } });
          if (d.vence && d.vence < sumarDias(v.fecha_inicio || hoyISO(), 180)) aviso(`Ojo: el documento vence el ${fc(d.vence)} (menos de 6 meses después de viajar)`, true);
          else aviso('Listo: revisa y guarda');
          if (await preguntar('¿Guardar también la foto del documento en los archivos de la venta (identidad)?')) await api(`ventas/${v.id}/archivos`, { body: { ...a, categoria: 'identidad', tipo: d.doc_tipo || 'pasaporte', viajero_orden: Number(x.dataset.ia), vence: d.vence } });
        } catch (e) { falla(e); }
      };
    });
    s.querySelector('#op-emitir').onclick = () => {
      const cols = ['orden', 'nombre_completo', 'nacionalidad', 'doc_tipo', 'doc_numero', 'fecha_nacimiento', 'sexo', 'tipo_pax', 'telefono', 'email', 'notas'];
      const linea = (r) => cols.map((c) => { const x = String(r[c] ?? ''); return /[;"\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; }).join(';');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + [cols.join(';')].concat(f.viajeros.map(linea)).join('\r\n')], { type: 'text/csv' }));
      a.download = `pasajeros-${v.numero || v.id.slice(0, 8)}.csv`; a.click();
    };
    s.querySelector('#op-imp-v').onclick = async () => {
      const o = await modal('Importar lista de pasajeros', `<p class="op-mut">Pega la lista desde Excel o Google Sheets: una fila por pasajero con <b>nombre; nacionalidad; documento; nacimiento (AAAA-MM-DD o DD/MM/AAAA); sexo</b>. Se agregan después de los que ya hay y, si son más que los pasajeros de la venta, sube la cantidad.</p><textarea name="lista" rows="10" placeholder="ANA PEREZ; Argentina; AAB123456; 1990-07-21; F"></textarea>`, { ok: 'Importar' });
      if (!o || !o.lista.trim()) return;
      const fecha = (t) => { t = String(t || '').trim(); const m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : t; };
      const filas = o.lista.split(/\r?\n/).map((l) => l.split(/\t|;/).map((x) => x.trim())).filter((c) => c[0]);
      const desde = Math.max(0, ...f.viajeros.filter((w) => w.nombre_completo).map((w) => w.orden));
      const viajeros = filas.map((c, i) => ({ orden: desde + i + 1, nombre_completo: c[0], nacionalidad: c[1] || '', doc_tipo: 'pasaporte', doc_numero: c[2] || '', fecha_nacimiento: fecha(c[3]), sexo: (c[4] || '').toUpperCase().slice(0, 1) }));
      try {
        const total = desde + viajeros.length;
        if (total > pax) await api('ventas/' + v.id, { method: 'PATCH', body: { adultos: total - v.menores, menores: v.menores } });
        recargar(await api(`ventas/${v.id}/viajeros`, { body: { viajeros } })); aviso(`${viajeros.length} pasajeros importados`);
      } catch (e) { falla(e); }
    };
    s.querySelector('#op-gv').onclick = async () => {
      const viajeros = [...s.querySelectorAll('.op-viajero')].map((c) => { const o = { orden: Number(c.dataset.o) }; c.querySelectorAll('[name]').forEach((x) => { o[x.name] = x.type === 'checkbox' ? x.checked : x.value; }); return o; });
      try { recargar(await api(`ventas/${v.id}/viajeros`, { body: { viajeros } })); aviso('Viajeros guardados'); } catch (e) { falla(e); }
    };
  }

  // ----- Cobros -----
  function subCobros(s, f) {
    const v = f.venta; const p = f.plata;
    const pct = p.total ? Math.min(100, Math.round(p.pagado / p.total * 100)) : 0;
    s.innerHTML = `<div class="op-grid op-grid2"><div class="op-card"><div class="op-card-h"><b>Cómo cobras</b></div>
        <div class="op-3">${campo('Modalidad', sel('modalidad', [['sena_saldo', 'Seña + saldo'], ['total', 'Pago total'], ['cuotas', 'En cuotas']], v.modalidad))}${campo('Seña %', inp('sena_pct', v.sena_pct, 'type="number" min="0" max="100"'))}${campo('Saldo hasta', inp('saldo_limite', v.saldo_limite || '', 'type="date"'))}</div>
        ${campo('¿El total incluye recargo por tarjeta?', sel('con_tarjeta', [['', 'Sin marcar'], ['si', `Sí, ya incluye el ${v.recargo_tarjeta_pct || cfg.recargo_tarjeta_pct}%`], ['no', 'No']], v.recargo_tarjeta_pct == null ? '' : v.recargo_tarjeta_pct > 0 ? 'si' : 'no'))}
        ${v.modalidad === 'cuotas' ? `<table class="op-tabla"><thead><tr><th>#</th><th>Fecha</th><th class="n">Monto</th></tr></thead><tbody>${f.cuotas.map((c) => `<tr class="${c.fecha < hoyISO() ? 'pasada' : ''}"><td>${c.n === 0 ? 'Inicial' : c.n}</td><td>${fc(c.fecha)}</td><td class="n">${money(c.monto_centavos)}</td></tr>`).join('')}</tbody></table><button class="btn btn-sm btn-ghost" id="op-cuotas">Editar cuotas</button>` : ''}
        <button class="btn btn-sm btn-ghost" id="op-guardar-mod">Guardar modalidad</button></div>
      <div class="op-card"><div class="op-card-h"><b>Cuánto falta</b><span>${pct}%</span></div><div class="op-bar"><i style="width:${pct}%"></i></div>
        <table class="op-kv"><tr><td>Total${p.cargos ? ' (con cargos)' : ''}${v.recargo_tarjeta_pct > 0 ? ` · incluye ${v.recargo_tarjeta_pct}% por tarjeta` : ''}</td><td>${money(p.total)}</td></tr><tr><td>Seña (${v.sena_pct}%)</td><td>${money(v.sena_centavos)}</td></tr><tr><td>Pagado</td><td>${money(p.pagado)}</td></tr><tr class="fuerte"><td>Saldo</td><td>${money(p.saldo)}</td></tr>
        ${p.vencido ? `<tr class="rojo"><td>Vencido a hoy</td><td>${money(p.vencido)}</td></tr>` : ''}${p.proxima && p.proxima.monto > 0 ? `<tr><td>Próximo vencimiento</td><td>${fc(p.proxima.fecha)} · ${money(p.proxima.monto)}</td></tr>` : ''}</table>
        <div class="op-acc">${v.estado !== 'cancelada' ? '<button class="btn btn-sm btn-primary" id="op-pago">Registrar pago</button><button class="btn btn-sm btn-ghost" id="op-link-pago">Link de pago</button><button class="btn btn-sm btn-ghost" id="op-recordar">Recordar por WhatsApp</button>' : ''}<button class="btn btn-sm btn-ghost" id="op-estado-p">${p.saldo <= 0 && p.pagado > 0 ? 'Constancia de pago total' : 'Estado de pagos'}</button></div></div></div>
      <div class="op-card"><div class="op-card-h"><b>Pagos recibidos</b></div>
        ${f.pagos.length ? `<table class="op-tabla"><thead><tr><th>Recibo</th><th>Fecha</th><th>Medio</th><th>Operación</th><th class="n">Monto</th><th>Voucher</th><th>Revisado</th><th></th></tr></thead><tbody>${f.pagos.map((x) => `<tr class="${x.estado !== 'aprobado' ? 'anulado' : ''}"><td>${x.recibo_num ? 'R-' + String(x.recibo_num).padStart(5, '0') : '—'}</td><td>${fc(x.fecha_pago || x.creado_en)}</td><td>${esc(x.proveedor)}${x.cuenta ? '<br><small class="op-mut">' + esc(x.cuenta) + '</small>' : ''}</td><td>${esc(x.referencia || '')}${x.motivo_duplicado ? `<br><small class="rojo">parecía repetido: ${esc(x.motivo_duplicado)}</small>` : ''}</td>
          <td class="n">${x.tipo === 'reembolso' ? '−' : ''}${money(x.monto_centavos, x.moneda)}${x.estado !== 'aprobado' || x.tipo === 'reembolso' ? '' : x.comision_pasarela_cent != null ? `<br><button class="op-pas" data-pas="${x.id}">pasarela ${money(x.comision_pasarela_cent)}</button>` : CON_PASARELA.test(x.proveedor) ? `<br><button class="op-pas falta" data-pas="${x.id}">anotar pasarela</button>` : ''}</td><td>${x.voucher_archivo_id ? `<a href="#" data-arch="${x.voucher_archivo_id}">ver</a>` : '—'}</td><td>${x.estado !== 'aprobado' ? 'anulado' : x.conforme_en ? '✓ ' + esc(x.conforme_por || '') : (rol() === 'admin' || rol() === 'cliente') ? `<button class="btn btn-sm btn-ghost" data-conf="${x.id}">Conforme</button>` : '—'}</td>
          <td>${x.estado === 'aprobado' ? `${x.tipo !== 'reembolso' ? `<button class="btn btn-sm btn-ghost" data-rec="${x.id}">Recibo</button>` : ''}<button class="btn btn-sm btn-ghost" data-anular="${x.id}">Anular</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="op-vacio">Todavía no hay pagos.</div>'}
        ${f.pagos.some((x) => x.viajero_orden) ? `<h4>Por pasajero</h4>${f.viajeros.map((w) => { const pg = f.pagos.filter((x) => x.estado === 'aprobado' && x.viajero_orden === w.orden).reduce((a, x) => a + (x.tipo === 'reembolso' ? -x.monto_centavos : x.monto_centavos), 0); const parte = Math.round(p.total / Math.max(1, f.viajeros.length)); return `<div class="op-fila"><span>${w.orden}. ${esc(w.nombre_completo || '')}</span><small>pagó ${money(pg)} de ${money(parte)} (parte igual)</small></div>`; }).join('')}` : ''}</div>
      <div class="op-grid op-grid2"><div class="op-card"><div class="op-card-h"><b>Cargos adicionales</b><button class="btn btn-sm btn-ghost" id="op-cargo">+ Cargo</button></div>
        ${f.cargos.length ? f.cargos.map((c) => `<div class="op-fila"><span>${esc(c.concepto)} · ${fc(c.fecha)}</span><small>${money(c.monto_centavos)} <button class="btn btn-sm btn-ghost" data-bcargo="${c.id}">Quitar</button></small></div>`).join('') : '<div class="op-vacio">Cambio de fecha, penalidad o algo que pidió después de vender: sube el total y el saldo.</div>'}</div>
      <div class="op-card"><div class="op-card-h"><b>Cancelación</b></div>${v.estado === 'cancelada' ? `<p>Cancelada${v.motivo_cancelacion ? ': ' + esc(v.motivo_cancelacion) : ''}. Retenido ${money(v.retenido_centavos)}. A devolver ${money(Math.max(0, p.pagado - v.retenido_centavos))} (regístralo como pago tipo reembolso o déjalo a favor del cliente).</p><button class="btn btn-sm btn-ghost" id="op-reemb">Registrar reembolso</button><button class="btn btn-sm btn-ghost" id="op-afavor">Dejar a favor del cliente</button>` : '<p class="op-mut">Si el viaje no se hace: queda por escrito cuánto se retiene y cuánto se devuelve.</p><button class="btn btn-sm btn-ghost rojo" id="op-cancelar">Cancelar la venta</button>'}</div></div>`;
    const val = (n) => s.querySelector(`[name="${n}"]`).value;
    s.querySelector('#op-guardar-mod').onclick = async () => {
      const body = { modalidad: val('modalidad'), sena_pct: val('sena_pct'), saldo_limite: val('saldo_limite'), con_tarjeta: val('con_tarjeta') };
      if (body.modalidad === 'cuotas' && !f.cuotas.length) { const n = prompt('¿En cuántas cuotas (además de la seña)?', '3'); if (!n) return; body.cuotas_n = Number(n); body.primera_cuota = prompt('Fecha de la primera cuota (AAAA-MM-DD)', sumarDias(hoyISO(), 30)) || sumarDias(hoyISO(), 30); }
      try { recargar(await api('ventas/' + v.id, { method: 'PATCH', body })); aviso('Guardado'); } catch (e) { falla(e); }
    };
    const bq = s.querySelector('#op-cuotas'); if (bq) bq.onclick = () => editarCuotas(f);
    const on = (id, fn) => { const x = s.querySelector(id); if (x) x.onclick = fn; };
    on('#op-pago', () => registrarPago(f));
    on('#op-reemb', () => registrarPago(f, 'reembolso'));
    on('#op-link-pago', () => linkDePago(f));
    on('#op-recordar', () => { const monto = p.vencido || (p.proxima && p.proxima.monto) || p.saldo; enviarWa(v, msg('cobro', { nombre: v.nombre.split(' ')[0], monto: money(monto), viaje: v.producto_nombre, fecha: p.proxima ? ' (vence el ' + fc(p.proxima.fecha) + ')' : '', link: f.link || '' }), 'cobro'); });
    on('#op-estado-p', () => docEstadoPagos(f));
    on('#op-cargo', async () => { const o = await modal('Cargo adicional', `${campo('Concepto (lo lee el cliente)', inp('concepto', '', 'required'))}<div class="op-2">${campo('Monto (USD)', inp('monto', '', 'required'))}${campo('Fecha', inp('fecha', hoyISO(), 'type="date"'))}</div>`); if (!o) return; try { recargar(await api(`ventas/${v.id}/cargos`, { body: { concepto: o.concepto, fecha: o.fecha, monto_centavos: aCent(o.monto) } })); } catch (e) { falla(e); } });
    on('#op-cancelar', async () => { const o = await modal('Cancelar la venta', `${campo('Motivo', inp('motivo', '', 'required'))}${campo('Retenido por Luna Llena (USD)', inp('retenido', '0'), `Pagado hasta hoy: ${money(p.pagado)}. Penalidades de proveedores + gestión.`)}${v.lead_id ? campo('De lo que queda, a favor del cliente para otro viaje (USD)', inp('a_saldo', '0'), 'El resto se devuelve como reembolso.') : '<p class="op-mut">Para dejarle saldo a favor, la venta tiene que estar unida a un cliente (Editar datos).</p>'}`, { ok: 'Cancelar venta' }); if (!o) return; try { recargar(await api(`ventas/${v.id}/cancelar`, { body: { motivo: o.motivo, retenido_centavos: aCent(o.retenido) || 0, a_saldo_centavos: aCent(o.a_saldo) || 0 } })); } catch (e) { falla(e); } });
    on('#op-afavor', async () => { const o = await modal('Dejar a favor del cliente', `${campo('Monto (USD)', inp('monto', deCent(Math.max(0, p.pagado - (v.retenido_centavos || 0))), 'required'))}${campo('Motivo', inp('motivo', 'Saldo de la cancelación'))}`); if (!o) return; try { recargar(await api(`ventas/${v.id}/saldo-favor`, { body: { monto_centavos: aCent(o.monto), motivo: o.motivo } })); aviso('Guardado a favor del cliente'); } catch (e) { falla(e); } });
    s.querySelectorAll('[data-bcargo]').forEach((x) => { x.onclick = async () => { try { recargar(await api('cargos/' + x.dataset.bcargo, { method: 'DELETE' })); } catch (e) { falla(e); } }; });
    s.querySelectorAll('[data-anular]').forEach((x) => { x.onclick = async () => { if (!await preguntar('¿Anular este pago? El recibo queda anulado y el saldo vuelve.')) return; try { recargar(await api(`pagos/${x.dataset.anular}/anular`, { body: {} })); } catch (e) { falla(e); } }; });
    s.querySelectorAll('[data-conf]').forEach((x) => { x.onclick = async () => { try { await api(`pagos/${x.dataset.conf}/conforme`, { body: {} }); recargar(await api('ventas/' + v.id)); } catch (e) { falla(e); } }; });
    s.querySelectorAll('[data-pas]').forEach((x) => { x.onclick = async () => { const g = f.pagos.find((z) => z.id === Number(x.dataset.pas)); const o = await modal('Lo que se quedó la pasarela', campo('Monto (US$)', inp('pas', deCent(g.comision_pasarela_cent), 'inputmode="decimal"'), `De un pago de ${money(g.monto_centavos, g.moneda)}. Si no cobró nada, pon 0.`)); if (!o) return; if (o.pas.trim() && aCent(o.pas) === null) return aviso('Escribe el monto como un número', true); try { recargar(await api('pagos/' + g.id, { method: 'PATCH', body: { comision_pasarela_cent: aCent(o.pas) } })); aviso('Guardado'); } catch (e) { falla(e); } }; });
    s.querySelectorAll('[data-rec]').forEach((x) => { x.onclick = () => docRecibo(f, f.pagos.find((z) => z.id === Number(x.dataset.rec))); });
    s.querySelectorAll('[data-arch]').forEach((x) => { x.onclick = (e) => { e.preventDefault(); abrirArchivo(x.dataset.arch); }; });
  }
  async function editarCuotas(f) {
    const filas = f.cuotas.map((c) => `<div class="op-3 op-cuota">${campo(c.n === 0 ? 'Inicial' : 'Cuota ' + c.n, inp('f' + c.n, c.fecha, 'type="date"'))}${campo('Monto (USD)', inp('m' + c.n, deCent(c.monto_centavos)))}<span></span></div>`).join('');
    const o = await modal('Cuotas', `<p class="op-mut">Escribe fecha y monto de cada una. Para rearmarlas en partes iguales usa "Modalidad: En cuotas" y guarda con otra cantidad.</p>${filas}
      <div class="op-3">${campo('Agregar cuota', inp('fnueva', '', 'type="date"'))}${campo('Monto', inp('mnueva', ''))}<span></span></div>`);
    if (!o) return;
    const cuotas = f.cuotas.map((c) => ({ fecha: o['f' + c.n], monto_centavos: aCent(o['m' + c.n]) })).filter((c) => c.monto_centavos > 0);
    if (o.fnueva && aCent(o.mnueva) > 0) cuotas.push({ fecha: o.fnueva, monto_centavos: aCent(o.mnueva) });
    const suma = cuotas.reduce((a, c) => a + c.monto_centavos, 0);
    if (suma !== f.plata.total && !await preguntar(`Las cuotas suman ${money(suma)} y el total es ${money(f.plata.total)}. ¿Guardar igual?`)) return;
    try { recargar(await api(`ventas/${f.venta.id}/cuotas`, { body: { cuotas } })); } catch (e) { falla(e); }
  }
  const CON_PASARELA = /tarjeta|\bpos\b|link|izipay|mercado|paypal|stripe|culqi|niubiz/i;   // igual que en op-finanzas.js
  async function registrarPago(f, tipo, alGuardar = recargar) {
    const v = f.venta; const p = f.plata;
    const sug = tipo === 'reembolso' ? Math.max(0, p.pagado - (v.retenido_centavos || 0)) : p.vencido || (p.pagado < v.sena_centavos ? v.sena_centavos - p.pagado : (p.proxima && p.proxima.monto) || p.saldo);
    const cuentas = (cfg.cuentas || []).map((c) => `${c.banco || c.nombre || ''} ${c.moneda || ''} ${c.numero || ''}`.trim());
    const cuerpo = `<div class="op-2">${campo('Tipo', sel('tipo', tipo === 'reembolso' ? [['reembolso', 'Reembolso']] : [['sena', 'Seña'], ['saldo', 'Saldo'], ['cuota', 'Cuota'], ['ajuste', 'Ajuste']], tipo || (p.pagado < v.sena_centavos ? 'sena' : 'saldo')))}${campo('Fecha del pago', inp('fecha_pago', hoyISO(), 'type="date"'))}</div>
      <div class="op-2">${campo('Monto (USD)', inp('monto', deCent(Math.max(0, sug)), 'required'))}${campo('Medio', sel('medio', (cfg.pasarelas || ['Transferencia']).concat(f.saldo_cliente > 0 && tipo !== 'reembolso' ? ['Saldo a favor'] : []), (cfg.pasarelas || [])[0]))}</div>
      <div class="op-2">${campo('N° de operación', inp('referencia', '', 'placeholder="Para cruzar con el banco"'))}${campo('Entró a la cuenta', sel('cuenta', [''].concat(cuentas), ''))}</div>
      ${tipo === 'reembolso' ? '' : campo('Lo que se quedó la pasarela (US$)', inp('pas', '', 'inputmode="decimal"'), 'Solo con tarjeta, link o PayPal. El cliente no lo ve. Si todavía no lo sabes, déjalo vacío y anótalo después.')}
      ${f.viajeros.length > 1 ? campo('Lo paga (opcional)', sel('viajero_orden', [['', 'Todo el grupo']].concat(f.viajeros.map((w) => [w.orden, `${w.orden}. ${w.nombre_completo || 'Viajero ' + w.orden}`])), '')) : ''}
      ${f.saldo_cliente > 0 ? `<div class="op-aviso ok">Tiene ${money(f.saldo_cliente)} a favor: elige el medio "Saldo a favor" para usarlo.</div>` : ''}
      ${campo('Voucher (foto o PDF)', '<input type="file" name="voucher" accept="image/*,application/pdf">', 'Si la misma foto o el mismo N° de operación ya se usó, te aviso.')}
      ${campo('Nota', inp('nota', ''))}`;
    const o = await modal(tipo === 'reembolso' ? 'Registrar reembolso' : 'Registrar pago', cuerpo);
    if (!o) return;
    if (o.pas && aCent(o.pas) === null) return aviso('Lo de la pasarela tiene que ser un número', true);
    const body = { comision_pasarela_cent: aCent(o.pas), tipo: o.tipo, fecha_pago: o.fecha_pago, monto_centavos: aCent(o.monto), medio: o.medio, referencia: o.referencia, cuenta: o.cuenta, nota: o.nota, viajero_orden: o.viajero_orden || null };
    try {
      if (o.voucher) body.voucher = await leerArchivo(o.voucher);
      alGuardar(await api(`ventas/${v.id}/pagos`, { body }));
      aviso('Pago registrado');
    } catch (e) {
      if (e.status === 409 && e.datos && e.datos.duplicados) {
        const txt = e.datos.duplicados.map((d) => `• Mismo ${d.por} que un pago de ${money(d.monto_centavos)} ${d.misma ? 'en esta misma venta' : 'de ' + d.nombre}`).join('\n');
        const motivo = prompt(`Ese pago parece repetido:\n${txt}\n\nSi de verdad es otro pago, escribe el motivo y se registra:`);
        if (motivo) { try { alGuardar(await api(`ventas/${v.id}/pagos`, { body: { ...body, motivo_duplicado: motivo } })); aviso('Pago registrado con motivo'); } catch (e2) { falla(e2); } }
        return;
      }
      falla(e);
    }
  }
  async function linkDePago(f) {
    const v = f.venta; const p = f.plata;
    const sug = p.vencido || (p.proxima && p.proxima.monto) || p.saldo;
    const o = await modal('Link de pago con tarjeta', `<p class="op-mut">Generas el link en tu pasarela (Izipay, Mercado Pago…), lo pegas y lo mandas. Cuando pague, registras el pago.</p>
      ${campo('Monto del link (USD)', inp('monto', deCent(sug), 'required'), 'El monto final, con el recargo ya incluido si lleva.')}
      ${campo('Link generado en la pasarela', inp('link', '', 'placeholder="https://…" required'))}`, { ok: 'Mandar por WhatsApp' });
    if (!o) return;
    enviarWa(v, msg('link_pago', { nombre: v.nombre.split(' ')[0], monto: money(aCent(o.monto) || 0), viaje: v.producto_nombre, link: o.link }), 'link_pago');
  }

  // ----- documentos imprimibles -----
  function docRecibo(f, x) {
    const v = f.venta;
    imprimir('Recibo', cabeceraDoc('Recibo de pago', `N° R-${String(x.recibo_num || 0).padStart(5, '0')} · ${fc(x.fecha_pago || x.creado_en)}`) +
      `<div class="box"><b>Recibimos de:</b> ${esc(v.nombre)}<br><b>Por:</b> ${esc(v.producto_nombre)} · ${fc(v.fecha_inicio)}${v.fecha_fin ? ' – ' + fc(v.fecha_fin) : ''} · Reserva ${v.id.slice(0, 8).toUpperCase()}</div>
      <table><tr><th>Concepto</th><th>Medio</th><th>Operación</th><th class="n">Monto</th></tr><tr><td>${{ sena: 'Seña', saldo: 'Pago a cuenta', ajuste: 'Ajuste' }[x.tipo] || 'Pago'}</td><td>${esc(x.proveedor)}</td><td>${esc((x.referencia || '').replace(/ #\w+$/, ''))}</td><td class="n">${money(x.monto_centavos, x.moneda)}</td></tr>
      ${x.recargo_centavos ? `<tr><td colspan="3">Recargo por pago con tarjeta (no se abona a la venta)</td><td class="n">${money(x.recargo_centavos)}</td></tr>` : ''}</table>
      <table style="margin-top:14px"><tr><td>Total del viaje</td><td class="n">${money(f.plata.total)}</td></tr><tr><td>Pagado a la fecha</td><td class="n">${money(f.plata.pagado)}</td></tr><tr class="tot"><td>Saldo</td><td class="n">${money(Math.max(0, f.plata.saldo))}</td></tr></table>
      <div class="pie">Este recibo no es un comprobante de pago electrónico SUNAT. Luna Llena Travel · ${esc((cfg.asistencia && cfg.asistencia.telefono) || '')}</div>`);
  }
  function docEstadoPagos(f) {
    const v = f.venta; const p = f.plata; const total = p.saldo <= 0 && p.pagado > 0;
    imprimir(total ? 'Constancia' : 'Estado de pagos', cabeceraDoc(total ? 'Constancia de pago total' : 'Estado de pagos', fc(hoyISO())) +
      `<div class="box"><b>Cliente:</b> ${esc(v.nombre)}<br><b>Viaje:</b> ${esc(v.producto_nombre)} · ${fc(v.fecha_inicio)}${v.fecha_fin ? ' – ' + fc(v.fecha_fin) : ''} · ${v.adultos + v.menores} pasajeros · Reserva ${v.id.slice(0, 8).toUpperCase()}</div>
      <table><tr><th>Fecha</th><th>Detalle</th><th class="n">Monto</th></tr><tr><td></td><td>Valor del viaje</td><td class="n">${money(v.total_centavos)}</td></tr>
      ${f.cargos.map((c) => `<tr><td>${fc(c.fecha)}</td><td>Cargo: ${esc(c.concepto)}</td><td class="n">${money(c.monto_centavos)}</td></tr>`).join('')}
      ${f.pagos.filter((x) => x.estado === 'aprobado').map((x) => `<tr><td>${fc(x.fecha_pago || x.creado_en)}</td><td>${x.tipo === 'reembolso' ? 'Reembolso' : 'Pago'} · ${esc(x.proveedor)}${x.recibo_num ? ' · R-' + String(x.recibo_num).padStart(5, '0') : ''}</td><td class="n">${x.tipo === 'reembolso' ? '' : '−'}${money(x.monto_centavos)}</td></tr>`).join('')}
      <tr class="tot"><td></td><td>${total ? 'Pagado al 100%' : 'Saldo pendiente'}</td><td class="n">${money(Math.max(0, p.saldo))}</td></tr></table>
      ${!total && (v.saldo_limite || p.proxima) ? `<p>Fecha límite: <b>${fc((p.proxima && p.proxima.fecha) || v.saldo_limite)}</b></p>` : ''}
      ${!total && (cfg.cuentas || []).length ? `<h2>Dónde pagar</h2>${cfg.cuentas.map((c) => `<div class="box">${esc(c.banco || c.nombre || '')} · ${esc(c.moneda || '')} · ${esc(c.numero || '')}${c.cci ? ' · CCI ' + esc(c.cci) : ''}${c.titular ? ' · ' + esc(c.titular) : ''}</div>`).join('')}` : ''}
      ${total ? '<p>Dejamos constancia de que el cliente pagó el total de su viaje. ¡Gracias por viajar con Luna Llena Travel!</p>' : ''}`);
  }
  async function abrirArchivo(id) {
    try {
      const r = await fetch('/api/op/archivos/' + id, { headers: { 'x-crm-token': token() } });
      if (!r.ok) throw new Error('No se pudo abrir');
      const url = URL.createObjectURL(await r.blob()); window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { falla(e); }
  }

  // ----- Documentos y link del cliente -----
  function subDocumentos(s, f) {
    const v = f.venta;
    const noConf = f.servicios.filter((x) => !x.del_pasajero && (x.estado === 'pendiente' || x.estado === 'reservado')).length;
    const etapaTxt = { propuesta: 'la propuesta', confirmacion: 'la Confirmación de reserva', viaje: 'el Travel Book' }[v.link_etapa] || v.link_etapa;
    const nombre = v.nombre.split(' ')[0];
    const cats = { viaje: 'Del viaje (los ve el cliente)', identidad: 'Identidad', pagos: 'Pagos', factura: 'Facturas', otros: 'Otros' };
    s.innerHTML = `${esOp() ? '' : `<div class="op-card"><div class="op-card-h"><b>Link del cliente</b><span class="op-chip">${esc(v.link_etapa)}</span></div>
        <p>Un solo link para todo el viaje. Hoy muestra <b>${etapaTxt}</b>${v.link_etapa === 'confirmacion' ? (v.cliente_confirmo_en ? ` · confirmó el ${fc(v.cliente_confirmo_en)} (v${v.cliente_confirmo_version})` : ' · el cliente todavía no confirmó') : ''}${v.travel_enviado_en ? ` · Travel Book enviado el ${fc(v.travel_enviado_en)}` : ''}.</p>
        ${f.link ? `<div class="op-link"><input readonly value="${esc(f.link)}"><button class="btn btn-sm btn-ghost" id="op-copiar">Copiar</button><a class="btn btn-sm btn-ghost" href="${esc(f.link)}" target="_blank" rel="noopener">Ver</a></div>` : '<p class="op-mut">Todavía no tiene link: pásala a Confirmación y se crea.</p>'}
        <div class="op-acc">
          ${v.link_etapa !== 'confirmacion' ? '<button class="btn btn-sm btn-ghost" data-l="confirmacion">Mostrar la Confirmación</button>' : '<button class="btn btn-sm btn-ghost" data-l="confirmacion">Actualizar (versión nueva)</button>'}
          ${v.link_etapa !== 'viaje' ? `<button class="btn btn-sm ${noConf ? 'btn-ghost' : 'btn-primary'}" data-l="viaje">Activar Travel Book${noConf ? ` (${noConf} en proceso)` : ''}</button>` : ''}
          ${v.propuesta_slug && v.link_etapa !== 'propuesta' ? '<button class="btn btn-sm btn-ghost" data-l="propuesta">Volver a la propuesta</button>' : ''}
          <button class="btn btn-sm btn-primary" id="op-enviar-link">Enviar por WhatsApp</button>${v.link_etapa === 'viaje' && !v.travel_enviado_en ? '<button class="btn btn-sm btn-ghost" data-l="enviado">Ya lo envié</button>' : ''}
        </div></div>`}
      <div class="op-grid op-grid2"><div class="op-card"><div class="op-card-h"><b>Para mandar o imprimir</b></div><div class="op-botonera">
        ${f.servicios.some((x) => x.tipo === 'hotel') ? '<button class="btn btn-sm btn-ghost" id="op-d-voucher">Voucher de hotel</button>' : ''}${esOp() ? '' : `<button class="btn btn-sm btn-ghost" id="op-d-pagos">Estado de pagos</button><button class="btn btn-sm btn-ghost" id="op-d-resena">Pedir reseña (WhatsApp)</button>${v.intermediario && v.comision_pct ? '<button class="btn btn-sm btn-ghost" id="op-d-comision">Recibo de comisión</button>' : ''}`}</div>
        ${v.resena_en ? `<div class="op-aviso ok">Reseña: ${'★'.repeat(v.resena_estrellas)} ${esc(v.resena_texto || '')}</div>` : ''}</div>
      ${esOp() ? '' : `<div class="op-card"><div class="op-card-h"><b>Factura o boleta emitida</b></div>${(() => { const fa = v.factura_json ? JSON.parse(v.factura_json) : null; return fa ? `<p>${esc(fa.tipo)} ${esc(fa.serie || '')}-${esc(fa.numero || '')} · ${fc(fa.fecha)}${fa.ruc ? ' · RUC ' + esc(fa.ruc) : ''} ${esc(fa.razon_social || '')}</p><button class="btn btn-sm btn-ghost" id="op-fact-q">Quitar anotación</button>` : '<p class="op-mut">Si emitiste una factura, anota cuál fue.</p><button class="btn btn-sm btn-ghost" id="op-fact">Anotar factura emitida</button>'; })()}
        ${v.comprobante_json ? (() => { const c = JSON.parse(v.comprobante_json); return `<p class="op-mut">Electrónica${c.sunat === true ? ' · aceptada por SUNAT' : c.sunat === false ? ' · <span class="rojo">SUNAT no la aceptó todavía</span>' : ''}${c.pdf ? ` · <a href="${esc(c.pdf)}" target="_blank" rel="noopener">PDF</a>` : ''}</p>`; })() : ''}</div>`}</div>
      <div class="op-card"><div class="op-card-h"><b>Archivos</b><button class="btn btn-sm btn-primary" id="op-subir">Subir archivo</button></div>
        <p class="op-mut">Tickets de tren, entradas a Machu Picchu, vouchers y boarding pass van en "Del viaje": el cliente los ve en su Travel Book.</p>
        ${Object.keys(cats).map((c) => { const xs = f.archivos.filter((a) => a.categoria === c); return xs.length ? `<h4>${cats[c]}</h4>${xs.map((a) => `<div class="op-fila"><span><a href="#" data-arch="${a.id}">${esc(a.tipo || a.nombre)}</a> <small class="op-mut">${esc(a.nombre)}${a.viajero_orden ? ' · viajero ' + a.viajero_orden : ' · todo el grupo'}${a.vence ? ' · vence ' + fc(a.vence) : ''}</small></span>${esOp() ? '' : `<small><button class="btn btn-sm btn-ghost" data-barch="${a.id}">Quitar</button></small>`}</div>`).join('')}` : ''; }).join('') || '<div class="op-vacio">Sin archivos.</div>'}</div>`;
    const on = (id, fn) => { const x = s.querySelector(id); if (x) x.onclick = fn; };
    s.querySelectorAll('[data-l]').forEach((x) => { x.onclick = async () => {
      if (x.dataset.l === 'viaje' && noConf && !await preguntar(`Hay ${noConf} reservas sin confirmar: el cliente las verá como "en proceso". ¿Activar igual?`)) return;
      try { recargar(await api(`ventas/${v.id}/link`, { body: { accion: x.dataset.l } })); aviso('Listo'); } catch (e) { falla(e); } }; });
    on('#op-copiar', () => { navigator.clipboard.writeText(f.link).then(() => aviso('Link copiado')); });
    on('#op-enviar-link', async () => {
      if (!f.link) return aviso('Primero pásala a Confirmación', true);
      const t = msg(v.link_etapa === 'viaje' ? 'travel' : 'confirmacion', { nombre, link: f.link, viaje: v.producto_nombre });
      await enviarWa(v, t, v.link_etapa === 'viaje' ? 'travel' : 'confirmacion');
      try { recargar(await api('ventas/' + v.id)); } catch (e) {}
    });
    on('#op-d-pagos', () => docEstadoPagos(f));
    on('#op-d-voucher', () => docVoucherHotel(f)); on('#op-d-comision', () => docComision(f));
    on('#op-d-resena', async () => {
      await enviarWa(v, msg('resena', { nombre, link: f.link || '', viaje: v.producto_nombre }), 'resena');
      try { recargar(await api('ventas/' + v.id)); } catch (e) {}
    });
    on('#op-fact', async () => { const o = await modal('Anotar comprobante emitido', `<div class="op-3">${campo('Tipo', sel('tipo', [['factura', 'Factura'], ['boleta', 'Boleta']], 'factura'))}${campo('Serie', inp('serie', '', 'placeholder="F001"'))}${campo('Número', inp('numero'))}</div><div class="op-3">${campo('Fecha', inp('fecha', hoyISO(), 'type="date"'))}${campo('RUC / DNI', inp('ruc'))}${campo('Razón social', inp('razon_social'))}</div>`); if (!o) return; try { recargar(await api('ventas/' + v.id, { method: 'PATCH', body: { factura: o } })); } catch (e) { falla(e); } });
    on('#op-fact-q', async () => { try { recargar(await api('ventas/' + v.id, { method: 'PATCH', body: { factura: null } })); } catch (e) { falla(e); } });
    on('#op-subir', async () => {
      const pax = v.adultos + v.menores;
      const o = await modal('Subir archivo', `<div class="op-2">${campo('Categoría', sel('categoria', esOp() ? [['viaje', 'Del viaje'], ['identidad', 'Identidad']] : [['viaje', 'Del viaje (lo ve el cliente)'], ['identidad', 'Identidad'], ['pagos', 'Pagos'], ['otros', 'Otros']], 'viaje'))}${campo('Qué es', sel('tipo', TIPOS_ARCHIVO.map(([t]) => t).filter((t) => !esOp() || ['viaje', 'identidad'].includes(categoriaDe(t))), 'Ticket de tren'))}</div>
        <div class="op-2">${campo('De quién', sel('viajero_orden', [['', 'Todo el grupo']].concat(Array.from({ length: pax }, (_, i) => [i + 1, `Viajero ${i + 1}${f.viajeros[i] && f.viajeros[i].nombre_completo ? ' · ' + f.viajeros[i].nombre_completo : ''}`])), ''))}${campo('Vence (pasaporte, visa, seguro)', inp('vence', '', 'type="date"'))}</div>
        ${campo('Archivo (foto o PDF, hasta 1,4 MB)', '<input type="file" name="archivo" accept="image/*,application/pdf" required>')}`, {
        alAbrir: (d) => { const t = d.querySelector('[name="tipo"]'); t.onchange = () => { d.querySelector('[name="categoria"]').value = categoriaDe(t.value); }; },
      });
      if (!o || !o.archivo) return;
      try { const a = await leerArchivo(o.archivo); recargar(await api(`ventas/${v.id}/archivos`, { body: { ...a, categoria: o.categoria, tipo: o.tipo, viajero_orden: o.viajero_orden, vence: o.vence } })); aviso('Subido'); } catch (e) { falla(e); }
    });
    s.querySelectorAll('[data-arch]').forEach((x) => { x.onclick = (e) => { e.preventDefault(); abrirArchivo(x.dataset.arch); }; });
    s.querySelectorAll('[data-barch]').forEach((x) => { x.onclick = async () => { if (!await preguntarBorrar('¿Quitar el archivo?')) return; try { await api('archivos/' + x.dataset.barch, { method: 'DELETE' }); recargar(await api('ventas/' + v.id)); } catch (e) { falla(e); } }; });
  }

  function subHistorial(s, f) {
    s.innerHTML = `<div class="op-card">${f.eventos.map((e) => `<div class="op-fila"><span>${esc(e.detalle || e.tipo)}</span><small>${new Date(e.creado_en).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' })} · ${esc(String(e.autor || '').replace('panel:', ''))}</small></div>`).join('') || '<div class="op-vacio">Sin movimientos.</div>'}</div>`;
  }

  // ---------- CLIENTES ----------
  const URL_PROP = (slug) => `https://luna-llena-propuestas.vercel.app/${encodeURIComponent(slug)}/`;
  // Solo quien tiene una venta sin cancelar (reservó y viaja). Los demás contactos están en Leads.
  async function vistaClientes(b) {
    b.innerHTML = `<div class="op-hdr"><h2>Clientes</h2><div class="op-acc"><input class="op-q" id="op-cq" placeholder="Buscar por nombre, WhatsApp o mail" value="${esc(estado.cliQ)}"><button class="btn btn-sm btn-ghost" id="op-dups">Posibles duplicados</button>${esEquipo() ? '<a class="btn btn-sm btn-ghost" id="op-exp-cli" href="#">Exportar</a>' : ''}</div></div>
      <p class="op-mut">Los que ya reservaron, con su viaje y su propuesta. El resto de los contactos está en Leads.</p>
      <div id="op-cl"><div class="ag-empty">Cargando…</div></div><div id="op-cumples"></div>`;
    const cargarLista = async () => {
      const l = await api('clientes?q=' + encodeURIComponent(estado.cliQ));
      const el = document.getElementById('op-cl'); if (!el) return;
      if (!l.length) { el.innerHTML = `<div class="ag-empty">${estado.cliQ ? 'Ningún cliente con reserva coincide con la búsqueda.' : 'Todavía no hay clientes con una reserva. Aparecen solos al crear la venta.'}</div>`; return; }
      el.innerHTML = `<div class="op-tabla-w"><table class="op-tabla op-cli"><thead><tr><th>Cliente</th><th>Viaje</th><th>Fechas</th><th>Propuesta</th><th>WhatsApp</th><th class="n">Comprado</th><th>Cumple</th><th></th></tr></thead><tbody>
        ${l.map((c) => `<tr><td>${c.id ? `<a href="#" data-ficha="${c.id}"><b>${esc(c.nombre)}</b></a>` : `<b>${esc(c.nombre)}</b>`}${c.estrellas ? ` <small>${'★'.repeat(c.estrellas)}</small>` : ''}${c.contacto_relacion ? `<br><small class="op-mut">${esc(c.contacto_relacion)} de #${c.contacto_de}</small>` : ''}</td>
          <td><a href="#/op/venta/${encodeURIComponent(c.viaje.id)}">${c.viaje.nro_ver ? `#${c.viaje.nro_ver} · ` : ''}${esc(c.viaje.producto_nombre)}</a><br><small class="op-mut">${esc(EST_VENTA[c.viaje.estado] || c.viaje.estado)}${c.ventas > 1 ? ` · ${c.ventas} viajes en total` : ''}</small></td>
          <td>${fc(c.viaje.fecha_inicio)}${c.viaje.fecha_fin && c.viaje.fecha_fin !== c.viaje.fecha_inicio ? ' – ' + fc(c.viaje.fecha_fin) : ''}</td>
          <td>${c.viaje.propuesta ? `<a target="_blank" rel="noopener" href="${URL_PROP(c.viaje.propuesta)}">Ver propuesta</a>` : '<span class="op-mut">Sin propuesta</span>'}</td>
          <td>${c.whatsapp ? `<a href="${waUrl(c.whatsapp, '')}" target="_blank" rel="noopener">${esc(c.whatsapp)}</a>` : ''}</td><td class="n">${money(c.comprado)}</td><td>${c.cumple ? c.cumple.split('-').reverse().join('/') : ''}</td><td>${c.id ? `<button class="btn btn-sm btn-ghost" data-ed="${c.id}">Editar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
      el.querySelectorAll('[data-ficha]').forEach((x) => { x.onclick = (e) => { e.preventDefault(); fichaCliente(Number(x.dataset.ficha)); }; });
      el.querySelectorAll('[data-ed]').forEach((x) => { x.onclick = async () => {
        const c = l.find((z) => z.id === Number(x.dataset.ed));
        const o = await modal(c.nombre, `${campo('Cumpleaños (MM-DD)', inp('cumple', c.cumple || '', 'placeholder="07-21"'))}<p class="op-mut">Cuando te escribe una persona y viaja otra: pon el número de cliente de quien escribe y qué es de quien viaja.</p><div class="op-2">${campo('Lo pide el cliente #', inp('contacto_de', c.contacto_de || '', 'type="number"'))}${campo('Relación', inp('contacto_relacion', c.contacto_relacion || '', 'placeholder="su mamá, su cuñada…"'))}</div>`);
        if (!o) return; try { await api('clientes/' + c.id, { method: 'PATCH', body: o }); cargarLista(); } catch (e) { falla(e); } }; });
    };
    let t; b.querySelector('#op-cq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { estado.cliQ = e.target.value; cargarLista().catch(falla); }, 250); };
    b.querySelector('#op-dups').onclick = () => verDuplicados().then(() => cargarLista());
    const ex = b.querySelector('#op-exp-cli'); if (ex) ex.onclick = (e) => { e.preventDefault(); exportar('clientes'); };
    api('cumples?dias=30').then((cs) => {
      const el = document.getElementById('op-cumples'); if (!el || !cs.length) return;
      el.innerHTML = `<div class="op-card"><div class="op-card-h"><b>Cumpleaños de los próximos 30 días</b></div>${cs.map((c) => `<div class="op-fila"><span>🎂 ${esc(c.nombre)}</span><small>${c.en_dias === 0 ? 'hoy' : 'en ' + c.en_dias + ' días'} ${c.whatsapp && !c.saludado ? `<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" data-saludo="${c.id}" href="${waUrl(c.whatsapp, msg('cumple', { nombre: c.nombre.split(' ')[0] }))}">Saludar</a>` : c.saludado ? '✓ saludado' : ''}</small></div>`).join('')}</div>`;
      el.querySelectorAll('[data-saludo]').forEach((x) => x.addEventListener('click', () => api(`clientes/${x.dataset.saludo}/saludado`, { body: {} }).catch(() => {})));
    }).catch(() => {});
    await cargarLista();
  }
  async function verDuplicados() {
    const pares = await api('duplicados');
    if (!pares.length) return aviso('No encontré clientes repetidos');
    const o = await modal('Posibles duplicados', `<p class="op-mut">Mismo teléfono, correo o nombre. Elige cuál queda: el otro le pasa sus ventas, pedidos, propuestas y chats, y queda marcado como "unido". No se deshace.</p>
      ${pares.map((p, i) => `<div class="op-card"><small class="op-mut">Coinciden por ${p.por}</small>${p.leads.map((l) => `<label class="op-check"><input type="radio" name="g${i}" value="${l.id}"> #${l.id} <b>${esc(l.nombre)}</b> · ${esc(l.whatsapp || '')} ${esc(l.email || '')} · ${esc((l.etapa || '').replace(/_/g, ' '))} · ${fc(l.creado_en)}</label>`).join('')}<label class="op-check"><input type="radio" name="g${i}" value="" checked> No son la misma persona</label></div>`).join('')}`, { ok: 'Unir los marcados', ancho: 720 });
    if (!o) return;
    let n = 0;
    for (let i = 0; i < pares.length; i++) {
      const queda = Number(o['g' + i]); if (!queda) continue;
      for (const l of pares[i].leads) if (l.id !== queda) { try { await api('unir', { body: { de: l.id, a: queda } }); n++; } catch (e) { falla(e); } }
    }
    aviso(`${n} unidos`);
  }

  // ---------- FINANZAS ----------
  async function vistaFinanzas(b) {
    const t = estado.finTab;
    b.innerHTML = `<div class="op-hdr"><h2>Pagos</h2><div class="op-acc op-pills">${[['revisar', 'Revisar pagos'], ['exportar', 'Exportar']].map(([k, n]) => `<button class="btn btn-sm ${k === t ? 'btn-primary' : 'btn-ghost'}" data-ft="${k}">${n}</button>`).join('')}</div></div><div id="op-fin"><div class="ag-empty">Cargando…</div></div>`;
    b.querySelectorAll('[data-ft]').forEach((x) => { x.onclick = () => { estado.finTab = x.dataset.ft; vistaFinanzas(b).catch(falla); }; });
    const el = b.querySelector('#op-fin');
    if (t === 'revisar') {
      const l = await api('revisar-pagos');
      el.innerHTML = `<p class="op-mut">Pagos registrados a mano que nadie cruzó todavía con el banco. Los marcados en rojo se parecen a otro (mismo monto y fecha) o se cargaron con motivo de duplicado.</p>
        ${l.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Fecha</th><th>Cliente</th><th>Medio</th><th>Operación</th><th class="n">Monto</th><th></th></tr></thead><tbody>${l.map((p) => `<tr class="${p.sospechoso ? 'sosp' : ''}"><td>${fc(p.fecha_pago || p.creado_en)}</td><td><a href="#/op/venta/${p.venta_id}/cobros">${esc(p.nombre)}</a></td><td>${esc(p.proveedor)}${p.cuenta ? '<br><small>' + esc(p.cuenta) + '</small>' : ''}</td><td>${esc(p.referencia || '')}</td><td class="n">${money(p.monto_centavos, p.moneda)}</td><td>${p.voucher_archivo_id ? `<a href="#" data-arch="${p.voucher_archivo_id}">voucher</a> ` : ''}<button class="btn btn-sm btn-ghost" data-conf="${p.id}">Conforme</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="ag-empty">Nada por revisar ✓</div>'}`;
      el.querySelectorAll('[data-conf]').forEach((x) => { x.onclick = async () => { try { await api(`pagos/${x.dataset.conf}/conforme`, { body: {} }); x.closest('tr').remove(); } catch (e) { falla(e); } }; });
      el.querySelectorAll('[data-arch]').forEach((x) => { x.onclick = (e) => { e.preventDefault(); abrirArchivo(x.dataset.arch); }; });
    } else {
      el.innerHTML = `<p class="op-mut">Archivos CSV que abren en Excel o Google Sheets: para tu contador, un respaldo o lo que necesites.</p><div class="op-botonera">${['ventas', 'pagos', 'servicios', 'clientes'].map((k) => `<button class="btn btn-ghost" data-exp="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>`;
      el.querySelectorAll('[data-exp]').forEach((x) => { x.onclick = () => exportar(x.dataset.exp); });
    }
  }
  // ---------- MI PARTE (solo admin): la ganancia de cada venta se escribe acá; los recojos se restan del total ganado ----------
  async function vistaMiParte(b) {
    if (ruta.excel) return vistaExcel(b, ruta.excel);
    const d = await api('ganancias');
    b.innerHTML = '<div class="op-hdr"><h2>Mi parte</h2></div><div id="op-fin"></div>';
    pintarGanancias(b.querySelector('#op-fin'), d);
  }
  function pintarGanancias(el, d) {
    const r = d.resumen; const k = (t, val, sub, tono = '') => `<div class="op-kpi ${tono}"><small>${t}</small><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const guardar = async (ruta, opt) => { const n = await api(ruta, opt); if (el.isConnected) pintarGanancias(el, n); };
    el.innerHTML = `<div class="op-grid op-grid3">
        ${k(r.por_recoger < 0 ? 'Recogiste de más' : 'Te queda por recoger', money(Math.abs(r.por_recoger)), r.sin_ganancia ? `${r.sin_ganancia === 1 ? 'falta cargar la ganancia de 1 venta' : `falta cargar la ganancia de ${r.sin_ganancia} ventas`}` : '', r.por_recoger < 0 ? 'ambar' : '')}
        ${k('Ganado', money(r.ganado), r.sin_cobrar ? `${money(r.sin_cobrar)} son de ventas que el cliente no terminó de pagar` : '')}
        ${k('Ya recogido', money(r.recogido), `este mes ${money(r.recogido_mes)}`)}</div>
      <div class="op-card"><div class="op-card-h"><b>Cuánto gano en cada venta</b></div><p class="op-mut">Toca "Ver Excel" para poner el costo de cada tour, hotel o traslado. O escribe directo la ganancia general: la tuya es el 50 %.</p>
        ${d.ventas.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Venta</th><th class="n op-gan-t">Total</th><th class="n op-gan-t">Falta cobrar</th><th class="n op-gan-t">Ganancia general (US$)</th><th class="n">Mi ganancia (US$)</th><th></th></tr></thead><tbody>${d.ventas.map((v) => `<tr><td><a href="#/op/venta/${encodeURIComponent(v.id)}">${v.nro ? `#${v.nro} · ` : ''}${esc(v.nombre)}</a><br><small class="op-mut">${esc(v.producto)} · ${fc(v.fecha_inicio)}</small></td><td class="n op-gan-t">${money(v.total_cent, v.moneda)}</td><td class="n op-gan-t">${v.saldo_cent ? money(v.saldo_cent, v.moneda) : '<span class="op-mut">Cobrada</span>'}</td><td class="n op-gan-t"><input class="op-gan" inputmode="decimal" data-gen="${esc(v.id)}" value="${deCent(v.general_cent)}" placeholder="Sin cargar" ${v.con_detalle ? 'readonly title="Sale del Excel: corrígela ahí"' : ''} aria-label="Ganancia general de la venta de ${esc(v.nombre)}"></td><td class="n"><input class="op-gan" inputmode="decimal" data-gan="${esc(v.id)}" value="${deCent(v.ganancia_cent)}" placeholder="Sin cargar" ${v.con_detalle ? 'readonly title="Sale del Excel: corrígela ahí"' : ''} aria-label="Mi ganancia en la venta de ${esc(v.nombre)}"></td><td class="n">${v.servicios_n ? `<a class="btn btn-sm btn-primary" href="#/op/mi-parte/${encodeURIComponent(v.id)}" aria-label="Abrir el Excel de ${esc(v.nombre)}">Ver Excel</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="op-vacio">Todavía no hay ventas.</div>'}</div>
      <div class="op-card"><div class="op-card-h"><b>Lo que ya recogí</b><button class="btn btn-sm btn-primary" id="op-recojo">Registrar recojo</button></div>
        ${d.recojos.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Fecha</th><th>Cómo</th><th>Nota</th><th class="n">Monto</th><th></th></tr></thead><tbody>${d.recojos.map((x) => `<tr><td>${fc(x.fecha)}</td><td>${esc(x.medio || '')}</td><td>${esc(x.nota || '')}</td><td class="n">${money(x.monto_cent)}</td><td class="n"><button class="btn btn-sm btn-ghost" data-brec="${x.id}" aria-label="Quitar el recojo del ${fc(x.fecha)}">Quitar</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="op-vacio">Todavía no registraste ningún recojo.</div>'}</div>`;
    // Escribir la general pone la mía en la mitad; escribir la mía no toca la general.
    el.querySelectorAll('[data-gan],[data-gen]').forEach((x) => { const antes = x.value; x.onchange = async () => {
      const cent = aCent(x.value); const id = x.dataset.gan || x.dataset.gen; const v = d.ventas.find((z) => z.id === id);
      if (x.value.trim() && cent === null) { x.value = antes; return aviso('Escribe la ganancia como un número', true); }
      const body = x.dataset.gen ? { general_cent: cent, monto_cent: null } : { general_cent: v.general_cent, monto_cent: cent };
      try { await guardar('ganancias/' + encodeURIComponent(id), { method: 'PUT', body }); aviso('Ganancia guardada'); } catch (e) { x.value = antes; falla(e); }
    }; });
    el.querySelectorAll('[data-brec]').forEach((x) => { x.onclick = async () => { if (!await preguntarBorrar('¿Quitar este recojo? Vuelve a sumar a lo que te queda por recoger.')) return; try { await guardar('recojos/' + x.dataset.brec, { method: 'DELETE' }); } catch (e) { falla(e); } }; });
    el.querySelector('#op-recojo').onclick = async () => {
      const o = await modal('Registrar recojo', `<div class="op-2">${campo('Cuánto recogiste (US$)', inp('monto', r.por_recoger > 0 ? deCent(r.por_recoger) : '', 'inputmode="decimal" required'), `Te queda por recoger ${money(Math.max(0, r.por_recoger))}.`)}${campo('Fecha', inp('fecha', hoyISO(), 'type="date" required'))}</div>
        <div class="op-2">${campo('Cómo', sel('medio', ['Transferencia', 'Efectivo', 'Otro'], 'Transferencia'))}${campo('Nota (opcional)', inp('nota', '', 'maxlength="300"'))}</div>`, { ok: 'Registrar' });
      if (!o) return;
      const cent = aCent(o.monto);
      if (!cent || cent < 0) return aviso('Escribe cuánto recogiste', true);
      if (cent > r.por_recoger && !await preguntar(`Es más de lo que te queda por recoger (${money(Math.max(0, r.por_recoger))}). ¿Registrarlo igual?`)) return;
      try { await guardar('recojos', { body: { monto_cent: cent, fecha: o.fecha, medio: o.medio, nota: o.nota } }); aviso('Recojo registrado'); } catch (e) { falla(e); }
    };
  }
  // El Excel de una venta, a pantalla completa. Costo y ganancia general son dos caras de lo mismo (precio = costo + general):
  // al escribir uno sale el otro y "Mi ganancia" se pone en la mitad; después se puede corregir a mano.
  // Lo escrito sin guardar queda en borradores mientras no se recargue la página.
  const borradores = {};
  const mitad = (c) => (c === null ? null : Math.round(c / 2));
  window.addEventListener('beforeunload', (e) => { if (Object.keys(borradores).length) e.preventDefault(); });
  async function vistaExcel(b, id) {
    const d = await api(`ganancias/${encodeURIComponent(id)}/detalle`); const v = d.venta; let seccion = '';
    const nombreDe = (l) => (l.id === 0 ? (l.precio_cent < 0 ? 'Descuento sobre la cotización' : 'Cobrado de más sobre la cotización') : l.descripcion);
    const seccionDe = (l) => (l.tipo === 'hotel' ? 'Hoteles' : l.id === 0 ? 'Otros' : 'Itinerario');
    const deServidor = (l) => ({ c: l.general_cent === null ? '' : deCent(l.precio_cent - l.general_cent), g: deCent(l.general_cent), m: deCent(l.ganancia_cent) });
    const bo = borradores[id] || {};
    const celda = (l, k, titulo) => `<td class="op-xl-g" data-l="${titulo}"><input class="op-gan" inputmode="decimal" autocomplete="off" data-id="${l.id}" data-k="${k}" value="${esc((bo[l.id] || deServidor(l))[k])}" placeholder="—" aria-label="${titulo} de ${esc(nombreDe(l))}"></td>`;
    const filas = d.lineas.map((l) => {
      const sec = seccionDe(l); const cab = sec === seccion ? '' : `<tr class="op-xl-s"><td colspan="6">${sec}</td></tr>`; seccion = sec;
      const sub = l.id === 0 ? (l.precio_cent < 0 ? 'El total de la venta es menor que la suma de los servicios.' : 'Puede ser recargo de tarjeta o un extra. Si es ganancia, escríbela.') : l.detalle && !String(l.descripcion).includes(l.detalle) ? l.detalle : '';
      return `${cab}<tr data-fila="${l.id}"><td class="op-xl-d">${l.dia || ''}</td><td class="op-xl-n">${esc(nombreDe(l))}${sub ? `<br><small class="op-mut">${esc(sub)}</small>` : ''}</td><td class="n op-xl-p">${money(l.precio_cent)}</td>${celda(l, 'c', 'Costo')}${celda(l, 'g', 'Ganancia general')}${celda(l, 'm', 'Mi ganancia')}</tr>`;
    }).join('');
    b.innerHTML = `<div class="op-hdr"><div><a href="#/op/mi-parte" class="op-mut">← Mi parte</a><h2>${v.nro ? `#${v.nro} ` : ''}${esc(v.nombre)}</h2><div class="op-mut">${esc(v.producto)}</div></div>
      <div class="op-acc"><span class="op-mut" id="op-xl-est" role="status"></span><button class="btn btn-ghost" id="op-xl-baja">Exportar Excel</button><button class="btn btn-primary" id="op-xl-ok">Guardar</button></div></div>
      <p class="op-mut">Escribe el costo y sale la ganancia. La tuya es el 50 % y puedes cambiarla. Montos de todo el grupo, en dólares. Solo lo ves tú y no cambia la cotización.</p>
      <div class="op-xl-w op-xl-full"><table class="op-xl"><thead><tr><th class="op-xl-d">Día</th><th>Servicio</th><th class="n">Precio</th><th class="n">Costo</th><th class="n">Ganancia general</th><th class="n">Mi ganancia (50 %)</th></tr></thead><tbody>${filas}</tbody>
      <tfoot><tr><td class="op-xl-d"></td><td class="op-xl-n"><b>Total</b><br><small class="op-mut" data-xl-falta></small></td><td class="n op-xl-p"><b>${money(d.lineas.reduce((a, l) => a + l.precio_cent, 0))}</b></td>${[['c', 'Costo'], ['g', 'Ganancia general'], ['m', 'Mi ganancia']].map(([k, t]) => `<td class="n" data-l="${t}"><b data-tot="${k}"></b></td>`).join('')}</tr></tfoot></table></div>`;
    const en = (idl, k) => b.querySelector(`.op-gan[data-id="${idl}"][data-k="${k}"]`);
    const est = b.querySelector('#op-xl-est');
    const leer = () => d.lineas.map((l) => ({ l, c: aCent(en(l.id, 'c').value), g: aCent(en(l.id, 'g').value), m: aCent(en(l.id, 'm').value) }));
    const pintar = () => {
      const xs = leer();
      for (const k of ['c', 'g', 'm']) b.querySelector(`[data-tot="${k}"]`).textContent = money(xs.reduce((a, x) => a + (x[k] || 0), 0));
      xs.forEach((x) => ['c', 'g', 'm'].forEach((k) => { const i = en(x.l.id, k); i.classList.toggle('falta', x[k] === null && (x.l.id !== 0 || !!i.value.trim())); }));
      const n = xs.filter((x) => x.g === null && x.l.id !== 0).length;
      b.querySelector('[data-xl-falta]').textContent = n ? `Falta el costo de ${n === 1 ? '1 servicio' : `${n} servicios`}` : '';
      est.textContent = borradores[id] ? 'Cambios sin guardar' : d.guardado ? 'Guardado' : 'Sin guardar: estos costos salen de la cotización';
    };
    b.querySelectorAll('.op-gan').forEach((x) => {
      const l = d.lineas.find((z) => z.id === Number(x.dataset.id)); const k = x.dataset.k;
      x.oninput = () => {
        const n = aCent(x.value);
        if (k !== 'm') {
          const g = n === null ? null : k === 'c' ? l.precio_cent - n : n;
          en(l.id, k === 'c' ? 'g' : 'c').value = n === null ? '' : deCent(l.precio_cent - n);
          en(l.id, 'm').value = deCent(mitad(g));
        }
        borradores[id] = Object.fromEntries(d.lineas.map((z) => [z.id, { c: en(z.id, 'c').value, g: en(z.id, 'g').value, m: en(z.id, 'm').value }]));
        pintar();
      };
      x.onchange = () => { const n = aCent(x.value); if (n !== null) { x.value = deCent(n); borradores[id][l.id][k] = x.value; } if (k === 'm' && !x.value.trim()) { x.value = deCent(mitad(aCent(en(l.id, 'g').value))); x.oninput(); } };
      x.onfocus = () => x.select();
      x.onkeydown = (e) => {   // Enter y las flechas mueven por la columna, como en una planilla
        const paso = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!paso) return;
        e.preventDefault(); const col = [...b.querySelectorAll(`.op-gan[data-k="${k}"]`)]; const s = col[col.indexOf(x) + paso]; if (s) s.focus();
      };
    });
    const malos = () => { const m = [...b.querySelectorAll('.op-gan')].find((x) => x.value.trim() && aCent(x.value) === null) || leer().filter((x) => x.c !== null && x.c < 0).map((x) => en(x.l.id, 'c'))[0]; if (m) { m.focus(); aviso(aCent(m.value) === null ? 'Hay un monto que no es un número' : 'La ganancia no puede ser mayor que el precio', true); } return m; };
    b.querySelector('#op-xl-ok').onclick = async (e) => {
      if (malos()) return;
      const bt = e.currentTarget; bt.disabled = true;
      try {
        await api(`ganancias/${encodeURIComponent(id)}/detalle`, { method: 'PUT', body: { lineas: leer().map((x) => ({ id: x.l.id, general_cent: x.g, monto_cent: x.m })) } });
        delete borradores[id]; d.guardado = true; pintar(); aviso('Ganancias guardadas');
      } catch (err) { falla(err); } finally { bt.disabled = false; }
    };
    b.querySelector('#op-xl-baja').onclick = async (e) => {
      if (malos()) return;
      const bt = e.currentTarget; bt.disabled = true;
      try { await bajarExcelGanancias(v, leer().map((x) => ({ ...x, nombre: nombreDe(x.l), sec: seccionDe(x.l) }))); } catch (err) { falla(err); } finally { bt.disabled = false; }
    };
    pintar();
  }
  // El .xlsx sale con lo que está en pantalla y con fórmulas: al cambiar un costo en Excel se recalcula todo.
  async function bajarExcelGanancias(v, xs) {
    const X = await window.excelJs(); const wb = new X.Workbook(); wb.calcProperties.fullCalcOnLoad = true;
    const ws = wb.addWorksheet('Ganancias', { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.columns = [6, 58, 15, 15, 19, 19].map((width) => ({ width }));
    const usd = '"US$" #,##0.00'; const gris = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } }; const raya = { bottom: { style: 'thin', color: { argb: 'FFDDDDDD' } } };
    const n = (c) => (c === null ? null : c / 100);
    ws.addRow([`${v.nro ? `#${v.nro} ` : ''}${v.nombre}`]).font = { bold: true, size: 14 }; ws.addRow([v.producto]); ws.addRow([]);
    const cab = ws.addRow(['Día', 'Servicio', 'Precio', 'Costo', 'Ganancia general', 'Mi ganancia (50 %)']);
    let sec = ''; const primera = 5;
    for (const x of xs) {
      if (x.sec !== sec) { sec = x.sec; const f = ws.addRow([sec]); f.font = { bold: true }; for (let c = 1; c <= 6; c++) f.getCell(c).fill = gris; }
      const r = ws.rowCount + 1;
      const f = ws.addRow([x.l.dia || null, x.nombre, n(x.l.precio_cent), n(x.c), { formula: `IF(D${r}="","",C${r}-D${r})`, result: x.g === null ? '' : n(x.g) },
        x.m === mitad(x.g) ? { formula: `IF(E${r}="","",ROUND(E${r}*50%,2))`, result: x.m === null ? '' : n(x.m) } : n(x.m)]);
      f.getCell(2).alignment = { wrapText: true, vertical: 'top' }; for (let c = 1; c <= 6; c++) f.getCell(c).border = raya;
    }
    const ult = ws.rowCount; const suma = (k) => xs.reduce((a, x) => a + (x[k] || 0), 0) / 100;
    const t = ws.addRow([null, 'Total', ...[['C', xs.reduce((a, x) => a + x.l.precio_cent, 0) / 100], ['D', suma('c')], ['E', suma('g')], ['F', suma('m')]].map(([c, result]) => ({ formula: `SUM(${c}${primera}:${c}${ult})`, result }))]);
    for (const f of [cab, t]) { f.font = { bold: true }; for (let c = 1; c <= 6; c++) f.getCell(c).fill = gris; }
    for (let r = 4; r <= ws.rowCount; r++) for (let c = 3; c <= 6; c++) { const q = ws.getRow(r).getCell(c); q.numFmt = usd; q.alignment = { horizontal: 'right', vertical: 'top' }; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `Ganancias ${v.nro ? `#${v.nro} ` : ''}${v.nombre}`.replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function exportar(tipo) {
    try {
      const r = await fetch('/api/op/export/' + tipo, { headers: { 'x-crm-token': token() } });
      if (!r.ok) throw new Error('No se pudo exportar');
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = `luna-llena-${tipo}-${hoyISO()}.csv`; a.click();
    } catch (e) { falla(e); }
  }
  // ---------- GASTOS Y EQUIPO (solo admin): lo que se resta en el resultado del mes ----------
  const FIN_INICIO = '2026-12';
  const PAGA = [['agencia', 'La agencia (te resta la mitad)'], ['yo', 'Yo (te resta entero)']];
  const pagaTxt = (p) => (p === 'yo' ? 'Yo' : 'La agencia');
  const mesTxt = (m) => `${MESES_L[Number(m.slice(5)) - 1]} de ${m.slice(0, 4)}`;
  const finMes = () => { const m = estado.finMes || hoyISO().slice(0, 7); return m < FIN_INICIO ? FIN_INICIO : m; };
  const finApi = (r, method, body) => api('finanzas/' + r, { method, body });
  async function vistaGastos(b) {
    const t = estado.gasTab || 'gastos', mes = finMes();
    const d = await finApi(`${t}?mes=${mes}`);
    b.innerHTML = `<div class="cv-vswitch op-ajsw">${[['gastos', 'Gastos'], ['equipo', 'Equipo']].map(([v, n]) => `<button type="button" data-gt="${v}" aria-current="${v === t}">${n}</button>`).join('')}</div>
      <div class="op-hdr"><h2>${t === 'gastos' ? 'Gastos' : 'Equipo'} de ${mesTxt(mes)}</h2><div class="op-acc"><input type="month" id="op-finmes" min="${FIN_INICIO}" value="${mes}" aria-label="Mes"><button class="btn btn-primary" id="op-fin-mas">${t === 'gastos' ? 'Agregar gasto' : 'Agregar persona'}</button></div></div><div id="op-fin"></div>`;
    const otra = () => vistaGastos(b);
    b.querySelectorAll('[data-gt]').forEach((x) => { x.onclick = () => { estado.gasTab = x.dataset.gt; otra().catch(falla); }; });
    b.querySelector('#op-finmes').onchange = (e) => { if (!e.target.value) return; estado.finMes = e.target.value; otra().catch(falla); };
    const hacer = async (r, method, body, ok) => { try { const x = await finApi(r, method, body); if (ok) aviso(ok); await otra(); return x || {}; } catch (e) { falla(e); return null; } };
    (t === 'gastos' ? pintarGastos : pintarEquipo)(b, d, mes, hacer);
  }

  function pintarGastos(b, d, mes, hacer) {
    const el = b.querySelector('#op-fin');
    const pendientes = d.fijos.filter((f) => d.pendientes.includes(f.id));
    const total = d.gastos.reduce((a, g) => a + g.monto_cent, 0);
    el.innerHTML = `${pendientes.length ? `<div class="op-card ambar"><div class="op-card-h"><b>Fijos por confirmar</b></div><p class="op-mut">Hasta que los confirmes no se restan. Si este mes vino otro monto, cámbialo antes.</p>
        ${pendientes.map((f) => `<div class="op-fila"><span>${esc(f.concepto)}</span><span class="op-acc"><input class="op-q op-fin-m" data-fm="${f.id}" inputmode="decimal" value="${deCent(f.monto_cent)}" aria-label="Monto de ${esc(f.concepto)} en dólares"><button class="btn btn-sm btn-ghost" data-conf="${f.id}">Confirmar</button></span></div>`).join('')}</div>` : ''}
      <div class="op-card">${d.gastos.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Fecha</th><th>Gasto</th><th class="op-gan-t">Tipo</th><th>Lo paga</th><th class="n">Monto</th><th></th></tr></thead><tbody>${d.gastos.map((g) => `<tr><td>${fc(g.fecha)}</td><td>${esc(g.concepto)}${g.fijo_id ? ' <span class="op-chip">fijo</span>' : ''}</td><td class="op-gan-t">${esc(g.tipo)}</td><td>${pagaTxt(g.pagador)}</td><td class="n">${money(g.monto_cent)}</td><td class="n"><button class="btn btn-sm btn-ghost" data-eg="${g.id}" aria-label="Editar ${esc(g.concepto)}">Editar</button> <button class="btn btn-sm btn-ghost" data-bg="${g.id}" aria-label="Borrar ${esc(g.concepto)}">Borrar</button></td></tr>`).join('')}<tr><td></td><td><b>Total</b></td><td class="op-gan-t"></td><td></td><td class="n"><b>${money(total)}</b></td><td></td></tr></tbody></table></div>` : '<div class="op-vacio">Todavía no hay gastos cargados en este mes.</div>'}
        <p class="op-mut">No cargues aquí los costos de los viajes (van en el Excel de cada venta) ni los pagos al equipo (van en Equipo).</p></div>
      <div class="op-card"><div class="op-card-h"><b>Marketing</b><span>${money(d.marketing_cent)}</span></div><p class="op-mut">Sale solo de las planillas de Anuncios y de los otros gastos de marketing de Objetivos.</p>${campo('Quién lo paga', sel('mk', PAGA, d.marketing_pagador))}</div>
      <div class="op-card"><div class="op-card-h"><b>Gastos fijos</b><button class="btn btn-sm btn-ghost" id="op-fijo-mas">Agregar fijo</button></div>
        ${d.fijos.length ? d.fijos.map((f) => `<div class="op-fila"><span>${esc(f.concepto)}<br><small>Día ${f.dia} · ${pagaTxt(f.pagador)}${f.desde > mes ? ` · desde ${mesTxt(f.desde)}` : ''}</small></span><span class="op-acc">${money(f.monto_cent)} <button class="btn btn-sm btn-ghost" data-ef="${f.id}">Editar</button><button class="btn btn-sm btn-ghost" data-bf="${f.id}">Quitar</button></span></div>`).join('') : '<div class="op-vacio">Lo que pagas todos los meses: lo escribes una vez y cada mes lo confirmas con un toque.</div>'}</div>`;
    const campos = (g, fijo) => `${campo('Qué es', inp('concepto', g.concepto || '', 'required maxlength="120"'))}<div class="op-2">${campo('Monto (US$)', inp('monto', deCent(g.monto_cent), 'inputmode="decimal" required'))}${fijo ? campo('Día de pago', inp('dia', g.dia || 1, 'type="number" min="1" max="31" required')) : campo('Fecha', inp('fecha', g.fecha || (mes === hoyISO().slice(0, 7) ? hoyISO() : mes + '-01'), `type="date" min="${FIN_INICIO}-01" required`))}</div>
      <div class="op-2">${campo('Tipo', sel('tipo', d.tipos, g.tipo))}${campo('Quién lo paga', sel('pagador', PAGA, g.pagador))}</div>${fijo ? campo('Desde qué mes', inp('desde', g.desde || mes, `type="month" min="${FIN_INICIO}" required`)) : ''}`;
    const editar = async (g, fijo) => {
      const o = await modal(`${g.id ? 'Editar' : 'Agregar'} ${fijo ? 'gasto fijo' : 'gasto'}`, campos(g, fijo)); if (!o) return;
      const body = { concepto: o.concepto, monto_cent: aCent(o.monto), tipo: o.tipo, pagador: o.pagador, ...(fijo ? { dia: Number(o.dia), desde: o.desde } : { fecha: o.fecha }) };
      if (!fijo && !(await hacer('gastos' + (g.id ? '/' + g.id : ''), g.id ? 'PUT' : 'POST', body))) return;
      if (!fijo) return aviso(o.fecha.slice(0, 7) === mes ? 'Gasto guardado' : `Gasto guardado en ${mesTxt(o.fecha.slice(0, 7))}`);
      hacer('fijos' + (g.id ? '/' + g.id : ''), g.id ? 'PUT' : 'POST', body, 'Gasto fijo guardado');
    };
    b.querySelector('#op-fin-mas').onclick = () => editar({});
    el.querySelector('#op-fijo-mas').onclick = () => editar({}, true);
    el.querySelector('[name="mk"]').onchange = (e) => hacer('marketing', 'PUT', { pagador: e.target.value }, 'Guardado');
    const on = (k, f) => el.querySelectorAll(`[data-${k}]`).forEach((x) => { x.onclick = () => f(Number(x.dataset[k])); });
    on('eg', (id) => editar(d.gastos.find((g) => g.id === id)));
    on('ef', (id) => editar(d.fijos.find((f) => f.id === id), true));
    on('bg', async (id) => { if (await preguntarBorrar('¿Borrar este gasto? Deja de restar en el resultado del mes.')) hacer('gastos/' + id, 'DELETE'); });
    on('bf', async (id) => { if (await preguntarBorrar('¿Quitar este gasto fijo? Los meses ya confirmados no cambian.')) hacer('fijos/' + id, 'DELETE'); });
    on('conf', (id) => { const cent = aCent(el.querySelector(`[data-fm="${id}"]`).value); if (!cent) return aviso('Escribe el monto', true); hacer(`fijos/${id}/confirmar`, 'POST', { mes, monto_cent: cent }, 'Confirmado'); });
  }

  const LIQ = { borrador: 'Abierto', cerrada: 'Cerrado, sin pagar', pagada: 'Pagado' };
  function pintarEquipo(b, d, mes, hacer) {
    const el = b.querySelector('#op-fin');
    const nombres = [...new Set(d.personas.map((p) => p.nombre).concat(cfg.equipo || []))];
    const quien = (attr, id, v0, que, val = v0 === 'Nadie' ? '' : v0) => `<select ${attr}="${esc(id)}" aria-label="${que}">${[...new Set(['', ...nombres, val])].map((n) => `<option value="${esc(n)}"${n === val ? ' selected' : ''}>${esc(n || 'Nadie')}</option>`).join('')}</select>`;
    const esquemaTxt = (e) => [e.fijo_cent && `Fijo ${money(e.fijo_cent)} el día ${e.fijo_dia}`, e.escalones && 'Bono ' + e.escalones.map((x) => `desde ${x.desde}: ${money(x.monto_cent)}`).join(', '), e.comision_pct && `Comisión ${String(e.comision_pct).replace('.', ',')} % de tu ganancia`].filter(Boolean).join(' · ');
    const tarjeta = (p) => {
      const q = p.liquidacion, e = p.esquema; const fila = (t, c, sub) => `<tr><td>${t}${sub ? `<br><small class="op-mut">${sub}</small>` : ''}</td><td>${money(c)}</td></tr>`;
      return `<div class="op-card"><div class="op-card-h"><b>${esc(p.nombre)}</b><span class="op-chip ${q.estado}">${p.en_el_mes ? LIQ[q.estado] : 'Sin pago este mes'}</span></div>
        <p class="op-mut">${e ? `${esquemaTxt(e)}. Lo paga: ${pagaTxt(e.pagador).toLowerCase()}.` : p.baja && mes > p.baja ? `Trabajó hasta ${mesTxt(p.baja)}.` : ''}${p.proximo_esquema ? ` Desde ${mesTxt(p.proximo_esquema.desde)}: ${esquemaTxt(p.proximo_esquema)}.` : ''}</p>
        ${p.en_el_mes ? `<table class="op-kv">${q.fijo_cent ? fila('Fijo', q.fijo_cent) : ''}${(e && e.escalones) || q.bono_cent ? fila('Bono', q.bono_cent, `${q.pedidos_n} ${q.pedidos_n === 1 ? 'pedido' : 'pedidos'}`) : ''}${q.comisiones.map((c) => fila(`${c.cancelada ? 'Descuento por cancelación' : 'Comisión'} · ${esc(c.nombre)}`, c.cent, c.mes_venta !== mes && !c.cancelada ? `vendida en ${mesTxt(c.mes_venta)}` : '')).join('')}${q.ajuste_cent ? fila('Ajuste', q.ajuste_cent, esc(q.ajuste_motivo)) : ''}<tr class="fuerte"><td>${q.estado === 'borrador' && d.en_curso ? 'Total a hoy' : 'Total'}</td><td>${money(q.total_cent)}</td></tr></table>` : ''}
        ${p.por_cobrar.length ? `<p class="op-mut">Comisión en espera: ${p.por_cobrar.map((c) => `${esc(c.nombre)} (${c.cent === null ? 'falta cargar tu ganancia' : money(c.cent)})`).join(', ')}. Entra cuando el cliente terminó de pagar y tu ganancia está cargada.</p>` : ''}
        <div class="op-acc">${!p.en_el_mes ? '' : q.estado === 'borrador' ? (d.en_curso ? '' : `<button class="btn btn-sm btn-primary" data-ac="cerrar" data-p="${p.id}">Cerrar mes</button>`) + `<button class="btn btn-sm btn-ghost" data-ac="ajuste" data-p="${p.id}">Ajuste</button>` : q.estado === 'cerrada' ? `<button class="btn btn-sm btn-primary" data-ac="pagar" data-p="${p.id}">Marcar pagado</button><button class="btn btn-sm btn-ghost" data-ac="reabrir" data-p="${p.id}">Reabrir</button>` : ''}<button class="btn btn-sm btn-ghost" data-mas="${p.id}" aria-haspopup="menu">Más ▾</button></div></div>`;
    };
    el.innerHTML = `${d.personas.length ? `<div class="op-grid op-grid2">${d.personas.map(tarjeta).join('')}</div>` : '<div class="op-card"><div class="op-vacio">Agrega a quien cobra por mes: eliges si lleva fijo, bono por pedidos, comisión por venta o las tres.</div></div>'}
      <div class="op-card"><div class="op-card-h"><b>Pedidos del mes</b><span>${d.pedidos.length}</span></div><p class="op-mut">Cuentan para el bono del responsable, una vez por cliente y mes de viaje. El responsable es quien cargó el pedido, y lo puedes cambiar.</p>
        ${d.pedidos.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Cargado</th><th>Cliente</th><th class="op-gan-t">Viaja</th><th>Responsable</th><th>Bono</th></tr></thead><tbody>${d.pedidos.map((p) => `<tr><td>${fc(p.dia)}</td><td><a href="#/cotizaciones/pedido/${p.id}">${esc(p.nombre)}</a></td><td class="op-gan-t">${fc(p.fecha_inicio)}</td><td>${quien('data-ped', p.id, p.responsable, `Responsable del pedido de ${esc(p.nombre)}`)}</td><td>${p.motivo ? `<span class="op-mut">No: ${p.motivo}</span>` : 'Cuenta'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="op-vacio">Sin pedidos en este mes.</div>'}</div>
      <div class="op-card"><div class="op-card-h"><b>Ventas del mes</b><span>${d.ventas.length}</span></div><p class="op-mut">La comisión va para el asesor de la venta.</p>
        ${d.ventas.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Venta</th><th>Asesor</th><th class="n">Mi ganancia</th><th class="op-gan-t">Cobro</th></tr></thead><tbody>${d.ventas.map((v) => `<tr><td><a href="#/op/venta/${encodeURIComponent(v.id)}">${v.nro ? `#${v.nro} · ` : ''}${esc(v.nombre)}</a></td><td>${quien('data-ven', v.id, v.asesor, `Asesor de la venta de ${esc(v.nombre)}`)}</td><td class="n">${v.ganancia_cent === null ? '<a href="#/op/mi-parte">Sin cargar</a>' : money(v.ganancia_cent)}</td><td class="op-gan-t">${v.pagada ? 'Terminó de pagar' : 'Falta cobrar'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="op-vacio">Sin ventas en este mes.</div>'}</div>`;

    const formulario = (e, nueva) => { const esc4 = [0, 1, 2, 3].map((i) => (e.escalones || [])[i] || {}); return `${nueva ? campo('Nombre', inp('nombre', '', 'required maxlength="60" list="op-dl-eq"'), 'El mismo con el que figura en las ventas y los pedidos.') + `<datalist id="op-dl-eq">${(cfg.equipo || []).map((n) => `<option>${esc(n)}</option>`).join('')}</datalist>` : ''}
      <div class="op-2">${campo('Quién le paga', sel('pagador', PAGA, e.pagador))}${campo('Desde qué mes', inp('desde', mes, `type="month" min="${FIN_INICIO}" required`), nueva ? '' : 'Los meses anteriores no cambian.')}</div>
      <p class="op-mut">Deja vacía la parte que no lleva.</p>
      <div class="op-2">${campo('Fijo por mes (US$)', inp('fijo', deCent(e.fijo_cent), 'inputmode="decimal"'))}${campo('Día de pago', inp('fijo_dia', e.fijo_dia || 5, 'type="number" min="1" max="31"'))}</div>
      ${campo('Comisión por venta (% de tu ganancia)', inp('pct', e.comision_pct == null ? '' : String(e.comision_pct).replace('.', ','), 'inputmode="decimal"'))}
      <b>Bono por pedidos</b><p class="op-mut">Se paga el escalón más alto que alcance en el mes.</p>
      ${esc4.map((x, i) => `<div class="op-2">${campo('Desde cuántos pedidos', inp('e_n' + i, x.desde || '', 'type="number" min="1"'))}${campo('Bono (US$)', inp('e_m' + i, deCent(x.monto_cent), 'inputmode="decimal"'))}</div>`).join('')}`; };
    const pedirEsquema = async (titulo, e, nueva) => {
      const o = await modal(titulo, formulario(e, nueva)); if (!o) return null;
      const num = (v) => { const s = String(v || '').trim().replace(',', '.'); return s ? Number(s) : null; };
      const escalones = [0, 1, 2, 3].filter((i) => o['e_n' + i] || o['e_m' + i]).map((i) => ({ desde: Number(o['e_n' + i]), monto_cent: aCent(o['e_m' + i]) }));
      return { nombre: o.nombre, desde: o.desde, pagador: o.pagador, fijo_cent: o.fijo.trim() ? aCent(o.fijo) || 0 : null, fijo_dia: Number(o.fijo_dia), comision_pct: num(o.pct), escalones };
    };
    const persona = (id) => d.personas.find((p) => p.id === Number(id));
    b.querySelector('#op-fin-mas').onclick = async () => { const e = await pedirEsquema('Agregar persona', {}, true); if (e && await hacer('personas', 'POST', e, 'Persona agregada')) cfg = await api('config'); };
    const darLink = async (p) => {
      if (p.con_clave && !await preguntar(`${p.nombre} ya tiene un link. Si creas otro, el anterior deja de andar. ¿Seguir?`)) return;
      const r = await hacer(`personas/${p.id}/clave`, 'POST', {}); if (!r || !r.clave) return;
      const url = `${location.origin}/mi-pago-4c1f6a.html#${r.clave}`;
      await modal(`Link de ${p.nombre}`, `<p>Ahí ve su total del mes y su proyección, nada más. Pásaselo solo a ${esc(p.nombre)}: quien tenga el link puede verlo.</p><div class="op-link"><input readonly value="${esc(url)}" aria-label="Link"><button type="button" class="btn btn-primary" data-copiar>Copiar</button></div><p class="op-mut">Cópialo ahora: no se vuelve a mostrar. Si se pierde, creas otro.</p>`, { ok: '', alAbrir: (x) => { x.querySelector('[data-copiar]').onclick = async () => { x.querySelector('input').select(); try { await navigator.clipboard.writeText(url); aviso('Link copiado'); } catch (e) { aviso('Cópialo a mano', true); } }; } });
    };
    el.querySelectorAll('[data-mas]').forEach((x) => { const p = persona(x.dataset.mas); x.onclick = () => menu(x, [
      ['Cambiar cómo cobra', async () => { const e = await pedirEsquema(`Cómo cobra ${p.nombre}`, p.esquema || p.proximo_esquema || {}); if (e) hacer(`personas/${p.id}/esquema`, 'PUT', e, 'Guardado'); }],
      [p.con_clave ? 'Crear otro link' : 'Crear su link', () => darLink(p)],
      ...(p.con_clave ? [['Quitar su link', async () => { if (await preguntar(`${p.nombre} deja de ver su total. ¿Quitar el link?`)) hacer(`personas/${p.id}/clave`, 'DELETE'); }]] : []),
      p.baja ? ['Volver a sumar', () => hacer(`personas/${p.id}/baja`, 'PUT', { mes: null }, 'Listo')] : ['Dar de baja', async () => { const o = await modal(`Dar de baja a ${p.nombre}`, campo('Último mes que trabajó', inp('mes', mes, `type="month" min="${FIN_INICIO}" required`), 'Después de ese mes no lleva fijo ni bono. Las comisiones de lo que ya vendió se le siguen pagando.'), { ok: 'Dar de baja' }); if (o) hacer(`personas/${p.id}/baja`, 'PUT', { mes: o.mes }, 'Guardado'); }, 'rojo'],
    ]); });
    el.querySelectorAll('[data-ac]').forEach((x) => { x.onclick = async () => {
      const p = persona(x.dataset.p), ac = x.dataset.ac, q = p.liquidacion; let body = {};
      if (ac === 'cerrar' && !await preguntar(`¿Cerrar ${mesTxt(mes)} de ${p.nombre} en ${money(q.total_cent)}? Los montos quedan fijos.`)) return;
      if (ac === 'pagar' && !await preguntar(`¿Ya le pagaste ${money(q.total_cent)} a ${p.nombre}? Una vez pagado, el mes no se reabre.`)) return;
      if (ac === 'ajuste') { const o = await modal(`Ajuste de ${p.nombre}`, campo('Monto (US$)', inp('monto', q.ajuste_cent ? deCent(q.ajuste_cent) : '', 'inputmode="decimal" required'), 'Con un menos adelante, descuenta. Con 0, lo quitas.') + campo('Motivo', inp('motivo', q.ajuste_motivo || '', 'maxlength="200"'))); if (!o) return; body = { ajuste_cent: aCent(o.monto), motivo: o.motivo }; }
      hacer(`personas/${p.id}/${mes}/${ac}`, 'POST', body, { cerrar: 'Mes cerrado', pagar: 'Marcado como pagado', reabrir: 'Mes abierto', ajuste: 'Ajuste guardado' }[ac]);
    }; });
    el.querySelectorAll('[data-ped]').forEach((x) => { x.onchange = () => hacer('pedidos/' + x.dataset.ped, 'PUT', { responsable: x.value || 'Nadie' }, 'Responsable guardado'); });
    el.querySelectorAll('[data-ven]').forEach((x) => { x.onchange = async () => { try { await api('ventas/' + encodeURIComponent(x.dataset.ven), { method: 'PATCH', body: { asesor: x.value } }); aviso('Asesor guardado'); await vistaGastos(b); } catch (e) { falla(e); } }; });
  }

  // ---------- RESULTADO (dentro de Cómo voy, solo admin) ----------
  const faltaTxt = (f) => {
    const links = (l, sub) => l.map((v) => `<a href="#/op/${sub(v)}">${esc(v.nombre)}</a>`).join(', ');
    return [f.ganancia.length && `Falta cargar la ganancia de ${f.ganancia.length === 1 ? '1 venta' : f.ganancia.length + ' ventas'}: ${links(f.ganancia, () => 'mi-parte')}.`,
      f.pasarela.length && `Falta anotar cuánto se quedó la pasarela en: ${links(f.pasarela, (v) => `venta/${encodeURIComponent(v.id)}/cobros`)}.`,
      f.fijos && `Hay ${f.fijos === 1 ? '1 gasto fijo' : f.fijos + ' gastos fijos'} <a href="#/op/gastos">por confirmar</a>.`].filter(Boolean);
  };
  async function pintarResultado(el, mes) {
    const anual = estado.resVista === 'anio', anio = mes.slice(0, 4);
    const d = await finApi(anual ? 'anio?anio=' + anio : 'resultado?mes=' + mes);
    if (!el.isConnected) return;
    const cab = `<div class="op-card-h"><b>${anual ? `Resultado de ${anio}` : `Resultado de ${mesTxt(mes)}`}</b><div class="op-acc">${anual && d.meses.length ? '<button class="btn btn-sm btn-ghost" id="op-res-xl">Exportar Excel</button>' : ''}<div class="cv-vswitch">${[['mes', 'Mes'], ['anio', 'Año']].map(([v, t]) => `<button type="button" data-rv="${v}" aria-current="${(v === 'anio') === anual}">${t}</button>`).join('')}</div></div></div>`;
    el.innerHTML = cab + (anual ? anioHtml(d) : d.antes_de_empezar ? '<div class="op-vacio">Las finanzas arrancan en diciembre de 2026.</div>' : mesHtml(d));
    el.querySelectorAll('[data-rv]').forEach((x) => { x.onclick = () => { estado.resVista = x.dataset.rv; pintarResultado(el, mes).catch(falla); }; });
    el.querySelectorAll('[href="#/op/gastos"]').forEach((x) => { x.addEventListener('click', () => { estado.gasTab = 'gastos'; estado.finMes = mes; }); });
    const xl = el.querySelector('#op-res-xl'); if (xl) xl.onclick = async () => { xl.disabled = true; try { await bajarExcelAnio(d); } catch (e) { falla(e); } finally { xl.disabled = false; } };
  }
  function mesHtml(d) {
    const falta = faltaTxt(d.falta), a = d.anterior, dif = a ? d.queda_cent - a.queda_cent : 0;
    return `${falta.length ? `<div class="op-aviso"><b>Incompleto.</b> ${falta.join(' ')}</div>` : ''}<table class="op-kv"><tr><td>Mi ganancia de las ventas del mes</td><td>${money(d.ganancia_cent)}</td></tr>
      ${d.costos.map((c) => `<tr><td>− ${c.nombre}${c.mio_cent !== c.total_cent ? `<br><small class="op-mut">costó ${money(c.total_cent)}, te toca esta parte</small>` : ''}</td><td>${money(c.mio_cent)}</td></tr>`).join('')}
      <tr class="fuerte"><td>${d.en_curso ? 'Lo que me queda, a hoy' : 'Lo que me queda'}</td><td class="${d.queda_cent < 0 ? 'rojo' : ''}">${money(d.queda_cent)}</td></tr></table>
      ${a ? `<p class="op-mut">${dif ? `${money(Math.abs(dif))} ${dif > 0 ? 'más' : 'menos'} que en` : 'Igual que en'} ${mesTxt(a.mes)} (${money(a.queda_cent)})${d.en_curso ? ', con el mes todavía en curso' : ''}.</p>` : ''}`;
  }
  const incompleto = (m) => faltaTxt(m.falta).length > 0;
  function anioHtml(d) {
    if (!d.meses.length) return '<div class="op-vacio">No hay meses de finanzas en ese año.</div>';
    const s = (f) => d.meses.reduce((a, m) => a + f(m), 0), costo = (m, k) => m.costos.find((c) => c.clave === k).mio_cent;
    const nombreMes = (m) => MESES[Number(m.mes.slice(5)) - 1];
    // Barras: un solo dato (lo que queda) sobre una línea de cero; los meses que no llegaron quedan vacíos. La tabla repite todos los números.
    const W = 720, H = 190, arriba = 22, abajo = 24, vals = d.meses.map((m) => m.queda_cent), mx = Math.max(0, ...vals), mn = Math.min(0, ...vals), esc1 = (H - arriba - abajo - (mn < 0 ? 16 : 0)) / (mx - mn || 1), y0 = arriba + mx * esc1, paso = W / 12;
    const barra = (m) => { const i = Number(m.mes.slice(5)) - 1, x = i * paso + paso / 2 - 14, h = Math.abs(m.queda_cent) * esc1, neg = m.queda_cent < 0, r = Math.min(4, h), y = neg ? y0 + h : y0 - h, k = neg ? -1 : 1;
      return `<g><title>${mesTxt(m.mes)}: ${money(m.queda_cent)}${incompleto(m) ? ' (incompleto)' : ''}</title><rect x="${i * paso}" y="0" width="${paso}" height="${H}" fill="transparent"/><path class="op-barra" d="M${x} ${y0}V${y + k * r}Q${x} ${y} ${x + r} ${y}H${x + 28 - r}Q${x + 28} ${y} ${x + 28} ${y + k * r}V${y0}Z"/><text x="${x + 14}" y="${neg ? y + 14 : y - 6}">${esc(money(Math.round(m.queda_cent / 100) * 100).replace('US$ ', ''))}</text></g>`; };
    const fila = (m) => `<tr><td>${nombreMes(m)}${incompleto(m) ? ' <span class="op-chip">incompleto</span>' : ''}${m.mes === d.mes_actual ? ' <span class="op-chip">en curso</span>' : ''}</td><td class="n">${money(m.ganancia_cent)}</td>${m.costos.map((c) => `<td class="n">${money(c.mio_cent)}</td>`).join('')}<td class="n"><b>${money(m.queda_cent)}</b></td></tr>`;
    return `<div class="op-tabla-w"><svg class="op-anio" viewBox="0 0 ${W} ${H}" role="img" aria-label="Lo que me queda cada mes de ${d.anio}, en dólares"><line x1="0" x2="${W}" y1="${y0}" y2="${y0}"/>${d.meses.map(barra).join('')}${MESES.map((m, i) => `<text class="eje" x="${i * paso + paso / 2}" y="${H - 6}">${m}</text>`).join('')}</svg></div><p class="op-mut">Lo que me queda cada mes, en dólares.</p>
      <div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Mes</th><th class="n">Mi ganancia</th><th class="n">Equipo</th><th class="n">Pasarelas</th><th class="n">Marketing</th><th class="n">Otros gastos</th><th class="n">Me queda</th></tr></thead><tbody>${d.meses.map(fila).join('')}<tr><td><b>Acumulado</b></td><td class="n">${money(s((m) => m.ganancia_cent))}</td>${['equipo', 'pasarela', 'marketing', 'gastos'].map((k) => `<td class="n">${money(s((m) => costo(m, k)))}</td>`).join('')}<td class="n"><b>${money(s((m) => m.queda_cent))}</b></td></tr></tbody></table></div><p class="op-mut">Los costos muestran la parte que te toca a ti.</p>`;
  }
  async function bajarExcelAnio(d) {
    const X = await window.excelJs(); const wb = new X.Workbook(); wb.calcProperties.fullCalcOnLoad = true;
    const ws = wb.addWorksheet(`Resultado ${d.anio}`, { views: [{ state: 'frozen', ySplit: 3 }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.columns = [16, 16, 16, 16, 16, 16, 18, 14].map((width) => ({ width })); ws.addRow([`Resultado ${d.anio} · mi parte, en dólares`]).font = { bold: true, size: 14 }; ws.addRow([]);
    const cab = ws.addRow(['Mes', 'Mi ganancia', 'Equipo', 'Pasarelas', 'Marketing', 'Otros gastos', 'Me queda', '']);
    for (const m of d.meses) { const r = ws.rowCount + 1; ws.addRow([MESES_L[Number(m.mes.slice(5)) - 1], m.ganancia_cent / 100, ...m.costos.map((c) => c.mio_cent / 100), { formula: `B${r}-SUM(C${r}:F${r})`, result: m.queda_cent / 100 }, m.mes === d.mes_actual ? 'En curso' : incompleto(m) ? 'Incompleto' : '']); }
    const ult = ws.rowCount, s = (f) => d.meses.reduce((a, m) => a + f(m), 0) / 100;
    const tot = ws.addRow(['Acumulado', ...[(m) => m.ganancia_cent, ...[0, 1, 2, 3].map((i) => (m) => m.costos[i].mio_cent), (m) => m.queda_cent].map((f, i) => ({ formula: `SUM(${'BCDEFG'[i]}4:${'BCDEFG'[i]}${ult})`, result: s(f) }))]);
    for (const f of [cab, tot]) f.font = { bold: true };
    for (let r = 3; r <= ws.rowCount; r++) for (let c = 2; c <= 7; c++) { const q = ws.getRow(r).getCell(c); q.numFmt = '"US$" #,##0.00'; q.alignment = { horizontal: 'right' }; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = `Resultado ${d.anio}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ---------- CÓMO VOY ----------
  async function vistaNumeros(b) {
    const mes = estado.mesNum || hoyISO().slice(0, 7);
    const d = await api('numeros?mes=' + mes); const adm = rol() === 'admin';
    const k = (t, val, sub, tono = '') => `<div class="op-kpi ${tono}"><small>${t}</small><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    b.innerHTML = `<div class="op-hdr"><h2>Cómo voy</h2><input type="month" id="op-mesnum" value="${mes}"></div>
      <div class="op-grid op-grid4">${k('Ventas del mes', d.ventas_n, money(d.vendido))}${k('Cobrado en el mes', money(d.cobrado))}${k('Por cobrar (todas)', money(d.por_cobrar), '', d.por_cobrar ? 'ambar' : '')}${adm ? k('Mi ganancia de esas ventas', money(d.ganancia), d.sin_ganancia ? `<a href="#/op/mi-parte" style="color:inherit">falta cargar ${d.sin_ganancia === 1 ? '1 venta' : d.sin_ganancia + ' ventas'}</a>` : '') : ''}${k('Ticket promedio', money(d.ticket))}${k('Canceladas', d.canceladas_n, 'retenido ' + money(d.retenido))}</div>
      ${adm ? '<div class="op-card" id="op-res"><div class="op-vacio">Cargando…</div></div>' : ''}
      <div class="op-grid op-grid2"><div class="op-card"><div class="op-card-h"><b>De dónde vienen (leads del mes)</b></div><table class="op-tabla"><thead><tr><th>Fuente</th><th class="n">Leads</th><th class="n">Compraron</th><th class="n">Conversión</th></tr></thead><tbody>${d.canales.map((c) => `<tr><td>${esc(c.fuente)}</td><td class="n">${c.leads}</td><td class="n">${c.ventas}</td><td class="n">${c.leads ? Math.round(c.ventas / c.leads * 100) : 0}%</td></tr>`).join('') || '<tr><td colspan="4">Sin leads</td></tr>'}</tbody></table></div>
      <div class="op-card"><div class="op-card-h"><b>Qué se vendió</b></div><table class="op-tabla"><tbody>${d.por_destino.map((x) => `<tr><td>${esc(x.producto)}</td><td class="n">${x.n}</td><td class="n">${money(x.total)}</td></tr>`).join('') || '<tr><td>Sin ventas</td></tr>'}</tbody></table>
        <div class="op-card-h" style="margin-top:12px"><b>Cobros por medio</b></div><table class="op-tabla"><tbody>${d.metodos.map((x) => `<tr><td>${esc(x.medio)}</td><td class="n">${x.n}</td><td class="n">${money(x.total)}</td></tr>`).join('') || '<tr><td>Sin cobros</td></tr>'}</tbody></table></div></div>
      <div class="op-card"><div class="op-card-h"><b>Reportes</b><div class="op-acc">${sel('rp', [['mes', 'Por mes de venta'], ['salida', 'Por mes de salida'], ['producto', 'Por viaje'], ['canal', 'Por canal'], ['asesor', 'Por asesor'], ['intermediario', 'Por intermediario'], ['pais', 'Por país']], estado.repPor || 'mes').replace('<select', '<select id="op-rp"')}<input type="date" id="op-rd" value="${estado.repDesde || hoyISO().slice(0, 4) + '-01-01'}"><input type="date" id="op-rh" value="${estado.repHasta || hoyISO()}"><button class="btn btn-sm btn-ghost" id="op-rcsv">CSV</button></div></div><div id="op-rep"><div class="op-vacio">Cargando…</div></div></div>
      ${d.resenas.length ? `<div class="op-card"><div class="op-card-h"><b>Reseñas del mes</b></div>${d.resenas.map((r) => `<a class="op-fila" href="#/op/venta/${r.id}"><span>${'★'.repeat(r.estrellas)} ${esc(r.nombre)}</span><small>${esc(r.texto || '')}</small></a>`).join('')}</div>` : ''}`;
    b.querySelector('#op-mesnum').onchange = (e) => { estado.mesNum = e.target.value; vistaNumeros(b).catch(falla); };
    const res = b.querySelector('#op-res'); if (res) pintarResultado(res, mes).catch((e) => { res.innerHTML = `<div class="op-vacio">No se pudo calcular el resultado: ${esc(e.message)}</div>`; });
    let rep = null;
    const cargarRep = async () => {
      estado.repPor = b.querySelector('#op-rp').value; estado.repDesde = b.querySelector('#op-rd').value; estado.repHasta = b.querySelector('#op-rh').value;
      rep = await api(`reportes?por=${estado.repPor}&desde=${estado.repDesde}&hasta=${estado.repHasta}`);
      const tot = rep.filas.reduce((a, r) => ({ ventas: a.ventas + r.ventas, pax: a.pax + (r.pax || 0), vendido: a.vendido + r.vendido, cobrado: a.cobrado + r.cobrado, ganancia: a.ganancia + (r.ganancia || 0), con: a.con + (r.con_ganancia || 0), base: a.base + (r.vendido_con_ganancia || 0) }), { ventas: 0, pax: 0, vendido: 0, cobrado: 0, ganancia: 0, con: 0, base: 0 });
      const gan = (g, con, base) => (adm ? `<td class="n">${con ? money(g) : '<span class="op-mut">Sin cargar</span>'}</td><td class="n">${base ? Math.round(g / base * 100) + '%' : ''}</td>` : '');
      b.querySelector('#op-rep').innerHTML = rep.filas.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th></th><th class="n">Ventas</th><th class="n">Pax</th><th class="n">Vendido</th><th class="n">Cobrado</th><th class="n">Comisiones</th>${adm ? '<th class="n">Mi ganancia</th><th class="n">Margen</th>' : ''}<th class="n">★</th></tr></thead><tbody>${rep.filas.map((r) => `<tr><td>${esc(r.clave)}</td><td class="n">${r.ventas}</td><td class="n">${r.pax || 0}</td><td class="n">${money(r.vendido)}</td><td class="n">${money(r.cobrado)}</td><td class="n">${r.comisiones ? money(r.comisiones) : ''}</td>${gan(r.ganancia, r.con_ganancia, r.vendido_con_ganancia)}<td class="n">${r.estrellas ? Number(r.estrellas).toFixed(1) : ''}</td></tr>`).join('')}<tr class="fuerte"><td><b>Total</b></td><td class="n">${tot.ventas}</td><td class="n">${tot.pax}</td><td class="n">${money(tot.vendido)}</td><td class="n">${money(tot.cobrado)}</td><td></td>${gan(tot.ganancia, tot.con, tot.base)}<td></td></tr></tbody></table></div>${adm ? `<p class="op-mut">Mi ganancia es la que escribes en Mi parte${tot.con < tot.ventas ? `. Está cargada en ${tot.con} de ${tot.ventas} ventas y el margen se calcula sobre esas` : ''}.</p>` : ''}` : '<div class="op-vacio">Sin ventas en ese período.</div>';
    };
    ['#op-rp', '#op-rd', '#op-rh'].forEach((k) => { b.querySelector(k).onchange = () => cargarRep().catch(falla); });
    b.querySelector('#op-rcsv').onclick = () => { if (!rep) return; const cols = ['clave', 'ventas', 'pax', 'vendido', 'cobrado', 'comisiones', ...(adm ? ['ganancia'] : [])]; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + [cols.join(';')].concat(rep.filas.map((r) => cols.map((c) => ['vendido', 'cobrado', 'comisiones', 'ganancia'].includes(c) ? (r[c] / 100).toFixed(2) : String(r[c] ?? '').replace(/;/g, ',')).join(';'))).join('\r\n')], { type: 'text/csv' })); a.download = `reporte-${rep.por}-${rep.desde}-${rep.hasta}.csv`; a.click(); };
    cargarRep().catch(falla);
  }

  // ---------- AJUSTES ----------
  async function vistaAjustes(b) {
    cfg = await api('config');
    const lista = (a) => (a || []).join('\n');
    b.innerHTML = `${selectorAjustes('ajustes')}<div class="op-hdr"><h2>Ajustes de Operación</h2></div>
      <form id="op-cfg" class="op-card"><div class="op-grid op-grid4">${campo('Seña por defecto %', inp('sena_pct', cfg.sena_pct, 'type="number" min="0" max="100"'))}${campo('Recargo tarjeta %', inp('recargo_tarjeta_pct', cfg.recargo_tarjeta_pct, 'type="number" step="0.1"'))}</div>
        <div class="op-grid op-grid3">${campo('Medios de pago / pasarelas (uno por línea)', `<textarea name="pasarelas" rows="7">${esc(lista(cfg.pasarelas))}</textarea>`, 'Cualquier pasarela nueva se agrega aquí.')}${campo('Equipo de ventas (uno por línea)', `<textarea name="equipo" rows="7">${esc(lista(cfg.equipo))}</textarea>`)}</div>
        ${campo('Cuentas para cobrar (una por línea: Banco | Moneda | Número | CCI | Titular)', `<textarea name="cuentas" rows="4">${esc((cfg.cuentas || []).map((c) => [c.banco, c.moneda, c.numero, c.cci, c.titular].map((x) => x || '').join(' | ')).join('\n'))}</textarea>`, 'Salen en el link del cliente y en el estado de pagos mientras quede saldo.')}
        <div class="op-grid op-grid3">${campo('Asistencia: nombre', inp('as_nombre', cfg.asistencia.nombre || ''))}${campo('Asistencia: WhatsApp', inp('as_tel', cfg.asistencia.telefono || ''))}${campo('Asistencia: texto', inp('as_texto', cfg.asistencia.texto || ''))}</div>
        ${campo('Condiciones del servicio (salen en el link del cliente)', `<textarea name="condiciones" rows="6">${esc(cfg.condiciones || '')}</textarea>`)}
        <div class="op-grid op-grid3">${campo('Etiquetas de ventas (una por línea)', `<textarea name="etiquetas" rows="4">${esc(lista(cfg.etiquetas))}</textarea>`)}${campo('Descuento niño en opcionales %', inp('descuento_nino_pct', cfg.descuento_nino_pct || 0, 'type="number" min="0" max="100"'), 'Sugerencia al cargar el precio de niño de un opcional.')}<div></div></div>
        <h4>Operación: desde cuándo se pone en rojo lo que falta</h4>
        <div class="op-grid op-grid3">${campo('Entradas, trenes y vuelos (días antes)', inp('oper_entradas', (cfg.operacion || {}).dias_entradas ?? '', 'type="number" min="0" max="365"'), 'Vacío = desde que se paga la seña.')}${campo('Hoteles (días antes)', inp('oper_hotel', (cfg.operacion || {}).dias_hotel ?? 30, 'type="number" min="0" max="365" required'))}${campo('Llegada, traslados y pasaportes (días antes)', inp('oper_llegada', (cfg.operacion || {}).dias_llegada ?? 15, 'type="number" min="0" max="365" required'))}</div>
        <h4>Mensajes de WhatsApp</h4><p class="op-mut">Vacío = el texto de fábrica. Puedes usar {nombre}, {viaje}, {link}, {monto}, {fecha} y {servicios}.</p>
        ${Object.entries(MSJ).filter(([k]) => k !== 'recordatorio').map(([k, [t, def]]) => campo(t, `<textarea name="m_${k}" rows="3" placeholder="${esc(def)}">${esc((cfg.mensajes || {})[k] || '')}</textarea>`)).join('')}
        <button class="btn btn-primary">Guardar</button></form>`;
    conectarSelector(b);
    b.querySelector('#op-cfg').onsubmit = async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target));
      const lin = (t) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean);
      const body = {
        sena_pct: fd.sena_pct, recargo_tarjeta_pct: fd.recargo_tarjeta_pct, pasarelas: lin(fd.pasarelas), equipo: lin(fd.equipo),
        guias: cfg.guias || [], choferes: cfg.choferes || [],
        cuentas: lin(fd.cuentas).map((l) => { const [banco, moneda, numero, cci, titular] = l.split('|').map((x) => x.trim()); return { banco, moneda, numero, cci, titular }; }),
        asistencia: { nombre: fd.as_nombre, telefono: fd.as_tel, texto: fd.as_texto }, condiciones: fd.condiciones,
        operacion: { dias_entradas: fd.oper_entradas, dias_hotel: fd.oper_hotel, dias_llegada: fd.oper_llegada },
        etiquetas: lin(fd.etiquetas), descuento_nino_pct: fd.descuento_nino_pct || 0,
        mensajes: Object.fromEntries(Object.keys(MSJ).map((k) => [k, ('m_' + k) in fd ? String(fd['m_' + k] || '').trim() : String((cfg.mensajes || {})[k] || '')]).filter(([, x]) => x)),
      };
      try { cfg = { ...cfg, ...(await api('config', { method: 'PUT', body })) }; aviso('Ajustes guardados'); } catch (er) { falla(er); }
    };
  }

  // ---------- documentos nuevos ----------
  function docVoucherHotel(f) {
    const v = f.venta; const hs = f.servicios.filter((x) => x.tipo === 'hotel' && x.estado !== 'cancelado');
    imprimir('Voucher de hotel', hs.map((h, i) => `${i ? '<div style="page-break-before:always"></div>' : ''}${cabeceraDoc('Voucher de hotel', esc(v.numero || v.id.slice(0, 8).toUpperCase()))}
      <div class="box"><b>Hotel:</b> ${esc(h.descripcion)}${h.proveedor_nombre ? ' · ' + esc(h.proveedor_nombre) : ''}<br><b>Check-in:</b> ${fc(h.fecha)} · <b>Check-out:</b> ${fc(h.fecha_fin)}<br><b>Habitación:</b> ${esc(h.detalle || '')}<br><b>Código de confirmación:</b> ${esc(h.codigo || 'en proceso')}</div>
      <table><tr><th>Huéspedes</th><th>Documento</th></tr>${f.viajeros.map((w) => `<tr><td>${esc(w.nombre_completo || '')}</td><td>${esc(w.doc_tipo || '')} ${esc(w.doc_numero || '')}</td></tr>`).join('') || `<tr><td>${esc(v.nombre)} (${v.adultos + v.menores} pax)</td><td></td></tr>`}</table>
      ${h.nota ? `<p>${esc(h.nota)}</p>` : ''}<p>Servicios pagados por Luna Llena Travel según lo acordado con el hotel. Extras y consumos a cargo del huésped.</p>
      <div class="pie">Luna Llena Travel · ${esc((cfg.asistencia && cfg.asistencia.telefono) || '')}</div>`).join(''));
  }
  function docComision(f) {
    const v = f.venta; const monto = Math.round(f.plata.total * (v.comision_pct || 0) / 100);
    imprimir('Recibo de comisión', cabeceraDoc('Liquidación de comisión', fc(hoyISO())) + `<div class="box"><b>Para:</b> ${esc(v.intermediario)}<br><b>Por la venta:</b> ${esc(v.numero || '')} · ${esc(v.nombre)} · ${esc(v.producto_nombre)} · ${fc(v.fecha_inicio)}</div>
      <table><tr><td>Valor del viaje</td><td class="n">${money(f.plata.total)}</td></tr><tr><td>Comisión acordada</td><td class="n">${v.comision_pct}%</td></tr><tr class="tot"><td>A pagar</td><td class="n">${money(monto)}</td></tr></table>
      <p>${v.comision_pagada_en ? 'Pagada el ' + fc(v.comision_pagada_en) + '.' : 'Pendiente de pago.'}</p><p style="margin-top:40px">Recibí conforme: ______________________</p>`);
  }
  // ---------- CLIENTES: ficha ----------
  async function fichaCliente(id) {
    try {
      const d = await api('clientes/' + id); const l = d.lead;
      await modal(`${l.nombre} · #${l.id}`, `<p>${esc(l.whatsapp || '')} ${esc(l.email || '')} ${l.pais ? '· ' + esc(l.pais) : ''} ${l.fuente ? '· vino por ' + esc(l.fuente) : ''}${l.cumple ? ' · 🎂 ' + l.cumple.split('-').reverse().join('/') : ''}</p>
        ${d.saldo ? `<div class="op-aviso ok">Saldo a favor: <b>${money(d.saldo)}</b></div>` : ''}
        <h4>Viajes</h4>${d.ventas.map((v) => `<a class="op-fila" href="#/op/venta/${v.id}"><span>${esc(v.numero || '')} ${esc(v.producto_nombre)} · ${fc(v.fecha_inicio)}</span><small>${esc(EST_VENTA[v.estado] || v.estado)} · ${money(v.total_centavos)}${v.resena_estrellas ? ' · ' + '★'.repeat(v.resena_estrellas) : ''}</small></a>`).join('') || '<div class="op-vacio">Sin viajes todavía.</div>'}
        <h4>Propuestas</h4>${d.propuestas.map((p) => `<div class="op-fila"><span>${esc(p.nombre)}</span><small>${esc(p.estado)}${p.aceptada_en ? ' · aceptó ' + fc(p.aceptada_en) : ''} ${p.estado === 'publicada' ? `<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="${URL_PROP(p.slug)}">Ver</a>` : ''}</small></div>`).join('') || '<div class="op-vacio">Sin propuestas.</div>'}
        ${d.viajan_por_el.length ? `<h4>Escribe por</h4>${d.viajan_por_el.map((x) => `<div class="op-fila"><span>#${x.id} ${esc(x.nombre)}</span><small>${esc(x.contacto_relacion || '')}</small></div>`).join('')}` : ''}
        ${d.movimientos.length ? `<h4>Movimientos del saldo</h4>${d.movimientos.map((m) => `<div class="op-fila"><span>${esc(m.motivo || '')}</span><small>${fc(m.creado_en)} · ${m.monto_cent > 0 ? '+' : ''}${money(m.monto_cent)}</small></div>`).join('')}` : ''}`, { ok: null, ancho: 640 });
    } catch (e) { falla(e); }
  }
  // Lo abre la sección Propuestas (panel): las propuestas todavía sin vender se editan ahí.
  async function extras(slug) {
    if (!document.getElementById('op-body')) esqueleto();   // trae los estilos de la ventana
    try {
      if (!cfg) cfg = await api('config');
      const p = (await api('propuestas')).find((x) => x.slug === slug);
      if (!p) return aviso('Esa propuesta no se armó en el CRM o está retirada', true);
      await editarExtras(p);
    } catch (e) { falla(e); }
  }
  async function editarExtras(p) {
    const ex = p.extras || { opcionales: [], hoteles: [], acepta: 1 };
    const filaO = (o, i) => `<div class="op-card"><div class="op-2">${campo('Opcional', inp('ot' + i, o.titulo || '', 'placeholder="Montaña de Colores"'))}${campo('Detalle', inp('od' + i, o.detalle || '', 'placeholder="Día completo, desayuno y almuerzo"'))}</div>
      <div class="op-grid op-grid4">${campo('Adulto USD', inp('oa' + i, deCent(o.adulto)))}${campo('Niño USD', inp('on' + i, deCent(o.nino), 'placeholder="vacío = no aplica"'))}${campo('Infante USD', inp('oi' + i, deCent(o.infante)))}${campo('Día del viaje', inp('oy' + i, o.dia || '', 'type="number" min="1"'))}</div><input type="hidden" name="oid${i}" value="${esc(o.id || '')}"></div>`;
    const filaH = (h, i) => `<div class="op-3">${inp('ht' + i, h.nombre || '', 'placeholder="Hotel / categoría"')}${inp('hd' + i, h.detalle || '', 'placeholder="Detalle"')}${inp('hx' + i, h.extra_pp ? deCent(h.extra_pp) : '', 'placeholder="USD extra por persona (0 = incluido)"')}<input type="hidden" name="hid${i}" value="${esc(h.id || '')}"></div>`;
    const ops = ex.opcionales.concat([{}, {}, {}]).slice(0, Math.max(3, ex.opcionales.length + 2));
    const hs = ex.hoteles.concat([{}, {}, {}, {}]).slice(0, 4);
    const o = await modal(`Opcionales y hoteles · ${p.nombre}`, `<h4>Hoteles a elegir</h4><p class="op-mut">El primero es el que ya está en el precio (0). Los otros, cuánto suman (o restan, con signo menos) por persona.</p>${hs.map(filaH).join('')}
      <h4>Opcionales</h4><p class="op-mut">Descuento niño sugerido: ${cfg.descuento_nino_pct || 0}% (Ajustes).</p>${ops.map(filaO).join('')}
      <label class="op-check"><input type="checkbox" name="acepta" ${ex.acepta !== 0 ? 'checked' : ''}> Mostrar el botón "Acepto la propuesta" aunque no haya extras</label>`, { ancho: 760 });
    if (!o) return false;
    const opcionales = ops.map((_, i) => ({ id: o['oid' + i] || 'o' + (i + 1) + Date.now().toString(36).slice(-3), titulo: o['ot' + i], detalle: o['od' + i], adulto: aCent(o['oa' + i]) || 0, nino: aCent(o['on' + i]) || 0, infante: aCent(o['oi' + i]) || 0, dia: Number(o['oy' + i]) || null })).filter((x) => x.titulo);
    const hoteles = hs.map((_, i) => ({ id: o['hid' + i] || 'h' + (i + 1), nombre: o['ht' + i], detalle: o['hd' + i], extra_pp: aCent(o['hx' + i]) || 0 })).filter((x) => x.nombre);
    try { await api(`propuestas/${p.id}/extras`, { method: 'PUT', body: { opcionales, hoteles, acepta: !!o.acepta } }); aviso('Guardado: ya se ve en el link'); return true; } catch (e) { falla(e); return false; }
  }

  // ---------- AYUDA: manual del equipo ----------
  const MANUAL = [
    ['Empezar', 'Quién soy en este dispositivo', 'La primera vez elige tu nombre arriba: queda en el historial de cada cambio.'],
    ['Vender', 'Opcionales y hoteles en la propuesta', 'En la sección Propuestas toca "Opcionales y hoteles". Carga hasta 4 hoteles (el primero va incluido, los otros con lo que suman por persona) y opcionales con precio de adulto, niño e infante. El cliente los ve en su link, elige y toca "Acepto la propuesta". Te llega el aviso en Propuestas.'],
    ['Vender', 'Tarifas para peruanos, CAN y extranjeros', 'En el tarifario cada tarifa puede ser para todos o solo para peruanos, Comunidad Andina o extranjeros. La cotización elige sola según el país del pedido; si no hay una específica usa la de "Todos".'],
    ['Vender', 'Confirmar la venta', 'En Ventas › "+ Nueva venta". Elige modalidad (seña + saldo, total o cuotas), la seña (50 % por defecto) y el asesor. Cada línea pasa a ser un servicio Pendiente y lo que eligió el cliente entra aparte.'],
    ['Cobrar', 'Registrar un pago', 'Cobros › Registrar pago. Pon el N° de operación y sube el voucher: si la foto o el número ya se usaron te aviso. Si paga un pasajero solo, elígelo en "Lo paga". Cada pago tiene su recibo.'],
    ['Cobrar', 'Link de pago y recargo', 'Cobros › Link de pago: pones el monto final, con el recargo ya incluido si lleva. Generas el link en tu pasarela por ese monto, lo pegas y se manda por WhatsApp.'],
    ['Cobrar', 'Saldo a favor', 'Si cancela y no se le devuelve todo, en la cancelación pon cuánto queda a favor (o "Dejar a favor del cliente"). En su próxima venta se usa con el medio "Saldo a favor".'],
    ['Cobrar', 'Cancelar una venta', 'Cobros › Cancelar la venta: motivo, cuánto retienes y cuánto queda a favor. Lo que se devuelve se registra como reembolso.'],
    ['Cobrar', 'Mi parte: ganancias y recojos', 'Pestaña Mi parte: abre el Excel de cada venta y pon el costo de cada servicio: sale la ganancia general y la tuya, que es el 50 % y puedes cambiar. También puedes escribir solo el total. El Excel se puede exportar. Anota cada vez que retiras. Te dice cuánto te queda por recoger. Solo lo ve el administrador.'],
    ['Operar', 'Servicios y reservas', 'Cada servicio pasa de Pendiente (no se pidió) a Reservado (se pidió) a Confirmado (con código). Se guarda al cambiar.'],
    ['Operar', 'Viajeros y pasaportes', 'Viajeros › "Leer pasaporte con IA" llena los datos desde la foto; revisa antes de guardar. Para grupos usa "Importar lista" pegando desde Excel. "Datos para emitir" baja un CSV para trenes y entradas.'],
    ['Cliente', 'Un solo link', 'El link de la propuesta cambia de etapa: Confirmación (el cliente toca "Confirmo") y después Travel Book (itinerario con el estado de cada reserva, documentos, avance de pago y reseña). Se maneja en Documentos.'],
    ['Cliente', 'Mensajes de WhatsApp', 'Los botones de enviar mandan por el WhatsApp de Luna Llena si el chat está abierto (o por WhatsApp Web si está conectado). Si no se puede, se abre WhatsApp con el texto listo. Los textos se editan en Ajustes › Mensajes.'],
    ['Cliente', 'Clientes, duplicados y cumpleaños', 'Clientes muestra solo a los que ya reservaron, con su viaje y su propuesta. Toca el nombre para ver su ficha (viajes, propuestas, saldo). "Posibles duplicados" une repetidos.'],
    ['Plata', 'Comisión de un intermediario', 'En Editar datos pon quién trajo la venta y el %. En Documentos sale el recibo de comisión.'],
    ['Plata', 'Gastos, equipo y resultado', 'Más › Gastos y equipo: carga los gastos del mes, confirma los fijos y define cómo cobra cada persona (fijo, bono por pedidos, comisión sobre tu ganancia). Cuando termina el mes, cierra su pago y márcalo como pagado. Cómo voy te muestra lo que te queda: tu ganancia menos equipo, pasarelas, marketing y gastos. Lo que paga la agencia te resta la mitad. Solo lo ve el administrador.'],
    ['Plata', 'Cómo voy y reportes', 'Cómo voy muestra el mes: vendido, cobrado, por cobrar y de dónde vienen los clientes. Abajo, reportes por mes, viaje, canal, asesor, intermediario o país, con CSV.'],
  ];
  function vistaAyuda(b) {
    const pintar = (q) => {
      const n = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const xs = MANUAL.filter((m) => (!['Mi parte: ganancias y recojos', 'Gastos, equipo y resultado'].includes(m[1]) || rol() === 'admin') && (!q || n(m.join(' ')).includes(n(q))));
      const grupos = [...new Set(xs.map((m) => m[0]))];
      b.querySelector('#op-man').innerHTML = grupos.map((g) => `<h4>${esc(g)}</h4>${xs.filter((m) => m[0] === g).map((m) => `<details class="op-card"><summary><b>${esc(m[1])}</b></summary><p>${esc(m[2])}</p></details>`).join('')}`).join('') || '<div class="op-vacio">No encontré nada con eso.</div>';
    };
    b.innerHTML = `${selectorAjustes('ayuda')}<div class="op-hdr"><h2>Ayuda</h2><input class="op-q" id="op-mq" placeholder="¿Cómo hago…?"></div><div id="op-man"></div>`;
    conectarSelector(b);
    b.querySelector('#op-mq').oninput = (e) => pintar(e.target.value);
    pintar('');
  }

  // ---------- estilos ----------
  const CSS = `
#view-op{--op-ok:var(--si,#1E7B4F);--op-warn:var(--masomenos,#B26B00);--op-bad:var(--danger,#C0392B)}
#view-op .op-tabs,#view-op .op-subtabs{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--line);margin-bottom:14px}
@media(max-width:600px){#view-op :is(.op-tabs,.op-subtabs){flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;scrollbar-width:none}#view-op :is(.op-tabs,.op-subtabs)>:is(a,button){white-space:nowrap;flex:none}}
#view-op .op-tabs>button{background:none;border:0;font-family:inherit;cursor:pointer}#view-op .op-kpi .btn{align-self:flex-start;margin-top:8px}
.op-menu{position:fixed;z-index:60;min-width:190px;display:flex;flex-direction:column;padding:6px;background:var(--surface);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow-lift,0 10px 40px rgba(0,0,0,.18))}.op-menu button{background:none;border:0;border-radius:8px;padding:10px 12px;font:inherit;font-size:14px;color:var(--ink);text-align:left;cursor:pointer}.op-menu button:is(:hover,:focus-visible){background:var(--surface-2);outline:none}.op-menu .rojo{color:var(--danger)}
#view-op :is(.op-tabs>button,.op-tabs a,.op-subtabs a){padding:8px 12px;color:var(--ink-2);text-decoration:none;border-bottom:2px solid transparent;font-weight:600;font-size:14px}
#view-op .op-tabs>button[aria-current="true"],#view-op .op-tabs a[aria-current="true"],#view-op .op-subtabs a[aria-current="true"]{color:var(--ink);border-color:var(--brand)}
#view-op .op-tabla a:not(.btn){color:inherit;text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:3px}#view-op .op-tabla a:not(.btn):hover{text-decoration-color:currentColor}
#view-op .op-ajsw{margin:0 0 12px}
#view-op .op-hdr{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:6px 0 12px}#view-op .op-hdr h2,#view-op .op-hdr h3{margin:0}
#view-op .op-acc{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
#view-op .op-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-bottom:12px}
#view-op .op-grid1{grid-template-columns:1fr}#view-op .op-grid2{grid-template-columns:repeat(auto-fit,minmax(340px,1fr))}#view-op .op-grid3{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}#view-op .op-grid4{grid-template-columns:repeat(auto-fit,minmax(180px,1fr))}
#view-op .op-card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius,10px);padding:12px 14px;margin-bottom:12px}
#view-op .op-card.rojo{border-left:4px solid var(--op-bad)}#view-op .op-card.ambar{border-left:4px solid var(--op-warn)}
#view-op .op-card-h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}
#view-op .op-n{background:var(--surface-2);border-radius:20px;padding:0 8px;font-size:12px;font-weight:700}
#view-op .op-fila{display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-top:1px solid var(--line-soft,var(--line));color:var(--ink);text-decoration:none;align-items:center;flex-wrap:wrap}
#view-op .op-fila small,#view-op .op-mut{color:var(--ink-3);font-size:13px}#view-op a.op-fila:hover{background:var(--surface-2)}
#view-op .op-vacio{color:var(--ink-3);font-size:14px;padding:6px 0}
#view-op .op-hora{font-variant-numeric:tabular-nums;color:var(--brand)}
#view-op .op-est{font-style:normal;font-size:11px;font-weight:700;padding:1px 6px;border-radius:4px;background:var(--surface-2)}#view-op .op-est.confirmado{color:var(--op-ok)}#view-op .op-est.reservado{color:var(--op-warn)}#view-op .op-est.pendiente{color:var(--op-bad)}
#view-op .op-tabla-w{overflow-x:auto}#view-op .op-tabla{width:100%;border-collapse:collapse;font-size:14px}#view-op .op-tabla th,#view-op .op-tabla td{padding:7px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
#view-op .op-tabla td,#view-op .op-tabla th{white-space:normal;overflow:visible;text-overflow:clip;max-width:none}#view-op .op-tabla select{min-width:118px}#view-op .op-tabla th{font-size:12px;color:var(--ink-3);font-weight:600}#view-op .op-tabla .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}#view-op .op-tabla tbody tr[data-id]{cursor:pointer}#view-op .op-tabla tbody tr[data-id]:hover{background:var(--surface-2)}
#view-op .op-tabla tr.anulado td{opacity:.45;text-decoration:line-through}#view-op .op-tabla tr.sosp td{background:color-mix(in srgb,var(--op-bad) 8%,transparent)}#view-op .op-tabla tr.pasada td{color:var(--ink-3)}
#view-op .op-tabla input,#view-op .op-tabla select{font:inherit;font-size:13px;padding:3px 5px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--ink);margin-top:3px}
#view-op .op-serv tr.confirmado{box-shadow:inset 3px 0 var(--op-ok)}#view-op .op-serv tr.reservado{box-shadow:inset 3px 0 var(--op-warn)}#view-op .op-serv tr.pendiente{box-shadow:inset 3px 0 var(--op-bad)}#view-op .op-serv tr.cancelado td{opacity:.4}
#view-op .op-qs{white-space:nowrap;display:inline-block;font-size:12px;font-weight:700;padding:3px 8px;border-radius:6px;background:var(--surface-2);color:var(--ink-2);border:0;cursor:pointer;font-family:inherit;margin:2px 0}
#view-op .op-qs.urg{background:color-mix(in srgb,var(--op-bad) 14%,transparent);color:var(--op-bad)}#view-op .op-qs.ok{color:var(--op-ok)}#view-op .op-qs.cobrar:not(.urg){color:var(--op-warn)}
#view-op .op-chip{display:inline-block;font-size:11px;font-weight:700;padding:2px 7px;border-radius:4px;background:var(--surface-2);color:var(--ink-2);vertical-align:middle}#view-op .op-chip.cancelada{color:var(--op-bad)}#view-op .op-chip.pagada,#view-op .op-chip.finalizada{color:var(--op-ok)}
#view-op .op-q{padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);min-width:220px}
#view-op select,#view-op input[type=month]{padding:5px 8px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink)}
#view-op .op-aviso{background:color-mix(in srgb,var(--op-warn) 12%,transparent);border-left:3px solid var(--op-warn);padding:8px 12px;border-radius:6px;margin:8px 0;font-size:14px}#view-op .op-aviso.rojo{background:color-mix(in srgb,var(--op-bad) 10%,transparent);border-color:var(--op-bad)}#view-op .op-aviso.ok{background:color-mix(in srgb,var(--op-ok) 10%,transparent);border-color:var(--op-ok)}
#view-op .op-vh{margin-bottom:10px}#view-op .op-vh-t{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:6px}#view-op .op-vh h2{margin:0 0 4px}
#view-op .op-faltan{margin-top:10px;padding:10px 12px;background:var(--surface);border:1px solid var(--line);border-radius:10px;display:flex;gap:6px;flex-wrap:wrap;align-items:center}#view-op .op-faltan.ok{color:var(--op-ok);font-weight:700}
#view-op .op-guia{list-style:none;padding:0;margin:0}#view-op .op-guia li{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 14px;border:1px solid var(--line);border-radius:10px;margin-bottom:8px;background:var(--surface)}
#view-op .op-guia li div{display:flex;flex-direction:column}#view-op .op-guia li .btn,#view-op .op-acc .btn{white-space:nowrap}#view-op .op-guia li small{color:var(--ink-3)}#view-op .op-guia li.ok{opacity:.65}#view-op .op-guia li.ok b::after{content:" ✓";color:var(--op-ok)}#view-op .op-guia li.act{border-color:var(--brand);box-shadow:0 0 0 1px var(--brand)}
#view-op .op-tabla .op-gan[readonly]{background:var(--surface-2)}#view-op .op-tabla .op-gan{width:104px;text-align:right;margin:0;font-size:14px;padding:6px 8px}@media(max-width:600px){#view-op .op-gan-t{display:none}#view-op .op-tabla .op-gan{width:84px}}
#view-op .op-kpi{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:2px}#view-op .op-kpi b{font-size:22px;font-variant-numeric:tabular-nums}#view-op .op-kpi small{color:var(--ink-3)}#view-op .op-kpi.rojo b{color:var(--op-bad)}#view-op .op-kpi.ambar b{color:var(--op-warn)}#view-op .op-kpi.mut b{color:var(--ink-3)}
#view-op .op-pas{background:none;border:0;padding:0;font:inherit;font-size:12px;color:var(--ink-3);text-decoration:underline;text-underline-offset:3px;cursor:pointer}#view-op .op-pas.falta{color:var(--op-warn)}#view-op .op-fin-m{min-width:0;width:110px;text-align:right}#view-op .op-aviso a{color:inherit}
#view-op .op-anio{display:block;width:100%;min-width:560px;max-width:900px;height:auto}#view-op .op-anio line{stroke:var(--line);stroke-width:1}#view-op .op-anio .op-barra{fill:var(--brand)}#view-op .op-anio g:hover .op-barra{opacity:.8}#view-op .op-anio text{font-size:12px;text-anchor:middle;fill:var(--ink-2);font-variant-numeric:tabular-nums}#view-op .op-anio .eje{fill:var(--ink-3)}
#view-op .op-bar{height:8px;background:var(--surface-2);border-radius:8px;overflow:hidden;margin:6px 0 10px}#view-op .op-bar i{display:block;height:100%;background:var(--brand)}
#view-op .op-kv{width:100%;font-size:14px}#view-op .op-kv td{padding:4px 0}#view-op .op-kv td:last-child{text-align:right;font-variant-numeric:tabular-nums}#view-op .op-kv .fuerte td{font-weight:700;border-top:1px solid var(--line)}#view-op .rojo{color:var(--op-bad)}
#view-op .op-f,.op-dlg .op-f{display:flex;flex-direction:column;gap:3px;margin-bottom:8px;font-size:13px}#view-op .op-f span,.op-dlg .op-f span{color:var(--ink-2);font-weight:600}#view-op .op-f small,.op-dlg .op-f small{color:var(--ink-3)}
#view-op .op-f input,#view-op .op-f select,#view-op .op-f textarea,.op-dlg input,.op-dlg select,.op-dlg textarea{font:inherit;font-size:14px;padding:7px 9px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);width:100%;box-sizing:border-box}
#view-op .op-2,.op-dlg .op-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}#view-op .op-3,.op-dlg .op-3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
#view-op .op-check,.op-dlg .op-check{display:flex;gap:8px;align-items:center;font-size:14px;margin:6px 0}#view-op .op-check input,.op-dlg .op-check input{width:auto}
#view-op .op-link{display:flex;gap:6px;margin:8px 0}#view-op .op-link input,.op-dlg .op-link input{flex:1;font-size:13px}
#view-op .op-botonera{display:flex;gap:6px;flex-wrap:wrap}
#view-op .op-prio{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:var(--ink-3)}#view-op .op-prio.urgente{background:var(--op-bad)}#view-op .op-prio.alta{background:var(--op-warn)}
#view-op h4{margin:12px 0 2px;font-size:13px;color:var(--ink-2)}
#view-op details.op-card summary{cursor:pointer}#view-op details.op-card p{margin:8px 0 0;color:var(--ink-2)}
.op-xl-w{overflow:auto;border:1px solid var(--line);border-radius:10px;background:var(--surface)}.op-xl{width:100%;border-collapse:separate;border-spacing:0;font-size:15px}.op-xl th,.op-xl td{padding:9px 12px;border-bottom:1px solid var(--line);border-right:1px solid var(--line);text-align:left;vertical-align:middle}.op-xl :is(th,td):last-child{border-right:0}.op-xl th{background:var(--surface-2);font-size:13px;font-weight:600;color:var(--ink-2);position:sticky;top:0;z-index:1}.op-xl .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.op-xl .op-xl-n{color:var(--ink)}#view-op a.btn{text-decoration:none}.op-xl .op-xl-d{width:44px;color:var(--ink-3)}.op-xl .op-xl-s td{background:var(--surface-2);font-weight:600;font-size:14px}
.op-xl tfoot td{background:var(--surface-2);position:sticky;bottom:0;z-index:1;border-bottom:0;border-top:1px solid var(--line)}.op-xl-full{max-height:calc(100vh - 270px);min-height:320px}
.op-xl td.op-xl-g{padding:0;width:150px;height:1px}#view-op .op-xl .op-gan{box-sizing:border-box;width:100%;height:100%;min-height:46px;margin:0;border:0;border-radius:0!important;padding:0 12px;background:transparent;color:var(--ink);font:inherit;text-align:right;font-variant-numeric:tabular-nums}#view-op .op-xl .op-gan[data-k="m"]{font-weight:600}#view-op .op-xl .op-gan:hover{background:var(--surface-2)}#view-op .op-xl .op-gan.falta{background:color-mix(in srgb,var(--op-warn) 10%,transparent)}#view-op .op-xl .op-gan:focus{outline:2px solid var(--accent);outline-offset:-2px;background:var(--surface)}.op-xl .op-gan::placeholder{color:var(--ink-3);opacity:1}
@media(max-width:700px){.op-xl-full{max-height:none}.op-xl,.op-xl :is(tbody,tfoot){display:block}.op-xl :is(thead,.op-xl-d){display:none}.op-xl tr{display:grid;grid-template-columns:1fr 1fr 1fr;border-bottom:1px solid var(--line)}.op-xl .op-xl-s{display:block}.op-xl .op-xl-s td{display:block;max-width:none;width:auto}.op-xl td{border-bottom:0}#view-op .op-xl .op-xl-n{grid-column:1/3;border-right:0;white-space:normal;overflow:visible;max-width:none}.op-xl .op-xl-p{border-right:0}.op-xl td[data-l]{width:auto;height:auto;border-top:1px solid var(--line)}.op-xl td[data-l]::before{content:attr(data-l);display:block;font-size:12px;font-weight:400;color:var(--ink-3);text-align:right;white-space:nowrap}.op-xl td.op-xl-g::before{padding:6px 8px 0}#view-op .op-xl .op-gan{height:38px;min-height:0;padding:0 8px;font-size:16px}.op-xl tfoot{position:sticky;bottom:0;z-index:1}.op-xl tfoot td{position:static;padding:7px 8px}}
.op-dlg details summary{cursor:pointer;margin:8px 0}.op-dlg h4{margin:12px 0 4px;font-size:13px}
.op-dlg{border:1px solid var(--line);border-radius:12px;padding:0;width:calc(100% - 32px);background:var(--surface);color:var(--ink);box-shadow:var(--shadow-lift,0 10px 40px rgba(0,0,0,.25))}.op-dlg::backdrop{background:rgba(0,0,0,.4)}
.op-dlg form{padding:18px 20px}.op-dlg h3{margin:0 0 12px}.op-dlg-b{max-height:65vh;overflow:auto}.op-dlg-a{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}.op-dlg .op-mut{color:var(--ink-3);font-size:13px}.op-dlg .op-card{border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin:8px 0}.op-dlg .op-aviso{background:var(--surface-2);padding:8px 10px;border-radius:6px;margin:6px 0;font-size:14px}.op-dlg .rojo{color:var(--danger)}
.op-toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:var(--ink,#161616);color:var(--surface,#fff);padding:10px 16px;border-radius:8px;z-index:9999;font-size:14px;max-width:90vw;box-shadow:0 6px 20px rgba(0,0,0,.25)}.op-toast.malo{background:var(--danger,#C0392B);color:#fff}
@media (max-width:640px){#view-op .op-cli{min-width:820px}#view-op .op-2,#view-op .op-3,.op-dlg .op-2,.op-dlg .op-3{grid-template-columns:1fr}#view-op .op-q{min-width:0;width:100%}}`;

  // Lo que usa Operación (operacion-4c1f6a.js): las mismas ventanas y el mismo registro de pagos, sin repetirlos.
  const listo = async () => { if (!document.getElementById('op-body')) esqueleto(); if (!cfg) cfg = await api('config'); };
  const cobrar = async (id, alGuardar) => { await listo(); return registrarPago(await api('ventas/' + id), undefined, alGuardar); };
  const nuevaVenta = async () => { await listo(); return ventaDesdeCotizacion(); };
  window.op = { mostrar, ruta: rutaTxt, setRuta, extras, adjuntador, abrirArchivo, cobrar, nuevaVenta, ui: { api, esc, modal, campo, inp, sel, leerArchivo, aviso, money, listo } };
})();
