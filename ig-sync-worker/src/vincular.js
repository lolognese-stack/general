// Cruce posteo de Instagram -> pieza planificada del CRM.
//
// Con un reel por día alcanzaba con "la única pieza sin link de ese día". Con
// 10-12 por día (trial reels programados en Planoly) eso nunca pasa y todo
// entraba como "(importado, sin clasificar)" para asociar a mano. Acá se cruza
// con lo que el posteo trae de Windsor:
//   - el caption contra la descripción de la pieza (la que carga /subir-pieza),
//   - el caption contra el tema de la pieza (cuando la descripción no es la
//     publicada: "03B · ¿Cuánto cuesta viajar 15 días por Perú?"),
//   - la hora real de publicación contra hora_publicacion (la de Planoly, en
//     hora argentina),
//   - el día en Perú, para desempatar captions repetidos en días seguidos.
// Solo se vincula cuando la mejor pieza le gana con margen a la segunda y
// ningún otro posteo la quiere igual de fuerte: si hay duda, queda para
// asociar a mano como antes.
//
// Funciones puras (sin DB) para poder probarlas con datos reales en node.

export const TEMA_IMPORTADO = '(importado, sin clasificar)';

const PISO = 0.6;    // puntaje mínimo para vincular
const MARGEN = 0.15; // ventaja mínima sobre la segunda opción y sobre otros posteos

