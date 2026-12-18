// Rehace los pedidos de Mireia (34) y Saul (32) con el Pre-pedido, sobre los datos reales de D1, y muestra la versión 1.
// Uso: node crm/banco/rehacer-pedidos.mjs <carpeta con los .json de ct_*>   (ver datos-reales.mjs)
import { baseCompleta, TOKENS } from './base.mjs';
import { cargarReales } from './datos-reales.mjs';
import { onRequest as ct } from '../../functions/api/ct/[[ruta]].js';

const carpeta = process.argv[2];
if (!carpeta) { console.error('falta la carpeta con los .json'); process.exit(1); }
const { DB, env } = baseCompleta();
cargarReales(DB, carpeta);
const llamar = async (metodo, ruta, body) => {
  const r = await ct({ request: new Request(`http://x/api/ct/${ruta}`, { method: metodo, headers: { 'x-crm-token': TOKENS.admin, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params: { ruta: ruta.split('/') } });
  const j = await r.json(); if (r.status >= 400) throw new Error(`${ruta}: ${j.error}`); return j;
};
const id = (nombre) => DB.sqlite.prepare(`SELECT id FROM ct_servicios WHERE nombre = ? AND activo = 1`).get(nombre)?.id;
const web = (wid, dia) => ({ web_id: wid, web_dia: dia });
const d = (desde, hasta, medio, tours = []) => ({ desde, hasta, medio, tours });

export const MIREIA = { nombre: 'Mireia (Pre-pedido)', pasajeros: 5, fecha_inicio: '2027-04-01', origen: 'manual', plan: { hoteles: false, nivel: 'confort', dias: [
  d('Llegada', 'Lima', 'propio'), d('Lima', 'Lima', null, [{ servicio_id: id('City Tour Lima') }]),
  d('Lima', 'Ica', 'incluido', [{ servicio_id: id('Paracas - Ica - Huacachina 2D/1N') }]), d('Ica', 'Arequipa', 'propio', [{ parte: 2, de: 2 }]),
  d('Arequipa', 'Arequipa', null, [{ servicio_id: id('Arequipa Ciudad y Campiña en Bus Mirador') }]), d('Arequipa', 'Arequipa', null, [web('canon-del-colca-full-day', 1)]),
  d('Arequipa', 'Puno', 'propio'), d('Puno', 'Amantaní', 'incluido', [{ servicio_id: id('Puno 2D/1N (Uros, Amantaní, Taquile)') }]), d('Amantaní', 'Puno', 'incluido', [{ parte: 2, de: 2 }]),
  d('Puno', 'Cusco', 'bus_turistico'), d('Cusco', 'Cusco', null, [{ servicio_id: id('City Tour Cusco') }]),
  d('Cusco', 'Aguas Calientes', 'tren', [{ servicio_id: id('Valle Sagrado Tradicional') }]),
  d('Aguas Calientes', 'Cusco', 'incluido', [{ servicio_id: 92 }]), d('Cusco', 'Cusco', null, [{ servicio_id: id('Laguna Humantay') }]),
  d('Cusco', 'Cusco', null, [{ servicio_id: id('Montaña de 7 Colores') }]), d('Cusco', 'Lima', 'propio'), d('Lima', 'Lima'), d('Lima', 'Salida', 'propio'),
] } };
export const SAUL = { nombre: 'Saul (Pre-pedido)', pasajeros: 2, fecha_inicio: '2027-01-13', origen: 'manual', plan: { hoteles: false, nivel: 'confort', dias: [
  d('Llegada', 'Cusco', 'avion', [{ servicio_id: id('City Tour Cusco') }]), d('Cusco', 'Cusco', null, [{ texto: 'Mountain View con picnic en Maras' }]),
  d('Cusco', 'Aguas Calientes', 'tren', [{ servicio_id: id('Valle Sagrado VIP + Maras Moray') }]), d('Aguas Calientes', 'Cusco', 'incluido', [{ servicio_id: 92 }]),
  d('Cusco', 'Cusco', null, [{ servicio_id: id('Cuatrimotos Montaña de Colores + Valle Rojo') }]), d('Cusco', 'Lima', 'avion'),
] } };

for (const p of [MIREIA, SAUL]) {
  const r = await llamar('POST', 'pedidos', p);
  const v = await llamar('GET', `cotizaciones/${r.cotizacion_id}`);
  console.log(`\n== ${p.nombre}: pedido ${r.id}, cotización ${r.cotizacion_id} · venta USD ${(v.totales.venta_cent / 100).toFixed(2)} · A confirmar ${v.totales.sin_confirmar}`);
  for (const l of v.lineas) console.log(`  d${String(l.dia).padStart(2)} ${l.tipo.padEnd(8)} ${String(l.servicio_id ?? '').padEnd(4)} ${l.descripcion}${l.sin_confirmar ? '  [A confirmar]' : ''}${l.problema ? `  (${l.problema})` : ''} · ${(l.venta_cent / 100).toFixed(2)}`);
  if (v.cotizacion.avisos.length) console.log('  avisos:', v.cotizacion.avisos.join(' | '));
  const ped = (await llamar('GET', `pedidos/${r.id}`)).pedido;
  console.log('  destinos:', JSON.stringify(ped.destinos), '· dias', ped.dias, '· hotel', ped.categoria_hotel);
}
