// "Volver a armar" una propuesta sin empezar de cero (Lorenzo, 30/12/2026): se compara lo que tenía con lo que dice ahora la
// cotización y solo se toca lo distinto. Funciones puras: la base y la IA las maneja ct-propuestas.js.
//
// Siempre sale de la cotización de ahora: precio, fechas, hoteles, vuelos, qué incluye, etiquetas y números de día.
// Se conserva lo redactado (IA, Opus o a mano), las fotos y el cronograma de cada día que sigue igual, aunque cambie de número.
// Se vuelve a escribir solo un día o una ciudad nueva o distinta, y un texto que nombra un hotel o un lugar que ya no está.
import { normalizar } from './tarifario.js';
import { lugaresDe, fotosDe } from './ct-mapa.js';
import { clave, idFoto } from './ct-fotos.js';
import { lugaresDelViaje } from './propuesta-ia.js';

const copia = (x) => JSON.parse(JSON.stringify(x));
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const diasDe = (d) => (d.flujo || []).filter((x) => x.t === 'dia');
const HORA = /\b\d{1,2}[:.]\d{2}\b/;
const FECHA = /\b(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|enero|febrero|marzo|abril|mayo|junio|julio|agosto|sep?tiembre|octubre|noviembre|diciembre)\b/i;
const DURACION = /\b(noches?|d[ií]as?)\b/i;

const pasosDe = (x) => (x.momentos || []).map((m) => [m.time || '', m.title || '', m.text || '']);
const textoDia = (x) => [x.kicker || '', x.titulo || '', x.relato || ''];

// Lo que puso el armado antes de que nadie redactara ni editara. Viaja dentro de la propuesta (datos.armado, no se dibuja) para
// que la próxima vez se sepa qué cambió en la cotización y qué se cambió a mano.
export function huellaDe(d) {
  return {
    portada: (d.portada && d.portada.foto) || '',
    cliente: d.cliente || '', no_incluye: (d.incluye && d.incluye.no_incluye) || '', nota: (d.precio && d.precio.nota) || '',
    dias: diasDe(d).map((x) => ({ dia: x.dia, pasos: pasosDe(x), texto: textoDia(x) })),
  };
}

// Qué se hace ese día y dónde. Si dos días dan lo mismo, son el mismo día aunque cambie su número o su fecha.
const queSeHace = (x) => JSON.stringify([x.kind, x.ciudad, x.empieza_en, x.duerme_en, x.se_hace || [], x.servicios || []]);

// Une cada elemento nuevo con uno viejo de la misma clave: primero el del mismo lugar, después cualquiera que quede libre.
function unir(viejos, nuevos, claveDe) {
  const libres = new Set(viejos.map((_, i) => i)), par = new Map();
  const kv = viejos.map(claveDe), kn = nuevos.map(claveDe);
  kn.forEach((k, i) => { if (libres.has(i) && kv[i] === k) { par.set(i, i); libres.delete(i); } });
  kn.forEach((k, i) => { if (par.has(i)) return; const j = [...libres].find((v) => kv[v] === k); if (j !== undefined) { par.set(i, j); libres.delete(j); } });
  return { par, libres };
}

const capsDe = (d) => (d.flujo || []).filter((x) => x.t === 'cap');
const capDeTramo = (d, i) => capsDe(d).find((x) => x.tramo === i + 1) || capsDe(d).find((x) => x.tramo === undefined && normalizar(x.ciudad) === normalizar(d.ciudades[i].nombre)) || null;
const hotelesDe = (d) => new Set([...(d.flujo || []).filter((x) => x.t === 'hotel').map((x) => x.nombre), ...(d.ciudades || []).flatMap((c) => c.hoteles || [c.hotel])].filter((x) => /\S/.test(x || '') && !/^(hotel a confirmar|incluido en|noche en|una noche|alojamiento por)/i.test(x)));
const usd = (n) => `USD ${new Intl.NumberFormat('en-US', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 }).format(Number(n) || 0)}`;
const nombreDia = (x) => (x.kind === 'libre' ? 'Día libre' : x.kind === 'regreso' && !(x.se_hace || []).length ? 'Regreso' : (x.se_hace || []).join(' + ') || (x.kind === 'llegada' ? `Llegada a ${x.ciudad}` : x.lugar || x.ciudad || ''));

