// Link único del cliente, etapas después de la propuesta: Confirmación (el cliente revisa y
// confirma sus datos) y Viaje (Travel Book: itinerario con el estado de cada reserva, documentos,
// avance de pago, asistencia y reseña al volver). Lo sirve /viaje/<token> y también la URL de la
// propuesta cuando la venta ya pasó de etapa: el cliente nunca recibe un segundo link.
import { formatoMonto } from './ventas.js';
import { config, plata, hoyLima, sumarDias, txt } from './op.js';
import { aceptarPropuesta, fotoDeViaje } from './op-mas.js';

const CAB = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const fCorta = (f) => { if (!f) return ''; const [y, m, d] = f.split('-').map(Number); return `${d} ${MESES[m - 1]} ${y}`; };
const fDia = (f) => { const d = new Date(f + 'T12:00:00Z'); const t = `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; return t[0].toUpperCase() + t.slice(1); };
const ICONO = { tour: '🥾', hotel: '🏨', tren: '🚆', entrada: '🎟️', traslado: '🚐', vuelo: '✈️', paquete: '🧭', otro: '•' };
const ESTADO_TXT = { confirmado: ['Reserva confirmada', 'ok'], reservado: ['Reserva en proceso', 'proc'], pendiente: ['Por confirmar', 'pend'] };

export async function ventaPorToken(env, token) {
  if (!token || !/^[A-Za-z0-9_-]{16,40}$/.test(token)) return null;
  return env.DB.prepare('SELECT * FROM ventas WHERE link_token = ?').bind(token).first();
}

async function datos(env, v) {
  const ids = [v.id, ...(await env.DB.prepare('SELECT id FROM ventas WHERE venta_padre_id = ? AND estado <> \'cancelada\'').bind(v.id).all()).results.map((r) => r.id)];
  const ph = ids.map(() => '?').join(',');
  const [s, p, c, g, a, w] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM venta_servicios WHERE venta_id IN (${ph}) AND estado <> 'cancelado' ORDER BY COALESCE(fecha,'9999'), COALESCE(hora,'99'), orden, id`).bind(...ids),
    env.DB.prepare(`SELECT * FROM venta_pagos WHERE venta_id = ? AND estado = 'aprobado' ORDER BY COALESCE(fecha_pago, creado_en)`).bind(v.id),
    env.DB.prepare('SELECT * FROM venta_cuotas WHERE venta_id = ? ORDER BY n').bind(v.id),
    env.DB.prepare('SELECT * FROM venta_cargos WHERE venta_id = ?').bind(v.id),
    env.DB.prepare(`SELECT id, venta_id, viajero_orden, tipo, nombre, mime FROM op_archivos WHERE venta_id IN (${ph}) AND categoria = 'viaje' ORDER BY id`).bind(...ids),
    env.DB.prepare('SELECT orden, nombre_completo, nacionalidad, doc_tipo, doc_numero FROM venta_viajeros WHERE venta_id = ? ORDER BY orden').bind(v.id),
  ]);
  const servicios = s.results.map((x) => ({ ...x, agregado: x.venta_id !== v.id }));
  return { servicios, pagos: p.results, cuotas: c.results, cargos: g.results, archivos: a.results, viajeros: w.results, cfg: await config(env) };
}

