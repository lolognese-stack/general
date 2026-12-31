// Propuestas para el cliente, desde el CRM: generar (con textos de IA), vista previa editable, publicar y servir.
// La cotización manda: sin aprobar, con precios de prueba, con precios web sin confirmar o con ilustraciones se ve la vista
// previa interna con banda roja, pero NO se publica ni se marca enviada.
//   GET  /api/ct/pedidos/:id/propuesta       { propuesta, bloqueos }      POST (generar o regenerar, con IA)
//   GET  /api/ct/propuestas                  lista                       GET /api/ct/propuestas/:id  { propuesta, datos, bloqueos }
//   GET  /api/ct/propuestas/:id/vista        { html, banda, bloqueos }   PUT /api/ct/propuestas/:id  { cambios: [{ruta, valor}] }
//   POST /api/ct/propuestas/:id/publicar     { changelog? }              POST /api/ct/propuestas/:id/retirar
//   GET  /api/propuesta-publica?slug=        (público) la página publicada

import { servirViaje } from './op-viaje.js';
import { renderExtras } from './op-mas.js';
import { json } from './auth.js';
import { vistaCotizacion, cargarCatalogo, cargarWeb, esVigente, cambiarEstado } from './ct-cotizaciones.js';
import { refotografiar } from './ct-fotos.js';
import { armarDatos, conHotelElegidoEnTextos, textosDeDatos, escribirTextos, bloqueosDe, avisosDe, bandaDe, aplicarCambios, slugDe } from './ct-propuesta-datos.js';
import { renderPagina, configEfectivo, hoyLima, SLUG_OK } from './propuesta-pagina.js';
import { PROPUESTAS_URL } from './propuestas.js';
import { resumenPasajeros } from './propuesta-pasajeros.js';
import { setterActivo, alWorker } from './setter.js';
import { puenteActivo } from './puente.js';
import { jidDeNumero, enviarWaweb } from './waweb.js';
import { listarPagos, conPagosDestino } from './pagos-destino.js';
import { cambioDeTexto } from './propuesta-ia.js';
import { rearmarCambios, ponerTextos, hayQueEscribir, huellaDe, mismaPropuesta } from './propuesta-rearmar.js';

const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const ANTES_DE_ENVIADA = ['lead_nuevo', 'curioso', 'contactado', 'propuesta_pendiente'];
// Propuesta armada por la IA sin aprobar (migración 090): la página muestra el aviso y bloquea Reservar.
// cuando: "hoy a las 9" / "el lunes a las 9", según el día en que se le mandó (o se armó).
const iaDeFila = (r) => {
  if (!r || !r.ia_pendiente) return null;
  const t = Date.parse(r.ia_enviada_en || r.ia_armada_en || '') || Date.now();
  const x = new Date(t - 5 * 3600e3);
  return { pendiente: true, cuando: x.getUTCDay() === 0 || (x.getUTCDay() === 6 && x.getUTCHours() >= 21) ? 'el lunes a las 9' : 'a las 9' };
};

export async function configPlantilla(env) {
  const f = await env.DB.prepare(`SELECT valor FROM propuestas_config WHERE clave = 'plantilla'`).first().catch(() => null);
  return configEfectivo(parse(f && f.valor, null));
}

// La cotización de la propuesta: la aprobada más nueva; si no hay, la última que no quedó reemplazada.
export async function cotizacionDe(env, pedidoId) {
  return (await env.DB.prepare(`SELECT * FROM ct_cotizaciones WHERE pedido_id = ? AND estado = 'aprobada' ORDER BY version DESC LIMIT 1`).bind(pedidoId).first())
    || (await env.DB.prepare(`SELECT * FROM ct_cotizaciones WHERE pedido_id = ? AND estado != 'reemplazada' ORDER BY version DESC LIMIT 1`).bind(pedidoId).first());
}

const resumenFila = (r) => ({
  id: r.id, pedido_id: r.pedido_id, cotizacion_id: r.cotizacion_id, slug: r.slug, estado: r.estado, version: r.version, valid_until: r.valid_until,
  textos: r.textos, creada_por: r.creada_por, creada_en: r.creada_en, actualizada_en: r.actualizada_en, publicada_por: r.publicada_por, publicada_en: r.publicada_en,
  ia_pendiente: !!r.ia_pendiente, ia_enviada_en: r.ia_enviada_en || null, aprobada_por: r.aprobada_por || null, aprobada_en: r.aprobada_en || null,
});

