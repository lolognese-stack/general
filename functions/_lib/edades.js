// Tarifas por edad del cotizador interno. Funciones puras (sin base): las usa cotizar.js y las prueba crm/probar-edades.mjs.
//
// El pedido guarda adultos + la edad de cada menor (0 a 17). Cada servicio tiene sus propios cortes de edad: Machu Picchu corta
// a los 3 y a los 18, los trenes a los 3 y a los 12, el bus a los 5. Por eso la pantalla no fija franjas: se guarda la edad exacta
// y acá se decide qué paga cada uno en cada línea.
//
// La edad es la que el viajero tiene al INICIO del viaje (el pedido no guarda fecha de nacimiento). Un menor que cumple años
// durante el viaje puede cambiar de categoría en un servicio posterior: el formulario de pasajeros de la propuesta (con fecha
// de nacimiento) avisa esa diferencia.
//
// Estas reglas son las PÚBLICAS verificadas el 14/12/2026 (fuente y fecha en cada una). Lo que no se sabe (precio de niño de los
// tours y paquetes de Álvaro, hoteles, Inca Rail, Boleto Turístico) NO está acá: se carga como tarifa con edad_desde / edad_hasta
// en el tarifario, y mientras no esté la línea sale con aviso.

export const EDAD_MAX_MENOR = 17;

// gratis = [desde, hasta]: no paga. menor = [desde, hasta]: tarifa de menor. pct_menor: % de la tarifa de adulto (si el operador
// lo publica). confirmado = false: dato de una fuente que no es oficial; la línea avisa que hay que confirmarlo.
export const REGLAS_EDAD = [
  { id: 'mp-entrada', tipos: ['entrada'], nombre: /machu\s*picchu|machupicchu/i, gratis: [0, 2], menor: [3, 17], pct_menor: null, confirmado: true,
    fuente: 'Resolución Ministerial 000434-2026-MC (nacionales, CAN y residentes). Extranjeros 2027: sin resolución verificada', verificado: '2026-12-14' },
  { id: 'hiram-bingham', tipos: ['tren'], nombre: /hiram|belmond/i, gratis: [0, 2], menor: [3, 11], pct_menor: 75, confirmado: true,
    fuente: 'belmond.com FAQ Hiram Bingham (3 a 11: 25% de descuento; 0 a 2 en brazos gratis)', verificado: '2026-12-14' },
  { id: 'perurail', tipos: ['tren'], nombre: /peru\s*rail|vistadome|expedition|observatory/i, gratis: [0, 2], menor: [3, 11], pct_menor: 75, confirmado: true,
    fuente: 'perurail.com/faq (0 a 2 en falda gratis; 3 a 11 el 75% de la tarifa)', verificado: '2026-12-14' },
  { id: 'inca-rail', tipos: ['tren'], nombre: /inca\s*rail|voyager|the\s*360/i, gratis: [0, 2], menor: [3, 11], pct_menor: null, confirmado: true,
    fuente: 'incarail.com (0 a 35 meses gratis sin asiento; 3 a 11 tarifa de niño, monto no publicado)', verificado: '2026-12-14' },
  { id: 'tren', tipos: ['tren'], nombre: null, gratis: [0, 2], menor: [3, 11], pct_menor: null, confirmado: false,
    fuente: 'Regla común de PeruRail e Inca Rail aplicada a otro tren: confirmar', verificado: '2026-12-14' },
  { id: 'bus-consettur', tipos: null, nombre: /consettur|bus.*(machu|ciudadela)/i, gratis: [0, 4], menor: [5, 11], pct_menor: null, confirmado: false,
    fuente: 'Revendedor imachupicchu.com (2022): sin confirmar con Consettur', verificado: '2026-12-14' },
];

