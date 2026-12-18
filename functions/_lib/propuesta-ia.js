// Lo que escribe Opus (Proyecto Claude "Propuestas Luna Llena") sobre una propuesta ya armada: textos y aclaraciones, nunca
// itinerario ni precios. Funciones puras, sin base: las usa PUT /api/ia/pedidos/:id/propuesta y las pruebas.
//
// Qué puede escribir (todo opcional; lo que no manda queda como estaba):
//   recorrido                                   texto corto del viaje entero
//   ciudades: [{ tramo, titulo, linea, copy }]  cada estadía (tramo = 1, 2… en el orden del viaje)
//   dias: [{ dia, kicker, titulo, relato,
//            cronograma: [{ hora, titulo, texto, lugar }],   minuto a minuto (hora aproximada; lugar = id del banco o vacío)
//            aclaraciones: [{ tipo, texto }],                recojo · altura · comidas · llevar · clima · reserva · otro
//            fotos: ['machu-picchu-3', …] }]                 fotos del día, SOLO por id del banco (p-assets/fotos/<id>.webp)
//   final: { titulo, nota }   incluye_copy   precio_copy
//   pagos_incluidos: [3, 4]   ids de "Se paga en destino" que la cotización ya incluye (ej. un paquete con el boleto
//                             turístico): no se muestran como "Se paga allá" en esta propuesta
//
// REGLAS que se validan acá (si algo no cumple, error con el motivo y no se guarda nada):
//  - Sin montos en texto libre: lo que se paga allá va por ct_pagos_destino ("Se paga en destino"), los precios por la cotización.
//  - Sin lugares que no estén en la cotización: un paso o un texto no puede nombrar un sitio que el viaje no visita.
//  - Fotos solo del banco, de lugares del viaje y sin repetir en la propuesta. Un paso sin lugar (traslado, almuerzo, embarque,
//    check-out, tiempo libre) va sin foto.
//  - Día libre = "Día libre" y nada más: no se le escribe relato ni cronograma.
//  - Nunca "¿" ni "¡" (Lorenzo, 14/12/2026): se sacan solos y se avisa.
import { BASE_FOTOS, LUGARES, fotosDe, lugar, lugaresDe, lugarDeCiudad } from './ct-mapa.js';
import { clave, esLogistica, esDelCaminoMP } from './ct-fotos.js';

export const TIPOS_ACLARACION = ['recojo', 'altura', 'comidas', 'llevar', 'clima', 'reserva', 'otro'];
export const TITULO_ACLARACION = { recojo: 'Recojo y punto de encuentro', altura: 'Altura y esfuerzo', comidas: 'Comidas', llevar: 'Qué llevar', clima: 'Clima', reserva: 'Para reservar', otro: 'Para tener en cuenta' };
// Un monto escrito a mano (S/ 75, USD 20, 20 dólares, $ 30, 75 soles, cien soles). "Llevar efectivo en soles" no es un monto;
// los horarios (08:30) y las alturas (4 200 m) tampoco.
const MONTO = /\b(USD|US\$|PEN)\s?\d|\$\s?\d|\bS\/\.?\s?\d|\d[\d.,]*\s*(soles|d[oó]lares|usd|pen)\b|\b(diez|veinte|treinta|cuarenta|cincuenta|cien|doscientos|mil)\s+(soles|d[oó]lares)\b/i;
const LARGOS = { recorrido: 300, kicker: 60, titulo: 90, relato: 700, linea: 200, copy: 300, paso_titulo: 90, paso_texto: 300, hora: 30, aclaracion: 260, final_titulo: 90, final_nota: 240, incluye_copy: 300, precio_copy: 240 };
const POR_ID = new Map(LUGARES.map((x) => [x.id, x]));

// Saca HTML y espacios de más; marca si tenía "¿"/"¡" (se sacan) o un monto (error).
function limpiar(v, max, donde, errores, avisos) {
  if (v == null) return undefined;
  if (typeof v !== 'string') { errores.push(`${donde}: tiene que ser texto`); return undefined; }
  let t = v.replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/\s+/g, ' ').trim();
  if (/[¿¡]/.test(t)) { t = t.replace(/[¿¡]/g, ''); avisos.push(`${donde}: saqué "¿"/"¡" (solo va el signo del final)`); }
  if (MONTO.test(t)) { errores.push(`${donde}: tiene un monto ("${t.match(MONTO)[0]}"). Los montos van por "Se paga en destino" o por la cotización`); return undefined; }
  if (t.length > max) { avisos.push(`${donde}: recortado a ${max} caracteres`); t = t.slice(0, max).replace(/\s+\S*$/, '') + '…'; }
  return t;
}