const CSS = `
:root{--o:#FF7A00;--o2:#C85F00;--t:#161616;--m:#6b6258;--c:#FBF7F1;--l:#EADFD2;--ok:#1E7B4F;--proc:#B26B00;--pend:#8A8178}
*{box-sizing:border-box}body{margin:0;background:var(--c);color:var(--t);font:16px/1.55 Inter,system-ui,sans-serif}
.w{max-width:760px;margin:0 auto;padding:0 18px}
.hero{background:var(--t);color:#fff;padding:44px 0 34px}.hero .k{color:var(--o);font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:12px}
h1{font:700 clamp(30px,7vw,46px)/1.05 Fraunces,Georgia,serif;margin:8px 0 10px}h2{font:700 24px/1.2 Fraunces,Georgia,serif;margin:0 0 14px}
.meta{display:flex;flex-wrap:wrap;gap:8px 18px;color:#e9e2d9;font-size:14px}.meta b{color:#fff}
section{padding:28px 0;border-bottom:1px solid var(--l)}
.card{background:#fff;border:1px solid var(--l);border-radius:14px;padding:16px 18px;margin:10px 0}
.dia{margin:18px 0 6px;font-weight:700}.dia small{color:var(--m);font-weight:500}
.serv{display:grid;grid-template-columns:54px 1fr;gap:4px 12px;padding:10px 0;border-top:1px dashed var(--l)}.serv:first-of-type{border-top:0}
.hora{font-weight:700;color:var(--o2);font-variant-numeric:tabular-nums}.desc b{display:block}.desc span{color:var(--m);font-size:14px}
.chip{display:inline-block;font-size:12px;font-weight:700;border-radius:4px;padding:2px 8px;margin-top:4px}.chip.ok{background:#E3F3EA;color:var(--ok)}.chip.proc{background:#FFF0DA;color:var(--proc)}.chip.pend{background:#F1EDE8;color:var(--pend)}.chip.ag{background:#FFE7D1;color:var(--o2)}
table{width:100%;border-collapse:collapse;font-size:15px}td{padding:7px 0;border-bottom:1px solid var(--l)}td:last-child{text-align:right;font-variant-numeric:tabular-nums}
.saldo{background:var(--t);color:#fff;border-radius:12px;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;margin-top:12px}.saldo b{font-size:22px}
.bar{height:8px;background:var(--l);border-radius:8px;overflow:hidden;margin:10px 0}.bar i{display:block;height:100%;background:var(--o)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 22px;border-radius:10px;border:2px solid var(--t);background:var(--t);color:#fff;font:700 16px Inter,sans-serif;text-decoration:none;cursor:pointer}
.btn.o{background:var(--o);border-color:var(--o)}.btn.g{background:transparent;color:var(--t)}
.btn.late{box-shadow:0 0 0 0 rgba(255,122,0,.6);animation:late 1.8s infinite}@keyframes late{70%{box-shadow:0 0 0 14px rgba(255,122,0,0)}100%{box-shadow:0 0 0 0 rgba(255,122,0,0)}}
.acc{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}
.aviso{background:#FFF0DA;border-left:4px solid var(--o);padding:12px 14px;border-radius:6px;margin:12px 0}
.okbox{background:#E3F3EA;border-left:4px solid var(--ok);padding:12px 14px;border-radius:6px;margin:12px 0}
textarea{width:100%;min-height:90px;border:1px solid var(--l);border-radius:10px;padding:10px;font:inherit}
.doc{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--l)}.doc a{color:var(--o2);font-weight:700}
.stars button{font-size:30px;background:none;border:0;cursor:pointer;color:#d8cfc4;padding:0 2px}.stars button.on{color:var(--o)}
footer{padding:30px 0 60px;color:var(--m);font-size:13px}
.vacio{color:var(--m)}
@media print{.acc,.stars,form,.noprint{display:none!important}.hero{background:#fff;color:#000}.meta{color:#000}}`;

function bloqueServicio(s) {
  const [et, cls] = ESTADO_TXT[s.estado] || ESTADO_TXT.pendiente;
  const extra = [s.detalle, s.punto_recojo && `Recojo: ${s.punto_recojo}`, s.estado === 'confirmado' && s.codigo && `Código: ${s.codigo}`].filter(Boolean).map(esc).join(' · ');
  return `<div class="serv"><div class="hora">${esc(s.hora || '')}</div><div class="desc"><b>${ICONO[s.tipo] || '•'} ${esc(s.descripcion)}</b>${extra ? `<span>${extra}</span><br>` : ''}
    ${s.del_pasajero ? '<span class="chip pend">Lo compraste tú</span>' : `<span class="chip ${cls}">${et}</span>`}${s.agregado ? ' <span class="chip ag">Agregado después</span>' : ''}</div></div>`;
}