// La regla de un servicio del catálogo ({ tipo, nombre }) o null si no tiene regla pública.
export function reglaEdadDe(servicio) {
  if (!servicio) return null;
  const nombre = String(servicio.nombre || '');
  for (const r of REGLAS_EDAD) {
    if (r.tipos && !r.tipos.includes(servicio.tipo)) continue;
    if (r.nombre && !r.nombre.test(nombre)) continue;
    return r;
  }
  return null;
}

// Edades válidas: enteros de 0 a 17. "<1" y "bebé" se escriben 0.
export function leerEdades(v) {
  const crudo = Array.isArray(v) ? v : String(v ?? '').split(/[,;\s]+/);
  const edades = [], malas = [];
  for (const x of crudo) {
    const s = String(x ?? '').trim();
    if (!s) continue;
    const n = /^<\s*1$|^bebe|^bebé/i.test(s) ? 0 : Number(s.replace(/\s*(años?|a)$/i, ''));
    if (Number.isInteger(n) && n >= 0 && n <= EDAD_MAX_MENOR) edades.push(n); else malas.push(s);
  }
  return { edades, malas };
}

// Los viajeros de un pedido: { adultos, edades: [..], total }. Un pedido viejo (solo `pasajeros`) son todos adultos.
export function viajerosDe(pedido) {
  const edades = Array.isArray(pedido && pedido.menores) ? pedido.menores.filter((e) => Number.isInteger(e)) : [];
  const total = Math.max(1, Number(pedido && pedido.pasajeros) || 1);
  const adultos = pedido && pedido.adultos !== undefined && pedido.adultos !== null ? Math.max(0, Number(pedido.adultos)) : Math.max(0, total - edades.length);
  return { adultos, edades, total: adultos + edades.length || total };
}

// Qué categoría tiene una edad para una regla: 'gratis' | 'menor' | 'adulto'. Sin regla: 'menor' si es menor de 18 (se busca
// una tarifa de menor cargada; si no hay, cobra como adulto con aviso).
export function categoriaDe(edad, regla) {
  if (edad > EDAD_MAX_MENOR) return 'adulto';
  if (!regla) return 'menor';
  if (edad >= regla.gratis[0] && edad <= regla.gratis[1]) return 'gratis';
  if (edad >= regla.menor[0] && edad <= regla.menor[1]) return 'menor';
  return edad > regla.menor[1] ? 'adulto' : 'menor';
}

// Texto corto: "2 adultos y 1 menor (7 años)".
export function viajerosTxt(v) {
  const { adultos, edades } = v;
  const a = `${adultos} ${adultos === 1 ? 'adulto' : 'adultos'}`;
  if (!edades.length) return a;
  const e = [...edades].sort((x, y) => x - y).map((n) => (n === 0 ? 'menos de 1' : String(n)));
  return `${a} y ${edades.length} ${edades.length === 1 ? 'menor' : 'menores'} (${e.join(', ')} ${edades.length === 1 && edades[0] === 1 ? 'año' : 'años'})`;
}

export const tieneEdad = (t) => (t.edad_desde !== null && t.edad_desde !== undefined && t.edad_desde !== '') || (t.edad_hasta !== null && t.edad_hasta !== undefined && t.edad_hasta !== '');

// ¿Dos tarifas se pisan por edad? La tarifa general (sin límites de edad) es la de adulto y convive con las de menor: la de menor
// gana para su edad. Solo se pisan dos generales entre sí, o dos con límites que cubren una edad en común.
export const edadesSolapan = (a, b) => {
  if (!tieneEdad(a) && !tieneEdad(b)) return true;
  if (!tieneEdad(a) || !tieneEdad(b)) return false;
  const d = (t) => (t.edad_desde === null || t.edad_desde === undefined || t.edad_desde === '' ? 0 : Number(t.edad_desde));
  const h = (t) => (t.edad_hasta === null || t.edad_hasta === undefined || t.edad_hasta === '' ? 200 : Number(t.edad_hasta));
  return d(a) <= h(b) && d(b) <= h(a);
};
