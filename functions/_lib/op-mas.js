// Operación, tercera parte (más ideas del manual de Hub de Viajes, código propio):
// - Propuesta: opcionales con precio adulto/niño/infante y hoteles a elegir; el cliente marca y acepta desde el link.
// - Numeración de ventas, saldo a favor del cliente, ficha del cliente, importar clientes.
// - Mandar mensajes por el WhatsApp del CRM (Kapso / puente) con caída a wa.me.
// - Biblioteca: avisos de tarifas vencidas, por vencer, de prueba y servicios sin tarifa; exportar el tarifario.
// - Banco de fotos por destino, reportes y factura electrónica con Nubefact (si está configurado).
import { json } from './auth.js';
import { formatoMonto } from './ventas.js';
import { config, txt, esFecha, hoyLima, sumarDias, guardarArchivo, respuestaArchivo, ficha } from './op.js';
import { setterActivo, alWorker } from './setter.js';
import { puenteActivo, enviarPorPuente } from './puente.js';

const entero = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : null; };
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const usd = (cent) => 'USD ' + new Intl.NumberFormat('en-US', { minimumFractionDigits: cent % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(cent / 100);
const idOk = (s) => String(s || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 24);

// ======================================================================
// PROPUESTA: opcionales y hoteles a elegir
// ======================================================================
export function limpiarExtras(b) {
  const opc = (Array.isArray(b.opcionales) ? b.opcionales : []).slice(0, 20).map((o, i) => ({
    id: idOk(o.id) || 'o' + (i + 1), titulo: txt(o.titulo, 120), detalle: txt(o.detalle, 300),
    adulto: Math.max(0, entero(o.adulto) || 0), nino: Math.max(0, entero(o.nino) || 0), infante: Math.max(0, entero(o.infante) || 0),
    dia: entero(o.dia) || null, tipo: ['tour', 'entrada', 'traslado', 'tren', 'hotel', 'otro'].includes(o.tipo) ? o.tipo : 'tour',
  })).filter((o) => o.titulo);
  const hot = (Array.isArray(b.hoteles) ? b.hoteles : []).slice(0, 4).map((h, i) => ({
    id: idOk(h.id) || 'h' + (i + 1), nombre: txt(h.nombre, 120), detalle: txt(h.detalle, 300), extra_pp: entero(h.extra_pp) || 0,
  })).filter((h) => h.nombre);
  return { opcionales: opc, hoteles: hot, acepta: b.acepta === false ? 0 : 1 };
}

export async function listarPropuestasExtras(env) {
  const { results } = await env.DB.prepare(`SELECT p.id, p.slug, p.estado, p.valid_until, p.extras_json, p.eleccion_json, p.aceptada_en, p.publicada_en, p.cotizacion_id,
      d.nombre, d.fecha_inicio, d.pasajeros, c.total_venta_cent,
      (SELECT v.id FROM ventas v WHERE v.propuesta_slug = p.slug AND v.estado <> 'cancelada' LIMIT 1) AS venta_id
    FROM ct_propuestas p JOIN ct_pedidos d ON d.id = p.pedido_id LEFT JOIN ct_cotizaciones c ON c.id = p.cotizacion_id
    WHERE p.estado <> 'retirada' ORDER BY COALESCE(p.publicada_en, p.creada_en) DESC LIMIT 80`).all();
  return json(results.map((r) => ({ ...r, extras: parse(r.extras_json, null), eleccion: parse(r.eleccion_json, null), extras_json: undefined, eleccion_json: undefined })));
}

export async function guardarExtras(env, id, b, por) {
  const p = await env.DB.prepare('SELECT id, slug FROM ct_propuestas WHERE id = ?').bind(id).first();
  if (!p) return json({ error: 'No existe esa propuesta' }, 404);
  const x = limpiarExtras(b);
  await env.DB.prepare('UPDATE ct_propuestas SET extras_json = ?, actualizada_en = datetime(\'now\') WHERE id = ?').bind(JSON.stringify(x), id).run();
  return json({ ok: true, extras: x, por });
}

// Total de lo que eligió el cliente (centavos, sobre el precio base de la propuesta).
export function totalEleccion(extras, el, pax) {
  let total = 0; const detalle = [];
  const h = (extras.hoteles || []).find((y) => y.id === el.hotel);
  if (h && h.extra_pp) { total += h.extra_pp * pax; detalle.push({ tipo: 'hotel', titulo: `Hotel: ${h.nombre}`, monto: h.extra_pp * pax }); }
  for (const o of el.opcionales || []) {
    const def = (extras.opcionales || []).find((y) => y.id === o.id);
    if (!def) continue;
    const a = Math.max(0, entero(o.a) || 0), n = Math.max(0, entero(o.n) || 0), i = Math.max(0, entero(o.i) || 0);
    if (!a && !n && !i) continue;
    const m = a * def.adulto + n * def.nino + i * def.infante;
    total += m; detalle.push({ tipo: def.tipo, id: def.id, titulo: def.titulo, a, n, i, monto: m, dia: def.dia });
  }
  return { total, detalle, hotel: h ? h.nombre : null };
}

// Sección "Personaliza y acepta" dentro de la página de la propuesta.
export function renderExtras({ extras, eleccion, d, slug, crm, vencida }) {
  if (!extras || (!(extras.opcionales || []).length && !(extras.hoteles || []).length && !extras.acepta)) return '';
  const pax = Number(d.pasajeros) || 1;
  const base = Math.round((Number(d.precio && d.precio.totalPP) || 0) * 100);
  const hot = extras.hoteles || []; const opc = extras.opcionales || [];
  const ya = eleccion && eleccion.en;
  const datos = { slug, pax, base, hoteles: hot, opcionales: opc, api: `${crm || ''}/api/viaje` };
  const fila = (o) => `<div class="llx-o"><div><b>${esc(o.titulo)}</b>${o.detalle ? `<small>${esc(o.detalle)}</small>` : ''}<small>Adulto ${usd(o.adulto)}${o.nino ? ` · Niño ${usd(o.nino)}` : ''}${o.infante ? ` · Infante ${usd(o.infante)}` : ''}</small></div>
    <div class="llx-q">${[['a', 'Adultos'], ...(o.nino ? [['n', 'Niños']] : []), ...(o.infante ? [['i', 'Infantes']] : [])].map(([k, t]) => `<label>${t}<input type="number" min="0" max="${pax}" value="0" data-o="${esc(o.id)}" data-k="${k}"></label>`).join('')}</div></div>`;
  return `<section class="sec" id="personaliza"><div class="shell llx">
  <style>.llx{max-width:820px}.llx-h{display:grid;gap:10px;margin:14px 0}.llx-h label{display:flex;gap:12px;align-items:flex-start;border:1px solid #E5DCCF;border-radius:12px;padding:14px;background:#fff;cursor:pointer}
  .llx-h input{margin-top:4px;accent-color:#FF7A00}.llx-h small,.llx-o small{display:block;color:#6b6258;font-size:14px}.llx-o{display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;border-top:1px solid #E5DCCF;padding:14px 0}
  .llx-q{display:flex;gap:8px}.llx-q label{display:flex;flex-direction:column;font-size:12px;color:#6b6258}.llx-q input{width:64px;padding:8px;border:1px solid #D9CDBE;border-radius:8px;font:inherit}
  .llx-t{position:sticky;bottom:0;background:#161616;color:#fff;border-radius:14px;padding:16px 18px;margin-top:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
  .llx-t b{font-size:22px}.llx-t button{background:#FF7A00;color:#fff;border:0;border-radius:10px;min-height:48px;padding:0 22px;font:700 16px inherit;cursor:pointer}.llx-t button:disabled{opacity:.5}
  .llx textarea{width:100%;min-height:70px;border:1px solid #D9CDBE;border-radius:10px;padding:10px;font:inherit;margin-top:10px}.llx-ok{background:#E3F3EA;border-left:4px solid #1E7B4F;padding:12px 14px;border-radius:8px;margin-top:12px}</style>
  <div class="head"><span class="eyebrow rv">Personaliza tu viaje</span><h2 class="h2 rv">${hot.length ? 'Elige tu hotel' : 'Suma lo que quieras'}${opc.length && hot.length ? '<br>y los extras.' : '.'}</h2></div>
  ${hot.length ? `<div class="llx-h">${hot.map((h, i) => `<label><input type="radio" name="llx-hotel" value="${esc(h.id)}" ${(ya ? eleccion.hotel === h.id : i === 0) ? 'checked' : ''}><div><b>${esc(h.nombre)}</b>${h.detalle ? `<small>${esc(h.detalle)}</small>` : ''}<small>${h.extra_pp ? `${h.extra_pp > 0 ? '+' : '−'} ${usd(Math.abs(h.extra_pp))} por persona` : 'Incluido en el precio'}</small></div></label>`).join('')}</div>` : ''}
  ${opc.length ? `<h3 style="margin:18px 0 0">Opcionales</h3>${opc.map(fila).join('')}` : ''}
  <textarea id="llx-nota" placeholder="¿Algo más que quieras contarnos? (opcional)"></textarea>
  <div class="llx-t"><div><small>Total para ${pax} ${pax === 1 ? 'persona' : 'personas'}</small><br><b id="llx-total">${usd(base * pax)}</b></div>
    ${vencida ? '<span>Esta propuesta venció: escríbenos y la actualizamos.</span>' : `<button id="llx-ok" type="button">${ya ? 'Actualizar mi elección' : 'Acepto la propuesta'}</button>`}</div>
  <div id="llx-msg">${ya ? `<div class="llx-ok">Recibimos tu elección el ${esc(String(eleccion.en).slice(0, 10).split('-').reverse().join('/'))}. Te escribimos para reservar.</div>` : ''}</div>
  <script>(function(){var D=${JSON.stringify(datos).replace(/</g, '\\u003c')};var E=${JSON.stringify(eleccion || null).replace(/</g, '\\u003c')};
  var $=function(s){return document.querySelector(s)};var f=function(c){return 'USD '+(c/100).toLocaleString('en-US',{maximumFractionDigits:2})};
  if(E&&E.opcionales){E.opcionales.forEach(function(o){['a','n','i'].forEach(function(k){var el=document.querySelector('[data-o="'+o.id+'"][data-k="'+k+'"]');if(el&&o[k])el.value=o[k];});});if(E.nota)$('#llx-nota').value=E.nota;}
  function leer(){var h=document.querySelector('[name=llx-hotel]:checked');var el={hotel:h?h.value:null,opcionales:[],nota:$('#llx-nota').value};var m={};
    document.querySelectorAll('[data-o]').forEach(function(x){var id=x.dataset.o;m[id]=m[id]||{id:id};m[id][x.dataset.k]=Math.max(0,parseInt(x.value||'0',10)||0);});
    for(var k in m)el.opcionales.push(m[k]);return el;}
  function calc(){var el=leer();var t=D.base*D.pax;var h=D.hoteles.filter(function(x){return x.id===el.hotel})[0];if(h)t+=h.extra_pp*D.pax;
    el.opcionales.forEach(function(o){var d=D.opcionales.filter(function(x){return x.id===o.id})[0];if(d)t+=(o.a||0)*d.adulto+(o.n||0)*d.nino+(o.i||0)*d.infante;});$('#llx-total').textContent=f(t);}
  document.querySelectorAll('#personaliza input').forEach(function(x){x.addEventListener('input',calc);x.addEventListener('change',calc);});calc();
  var b=$('#llx-ok');if(b)b.onclick=function(){b.disabled=true;var el=leer();el.accion='aceptar';el.slug=D.slug;
    fetch(D.api,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(el)}).then(function(r){return r.json()}).then(function(r){b.disabled=false;
      $('#llx-msg').innerHTML=r.ok?'<div class="llx-ok">¡Listo! Recibimos tu elección por '+f(r.total_cent)+'. Te escribimos por WhatsApp para reservar.</div>':'<div class="llx-ok" style="background:#FDECEA;border-color:#C0392B">'+(r.error||'No se pudo enviar')+'</div>';
      if(r.ok)b.textContent='Actualizar mi elección';}).catch(function(){b.disabled=false;alert('No se pudo enviar: revisa tu conexión');});};
  })();</script></div></section>`;
}

// El cliente acepta (o actualiza) desde el link. Sin login: lo valida el slug publicado.
export async function aceptarPropuesta(env, b) {
  const slug = String(b.slug || '');
  if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(slug)) return { error: 'Propuesta inválida', status: 400 };
  const p = await env.DB.prepare('SELECT * FROM ct_propuestas WHERE slug = ?').bind(slug).first();
  if (!p || p.estado !== 'publicada') return { error: 'Esta propuesta no está disponible', status: 404 };
  const d = parse(p.datos_json, {});
  if (d.validUntil && hoyLima() > d.validUntil) return { error: 'Esta propuesta venció. Escríbenos y la actualizamos.', status: 409 };
  const venta = await env.DB.prepare(`SELECT id FROM ventas WHERE propuesta_slug = ? AND estado <> 'cancelada'`).bind(slug).first();
  if (venta) return { error: 'Tu viaje ya está reservado. Si quieres cambiar algo, escríbenos por WhatsApp.', status: 409 };
  const extras = parse(p.extras_json, { opcionales: [], hoteles: [] });
  const pax = Number(d.pasajeros) || 1;
  const el = { hotel: (extras.hoteles || []).some((h) => h.id === b.hotel) ? b.hotel : null, opcionales: [], nota: txt(b.nota, 600), en: new Date().toISOString() };
  for (const o of Array.isArray(b.opcionales) ? b.opcionales.slice(0, 20) : []) {
    const a = Math.min(pax, Math.max(0, entero(o.a) || 0)), n = Math.min(pax, Math.max(0, entero(o.n) || 0)), i = Math.min(pax, Math.max(0, entero(o.i) || 0));
    if ((a || n || i) && (extras.opcionales || []).some((x) => x.id === o.id)) el.opcionales.push({ id: o.id, a, n, i });
  }
  const t = totalEleccion(extras, el, pax);
  const base = Math.round((Number(d.precio && d.precio.totalPP) || 0) * 100) * pax;
  el.extra_cent = t.total; el.total_cent = base + t.total;
  const texto = `${d.cliente || slug} aceptó la propuesta${t.hotel ? ` con ${t.hotel}` : ''}${t.detalle.filter((x) => x.tipo !== 'hotel').length ? ` + ${t.detalle.filter((x) => x.tipo !== 'hotel').map((x) => x.titulo).join(', ')}` : ''}: ${formatoMonto(el.total_cent)}`;
  await env.DB.batch([
    env.DB.prepare('UPDATE ct_propuestas SET eleccion_json = ?, aceptada_en = COALESCE(aceptada_en, ?) WHERE id = ?').bind(JSON.stringify(el), el.en, p.id),
    env.DB.prepare(`INSERT INTO propuesta_eventos (slug, evento, detalle, dispositivo) VALUES (?, 'cta', 'aceptar', NULL)`).bind(slug),
    env.DB.prepare(`INSERT INTO propuesta_alertas (slug, tipo, texto) VALUES (?, 'aceptada', ?)`).bind(slug, texto),
  ]);
  return { ok: true, total_cent: el.total_cent };
}

// Servicios y monto extra que suma la elección al crear la venta (lo usa ventaDesdeCotizacion).
export function serviciosDeEleccion(extras, el, pax, fechaInicio) {
  if (!extras || !el) return { extra: 0, servicios: [] };
  const t = totalEleccion(extras, el, pax);
  return {
    extra: t.total,
    servicios: t.detalle.map((x) => ({
      tipo: x.tipo === 'hotel' ? 'otro' : x.tipo, descripcion: x.titulo,
      detalle: x.tipo === 'hotel' ? 'Elegido por el cliente en la propuesta' : [x.a && `${x.a} adulto${x.a === 1 ? '' : 's'}`, x.n && `${x.n} niño${x.n === 1 ? '' : 's'}`, x.i && `${x.i} infante${x.i === 1 ? '' : 's'}`].filter(Boolean).join(' · ') + ' · opcional elegido',
      pasajeros: x.tipo === 'hotel' ? pax : (x.a || 0) + (x.n || 0) + (x.i || 0), venta_cent: x.monto, dia: x.dia || null,
      fecha: x.dia && fechaInicio ? sumarDias(fechaInicio, x.dia - 1) : null,
    })),
  };
}

// ======================================================================
// NUMERACIÓN
// ======================================================================
export async function siguienteNumero(env, fecha = hoyLima()) {
  const anio = fecha.slice(0, 4);
  const r = await env.DB.prepare(`SELECT MAX(CAST(substr(numero, 9) AS INTEGER)) AS n FROM ventas WHERE numero LIKE ?`).bind(`LL-${anio}-%`).first();
  return `LL-${anio}-${String(((r && r.n) || 0) + 1).padStart(4, '0')}`;
}
export async function asegurarNumero(env, v) {
  if (!v || v.numero) return v && v.numero;
  const n = await siguienteNumero(env, String(v.creado_en || hoyLima()).slice(0, 10));
  await env.DB.prepare('UPDATE ventas SET numero = ? WHERE id = ? AND numero IS NULL').bind(n, v.id).run();
  return n;
}

// ======================================================================
// IR AL CHAT
// ======================================================================
// A dónde lleva "Ir al chat" de una venta: el chat del WhatsApp del QR de su lead; si no hay, el número; y el Inbox de respaldo.
export async function chatDeVenta(env, id) {
  const v = await env.DB.prepare(`SELECT v.whatsapp, COALESCE(v.lead_id, p.lead_id) AS lead_id, p.conversacion_id, l.whatsapp AS lead_whatsapp
    FROM ventas v LEFT JOIN ct_pedidos p ON p.id = v.ct_pedido_id LEFT JOIN leads l ON l.id = COALESCE(v.lead_id, p.lead_id) WHERE v.id = ?`).bind(id).first();
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  const numeroDe = (t) => { const d = String(t || '').replace(/[\s()+.-]/g, ''); return /^\d{8,15}$/.test(d) ? d : null; };
  const una = (sql) => (v.lead_id ? env.DB.prepare(sql).bind(v.lead_id).first().catch(() => null) : null);
  const qr = await una('SELECT jid FROM waweb_chats WHERE lead_id = ? AND es_grupo = 0 ORDER BY ultimo_ts DESC LIMIT 1');
  const conv = v.conversacion_id ? { id: v.conversacion_id } : await una('SELECT id FROM wa_conversaciones WHERE lead_id = ? ORDER BY actualizado_en DESC LIMIT 1');
  return json({ jid: qr ? qr.jid : null, numero: numeroDe(v.whatsapp) || numeroDe(v.lead_whatsapp), conversacion_id: conv ? conv.id : null });
}

// ======================================================================
// SALDO A FAVOR
// ======================================================================
export async function saldoDe(env, leadId) {
  if (!leadId) return { saldo: 0, movimientos: [] };
  const { results } = await env.DB.prepare('SELECT * FROM op_saldos WHERE lead_id = ? ORDER BY id DESC').bind(leadId).all();
  return { saldo: results.reduce((a, m) => a + m.monto_cent, 0), movimientos: results };
}
export async function moverSaldo(env, { lead_id, nombre, venta_origen_id = null, venta_uso_id = null, monto_cent, motivo, por }) {
  return env.DB.prepare('INSERT INTO op_saldos (lead_id, nombre, venta_origen_id, venta_uso_id, monto_cent, motivo, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(lead_id || null, nombre || null, venta_origen_id, venta_uso_id, monto_cent, txt(motivo, 300), por || null);
}
// Dejar a favor del cliente lo que se le debía devolver (o un pago de más).
export async function saldoAFavor(env, ventaId, b, por) {
  const v = await env.DB.prepare('SELECT id, lead_id, nombre FROM ventas WHERE id = ?').bind(ventaId).first();
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  if (!v.lead_id) return json({ error: 'La venta no está unida a un cliente: únela desde "Editar datos" para guardarle saldo' }, 409);
  const m = entero(b.monto_centavos);
  if (!(m > 0)) return json({ error: 'Monto inválido' }, 400);
  await env.DB.batch([
    await moverSaldo(env, { lead_id: v.lead_id, nombre: v.nombre, venta_origen_id: ventaId, monto_cent: m, motivo: b.motivo || 'Saldo a favor', por }),
    env.DB.prepare(`INSERT INTO venta_eventos (venta_id, tipo, detalle, autor, creado_en) VALUES (?, 'nota', ?, ?, ?)`).bind(ventaId, `Quedan ${formatoMonto(m)} a favor del cliente${b.motivo ? ': ' + txt(b.motivo, 200) : ''}`, `panel:${por}`, new Date().toISOString()),
  ]);
  return json(await ficha(env, ventaId));
}

// ======================================================================
// CLIENTES: ficha e importación
// ======================================================================
export async function fichaCliente(env, id) {
  const l = await env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(id).first();
  if (!l) return json({ error: 'No existe' }, 404);
  const [vs, ps, pe] = await env.DB.batch([
    env.DB.prepare(`SELECT id, numero, producto_nombre, fecha_inicio, fecha_fin, estado, total_centavos, (SELECT COALESCE(SUM(CASE WHEN p.tipo = 'reembolso' THEN -p.monto_centavos ELSE p.monto_centavos END), 0) FROM venta_pagos p WHERE p.venta_id = ventas.id AND p.estado = 'aprobado') AS pagado_centavos, adultos, menores, resena_estrellas FROM ventas WHERE lead_id = ? ORDER BY fecha_inicio DESC`).bind(id),
    env.DB.prepare(`SELECT p.slug, p.estado, p.publicada_en, p.aceptada_en, d.nombre FROM ct_propuestas p JOIN ct_pedidos d ON d.id = p.pedido_id WHERE p.lead_id = ? OR d.lead_id = ? ORDER BY p.id DESC LIMIT 20`).bind(id, id),
    env.DB.prepare(`SELECT id, nombre, contacto_relacion FROM leads WHERE contacto_de = ?`).bind(id),
  ]);
  const s = await saldoDe(env, id);
  return json({ lead: l, ventas: vs.results, propuestas: ps.results, viajan_por_el: pe.results, ...s });
}

const digitos = (t) => String(t || '').replace(/\D/g, '');
export async function importarClientes(env, b, por) {
  const filas = Array.isArray(b.filas) ? b.filas.slice(0, 2000) : [];
  if (!filas.length) return json({ error: 'No hay filas' }, 400);
  const { results: ex } = await env.DB.prepare('SELECT id, whatsapp, email FROM leads').all();
  const porTel = new Map(); const porMail = new Map();
  ex.forEach((l) => { const d = digitos(l.whatsapp); if (d.length >= 7) porTel.set(d.slice(-9), l.id); if (l.email) porMail.set(String(l.email).toLowerCase(), l.id); });
  const ahora = new Date().toISOString();
  const st = []; let nuevos = 0, repetidos = 0, malos = 0;
  for (const f of filas) {
    const nombre = txt(f.nombre, 120);
    if (!nombre) { malos++; continue; }
    const tel = txt(f.whatsapp || f.telefono, 40); const mail = (txt(f.email, 160) || '').toLowerCase() || null;
    const d = digitos(tel);
    if ((d.length >= 7 && porTel.has(d.slice(-9))) || (mail && porMail.has(mail))) { repetidos++; continue; }
    const cumple = /^\d{4}-\d{2}-\d{2}$/.test(f.cumple || '') ? f.cumple.slice(5) : /^\d{2}-\d{2}$/.test(f.cumple || '') ? f.cumple : /^(\d{1,2})\/(\d{1,2})/.test(f.cumple || '') ? f.cumple.replace(/^(\d{1,2})\/(\d{1,2}).*/, (m, a, b2) => `${b2.padStart(2, '0')}-${a.padStart(2, '0')}`) : null;
    st.push(env.DB.prepare(`INSERT INTO leads (nombre, whatsapp, email, pais, etapa, fuente, notas, cumple, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(nombre, tel, mail, txt(f.pais, 60), ['lead_nuevo', 'ganado', 'seguimiento'].includes(f.etapa) ? f.etapa : (b.etapa || 'lead_nuevo'), txt(f.fuente, 60) || 'Importado', txt(f.notas, 1000), cumple, ahora, ahora));
    if (d.length >= 7) porTel.set(d.slice(-9), -1); if (mail) porMail.set(mail, -1);
    nuevos++;
  }
  for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
  return json({ ok: true, nuevos, repetidos, sin_nombre: malos, por });
}

// ======================================================================
// WHATSAPP desde Operación: por el número del CRM (Kapso o puente) y si no, wa.me
// ======================================================================
async function convDe(env, v) {
  if (v.lead_id) { const c = await env.DB.prepare('SELECT * FROM wa_conversaciones WHERE lead_id = ? ORDER BY ultimo_en DESC LIMIT 1').bind(v.lead_id).first(); if (c) return c; }
  const d = digitos(v.whatsapp);
  if (d.length >= 7) return env.DB.prepare('SELECT * FROM wa_conversaciones WHERE wa_id LIKE ? ORDER BY ultimo_en DESC LIMIT 1').bind('%' + d.slice(-9)).first();
  return null;
}
export async function mandarWhatsApp(env, ventaId, b, por) {
  const v = await env.DB.prepare('SELECT * FROM ventas WHERE id = ?').bind(ventaId).first();
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  const texto = txt(b.texto, 4000);
  if (!texto) return json({ error: 'Falta el texto' }, 400);
  const marca = { recordatorio: 'recordatorio_en', resena: 'resena_pedida_en', travel: 'travel_enviado_en' }[b.tipo];
  const ahora = new Date().toISOString();
  const marcar = async (modo) => {
    const st = [env.DB.prepare(`INSERT INTO venta_eventos (venta_id, tipo, detalle, autor, creado_en) VALUES (?, 'nota', ?, ?, ?)`).bind(ventaId, `WhatsApp ${b.tipo ? '(' + b.tipo + ') ' : ''}por ${modo}: ${texto.slice(0, 140)}`, `panel:${por}`, ahora)];
    if (marca) st.push(env.DB.prepare(`UPDATE ventas SET ${marca} = ?, actualizado_en = ? WHERE id = ?`).bind(ahora, ahora, ventaId));
    await env.DB.batch(st);
  };
  const waMe = `https://wa.me/${digitos(v.whatsapp)}?text=${encodeURIComponent(texto)}`;
  const conv = setterActivo(env) ? await convDe(env, v) : null;
  if (!conv) { if (b.marcar_igual) await marcar('wa.me'); return json({ ok: false, motivo: 'sin_chat', wa_url: waMe }); }
  const ventana = !!(conv.ventana_hasta && conv.ventana_hasta > ahora);
  try {
    if (ventana) {
      const w = await alWorker(env, 'interno/enviar', { method: 'POST', body: JSON.stringify({ conversacion_id: conv.id, texto, autor: 'asesora_web' }) });
      if (!w.ok) { const d = await w.json().catch(() => ({})); throw new Error(d.error || 'el WhatsApp no respondió'); }
      await marcar('el WhatsApp del CRM');
    } else if (await puenteActivo(env)) {
      await enviarPorPuente(env, conv.wa_id, texto);
      await marcar('WhatsApp Web');
    } else {
      if (b.marcar_igual) await marcar('wa.me');
      return json({ ok: false, motivo: 'fuera_de_ventana', wa_url: waMe, conversacion_id: conv.id });
    }
  } catch (e) { return json({ ok: false, motivo: 'error', error: e.message, wa_url: waMe }); }
  if (conv.ia_activa) await env.DB.prepare(`UPDATE wa_conversaciones SET ia_activa = 0, ia_pausa_motivo = 'asesora_respondio' WHERE id = ?`).bind(conv.id).run();
  return json({ ok: true, modo: ventana ? 'crm' : 'puente', conversacion_id: conv.id });
}

// ======================================================================
// BIBLIOTECA: avisos y exportación del tarifario
// ======================================================================
export async function avisosBiblioteca(env) {
  const hoy = hoyLima(); const en30 = sumarDias(hoy, 30);
  const [s, t, h, ht] = await env.DB.batch([
    env.DB.prepare('SELECT id, nombre, ciudad, tipo FROM ct_servicios WHERE activo = 1'),
    env.DB.prepare('SELECT id, servicio_id, vigente_desde, vigente_hasta, es_ilustrativa, tipo_pax FROM ct_tarifas'),
    env.DB.prepare('SELECT id, nombre, ciudad, categoria FROM ct_hoteles WHERE activo = 1'),
    env.DB.prepare('SELECT id, hotel_id, vigente_desde, vigente_hasta, es_ilustrativa FROM ct_hotel_tarifas'),
  ]);
  const revisar = (items, tarifas, campo, clase) => {
    const out = { sin_tarifa: [], vencidas: [], por_vencer: [], de_prueba: [] };
    for (const it of items) {
      const ts = tarifas.filter((x) => x[campo] === it.id);
      const vig = ts.filter((x) => x.vigente_desde <= hoy && hoy <= x.vigente_hasta);
      const fila = { clase, id: it.id, nombre: it.nombre, ciudad: it.ciudad };
      if (!ts.length) { out.sin_tarifa.push(fila); continue; }
      if (!vig.length) { out.vencidas.push({ ...fila, hasta: ts.map((x) => x.vigente_hasta).sort().pop() }); continue; }
      const maxHasta = vig.map((x) => x.vigente_hasta).sort().pop();
      const futura = ts.some((x) => x.vigente_desde > hoy);
      if (maxHasta <= en30 && !futura) out.por_vencer.push({ ...fila, hasta: maxHasta });
      if (vig.every((x) => x.es_ilustrativa)) out.de_prueba.push(fila);
    }
    return out;
  };
  const a = revisar(s.results, t.results, 'servicio_id', 'servicio');
  const b = revisar(h.results, ht.results, 'hotel_id', 'hotel');
  const r = {}; for (const k of Object.keys(a)) r[k] = a[k].concat(b[k]);
  r.total = r.sin_tarifa.length + r.vencidas.length + r.por_vencer.length;
  return r;
}

const csv = (filas, cols) => '﻿' + [cols.join(';')].concat(filas.map((f) => cols.map((c) => { const v = f[c] ?? ''; const s = String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(';'))).join('\r\n');
export async function exportarTarifario(env) {
  const [t, ht] = await env.DB.batch([
    env.DB.prepare(`SELECT s.tipo, s.nombre, s.ciudad, NULL AS categoria_hotel, NULL AS habitacion, printf('%.2f', t.neto_cent / 100.0) AS precio_neto, t.moneda, t.pax_desde, t.pax_hasta, t.temporada, t.vigente_desde, t.vigente_hasta, s.precio_es_venta, s.duracion, s.incluye, s.no_incluye, s.pax_min, t.es_ilustrativa, CASE WHEN t.ganancia_cent IS NULL THEN NULL ELSE printf('%.2f', t.ganancia_cent / 100.0) END AS ganancia, t.tipo_pax
      FROM ct_tarifas t JOIN ct_servicios s ON s.id = t.servicio_id ORDER BY s.ciudad, s.nombre, t.vigente_desde`),
    env.DB.prepare(`SELECT 'hotel' AS tipo, h.nombre, h.ciudad, h.categoria AS categoria_hotel, t.habitacion, printf('%.2f', t.neto_cent / 100.0) AS precio_neto, t.moneda, NULL AS pax_desde, NULL AS pax_hasta, t.temporada, t.vigente_desde, t.vigente_hasta, h.precio_es_venta, NULL AS duracion, NULL AS incluye, NULL AS no_incluye, NULL AS pax_min, t.es_ilustrativa, NULL AS ganancia, 'general' AS tipo_pax
      FROM ct_hotel_tarifas t JOIN ct_hoteles h ON h.id = t.hotel_id ORDER BY h.ciudad, h.nombre, t.vigente_desde`),
  ]);
  const cols = ['tipo', 'nombre', 'ciudad', 'categoria_hotel', 'habitacion', 'precio_neto', 'moneda', 'pax_desde', 'pax_hasta', 'temporada', 'vigente_desde', 'vigente_hasta', 'precio_es_venta', 'duracion', 'incluye', 'no_incluye', 'pax_min', 'es_ilustrativa', 'ganancia', 'tipo_pax'];
  return new Response(csv(t.results.concat(ht.results), cols), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="tarifario-${hoyLima()}.csv"` } });
}

// ======================================================================
// BANCO DE FOTOS POR DESTINO
// ======================================================================
export async function listarFotos(env) {
  const { results } = await env.DB.prepare('SELECT id, destino, titulo, url, archivo_id, portada, creado_en FROM op_fotos ORDER BY destino, portada DESC, id').all();
  return json(results);
}
export async function guardarFoto(env, b, por) {
  const destino = txt(b.destino, 60);
  if (!destino) return json({ error: 'Escribe el destino' }, 400);
  let url = txt(b.url, 500); let archivoId = null;
  if (url && !/^https:\/\//.test(url)) return json({ error: 'La URL tiene que empezar con https://' }, 400);
  if (!url && b.archivo && b.archivo.b64) {
    try { archivoId = (await guardarArchivo(env, b.archivo, { categoria: 'otros', tipo: 'Foto de destino' }, por)).id; } catch (e) { return json({ error: e.message }, 400); }
  }
  if (!url && !archivoId) return json({ error: 'Sube una foto o pega una URL' }, 400);
  const st = [];
  if (b.portada) st.push(env.DB.prepare('UPDATE op_fotos SET portada = 0 WHERE destino = ?').bind(destino));
  st.push(env.DB.prepare('INSERT INTO op_fotos (destino, titulo, url, archivo_id, portada) VALUES (?, ?, ?, ?, ?)').bind(destino, txt(b.titulo, 120), url, archivoId, b.portada ? 1 : 0));
  await env.DB.batch(st);
  return listarFotos(env);
}
export async function borrarFoto(env, id) {
  const f = await env.DB.prepare('SELECT archivo_id FROM op_fotos WHERE id = ?').bind(id).first();
  if (!f) return json({ error: 'No existe' }, 404);
  const st = [env.DB.prepare('DELETE FROM op_fotos WHERE id = ?').bind(id)];
  if (f.archivo_id) st.push(env.DB.prepare(`DELETE FROM op_archivos WHERE id = ? AND venta_id IS NULL AND tipo = 'Foto de destino'`).bind(f.archivo_id));
  await env.DB.batch(st);
  return listarFotos(env);
}
// Foto pública (Travel Book, propuesta): solo archivos del banco de fotos (sin venta, tipo Foto de destino).
export async function fotoPublica(env, id) {
  const a = await env.DB.prepare(`SELECT a.* FROM op_fotos f JOIN op_archivos a ON a.id = f.archivo_id WHERE f.id = ? AND a.venta_id IS NULL AND a.tipo = 'Foto de destino'`).bind(id).first();
  if (!a) return new Response('No disponible', { status: 404 });
  const r = respuestaArchivo(a);
  const h = new Headers(r.headers); h.set('cache-control', 'public, max-age=86400');
  return new Response(r.body, { headers: h });
}
// La foto de portada para un viaje: el primer destino que tenga foto (portada primero).
export async function fotoDeViaje(env, v, crm) {
  const { results } = await env.DB.prepare('SELECT id, destino, url, archivo_id, portada FROM op_fotos ORDER BY portada DESC, id').all();
  if (!results.length) return null;
  let destinos = [];
  if (v.ct_pedido_id) { const p = await env.DB.prepare('SELECT destinos FROM ct_pedidos WHERE id = ?').bind(v.ct_pedido_id).first(); destinos = parse(p && p.destinos, []).map((d) => d.ciudad); }
  const texto = (destinos.join(' ') + ' ' + (v.producto_nombre || '')).toLowerCase();
  const f = results.find((x) => texto.includes(x.destino.toLowerCase()));
  if (!f) return null;
  return f.url || `${crm || ''}/api/viaje-foto?id=${f.id}`;
}

// ======================================================================
// REPORTES
// ======================================================================
// Ganancia: la escrita en Finanzas › Mis ganancias, solo para el admin. El margen sale de las ventas que ya la tienen.
export async function reportes(env, { desde, hasta, por = 'mes' }, rol) {
  const d = esFecha(desde) ? desde : `${hoyLima().slice(0, 4)}-01-01`;
  const h = esFecha(hasta) ? hasta : hoyLima();
  const clave = {
    mes: "substr(v.creado_en, 1, 7)", salida: "substr(v.fecha_inicio, 1, 7)", producto: 'v.producto_nombre', asesor: "COALESCE(NULLIF(v.asesor, ''), 'sin asesor')",
    canal: "COALESCE(NULLIF(l.fuente, ''), v.origen, 'sin dato')", intermediario: "COALESCE(NULLIF(v.intermediario, ''), 'directo')", pais: "COALESCE(NULLIF(v.pais, ''), 'sin dato')",
  }[por] || "substr(v.creado_en, 1, 7)";
  const { results } = await env.DB.prepare(`SELECT ${clave} AS clave, COUNT(*) AS ventas, SUM(v.adultos + v.menores) AS pax,
      SUM(v.total_centavos + COALESCE((SELECT SUM(monto_centavos) FROM venta_cargos c WHERE c.venta_id = v.id), 0)) AS vendido,
      SUM(COALESCE((SELECT SUM(CASE WHEN p.tipo = 'reembolso' THEN -p.monto_centavos ELSE p.monto_centavos END) FROM venta_pagos p WHERE p.venta_id = v.id AND p.estado = 'aprobado'), 0)) AS cobrado,
      SUM(COALESCE(g.monto_cent, 0)) AS ganancia, COUNT(g.venta_id) AS con_ganancia,
      SUM(CASE WHEN g.venta_id IS NOT NULL THEN v.total_centavos + COALESCE((SELECT SUM(monto_centavos) FROM venta_cargos c WHERE c.venta_id = v.id), 0) ELSE 0 END) AS vendido_con_ganancia,
      SUM(CASE WHEN v.comision_pct > 0 THEN v.total_centavos * v.comision_pct / 100 ELSE 0 END) AS comisiones,
      AVG(v.resena_estrellas) AS estrellas
    FROM ventas v LEFT JOIN leads l ON l.id = v.lead_id LEFT JOIN venta_ganancias g ON g.venta_id = v.id
    WHERE v.estado <> 'cancelada' AND substr(v.creado_en, 1, 10) BETWEEN ? AND ?
    GROUP BY 1 ORDER BY ${por === 'mes' || por === 'salida' ? '1' : 'vendido DESC'}`).bind(d, h).all();
  return json({ desde: d, hasta: h, por, filas: results.map(({ ganancia, con_ganancia, vendido_con_ganancia, ...r }) => ({ ...r, comisiones: Math.round(r.comisiones || 0), ...(rol === 'admin' ? { ganancia, con_ganancia, vendido_con_ganancia } : {}) })) });
}

// ======================================================================
// HOY: lo que agrega esta parte
// ======================================================================
export async function extrasHoy(env) {
  const [ac, av, cm] = await env.DB.batch([
    env.DB.prepare(`SELECT p.id, p.slug, p.pedido_id, p.cotizacion_id, p.aceptada_en, p.eleccion_json, d.nombre FROM ct_propuestas p JOIN ct_pedidos d ON d.id = p.pedido_id
      WHERE p.aceptada_en IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ventas v WHERE (v.propuesta_slug = p.slug OR v.ct_cotizacion_id = p.cotizacion_id) AND v.estado <> 'cancelada') ORDER BY p.aceptada_en DESC LIMIT 20`),
    env.DB.prepare(`SELECT id, nombre, producto_nombre, fecha_inicio FROM ventas WHERE estado <> 'cancelada' AND recordatorio_en IS NULL AND fecha_inicio BETWEEN ? AND ? ORDER BY fecha_inicio`).bind(hoyLima(), sumarDias(hoyLima(), 3)),
    env.DB.prepare(`SELECT id, nombre, intermediario, comision_pct, total_centavos FROM ventas WHERE estado <> 'cancelada' AND comision_pct > 0 AND comision_pagada_en IS NULL AND COALESCE(fecha_fin, fecha_inicio) < ? ORDER BY fecha_inicio LIMIT 20`).bind(hoyLima()),
  ]);
  let biblioteca = null; try { biblioteca = await avisosBiblioteca(env); } catch {}
  return {
    aceptadas: ac.results.map((r) => ({ ...r, eleccion: parse(r.eleccion_json, null), eleccion_json: undefined })),
    recordatorios: av.results, comisiones: cm.results,
    biblioteca: biblioteca ? { total: biblioteca.total, sin_tarifa: biblioteca.sin_tarifa.length, vencidas: biblioteca.vencidas.length, por_vencer: biblioteca.por_vencer.length } : null,
  };
}

// ======================================================================
// FACTURA ELECTRÓNICA (Nubefact). Sin NUBEFACT_URL + NUBEFACT_TOKEN responde "no configurado".
// ======================================================================
export async function emitirComprobante(env, ventaId, b, por) {
  if (!env.NUBEFACT_URL || !env.NUBEFACT_TOKEN) return json({ error: 'La facturación electrónica no está conectada: falta cargar la ruta y el token de Nubefact en el CRM. Mientras tanto usa "Anotar factura emitida".', sin_config: true }, 409);
  const v = await env.DB.prepare('SELECT * FROM ventas WHERE id = ?').bind(ventaId).first();
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  if (v.comprobante_json && !b.forzar) return json({ error: 'Esta venta ya tiene un comprobante emitido' }, 409);
  const cfg = await config(env);
  const fc = cfg.factura || {};
  const tipo = b.tipo === 'boleta' ? 'boleta' : 'factura';
  const docTipo = { ruc: 6, dni: 1, ce: 4, pasaporte: 7, otro: 0 }[b.cliente_doc_tipo] ?? (tipo === 'factura' ? 6 : 1);
  if (tipo === 'factura' && !/^\d{11}$/.test(String(b.cliente_doc || ''))) return json({ error: 'La factura necesita un RUC de 11 dígitos' }, 400);
  const total = entero(b.monto_centavos) || v.total_centavos;
  const igvPct = Number(cfg.igv_pct) || 18;
  const modo = b.tipo_igv || fc.tipo_igv || 'exportacion';   // gravado | exonerado | exportacion
  const gravado = modo === 'gravado';
  const base = gravado ? Math.round(total / (1 + igvPct / 100)) : total;
  const igv = gravado ? total - base : 0;
  const serie = txt(b.serie, 4) || (tipo === 'factura' ? fc.serie_factura || 'F001' : fc.serie_boleta || 'B001');
  const clave = tipo === 'factura' ? 'ultimo_factura' : 'ultimo_boleta';
  const numero = entero(b.numero) || (Number(fc[clave]) || 0) + 1;
  const hoy = hoyLima(); const dmy = `${hoy.slice(8, 10)}-${hoy.slice(5, 7)}-${hoy.slice(0, 4)}`;
  const n2 = (c) => Number((c / 100).toFixed(2));
  const tipoIgv = { gravado: 1, exonerado: 8, exportacion: 16 }[modo] || 16;
  const pedido = {
    operacion: 'generar_comprobante', tipo_de_comprobante: tipo === 'factura' ? 1 : 2, serie, numero,
    sunat_transaction: modo === 'exportacion' ? 2 : 1,
    cliente_tipo_de_documento: docTipo, cliente_numero_de_documento: txt(b.cliente_doc, 15) || '-', cliente_denominacion: txt(b.cliente_nombre, 200) || v.nombre,
    cliente_direccion: txt(b.cliente_direccion, 200) || '-', cliente_email: txt(b.email, 160) || v.email || '',
    fecha_de_emision: dmy, moneda: v.moneda === 'PEN' ? 1 : 2, tipo_de_cambio: v.moneda === 'PEN' ? '' : Number(cfg.tc) || '',
    porcentaje_de_igv: igvPct,
    total_gravada: gravado ? n2(base) : '', total_exonerada: modo === 'exonerado' ? n2(base) : '', total_exportacion: modo === 'exportacion' ? n2(base) : '',
    total_igv: n2(igv), total: n2(total), enviar_automaticamente_a_la_sunat: true, enviar_automaticamente_al_cliente: !!(b.email || v.email),
    observaciones: `Reserva ${v.numero || v.id.slice(0, 8)}`,
    items: [{ unidad_de_medida: 'ZZ', codigo: v.numero || '', descripcion: txt(b.descripcion, 250) || `Servicios turísticos: ${v.producto_nombre}`, cantidad: 1,
      valor_unitario: n2(base), precio_unitario: n2(total), subtotal: n2(base), tipo_de_igv: tipoIgv, igv: n2(igv), total: n2(total), anticipo_regularizacion: false }],
  };
  let r, d;
  try {
    r = await fetch(env.NUBEFACT_URL, { method: 'POST', headers: { Authorization: `Token token="${env.NUBEFACT_TOKEN}"`, 'content-type': 'application/json' }, body: JSON.stringify(pedido) });
    d = await r.json().catch(() => ({}));
  } catch (e) { return json({ error: 'No se pudo hablar con Nubefact: ' + e.message }, 502); }
  if (!r.ok || d.errors) return json({ error: 'Nubefact: ' + (d.errors || r.status) }, 502);
  const comp = { tipo, serie, numero, fecha: hoy, total, enlace: d.enlace || null, pdf: d.enlace_del_pdf || null, sunat: d.aceptada_por_sunat ?? null, descripcion_sunat: d.sunat_description || null, por };
  const ahora = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('UPDATE ventas SET comprobante_json = ?, factura_json = ?, actualizado_en = ? WHERE id = ?').bind(JSON.stringify(comp), JSON.stringify({ tipo, serie, numero: String(numero), fecha: hoy, ruc: txt(b.cliente_doc, 15), razon_social: txt(b.cliente_nombre, 160), por }), ahora, ventaId),
    env.DB.prepare(`INSERT INTO op_config (clave, valor, actualizado_en) VALUES ('factura', ?, datetime('now')) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`).bind(JSON.stringify({ ...fc, [clave]: numero })),
    env.DB.prepare(`INSERT INTO venta_eventos (venta_id, tipo, detalle, autor, creado_en) VALUES (?, 'nota', ?, ?, ?)`).bind(ventaId, `${tipo === 'factura' ? 'Factura' : 'Boleta'} electrónica ${serie}-${numero} emitida por ${formatoMonto(total, v.moneda)}`, `panel:${por}`, ahora),
  ]);
  return json(await ficha(env, ventaId));
}
