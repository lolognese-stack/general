// Lugares de la propuesta: su foto fija, su punto en el mapa y el mapa del recorrido. Funciones puras, sin base.
//
// REGLA de las fotos: la foto de un lugar conocido sale SIEMPRE de este banco (p-assets/fotos/<id>-<n>.webp), nunca de la
// ficha de la web ni de la IA. Cada una la miró una persona o Claude antes de entrar (crm/banco-fotos/fuentes.mjs). Las
// fichas tienen fotos mal puestas y, cuando faltaba una, salía Puno en Machu Picchu (propuesta de Saul, 14/12/2026).
// Para sumar un lugar: fotos en fuentes.mjs, correr generar.mjs y agregar la fila acá (crm/probar-mapa.mjs controla que existan).
//
// Cada LUGAR que se visita (no una ciudad, no un traslado) tiene sus fotos, y el cronograma de cada día pone la de cada paso
// que lo nombra. Los nombres que significan otra cosa según la ciudad ("Plaza de Armas") se resuelven con el contexto del día
// (lugaresDe(texto, ctx)): `solo` = el lugar vale únicamente en esas ciudades; `amb` = [palabras ambiguas, ciudades donde valen].
// Un archivo del banco NO se reemplaza nunca (las propuestas publicadas lo tienen en su dirección): las fotos nuevas van al final.

