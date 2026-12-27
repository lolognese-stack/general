/* Guía del setter: la franja de arriba que dice siempre un solo paso siguiente (27/12/2026).
   Qué sigue lo decide el servidor (/api/waweb/guia, functions/_lib/guia.js). Acá solo se muestra, se lleva a la
   pantalla que toca y se marca en naranja dónde hacer clic. No manda nada al cliente: eso lo hace siempre la persona.
   - El setter (rol 'cliente') la ve prendida; Goat (admin) la prende con el botón "Guía". Se guarda por dispositivo.
   - Goat y Álvaro ven, si hay, los OK que pidió el setter, para contestar sí o no.
   - Un mensaje nuevo no cambia el paso en el que se está: entra en la fila. */
(function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lee = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const pone = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} };
  const yo = () => (window.crmSoy && window.crmSoy.nombre()) || lee('ct_usuario') || '';
  const aviso = (t, error) => (window.toast ? window.toast(t, error ? { tipo: 'error' } : {}) : console.log(t));
  const diaLima = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const horaLima = (ms) => new Date(ms - 5 * 3600e3).toISOString().slice(11, 16);
  const hace = (ms) => { const m = Math.max(1, Math.round((Date.now() - ms) / 60000)); return m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} día${Math.round(m / 1440) === 1 ? '' : 's'}`; };
  const cuandoVuelve = (ms) => (new Date(ms - 5 * 3600e3).toISOString().slice(0, 10) === diaLima() ? `a las ${horaLima(ms)}` : `el ${new Date(ms - 5 * 3600e3).toLocaleDateString('es', { weekday: 'long', timeZone: 'UTC' })} a las ${horaLima(ms)}`);
  const visible = (e) => !!(e && e.getClientRects().length);
  const PASOS = ['Ya reservaron', 'Quieren reservar', 'En rojo', 'Falta cotizar', 'Por contactar', 'Seguimientos'];
  const PAUSA = 6000;   // al terminar uno, cuánto espera antes de pasar solo al siguiente

  let rol = null, prendida = false, fila = null, segs = { items: [], luego: [] }, segsEn = 0;
  let modo = 'inicio';     // inicio | paso | hecho | fin
  let actual = null;       // el paso en el que se está (copia del item)
  let msjHecho = '', tPoll = null, tPasa = null, pidiendo = null, falla = false, ultimaPinta = '';

  // ---------- datos ----------
  async function api(ruta = '', body) {
    const r = await fetch('/api/waweb/' + (ruta.startsWith('?') || !ruta ? 'guia' + ruta : ruta), {
      method: body ? 'POST' : 'GET', headers: { 'x-crm-token': lee('crm_token') || '', 'x-crm-usuario': encodeURIComponent(yo()), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `error ${r.status}`);
    return d;
  }
  const todos = () => [...(fila ? fila.items : []), ...segs.items];
  const cuentas = () => { const c = fila ? [...fila.cuenta] : [0, 0, 0, 0, 0, 0]; c[5] = segs.items.length; return c; };

  // Los seguimientos cuestan más de calcular: al abrir, cada 5 minutos, y seguido solo mientras se está en ellos.
  async function pedir(conSegs) {
    if (pidiendo) { await pidiendo; if (!conSegs) return; }
    pidiendo = (async () => {
      const quiere = conSegs || Date.now() - segsEn > 300000 || (actual && actual.paso === 6);
      const [f, s] = await Promise.all([api(), quiere ? api('?parte=seguimientos').catch(() => null) : null]);
      if (!f || !Array.isArray(f.items)) throw new Error('sin guía');
      fila = f;
      if (s && Array.isArray(s.items)) { segs = s; segsEn = Date.now(); }
    })();
    try { await pidiendo; falla = false; } catch (e) { falla = true; console.warn('guía:', e.message); } finally { pidiendo = null; }
  }

  async function refrescar(conSegs) {
    if (!prendida) return;
    clearTimeout(tPoll);
    if (document.visibilityState === 'visible') { await pedir(conSegs); if (!falla) revisar(); pintar(); }
    clearTimeout(tPoll); tPoll = setTimeout(refrescar, 15000);
  }

  // Con los datos nuevos: ¿el paso en el que se está ya quedó hecho?
  function revisar() {
    if (modo !== 'paso' || !actual) return;
    const i = todos().find((x) => x.clave === actual.clave);
    if (i) { actual = i; return; }
    // Contestarle a quien reservó, o derivarlo, lo saca de la fila. Los otros pasos de ese cliente vienen después, en su lugar.
    terminar(`Listo con ${actual.nombre}`);
  }
  function terminar(texto) {
    msjHecho = texto; modo = 'hecho';
    armarPase();
  }
  // Pasa solo, pero nunca mientras se está escribiendo otro mensaje, anotando algo o con una ventana abierta.
  function armarPase() { clearTimeout(tPasa); tPasa = setTimeout(() => { if (modo !== 'hecho') return; if (ocupado()) return armarPase(); siguiente(); }, PAUSA); }
  let tecla = 0;
  function ocupado() {
    if (Date.now() - tecla < 3000) return true;
    const t = document.getElementById('wa-txt');
    return document.visibilityState !== 'visible' || (visible(t) && t.value.trim()) || visible(document.getElementById('wa-pend-form')) || visible(document.getElementById('wa-resumen'))
      || visible(document.getElementById('wa-pedido')) || !!document.querySelector('dialog[open]');
  }

  function siguiente() {
    clearTimeout(tPasa);
    const i = todos().find((x) => !actual || modo !== 'hecho' || x.clave !== actual.clave) || todos()[0];
    if (!i) { actual = null; pone('guia_actual', null); modo = 'fin'; return pintar(); }
    actual = i; modo = 'paso'; pone('guia_actual', i.clave);
    // Lo que se esté tecleando justo ahora no puede caer en el chat del cliente siguiente.
    if (document.activeElement && document.activeElement.id === 'wa-txt') document.activeElement.blur();
    ir(i); pintar();
    if (i.paso === 6) refrescar(true);
  }

  // ---------- a dónde lleva cada paso ----------
  function ruta(i) {
    if (i.tipo === 'chat') return '#/whatsapp?c=' + encodeURIComponent(i.jid);
    if (i.tipo === 'ia') return '#/propuestas?ia=1';
    if (i.tipo === 'pendiente') return i.pedido_id ? '#/cotizaciones/pedido/' + i.pedido_id : '#/whatsapp?c=' + encodeURIComponent(i.jid);
    if (i.tipo === 'pedido') return '#/cotizaciones/pedido/' + i.pedido_id;
    if (i.tipo === 'contactar') return '#/whatsapp?numero=' + i.numero;
    return i.conversacion_id ? '#/inbox?c=' + i.conversacion_id : '#/inbox';
  }
  function ir(i) { const r = ruta(i); if (location.hash !== r) location.hash = r; }
  const suf = (n) => String(n || '').replace(/\D/g, '').slice(-9);
  // El chat del cliente abierto en WhatsApp: vale para cualquiera de sus pasos (mandarle la propuesta, por ejemplo).
  function enSuChat(i) {
    if (!/^#\/whatsapp/.test(location.hash)) return false;
    const c = window.wa && window.wa.abierto ? window.wa.abierto() : null;
    return !!c && ((i.jid && c.jid === i.jid) || (suf(i.numero).length >= 8 && suf(c.numero) === suf(i.numero)));
  }
  function enLugar(i) {
    if (enSuChat(i)) return i.tipo !== 'ia' && i.tipo !== 'seguimiento';
    const h = location.hash;
    if (i.tipo === 'ia') return /^#\/propuestas/.test(h);
    if (i.pedido_id) return new RegExp(`^#/cotizaciones/(pedido|editar)/${i.pedido_id}(\\D|$)`).test(h);
    if (i.tipo === 'seguimiento') return /^#\/inbox/.test(h) && (!i.conversacion_id || h.includes('c=' + i.conversacion_id));
    return false;
  }

  // ---------- qué dice cada paso ----------
  // foco: lo que se marca en naranja; se usa el primero que esté en pantalla. b = botones de la franja.
  function guion(i) {
    const n = i.nombre, dijo = i.frase ? `Dijo «${i.frase}»` : 'Te escribió', cuando = i.desde ? ' ' + hace(i.desde) : '';
    const escribir = { foco: ['#wa-resumen', '#wa-pend-form', '#wa-form'], b: [] };
    if (i.tipo === 'chat' && i.paso === 1) return { ...escribir, h: `Contestale a ${n}`, t: `Ya es cliente: reservó o pagó. ${dijo}${cuando}. Escribile abajo, en lo marcado.` };
    if (i.tipo === 'chat' && i.paso === 2) return { ...escribir, h: `${n} quiere reservar`, t: `${i.clic ? 'Tocó «Reservar» en su propuesta' : dijo}${cuando}. Pedile abajo los pasaportes y los datos que falten. Si ya está todo, pasáselo a Álvaro para que cobre.`,
      b: [['pasar', 'Pasárselo a Álvaro']] };
    if (i.tipo === 'chat') return { ...escribir, h: `Contestale a ${n}`, t: `${dijo}${cuando}. Escribile abajo, en lo marcado, y mandalo.` };
    if (i.tipo === 'ia') return { h: `Revisá la propuesta de ${n}`, t: `La armó y la mandó sola la IA${cuando}. Abrí el pedido, fijate que los días y los precios estén bien, y tocá «Aprobar».`,
      foco: [`#pp-ia-lista tr:has([data-aprobar-ia="${i.id}"])`], b: [] };
    if (i.tipo === 'pendiente') {
      const base = { h: `Cotizale a ${n}: ${i.falta}`, b: [['mandado', 'Ya se lo mandé']] };
      if (enSuChat(i) && !i.pedido_id) return { ...base, t: 'Tocá «Nuevo pedido» y armá la cotización. Si es solo un precio, escribíselo abajo. Cuando el cliente ya lo tenga, tocá «Ya se lo mandé».',
        foco: ['#wa-pedido', '#wa-nuevo-pedido', '#wa-form'], b: [...base.b, ...(visible(document.getElementById('wa-nuevo-pedido')) ? [] : [['pedido', 'Nuevo pedido']])] };
      if (enSuChat(i)) return { ...base, t: 'Mandáselo por acá. Cuando el cliente ya lo tenga, tocá «Ya se lo mandé».', foco: ['#wa-form'] };
      return { ...base, t: 'Agregalo en este pedido y mandáselo por WhatsApp. Cuando el cliente ya lo tenga, tocá «Ya se lo mandé».', foco: ['#ct-prop-wa', '#ct-aprobar:not([disabled])', '#ct-pasar', '#ct-prop-gen'] };
    }
    if (i.tipo === 'pedido') {
      const mandar = ['#ct-prop-wa', '#ct-prop-gen'];
      if (enSuChat(i)) return { h: `Mandale la propuesta a ${n}`, t: 'El mensaje ya está escrito. Leelo y tocá la flecha de enviar.', foco: ['#wa-form'], b: [] };
      if (i.estado === 'enviada') return { h: `Mandale la propuesta a ${n}`, t: 'Está publicada, pero todavía no le llegó por WhatsApp. Tocá «Mandar por WhatsApp».', foco: mandar, b: [] };
      if (i.estado === 'aprobada') return { h: `Mandale la propuesta a ${n}`, t: 'Generala, leela entera y tocá «Mandar por WhatsApp».', foco: mandar, b: [] };
      if (i.estado === 'en_revision') return { h: `Aprobá la cotización de ${n}`, t: 'Si tiene descuento, son 6 personas o más, o hay algo que no está en el cotizador, no la apruebes: tocá «No puedo ahora» y pedí el OK.', foco: ['#ct-aprobar', ...mandar], b: [] };
      return { h: `Terminá la cotización de ${n}`, t: 'Poné los precios que falten. Cuando no quede ninguno, tocá «Pedir aprobación».', foco: ['#ct-pasar', '#ct-aprobar', ...mandar], b: [] };
    }
    if (i.tipo === 'contactar') return { h: `Escribile a ${n} por primera vez`, t: `${i.instagram ? 'Dejó su número por Instagram' : 'Dejó sus datos en la web'}${cuando}. El mensaje ya está escrito: leelo y tocá la flecha de enviar.`, foco: ['#wa-form'], b: [] };
    return { h: `Hacé el seguimiento de ${n}`, t: `${i.toque ? `Hoy toca: ${i.toque}${i.dia ? ` (día ${i.dia})` : ''}. ` : ''}${i.conversacion_id ? 'Seguí lo que dice la tarjeta marcada.' : 'Buscalo en la lista del Inbox.'}`, foco: ['#ib-seg'], b: [] };
  }

  // ---------- la franja ----------
  const CSS = `
#guia{flex:none;background:#111;color:#fff;padding:12px 20px 14px;border-bottom:1px solid #333;position:relative;z-index:5}
#guia[hidden]{display:none}
#guia .g-pasos{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;list-style:none;margin:0 0 10px;padding:0}
#guia .g-pasos li{font-size:12px;color:#a8a8a8;border-top:4px solid #3a3a3a;padding-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
#guia .g-pasos li[data-e="ok"]{border-color:#4fcfa0;color:#4fcfa0}
#guia .g-pasos li[data-e="ya"]{border-color:#ff7a00;color:#fff;font-weight:700}
#guia .g-fila{display:flex;gap:20px;align-items:center}
#guia .g-txt{flex:1;min-width:0}
#guia .g-mb{display:none;font-size:12.5px;color:#ffb066;font-weight:700;margin-bottom:2px}
#guia h2{font-size:22px;line-height:1.2;margin:0;letter-spacing:-.01em;font-weight:700;color:#fff;text-wrap:balance;overflow-wrap:anywhere}
#guia p{margin:3px 0 0;color:#d0d0d0;font-size:14.5px;line-height:1.4;max-width:80ch;overflow-wrap:anywhere}
#guia .g-ok{color:#fff;font-weight:650}
#guia .g-acc{display:flex;gap:10px;align-items:center;flex:none}
#guia button{font:inherit;cursor:pointer;border-radius:999px;min-height:44px;white-space:nowrap}
#guia .g-pr{background:#ff7a00;color:#111;border:0;padding:10px 22px;font-weight:700;font-size:15px}
#guia .g-pr:hover{background:#ff9130}
/* Durante un paso, lo naranja es solo lo marcado en la pantalla: los botones de la franja van en blanco. */
#guia .g-bl{background:#fff;color:#111;border:0;padding:10px 20px;font-weight:700;font-size:15px}
#guia .g-bl:hover{background:#e6e6e6}
#guia .g-se{background:none;color:#fff;border:1px solid #6b6b6b;padding:9px 16px;font-size:14px}
#guia .g-se:hover{border-color:#fff}
#guia button:disabled{opacity:.5;cursor:default}
#guia button:focus-visible{outline:3px solid #ffb066;outline-offset:2px}
#guia[data-modo="hecho"] h2::before{content:"✓ ";color:#4fcfa0}
#guia-ok{flex:none;background:#fff4e8;color:#111;border-bottom:1px solid #f0c79c;padding:8px 20px;font-size:14px}
#guia-ok[hidden]{display:none}
#guia-ok div{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:3px 0}
#guia-ok span{flex:1;min-width:200px;overflow-wrap:anywhere}
#guia-ok button{font:inherit;font-weight:600;cursor:pointer;border-radius:999px;border:1px solid #111;background:#fff;color:#111;padding:6px 14px;min-height:36px}
#guia-ok button[data-v="si"]{background:#111;color:#fff}
#guia-np{border:0;border-radius:14px;padding:0;width:min(460px,calc(100vw - 32px));background:var(--surface);color:var(--ink);box-shadow:0 20px 60px rgba(0,0,0,.35)}
#guia-np::backdrop{background:rgba(0,0,0,.5)}
#guia-np form{padding:20px}
#guia-np h2{margin:0 0 4px;font-size:19px}
#guia-np p{margin:0 0 6px;color:var(--ink-2);font-size:14px}
#guia-np .g-op{display:block;width:100%;text-align:left;font:inherit;font-weight:600;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:11px 14px;margin-top:8px;min-height:48px;cursor:pointer}
#guia-np .g-op:hover,#guia-np .g-op[aria-expanded="true"]{border-color:var(--ink)}
#guia-np .g-op small{display:block;font-weight:400;color:var(--ink-3);font-size:12.5px}
#guia-np .g-nota{display:grid;gap:8px;padding:10px 0 4px}
#guia-np .g-nota[hidden]{display:none}
#guia-np label{font-size:13px;font-weight:600;display:grid;gap:5px}
#guia-np input{font:inherit;font-size:16px;font-weight:400;border:1px solid var(--line);border-radius:8px;padding:10px 12px;background:var(--surface);color:var(--ink);width:100%}
#guia-np .g-err{color:var(--danger);font-size:13px;margin:6px 0 0}
#guia-np .g-pie{display:flex;justify-content:flex-end;margin-top:12px}
#guia-btn[aria-pressed="true"]{background:var(--ink);color:var(--surface)}
/* Lo que no hace falta ahora queda más apagado, pero se puede usar igual. */
body.guia-chat #wa-root .ib-col-lista,body.guia-chat #wa-root .ib-col-ficha{opacity:.45;transition:opacity .15s}
body.guia-chat #wa-root .ib-col-lista:is(:hover,:focus-within),body.guia-chat #wa-root .ib-col-ficha:is(:hover,:focus-within){opacity:1}
body.guia-ficha #wa-root .ib-col-ficha{opacity:1!important}
@keyframes guia-late{50%{box-shadow:inset 0 0 0 6px #ff7a00}}
@media (max-width:760px){
  #guia{padding:8px 14px 10px}
  #guia .g-pasos{gap:4px;margin-bottom:6px}
  #guia .g-pasos li{font-size:0;padding:0}
  #guia .g-mb{display:block}
  #guia .g-fila{display:block}
  #guia h2{font-size:18px}
  #guia p{font-size:13.5px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
  #guia .g-acc{margin-top:8px;gap:8px;flex-wrap:wrap}
  #guia .g-acc button{flex:1;padding-inline:12px;font-size:14px}
  /* En un paso de chat la franja ya dice a quién y por qué: lo demás deja lugar a la conversación. */
  body.guia-chat .topbar,body.guia-chat #wa-espera,body.guia-chat #wa-banda,body.guia-chat #wa-head .wa-head-acc{display:none!important}
  body.guia-chat .ib.wa{height:calc(100dvh - 100px - var(--guia-h,0px))}
}`;

  function montar() {
    if (document.getElementById('guia')) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
    const f = document.createElement('style'); f.id = 'guia-foco'; document.head.append(f);
    const main = document.querySelector('.main'); if (!main) return;
    const ok = document.createElement('section'); ok.id = 'guia-ok'; ok.hidden = true; ok.setAttribute('aria-label', 'Pedidos de OK');
    const g = document.createElement('section'); g.id = 'guia'; g.hidden = true; g.setAttribute('aria-label', 'Qué sigue');
    main.prepend(g, ok);
    g.addEventListener('click', (e) => { const b = e.target.closest('button[data-a]'); if (b) hacer(b.dataset.a, b); });
    ok.addEventListener('click', responder);
    // La pestaña WhatsApp ocupa el alto de la pantalla: se le descuenta lo que miden las franjas.
    const medir = () => document.documentElement.style.setProperty('--guia-h', ((g.hidden ? 0 : g.offsetHeight) + (ok.hidden ? 0 : ok.offsetHeight)) + 'px');
    new ResizeObserver(medir).observe(g); new ResizeObserver(medir).observe(ok);
    window.addEventListener('hashchange', () => setTimeout(pintar, 60));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { refrescar(); pedirOks(); } });
    // wa-4c1f6a.js avisa cuando se mandó, derivó o anotó algo: se revisa al toque, sin esperar los 15 s.
    let t; document.addEventListener('wa:cambio', () => { clearTimeout(t); t = setTimeout(() => refrescar(), 250); if (modo === 'hecho') armarPase(); });
    document.addEventListener('keydown', () => { tecla = Date.now(); }, true);
    // Lo marcado depende de lo que haya en pantalla, que se carga después de cambiar de sección.
    setInterval(() => { if (prendida && modo === 'paso') { marcar(); pintar(); } }, 700);
  }

  function pintar() {
    const g = document.getElementById('guia'); if (!g) return;
    if (!prendida || (!fila && !falla)) { g.hidden = true; ultimaPinta = ''; marcar(); return; }
    const c = cuentas(), total = c.reduce((a, b) => a + b, 0), prox = todos()[0], luego = [...(fila ? fila.luego : []), ...segs.luego];
    if (modo === 'fin' || modo === 'inicio') modo = modo === 'inicio' && total ? 'inicio' : 'fin';
    const i = modo === 'paso' || modo === 'hecho' ? actual : null, paso = i ? i.paso : 0;
    let h, t, b = [], ok = '';
    if (falla && !fila) { h = 'No pude ver qué sigue'; t = 'Revisá la conexión. Pruebo de nuevo solo.'; }
    else if (modo === 'inicio') {
      const hh = Number(horaLima(Date.now()).slice(0, 2)), n = yo().split(/\s+/)[0];
      h = `${hh < 12 ? 'Buen día' : hh < 19 ? 'Buenas tardes' : 'Buenas noches'}${n ? ', ' + n : ''}. Hay ${total} ${total === 1 ? 'cosa' : 'cosas'} para hacer`;
      t = 'Van de a una. Tocá Empezar y hacé solo lo que dice acá arriba.'; b = [['empezar', 'Empezar', 1]];
    } else if (modo === 'fin') {
      if (total) { h = `Entró algo nuevo: ${guion(prox).h.replace(/^./, (x) => x.toLowerCase())}`; t = 'Cuando termines lo que estás haciendo, tocá el botón.'; b = [['siguiente', 'Vamos', 1]]; }
      else {
        const l = [...luego].sort((x, y) => x.vuelve_en - y.vuelve_en)[0];
        h = 'Listo, no te queda nada'; t = l ? `${luego.length === 1 ? 'Queda 1 cosa para después' : `Quedan ${luego.length} cosas para después`}. ${l.nombre || 'La primera'} vuelve sola ${cuandoVuelve(l.vuelve_en)}.` : 'Si entra un mensaje, te aviso acá arriba.';
      }
    } else if (modo === 'hecho') {
      const s = todos().find((x) => x.clave !== i.clave);
      h = msjHecho; t = s ? `Sigue: ${guion(s).h}. Paso solo en unos segundos.` : 'Era lo último de la lista.';
      b = [['siguiente', s ? 'Siguiente' : 'Terminar', 1]];
      if (i.tipo === 'chat' && i.paso !== 1 && enSuChat(i)) b.push(['anotar', 'Le falta una cotización']);
    } else {
      const p = guion(i), aca = enLugar(i);
      h = p.h; t = p.t;
      if (i.respuesta) ok = `${i.respuesta.por || 'Goat'} ${i.respuesta.valor === 'si' ? 'dio el OK' : 'dijo que no'}${i.respuesta.nota ? ': ' + i.respuesta.nota : ''}. `;
      b = aca ? p.b.map((x) => [...x, 2]) : [['ir', 'Llevame', 1]];
      if (!aca) t = 'Saliste de este paso. Tocá «Llevame» para volver.';
      b.push(['nopuedo', 'No puedo ahora']);
    }
    const pos = i && modo === 'paso' ? todos().filter((x) => x.paso === paso).findIndex((x) => x.clave === i.clave) + 1 : 0;
    const html = `<ol class="g-pasos">${PASOS.map((x, k) => {
      const e = !paso ? (modo === 'fin' && !total ? 'ok' : '') : k + 1 === paso ? 'ya' : !c[k] && k + 1 < paso ? 'ok' : '';
      return `<li data-e="${e}"${e === 'ya' ? ' aria-current="step"' : ''}>${e === 'ok' ? '✓ ' : ''}${k + 1}. ${x}${c[k] ? ` · ${c[k]}` : ''}</li>`; }).join('')}</ol>
      <div class="g-fila"><div class="g-txt" aria-live="polite">${pos ? `<span class="g-mb">Paso ${paso} de 6 · ${PASOS[paso - 1]} · ${pos} de ${c[paso - 1]}</span>` : ''}
        <h2>${esc(h)}</h2><p>${ok ? `<span class="g-ok">${esc(ok)}</span>` : ''}${esc(t)}</p></div>
      ${b.length ? `<div class="g-acc">${b.map(([a, txt, pr]) => `<button type="button" class="${pr === 1 ? 'g-pr' : pr ? 'g-bl' : 'g-se'}" data-a="${a}">${esc(txt)}</button>`).join('')}</div>` : ''}</div>`;
    // Se repinta solo si cambió: así no se pierde el foco del teclado ni el lector de pantalla repite lo mismo.
    if (html !== ultimaPinta) {
      const a = document.activeElement && g.contains(document.activeElement) ? document.activeElement.dataset.a : null;
      ultimaPinta = html; g.innerHTML = html;
      if (a) { const n = g.querySelector(`[data-a="${a}"]`) || g.querySelector('button'); if (n) n.focus(); }
    }
    g.dataset.modo = modo; g.hidden = false;
    marcar();
  }

  function marcar() {
    const st = document.getElementById('guia-foco'); if (!st) return;
    let sel = '';
    if (prendida && modo === 'paso' && actual && enLugar(actual)) sel = guion(actual).foco.find((s) => { try { return visible(document.querySelector(s)); } catch { return false; } }) || '';
    // Regla de CSS y no una clase: el chat y los pedidos se redibujan solos y la clase se perdería.
    const css = sel ? `${sel}{box-shadow:inset 0 0 0 4px #ff7a00!important;border-radius:10px;animation:guia-late 1.5s ease-in-out infinite}
button${sel}:not([disabled]){outline:4px solid #ff7a00!important;outline-offset:3px}@media (prefers-reduced-motion:reduce){${sel}{animation:none}}` : '';
    if (st.textContent !== css) st.textContent = css;
    document.body.classList.toggle('guia-chat', !!sel && sel.startsWith('#wa-'));
    document.body.classList.toggle('guia-ficha', sel === '#wa-nuevo-pedido');
  }

  // ---------- botones ----------
  async function hacer(a, b) {
    if (a === 'empezar') { pone('guia_dia', diaLima()); actual = null; return siguiente(); }
    if (a === 'siguiente') return siguiente();
    if (a === 'ir') { ir(actual); return setTimeout(pintar, 80); }
    if (a === 'nopuedo') return noPuedo();
    if (a === 'pasar') { const r = document.getElementById('wa-resumir'); return r ? r.click() : aviso('Abrí primero el chat', true); }
    if (a === 'pedido') { const r = document.getElementById('wa-nuevo-pedido'); if (r) r.click(); return; }
    if (a === 'anotar') { const r = document.querySelector('#wa-pend [data-pend-nuevo]'); if (r) r.click(); return armarPase(); }
    if (a === 'mandado') {
      b.disabled = true;
      try { await api('pendientes', { accion: 'hecho', id: actual.id }); document.dispatchEvent(new CustomEvent('guia:pendientes')); await refrescar(); }
      catch (e) { aviso('No se pudo: ' + e.message, true); b.disabled = false; }
    }
  }

  function noPuedo() {
    const i = actual; if (!i) return;
    const op = [];
    if (i.tipo === 'chat' && i.paso === 3) op.push(['nada', 'No hace falta contestarle', 'Es un gracias, un emoji o alguien que no es cliente.']);
    if (['pendiente', 'pedido', 'seguimiento'].includes(i.tipo)) op.push(['cliente', 'Espero que conteste el cliente', 'Vuelve cuando te escriba, o mañana a las 8.']);
    if (['chat', 'pendiente', 'pedido'].includes(i.tipo)) op.push(['tarifa', 'Me falta una tarifa', 'Vuelve en 3 horas.', 'Qué tarifa falta', 'Hotel en Paracas']);
    if (i.tipo === 'contactar') op.push(['sin_whatsapp', 'No tiene WhatsApp', 'Sale de la lista.']);
    op.push(['ok', 'Necesito el OK de Goat o Álvaro', 'Les aviso ahora. Vuelve cuando contesten.', 'Qué tienen que aprobar', '10 % de descuento por 6 personas']);
    const d = document.createElement('dialog'); d.id = 'guia-np'; d.setAttribute('aria-labelledby', 'guia-np-t');
    d.innerHTML = `<form method="dialog"><h2 id="guia-np-t">Por qué no podés ahora con ${esc(i.nombre)}?</h2><p>Lo guardo y te muestro el siguiente.</p>
      ${op.map(([k, t, s, nota, ej]) => `<button type="button" class="g-op" data-k="${k}"${nota ? ' aria-expanded="false"' : ''}>${esc(t)}<small>${esc(s)}</small></button>${nota
        ? `<div class="g-nota" data-n="${k}" hidden><label>${esc(nota)}<input maxlength="200" autocomplete="off" placeholder="${esc(ej)}"></label><button type="button" class="btn btn-primary" data-ok="${k}">Guardar</button></div>` : ''}`).join('')}
      <p class="g-err" role="alert" hidden></p><div class="g-pie"><button type="submit" class="btn btn-ghost">Cancelar</button></div></form>`;
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    const mandar = async (k, b, nota) => {
      b.disabled = true;
      try {
        if (k === 'nada') await api('atendido', { jid: i.jid });
        else {
          const r = await api('', { accion: 'saltar', clave: i.clave, motivo: k, nota, nombre: i.nombre });
          if (k === 'tarifa') document.dispatchEvent(new CustomEvent('guia:pendientes'));
          msjHecho = k === 'sin_whatsapp' ? `${i.nombre} sale de la lista` : k === 'ok' ? `Le avisé a Goat y a Álvaro por ${i.nombre}` : `${i.nombre} vuelve ${cuandoVuelve(r.vuelve_en)}`;
        }
        d.close();
        await pedir(i.paso === 6);
        terminar(k === 'nada' ? `Listo con ${i.nombre}` : msjHecho); pintar();
      } catch (e) { b.disabled = false; const p = d.querySelector('.g-err'); p.textContent = e.message; p.hidden = false; }
    };
    d.addEventListener('click', (e) => {
      const o = e.target.closest('[data-k]'), g = e.target.closest('[data-ok]');
      if (g) return mandar(g.dataset.ok, g, d.querySelector(`[data-n="${g.dataset.ok}"] input`).value);
      if (!o) return;
      const n = d.querySelector(`[data-n="${o.dataset.k}"]`);
      if (!n) return mandar(o.dataset.k, o);
      d.querySelectorAll('.g-nota').forEach((x) => { x.hidden = x !== n; });
      d.querySelectorAll('[aria-expanded]').forEach((x) => x.setAttribute('aria-expanded', String(x === o)));
      n.querySelector('input').focus();
    });
    d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.closest('.g-nota').querySelector('[data-ok]').click(); } });
    d.showModal();
  }

  // ---------- los OK que pide el setter (Goat y Álvaro) ----------
  let tOk = null;
  async function pedirOks() {
    if (rol !== 'admin' && rol !== 'cotizador') return;
    clearTimeout(tOk); tOk = setTimeout(pedirOks, 60000);
    if (document.visibilityState !== 'visible') return;
    let l = [];
    try { l = (await api('?parte=ok')).pedidos || []; } catch { return; }
    const caja = document.getElementById('guia-ok'); if (!caja) return;
    caja.hidden = !l.length;
    caja.innerHTML = l.map((p) => { const [z, id] = p.clave.split(/:(.*)/);
      const link = z === 'ped' ? `#/cotizaciones/pedido/${id}` : z === 'chat' && rol === 'admin' ? `#/whatsapp?c=${encodeURIComponent(id)}` : '';
      return `<div data-clave="${esc(p.clave)}"><span><b>${esc(p.por || 'El setter')} pide tu OK${p.nombre ? ' para ' + esc(p.nombre) : ''}:</b> ${esc(p.nota)} · ${hace(p.creado_en)}${link ? ` · <a href="${link}">Ver</a>` : ''}</span>
        <button type="button" data-v="si">Dar el OK</button><button type="button" data-v="no">Decir que no</button></div>`; }).join('');
  }
  async function responder(e) {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const f = b.closest('[data-clave]'); f.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    try { await api('', { accion: 'responder', clave: f.dataset.clave, valor: b.dataset.v }); aviso(b.dataset.v === 'si' ? 'OK enviado' : 'Le avisé que no'); }
    catch (er) { aviso(er.message, true); }
    pedirOks();
  }

  // ---------- prender y apagar ----------
  function prender(si) {
    prendida = si; pone('guia_on', si ? '1' : '0');
    const b = document.getElementById('guia-btn'); if (b) b.setAttribute('aria-pressed', String(si));
    if (!si) { clearTimeout(tPoll); clearTimeout(tPasa); return pintar(); }
    refrescar(true);
  }
  // La llama el panel cuando ya sabe el rol (arrancarSesion).
  async function arrancar() {
    rol = window.crmRol;
    if (!['admin', 'cliente', 'cotizador'].includes(rol)) return;
    montar(); pedirOks();
    if (rol === 'cotizador') return;
    const top = document.querySelector('.topbar .sync');
    if (top && !document.getElementById('guia-btn')) {
      top.insertAdjacentHTML('beforebegin', '<button type="button" class="btn btn-ghost btn-sm" id="guia-btn" aria-pressed="false" title="Muestra u oculta la franja que dice qué sigue">Guía</button>');
      document.getElementById('guia-btn').onclick = () => prender(!prendida);
    }
    const g = lee('guia_on');
    if (!(g === '1' || (g === null && rol === 'cliente'))) return;
    // Si ya había empezado hoy, sigue donde estaba (al recargar la página, por ejemplo).
    if (lee('guia_dia') === diaLima()) {
      await pedir(true);
      const i = todos().find((x) => x.clave === lee('guia_actual'));
      if (i) { actual = i; modo = 'paso'; } else modo = 'fin';
    }
    prender(true);
  }
  window.guia = { arrancar, refrescar };
})();
