/* Guía del setter: la franja de arriba que dice siempre un solo paso siguiente (27/12/2026).
   Qué sigue lo decide el servidor (/api/waweb/guia, functions/_lib/guia.js). Acá solo se muestra, se lleva a la
   pantalla que toca y se marca en naranja dónde hacer clic. No manda nada al cliente: eso lo hace siempre la persona.
   - Arranca apagada: se prende con el botón "Guía" de arriba (equipo y admin) y queda así en ese dispositivo.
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
    const r = await fetch(ruta.startsWith('/') ? ruta : '/api/waweb/' + (ruta.startsWith('?') || !ruta ? 'guia' + ruta : ruta), {
      method: body ? 'POST' : 'GET', headers: { 'x-crm-token': lee('crm_token') || '', 'x-crm-usuario': encodeURIComponent(yo()), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `error ${r.status}`);
    return d;
  }
  // Desde las 16:30 la guía pasa a modo cierre: solo lo que no puede quedar así hasta mañana. Los pasos 5 y 6 esperan.
  const CIERRE = 16.5, FIN_DIA = 21;
  function cerrando() {
    const d = new Date(Date.now() - 5 * 3600e3), h = d.getUTCHours() + d.getUTCMinutes() / 60;
    return d.getUTCDay() !== 0 && h >= CIERRE && h < FIN_DIA;
  }
  // Mensajes empezados y sin mandar en este dispositivo.
  const borradores = () => (window.wa && window.wa.sinMandar ? window.wa.sinMandar() : []).map((b) => ({ paso: 3, tipo: 'borrador', clave: 'bor:' + b.jid, jid: b.jid, nombre: b.nombre || 'este cliente', frase: b.texto.replace(/\s+/g, ' ').slice(0, 90), desde: b.ts }));
  // Una tarea del resumen de la mañana no se repite si ese cliente ya está en otro paso.
  const segsDe = (f) => { const ya = new Set(f.flatMap(llaves)); return segs.items.filter((i) => i.tipo !== 'tarea' || !llaves(i).some((k) => ya.has(k))); };
  function todos() {
    const f = fila ? fila.items : [];
    if (!cerrando()) return [...f, ...segsDe(f)];
    const dia = f.filter((i) => i.paso <= 4), con = new Set(dia.map((i) => i.jid).filter(Boolean));
    return [...dia, ...borradores().filter((b) => !con.has(b.jid))].sort((a, b) => a.paso - b.paso);
  }
  const llaves = (i) => [i.jid && 'j' + i.jid, i.lead_id && 'l' + i.lead_id, suf(i.numero).length >= 8 && 'n' + suf(i.numero)].filter(Boolean);
  const paraManana = () => (cerrando() ? [...(fila ? fila.items : []).filter((i) => i.paso > 4), ...segsDe(fila ? fila.items : [])].length : 0);
  const cuentas = () => { const c = [0, 0, 0, 0, 0, 0]; for (const i of todos()) c[i.paso - 1]++; return c; };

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
    if (document.visibilityState === 'visible') { await pedir(conSegs); if (!falla) { revisar(); ponerAlDia(); } pintar(); }
    clearTimeout(tPoll); tPoll = setTimeout(refrescar, 15000);
  }

  // Lo aprobaron o pidieron cambios desde otro dispositivo: el pedido abierto quedó viejo y se vuelve a pintar.
  function ponerAlDia() {
    const c = actual && actual.pedido_id && /^#\/cotizaciones/.test(location.hash) && window.ct && window.ct.paso ? window.ct.paso() : null;
    const i = c && todos().find((x) => x.pedido_id === c.id && x.estado);
    if (i && i.estado !== c.estado && !document.querySelector('dialog[open]')) window.ct.repintar();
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

  // Mandó algo en el chat del seguimiento en el que está: el toque queda hecho. Un audio o un video cuenta solo si va adjunto.
  async function trasMandar(d) {
    const i = actual;
    if (modo !== 'paso' || !i || i.tipo !== 'seguimiento' || !d || d.que !== 'enviar' || !enSuChat(i) || (i.medio && !d.archivo)) return;
    await tocar(i).catch((e) => aviso('No se pudo anotar el seguimiento: ' + e.message, true));
  }
  // "Caliente" sin toque para hoy: se le escribió, vuelve mañana. No se adelanta la secuencia.
  const tocar = (i) => (i.dia ? api('/api/seguimientos', { accion: 'hecho', slug: i.slug, dia: i.dia, por: yo() }) : api('', { accion: 'saltar', clave: i.clave, motivo: 'cliente', nombre: i.nombre }));

  // ---------- a dónde lleva cada paso ----------
  function ruta(i) {
    if (i.tipo === 'chat') return '#/whatsapp?c=' + encodeURIComponent(i.jid);
    if (i.tipo === 'ia') return '#/propuestas?ia=1';
    if (i.tipo === 'pendiente') return i.pedido_id ? '#/cotizaciones/pedido/' + i.pedido_id : '#/whatsapp?c=' + encodeURIComponent(i.jid);
    if (i.tipo === 'pedido') return '#/cotizaciones/pedido/' + i.pedido_id;
    if (i.tipo === 'contactar') return '#/whatsapp?numero=' + i.numero;
    if (i.tipo === 'borrador') return '#/whatsapp?c=' + encodeURIComponent(i.jid);
    // El texto del toque queda escrito, sin mandar. Los de audio y video se leen en la franja.
    const t = i.texto && !i.medio ? '&texto=' + encodeURIComponent(i.texto) : '';
    if (i.jid) return '#/whatsapp?c=' + encodeURIComponent(i.jid) + t;
    if (i.numero) return '#/whatsapp?numero=' + i.numero + t;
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
    if (enSuChat(i)) return i.tipo !== 'ia';
    const h = location.hash;
    if (i.tipo === 'ia') return /^#\/propuestas/.test(h);
    if (i.pedido_id) return new RegExp(`^#/cotizaciones/(pedido|editar)/${i.pedido_id}(\\D|$)`).test(h);
    if (i.tipo === 'seguimiento' && !i.jid && !i.numero) return /^#\/inbox/.test(h) && (!i.conversacion_id || h.includes('c=' + i.conversacion_id));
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
    if (i.tipo === 'pendiente' || i.tipo === 'pedido') return guionCotizar(i);
    if (i.tipo === 'borrador') return { ...escribir, h: `Mandá o borrá el mensaje de ${n}`, t: `Quedó escrito y sin mandar: «${i.frase}».` };
    if (i.tipo === 'contactar') return { h: `Escribile a ${n} por primera vez`, t: `${i.instagram ? 'Dejó su número por Instagram' : 'Dejó sus datos en la web'}${cuando}. El mensaje ya está escrito: leelo y tocá la flecha de enviar.`, foco: ['#wa-form'], b: [] };
    if (i.tipo === 'callado') {
      if (i.dia === 'curioso') return { h: `Pasá a ${n} a Curiosos`, t: 'Le escribiste dos veces y no contestó. Sale de la lista y, si vuelve a escribir, aparece solo.', foco: [], b: [['curiosos', 'Pasar a Curiosos']] };
      return { ...escribir, h: `Escribile de nuevo a ${n}`, t: `Dejó de contestar antes de tener cotización: es el mensaje del día ${i.dia}. Leé el chat, cambiá el texto si le habías preguntado otra cosa, y mandalo.` };
    }
    if (i.tipo === 'tarea') return { ...escribir, h: `${i.que === 'contestar' ? 'Contestale a' : i.que === 'cotizar' ? 'Cotizale a' : i.que === 'dato' ? 'Pedile a' : 'Escribile a'} ${n}${i.que === 'dato' ? ' lo que falta para cotizar' : ''}`,
      t: `${i.tarea.que_hacer}${i.texto ? ' La respuesta ya está escrita: leela antes de mandarla.' : ''}`, b: [['tildar', 'Ya está']] };
    const hecho = [['tocado', 'Ya se lo mandé']];
    if (!enSuChat(i) && !i.jid && !i.numero) return { h: `Hacé el seguimiento de ${n}`, t: 'Seguí lo que dice la tarjeta marcada.', foco: ['#ib-seg'], b: hecho };
    if (!i.dia) return { ...escribir, h: `Escribile a ${n}, está mirando la propuesta`, t: 'La abrió hace poco. Preguntale qué le pareció y si le quedó alguna duda.', b: hecho };
    if (i.medio) return { h: `Grabale un ${i.medio} a ${n}`, t: `Es el toque del día ${i.dia}. Decilo con tus palabras: «${i.texto}» Grabalo desde el celular, o adjuntalo acá.`, foco: ['#wa-form'], b: hecho, largo: true };
    return { ...escribir, h: `Mandale el seguimiento del día ${i.dia} a ${n}`, t: `${i.toque}. ${i.completar ? `Completá lo que dice ${i.completar}${i.adjunto === 'foto' ? ', adjuntá una foto' : ''} y mandalo.` : 'El mensaje ya está escrito: leelo y tocá la flecha de enviar.'}`, b: hecho };
  }

  // Cotizar, de a un botón: se mira en qué está el pedido abierto (window.ct.paso, del panel) y se dice solo lo que sigue.
  function guionCotizar(i) {
    const n = i.nombre, pend = i.tipo === 'pendiente', que = pend ? `Cotizale a ${n}: ${i.falta}` : `Cotizale a ${n}`;
    const b = pend ? [['mandado', 'Ya se lo mandé']] : [], v = (s) => visible(document.querySelector(s)), p = (h, t, foco, bs = b) => ({ h, t, foco, b: bs });
    // Las ventanas que se abren encima: el paso está adentro.
    if (v('#pp-ok')) return p(que, 'Revisá día por día los destinos, los tours y los hoteles. Cuando esté bien, tocá «Crear pedido».', ['#pp-ok']);
    if (enSuChat(i)) {
      const t = document.getElementById('wa-txt');
      if (t && /vercel\.app\//.test(t.value)) return p(`Mandale la propuesta a ${n}`, 'El mensaje ya está escrito. Leelo y tocá la flecha de enviar.', ['#wa-form']);
      if (i.pedido_id) return p(que, `${pend ? 'Si el cliente ya lo tiene, tocá «Ya se lo mandé». Si no, seguí en su pedido.' : 'Seguí en su pedido.'}`, [], [['pedir', 'Ir al pedido'], ...b]);
      return p(que, 'Tocá «Nuevo pedido» y armá la cotización. Si es solo un precio, escribíselo abajo. Cuando el cliente ya lo tenga, tocá «Ya se lo mandé».',
        ['#wa-pedido', '#wa-nuevo-pedido', '#wa-form'], v('#wa-nuevo-pedido') ? b : [...b, ['pedido', 'Nuevo pedido']]);
    }
    const c = window.ct && window.ct.paso ? window.ct.paso() : null;
    if (!c || c.id !== i.pedido_id) return p(que, 'Abriendo el pedido…', []);
    if (v('#ct-pp[open]')) return p(`Leé la propuesta de ${n}`, 'Fijate en el nombre, las fechas, las personas, el hotel y el total. Si algo está mal, corregilo. Después guardá y cerrá.', []);
    if (v('#ct-dlg[open]')) return p(que, 'Completá esta ventana y tocá el botón marcado.', ['#ct-dlg[open] .pie .prim']);
    if (v('#ct-armar')) return p(que, 'Tocá «Armar borrador».', ['#ct-armar']);
    if (['aprobada', 'enviada'].includes(c.estado)) {
      if (pend && c.estado === 'enviada') return p(que, 'Ya tiene una propuesta. Creá una versión nueva, sumá lo que falta y volvé a mandársela.', ['#ct-nueva-v', '#ct-prop-wa']);
      if (v('#ct-prop-gen')) return p(`Generá la propuesta de ${n}`, 'Tocá «Generar propuesta». Puede tardar 40 segundos.', ['#ct-prop-gen']);
      if (!c.leida && c.estado === 'aprobada') return p(`Leé la propuesta de ${n}`, 'Antes de mandarla, abrila y leela entera.', ['#ct-prop-ver']);
      return p(`Mandale la propuesta a ${n}`, 'Tocá «Mandar por WhatsApp». Se abre su chat con el mensaje escrito, y ahí lo mandás vos.', ['#ct-prop-wa', '#ct-prop-msj']);
    }
    const f = c.falta[0];
    if (f) {
      const mas = c.falta.length > 1 ? ` Quedan ${c.falta.length} cosas; van de a una.` : '';
      return p(f.linea_id ? `Resolvé lo que falta: día ${f.dia || 1}` : 'Resolvé lo que falta', `${f.texto}${mas}${f.linea_id ? ' Si no sabés el precio, no lo inventes: tocá «No puedo ahora».' : ''}`,
        f.linea_id ? [`[data-ed-falta="${f.linea_id}"]`, '#ct-falta-lista > summary', '#ct-barra-precio'] : ['#ct-conf-paq', '#ct-falta', '#ct-barra-precio']);
    }
    if (c.excepciones.length) {
      const m = c.excepciones.slice(0, 3).join('; ');
      if (c.estado === 'en_revision') return p(`${n} espera la aprobación`, `La tiene que aprobar Goat o Álvaro: ${m}. Si apura, volvé a pedirla.`, ['#ct-a-revision']);
      return p(`Pedí la aprobación para ${n}`, `La tiene que aprobar Goat o Álvaro: ${m}. Tocá el botón marcado; vuelve solo cuando contesten.`, ['#ct-pasar', '#ct-barra-acc']);
    }
    return p(`Aprobá la cotización de ${n}`, 'Revisá los días y los precios. Si va a Machu Picchu, mirá antes que haya cupo para esa fecha. Después tocá «Aprobar y generar propuesta».', ['#ct-aprobar:not([disabled])', '#ct-barra-acc:not([disabled])']);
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
  #guia p.g-largo{-webkit-line-clamp:unset;max-height:8.4em;overflow-y:auto}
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
    let t; document.addEventListener('wa:cambio', async (e) => { await trasMandar(e.detail); clearTimeout(t); t = setTimeout(() => refrescar(actual && actual.paso === 6), 250); if (modo === 'hecho') armarPase(); });
    document.addEventListener('keydown', () => { tecla = Date.now(); }, true);
    // Lo marcado depende de lo que haya en pantalla, que se carga después de cambiar de sección.
    let estabaPed = '';
    setInterval(() => {
      if (!prendida || modo !== 'paso') return;
      marcar(); pintar();
      // Aprobar, pedir la aprobación o publicar cambian el estado del pedido abierto: se revisa la fila sin esperar los 15 s.
      const c = /^#\/cotizaciones/.test(location.hash) && window.ct && window.ct.paso ? window.ct.paso() : null, k = c ? c.id + c.estado : '';
      if (k !== estabaPed) { const antes = estabaPed; estabaPed = k; if (antes && k) refrescar(); }
    }, 700);
  }

  function pintar() {
    const g = document.getElementById('guia'); if (!g) return;
    if (!prendida || (!fila && !falla)) { g.hidden = true; ultimaPinta = ''; marcar(); return; }
    const c = cuentas(), total = c.reduce((a, b) => a + b, 0), prox = todos()[0], luego = [...(fila ? fila.luego : []), ...segs.luego];
    if (modo === 'fin' || modo === 'inicio') modo = modo === 'inicio' && total ? 'inicio' : 'fin';
    const i = modo === 'paso' || modo === 'hecho' ? actual : null, paso = i ? i.paso : 0;
    let h, t, b = [], ok = '', largo = false;
    if (falla && !fila) { h = 'No pude ver qué sigue'; t = 'Revisá la conexión. Pruebo de nuevo solo.'; }
    else if (modo === 'inicio') {
      const hh = Number(horaLima(Date.now()).slice(0, 2)), n = yo().split(/\s+/)[0];
      h = `${hh < 12 ? 'Buen día' : hh < 19 ? 'Buenas tardes' : 'Buenas noches'}${n ? ', ' + n : ''}. Hay ${total} ${total === 1 ? 'cosa' : 'cosas'} para hacer`;
      t = 'Van de a una. Tocá Empezar y hacé solo lo que dice acá arriba.';
      if (cerrando()) { h = `Hora de cerrar. ${total === 1 ? 'Queda 1 cosa' : `Quedan ${total} cosas`} para hoy`; t = 'Es lo que no puede quedar para mañana. Tocá Empezar.'; }
      b = [['empezar', 'Empezar', 1]];
    } else if (modo === 'fin') {
      if (total) { h = `Entró algo nuevo: ${guion(prox).h.replace(/^./, (x) => x.toLowerCase())}`; t = 'Cuando termines lo que estás haciendo, tocá el botón.'; b = [['siguiente', 'Vamos', 1]]; }
      else {
        const l = [...luego].sort((x, y) => x.vuelve_en - y.vuelve_en)[0];
        h = cerrando() ? 'Listo, podés irte' : 'Listo, no te queda nada'; t = l ? `${luego.length === 1 ? 'Queda 1 cosa para después' : `Quedan ${luego.length} cosas para después`}. ${l.nombre || 'La primera'} vuelve sola ${cuandoVuelve(l.vuelve_en)}.` : 'Si entra un mensaje, te aviso acá arriba.';
        const m = paraManana(); if (m) t = `${m === 1 ? 'Queda 1 cosa' : `Quedan ${m} cosas`} de «Por contactar» y «Seguimientos» para la próxima mañana. ${l ? t : ''}`.trim();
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
      if (aca && i.tarea && i.tipo !== 'tarea') t += ` Del resumen de la mañana: ${i.tarea.que_hacer}`;
      largo = !!p.largo;
      b = aca ? p.b.map((x) => [...x, 2]) : [['ir', 'Llevame', 1]];
      if (!aca) t = 'Saliste de este paso. Tocá «Llevame» para volver.';
      if (cerrando() && paso === 4) b.push(['manana', 'Dejarlo para mañana']);
      if (i.tipo !== 'borrador' && i.dia !== 'curioso') b.push(['nopuedo', 'No puedo ahora']);
    }
    const pos = i && modo === 'paso' ? todos().filter((x) => x.paso === paso).findIndex((x) => x.clave === i.clave) + 1 : 0;
    const html = `<ol class="g-pasos">${PASOS.map((x, k) => {
      const e = !paso ? (modo === 'fin' && !total ? 'ok' : '') : k + 1 === paso ? 'ya' : !c[k] && k + 1 < paso ? 'ok' : '';
      return `<li data-e="${e}"${e === 'ya' ? ' aria-current="step"' : ''}>${e === 'ok' ? '✓ ' : ''}${k + 1}. ${x}${c[k] ? ` · ${c[k]}` : ''}</li>`; }).join('')}</ol>
      <div class="g-fila"><div class="g-txt" aria-live="polite">${pos ? `<span class="g-mb">Paso ${paso} de 6 · ${PASOS[paso - 1]} · ${pos} de ${c[paso - 1]}</span>` : ''}
        <h2>${esc(h)}</h2><p${largo ? ' class="g-largo"' : ''}>${ok ? `<span class="g-ok">${esc(ok)}</span>` : ''}${esc(t)}</p></div>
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
    if (st.textContent !== css) {
      st.textContent = css;
      // Lo marcado tiene que verse: si quedó más abajo en la pantalla, se baja hasta ahí (una vez, no pelea con quien mira otra parte).
      const e = sel && !sel.startsWith('#wa-') ? document.querySelector(sel) : null, r = e && e.getBoundingClientRect();
      if (r && (r.top < 0 || r.bottom > innerHeight)) e.scrollIntoView({ block: 'center' });
    }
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
    if (a === 'pedir') { location.hash = '#/cotizaciones/pedido/' + actual.pedido_id; return; }
    if (['tocado', 'curiosos', 'manana', 'tildar'].includes(a)) {
      const i = actual; b.disabled = true;
      try {
        if (a === 'tocado') await tocar(i);
        else if (a === 'tildar') await api('tareas', { clave: i.tarea.clave, hecha: true });
        else if (a === 'curiosos') await api('', { accion: 'curiosos', clave: i.clave });
        else await api('', { accion: 'saltar', clave: i.clave, motivo: 'cliente', nombre: i.nombre });
        await pedir(i.paso === 6); terminar(a === 'manana' ? `${i.nombre} queda para mañana a las 8` : `Listo con ${i.nombre}`); pintar();
      } catch (e) { aviso('No se pudo: ' + e.message, true); b.disabled = false; }
      return;
    }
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
    if (['pendiente', 'pedido', 'seguimiento', 'tarea'].includes(i.tipo)) op.push(['cliente', 'Espero que conteste el cliente', 'Vuelve cuando te escriba, o mañana a las 8.']);
    if (['chat', 'pendiente', 'pedido', 'tarea'].includes(i.tipo)) op.push(['tarifa', 'Me falta una tarifa', 'Vuelve en 3 horas.', 'Qué tarifa falta', 'Hotel en Paracas']);
    if (i.tipo === 'callado') op.push(['sin_whatsapp', 'No hace falta seguirlo', 'No aparece más en los seguimientos, salvo que escriba.']);
    if (i.tipo === 'seguimiento') op.push(['perdida', 'Ya no viaja', 'Se cortan los seguimientos de esa propuesta.']);
    if (i.tipo === 'contactar') op.push(['sin_whatsapp', 'No tiene WhatsApp', 'Sale de la lista.']);
    // Un pedido se aprueba desde la cotización, con "Pedir aprobación".
    if (i.tipo !== 'pedido') op.push(['ok', 'Necesito el OK de Goat o Álvaro', 'Les aviso ahora. Vuelve cuando contesten.', 'Qué tienen que aprobar', '10 % de descuento por 6 personas']);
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
        else if (k === 'perdida') { await api('/api/seguimientos', { accion: 'perdida', slug: i.slug, por: yo() }); msjHecho = `Listo con ${i.nombre}`; }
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
    if (lee('guia_on') !== '1') return;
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
