/* Quién usa este dispositivo: el botón con el nombre, abajo en el menú (y en "Más" en el celular).
   Dos cosas distintas: la clave (crm_token) decide qué se puede ver y tocar, y eso lo valida el servidor; el nombre
   (window.crmSoy) es con quién queda registrado cada cambio y a quién le llegan los avisos.
   "Cambiar" toca solo el nombre, entre la gente que entra con la misma clave. Para usar otra clave: Cerrar sesión. */
(function () {
  const lee = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
  const yo = () => (window.crmSoy && window.crmSoy.nombre()) || lee('ct_usuario');
  const token = () => lee('crm_token');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICONO = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20.5c.8-4 4-6 8-6s7.2 2 8 6"/></svg>';

  // Sin nombre en el encabezado, el servidor contesta la lista de la gente que entra con esta clave.
  async function gente() {
    try {
      const r = await fetch('/api/chat/inicio', { headers: { 'x-crm-token': token() } });
      const d = await r.json();
      if (r.ok && d.activo && d.personas) return { nombres: d.personas.map((p) => p.nombre), sumar: !!d.puede_sumar, lista: true };
    } catch {}
    return { nombres: window.crmRol === 'cotizador' ? ['Álvaro'] : ['Lorenzo'], sumar: window.crmRol !== 'cotizador', lista: false };
  }

  // ---------- avisos de este dispositivo ----------
  async function suscripcion() {
    if (!('serviceWorker' in navigator)) return null;
    const reg = await navigator.serviceWorker.getRegistration();
    return reg && reg.pushManager ? reg.pushManager.getSubscription() : null;
  }
  const conTope = (p, ms = 4000) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, ms))]);
  const post = (ruta, body) => fetch('/api/app/' + ruta, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crm-token': token(), 'x-crm-usuario': encodeURIComponent(yo()) }, body: JSON.stringify(body) });
  // Los avisos van por nombre: si cambia quién usa el dispositivo, tienen que seguir a la persona nueva.
  async function avisosAlNuevo() {
    const s = await suscripcion(); if (!s || !token()) return;
    let tipos; try { tipos = JSON.parse(lee('app_tipos')) || undefined; } catch {}
    await post('suscribir', { subscription: s.toJSON(), usuario: yo(), tipos, dispositivo: navigator.userAgent.slice(0, 120) });
  }
  async function apagarAvisos() {
    const s = await suscripcion(); if (!s) return;
    await post('desuscribir', { endpoint: s.endpoint });
    await s.unsubscribe();
  }

  let siguiendo = Promise.resolve();
  document.addEventListener('crm:usuario', () => { siguiendo = conTope(avisosAlNuevo()); pintar(); });

  async function cambiar(nombre) {
    if (window.crmSoy) window.crmSoy.poner(nombre);
    try { localStorage.setItem('crm_nombre', nombre); } catch {}   // el Inbox guarda el suyo para asignarse chats
    await siguiendo;
    location.reload();   // todas las secciones arrancan de nuevo con el nombre nuevo
  }
  async function salir() {
    await conTope(apagarAvisos());
    try { ['crm_token', 'crm_usuario', 'ct_usuario', 'op_usuario', 'crm_nombre'].forEach((k) => localStorage.removeItem(k)); } catch {}
    location.reload();
  }

  // ---------- ventana ----------
  const CSS = `
.us-dlg{border:1px solid var(--line);border-radius:20px;padding:22px;width:calc(100% - 32px);max-width:400px;background:var(--surface);color:var(--ink);font-size:14px;box-shadow:var(--shadow-lift)}
.us-dlg::backdrop{background:rgba(10,10,11,.35)}
.us-dlg h3{margin:0 0 4px;font-size:18px;letter-spacing:-.02em}
.us-dlg p{margin:0 0 14px;color:var(--ink-2);line-height:1.45}
.us-lista{display:grid;gap:8px}
.us-lista button{display:flex;justify-content:space-between;align-items:center;min-height:46px;padding:0 16px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink);font:inherit;font-weight:600;font-size:15px;cursor:pointer;text-align:left}
.us-lista button:hover{background:var(--surface-sunk)}
.us-lista button[aria-current="true"]{border-color:var(--ink);cursor:default}
.us-lista small{font-weight:500;color:var(--ink-3)}
.us-otro{display:flex;gap:8px;margin-top:8px}
.us-otro input{flex:1;min-width:0;min-height:42px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink);font:inherit;padding:0 14px}
.us-err{color:var(--danger);margin:8px 0 0!important}.us-err:empty{display:none}
.us-pie{display:flex;justify-content:space-between;gap:8px;margin-top:18px;padding-top:16px;border-top:1px solid var(--line-soft)}
.us-pie .us-salir{color:var(--danger)}`;

  let abierto = null;
  async function abrir() {
    if (abierto) return;
    if (!document.getElementById('us-css')) { const st = document.createElement('style'); st.id = 'us-css'; st.textContent = CSS; document.head.append(st); }
    const d = document.createElement('dialog'); d.className = 'us-dlg'; abierto = d;
    d.setAttribute('aria-labelledby', 'us-t');
    d.addEventListener('close', () => { d.remove(); abierto = null; });
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    document.body.append(d);
    d.innerHTML = '<h3 id="us-t">¿Quién usa este dispositivo?</h3><p>Cargando…</p>';
    d.showModal();
    const g = await gente(); if (abierto !== d) return;
    const actual = yo(), nombres = g.nombres.slice();
    if (actual && !nombres.includes(actual)) nombres.unshift(actual);
    const pie = () => {
      d.querySelector('.us-pie').innerHTML = '<button type="button" class="btn btn-ghost us-salir">Cerrar sesión</button><button type="button" class="btn btn-ghost" data-x>Listo</button>';
      d.querySelector('[data-x]').onclick = () => d.close();
      d.querySelector('.us-salir').onclick = () => {
        d.innerHTML = `<h3 id="us-t">¿Cerrar sesión?</h3><p>Para volver a entrar vas a necesitar tu clave, así que tenela a mano. También se apagan los avisos en este dispositivo.</p>
          <div class="us-pie"><button type="button" class="btn btn-ghost" data-x>Cancelar</button><button type="button" class="btn btn-primary" data-si>Cerrar sesión</button></div>`;
        d.querySelector('[data-x]').onclick = () => d.close();
        d.querySelector('[data-si]').onclick = (e) => { e.currentTarget.disabled = true; salir(); };
      };
    };
    d.innerHTML = `<h3 id="us-t">¿Quién usa este dispositivo?</h3>
      <p>Queda registrado en lo que hagas y los avisos llegan a ese nombre.${window.crmRol === 'cotizador' ? ' Para entrar con otro acceso, cerrá sesión y poné esa clave.' : ''}</p>
      <div class="us-lista">${nombres.map((n) => `<button type="button" data-n="${esc(n)}"${n === actual ? ' aria-current="true"' : ''}>${esc(n)}${n === actual ? '<small>ahora</small>' : ''}</button>`).join('')}</div>
      ${g.sumar ? '<form class="us-otro"><input name="nombre" maxlength="40" placeholder="Otro nombre" aria-label="Otro nombre" autocomplete="off" required><button class="btn btn-ghost">Usar</button></form>' : ''}
      <p class="us-err" role="alert"></p><div class="us-pie"></div>`;
    pie();
    d.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { if (b.dataset.n === yo()) return d.close(); d.querySelectorAll('button').forEach((x) => { x.disabled = true; }); cambiar(b.dataset.n); }; });
    const f = d.querySelector('.us-otro');
    if (f) f.onsubmit = async (e) => {
      e.preventDefault();
      const nombre = f.nombre.value.trim(); if (!nombre) return;
      const ya = nombres.find((n) => n.toLowerCase() === nombre.toLowerCase());
      if (!ya && g.lista) {
        try {
          const r = await fetch('/api/chat/personas', { method: 'POST', headers: { 'content-type': 'application/json', 'x-crm-token': token() }, body: JSON.stringify({ nombre, grupo: 'equipo' }) });
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo');
        } catch (er) { d.querySelector('.us-err').textContent = er.message; return; }
      }
      cambiar(ya || nombre);
    };
  }

  // ---------- botón del menú ----------
  function pintar() {
    const b = document.getElementById('us-btn'); if (!b) return;
    b.querySelector('span').textContent = yo() || '¿Quién sos?';
    b.title = yo() ? `Sos ${yo()}. Tocá para cambiar de usuario o cerrar sesión` : 'Decí quién sos o cerrá sesión';
    b.setAttribute('aria-label', b.title);
  }
  function montar() {
    const pie = document.querySelector('.rail-foot'); if (!pie || document.getElementById('us-btn')) return;
    pie.insertAdjacentHTML('afterbegin', `<button type="button" class="btn btn-ghost" id="us-btn">${ICONO}<span></span></button>`);
    document.getElementById('us-btn').onclick = abrir;
    pintar();
  }
  montar();
  window.usuario = { abrir, nombre: yo, icono: ICONO };
})();
