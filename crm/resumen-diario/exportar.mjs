// Exporta los chats de WhatsApp del CRM a esta carpeta. SOLO LEE la base (todas las consultas son SELECT).
// La primera vez baja todo; después solo lo nuevo o cambiado. Uso: node exportar.mjs [--todo]
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, renameSync, appendFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const DIR = dirname(fileURLToPath(import.meta.url)), F = join(DIR, 'chats.json.gz');
const log = (t) => { console.log(t); appendFileSync(join(DIR, 'exportar.log'), new Date().toISOString() + ' ' + t + '\n'); };
function q(sql) {
  if (!/^SELECT /.test(sql) || /["%\n]/.test(sql)) throw new Error('consulta no permitida');
  for (let i = 0; ; i++) {
    try {
      const out = execFileSync(`npx --yes wrangler d1 execute crm-plantilla --remote --json --command "${sql}"`, { cwd: DIR, shell: true, encoding: 'utf8', maxBuffer: 512e6, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      return JSON.parse(out.slice(out.indexOf('[')))[0].results;
    } catch (e) { if (i >= 2) throw new Error(String(e.stdout || '').slice(-600) + String(e.stderr || '').slice(-600) || e.message); }
  }
}
const opcional = (sql) => { try { return q(sql); } catch (e) { log('AVISO, sin datos: ' + sql.slice(0, 90) + ' :: ' + e.message.slice(-250)); return null; } };
try {
  const prev = existsSync(F) && !process.argv.includes('--todo') ? JSON.parse(gunzipSync(readFileSync(F))) : { mensajes: {}, hasta: 0 };
  const inicio = Date.now(), msj = prev.mensajes, desde = prev.hasta ? prev.hasta - 15 * 60e3 : 0;
  let rid = 0, nuevos = 0;
  for (;;) {
    const p = q(`SELECT rowid AS rid, jid, id, de_mi, autor_nombre, ts, tipo, texto, media_nombre, media_seg, cita_texto, borrado, enviado_por FROM waweb_mensajes WHERE rowid > ${rid} AND actualizado_en >= ${desde} AND instr(jid, '@g.us') = 0 ORDER BY rowid LIMIT 4000`);
    for (const m of p) { rid = m.rid; delete m.rid; const { jid, id, ...r } = m; (msj[jid] ||= {})[id] = r; nuevos++; }
    if (p.length < 4000) break;
  }
  let kapso = [], ultimoId = 0;
  for (;;) {
    const p = opcional(`SELECT id, conversacion_id, direccion, autor, tipo, texto, transcripcion, estado, creado_en FROM wa_mensajes WHERE id > ${ultimoId} ORDER BY id LIMIT 4000`);
    if (!p) { kapso = null; break; }
    kapso.push(...p);
    if (p.length < 4000) break;
    ultimoId = p[p.length - 1].id;
  }
  const d = { exportado_en: inicio, hasta: inicio, mensajes: msj,
    chats: q(`SELECT * FROM waweb_chats WHERE es_grupo = 0`),
    leads: opcional(`SELECT id, nombre, wa_id, etapa, ia_estado, ia_calificacion, ia_resumen, unido_a FROM leads`),
    pendientes: opcional(`SELECT * FROM waweb_pendientes WHERE estado = 'pendiente'`),
    pedidos: opcional(`SELECT id, lead_id, nombre, pais, fecha_inicio, fecha_fin, pasajeros, destinos, estado, estado_desde, creado_en, propuesta_en FROM ct_pedidos`),
    propuestas: opcional(`SELECT id, pedido_id, lead_id, slug, estado, valid_until, publicada_en, aceptada_en, ia_pendiente, ia_enviada_en FROM ct_propuestas`),
    ventas: opcional(`SELECT id, nro, lead_id, producto_nombre, fecha_inicio, fecha_fin, adultos, menores, estado, nombre, whatsapp, creado_en FROM ventas`),
    seguimientos: opcional(`SELECT * FROM propuesta_fup WHERE estado = 'pendiente'`),
    kapso_chats: opcional(`SELECT * FROM wa_conversaciones`),
    chat_tareas: opcional(`SELECT clave, tipo, hecha_por, hecha_en, cerrada_en FROM chat_tareas`),
    kapso };
  writeFileSync(F + '.tmp', gzipSync(JSON.stringify(d))); renameSync(F + '.tmp', F);
  log(`OK chats=${d.chats.length} mensajes_nuevos_o_cambiados=${nuevos} kapso=${kapso ? kapso.length : "sin datos"} mensajes_total=${Object.values(msj).reduce((a, x) => a + Object.keys(x).length, 0)}`);
} catch (e) { log('ERROR ' + e.message); process.exitCode = 1; }
