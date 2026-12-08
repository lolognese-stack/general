// Sala: la conexión en vivo del chat del equipo. Un Durable Object con WebSockets en hibernación.
//
// Qué hace y qué NO hace:
//   - Cada pantalla del CRM abre una conexión. Cuando algo cambia en el chat, el CRM le pide a la Sala que avise.
//   - El aviso es solo "hay algo nuevo, vas por la revisión N". NUNCA viaja el contenido de un mensaje por acá:
//     la pantalla, al recibirlo, le pide los cambios al CRM (/api/chat/sync), que es quien decide qué puede ver
//     cada uno. Así la Sala no puede mostrarle a nadie algo que no le toca, ni por un error.
//   - La base (D1) sigue siendo la verdad. Si la Sala se cae, el chat sigue andando preguntando cada tanto.
//
// Para entrar hace falta un pase firmado por el CRM, que vence a los 30 segundos y sirve una sola vez: el
// navegador no puede mandar el token del CRM en el encabezado de un WebSocket, y el token no puede ir en la URL.

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));

async function clave(secreto) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode('chat-pase:' + secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

// Devuelve los datos del pase ({ p: persona, r: rol, e: vence, n: número único }) o null si no vale.
export async function leerPase(secreto, pase, ahora = Date.now()) {
  if (!secreto || typeof pase !== 'string' || pase.length > 600) return null;
  const [cuerpo, firma, sobra] = pase.split('.');
  if (!cuerpo || !firma || sobra !== undefined) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await clave(secreto), deB64u(firma), new TextEncoder().encode(cuerpo));
    if (!ok) return null;
    const d = JSON.parse(new TextDecoder().decode(deB64u(cuerpo)));
    if (!d || typeof d.n !== 'string' || !Number.isFinite(d.e) || d.e < ahora || d.e > ahora + 5 * 60_000) return null;
    return d;
  } catch { return null; }
}
// Solo para las pruebas: el CRM firma los pases con este mismo método (functions/_lib/chat-vivo.js).
export async function firmarPase(secreto, datos) {
  const cuerpo = b64u(new TextEncoder().encode(JSON.stringify(datos)));
  return `${cuerpo}.${b64u(await crypto.subtle.sign('HMAC', await clave(secreto), new TextEncoder().encode(cuerpo)))}`;
}

const MAX_CONEXIONES = 200;

export class Sala {
  constructor(state, env) {
    this.state = state; this.env = env;
    // El "ping" de cada pantalla se contesta solo, sin despertar al objeto: la conexión dormida no gasta.
    try { this.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); } catch { /* fuera de Cloudflare (pruebas) */ }
  }

  // ¿Puede entrar esta conexión? Devuelve { datos } o { error, status }.
  async revisar(request) {
    const url = new URL(request.url);
    const origenes = String(this.env.CRM_ORIGENES || this.env.CRM_URL || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
    const origen = request.headers.get('Origin');
    if (origen && origenes.length && !origenes.includes(origen.replace(/\/$/, ''))) return { error: 'Origen no permitido', status: 403 };
    const datos = await leerPase(this.env.APP_TICK_SECRET, url.searchParams.get('pase'));
    if (!datos) return { error: 'Pase inválido o vencido', status: 403 };
    // Un solo uso: el número del pase queda anotado hasta que vence.
    const k = 'pase:' + datos.n;
    if (await this.state.storage.get(k)) return { error: 'Ese pase ya se usó', status: 403 };
    await this.state.storage.put(k, datos.e);
    if (this.state.getWebSockets().length >= MAX_CONEXIONES) return { error: 'Demasiadas conexiones', status: 503 };
    return { datos };
  }

  // Borra los pases vencidos anotados (son pocos: uno por conexión abierta en los últimos minutos).
  async limpiar(ahora = Date.now()) {
    const viejos = [];
    for (const [k, vence] of await this.state.storage.list({ prefix: 'pase:', limit: 500 })) if (vence < ahora) viejos.push(k);
    if (viejos.length) await this.state.storage.delete(viejos);
    return viejos.length;
  }

  // Les avisa a todas las pantallas conectadas que hay cambios. Sin contenido.
  repartir(rev) {
    const aviso = JSON.stringify({ t: 'rev', rev });
    let n = 0;
    for (const ws of this.state.getWebSockets()) { try { ws.send(aviso); n++; } catch { /* conexión muerta: se cierra sola */ } }
    return n;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/repartir' && request.method === 'POST') {
      let b = {}; try { b = await request.json(); } catch {}
      const n = this.repartir(Number(b.rev) || 0);
      await this.limpiar();
      return Response.json({ ok: true, conexiones: n });
    }
    if (url.pathname === '/sala') {
      if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('Se esperaba un WebSocket', { status: 426 });
      const r = await this.revisar(request);
      if (r.error) return new Response(r.error, { status: r.status });
      const par = new WebSocketPair();
      this.state.acceptWebSocket(par[1]);
      par[1].serializeAttachment({ p: r.datos.p, r: r.datos.r, desde: Date.now() });
      return new Response(null, { status: 101, webSocket: par[0] });
    }
    return new Response('Not found', { status: 404 });
  }

  // Las pantallas no mandan nada (el "ping" se contesta solo). Si llega otra cosa, se ignora.
  webSocketMessage() {}
  webSocketClose(ws, codigo) { try { ws.close(codigo === 1005 || codigo === 1006 ? 1000 : codigo, 'cerrada'); } catch {} }
  webSocketError(ws) { try { ws.close(1011, 'error'); } catch {} }
}