export const BASE_FOTOS = 'https://crm-plantilla.pages.dev/p-assets/fotos';
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// tipo: ciudad (se duerme) · lugar (se visita: es una parada) · detalle (solo da fotos).  de: forma parte de otro lugar.
// n: cuántas fotos tiene en el banco.  ll: [longitud, latitud].
const L = (id, nombre, tipo, n, ll, re, texto = '', extra = {}) => ({ id, nombre, tipo, n, ll, re, texto, ...extra });
export const LUGARES = [
  L('cusco', 'Cusco', 'ciudad', 10, [-71.978, -13.517], /\bcus[cq]o\b|\bcuzco\b/, 'La antigua capital inca, con calles de piedra y una plaza que se vive de día y de noche.', { amb: [/\bplaza de armas\b/, /\b(cus[cq]o|cuzco|valle sagrado|urubamba|ollanta\w*|aguas calientes|machu\w*|pisa[cq]|chinchero|maras|moray|sa[cq]say\w*)\b/] }),
  L('sacsayhuaman', 'Sacsayhuamán', 'detalle', 4, null, /\bsa[ck]say ?huaman\b/),
  L('catedral-cusco', 'Iglesias del Cusco', 'detalle', 1, null, /\bcircuito religioso\b/),
  L('san-pedro', 'Mercado de San Pedro', 'detalle', 1, null, /\bmercado (central )?(de )?san pedro\b/),
  L('valle-sagrado', 'Valle Sagrado', 'lugar', 2, [-72.116, -13.305], /\bvalle sagrado\b|\burubamba\b/, 'Pueblos, andenes y salineras junto al río Urubamba, entre montañas.'),
  L('chinchero', 'Chinchero', 'lugar', 1, [-72.048, -13.392], /\bchinchero\b/, 'Pueblo de tejedoras, con un complejo inca y colonial.', { de: 'valle-sagrado' }),
  L('moray', 'Moray', 'lugar', 3, [-72.197, -13.33], /\bmoray\b/, 'Las terrazas circulares que los incas usaban para cultivar.', { de: 'valle-sagrado' }),
  L('maras', 'Maras', 'lugar', 4, [-72.155, -13.303], /\bmaras\b|\bsaliner?as de maras\b|\bsalineras\b/, 'Las salineras: cientos de pozas blancas en la ladera.', { de: 'valle-sagrado' }),
  L('ollantaytambo', 'Ollantaytambo', 'lugar', 4, [-72.263, -13.258], /\bollanta(ytambo)?\b/, 'Fortaleza y pueblo inca que sigue habitado. De aquí sale el tren.', { de: 'valle-sagrado' }),
  L('pisac', 'Pisac', 'lugar', 1, [-71.848, -13.407], /\bpisa[cq]\b/, 'Recinto inca en lo alto del valle y mercado de artesanía.', { de: 'valle-sagrado' }),
  L('machu-picchu', 'Machu Picchu', 'lugar', 10, [-72.545, -13.163], /\bmachu ?pic+hu\b|\bciudadela\b|\bmapi\b|\bhuayna ?picchu\b/, 'La ciudad inca entre montañas y nubes. El motivo de casi todos los viajes a Perú.'),
  L('aguas-calientes', 'Aguas Calientes', 'ciudad', 3, [-72.525, -13.155], /\baguas calientes\b|\bmachu ?picchu pueblo\b/, 'El pueblo al pie de Machu Picchu.'),
  L('tren', 'Tren', 'detalle', 3, null, /\btren(es)?\b/),
  // El vagón Vistadome Observatory de PeruRail (balcón abierto): foto que mandó Lorenzo para el #40 (21/12/2026). Un paso que lo
  // nombra lleva su foto en vez de la del tren común.
  L('vistadome-observatory', 'Vistadome Observatory', 'detalle', 1, null, /\bvistadome observatory\b/, '', { de: 'tren' }),
  // El bus de subida (Consettur, de Aguas Calientes a la ciudadela): solo da foto en el camino a Machu Picchu (ct-fotos.js, 17/12/2026).
  L('bus-machu-picchu', 'Bus a Machu Picchu', 'detalle', 3, null, /\bbus(es)? (de (subida|bajada)|a (la )?(ciudadela|machu ?pic+hu)|hacia (la )?(ciudadela|machu ?pic+hu))\b|\bconsettur\b|\b(subida|bajada|ascenso|descenso) en bus\b/, '', { de: 'machu-picchu' }),
  L('cachiccata', 'Cachiccata', 'lugar', 1, [-72.3, -13.29], /\bcachic+ata\b|\binti ?punku\b/, 'Las canteras incas y la Puerta del Sol, con los nevados enfrente.'),
  L('inka-jungle', 'Inka Jungle', 'lugar', 2, [-72.6, -13.1], /\bin[ck]a jungle\b|\bhidroelectrica\b/, 'Bicicleta, selva y vías de tren hasta Machu Picchu.'),
  L('camino-inka', 'Camino Inka', 'lugar', 1, [-72.45, -13.23], /\bcamino in[ck]a\b|\bin[ck]a trail\b/, 'El sendero de piedra original que llega a Machu Picchu.'),
  L('salkantay', 'Salkantay', 'lugar', 3, [-72.545, -13.335], /\bsal[ck]antay\b/, 'El paso de montaña al pie de un nevado de más de 6.000 metros.'),
  L('humantay', 'Laguna Humantay', 'lugar', 5, [-72.585, -13.353], /\bhumantay\b/, 'Laguna turquesa al pie del glaciar, a 4.200 metros.'),
  L('choquequirao', 'Choquequirao', 'lugar', 2, [-72.874, -13.394], /\bchoquequirao\b/, 'La hermana de Machu Picchu, a la que solo se llega caminando.'),
  L('montana-colores', 'Montaña de Colores', 'lugar', 3, [-71.303, -13.87], /\bmontanas? (de )?(los )?((7|siete) )?colores\b|\bvinicunca\b|\b(7|siete) colores\b/, 'Vinicunca: franjas de minerales de colores, a más de 5.000 metros.'),
  L('valle-rojo', 'Valle Rojo', 'lugar', 2, null, /\bvalle rojo\b/, 'Montañas rojas junto a la Montaña de Colores.', { de: 'montana-colores' }),
  L('cuatrimotos', 'Cuatrimotos', 'detalle', 1, null, /\bcuatri ?motos?\b|\batv\b/),
  L('cabalgata', 'Cabalgata', 'detalle', 2, null, /\bcabalgatas?\b|\ba caballo\b|\bcaballos?\b/),
  L('palccoyo', 'Palccoyo', 'lugar', 2, [-71.36, -13.96], /\bpalc+oyo\b/, 'Tres montañas de colores con una caminata corta.'),
  L('quelccaya', 'Glaciar de Quelccaya', 'lugar', 3, [-70.82, -13.93], /\bquelc{1,2}a(y|ll)a\b/, 'Uno de los glaciares tropicales más grandes del mundo, a unos 5.000 metros.'),
  L('ausangate', 'Ausangate', 'lugar', 3, [-71.231, -13.789], /\bausangate\b/, 'El nevado más alto del Cusco, con lagunas y alpacas.'),
  L('siete-lagunas', 'Siete Lagunas', 'lugar', 2, [-71.24, -13.72], /\b(0?7|siete) lagunas\b|\bpacchanta\b/, 'Lagunas de distintos colores frente al Ausangate.'),
  L('huchuy-qosqo', 'Huchuy Qosqo', 'lugar', 2, [-71.935, -13.372], /\bhuchuy ?qos?qo\b/, 'Andenes y recintos incas sobre el Valle Sagrado.'),
  L('waqrapukara', 'Waqrapukara', 'lugar', 1, [-71.635, -13.975], /\bwa[qc]ra ?pu[ck]ara\b/, 'La fortaleza de los cuernos, sobre el cañón del Apurímac.'),
  L('pallay-punchu', 'Pallay Punchu', 'lugar', 1, [-71.15, -14.49], /\bpallay ?punchu\b/, 'Una montaña filosa de colores que parece un poncho.'),
  L('queswachaca', 'Puente Queswachaca', 'lugar', 1, [-71.484, -14.381], /\bq?ueswachaca\b/, 'El último puente inca de ichu, que se teje de nuevo cada año.'),
  L('pucara', 'Pucará', 'detalle', 2, null, /\bpucara\b/),
  L('abra-la-raya', 'Abra La Raya', 'detalle', 3, null, /\babra la raya\b|\bla raya\b/),
  L('raqchi', 'Raqchi', 'detalle', 2, null, /\braqchi\b/),
  L('andahuaylillas', 'Andahuaylillas', 'detalle', 2, null, /\bandahuaylillas\b/),
  L('qoricancha', 'Qoricancha', 'detalle', 2, null, /\b(qori|kori|cori)cancha\b/, '', { de: 'cusco' }),
  L('qenqo', 'Qenqo', 'detalle', 2, null, /\bq ?enqo\b|\bkenko\b/, '', { de: 'cusco' }),
  L('tambomachay', 'Tambomachay', 'detalle', 2, null, /\btambomachay\b/, '', { de: 'cusco' }),
  L('puka-pukara', 'Puka Pukara', 'detalle', 1, null, /\bpu[ck]a ?pu[ck]ara\b/, '', { de: 'cusco' }),
  L('cristo-blanco', 'Cristo Blanco', 'detalle', 2, null, /\bcristo blanco\b/, '', { de: 'cusco' }),
  L('valle-sur', 'Valle Sur', 'lugar', 1, [-71.714, -13.617], /\bvalle sur\b|\bpi(k|qu)il+a[cq]ta\b|\btipon\b/, 'Tipón, Pikillacta y Andahuaylillas, camino al sur.'),
  L('cocalmayo', 'Cocalmayo', 'lugar', 1, [-72.6, -13.12], /\bcocalmayo\b/, 'Aguas termales entre montañas de selva alta.'),
  L('lares', 'Lares', 'lugar', 2, [-72.045, -13.105], /\blares\b/, 'Comunidades, llamas y aguas termales.'),
  L('lima', 'Lima', 'ciudad', 9, [-77.03, -12.08], /\blima\b|\bmiraflores\b|\bbarranco\b/, 'La capital: centro histórico, acantilados sobre el Pacífico y la mejor cocina del continente.'),
  // Lima: lo que se visita en el city tour (solo dan fotos; "Plaza de Armas" es la de Lima únicamente con Lima como contexto).
  L('plaza-armas-lima', 'Plaza de Armas de Lima', 'detalle', 3, null, /\bplaza (de armas|mayor)\b/, '', { de: 'lima', solo: /\b(lima|miraflores|barranco|callao|san isidro)\b/ }),
  L('huaca-pucllana', 'Huaca Pucllana', 'detalle', 3, null, /\bpu[ck]llana\b/, '', { de: 'lima' }),
  L('parque-muralla', 'Parque de la Muralla', 'detalle', 2, null, /\bparque de la muralla\b|\bmuralla de lima\b/, '', { de: 'lima' }),
  L('san-francisco-lima', 'San Francisco y sus catacumbas', 'detalle', 3, null, /\bconvento (de )?san francisco\b|\bbasilica (y convento )?de san francisco\b|\bcatacumbas\b/, '', { de: 'lima' }),
  L('museo-bcr', 'Museo del Banco Central de Reserva', 'detalle', 2, null, /\bbanco central de reserva\b|\bmucen\b|\bmuseo central\b/, '', { de: 'lima' }),
  L('el-olivar', 'Parque El Olivar', 'detalle', 3, null, /\bel olivar\b/, '', { de: 'lima' }),
  L('parque-amor', 'Parque del Amor', 'detalle', 2, null, /\bparque del amor\b/, '', { de: 'lima' }),
  L('gastronomia', 'Cocina peruana', 'detalle', 2, null, /\bgastronom\w+|\bculinari\w+|\bceviche\b/),
  L('paracas', 'Paracas', 'ciudad', 4, [-76.25, -13.834], /\bparacas\b|\bballestas\b/, 'Desierto y mar: lobos marinos y arcos de roca en las Islas Ballestas.'),
  L('candelabro', 'El Candelabro', 'detalle', 3, null, /\bcandelabro\b/, '', { de: 'paracas' }),
  L('ballestas', 'Islas Ballestas', 'detalle', 4, null, /\bballestas\b/, '', { de: 'paracas' }),
  L('lobos-marinos', 'Lobos marinos', 'detalle', 3, null, /\blobos? (de mar|marinos?)\b|\bleones? marinos?\b/, '', { de: 'paracas' }),
  L('pinguino-humboldt', 'Pingüino de Humboldt', 'detalle', 3, null, /\bpinguinos?\b/, '', { de: 'paracas' }),
  L('el-chaco', 'El Chaco', 'detalle', 2, null, /\bel chaco\b/, '', { de: 'paracas' }),
  L('huacachina', 'Ica y Huacachina', 'ciudad', 4, [-75.763, -14.0875], /\bhuacachina\b|\bica\b/, 'Un oasis entre dunas gigantes, con buggies y atardeceres.'),
  L('laguna-huacachina', 'Laguna de Huacachina', 'detalle', 2, null, /\blaguna de huacachina\b/, '', { de: 'huacachina' }),
  L('dunas-huacachina', 'Dunas de Huacachina', 'detalle', 2, null, /\btubulares?\b|\bsandboard\b|\bbuggies?\b|\bdunas?\b/, '', { de: 'huacachina' }),
  L('nazca', 'Nazca', 'ciudad', 3, [-74.94, -14.83], /\bnazca\b/, 'Las líneas y figuras que solo se entienden desde el aire.'),
  L('arequipa', 'Arequipa', 'ciudad', 4, [-71.537, -16.399], /\barequipa\b/, 'La ciudad blanca, con el volcán Misti de fondo.'),
  L('yanahuara', 'Mirador de Yanahuara', 'detalle', 3, null, /\byanahuara\b/, '', { de: 'arequipa' }),
  L('molino-sabandia', 'Molino de Sabandía', 'detalle', 1, null, /\bsabandia\b/, '', { de: 'arequipa' }),
  L('mansion-fundador', 'Mansión del Fundador', 'detalle', 2, null, /\bmansion del fundador\b/, '', { de: 'arequipa' }),
  L('colca', 'Cañón del Colca', 'lugar', 3, [-71.9, -15.61], /\bcolca\b/, 'Uno de los cañones más profundos del mundo y el vuelo del cóndor.'),
  L('salinas-arequipa', 'Salinas y Aguada Blanca', 'lugar', 2, [-71.1, -16.3], /\baguada blanca\b/, 'Vicuñas y lagunas en la altura de Arequipa.'),
  L('chivay', 'Chivay', 'detalle', 2, null, /\bchivay\b/, '', { de: 'colca', pueblo: true }),   // pueblo: se muestra aunque el paso sea el desayuno ahí
  L('cruz-condor', 'Cruz del Cóndor', 'detalle', 3, null, /\bcruz del condor\b|\bcondores?\b/, '', { de: 'colca' }),
  L('maca-yanque', 'Maca y Yanque', 'detalle', 2, null, /\bmaca\b|\byanque\b|\bpueblos del valle\b/, '', { de: 'colca' }),
  L('mirador-volcanes', 'Mirador de los Volcanes', 'detalle', 1, null, /\bmirador de los volcanes\b|\bpatapampa\b/, '', { de: 'colca' }),
  L('puno', 'Puno', 'ciudad', 6, [-70.02, -15.84], /\bpuno\b/, 'La puerta del lago Titicaca.'),
  L('titicaca', 'Lago Titicaca', 'lugar', 0, [-69.75, -15.72], /\btiticaca\b|\buros\b|\btaquile\b|\bamantani\b/, 'Islas flotantes de totora y comunidades en el lago navegable más alto del mundo.', { fotosDe: ['uros', 'taquile', 'amantani'] }),
  L('uros', 'Islas de los Uros', 'detalle', 5, null, /\buros\b/),
  L('taquile', 'Taquile', 'detalle', 4, null, /\btaquile\b/),
  L('taquile-plaza', 'Plaza de Taquile', 'detalle', 2, null, /\bplaza\b[^.]*\btaquile\b/, '', { de: 'taquile' }),
  L('amantani', 'Amantaní', 'detalle', 3, null, /\bamantani\b|\bpachatata\b|\bpachamama\b/),
  L('sillustani', 'Sillustani', 'lugar', 2, [-70.16, -15.72], /\bsillustani\b/, 'Torres funerarias junto a la laguna Umayo.'),
  L('tambopata', 'Puerto Maldonado', 'ciudad', 4, [-69.19, -12.6], /\btambopata\b|\bpuerto maldonado\b|\bsandoval\b/, 'La selva: guacamayos, caimanes y lagos en la reserva de Tambopata.'),
  L('iquitos', 'Iquitos', 'ciudad', 3, [-73.25, -3.75], /\biquitos\b|\bamazonas\b/, 'El río Amazonas, delfines rosados y noches de selva.'),
  L('mancora', 'Máncora', 'ciudad', 3, [-81.05, -4.1], /\bmancora\b/, 'Playas de agua cálida, tortugas y ballenas en temporada.'),
  L('trujillo', 'Trujillo', 'ciudad', 3, [-79.03, -8.11], /\btrujillo\b|\bchan chan\b|\bhuanchaco\b/, 'Chan Chan, huacas mochicas y caballitos de totora.'),
  L('cajamarca', 'Cajamarca', 'ciudad', 1, [-78.5, -7.16], /\bcajamarca\b/, 'Ciudad colonial entre montañas verdes.'),
  L('ayacucho', 'Ayacucho', 'ciudad', 1, [-74.22, -13.16], /\bayacucho\b/, 'Iglesias, artesanía y aguas turquesas.'),
  L('huayhuash', 'Huayhuash', 'lugar', 4, [-76.9, -10.25], /\bhuayhuash\b/, 'Una de las cordilleras más lindas del mundo para caminar.'),
  L('huaraz', 'Huaraz', 'ciudad', 2, [-77.53, -9.53], /\bhuaraz\b|\bpastoruri\b/, 'La Cordillera Blanca: nevados y lagunas.'),
  L('tarapoto', 'Tarapoto', 'ciudad', 1, [-76.36, -6.49], /\btarapoto\b/, 'Cataratas y selva alta.'),
  L('uyuni', 'Salar de Uyuni', 'ciudad', 2, [-67.6, -20.2], /\buyuni\b/, 'El desierto de sal más grande del mundo, en Bolivia.'),
  // Sin fotos verificadas: van en el mapa y la foto la pone la ficha.
  L('huancayo', 'Huancayo', 'ciudad', 0, [-75.2, -12.07], /\bhuancayo\b/), L('tacna', 'Tacna', 'ciudad', 0, [-70.25, -18.01], /\btacna\b/),
  L('piura', 'Piura', 'ciudad', 0, [-80.63, -5.19], /\bpiura\b/), L('pucallpa', 'Pucallpa', 'ciudad', 0, [-74.55, -8.38], /\bpucallpa\b/),
  L('oxapampa', 'Oxapampa', 'ciudad', 0, [-75.4, -10.57], /\boxapampa\b/),
];
const POR_ID = new Map(LUGARES.map((x) => [x.id, x]));
export const lugar = (id) => POR_ID.get(id) || null;

