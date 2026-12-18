// Reloj de la app del celular: un Durable Object con una alarma que se reprograma cada minuto y
// llama al CRM (/api/app/tick). El CRM decide qué avisar y toca a los celulares.
// Además aloja la Sala: la conexión en vivo del chat del equipo (src/sala.js).
import { Sala } from './sala.js';
export { Sala };

const MINUTO = 60_000;

export class Reloj {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch() {
    const prox = await this.state.storage.getAlarm();
    if (!prox || prox < Date.now() - MINUTO) await this.state.storage.setAlarm(Date.now() + 1000);
    return new Response(JSON.stringify({ ok: true, proxima: prox || Date.now() + 1000 }), { headers: { 'content-type': 'application/json' } });
  }
  async alarm() {
    // Primero se reprograma: aunque el CRM falle, el reloj sigue.
    await this.state.storage.setAlarm(Date.now() + MINUTO);
    try { await tick(this.env); } catch (e) { console.log('app-avisos:', e.message); }
  }
}

function iguales(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/arrancar' && request.method === 'POST' && iguales(request.headers.get('x-app-secret') || '', env.APP_TICK_SECRET || '')) {
      return env.RELOJ.get(env.RELOJ.idFromName('reloj')).fetch('https://reloj/');
    }
    // Chat del equipo en vivo. /sala: la pantalla abre su WebSocket con un pase del CRM. /repartir: el CRM avisa que hubo cambios.
    if (url.pathname === '/sala' && env.SALA) return env.SALA.get(env.SALA.idFromName('sala')).fetch(request);
    if (url.pathname === '/repartir' && request.method === 'POST' && env.SALA && iguales(request.headers.get('x-app-secret') || '', env.APP_TICK_SECRET || '')) {
      return env.SALA.get(env.SALA.idFromName('sala')).fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};

async function tick(env) {
  if (!env.APP_TICK_SECRET) throw new Error('falta el secret APP_TICK_SECRET');
  const r = await fetch(`${env.CRM_URL.replace(/\/$/, '')}/api/app/tick`, {
    method: 'POST',
    headers: { 'x-app-secret': env.APP_TICK_SECRET, 'content-type': 'application/json' },
    body: '{}',
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`el CRM respondió ${r.status}: ${t.slice(0, 200)}`);
  if (t !== '{"avisos":0}') console.log('app-avisos:', t);
  // La IA que arma propuestas solas (Plan B 2): un paso por minuto, en su propia llamada (tope de 50 consultas de D1 cada una).
  // Con el interruptor apagado el CRM contesta enseguida sin hacer nada.
  const a = await fetch(`${env.CRM_URL.replace(/\/$/, '')}/api/app/ia-armado`, { method: 'POST', headers: { 'x-app-secret': env.APP_TICK_SECRET, 'content-type': 'application/json' }, body: '{}' }).catch(() => null);
  if (a && a.ok) { const ta = await a.text(); if (!/"armado":(null|\{"apagado":true\})/.test(ta)) console.log('ia-armado:', ta.slice(0, 300)); }
}
