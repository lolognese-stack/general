import { rolDe, rolDeCotizaciones, json } from '../../_lib/auth.js';
import { usuarioDe } from '../../_lib/waweb.js';
import { filaGuia, seguimientosGuia, saltar, pedidosDeOk, responderOk, aCuriosos } from '../../_lib/guia.js';
import { avisar } from '../../_lib/push.js';
// Guía del setter (la franja "qué sigue", guia-4c1f6a.js). La fila se calcula en functions/_lib/guia.js.
//
//   GET  /api/waweb/guia                       pasos 1 a 5, en orden (equipo)
//   GET  /api/waweb/guia?parte=seguimientos    paso 6 (equipo)
//   GET  /api/waweb/guia?parte=ok              lo que el setter pidió aprobar (Goat y Álvaro)
//   POST /api/waweb/guia { accion: 'saltar', clave, motivo: 'cliente'|'tarifa'|'ok'|'sin_whatsapp', nota?, nombre? }   (equipo)
//                        { accion: 'curiosos', clave }   el lead del chat pasa a Curiosos (equipo)
//                        { accion: 'responder', clave, valor: 'si'|'no' }                                             (Goat y Álvaro)

const APRUEBAN = ['admin', 'cotizador'];
const nombreRol = { admin: 'Goat', cotizador: 'Álvaro' };

export async function onRequestGet({ request, env }) {
  const rol = rolDeCotizaciones(request, env), parte = new URL(request.url).searchParams.get('parte');
  if (!rol) return json({ error: 'unauthorized' }, 401);
  if (parte === 'ok') return APRUEBAN.includes(rol) ? json({ pedidos: await pedidosDeOk(env) }) : json({ error: 'no autorizado' }, 403);
  if (!rolDe(request, env)) return json({ error: 'no autorizado' }, 403);
  return json(parte === 'seguimientos' ? await seguimientosGuia(env, { por: usuarioDe(request) }) : await filaGuia(env));
}

export async function onRequestPost({ request, env, waitUntil }) {
  const rol = rolDeCotizaciones(request, env);
  if (!rol) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  const por = usuarioDe(request);
  try {
    if (b.accion === 'saltar') {
      if (!rolDe(request, env)) return json({ error: 'no autorizado' }, 403);
      const r = await saltar(env, { clave: b.clave, motivo: b.motivo, nota: b.nota, nombre: b.nombre, por });
      if (b.motivo === 'ok') {
        const aviso = avisar(env, [{ tipo: 'inbox', titulo: `${por || 'El setter'} necesita tu OK`, texto: `${b.nombre ? b.nombre + ': ' : ''}${String(b.nota || '').slice(0, 200)}`,
          url: '/panel-4c1f6a?app=1#/cotizaciones', tag: 'guia-ok', roles: APRUEBAN }]).catch((e) => console.log('guia ok:', e.message));
        if (waitUntil) waitUntil(aviso); else await aviso;
      }
      return json(r);
    }
    if (b.accion === 'curiosos') return rolDe(request, env) ? json(await aCuriosos(env, { clave: b.clave })) : json({ error: 'no autorizado' }, 403);
    if (b.accion === 'responder') {
      if (!APRUEBAN.includes(rol)) return json({ error: 'Solo Goat o Álvaro pueden dar el OK' }, 403);
      return json(await responderOk(env, { clave: b.clave, valor: b.valor, por: por || nombreRol[rol] }));
    }
  } catch (e) {
    if (/no such table: guia_saltos/.test(String(e.message))) return json({ error: 'Falta aplicar la migración 109' }, 503);
    if (e.status) return json({ error: e.message }, e.status);
    throw e;
  }
  return json({ error: 'acción desconocida' }, 400);
}