// Lugares que el viaje toca: los de cada día (paradas, ruta, nombres cotizados, pasos de las fichas), sus ciudades y lo que
// cuelga de cada uno (Maras es del Valle Sagrado; Lima siempre, porque el viaje vuelve ahí).
export function lugaresDelViaje(datos) {
  const ids = new Set(['lima']);
  const sumar = (texto, ctx) => { for (const l of lugaresDe(texto || '', ctx)) ids.add(l.id); };
  for (const c of datos.ciudades || []) { const l = lugarDeCiudad(c.nombre); if (l) ids.add(l.id); sumar(c.nombre); }
  for (const x of datos.flujo || []) {
    if (x.t === 'cap') { sumar(x.ciudad); continue; }
    if (x.t === 'vuelo') { sumar(x.texto); continue; }
    if (x.t !== 'dia') continue;
    const ctx = `${x.ciudad || ''} ${x.empieza_en || ''}`;
    for (const id of [...(x.lugares || []), ...(x.ruta || [])]) ids.add(id);
    for (const t of [...(x.se_hace || []), x.lugar, ...(x.momentos || []).map((m) => `${m.title || ''}. ${m.text || ''}`)]) sumar(t, ctx);
  }
  // Lo que cuelga de un lugar del viaje: si va al Valle Sagrado, Pisac y Ollantaytambo son parte; si va a Machu Picchu, Aguas Calientes.
  for (const l of LUGARES) if (l.de && ids.has(l.de) && l.tipo === 'detalle') ids.add(l.id);
  if (ids.has('machu-picchu')) { ids.add('aguas-calientes'); ids.add('tren'); }
  if (ids.has('aguas-calientes')) ids.add('machu-picchu');
  return ids;
}

// Lugares que NO son del viaje y que un texto nombra (las ciudades no cuentan: se nombran de paso sin ser un servicio).
// Un sitio que cuelga de uno del viaje (Ollantaytambo del Valle Sagrado) no es error: se avisa, por si el tour no pasa por ahí.
function ajenos(texto, ctx, delViaje) {
  return lugaresDe(texto || '', ctx).filter((l) => l.tipo !== 'ciudad' && !delViaje.has(l.id) && !(l.de && delViaje.has(l.de)));
}
function deUnLugarDelViaje(texto, ctx, delViaje) {
  return lugaresDe(texto || '', ctx).filter((l) => l.tipo !== 'ciudad' && !delViaje.has(l.id) && l.de && delViaje.has(l.de));
}

const urlDeFoto = (id) => `${BASE_FOTOS}/${id}.webp`;
// "machu-picchu-3" -> el lugar del banco al que pertenece (o null si no existe ese archivo).
export function lugarDeFoto(id) {
  const m = String(id || '').match(/^([a-z0-9-]+)-(\d+)$/);
  if (!m) return null;
  const l = POR_ID.get(m[1]);
  return l && fotosDe(l.id).includes(urlDeFoto(id)) ? l : null;
}

