// Las voces de los vendedores (migración 113). Solo con la clave de administrador.
//
// GET  /api/waweb/voces                                   { voces, personas, hay_clave }   (también las dadas de baja: queda la constancia)
// POST /api/waweb/voces  (formulario con el audio)        clona la voz: persona, permiso_fecha, permiso_texto, pin, archivo
// POST /api/waweb/voces { accion: 'pin', id, pin }        cambia el PIN
// POST /api/waweb/voces { accion: 'baja', id }            borra la voz en ElevenLabs

import { esAdmin, rolDe, json } from '../../_lib/auth.js';
import { usuarioDe } from '../../_lib/waweb.js';
import { hayElevenlabs } from '../../_lib/elevenlabs.js';
import { listarVoces, cargarVoz, cambiarPin, bajarVoz } from '../../_lib/wa-voces.js';

const noAdmin = (request, env) => (rolDe(request, env) ? json({ error: 'Las voces se cargan con la clave de administrador' }, 403) : json({ error: 'unauthorized' }, 401));

export async function onRequestGet({ request, env }) {
  if (!esAdmin(request, env)) return noAdmin(request, env);
  const personas = await env.DB.prepare(`SELECT nombre FROM chat_personas WHERE activo = 1 AND grupo IN ('equipo', 'cotizador') ORDER BY nombre`).all().then((r) => r.results.map((x) => x.nombre)).catch(() => []);
  return json({ voces: await listarVoces(env), personas, hay_clave: hayElevenlabs(env) });
}

export async function onRequestPost({ request, env }) {
  if (!esAdmin(request, env)) return noAdmin(request, env);
  const por = usuarioDe(request);
  try {
    if (/^multipart\/form-data/.test(request.headers.get('content-type') || '')) {
      if (Number(request.headers.get('content-length')) > 11 * 1048576) return json({ error: 'El audio pasa los 10 MB: alcanza con 1 o 2 minutos' }, 400);
      const f = await request.formData();
      const v = (k) => f.get(k);
      await cargarVoz(env, { persona: v('persona'), permiso_fecha: v('permiso_fecha'), permiso_texto: v('permiso_texto'), pin: v('pin'), archivo: v('archivo'), por });
    } else {
      let b; try { b = await request.json(); } catch { b = {}; }
      if (b.accion === 'pin') await cambiarPin(env, b.id, b.pin);
      else if (b.accion === 'baja') await bajarVoz(env, b.id, por);
      else return json({ error: 'acción desconocida' }, 400);
    }
    return json({ ok: true, voces: await listarVoces(env) });
  } catch (e) {
    if (!e.status) throw e;
    return json({ error: e.message }, e.status);
  }
}