// ant: la propuesta que había (borrador). nuevo: la que sale de la cotización de ahora, sin redactar (armarDatos sin textos).
// sinRedactar: la vez pasada la IA no llegó a escribir (quedaron textos de la ficha): esos se piden de nuevo.
// ajustar: último retoque a los textos conservados (el nombre del hotel elegido en un paquete).
// Devuelve { datos, escribir: { recorrido, final, tramos, dias }, cambios: [texto], revisar: [texto] }.
export function rearmarCambios(ant, nuevo, { sinRedactar = false, deOpus = false, ajustar = (x) => x } = {}) {
  let d = copia(nuevo);
  const h = ant.armado || null, cambios = [], revisar = [];
  const escribir = { recorrido: false, final: false, tramos: new Set(), dias: new Set() };
  const viejos = diasDe(ant), deAhora = diasDe(d), base = new Map(diasDe(nuevo).map((x) => [x.dia, x]));
  const armado = new Map(((h && h.dias) || []).map((x) => [x.dia, x]));
  const { par, libres } = unir(viejos, deAhora, queSeHace);
  const conservados = new Set(), soloHoras = new Set(), distintos = [];

  deAhora.forEach((x, i) => {
    if (!par.has(i)) { distintos.push(x); return; }
    const v = viejos[par.get(i)], a = armado.get(v.dia);
    // Los pasos que tenía al armarse. Sin ese dato (propuestas de antes): los guardados, salvo que Opus los haya reescrito.
    const antes = a ? a.pasos : deOpus ? null : pasosDe(v), ahora = pasosDe(x);
    const sinHora = (ps) => ps.map((p) => p.slice(1));
    const mismosPasos = !antes || igual(antes, ahora);
    if ((a && a.texto[2] !== x.relato) || (!mismosPasos && !igual(sinHora(antes), sinHora(ahora)))) {
      distintos.push(x);
      cambios.push(`Día ${x.dia}: cambió el detalle de ${nombreDia(x)}`);
      return;
    }
    conservados.add(x);
    [x.kicker, x.titulo, x.relato] = textoDia(v);
    x.foto = v.foto || x.foto; x.galeria = v.galeria || [];
    if (v.aclaraciones) x.aclaraciones = v.aclaraciones;
    if (mismosPasos) x.momentos = v.momentos || [];
    else {
      // Solo cambió la hora: se corrige en el cronograma que tenía, aunque esté reescrito. Si no se encuentra el paso, va el nuevo.
      soloHoras.add(x);
      cambios.push(`Día ${x.dia}: cambió el horario`);
      const ms = copia(v.momentos || []), tocados = new Set();
      const ok = antes.every((p, k) => {
        if (p[0] === ahora[k][0]) return true;
        const j = ms.findIndex((m, q) => !tocados.has(q) && normalizar(m.title || '') === normalizar(p[1]) && (m.time || '') === p[0]);
        if (j < 0) return false;
        tocados.add(j); ms[j].time = ahora[k][0];
        return true;
      });
      if (ok) x.momentos = ms;
      if ([x.titulo, x.relato, ...(x.aclaraciones || []).map((y) => y.texto)].some((t) => HORA.test(t || ''))) revisar.push(`Día ${x.dia}: cambió un horario y el texto nombra una hora`);
    }
    if (v.dia !== x.dia) cambios.push(`${nombreDia(x)} pasa del día ${v.dia} al día ${x.dia}`);
  });
  for (const x of distintos) {
    escribir.dias.add(x.dia);
    if (cambios.some((c) => c.startsWith(`Día ${x.dia}: cambió el detalle`))) continue;
    const j = [...libres].find((k) => viejos[k].dia === x.dia);
    if (j === undefined) { cambios.push(`Día ${x.dia}: nuevo · ${nombreDia(x)}`); continue; }
    libres.delete(j);
    const a = nombreDia(viejos[j]), b = nombreDia(x);
    cambios.push(a === b ? `Día ${x.dia}: cambió dónde empieza o termina ${b}` : `Día ${x.dia}: ahora ${b} (antes ${a})`);
  }
  for (const j of libres) cambios.push(`Se sacó ${nombreDia(viejos[j])} (era el día ${viejos[j].dia})`);

  // ----- ciudades y sus capítulos -----
  const cv = ant.ciudades || [], ciudades = unir(cv, d.ciudades, (c) => normalizar(c.nombre));
  const capsGuardados = new Set();
  d.ciudades.forEach((c, i) => {
    if (!ciudades.par.has(i)) { escribir.tramos.add(i + 1); return; }
    const j = ciudades.par.get(i), v = cv[j], cap = capDeTramo(d, i), vcap = capDeTramo(ant, j);
    c.titulo = v.titulo || c.titulo; c.linea = v.linea || ''; c.tags = v.tags || []; c.foto = v.foto || c.foto;
    if (cap && vcap) { cap.titulo = vcap.titulo || cap.titulo; cap.copy = vcap.copy || ''; cap.foto = vcap.foto || cap.foto; capsGuardados.add(cap); }
    if (v.noches !== c.noches) {
      cambios.push(`${c.nombre}: ${v.noches} → ${c.noches} ${c.noches === 1 ? 'noche' : 'noches'}`);
      if ([c.titulo, c.linea, cap && cap.copy].some((t) => DURACION.test(t || ''))) escribir.tramos.add(i + 1);
    } else if (sinRedactar && !c.linea && !(cap && cap.copy)) escribir.tramos.add(i + 1);
  });
  // Ciudad de paso (Lima, antes del vuelo): no es una estadía, se une por nombre.
  for (const cap of capsDe(d).filter((x) => x.tramo === null)) {
    const v = capsDe(ant).find((x) => !x.tramo && normalizar(x.ciudad) === normalizar(cap.ciudad));
    if (v) { cap.foto = v.foto || cap.foto; cap.titulo = v.titulo || cap.titulo; cap.copy = v.copy || ''; capsGuardados.add(cap); }
  }

  // ----- textos del viaje entero -----
  d.recorrido = { ...d.recorrido, copy: (ant.recorrido && ant.recorrido.copy) || '' };
  d.final = { ...d.final, titulo: (ant.final && ant.final.titulo) || '', nota: (ant.final && ant.final.nota) || '' };
  for (const k of ['incluye', 'precio']) if (ant[k] && ant[k].copy) d[k].copy = ant[k].copy;
  if (ant.slug) d.slug = ant.slug;
  if (ant.pagos_incluidos) d.pagos_incluidos = ant.pagos_incluidos;
  // Lo que se corrigió a mano y la cotización no cambió.
  if (h) {
    if (ant.cliente !== h.cliente && h.cliente === d.cliente) d.cliente = ant.cliente;
    if (ant.incluye && ant.incluye.no_incluye !== h.no_incluye && h.no_incluye === d.incluye.no_incluye) d.incluye.no_incluye = ant.incluye.no_incluye;
    if (ant.precio && ant.precio.nota !== h.nota && h.nota === d.precio.nota) d.precio.nota = ant.precio.nota;
  }
  d = ajustar(d);   // devuelve una copia: de acá en más se buscan los bloques en la nueva
  const dias = new Map(diasDe(d).map((x) => [x.dia, x]));
  const guardados = new Set([...conservados].map((x) => x.dia));

  // ----- textos que quedaron viejos -----
  // Nombran un hotel o un lugar que estaba en el viaje y ya no está.
  const antesHoteles = hotelesDe(ant), ahoraHoteles = hotelesDe(d);
  const hotelesIdos = [...antesHoteles].filter((x) => !ahoraHoteles.has(x));
  const antesLugares = lugaresDelViaje(ant), ahoraLugares = lugaresDelViaje(d);
  const viejo = (t, ctx = '') => !!t && (hotelesIdos.some((x) => normalizar(t).includes(normalizar(x))) || lugaresDe(t, ctx).some((l) => antesLugares.has(l.id) && !ahoraLugares.has(l.id)));
  for (const n of guardados) {
    const x = dias.get(n), b = base.get(n), ctx = `${x.ciudad || ''} ${x.empieza_en || ''}`;
    if (x.aclaraciones) x.aclaraciones = x.aclaraciones.filter((a) => !viejo(a.texto, ctx));
    if (x.kind === 'libre') continue;
    if (textoDia(x).some((t) => viejo(t, ctx)) || (sinRedactar && igual(textoDia(x), textoDia(b)))) { escribir.dias.add(n); [x.kicker, x.titulo, x.relato] = textoDia(b); }
  }
  d.ciudades.forEach((c, i) => { const cap = capDeTramo(d, i); if ([c.titulo, c.linea, cap && cap.copy].some((t) => viejo(t, c.nombre))) escribir.tramos.add(i + 1); });
  for (const k of escribir.tramos) {
    const c = d.ciudades[k - 1], cap = capDeTramo(d, k - 1);
    c.titulo = c.nombre; c.linea = ''; if (cap) { cap.titulo = c.nombre; cap.copy = ''; }
  }
  const otroViaje = viejos.length !== deAhora.length || !igual(cv.map((c) => normalizar(c.nombre)), d.ciudades.map((c) => normalizar(c.nombre)));
  if (otroViaje || viejo(d.recorrido.copy) || (sinRedactar && !d.recorrido.copy)) { escribir.recorrido = true; d.recorrido.copy = ''; }
  if (otroViaje || viejo(d.final.titulo) || (sinRedactar && !d.final.titulo)) { escribir.final = true; d.final.titulo = ''; }
  if (viejo(d.final.nota)) d.final.nota = '';
  if (viejo(d.incluye.copy)) d.incluye.copy = '';
  if (viejo(d.precio.copy) || (!igual(precioDe(ant), precioDe(d)) && /\d/.test(d.precio.copy || ''))) d.precio.copy = '';
  // Un día libre dice "Día libre" y nada más: no hay nada que redactar.
  for (const n of [...escribir.dias]) if (dias.get(n).kind === 'libre') escribir.dias.delete(n);

  // ----- fotos: lo conservado queda con las suyas; lo nuevo toma otra si la que le tocó ya está usada -----
  const fotoAnt = ant.portada && ant.portada.foto, lugarFoto = idFoto(fotoAnt).replace(/-\d+$/, '');
  if (fotoAnt && (!h || fotoAnt !== h.portada) && (!lugarFoto || ahoraLugares.has(lugarFoto))) d.portada.foto = fotoAnt;
  const tramosGuardados = new Set([...capsGuardados].map((x) => x.n));
  sinRepetir(d, { dias: guardados, caps: tramosGuardados });

  // ----- qué cambió, para mostrarlo -----
  if ((ant.plantilla || 1) !== (d.plantilla || 1)) cambios.push('Pasó al diseño nuevo de la propuesta');
  const pa = ant.precio || {}, pn = d.precio;
  const va = ant.viaje || {}, vn = d.viaje;
  if (pa.totalPP !== pn.totalPP) cambios.push(`Precio por persona: ${usd(pa.totalPP)} → ${usd(pn.totalPP)}`);
  else if (pa.totalGrupo !== undefined && pa.totalGrupo !== pn.totalGrupo) cambios.push(`Precio total: ${usd(pa.totalGrupo)} → ${usd(pn.totalGrupo)}`);
  else if (!igual(pa.filas, pn.filas)) cambios.push('Detalle de precios');
  if (va.fechas !== vn.fechas) cambios.push(`Fechas: ${va.fechas || 'sin fecha'} → ${vn.fechas}`);
  if (va.pasajeros !== vn.pasajeros) { cambios.push(`Pasajeros: ${va.pasajeros} → ${vn.pasajeros}`); revisar.push('Cambió la cantidad de pasajeros: fijate que ningún texto nombre la cantidad anterior'); }
  const entran = [...ahoraHoteles].filter((x) => !antesHoteles.has(x));
  if (hotelesIdos.length || entran.length) cambios.push(hotelesIdos.length && entran.length ? `Hotel: ${hotelesIdos.join(', ')} → ${entran.join(', ')}` : entran.length ? `Hotel nuevo: ${entran.join(', ')}` : `Se sacó el hotel: ${hotelesIdos.join(', ')}`);
  const vuelos = (x) => (x.flujo || []).filter((y) => y.t === 'vuelo').map((y) => [y.dia, y.texto, y.detalle, y.precio]);
  if (!igual(vuelos(ant), vuelos(d))) cambios.push('Vuelos');
  const inc = (x) => [x.incluye && x.incluye.items, x.incluye && x.incluye.no_incluye];
  if (!igual(inc(ant), inc(d))) cambios.push('Qué incluye y qué no');
  if (va.inicio !== vn.inicio) {
    const conFecha = [...guardados].filter((n) => { const x = dias.get(n); return [...textoDia(x), ...(x.aclaraciones || []).map((a) => a.texto), ...pasosDe(x).flat()].some((t) => FECHA.test(t || '')); });
    if (conFecha.length) revisar.push(`Cambió la fecha del viaje y el texto nombra un día o un mes: día ${conFecha.sort((a, b) => a - b).join(', ')}`);
  }
  if (!h && deOpus && conservados.size) revisar.push('Esta propuesta es de antes de este cambio y tiene el cronograma escrito por Claude: fijate que los horarios sigan bien');
  return { datos: d, escribir: { recorrido: escribir.recorrido, final: escribir.final, tramos: [...escribir.tramos].sort((a, b) => a - b), dias: [...escribir.dias].sort((a, b) => a - b) }, cambios, revisar };
}
const precioDe = (d) => [d.precio && d.precio.totalPP, d.precio && d.precio.totalGrupo];