// Números de prueba (setter_config.numeros_prueba, separados por coma): un pedido unido a ese chat o lead
// publica y se manda aunque tenga precios de prueba o le falte aprobar. Sirve para probar el circuito entero.
const canonico = (n) => { let d = String(n || '').replace(/\D/g, ''); if (d.startsWith('549')) d = '54' + d.slice(3); if (d.startsWith('521')) d = '52' + d.slice(3); return d; };
export async function esDePrueba(env, pedidoId) {
  const cfg = await env.DB.prepare(`SELECT valor FROM setter_config WHERE clave = 'numeros_prueba'`).first().catch(() => null);
  const lista = String((cfg && cfg.valor) || '').split(',').map(canonico).filter((x) => x.length >= 8);
  if (!lista.length) return false;
  const f = await env.DB.prepare(`SELECT c.wa_id, l.whatsapp FROM ct_pedidos p LEFT JOIN wa_conversaciones c ON c.id = p.conversacion_id
      LEFT JOIN leads l ON l.id = coalesce(p.lead_id, c.lead_id) WHERE p.id = ?`).bind(pedidoId).first().catch(() => null);
  return !!f && [f.wa_id, f.whatsapp].map(canonico).some((x) => x && lista.includes(x));
}

async function bloqueosDeFila(env, r) {
  const vista = await vistaCotizacion(env, r.cotizacion_id);
  if (!vista) return { vista: null, bloqueos: ['La cotización ya no existe'] };
  if (await esDePrueba(env, r.pedido_id)) return { vista, bloqueos: [], avisos: avisosDe(vista), prueba: true };
  const cot = await env.DB.prepare(`SELECT * FROM ct_cotizaciones WHERE id = ?`).bind(r.cotizacion_id).first();
  return { vista, bloqueos: bloqueosDe(vista, { vigente: await esVigente(env, cot) }), avisos: avisosDe(vista) };
}

export async function propuestaDePedido(env, pedidoId) {
  const r = await env.DB.prepare(`SELECT * FROM ct_propuestas WHERE pedido_id = ? ORDER BY id DESC LIMIT 1`).bind(pedidoId).first();
  if (!r) {
    const cot = await cotizacionDe(env, pedidoId);
    const vista = cot ? await vistaCotizacion(env, cot.id) : null;
    return json({ propuesta: null, bloqueos: vista ? bloqueosDe(vista) : ['Todavía no hay cotización'] });
  }
  const { bloqueos, prueba } = await bloqueosDeFila(env, r);
  // Datos de pasajeros (Machu Picchu / tren) que el cliente completó en la propuesta publicada: solo cuántos y cuándo.
  const mp = r.estado === 'publicada' ? ((await resumenPasajeros(env))[r.slug] || null) : null;
  return json({ propuesta: { ...resumenFila(r), link: r.estado === 'publicada' ? `${PROPUESTAS_URL(env)}/${r.slug}/` : null, pasajeros_mp: mp ? { n: mp.pasajeros, cotizados: mp.cotizados, enviado_en: mp.actualizado_en || mp.enviado_en } : null }, bloqueos, prueba: !!prueba });
}