// Aplica lo que escribió la IA. Devuelve { datos, errores, avisos }; con errores, datos es el original (no se aplica nada).
export function aplicarTextosIA(datos, payload) {
  const errores = [], avisos = [];
  if (!payload || typeof payload !== 'object') return { datos, errores: ['Falta el cuerpo (JSON)'], avisos };
  const d = JSON.parse(JSON.stringify(datos));
  const delViaje = lugaresDelViaje(d);
  const L = (v, max, donde) => limpiar(v, max, donde, errores, avisos);
  const sinAjenos = (t, ctx, donde) => {
    if (!t) return;
    const xs = ajenos(t, ctx, delViaje);
    if (xs.length) errores.push(`${donde}: nombra ${xs.map((x) => x.nombre).join(', ')}, que no está en la cotización`);
    const ys = deUnLugarDelViaje(t, ctx, delViaje);
    if (ys.length) avisos.push(`${donde}: nombra ${ys.map((x) => x.nombre).join(', ')}: confirmá en la ficha que el tour pasa por ahí`);
  };

  // ----- pagos que la cotización ya incluye -----
  if (payload.pagos_incluidos != null) {
    const xs = Array.isArray(payload.pagos_incluidos) ? payload.pagos_incluidos.map(Number) : [NaN];
    if (xs.some((x) => !Number.isInteger(x) || x <= 0)) errores.push('pagos_incluidos: tiene que ser una lista de ids de "Se paga en destino"');
    else d.pagos_incluidos = [...new Set(xs)];
  }

  // ----- viaje y ciudades -----
  if (payload.recorrido != null) { const t = L(payload.recorrido, LARGOS.recorrido, 'recorrido'); sinAjenos(t, '', 'recorrido'); if (t !== undefined) d.recorrido = { ...(d.recorrido || {}), copy: t }; }
  const caps = (d.flujo || []).filter((x) => x.t === 'cap');
  for (const c of Array.isArray(payload.ciudades) ? payload.ciudades : []) {
    const k = Number(c && c.tramo), ciudad = d.ciudades && d.ciudades[k - 1];
    if (!ciudad) { errores.push(`ciudades: no hay tramo ${c && c.tramo}`); continue; }
    const donde = `ciudad ${k} (${ciudad.nombre})`;
    const titulo = L(c.titulo, LARGOS.titulo, `${donde}.titulo`), linea = L(c.linea, LARGOS.linea, `${donde}.linea`), copy = L(c.copy, LARGOS.copy, `${donde}.copy`);
    [titulo, linea, copy].forEach((t) => sinAjenos(t, ciudad.nombre, donde));
    if (titulo) ciudad.titulo = titulo;
    if (linea !== undefined) ciudad.linea = linea;
    const cap = caps.find((x) => x.tramo === k) || caps.find((x) => x.tramo == null && x.ciudad === ciudad.nombre);
    if (cap) { if (titulo) cap.titulo = titulo; if (copy !== undefined) cap.copy = copy; }
  }

  // ----- días -----
  const dias = new Map((d.flujo || []).filter((x) => x.t === 'dia').map((x) => [x.dia, x]));
  const fotosPedidas = new Map();   // día -> urls elegidas por la IA (se validan después contra toda la propuesta)
  const vistos = new Set();
  for (const p of Array.isArray(payload.dias) ? payload.dias : []) {
    const n = Number(p && p.dia), x = dias.get(n);
    if (!x) { errores.push(`dias: no hay día ${p && p.dia}`); continue; }
    if (vistos.has(n)) { errores.push(`dias: el día ${n} viene dos veces`); continue; }
    vistos.add(n);
    const donde = `día ${n}`, ctx = `${x.ciudad || ''} ${x.empieza_en || ''}`;
    if (x.kind === 'libre') {
      if (p.relato || (Array.isArray(p.cronograma) && p.cronograma.length)) errores.push(`${donde}: es un día libre ("Día libre" a secas, sin relato ni cronograma)`);
      if (Array.isArray(p.aclaraciones)) x.aclaraciones = leerAclaraciones(p.aclaraciones, donde, L, sinAjenos, ctx, errores);
      continue;
    }
    const kicker = L(p.kicker, LARGOS.kicker, `${donde}.kicker`), titulo = L(p.titulo, LARGOS.titulo, `${donde}.titulo`), relato = L(p.relato, LARGOS.relato, `${donde}.relato`);
    [kicker, titulo, relato].forEach((t) => sinAjenos(t, ctx, donde));
    if (kicker) x.kicker = kicker;
    if (titulo) x.titulo = titulo;
    if (relato !== undefined) x.relato = relato;
    if (Array.isArray(p.cronograma)) {
      if (p.cronograma.length > 16) errores.push(`${donde}: el cronograma tiene más de 16 pasos`);
      x.momentos = p.cronograma.slice(0, 16).map((m, i) => {
        const dp = `${donde}.cronograma.${i + 1}`;
        const t = L(m && m.titulo, LARGOS.paso_titulo, `${dp}.titulo`), tx = L(m && m.texto, LARGOS.paso_texto, `${dp}.texto`), hora = L(m && m.hora, LARGOS.hora, `${dp}.hora`) || '';
        if (!t) errores.push(`${dp}: falta el título`);
        sinAjenos(t, ctx, dp); sinAjenos(tx, ctx, dp);
        let lugarId = m && m.lugar ? String(m.lugar).trim() : '';
        if (lugarId && !POR_ID.has(lugarId)) { errores.push(`${dp}: el lugar "${lugarId}" no está en el banco`); lugarId = ''; }
        if (lugarId && !delViaje.has(lugarId) && !((POR_ID.get(lugarId) || {}).de && delViaje.has(POR_ID.get(lugarId).de))) { errores.push(`${dp}: ${POR_ID.get(lugarId).nombre} no está en la cotización`); lugarId = ''; }
        // Un paso de logística no lleva foto aunque nombre un lugar ("Traslado a Ollantaytambo"). Salvo el camino a Machu Picchu
        // (17/12/2026): el tren, el bus de subida y Aguas Calientes sí llevan foto (ct-fotos.js).
        if (lugarId && esLogistica(t) && !(delViaje.has('machu-picchu') && esDelCaminoMP(lugarId, t))) lugarId = '';
        return { time: hora, title: t || '', text: tx || '', image: '', lugar: lugarId };
      });
    }
    if (Array.isArray(p.aclaraciones)) x.aclaraciones = leerAclaraciones(p.aclaraciones, donde, L, sinAjenos, ctx, errores);
    if (Array.isArray(p.fotos)) {
      const urls = [];
      for (const id of p.fotos.slice(0, 5)) {
        const l = lugarDeFoto(id);
        if (!l) { errores.push(`${donde}.fotos: "${id}" no es una foto del banco`); continue; }
        if (!delViaje.has(l.id) && !(l.de && delViaje.has(l.de))) { errores.push(`${donde}.fotos: "${id}" es de ${l.nombre}, que no está en la cotización`); continue; }
        urls.push(urlDeFoto(id));
      }
      fotosPedidas.set(n, urls);
    }
  }

  // ----- final, incluye, precio -----
  if (payload.final && typeof payload.final === 'object') {
    const t = L(payload.final.titulo, LARGOS.final_titulo, 'final.titulo'), nota = L(payload.final.nota, LARGOS.final_nota, 'final.nota');
    d.final = { ...(d.final || {}), ...(t !== undefined ? { titulo: t } : {}), ...(nota !== undefined ? { nota } : {}) };
  }
  if (payload.incluye_copy != null) { const t = L(payload.incluye_copy, LARGOS.incluye_copy, 'incluye_copy'); if (t !== undefined) d.incluye = { ...(d.incluye || {}), copy: t }; }
  if (payload.precio_copy != null) { const t = L(payload.precio_copy, LARGOS.precio_copy, 'precio_copy'); if (t !== undefined) d.precio = { ...(d.precio || {}), copy: t }; }

  if (errores.length) return { datos, errores, avisos };
  ponerFotos(d, fotosPedidas, errores);
  if (errores.length) return { datos, errores, avisos };
  return { datos: d, errores, avisos };
}

