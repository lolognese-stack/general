// Prueba de punta a punta del Proyecto de propuestas con datos reales de producción, en el banco local (sin tocar prod):
// contexto con la llave → PUT de un borrador de ejemplo → página en celular (captura) → retoque "de Lorenzo" → publicar → métrica.
// Uso: node crm/banco/propuesta-ia-real.mjs <carpeta con los .json> <pedido> [carpeta de salida]
//   La carpeta: las tablas de datos-reales.mjs + ct_pedidos, ct_cotizaciones, ct_lineas, ct_propuestas, ct_pedido_estados y,
//   del pedido, leads, wa_conversaciones, wa_mensajes, wa_reportes, wa_analisis, radar_reportes, waweb_chats, waweb_mensajes,
//   chat_mensajes (wrangler d1 execute crm-plantilla --remote --json --command "SELECT …" > <tabla>.json).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { baseCompleta, TOKENS } from './base.mjs';
import { cargarReales, TABLAS } from './datos-reales.mjs';
import { onRequest as ia } from '../../functions/api/ia/[[ruta]].js';
import { onRequest as ct } from '../../functions/api/ct/[[ruta]].js';
import { renderPagina } from '../../functions/_lib/propuesta-pagina.js';
import { lugaresDe } from '../../functions/_lib/ct-mapa.js';
import { esLogistica } from '../../functions/_lib/ct-fotos.js';