function sinRepetir(d, guardados) {
  const usadas = new Set(), usada = (u) => usadas.has(clave(u)), tomar = (u) => { if (u) usadas.add(clave(u)); return u; };
  const libre = (u, conPrimera) => { const xs = fotosDe(idFoto(u).replace(/-\d+$/, '')) || []; return xs.slice(1).find((x) => !usada(x)) || (conPrimera && xs[0] && !usada(xs[0]) ? xs[0] : ''); };
  const nuevos = [];
  tomar(d.portada && d.portada.foto);
  for (const x of d.flujo) {
    if (x.t === 'cap') { if (guardados.caps.has(x.n)) tomar(x.foto); else nuevos.unshift(x); }
    if (x.t !== 'dia') continue;
    if (!guardados.dias.has(x.dia)) { nuevos.push(x); continue; }
    tomar(x.foto); (x.galeria || []).forEach((g) => tomar(g && g.src)); (x.momentos || []).forEach((m) => tomar(m.image));
  }
  for (const x of nuevos) {
    // Sin otra libre del mismo lugar, repetir antes que dejar el día o el capítulo sin foto.
    if (idFoto(x.foto) && usada(x.foto)) x.foto = libre(x.foto, true) || x.foto;
    tomar(x.foto);
    if (x.t === 'cap') { const c = x.tramo && d.ciudades[x.tramo - 1]; if (c) c.foto = x.foto; continue; }
    for (const m of x.momentos || []) if (m.image) { if (usada(m.image)) m.image = libre(m.image, false); tomar(m.image); }
    x.galeria = (x.galeria || []).filter((g) => g && g.src && !usada(g.src) && tomar(g.src));
  }
}