function leerAclaraciones(xs, donde, L, sinAjenos, ctx, errores) {
  return xs.slice(0, 8).map((a, i) => {
    const tipo = TIPOS_ACLARACION.includes(a && a.tipo) ? a.tipo : 'otro';
    const t = L(a && a.texto, LARGOS.aclaracion, `${donde}.aclaraciones.${i + 1}`);
    sinAjenos(t, ctx, `${donde}.aclaraciones.${i + 1}`);
    if (!t && !(a && typeof a.texto === 'string' && a.texto.trim())) errores.push(`${donde}.aclaraciones.${i + 1}: falta el texto`);
    return { tipo, texto: t || '' };
  }).filter((a) => a.texto);
}

// Las fotos: ninguna se repite en la propuesta. Las de la portada, los capítulos, los hoteles y los vuelos quedan como están;
// la foto y la galería de cada día salen de lo que pidió la IA (si pidió) o de lo que ya tenía; los pasos con lugar toman la
// siguiente foto libre de ese lugar. Una foto pedida que ya está usada es un error (la IA tiene que elegir otra).
function ponerFotos(d, pedidas, errores) {
  const usadas = new Set();
  const tomar = (u) => { if (u) usadas.add(clave(u)); return u; };
  const dias = (d.flujo || []).filter((x) => x.t === 'dia');
  // 1) Lo que no se toca: portada, capítulos, hoteles, vuelos.
  tomar(d.portada && d.portada.foto);
  for (const x of d.flujo || []) if (x.t === 'cap' || x.t === 'hotel' || x.t === 'vuelo') tomar(x.foto);
  // 2) Foto y galería de cada día: lo pedido por la IA (si se repite, error) o lo que ya tenía (sin repetir).
  for (const x of dias) {
    const pide = pedidas.get(x.dia);
    if (pide && pide.length) {
      for (const u of pide) if (usadas.has(clave(u))) errores.push(`día ${x.dia}.fotos: ${u.replace(/^.*\//, '').replace('.webp', '')} ya está en otra parte de la propuesta`);
      x.foto = tomar(pide[0]); x.galeria = pide.slice(1).map((u) => ({ src: tomar(u), alt: x.titulo }));
    } else {
      if (x.foto && !usadas.has(clave(x.foto))) tomar(x.foto);
      x.galeria = (x.galeria || []).filter((g) => g && g.src && !usadas.has(clave(g.src))).map((g) => ({ ...g, src: tomar(g.src) }));
    }
  }
  // 3) Pasos que no reescribió la IA: conservan su foto si no se repite.
  for (const x of dias) for (const m of x.momentos || []) if (!('lugar' in m) && m.image) m.image = usadas.has(clave(m.image)) ? '' : tomar(m.image);
  // 4) Pasos nuevos con lugar: la siguiente foto libre de ese lugar; sin foto libre o sin lugar, sin foto.
  for (const x of dias) for (const m of x.momentos || []) {
    if (!('lugar' in m)) continue;
    // Aguas Calientes con su propia foto; si ya no le queda, la de Machu Picchu (a Aguas Calientes se va por Machu Picchu).
    const libre = m.lugar ? [...fotosDe(m.lugar), ...(m.lugar === 'aguas-calientes' ? fotosDe('machu-picchu') : [])].find((u) => !usadas.has(clave(u))) : '';
    m.image = libre ? tomar(libre) : '';
    delete m.lugar;
  }
}

