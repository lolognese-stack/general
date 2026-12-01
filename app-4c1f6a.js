// App del celular (PWA): modo app, service worker y botón de notificaciones.
// Modo app = abierta desde el ícono (display-mode standalone) o con ?app=1. En modo app no se ven
// las secciones de marketing (contenido, performance, anuncios, objetivos, web y formulario) y en el
// celular el menú va abajo.
(function () {
  const q = new URLSearchParams(location.search);
  const standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  try { if (q.has('app')) sessionStorage.setItem('modo_app', '1'); } catch (e) {}
  let marcado = false; try { marcado = sessionStorage.getItem('modo_app') === '1'; } catch (e) {}
  const esApp = standalone || q.has('app') || marcado;
  window.esApp = esApp;
  window.APP_OCULTAS = ['planificador', 'historias', 'performance', 'anuncios', 'objetivos', 'web', 'formulario'];

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.ir) location.href = e.data.ir; });
  }
  if (!esApp) return;
  document.documentElement.classList.add('modo-app');

  const css = document.createElement('style');
  css.textContent = `
.modo-app ${window.APP_OCULTAS.map((s) => `[data-seccion="${s}"]`).join(',.modo-app ')}{display:none!important}
.modo-app #app-avisos{display:inline-flex}
#app-avisos{display:none;align-items:center;gap:6px;margin-left:auto;white-space:nowrap}
#app-avisos[data-on="1"] b{color:var(--si,#1E7B4F)}
@media (max-width:760px){
  .modo-app .shell{grid-template-rows:1fr;grid-template-columns:1fr}
  .modo-app .rail,.modo-app .rail:hover,.modo-app .rail:has(:focus-visible){position:fixed;left:0;right:0;bottom:0;top:auto;z-index:1000;width:auto;height:auto;
    border-bottom:none;border-top:1px solid var(--line);background:var(--surface);padding:4px 6px calc(4px + env(safe-area-inset-bottom));box-shadow:0 -6px 20px rgba(0,0,0,.08)}
  .modo-app .rail-foot,.modo-app .brand-mark{display:none}
  .modo-app .nav{width:100%;justify-content:space-around;overflow-x:auto;scrollbar-width:none}
  .modo-app .nav::-webkit-scrollbar{display:none}
  .modo-app .nav button{flex-direction:column;gap:2px;padding:6px 8px;min-width:58px}
  .modo-app .nav button span:not(.tally){display:block!important;opacity:1!important;font-size:10px;line-height:1.1}
  .modo-app .nav button .tally{display:inline-block!important;opacity:1!important;position:absolute;top:2px;right:6px;font-size:10px}
  .modo-app .nav button{position:relative}
  .modo-app .main{padding-bottom:calc(64px + env(safe-area-inset-bottom))}
  .modo-app .topbar{padding-top:calc(var(--s3,12px) + env(safe-area-inset-top))}
  .modo-app .fab{bottom:calc(80px + env(safe-area-inset-bottom))}
}
.app-dlg{border:1px solid var(--line);border-radius:14px;padding:18px 20px;width:calc(100% - 32px);max-width:420px;background:var(--surface);color:var(--ink)}
.app-dlg::backdrop{background:rgba(0,0,0,.45)}.app-dlg h3{margin:0 0 6px}.app-dlg p{color:var(--ink-3);font-size:14px;margin:6px 0 12px}
.app-dlg label{display:flex;gap:10px;align-items:center;padding:8px 0;font-size:15px}.app-dlg input[type=text]{width:100%;padding:9px 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);font:inherit}
.app-dlg .acc{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:14px}`;
  document.head.appendChild(css);

  const TIPOS = [['inbox', 'Mensajes nuevos del Inbox'], ['propuesta', 'Propuestas: la abrió, reservó o aceptó'], ['cobros', 'Cobros vencidos (cada mañana)'], ['servicios', 'Servicios del día (cada mañana)']];
  const rol = () => window.crmRol || 'cliente';
  const tiposDeRol = () => (rol() === 'operativo' ? ['servicios'] : rol() === 'cotizador' ? ['inbox', 'propuesta', 'servicios'] : TIPOS.map((t) => t[0]));
  const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const usuario = () => localStorage.getItem('op_usuario') || localStorage.getItem('ct_usuario') || '';
  const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
  const api = (ruta, body) => fetch('/api/app/' + ruta, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crm-token': localStorage.getItem('crm_token') || '', 'x-crm-usuario': encodeURIComponent(usuario()) }, body: JSON.stringify(body || {}) })
    .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'No se pudo'); return d; });

  async function suscripcion() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
    const reg = await navigator.serviceWorker.ready;
    return reg.pushManager.getSubscription();
  }
  async function pintarBoton() {
    const b = document.getElementById('app-avisos'); if (!b) return;
    const s = await suscripcion().catch(() => null);
    const on = !!s && window.Notification && Notification.permission === 'granted';
    b.dataset.on = on ? '1' : '0';
    b.innerHTML = `<span aria-hidden="true">🔔</span><b>${on ? 'Avisos' : 'Activar avisos'}</b>`;
  }

  async function abrir() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !window.Notification) {
      alert(esIOS && !standalone
        ? 'En iPhone primero agrega la app a la pantalla de inicio: en Safari toca Compartir › "Agregar a inicio", y ábrela desde el ícono. Necesita iOS 16.4 o más nuevo.'
        : 'Este navegador no permite notificaciones. Usa Chrome en Android o la app agregada a inicio en iPhone.');
      return;
    }
    const actual = await suscripcion().catch(() => null);
    let guardados = []; try { guardados = JSON.parse(localStorage.getItem('app_tipos') || 'null') || tiposDeRol(); } catch (e) { guardados = tiposDeRol(); }
    const d = document.createElement('dialog'); d.className = 'app-dlg';
    d.innerHTML = `<form method="dialog"><h3>Notificaciones</h3><p>Te aviso en este celular aunque la app esté cerrada.</p>
      <label style="display:block">Tu nombre<input type="text" name="usuario" value="${(usuario() || '').replace(/"/g, '&quot;')}" placeholder="Lorenzo, Álvaro…" required></label>
      ${TIPOS.filter(([k]) => tiposDeRol().includes(k)).map(([k, t]) => `<label><input type="checkbox" name="t" value="${k}" ${guardados.includes(k) ? 'checked' : ''}> ${t}</label>`).join('')}
      ${rol() === 'operativo' ? '<p>Llegan tus servicios: el nombre tiene que ser igual al que figura como guía o chofer.</p>' : ''}
      <div class="acc">${actual ? '<button type="button" class="btn btn-ghost" data-a="off">Apagar</button><button type="button" class="btn btn-ghost" data-a="prueba">Probar</button>' : ''}<button type="button" class="btn btn-ghost" data-a="no">Cerrar</button><button class="btn btn-primary" value="si">${actual ? 'Guardar' : 'Activar'}</button></div></form>`;
    document.body.appendChild(d);
    const cerrar = () => { d.close(); d.remove(); };
    d.querySelector('[data-a="no"]').onclick = cerrar;
    const off = d.querySelector('[data-a="off"]');
    if (off) off.onclick = async () => { try { await api('desuscribir', { endpoint: actual.endpoint }); await actual.unsubscribe(); } catch (e) {} cerrar(); pintarBoton(); };
    const pr = d.querySelector('[data-a="prueba"]');
    if (pr) pr.onclick = async () => { try { await api('probar', { endpoint: actual.endpoint }); pr.textContent = 'Enviada ✓'; } catch (e) { alert(e.message); } };
    d.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const nombre = d.querySelector('[name="usuario"]').value.trim();
      const tipos = [...d.querySelectorAll('[name="t"]:checked')].map((x) => x.value);
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') { alert('El celular no dio permiso. Actívalo en Ajustes › Notificaciones › Luna Llena.'); return; }
        const r = await fetch('/api/app/vapid'); const v = await r.json(); if (!v.clave) throw new Error(v.error || 'Falta configurar las notificaciones');
        const reg = await navigator.serviceWorker.ready;
        const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(v.clave) }));
        if (nombre) { localStorage.setItem('op_usuario', nombre); if (!localStorage.getItem('ct_usuario')) localStorage.setItem('ct_usuario', nombre); }
        localStorage.setItem('app_tipos', JSON.stringify(tipos));
        await api('suscribir', { subscription: sub.toJSON(), usuario: nombre, tipos, dispositivo: navigator.userAgent.slice(0, 120), probar: !actual });
        cerrar(); pintarBoton();
      } catch (er) { alert('No se pudo activar: ' + er.message); }
    };
    d.showModal();
  }

  function montar() {
    const top = document.querySelector('.topbar');
    if (!top || document.getElementById('app-avisos')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'app-avisos'; b.className = 'btn btn-ghost btn-sm';
    b.onclick = abrir; top.appendChild(b); pintarBoton();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar); else montar();
  // Que el reloj de los avisos siga andando (si se paró, el CRM lo vuelve a arrancar).
  setTimeout(() => { fetch('/api/app/hola', { method: 'POST' }).catch(() => {}); }, 4000);
})();
