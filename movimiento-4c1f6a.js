// Movimientos del estilo nuevo (dic 2026). Todo se prende solo con html.estilo-nuevo
// (interruptor "Estilo nuevo" del menú, localStorage estilo_nuevo); apagado, este archivo
// no cambia nada y window.preguntar() es el confirm() de siempre.
//
// Se engancha desde afuera, sin tocar la lógica del panel:
//  - levantar al arrastrar ........ dragstart/dragend/drop (captura) + FLIP al re-dibujar
//  - borrado que se achica ........ envuelve borrarConDeshacer() y preguntar({borrar})
//  - check que se dibuja ........... avisos de tipo 'ok' y final de la barra de los botones
//  - mantener para confirmar ...... preguntar(msg, { borrar:true })
//  - marca que se desliza .......... .subtabs y .cv-vswitch
//  - botón → barra de progreso ..... el botón que disparó un fetch muestra el avance
//  - menú que sale del botón ....... popovers que aparecen se abren desde lo que se tocó
//  - deslizar para acciones ........ celular: filas de listas (Inbox, Operación) → Abrir / Borrar si la fila lo tiene
//  - interruptor que se estira y buscador que se agranda: solo CSS (estilo-nuevo-4c1f6a.css)
(() => {
  'use strict';
  const H = document.documentElement;
  const activo = () => H.classList.contains('estilo-nuevo');
  const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const RESORTE = 'cubic-bezier(.34,1.45,.55,1)';
  const RESORTE_SUAVE = 'cubic-bezier(.3,1.2,.5,1)';
  const SALIDA = 'cubic-bezier(.2,.8,.2,1)';

  /* ---------- Interruptor ---------- */
  function pintarSw() {
    document.querySelectorAll('#estilo-btn,[data-estilo-sw]').forEach((b) => b.setAttribute('aria-pressed', String(activo())));
  }
  function ponerEstilo(on) {
    H.classList.toggle('estilo-nuevo', on);
    try { localStorage.setItem('estilo_nuevo', on ? '1' : '0'); } catch (e) {}
    pintarSw();
    if (on) programarMarcas(); else document.querySelectorAll('.mv-marca').forEach((m) => { m.parentNode.classList.remove('mv-con-marca'); m.remove(); });
  }
  window.mvEstilo = ponerEstilo;

  /* ---------- Lo último que se tocó (origen de menús, filas a achicar, botón de la barra) ---------- */
  let toque = { el: null, x: 0, y: 0, t: 0 };
  document.addEventListener('pointerdown', (e) => { toque = { el: e.target, x: e.clientX, y: e.clientY, t: performance.now() }; }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { const r = e.target.getBoundingClientRect ? e.target.getBoundingClientRect() : null; toque = { el: e.target, x: r ? r.left + r.width / 2 : 0, y: r ? r.top + r.height / 2 : 0, t: performance.now() }; } }, true);
  let ultimoBoton = { b: null, t: 0 };
  document.addEventListener('click', (e) => {
    const sw = e.target.closest && e.target.closest('#estilo-btn,[data-estilo-sw]');
    if (sw) { ponerEstilo(!activo()); return; }
    const b = e.target.closest && e.target.closest('.btn,.fab,.eq-btn');
    if (b && !b.closest('.mv-dlg')) ultimoBoton = { b, t: performance.now() };
  }, true);

  /* ---------- Claves de filas y tarjetas (para FLIP) ---------- */
  const CLAVES = ['data-id', 'data-vt-id', 'data-idea', 'data-pieza', 'data-pz', 'data-lead'];
  const SEL_CLAVE = CLAVES.map((a) => `[${a}]`).join(',');
  const FILA = 'tr,li,.card,' + SEL_CLAVE;
  function clave(el) {
    for (const a of CLAVES) {
      const v = el.getAttribute(a);
      if (v != null && v !== '') return el.tagName + '|' + String(el.className && el.className.baseVal != null ? el.className.baseVal : el.className).split(' ')[0] + '|' + a + '=' + v;
    }
    return null;
  }
  function foto() {
    const m = new Map();
    for (const el of document.querySelectorAll(SEL_CLAVE)) {
      if (!el.closest('.main,.drawer')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < -50 || r.top > innerHeight + 50) continue;
      const k = clave(el);
      if (k && !m.has(k)) m.set(k, { el, r });
      if (m.size > 400) break;
    }
    return m;
  }
  // Lleva cada fila de donde estaba a donde quedó; lo que desapareció se achica en su lugar.
  function animarDesde(antes, { aterriza = null } = {}) {
    if (!activo() || quieto() || !antes) return;
    const ahora = foto();
    for (const [k, { el, r }] of ahora) {
      const a = antes.get(k);
      if (!a) continue;
      const dx = a.r.left - r.left, dy = a.r.top - r.top;
      if (k === aterriza) {
        el.animate([
          { transform: `translate(${dx}px,${dy}px) scale(1.04)`, boxShadow: 'var(--shadow-lift)' },
          { transform: 'none' },
        ], { duration: 520, easing: RESORTE_SUAVE });
      } else if (Math.abs(dx) + Math.abs(dy) > 1 && Math.abs(dy) < innerHeight) {
        el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 460, easing: RESORTE_SUAVE });
      }
    }
    for (const [k, a] of antes) {
      if (ahora.has(k) || a.el.isConnected || a.el.tagName === 'TR') continue;
      colapsarFantasma(a.el, a.r);
    }
  }
  function colapsarFantasma(el, r) {
    const g = el.cloneNode(true);
    g.removeAttribute('id');
    g.classList.add('mv-colapso');
    Object.assign(g.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    document.body.appendChild(g);
    g.animate([
      { opacity: 1, transform: 'none', filter: 'none' },
      { opacity: 0, transform: 'scale(.92)', filter: 'blur(2px)' },
    ], { duration: 300, easing: SALIDA, fill: 'forwards' }).onfinish = () => g.remove();
  }
  // Achica la fila real (cuando se borra con preguntar): si a los 5 s sigue en pantalla
  // (falló el borrado o no se re-dibujó), vuelve a mostrarse tal cual.
  function colapsar(el) {
    if (!el || !el.isConnected || quieto()) return;
    const h = el.getBoundingClientRect().height;
    const st = el.style.cssText;
    el.style.overflow = 'hidden';
    const an = el.animate([
      { opacity: 1, transform: 'none', height: h + 'px' },
      { opacity: 0, transform: 'scale(.96)', height: h + 'px', offset: .45 },
      { opacity: 0, transform: 'scale(.96)', height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px' },
    ], { duration: 420, easing: SALIDA, fill: 'forwards' });
    setTimeout(() => { if (el.isConnected) { an.cancel(); el.style.cssText = st; } }, 5000);
  }
  const filaDe = (el) => {
    if (!el || !el.closest) return null;
    const f = el.closest(FILA);
    if (!f || f.closest('.mv-dlg')) return null;
    // Tocado dentro de un <dialog> (ej. "Borrar línea" del pedido): la fila tiene que estar en ese diálogo,
    // si no se achicaba lo que hubiera detrás.
    const d = el.closest('dialog');
    if (d && !d.contains(f)) return null;
    const r = f.getBoundingClientRect();
    return r.height > 0 && r.height < innerHeight * 0.6 ? f : null;
  };

  /* ---------- preguntar(): confirm con estilo; borrar = mantener apretado ---------- */
  const IC_PREG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.3M12 17h.01"/></svg>';
  const IC_BORRAR = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
  function preguntar(msg, opts = {}) {
    if (!activo()) return Promise.resolve(window.confirm(msg));
    const origen = opts.origen !== undefined ? opts.origen : (performance.now() - toque.t < 4000 ? filaDe(toque.el) : null);
    const borrar = !!opts.borrar;
    return new Promise((resolver) => {
      const antesFoco = document.activeElement;
      // Es un <dialog> modal para quedar en la capa de arriba: si se pregunta desde otro <dialog>
      // abierto con showModal() (ej. "Borrar línea" del pedido), un <div> quedaba tapado y sin poder tocarse.
      const fondo = document.createElement('dialog');
      fondo.className = 'mv-dlg-fondo';
      fondo.innerHTML = `<div class="mv-dlg" role="alertdialog" aria-modal="true" aria-describedby="mv-dlg-txt">
        <div class="mv-dlg-ic${borrar ? ' borrar' : ''}">${borrar ? IC_BORRAR : IC_PREG}</div>
        <p id="mv-dlg-txt"></p>
        <div class="mv-dlg-pie">
          <button type="button" class="mv-no">${opts.no || 'Cancelar'}</button>
          ${borrar
            ? `<button type="button" class="mv-si mv-mantener"><span>${opts.si || 'Mantener para borrar'}</span></button>`
            : `<button type="button" class="mv-si">${opts.si || 'Aceptar'}</button>`}
        </div></div>`;
      fondo.querySelector('#mv-dlg-txt').textContent = msg;
      document.body.appendChild(fondo);
      try { fondo.showModal(); } catch (e) { fondo.setAttribute('open', ''); }
      const dlg = fondo.querySelector('.mv-dlg');
      const si = fondo.querySelector('.mv-si'), no = fondo.querySelector('.mv-no');
      let listo = false;
      const cerrar = (v) => {
        if (listo) return; listo = true;
        document.removeEventListener('keydown', teclas, true);
        dlg.classList.add('mv-sale'); fondo.classList.add('mv-sale');
        setTimeout(() => {
          try { fondo.close(); } catch (e) {}
          fondo.remove();
          if (antesFoco && antesFoco.focus && !v && antesFoco.isConnected) try { antesFoco.focus({ preventScroll: true }); } catch (e) {}
        }, 200);
        if (v && borrar && origen) colapsar(origen);
        resolver(v);
      };
      const teclas = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(false); }
        else if (e.key === 'Enter' && !borrar && document.activeElement !== no) { e.preventDefault(); e.stopPropagation(); cerrar(true); }
        else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === si ? no : si).focus(); }
      };
      document.addEventListener('keydown', teclas, true);
      fondo.addEventListener('cancel', (e) => { e.preventDefault(); cerrar(false); });
      fondo.addEventListener('pointerdown', (e) => { if (e.target === fondo) cerrar(false); });
      no.addEventListener('click', () => cerrar(false));
      if (!borrar) {
        si.addEventListener('click', () => cerrar(true));
        si.focus();
      } else {
        const MS = quieto() ? 400 : 1100;
        si.style.setProperty('--mv-hold', MS + 'ms');
        let timer = null;
        const empezar = (e) => {
          if (e && e.type === 'pointerdown') { if (e.button !== 0) return; si.setPointerCapture && si.setPointerCapture(e.pointerId); }
          if (timer) return;
          si.classList.add('mv-apretado');
          if (navigator.vibrate) try { navigator.vibrate(8); } catch (x) {}
          timer = setTimeout(() => { timer = null; if (navigator.vibrate) try { navigator.vibrate(18); } catch (x) {} cerrar(true); }, MS);
        };
        const soltar = () => { if (!timer) return; clearTimeout(timer); timer = null; si.classList.remove('mv-apretado'); };
        si.addEventListener('pointerdown', empezar);
        si.addEventListener('pointerup', soltar);
        si.addEventListener('pointercancel', soltar);
        si.addEventListener('lostpointercapture', soltar);
        si.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); empezar(); } });
        si.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') soltar(); });
        si.addEventListener('contextmenu', (e) => e.preventDefault());
        no.focus();
      }
    });
  }
  window.preguntar = preguntar;
  window.preguntarBorrar = (msg, opts = {}) => preguntar(msg, { ...opts, borrar: true });

  /* ---------- Check dibujado ---------- */
  const SVG_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  function conCheck(nodo) {
    if (!nodo || nodo.querySelector('.mv-check')) return;
    const c = document.createElement('span');
    c.className = 'mv-check'; c.style.color = '#fff'; c.innerHTML = SVG_CHECK;
    nodo.prepend(c);
  }
  window.mvCheck = conCheck;

  /* ---------- Envolturas sobre funciones del panel (existen recién al terminar de cargar) ---------- */
  function envolver() {
    if (typeof window.toast === 'function' && !window.toast._mv) {
      const orig = window.toast;
      const nuevo = function (msg, opts) {
        const n = orig.apply(this, arguments);
        if (activo() && n && opts && opts.tipo === 'ok') conCheck(n);
        return n;
      };
      nuevo._mv = true;
      window.toast = nuevo;
    }
    if (typeof window.borrarConDeshacer === 'function' && !window.borrarConDeshacer._mv) {
      const orig = window.borrarConDeshacer;
      const nuevo = function () {
        if (!activo()) return orig.apply(this, arguments);
        const antes = foto();
        const r = orig.apply(this, arguments);
        requestAnimationFrame(() => animarDesde(antes));
        return r;
      };
      nuevo._mv = true;
      window.borrarConDeshacer = nuevo;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', envolver); else envolver();
  window.addEventListener('load', envolver);

  /* ---------- Levantar al arrastrar ---------- */
  let arrastrado = null;
  document.addEventListener('dragstart', (e) => {
    if (!activo() || quieto()) return;
    const el = e.target.closest && e.target.closest('[draggable="true"]');
    if (!el || el.offsetWidth < 60 || !e.dataTransfer) return;
    arrastrado = el;
    try {
      const r = el.getBoundingClientRect();
      const caja = document.createElement('div');
      caja.className = 'mv-fantasma-caja';
      const g = el.cloneNode(true);
      g.removeAttribute('id');
      g.classList.add('mv-fantasma');
      g.style.width = r.width + 'px';
      caja.appendChild(g);
      (el.closest('.main') || document.body).appendChild(caja);
      e.dataTransfer.setDragImage(caja, e.clientX - r.left + 24, e.clientY - r.top + 24);
      setTimeout(() => caja.remove(), 0);
    } catch (x) {}
    requestAnimationFrame(() => el.classList.add('mv-origen'));
  }, true);
  document.addEventListener('dragend', () => {
    document.querySelectorAll('.mv-origen').forEach((x) => x.classList.remove('mv-origen'));
    arrastrado = null;
  }, true);
  document.addEventListener('drop', () => {
    if (!activo() || !arrastrado) return;
    const k = clave(arrastrado);
    const antes = foto();
    if (k && antes.has(k)) { const a = antes.get(k); a.r = new DOMRect(toque.x - a.r.width / 2, toque.y - a.r.height / 2, a.r.width, a.r.height); }
    // El panel re-dibuja enseguida o después del guardado: se anima en el primer cambio.
    let hecho = false;
    const obs = new MutationObserver(() => { if (hecho) return; hecho = true; obs.disconnect(); requestAnimationFrame(() => animarDesde(antes, { aterriza: k })); });
    const main = document.querySelector('.main') || document.body;
    obs.observe(main, { childList: true, subtree: true });
    setTimeout(() => { if (!hecho) { hecho = true; obs.disconnect(); animarDesde(antes, { aterriza: k }); } }, 1500);
  }, true);

  /* ---------- Marca que se desliza (selectores segmentados) ---------- */
  const SEG = '.subtabs,.cv-vswitch,.op-tabs,.op-subtabs,.pd-tabs,.st-tabs,[data-pagina="contenido"] .seg,[data-pagina="contenido"] .top-sub';
  const LINEA = '.op-tabs,.op-subtabs,.pd-tabs,.st-tabs,.top-sub';
  const memoria = new Map();
  const claveSeg = (c) => c.id || [...c.querySelectorAll(':scope > :is(button,a)')].map((b) => b.textContent.trim()).join('|');
  function marca(c) {
    if (!c.offsetWidth) return;
    const sel = c.querySelector(':scope > :is(button,a)[aria-current="true"]:not([hidden]), :scope > :is(button,a)[aria-selected="true"]:not([hidden])');
    let m = c.querySelector(':scope > .mv-marca');
    if (!sel) { if (m) m.style.opacity = '0'; return; }
    const x = sel.offsetLeft, w = sel.offsetWidth;
    const k = claveSeg(c);
    if (!m) {
      m = document.createElement('span');
      m.className = 'mv-marca mv-sin-anim' + (c.matches(LINEA) ? ' mv-linea' : '');
      m.setAttribute('aria-hidden', 'true');
      c.appendChild(m);
      c.classList.add('mv-con-marca');
      const prev = memoria.get(k);
      const desde = prev && !quieto() ? prev : { x, w };
      m.style.width = desde.w + 'px'; m.style.transform = `translateX(${desde.x}px)`;
      void m.offsetWidth;
      m.classList.remove('mv-sin-anim');
    }
    m.style.opacity = '1';
    m.style.width = w + 'px'; m.style.transform = `translateX(${x}px)`;
    memoria.set(k, { x, w });
  }
  let marcasPend = false;
  function programarMarcas() {
    if (marcasPend || !activo()) return;
    marcasPend = true;
    requestAnimationFrame(() => { marcasPend = false; document.querySelectorAll(SEG).forEach(marca); });
  }
  window.addEventListener('resize', programarMarcas);

  /* ---------- Menú que sale del botón ---------- */
  const POP = '.gs-pop,.ang-picker-pop,.id-msel-pop,.ib-calif-pop,.ib-mas-menu,[role="menu"],[class$="-pop"]';
  const vistos = new WeakSet();
  function abrirDesde(p) {
    if (!activo() || quieto() || vistos.has(p)) return;
    const r = p.getBoundingClientRect();
    if (!r.width || !r.height) return;
    vistos.add(p);
    let cx = toque.x, cy = toque.y;
    if (performance.now() - toque.t > 1500 && document.activeElement && document.activeElement !== document.body) {
      const a = document.activeElement.getBoundingClientRect(); cx = a.left + a.width / 2; cy = a.top + a.height / 2;
    }
    const ox = Math.max(0, Math.min(r.width, cx - r.left)), oy = Math.max(0, Math.min(r.height, cy - r.top));
    const t = getComputedStyle(p).transform;
    const base = t && t !== 'none' ? t + ' ' : '';
    p.style.transformOrigin = `${ox}px ${oy}px`;
    p.animate([
      { opacity: 0, transform: base + 'scale(.86)' },
      { opacity: 1, transform: base + 'scale(1)' },
    ], { duration: 380, easing: RESORTE_SUAVE });
  }
  function revisarPops(nodo) {
    if (!(nodo instanceof Element)) return;
    if (nodo.matches(POP)) abrirDesde(nodo);
    nodo.querySelectorAll && nodo.querySelectorAll(POP).forEach((p) => { if (!p.hidden) abrirDesde(p); });
  }

  /* ---------- Observador único ---------- */
  const obs = new MutationObserver((lista) => {
    if (!activo()) return;
    let seg = false;
    for (const m of lista) {
      if (m.type === 'attributes') {
        const t = m.target;
        if (m.attributeName === 'aria-current' || m.attributeName === 'aria-selected') seg = true;
        else if (m.attributeName === 'hidden' && !t.hidden && t.matches && t.matches(POP)) { vistos.delete(t); abrirDesde(t); }
        else if (m.attributeName === 'open' && t.tagName === 'DETAILS' && t.open) { const p = t.querySelector(POP); if (p) { vistos.delete(p); abrirDesde(p); } }
      } else {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.classList && n.classList.contains('mv-marca')) continue;
          seg = true;
          revisarPops(n);
        }
      }
    }
    if (seg) programarMarcas();
  });
  // App de Contenido: su cabecera se re-dibuja en cada pestaña; el interruptor se vuelve a poner cada vez.
  function interruptorContenido() {
    const fila = document.querySelector('#top .top-fila');
    if (!fila || fila.querySelector('[data-estilo-sw]')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'top-btn estilo-nuevo-top'; b.setAttribute('data-estilo-sw', '');
    b.setAttribute('aria-label', 'Estilo nuevo'); b.title = 'Probar el estilo nuevo (solo en este aparato)';
    b.setAttribute('aria-pressed', String(activo()));
    b.innerHTML = '<i class="estilo-sw-pista" aria-hidden="true"></i>';
    const mas = fila.querySelector('.top-btn.mas');
    fila.insertBefore(b, mas || null);
  }
  function arrancar() {
    if (H.dataset.pagina === 'contenido') {
      const top = document.getElementById('top');
      if (top) { new MutationObserver(interruptorContenido).observe(top, { childList: true, subtree: true }); interruptorContenido(); }
    }
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current', 'aria-selected', 'hidden', 'open'] });
    pintarSw();
    programarMarcas();
  }
  if (document.body) arrancar(); else document.addEventListener('DOMContentLoaded', arrancar);

  /* ---------- Botón → barra de progreso (y check si guardó) ---------- */
  const enCurso = new Map();
  if (typeof window.fetch === 'function') {
    const fetchOrig = window.fetch;
    window.fetch = function (input, init) {
      const p = fetchOrig.apply(this, arguments);
      try {
        const b = ultimoBoton.b;
        if (activo() && b && b.isConnected && performance.now() - ultimoBoton.t < 250 && !b.closest('.subtabs,.cv-vswitch,.nav')) {
          const metodo = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
          seguir(b, p, metodo !== 'GET');
        }
      } catch (x) {}
      return p;
    };
  }
  function seguir(b, promesa, escribe) {
    let st = enCurso.get(b);
    if (!st) {
      st = { n: 0, p: 0, escribe: false, ok: true, visible: false, iv: null, t0: performance.now() };
      enCurso.set(b, st);
      st.mostrar = setTimeout(() => {
        if (!b.isConnected || !st.n) return;
        st.visible = true;
        b.classList.add('mv-cargando');
        st.iv = setInterval(() => { st.p += (0.9 - st.p) * 0.16; b.style.setProperty('--mv-p', st.p.toFixed(3)); }, 120);
      }, 160);
    }
    st.n++; st.escribe = st.escribe || escribe;
    const fin = (ok) => {
      st.ok = st.ok && ok;
      if (--st.n > 0) return;
      clearTimeout(st.mostrar); clearInterval(st.iv);
      enCurso.delete(b);
      if (!st.visible || !b.isConnected) { limpiar(b); return; }
      b.style.setProperty('--mv-p', '1');
      if (st.ok && st.escribe) {
        b.classList.add('mv-listo');
        const t = document.createElement('span');
        t.className = 'mv-tilde'; t.setAttribute('aria-hidden', 'true'); t.innerHTML = SVG_CHECK;
        b.appendChild(t);
        setTimeout(() => { t.remove(); limpiar(b); }, 900);
      } else setTimeout(() => limpiar(b), 250);
    };
    promesa.then((r) => fin(!!(r && r.ok)), () => fin(false));
  }
  function limpiar(b) { b.classList.remove('mv-cargando', 'mv-listo'); b.style.removeProperty('--mv-p'); }

  /* ---------- Deslizar para acciones (celular) ---------- */
  // En el celular, deslizar a la izquierda una fila de lista muestra "Abrir" (lo mismo que
  // tocarla) y, si la fila tiene un botón de borrar propio, "Borrar" (lo aprieta, con su confirmación).
  // Las tarjetas de los tableros no: ahí el gesto horizontal es mover el tablero.
  const DESLIZABLE = '.ib-item,.op-fila,.ct-fila,li[data-id]';
  let ds = null;
  document.addEventListener('pointerdown', (e) => {
    if (!activo() || e.pointerType !== 'touch') return;
    const f = e.target.closest && e.target.closest(DESLIZABLE);
    if (!f || e.target.closest('input,textarea,select,button:not(.card),a,[contenteditable]')) return;
    cerrarDeslizado(f);
    ds = { f, x0: e.clientX, y0: e.clientY, dx: 0, modo: null, abierto: f.classList.contains('mv-abierta') };
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (!ds || e.pointerType !== 'touch') return;
    const dx = e.clientX - ds.x0, dy = e.clientY - ds.y0;
    if (!ds.modo) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      ds.modo = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
      if (ds.modo === 'x') prepararDeslizar(ds.f);
    }
    if (ds.modo !== 'x') return;
    const base = ds.abierto ? -ds.ancho : 0;
    ds.dx = Math.min(0, Math.max(-ds.ancho - 40, base + dx));
    ds.f.style.transform = `translateX(${ds.dx}px)`;
  }, { passive: true });
  document.addEventListener('pointerup', terminarDeslizar, true);
  document.addEventListener('pointercancel', terminarDeslizar, true);
  function prepararDeslizar(f) {
    let fondo = f.parentNode.querySelector(':scope > .mv-desliza-fondo[data-para="' + (f.dataset.mvId || '') + '"]');
    if (!f.dataset.mvId) f.dataset.mvId = Math.random().toString(36).slice(2, 8);
    const borrarBtn = f.querySelector('[data-borrar],[data-del],[aria-label^="Borrar"],[aria-label^="Eliminar"],.btn-danger');
    fondo = document.createElement('div');
    fondo.className = 'mv-desliza-fondo';
    fondo.dataset.para = f.dataset.mvId;
    fondo.innerHTML = `<button type="button" class="mv-acc-abrir"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4"/></svg>Abrir</button>${borrarBtn ? `<button type="button" class="mv-acc-borrar">${IC_BORRAR}Borrar</button>` : ''}`;
    const r = f.getBoundingClientRect(), pr = f.offsetParent ? f.offsetParent.getBoundingClientRect() : { left: 0, top: 0 };
    Object.assign(fondo.style, { position: 'absolute', left: (r.left - pr.left + (f.offsetParent ? f.offsetParent.scrollLeft : 0)) + 'px', top: (r.top - pr.top + (f.offsetParent ? f.offsetParent.scrollTop : 0)) + 'px', width: r.width + 'px', height: r.height + 'px', inset: 'auto' });
    if (f.offsetParent && getComputedStyle(f.offsetParent).position === 'static') f.offsetParent.style.position = 'relative';
    (f.offsetParent || f.parentNode).appendChild(fondo);
    fondo.querySelector('.mv-acc-abrir').addEventListener('click', () => { cerrarDeslizado(f); f.click(); });
    const bb = fondo.querySelector('.mv-acc-borrar');
    if (bb) bb.addEventListener('click', () => { cerrarDeslizado(f); borrarBtn.click(); });
    f.classList.add('mv-deslizando');
    f._mvFondo = fondo;
    ds.ancho = borrarBtn ? 160 : 86;
  }
  function terminarDeslizar() {
    if (!ds) return;
    const d = ds; ds = null;
    if (d.modo !== 'x') return;
    const abrir = d.dx < -d.ancho / 2;
    d.f.animate([{ transform: `translateX(${d.dx}px)` }, { transform: `translateX(${abrir ? -d.ancho : 0}px)` }], { duration: 420, easing: RESORTE });
    d.f.style.transform = abrir ? `translateX(${-d.ancho}px)` : '';
    d.f.classList.toggle('mv-abierta', abrir);
    // Un toque después de deslizar no tiene que abrir la ficha.
    const parar = (e) => { e.stopPropagation(); e.preventDefault(); };
    d.f.addEventListener('click', parar, { capture: true, once: true });
    setTimeout(() => d.f.removeEventListener('click', parar, { capture: true }), 350);
    if (!abrir) setTimeout(() => cerrarDeslizado(d.f, true), 430);
  }
  function cerrarDeslizado(excepto, solo) {
    const lista = solo ? [excepto] : [...document.querySelectorAll('.mv-deslizando')].filter((x) => x !== excepto);
    for (const f of lista) {
      if (f.classList.contains('mv-abierta') && !solo) {
        f.animate([{ transform: f.style.transform || 'none' }, { transform: 'none' }], { duration: 380, easing: RESORTE });
      }
      f.style.transform = '';
      f.classList.remove('mv-abierta', 'mv-deslizando');
      if (f._mvFondo) { f._mvFondo.remove(); f._mvFondo = null; }
    }
  }
})();