// Fotos de los hoteles con los que trabaja la agencia (p-assets/hoteles/<id>-<n>.webp, las pasó Lorenzo). Mismo criterio
// que los lugares: fijas, nunca de la web. Para sumar uno: las fotos en esa carpeta y una fila acá.
const HOTELES = [
  { id: 'luz-garden', re: /\bluz garden\b/, n: 4 },   // Aguas Calientes (15/12/2026)
  { id: 'auri', re: /\bauri\b/, n: 4 },   // Cusco, boutique (15/12/2026)
  { id: 'polo-san-sebastian', re: /\bpolo san sebastian\b/, n: 4 },   // Cusco (15/12/2026)
  { id: 'vista-machupicchu', re: /\bvista machu ?picchu\b/, n: 4 },   // Aguas Calientes (15/12/2026)
  { id: 'el-tambo-2', re: /\bel tambo (2|ii)\b/, n: 6 },   // Lima, Miraflores (21/12/2026)
];
export const fotosHotel = (nombre) => {
  const h = HOTELES.find((x) => x.re.test(norm(nombre)));
  return h ? Array.from({ length: h.n }, (_, i) => `${BASE_FOTOS.replace(/\/fotos$/, '/hoteles')}/${h.id}-${i + 1}.webp`) : [];
};

