// Cruce de un número de WhatsApp con los leads del CRM.
//
// Orden: leads.wa_id → leads.whatsapp normalizado → codigo_web ("ref LL-…"
// que la web suma al WhatsApp) → lead nuevo. Nunca se pisa un campo cargado:
// solo se completan los vacíos.

const RE_REF = /\bLL-\d{6}\b/i;

export const codigoWebDe = (texto) => (texto || '').match(RE_REF)?.[0].toUpperCase() ?? null;

// E.164 sin '+'. WhatsApp ya manda el wa_id así; esto es para el texto libre
// de leads.whatsapp ("+51 930 299 443", "930299443", "0051…").
export function normalizarWa(t) {
  let d = String(t || '').replace(/\D/g, '').replace(/^00/, '');
  if (/^9\d{8}$/.test(d)) d = '51' + d; // celular de Perú sin código de país
  return d.length >= 8 ? d : null;
}

// Un mismo celular puede llegar con dos formas de wa_id: México con y sin el 1
// después del 52 (521 + 10 dígitos / 52 + 10) y Argentina con y sin el 9 (549… / 54…).
// Se buscan las dos, para no abrir un segundo chat ni un segundo lead de la misma persona.
export function variantesWa(waId) {
  const v = [waId];
  let m;
  if ((m = waId.match(/^521(\d{10})$/))) v.push('52' + m[1]);
  else if ((m = waId.match(/^52(\d{10})$/))) v.push('521' + m[1]);
  if ((m = waId.match(/^549(\d{10})$/))) v.push('54' + m[1]);
  else if ((m = waId.match(/^54(\d{10})$/))) v.push('549' + m[1]);
  return v;
}
export const enLista = (vs) => vs.map(() => '?').join(',');
// Mismo helper con el nombre que usa el código del Inbox (alta manual y notas internas).
export const variantes = variantesWa;

export async function buscarOCrearLead(db, { waId, nombre, codigoWeb, origen }, ahora) {
  const vs = variantesWa(waId);
  let lead = await db.prepare(`SELECT id FROM leads WHERE wa_id IN (${enLista(vs)}) ORDER BY wa_id = ? DESC LIMIT 1`).bind(...vs, waId).first();
  // Un wa_id que no es todo dígitos es un BSUID (usuario con username, sin número):
  // no hay teléfono que cruzar ni que mostrar.
  const esNumero = /^\d+$/.test(waId);
  const telefono = esNumero ? '+' + waId : null;

  if (!lead && esNumero) {
    // Candidatos por los últimos 8 dígitos; se confirma normalizando en JS.
    const cola = waId.slice(-8);
    const { results } = await db.prepare(
      `SELECT id, whatsapp FROM leads
        WHERE wa_id IS NULL AND whatsapp IS NOT NULL
          AND replace(replace(replace(replace(replace(whatsapp,' ',''),'-',''),'+',''),'(',''),')','') LIKE ?
        ORDER BY id DESC`
    ).bind('%' + cola).all();
    lead = results.find((r) => vs.includes(normalizarWa(r.whatsapp))) || null;
  }

  if (!lead && codigoWeb) {
    lead = await db.prepare('SELECT id FROM leads WHERE codigo_web = ? ORDER BY id DESC LIMIT 1').bind(codigoWeb).first();
  }

  if (lead) {
    await db.prepare(
      `UPDATE leads SET wa_id = coalesce(wa_id, ?), whatsapp = coalesce(nullif(whatsapp, ''), ?),
              codigo_web = coalesce(codigo_web, ?), ia_origen = coalesce(ia_origen, ?)
        WHERE id = ?`
    ).bind(waId, telefono, codigoWeb, origen, lead.id).run();
    return { leadId: lead.id, creado: false };
  }

  const r = await db.prepare(
    `INSERT INTO leads (nombre, whatsapp, wa_id, etapa, setter, fuente, codigo_web, ia_origen, ia_estado, creado_en, actualizado_en)
     VALUES (?, ?, ?, 'lead_nuevo', 'IA', 'WhatsApp', ?, ?, 'frio', ?, ?)`
  ).bind(nombre || telefono || 'Contacto de WhatsApp', telefono, waId, codigoWeb, origen, ahora, ahora).run();
  return { leadId: r.meta.last_row_id, creado: true };
}
