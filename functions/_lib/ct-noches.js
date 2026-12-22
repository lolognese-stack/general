// Dónde se duerme cada noche de un paquete. Funciones puras, sin base.
//
// El tarifario dice qué hoteles trae un paquete y cuántas noches cada uno (ct_servicio_hoteles), pero no QUÉ noches: Cusco Completo
// trae 6 en el Auri y 1 en el Vista, y la del Vista es la segunda del viaje, no la séptima. Eso lo cuentan los pasos de su ficha
// ("Noche en Aguas Calientes… te lleva al Hotel Vista Machupicchu"). Lo que la ficha no nombra se reparte en el orden del tarifario.
import { estadiasPaquete } from './cotizar.js';
import { normalizar } from './tarifario.js';

const parse = (v) => { if (Array.isArray(v)) return v; try { return v ? JSON.parse(v) : []; } catch { return []; } };
const plano = (s) => ` ${normalizar(s || '').replace(/-/g, ' ')} `;
const NOCHE_EN = /\b[Nn]oche(?: de hotel)? en ((?:[A-ZÁÉÍÓÚÑ][\p{L}]+)(?: [A-ZÁÉÍÓÚÑ][\p{L}]+)*)/u;

// s: servicio con `hoteles`. ficha: su ficha de la web. dias: cuántos dura. cambios: hoteles cambiados en la línea.
// -> { noches: [{ hotel, ciudad }], seguro }, una por noche. hotel = null si el paquete no dice en cuál se duerme (Santa Teresa,
//    un campamento). seguro = se sabe qué se hace cada noche: ninguna quedó sin explicar.
export function nochesDePaquete(s, { catalogo, ficha = null, dias, cambios = null }) {
  const total = Math.max(0, (Number(dias) || 0) - 1);
  const est = estadiasPaquete(s, cambios).filter((e) => e.noches > 0).map((e) => {
    const de = (id) => (catalogo.hoteles || []).find((h) => h.id === id) || null;
    return { ...e, hotel: de(e.hotel_id), original: de(e.original_id), quedan: e.noches };
  }).filter((e) => e.hotel);
  const noches = Array.from({ length: total }, () => null);
  if (!est.length) return { noches: noches.map(() => ({ hotel: null, ciudad: null })), seguro: false };
  const orden = () => { const xs = est.flatMap((e) => Array(e.noches).fill(e)); return noches.map((_, k) => ({ hotel: xs[k] ? xs[k].hotel : null, ciudad: xs[k] ? xs[k].hotel.ciudad : null })); };
  const detalle = (ficha && ficha.dias_detalle) || [];
  for (let k = 0; k < total; k++) {
    const dd = detalle.find((x) => Number(x.dia) === k + 1);
    if (!dd) continue;
    const tx = [dd.relato, ...parse(dd.pasos).flatMap((p) => [p.titulo, p.texto])].filter(Boolean).join('. ');
    const t = plano(tx), en = tx.match(NOCHE_EN);
    const e = est.find((x) => x.original && t.includes(plano(x.original.nombre))) || (en && est.find((x) => plano(x.hotel.ciudad) === plano(en[1])));
    if (e) { if (e.quedan-- <= 0) return { noches: orden(), seguro: false }; noches[k] = e; }   // la ficha y el tarifario no coinciden
    else if (en) noches[k] = { hotel: null, otra: en[1] };
  }
  for (let k = 0; k < total; k++) if (!noches[k]) { const e = est.find((x) => x.quedan > 0); if (e) { e.quedan--; noches[k] = e; } }
  const seguro = noches.every(Boolean) && est.every((e) => e.quedan === 0);
  return { noches: noches.map((x) => ({ hotel: x ? x.hotel : null, ciudad: x ? (x.hotel ? x.hotel.ciudad : x.otra) : null })), seguro };
}
