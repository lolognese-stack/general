// Agregar o sacar un día desde el Itinerario de la cotización. Todo es cálculo puro (sin base):
// recibe las líneas, los destinos y el plan del Pre-pedido, y devuelve qué cambia.
//
// Agregar un día después del día d: el día nuevo duerme en la misma ciudad que el día d (una noche más ahí),
// las líneas de los días siguientes se corren un día y el hotel que cubría esa noche suma una noche.
// Sacar el día d: se borra lo cargado ese día (menos el hotel, que pierde esa noche), los días siguientes
// se corren uno para atrás y el destino de esa noche pierde una (si queda en 0, se va).
// Un día que tiene parte de una actividad o tour de varios días no se saca ni se parte: primero se quita el tour.
import { hotelConNoches } from './cotizar.js';
import { esSalida, destinosDePlan, ponerPaqueteEnPlan } from './ct-plan.js';

const esLima = (c) => /^(lima|callao)$/i.test(String(c || '').trim());
const esLlegada = (c) => /^llegada$/i.test(String(c || '').trim());

// Días que ocupa una línea (2D/1N = 2): de su servicio o de la descripción. El hotel cuenta 1 (sus noches van aparte).
export function diasDeLinea(l, servicio) {
  if (!l || l.tipo === 'hotel') return 1;
  const m = String((servicio && servicio.duracion) || '').match(/(\d+)\s*D/i)
    || String(l.descripcion || '').match(/\b(\d+)\s*D\s*\/\s*\d+\s*N\b/i)
    || String(l.descripcion || '').match(/\b(\d+)\s*d[ií]as\b/i);
  return m ? Math.min(15, Math.max(1, Number(m[1]))) : 1;
}

// Cantidad de días del viaje, igual que el panel: noches de los destinos + 1, o el día más alto de una línea.
export function diasDelViaje(destinos, lineas) {
  const noches = (destinos || []).reduce((s, d) => s + (Number(d.noches) || 0), 0);
  return Math.max(1, noches + 1, ...(lineas || []).map((l) => l.dia || 0));
}

// Índice del destino que tiene la noche n (1 = la noche del día 1), o -1.
function destinoDeNoche(destinos, n) {
  let acc = 0;
  for (let i = 0; i < destinos.length; i++) {
    acc += Number(destinos[i].noches) || 0;
    if (n <= acc && destinos[i].noches > 0) return i;
  }
  return -1;
}

// Actividades de varios días que pasan por el día d (de su primer día al último). `servicioDe(id)` da el servicio.
function largasEn(lineas, d, servicioDe, { incluirInicio = true } = {}) {
  return lineas.filter((l) => {
    if (!l.dia || l.tipo === 'hotel') return false;
    const n = diasDeLinea(l, l.servicio_id ? servicioDe(l.servicio_id) : null);
    if (n < 2) return false;
    return incluirInicio ? d >= l.dia && d <= l.dia + n - 1 : d >= l.dia && d < l.dia + n - 1;
  });
}

// ¿El día (índice 0) del plan tiene parte de un tour de varios días? Lo es si él o el día siguiente tienen una "parte".
const planLargoEn = (dias, i) => (dias[i] && dias[i].tours.some((t) => t.parte)) || (dias[i + 1] && dias[i + 1].tours.some((t) => t.parte));

// El Desde de cada día es el Hasta del anterior; el día 1 sale de la Llegada si así estaba.
function encadenar(dias, primerDesde) {
  dias.forEach((d, i) => {
    d.dia = i + 1;
    if (i === 0) { if (primerDesde) d.desde = primerDesde; }
    else if (d.desde !== dias[i - 1].hasta) { d.desde = dias[i - 1].hasta; d.medio = null; }
  });
  return dias;
}