// Fotos del banco de un lugar, la más reconocible primero.
export const fotosDe = (id) => {
  const x = lugar(id);
  if (!x) return [];
  if (x.fotosDe) { const g = x.fotosDe.map(fotosDe); return Array.from({ length: Math.max(...g.map((y) => y.length)) }, (_, i) => g.map((y) => y[i])).flat().filter(Boolean); }
  return Array.from({ length: x.n }, (_, i) => `${BASE_FOTOS}/${id}-${i + 1}.webp`);
};

// Lugares que nombra un texto, en el orden en que aparecen. ctx = las ciudades del día (texto): con él, "Plaza de Armas" es
// la de Lima en un día de Lima y la del Cusco en uno del Cusco. Sin ctx no se descarta nada por contexto (salvo `solo`, que
// necesita nombrar su ciudad en el propio texto).
export function lugaresDe(texto, ctx) {
  const t = norm(texto), c = ctx == null ? null : `${norm(ctx)} ${t}`, out = [];
  for (const x of LUGARES) {
    let m = t.match(x.re);
    if (x.solo && !x.solo.test(c ?? t)) continue;
    if (!m && x.amb && (c === null || x.amb[1].test(c))) m = t.match(x.amb[0]);
    if (m) out.push({ x, i: m.index, len: m[0].length });
  }
  return out.sort((a, b) => a.i - b.i || (a.x.tipo === 'ciudad') - (b.x.tipo === 'ciudad') || b.len - a.len).map((y) => y.x);
}
// El lugar que ES ese nombre ("Cusco", "Aguas Calientes", "Valle Sagrado"): no alcanza con que lo mencione.
export const lugarDeCiudad = (nombre) => {
  const t = norm(nombre), c = lugaresDe(nombre).filter((x) => x.tipo !== 'detalle');
  return c.find((x) => norm(x.nombre) === t) || c.find((x) => x.tipo === 'ciudad') || c[0] || null;
};