export function renderViaje(v, d, { crm, etapa }) {
  const p = plata(v, { pagos: d.pagos, cuotas: d.cuotas, cargos: d.cargos, servicios: d.servicios });
  const hoy = hoyLima();
  const pax = (v.adultos || 0) + (v.menores || 0);
  const nombre = (v.nombre || '').split(/\s+/)[0];
  const tok = esc(v.link_token);
  const api = `${crm || ''}/api/viaje`;
  const wa = (d.cfg.asistencia && d.cfg.asistencia.telefono || '+51 982 360 927').replace(/\D/g, '');
  const termino = (v.fecha_fin || v.fecha_inicio) < hoy;
  const enConfirmacion = etapa === 'confirmacion';

  // ----- itinerario por día -----
  const porDia = {};
  const sinFecha = [];
  d.servicios.forEach((s) => { if (s.fecha) (porDia[s.fecha] = porDia[s.fecha] || []).push(s); else sinFecha.push(s); });
  // Hoteles: check-out el día que corresponde.
  d.servicios.filter((s) => s.tipo === 'hotel' && s.fecha_fin).forEach((h) => { (porDia[h.fecha_fin] = porDia[h.fecha_fin] || []).push({ ...h, _checkout: true }); });
  const fechas = Object.keys(porDia).sort();
  let itinerario = '';
  if (enConfirmacion) {
    // Confirmación: qué compró, agrupado por tipo (los horarios se confirman al comprar).
    const grupos = {};
    d.servicios.forEach((s) => { (grupos[s.tipo] = grupos[s.tipo] || []).push(s); });
    const NOM = { hotel: 'Alojamiento', tour: 'Tours y excursiones', tren: 'Trenes', entrada: 'Entradas', traslado: 'Traslados', vuelo: 'Vuelos', paquete: 'Paquetes', otro: 'Otros servicios' };
    itinerario = Object.keys(grupos).map((t) => `<div class="card"><b>${ICONO[t] || ''} ${NOM[t] || t}</b>${grupos[t].map((s) => `<div class="serv"><div class="hora"></div><div class="desc"><b>${esc(s.descripcion)}</b><span>${esc([s.tipo === 'hotel' ? `Check-in ${fCorta(s.fecha)} · Check-out ${fCorta(s.fecha_fin)}` : fCorta(s.fecha), s.detalle].filter(Boolean).join(' · '))}</span></div></div>`).join('')}</div>`).join('')
      + '<p class="vacio">Los horarios de recojo de cada tour se confirman cuando compramos tus reservas y los vas a ver aquí mismo, en tu Travel Book.</p>';
  } else {
    itinerario = fechas.map((f, i) => {
      const n = v.fecha_inicio ? Math.round((Date.parse(f) - Date.parse(v.fecha_inicio)) / 864e5) + 1 : i + 1;
      const filas = porDia[f].map((s) => (s._checkout ? `<div class="serv"><div class="hora">12:00</div><div class="desc"><b>🧳 Check-out · ${esc(s.descripcion)}</b></div></div>` : bloqueServicio(s))).join('');
      return `<div class="dia">Día ${n} <small>· ${fDia(f)}</small></div><div class="card">${filas}</div>`;
    }).join('') + (sinFecha.length ? `<div class="dia">Sin fecha fija</div><div class="card">${sinFecha.map(bloqueServicio).join('')}</div>` : '');
    if (!d.servicios.length) itinerario = '<p class="vacio">Estamos cargando tu itinerario.</p>';
  }

  // ----- viajeros -----
  const masc = (s) => (s && s.length > 3 ? '•'.repeat(Math.min(6, s.length - 3)) + s.slice(-3) : '');
  const viajeros = Array.from({ length: pax }, (_, i) => d.viajeros.find((w) => w.orden === i + 1) || { orden: i + 1 });
  const tablaViajeros = `<table>${viajeros.map((w) => `<tr><td>${w.orden}. ${esc(w.nombre_completo || 'Falta el nombre')}${w.nacionalidad ? ` · ${esc(w.nacionalidad)}` : ''}</td><td>${w.doc_numero ? `${esc(w.doc_tipo || 'Doc.')} ${masc(String(w.doc_numero).startsWith('enc1:') ? '' : w.doc_numero) || '✓'}` : '<span style="color:#B26B00">falta documento</span>'}</td></tr>`).join('')}</table>`;

  // ----- plata -----
  const pct = p.total ? Math.min(100, Math.round(p.pagado / p.total * 100)) : 0;
  const plataHtml = v.ocultar_montos ? '' : `<section><div class="w"><h2>Avance de pago</h2>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <table><tr><td>Total del viaje${p.cargos ? ' (con cargos adicionales)' : ''}</td><td>${formatoMonto(p.total, v.moneda)}</td></tr>
    ${d.pagos.map((x) => `<tr><td>${x.tipo === 'reembolso' ? 'Reembolso' : 'Pago'} · ${fCorta(x.fecha_pago || x.creado_en.slice(0, 10))} · ${esc(x.proveedor)}</td><td>${x.tipo === 'reembolso' ? '−' : ''}${formatoMonto(x.monto_centavos, v.moneda)}</td></tr>`).join('')}
    ${d.cargos.map((c) => `<tr><td>Cargo: ${esc(c.concepto)}</td><td>${formatoMonto(c.monto_centavos, v.moneda)}</td></tr>`).join('')}</table>
    <div class="saldo"><span>${p.saldo > 0 ? 'Saldo pendiente' : 'Pagado al 100%'}</span><b>${formatoMonto(Math.max(0, p.saldo), v.moneda)}</b></div>
    ${p.saldo > 0 && (v.saldo_limite || p.proxima) ? `<p class="vacio">Fecha límite: ${fCorta((p.proxima && p.proxima.fecha) || v.saldo_limite)}.</p>` : ''}
    ${p.saldo > 0 && (d.cfg.cuentas || []).length ? `<div class="card"><b>Dónde pagar</b>${d.cfg.cuentas.map((c) => `<div class="doc"><span>${esc(c.banco || c.nombre || '')} ${esc(c.moneda || '')}<br><small>${esc(c.numero || '')}${c.cci ? ' · CCI ' + esc(c.cci) : ''}${c.titular ? ' · ' + esc(c.titular) : ''}</small></span></div>`).join('')}</div>` : ''}
  </div></section>`;

  // ----- documentos -----
  const docs = d.archivos.length ? d.archivos.map((a) => `<div class="doc"><span>${esc(a.tipo || 'Documento')}<br><small>${esc(a.nombre)}${a.viajero_orden ? ' · viajero ' + a.viajero_orden : ''}</small></span><a href="${crm || ''}/api/viaje-archivo?t=${tok}&a=${a.id}" target="_blank" rel="noopener">Abrir</a></div>`).join('')
    : '<p class="vacio">Aquí vas a encontrar tus tickets de tren, entradas a Machu Picchu y vouchers apenas los tengamos.</p>';

  // ----- confirmación -----
  const yaConfirmo = v.cliente_confirmo_en && (v.cliente_confirmo_version || 1) === (v.link_version || 1);
  const confirmar = enConfirmacion ? `<section><div class="w"><h2>¿Está todo bien?</h2>
    ${yaConfirmo ? `<div class="okbox">Confirmaste tus datos el ${fCorta(v.cliente_confirmo_en.slice(0, 10))}. ¡Gracias! Ahora compramos tus reservas.</div>`
      : `<p>Revisa los nombres de los viajeros, las fechas y los servicios. Si todo está correcto, confírmalo y empezamos a comprar tus reservas.</p>
    <div class="acc"><button class="btn o late" id="b-ok">Confirmo que todo está correcto</button><button class="btn g" id="b-corr">Hay algo que corregir</button></div>
    <form id="f-corr" hidden><p><textarea id="t-corr" placeholder="Cuéntanos qué hay que corregir"></textarea></p><button class="btn">Enviar</button></form>`}
  </div></section>` : '';

  // ----- reseña -----
  const resena = !enConfirmacion && termino ? `<section id="resena"><div class="w"><h2>¿Cómo te fue?</h2>
    ${v.resena_en ? `<div class="okbox">Gracias por tu reseña ${'★'.repeat(v.resena_estrellas || 0)}</div>` : `<p>Tu opinión nos ayuda muchísimo.</p>
    <div class="stars" id="stars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}" aria-label="${n} estrellas">★</button>`).join('')}</div>
    <form id="f-res"><p><textarea id="t-res" maxlength="1000" placeholder="Cuéntanos tu experiencia (opcional)"></textarea></p><button class="btn o">Enviar reseña</button></form>`}
  </div></section>` : '';

  const asis = d.cfg.asistencia || {};
  const titulo = enConfirmacion ? 'Confirma tu reserva' : `${esc(nombre)}, este es tu viaje`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(v.producto_nombre)} · Luna Llena Travel</title><meta name="robots" content="noindex,nofollow">
<meta property="og:title" content="${esc(v.producto_nombre)} · Luna Llena Travel"><meta property="og:description" content="${enConfirmacion ? 'Confirma los datos de tu reserva' : 'Tu itinerario, reservas y documentos'}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,700&family=Inter:wght@400;500;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>
<header class="hero"${d.foto ? ` style="background:linear-gradient(rgba(22,22,22,.55),rgba(22,22,22,.85)),url('${esc(d.foto)}') center/cover"` : ''}><div class="w"><div class="k">Luna Llena Travel · ${enConfirmacion ? 'Confirmación de reserva' : 'Travel Book'}</div>
<h1>${titulo}</h1><div class="meta"><span><b>${esc(v.producto_nombre)}</b></span><span>${fCorta(v.fecha_inicio)}${v.fecha_fin ? ' – ' + fCorta(v.fecha_fin) : ''}</span><span>${pax} viajero${pax === 1 ? '' : 's'}</span><span>Reserva ${esc(v.numero || v.id.slice(0, 8).toUpperCase())}</span></div>
${!enConfirmacion ? `<div class="acc noprint"><a class="btn o" href="#docs">Documentos de tu viaje</a><a class="btn g" style="color:#fff;border-color:#fff" href="https://wa.me/${wa}" target="_blank" rel="noopener">WhatsApp</a></div>` : ''}
</div></header>
${confirmar}
<section><div class="w"><h2>${enConfirmacion ? 'Lo que reservaste' : 'Tu itinerario'}</h2>${itinerario}</div></section>
<section><div class="w"><h2>Viajeros</h2>${tablaViajeros}${viajeros.some((w) => !w.doc_numero) ? '<p class="vacio">Para comprar el tren y la entrada a Machu Picchu necesitamos el pasaporte de cada viajero. Envíanoslo por WhatsApp.</p>' : ''}</div></section>
${plataHtml}
${!enConfirmacion ? `<section id="docs"><div class="w"><h2>Documentos de tu viaje</h2><div class="card">${docs}</div></div></section>` : ''}
<section><div class="w"><h2>Asistencia</h2><div class="card"><b>${esc(asis.nombre || 'Luna Llena Travel')}</b><p>${esc(asis.texto || 'Escríbenos por WhatsApp ante cualquier imprevisto.')}</p><a class="btn" href="https://wa.me/${wa}" target="_blank" rel="noopener">Escribir por WhatsApp</a></div>
${d.cfg.condiciones ? `<details class="card"><summary><b>Condiciones del servicio</b></summary><p style="white-space:pre-line">${esc(d.cfg.condiciones)}</p></details>` : ''}</div></section>
${resena}
<footer><div class="w">Luna Llena Travel · Cusco, Perú · Link privado: solo tú puedes abrirlo.</div></footer>
<script>
(function(){var API=${JSON.stringify(api)},T=${JSON.stringify(v.link_token)},WA=${JSON.stringify(wa)};
function post(o){return fetch(API,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(Object.assign({t:T},o))}).then(function(r){return r.json()})}
var ok=document.getElementById('b-ok');if(ok)ok.onclick=function(){ok.disabled=true;ok.textContent='Guardando…';post({accion:'confirmar'}).then(function(r){if(r.ok)location.reload();else{ok.disabled=false;ok.textContent='Confirmo que todo está correcto';alert(r.error||'No se pudo guardar')}})};
var bc=document.getElementById('b-corr'),fc=document.getElementById('f-corr');if(bc)bc.onclick=function(){fc.hidden=false;document.getElementById('t-corr').focus()};
if(fc)fc.onsubmit=function(e){e.preventDefault();var t=document.getElementById('t-corr').value.trim();if(!t)return;post({accion:'corregir',texto:t}).then(function(){location.href='https://wa.me/'+WA+'?text='+encodeURIComponent('Hola, revisé mi reserva y hay algo que corregir: '+t)})};
var n=0,st=document.getElementById('stars');if(st)st.querySelectorAll('button').forEach(function(b){b.onclick=function(){n=+b.dataset.n;st.querySelectorAll('button').forEach(function(x){x.classList.toggle('on',+x.dataset.n<=n)})}});
var fr=document.getElementById('f-res');if(fr)fr.onsubmit=function(e){e.preventDefault();if(!n){alert('Elige de 1 a 5 estrellas');return}post({accion:'resena',estrellas:n,texto:document.getElementById('t-res').value}).then(function(r){if(r.ok)location.reload();else alert(r.error||'No se pudo enviar')})};
})();
</script></body></html>`;
}

