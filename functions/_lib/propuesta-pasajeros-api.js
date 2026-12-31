// Recibe los datos de los pasajeros que el cliente completa al final de su propuesta (POST /api/propuesta-reserva con tipo 'mp';
// la página lo manda a /api/propuesta-reserva/ y el rewrite de Vercel lo pasa al CRM, igual que los eventos de seguimiento).
//
// Todo sale de la propuesta publicada en el CRM (ct_propuestas.datos_json), nunca del navegador: cuántos pasajeros hay,
// el vencimiento y si la propuesta pide estos datos. Se valida de nuevo todo (validarEnvio) y se guarda cifrado.
// Sin PASAPORTES_KEY no se guarda nada (misma regla que la reserva de pasaportes). No se loguea el body.
import { hayClave } from './cifrado.js';
import { configEfectivo, configDe } from './propuesta-pagina.js';
import { detectarMachuPicchu, validarEnvio, guardarPasajeros, purgarPasajerosMP } from './propuesta-pasajeros.js';
import { SLUG, webhookDiscord, mandarDiscord, PROPUESTAS_URL } from './propuestas.js';

const hoyPe = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function recibirPasajeros({ env, b, waitUntil }) {
  if (!hayClave(env)) return json({ error: 'Todavía no podemos recibir los datos por acá. Escríbenos por WhatsApp y los tomamos por ahí.' }, 503);
  const slug = typeof b.slug === 'string' ? b.slug : '';
  if (!SLUG.test(slug) || slug.startsWith('_')) return json({ error: 'Propuesta inválida' }, 400);
  const fila = await env.DB.prepare('SELECT estado, datos_json FROM ct_propuestas WHERE slug = ?').bind(slug).first().catch(() => null);
  if (!fila || fila.estado !== 'publicada' || !fila.datos_json) return json({ error: 'No encontramos esta propuesta' }, 404);
  const d = parse(fila.datos_json, {});
  if (d.status === 'confirmada') return json({ error: 'Este viaje ya está confirmado. Si quieres cambiar algo, escríbenos por WhatsApp.' }, 409);
  if (d.validUntil && hoyPe() > d.validUntil) return json({ error: 'Esta propuesta venció. Escríbenos para actualizarla.', vencida: true }, 409);
  if (!detectarMachuPicchu(d).aplica) return json({ error: 'Esta propuesta no pide datos de pasajeros' }, 409);

  const conf = await env.DB.prepare(`SELECT valor FROM propuestas_config WHERE clave = 'plantilla'`).first().catch(() => null);
  const cfg = configDe(d, configEfectivo(parse(conf && conf.valor, null)));
  const v = validarEnvio(b, { terminosVersion: cfg.terminos.version });
  if (v.error) return json({ error: v.error }, v.cambioTerminos ? 409 : 400);

  const r = await guardarPasajeros(env, { slug, pasajeros: v.pasajeros, d, terminosVersion: cfg.terminos.version });

  // Seguimiento + aviso (como la reserva de siempre: sin límite de 6 h, cada envío importa).
  const prop = (await env.DB.prepare('SELECT numero, cliente FROM propuestas WHERE slug = ?').bind(slug).first().catch(() => null)) || { numero: d.numero, cliente: d.cliente };
  const quien = `${prop.cliente || slug}${prop.numero ? ` (N° ${prop.numero})` : ''}`;
  const n = v.pasajeros.length, cot = Number(d.viaje && d.viaje.pasajeros) || 0;
  const texto = `${quien} ${r.primera ? 'envió' : 'corrigió y volvió a enviar'} los datos de ${n} ${n === 1 ? 'pasajero' : 'pasajeros'} para Machu Picchu y aceptó los términos`
    + (cot && cot !== n ? ` (ojo: la cotización es para ${cot})` : '');
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO propuesta_eventos (slug, evento, detalle, dispositivo) VALUES (?, 'reserva', 'pasajeros', NULL)`).bind(slug),
    env.DB.prepare(`INSERT INTO propuesta_alertas (slug, tipo, texto) VALUES (?, 'reserva', ?)`).bind(slug, texto),
  ]).catch(() => {});
  const tareas = (async () => {
    await purgarPasajerosMP(env).catch(() => {});
    const url = await webhookDiscord(env).catch(() => null);
    if (url) await mandarDiscord(url, `**${texto}** · ver los datos en Propuestas del CRM\n<${PROPUESTAS_URL(env)}/${slug}/>`).catch(() => {});
  })();
  if (waitUntil) waitUntil(tareas); else await tareas;

  return json({ ok: true, pasajeros: n });
}
