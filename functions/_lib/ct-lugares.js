// El día por día que pidió el cliente -> ciudades donde duerme + excursiones con su día. Funciones puras.
//
// Por qué existe (14/12/2026, pedido de Saul): el cliente escribió "1 city tour, 3 valle sagrado con fin en aguas calientes,
// 4 machu picchu…" y el análisis del chat lo aplastaba a una lista de destinos sin días y en cualquier orden.
// Lo que NO hace: ubicar tours escritos como destino cuando no hay día por día (eso es ubicarDestinos, en ct-armado.js).

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const misma = (a, b) => norm(a) === norm(b);
export const hoyLima = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);

export const AGUAS_CALIENTES = 'Aguas Calientes';
export const esAguasCalientes = (c) => /^(aguas calientes|machu ?picchu pueblo)$/.test(norm(c));

// Desde qué ciudad se hace cada excursión y con qué nombre buscarla en el tarifario. La primera que coincide gana.
const soloPalabras = (t, set) => t.split(' ').every((w) => set.has(w));
const MARAS = new Set(['maras', 'moray', 'salineras', 'salinas', 'y', 'de', 'tour', 'full', 'day']);
const conCuatri = (t) => /\b(cuatri ?motos?|atv)\b/.test(t);
const EXCURSIONES = [
  { re: (t) => /\bvalle sagrado\b/.test(t) && /\bmachu ?picchu\b/.test(t), base: 'Cusco', nombre: () => 'Valle Sagrado Machu Picchu 2D 1N' },
  { re: (t) => /\bvalle sagrado\b/.test(t), base: 'Cusco', nombre: (t) => (conCuatri(t) ? 'Cuatrimotos Valle Sagrado' : /\b(maras|moray)\b/.test(t) ? 'Valle Sagrado Maras Moray' : 'Valle Sagrado') },
  { re: (t) => conCuatri(t) && /\b(maras|moray)\b/.test(t), base: 'Cusco', nombre: () => 'Cuatrimotos Maras Moray' },
  { re: (t) => /\b(maras|moray)\b/.test(t) && soloPalabras(t, MARAS), base: 'Cusco', nombre: () => 'Valle Sagrado Maras Moray' },
  { re: (t) => /\bsalkantay\b/.test(t), base: 'Cusco', nombre: () => 'Salkantay' },
  { re: (t) => /\bchoquequirao\b/.test(t), base: 'Cusco', nombre: () => 'Choquequirao' },
  { re: (t) => /\b(camino in[ck]a|inka trail|inca trail)\b/.test(t), base: 'Cusco', nombre: () => 'Inka Trail' },
  { re: (t) => /\bin[ck]a jungle\b/.test(t), base: 'Cusco', nombre: () => 'Inka Jungle' },
  { re: (t) => /\blares\b/.test(t), base: 'Cusco', nombre: () => 'Lares' },
  { re: (t) => /\bausangate\b/.test(t), base: 'Cusco', nombre: () => 'Ausangate' },
  { re: (t) => /\b(machu ?picchu|machupichu|mapi|huayna ?picchu)\b/.test(t), base: 'Cusco', nombre: () => 'Machu Picchu' },
  { re: (t) => /\bhumantay\b/.test(t), base: 'Cusco', nombre: () => 'Laguna Humantay' },
  { re: (t) => /\b(vinicunca|rainbow mountain|siete colores|7 colores|montanas? (de )?(los )?((7|siete) )?colores)\b/.test(t), base: 'Cusco', nombre: (t) => (conCuatri(t) ? 'Cuatrimotos Montaña de Colores' : 'Montaña de Colores') },
  { re: (t) => /\bpalc+oyo\b/.test(t), base: 'Cusco', nombre: () => 'Palccoyo' },
  { re: (t) => /\bcolca\b/.test(t), base: 'Arequipa', nombre: () => 'Cañón del Colca' },
  { re: (t) => /\b(titicaca|uros|taquile|amantani)\b/.test(t) && !/\bpuno\b/.test(t), base: 'Puno', nombre: () => 'Titicaca' },
  { re: (t) => /\blineas de nazca\b/.test(t), base: 'Nazca', nombre: () => 'Líneas de Nazca' },
  { re: (t) => /\bballestas\b/.test(t), base: 'Paracas', nombre: () => 'Ballestas' },
  { re: (t) => /\btambopata\b/.test(t), base: 'Puerto Maldonado', nombre: () => 'Tambopata' },
  { re: (t) => /\bcity tour\b/.test(t), base: null, nombre: (t) => (/\blima\b/.test(t) ? 'City Tour Lima' : /\bcusco\b/.test(t) ? 'City Tour Cusco' : 'City Tour') },
];

// "Valle Sagrado + Maras Moray (día 3)" -> { texto: 'Valle Sagrado + Maras Moray', dia: 3 }
export function leerExcursion(s) {
  const m = String(s ?? '').match(/^(.*?)\s*\(\s*d[ií]a\s*(\d{1,2})\s*\)\s*$/i);
  return m ? { texto: m[1].trim(), dia: Number(m[2]) || null } : { texto: String(s ?? '').trim(), dia: null };
}
export const escribirExcursion = (texto, dia) => `${String(texto).replace(/\s*[,;\n]+\s*/g, ' + ').slice(0, dia ? 70 : 80).trim()}${dia ? ` (día ${dia})` : ''}`;

// La excursión que reconoce ese texto: { nombre, base } o null.
export function excursionDe(texto) {
  const t = norm(String(texto ?? '').replace(/^\s*otro\s*:\s*/i, ''));
  if (!t) return null;
  const e = EXCURSIONES.find((x) => x.re(t));
  return e ? { nombre: e.nombre(t), base: e.base } : null;
}
const linda = (c) => { const s = String(c ?? '').replace(/^\s*otro\s*:\s*/i, '').replace(/\s+/g, ' ').trim(); return s.length > 3 && s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase()) : s; };

