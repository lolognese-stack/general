// Reglas de Follow Me Ads: cálculo puro, sin base. Lo usa /api/anuncios-creativos y /api/anuncios.
//
// Salen de la masterclass de FM Ads. Lo que el documento no fija con un número está marcado como PROPIO.

export const CONVERSION = 0.01;              // 1 % de los seguidores nuevos termina comprando (referencia del documento)
export const TESTEO_MIN = 30;                // un creativo se da por testeado entre USD 30 y 50
export const FRECUENCIA_ALERTA = 1.6;
export const CTR_BAJO = 0.5;
export const CTR_ALTO = 5;
export const ROI_ESCALAR = 5;
export const SUBA_COSTO = 1.5;               // PROPIO: "se disparó" = los últimos 3 días cuestan 50 % más que los anteriores
export const CAIDA_CTR = 0.75;               // PROPIO: "cayó" = los últimos 3 días rinden 25 % menos que los anteriores
export const CALIDAD_MIN = 0.5;              // PROPIO: menos de la mitad encaja = no es el público
export const REVISADOS_MIN = 10;             // PROPIO: con menos perfiles mirados la calidad no se juzga

// Costo por seguidor objetivo sobre la ganancia por venta. El documento paga 1 a 3 USD (tope 5) por un seguidor
// que deja 10 USD esperados: se usa esa misma proporción.
export function objetivoCps(ganancia, conversion = CONVERSION) {
  if (!(ganancia > 0)) return null;
  const valor = ganancia * conversion;
  const r = (x) => Math.round(x * 100) / 100;
  return { ganancia, conversion, valor: r(valor), desde: r(valor * 0.1), hasta: r(valor * 0.3), tope: r(valor * 0.5) };
}

const suma = (ds, k) => ds.reduce((s, d) => s + (Number(d[k]) || 0), 0);
function tasas(ds) {
  const inv = suma(ds, 'inversion'), seg = suma(ds, 'seguidores'), imp = suma(ds, 'impresiones'), cl = suma(ds, 'clicks');
  const fr = ds.map((d) => d.frecuencia).filter((v) => v != null);
  return { gasto: inv, seguidores: seg, cps: seg ? inv / seg : null, ctr: imp ? (cl / imp) * 100 : null, frecuencia: fr.length ? fr.reduce((a, b) => a + Number(b), 0) / fr.length : null };
}

// Métricas de un creativo a partir de sus días cargados, más la comparación de los últimos 3 contra los anteriores.
export function metricas(dias) {
  const ds = dias.filter((d) => Number(d.inversion) > 0).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const total = tasas(ds);
  const hayTendencia = ds.length >= 6;
  return { ...total, dias: ds.length, haySeguidores: ds.some((d) => d.seguidores != null), ultimos: tasas(ds.slice(-3)), previos: hayTendencia ? tasas(ds.slice(0, -3)) : null };
}

// Qué hacer con el creativo. k: cola | testeo | seguir | mirar | rotar | apagar | ganador
export function aviso(c, m, obj) {
  if (!c.inicio) return { k: 'cola', titulo: 'En cola', txt: 'Todavía no corre.' };
  if (!m.dias) return { k: 'testeo', titulo: 'Faltan datos', txt: 'Cargá en la planilla lo de Ads Manager desde el día que arrancó.' };
  if (!m.haySeguidores) return { k: 'testeo', titulo: 'Faltan datos', txt: 'Cargá en la planilla los seguidores que trajo el anuncio.' };
  if (m.gasto < TESTEO_MIN) return { k: 'testeo', titulo: 'En testeo', txt: `Falta gastar USD ${Math.ceil(TESTEO_MIN - m.gasto)} para poder decidir. No lo toques.` };
  if (c.revisados >= REVISADOS_MIN && c.encajan / c.revisados < CALIDAD_MIN) return { k: 'rotar', titulo: 'Rotar', txt: 'Menos de la mitad de los seguidores revisados son tu público.' };
  if (!m.seguidores) return { k: 'apagar', titulo: 'Apagar', txt: 'Ya pasó el testeo y no trajo seguidores.' };
  const u = m.ultimos, p = m.previos, frec = u.frecuencia ?? m.frecuencia;
  const subio = !!p && p.cps != null && (u.cps == null || u.cps >= p.cps * SUBA_COSTO);
  const cayoCtr = !!p && p.ctr != null && u.ctr != null && u.ctr <= p.ctr * CAIDA_CTR;
  if (obj && m.cps > obj.tope) return { k: 'apagar', titulo: 'Apagar', txt: 'El costo por seguidor pasa el tope para tu ganancia.' };
  if (frec >= FRECUENCIA_ALERTA && (subio || cayoCtr)) return { k: 'rotar', titulo: 'Rotar', txt: 'La misma gente lo ve varias veces y ya rinde menos. Mismo ángulo, otro gancho.' };
  if (subio) return { k: 'rotar', titulo: 'Rotar', txt: 'El costo por seguidor se disparó en los últimos 3 días. Mismo ángulo, otra presentación.' };
  if (m.ctr != null && m.ctr < CTR_BAJO) return { k: 'rotar', titulo: 'Rotar', txt: 'Casi nadie hace clic: el gancho no engancha.' };
  if (frec >= FRECUENCIA_ALERTA) return { k: 'mirar', titulo: 'Mirar de cerca', txt: 'La frecuencia está alta pero las métricas siguen sanas. Todavía no lo cambies.' };
  if (obj && m.cps < obj.desde) return { k: 'mirar', titulo: 'Revisar calidad', txt: 'Seguidor muy barato: puede estar entrando gente que no es tu público.' };
  if (m.ctr != null && m.ctr > CTR_ALTO) return { k: 'mirar', titulo: 'Revisar calidad', txt: 'CTR muy alto: le está hablando a todo el mundo.' };
  if (obj && m.cps > obj.hasta) return { k: 'mirar', titulo: 'Mirar de cerca', txt: 'Está arriba del objetivo, pero debajo del tope.' };
  if (!(c.revisados >= REVISADOS_MIN)) return { k: 'seguir', titulo: 'Falta la calidad', txt: 'El costo está bien. Revisá 20 perfiles de los seguidores nuevos y anotá cuántos son tu público.' };
  return { k: 'ganador', titulo: 'Funciona', txt: 'Costo y calidad en objetivo. Hacé variantes del mismo ángulo.' };
}
