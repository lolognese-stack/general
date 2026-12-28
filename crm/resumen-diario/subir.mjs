// Sube al CRM el resumen y las tareas que dejó el análisis de la mañana (migración 111).
// Lee tareas.json de esta carpeta y, solo si cambió desde la última vez, escribe chat_tareas y chat_resumenes. No toca nada más.
// Lo corre una tarea de Windows cada pocos minutos. Uso: node subir.mjs [--ver]   (--ver: muestra el SQL y no sube nada)
//
//   { "visto_hasta": <ms>,                                  hasta cuándo estaban leídos los chats (chats.json.gz: hasta)
//     "resumen": { "fecha": "AAAA-MM-DD", "texto": "…" },
//     "tareas": [{ clave, tipo, jid, numero, lead_id, nombre, viaje, que_hacer, borrador, orden }],   nuevas o que cambiaron
//     "cerrar": ["<clave>", …] }                            las que ya no hacen falta
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, unlinkSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TIPOS = ['contestar', 'cotizar', 'dato', 'seguimiento'];
// Los textos salen de chats de clientes: van en hexadecimal, así nada de lo que diga un mensaje puede leerse como SQL.
const txt = (v, max) => { const s = String(v ?? '').replace(/\0/g, '').trim().slice(0, max); return s ? `CAST(X'${Buffer.from(s, 'utf8').toString('hex')}' AS TEXT)` : 'NULL'; };
const ent = (v, que) => { if (!Number.isSafeInteger(v) || v < 0) throw new Error('número inválido en ' + que); return String(v); };

export function sqlDe(d, ahora = Date.now()) {
  const visto = ent(d.visto_hasta, 'visto_hasta'), ya = ent(ahora, 'ahora'), out = [];
  if (d.visto_hasta < 1.6e12 || d.visto_hasta > ahora + 60e3) throw new Error('visto_hasta tiene que ser ms y no puede ser del futuro');
  for (const t of d.tareas || []) {
    if (!t.clave || !t.nombre || !t.que_hacer || !TIPOS.includes(t.tipo)) throw new Error('tarea incompleta: ' + (t.clave || t.nombre || '?'));
    // Si la tildaron después de leer los chats, sigue tildada; si la tildaron antes y vuelve a venir, hay algo nuevo y se reabre.
    out.push(`INSERT INTO chat_tareas (clave, tipo, jid, numero, lead_id, nombre, viaje, que_hacer, borrador, orden, visto_hasta, creada_en, actualizada_en)
VALUES (${txt(t.clave, 120)}, '${t.tipo}', ${txt(t.jid, 120)}, ${txt(t.numero, 20)}, ${t.lead_id ? ent(t.lead_id, 'lead_id') : 'NULL'}, ${txt(t.nombre, 120)}, ${txt(t.viaje, 160)}, ${txt(t.que_hacer, 600)}, ${txt(t.borrador, 3000)}, ${ent(t.orden ?? 0, 'orden')}, ${visto}, ${ya}, ${ya})
ON CONFLICT (clave) DO UPDATE SET tipo = excluded.tipo, jid = excluded.jid, numero = excluded.numero, lead_id = excluded.lead_id, nombre = excluded.nombre, viaje = excluded.viaje, que_hacer = excluded.que_hacer,
  borrador = excluded.borrador, orden = excluded.orden, visto_hasta = excluded.visto_hasta, actualizada_en = excluded.actualizada_en, cerrada_en = NULL,
  hecha_por = CASE WHEN hecha_en > excluded.visto_hasta THEN hecha_por END, hecha_en = CASE WHEN hecha_en > excluded.visto_hasta THEN hecha_en END
WHERE excluded.visto_hasta >= chat_tareas.visto_hasta;`);
  }
  for (const c of d.cerrar || []) out.push(`UPDATE chat_tareas SET cerrada_en = ${ya} WHERE clave = ${txt(c, 120)} AND cerrada_en IS NULL AND visto_hasta <= ${visto};`);
  if (d.resumen) {
    if (!/^\d{4}-\d\d-\d\d$/.test(d.resumen.fecha) || !String(d.resumen.texto || '').trim()) throw new Error('resumen incompleto');
    out.push(`INSERT INTO chat_resumenes (fecha, texto, visto_hasta, creado_en) VALUES ('${d.resumen.fecha}', ${txt(d.resumen.texto, 3000)}, ${visto}, ${ya})
ON CONFLICT (fecha) DO UPDATE SET texto = excluded.texto, visto_hasta = excluded.visto_hasta, creado_en = excluded.creado_en;`);
  }
  if (!out.length) throw new Error('tareas.json no trae nada');
  return out.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const DIR = dirname(fileURLToPath(import.meta.url)), F = join(DIR, 'tareas.json'), MARCA = join(DIR, 'subido.txt'), SQL = join(DIR, 'tareas.tmp.sql');
  const log = (t) => { console.log(t); appendFileSync(join(DIR, 'exportar.log'), new Date().toISOString() + ' subir: ' + t + '\n'); };
  if (existsSync(F)) {
    const crudo = readFileSync(F), huella = createHash('sha256').update(crudo).digest('hex');
    if (process.argv.includes('--ver')) console.log(sqlDe(JSON.parse(crudo)));
    else if (!existsSync(MARCA) || readFileSync(MARCA, 'utf8').trim() !== huella) {
      try {
        const d = JSON.parse(crudo);
        writeFileSync(SQL, sqlDe(d));
        execFileSync('npx --yes wrangler d1 execute crm-plantilla --remote --yes --file tareas.tmp.sql', { cwd: DIR, shell: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        writeFileSync(MARCA, huella);
        log(`OK tareas=${(d.tareas || []).length} cerradas=${(d.cerrar || []).length}`);
      } catch (e) { log('ERROR ' + String(e.stderr || e.message).slice(-600)); process.exitCode = 1; }
      finally { if (existsSync(SQL)) unlinkSync(SQL); }
    }
  }
}