const [, , carpeta, pedidoTxt, salida = 'salida-propuesta-ia'] = process.argv;
if (!carpeta || !pedidoTxt) { console.error('uso: propuesta-ia-real.mjs <carpeta> <pedido> [salida]'); process.exit(1); }
const pedido = Number(pedidoTxt);
mkdirSync(salida, { recursive: true });
const { DB, env } = baseCompleta();
const EXTRA = ['ct_pedidos', 'ct_cotizaciones', 'ct_lineas', 'ct_propuestas', 'ct_pedido_estados', 'leads', 'wa_conversaciones', 'wa_mensajes', 'wa_reportes', 'wa_analisis', 'radar_reportes', 'waweb_chats', 'waweb_mensajes', 'chat_mensajes'];
cargarReales(DB, carpeta, { tablas: [...TABLAS, ...EXTRA] });
env.CRM_PROPUESTAS_IA_TOKEN = 'tok-ia-local';
const llamar = async (fn, zona, metodo, ruta, { token, body } = {}) => {
  const r = await fn({ request: new Request(`http://crm.local/api/${zona}/${ruta}`, { method: metodo, headers: { 'x-crm-token': token, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params: { ruta: ruta.split('?')[0].split('/') } });
  return { status: r.status, j: await r.json() };
};
const conIA = (m, ruta, o = {}) => llamar(ia, 'ia', m, ruta, { token: env.CRM_PROPUESTAS_IA_TOKEN, ...o });
const conEquipo = (m, ruta, o = {}) => llamar(ct, 'ct', m, ruta, { token: TOKENS.admin, ...o });
const paso = (t) => console.log(`\n== ${t}`);

// 1) contexto
paso(`contexto #${pedido} con la llave`);
const c = await conIA('GET', `pedidos/${pedido}/contexto`);
if (c.status !== 200) throw new Error(JSON.stringify(c.j));
writeFileSync(path.join(salida, `contexto-${pedido}.md`), c.j.markdown);
const J = c.j.json;
console.log(`markdown ${c.j.markdown.length} caracteres · chat ${J.chat.length} msj · después de la propuesta ${J.despues_de_la_propuesta.length} (${J.despues_de_la_propuesta.filter((m) => m.pregunta).length} preguntas) · ${J.dias.length} días · ${J.fichas_web.length} fichas · ${J.lugares_y_fotos.length} lugares`);
const sensibles = [/pasaporte"?\s*:/i, /nacimiento"?\s*:/i, /neto_cent/, /ganancia/i, /margen_pct/];
for (const re of sensibles) if (re.test(JSON.stringify(J))) throw new Error(`el contexto trae algo sensible: ${re}`);
console.log('sin pasaportes, nacimientos, netos ni márgenes: ok');
console.log('se paga allá en este viaje:', (J.se_paga_en_destino.en_este_viaje || { items: [] }).items.map((x) => `día ${x.dia} ${x.concepto}`).join(' · ') || '(nada)');

// 2) borrador de ejemplo (lo que haría Opus, armado a mano desde el contexto: cronograma con lugar, aclaraciones del checklist)
paso('PUT de un borrador de ejemplo');
const ids = new Set(J.lugares_y_fotos.map((x) => x.id));
const dias = J.dias.filter((d) => d.tipo !== 'libre').map((d) => ({
  dia: d.dia,
  cronograma: d.cronograma.slice(0, 10).map((m) => {
    const l = esLogistica(m.titulo) ? null : lugaresDe(m.titulo, `${d.ciudad} ${d.empieza_en}`).find((x) => ids.has(x.id) && x.tipo !== 'ciudad');
    return { hora: m.hora ? `${m.hora}${/aprox/.test(m.hora) ? '' : ' aprox.'}` : '', titulo: m.titulo, texto: (m.texto || '').replace(/\b(USD|S\/)\s?[\d.,]+/g, '').slice(0, 280), lugar: l ? l.id : '' };
  }),
  aclaraciones: [
    { tipo: 'recojo', texto: d.cronograma.some((m) => /recojo|recogida/i.test(m.titulo)) ? 'Te recogemos en tu hotel; la hora exacta te la confirma el guía la noche anterior.' : 'Te esperamos en el punto de encuentro del tour; te lo confirmamos al reservar.' },
    ...(d.llevar.length ? [{ tipo: 'llevar', texto: d.llevar.slice(0, 4).join(', ') }] : []),
  ],
}));
const put = await conIA('PUT', `pedidos/${pedido}/propuesta`, { body: { modelo: 'claude-opus-5-5', dias } });
console.log('PUT', put.status, put.status === 200 ? `propuesta ${put.j.propuesta_id} · ${put.j.estado} · avisos ${put.j.avisos.length}` : JSON.stringify(put.j).slice(0, 1500));
if (put.status !== 200) process.exit(1);
console.log('vista previa:', put.j.vista_previa);
put.j.avisos.slice(0, 8).forEach((a) => console.log('  aviso:', a));

// 3) la página en el celular (con los estilos de este árbol)
paso('página en celular');
const fila = DB.sqlite.prepare(`SELECT * FROM ct_propuestas WHERE id = ?`).get(put.j.propuesta_id);
const datos = JSON.parse(fila.borrador_json);
let html = renderPagina(datos, { slug: fila.slug, vista: true });
html = html.replace(/href="[^"]*\/p-assets\/ll\.css"/, `href="${pathToFileURL(path.resolve('p-assets/ll.css')).href}"`);
const archivo = path.resolve(salida, `propuesta-${pedido}.html`);
writeFileSync(archivo, html);
const fotosRepetidas = (() => { const us = []; for (const x of datos.flujo) { if (x.t === 'dia') us.push(x.foto, ...(x.galeria || []).map((g) => g.src), ...(x.momentos || []).map((m) => m.image)); if (x.t === 'cap') us.push(x.foto); } const b = us.filter((u) => /\/p-assets\/fotos\//.test(u || '')); return b.filter((u, i) => b.indexOf(u) !== i); })();
console.log(`fotos del banco repetidas: ${fotosRepetidas.length}`, fotosRepetidas.slice(0, 5));
console.log(`días con "Se paga allá": ${datos.flujo.filter((x) => x.t === 'dia' && (x.pagos || []).length).map((x) => x.dia).join(', ') || '-'} · bloque final: ${datos.pagosDestino ? datos.pagosDestino.items.length + ' ítems, total ' + datos.pagosDestino.totalUsd : 'no'}`);
try {
  const req = createRequire(path.join(process.env.USERPROFILE, 'repo', 'Guia Peru', 'package.json'));
  const puppeteer = req('puppeteer-core');
  const nav = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--allow-file-access-from-files'] });
  const pg = await nav.newPage();
  await pg.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  await pg.goto(pathToFileURL(archivo).href, { waitUntil: 'networkidle2', timeout: 60000 }).catch(() => {});
  await pg.evaluate(() => document.querySelectorAll('.rv').forEach((e) => e.classList.add('in')));
  // un día con aclaraciones y el bloque "Lo que pagas allá"
  for (const [sel, nombre] of [['.dx', 'dia-aclaraciones'], ['.alla', 'lo-que-pagas-alla']]) {
    const e = await pg.$(sel);
    if (e) { await e.scrollIntoView(); await new Promise((r) => setTimeout(r, 400)); await e.screenshot({ path: path.join(salida, `${nombre}-${pedido}.png`) }); console.log('captura', nombre); }
    else console.log('sin', sel);
  }
  await nav.close();
} catch (e) { console.log('sin captura:', String(e.message).slice(0, 200)); }

// 4) Lorenzo retoca un día y publica (en local): métrica de % cambiado
paso('retoque y publicación local');
const k = datos.flujo.findIndex((x) => x.t === 'dia' && x.kind !== 'libre' && x.relato);
await conEquipo('PUT', `propuestas/${fila.id}`, { body: { cambios: [{ ruta: `flujo.${k}.relato`, valor: `${datos.flujo[k].relato} Retoque de prueba.` }] } });
let pub = await conEquipo('POST', `propuestas/${fila.id}/publicar`, { body: { changelog: 'Prueba local del Proyecto de propuestas' } });
if (pub.status === 409) {
  console.log('bloqueada (como en prod):', pub.j.error, '→ se marca el chat como número de prueba solo en el banco');
  const wa = DB.sqlite.prepare(`SELECT c.wa_id FROM ct_pedidos p JOIN wa_conversaciones c ON c.id = p.conversacion_id WHERE p.id = ?`).get(pedido);
  DB.sqlite.prepare(`INSERT INTO setter_config (clave, valor, actualizado_en) VALUES ('numeros_prueba', ?, '') ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`).run(wa ? wa.wa_id : '0');
  pub = await conEquipo('POST', `propuestas/${fila.id}/publicar`, { body: { changelog: 'Prueba local del Proyecto de propuestas' } });
}
console.log('publicar', pub.status, pub.status === 200 ? `v${pub.j.version}` : JSON.stringify(pub.j));
const met = await conEquipo('GET', 'propuestas/metricas');
console.log('métricas:', JSON.stringify(met.j.propuestas.find((x) => x.pedido_id === pedido)));