export async function servirViaje(env, v, { crm } = {}) {
  if (!v || v.estado === 'cancelada') return new Response('<!doctype html><meta charset="utf-8"><title>No disponible</title><p style="font-family:sans-serif;padding:40px">Este link ya no está disponible. Escríbenos por WhatsApp.</p>', { status: 404, headers: CAB });
  // El link vence 30 días después del viaje.
  if ((v.fecha_fin || v.fecha_inicio) < sumarDias(hoyLima(), -30)) return new Response('<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;padding:40px">Este viaje ya terminó. ¡Gracias por viajar con Luna Llena Travel!</p>', { status: 410, headers: CAB });
  const etapa = v.link_etapa === 'viaje' ? 'viaje' : 'confirmacion';
  const d = await datos(env, v);
  d.foto = await fotoDeViaje(env, v, crm).catch(() => null);
  return new Response(renderViaje(v, d, { crm, etapa }), { headers: CAB });
}

// Acciones del cliente desde su link: confirmar, pedir corrección, reseña.
export async function accionCliente(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
  const r = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });
  let b = {}; try { b = await request.json(); } catch {}
  // Aceptar la propuesta (con hotel y opcionales): todavía no hay venta, se valida por el slug publicado.
  if (b.accion === 'aceptar') { const x = await aceptarPropuesta(env, b); return r(x, x.status || 200); }
  const v = await ventaPorToken(env, String(b.t || ''));
  if (!v) return r({ error: 'Link inválido' }, 404);
  const ahora = new Date().toISOString();
  const ev = (det) => env.DB.prepare(`INSERT INTO venta_eventos (venta_id, tipo, detalle, autor, creado_en) VALUES (?, 'nota', ?, 'cliente', ?)`).bind(v.id, det, ahora);
  if (b.accion === 'confirmar') {
    await env.DB.batch([
      env.DB.prepare('UPDATE ventas SET cliente_confirmo_en = ?, cliente_confirmo_version = link_version, cliente_corregir = NULL, actualizado_en = ? WHERE id = ?').bind(ahora, ahora, v.id),
      ev(`El cliente confirmó sus datos desde el link (versión ${v.link_version || 1})`),
    ]);
    return r({ ok: true });
  }
  if (b.accion === 'corregir') {
    const t = txt(b.texto, 1000); if (!t) return r({ error: 'Escribe qué hay que corregir' }, 400);
    await env.DB.batch([env.DB.prepare('UPDATE ventas SET cliente_corregir = ?, actualizado_en = ? WHERE id = ?').bind(t, ahora, v.id), ev(`El cliente pidió corregir: ${t}`)]);
    return r({ ok: true });
  }
  if (b.accion === 'resena') {
    const n = Math.round(Number(b.estrellas));
    if (!(n >= 1 && n <= 5)) return r({ error: 'De 1 a 5 estrellas' }, 400);
    if (v.resena_en) return r({ error: 'Ya dejaste tu reseña. ¡Gracias!' }, 409);
    await env.DB.batch([
      env.DB.prepare('UPDATE ventas SET resena_estrellas = ?, resena_texto = ?, resena_en = ?, actualizado_en = ? WHERE id = ?').bind(n, txt(b.texto, 1000), ahora, ahora, v.id),
      ev(`Reseña del cliente: ${'★'.repeat(n)}${b.texto ? ' · ' + txt(b.texto, 200) : ''}`),
    ]);
    return r({ ok: true });
  }
  return r({ error: 'Acción desconocida' }, 400);
}

export async function archivoCliente(env, token, aid) {
  const v = await ventaPorToken(env, token);
  if (!v) return new Response('No disponible', { status: 404 });
  const a = await env.DB.prepare(`SELECT a.* FROM op_archivos a LEFT JOIN ventas x ON x.id = a.venta_id
    WHERE a.id = ? AND a.categoria = 'viaje' AND (a.venta_id = ? OR x.venta_padre_id = ?)`).bind(aid, v.id, v.id).first();
  if (!a) return new Response('No disponible', { status: 404 });
  const bin = Uint8Array.from(atob(a.datos_b64), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { 'content-type': a.mime, 'content-disposition': `inline; filename="${encodeURIComponent(a.nombre)}"`, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } });
}
