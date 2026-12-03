// Une un servicio del tarifario (o una línea escrita a mano) con su ficha de la web por el nombre.
// Sin la ficha no hay fotos, relato ni horarios en el itinerario y la propuesta. Probado contra los 81 servicios
// reales (3/12/2026): pide parecido alto y que le saque ventaja al segundo; si duda, no une.

const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'a', 'en', 'con', 'tour', 'full', 'day', 'privado', 'servicio', 'service',
  'the', 'to', 'e', 'every', 'experience', 'paquete', 'hotel']);
// Si una de las dos dice una de estas y la otra no, no es la misma actividad (cuatrimotos a Montaña de Colores ≠ Montaña de Colores).
const CLAVE = ['cuatrimotos', 'cabalgata', 'rafting', 'parapente', 'kayak', 'bicicleta', 'skybike', 'zip', 'hidroelectrica', 'hiram', 'observatory',
  'vistadome', 'expeditions', 'local'];

const CIUDADES = ['lima', 'cusco', 'puno', 'arequipa', 'ica', 'paracas', 'huacachina', 'nazca', 'iquitos', 'huaraz', 'trujillo', 'uyuni'];

export function tokens(s) {
  const t = String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/(\d+)\s*d\s*[\/-]\s*(\d+)\s*[nd]/g, ' $1d ')
    .replace(/machupicchu|\bmapi\b/g, 'machu picchu')
    .replace(/[^a-z0-9]+/g, ' ');
  return new Set(t.split(' ').filter((w) => w.length > 1 && !STOP.has(w) && !/^\d$/.test(w)));
}
const jaccard = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (new Set([...a, ...b]).size || 1); };
export const diasDeDuracion = (txt) => { const m = String(txt || '').match(/(\d+)\s*D/i); return m ? Number(m[1]) : 1; };

// productos: [{ id, nombre, dias, activo }]. Devuelve el producto o null.
export function mejorFicha(nombre, dias, productos, { minimo = 0.45, ventaja = 0.1 } = {}) {
  const a = tokens(nombre);
  if (!a.size) return null;
  const notas = productos.filter((p) => p.activo !== 0).map((p) => {
    const bn = tokens(p.nombre), bs = tokens(String(p.id).replace(/-/g, ' '));
    let j = Math.max(jaccard(a, bn), jaccard(a, bs));
    const b = new Set([...bn, ...bs]);
    if (CLAVE.some((k) => a.has(k) !== b.has(k))) j *= 0.4;
    // Las dos nombran ciudad y son distintas (City Tour Lima ≠ City Tour Cusco): no es la misma.
    const ca = CIUDADES.filter((k) => a.has(k)), cb = CIUDADES.filter((k) => b.has(k));
    if (ca.length && cb.length && !ca.some((k) => cb.includes(k))) j *= 0.3;
    if (dias && Number(p.dias) !== dias) j *= 0.5;
    return { p, j };
  }).sort((x, y) => y.j - x.j);
  if (!notas.length || notas[0].j < minimo) return null;
  if (notas[1] && notas[0].j - notas[1].j < ventaja) return null;
  return notas[0].p;
}
