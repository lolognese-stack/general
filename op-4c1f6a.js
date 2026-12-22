/* Operación: posventa y plata (ideas del manual de Hub de Viajes, código propio).
   Sección del panel #/op/<pestaña> y #/op/venta/<id>[/<pestaña>]. Habla solo con /api/op/*.
   El rol 'operativo' (guías y choferes) ve Hoy, Ventas y Calendario, sin montos.
   Lo de operar en destino (servicios del día, hojas, guía, chofer, punto de recojo, cartel y
   recordatorio antes del viaje) se sacó de la pantalla el 16/12/2026: las columnas siguen en la base. */
(function () {
  'use strict';
  const R = () => document.getElementById('view-op');
  const rol = () => window.crmRol || 'cliente';
  const esOp = () => rol() === 'operativo';
  const esEquipo = () => rol() === 'admin' || rol() === 'cliente';
  let ruta = { tab: 'hoy', venta: null, sub: 'guia' };
  let cfg = null;
  let fichaActual = null;
  const estado = { ventasFiltro: 'proximas', ventasQ: '', mesCal: '', diaCal: '', mesFin: '', mesNum: '', finTab: 'gastos', cliQ: '' };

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
  const TABS = [['hoy', 'Hoy'], ['ventas', 'Ventas'], ['calendario', 'Calendario'], ['propuestas', 'Propuestas'], ['clientes', 'Clientes'], ['finanzas', 'Finanzas'], ['numeros', 'Cómo voy'], ['biblioteca', 'Biblioteca'], ['ajustes', 'Ajustes'], ['ayuda', 'Ayuda']];
  // Ayuda vive dentro de Ajustes (selector Ajustes | Ayuda). Quien no tiene Ajustes (guías, cotizador) la sigue viendo como pestaña.
  const tabsBase = () => (esOp() ? TABS.filter(([k]) => ['hoy', 'ventas', 'calendario', 'ayuda'].includes(k)) : rol() === 'cotizador' ? TABS.filter(([k]) => !['finanzas', 'numeros', 'ajustes'].includes(k)) : TABS);
  const conAjustes = () => tabsBase().some(([k]) => k === 'ajustes');
  const tabsVisibles = () => (conAjustes() ? tabsBase().filter(([k]) => k !== 'ayuda') : tabsBase());
  const selectorAjustes = (k) => (conAjustes() ? `<div class="cv-vswitch op-ajsw">${[['ajustes', 'Ajustes'], ['ayuda', 'Ayuda']].map(([v, t]) => `<button type="button" data-op-ir="${v}" aria-current="${v === k}">${t}</button>`).join('')}</div>` : '');
  const conectarSelector = (b) => b.querySelectorAll('[data-op-ir]').forEach((x) => { x.onclick = () => ir(x.dataset.opIr); });
  function esqueleto() {
    R().innerHTML = `<style>${CSS}</style><div class="op-tabs" id="op-tabs"></div><div id="op-quien"></div><div id="op-body"><div class="ag-empty">Cargando…</div></div>`;
  }
  function pintarTabs() {
    const t = ruta.venta ? 'ventas' : ruta.tab === 'ayuda' && conAjustes() ? 'ajustes' : ruta.tab;
    document.getElementById('op-tabs').innerHTML = tabsVisibles().map(([k, n]) => `<a href="#/op/${k}" aria-current="${k === t}">${n}</a>`).join('');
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
    if (!tabsVisibles().some(([k]) => k === ruta.tab) && !(ruta.tab === 'ayuda' && conAjustes())) ruta.tab = 'hoy';
    pintarTabs();
    const b = document.getElementById('op-body');
    try {
      if (ruta.venta) return await vistaVenta(b);
      ({ hoy: vistaHoy, ventas: vistaVentas, calendario: vistaCalendario, propuestas: vistaPropuestas, clientes: vistaClientes, finanzas: vistaFinanzas, numeros: vistaNumeros, biblioteca: vistaBiblioteca, ajustes: vistaAjustes, ayuda: vistaAyuda }[ruta.tab] || vistaHoy)(b);
    } catch (e) { b.innerHTML = `<div class="ag-empty">No se pudo cargar: ${esc(e.message)}</div>`; }
  }
  function setRuta(s) {
    const p = String(s || '').split('/').filter(Boolean);
    if (p[0] === 'venta' && p[1]) ruta = { tab: 'ventas', venta: p[1], sub: p[2] || ruta.sub || 'guia' };
    else ruta = { tab: p[0] || 'hoy', venta: null, sub: 'guia' };
  }
  const rutaTxt = () => (ruta.venta ? `venta/${ruta.venta}/${ruta.sub}` : ruta.tab);
  const ir = (r) => { location.hash = '#/op/' + r; };

  // ---------- HOY ----------
  async function vistaHoy(b) {
    b.innerHTML = '<div class="ag-empty">Cargando el día…</div>';
    const d = await api('hoy');
    const lista = (titulo, items, fila, vacio = 'Nada por aquí', tono = '') => `<div class="op-card ${tono}"><div class="op-card-h"><b>${titulo}</b><span class="op-n">${items.length}</span></div>${items.length ? items.map(fila).join('') : `<div class="op-vacio">${vacio}</div>`}</div>`;
    const lv = (v, extra = '') => `<a class="op-fila" href="#/op/venta/${v.id}"><span>${esc(v.nombre)}${extra}</span><small>${esc(v.producto_nombre || v.texto || '')}</small></a>`;
    b.innerHTML = `
      <div class="op-hdr"><h2>Hoy · ${fc(d.hoy)}</h2><div class="op-acc">
        ${esOp() ? '' : '<button class="btn btn-sm btn-primary" id="op-tarea">+ Tarea</button>'}</div></div>
      <div class="op-grid">
        ${lista('Salen hoy', d.salen, (v) => lv(v, ` · ${v.adultos + v.menores} pax`))}
        ${lista('Regresan hoy', d.regresan, (v) => lv(v))}
      </div>
      ${d.tareas.length ? `<div class="op-grid op-grid1">${lista('Tareas', d.tareas, (t) => `<div class="op-fila"><span><i class="op-prio ${t.prioridad}"></i>${esc(t.titulo)}${t.venta_id ? ` · <a href="#/op/venta/${t.venta_id}">${esc(t.venta_cliente || 'venta')}</a>` : ''}</span><small>${esc(t.para)}${t.vence ? ' · vence ' + fc(t.vence) : ''}${t.nota ? ' · ' + esc(t.nota) : ''} <button class="btn btn-sm btn-ghost" data-tarea="${t.id}">Hecha</button></small></div>`)}</div>` : ''}
      <div class="op-grid">
        ${esOp() ? '' : lista('Cobros vencidos', d.cobros_vencidos, (c) => lv({ id: c.id, nombre: c.nombre, producto_nombre: `${money(c.monto)} · viaja ${fc(c.fecha_inicio)}` }), 'Nadie debe nada vencido', d.cobros_vencidos.length ? 'rojo' : '')}
        ${esOp() ? '' : lista('Cobros próximos (14 días)', d.cobros_proximos, (c) => lv({ id: c.id, nombre: c.nombre, producto_nombre: `${money(c.monto)} · vence ${fc(c.fecha)}` }))}
        ${lista('Reservas por confirmar (15 días)', d.reservas_por_confirmar, (v) => lv({ ...v, producto_nombre: `${v.texto} · viaja ${fc(v.fecha_inicio)}` }), 'Todo reservado', d.reservas_por_confirmar.length ? 'ambar' : '')}
        ${lista('Travel Book sin enviar', d.documentos, (v) => lv({ ...v, producto_nombre: 'viaja ' + fc(v.fecha_inicio) }))}
        ${lista('El cliente confirmó', d.confirmaron, (v) => lv({ ...v, producto_nombre: 'confirmó ' + fc(v.en) }), 'Sin confirmaciones nuevas')}
        ${lista('Piden corregir algo', d.corregir, (v) => lv({ ...v, producto_nombre: v.texto }), 'Sin pedidos', d.corregir.length ? 'rojo' : '')}
        ${esOp() ? '' : lista('Pagar a proveedores (7 días)', d.proveedores_pagar.concat(d.servicios_pagar), (g) => g.venta_id ? lv({ id: g.venta_id, nombre: g.proveedor_nombre || g.descripcion, producto_nombre: `${g.descripcion} · ${esc(g.cliente)} · antes del ${fc(g.pagar_antes)}` }) : `<a class="op-fila" href="#/op/finanzas"><span>${esc(g.proveedor_nombre || '')} ${esc(g.serie || '')}-${esc(g.numero || '')}</span><small>${money(g.saldo, g.moneda)} · vence ${fc(g.vence)}</small></a>`)}
        ${esOp() ? '' : lista('Por liquidar', d.por_liquidar, (v) => lv({ ...v, producto_nombre: 'volvió ' + fc(v.fecha_fin) }))}
        ${esOp() ? '' : lista('Pedir reseña', d.resenas, (v) => lv({ ...v, producto_nombre: 'volvió ' + fc(v.fecha_fin) }))}
        ${esOp() ? '' : lista('Propuestas sin respuesta (+3 días)', d.propuestas_abiertas, (p) => `<a class="op-fila" href="#/cotizaciones/pedido/${p.pedido_id}"><span>${esc(p.nombre)}</span><small>${p.aperturas ? `la abrió ${p.aperturas} ${p.aperturas === 1 ? 'vez' : 'veces'}, última ${fc(p.ultima_apertura)}` : 'sin abrir'}${p.valid_until && p.ultima_apertura && p.ultima_apertura.slice(0, 10) > p.valid_until ? ' · <b>la abrió después de vencer</b>' : ''}</small></a>`)}
        ${esOp() ? '' : lista('Leads sin tocar (+7 días)', d.leads_quietos, (l) => `<a class="op-fila" href="#/leads/pipeline?q=${encodeURIComponent(l.nombre)}"><span>${esc(l.nombre)}</span><small>${esc(l.etapa.replace(/_/g, ' '))} · último movimiento ${fc(l.actualizado_en)}</small></a>`)}
        ${esOp() || !d.aceptadas ? '' : lista('Aceptaron la propuesta', d.aceptadas, (p) => `<a class="op-fila" href="#/op/propuestas"><span><b>${esc(p.nombre)}</b></span><small>${fc(p.aceptada_en)}${p.eleccion && p.eleccion.total_cent ? ' · ' + money(p.eleccion.total_cent) : ''} · crear la venta</small></a>`, 'Nadie aceptó todavía', d.aceptadas.length ? 'ambar' : '')}
        ${esOp() || !d.comisiones ? '' : lista('Comisiones por pagar', d.comisiones, (v) => lv({ ...v, producto_nombre: `${esc(v.intermediario || '')} · ${v.comision_pct}% = ${money(Math.round(v.total_centavos * v.comision_pct / 100))}` }), 'Sin comisiones pendientes')}
        ${esOp() || !d.biblioteca ? '' : `<a class="op-card ${d.biblioteca.vencidas || d.biblioteca.sin_tarifa ? 'ambar' : ''}" href="#/op/biblioteca" style="text-decoration:none;color:inherit"><div class="op-card-h"><b>Biblioteca</b><span class="op-n">${d.biblioteca.total}</span></div><div class="op-vacio">${d.biblioteca.total ? `${d.biblioteca.vencidas} con la tarifa vencida · ${d.biblioteca.por_vencer} vencen en 30 días · ${d.biblioteca.sin_tarifa} sin tarifa` : 'Tarifas al día ✓'}</div></a>`}
        ${lista('Cumpleaños (7 días)', d.cumples, (c) => `<div class="op-fila"><span>🎂 ${esc(c.nombre)}</span><small>${c.en_dias === 0 ? '<b>hoy</b>' : 'en ' + c.en_dias + ' días'} ${c.whatsapp && !c.saludado ? `<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" data-saludo="${c.id}" href="${waUrl(c.whatsapp, msg('cumple', { nombre: c.nombre.split(' ')[0] }))}">Saludar</a>` : c.saludado ? '✓ saludado' : ''}</small></div>`, 'Nadie cumple esta semana')}
      </div>`;
    // Aviso emergente una vez por sesión: lo urgente del día.
    if (!esOp() && !sessionStorage.getItem('op_avisado')) {
      const urg = [d.cobros_vencidos.length && `${d.cobros_vencidos.length} cobro${d.cobros_vencidos.length === 1 ? '' : 's'} vencido${d.cobros_vencidos.length === 1 ? '' : 's'}`, d.corregir.length && `${d.corregir.length} cliente${d.corregir.length === 1 ? '' : 's'} pide${d.corregir.length === 1 ? '' : 'n'} corregir`, (d.aceptadas || []).length && `${d.aceptadas.length} aceptó la propuesta`, d.salen.length && `${d.salen.length} sale${d.salen.length === 1 ? '' : 'n'} hoy`].filter(Boolean);
      try { sessionStorage.setItem('op_avisado', '1'); } catch (e) {}
      if (urg.length) aviso('Hoy: ' + urg.join(' · '), d.cobros_vencidos.length > 0 || d.corregir.length > 0);
    }
    const bt = b.querySelector('#op-tarea'); if (bt) bt.onclick = () => nuevaTarea();
    b.querySelectorAll('[data-tarea]').forEach((x) => x.onclick = async () => { const nota = prompt('Nota (opcional)') ?? null; if (nota === null) return; try { await api(`tareas/${x.dataset.tarea}/cerrar`, { body: { nota } }); vistaHoy(b); } catch (e) { falla(e); } });
    b.querySelectorAll('[data-saludo]').forEach((x) => x.addEventListener('click', () => api(`clientes/${x.dataset.saludo}/saludado`, { body: {} }).catch(() => {})));
  }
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
      <input id="op-vq" class="op-q" placeholder="Buscar cliente o viaje" value="${esc(estado.ventasQ)}">
      ${sel('f', [['proximas', 'Próximas y en curso'], ['pasadas', 'Ya viajaron'], ['todas', 'Todas'], ['canceladas', 'Canceladas']], estado.ventasFiltro).replace('<select', '<select id="op-vf"')}
      ${esEquipo() || rol() === 'cotizador' ? '<button class="btn btn-sm btn-primary" id="op-nueva">+ Venta desde cotización</button>' : ''}</div></div><div id="op-vl"><div class="ag-empty">Cargando…</div></div>`;
    const cargarLista = async () => {
      const l = await api(`ventas?filtro=${estado.ventasFiltro}&q=${encodeURIComponent(estado.ventasQ)}`);
      const el = document.getElementById('op-vl'); if (!el) return;
      if (!l.length) { el.innerHTML = '<div class="ag-empty">No hay ventas con ese filtro.</div>'; return; }
      const porAtender = l.filter((v) => v.que_sigue.faltan.some((f) => f.urgente)).length;
      el.innerHTML = `${porAtender ? `<div class="op-aviso">${porAtender} venta${porAtender === 1 ? '' : 's'} con algo urgente.</div>` : ''}<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Cliente</th><th>Viaje</th><th>Fechas</th><th>Pax</th>${esOp() ? '' : '<th class="n">Total</th><th class="n">Saldo</th>'}<th>Reservas</th><th>Qué sigue</th><th>Operativo</th></tr></thead><tbody>
        ${l.map((v) => { const q = v.que_sigue.principal; const urg = v.que_sigue.faltan.find((f) => f.tipo === q.tipo); return `<tr data-id="${v.id}"><td><b>${esc(v.nombre)}</b>${v.venta_padre_id ? ' <span class="op-chip">agregado</span>' : ''}</td><td>${esc(v.producto_nombre)}</td><td>${fc(v.fecha_inicio)}${v.fecha_fin ? ' – ' + fc(v.fecha_fin) : ''}</td><td>${v.adultos + v.menores}</td>
          ${esOp() ? '' : `<td class="n">${money(v.plata.total)}</td><td class="n">${v.plata.saldo > 0 ? money(v.plata.saldo) : '✓'}</td>`}<td>${v.servicios_n ? `${v.servicios_conf}/${v.servicios_n}` : '—'}</td>
          <td><span class="op-qs ${q.tipo} ${urg && urg.urgente ? 'urg' : ''}">${esc(q.texto)}</span>${v.que_sigue.faltan.length > 1 ? ` <small class="op-mut">+${v.que_sigue.faltan.length - 1}</small>` : ''}</td><td>${esc(v.operativo || '')}</td></tr>`; }).join('')}</tbody></table></div>`;
      el.querySelectorAll('tr[data-id]').forEach((tr) => { tr.onclick = () => ir('venta/' + tr.dataset.id); });
    };
    let t; b.querySelector('#op-vq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { estado.ventasQ = e.target.value; cargarLista().catch(falla); }, 250); };
    b.querySelector('#op-vf').onchange = (e) => { estado.ventasFiltro = e.target.value; cargarLista().catch(falla); };
    const bn = b.querySelector('#op-nueva'); if (bn) bn.onclick = () => ventaDesdeCotizacion();
    await cargarLista();
  }
  async function ventaDesdeCotizacion(cotizacionId) {
    let lista = [];
    try { lista = await api('cotizaciones'); } catch (e) { return falla(e); }
    if (!lista.length && !cotizacionId) return aviso('No hay cotizaciones aprobadas sin vender. Apruébala primero en Cotizaciones.', true);
    const pre = cotizacionId ? lista.find((c) => c.id === Number(cotizacionId)) : null;
    const adj = adjuntador();
    const crear = async (body) => { const f = await api('ventas/desde-cotizacion', { body }); aviso('Venta creada'); if (adj.cuantos) await adj.subir(f.venta.id); ir('venta/' + f.venta.id + '/guia'); };
    const o = await modal('Confirmar venta', `
      ${campo('Cotización aprobada', sel('cotizacion_id', lista.map((c) => [c.id, `${c.nombre} · ${c.variante ? 'Opción ' + c.variante + ' · ' : ''}${fc(c.fecha_inicio)} · ${money(c.total_venta_cent)}${c.estado !== 'aprobada' ? ' (sin aprobar)' : ''}`]), pre ? pre.id : ''))}
      ${campo('Nombre del viaje (lo ve el cliente)', inp('producto_nombre', '', 'placeholder="Ej: Cusco y Machu Picchu 6D/5N"'))}
      ${campo('Precio del viaje (USD)', inp('total', '', 'inputmode="decimal" autocomplete="off" required'), '<span id="op-nv-cot"></span>')}
      <label class="op-check"><input type="checkbox" name="con_tarjeta"> Paga con tarjeta: sumar ${cfg.recargo_tarjeta_pct}% de recargo</label>
      <div class="op-aviso" id="op-nv-paga" aria-live="polite"></div>
      <div class="op-2">${campo('Cómo paga', sel('modalidad', [['sena_saldo', 'Seña + saldo'], ['total', 'Pago total'], ['cuotas', 'En cuotas']], 'sena_saldo'))}${campo('Seña %', inp('sena_pct', cfg.sena_pct ?? 50, 'type="number" min="0" max="100"'))}</div>
      <div class="op-2">${campo('Saldo hasta', inp('saldo_limite', '', 'type="date"'), 'Vacío = 20 días antes de viajar')}${campo('Menores en el grupo', inp('menores', 0, 'type="number" min="0"'))}</div>
      <div class="op-2">${campo('Cuotas (si es en cuotas)', inp('cuotas_n', 3, 'type="number" min="1" max="24"'))}${campo('Primera cuota', inp('primera_cuota', sumarDias(hoyISO(), 30), 'type="date"'))}</div>
      <div class="op-3">${campo('Asesor', sel('asesor', [''].concat(cfg.equipo || []), usuario()))}${campo('Lo trajo (intermediario)', inp('intermediario', '', 'placeholder="Hotel, promotor, amigo…"'))}${campo('Comisión %', inp('comision_pct', '', 'type="number" min="0" max="50" step="0.5"'))}</div>
      <label class="op-check"><input type="checkbox" name="usar_eleccion" checked> Sumar lo que el cliente eligió en la propuesta (hotel y opcionales), si eligió algo</label>
      <div class="op-f"><span>Archivos</span><div id="op-nv-adj"></div></div>
      <p class="op-mut">Cada línea de la cotización pasa a ser un servicio con estado Pendiente. El lead queda como ganado y la venta recibe su número (LL-año-0001).</p>`, {
      ok: 'Crear venta',
      alAbrir: (d) => {
        adj.montar(d.querySelector('#op-nv-adj'));
        const q = (n) => d.querySelector(`[name="${n}"]`);
        let tocado = false;
        const deLaCot = () => { const c = lista.find((x) => String(x.id) === q('cotizacion_id').value); return c ? c.total_venta_cent + (q('usar_eleccion').checked ? c.eleccion_extra_cent || 0 : 0) : 0; };
        const pintar = () => {
          const base = deLaCot();
          if (!tocado) q('total').value = base ? deCent(base) : '';
          const t = aCent(q('total').value) || 0; const pct = q('con_tarjeta').checked ? cfg.recargo_tarjeta_pct : 0; const rec = Math.round(t * pct / 100);
          const sena = Math.round(t * (q('modalidad').value === 'total' ? 100 : Number(q('sena_pct').value) || 0) / 100);
          q('total').setCustomValidity(t > 0 ? '' : 'Pon un precio mayor a 0');
          d.querySelector('#op-nv-cot').textContent = t !== base ? `La cotización da ${money(base)}. Cambiarlo acá no toca la cotización.` : 'Es el de la cotización. Puedes cambiarlo.';
          d.querySelector('#op-nv-paga').innerHTML = `El cliente paga <b>${money(t + rec)}</b>${rec ? ` (${money(t)} + ${money(rec)} de recargo)` : ', sin recargo'}.${q('modalidad').value === 'total' ? '' : ` Seña: <b>${money(sena + Math.round(sena * pct / 100))}</b>.`}`;
        };
        q('total').oninput = () => { tocado = true; pintar(); };
        q('cotizacion_id').onchange = () => { tocado = false; pintar(); };
        ['usar_eleccion', 'con_tarjeta', 'modalidad'].forEach((n) => { q(n).onchange = pintar; });
        q('sena_pct').oninput = pintar;
        pintar();
      },
    });
    if (!o) return;
    o.total_centavos = aCent(o.total); delete o.total;
    try { await crear(o); }
    catch (e) {
      if (e.datos && e.datos.venta_id) return ir('venta/' + e.datos.venta_id);
      if (e.datos && e.datos.no_aprobada && await preguntar('La cotización no está aprobada. ¿Crear la venta igual?')) { try { await crear({ ...o, forzar: true }); } catch (e2) { falla(e2); } return; }
      falla(e);
    }
  }

  // ---------- FICHA DE VENTA ----------
  const SUBS = [['guia', 'Guía'], ['servicios', 'Servicios'], ['viajeros', 'Viajeros'], ['cobros', 'Cobros'], ['documentos', 'Documentos'], ['dinero', 'Dinero'], ['historial', 'Historial']];
  async function vistaVenta(b, recargar = true) {
    if (recargar || !fichaActual || fichaActual.venta.id !== ruta.venta) {
      if (!fichaActual || fichaActual.venta.id !== ruta.venta) b.innerHTML = '<div class="ag-empty">Cargando venta…</div>';
      fichaActual = await api('ventas/' + ruta.venta);
    }
    const f = fichaActual; const v = f.venta;
    const subs = SUBS.filter(([k]) => !(esOp() && (k === 'cobros' || k === 'dinero'))).concat(window.equipo && window.equipo.activo ? [['equipo', 'Conversación']] : []);
    if (!subs.some(([k]) => k === ruta.sub)) ruta.sub = 'guia';
    const pax = v.adultos + v.menores;
    const diasViaje = v.fecha_inicio ? dias(hoyISO(), v.fecha_inicio) : null;
    b.innerHTML = `<div class="op-venta">
      <div class="op-vh"><a href="#/op/ventas" class="op-mut">← Ventas</a>
        <div class="op-vh-t"><div><h2>${esc(v.nombre)} <span class="op-chip ${v.estado}">${EST_VENTA[v.estado] || v.estado}</span></h2>
          <div class="op-mut">${v.numero ? `<b>${esc(v.numero)}</b> · ` : ''}${esc(v.producto_nombre)} · ${fc(v.fecha_inicio)}${v.fecha_fin ? ' – ' + fc(v.fecha_fin) : ''} · ${pax} pax${v.whatsapp ? ` · <a href="${waUrl(v.whatsapp, '')}" target="_blank" rel="noopener">${esc(v.whatsapp)}</a>` : ''}${diasViaje !== null && diasViaje >= 0 ? ` · <b>viaja en ${diasViaje} día${diasViaje === 1 ? '' : 's'}</b>` : ''}</div>
          ${(() => { const et = (() => { try { return JSON.parse(v.etiquetas || '[]'); } catch (e) { return []; } })(); const bits = [v.grupo_nombre && `Grupo <b>${esc(v.grupo_nombre)}</b>${v.grupo_encargado ? ' (encargado ' + esc(v.grupo_encargado) + ')' : ''}`, v.asesor && 'Asesor ' + esc(v.asesor), !esOp() && v.intermediario && `Lo trajo ${esc(v.intermediario)}${v.comision_pct ? ' · ' + v.comision_pct + '%' : ''}`].filter(Boolean); return bits.length || et.length ? `<div class="op-mut">${bits.join(' · ')} ${et.map((t) => `<span class="op-chip">${esc(t)}</span>`).join(' ')}</div>` : ''; })()}
          ${f.saldo_cliente > 0 ? `<div class="op-aviso ok">El cliente tiene ${money(f.saldo_cliente)} a favor: úsalo en Cobros con el medio "Saldo a favor".</div>` : ''}
          ${f.padre ? `<div class="op-mut">Complementaria de <a href="#/op/venta/${f.padre.id}">${esc(f.padre.producto_nombre)}</a></div>` : ''}
          ${f.complementarias.length ? `<div class="op-mut">Agregados: ${f.complementarias.map((c) => `<a href="#/op/venta/${c.id}">${esc(c.producto_nombre)}</a>`).join(', ')}</div>` : ''}
          ${v.reprogramada_json ? `<div class="op-aviso">Reprogramada: ${JSON.parse(v.reprogramada_json).map((r) => `${fc(r.antes_inicio)} → ${fc(r.ahora_inicio)}`).join(' · ')}</div>` : ''}
          ${v.cliente_corregir && !v.cliente_confirmo_en ? `<div class="op-aviso rojo">El cliente pidió corregir: ${esc(v.cliente_corregir)}</div>` : ''}</div>
        <div class="op-acc">${esOp() ? '' : `<button class="btn btn-sm btn-ghost" id="op-editar">Editar datos</button><button class="btn btn-sm btn-ghost" id="op-tarea-v">+ Tarea</button>${v.estado !== 'cancelada' ? '<button class="btn btn-sm btn-ghost" id="op-compl">+ Agregar servicios (venta aparte)</button>' : ''}`}</div></div>
        ${f.que_sigue.faltan.length ? `<div class="op-faltan"><b>Faltan ${f.que_sigue.faltan.length} cosa${f.que_sigue.faltan.length === 1 ? '' : 's'}:</b> ${f.que_sigue.faltan.map((x) => `<button class="op-qs ${x.tipo} ${x.urgente ? 'urg' : ''}" data-ir="${{ cobrar: 'cobros', reservas: 'servicios', viajeros: 'viajeros', confirmacion: 'documentos', documentos: 'documentos', liquidar: 'dinero', resena: 'documentos' }[x.tipo] || 'guia'}">${esc(x.texto)}</button>`).join(' ')}</div>` : (v.estado !== 'cancelada' ? '<div class="op-faltan ok">Todo al día ✓</div>' : '')}
      </div>
      <div class="op-subtabs">${subs.map(([k, n]) => `<a href="#/op/venta/${v.id}/${k}" aria-current="${k === ruta.sub}">${n}</a>`).join('')}</div>
      <div id="op-sub"></div></div>`;
    b.querySelectorAll('[data-ir]').forEach((x) => { x.onclick = () => ir(`venta/${v.id}/${x.dataset.ir}`); });
    const be = b.querySelector('#op-editar'); if (be) be.onclick = () => editarDatos(v);
    const bt = b.querySelector('#op-tarea-v'); if (bt) bt.onclick = () => nuevaTarea(v.id);
    const bc = b.querySelector('#op-compl'); if (bc) bc.onclick = () => complementaria(v);
    const s = b.querySelector('#op-sub');
    // Conversación: el hilo de este viaje en el chat del equipo (lo ven también guías y choferes; nunca lleva montos).
    if (ruta.sub === 'equipo' && window.equipo) { s.style.maxWidth = '760px'; window.equipo.montar(s, 'venta', v.id); return; }
    s.style.maxWidth = '';
    ({ guia: subGuia, servicios: subServicios, viajeros: subViajeros, cobros: subCobros, documentos: subDocumentos, dinero: subDinero, historial: subHistorial }[ruta.sub] || subGuia)(s, f);
  }
  const recargar = (f) => { fichaActual = f; vistaVenta(document.getElementById('op-body'), false); };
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
      ['Cerrar: facturas, liquidación y reseña', !!v.liquidada_en, v.liquidada_en ? 'Liquidada el ' + fc(v.liquidada_en) : 'Carga las facturas de proveedores y liquida', esOp() ? null : ['Dinero', () => ir(`venta/${v.id}/dinero`)]],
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
      <td>${esc(x.proveedor_nombre || '')}${!esOp() && x.costo_cent != null ? `<br><small class="op-mut">costo ${money(x.costo_cent)}${x.pagar_antes ? ' · pagar antes del ' + fc(x.pagar_antes) : ''}</small>` : ''}</td>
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
    let provs = []; if (!esOp()) { try { provs = await api('proveedores'); } catch (e) {} }
    const o = await modal(x.id ? 'Editar servicio' : vueloPasajero ? 'Vuelo que compró el pasajero' : 'Nuevo servicio', `
      <div class="op-2">${campo('Tipo', sel('tipo', Object.keys(ICON).map((k) => [k, `${ICON[k]} ${k}`]), x.tipo))}${campo('Estado', sel('estado', Object.entries(EST_SERV), x.estado))}</div>
      ${campo('Qué es', inp('descripcion', x.descripcion || '', 'required placeholder="Ej: Machu Picchu full day · Tren Vistadome"'))}
      ${campo('Detalle', inp('detalle', x.detalle || '', 'placeholder="Clase, coche y asiento, habitación, vuelo LA2204…"'))}
      <div class="op-3">${campo('Fecha', inp('fecha', x.fecha || '', 'type="date"'))}${campo('Hora', inp('hora', x.hora || '', 'type="time"'))}${campo(x.tipo === 'hotel' ? 'Check-out' : 'Hasta', inp('fecha_fin', x.fecha_fin || '', 'type="date"'))}</div>
      ${campo('Código de reserva', inp('codigo', x.codigo || ''))}
      ${esOp() ? '' : `<div class="op-3">${campo('Proveedor', sel('proveedor_id', [['', '—']].concat(provs.map((p) => [p.id, p.nombre])), x.proveedor_id || ''))}${campo('Costo (USD)', inp('costo', deCent(x.costo_cent)))}${campo('Pagar al proveedor antes de', inp('pagar_antes', x.pagar_antes || '', 'type="date"'))}</div>`}
      ${campo('Nota', inp('nota', x.nota || ''))}
      <label class="op-check"><input type="checkbox" name="del_pasajero" ${x.del_pasajero ? 'checked' : ''}> Lo compró el pasajero (sale en su itinerario, no suma ni lleva proveedor)</label>
      ${x.id && !esOp() ? '<label class="op-check rojo"><input type="checkbox" name="_borrar"> Quitar este servicio</label>' : ''}`);
    if (!o) return;
    try {
      if (o._borrar) { recargar(await api('servicios/' + x.id, { method: 'DELETE' })); return; }
      const body = { ...o }; delete body._borrar;
      if ('costo' in body) { body.costo_cent = aCent(body.costo); delete body.costo; }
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
        ${campo('Recargo por tarjeta', sel('con_tarjeta', [['', 'Según el medio de cada pago'], ['si', `Sí, ${v.recargo_tarjeta_pct || cfg.recargo_tarjeta_pct}%`], ['no', 'No lleva']], v.recargo_tarjeta_pct == null ? '' : v.recargo_tarjeta_pct > 0 ? 'si' : 'no'))}
        ${v.modalidad === 'cuotas' ? `<table class="op-tabla"><thead><tr><th>#</th><th>Fecha</th><th class="n">Monto</th></tr></thead><tbody>${f.cuotas.map((c) => `<tr class="${c.fecha < hoyISO() ? 'pasada' : ''}"><td>${c.n === 0 ? 'Inicial' : c.n}</td><td>${fc(c.fecha)}</td><td class="n">${money(c.monto_centavos)}</td></tr>`).join('')}</tbody></table><button class="btn btn-sm btn-ghost" id="op-cuotas">Editar cuotas</button>` : ''}
        <button class="btn btn-sm btn-ghost" id="op-guardar-mod">Guardar modalidad</button></div>
      <div class="op-card"><div class="op-card-h"><b>Cuánto falta</b><span>${pct}%</span></div><div class="op-bar"><i style="width:${pct}%"></i></div>
        <table class="op-kv"><tr><td>Total${p.cargos ? ' (con cargos)' : ''}</td><td>${money(p.total)}</td></tr><tr><td>Seña (${v.sena_pct}%)</td><td>${money(v.sena_centavos)}</td></tr><tr><td>Pagado</td><td>${money(p.pagado)}</td></tr><tr class="fuerte"><td>Saldo</td><td>${money(p.saldo)}</td></tr>${v.recargo_tarjeta_pct > 0 && p.saldo > 0 ? `<tr><td>Saldo con tarjeta (+${v.recargo_tarjeta_pct}%)</td><td>${money(p.saldo + Math.round(p.saldo * v.recargo_tarjeta_pct / 100))}</td></tr>` : ''}
        ${p.vencido ? `<tr class="rojo"><td>Vencido a hoy</td><td>${money(p.vencido)}</td></tr>` : ''}${p.proxima ? `<tr><td>Próximo vencimiento</td><td>${fc(p.proxima.fecha)} · ${money(p.proxima.monto)}</td></tr>` : ''}</table>
        <div class="op-acc">${v.estado !== 'cancelada' ? '<button class="btn btn-sm btn-primary" id="op-pago">Registrar pago</button><button class="btn btn-sm btn-ghost" id="op-link-pago">Link de pago</button><button class="btn btn-sm btn-ghost" id="op-recordar">Recordar por WhatsApp</button>' : ''}<button class="btn btn-sm btn-ghost" id="op-estado-p">${p.saldo <= 0 && p.pagado > 0 ? 'Constancia de pago total' : 'Estado de pagos'}</button></div></div></div>
      <div class="op-card"><div class="op-card-h"><b>Pagos recibidos</b></div>
        ${f.pagos.length ? `<table class="op-tabla"><thead><tr><th>Recibo</th><th>Fecha</th><th>Medio</th><th>Operación</th><th class="n">Monto</th><th>Voucher</th><th>Revisado</th><th></th></tr></thead><tbody>${f.pagos.map((x) => `<tr class="${x.estado !== 'aprobado' ? 'anulado' : ''}"><td>${x.recibo_num ? 'R-' + String(x.recibo_num).padStart(5, '0') : '—'}</td><td>${fc(x.fecha_pago || x.creado_en)}</td><td>${esc(x.proveedor)}${x.cuenta ? '<br><small class="op-mut">' + esc(x.cuenta) + '</small>' : ''}</td><td>${esc(x.referencia || '')}${x.motivo_duplicado ? `<br><small class="rojo">parecía repetido: ${esc(x.motivo_duplicado)}</small>` : ''}</td>
          <td class="n">${x.tipo === 'reembolso' ? '−' : ''}${money(x.monto_centavos, x.moneda)}</td><td>${x.voucher_archivo_id ? `<a href="#" data-arch="${x.voucher_archivo_id}">ver</a>` : '—'}</td><td>${x.estado !== 'aprobado' ? 'anulado' : x.conforme_en ? '✓ ' + esc(x.conforme_por || '') : (rol() === 'admin' || rol() === 'cliente') ? `<button class="btn btn-sm btn-ghost" data-conf="${x.id}">Conforme</button>` : '—'}</td>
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
  async function registrarPago(f, tipo) {
    const v = f.venta; const p = f.plata;
    const sug = tipo === 'reembolso' ? Math.max(0, p.pagado - (v.retenido_centavos || 0)) : p.vencido || (p.pagado < v.sena_centavos ? v.sena_centavos - p.pagado : (p.proxima && p.proxima.monto) || p.saldo);
    const pctRec = v.recargo_tarjeta_pct || cfg.recargo_tarjeta_pct || 0;
    const esTarjeta = (m) => pctRec > 0 && tipo !== 'reembolso' && /tarjeta|link|izipay|mercado|paypal|stripe|pos/i.test(m);
    const cuentas = (cfg.cuentas || []).map((c) => `${c.banco || c.nombre || ''} ${c.moneda || ''} ${c.numero || ''}`.trim());
    const cuerpo = `<div class="op-2">${campo('Tipo', sel('tipo', tipo === 'reembolso' ? [['reembolso', 'Reembolso']] : [['sena', 'Seña'], ['saldo', 'Saldo'], ['cuota', 'Cuota'], ['ajuste', 'Ajuste']], tipo || (p.pagado < v.sena_centavos ? 'sena' : 'saldo')))}${campo('Fecha del pago', inp('fecha_pago', hoyISO(), 'type="date"'))}</div>
      <div class="op-2">${campo('Monto (USD)', inp('monto', deCent(Math.max(0, sug)), 'required'))}${campo('Medio', sel('medio', (cfg.pasarelas || ['Transferencia']).concat(f.saldo_cliente > 0 && tipo !== 'reembolso' ? ['Saldo a favor'] : []), (cfg.pasarelas || [])[0]))}</div>
      <div class="op-2">${campo('N° de operación', inp('referencia', '', 'placeholder="Para cruzar con el banco"'))}${campo('Entró a la cuenta', sel('cuenta', [''].concat(cuentas), ''))}</div>
      ${f.viajeros.length > 1 ? campo('Lo paga (opcional)', sel('viajero_orden', [['', 'Todo el grupo']].concat(f.viajeros.map((w) => [w.orden, `${w.orden}. ${w.nombre_completo || 'Viajero ' + w.orden}`])), '')) : ''}
      ${f.saldo_cliente > 0 ? `<div class="op-aviso ok">Tiene ${money(f.saldo_cliente)} a favor: elige el medio "Saldo a favor" para usarlo.</div>` : ''}
      <div id="op-recargo" hidden><label class="op-check"><input type="checkbox" name="con_recargo" ${pctRec > 0 && v.recargo_tarjeta_pct !== 0 ? 'checked' : ''}> Sumar ${pctRec}% de recargo por tarjeta</label><div class="op-aviso"></div></div>
      ${campo('Voucher (foto o PDF)', '<input type="file" name="voucher" accept="image/*,application/pdf">', 'Si la misma foto o el mismo N° de operación ya se usó, te aviso.')}
      ${campo('Nota', inp('nota', ''))}`;
    const o = await modal(tipo === 'reembolso' ? 'Registrar reembolso' : 'Registrar pago', cuerpo, {
      alAbrir: (d) => {
        const med = d.querySelector('[name="medio"]'); const mon = d.querySelector('[name="monto"]'); const rc = d.querySelector('#op-recargo');
        const chk = d.querySelector('[name="con_recargo"]');
        const calc = () => { const m = aCent(mon.value) || 0; rc.hidden = !esTarjeta(med.value); rc.querySelector('.op-aviso').innerHTML = chk.checked ? `El cliente paga ${money(m + Math.round(m * pctRec / 100))} y a la venta se abonan ${money(m)}.` : `Sin recargo: el cliente paga ${money(m)}.`; };
        med.onchange = calc; mon.oninput = calc; chk.onchange = calc; calc();
      },
    });
    if (!o) return;
    const body = { tipo: o.tipo, fecha_pago: o.fecha_pago, monto_centavos: aCent(o.monto), medio: o.medio, referencia: o.referencia, cuenta: o.cuenta, nota: o.nota, viajero_orden: o.viajero_orden || null };
    if (esTarjeta(o.medio) && o.con_recargo) body.recargo_centavos = Math.round(body.monto_centavos * pctRec / 100);
    try {
      if (o.voucher) body.voucher = await leerArchivo(o.voucher);
      recargar(await api(`ventas/${v.id}/pagos`, { body }));
      aviso('Pago registrado');
    } catch (e) {
      if (e.status === 409 && e.datos && e.datos.duplicados) {
        const txt = e.datos.duplicados.map((d) => `• Mismo ${d.por} que un pago de ${money(d.monto_centavos)} ${d.misma ? 'en esta misma venta' : 'de ' + d.nombre}`).join('\n');
        const motivo = prompt(`Ese pago parece repetido:\n${txt}\n\nSi de verdad es otro pago, escribe el motivo y se registra:`);
        if (motivo) { try { recargar(await api(`ventas/${v.id}/pagos`, { body: { ...body, motivo_duplicado: motivo } })); aviso('Pago registrado con motivo'); } catch (e2) { falla(e2); } }
        return;
      }
      falla(e);
    }
  }
  async function linkDePago(f) {
    const v = f.venta; const p = f.plata;
    const sug = p.vencido || (p.proxima && p.proxima.monto) || p.saldo;
    const o = await modal('Link de pago con tarjeta', `<p class="op-mut">Calculo cuánto cobrar con el recargo, generas el link en tu pasarela (Izipay, Mercado Pago…) por ese monto, lo pegas y lo mandas. Cuando pague, registras el pago.</p>
      <div class="op-2">${campo('Se abona a la venta (USD)', inp('monto', deCent(sug)))}${campo('Recargo %', inp('recargo', v.recargo_tarjeta_pct ?? cfg.recargo_tarjeta_pct ?? 6, 'type="number" min="0"'))}</div>
      <div id="op-lp-calc" class="op-aviso"></div>${campo('Link generado en la pasarela', inp('link', '', 'placeholder="https://…"'))}`, {
      ok: 'Mandar por WhatsApp',
      alAbrir: (d) => { const c = () => { const m = aCent(d.querySelector('[name="monto"]').value) || 0; const r = Number(d.querySelector('[name="recargo"]').value) || 0; d.querySelector('#op-lp-calc').innerHTML = `Cobrar en el link: <b>${money(Math.round(m * (1 + r / 100)))}</b>`; }; d.querySelectorAll('input').forEach((x) => { x.oninput = c; }); c(); },
    });
    if (!o) return;
    const total = Math.round((aCent(o.monto) || 0) * (1 + (Number(o.recargo) || 0) / 100));
    if (!o.link) return aviso('Pega el link de la pasarela', true);
    enviarWa(v, msg('link_pago', { nombre: v.nombre.split(' ')[0], monto: `${money(total)}${Number(o.recargo) > 0 ? ` (incluye ${o.recargo}% de recargo)` : ''}`, viaje: v.producto_nombre, link: o.link }), 'link_pago');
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
      ${esOp() ? '' : `<div class="op-card"><div class="op-card-h"><b>Factura o boleta emitida</b></div>${(() => { const fa = v.factura_json ? JSON.parse(v.factura_json) : null; return fa ? `<p>${esc(fa.tipo)} ${esc(fa.serie || '')}-${esc(fa.numero || '')} · ${fc(fa.fecha)}${fa.ruc ? ' · RUC ' + esc(fa.ruc) : ''} ${esc(fa.razon_social || '')}</p><button class="btn btn-sm btn-ghost" id="op-fact-q">Quitar anotación</button>` : '<p class="op-mut">Emítela desde aquí con Nubefact (si está conectado) o, si la emitiste en otro lado, anota cuál fue.</p><button class="btn btn-sm btn-primary" id="op-fact-e">Emitir comprobante electrónico</button><button class="btn btn-sm btn-ghost" id="op-fact">Anotar factura emitida</button>'; })()}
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
    on('#op-fact-e', () => emitirComprobante(f));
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

  // ----- Dinero: costo cotizado vs real, facturas de proveedores, liquidación -----
  function subDinero(s, f) {
    const v = f.venta; const p = f.plata;
    const porServ = {}; f.gastos.forEach((g) => { if (g.servicio_id) porServ[g.servicio_id] = (porServ[g.servicio_id] || 0) + g.total_usd_cent; });
    s.innerHTML = `<div class="op-grid op-grid3">
        <div class="op-kpi"><small>Venta</small><b>${money(p.total)}</b></div>
        <div class="op-kpi"><small>Costo cotizado</small><b>${money(p.costo_cotizado)}</b><small>ganancia ${money(p.ganancia_cotizada)}</small></div>
        <div class="op-kpi ${p.ganancia_real != null ? '' : 'mut'}"><small>Costo real (facturas)</small><b>${p.costo_real ? money(p.costo_real) : '—'}</b><small>${p.ganancia_real != null ? 'ganancia real ' + money(p.ganancia_real) : 'carga las facturas de proveedores'}</small></div></div>
      <div class="op-card"><div class="op-card-h"><b>Liquidación servicio por servicio</b><button class="btn btn-sm btn-ghost" id="op-liq-pdf">Imprimir</button></div>
        <table class="op-tabla"><thead><tr><th>Servicio</th><th>Proveedor</th><th class="n">Venta</th><th class="n">Costo cotizado</th><th class="n">Facturado</th></tr></thead><tbody>
        ${f.servicios.filter((x) => !x.del_pasajero && x.estado !== 'cancelado').map((x) => `<tr><td>${esc(x.descripcion)}</td><td>${esc(x.proveedor_nombre || '')}</td><td class="n">${x.venta_cent != null ? money(x.venta_cent) : ''}</td><td class="n">${x.costo_cent != null ? money(x.costo_cent) : '<span class="rojo">sin costo</span>'}</td><td class="n">${porServ[x.id] ? money(porServ[x.id]) : '—'}</td></tr>`).join('')}</tbody></table></div>
      <div class="op-card"><div class="op-card-h"><b>Facturas de proveedores de esta venta</b><button class="btn btn-sm btn-primary" id="op-gasto-v">+ Factura de proveedor</button></div>
        ${f.gastos.length ? f.gastos.map((g) => `<div class="op-fila"><span>${esc(g.proveedor_nombre || '')} · ${esc(g.doc_tipo)} ${esc(g.serie || '')}-${esc(g.numero || '')} · ${fc(g.fecha)}</span><small>${money(g.total_cent, g.moneda)}${g.moneda !== 'USD' ? ' (' + money(g.total_usd_cent) + ')' : ''} · ${g.pagado_cent >= g.total_cent ? 'pagada' : 'debes ' + money(g.total_cent - g.pagado_cent, g.moneda)}</small></div>`).join('') : '<div class="op-vacio">Sin facturas cargadas: la ganancia que ves es la cotizada.</div>'}</div>
      <div class="op-card"><div class="op-card-h"><b>Cerrar la venta</b></div>${v.liquidada_en ? `<p>Liquidada el ${fc(v.liquidada_en)}.</p><button class="btn btn-sm btn-ghost" id="op-desliq">Reabrir</button>` : `<p class="op-mut">Cuando volvió el cliente y cargaste las facturas.</p><button class="btn btn-sm btn-primary" id="op-liq">Marcar liquidada</button>`}
        ${v.estado !== 'cancelada' && v.estado !== 'finalizada' && (v.fecha_fin || v.fecha_inicio) < hoyISO() ? '<button class="btn btn-sm btn-ghost" id="op-fin">Pasar a Finalizada</button>' : ''}</div>`;
    const on = (id, fn) => { const x = s.querySelector(id); if (x) x.onclick = fn; };
    on('#op-gasto-v', () => editarGasto(null, { venta_id: v.id, servicios: f.servicios }).then((ok) => ok && api('ventas/' + v.id).then(recargar)));
    on('#op-liq', async () => { try { recargar(await api(`ventas/${v.id}/link`, { body: { accion: 'liquidar' } })); } catch (e) { falla(e); } });
    on('#op-desliq', async () => { try { recargar(await api(`ventas/${v.id}/link`, { body: { accion: 'desliquidar' } })); } catch (e) { falla(e); } });
    on('#op-fin', async () => { try { recargar(await api(`ventas/${v.id}/estado`, { body: { estado: 'finalizada' } })); } catch (e) { falla(e); } });
    on('#op-liq-pdf', () => imprimir('Liquidación', cabeceraDoc('Liquidación del viaje', `${esc(v.nombre)} · ${esc(v.producto_nombre)}`) + `<table><tr><th>Servicio</th><th>Proveedor</th><th class="n">Costo cotizado</th><th class="n">Facturado</th></tr>${f.servicios.filter((x) => !x.del_pasajero && x.estado !== 'cancelado').map((x) => `<tr><td>${esc(x.descripcion)}</td><td>${esc(x.proveedor_nombre || '')}</td><td class="n">${money(x.costo_cent)}</td><td class="n">${porServ[x.id] ? money(porServ[x.id]) : ''}</td></tr>`).join('')}
      <tr class="tot"><td colspan="2">Venta ${money(p.total)} · Cobrado ${money(p.pagado)}</td><td class="n">${money(p.costo_cotizado)}</td><td class="n">${p.costo_real ? money(p.costo_real) : ''}</td></tr></table><p><b>Ganancia ${p.ganancia_real != null ? 'real' : 'cotizada'}: ${money(p.ganancia_real ?? p.ganancia_cotizada)}</b></p>`));
  }
  function subHistorial(s, f) {
    s.innerHTML = `<div class="op-card">${f.eventos.map((e) => `<div class="op-fila"><span>${esc(e.detalle || e.tipo)}</span><small>${new Date(e.creado_en).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' })} · ${esc(String(e.autor || '').replace('panel:', ''))}</small></div>`).join('') || '<div class="op-vacio">Sin movimientos.</div>'}</div>`;
  }

  // ---------- CALENDARIO ----------
  async function vistaCalendario(b) {
    const mes = estado.mesCal || hoyISO().slice(0, 7);
    const d = await api('calendario?mes=' + mes);
    const [y, m] = mes.split('-').map(Number);
    const primero = new Date(Date.UTC(y, m - 1, 1)); const offset = (primero.getUTCDay() + 6) % 7;
    const nDias = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const eventosDia = (f) => ({
      sal: d.ventas.filter((v) => v.fecha_inicio === f), reg: d.ventas.filter((v) => v.fecha_fin === f),
      serv: d.servicios.filter((s) => s.fecha === f), tar: d.tareas.filter((t) => t.vence === f), cuo: d.cuotas.filter((c) => c.fecha === f),
    });
    const sel = estado.diaCal || (mes === hoyISO().slice(0, 7) ? hoyISO() : mes + '-01');
    let celdas = '';
    for (let i = 0; i < offset; i++) celdas += '<div class="op-cal-c vacia"></div>';
    for (let n = 1; n <= nDias; n++) {
      const f = `${mes}-${String(n).padStart(2, '0')}`; const e = eventosDia(f);
      celdas += `<button class="op-cal-c ${f === hoyISO() ? 'hoy' : ''} ${f === sel ? 'sel' : ''}" data-f="${f}"><b>${n}</b>
        ${e.sal.length ? `<i class="c-sal">✈ ${e.sal.length}</i>` : ''}${e.reg.length ? `<i class="c-reg">⇦ ${e.reg.length}</i>` : ''}${e.serv.length ? `<i class="c-serv">${e.serv.length} serv.</i>` : ''}${e.tar.length ? `<i class="c-tar">${e.tar.length} tarea</i>` : ''}${e.cuo.length ? `<i class="c-cuo">$ ${e.cuo.length}</i>` : ''}</button>`;
    }
    const e = eventosDia(sel);
    const ant = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7); const sig = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
    b.innerHTML = `<div class="op-hdr"><h2>${MESES_L[m - 1]} ${y}</h2><div class="op-acc"><button class="btn btn-sm btn-ghost" data-mes="${ant}">←</button><button class="btn btn-sm btn-ghost" data-mes="${hoyISO().slice(0, 7)}">Hoy</button><button class="btn btn-sm btn-ghost" data-mes="${sig}">→</button>${cfg.ics_token ? '<button class="btn btn-sm btn-ghost" id="op-ics">En mi Google Calendar</button>' : ''}</div></div>
      <div class="op-cal"><div class="op-cal-h">${['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((x) => `<span>${x}</span>`).join('')}</div><div class="op-cal-g">${celdas}</div></div>
      <div class="op-card"><div class="op-card-h"><b>${fc(sel)}</b></div>
        ${e.sal.map((v) => `<a class="op-fila" href="#/op/venta/${v.id}"><span>✈ Sale ${esc(v.nombre)} (${v.adultos + v.menores})</span><small>${esc(v.producto_nombre)}</small></a>`).join('')}
        ${e.reg.map((v) => `<a class="op-fila" href="#/op/venta/${v.id}"><span>⇦ Regresa ${esc(v.nombre)}</span><small>${esc(v.producto_nombre)}</small></a>`).join('')}
        ${e.serv.map((s) => `<a class="op-fila" href="#/op/venta/${s.venta_id}/servicios"><span><b class="op-hora">${esc(s.hora || '—')}</b> ${ICON[s.tipo] || ''} ${esc(s.descripcion)}</span><small>${esc(s.cliente)} <i class="op-est ${s.estado}">${EST_SERV[s.estado]}</i></small></a>`).join('')}
        ${e.tar.map((t) => `<div class="op-fila"><span>☑ ${esc(t.titulo)}</span><small>${esc(t.para)}</small></div>`).join('')}
        ${e.cuo.map((c) => `<a class="op-fila" href="#/op/venta/${c.venta_id}/cobros"><span>$ Cuota de ${esc(c.nombre)}</span><small>${money(c.monto_centavos)}</small></a>`).join('')}
        ${!e.sal.length && !e.reg.length && !e.serv.length && !e.tar.length && !e.cuo.length ? '<div class="op-vacio">Día libre.</div>' : ''}</div>`;
    b.querySelectorAll('[data-mes]').forEach((x) => { x.onclick = () => { estado.mesCal = x.dataset.mes; estado.diaCal = ''; vistaCalendario(b).catch(falla); }; });
    b.querySelectorAll('[data-f]').forEach((x) => { x.onclick = () => { estado.diaCal = x.dataset.f; vistaCalendario(b).catch(falla); }; });
    const bi = b.querySelector('#op-ics'); if (bi) bi.onclick = () => {
      const url = `${location.origin}/api/op/ics?k=${cfg.ics_token}`;
      modal('Tu calendario en el celular', `<p>Copia este enlace privado y agrégalo en Google Calendar: <b>Otros calendarios → + → Desde URL</b>. En iPhone: Ajustes → Calendario → Cuentas → Añadir calendario suscrito.</p><div class="op-link"><input readonly value="${esc(url)}" onclick="this.select()"></div><p class="op-mut">Salen las salidas y cada servicio con su hora, guía y chofer. Google tarda unas horas en actualizar. Quien tenga el enlace ve el calendario: si se filtra, renuévalo en Ajustes.</p>`, { ok: null });
    };
  }

  // ---------- CLIENTES ----------
  async function vistaClientes(b) {
    b.innerHTML = `<div class="op-hdr"><h2>Clientes</h2><div class="op-acc"><input class="op-q" id="op-cq" placeholder="Buscar por nombre, WhatsApp o mail" value="${esc(estado.cliQ)}"><button class="btn btn-sm btn-ghost" id="op-dups">Posibles duplicados</button>${esEquipo() ? '<button class="btn btn-sm btn-ghost" id="op-imp-cli">Importar</button><a class="btn btn-sm btn-ghost" id="op-exp-cli" href="#">Exportar</a>' : ''}</div></div>
      <div id="op-cumples"></div><div id="op-cl"><div class="ag-empty">Cargando…</div></div>`;
    const cargarLista = async () => {
      const l = await api('clientes?q=' + encodeURIComponent(estado.cliQ));
      document.getElementById('op-cl').innerHTML = `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Cliente</th><th>WhatsApp</th><th>Etapa</th><th>Fuente</th><th class="n">Viajes</th><th class="n">Comprado</th><th>Último viaje</th><th>Cumple</th><th></th></tr></thead><tbody>
        ${l.map((c) => `<tr><td><a href="#" data-ficha="${c.id}"><b>${esc(c.nombre)}</b></a> <small class="op-mut">#${c.id}</small>${c.estrellas ? ` <small>${'★'.repeat(c.estrellas)}</small>` : ''}${c.contacto_relacion ? `<br><small class="op-mut">${esc(c.contacto_relacion)} de #${c.contacto_de}</small>` : ''}</td><td>${c.whatsapp ? `<a href="${waUrl(c.whatsapp, '')}" target="_blank" rel="noopener">${esc(c.whatsapp)}</a>` : ''}</td><td>${esc((c.etapa || '').replace(/_/g, ' '))}</td><td>${esc(c.fuente || '')}</td><td class="n">${c.ventas || ''}</td><td class="n">${c.comprado ? money(c.comprado) : ''}</td><td>${c.ultimo_viaje ? fc(c.ultimo_viaje) : ''}</td><td>${c.cumple ? c.cumple.split('-').reverse().join('/') : ''}</td><td><button class="btn btn-sm btn-ghost" data-ed="${c.id}">Editar</button></td></tr>`).join('')}</tbody></table></div>`;
      document.querySelectorAll('#op-cl [data-ficha]').forEach((x) => { x.onclick = (e) => { e.preventDefault(); fichaCliente(Number(x.dataset.ficha)); }; });
      document.querySelectorAll('#op-cl [data-ed]').forEach((x) => { x.onclick = async () => {
        const c = l.find((z) => z.id === Number(x.dataset.ed));
        const o = await modal(c.nombre, `${campo('Cumpleaños (MM-DD)', inp('cumple', c.cumple || '', 'placeholder="07-21"'))}<p class="op-mut">Cuando te escribe una persona y viaja otra: pon el número de cliente de quien escribe y qué es de quien viaja.</p><div class="op-2">${campo('Lo pide el cliente #', inp('contacto_de', c.contacto_de || '', 'type="number"'))}${campo('Relación', inp('contacto_relacion', c.contacto_relacion || '', 'placeholder="su mamá, su cuñada…"'))}</div>`);
        if (!o) return; try { await api('clientes/' + c.id, { method: 'PATCH', body: o }); cargarLista(); } catch (e) { falla(e); } }; });
    };
    let t; b.querySelector('#op-cq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { estado.cliQ = e.target.value; cargarLista().catch(falla); }, 250); };
    b.querySelector('#op-dups').onclick = () => verDuplicados().then(() => cargarLista());
    const ex = b.querySelector('#op-exp-cli'); if (ex) ex.onclick = (e) => { e.preventDefault(); exportar('clientes'); };
    const im = b.querySelector('#op-imp-cli'); if (im) im.onclick = () => importarClientes().then(() => cargarLista());
    api('cumples?dias=30').then((cs) => { const el = document.getElementById('op-cumples'); if (el && cs.length) el.innerHTML = `<div class="op-card"><div class="op-card-h"><b>Cumpleaños de los próximos 30 días</b></div>${cs.map((c) => `<div class="op-fila"><span>🎂 ${esc(c.nombre)}</span><small>${c.en_dias === 0 ? 'hoy' : 'en ' + c.en_dias + ' días'} ${c.whatsapp && !c.saludado ? `<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="${waUrl(c.whatsapp, msg('cumple', { nombre: c.nombre.split(' ')[0] }))}">Saludar</a>` : c.saludado ? '✓' : ''}</small></div>`).join('')}</div>`; }).catch(() => {});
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
    b.innerHTML = `<div class="op-hdr"><h2>Finanzas</h2><div class="op-acc op-pills">${[['gastos', 'Gastos y facturas'], ['porpagar', 'Por pagar'], ['proveedores', 'Proveedores'], ['revisar', 'Revisar pagos'], ['fijos', 'Gastos fijos'], ['exportar', 'Exportar']].map(([k, n]) => `<button class="btn btn-sm ${k === t ? 'btn-primary' : 'btn-ghost'}" data-ft="${k}">${n}</button>`).join('')}</div></div><div id="op-fin"><div class="ag-empty">Cargando…</div></div>`;
    b.querySelectorAll('[data-ft]').forEach((x) => { x.onclick = () => { estado.finTab = x.dataset.ft; vistaFinanzas(b).catch(falla); }; });
    const el = b.querySelector('#op-fin');
    if (t === 'gastos' || t === 'porpagar') {
      const mes = estado.mesFin || hoyISO().slice(0, 7);
      const d = await api(t === 'porpagar' ? 'gastos?pendientes=1' : 'gastos?mes=' + mes);
      const tot = (mon) => d.gastos.filter((g) => g.moneda === mon).reduce((a, g) => a + g.total_cent, 0);
      el.innerHTML = `<div class="op-hdr">${t === 'gastos' ? `<input type="month" id="op-mesfin" value="${mes}">` : '<span></span>'}<div class="op-acc"><button class="btn btn-sm btn-primary" id="op-gasto">+ Gasto o factura</button></div></div>
        <div class="op-grid op-grid3"><div class="op-kpi"><small>Total USD</small><b>${money(tot('USD'))}</b></div><div class="op-kpi"><small>Total soles</small><b>${money(tot('PEN'), 'PEN')}</b></div><div class="op-kpi"><small>Por pagar</small><b>${d.gastos.filter((g) => g.pagado_cent < g.total_cent).length}</b></div></div>
        ${d.gastos.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Fecha</th><th>Proveedor</th><th>Comprobante</th><th>Venta / tipo</th><th class="n">Total</th><th class="n">IGV</th><th>Estado</th><th></th></tr></thead><tbody>
          ${d.gastos.map((g) => `<tr><td>${fc(g.fecha)}</td><td>${esc(g.proveedor_nombre || '')}</td><td>${esc(g.doc_tipo)} ${esc(g.serie || '')}${g.numero ? '-' + esc(g.numero) : ''}${g.archivo_id ? ` <a href="#" data-arch="${g.archivo_id}">📎</a>` : ''}</td>
            <td>${g.venta_id ? `<a href="#/op/venta/${g.venta_id}/dinero">${esc(g.venta_cliente || 'venta')}</a>${g.servicio_desc ? '<br><small class="op-mut">' + esc(g.servicio_desc) + '</small>' : ''}` : esc(g.clasificacion)}</td>
            <td class="n">${money(g.total_cent, g.moneda)}</td><td class="n">${g.igv_cent ? money(g.igv_cent, g.moneda) : ''}</td>
            <td>${g.pagado_cent >= g.total_cent ? '✓ pagada' : `<span class="${g.vence && g.vence < hoyISO() ? 'rojo' : ''}">debe ${money(g.total_cent - g.pagado_cent, g.moneda)}${g.vence ? ' · vence ' + fc(g.vence) : ''}</span>`}</td>
            <td>${g.pagado_cent < g.total_cent ? `<button class="btn btn-sm btn-ghost" data-pagar="${g.id}">Pagar</button>` : ''}<button class="btn btn-sm btn-ghost" data-edg="${g.id}">Editar</button><button class="btn btn-sm btn-ghost" data-dup="${g.id}" title="Cargar otra parecida">Duplicar</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="ag-empty">Sin gastos.</div>'}`;
      const mi = el.querySelector('#op-mesfin'); if (mi) mi.onchange = () => { estado.mesFin = mi.value; vistaFinanzas(b).catch(falla); };
      el.querySelector('#op-gasto').onclick = () => editarGasto(null).then((ok) => ok && vistaFinanzas(b));
      el.querySelectorAll('[data-edg]').forEach((x) => { x.onclick = () => editarGasto(d.gastos.find((g) => g.id === Number(x.dataset.edg))).then((ok) => ok && vistaFinanzas(b)); });
      el.querySelectorAll('[data-dup]').forEach((x) => { x.onclick = () => { const g = d.gastos.find((z) => z.id === Number(x.dataset.dup)); const { id, numero, archivo_id, pagado_cent, reparto_json, ...copia } = g; editarGasto({ ...copia, fecha: hoyISO() }).then((ok) => ok && vistaFinanzas(b)); }; });
      el.querySelectorAll('[data-arch]').forEach((x) => { x.onclick = (e) => { e.preventDefault(); abrirArchivo(x.dataset.arch); }; });
      el.querySelectorAll('[data-pagar]').forEach((x) => { x.onclick = async () => {
        const g = d.gastos.find((z) => z.id === Number(x.dataset.pagar));
        const o = await modal('Pago al proveedor', `<div class="op-2">${campo('Monto (' + g.moneda + ')', inp('monto', deCent(g.total_cent - g.pagado_cent)))}${campo('Fecha', inp('fecha', hoyISO(), 'type="date"'))}</div><div class="op-2">${campo('Medio', inp('medio', 'Transferencia'))}${campo('N° de operación', inp('operacion'))}</div>`);
        if (!o) return; try { await api(`gastos/${g.id}/pagar`, { body: { monto_cent: aCent(o.monto), fecha: o.fecha, medio: o.medio, operacion: o.operacion } }); vistaFinanzas(b); } catch (e) { falla(e); } }; });
    } else if (t === 'proveedores') {
      const l = await api('proveedores');
      el.innerHTML = `<div class="op-hdr"><span></span><button class="btn btn-sm btn-primary" id="op-prov">+ Proveedor</button></div>
        ${l.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Proveedor</th><th>Tipo</th><th>RUC</th><th>Contacto</th><th>Cómo ganas</th><th class="n">Le debes</th><th></th></tr></thead><tbody>${l.map((p) => `<tr class="${p.activo ? '' : 'anulado'}"><td><b>${esc(p.nombre)}</b>${p.razon_social && p.razon_social !== p.nombre ? '<br><small class="op-mut">' + esc(p.razon_social) + '</small>' : ''}</td><td>${esc(p.tipo || '')}</td><td>${esc(p.ruc || '')}${!p.ruc ? ' <small class="rojo">falta</small>' : ''}</td><td>${esc([p.contacto, p.telefono, p.email].filter(Boolean).join(' · '))}</td><td>${p.modo === 'comision' ? 'comisión ' + (p.comision_pct || 0) + '%' : 'neto'}</td><td class="n">${p.deuda_usd ? money(p.deuda_usd) : ''} ${p.deuda_pen ? money(p.deuda_pen, 'PEN') : ''}${p.vencidas ? ` <span class="rojo">${p.vencidas} vencida${p.vencidas === 1 ? '' : 's'}</span>` : ''}</td><td><button class="btn btn-sm btn-ghost" data-edp="${p.id}">Editar</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="ag-empty">Sin proveedores: cárgalos para asignarlos a cada servicio y a cada factura.</div>'}`;
      const edp = async (p) => {
        p = p || { modo: 'neto', activo: 1 };
        const tipos = ['Hotel', 'Operador o agencia', 'Agencia receptiva', 'Tren', 'Transportista', 'Trasladista', 'Guía', 'Entradas y boletos', 'Restaurante', 'Seguros', 'Aerolínea', 'Otro'];
        const o = await modal(p.id ? 'Editar proveedor' : 'Nuevo proveedor', `<div class="op-2">${campo('Nombre', inp('nombre', p.nombre || '', 'required'))}${campo('Qué te vende', sel('tipo', tipos, p.tipo || 'Operador o agencia'))}</div>
          <div class="op-2">${campo('Razón social', inp('razon_social', p.razon_social || ''))}${campo('RUC', inp('ruc', p.ruc || ''))}</div>
          <div class="op-3">${campo('Contacto', inp('contacto', p.contacto || ''))}${campo('Teléfono', inp('telefono', p.telefono || ''))}${campo('Email', inp('email', p.email || ''))}</div>
          <div class="op-2">${campo('Cómo ganas', sel('modo', [['neto', 'Neto (le sumas tu ganancia)'], ['comision', 'Con comisión del proveedor']], p.modo))}${campo('Comisión %', inp('comision_pct', p.comision_pct ?? '', 'type="number" step="0.1"'))}</div>
          ${campo('Datos para pagarle', `<textarea name="datos_pago" rows="2">${esc(p.datos_pago || '')}</textarea>`)}${campo('Notas', inp('notas', p.notas || ''))}
          <label class="op-check"><input type="checkbox" name="activo" ${p.activo ? 'checked' : ''}> Activo</label>`);
        if (!o) return; try { await api('proveedores' + (p.id ? '/' + p.id : ''), { method: p.id ? 'PATCH' : 'POST', body: o }); vistaFinanzas(b); } catch (e) { falla(e); }
      };
      el.querySelector('#op-prov').onclick = () => edp();
      el.querySelectorAll('[data-edp]').forEach((x) => { x.onclick = () => edp(l.find((p) => p.id === Number(x.dataset.edp))); });
    } else if (t === 'revisar') {
      const l = await api('revisar-pagos');
      el.innerHTML = `<p class="op-mut">Pagos registrados a mano que nadie cruzó todavía con el banco. Los marcados en rojo se parecen a otro (mismo monto y fecha) o se cargaron con motivo de duplicado.</p>
        ${l.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Fecha</th><th>Cliente</th><th>Medio</th><th>Operación</th><th class="n">Monto</th><th></th></tr></thead><tbody>${l.map((p) => `<tr class="${p.sospechoso ? 'sosp' : ''}"><td>${fc(p.fecha_pago || p.creado_en)}</td><td><a href="#/op/venta/${p.venta_id}/cobros">${esc(p.nombre)}</a></td><td>${esc(p.proveedor)}${p.cuenta ? '<br><small>' + esc(p.cuenta) + '</small>' : ''}</td><td>${esc(p.referencia || '')}</td><td class="n">${money(p.monto_centavos, p.moneda)}</td><td>${p.voucher_archivo_id ? `<a href="#" data-arch="${p.voucher_archivo_id}">voucher</a> ` : ''}<button class="btn btn-sm btn-ghost" data-conf="${p.id}">Conforme</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="ag-empty">Nada por revisar ✓</div>'}`;
      el.querySelectorAll('[data-conf]').forEach((x) => { x.onclick = async () => { try { await api(`pagos/${x.dataset.conf}/conforme`, { body: {} }); x.closest('tr').remove(); } catch (e) { falla(e); } }; });
      el.querySelectorAll('[data-arch]').forEach((x) => { x.onclick = (e) => { e.preventDefault(); abrirArchivo(x.dataset.arch); }; });
    } else if (t === 'fijos') {
      const d = await api('gastos?mes=' + hoyISO().slice(0, 7));
      el.innerHTML = `<p class="op-mut">Alquiler, internet, sueldos, herramientas: los escribes una vez y cada mes los apruebas con un clic.</p>
        <div class="op-card"><div class="op-card-h"><b>Este mes</b><button class="btn btn-sm btn-ghost" id="op-fijos-ed">Editar la lista</button></div>
        ${d.fijos.length ? d.fijos.map((f) => `<label class="op-fila"><span><input type="checkbox" data-fijo="${f.id}" ${d.fijos_registrados.includes(f.id) ? 'disabled' : 'checked'}> ${esc(f.nombre)} ${d.fijos_registrados.includes(f.id) ? '<small>✓ registrado</small>' : ''}</span><small><input data-fm="${f.id}" value="${deCent(f.monto_cent)}" size="8" ${d.fijos_registrados.includes(f.id) ? 'disabled' : ''}> ${f.moneda}</small></label>`).join('') + '<button class="btn btn-sm btn-primary" id="op-fijos-reg">Registrar los marcados</button>' : '<div class="op-vacio">Sin gastos fijos.</div>'}</div>`;
      const ed = el.querySelector('#op-fijos-ed'); ed.onclick = async () => {
        const filas = d.fijos.concat([{}, {}, {}]).map((f, i) => `<div class="op-3">${inp('n' + i, f.nombre || '', 'placeholder="Nombre"')}${inp('m' + i, deCent(f.monto_cent), 'placeholder="Monto"')}${sel('c' + i, [['PEN', 'Soles'], ['USD', 'Dólares']], f.moneda || 'PEN')}<input type="hidden" name="i${i}" value="${f.id || ''}"></div>`).join('');
        const o = await modal('Gastos fijos', filas); if (!o) return;
        const fijos = []; for (let i = 0; o['n' + i] !== undefined; i++) if (o['n' + i]) fijos.push({ id: Number(o['i' + i]) || null, nombre: o['n' + i], monto_cent: aCent(o['m' + i]), moneda: o['c' + i] });
        try { await api('fijos', { method: 'PUT', body: { fijos } }); vistaFinanzas(b); } catch (e) { falla(e); }
      };
      const rg = el.querySelector('#op-fijos-reg'); if (rg) rg.onclick = async () => {
        const items = [...el.querySelectorAll('[data-fijo]:checked:not(:disabled)')].map((x) => ({ id: Number(x.dataset.fijo), monto_cent: aCent(el.querySelector(`[data-fm="${x.dataset.fijo}"]`).value) }));
        try { const r = await api('fijos/registrar', { body: { items } }); aviso(`${r.registrados} registrados`); vistaFinanzas(b); } catch (e) { falla(e); }
      };
    } else {
      el.innerHTML = `<p class="op-mut">Archivos CSV que abren en Excel o Google Sheets: para tu contador, un respaldo o lo que necesites.</p><div class="op-botonera">${['ventas', 'pagos', 'gastos', 'servicios', 'clientes', 'proveedores'].map((k) => `<button class="btn btn-ghost" data-exp="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>`;
      el.querySelectorAll('[data-exp]').forEach((x) => { x.onclick = () => exportar(x.dataset.exp); });
    }
  }
  async function exportar(tipo) {
    try {
      const r = await fetch('/api/op/export/' + tipo, { headers: { 'x-crm-token': token() } });
      if (!r.ok) throw new Error('No se pudo exportar');
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = `luna-llena-${tipo}-${hoyISO()}.csv`; a.click();
    } catch (e) { falla(e); }
  }
  async function editarGasto(g, pre = {}) {
    g = g || { fecha: hoyISO(), moneda: 'PEN', doc_tipo: 'factura', venta_id: pre.venta_id || '', clasificacion: pre.venta_id ? 'costo_venta' : 'administrativo' };
    let provs = []; try { provs = await api('proveedores'); } catch (e) {}
    const servs = pre.servicios || [];
    const o = await modal(g.id ? 'Editar gasto' : 'Gasto o factura de proveedor', `
      <label class="btn btn-sm btn-ghost">Leer factura con IA (foto o PDF)<input type="file" id="op-ia-fact" accept="image/*,application/pdf" hidden></label>
      <div class="op-2">${campo('Proveedor', `<input name="proveedor_nombre" list="op-dl-prov" value="${esc(g.proveedor_nombre || '')}" required>`)}${campo('RUC', inp('ruc', ''), 'Si es nuevo y pones RUC, se da de alta solo')}</div>
      <datalist id="op-dl-prov">${provs.map((p) => `<option value="${esc(p.nombre)}">${esc(p.ruc || '')}</option>`).join('')}</datalist>
      <div class="op-3">${campo('Comprobante', sel('doc_tipo', [['factura', 'Factura'], ['boleta', 'Boleta'], ['recibo_honorarios', 'Recibo por honorarios'], ['ticket', 'Ticket'], ['sin_comprobante', 'Sin comprobante']], g.doc_tipo))}${campo('Serie', inp('serie', g.serie || ''))}${campo('Número', inp('numero', g.numero || ''))}</div>
      <div class="op-3">${campo('Fecha', inp('fecha', g.fecha, 'type="date" required'))}${campo('Moneda', sel('moneda', [['PEN', 'Soles'], ['USD', 'Dólares']], g.moneda))}${campo('Vence (pagar antes de)', inp('vence', g.vence || '', 'type="date"'))}</div>
      <div class="op-3">${campo('Total', inp('total', deCent(g.total_cent), 'required'))}${campo('IGV (vacío = calcula 18% si es factura)', inp('igv', g.id ? deCent(g.igv_cent) : ''))}${campo('Tipo de cambio', inp('tc', g.tc || cfg.tc || ''))}</div>
      <div class="op-2">${campo('Clasificación', sel('clasificacion', [['costo_venta', 'Costo de un viaje'], ['administrativo', 'Gasto de la agencia'], ['venta', 'Publicidad / venta'], ['financiero', 'Financiero (comisiones bancarias)'], ['comisiones', 'Comisiones']], g.clasificacion))}${campo('Venta (código)', inp('venta_id', g.venta_id || ''))}</div>
      ${servs.length ? campo('Servicio de la venta', sel('servicio_id', [['', '—']].concat(servs.map((s) => [s.id, `${fc(s.fecha)} · ${s.descripcion}`])), g.servicio_id || '')) : ''}
      <details ${g.reparto_json ? 'open' : ''}><summary class="op-mut">Una factura para varios servicios o varias ventas: repartirla</summary>
        ${campo('Una línea por parte: código de venta | id del servicio (opcional) | monto en USD', `<textarea name="reparto" rows="4" placeholder="3f2a9c10-… | 12 | 150.00">${esc((() => { try { return JSON.parse(g.reparto_json || '[]').map((r) => [r.venta_id, r.servicio_id || '', (r.usd_cent / 100).toFixed(2)].join(' | ')).join('\n'); } catch (e) { return ''; } })())}</textarea>`, 'Las partes tienen que sumar el total en dólares. Cada venta toma solo su parte como costo real.')}</details>
      ${campo('Nota', inp('nota', g.nota || ''))}
      ${g.id ? '' : `${campo('Archivo del comprobante', '<input type="file" name="archivo" accept="image/*,application/pdf">')}<label class="op-check"><input type="checkbox" name="ya_pagado"> Ya lo pagué</label>`}
      ${g.id ? '<label class="op-check rojo"><input type="checkbox" name="_borrar"> Borrar este gasto</label>' : ''}`, {
      ancho: 680,
      alAbrir: (d) => {
        const fi = d.querySelector('#op-ia-fact');
        fi.onchange = async () => {
          try {
            aviso('Leyendo la factura…');
            const a = await leerArchivo(fi.files[0], 1800); d._archivo = a;
            const x = await api('ia/factura', { body: a });
            if (!x.legible) return aviso('No se pudo leer el comprobante', true);
            const pon = (n, val) => { const el = d.querySelector(`[name="${n}"]`); if (el && val != null && val !== '') el.value = val; };
            pon('proveedor_nombre', x.proveedor); pon('ruc', x.ruc); pon('doc_tipo', x.doc_tipo); pon('serie', x.serie); pon('numero', x.numero); pon('fecha', x.fecha); pon('moneda', x.moneda); pon('vence', x.vence);
            pon('total', x.total != null ? Number(x.total).toFixed(2) : ''); pon('igv', x.igv != null ? Number(x.igv).toFixed(2) : ''); pon('nota', x.detalle);
            aviso('Listo: revisa antes de guardar');
          } catch (e) { falla(e); }
        };
      },
    });
    if (!o) return false;
    try {
      if (o._borrar) { if (!await preguntarBorrar('¿Borrar el gasto?')) return false; await api('gastos/' + g.id, { method: 'DELETE' }); return true; }
      const prov = provs.find((p) => p.nombre === o.proveedor_nombre);
      const body = { ...o, proveedor_id: prov ? prov.id : null, total_cent: aCent(o.total), igv_cent: o.igv === '' ? null : aCent(o.igv), servicio_id: o.servicio_id || null };
      body.reparto = String(o.reparto || '').split(/\r?\n/).map((l) => l.split('|').map((x) => x.trim())).filter((c) => c[0]).map((c) => ({ venta_id: c[0], servicio_id: Number(c[1]) || null, usd_cent: aCent(c[2]) || 0 }));
      delete body.total; delete body.igv; delete body._borrar; delete body.reparto_json;
      if (o.archivo) body.archivo = await leerArchivo(o.archivo, 1800);
      const dlg = document.querySelector('dialog.op-dlg'); if (!body.archivo && dlg && dlg._archivo) body.archivo = dlg._archivo;
      try { await api('gastos' + (g.id ? '/' + g.id : ''), { method: g.id ? 'PATCH' : 'POST', body }); }
      catch (e) { if (e.datos && e.datos.repetida && await preguntar(e.message + '. ¿Guardar igual?')) await api('gastos' + (g.id ? '/' + g.id : ''), { method: g.id ? 'PATCH' : 'POST', body: { ...body, forzar: true } }); else throw e; }
      aviso('Gasto guardado'); return true;
    } catch (e) { falla(e); return false; }
  }

  // ---------- CÓMO VOY ----------
  async function vistaNumeros(b) {
    const mes = estado.mesNum || hoyISO().slice(0, 7);
    const d = await api('numeros?mes=' + mes);
    const k = (t, val, sub, tono = '') => `<div class="op-kpi ${tono}"><small>${t}</small><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    b.innerHTML = `<div class="op-hdr"><h2>Cómo voy</h2><input type="month" id="op-mesnum" value="${mes}"></div>
      <div class="op-grid op-grid4">${k('Ventas del mes', d.ventas_n, money(d.vendido))}${k('Cobrado en el mes', money(d.cobrado))}${k('Por cobrar (todas)', money(d.por_cobrar), '', d.por_cobrar ? 'ambar' : '')}${k('Ganancia de las ventas', money(d.ganancia), 'ticket promedio ' + money(d.ticket))}</div>
      <div class="op-grid op-grid4">${k('Gastos de la agencia', money(d.gastos_agencia))}${k('Utilidad estimada', money(d.utilidad_estimada), 'ganancia − gastos de la agencia', d.utilidad_estimada < 0 ? 'rojo' : '')}${k('IGV ventas − compras', money(d.igv_diferencia), `ventas ${money(d.igv_ventas)} · compras ${money(d.igv_compras)} · referencial`)}${k('Canceladas', d.canceladas_n, 'retenido ' + money(d.retenido))}</div>
      <div class="op-grid op-grid2"><div class="op-card"><div class="op-card-h"><b>De dónde vienen (leads del mes)</b></div><table class="op-tabla"><thead><tr><th>Fuente</th><th class="n">Leads</th><th class="n">Compraron</th><th class="n">Conversión</th></tr></thead><tbody>${d.canales.map((c) => `<tr><td>${esc(c.fuente)}</td><td class="n">${c.leads}</td><td class="n">${c.ventas}</td><td class="n">${c.leads ? Math.round(c.ventas / c.leads * 100) : 0}%</td></tr>`).join('') || '<tr><td colspan="4">Sin leads</td></tr>'}</tbody></table></div>
      <div class="op-card"><div class="op-card-h"><b>Qué se vendió</b></div><table class="op-tabla"><tbody>${d.por_destino.map((x) => `<tr><td>${esc(x.producto)}</td><td class="n">${x.n}</td><td class="n">${money(x.total)}</td></tr>`).join('') || '<tr><td>Sin ventas</td></tr>'}</tbody></table>
        <div class="op-card-h" style="margin-top:12px"><b>Cobros por medio</b></div><table class="op-tabla"><tbody>${d.metodos.map((x) => `<tr><td>${esc(x.medio)}</td><td class="n">${x.n}</td><td class="n">${money(x.total)}</td></tr>`).join('') || '<tr><td>Sin cobros</td></tr>'}</tbody></table></div></div>
      <div class="op-card"><div class="op-card-h"><b>Reportes</b><div class="op-acc">${sel('rp', [['mes', 'Por mes de venta'], ['salida', 'Por mes de salida'], ['producto', 'Por viaje'], ['canal', 'Por canal'], ['asesor', 'Por asesor'], ['intermediario', 'Por intermediario'], ['pais', 'Por país']], estado.repPor || 'mes').replace('<select', '<select id="op-rp"')}<input type="date" id="op-rd" value="${estado.repDesde || hoyISO().slice(0, 4) + '-01-01'}"><input type="date" id="op-rh" value="${estado.repHasta || hoyISO()}"><button class="btn btn-sm btn-ghost" id="op-rcsv">CSV</button></div></div><div id="op-rep"><div class="op-vacio">Cargando…</div></div></div>
      ${d.resenas.length ? `<div class="op-card"><div class="op-card-h"><b>Reseñas del mes</b></div>${d.resenas.map((r) => `<a class="op-fila" href="#/op/venta/${r.id}"><span>${'★'.repeat(r.estrellas)} ${esc(r.nombre)}</span><small>${esc(r.texto || '')}</small></a>`).join('')}</div>` : ''}`;
    b.querySelector('#op-mesnum').onchange = (e) => { estado.mesNum = e.target.value; vistaNumeros(b).catch(falla); };
    let rep = null;
    const cargarRep = async () => {
      estado.repPor = b.querySelector('#op-rp').value; estado.repDesde = b.querySelector('#op-rd').value; estado.repHasta = b.querySelector('#op-rh').value;
      rep = await api(`reportes?por=${estado.repPor}&desde=${estado.repDesde}&hasta=${estado.repHasta}`);
      const tot = rep.filas.reduce((a, r) => ({ ventas: a.ventas + r.ventas, pax: a.pax + (r.pax || 0), vendido: a.vendido + r.vendido, cobrado: a.cobrado + r.cobrado, ganancia: a.ganancia + r.ganancia }), { ventas: 0, pax: 0, vendido: 0, cobrado: 0, ganancia: 0 });
      b.querySelector('#op-rep').innerHTML = rep.filas.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th></th><th class="n">Ventas</th><th class="n">Pax</th><th class="n">Vendido</th><th class="n">Cobrado</th><th class="n">Comisiones</th><th class="n">Ganancia</th><th class="n">Margen</th><th class="n">★</th></tr></thead><tbody>${rep.filas.map((r) => `<tr><td>${esc(r.clave)}</td><td class="n">${r.ventas}</td><td class="n">${r.pax || 0}</td><td class="n">${money(r.vendido)}</td><td class="n">${money(r.cobrado)}</td><td class="n">${r.comisiones ? money(r.comisiones) : ''}</td><td class="n">${money(r.ganancia)}</td><td class="n">${r.vendido ? Math.round(r.ganancia / r.vendido * 100) + '%' : ''}</td><td class="n">${r.estrellas ? Number(r.estrellas).toFixed(1) : ''}</td></tr>`).join('')}<tr class="fuerte"><td><b>Total</b></td><td class="n">${tot.ventas}</td><td class="n">${tot.pax}</td><td class="n">${money(tot.vendido)}</td><td class="n">${money(tot.cobrado)}</td><td></td><td class="n">${money(tot.ganancia)}</td><td class="n">${tot.vendido ? Math.round(tot.ganancia / tot.vendido * 100) + '%' : ''}</td><td></td></tr></tbody></table></div><p class="op-mut">Ganancia = vendido − costo de los servicios − comisiones. Con facturas cargadas, mira la ganancia real en cada venta.</p>` : '<div class="op-vacio">Sin ventas en ese período.</div>';
    };
    ['#op-rp', '#op-rd', '#op-rh'].forEach((k) => { b.querySelector(k).onchange = () => cargarRep().catch(falla); });
    b.querySelector('#op-rcsv').onclick = () => { if (!rep) return; const cols = ['clave', 'ventas', 'pax', 'vendido', 'cobrado', 'comisiones', 'ganancia']; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + [cols.join(';')].concat(rep.filas.map((r) => cols.map((c) => ['vendido', 'cobrado', 'comisiones', 'ganancia'].includes(c) ? (r[c] / 100).toFixed(2) : String(r[c] ?? '').replace(/;/g, ',')).join(';'))).join('\r\n')], { type: 'text/csv' })); a.download = `reporte-${rep.por}-${rep.desde}-${rep.hasta}.csv`; a.click(); };
    cargarRep().catch(falla);
  }

  // ---------- AJUSTES ----------
  async function vistaAjustes(b) {
    cfg = await api('config');
    const lista = (a) => (a || []).join('\n');
    b.innerHTML = `${selectorAjustes('ajustes')}<div class="op-hdr"><h2>Ajustes de Operación</h2></div>
      <form id="op-cfg" class="op-card"><div class="op-grid op-grid4">${campo('Seña por defecto %', inp('sena_pct', cfg.sena_pct, 'type="number" min="0" max="100"'))}${campo('Recargo tarjeta %', inp('recargo_tarjeta_pct', cfg.recargo_tarjeta_pct, 'type="number" step="0.1"'))}${campo('IGV %', inp('igv_pct', cfg.igv_pct, 'type="number"'))}${campo('Tipo de cambio S/ por US$', inp('tc', cfg.tc, 'type="number" step="0.01"'))}</div>
        <div class="op-grid op-grid3">${campo('Medios de pago / pasarelas (uno por línea)', `<textarea name="pasarelas" rows="7">${esc(lista(cfg.pasarelas))}</textarea>`, 'Cualquier pasarela nueva se agrega aquí.')}${campo('Equipo de ventas (uno por línea)', `<textarea name="equipo" rows="7">${esc(lista(cfg.equipo))}</textarea>`)}</div>
        ${campo('Cuentas para cobrar (una por línea: Banco | Moneda | Número | CCI | Titular)', `<textarea name="cuentas" rows="4">${esc((cfg.cuentas || []).map((c) => [c.banco, c.moneda, c.numero, c.cci, c.titular].map((x) => x || '').join(' | ')).join('\n'))}</textarea>`, 'Salen en el link del cliente y en el estado de pagos mientras quede saldo.')}
        <div class="op-grid op-grid3">${campo('Asistencia: nombre', inp('as_nombre', cfg.asistencia.nombre || ''))}${campo('Asistencia: WhatsApp', inp('as_tel', cfg.asistencia.telefono || ''))}${campo('Asistencia: texto', inp('as_texto', cfg.asistencia.texto || ''))}</div>
        ${campo('Condiciones del servicio (salen en el link del cliente)', `<textarea name="condiciones" rows="6">${esc(cfg.condiciones || '')}</textarea>`)}
        <div class="op-grid op-grid3">${campo('Etiquetas de ventas (una por línea)', `<textarea name="etiquetas" rows="4">${esc(lista(cfg.etiquetas))}</textarea>`)}${campo('Descuento niño en opcionales %', inp('descuento_nino_pct', cfg.descuento_nino_pct || 0, 'type="number" min="0" max="100"'), 'Sugerencia al cargar el precio de niño de un opcional.')}<div></div></div>
        <h4>Facturación electrónica (Nubefact)</h4>
        <div class="op-grid op-grid4">${campo('Serie de facturas', inp('f_serie_factura', (cfg.factura || {}).serie_factura || 'F001'))}${campo('Serie de boletas', inp('f_serie_boleta', (cfg.factura || {}).serie_boleta || 'B001'))}${campo('IGV de lo que vendes', sel('f_tipo_igv', [['exportacion', 'Exportación de servicios (turista extranjero)'], ['gravado', 'Gravado 18%'], ['exonerado', 'Exonerado']], (cfg.factura || {}).tipo_igv || 'exportacion'))}${campo('Último número usado', inp('f_ultimo', (cfg.factura || {}).ultimo_factura || 0, 'type="number" min="0"'), 'Facturas. Las boletas siguen su propio número.')}</div>
        <p class="op-mut">La ruta y el token de Nubefact no van aquí: se cargan como secretos del CRM (NUBEFACT_URL y NUBEFACT_TOKEN). Hasta entonces el botón "Emitir" avisa y se sigue anotando a mano. Confirma con tu contador el tipo de IGV.</p>
        <h4>Mensajes de WhatsApp</h4><p class="op-mut">Vacío = el texto de fábrica. Puedes usar {nombre}, {viaje}, {link}, {monto}, {fecha} y {servicios}.</p>
        ${Object.entries(MSJ).filter(([k]) => k !== 'recordatorio').map(([k, [t, def]]) => campo(t, `<textarea name="m_${k}" rows="3" placeholder="${esc(def)}">${esc((cfg.mensajes || {})[k] || '')}</textarea>`)).join('')}
        <button class="btn btn-primary">Guardar</button></form>
      <div class="op-card"><div class="op-card-h"><b>Calendario en el celular</b></div><p class="op-mut">Enlace privado para Google Calendar o iPhone con salidas y servicios.</p><div class="op-link"><input readonly value="${esc(location.origin + '/api/op/ics?k=' + (cfg.ics_token || ''))}" onclick="this.select()"><button class="btn btn-sm btn-ghost" id="op-ics-ren">Renovar enlace</button></div></div>`;
    conectarSelector(b);
    b.querySelector('#op-cfg').onsubmit = async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target));
      const lin = (t) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean);
      const body = {
        sena_pct: fd.sena_pct, recargo_tarjeta_pct: fd.recargo_tarjeta_pct, igv_pct: fd.igv_pct, tc: fd.tc, pasarelas: lin(fd.pasarelas), equipo: lin(fd.equipo),
        guias: cfg.guias || [], choferes: cfg.choferes || [],
        cuentas: lin(fd.cuentas).map((l) => { const [banco, moneda, numero, cci, titular] = l.split('|').map((x) => x.trim()); return { banco, moneda, numero, cci, titular }; }),
        asistencia: { nombre: fd.as_nombre, telefono: fd.as_tel, texto: fd.as_texto }, condiciones: fd.condiciones,
        etiquetas: lin(fd.etiquetas), descuento_nino_pct: fd.descuento_nino_pct || 0,
        factura: { ...(cfg.factura || {}), serie_factura: fd.f_serie_factura, serie_boleta: fd.f_serie_boleta, tipo_igv: fd.f_tipo_igv, ultimo_factura: Number(fd.f_ultimo) || 0 },
        mensajes: Object.fromEntries(Object.keys(MSJ).map((k) => [k, ('m_' + k) in fd ? String(fd['m_' + k] || '').trim() : String((cfg.mensajes || {})[k] || '')]).filter(([, x]) => x)),
      };
      try { cfg = { ...cfg, ...(await api('config', { method: 'PUT', body })) }; aviso('Ajustes guardados'); } catch (er) { falla(er); }
    };
    b.querySelector('#op-ics-ren').onclick = async () => { if (!await preguntar('El enlace anterior deja de funcionar. ¿Renovar?')) return; try { await api('config', { method: 'PUT', body: { renovar_ics: true } }); vistaAjustes(b); } catch (e) { falla(e); } };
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
  async function emitirComprobante(f) {
    const v = f.venta;
    const o = await modal('Emitir comprobante electrónico', `<div class="op-2">${campo('Tipo', sel('tipo', [['boleta', 'Boleta'], ['factura', 'Factura']], 'boleta'))}${campo('Documento del cliente', sel('cliente_doc_tipo', [['pasaporte', 'Pasaporte'], ['dni', 'DNI'], ['ruc', 'RUC'], ['ce', 'Carné de extranjería']], 'pasaporte'))}</div>
      <div class="op-2">${campo('Número', inp('cliente_doc', (f.viajeros[0] && f.viajeros[0].doc_numero) || ''))}${campo('Nombre o razón social', inp('cliente_nombre', (f.viajeros[0] && f.viajeros[0].nombre_completo) || v.nombre))}</div>
      <div class="op-2">${campo('Dirección (factura)', inp('cliente_direccion', ''))}${campo('Email para enviarla', inp('email', v.email || ''))}</div>
      <div class="op-2">${campo('Monto (USD)', inp('monto', deCent(f.plata.total)))}${campo('IGV', sel('tipo_igv', [['exportacion', 'Exportación de servicios'], ['gravado', 'Gravado'], ['exonerado', 'Exonerado']], (cfg.factura || {}).tipo_igv || 'exportacion'))}</div>
      ${campo('Descripción', inp('descripcion', 'Servicios turísticos: ' + v.producto_nombre))}`, { ok: 'Emitir' });
    if (!o) return;
    try { recargar(await api(`ventas/${v.id}/comprobante`, { body: { ...o, monto_centavos: aCent(o.monto) } })); aviso('Comprobante emitido'); } catch (e) { falla(e); }
  }

  // ---------- CLIENTES: ficha e importación ----------
  async function fichaCliente(id) {
    try {
      const d = await api('clientes/' + id); const l = d.lead;
      await modal(`${l.nombre} · #${l.id}`, `<p>${esc(l.whatsapp || '')} ${esc(l.email || '')} ${l.pais ? '· ' + esc(l.pais) : ''} ${l.fuente ? '· vino por ' + esc(l.fuente) : ''}${l.cumple ? ' · 🎂 ' + l.cumple.split('-').reverse().join('/') : ''}</p>
        ${d.saldo ? `<div class="op-aviso ok">Saldo a favor: <b>${money(d.saldo)}</b></div>` : ''}
        <h4>Viajes</h4>${d.ventas.map((v) => `<a class="op-fila" href="#/op/venta/${v.id}"><span>${esc(v.numero || '')} ${esc(v.producto_nombre)} · ${fc(v.fecha_inicio)}</span><small>${esc(v.estado)} · ${money(v.total_centavos)}${v.resena_estrellas ? ' · ' + '★'.repeat(v.resena_estrellas) : ''}</small></a>`).join('') || '<div class="op-vacio">Sin viajes todavía.</div>'}
        <h4>Propuestas</h4>${d.propuestas.map((p) => `<div class="op-fila"><span>${esc(p.nombre)} · ${esc(p.slug)}</span><small>${esc(p.estado)}${p.aceptada_en ? ' · aceptó ' + fc(p.aceptada_en) : ''}</small></div>`).join('') || '<div class="op-vacio">Sin propuestas.</div>'}
        ${d.viajan_por_el.length ? `<h4>Escribe por</h4>${d.viajan_por_el.map((x) => `<div class="op-fila"><span>#${x.id} ${esc(x.nombre)}</span><small>${esc(x.contacto_relacion || '')}</small></div>`).join('')}` : ''}
        ${d.movimientos.length ? `<h4>Movimientos del saldo</h4>${d.movimientos.map((m) => `<div class="op-fila"><span>${esc(m.motivo || '')}</span><small>${fc(m.creado_en)} · ${m.monto_cent > 0 ? '+' : ''}${money(m.monto_cent)}</small></div>`).join('')}` : ''}`, { ok: null, ancho: 640 });
    } catch (e) { falla(e); }
  }
  async function importarClientes() {
    const o = await modal('Importar clientes', `<p class="op-mut">Pega desde Excel o Google Sheets, con la primera fila de títulos. Columnas que entiendo: <b>nombre, whatsapp, email, pais, cumple, fuente, notas</b>. Si el WhatsApp o el mail ya existe, la fila se salta.</p>
      <textarea name="datos" rows="10" placeholder="nombre;whatsapp;email;pais;cumple&#10;Ana Pérez;+54 9 11 5555 1111;ana@x.com;Argentina;21/07"></textarea>
      ${campo('Entran como', sel('etapa', [['ganado', 'Clientes que ya viajaron'], ['lead_nuevo', 'Leads nuevos']], 'ganado'))}`, { ok: 'Importar' });
    if (!o || !o.datos.trim()) return;
    const lineas = o.datos.trim().split(/\r?\n/); const sep = lineas[0].includes('\t') ? '\t' : lineas[0].includes(';') ? ';' : ',';
    const cab = lineas[0].split(sep).map((x) => x.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace('telefono', 'whatsapp').replace('cumpleanos', 'cumple').replace('correo', 'email'));
    const filas = lineas.slice(1).map((l) => { const c = l.split(sep); const r = {}; cab.forEach((k, i) => { r[k] = (c[i] || '').trim(); }); return r; });
    try { const r = await api('clientes/importar', { body: { filas, etapa: o.etapa } }); aviso(`${r.nuevos} nuevos · ${r.repetidos} ya estaban${r.sin_nombre ? ' · ' + r.sin_nombre + ' sin nombre' : ''}`); } catch (e) { falla(e); }
  }

  // ---------- PROPUESTAS: opcionales y hoteles a elegir ----------
  async function vistaPropuestas(b) {
    b.innerHTML = '<div class="ag-empty">Cargando propuestas…</div>';
    const l = await api('propuestas');
    b.innerHTML = `<div class="op-hdr"><h2>Propuestas</h2></div>
      <p class="op-mut">Suma opcionales con precio de adulto, niño e infante y hasta 4 hoteles para comparar. Aparecen en el link de la propuesta (sin volver a publicarla) con un botón "Acepto la propuesta": el cliente elige, ve el total y te llega el aviso. Al crear la venta, lo elegido entra solo.</p>
      ${l.length ? `<div class="op-tabla-w"><table class="op-tabla"><thead><tr><th>Cliente</th><th>Viaje</th><th>Estado</th><th>Extras</th><th>Eligió</th><th></th></tr></thead><tbody>${l.map((p) => `<tr><td><b>${esc(p.nombre)}</b><br><small class="op-mut">${esc(p.slug)}</small></td><td>${fc(p.fecha_inicio)} · ${p.pasajeros} pax${p.total_venta_cent ? ' · ' + money(p.total_venta_cent) : ''}</td>
        <td>${esc(p.estado)}${p.valid_until ? `<br><small class="${p.valid_until < hoyISO() ? 'rojo' : 'op-mut'}">vence ${fc(p.valid_until)}</small>` : ''}</td>
        <td>${p.extras ? `${p.extras.opcionales.length} opcionales · ${p.extras.hoteles.length} hoteles` : '<span class="op-mut">—</span>'}</td>
        <td>${p.eleccion ? `<b>${money(p.eleccion.total_cent)}</b><br><small class="op-mut">${fc(p.eleccion.en)}${p.eleccion.nota ? ' · “' + esc(p.eleccion.nota) + '”' : ''}</small>` : ''}</td>
        <td><button class="btn btn-sm btn-ghost" data-ex="${p.id}">Opcionales y hoteles</button>${p.estado === 'publicada' ? `<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="https://luna-llena-propuestas.vercel.app/${esc(p.slug)}/#personaliza">Ver</a>` : ''}${p.venta_id ? `<a class="btn btn-sm btn-ghost" href="#/op/venta/${p.venta_id}">Venta</a>` : p.cotizacion_id ? `<button class="btn btn-sm ${p.eleccion ? 'btn-primary' : 'btn-ghost'}" data-venta="${p.cotizacion_id}">Crear venta</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="ag-empty">Todavía no hay propuestas: se arman en Cotizaciones.</div>'}`;
    b.querySelectorAll('[data-venta]').forEach((x) => { x.onclick = () => ventaDesdeCotizacion(x.dataset.venta); });
    b.querySelectorAll('[data-ex]').forEach((x) => { x.onclick = () => editarExtras(l.find((p) => p.id === Number(x.dataset.ex))).then((ok) => ok && vistaPropuestas(b)); });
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

  // ---------- BIBLIOTECA: avisos de tarifas y banco de fotos ----------
  async function vistaBiblioteca(b) {
    b.innerHTML = '<div class="ag-empty">Revisando tarifas…</div>';
    const [a, fotos] = await Promise.all([api('biblioteca/avisos'), api('fotos')]);
    const bloque = (t, xs, extra, tono) => `<div class="op-card ${xs.length ? tono : ''}"><div class="op-card-h"><b>${t}</b><span class="op-n">${xs.length}</span></div>${xs.slice(0, 40).map((x) => `<a class="op-fila" href="#/cotizaciones/${x.clase === 'hotel' ? 'hoteles' : 'servicios'}"><span>${x.clase === 'hotel' ? '🏨' : '🎟️'} ${esc(x.nombre)}</span><small>${esc(x.ciudad || '')}${extra(x)}</small></a>`).join('') || '<div class="op-vacio">Nada ✓</div>'}${xs.length > 40 ? `<div class="op-vacio">y ${xs.length - 40} más</div>` : ''}</div>`;
    const destinos = [...new Set(fotos.map((f) => f.destino))];
    b.innerHTML = `<div class="op-hdr"><h2>Biblioteca</h2><div class="op-acc">${esEquipo() ? '<button class="btn btn-sm btn-ghost" id="op-exp-tar">Exportar tarifario (Excel)</button>' : ''}<a class="btn btn-sm btn-ghost" href="#/cotizaciones/servicios">Ir al tarifario</a></div></div>
      <p class="op-mut">Lo que conviene revisar del tarifario antes de cotizar. El tarifario está en Cotizaciones › Configuración (Servicios y Hoteles). Para importar tarifas usa Cotizaciones › Configuración › Importar: ahora también acepta la columna tipo_pax (general, nacional, can, extranjero).</p>
      <div class="op-grid op-grid2">${bloque('Tarifa vencida', a.vencidas, (x) => ' · venció ' + fc(x.hasta), 'rojo')}${bloque('Vencen en 30 días', a.por_vencer, (x) => ' · hasta ' + fc(x.hasta), 'ambar')}${bloque('Sin ninguna tarifa', a.sin_tarifa, () => '', 'ambar')}${bloque('Solo con tarifa de prueba', a.de_prueba, () => '', '')}</div>
      <div class="op-card"><div class="op-card-h"><b>Banco de fotos por destino</b><button class="btn btn-sm btn-primary" id="op-foto">+ Foto</button></div>
        <p class="op-mut">La foto de portada del destino sale arriba del Travel Book de cada viaje que pase por ahí.</p>
        ${destinos.map((d) => `<h4>${esc(d)}</h4><div class="op-fotos">${fotos.filter((f) => f.destino === d).map((f) => `<figure><img loading="lazy" src="${esc(f.url || '/api/viaje-foto?id=' + f.id)}" alt="${esc(f.titulo || d)}"><figcaption>${f.portada ? '★ portada · ' : ''}${esc(f.titulo || '')} <button class="btn btn-sm btn-ghost" data-bf="${f.id}">Quitar</button></figcaption></figure>`).join('')}</div>`).join('') || '<div class="op-vacio">Sin fotos todavía.</div>'}</div>`;
    const et = b.querySelector('#op-exp-tar'); if (et) et.onclick = async () => { try { const r = await fetch('/api/op/biblioteca/tarifario.csv', { headers: { 'x-crm-token': token() } }); if (!r.ok) throw new Error('No se pudo exportar'); const x = document.createElement('a'); x.href = URL.createObjectURL(await r.blob()); x.download = `tarifario-${hoyISO()}.csv`; x.click(); } catch (e) { falla(e); } };
    b.querySelector('#op-foto').onclick = async () => {
      const o = await modal('Foto de un destino', `<div class="op-2">${campo('Destino', inp('destino', '', 'required list="op-dl-dest" placeholder="Cusco, Machu Picchu, Puno…"'))}${campo('Título', inp('titulo'))}</div><datalist id="op-dl-dest">${destinos.map((d) => `<option>${esc(d)}</option>`).join('')}</datalist>
        ${campo('Subir foto', '<input type="file" name="archivo" accept="image/*">')}${campo('…o pegar una URL (https)', inp('url', ''))}<label class="op-check"><input type="checkbox" name="portada" checked> Usar de portada para ese destino</label>`);
      if (!o) return;
      try { const body = { destino: o.destino, titulo: o.titulo, url: o.url, portada: !!o.portada }; if (o.archivo) body.archivo = await leerArchivo(o.archivo, 1800); await api('fotos', { body }); vistaBiblioteca(b); } catch (e) { falla(e); }
    };
    b.querySelectorAll('[data-bf]').forEach((x) => { x.onclick = async () => { if (!await preguntarBorrar('¿Quitar la foto?')) return; try { await api('fotos/' + x.dataset.bf, { method: 'DELETE' }); vistaBiblioteca(b); } catch (e) { falla(e); } }; });
  }

  // ---------- AYUDA: manual del equipo ----------
  const MANUAL = [
    ['Empezar', 'Tu día en Hoy', 'Hoy junta lo que pide atención: quién sale, quién vuelve, cobros vencidos, reservas por confirmar, quién aceptó la propuesta y cumpleaños. Cada fila te lleva a la venta.'],
    ['Empezar', 'Quién soy en este dispositivo', 'La primera vez elige tu nombre arriba: queda en el historial de cada cambio.'],
    ['Vender', 'Opcionales y hoteles en la propuesta', 'En Propuestas toca "Opcionales y hoteles". Carga hasta 4 hoteles (el primero va incluido, los otros con lo que suman por persona) y opcionales con precio de adulto, niño e infante. El cliente los ve en su link, elige y toca "Acepto la propuesta". Te llega el aviso en Hoy.'],
    ['Vender', 'Tarifas para peruanos, CAN y extranjeros', 'En el tarifario cada tarifa puede ser para todos o solo para peruanos, Comunidad Andina o extranjeros. La cotización elige sola según el país del pedido; si no hay una específica usa la de "Todos".'],
    ['Vender', 'Confirmar la venta', 'En Ventas › "+ Venta desde cotización" (o en Propuestas › "Crear venta"). Elige modalidad (seña + saldo, total o cuotas), la seña (50 % por defecto) y el asesor. Cada línea pasa a ser un servicio Pendiente y lo que eligió el cliente entra aparte.'],
    ['Cobrar', 'Registrar un pago', 'Cobros › Registrar pago. Pon el N° de operación y sube el voucher: si la foto o el número ya se usaron te aviso. Si paga un pasajero solo, elígelo en "Lo paga". Cada pago tiene su recibo.'],
    ['Cobrar', 'Link de pago y recargo', 'Cobros › Link de pago calcula cuánto cobrar con el recargo de tarjeta. Generas el link en tu pasarela por ese monto, lo pegas y se manda por WhatsApp.'],
    ['Cobrar', 'Saldo a favor', 'Si cancela y no se le devuelve todo, en la cancelación pon cuánto queda a favor (o "Dejar a favor del cliente"). En su próxima venta se usa con el medio "Saldo a favor".'],
    ['Cobrar', 'Cancelar una venta', 'Cobros › Cancelar la venta: motivo, cuánto retienes y cuánto queda a favor. Lo que se devuelve se registra como reembolso.'],
    ['Operar', 'Servicios y reservas', 'Cada servicio pasa de Pendiente (no se pidió) a Reservado (se pidió) a Confirmado (con código). Se guarda al cambiar.'],
    ['Operar', 'Viajeros y pasaportes', 'Viajeros › "Leer pasaporte con IA" llena los datos desde la foto; revisa antes de guardar. Para grupos usa "Importar lista" pegando desde Excel. "Datos para emitir" baja un CSV para trenes y entradas.'],
    ['Cliente', 'Un solo link', 'El link de la propuesta cambia de etapa: Confirmación (el cliente toca "Confirmo") y después Travel Book (itinerario con el estado de cada reserva, documentos, avance de pago y reseña). Se maneja en Documentos.'],
    ['Cliente', 'Mensajes de WhatsApp', 'Los botones de enviar mandan por el WhatsApp de Luna Llena si el chat está abierto (o por WhatsApp Web si está conectado). Si no se puede, se abre WhatsApp con el texto listo. Los textos se editan en Ajustes › Mensajes.'],
    ['Cliente', 'Clientes, duplicados y cumpleaños', 'Clientes junta a todos con lo que compraron. Toca el nombre para ver su ficha (viajes, propuestas, saldo). "Posibles duplicados" une repetidos. "Importar" trae una lista desde Excel.'],
    ['Plata', 'Facturas de proveedores', 'Finanzas › "+ Gasto o factura" (o desde la venta en Dinero). "Leer factura con IA" llena los datos. Si una factura cubre varios servicios o ventas, repártela. "Duplicar" carga otra parecida.'],
    ['Plata', 'Comisión de un intermediario', 'En Editar datos pon quién trajo la venta y el %. En Documentos sale el recibo de comisión y en Hoy las comisiones por pagar cuando el viaje terminó.'],
    ['Plata', 'Factura electrónica', 'Documentos › Emitir comprobante electrónico (boleta o factura) va por Nubefact cuando esté conectado. Si la emitiste en otro lado, "Anotar factura emitida".'],
    ['Plata', 'Cómo voy y reportes', 'Cómo voy muestra el mes: vendido, cobrado, por cobrar, ganancia, gastos, IGV y de dónde vienen los clientes. Abajo, reportes por mes, viaje, canal, asesor, intermediario o país, con CSV.'],
    ['Biblioteca', 'Tarifas vencidas y fotos', 'Biblioteca avisa qué tarifas vencieron, cuáles vencen en 30 días y qué servicios no tienen tarifa. El banco de fotos pone la portada de cada destino en el Travel Book.'],
  ];
  function vistaAyuda(b) {
    const pintar = (q) => {
      const n = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const xs = MANUAL.filter((m) => !q || n(m.join(' ')).includes(n(q)));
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
#view-op .op-tabs a,#view-op .op-subtabs a{padding:8px 12px;color:var(--ink-2);text-decoration:none;border-bottom:2px solid transparent;font-weight:600;font-size:14px}
#view-op .op-tabs a[aria-current="true"],#view-op .op-subtabs a[aria-current="true"]{color:var(--ink);border-color:var(--brand)}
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
#view-op .op-kpi{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:2px}#view-op .op-kpi b{font-size:22px;font-variant-numeric:tabular-nums}#view-op .op-kpi small{color:var(--ink-3)}#view-op .op-kpi.rojo b{color:var(--op-bad)}#view-op .op-kpi.ambar b{color:var(--op-warn)}#view-op .op-kpi.mut b{color:var(--ink-3)}
#view-op .op-bar{height:8px;background:var(--surface-2);border-radius:8px;overflow:hidden;margin:6px 0 10px}#view-op .op-bar i{display:block;height:100%;background:var(--brand)}
#view-op .op-kv{width:100%;font-size:14px}#view-op .op-kv td{padding:4px 0}#view-op .op-kv td:last-child{text-align:right;font-variant-numeric:tabular-nums}#view-op .op-kv .fuerte td{font-weight:700;border-top:1px solid var(--line)}#view-op .rojo{color:var(--op-bad)}
#view-op .op-f,.op-dlg .op-f{display:flex;flex-direction:column;gap:3px;margin-bottom:8px;font-size:13px}#view-op .op-f span,.op-dlg .op-f span{color:var(--ink-2);font-weight:600}#view-op .op-f small,.op-dlg .op-f small{color:var(--ink-3)}
#view-op .op-f input,#view-op .op-f select,#view-op .op-f textarea,.op-dlg input,.op-dlg select,.op-dlg textarea{font:inherit;font-size:14px;padding:7px 9px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);width:100%;box-sizing:border-box}
#view-op .op-2,.op-dlg .op-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}#view-op .op-3,.op-dlg .op-3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
#view-op .op-check,.op-dlg .op-check{display:flex;gap:8px;align-items:center;font-size:14px;margin:6px 0}#view-op .op-check input,.op-dlg .op-check input{width:auto}
#view-op .op-link{display:flex;gap:6px;margin:8px 0}#view-op .op-link input,.op-dlg .op-link input{flex:1;font-size:13px}
#view-op .op-botonera{display:flex;gap:6px;flex-wrap:wrap}
#view-op .op-prio{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:var(--ink-3)}#view-op .op-prio.urgente{background:var(--op-bad)}#view-op .op-prio.alta{background:var(--op-warn)}
#view-op .op-cal{border:1px solid var(--line);border-radius:10px;overflow:hidden;margin-bottom:12px;background:var(--surface)}#view-op .op-cal-h,#view-op .op-cal-g{display:grid;grid-template-columns:repeat(7,1fr)}#view-op .op-cal-h span{padding:6px;font-size:12px;color:var(--ink-3);text-align:center;border-bottom:1px solid var(--line)}
#view-op .op-cal-c{min-height:78px;border:0;border-right:1px solid var(--line-soft,var(--line));border-bottom:1px solid var(--line-soft,var(--line));background:none;text-align:left;padding:5px;cursor:pointer;display:flex;flex-direction:column;gap:2px;font:inherit;color:var(--ink)}
#view-op .op-cal-c.vacia{cursor:default;background:var(--surface-sunk,transparent)}#view-op .op-cal-c.hoy b{color:var(--brand)}#view-op .op-cal-c.sel{background:var(--surface-2)}
#view-op .op-cal-c i{font-style:normal;font-size:11px;font-weight:700;border-radius:4px;padding:0 4px}#view-op .c-sal{color:var(--brand)}#view-op .c-reg{color:var(--ink-3)}#view-op .c-serv{color:var(--op-ok)}#view-op .c-tar{color:var(--op-warn)}#view-op .c-cuo{color:var(--op-bad)}
#view-op h4{margin:12px 0 2px;font-size:13px;color:var(--ink-2)}
#view-op .op-fotos{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}#view-op .op-fotos figure{margin:0}#view-op .op-fotos img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;display:block}#view-op .op-fotos figcaption{font-size:12px;color:var(--ink-3);display:flex;justify-content:space-between;align-items:center;gap:4px}
#view-op details.op-card summary{cursor:pointer}#view-op details.op-card p{margin:8px 0 0;color:var(--ink-2)}
.op-dlg details summary{cursor:pointer;margin:8px 0}.op-dlg h4{margin:12px 0 4px;font-size:13px}
.op-dlg{border:1px solid var(--line);border-radius:12px;padding:0;width:calc(100% - 32px);background:var(--surface);color:var(--ink);box-shadow:var(--shadow-lift,0 10px 40px rgba(0,0,0,.25))}.op-dlg::backdrop{background:rgba(0,0,0,.4)}
.op-dlg form{padding:18px 20px}.op-dlg h3{margin:0 0 12px}.op-dlg-b{max-height:65vh;overflow:auto}.op-dlg-a{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}.op-dlg .op-mut{color:var(--ink-3);font-size:13px}.op-dlg .op-card{border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin:8px 0}.op-dlg .op-aviso{background:var(--surface-2);padding:8px 10px;border-radius:6px;margin:6px 0;font-size:14px}.op-dlg .rojo{color:var(--danger)}
.op-toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:var(--ink,#161616);color:var(--surface,#fff);padding:10px 16px;border-radius:8px;z-index:9999;font-size:14px;max-width:90vw;box-shadow:0 6px 20px rgba(0,0,0,.25)}.op-toast.malo{background:var(--danger,#C0392B);color:#fff}
@media (max-width:640px){#view-op .op-2,#view-op .op-3,.op-dlg .op-2,.op-dlg .op-3{grid-template-columns:1fr}#view-op .op-q{min-width:0;width:100%}#view-op .op-cal-c{min-height:54px}#view-op .op-cal-c i{font-size:9px}}`;

  window.op = { mostrar, ruta: rutaTxt, setRuta, adjuntador, abrirArchivo };
})();
