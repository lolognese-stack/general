// Service worker de la app del celular (CRM Luna Llena).
// No guarda nada offline: el CRM siempre se pide a la red (los datos tienen que estar al día).
// Las notificaciones llegan vacías (sin datos): al recibir una, se piden los avisos pendientes
// de este dispositivo a /api/app/pendientes con su endpoint, y se muestran.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});   // sin caché: todo va a la red

const ICONO = '/app-icono-192.png';
const BADGE = '/app-icono-96.png';

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let avisos = [];
    try {
      const sub = await self.registration.pushManager.getSubscription();
      if (sub) {
        const r = await fetch('/api/app/pendientes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        if (r.ok) avisos = (await r.json()).avisos || [];
      }
    } catch (e) {}
    // iPhone exige mostrar algo por cada push: si no hubo nada que leer, un aviso genérico.
    if (!avisos.length) return self.registration.showNotification('Luna Llena', { body: 'Tienes novedades en el CRM', icon: ICONO, badge: BADGE, tag: 'novedades', data: { url: '/panel-4c1f6a?app=1' } });
    const muchos = avisos.length > 3;
    const mostrar = muchos ? [{ titulo: `${avisos.length} novedades`, texto: avisos.slice(0, 4).map((a) => a.titulo).join(' · '), url: '/panel-4c1f6a?app=1', tag: 'resumen' }] : avisos;
    for (const a of mostrar) {
      await self.registration.showNotification(a.titulo || 'Luna Llena', {
        body: a.texto || '', icon: ICONO, badge: BADGE, tag: a.tag || ('aviso-' + (a.id || Date.now())), renotify: true,
        data: { url: a.url || '/panel-4c1f6a?app=1' },
      });
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destino = new URL((event.notification.data && event.notification.data.url) || '/panel-4c1f6a?app=1', self.location.origin).href;
  event.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of ventanas) {
      if (w.url.includes('/panel-4c1f6a')) { await w.focus(); try { await w.navigate(destino); } catch (e) { w.postMessage({ ir: destino }); } return; }
    }
    await self.clients.openWindow(destino);
  })());
});
