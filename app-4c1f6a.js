// App del celular (PWA): modo app, service worker y botón de notificaciones.
// Modo app = abierta desde el ícono (display-mode standalone) o con ?app=1. En modo app no se ven
// las secciones de marketing (contenido, performance, anuncios, web y formulario) y en el
// celular el menú va abajo. Objetivos sí está (solo admin; el panel lo saca al resto).
// En la compu (mouse) no hay modo app del celular. Instalada como app (ventana propia) es la "app de
// escritorio": solo Cotizaciones, Operación, los chats y Objetivos (admin), sin pedir leads ni contenido, para que ande
// liviana. En una pestaña de Chrome se ve el CRM completo. Las dos suman el botón de notificaciones.
(function () {
  const q = new URLSearchParams(location.search);
  const standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  try { if (q.has('app')) sessionStorage.setItem('modo_app', '1'); } catch (e) {}
  let marcado = false; try { marcado = sessionStorage.getItem('modo_app') === '1'; } catch (e) {}
  const escritorio = !!(window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches);
  const esApp = (standalone || q.has('app') || marcado) && !escritorio;
  window.esApp = esApp;
  // Ventana propia en la compu = instalada. ?app=1 solo no alcanza: los avisos abren con ese link en una pestaña.
  const ventanaPropia = !!(window.matchMedia && matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: minimal-ui)').matches);
  const appEscritorio = escritorio && ventanaPropia;
  window.esAppEscritorio = appEscritorio;
  // Lo único que se abre en la app de escritorio (el panel lo aplica en irA y modoAppEscritorio).
  window.APP_ESCRITORIO = ['cotizaciones', 'propuestas', 'operacion', 'op', 'equipo', 'inbox', 'whatsapp', 'tareas', 'objetivos'];
  window.APP_OCULTAS = ['planificador', 'historias', 'estadisticas', 'performance', 'anuncios', 'web', 'formulario'];

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.ir) location.href = e.data.ir; });
  }
  if (!esApp && !escritorio) return;
  document.documentElement.classList.add(esApp ? 'modo-app' : 'con-avisos');
  if (appEscritorio) document.documentElement.classList.add('modo-app-escritorio');

  // Que no se haga zoom como en una web: sin pellizcar, sin doble toque y sin el zoom de iPhone al escribir.
  const vp = document.querySelector('meta[name="viewport"]');
  if (esApp) {
    if (vp) vp.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
    ['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
    document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
  }

  const css = document.createElement('style');
  css.textContent = `
.modo-app ${window.APP_OCULTAS.map((s) => `[data-seccion="${s}"]`).join(',.modo-app ')}{display:none!important}
.modo-app #app-avisos,.con-avisos #app-avisos{display:inline-flex}
#app-avisos{display:none;position:relative}
/* App de escritorio: desde el primer pintado, sin el menú de lo que no se abre ni la vista de Leads (el panel pone hidden después). */
.modo-app-escritorio .nav [data-seccion]${window.APP_ESCRITORIO.map((s) => `:not([data-seccion="${s}"])`).join('')},
.modo-app-escritorio #ib-tabs [data-ib="leads"],.modo-app-escritorio #ib-tabs [data-ib="setter"],
.modo-app-escritorio #view,.modo-app-escritorio #kpis{display:none!important}
.app-mas-btn{display:none}
#app-avisos svg{width:16px;height:16px;flex:none}
/* Sin avisos en este dispositivo: la campana va tachada. */
#app-avisos[data-on="0"]{color:var(--ink-3)}
#app-avisos[data-on="0"]::after{content:"";position:absolute;left:50%;top:50%;width:20px;height:1.7px;border-radius:2px;background:currentColor;transform:translate(-50%,-50%) rotate(45deg)}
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

  /* Fijo como una app: sin zoom, sin rebote, sin correr la página de costado. iPhone hace zoom si el texto del campo es < 16px. */
  html.modo-app{touch-action:manipulation;-webkit-text-size-adjust:100%}
  html.modo-app,.modo-app body{overscroll-behavior:none;overflow-x:hidden;max-width:100vw}
  .modo-app input,.modo-app select,.modo-app textarea{font-size:16px!important}
  .modo-app *{-webkit-tap-highlight-color:transparent}

  /* Arriba: sin "conectado", recargar ni avisos (van en ⋯ Más). */
  .modo-app .topbar .sync,.modo-app #reload-btn,.modo-app #app-avisos{display:none!important}
  .modo-app .topbar{gap:8px;padding:calc(8px + env(safe-area-inset-top)) 12px 8px}
  .modo-app .nav button.app-en-mas{display:none!important}
  .modo-app .nav .app-mas-btn{display:flex!important}

  /* ---------- Inbox como WhatsApp ---------- */
  html.app-inbox .topbar,html.app-inbox #kpis{display:none!important}
  html.app-inbox #view-inbox{padding:0!important;height:calc(100dvh - 64px - env(safe-area-inset-bottom))}
  html.app-inbox .main{padding-bottom:0}
  html.app-inbox #view-inbox .ib{border:0!important;border-radius:0!important;box-shadow:none!important;margin:0!important;height:100%}
  html.app-inbox .ib-filtros{padding:calc(10px + env(safe-area-inset-top)) 12px 8px;border-bottom:1px solid var(--line);background:var(--surface)}
  html.app-inbox .ib-barra{display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:0;min-height:0}
  html.app-inbox .ib-barra .ib-cuenta{flex:1 0 100%;display:block;font-size:24px;font-weight:800;color:var(--ink);margin:0 0 6px}
  html.app-inbox .ib-barra .btn,html.app-inbox .ib-barra button{white-space:nowrap;flex:none;border-radius:18px;padding:6px 12px;font-size:13px}
  html.app-inbox .ib-lista .ib-item{padding-left:12px}
  /* Chat abierto: pantalla completa, sin la barra de abajo; cabecera de una línea y el campo pegado abajo. */
  html.app-chat .rail{display:none!important}
  html.app-chat #view-inbox{height:100dvh}
  html.app-chat .ib-head{display:flex;align-items:center;gap:8px;padding:calc(6px + env(safe-area-inset-top)) 8px 6px;flex-wrap:nowrap;background:var(--surface);border-bottom:1px solid var(--line);min-height:56px}
  html.app-chat .ib-head .ib-volver{font-size:0!important;width:36px;height:36px;padding:0!important;border:0!important;background:none!important;flex:none}
  html.app-chat .ib-head .ib-volver::before{content:"‹";font-size:34px;line-height:30px;font-weight:300;color:var(--ink)}
  html.app-chat .ib-head .ib-av{width:36px!important;height:36px!important;flex:none;font-size:13px}
  html.app-chat .ib-head-quien{flex:1;min-width:0;display:flex;flex-direction:column}
  html.app-chat .ib-head-quien b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:16px;display:flex;align-items:center;gap:6px}
  html.app-chat .ib-head-quien small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px}
  html.app-chat .ib-head-quien .ib-calif{font-size:11px;padding:1px 6px}
  html.app-chat .ib-head-acc{flex:none;display:flex;align-items:center;gap:0}
  html.app-chat .ib-head-acc > .btn:not(#ib-ia-btn),html.app-chat .ib-ficha-btn{display:none!important}
  html.app-chat #ib-ia-btn{font-size:12px;padding:5px 9px;min-height:30px;border-radius:15px;margin-right:2px}
  html.app-chat .ib-mas > summary{font-size:0!important;width:36px;height:36px;padding:0!important;border:0!important;background:none!important;list-style:none;display:flex;align-items:center;justify-content:center}
  html.app-chat .ib-mas > summary::-webkit-details-marker{display:none}
  html.app-chat .ib-mas > summary::before{content:"⋮";font-size:24px;color:var(--ink)}
  html.app-chat .ib-hilo{padding:10px 8px;gap:4px}
  html.app-chat .ib-hilo .ib-msj{max-width:82%}
  html.app-chat .ib-pie,html.app-chat #ib-pie{padding:6px 8px calc(6px + env(safe-area-inset-bottom));background:var(--surface);border-top:1px solid var(--line)}
  html.app-chat .ib-comp{display:flex;align-items:flex-end;gap:6px}
  html.app-chat .ib-comp textarea{border-radius:20px;padding:9px 14px;min-height:40px;flex:1}
  html.app-chat .ib-comp .ib-send{width:42px;height:42px;border-radius:50%;flex:none}
  html.app-chat .ib-plantilla{font-size:0!important;width:40px;height:40px;border-radius:50%;flex:none;padding:0}
  html.app-chat .ib-plantilla::before{content:"📄";font-size:18px}
  html.app-chat .ib-comp-hint{display:none!important}
}
/* Hoja "Más" (abajo, como en una app) */
.app-hoja{border:0;border-radius:16px 16px 0 0;padding:8px 0 calc(12px + env(safe-area-inset-bottom));margin:auto 0 0;width:100%;max-width:100%;background:var(--surface);color:var(--ink);box-shadow:0 -10px 40px rgba(0,0,0,.25)}
.app-hoja::backdrop{background:rgba(0,0,0,.4)}
.app-hoja .tirador{width:40px;height:5px;border-radius:3px;background:var(--line);margin:4px auto 10px}
.app-hoja button,.app-hoja .fila{display:flex;align-items:center;gap:14px;width:100%;padding:14px 20px;border:0;background:none;color:var(--ink);font:inherit;font-size:16px;text-align:left}
.app-hoja button:active{background:var(--surface-2)}
.app-hoja svg{width:20px;height:20px;flex:none}
.app-hoja .sep{height:1px;background:var(--line);margin:6px 0}
.app-hoja .fila small{color:var(--ink-3)}
.app-dlg{border:1px solid var(--line);border-radius:14px;padding:18px 20px;width:calc(100% - 32px);max-width:420px;background:var(--surface);color:var(--ink)}
.app-dlg::backdrop{background:rgba(0,0,0,.45)}.app-dlg h3{margin:0 0 6px}.app-dlg p{color:var(--ink-3);font-size:14px;margin:6px 0 12px}
.app-dlg label{display:flex;gap:10px;align-items:center;padding:8px 0;font-size:15px}.app-dlg input[type=text]{width:100%;margin-top:6px;padding:9px 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);font:inherit}
.app-dlg .acc{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:14px}`;
  document.head.appendChild(css);

  const TIPOS = [['chat', 'Chat del equipo: cuando te nombran o te escriben'], ['inbox', 'Mensajes nuevos de WhatsApp'], ['propuesta', 'Propuestas: la abrió, reservó o aceptó'], ['cobros', 'Cobros vencidos (cada mañana)'], ['operacion', 'Operación: venta nueva, resumen de la mañana y problemas en viaje']];   // 'servicios' (servicios del día) se sacó el 16/12/2026
  const rol = () => window.crmRol || 'cliente';
  const tiposDeRol = () => (rol() === 'operativo' ? ['servicios', 'chat'] : rol() === 'cotizador' ? ['inbox', 'propuesta', 'servicios', 'chat', 'operacion'] : TIPOS.map((t) => t[0]).filter((t) => t !== 'operacion' || rol() === 'admin'));
  const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const usuario = () => (window.crmSoy && window.crmSoy.nombre()) || localStorage.getItem('op_usuario') || localStorage.getItem('ct_usuario') || '';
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
    b.innerHTML = ICO.avisos;
    b.title = on ? 'Avisos activados: elegir cuáles o apagarlos' : 'Activar avisos en este dispositivo';
    b.setAttribute('aria-label', b.title);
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
    // El chat del equipo llegó después: quien ya tenía sus avisos elegidos lo recibe marcado la primera vez.
    try { if (!localStorage.getItem('app_tipos_chat')) { if (!guardados.includes('chat')) guardados.push('chat'); localStorage.setItem('app_tipos_chat', '1'); } } catch (e) {}
    // Lo mismo con los avisos de Operación (Goat y Álvaro).
    try { if (tiposDeRol().includes('operacion') && !localStorage.getItem('app_tipos_operacion')) { if (!guardados.includes('operacion')) guardados.push('operacion'); localStorage.setItem('app_tipos_operacion', '1'); } } catch (e) {}
    const d = document.createElement('dialog'); d.className = 'app-dlg';
    d.innerHTML = `<form method="dialog"><h3>Notificaciones</h3><p>${escritorio ? 'Te aviso en esta compu aunque la ventana esté cerrada, mientras el navegador siga abierto de fondo.' : 'Te aviso en este celular aunque la app esté cerrada.'}</p>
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
        if (perm !== 'granted') { alert(escritorio ? 'El navegador no dio permiso. Actívalo en el candado de la barra de direcciones › Notificaciones › Permitir.' : 'El celular no dio permiso. Actívalo en Ajustes › Notificaciones › Luna Llena.'); return; }
        const r = await fetch('/api/app/vapid'); const v = await r.json(); if (!v.clave) throw new Error(v.error || 'Falta configurar las notificaciones');
        const reg = await navigator.serviceWorker.ready;
        const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(v.clave) }));
        if (nombre) { if (window.crmSoy) window.crmSoy.poner(nombre); else { localStorage.setItem('op_usuario', nombre); if (!localStorage.getItem('ct_usuario')) localStorage.setItem('ct_usuario', nombre); } }
        localStorage.setItem('app_tipos', JSON.stringify(tipos));
        await api('suscribir', { subscription: sub.toJSON(), usuario: nombre, tipos, dispositivo: navigator.userAgent.slice(0, 120), probar: !actual });
        cerrar(); pintarBoton();
      } catch (er) { alert('No se pudo activar: ' + er.message); }
    };
    d.showModal();
  }

  // ---------- barra de abajo: 4 secciones + "⋯ Más" ----------
  const PRIORIDAD = ['inbox', 'operacion', 'leads', 'op', 'equipo', 'cotizaciones', 'ventas', 'propuestas', 'conversacion', 'cotizador', 'objetivos'];   // lo que no está acá ordena primero (indexOf -1)
  const EN_BARRA = 4;
  const ICO = {
    recargar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4.5V11h-6.5"/></svg>',
    avisos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
    tema: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2"/></svg>',
  };
  const visibles = () => [...document.querySelectorAll('.nav button[data-seccion]')].filter((b) => !b.hidden && !b.classList.contains('nav-hija') && !window.APP_OCULTAS.includes(b.dataset.seccion));   // nav-hija: vive como pestaña de otra sección
  function ordenarBarra() {
    const nav = document.querySelector('.nav'); if (!nav) return;
    const vs = visibles().sort((a, b) => PRIORIDAD.indexOf(a.dataset.seccion) - PRIORIDAD.indexOf(b.dataset.seccion));
    vs.forEach((b, i) => { b.style.order = i; b.classList.toggle('app-en-mas', i >= EN_BARRA); });
    let mas = nav.querySelector('.app-mas-btn');
    if (!mas) {
      mas = document.createElement('button'); mas.type = 'button'; mas.className = 'app-mas-btn';
      mas.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg><span>Más</span>';
      mas.onclick = abrirMas; nav.appendChild(mas);
    }
    mas.style.order = 99;
    // Si la sección abierta está en "Más", se marca "Más".
    const actual = vs.find((b) => b.getAttribute('aria-current') === 'true');
    const marcar = String(!!actual && actual.classList.contains('app-en-mas'));
    if (mas.getAttribute('aria-current') !== marcar) mas.setAttribute('aria-current', marcar);   // solo si cambia: el observer mira este atributo
  }
  function abrirMas() {
    const extra = visibles().filter((b) => b.classList.contains('app-en-mas'));
    const sync = (document.getElementById('sync-text') || {}).textContent || '';
    const conectado = !document.getElementById('sync-dot') || !/off|error|sin/i.test(document.getElementById('sync-dot').className + ' ' + sync);
    const d = document.createElement('dialog'); d.className = 'app-hoja';
    d.innerHTML = `<div class="tirador"></div>
      ${extra.map((b, i) => `<button type="button" data-ir="${i}">${b.querySelector('svg') ? b.querySelector('svg').outerHTML : ''}<span>${b.querySelector('span') ? b.querySelector('span').textContent : b.dataset.seccion}</span></button>`).join('')}
      ${document.querySelector('#ib-tabs [data-ib="setter"]') && !document.getElementById('nav-inbox').hidden && window.crmRol !== 'cotizador' ? '<button type="button" data-a="setter"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="8" width="14" height="11" rx="2"/><path d="M12 8V5M9 13h.01M15 13h.01"/></svg><span>Setter IA</span></button>' : ''}
      ${extra.length ? '<div class="sep"></div>' : ''}
      ${window.usuario ? `<button type="button" data-a="usuario">${window.usuario.icono}<span>${window.usuario.nombre() ? window.usuario.nombre().replace(/</g, '&lt;') + ' · cambiar o salir' : 'Decir quién soy'}</span></button>` : ''}
      <button type="button" data-a="avisos">${ICO.avisos}<span>Notificaciones</span></button>
      <button type="button" data-a="recargar">${ICO.recargar}<span>Recargar</span></button>
      <button type="button" data-a="tema">${ICO.tema}<span>Tema claro / oscuro</span></button>
      <div class="fila"><span style="width:20px;text-align:center;color:${conectado ? 'var(--si,#1E7B4F)' : 'var(--danger,#C0392B)'}">●</span><small>${conectado ? 'Conectado' : 'Sin conexión'}${sync && sync !== '—' ? ' · actualizado ' + sync.replace(/</g, '&lt;') : ''}</small></div>`;
    document.body.appendChild(d);
    const cerrar = () => { d.close(); d.remove(); };
    d.addEventListener('click', (e) => { if (e.target === d) cerrar(); });
    d.querySelectorAll('[data-ir]').forEach((x) => { x.onclick = () => { cerrar(); extra[Number(x.dataset.ir)].click(); }; });
    const st = d.querySelector('[data-a="setter"]'); if (st) st.onclick = () => { cerrar(); location.hash = '#/setter'; };
    const us = d.querySelector('[data-a="usuario"]'); if (us) us.onclick = () => { cerrar(); window.usuario.abrir(); };
    d.querySelector('[data-a="avisos"]').onclick = () => { cerrar(); abrir(); };
    d.querySelector('[data-a="recargar"]').onclick = () => { cerrar(); const r = document.getElementById('reload-btn'); if (r) r.click(); else location.reload(); };
    d.querySelector('[data-a="tema"]').onclick = () => { cerrar(); const t = document.getElementById('theme-btn'); if (t) t.click(); };
    d.showModal();
  }

  // ---------- Inbox: marca si está abierto y si hay un chat abierto; arregla la cabecera del chat ----------
  function arreglarCabecera() {
    const head = document.getElementById('ib-head'); if (!head) return;
    const menu = head.querySelector('.ib-mas-menu'); const ia = head.querySelector('#ib-ia-btn');
    // "Pausar IA" queda siempre a la vista en la cabecera del chat (no va al menú ⋮).
    const det = head.querySelector('details.ib-mas');
    if (det && !det.dataset.app) {
      det.dataset.app = '1';
      // En el celular, ⋮ abre las opciones del chat como hoja desde abajo (cada opción toca el botón original).
      det.querySelector('summary').addEventListener('click', (e) => {
        if (!matchMedia('(max-width:760px)').matches) return;
        e.preventDefault();
        const ops = [...det.querySelectorAll('.ib-mas-menu button')].filter((b) => !b.hidden && !b.disabled);
        hoja(ops.map((b) => ({ texto: b.textContent.trim(), rojo: b.classList.contains('ib-borrar'), fn: () => b.click() })));
      });
    }
  }
  function hoja(items) {
    const d = document.createElement('dialog'); d.className = 'app-hoja';
    d.innerHTML = '<div class="tirador"></div>' + items.map((x, i) => `<button type="button" data-i="${i}"${x.rojo ? ' style="color:var(--danger,#C0392B)"' : ''}><span>${x.texto.replace(/</g, '&lt;')}</span></button>`).join('');
    document.body.appendChild(d);
    const cerrar = () => { d.close(); d.remove(); };
    d.addEventListener('click', (e) => { if (e.target === d) cerrar(); });
    d.querySelectorAll('[data-i]').forEach((x) => { x.onclick = () => { cerrar(); items[Number(x.dataset.i)].fn(); }; });
    d.showModal();
  }
  let obsHead = null;
  function revisarVista() {
    const v = document.getElementById('view-inbox');
    const enInbox = !!v && !v.hidden;
    const root = document.getElementById('ib-root');
    const enChat = enInbox && !!root && root.dataset.abierto === '1';
    // Las reglas de app-inbox / app-chat solo valen en pantallas de celular (están dentro del @media).
    document.documentElement.classList.toggle('app-inbox', enInbox);
    document.documentElement.classList.toggle('app-chat', enChat);
    const head = document.getElementById('ib-head');
    if (head && !obsHead) { obsHead = new MutationObserver(arreglarCabecera); obsHead.observe(head, { childList: true }); arreglarCabecera(); }
    ordenarBarra();
  }

  function montar() {
    const top = document.querySelector('.topbar');
    if (!top || document.getElementById('app-avisos')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'app-avisos'; b.className = 'icon-btn';
    b.onclick = abrir; top.appendChild(b); pintarBoton();
    if (!esApp) return;   // en la compu: solo el botón, el menú queda como siempre
    ordenarBarra();
    new MutationObserver(revisarVista).observe(document.querySelector('.nav'), { attributes: true, subtree: true, attributeFilter: ['hidden', 'aria-current'] });
    setInterval(revisarVista, 400);
    window.addEventListener('resize', revisarVista);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar); else montar();
  // Que el reloj de los avisos siga andando (si se paró, el CRM lo vuelve a arrancar).
  setTimeout(() => { fetch('/api/app/hola', { method: 'POST' }).catch(() => {}); }, 4000);
})();
