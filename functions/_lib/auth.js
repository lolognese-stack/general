// Un solo lugar para validar el token del CRM.
//
// Dos secrets, dos roles:
//   CRM_TOKEN        -> 'cliente'  (el que ya existía; lo usa el agente de viajes)
//   CRM_ADMIN_TOKEN  -> 'admin'    (Organic Travelling; configura Objetivos)
//   CRM_COTIZADOR_TOKEN -> 'cotizador' (Álvaro: solo Cotizaciones; ver rolDeCotizaciones)
//   CRM_OPERATIVO_TOKEN -> 'operativo' (guías y choferes: solo Operación, sin montos; ver rolDeOperacion)
//   CRM_PROPUESTAS_IA_TOKEN -> 'propuestas_ia' (Opus: solo /api/ia/*, borradores; ver rolDePropuestasIA)
//   CRM_RESUMEN_TOKEN -> el resumen de la mañana (solo /api/resumen-diario; ver esResumenDiario)
//
// El rol lo decide SOLO esta función, en la Function, contra el secret. El
// front recibe el rol por /api/yo para mostrar u ocultar botones, nada más:
// un cliente que se fabrique el botón igual recibe 403 acá.
//
// Revocar = rotar el secret en Pages. Los tokens no viven en git ni en la base.

function iguales(a, b) {
  // Comparación en tiempo constante: no filtrar por timing cuántos chars coinciden.
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Devuelve 'admin' | 'cliente' | null (el rol 'cotizador' va aparte: ver rolDeCotizaciones).
export function rolDe(request, env) {
  const token = request.headers.get('x-crm-token');
  if (!token) return null;
  if (env.CRM_ADMIN_TOKEN && iguales(token, env.CRM_ADMIN_TOKEN)) return 'admin';
  if (env.CRM_TOKEN && iguales(token, env.CRM_TOKEN)) return 'cliente';
  return null;
}

// Rol 'cotizador' (CRM_COTIZADOR_TOKEN): lo usa Álvaro y solo entra a Cotizaciones.
// A propósito NO está en rolDe(): los endpoints que ya existían usan rolDe/checkToken
// y así le dan 401 sin tocar ninguno. Solo /api/ct/* y /api/yo preguntan por acá.
export function rolDeCotizaciones(request, env) {
  const rol = rolDe(request, env);
  if (rol) return rol;
  const token = request.headers.get('x-crm-token');
  if (token && env.CRM_COTIZADOR_TOKEN && iguales(token, env.CRM_COTIZADOR_TOKEN)) return 'cotizador';
  return null;
}

// Rol 'operativo' (CRM_OPERATIVO_TOKEN): guías, choferes y coordinación en Cusco. Solo entra a
// Operación (/api/op/*) y nunca ve montos: el router de /api/op los saca antes de responder.
// Igual que el cotizador, NO está en rolDe(): el resto de la API le da 401 sin tocar nada.
export function rolDeOperacion(request, env) {
  const rol = rolDeCotizaciones(request, env);
  if (rol) return rol;
  const token = request.headers.get('x-crm-token');
  if (token && env.CRM_OPERATIVO_TOKEN && iguales(token, env.CRM_OPERATIVO_TOKEN)) return 'operativo';
  return null;
}

// Rol 'propuestas_ia' (CRM_PROPUESTAS_IA_TOKEN): la llave del Proyecto Claude "Propuestas Luna Llena" (Opus). Solo la aceptan
// /api/ia/* (leer el contexto de un pedido, dejar un BORRADOR de textos, cargar "Se paga en destino"). A propósito NO está en
// rolDe() ni en las demás: con esta llave el resto de la API da 401, y nunca publica, manda ni toca precios ni leads.
export function rolDePropuestasIA(request, env) {
  const token = request.headers.get('x-crm-token') || (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (token && env.CRM_PROPUESTAS_IA_TOKEN && iguales(token, env.CRM_PROPUESTAS_IA_TOKEN)) return 'propuestas_ia';
  return null;
}

// Llave del resumen de la mañana (CRM_RESUMEN_TOKEN). Solo la acepta /api/resumen-diario: lee los chats y escribe las tareas, nada más.
// No está en rolDe() ni en las demás: con ella el resto de la API da 401. Una llave corta no se acepta.
export function esResumenDiario(request, env) {
  const token = request.headers.get('x-crm-token') || (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  return !!env.CRM_RESUMEN_TOKEN && env.CRM_RESUMEN_TOKEN.length >= 32 && iguales(token, env.CRM_RESUMEN_TOKEN);
}

// Compatibilidad con los endpoints que ya existían: cualquiera de los dos
// roles entra. Mismo nombre que la función que cada archivo tenía copiada.
export function checkToken(request, env) {
  return rolDe(request, env) !== null;
}

// Inbox: el equipo y también Álvaro (cotizador), que contesta y manda la propuesta desde ahí.
export function checkInbox(request, env) {
  return rolDeCotizaciones(request, env) !== null;
}

export function esAdmin(request, env) {
  return rolDe(request, env) === 'admin';
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