// Pone lo que escribió la IA, solo donde se le pidió. textos: lo que devuelve validarTextos.
export function ponerTextos(datos, textos, escribir) {
  const d = copia(datos);
  if (escribir.recorrido && textos.recorrido) d.recorrido.copy = textos.recorrido;
  if (escribir.final && textos.final && textos.final.titulo) d.final.titulo = textos.final.titulo;
  for (const k of escribir.tramos) {
    const c = d.ciudades[k - 1], t = (textos.ciudades || []).find((x) => x.tramo === k), cap = capDeTramo(d, k - 1);
    if (!t) continue;
    if (t.titulo) c.titulo = t.titulo;
    c.linea = t.linea || c.linea;
    if (cap) { cap.titulo = c.titulo; cap.copy = t.copy || cap.copy; }
  }
  for (const x of diasDe(d)) {
    const t = escribir.dias.includes(x.dia) && (textos.dias || []).find((y) => y.dia === x.dia);
    if (t) for (const k of ['kicker', 'titulo', 'relato']) if (t[k]) x[k] = t[k];
  }
  return d;
}
// Dos versiones que el cliente vería iguales: sin mirar el orden de los campos ni la huella del armado.
const enOrden = (v) => (Array.isArray(v) ? v.map(enOrden) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, enOrden(v[k])])) : v);
export const mismaPropuesta = (a, b) => igual(enOrden({ ...a, armado: null }), enOrden({ ...b, armado: null }));

export const hayQueEscribir = (e) => e.recorrido || e.final || e.tramos.length > 0 || e.dias.length > 0;