// Paradas de una actividad: lo que se visita. parte/de = día k de una actividad de varios días.
export function paradasDeActividad(nombre, { parte = 1, de = 1 } = {}) {
  const xs = lugaresDe(nombre), ids = new Set(xs.map((x) => x.id));
  if (de === 2 && ids.has('machu-picchu')) return parte === 2 ? ['machu-picchu'] : [ids.has('valle-sagrado') ? 'valle-sagrado' : 'aguas-calientes'];
  // "Maras Moray" es una sola salida: la parada es Maras y Moray queda como punto del camino.
  const visita = xs.filter((x) => x.tipo === 'lugar' && !(x.de && ids.has(x.de)) && !(x.id === 'moray' && ids.has('maras')));
  return (visita.length ? visita : xs.filter((x) => x.tipo === 'ciudad').slice(0, 1)).map((x) => x.id);
}

// Propuestas ya publicadas: donde quedó la foto de respaldo vieja (Puno) en otro lugar, va la de su lugar.
export const fotoSegura = (foto, ...nombres) => {
  if (!/puno1-1024x445/.test(foto || '')) return foto;
  const x = nombres.flatMap((n) => lugaresDe(n)).find((y) => fotosDe(y.id).length);
  return !x || x.id === 'puno' || x.id === 'titicaca' || x.id === 'sillustani' ? foto : fotosDe(x.id === 'aguas-calientes' ? 'machu-picchu' : x.id)[0];
};

// ---------- mapa ----------
const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const marco = (lon, lat, w) => ({ lon, lat, w, h: Math.round((w * (merc(lat[1]) - merc(lat[0]))) / (((lon[1] - lon[0]) * Math.PI) / 180)) });
// Si cambian, hay que volver a generar los fondos (crm/banco-fotos/generar-relieve.mjs).
export const MARCOS = { cusco: marco([-73.3, -70.7], [-14.75, -12.65], 1300), peru: marco([-82.4, -66.4], [-21.4, 0.6], 1400) };
export const proyectar = (m, lon, lat) => ({ x: ((lon - m.lon[0]) / (m.lon[1] - m.lon[0])) * m.w, y: ((merc(m.lat[1]) - merc(lat)) / (merc(m.lat[1]) - merc(m.lat[0]))) * m.h });
const enMarco = (m, ll) => ll && ll[0] > m.lon[0] + 0.05 && ll[0] < m.lon[1] - 0.05 && ll[1] > m.lat[0] + 0.05 && ll[1] < m.lat[1] - 0.05;

// Cada día de la propuesta con sus paradas. Las propuestas viejas no guardan `lugares`: se deducen del servicio y del título.
function diasDelMapa(d) {
  const dias = (Array.isArray(d.flujo) ? d.flujo : []).filter((x) => x && x.t === 'dia');
  const noches = (d.ciudades || []).flatMap((c) => Array(Math.max(0, Number(c.noches) || 0)).fill(c.nombre));
  return dias.map((x, i) => {
    const duerme = x.duerme_en !== undefined ? x.duerme_en : noches[i] || '';
    const empieza = x.empieza_en || (i ? noches[i - 1] : noches[0]) || duerme;
    const lugares = Array.isArray(x.lugares) ? x.lugares : (() => { const m = String(x.lugar || '').match(/d[ií]a (\d+) de (\d+)/i), a = paradasDeActividad(x.lugar || '', m ? { parte: Number(m[1]), de: Number(m[2]) } : {}); return a.length && lugar(a[0]).tipo === 'lugar' ? a : paradasDeActividad(x.titulo || '').filter((id) => lugar(id).tipo === 'lugar'); })();
    return { dia: Number(x.dia), lugares, ruta: Array.isArray(x.ruta) ? x.ruta : lugares, empieza: lugarDeCiudad(empieza), duerme: lugarDeCiudad(duerme), empiezaNombre: empieza, duermeNombre: duerme };
  });
}