// itinerario = [{ dia, actividad, duerme_en|null }] (lo lee la IA del chat; acá se valida y se ordena). destinos = nombres sueltos.
// -> { destinos: [{ciudad, noches}], excursiones: ['City Tour Cusco (día 1)', …] } o null si el día por día no alcanza para armar la ruta.
export function rutaDeItinerario({ itinerario = [], destinos = [], dias = null } = {}) {
  const n = Number(dias) || 0;
  const filas = (Array.isArray(itinerario) ? itinerario : [])
    .map((x) => ({ dia: Number(x && x.dia), actividad: String((x && x.actividad) || '').replace(/\s+/g, ' ').trim(), duerme: linda(x && x.duerme_en) }))
    .filter((x) => Number.isInteger(x.dia) && x.dia >= 1 && x.dia <= 90 && x.actividad)
    .sort((a, b) => a.dia - b.dia);
  if (filas.length < 2 || (n && filas.some((x) => x.dia > n))) return null;
  const total = n || filas[filas.length - 1].dia;
  const deFila = (x) => excursionDe(x.actividad);
  // "Otro: Mountain View en Maras" es algo que hace un día, no una ciudad por la que haya que pasar.
  const textos = filas.map((x) => ` ${norm(x.actividad)} `);
  const esActividad = (c) => /^\s*otro\s*:/i.test(c) && textos.some((t) => norm(linda(c)).split(' ').some((w) => w.length > 3 && t.includes(` ${w} `)));
  const ciudadesDichas = destinos.filter((c) => c && !excursionDe(c) && !esActividad(c)).map(linda);
  const primera = ciudadesDichas[0] || filas.map((x) => deFila(x)?.base).find(Boolean) || null;
  if (!primera) return null;

  // Dónde duerme cada noche: lo que dijo; si no, la base de lo que hace ese día; si no, donde venía.
  const tramos = [];
  const duermeDia = [];   // ciudad de cada día, para nombrar el City Tour
  let venia = primera;
  for (let d = 1; d < Math.max(2, total); d++) {
    const x = filas.filter((y) => y.dia === d);
    const dicho = x.map((y) => y.duerme).find(Boolean);
    const eDicho = dicho ? excursionDe(dicho) : null;
    // "Duerme en Machu Picchu" es Aguas Calientes; cualquier otra excursión, su ciudad base.
    const ciudad = dicho ? (eDicho ? (eDicho.nombre === 'Machu Picchu' ? AGUAS_CALIENTES : eDicho.base || venia) : dicho) : x.map((y) => deFila(y)?.base).find(Boolean) || venia;
    const t = tramos[tramos.length - 1];
    if (t && misma(t.ciudad, ciudad)) t.noches += 1; else tramos.push({ ciudad, noches: 1 });
    duermeDia[d] = ciudad;
    venia = esAguasCalientes(ciudad) ? 'Cusco' : ciudad;   // de Aguas Calientes se vuelve a Cusco aunque no lo diga
  }
  // Contó solo una parte del viaje (hay ciudades pedidas por las que el día por día no pasa): no alcanza.
  if (ciudadesDichas.some((c) => !esAguasCalientes(c) && !tramos.some((t) => misma(t.ciudad, c)))) return null;

  const excursiones = filas.filter((x) => !/^(d[ií]a )?libre\b|^(llegada|salida|regreso|vuelta|vuelo)\b/i.test(x.actividad)).map((x) => {
    const e = deFila(x);
    return escribirExcursion(e ? (e.nombre === 'City Tour' ? `City Tour ${duermeDia[x.dia] || venia}` : e.nombre) : x.actividad, x.dia);
  });
  return { destinos: tramos, excursiones: [...new Set(excursiones)] };
}

// "13 de enero" leído un 14 de diciembre es el enero que viene: un viaje nuevo nunca empieza en el pasado.
export function proximaFecha(iso, hoy = hoyLima()) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})(-\d{2})?/);
  if (!m) return { fecha: iso || null, anios: 0 };
  const largo = m[0].length;
  let anios = 0, f = m[0];
  while (f < hoy.slice(0, largo) && anios < 20) { anios++; f = `${Number(m[1]) + anios}-${m[2]}${m[3] || ''}`; }
  return { fecha: f, anios };
}
// La vuelta que corresponde a una salida corregida: el mismo día y mes, el primero que cae después (el modelo puede traer cada año distinto).
export const vueltaDespues = (desde, hasta) => {
  if (!desde || !hasta) return hasta;
  const f = String(hasta).replace(/^\d{4}/, desde.slice(0, 4));
  return f < desde.slice(0, f.length) ? f.replace(/^\d{4}/, (y) => String(Number(y) + 1)) : f;
};

// Corta la ciudad base para dormir una noche en Aguas Calientes: [Cusco 5], día 3 -> [Cusco 2, Aguas Calientes 1, Cusco 2].
export function conNocheEnAguasCalientes(destinos, dia) {
  const out = []; let desde = 1, hecho = false;
  for (const d of destinos) {
    const hasta = desde + d.noches;
    if (!hecho && dia >= desde && dia < hasta) {
      if (dia > desde) out.push({ ciudad: d.ciudad, noches: dia - desde });
      out.push({ ciudad: AGUAS_CALIENTES, noches: 1 });
      if (hasta - dia - 1 > 0) out.push({ ciudad: d.ciudad, noches: hasta - dia - 1 });
      hecho = true;
    } else out.push({ ...d });
    desde = hasta;
  }
  return out;
}