// accion: 'insertar' (un día vacío después del día `dia`) o 'quitar' (el día `dia`).
// -> { error } o { cambiadas: [línea con id], borradas: [id], destinos, plan, dias }
export function cambiarDias({ accion, dia, lineas, destinos, plan, servicioDe = () => null }) {
  const nDias = diasDelViaje(destinos, lineas);
  const d = Number(dia);
  if (!Number.isInteger(d) || d < 1 || d > nDias) return { error: 'Día no válido' };
  const dest = (destinos || []).map((x) => ({ ...x }));
  const cambiadas = new Map(), borradas = [];
  const cambiar = (l, campos) => { const x = { ...(cambiadas.get(l.id) || l), ...campos }; cambiadas.set(l.id, x); };
  let planNuevo = plan && Array.isArray(plan.dias) ? { ...plan, dias: plan.dias.map((x) => ({ ...x, tours: (x.tours || []).map((t) => ({ ...t })) })) } : null;
  // Un plan que no coincide con los días del itinerario no se toca (quedó viejo): se arma de nuevo con "Rearmar".
  const planViejo = !!planNuevo && planNuevo.dias.length !== nDias;
  if (planViejo) planNuevo = null;

  if (accion === 'insertar') {
    if (d >= nDias) return { error: 'El día nuevo va entre dos días: usá el + de un día anterior al último' };
    const parte = largasEn(lineas, d, servicioDe, { incluirInicio: false })[0];
    if (parte) return { error: `${parte.descripcion} sigue del día ${d} al ${d + 1}: no se puede meter un día en el medio. Quitala o movela primero.` };
    if (planNuevo && planNuevo.dias[d] && planNuevo.dias[d].tours.some((t) => t.parte)) return { error: `El día ${d + 1} es parte de un tour de varios días del Pre-pedido: no se puede meter un día en el medio.` };
    for (const l of lineas) {
      if (l.tipo === 'hotel') {
        const fin = l.dia + (l.cantidad || 1);
        if (l.dia <= d && d < fin) cambiar(l, hotelConNoches(l, l.dia, (l.cantidad || 1) + 1));
        else if (l.dia > d) cambiar(l, { dia: l.dia + 1 });
      } else if (l.dia && l.dia > d) cambiar(l, { dia: l.dia + 1 });
    }
    // La noche nueva es en la ciudad donde duerme el día d.
    const k = destinoDeNoche(dest, d);
    const kk = k >= 0 ? k : dest.map((x) => x.noches > 0).lastIndexOf(true);
    if (kk >= 0) dest[kk].noches += 1; else if (dest.length) dest[dest.length - 1].noches += 1;
    if (planNuevo) {
      const base = planNuevo.dias[d - 1];
      const c = base.hasta;
      planNuevo.dias.splice(d, 0, { dia: d + 1, desde: c, hasta: c, medio: null, tours: [] });
      encadenar(planNuevo.dias);
      // Los traslados cambiados a mano se corren con su día.
      if (planNuevo.traslados_mano) planNuevo.traslados_mano = planNuevo.traslados_mano.map((o) => (o.dia > d ? { ...o, dia: o.dia + 1 } : o));
    }
  } else if (accion === 'quitar') {
    if (nDias < 2) return { error: 'El viaje tiene un solo día' };
    const larga = largasEn(lineas, d, servicioDe)[0];
    if (larga) return { error: `El día ${d} tiene ${larga.descripcion}, que dura varios días. Quitala primero y después sacá el día.` };
    if (planNuevo && planLargoEn(planNuevo.dias, d - 1)) return { error: `El día ${d} tiene parte de un tour de varios días del Pre-pedido. Quitá ese tour primero y después sacá el día.` };
    // La noche que se va: la del día d, o la del anterior si se saca el último (el anterior pasa a ser el último).
    const r = d < nDias ? d : d - 1;
    for (const l of lineas) {
      if (l.tipo === 'hotel') {
        const cant = l.cantidad || 1, fin = l.dia + cant;
        if (l.dia <= r && r < fin) {
          if (cant <= 1) borradas.push(l.id);
          else cambiar(l, hotelConNoches(l, l.dia, cant - 1));
        } else if (l.dia > r) cambiar(l, { dia: l.dia - 1 });
      } else if (l.dia === d) borradas.push(l.id);
      else if (l.dia && l.dia > d) cambiar(l, { dia: l.dia - 1 });
    }
    const k = destinoDeNoche(dest, r);
    if (k >= 0) { dest[k].noches -= 1; if (dest[k].noches <= 0) dest.splice(k, 1); }
    if (planNuevo) {
      const ultimo = d === planNuevo.dias.length;
      const primerDesde = planNuevo.dias[0].desde;
      const [quitado] = planNuevo.dias.splice(d - 1, 1);
      // Si se va el último, el nuevo último termina igual (Salida, o Lima para el vuelo de regreso).
      if (ultimo && planNuevo.dias.length && (esSalida(quitado.hasta) || esLima(quitado.hasta))) {
        const u = planNuevo.dias[planNuevo.dias.length - 1];
        u.hasta = quitado.hasta; u.medio = null;
      }
      if (d === 1 && planNuevo.dias.length) planNuevo.dias[0].medio = null;
      encadenar(planNuevo.dias, d === 1 && esLlegada(primerDesde) ? primerDesde : null);
      if (planNuevo.traslados_mano) planNuevo.traslados_mano = planNuevo.traslados_mano.filter((o) => o.dia !== d).map((o) => (o.dia > d ? { ...o, dia: o.dia - 1 } : o));
    }
  } else return { error: 'Acción no válida' };

  const lineasNuevas = lineas.filter((l) => !borradas.includes(l.id)).map((l) => cambiadas.get(l.id) || l);
  const dias = diasDelViaje(dest, lineasNuevas);
  const aviso = planViejo ? 'El Pre-pedido guardado no tenía los mismos días que el Itinerario, así que no se tocó: si usás "Rearmar desde el Pre-pedido", este cambio de días no queda.' : null;
  return { cambiadas: [...cambiadas.values()].filter((l) => !borradas.includes(l.id)), borradas, destinos: dest, plan: planNuevo, dias, aviso };
}

