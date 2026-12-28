/* Pestaña "Tareas" del Inbox (#/tareas): el resumen de los chats de cada mañana y qué hacer con cada cliente.
   Lo escribe el análisis de las 8, que se hace fuera del CRM (crm/resumen-diario/). Acá se mira, se abre el chat
   con la respuesta escrita y se tilda. No manda nada al cliente: eso lo hace siempre la persona.
   El orden de trabajo de a un paso es de la guía del setter (guia-4c1f6a.js), que usa estas mismas tareas. */
(function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lee = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const yo = () => (window.crmSoy && window.crmSoy.nombre()) || lee('ct_usuario') || '';
  const R = () => document.getElementById('view-tareas');
  const GRUPOS = [['contestar', 'Contestar primero'], ['cotizar', 'Cotizaciones por mandar'], ['dato', 'Les falta un dato para cotizar'], ['seguimiento', 'Seguimientos']];
  let datos = null, visible = false, tPoll = null, falla = '', pinta = '';
  const guardando = new Set(), abiertos = new Set();

  async function api(body) {
    const r = await fetch('/api/waweb/tareas', { method: body ? 'POST' : 'GET',
      headers: { 'x-crm-token': lee('crm_token') || '', 'x-crm-usuario': encodeURIComponent(yo()), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `error ${r.status}`);
    return d;
  }
  const mismoDia = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const hora = (ms) => new Date(ms).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false });
  const cuando = (ms) => (mismoDia(ms, Date.now()) ? `hoy a las ${hora(ms)}` : mismoDia(ms, Date.now() - 864e5) ? `ayer a las ${hora(ms)}` : `el ${new Date(ms).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })}`);
  const ruta = (t) => { const q = t.borrador && !t.escrito_en ? '&texto=' + encodeURIComponent(t.borrador) : '';
    return t.jid ? '#/whatsapp?c=' + encodeURIComponent(t.jid) + q : t.numero ? '#/whatsapp?numero=' + String(t.numero).replace(/\D/g, '') + q : ''; };

  const CSS = `
#view-tareas .ta{max-width:860px;margin:0 auto}
#view-tareas .ta-res{margin:0 0 var(--s5)}
#view-tareas .ta-res h2{font-size:20px;margin:0 0 6px;letter-spacing:-.01em}
#view-tareas .ta-res p{margin:0;font-size:15px;line-height:1.55;max-width:70ch;white-space:pre-line;overflow-wrap:anywhere}
#view-tareas .ta-res small{display:block;margin-top:8px;color:var(--ink-3);font-size:12.5px}
#view-tareas .ta-viejo{color:var(--masomenos)}
#view-tareas h3{font-size:15px;margin:var(--s5) 0 8px;display:flex;gap:8px;align-items:baseline}
#view-tareas h3 i,#view-tareas summary i{font-style:normal;font-weight:500;color:var(--ink-3);font-variant-numeric:tabular-nums}
#view-tareas ul{list-style:none;margin:0;padding:0;background:var(--surface);border:1px solid var(--line);border-radius:12px;overflow:hidden}
#view-tareas li{display:grid;grid-template-columns:44px minmax(0,1fr) auto;align-items:start;padding:12px 14px 12px 4px}
#view-tareas li+li{border-top:1px solid var(--line-soft)}
#view-tareas .ta-ck{display:grid;place-items:center;width:44px;min-height:28px;cursor:pointer}
#view-tareas .ta-ck input{width:20px;height:20px;margin:0;accent-color:var(--si);cursor:pointer}
#view-tareas .ta-n{font-weight:650;font-size:15px;overflow-wrap:anywhere}
#view-tareas .ta-v{color:var(--ink-3);font-size:13px;margin-left:6px;font-weight:400}
#view-tareas .ta-q{margin:2px 0 0;font-size:14.5px;line-height:1.45;color:var(--ink-2);overflow-wrap:anywhere}
#view-tareas .ta-av{margin:4px 0 0;font-size:13px;color:var(--si);font-weight:600}
#view-tareas .ta-av.cli{color:var(--danger)}
#view-tareas li details{margin-top:6px;font-size:13.5px}
#view-tareas li summary{cursor:pointer;color:var(--ink-2);font-weight:600;padding:4px 0;width:max-content}
#view-tareas blockquote{margin:4px 0 0;padding:10px 12px;background:var(--surface-sunk);border-radius:8px;white-space:pre-line;line-height:1.45;overflow-wrap:anywhere}
#view-tareas li .btn{margin-left:12px;text-decoration:none}
#view-tareas li.hecha .ta-n,#view-tareas li.hecha .ta-q{color:var(--ink-3);text-decoration:line-through;text-decoration-thickness:1px}
#view-tareas .ta-hechas{margin-top:var(--s5)}
#view-tareas .ta-hechas>summary{cursor:pointer;font-weight:650;font-size:15px;padding:8px 0}
#view-tareas .ta-nada{color:var(--ink-2);font-size:15px;padding:var(--s5) 0}
@media (max-width:760px){
  #view-tareas li{grid-template-columns:44px minmax(0,1fr)}
  #view-tareas li .btn{grid-column:2;margin:10px 0 0;justify-content:center}
  #view-tareas .ta-v{display:block;margin:0}
}`;

  function fila(t) {
    const r = ruta(t), h = !!t.hecha_en, id = 'ta-' + String(t.clave).replace(/\W/g, '_');
    const av = h ? `<p class="ta-v" style="margin:2px 0 0">${t.hecha_por ? esc(t.hecha_por) + ', ' : ''}${cuando(t.hecha_en)}</p>`
      : t.cliente_en && t.cliente_en > (t.escrito_en || 0) ? `<p class="ta-av cli">Volvió a escribir ${cuando(t.cliente_en)}</p>`
      : t.escrito_en ? `<p class="ta-av">Ya le escribieron ${cuando(t.escrito_en)}. Si quedó resuelto, tildala.</p>` : '';
    return `<li class="${h ? 'hecha' : ''}"><label class="ta-ck"><input type="checkbox" data-clave="${esc(t.clave)}" aria-labelledby="${id}"${h ? ' checked' : ''}${guardando.has(t.clave) ? ' disabled' : ''}></label>
      <div><span class="ta-n" id="${id}">${esc(t.nombre)}</span>${t.viaje ? `<span class="ta-v">${esc(t.viaje)}</span>` : ''}
        <p class="ta-q">${esc(t.que_hacer)}</p>${av}${t.asignado_a && !h ? '<p class="ta-v" style="margin:4px 0 0">Lo está atendiendo Álvaro</p>' : ''}
        ${t.borrador && !h ? `<details data-det="${esc(t.clave)}"${abiertos.has(t.clave) ? ' open' : ''}><summary>Respuesta sugerida</summary><blockquote>${esc(t.borrador)}</blockquote></details>` : ''}</div>
      ${r && !h ? `<a class="btn btn-ghost btn-sm" href="${esc(r)}">Abrir chat</a>` : ''}</li>`;
  }

  function pintar() {
    const v = R(); if (!v || !visible) return;
    if (!document.getElementById('ta-css')) { const s = document.createElement('style'); s.id = 'ta-css'; s.textContent = CSS; document.head.append(s); }
    let h;
    if (!datos) h = `<div class="ta"><p class="ta-nada">${falla ? 'No pude cargar las tareas. Pruebo de nuevo solo.' : 'Cargando…'}</p></div>`;
    else {
      const ab = datos.tareas.filter((t) => !t.hecha_en), he = datos.tareas.filter((t) => t.hecha_en).sort((a, b) => b.hecha_en - a.hecha_en), r = datos.resumen;
      const viejo = r && Date.now() - r.visto_hasta > 26 * 3600e3;
      h = `<div class="ta">${r ? `<section class="ta-res"><h2>${mismoDia(r.creado_en, Date.now()) ? 'Resumen de hoy' : 'Último resumen'}</h2><p>${esc(r.texto)}</p>
          <small class="${viejo ? 'ta-viejo' : ''}">${viejo ? 'No se actualizó hoy. ' : ''}Chats leídos hasta ${cuando(r.visto_hasta).replace(/^el /, 'el ')}.</small></section>` : ''}
        ${GRUPOS.map(([k, n]) => { const l = ab.filter((t) => t.tipo === k); return l.length ? `<section><h3>${n} <i>${l.length}</i></h3><ul>${l.map(fila).join('')}</ul></section>` : ''; }).join('')}
        ${ab.length ? '' : `<p class="ta-nada">${r ? 'Listo, no queda ninguna tarea. La lista se actualiza mañana a las 8.' : 'Todavía no hay tareas. Aparecen acá cada mañana a las 8.'}</p>`}
        ${he.length ? `<details class="ta-hechas" data-det="_hechas"${abiertos.has('_hechas') ? ' open' : ''}><summary>Hechas <i>${he.length}</i></summary><ul>${he.map(fila).join('')}</ul></details>` : ''}</div>`;
    }
    if (h === pinta && v.firstElementChild) return;
    const f = v.contains(document.activeElement) ? document.activeElement.dataset.clave : null, y = v.scrollTop;
    pinta = h; v.innerHTML = h; v.scrollTop = y;
    if (f) { const n = [...v.querySelectorAll('input[data-clave]')].find((x) => x.dataset.clave === f); if (n) n.focus({ preventScroll: true }); }
  }
  function contar() {
    const n = datos ? datos.tareas.filter((t) => !t.hecha_en).length : 0, e = document.getElementById('ib-tab-ta-tally');
    if (e) e.textContent = n || '';
  }
  async function cargar() {
    clearTimeout(tPoll);
    if (document.visibilityState === 'visible' && !guardando.size) {
      try { const d = await api(); if (!guardando.size) datos = d; falla = ''; } catch (e) { falla = e.message; }
      contar(); pintar();
    }
    clearTimeout(tPoll); tPoll = setTimeout(cargar, visible ? 30000 : 300000);
  }

  async function tildar(clave, hecha) {
    const t = datos.tareas.find((x) => x.clave === clave); if (!t || guardando.has(clave)) return;
    const antes = [t.hecha_en, t.hecha_por];
    guardando.add(clave); t.hecha_en = hecha ? Date.now() : null; t.hecha_por = hecha ? yo() : null; pintar(); contar();
    try { await api({ clave, hecha }); if (window.guia) window.guia.refrescar(); }
    catch (e) { [t.hecha_en, t.hecha_por] = antes; if (window.toast) window.toast('No se pudo guardar: ' + e.message, { tipo: 'error' }); }
    guardando.delete(clave); pintar(); contar();
  }

  function enganchar() {
    const v = R(); if (!v || v.dataset.ta) return; v.dataset.ta = '1';
    v.addEventListener('change', (e) => { const c = e.target.closest('input[data-clave]'); if (c) tildar(c.dataset.clave, c.checked); });
    // "toggle" no burbujea: se escucha en captura.
    v.addEventListener('toggle', (e) => { const k = e.target.dataset && e.target.dataset.det; if (k) abiertos[e.target.open ? 'add' : 'delete'](k); }, true);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && datos) cargar(); });
  }
  window.tareas = {
    mostrar() { visible = true; enganchar(); pintar(); cargar(); },
    ocultar() { visible = false; },
    // La llama wa-4c1f6a.js cuando el CRM tiene el WhatsApp del QR: ahí aparece la pestaña, solo para el equipo.
    arrancar() {
      if (!['admin', 'cliente'].includes(window.crmRol)) return;
      const b = document.querySelector('#ib-tabs [data-ib="tareas"]'); if (b) b.hidden = false;
      cargar();
    },
  };
})();
