// Cron de la app del celular: cada minuto llama al CRM, que decide qué avisar y toca a los celulares.
export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(tick(env));
  },
  async fetch() {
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
}