// Arma la propuesta del pedido. Los textos los escribe la IA una sola vez; quedan guardados y se editan en la vista previa.
// Si ya había una, compara con la cotización de ahora y cambia solo lo distinto (propuesta-rearmar.js): la respuesta trae `cambios` y `revisar`.
// desdeCero: la redacta entera de nuevo, como la primera vez (pisa lo editado).
// conservar: rehace la propuesta con los textos que ya tenía (los de la IA y lo editado a mano) en vez de redactarlos de nuevo.
// effort: esfuerzo de Claude para los textos ('low' el equipo; 'medium' la propuesta que arma la IA sola).
// alUsar(usage, modelo): para registrar los tokens (ia-armado.js).
export async function generarPropuesta(env, pedidoId, por, { conIA = true, conservar = false, desdeCero = false, effort = 'low', alUsar = null } = {}) {
  const cot = await cotizacionDe(env, pedidoId);
  if (!cot) return json({ error: 'Este pedido todavía no tiene cotización' }, 409);
  const vista = await vistaCotizacion(env, cot.id);
  const [catalogo, web] = await Promise.all([cargarCatalogo(env), cargarWeb(env)]);
  const hoy = hoyLima();
  const previa = await env.DB.prepare(`SELECT * FROM ct_propuestas WHERE pedido_id = ? ORDER BY id DESC LIMIT 1`).bind(pedidoId).first();
  const ant = previa ? parse(previa.borrador_json, null) : null;
  const previo = ant ? { validUntil: ant.validUntil, version: ant.version, updatedAt: ant.updatedAt, changelog: ant.changelog, videoUrl: ant.videoUrl, pago: ant.pago, plantillaVieja: !!previa.publicada_en && !(ant.plantilla >= 2) } : null;
  const numero = ant ? `CT-${pedidoId}-v${vista.cotizacion.version}` : undefined;

  let datos = armarDatos({ vista, catalogo, web, hoy, numero, previo });
  const armado = huellaDe(datos);
  let textos = 'base', modelo = null, aviso = null, resumen = {};
  if (ant && Array.isArray(ant.flujo) && !conservar && !desdeCero) {
    const conHotel = (d) => conHotelElegidoEnTextos(d, { vista, catalogo });
    const r = rearmarCambios(ant, datos, { sinRedactar: conIA && previa.textos === 'base', deOpus: !!previa.datos_ia_json, ajustar: conHotel });
    datos = r.datos; resumen = { cambios: r.cambios, revisar: r.revisar };
    textos = previa.textos || 'base'; modelo = previa.modelo || null;
    if (hayQueEscribir(r.escribir)) {
      const e = conIA ? await escribirTextos(env, datos, { effort, escribir: r.escribir }) : { textos: null };
      if (alUsar && e.usage) await alUsar(e.usage, e.modelo);
      if (e.textos) { datos = conHotel(ponerTextos(datos, e.textos, r.escribir)); textos = 'ia'; modelo = modelo || e.modelo; if (previa.textos === 'base') resumen.cambios.push('Se redactó lo que había quedado con el texto de la ficha'); }
      else {
        textos = 'base';
        if (conIA) aviso = `No se pudo redactar con IA lo que faltaba (${e.error}). Esas partes quedaron con el texto de la ficha de la web; el resto sigue igual. Se editan en la vista previa, o vuelve a armar para reintentar.`;
      }
    }
  } else if (conservar && ant) {
    datos = armarDatos({ vista, catalogo, web, hoy, numero, previo, textos: textosDeDatos(ant) });
    textos = previa.textos || 'base'; modelo = previa.modelo || null;
  } else if (conIA) {
    const r = await escribirTextos(env, datos, { effort });
    if (alUsar && r.usage) await alUsar(r.usage, r.modelo);
    if (r.textos) {
      datos = armarDatos({ vista, catalogo, web, hoy, numero, previo, textos: r.textos });
      textos = 'ia'; modelo = r.modelo;
    } else aviso = `No se pudieron redactar los textos con IA (${r.error}). Quedaron los de la ficha de la web: se editan en la vista previa.`;
  }
  // Lo que se paga en destino (tasas de ingreso): en cada día y en el bloque final (ct_pagos_destino).
  datos = { ...conPagosDestino(datos, await listarPagos(env)), armado };
  const ahora = new Date().toISOString();
  if (previa) {
    await env.DB.prepare(`UPDATE ct_propuestas SET cotizacion_id = ?, borrador_json = ?, textos = ?, modelo = ?, valid_until = ?, actualizada_en = ? WHERE id = ?`)
      .bind(cot.id, JSON.stringify(datos), textos, modelo, datos.validUntil, ahora, previa.id).run();
    return json({ ok: true, id: previa.id, slug: previa.slug, textos, aviso, ...resumen });
  }
  const slug = slugDe(vista.pedido.nombre);
  const r = await env.DB.prepare(`INSERT INTO ct_propuestas (pedido_id, cotizacion_id, lead_id, slug, estado, version, borrador_json, valid_until, changelog, textos, modelo, creada_por, creada_en, actualizada_en)
    VALUES (?, ?, ?, ?, 'borrador', 1, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(pedidoId, cot.id, vista.pedido.lead_id ?? null, slug, JSON.stringify({ ...datos, slug }), datos.validUntil, JSON.stringify(datos.changelog), textos, modelo, por, ahora, ahora).run();
  return json({ ok: true, id: r.meta.last_row_id, slug, textos, aviso });
}

// Le pone a la propuesta las fotos del banco (una por lugar, sin repetir) sin tocar su texto, sus pasos ni su precio. Parte de lo
// que el cliente ve (la publicada) y lo deja como borrador: se mira en la vista previa y se publica con su aviso de cambios.
export async function refotografiarPropuesta(env, id) {
  const r = await env.DB.prepare(`SELECT * FROM ct_propuestas WHERE id = ?`).bind(id).first();
  if (!r) return json({ error: 'No existe' }, 404);
  const base = parse(r.estado === 'publicada' && r.datos_json ? r.datos_json : r.borrador_json, null);
  if (!base || !Array.isArray(base.flujo)) return json({ error: 'La propuesta no tiene datos' }, 409);
  const datos = refotografiar(base);
  await env.DB.prepare(`UPDATE ct_propuestas SET borrador_json = ?, actualizada_en = ? WHERE id = ?`).bind(JSON.stringify(datos), new Date().toISOString(), id).run();
  return json({ ok: true, id: r.id, slug: r.slug });
}

export async function verPropuesta(env, id) {
  const r = await env.DB.prepare(`SELECT * FROM ct_propuestas WHERE id = ?`).bind(id).first();
  if (!r) return json({ error: 'No existe' }, 404);
  const { bloqueos } = await bloqueosDeFila(env, r);
  return json({ propuesta: { ...resumenFila(r), link: r.estado === 'publicada' ? `${PROPUESTAS_URL(env)}/${r.slug}/` : null }, datos: parse(r.borrador_json, {}), bloqueos, hay_cambios_sin_publicar: r.estado === 'publicada' && r.borrador_json !== r.datos_json && !mismaPropuesta(parse(r.borrador_json, {}), parse(r.datos_json, {})) });
}

export async function listarPropuestas(env) {
  const r = await env.DB.prepare(`SELECT pr.*, p.nombre, p.pasajeros FROM ct_propuestas pr JOIN ct_pedidos p ON p.id = pr.pedido_id ORDER BY pr.id DESC LIMIT 200`).all();
  return json({ propuestas: r.results.map((x) => ({ ...resumenFila(x), nombre: x.nombre, pasajeros: x.pasajeros })) });
}

// Vista previa interna (con login). Muestra el borrador; con bloqueos, banda roja.
export async function vistaPropuesta(env, id, origen, pagina = '') {
  const r = await env.DB.prepare(`SELECT * FROM ct_propuestas WHERE id = ?`).bind(id).first();
  if (!r) return json({ error: 'No existe' }, 404);
  const { bloqueos, avisos } = await bloqueosDeFila(env, r);
  const banda = bandaDe(bloqueos, avisos);
  const html = renderPagina(parse(r.borrador_json, {}), { slug: r.slug, cfg: await configPlantilla(env), vista: true, banda, crm: origen, ia: iaDeFila(r), pagina });
  return json({ html, banda, bloqueos });
}

export async function editarPropuesta(env, id, body) {
  const r = await env.DB.prepare(`SELECT * FROM ct_propuestas WHERE id = ?`).bind(id).first();
  if (!r) return json({ error: 'No existe' }, 404);
  const { datos, errores } = aplicarCambios(parse(r.borrador_json, {}), body.cambios);
  if (errores.length) return json({ error: errores.join('; '), errores }, 400);
  await env.DB.prepare(`UPDATE ct_propuestas SET borrador_json = ?, valid_until = ?, actualizada_en = ? WHERE id = ?`).bind(JSON.stringify(datos), datos.validUntil, new Date().toISOString(), id).run();
  return json({ ok: true });
}

// automatico: la publica un Claude (Rearmar con Claude), no una persona: no cuenta como aprobación de la que armó la IA de noche.
export async function publicarPropuesta(env, id, body, por, { automatico = false } = {}) {
  const r = await env.DB.prepare(`SELECT * FROM ct_propuestas WHERE id = ?`).bind(id).first();
  if (!r) return json({ error: 'No existe' }, 404);
  const { vista, bloqueos } = await bloqueosDeFila(env, r);
  if (bloqueos.length) return json({ error: `No se puede publicar: ${bloqueos.join('; ')}`, bloqueos }, 409);
  const hoy = hoyLima();
  const datos = parse(r.borrador_json, {});
  if (!datos.validUntil) return json({ error: 'Falta la fecha de vencimiento de la propuesta' }, 409);
  const primera = !r.publicada_en;
  let version = r.version;
  const changelog = parse(r.changelog, datos.changelog || []);
  if (r.estado === 'publicada') {
    // La nota de qué cambió es opcional (el panel ya no la pide): sin texto solo sube la versión.
    const texto = String((body && body.changelog) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    version = r.version + 1;
    if (texto) changelog.push({ version, fecha: hoy, texto });
    datos.updatedAt = hoy;
  } else if (primera) {
    version = 1;
    if (!changelog.length) changelog.push({ version: 1, fecha: hoy, texto: 'Propuesta enviada.' });
    datos.updatedAt = hoy;
  }
  datos.version = version; datos.changelog = changelog; datos.status = 'enviada'; datos.slug = r.slug;
  const publicado = JSON.stringify(datos);
  // Métrica de la propuesta escrita por Opus: cuánto texto cambió Lorenzo antes de publicar (sin umbral ni aviso).
  const ia = parse(r.datos_ia_json, null);
  const cambio = ia ? cambioDeTexto(ia, datos) : null;
  const ahora = new Date().toISOString();
  const link = `${PROPUESTAS_URL(env)}/${r.slug}/`;
  const p = vista.pedido;
  const sentencias = [
    env.DB.prepare(`UPDATE ct_propuestas SET estado = 'publicada', version = ?, datos_json = ?, borrador_json = ?, valid_until = ?, changelog = ?, publicada_por = ?, publicada_en = COALESCE(publicada_en, ?), actualizada_en = ? WHERE id = ?`)
      .bind(version, publicado, publicado, datos.validUntil, JSON.stringify(changelog), por, ahora, ahora, id),
    ...(cambio ? [env.DB.prepare(`UPDATE ct_propuestas SET cambio_pct = ?, cambio_json = ? WHERE id = ?`).bind(cambio.pct, JSON.stringify(cambio.campos.slice(0, 40)), id)] : []),
    // el tracking reconoce el slug sin tener que pedir la página publicada
    env.DB.prepare(`INSERT INTO propuestas (slug, numero, cliente, valid_until) VALUES (?, ?, ?, ?) ON CONFLICT (slug) DO UPDATE SET numero = excluded.numero, cliente = excluded.cliente, valid_until = excluded.valid_until`)
      .bind(r.slug, datos.numero, datos.cliente, datos.validUntil),
  ];
  // Propuesta armada por la IA que todavía no se le mandó: si la publica una persona, ya la revisó (cuenta como aprobada).
  // La que la IA mandó sola de madrugada se aprueba con su botón, que además le avisa al cliente.
  if (r.ia_pendiente && !r.ia_enviada_en && por !== 'IA' && !automatico) sentencias.push(env.DB.prepare(`UPDATE ct_propuestas SET ia_pendiente = 0, aprobada_por = ?, aprobada_en = ? WHERE id = ?`).bind(por, ahora, id));
  let etapa = null;
  const leadId = p.lead_id || r.lead_id;
  if (leadId) {
    const lead = await env.DB.prepare('SELECT id, etapa, precio FROM leads WHERE id = ?').bind(leadId).first();
    if (lead) {
      etapa = lead.etapa;
      if (ANTES_DE_ENVIADA.includes(lead.etapa)) {
        etapa = 'propuesta_enviada';
        sentencias.push(env.DB.prepare('UPDATE leads SET etapa = ?, actualizado_en = ? WHERE id = ?').bind(etapa, ahora, leadId));
        sentencias.push(env.DB.prepare('INSERT INTO eventos (lead_id, etapa_desde, etapa_hasta, quien, creado_en) VALUES (?, ?, ?, ?, ?)').bind(leadId, lead.etapa, etapa, por, ahora));
      }
      sentencias.push(env.DB.prepare('UPDATE leads SET propuesta_url = ?, actualizado_en = ? WHERE id = ?').bind(link, ahora, leadId));
      if (!lead.precio) sentencias.push(env.DB.prepare('UPDATE leads SET precio = ?, actualizado_en = ? WHERE id = ?').bind(`USD ${new Intl.NumberFormat('en-US').format(Math.round(datos.precio.totalPP * datos.viaje.pasajeros))}`, ahora, leadId));
    }
  }
  // Seguimientos post propuesta (migración 055): arrancan al publicar la primera vez. Las versiones nuevas no los reinician.
  let seguimiento = false;
  if (primera && p.conversacion_id) {
    const conv = await env.DB.prepare('SELECT id, lead_id FROM wa_conversaciones WHERE id = ?').bind(p.conversacion_id).first();
    if (conv) {
      sentencias.push(env.DB.prepare('DELETE FROM propuesta_toques WHERE slug = ?').bind(r.slug));
      sentencias.push(env.DB.prepare(`INSERT INTO propuesta_seguimientos (slug, conversacion_id, lead_id, dia0, estado, estado_motivo) VALUES (?, ?, ?, ?, 'activa', ?)
        ON CONFLICT (slug) DO UPDATE SET conversacion_id = excluded.conversacion_id, lead_id = excluded.lead_id, dia0 = excluded.dia0, estado = 'activa', estado_motivo = excluded.estado_motivo,
          reviso_disponibilidad = 0, retomado_desde = NULL, retomado_en = NULL, creado_en = datetime('now'), actualizado_en = datetime('now')`).bind(r.slug, conv.id, conv.lead_id ?? leadId ?? null, hoy, `enviada por ${por}`));
      // el follow-up automático del setter saltea este chat mientras dure la secuencia
      sentencias.push(env.DB.prepare('INSERT INTO setter_eventos (conversacion_id, lead_id, tipo, detalle, creado_en) VALUES (?, ?, ?, ?, ?)').bind(conv.id, conv.lead_id ?? leadId ?? null, 'seguimiento_omitido', 'seguimiento de propuesta activo', ahora));
      seguimiento = true;
    }
  }
  try { await env.DB.batch(sentencias); } catch (e) {
    // CRM sin setter (sin setter_eventos): publicar igual, sin frenar el follow-up de IA
    if (!/setter_eventos/.test(String(e.message))) throw e;
    await env.DB.batch(sentencias.filter((s, i) => i < sentencias.length - (seguimiento ? 1 : 0)));
  }
  await cambiarEstado(env, r.pedido_id, 'enviada', por, `Propuesta publicada (versión ${version})`);
  return json({ ok: true, link, version, etapa, seguimiento });
}

export async function retirarPropuesta(env, id, por) {
  const r = await env.DB.prepare(`SELECT estado FROM ct_propuestas WHERE id = ?`).bind(id).first();
  if (!r) return json({ error: 'No existe' }, 404);
  await env.DB.prepare(`UPDATE ct_propuestas SET estado = 'retirada', actualizada_en = ?, publicada_por = COALESCE(publicada_por, ?) WHERE id = ?`).bind(new Date().toISOString(), por, id).run();
  return json({ ok: true });
}

// ---------- página pública (sin login) ----------
const CABECERAS = {
  'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store',
};
const noDisponible = (status = 404) => new Response(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Propuesta no disponible · Luna Llena Travel</title></head>
<body style="font-family:system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 20px;color:#161616;line-height:1.5">
<h1 style="font-size:22px">Esta propuesta no está disponible</h1>
<p>Escríbenos por WhatsApp y te la enviamos de nuevo.</p>
<p><a href="https://wa.me/51982360927" style="color:#FF7A00;font-weight:600">WhatsApp +51 982 360 927</a></p></body></html>`, { status, headers: { ...CABECERAS, 'cache-control': 'no-store' } });

// origen = dónde vive este CRM (ll.css y ll.js se piden ahí): en producción llega por el rewrite de Vercel, así que es el dominio del CRM.
export async function servirPropuesta(env, slug, { reservar = false, origen } = {}) {
  if (!SLUG_OK.test(slug) || slug.startsWith('_')) return noDisponible();
  const r = await env.DB.prepare(`SELECT * FROM ct_propuestas WHERE slug = ?`).bind(slug).first();
  if (!r || r.estado !== 'publicada' || !r.datos_json) return noDisponible();
  const d = parse(r.datos_json, {});
  // /<slug>/reservar/: en la plantilla corta es la página "Cómo reservar"; en las anteriores, esa sección de la propuesta.
  if (reservar && !(d.plantilla >= 2)) return new Response(null, { status: 302, headers: { location: `/${slug}/#reserva`, 'cache-control': 'no-store' } });
  // Link único: si la propuesta ya es una venta y la pasaron a Confirmación o a Travel Book, la misma URL muestra esa etapa.
  const venta = await env.DB.prepare(`SELECT * FROM ventas WHERE propuesta_slug = ? AND estado <> 'cancelada' AND link_etapa <> 'propuesta' ORDER BY creado_en DESC LIMIT 1`).bind(slug).first().catch(() => null);
  if (venta && venta.link_token) return servirViaje(env, venta, { crm: origen });
  let html = renderPagina(d, { slug, cfg: await configPlantilla(env), crm: origen, ia: iaDeFila(r), pagina: reservar ? 'reservar' : '' });
  // Opcionales y hoteles a elegir: van antes de "Cómo reservar" (o al final si la plantilla cambia).
  const extras = parse(r.extras_json, null);
  if (extras && !reservar) {
    const sec = renderExtras({ extras, eleccion: parse(r.eleccion_json, null), d, slug, crm: origen || '', vencida: Boolean(d.validUntil && hoyLima() > d.validUntil) });
    if (sec) html = html.includes('<section class="sec" id="reserva">') ? html.replace('<section class="sec" id="reserva">', sec + '<section class="sec" id="reserva">') : html.replace('</main>', sec + '</main>');
  }
  return new Response(html, { headers: CABECERAS });
}

// Manda el link de la propuesta publicada al cliente por WhatsApp.
// Camino normal: el WhatsApp del QR (el puente), como un mensaje común y sin ventana de 24 h; queda en la
// pestaña WhatsApp. Alcanza con que el lead tenga número: no hace falta que tenga chat en el Inbox.
// Respaldo, solo si el puente no está disponible: la API de Kapso, como antes (mensaje con la ventana de 24 h
// abierta; cerrada, la plantilla aprobada propuesta_viaje_lista). La respuesta dice por dónde salió.
export const PLANTILLA_PROPUESTA = 'propuesta_viaje_lista';
const soloNumero = (v) => { const d = String(v || '').replace(/[\s()+.-]/g, ''); return /^\d{8,15}$/.test(d) ? d : ''; };
export async function enviarPropuesta(env, id, body, por) {
  const r = await env.DB.prepare(`SELECT * FROM ct_propuestas WHERE id = ?`).bind(id).first();
  if (!r) return json({ error: 'No existe' }, 404);
  if (r.estado !== 'publicada') return json({ error: 'Primero publícala: sin publicar no hay link para el cliente' }, 409);
  const link = `${PROPUESTAS_URL(env)}/${r.slug}/`;
  const ped = await env.DB.prepare(`SELECT id, nombre, lead_id, conversacion_id FROM ct_pedidos WHERE id = ?`).bind(r.pedido_id).first();
  let conv = ped && ped.conversacion_id ? await env.DB.prepare(`SELECT * FROM wa_conversaciones WHERE id = ?`).bind(ped.conversacion_id).first() : null;
  let leadId = (ped && ped.lead_id) || r.lead_id || null;
  if (!conv && leadId) conv = await env.DB.prepare(`SELECT * FROM wa_conversaciones WHERE lead_id = ? ORDER BY ultimo_en DESC LIMIT 1`).bind(leadId).first();
  leadId = leadId || (conv && conv.lead_id) || null;
  const lead = leadId ? await env.DB.prepare(`SELECT nombre, whatsapp FROM leads WHERE id = ?`).bind(leadId).first() : null;
  // El número con el que el cliente ya escribe manda sobre el que se cargó a mano en el lead.
  const numero = soloNumero(conv && conv.wa_id) || soloNumero(lead && lead.whatsapp);
  if (!numero && !conv) return json({ error: 'Este pedido no tiene WhatsApp: cárgale el número al lead y vuelve a probar', sin_chat: true }, 409);
  const nombre = String(body.nombre || (lead && lead.nombre) || (conv && (conv.alias || conv.nombre_perfil)) || '').trim().split(/\s+/)[0].replace(/^\+?\d+$/, '') || 'hola';
  const ahora = new Date().toISOString();
  let texto = typeof body.texto === 'string' ? body.texto.trim().slice(0, 4000) : '';
  if (texto && !texto.includes(link)) texto += `\n\n${link}`;
  const textoFinal = texto || `Hola ${nombre}! Ya está lista la propuesta de tu viaje 🌕\n\n${link}\n\nCualquier duda o cambio, me escribes por aquí.`;
  // Escribir a mano pausa la IA en ese chat (igual que responder desde el Inbox), y queda en la historia del lead.
  const registrar = async (como) => {
    if (conv && conv.ia_activa) await env.DB.prepare(`UPDATE wa_conversaciones SET ia_activa = 0, ia_pausa_motivo = 'asesora_respondio' WHERE id = ?`).bind(conv.id).run();
    await env.DB.prepare('INSERT INTO setter_eventos (conversacion_id, lead_id, tipo, detalle, creado_en) VALUES (?, ?, ?, ?, ?)')
      .bind(conv ? conv.id : null, leadId, 'propuesta_enviada', `${link} · ${como} · ${por}`, ahora).run().catch(() => {});
  };

  // 1. El WhatsApp del QR.
  let sinQr = numero ? 'la PC del puente está apagada' : 'el lead no tiene un número válido';
  if (numero && (await puenteActivo(env))) {
    let jid = null;
    try { jid = await jidDeNumero(env, numero); }
    catch (e) {
      if (e.sin_whatsapp) return json({ error: `${e.message}: revisa el número del lead` }, 409);
      sinQr = e.message;   // no llegó a salir nada: se puede ir por el respaldo
    }
    if (jid) {
      try {
        await enviarWaweb(env, { jid, texto: textoFinal, por });
        await registrar('whatsapp qr');
        return json({ ok: true, modo: 'whatsapp', jid, conversacion_id: conv ? conv.id : null, link });
      } catch (e) {
        // El puente contestó recién y ahora no: puede haber salido igual. No se repite por el respaldo.
        if (e.sin_respuesta) return json({ error: 'El WhatsApp del QR dejó de responder mientras se mandaba. Mira el chat en la pestaña WhatsApp antes de reintentar: puede haber salido.', dudoso: true, jid }, 502);
        if (![429, 503].includes(e.status)) return json({ error: 'WhatsApp del QR: ' + e.message }, e.status || 502);
        sinQr = e.message;   // el puente dijo que no lo mandó (desvinculado o tope del día)
      }
    }
  }

  // 2. Respaldo: el Inbox de Kapso.
  if (!conv) return json({ error: `El WhatsApp del QR no está disponible (${sinQr}) y este cliente no tiene chat en el Inbox para usar de respaldo. Prende la PC del puente y reintenta, o copia el mensaje y mándalo a mano.`, sin_chat: true, sin_qr: true }, 503);
  if (!setterActivo(env)) return json({ error: `El WhatsApp del QR no está disponible (${sinQr}) y el Inbox de respaldo no está activo en este CRM`, sin_qr: true }, 409);
  const ventana = !!(conv.ventana_hasta && conv.ventana_hasta > ahora);
  const pedido = ventana
    ? { conversacion_id: conv.id, texto: textoFinal, autor: 'asesora_web' }
    : { conversacion_id: conv.id, plantilla: { nombre: PLANTILLA_PROPUESTA, idioma: 'es', params: [nombre, link] }, autor: 'asesora_web' };
  const w = await alWorker(env, 'interno/enviar', { method: 'POST', body: JSON.stringify(pedido) });
  const d = await w.json().catch(() => ({ error: 'el WhatsApp no respondió bien' }));
  if (!w.ok) {
    const e = String(d.error || 'no se pudo enviar');
    const msg = /13200[01]|template|plantilla/i.test(e) && !ventana
      ? `El WhatsApp del QR no está disponible (${sinQr}) y la plantilla ${PLANTILLA_PROPUESTA} del respaldo todavía no está aprobada por Meta (o la rechazó): prende la PC del puente y reintenta, o copia el mensaje y mándalo a mano. Detalle: ${e}`
      : `El WhatsApp del QR no está disponible (${sinQr}) y el respaldo falló: ${e}`;
    return json({ error: msg, sin_qr: true }, w.status >= 500 ? 502 : w.status);
  }
  await registrar(`${ventana ? 'mensaje' : 'plantilla'} (respaldo)`);
  return json({ ok: true, modo: ventana ? 'mensaje' : 'plantilla', respaldo: true, motivo_respaldo: sinQr, conversacion_id: conv.id, link });
}
