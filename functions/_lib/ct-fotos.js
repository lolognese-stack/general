// Qué foto lleva cada cosa de una propuesta: funciones puras, sin base. Las usa armarDatos (al armar) y refotografiar (para
// ponerle las fotos nuevas a una propuesta ya redactada sin tocar su texto, sus pasos ni su precio).
//
// REGLAS (Lorenzo, 15/12/2026): un viaje es visual, cada LUGAR que se visita lleva su foto; un traslado, un almuerzo, un embarque,
// un tiempo libre, un check-in, un recojo o un bus no. Ninguna foto se repite dentro de una propuesta.
//  - La primera foto de cada ciudad o parada es del capítulo y del mapa (reservadas); los días, los pasos y las galerías toman
//    las siguientes. Un paso al que no le queda foto sin repetir va sin foto.
//  - El "Plaza de Armas" de un día de Lima es el de Lima (lugaresDe con el contexto del día).
import { GRANDES, CHICAS } from './fotos-grandes.js';
import { LUGARES, fotosDe, lugar, lugaresDe, lugarDeCiudad, paradasDe, paradasDeActividad } from './ct-mapa.js';
// Con espacios entre palabras (el normalizar del tarifario usa guiones).
const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// reservar: ids de los lugares que son capítulo o parada del mapa de ESTA propuesta; su primera foto es del capítulo y del mapa y
// los días, pasos y galerías no la toman (sin reservar, la de todo lugar que no es un detalle).
// Archivos del banco con la misma imagen (dos lugares que usan la misma foto): cuentan como una sola para no repetir.
const IGUALES = [['ausangate-2', 'siete-lagunas-2'], ['chinchero-1', 'lares-2'], ['puno-2', 'uros-2']];
export const clave = (u) => { const id = String(u).replace(/^.*\//, '').replace(/\.webp$/, ''); const g = IGUALES.find((x) => x.includes(id)); return g ? g[0] : id; };

export const idFoto = (u) => { const m = String(u || '').match(/\/p-assets\/fotos\/([a-z0-9-]+)\.webp$/); return m ? m[1] : ''; };
// La versión grande de una foto, para las que van a pantalla completa ('' si no hay): el banco guarda 1.360 px como mucho y en una
// portada se ven borrosas (Lorenzo, 22/12/2026). Unsplash la da al ancho que se le pida; las de la web, en su original.
const WEB_FOTOS = 'https://lunallenatravel.vercel.app/assets/';
export function fotoGrande(u, ancho = 2400) {
  const f = GRANDES[idFoto(u)];
  if (f) return f.startsWith('u:') ? `https://images.unsplash.com/photo-${f.slice(2)}?auto=format&fit=max&w=${ancho}&q=80` : WEB_FOTOS + f.slice(2).split('/').map(encodeURIComponent).join('/');
  return /^https:\/\/images\.unsplash\.com\//.test(u || '') && /[?&]w=\d+/.test(u) ? u.replace(/([?&]w=)\d+/, `$1${ancho}`) : '';
}
// La portada y los capítulos ocupan toda la pantalla: una foto chica de origen, o una que ya salió en otro de ellos, se cambia por
// otra grande del mismo lugar que la propuesta no use. Corre al dibujar: arregla también las propuestas ya publicadas.
// Devuelve d con esas fotos cambiadas (sin tocar el original).
export function conFotosNitidas(d) {
  const flujo = Array.isArray(d.flujo) ? d.flujo : [], usadas = new Set(), vistas = new Set();
  for (const x of flujo) for (const u of [x.foto, ...(x.galeria || []).map((g) => g && (g.src || g)), ...(x.momentos || []).map((m) => m && m.image)]) if (u) usadas.add(clave(u));
  if (d.portada) usadas.add(clave(d.portada.foto));
  const elegir = (u) => {
    const id = idFoto(u);
    if (id && (CHICAS.has(id) || vistas.has(clave(u)))) {
      const otra = fotosDe(id.replace(/-\d+$/, '')).find((x) => GRANDES[idFoto(x)] && !usadas.has(clave(x)));
      if (otra) { usadas.add(clave(otra)); return otra; }
    }
    vistas.add(clave(u));
    return u;
  };
  const portada = d.portada ? { ...d.portada, foto: elegir(d.portada.foto) } : d.portada;
  return { ...d, portada, flujo: flujo.map((x) => (x && x.t === 'cap' ? { ...x, foto: elegir(x.foto) } : x)) };
}

export function registroFotos(reservar = null) {
  const usadas = new Set();
  const ids = reservar ? [...reservar] : LUGARES.filter((x) => x.tipo !== 'detalle').map((x) => x.id);
  // Un lugar que se visita y tiene una sola foto (Cocalmayo) no la reserva: vale más en grande en su día que solo en la lista.
  const reservadas = new Set(ids.filter((id) => !((lugar(id) || {}).tipo === 'lugar' && fotosDe(id).length === 1)).map((id) => fotosDe(id)[0]).filter(Boolean).map(clave));
  const usar = (u) => { if (u) usadas.add(clave(u)); return u || ''; };
  const nueva = (ids, { capitulo = false, grande = false } = {}) => { for (const id of ids) { const xs = fotosDe(id).filter((x) => !usadas.has(clave(x)) && (capitulo || !reservadas.has(clave(x)))); if (xs.length) return (grande && xs.find((x) => !CHICAS.has(idFoto(x)))) || xs[0]; } return ''; };
  // Para un capítulo: la primera sin usar y, si ya no quedan, repetir la primera antes que dejarlo sin foto.
  const delBanco = (ids, o) => nueva(ids, { grande: true, ...o }) || nueva(ids, { capitulo: true, grande: true }) || ids.flatMap(fotosDe)[0] || '';
  return { usadas, reservadas, usar, nueva, delBanco };
}

// Lo que reserva una propuesta ya armada: sus ciudades (capítulos) y las paradas de su mapa.
export function reservadasDe(datos) {
  const out = new Set(paradasDe(datos).map((p) => p.id));
  for (const c of datos.ciudades || []) { const x = lugarDeCiudad(c.nombre); if (x) out.add(x.id === 'aguas-calientes' ? 'machu-picchu' : x.id); }
  for (const x of (datos.flujo || []).filter((y) => y.t === 'cap')) { const l = lugarDeCiudad(x.ciudad); if (l) out.add(l.id === 'aguas-calientes' ? 'machu-picchu' : l.id); }
  return out;
}

// Qué pasos llevan foto: los que nombran un lugar que se visita. Un recojo, un traslado, un bus, un embarque, un check-in o una
// comida no (salvo el pueblo donde se come: "Desayuno en Chivay"); una llegada o un tiempo libre solo si es un sitio concreto.
const NUNCA = /\b(recojo|recogida|recepcion|traslado|transfer|bus|auto|van|tren|salida|rumbo|embarque|check|fin|noche|aeropuerto)\b|regreso al hotel|\bde \w+ a \w+\b/;
const COMIDA = /\b(desayuno|almuerzo|cena|lonche|parada para)\b/;
const LOGISTICA = /\b(llegada|regreso|retorno|vamos|viajamos|tiempo libre|descenso|continuamos)\b/;
export const esLogistica = (t) => { const n = normalizar(t || ''); return NUNCA.test(n) || COMIDA.test(n) || LOGISTICA.test(n); };

// EXCEPCIÓN (Lorenzo, 17/12/2026): en el camino a Machu Picchu el tren, el bus de subida y Aguas Calientes SÍ llevan foto, porque
// son parte de la experiencia. Vale solo en un día que va a Machu Picchu o que llega a Aguas Calientes (mp = true): fuera de
// ese día un bus, un tren o un pueblo siguen sin foto. Un traslado común ("Traslado a la estación") sigue sin foto.
//   bus de subida o bajada → bus-machu-picchu · tren → tren · un paso que nombra Aguas Calientes → su propia foto, no la de Machu Picchu.
const TRASLADO = /\b(traslado|transfer|recojo|recogida|recepcion)\b/;
// Lo del camino a Machu Picchu que solo da foto en ese día (el Vistadome Observatory antes que el tren común).
const DEL_CAMINO = ['bus-machu-picchu', 'vistadome-observatory', 'tren'];
const CAMINO_MP = /\bmachu ?pic+hu\b|\bciudadela\b|\baguas calientes\b/;
export const esDiaMachuPicchu = (ids, ctx = '') => ids.some((id) => id === 'machu-picchu' || id === 'aguas-calientes') || CAMINO_MP.test(normalizar(ctx));
// Un paso que la IA ató a uno de estos lugares lleva foto aunque sea logística, si el viaje va a Machu Picchu y no es un traslado.
export const esDelCaminoMP = (id, titulo) => [...DEL_CAMINO, 'aguas-calientes'].includes(id) && !TRASLADO.test(normalizar(titulo));
function caminoMachuPicchu(base, ctx) {
  const t = normalizar(base);
  if (TRASLADO.test(t)) return null;
  const ids = lugaresDe(base, ctx).map((x) => x.id);
  for (const id of DEL_CAMINO) if (ids.includes(id)) return [lugar(id)];
  return ids.includes('aguas-calientes') && !ids.includes('machu-picchu') ? [lugar('aguas-calientes')] : null;
}

// Lugares (ordenados: el más preciso primero) cuya foto puede llevar un paso. mp: el día va a Machu Picchu (ver arriba).
export function pasoConLugar(m, ctx, { mp = false } = {}) {
  const base = m.title || m.text || '', t = normalizar(base);
  const camino = mp && t ? caminoMachuPicchu(base, ctx) : null;
  if (camino) return camino;
  if (!t || NUNCA.test(t)) return [];
  let xs = lugaresDe(base, ctx).filter((x) => !DEL_CAMINO.includes(x.id));
  if (COMIDA.test(t)) xs = xs.filter((x) => x.pueblo);
  else if (LOGISTICA.test(t)) xs = xs.filter((x) => x.tipo === 'detalle');
  return xs.sort((a, b) => (b.tipo === 'detalle') - (a.tipo === 'detalle') || (a.tipo === 'ciudad') - (b.tipo === 'ciudad'));
}

// Las fotos de un día de lugares conocidos: la de cada paso, la del día y la galería.
//   momentos: los pasos {title, text, image}.  delNombre: ids de lo que nombra el día.  propios: sus paradas (o su ciudad).
//   enPasos: lugares que aparecen en los pasos.  ctx: las ciudades del día.  kind: llegada · principal · libre · regreso.
export function fotografiarDia(reg, { momentos, delNombre, propios, enPasos, ctx, kind = 'principal' }) {
  const { usar, nueva } = reg;
  const mp = esDiaMachuPicchu([...delNombre, ...propios, ...enPasos.map((x) => x.id)], ctx);
  const delPaso = momentos.map((m) => pasoConLugar(m, ctx, { mp }));
  const nombrados = new Set(delPaso.flat().map((x) => x.id));
  const pasos = momentos.map((m, i) => {
    let xs = delPaso[i];
    // Sin lugar en el título ("Pueblos del valle"): el que nombra su texto, si no es uno que ya tiene su propio paso.
    if (!xs.length && m.title && m.text && !esLogistica(m.title)) xs = pasoConLugar({ title: m.text }, ctx, { mp }).filter((x) => x.tipo === 'detalle' && !nombrados.has(x.id));
    return { ...m, image: xs.length ? usar(nueva(xs.map((x) => x.id))) : '' };
  });
  // La foto del día: lo que nombra el día (Taquile, no el lago), después las paradas.
  const sinTren = delNombre.filter((id) => !DEL_CAMINO.includes(id));
  // Sin foto nueva de lo suyo, '' (el día toma una de la ciudad): repetir la del capítulo o la del mapa no.
  const foto = usar(nueva([...sinTren.filter((id) => lugar(id).tipo === 'detalle'), ...propios, ...sinTren], { grande: true }));
  // Galería: lo del nombre (cuatrimotos, valle rojo), las paradas y lo que aparece en los pasos. Un día con varios pasos con foto
  // ya es visual: sin galería.
  const grupo = [...new Set([...delNombre, ...propios, ...enPasos.map((x) => x.id)])];
  const conFoto = pasos.filter((m) => m.image).length;
  // Un día libre es "Día libre" y nada más; una llegada o un regreso sin pasos, dos fotos de la ciudad.
  const tope = kind === 'libre' || conFoto >= 3 ? 0 : kind !== 'principal' && !momentos.length ? 2 : conFoto >= 1 ? 2 : 4;
  let galeria = [];
  for (let v = 0; v < 3 && galeria.length < tope; v++) for (const id of grupo) { if (galeria.length >= tope) break; const u = nueva([id]); if (u) galeria.push({ src: usar(u), alt: lugar(id).nombre }); }
  if (galeria.length === 1 && tope === 4 && !delNombre.length) galeria = [];
  return { momentos: pasos, foto, galeria };
}

// Le pone las fotos del banco a una propuesta ya armada y redactada, sin tocar texto, pasos ni precios (los pasos de una propuesta
// publicada se acomodaron a mano al viaje del cliente: rehacerla desde las líneas los desharía). Devuelve datos nuevos.
export function refotografiar(datos) {
  const d = JSON.parse(JSON.stringify(datos)), reg = registroFotos(reservadasDe(datos)), { usar, delBanco } = reg;
  const aguasAMachu = (x) => (x && x.id === 'aguas-calientes' ? 'machu-picchu' : x && x.id);
  const deCiudad = (ciudad, capitulo) => { const x = lugarDeCiudad(ciudad); return x && fotosDe(aguasAMachu(x)).length ? delBanco([aguasAMachu(x)], { capitulo }) : ''; };
  // La portada es la que ya tenía (se anota para que nada la repita).
  usar(d.portada && d.portada.foto);
  let tramo = 0;
  const caps = new Map();
  for (const x of d.flujo) {
    if (x.t === 'cap') {
      const foto = deCiudad(x.ciudad, true);
      if (foto) x.foto = usar(foto); else usar(x.foto);
      caps.set(x.ciudad, x.foto);
      const c = d.ciudades.find((y, i) => i >= tramo && y.nombre === x.ciudad);
      if (c) { c.foto = x.foto; tramo = d.ciudades.indexOf(c) + 1; }
    }
  }
  // Las propuestas viejas no guardan la ciudad ni los lugares del día: la ciudad es la de su capítulo y los lugares salen del
  // título (como en el mapa). Solo se usan para elegir fotos: el día no se toca.
  let capitulo = '';
  for (const x of d.flujo) {
    if (x.t === 'cap') capitulo = x.ciudad || capitulo;
    if (x.t !== 'dia') continue;
    const ciudad = x.ciudad || capitulo;
    const lugares = Array.isArray(x.lugares) ? x.lugares : paradasDeActividad(`${x.lugar || ''} ${x.titulo || ''}`).filter((id) => lugar(id).tipo === 'lugar');
    const ctx = `${ciudad} ${x.empieza_en || ''}`;
    const ciudadDia = lugarDeCiudad(ciudad);
    const conocido = lugares.some((id) => fotosDe(id).length) || (!lugares.length && ciudadDia && fotosDe(ciudadDia.id).length > 0);
    if (!conocido) { usar(x.foto); (x.galeria || []).forEach((g) => usar(g.src)); (x.momentos || []).forEach((m) => usar(m.image)); continue; }
    const propios = lugares.length ? lugares : [aguasAMachu(ciudadDia)];
    const delNombre = lugaresDe(`${x.titulo} ${x.lugar || ''}`, ctx).filter((y) => fotosDe(y.id).length).sort((a, b) => (b.tipo === 'detalle') - (a.tipo === 'detalle')).map((y) => y.id);
    const enPasos = (x.momentos || []).flatMap((m) => lugaresDe(m.title || m.text, ctx));
    const r = fotografiarDia(reg, { momentos: x.momentos || [], delNombre, propios, enPasos, ctx, kind: x.kind });
    // Sin foto nueva de lo suyo, la de su ciudad que no salió; y recién si no queda ninguna, la que ya tenía.
    x.momentos = r.momentos; x.foto = r.foto || usar(reg.nueva(ciudadDia ? [aguasAMachu(ciudadDia)] : [])) || x.foto; x.galeria = r.galeria;
  }
  return d;
}