// ---------- métricas ----------
// Cuánto texto cambió Lorenzo entre lo que dejó la IA y lo que publicó, por campo. Sin IA: distancia de palabras.
const palabras = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9ñ]+/).filter(Boolean);
function distancia(a, b) {
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
export function camposDeTexto(d) {
  const out = {};
  if (!d) return out;
  out.recorrido = (d.recorrido && d.recorrido.copy) || '';
  (d.ciudades || []).forEach((c, i) => { out[`ciudad.${i + 1}`] = [c.titulo, c.linea].filter(Boolean).join(' · '); });
  for (const x of d.flujo || []) {
    if (x.t === 'cap') out[`capitulo.${x.n}`] = [x.titulo, x.copy].filter(Boolean).join(' · ');
    if (x.t !== 'dia') continue;
    out[`dia.${x.dia}`] = [x.kicker, x.titulo, x.relato].filter(Boolean).join(' · ');
    out[`dia.${x.dia}.cronograma`] = (x.momentos || []).map((m) => [m.time, m.title, m.text].filter(Boolean).join(' ')).join(' · ');
    out[`dia.${x.dia}.aclaraciones`] = (x.aclaraciones || []).map((a) => a.texto).join(' · ');
  }
  out.final = d.final ? [d.final.titulo, d.final.nota].filter(Boolean).join(' · ') : '';
  return out;
}
// { pct, campos: [{campo, pct}] }: pct total = palabras cambiadas / palabras de la IA (o de lo publicado si la IA dejó vacío).
export function cambioDeTexto(ia, publicada) {
  const a = camposDeTexto(ia), b = camposDeTexto(publicada);
  let cambiadas = 0, base = 0;
  const campos = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = palabras(a[k]), y = palabras(b[k]);
    if (!x.length && !y.length) continue;
    const dd = distancia(x, y), n = Math.max(x.length, y.length);
    cambiadas += dd; base += n;
    if (dd) campos.push({ campo: k, pct: Math.round((dd / n) * 1000) / 10 });
  }
  return { pct: base ? Math.round((cambiadas / base) * 1000) / 10 : 0, campos: campos.sort((p, q) => q.pct - p.pct) };
}
