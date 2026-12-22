import { checkInbox, json } from '../../_lib/auth.js';
import { usuarioDe, chatPermitido, noDerivado, soloDerivados, DERIVADO_A } from '../../_lib/waweb.js';
// "Falta cotizar" (migración 096): lo que quedó sin cotizar en cada chat, con hora opcional para el aviso.
//
//   GET  /api/waweb/pendientes                                   todos los abiertos (Álvaro: solo los de sus chats)
//   POST /api/waweb/pendientes { accion: 'crear',  jid, texto, vence? }
//                              { accion: 'editar', id, texto?, vence? }   cambiar la hora vuelve a avisar
//                              { accion: 'hecho',  id }
// vence: ms (número) o null = sin hora.

const MAX_TEXTO = 200;
const COLS = 'p.id, p.jid, p.texto, p.vence, p.creado_por, p.creado_en, p.avisado_en';

function venceDe(v) {
  if (v === null || v === undefined || v === '') return { ok: true, v: null };
  const n = Number(v);
  if (!Number.isFinite(n) || n < 1.6e12 || n > 4.1e12) return { ok: false };
  return { ok: true, v: Math.round(n) };
}

export async function onRequestGet({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  const solo = soloDerivados(request, env);
  const { results } = await env.DB.prepare(`SELECT ${COLS} FROM waweb_pendientes p
    ${solo ? 'JOIN waweb_chats c ON c.jid = p.jid AND c.asignado_a = ?' : ''}
    WHERE p.estado = 'pendiente' ORDER BY p.vence IS NULL, p.vence, p.id LIMIT 500`).bind(...(solo ? [DERIVADO_A] : [])).all();
  return json({ pendientes: results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  const por = usuarioDe(request);
  const ahora = Date.now();

  if (b.accion === 'crear') {
    const jid = typeof b.jid === 'string' ? b.jid : '';
    const texto = String(b.texto || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO);
    if (!jid) return json({ error: 'falta jid' }, 400);
    if (!texto) return json({ error: 'Escribí qué falta cotizar' }, 400);
    const v = venceDe(b.vence); if (!v.ok) return json({ error: 'hora inválida' }, 400);
    if (!(await chatPermitido(request, env, jid))) return noDerivado();
    const c = await env.DB.prepare('SELECT jid FROM waweb_chats WHERE jid = ?').bind(jid).first();
    if (!c) return json({ error: 'no existe el chat' }, 404);
    const r = await env.DB.prepare(`INSERT INTO waweb_pendientes (jid, texto, vence, creado_por, creado_en) VALUES (?, ?, ?, ?, ?)`)
      .bind(jid, texto, v.v, por, ahora).run();
    const p = await env.DB.prepare(`SELECT ${COLS} FROM waweb_pendientes p WHERE p.id = ?`).bind(r.meta.last_row_id).first();
    return json({ ok: true, pendiente: p });
  }

  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0) return json({ error: 'falta id' }, 400);
  const p = await env.DB.prepare(`SELECT id, jid, estado FROM waweb_pendientes WHERE id = ?`).bind(id).first();
  if (!p) return json({ error: 'no existe' }, 404);
  if (!(await chatPermitido(request, env, p.jid))) return noDerivado();

  if (b.accion === 'hecho') {
    await env.DB.prepare(`UPDATE waweb_pendientes SET estado = 'hecho', hecho_por = ?, hecho_en = ? WHERE id = ?`).bind(por, ahora, id).run();
    return json({ ok: true });
  }
  if (b.accion === 'editar') {
    if (p.estado !== 'pendiente') return json({ error: 'ya está hecho' }, 409);
    const sets = [], args = [];
    if ('texto' in b) {
      const texto = String(b.texto || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO);
      if (!texto) return json({ error: 'Escribí qué falta cotizar' }, 400);
      sets.push('texto = ?'); args.push(texto);
    }
    if ('vence' in b) {
      const v = venceDe(b.vence); if (!v.ok) return json({ error: 'hora inválida' }, 400);
      sets.push('vence = ?', 'avisado_en = NULL'); args.push(v.v);
    }
    if (!sets.length) return json({ error: 'nada para cambiar' }, 400);
    await env.DB.prepare(`UPDATE waweb_pendientes SET ${sets.join(', ')} WHERE id = ?`).bind(...args, id).run();
    const n = await env.DB.prepare(`SELECT ${COLS} FROM waweb_pendientes p WHERE p.id = ?`).bind(id).first();
    return json({ ok: true, pendiente: n });
  }
  return json({ error: 'acción desconocida' }, 400);
}