function norm(t) {
  return String(t || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/#[\w]+/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Parecido entre dos captions: Dice sobre pares de palabras seguidas. Un
// caption copiado tal cual da 1; dos captions distintos del mismo tema, poco.
function bigramas(t) {
  const w = norm(t).split(' ').filter(Boolean).slice(0, 120);
  const s = new Set();
  for (let i = 0; i < w.length - 1; i++) s.add(w[i] + ' ' + w[i + 1]);
  return s;
}
function parecido(A, B) {
  if (!A.size || !B.size) return 0;
  let comun = 0;
  for (const x of A) if (B.has(x)) comun++;
  return (2 * comun) / (A.size + B.size);
}

const VACIAS = new Set('de la el en los las y a que por con del para un una tu te es se su al lo como mas cual 3d animado isometrico paper cutout clasico'.split(' '));

// Cuánto del tema de la pieza aparece en el caption (sin el código "03B ·" ni
// el estilo "(3D)"). Tope 0.7: nunca pesa tanto como un caption idéntico.
function palabrasTema(tema) {
  const t = String(tema || '')
    .replace(/^\w{2,3}\s*[^\w\s]\s*/, '')
    .replace(/\([^)]*\)\s*$/, '');
  return norm(t).split(' ').filter((w) => w.length > 2 && !VACIAS.has(w));
}
function cobertura(pal, palabrasCaption) {
  if (pal.length < 2) return 0;
  return 0.7 * pal.filter((w) => palabrasCaption.has(w)).length / pal.length;
}

function tipoPost(mediaType) {
  return mediaType === 'CAROUSEL_ALBUM' ? 'carrusel' : mediaType === 'IMAGE' ? 'foto' : 'reel';
}
function tipoPieza(formato) {
  return formato === 'Carrusel' ? 'carrusel' : formato === 'Foto con copy' ? 'foto' : 'reel';
}

function minutos(h) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(h || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// Fecha y hora del posteo corridas a un huso (UTC-3 Argentina, UTC-5 Perú).
function enHuso(ms, horas) {
  const d = new Date(ms - horas * 3600 * 1000);
  return { fecha: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

// Hora del posteo en Argentina como "HH:MM" (la que se guarda en la pieza).
export function horaArgentina(timestamp) {
  const t = Date.parse(String(timestamp || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  if (!Number.isFinite(t)) return null;
  const { min } = enHuso(t, 3);
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

function puntaje(c) {
  let p = c.texto;
  if (c.dh !== null) {
    if (c.dh <= 5) p += 0.6;
    else if (c.dh <= 20) p += 0.4;
    else if (c.dh > 90) p -= 0.5;
  }
  return p;
}

// posts: [{ clave, timestamp, media_type, caption }]
// piezas: [{ id, fecha, hora_publicacion, formato, tema, descripcion }] -- solo
//   las planificadas sin link (ni importadas ni en estado IDEA).
// Devuelve [{ clave, pieza_id, puntaje, motivo }].
export function cruzar(posts, piezas) {
  const pares = [];
  // Lo caro (normalizar y partir textos) se hace una vez por posteo y por pieza.
  const pz = piezas.map((p) => ({ ...p, _big: bigramas(p.descripcion), _pal: palabrasTema(p.tema) }));
  for (const post of posts) {
    const big = bigramas(post.caption);
    const palCap = new Set(norm(post.caption).split(' '));
    const t = Date.parse(String(post.timestamp || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    if (!Number.isFinite(t)) continue;
    const ar = enHuso(t, 3), pe = enHuso(t, 5);
    const dias = new Set([ar.fecha, pe.fecha]);
    for (const p of pz) {
      if (!dias.has(p.fecha)) continue;
      if (tipoPieza(p.formato) !== tipoPost(post.media_type)) continue;
      let texto = Math.max(parecido(big, p._big), cobertura(p._pal, palCap));
      if (p.fecha === pe.fecha) texto += 0.2;
      const hm = minutos(p.hora_publicacion);
      // La hora se carga en Argentina (la de Planoly). Probar también la de Perú
      // no sirve: con un reel por hora, 2 h de diferencia caen sobre otro reel.
      const dh = hm === null ? null : Math.abs(hm - ar.min);
      pares.push({ clave: post.clave, pieza: p.id, texto, dh });
    }
  }
  pares.forEach((c) => { c.p = puntaje(c); });
  pares.sort((a, b) => b.p - a.p);

  const porClave = new Map(), porPieza = new Map();
  for (const c of pares) {
    if (!porClave.has(c.clave)) porClave.set(c.clave, []);
    porClave.get(c.clave).push(c);
    if (!porPieza.has(c.pieza)) porPieza.set(c.pieza, []);
    porPieza.get(c.pieza).push(c);
  }
  const usadosPost = new Set(), usadasPieza = new Set(), salida = [];
  const libre = (c) => !usadosPost.has(c.clave) && !usadasPieza.has(c.pieza);

  // Vuelta a vuelta: cada vínculo seguro saca competidores y puede destrabar otro.
  for (let vuelta = 0; vuelta < 10; vuelta++) {
    const antes = salida.length;
    for (const c of pares) {
      if (!libre(c) || c.p < PISO) continue;
      let segunda = 0, rival = 0;
      for (const x of porClave.get(c.clave)) if (x !== c && libre(x) && x.p > segunda) segunda = x.p;
      for (const x of porPieza.get(c.pieza)) if (x !== c && libre(x) && x.p > rival) rival = x.p;
      if (c.p - segunda < MARGEN || c.p - rival < MARGEN) continue;
      usadosPost.add(c.clave); usadasPieza.add(c.pieza);
      salida.push({ clave: c.clave, pieza_id: c.pieza, puntaje: Math.round(c.p * 100) / 100, motivo: c.dh !== null && c.dh <= 20 ? 'hora' : 'texto' });
    }
    if (salida.length === antes) break;
  }

  // Descarte: un posteo con una sola pieza posible que ningún otro posteo
  // pelea. Es la regla vieja ("la única de ese día"), salvo que la hora
  // cargada diga claramente que no es.
  for (let seguir = true; seguir;) {
    seguir = false;
    const porPost = new Map();
    for (const c of pares) {
      if (!libre(c) || (c.dh !== null && c.dh > 90)) continue;
      if (!porPost.has(c.clave)) porPost.set(c.clave, []);
      porPost.get(c.clave).push(c);
    }
    for (const [clave, cands] of porPost) {
      if (cands.length !== 1) continue;
      const pieza = cands[0].pieza;
      const otros = [...porPost.values()].filter((l) => l.some((x) => x.pieza === pieza)).length;
      if (otros !== 1) continue;
      usadosPost.add(clave); usadasPieza.add(pieza);
      salida.push({ clave, pieza_id: pieza, puntaje: Math.round(cands[0].p * 100) / 100, motivo: 'única del día' });
      seguir = true;
      break;
    }
  }
  return salida;
}
