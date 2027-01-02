/* Cotizador cómodo en el celular (PLAN-cotizador-movil.md, 21/12/2026). Piezas compartidas del cotizador del panel
   y del Pre-pedido: buscador que perdona errores, recientes, hojas desde abajo sin rebote, menús ⋯, etiquetas que flotan
   y los movimientos chicos (pulso, escalonado, arco). Todo queda en window.cm.
   Regla del CRM: solo se anima opacity/transform, nada infinito, y con prefers-reduced-motion no hay arcos, escalonado ni pulso. */
(function () {
  'use strict';
  const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const movil = () => matchMedia('(max-width:760px)').matches;
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // Curvas: entrada con salida fuerte (ease-out) y lo que cambia de lugar con ease-in-out.
  const SALE = 'cubic-bezier(.16,1,.3,1)';
  const MUEVE = 'cubic-bezier(.65,0,.35,1)';

  // ---------- Buscador que perdona errores ----------
  // Sin tildes, sin mayúsculas, sin espacios ni signos. "machupichu", "vale sagrado" y "citytur" encuentran.
  const plano = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  // Errores que se perdonan según el largo de lo escrito.
  const tolerancia = (n) => (n <= 3 ? 0 : n <= 5 ? 1 : 2);
  // Distancia de edición más chica entre a y cualquier pedazo de b (Sellers): "vale" dentro de "valle sagrado" = 1.
  function distEnTexto(a, b) {
    if (!a) return 0;
    let prev = new Array(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return Math.min(...prev);
  }
  // null = no coincide; número = cuán lejos (0 = está tal cual). Sirve para ordenar: lo exacto primero.
  function coincide(q, texto) {
    const qq = plano(q);
    if (!qq) return 0;
    const t = plano(texto), tj = t.replace(/ /g, ''), qj = qq.replace(/ /g, '');
    if (t.includes(qq) || tj.includes(qj)) return 0;
    let total = 0;
    for (const w of qq.split(' ')) {
      if (t.includes(w)) continue;
      const d = distEnTexto(w, tj);
      if (d > tolerancia(w.length)) {
        // Todo junto ("citytur" = "city tour"): se prueba la frase entera sin espacios.
        const dj = distEnTexto(qj, tj);
        return dj <= tolerancia(qj.length) ? 10 + dj : null;
      }
      total += d;
    }
    return total;
  }
  // Filtra y ordena una lista: f(x) da el texto donde buscar. Lo exacto arriba; si no, el orden que traía.
  function filtrar(lista, q, f) {
    if (!plano(q)) return lista.slice();
    return lista.map((x, i) => ({ x, i, d: coincide(q, f(x)) })).filter((o) => o.d !== null)
      .sort((a, b) => a.d - b.d || a.i - b.i).map((o) => o.x);
  }

  // ---------- Recientes (por aparato) ----------
  // Los últimos 5 servicios usados en cualquier pedido: { k: 's12' | 'w4', nombre, ciudad }.
  const LLAVE_REC = 'ct_recientes';
  const recientes = {
    leer() { try { const x = JSON.parse(localStorage.getItem(LLAVE_REC) || '[]'); return Array.isArray(x) ? x.slice(0, 5) : []; } catch { return []; } },
    sumar(item) {
      if (!item || !item.k) return;
      const xs = recientes.leer().filter((x) => x.k !== item.k);
      xs.unshift({ k: item.k, nombre: item.nombre || '', ciudad: item.ciudad || '' });
      try { localStorage.setItem(LLAVE_REC, JSON.stringify(xs.slice(0, 5))); } catch { /* sin almacenamiento */ }
    },
  };

  // ---------- Hojas desde abajo (celular) ----------
  // Un <dialog> modal que en el celular sale de abajo, casi a toda la altura, con el botón principal fijo al pie.
  // Se cierra deslizando hacia abajo o tocando afuera. Tirando hacia arriba más allá del tope se estira con resistencia
  // y vuelve. Sin rebote al abrir (eso queda solo para la propuesta del cliente). En la compu no cambia nada.
  function enHoja(dlg, { alCerrar } = {}) {
    if (!dlg || dlg.dataset.hoja === '1') return;
    dlg.dataset.hoja = '1';
    dlg.classList.add('cm-hoja');
    if (!dlg.querySelector(':scope > .cm-tirador')) {
      const t = document.createElement('div');
      t.className = 'cm-tirador'; t.setAttribute('aria-hidden', 'true');
      dlg.prepend(t);
    }
    // Tocar afuera (el velo) cierra, en los dos aparatos.
    dlg.addEventListener('click', (e) => { if (e.target === dlg && movil()) cerrarHoja(dlg); });
    let y0 = null, dy = 0, desdeArriba = false, id = null;
    const scroller = () => dlg.querySelector('form') || dlg;
    dlg.addEventListener('pointerdown', (e) => {
      if (!movil() || e.pointerType === 'mouse') return;
      const enTirador = !!e.target.closest('.cm-tirador, h3, .cm-hoja-cab');
      const enCampo = !!e.target.closest('input, select, textarea, button, a, [role=listbox], .sv-lista');
      if (enCampo && !enTirador) return;
      desdeArriba = enTirador || scroller().scrollTop <= 0;
      if (!desdeArriba) return;
      y0 = e.clientY; dy = 0; id = e.pointerId;
    });
    addEventListener('pointermove', (e) => {
      if (y0 === null || e.pointerId !== id) return;
      dy = e.clientY - y0;
      // Hacia abajo sigue al dedo; hacia arriba se estira con resistencia (rubber band).
      const t = dy > 0 ? dy : -Math.sqrt(-dy) * 3;
      dlg.style.transition = 'none';
      dlg.style.transform = `translateY(${t}px)`;
    }, { passive: true });
    const soltar = (e) => {
      if (y0 === null || (e && e.pointerId !== id)) return;
      y0 = null;
      dlg.style.transition = '';
      if (dy > 110) cerrarHoja(dlg);
      else { dlg.style.transform = ''; }
      dy = 0;
    };
    addEventListener('pointerup', soltar);
    addEventListener('pointercancel', soltar);
    dlg.addEventListener('close', () => { dlg.style.transform = ''; if (alCerrar) alCerrar(); });
  }
  // Salida más corta que la entrada; sin movimiento si así lo pide el sistema.
  function cerrarHoja(dlg) {
    if (!dlg.open) return;
    if (!movil() || quieto()) { dlg.close(); return; }
    dlg.classList.add('cm-saliendo');
    setTimeout(() => { dlg.classList.remove('cm-saliendo'); dlg.style.transform = ''; if (dlg.open) dlg.close(); }, 150);
  }
  // Con el teclado abierto el alto útil es el del viewport visible: la hoja se achica y el botón principal queda a la vista.
  if (window.visualViewport) {
    // En iPhone el teclado no achica la página, la tapa: --cm-teclado es lo que tapa abajo, y las hojas se paran arriba de eso.
    const ajustar = () => {
      const v = visualViewport, r = document.documentElement;
      const tapa = v.scale > 1.05 ? 0 : Math.max(0, Math.round(r.clientHeight - v.height - v.offsetTop));
      r.style.setProperty('--cm-vv', Math.round(v.height) + 'px');
      r.style.setProperty('--cm-teclado', (tapa > 80 ? tapa : 0) + 'px');
    };
    visualViewport.addEventListener('resize', ajustar); visualViewport.addEventListener('scroll', ajustar); ajustar();
  }

  // ---------- Menú ⋯ ----------
  // items: [{ texto, fn, peligro, mantener, sep, deshabilitado }]. En la compu es un menú que crece desde el botón
  // (entra en ~200 ms desde .95 y sale en ~120 ms); en el celular, una hoja chica desde abajo.
  // "mantener": la acción pide mantener apretado (Sacar día), con la misma barra roja del panel.
  function menu(boton, items, { titulo } = {}) {
    const ya = document.querySelector('dialog.cm-menu[open]');
    if (ya) { const era = ya._boton === boton; cerrarMenu(ya); if (era) return; }
    const d = document.createElement('dialog');
    d.className = 'cm-menu' + (movil() ? ' cm-hoja cm-menu-hoja' : '');
    d._boton = boton;
    d.innerHTML = (movil() ? '<div class="cm-tirador" aria-hidden="true"></div>' : '') + (titulo ? `<p class="cm-menu-tit">${esc(titulo)}</p>` : '')
      + items.map((x, i) => x.sep ? '<div class="cm-menu-sep" role="separator"></div>'
        : `<button type="button" class="cm-menu-op${x.peligro ? ' cm-peligro' : ''}${x.mantener ? ' cm-mantener' : ''}" data-i="${i}" ${x.deshabilitado ? 'disabled' : ''}${x.mantener ? ` aria-label="${esc(x.texto)} (mantener apretado)"` : ''}><span>${esc(x.texto)}</span>${x.pista ? `<small>${esc(x.pista)}</small>` : ''}</button>`).join('');
    // Dentro de la sección del cotizador para heredar sus estilos de botón; si no, en el body.
    (boton.closest('#view-cotizaciones, .pp') || document.body).appendChild(d);
    if (!movil()) {
      const r = boton.getBoundingClientRect();
      const ancho = 240;
      const izq = Math.max(8, Math.min(innerWidth - ancho - 8, r.right - ancho));
      const abajo = r.bottom + 6 + 220 < innerHeight;
      Object.assign(d.style, { left: izq + 'px', top: abajo ? r.bottom + 6 + 'px' : 'auto', bottom: abajo ? 'auto' : innerHeight - r.top + 6 + 'px', width: ancho + 'px' });
      d.style.transformOrigin = `${r.left + r.width / 2 - izq}px ${abajo ? 'top' : 'bottom'}`;
    }
    d.querySelectorAll('[data-i]').forEach((b) => {
      const x = items[Number(b.dataset.i)];
      if (x.mantener && window.cm.mantener) window.cm.mantener(b, () => { cerrarMenu(d); x.fn(); });
      else b.addEventListener('click', () => { cerrarMenu(d); x.fn(); });
    });
    d.addEventListener('click', (e) => { if (e.target === d) cerrarMenu(d); });
    d.addEventListener('cancel', (e) => { e.preventDefault(); cerrarMenu(d); });
    if (movil()) enHoja(d);
    d.showModal();
    boton.setAttribute('aria-expanded', 'true');
    boton.classList.add('cm-abierto');
    const primero = d.querySelector('.cm-menu-op:not(:disabled)'); if (primero && !movil()) primero.focus();
    return d;
  }
  function cerrarMenu(d) {
    if (!d || !d.open) return;
    const b = d._boton;
    if (b) { b.setAttribute('aria-expanded', 'false'); b.classList.remove('cm-abierto'); }
    if (quieto()) { d.close(); d.remove(); return; }
    d.classList.add('cm-saliendo');
    setTimeout(() => { if (d.open) d.close(); d.remove(); }, 120);
  }

  // ---------- Mantener apretado (fricción en el mismo botón) ----------
  // Lo usa el menú; el panel tiene su mantenerParaConfirmar y lo presta acá al cargar.
  // (Si el panel no lo prestó, el clic corre directo: nunca queda una acción sin forma de hacerse.)

  // ---------- Etiquetas que flotan ----------
  // <label>Texto<input></label>: el texto vive dentro del campo y sube al escribir o al entrar. El placeholder de
  // ejemplo aparece recién con el foco. Checkbox, radio, archivos y campos ocultos no cambian.
  function etiquetasFlotantes(raiz) {
    if (!raiz) return;
    raiz.querySelectorAll('label').forEach((l) => {
      if (l.dataset.fl || l.classList.contains('check') || l.classList.contains('pp-check')) return;
      const campo = l.querySelector(':scope > input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=range]), :scope > select, :scope > textarea');
      if (!campo) return;
      const textos = [...l.childNodes].filter((n) => n !== campo && !(n.nodeType === 1 && n.matches('input,select,textarea')));
      if (!textos.some((n) => (n.textContent || '').trim())) return;
      l.dataset.fl = '1';
      const span = document.createElement('span');
      span.className = 'cm-fl-txt';
      textos.forEach((n) => span.appendChild(n));
      l.insertBefore(span, campo);
      l.classList.add('cm-fl');
      if (campo.tagName === 'SELECT' || ['date', 'time', 'month', 'datetime-local'].includes(campo.type)) l.classList.add('cm-fl-fijo');
      const marcar = () => l.classList.toggle('cm-fl-lleno', campo.value !== '' && campo.value != null);
      campo.addEventListener('input', marcar); campo.addEventListener('change', marcar); marcar();
    });
  }

  // ---------- Movimientos chicos ----------
  // El total late una vez al recalcularse (1 → 1.04 → 1). Solo si cambió de verdad.
  function pulso(el) {
    if (!el || quieto() || !el.animate) return;
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.04)' }, { transform: 'scale(1)' }], { duration: 320, easing: SALE });
  }
  // Filas que entran escalonadas (50 ms): pedidos, resultados del buscador, días al abrir.
  function escalonar(els, { paso = 50, max = 10 } = {}) {
    if (quieto()) return;
    [...els].slice(0, max).forEach((el, i) => {
      if (!el.animate) return;
      el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: i * paso, easing: SALE, fill: 'backwards' });
    });
  }
  // El contador de la bandeja salta cuando cambia.
  function saltar(el) {
    if (!el || quieto() || !el.animate) return;
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 300, easing: SALE });
  }
  // Una línea que pasa a otro día: un retroceso mínimo (anticipación) y viaja en arco hasta su lugar nuevo.
  // desde = rect de antes; el elemento ya está en su lugar nuevo.
  function enArco(el, desde) {
    if (!el || !desde || quieto() || !el.animate) return;
    const r = el.getBoundingClientRect();
    const dx = desde.left - r.left, dy = desde.top - r.top;
    if (Math.abs(dx) + Math.abs(dy) < 4) return;
    const arco = Math.min(60, Math.abs(dy) * .25 + 16);   // se sale un poco de costado en el medio del viaje
    el.animate([
      { transform: `translate(${dx}px, ${dy}px)` },
      { transform: `translate(${dx}px, ${dy + Math.sign(dy || 1) * -6}px)`, offset: .12 },   // retroceso
      { transform: `translate(${dx / 2 + arco}px, ${dy / 2}px)`, offset: .55 },
      { transform: 'none' },
    ], { duration: 520, easing: MUEVE });
  }
  // Ícono que cambia con un desenfoque corto (⋯ ↔ ✕, Copiar → ✓). Una vez, nada en bucle.
  function cruzar(el, html) {
    if (!el) return;
    if (quieto() || !el.animate) { el.innerHTML = html; return; }
    el.animate([{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(3px)' }], { duration: 90, easing: 'ease-in' }).onfinish = () => {
      el.innerHTML = html;
      el.animate([{ opacity: 0, filter: 'blur(3px)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 140, easing: SALE });
    };
  }

  // Copiar → ✓ Copiado con el mismo desenfoque corto, y a los 1,8 s vuelve solo. El ancho del botón queda fijo para
  // que no salte la fila. Si no se pudo copiar, no cambia: el aviso lo da quien llama.
  function copiado(btn, texto = 'Copiado') {
    if (!btn) return;
    let cont = btn.querySelector(':scope > .cm-cruz');
    if (!cont) {
      cont = document.createElement('span'); cont.className = 'cm-cruz';
      while (btn.firstChild) cont.appendChild(btn.firstChild);
      btn.appendChild(cont);
      btn.dataset.cmOrig = cont.innerHTML;
    }
    clearTimeout(btn._cmVuelta);
    if (!btn.style.minWidth) btn.style.minWidth = btn.getBoundingClientRect().width + 'px';
    cruzar(cont, `<span aria-hidden="true">✓</span> ${texto}`);
    btn.setAttribute('aria-live', 'polite');
    btn._cmVuelta = setTimeout(() => {
      cruzar(cont, btn.dataset.cmOrig);
      setTimeout(() => { btn.style.minWidth = ''; btn.removeAttribute('aria-live'); }, 260);
    }, 1800);
  }

  // Bordes que se desvanecen en una fila deslizable: según dónde esté el scroll, se apaga el borde izquierdo o el derecho.
  function bordesDeslizables(fila) {
    if (!fila || fila.dataset.cmBordes) return;
    fila.dataset.cmBordes = '1';
    const marcar = () => {
      const max = fila.scrollWidth - fila.clientWidth;
      fila.classList.toggle('cm-con-izq', fila.scrollLeft > 4);
      fila.classList.toggle('cm-con-der', fila.scrollLeft < max - 4);
    };
    fila.addEventListener('scroll', marcar, { passive: true });
    addEventListener('resize', marcar);
    requestAnimationFrame(marcar);
  }

  window.cm = { plano, coincide, filtrar, recientes, enHoja, cerrarHoja, menu, cerrarMenu, etiquetasFlotantes, pulso, escalonar, saltar, enArco, cruzar, copiado, bordesDeslizables, movil, quieto, SALE, MUEVE, mantener: null };
})();