// Destinos del viaje en el orden en que se conocen: [{ id, nombre, ll, texto, dias, estadias: [{noches, hotel, ciudad}] }]
export function paradasDe(d) {
  const dias = diasDelMapa(d), out = [];
  const conMP = dias.some((x) => x.lugares.includes('machu-picchu'));
  const idDe = (x) => (x && x.id === 'aguas-calientes' && conMP ? lugar('machu-picchu') : x);   // a Aguas Calientes se va por Machu Picchu: es la misma parada
  const sumar = (x, dia, nombre) => {
    if (!x && !nombre) return null;
    const id = x ? x.id : norm(nombre);
    let p = out.find((y) => y.id === id);
    if (!p) { p = { id, nombre: x ? x.nombre : nombre, ll: x ? x.ll : null, texto: x ? x.texto : '', dias: [], estadias: [] }; out.push(p); }
    if (dia && !p.dias.includes(dia)) p.dias.push(dia);
    return p;
  };
  for (const x of dias) {
    // Un viaje que empieza en Aguas Calientes no arranca en Machu Picchu: se sube recién el día de la visita.
    if (!out.length && !(conMP && x.empieza && x.empieza.id === 'aguas-calientes' && x.lugares.length)) sumar(idDe(x.empieza), null, x.empiezaNombre);
    const visitas = x.lugares.map((id) => idDe(lugar(id))).filter(Boolean);
    for (const v of visitas) sumar(v, x.dia);
    if (!visitas.length) sumar(idDe(x.duerme || x.empieza), x.dia, x.duermeNombre || x.empiezaNombre);
    else if (x.duermeNombre) sumar(idDe(x.duerme), null, x.duermeNombre);
  }
  for (const c of d.ciudades || []) { const p = sumar(idDe(lugarDeCiudad(c.nombre)), null, c.nombre); if (p && Number(c.noches) > 0) p.estadias.push({ noches: Number(c.noches), hotel: c.hotel, hoteles: c.hoteles, propio: !!c.propio, ciudad: c.nombre }); }
  // Pasos que no son parada propia se nombran, pero no se numeran (quedan como puntos chicos en el mapa).
  return out;
}

const MESES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// Línea de tiempo de la propuesta: el lugar de cada día en orden, juntando los días seguidos en el mismo lugar (si vuelve a
// Cusco más adelante, Cusco sale otra vez): [{ nombre, desde, hasta, fecha }]. Sin fecha de inicio, "Día 3" o "Días 3 a 5".
export function lineaDeTiempo(d) {
  const inicio = d.viaje && /^\d{4}-\d{2}-\d{2}$/.test(d.viaje.inicio || '') ? new Date(`${d.viaje.inicio}T12:00:00Z`) : null;
  const dias = diasDelMapa(d), conMP = dias.some((x) => x.lugares.includes('machu-picchu')), out = [];
  for (const x of dias) {
    const visitas = x.lugares.map((id) => lugar(id)).filter(Boolean);
    const v = visitas.find((y) => y.id === 'machu-picchu') || visitas[0] || x.duerme || x.empieza;
    const nombre = v ? (v.id === 'aguas-calientes' && conMP ? 'Aguas Calientes' : v.nombre) : x.duermeNombre || x.empiezaNombre;
    const ult = out[out.length - 1];
    if (!nombre) { if (ult) ult.hasta = x.dia; continue; }
    if (ult && norm(ult.nombre) === norm(nombre)) ult.hasta = x.dia; else out.push({ nombre, desde: x.dia, hasta: x.dia });
  }
  const f = (n) => { const t = new Date(inicio); t.setUTCDate(t.getUTCDate() + n - 1); return [t.getUTCDate(), MESES3[t.getUTCMonth()]]; };
  return out.map((x) => {
    if (!inicio) return { ...x, fecha: x.desde === x.hasta ? `Día ${x.desde}` : `Días ${x.desde} a ${x.hasta}` };
    const [a, ma] = f(x.desde), [b, mb] = f(x.hasta);
    return { ...x, fecha: x.desde === x.hasta ? `${a} ${ma}` : ma === mb ? `${a} al ${b} ${mb}` : `${a} ${ma} al ${b} ${mb}` };
  });
}

// Puntos por los que pasa cada día (ida, visita y vuelta), para el trazo.
function tramosDe(d, marcoId, esParada) {
  const m = MARCOS[marcoId], dias = diasDelMapa(d), vuelos = new Set((d.flujo || []).filter((x) => x && x.t === 'vuelo').map((x) => Number(x.dia)));
  const conMP = dias.some((x) => x.lugares.includes('machu-picchu'));
  const out = [];
  for (const x of dias) {
    const ids = [x.empieza && x.empieza.id, ...(x.ruta.length ? x.ruta : x.lugares), (x.duerme || x.empieza || {}).id]
      .filter(Boolean).map((id) => (id === 'aguas-calientes' && conMP ? 'machu-picchu' : id)).filter((id) => lugar(id) && enMarco(m, lugar(id).ll));
    // En el mapa del país no se dibujan las salidas de un día alrededor del Cusco: para eso está el otro mapa.
    // Cada lugar una vez (la ficha nombra el mismo en varios pasos); el primero puede volver a aparecer al final: es la vuelta.
    // Dos lugares pegados (Siete Lagunas y el Ausangate) son un solo punto del trazo, salvo que sean paradas.
    const lejos = (a, b) => Math.hypot(lugar(a).ll[0] - lugar(b).ll[0], lugar(a).ll[1] - lugar(b).ll[1]) > 0.1;
    const medio = [...new Set(ids.slice(1, -1))].filter((id) => id !== ids[0] && id !== ids[ids.length - 1])
      .filter((id, i, a) => esParada(id) || a.every((o) => o === id || !x.lugares.includes(o) || lejos(o, id))), una = ids.length > 2 ? [ids[0], ...medio, ids[ids.length - 1]] : ids;
    const lista = (marcoId === 'peru' ? una.map((id) => (enMarco(MARCOS.cusco, lugar(id).ll) ? 'cusco' : id)) : una).filter((id, i, a) => id !== a[i - 1]);
    if (lista.length > 1) out.push({ dia: x.dia, ids: lista, vuelo: vuelos.has(x.dia) });
  }
  return out;
}

