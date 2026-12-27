import { checkToken, json } from '../_lib/auth.js';
import { planVigente } from '../_lib/objetivos-datos.js';
import { metricas, aviso, objetivoCps } from '../_lib/fm-ads.js';

// Creativos de Follow Me Ads (migración 108).
//
// GET    /api/anuncios-creativos            lista con métricas y aviso de cada uno
// POST   /api/anuncios-creativos            { pieza_id, presupuesto? } → queda en cola
// PATCH  /api/anuncios-creativos            { id, inicio?, fin?, presupuesto?, revisados?, encajan?, nota? }
// DELETE /api/anuncios-creativos?id=N       solo si nunca arrancó

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

async function objetivo(env) {
  try { const p = await planVigente(env.DB); return p ? objetivoCps(p.meta.ganancia_reserva) : null; } catch (e) { return null; }
}

async function lista(env) {
  let filas;
  try {
    filas = (await env.DB.prepare(
      `SELECT c.*, p.tema, p.formato, p.video_url, a.nombre AS angulo, a.categoria
         FROM anuncios_creativos c LEFT JOIN piezas p ON p.id = c.pieza_id LEFT JOIN angulos a ON a.id = p.angulo_id
        ORDER BY c.inicio IS NULL, c.inicio DESC, c.id`).all()).results;
  } catch (e) {
    return { creativos: null };   // la tabla no existe en este CRM: el panel no muestra el bloque
  }
  const obj = await objetivo(env);
  const inicios = filas.map((c) => c.inicio).filter(Boolean).sort();
  const dias = inicios.length
    ? (await env.DB.prepare(`SELECT fecha, inversion, impresiones, clicks, seguidores, frecuencia FROM anuncios_dia WHERE fecha >= ?`).bind(inicios[0]).all()).results
    : [];
  const corre = (c, f) => !!c.inicio && f >= c.inicio && (!c.fin || f <= c.fin);
  return {
    objetivo: obj,
    creativos: filas.map((c) => {
      const suyos = dias.filter((d) => corre(c, d.fecha));
      const m = metricas(suyos);
      // La planilla es por día, no por anuncio: si dos corrieron juntos, esos días cuentan en los dos.
      const compartidos = suyos.filter((d) => Number(d.inversion) > 0 && filas.some((o) => o.id !== c.id && corre(o, d.fecha))).length;
      return { ...c, metricas: m, compartidos, aviso: aviso(c, m, obj) };
    }),
  };
}

export async function onRequestGet({ request, env }) {
  if (!checkToken(request, env)) return json({ error: 'unauthorized' }, 401);
  return json(await lista(env));
}

export async function onRequestPost({ request, env }) {
  if (!checkToken(request, env)) return json({ error: 'unauthorized' }, 401);
  const b = await request.json().catch(() => ({})) || {};
  const pieza = Number(b.pieza_id), presupuesto = b.presupuesto == null ? 50 : Number(b.presupuesto);
  if (!Number.isInteger(pieza) || !(await env.DB.prepare('SELECT id FROM piezas WHERE id = ?').bind(pieza).first())) return json({ error: 'elegí una pieza' }, 400);
  if (!(presupuesto > 0)) return json({ error: 'presupuesto: número mayor a 0' }, 400);
  const now = new Date().toISOString();
  await env.DB.prepare('INSERT INTO anuncios_creativos (pieza_id, presupuesto, creado_en, actualizado_en) VALUES (?, ?, ?, ?)').bind(pieza, presupuesto, now, now).run();
  return json(await lista(env), 201);
}

export async function onRequestPatch({ request, env }) {
  if (!checkToken(request, env)) return json({ error: 'unauthorized' }, 401);
  const b = await request.json().catch(() => ({})) || {};
  const c = await env.DB.prepare('SELECT * FROM anuncios_creativos WHERE id = ?').bind(Number(b.id) || 0).first();
  if (!c) return json({ error: 'ese anuncio no existe' }, 404);
  const n = { ...c };
  for (const k of ['inicio', 'fin']) if (k in b) {
    if (b[k] && !FECHA.test(b[k])) return json({ error: `${k}: fecha inválida` }, 400);
    n[k] = b[k] || null;
  }
  for (const k of ['revisados', 'encajan', 'presupuesto']) if (k in b) {
    const v = b[k] === '' || b[k] == null ? null : Number(b[k]);
    if (v !== null && !(Number.isFinite(v) && v >= 0)) return json({ error: `${k}: número inválido` }, 400);
    n[k] = k === 'presupuesto' ? (v || 50) : v === null ? null : Math.round(v);
  }
  if ('nota' in b) n.nota = b.nota ? String(b.nota).trim().slice(0, 300) : null;
  if (n.fin && !n.inicio) return json({ error: 'falta la fecha de inicio' }, 400);
  if (n.fin && n.fin < n.inicio) return json({ error: 'el fin no puede ser antes del inicio' }, 400);
  if (n.encajan != null && n.encajan > (n.revisados || 0)) return json({ error: 'encajan no puede ser mayor que revisados' }, 400);
  await env.DB.prepare('UPDATE anuncios_creativos SET inicio = ?, fin = ?, presupuesto = ?, revisados = ?, encajan = ?, nota = ?, actualizado_en = ? WHERE id = ?')
    .bind(n.inicio, n.fin, n.presupuesto, n.revisados, n.encajan, n.nota, new Date().toISOString(), c.id).run();
  return json(await lista(env));
}

export async function onRequestDelete({ request, env }) {
  if (!checkToken(request, env)) return json({ error: 'unauthorized' }, 401);
  const r = await env.DB.prepare('DELETE FROM anuncios_creativos WHERE id = ? AND inicio IS NULL').bind(Number(new URL(request.url).searchParams.get('id')) || 0).run();
  if (!r.meta || !r.meta.changes) return json({ error: 'solo se quita un anuncio que nunca arrancó' }, 400);
  return json(await lista(env));
}
