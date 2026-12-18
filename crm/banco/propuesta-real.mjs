// Rehace una propuesta ya publicada con los datos reales de D1 (volcados con wrangler) y mira lo que sale: pasos con foto,
// fotos repetidas y la página dibujada. Es la prueba de que un cambio en las fotos o los pasos no rompe las propuestas de verdad.
// Uso: node crm/banco/propuesta-real.mjs <carpeta con los .json de ct_*> <pedido_id>[,<pedido_id>...] [carpeta de salida]
//   (las tablas: ct_servicios, ct_tarifas, ct_hoteles, ct_hotel_tarifas, ct_web_productos, ct_web_dias, ct_reglas, ct_config,
//    ct_temporadas, ct_pedidos, ct_cotizaciones, ct_lineas, ct_propuestas; ver datos-reales.mjs)
// Con MODO=fotos solo le pone las fotos nuevas a lo publicado (lo que se hace en producción con una propuesta ya redactada) y
// comprueba que no cambió nada más; sin MODO la rehace desde sus líneas con los textos que tenía (conservar_textos), sin IA.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { baseCompleta, TOKENS } from './base.mjs';
import { cargarReales, TABLAS } from './datos-reales.mjs';
import { onRequest as ct } from '../../functions/api/ct/[[ruta]].js';
import { renderPagina } from '../../functions/_lib/propuesta-pagina.js';
import { recorridoHtml, fotosDe, paradasDe } from '../../functions/_lib/ct-mapa.js';

const [, , carpeta, pedidos, salida = 'salida-propuestas'] = process.argv;
if (!carpeta || !pedidos) { console.error('uso: propuesta-real.mjs <carpeta> <pedido[,pedido]> [salida]'); process.exit(1); }
const { DB, env } = baseCompleta();
cargarReales(DB, carpeta, { tablas: [...TABLAS, 'ct_pedidos', 'ct_cotizaciones', 'ct_lineas', 'ct_propuestas'] });
const llamar = async (metodo, ruta, body) => {
  const r = await ct({ request: new Request(`http://x/api/ct/${ruta}`, { method: metodo, headers: { 'x-crm-token': TOKENS.admin, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params: { ruta: ruta.split('/') } });
  const j = await r.json(); if (r.status >= 400) throw new Error(`${ruta}: ${j.error}`); return j;
};
mkdirSync(salida, { recursive: true });
for (const pid of pedidos.split(',')) {
  const fila = DB.sqlite.prepare('SELECT id, slug FROM ct_propuestas WHERE pedido_id = ? ORDER BY id DESC LIMIT 1').get(Number(pid));
  const r = process.env.MODO === 'fotos' ? await llamar('POST', `propuestas/${fila.id}/fotos`) : await llamar('POST', `pedidos/${pid}/propuesta`, { con_ia: false, conservar_textos: true });
  const d = JSON.parse(DB.sqlite.prepare('SELECT borrador_json FROM ct_propuestas WHERE id = ?').get(r.id).borrador_json);
  if (process.env.MODO === 'fotos') {
    // Solo cambian las fotos: sin ellas, la propuesta tiene que ser idéntica a la publicada.
    const sinFotos = (o) => JSON.stringify(o, (k, v) => (/^(foto|image|src|galeria)$/.test(k) ? undefined : v));
    const pub = JSON.parse(DB.sqlite.prepare('SELECT datos_json FROM ct_propuestas WHERE id = ?').get(r.id).datos_json);
    console.log(`\n(lo que no es foto, ${sinFotos(pub) === sinFotos(d) ? 'IDÉNTICO' : 'DISTINTO'} a lo publicado)`);
  }
  // Todas las fotos de lugares que muestra la página (el avión y los hoteles no cuentan).
  const vistas = [];
  const ver = (u, donde) => { if (u && /\/p-assets\/fotos\//.test(u)) vistas.push([u, donde]); };
  ver(d.portada && d.portada.foto, 'portada');
  d.ciudades.forEach((c) => ver(c.foto, `tarjeta ${c.nombre}`));
  for (const x of d.flujo) {
    if (x.t === 'cap') ver(x.foto, `capítulo ${x.ciudad}`);
    if (x.t === 'dia') { ver(x.foto, `día ${x.dia}`); (x.galeria || []).forEach((g) => ver(g.src, `día ${x.dia} galería`)); (x.momentos || []).forEach((m) => ver(m.image, `día ${x.dia} paso «${m.title}»`)); }
  }
  for (const p of paradasDe(d)) ver(fotosDe(p.id)[0], `mapa ${p.nombre}`);
  // Una foto puede repetirse entre capítulo, tarjeta y mapa (es la misma del lugar); en cualquier otro sitio no.
  const familia = (donde) => (/^(capítulo|tarjeta|mapa|portada)/.test(donde) ? 'lugar' : donde);
  const por = new Map();
  for (const [u, donde] of vistas) (por.get(u) || por.set(u, []).get(u)).push(donde);
  const repetidas = [...por].filter(([, ds]) => new Set(ds.map(familia)).size > 1 || ds.filter((x) => familia(x) !== 'lugar').length > 1);
  const pasosConFoto = d.flujo.filter((x) => x.t === 'dia').flatMap((x) => (x.momentos || []).filter((m) => m.image).map((m) => `d${x.dia} ${m.title}`));
  console.log(`\n== pedido ${pid} (${fila && fila.slug}): ${d.flujo.filter((x) => x.t === 'dia').length} días, ${vistas.length} fotos, ${pasosConFoto.length} pasos con foto, ${repetidas.length} repetidas`);
  for (const x of d.flujo.filter((y) => y.t === 'dia')) console.log(`  día ${String(x.dia).padStart(2)} ${String(x.titulo).slice(0, 40).padEnd(40)} foto ${x.foto.split('/').pop()}  galería ${(x.galeria || []).length}  pasos ${(x.momentos || []).map((m) => (m.image ? `[${m.image.split('/').pop().replace('.webp', '')}] ` : '') + m.title).join(' | ')}`);
  for (const [u, ds] of repetidas) console.log(`  REPETIDA ${u.split('/').pop()}: ${ds.join(' / ')}`);
  writeFileSync(path.join(salida, `propuesta-${pid}.json`), JSON.stringify(d));
  const html = renderPagina(d, { slug: (fila && fila.slug) || 'x', hoy: '2026-12-15' }).replace(/https:\/\/crm-plantilla\.pages\.dev\/p-assets\//g, '../p-assets/');
  writeFileSync(path.join(salida, `propuesta-${pid}.html`), html);
}