// "+ Paquete desde este día" en el Itinerario: lo mismo que en el Pre-pedido (ponerPaqueteEnPlan), sobre las líneas de la
// versión que se está editando. Lo cargado en los días que pisa el paquete se borra (menos el hotel); si el paquete llega
// hasta el último día, se agregan días antes del último (con cambiarDias) y ese día y sus líneas quedan después.
// La línea del paquete la inserta quien llama, en `dia` (y corta el hotel en las noches que trae).
// paq = paqueteDeServicio(...). -> { error } | { borradas, cambiadas, destinos, plan, dias, de, a } (+ `ocupadas`: líneas que se van)
export function paqueteEnItinerario({ dia, paq, lineas, destinos, plan, servicioDe = () => null }) {
  const nDias = diasDelViaje(destinos, lineas);
  const d = Number(dia), n = Math.max(1, Number(paq && paq.dias) || 1);
  if (!paq || !Number.isInteger(d) || d < 1 || d > nDias) return { error: 'Día no válido' };
  const antes = lineas.find((l) => l.dia && l.dia < d && l.tipo !== 'hotel' && l.dia + diasDeLinea(l, l.servicio_id ? servicioDe(l.servicio_id) : null) - 1 >= d);
  if (antes) return { error: `El día ${d} es parte de ${antes.descripcion}: quitala primero.` };
  const fin = d + n - 1, alarga = fin >= nDias;
  if (alarga && nDias < 2) return { error: 'El viaje tiene un solo día: agregá un día antes de poner un paquete.' };
  const hastaPisa = alarga ? nDias - 1 : fin;
  const ocupadas = lineas.filter((l) => l.tipo !== 'hotel' && l.dia && l.dia >= d && l.dia <= hastaPisa);
  let resto = lineas.filter((l) => !ocupadas.includes(l));
  const cambiadas = new Map();
  let dest = destinos;
  const extra = alarga ? fin + 1 - nDias : 0;   // días nuevos: el viaje pasa a tener fin + 1 días
  for (let k = 0; k < extra; k++) {
    const n0 = diasDelViaje(dest, resto);
    const r = cambiarDias({ accion: 'insertar', dia: n0 - 1, lineas: resto, destinos: dest, plan: null, servicioDe });
    if (r.error) return { error: r.error };
    for (const l of r.cambiadas) cambiadas.set(l.id, l);
    resto = resto.map((l) => r.cambiadas.find((x) => x.id === l.id) || l);
    dest = r.destinos;
  }
  let planNuevo = null, avisos = [];
  if (plan && Array.isArray(plan.dias) && plan.dias.length === nDias) {
    const r = ponerPaqueteEnPlan(plan, d, paq);
    if (r.error) return { error: r.error };
    planNuevo = r.plan; avisos = r.avisos || [];
    dest = destinosDePlan(planNuevo);
  } else if (plan) avisos.push('El Pre-pedido guardado no tenía los mismos días que el Itinerario: no se tocó.');
  if ((paq.noches_incluidas || 0) < n - 1) avisos.push(`${paq.nombre} no trae todas sus noches de hotel: revisá los hoteles de los días ${d} a ${fin}.`);
  const dias = Math.max(diasDelViaje(dest, resto), fin + (alarga ? 1 : 0));
  return { borradas: ocupadas.map((l) => l.id), ocupadas, cambiadas: [...cambiadas.values()], destinos: dest, plan: planNuevo, dias, de: nDias, a: dias, avisos };
}
