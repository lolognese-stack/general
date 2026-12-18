// Un pedido de prueba completo para las suites de propuestas con IA: lead con formulario (y datos que NO deben salir:
// pasaporte, nacimiento), chat de WhatsApp antes y después de mandar la propuesta, hilo del chat Equipo y una cotización
// aprobada en Cusco con City Tour, Montaña de Colores y Valle Sagrado + Machu Picchu.
import { baseCompleta, TOKENS } from './base.mjs';
import { onRequest as ia } from '../../functions/api/ia/[[ruta]].js';
import { onRequest as ct } from '../../functions/api/ct/[[ruta]].js';

export const TOKEN_IA = 'tok-propuestas-ia';

export function pedidoIA() {
  const { DB, env } = baseCompleta();
  env.CRM_PROPUESTAS_IA_TOKEN = TOKEN_IA;
  const s = DB.sqlite;
  const ins = (sql, ...a) => Number(s.prepare(sql).run(...a).lastInsertRowid);
  const serv = (nombre) => s.prepare(`SELECT id FROM ct_servicios WHERE nombre = ?`).get(nombre).id;
  const lead = ins(`INSERT INTO leads (nombre, whatsapp, pais, notas, meta_json, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, '', '')`,
    'Ana Pérez', '+51 999 888 777', 'Chile', 'Viaja con su hermana, primera vez en Perú',
    JSON.stringify({ formulario: { destinos: 'Cusco y Machu Picchu', pasaporte: 'PAS-998877', fecha_nacimiento: '1990-01-01', presupuesto: '1500' } }));
  const conv = ins(`INSERT INTO wa_conversaciones (wa_id, lead_id, creado_en, actualizado_en) VALUES ('51999888777', ?, '2026-12-01T00:00:00Z', '')`, lead);
  const msj = (autor, texto, en) => ins(`INSERT INTO wa_mensajes (conversacion_id, direccion, autor, tipo, texto, creado_en) VALUES (?, ?, ?, 'text', ?, ?)`, conv, autor === 'lead' ? 'in' : 'out', autor, texto, en);
  msj('lead', 'Hola! Queremos ir a Cusco 4 días en abril', '2026-12-01T15:00:00Z');
  msj('asesora_app', 'Genial Ana, te armamos una propuesta', '2026-12-01T15:05:00Z');
  msj('lead', 'Mi pasaporte es PAS-998877 por si lo necesitan', '2026-12-01T15:10:00Z');
  const pedido = ins(`INSERT INTO ct_pedidos (lead_id, conversacion_id, nombre, pais, fecha_inicio, fecha_fin, pasajeros, destinos, categoria_hotel, pedidos_especiales, estado)
    VALUES (?, ?, 'Ana Pérez', 'Chile', '2027-04-10', '2027-04-13', 2, ?, 'sin_hotel', 'Aniversario', 'enviada')`, lead, conv, JSON.stringify([{ ciudad: 'Cusco', noches: 3 }]));
  const cot = ins(`INSERT INTO ct_cotizaciones (pedido_id, version, estado, total_neto_cent, total_venta_cent) VALUES (?, 1, 'aprobada', 80000, 100000)`, pedido);
  const linea = (dia, tipo, servicio, descripcion, venta, neto) => ins(`INSERT INTO ct_lineas (cotizacion_id, dia, tipo, servicio_id, descripcion, pasajeros, venta_cent, neto_cent, nota) VALUES (?, ?, ?, ?, ?, 2, ?, ?, ?)`,
    cot, dia, tipo, servicio ? serv(servicio) : null, descripcion, venta, neto, 'NOTA INTERNA: pagar al proveedor Juan');
  linea(1, 'tour', 'City Tour Cusco', 'City Tour Cusco', 10000, 7777);
  linea(2, 'tour', 'Montaña de 7 Colores', 'Montaña de 7 Colores', 15000, 11111);
  linea(3, 'paquete', 'Valle Sagrado VIP + Machu Picchu 2D/1N', 'Valle Sagrado VIP + Machu Picchu 2D/1N', 75000, 61234);
  ins(`INSERT INTO ct_pedido_estados (pedido_id, estado, por, creado_en) VALUES (?, 'enviada', 'Lorenzo', '2026-12-05 12:00:00')`, pedido);
  msj('lead', 'Gracias! Cuánto se paga de entrada en la Montaña de Colores?', '2026-12-05T18:00:00Z');
  msj('lead', 'Perfecto, lo vemos con mi hermana', '2026-12-05T18:02:00Z');
  // Hilo del chat Equipo del pedido.
  const raiz = ins(`INSERT INTO chat_mensajes (canal_id, autor_id, autor, tipo, texto, objeto_tipo, objeto_id) VALUES (1, 0, 'Sistema', 'objeto', '', 'pedido', ?)`, String(pedido));
  ins(`INSERT INTO chat_mensajes (canal_id, hilo_id, autor_id, autor, tipo, texto) VALUES (1, ?, 1, 'Lorenzo', 'texto', 'Ojo que es su aniversario: algo especial en Machu Picchu')`, raiz);

  const llamar = async (fn, base, metodo, ruta, { token = TOKEN_IA, body, crudo = false } = {}) => {
    const r = await fn({ request: new Request(`http://crm.test/api/${base}/${ruta}`, { method: metodo, headers: { 'x-crm-token': token, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params: { ruta: ruta.split('?')[0].split('/') } });
    return crudo ? r : { status: r.status, j: await r.json() };
  };
  return {
    DB, env, s, lead, conv, pedido, cot,
    ia: (metodo, ruta, o) => llamar(ia, 'ia', metodo, ruta, o),
    ct: (metodo, ruta, o = {}) => llamar(ct, 'ct', metodo, ruta, { token: TOKENS.admin, ...o }),
  };
}