const f1 = (n) => String(Math.round(n * 10) / 10);
// Curva suave por los puntos (Catmull-Rom); una ida simple se arquea siempre hacia el mismo lado, así la vuelta no la tapa.
function curva(pts) {
  if (pts.length === 2) {
    const [a, b] = pts, dx = b.x - a.x, dy = b.y - a.y;
    return `M${f1(a.x)} ${f1(a.y)}Q${f1((a.x + b.x) / 2 + dy * 0.13)} ${f1((a.y + b.y) / 2 - dx * 0.13)} ${f1(b.x)} ${f1(b.y)}`;
  }
  let s = `M${f1(pts[0].x)} ${f1(pts[0].y)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2, t = 5.2;
    s += `C${f1(p1.x + (p2.x - p0.x) / t)} ${f1(p1.y + (p2.y - p0.y) / t)} ${f1(p2.x - (p3.x - p1.x) / t)} ${f1(p2.y - (p3.y - p1.y) / t)} ${f1(p2.x)} ${f1(p2.y)}`;
  }
  return s;
}
// A-B-A se parte en ida y vuelta; un paseo por varios pueblos queda en una sola curva.
const partir = (ids) => { const out = []; let cur = [ids[0]]; for (let i = 1; i < ids.length; i++) { cur.push(ids[i]); if (i < ids.length - 1 && ids[i + 1] === ids[i - 1]) { out.push(cur); cur = [ids[i]]; } } out.push(cur); return out; };

const RADIO = 15, LETRA = 25;   // en px de un mapa de 560 de ancho; las etiquetas se ubican con el tamaño del celular, que es el más exigente
export function mapaSvg(d, marcoId, paradas, assets) {
  const m = MARCOS[marcoId];
  const num = paradas.map((p, i) => ({ ...p, n: i + 1 })).filter((p) => enMarco(m, p.ll) && (marcoId === 'cusco' || p.id === 'cusco' || !enMarco(MARCOS.cusco, p.ll)));
  if (!num.length) return '';
  const tramos = tramosDe(d, marcoId, (id) => paradas.some((p) => p.id === id)), pos = new Map(num.map((p) => [p.id, proyectar(m, ...p.ll)]));
  const chicos = [...new Set(tramos.flatMap((t) => t.ids))].filter((id) => !pos.has(id));
  for (const id of chicos) pos.set(id, proyectar(m, ...lugar(id).ll));

  // Encuadre: el recorrido con aire, casi cuadrado y sin salirse del fondo.
  const ps = [...pos.values()], xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  const prop = 1.04, anchoMin = marcoId === 'cusco' ? 460 : 400;
  let w = Math.max(anchoMin, (Math.max(...xs) - Math.min(...xs)) * 1.42, ((Math.max(...ys) - Math.min(...ys)) * 1.34) / prop);
  w = Math.min(w, m.w, m.h / prop);
  const h = w * prop, cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const vx = Math.min(Math.max(0, cx - w / 2), m.w - w), vy = Math.min(Math.max(0, cy - h / 2), m.h - h), k = w / 560;

  // Dos números pegados (Maras y Urubamba) se separan lo justo para leerse.
  const sep = 2 * RADIO * k + 5 * k;
  for (let v = 0; v < 60; v++) for (let i = 0; i < num.length; i++) for (let j = i + 1; j < num.length; j++) {
    const a = pos.get(num[i].id), b = pos.get(num[j].id), dx = b.x - a.x || 0.1, dy = b.y - a.y || 0.1, r = Math.hypot(dx, dy);
    if (r < sep) { const e = (sep - r) / 2 / r; a.x -= dx * e; a.y -= dy * e; b.x += dx * e; b.y += dy * e; }
  }
  const tapado = (id) => num.some((p) => Math.hypot(pos.get(p.id).x - pos.get(id).x, pos.get(p.id).y - pos.get(id).y) < (RADIO + 6) * k);

  // Etiquetas: la primera posición que no pisa a nadie.
  const cajas = num.map((p) => { const c = pos.get(p.id); return [c.x - RADIO * k, c.y - RADIO * k, c.x + RADIO * k, c.y + RADIO * k]; });
  const ubicar = (txt, c, r, letra, exigir) => {
    const an = txt.length * letra * 0.62 * k, al = letra * k;
    const op = [['start', c.x + r * k + 8 * k, c.y + al * 0.34], ['end', c.x - r * k - 8 * k, c.y + al * 0.34], ['middle', c.x, c.y + r * k + al * 1.05], ['middle', c.x, c.y - r * k - al * 0.42]]
      .map(([a, x, y]) => {
        // Arriba o abajo del número, la etiqueta se corre lo justo para no cortarse en el borde.
        if (a === 'middle') x = Math.min(Math.max(x, vx + 10 * k + an / 2), vx + w - 10 * k - an / 2);
        const x0 = a === 'start' ? x : a === 'end' ? x - an : x - an / 2; return { a, x, y, b: [x0, y - al * 0.85, x0 + an, y + al * 0.25] };
      });
    const costo = ({ b }) => cajas.reduce((s, q) => s + Math.max(0, Math.min(b[2], q[2]) - Math.max(b[0], q[0])) * Math.max(0, Math.min(b[3], q[3]) - Math.max(b[1], q[1])), 0)
      + (Math.max(0, vx + 8 * k - b[0]) + Math.max(0, b[2] - vx - w + 8 * k) + Math.max(0, vy + 8 * k - b[1]) + Math.max(0, b[3] - vy - h + 8 * k)) * 60;
    const mejor = op.map((o) => ({ o, c: costo(o) })).sort((p, q) => p.c - q.c)[0];
    if (exigir && mejor.c > 0) return null;
    cajas.push(mejor.o.b);
    return `<text x="${f1(mejor.o.x)}" y="${f1(mejor.o.y)}" text-anchor="${mejor.o.a}">${esc(txt)}</text>`;
  };
  const etiquetas = new Map(num.map((p) => [p.id, ubicar(p.nombre, pos.get(p.id), RADIO, LETRA)]));

  // Un trazo por camino: la vuelta por el mismo lado y lo que ya está dentro de un recorrido más largo no se repiten.
  const trazos = [], caminos = [];
  for (const c of tramos.flatMap((t) => partir(t.ids).map((ids) => ({ ids, vuelo: t.vuelo, dia: t.dia }))).filter((c) => c.ids.length > 1).sort((a, b) => b.ids.length - a.ids.length || a.dia - b.dia)) {
    if (!caminos.some((x) => c.ids.every((id) => x.ids.includes(id)))) caminos.push(c);
  }
  for (const t of caminos.sort((a, b) => a.dia - b.dia)) {
    const ids = t.ids;
    const pts = ids.map((id) => pos.get(id));
    const largo = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
    const aire = t.vuelo || (marcoId === 'peru' && ids.length === 2 && largo > 330);
    trazos.push({ c: curva(pts), aire });
  }
  const puntos = chicos.filter((id) => !tapado(id)).map((id) => { const c = pos.get(id); return `<g class="mp__s"><circle cx="${f1(c.x)}" cy="${f1(c.y)}" r="${f1(4.5 * k)}"/>${ubicar(lugar(id).nombre, c, 5, 17, true) || ''}</g>`; }).join('');
  const marcas = num.map((p, i) => { const c = pos.get(p.id); return `<g class="mp__p" data-parada="${esc(p.id)}" style="--i:${i}"><circle cx="${f1(c.x)}" cy="${f1(c.y)}" r="${f1(RADIO * k)}"/><text class="mp__n" x="${f1(c.x)}" y="${f1(c.y + 5.8 * k)}" text-anchor="middle">${p.n}</text>${etiquetas.get(p.id)}</g>`; }).join('');
  const titulo = `Mapa del recorrido: ${num.map((p) => `${p.n}, ${p.nombre}`).join('; ')}`;
  return `<svg class="mp" viewBox="${f1(vx)} ${f1(vy)} ${f1(w)} ${f1(h)}" style="--k:${(Math.round(k * 1000) / 1000)}" role="img" aria-label="${esc(titulo)}"><image href="${esc(assets)}/p-assets/ll-relieve-${marcoId}.svg" x="0" y="0" width="${m.w}" height="${m.h}"/>${trazos.map((t) => `<path class="mp__b" d="${t.c}"/>`).join('')}${trazos.map((t, i) => `<path class="mp__l${t.aire ? ' mp__l--aire' : ''}" d="${t.c}"${t.aire ? '' : ' pathLength="1"'} style="--i:${i}"/>`).join('')}${puntos}${marcas}</svg>`;
}

const listaY = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
// El recorrido: la lista 1, 2, 3 de destinos, cada uno abierto (una foto chica al costado, texto y noches). Sin mapa desde el 21/12/2026
// (Lorenzo: "recorrido sin mapa"); mapaSvg queda por si vuelve. Devuelve '' si ningún destino está en el banco de lugares
// (la página muestra las tarjetas de ciudades como antes).
export function recorridoHtml(d) {
  const paradas = paradasDe(d);
  if (!paradas.some((p) => p.ll)) return '';
  const items = paradas.map((p, i) => {
    const fotos = fotosDe(p.id).slice(0, 1);   // solo la primera: las otras van en los días y en los pasos, sin repetirse
    const dias = p.dias.length ? `${p.dias.length > 1 ? 'Días' : 'Día'} ${listaY(p.dias.slice().sort((a, b) => a - b))}` : '';
    const noches = p.estadias.reduce((s, e) => s + e.noches, 0);
    const donde = [...new Set(p.estadias.flatMap((e) => (e.propio ? ['alojamiento por tu cuenta'] : e.hoteles || [e.hotel])).filter(Boolean))];
    const otra = p.estadias.find((e) => norm(e.ciudad) !== norm(p.nombre) && norm(e.ciudad) === 'aguas calientes');
    const cuando = dias || (noches ? `${noches} ${noches === 1 ? 'noche' : 'noches'}` : '');
    const foto = fotos.length ? `<div class="pa__f"><img src="${esc(fotos[0])}" alt="${esc(p.nombre)}" loading="lazy"></div>` : '';
    const texto = `${p.texto ? `<p>${esc(p.texto)}</p>` : ''}${noches ? `<p class="pa__h">${noches} ${noches === 1 ? 'noche' : 'noches'}${otra ? ` en ${esc(otra.ciudad)}` : ''}${donde.length ? ` · ${esc(listaY(donde))}` : ''}</p>` : ''}`;
    return `<li class="pa rv" data-parada="${esc(p.id)}"><div class="pa__cab"><span class="pa__n">${i + 1}</span><b>${esc(p.nombre)}</b>${cuando ? `<small>${esc(cuando)}</small>` : ''}</div><div class="pa__c${foto ? '' : ' pa__c--sin'}">${foto}${texto ? `<div class="pa__t">${texto}</div>` : ''}</div></li>`;
  }).join('');
  return `<div class="mapa mapa--lista"><ol class="mapa__l">${items}</ol></div>`;
}
