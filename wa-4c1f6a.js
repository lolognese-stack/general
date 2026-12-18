/* Inbox "WhatsApp" (#/whatsapp): el WhatsApp del número de Luna Llena tal cual, vinculado por QR
   a través del puente (repo/wa-puente, en la PC de Luna Llena). Chats, grupos, fotos, audios,
   tildes y reacciones. Habla solo con /api/waweb/*. El Inbox de Kapso (#/inbox) queda de
   respaldo: si se cae el QR o la PC está apagada, la banda de arriba manda para allá. */
(function () {
  'use strict';
  const R = () => document.getElementById('view-whatsapp');
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const token = () => localStorage.getItem('crm_token') || '';
  const usuario = () => { try { return localStorage.getItem('ct_usuario') || localStorage.getItem('op_usuario') || localStorage.getItem('ib_nombre') || ''; } catch { return ''; } };
  async function api(r, opt = {}) {
    const res = await fetch('/api/waweb/' + r, {
      method: opt.method || (opt.body ? 'POST' : 'GET'),
      headers: { 'x-crm-token': token(), 'x-crm-usuario': encodeURIComponent(usuario()), ...(opt.body ? { 'content-type': 'application/json' } : {}) },
      body: opt.body ? JSON.stringify(opt.body) : undefined,
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(d.error || 'HTTP ' + res.status); e.status = res.status; throw e; }
    return d;
  }
  const aviso = (t, error) => (window.toast ? window.toast(t, error ? { tipo: 'error' } : {}) : console.log(t));

  // ---------- estado ----------
  const chats = new Map();          // jid → chat
  let msjs = [];                    // mensajes del chat abierto, por ts
  let sel = null;                   // jid abierto
  let cursor = 0;                   // ms: "lo que cambió desde"
  let hayMas = true;                // hay mensajes más viejos para subir
  let filtro = 'interesados';       // interesados (sin curiosos ni no calificados) | no_leidos | todos | archivados
  let estadoF = '';                 // color del estado del lead (como en el Inbox) | sin_lead | '' = todos
  let porContactar = [];            // leads del formulario de la web a los que todavía nadie les escribió
  let tContactar = null, pContactar = Promise.resolve();
  let busca = '';
  let cita = null;                  // mensaje que se está respondiendo
  let est = null;                   // estado del puente
  let verQr = false;
  let visible = false;
  let tPoll = null, tEstado = null, cargando = false, parado = false;
  const fotos = new Map();          // jid → objectURL | '' (sin foto) | Promise
  const medios = new Map();         // jid|id → objectURL

  // ---------- utilidades de fecha ----------
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const hora = (ts) => { const d = new Date(ts * 1000); return d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false }); };
  const mismoDia = (a, b) => a.toDateString() === b.toDateString();
  function cuandoLista(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000), hoy = new Date(), ayer = new Date(Date.now() - 864e5);
    if (mismoDia(d, hoy)) return hora(ts);
    if (mismoDia(d, ayer)) return 'Ayer';
    if (Date.now() - d < 6 * 864e5) return DIAS[d.getDay()];
    return `${d.getDate()}/${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`;
  }
  function etiquetaDia(ts) {
    const d = new Date(ts * 1000), hoy = new Date(), ayer = new Date(Date.now() - 864e5);
    if (mismoDia(d, hoy)) return 'Hoy';
    if (mismoDia(d, ayer)) return 'Ayer';
    if (Date.now() - d < 6 * 864e5) return DIAS[d.getDay()][0].toUpperCase() + DIAS[d.getDay()].slice(1);
    return `${d.getDate()} ${MESES[d.getMonth()]}${d.getFullYear() !== hoy.getFullYear() ? ' ' + d.getFullYear() : ''}`;
  }
  const seg = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');
  // Estado del lead del chat: el mismo color y rótulo del Inbox (ibColorDe, en el panel). Sin lead, no hay.
  const ESTADOS = [['sinresp', 'Sin responder'], ['nuevo', 'Nuevo · sin pedido'], ['pedido', 'Pedido derivado'], ['cotizado', 'Cotizado'], ['caliente', 'Lead caliente'], ['curioso', 'Curioso'], ['compro', 'Compró / reservó'], ['frio', 'No califica / perdido'], ['equipo', 'Equipo'], ['sin_lead', 'Sin lead']];
  // Los números del equipo van en negro aunque no tengan lead.
  // Espera a una persona (wa-espera.js, Plan B): rojo aunque haya contestado el bot. Rojo entero si necesita cotización
  // o una persona; solo la barra si pidió información. Gana sobre el resto de los estados y se pinta aunque no haya lead.
  const esEquipoChat = (c) => typeof ibEquipoDe === 'function' && !!ibEquipoDe(c);
  const esperaDe = (c) => (c && !c.es_grupo && c.espera_desde && c.necesita && !esEquipoChat(c) ? c.necesita : '');
  const haceMin = (s) => { const m = Math.max(1, Math.round(Date.now() / 60000 - s / 60)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
  const estadoDe = (c) => {
    if (!c || c.es_grupo) return null;
    const e = esperaDe(c);
    if (e) return { color: 'sinresp', espera: e === 'humano' ? 'todo' : 'barra', lbl: e === 'humano' ? 'Espera a una persona' : 'Pidió información', desde: c.espera_desde };
    if (typeof ibColorDe !== 'function' || !(c.lead_id > 0 || esEquipoChat(c))) return null;
    // Con la espera calculada (columna presente), el "Sin responder" viejo por el último mensaje ya no corre: lo decide la espera.
    return ibColorDe(c.espera_desde !== undefined ? { ...c, ultimo_de_mi: 1, ultimo_texto: c.ultimo_texto ?? '' } : c);
  };
  const califLbl = (k) => (typeof ibCalifLbl === 'function' ? ibCalifLbl(k || '') : k || 'Sin calificar');
  const nombreChat = (c) => c.nombre || c.lead_nombre || (c.numero ? '+' + c.numero : c.es_grupo ? 'Grupo' : c.jid.split('@')[0]);
  const iniciales = (n) => (String(n || '?').replace(/^\+/, '').match(/\p{L}|\d/gu) || ['?']).slice(0, 2).join('').toUpperCase();
  const colorDe = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return `hsl(${h % 360} 45% 42%)`; };

  // Texto de WhatsApp: *negrita*, _cursiva_, ~tachado~, ```mono``` y links.
  function formato(t) {
    let s = esc(t || '');
    s = s.replace(/```([\s\S]+?)```/g, '<code>$1</code>')
      .replace(/(^|[\s(])\*(\S(?:[^*\n]*\S)?)\*(?=$|[\s).,!?:;])/g, '$1<b>$2</b>')
      .replace(/(^|[\s(])_(\S(?:[^_\n]*\S)?)_(?=$|[\s).,!?:;])/g, '$1<i>$2</i>')
      .replace(/(^|[\s(])~(\S(?:[^~\n]*\S)?)~(?=$|[\s).,!?:;])/g, '$1<s>$2</s>')
      .replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)"']/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
    return s;
  }

  const TILDE1 = '<svg viewBox="0 0 16 11" width="15" height="11" aria-hidden="true"><path d="M1.5 6l3.2 3.2L11 2.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const TILDE2 = '<svg viewBox="0 0 18 11" width="17" height="11" aria-hidden="true"><path d="M1 6l3.2 3.2L10.5 2.5M7 8.6l.8.8L14.3 2.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const RELOJ = '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M6 3.5V6l1.6 1" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>';
  const tildes = (e) => (e >= 4 ? `<span class="wa-tl wa-tl-leido" title="Leído">${TILDE2}</span>` : e >= 3 ? `<span class="wa-tl" title="Entregado">${TILDE2}</span>` : e >= 2 ? `<span class="wa-tl" title="Enviado">${TILDE1}</span>` : `<span class="wa-tl" title="Enviando">${RELOJ}</span>`);

  // ---------- CSS propio (lo base sale de .ib del Inbox, para que se vean iguales) ----------
  const ESTILOS = `
#view-whatsapp:not([hidden]){overflow:auto;display:flex;flex-direction:column}
.wa-top{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--ink-2);white-space:nowrap}
.wa-top[hidden]{display:none}
.wa-top b{font-weight:650;color:var(--ink)}
.wa-top-acc{display:flex;gap:6px;align-items:center}
.wa-top-acc:empty{display:none}
.wa-punto{width:8px;height:8px;border-radius:50%;background:var(--ink-3);flex:none}
.wa-top[data-tono="ok"] .wa-punto{background:var(--si)}
.wa-top[data-tono="mal"] .wa-punto{background:var(--danger)}
.wa-top[data-tono="ojo"] .wa-punto{background:var(--masomenos)}
@media (max-width:760px){.wa-top .wa-top-mas{display:none}}
.wa-qr{display:grid;grid-template-columns:auto minmax(0,1fr);gap:20px;align-items:center;padding:18px 20px;margin-bottom:8px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface)}
.wa-qr[hidden]{display:none}
.wa-qr-img{width:232px;height:232px;display:grid;place-items:center;background:#fff;border-radius:8px;border:1px solid var(--line)}
.wa-qr-img img{width:220px;height:220px;image-rendering:pixelated}
.wa-qr h3{margin:0 0 8px;font-size:15px}
.wa-qr ol{margin:0 0 10px;padding-left:18px;font-size:13px;line-height:1.6;color:var(--ink-2)}
.wa-qr .hint{font-size:12px;color:var(--ink-3)}
@media (max-width:760px){.wa-qr{grid-template-columns:1fr;justify-items:center;text-align:left}}
.ib.wa{height:calc(100vh - 84px);min-height:420px;grid-template-columns:340px minmax(0,1fr) 290px}
#wa-pedido{max-height:62%;overflow-y:auto}
@media (max-width:1180px){.ib.wa{grid-template-columns:300px minmax(0,1fr)}}
@media (max-width:760px){.ib.wa{grid-template-columns:1fr;height:calc(100dvh - 200px)}}
.wa-busca{padding:8px 12px;border-bottom:1px solid var(--line)}
.wa-busca input{width:100%;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--surface-2);color:var(--ink);font:inherit;font-size:13px;padding:8px 10px}
.wa-filtros{display:flex;gap:0;border-bottom:1px solid var(--line);padding:0 8px}
.wa-filtros button{flex:1;border:none;background:none;font:inherit;font-size:12px;font-weight:600;color:var(--ink-3);padding:9px 4px;border-bottom:2px solid transparent;cursor:pointer;white-space:nowrap}
.wa-filtros button:hover{color:var(--ink)}
.wa-filtros button[aria-pressed="true"]{color:var(--ink);border-bottom-color:var(--ink)}
.wa-filtros i{font-style:normal;font-weight:700;margin-left:4px;font-variant-numeric:tabular-nums}
#wa-n-es:not(:empty){color:var(--danger)}
.ib-lista .wa-item[data-espera]::after{border-left-width:4px;animation:ib-alerta-l 1.2s ease-in-out infinite}
.ib-lista .wa-item[data-espera="todo"]{background:color-mix(in srgb,var(--danger) 8%,var(--surface))}
.ib-lista .wa-item[data-espera="todo"][aria-current="true"]{background:color-mix(in srgb,var(--danger) 15%,var(--surface))}
.ib-lista .wa-item[data-espera="todo"] .ib-item-top b{color:color-mix(in srgb,var(--danger) 75%,var(--ink))}
.wa-espera-tag{font-weight:700;color:var(--danger)}
.wa-item[data-espera="barra"] .wa-espera-tag{font-weight:600}
.wa-espera{display:flex;gap:12px;align-items:center;margin:8px 12px 0;padding:9px 12px;border-radius:10px;border:1px solid color-mix(in srgb,var(--danger) 35%,transparent);background:color-mix(in srgb,var(--danger) 7%,var(--surface))}
.wa-espera[hidden]{display:none}
.wa-espera p{margin:0;flex:1;font-size:13px;color:var(--ink-2)}
.wa-espera p b{color:var(--danger)}
.wa-espera .btn{white-space:normal;color:var(--danger);border-color:color-mix(in srgb,var(--danger) 35%,transparent)}
@media (max-width:760px){.wa-espera{flex-direction:column;align-items:stretch}}
@media (prefers-reduced-motion:reduce){.ib-lista .wa-item[data-espera]::after{animation:none}}
.ib-lista .wa-item{display:grid;grid-template-columns:44px minmax(0,1fr);gap:12px;align-items:center;padding:10px 12px 10px 14px}
.wa-av{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;overflow:hidden;color:#fff;font-size:15px;font-weight:650;flex:none;background:var(--ink-3)}
.wa-av img{width:100%;height:100%;object-fit:cover}
.wa-av.wa-av-s{width:36px;height:36px;font-size:13px}
.wa-item .ib-prev .wa-tl{flex:none}
.wa-tag{flex:none;font-size:10.5px;font-weight:650;color:var(--si);border:1px solid color-mix(in srgb,var(--si) 40%,transparent);border-radius:4px;padding:0 5px;line-height:16px}
.wa-fij{flex:none;color:var(--ink-3)}
.wa-tl{display:inline-flex;color:var(--ink-3);vertical-align:-1px}
.wa-tl-leido{color:#2E9BD6}
.wa-msj{position:relative}
.wa-msj .ib-msj-autor{display:block}
.wa-msj[data-dir="in"] .ib-msj-autor{display:block}
.wa-msj .wa-txt{white-space:pre-wrap;overflow-wrap:anywhere}
.wa-msj .wa-txt code{font-family:ui-monospace,Consolas,monospace;font-size:12.5px}
.wa-msj .wa-txt a{color:#1F7FB8}
.wa-msj[data-borrado="1"] .wa-txt{font-style:italic;color:var(--ink-3)}
.wa-msj[data-tipo="sticker"]{background:none!important;box-shadow:none!important}
.wa-cita{display:block;width:100%;text-align:left;border:none;border-left:3px solid var(--si);border-radius:4px;background:color-mix(in srgb,var(--ink) 6%,transparent);padding:4px 8px;margin:2px 0 4px;font:inherit;font-size:12px;color:var(--ink-2);cursor:pointer}
.wa-cita b{display:block;font-size:11.5px;color:var(--si)}
.wa-cita span{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-wrap}
.wa-img{display:block;max-width:300px;width:100%;min-height:80px;border-radius:6px;margin:2px 0 4px;background:var(--surface-sunk);cursor:zoom-in;border:none;padding:0}
.wa-img img,.wa-img video{display:block;width:100%;border-radius:6px}
.wa-stk img{width:140px;height:140px;object-fit:contain}
.wa-doc{display:flex;align-items:center;gap:10px;padding:8px 10px;margin:2px 0 4px;border-radius:6px;background:color-mix(in srgb,var(--ink) 6%,transparent);color:var(--ink);text-decoration:none;font-size:12.5px;cursor:pointer;border:none;font:inherit;width:100%;text-align:left}
.wa-doc svg{flex:none;color:var(--ink-3)}
.wa-doc span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wa-audio{display:flex;align-items:center;gap:8px;min-width:240px;margin:2px 0}
.wa-audio audio{width:100%;height:36px}
.wa-cargar{border:1px solid var(--line);background:var(--surface);color:var(--ink-2);border-radius:var(--radius-sm);font:inherit;font-size:12px;padding:6px 10px;cursor:pointer}
.wa-reac{position:absolute;bottom:-12px;right:8px;display:flex;gap:1px;padding:1px 5px;border-radius:10px;background:var(--surface);box-shadow:0 1px 2px color-mix(in srgb,var(--ink) 20%,transparent);font-size:13px;line-height:18px}
.wa-msj[data-reac="1"]{margin-bottom:12px}
.wa-resp{position:absolute;top:2px;right:2px;opacity:0;border:none;background:var(--surface);border-radius:4px;color:var(--ink-3);font:inherit;font-size:11px;padding:1px 6px;cursor:pointer;box-shadow:0 1px 2px color-mix(in srgb,var(--ink) 18%,transparent)}
.wa-msj:hover .wa-resp,.wa-resp:focus-visible{opacity:1}
.wa-sistema{align-self:center;max-width:80%;text-align:center;font-size:11.5px;color:var(--ink-3);padding:4px 10px;border-radius:8px;background:var(--surface)}
.wa-mas{align-self:center;margin:4px 0 8px}
.wa-salto{outline:2px solid var(--si);outline-offset:2px;transition:outline-color 1.2s}
#wa-fup{display:flex;align-items:baseline;gap:10px;padding:6px 16px 0;background:var(--surface-2);font-size:12.5px;color:var(--ink-2)}
#wa-fup[hidden]{display:none}
#wa-fup button{flex:none;border:0;background:none;padding:4px 0;font:inherit;color:var(--ink);text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.wa-citando{display:flex;align-items:flex-start;gap:8px;padding:8px 16px 0;background:var(--surface-2)}
.wa-citando[hidden]{display:none}
.wa-citando .wa-cita{margin:0;cursor:default;flex:1}
.wa-x{border:none;background:none;color:var(--ink-3);cursor:pointer;padding:4px;font-size:16px;line-height:1}
.wa-adj{flex:none;width:42px;height:42px;display:grid;place-items:center;border:none;border-radius:10px;background:transparent;color:var(--ink-2);cursor:pointer}
.wa-adj:hover{background:var(--surface-sunk);color:var(--ink)}
.wa-archivo{display:flex;align-items:center;gap:8px;padding:8px 16px 0;background:var(--surface-2);font-size:12.5px;color:var(--ink-2)}
.wa-archivo[hidden]{display:none}
.wa-archivo span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wa-head-acc{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.wa-busca{display:flex;gap:8px}
.wa-busca #wa-nuevo{flex:none;white-space:nowrap}
.wa-nuevo{margin:8px 12px}
.wa-nuevo .wa-nuevo-lead{display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--ink-2)}
.wa-nuevo .wa-nuevo-lead input{width:auto;margin:0}
.wa-busca input{flex:1;min-width:0}
.wa-busca select{flex:none;max-width:44%;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--surface-2);color:var(--ink-2);font:inherit;font-size:12.5px;padding:7px 8px}
.wa-busca select.on{color:var(--ink);border-color:var(--ink-3);font-weight:600}
.wa-busca select{flex:0 1 120px;max-width:120px}
.wa-item .wa-meta{display:block}
.wa-sec{display:flex;align-items:center;gap:6px;padding:10px 14px 4px;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3)}
.wa-sec i{font-style:normal;font-variant-numeric:tabular-nums;color:var(--ink)}
.wa-sec + .wa-sec,.wa-pc + .wa-sec{margin-top:4px;border-top:1px solid var(--line-soft)}
.wa-pc .wa-av{background:var(--surface-sunk);color:var(--ink-2);border:1px dashed var(--ink-3)}
.wa-off{padding:10px 16px;background:var(--surface-2);border-top:1px solid var(--line);font-size:12.5px;color:var(--ink-2)}
.wa-nl{display:grid;gap:10px;margin-top:10px}
.wa-nl label{display:grid;gap:4px;font-size:11.5px;font-weight:600;color:var(--ink-3)}
.wa-nl input{border:1px solid var(--line);border-radius:var(--radius-sm);padding:7px 9px;background:var(--surface-2);color:var(--ink);font:inherit;font-size:13px;font-weight:400;min-height:36px}
.wa-nl input[readonly]{color:var(--ink-2);background:transparent}
.wa-nl .hint{margin:0;font-size:12px}
.wa-nl button{justify-self:start}
.wa-visor{position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.86);display:grid;place-items:center;cursor:zoom-out}
.wa-visor img,.wa-visor video{max-width:94vw;max-height:90vh;border-radius:4px}
`;

  // ---------- esqueleto ----------
  function armar() {
    if ($('wa-root')) return;
    if (!$('wa-css')) { const st = document.createElement('style'); st.id = 'wa-css'; st.textContent = ESTILOS; document.head.appendChild(st); }
    // El estado de la conexión (conectado como…, desvincular, QR) vive en la barra de arriba, mientras se mira esta pestaña.
    if (!$('wa-banda')) {
      const top = document.querySelector('.topbar');
      const n = document.createElement('div'); n.className = 'wa-top'; n.id = 'wa-banda'; n.dataset.tono = ''; n.hidden = true; n.setAttribute('aria-live', 'polite');
      n.innerHTML = '<span class="wa-punto"></span><span id="wa-banda-txt">Conectando con WhatsApp…</span><span class="wa-top-acc" id="wa-banda-acc"></span>';
      if (top) top.insertBefore(n, top.querySelector('.sync'));
    }
    R().innerHTML = `
      <div class="wa-qr" id="wa-qr" hidden></div>
      <div class="ib wa" id="wa-root" data-abierto="0">
        <div class="ib-col ib-col-lista">
          <div class="wa-busca"><input type="search" id="wa-q" placeholder="Buscar chat o número" autocomplete="off" aria-label="Buscar chats">
            <select id="wa-estado" aria-label="Filtrar por estado del lead"><option value="">Estado: todos</option>${ESTADOS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
            <button type="button" class="btn btn-ghost btn-sm" id="wa-nuevo" aria-expanded="false" aria-controls="wa-nuevo-form" title="Agregar un contacto nuevo y abrir su chat">+ Contacto</button></div>
          <form class="ib-nuevo wa-nuevo" id="wa-nuevo-form" hidden>
            <input type="text" id="wa-nuevo-nombre" placeholder="Nombre" maxlength="80" autocomplete="off">
            <input type="tel" id="wa-nuevo-num" placeholder="WhatsApp, con código de país: +51 982 360 927" required autocomplete="off">
            ${window.crmRol !== 'cotizador' ? '<label class="wa-nuevo-lead"><input type="checkbox" id="wa-nuevo-lead" checked> Crear también el lead en el CRM</label>' : ''}
            <div class="hint" id="wa-nuevo-res" aria-live="polite">Se abre el chat para escribirle desde acá. No se manda nada solo.</div>
            <div class="ib-nuevo-acc"><button type="button" class="btn btn-ghost btn-sm" id="wa-nuevo-no">Cancelar</button><button type="submit" class="btn btn-primary btn-sm" id="wa-nuevo-ok">Agregar</button></div>
          </form>
          <div class="wa-filtros" id="wa-filtros" role="group" aria-label="Filtrar chats">
            <button type="button" data-f="interesados" aria-pressed="true" title="Sin los curiosos ni los que no califican">Interesados<i id="wa-n-in"></i></button>
            <button type="button" data-f="espera" aria-pressed="false" title="Chats donde todavía no contestó una persona (aunque haya contestado el bot)">Esperan<i id="wa-n-es"></i></button>
            <button type="button" data-f="no_leidos" aria-pressed="false">No leídos<i id="wa-n-nl"></i></button>
            <button type="button" data-f="todos" aria-pressed="false" title="El número cuenta solo los mensajes de curiosos y no calificados">Todos<i id="wa-n-cu"></i></button>
            <button type="button" data-f="archivados" aria-pressed="false">Archivados</button>
          </div>
          <div class="ib-lista" id="wa-lista"><div class="ib-vacio">Cargando…</div></div>
        </div>
        <div class="ib-col ib-col-hilo">
          <div class="ib-head" id="wa-head"></div>
          <div class="wa-espera" id="wa-espera" hidden></div>
          <div class="ib-hilo" id="wa-hilo"><div class="ib-vacio">Elegí un chat de la lista.</div></div>
          <form class="ib-leccion" id="wa-pedido" hidden>
            <h4>Nuevo pedido de cotización</h4>
            <div id="wa-np-cuerpo"></div>
            <div class="hint" id="wa-np-res" aria-live="polite"></div>
            <div class="ib-leccion-acc"><button type="button" class="btn btn-ghost btn-sm" id="wa-np-no">Cerrar</button><button type="submit" class="btn btn-primary btn-sm" id="wa-np-ok">Crear pedido</button></div>
          </form>
          <div id="wa-fup" hidden></div>
          <div id="wa-pie"></div>
        </div>
        <div class="ib-col ib-col-ficha"><div class="ib-ficha" id="wa-ficha"></div></div>
      </div>`;
    $('wa-np-no').onclick = () => { $('wa-pedido').hidden = true; };
    $('wa-pedido').addEventListener('submit', crearPedido);
    $('wa-q').addEventListener('input', (e) => { busca = e.target.value.trim().toLowerCase(); pintarLista(); });
    $('wa-estado').addEventListener('change', (e) => { estadoF = e.target.value; e.target.classList.toggle('on', !!estadoF); pintarLista(); });
    $('wa-filtros').addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]'); if (!b) return;
      ponerFiltro(b.dataset.f);
      pintarLista();
    });
    $('wa-lista').addEventListener('click', (e) => {
      const pc = e.target.closest('[data-pc]'); if (pc) return abrirNumero(pc.dataset.pc);
      const b = e.target.closest('[data-jid]'); if (b) abrir(b.dataset.jid, true);
    });
    const nf = $('wa-nuevo-form');
    const verNuevo = (abrirlo) => { nf.hidden = !abrirlo; $('wa-nuevo').setAttribute('aria-expanded', String(abrirlo)); if (abrirlo) $('wa-nuevo-nombre').focus(); };
    $('wa-nuevo').onclick = () => verNuevo(nf.hidden);
    $('wa-nuevo-no').onclick = () => verNuevo(false);
    nf.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ok = $('wa-nuevo-ok'), res = $('wa-nuevo-res');
      const num = $('wa-nuevo-num').value.replace(/\D/g, '').replace(/^00/, '');
      if (num.length < 8 || num.length > 15) { res.textContent = 'Revisá el número: va con código de país, por ejemplo +51 982 360 927.'; $('wa-nuevo-num').focus(); return; }
      if (!puedeEscribir()) { res.textContent = 'WhatsApp por QR está desconectado: no se puede verificar el número ahora.'; return; }
      ok.disabled = true; res.textContent = 'Buscando el número en WhatsApp…';
      try {
        const lead = $('wa-nuevo-lead');
        const r = await api('chat', { body: { numero: num, nombre: $('wa-nuevo-nombre').value.trim(), crear_lead: !!(lead && lead.checked) } });
        chats.set(r.chat.jid, r.chat);
        $('wa-nuevo-nombre').value = ''; $('wa-nuevo-num').value = '';
        res.textContent = 'Se abre el chat para escribirle desde acá. No se manda nada solo.';
        verNuevo(false);
        aviso(!r.nuevo ? 'Ese número ya tenía chat: te lo abro' : r.lead && r.lead.creado ? 'Contacto y lead agregados' : r.lead ? 'Contacto agregado y unido a su lead' : 'Contacto agregado');
        if (r.lead && typeof load === 'function') load();   // que Leads y la ficha ya lo tengan
        pintarLista();
        await abrir(r.chat.jid, true);
        const t = $('wa-txt'); if (t) t.focus();
      } catch (err) {
        res.textContent = err.status === 404 || err.sin_whatsapp ? `+${num} no tiene WhatsApp.` : 'No se pudo agregar: ' + err.message;
      } finally { ok.disabled = false; }
    });
    $('wa-hilo').addEventListener('click', clicHilo);
    $('wa-hilo').addEventListener('scroll', () => { if ($('wa-hilo').scrollTop < 60) masViejos(); });
  }

  // ---------- estado del puente / QR ----------
  async function cargarEstado() {
    try { est = await api('estado'); } catch (e) { est = { puente: false, motivo: 'error', error: e.message }; }
    pintarEstado();
    reprogramarEstado();
  }
  function reprogramarEstado() {
    clearTimeout(tEstado);
    if (!visible) return;
    const rapido = est && est.puente && !est.conectado;   // mostrando QR: se renueva cada ~20 s
    tEstado = setTimeout(cargarEstado, rapido ? 3000 : 15000);
  }
  function haceCuanto(iso) {
    if (!iso) return '';
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    return m < 1 ? 'hace un momento' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`;
  }
  function pintarEstado() {
    const b = $('wa-banda'); if (!b) return;
    const txt = $('wa-banda-txt'), acc = $('wa-banda-acc'), qr = $('wa-qr');
    let tono = 'ok', t = '', botones = '', detalle = '';
    const respaldo = `<a class="btn btn-ghost btn-sm" href="#/inbox">Ir al Inbox</a>`;
    if (!est || !est.puente) {
      tono = 'mal';
      const sinConfig = est && est.motivo === 'sin_secreto';
      t = sinConfig ? '<b>WhatsApp por QR sin configurar</b>' : `<b>WhatsApp por QR apagado</b>${est && est.ultima_senal ? `<span class="wa-top-mas"> · última señal ${haceCuanto(est.ultima_senal)}</span>` : ''}`;
      detalle = sinConfig ? 'El puente de WhatsApp no está configurado en este CRM.' : 'La PC del puente está apagada o sin internet. Los chats son los guardados; para escribir usá el Inbox.';
      botones = respaldo;
      verQr = false;
    } else if (!est.conectado) {
      tono = 'ojo';
      t = est.qr_png ? '<b>WhatsApp desvinculado</b>' : '<b>Conectando con WhatsApp…</b>';
      detalle = est.qr_png ? 'Escaneá el QR con el celular de Luna Llena para volver a conectarlo.' : (est.error || '');
      botones = `${est.qr_png ? `<button type="button" class="btn btn-primary btn-sm" id="wa-ver-qr">${verQr ? 'Ocultar QR' : 'Escanear QR'}</button>` : ''}<button type="button" class="btn btn-ghost btn-sm" id="wa-reconectar">Reintentar</button>${respaldo}`;
      if (est.qr_png && !$('wa-qr').dataset.visto) { verQr = true; $('wa-qr').dataset.visto = '1'; }
    } else {
      tono = 'ok';
      t = `<b>Conectado</b><span class="wa-top-mas"> como +${esc(est.numero || '')}${est.sincronizando ? ' · trayendo el historial…' : ''}${est.cola_crm ? ` · ${est.cola_crm} lote(s) por subir` : ''}</span>`;
      botones = `<button type="button" class="btn btn-ghost btn-sm" id="wa-salir" title="Desvincula el CRM del WhatsApp (en el celular desaparece de Dispositivos vinculados)">Desvincular</button>`;
      verQr = false;
      $('wa-qr').dataset.visto = '';
    }
    b.title = detalle;
    b.dataset.tono = tono;
    txt.innerHTML = t;
    acc.innerHTML = botones;
    if (verQr && est && est.qr_png) {
      qr.hidden = false;
      qr.innerHTML = `<div class="wa-qr-img"><img src="${est.qr_png}" alt="Código QR para vincular WhatsApp"></div>
        <div><h3>Vincular el WhatsApp de Luna Llena</h3>
        <ol><li>En el celular de Luna Llena abrí WhatsApp.</li><li>Tocá <b>⋮ › Dispositivos vinculados › Vincular un dispositivo</b> (en iPhone: Configuración › Dispositivos vinculados).</li><li>Apuntá la cámara a este código.</li></ol>
        <div class="hint">El código se renueva solo. Al vincular se trae el historial de los últimos 60 días; puede tardar unos minutos.</div></div>`;
    } else { qr.hidden = true; qr.innerHTML = ''; }
    const v = $('wa-ver-qr'); if (v) v.onclick = () => { verQr = !verQr; pintarEstado(); };
    const r = $('wa-reconectar'); if (r) r.onclick = async () => { try { await api('estado', { body: { accion: 'reconectar' } }); aviso('Reconectando…'); setTimeout(cargarEstado, 2500); } catch (e) { aviso(e.message, true); } };
    const s = $('wa-salir'); if (s) s.onclick = async () => {
      if (!await preguntar('¿Desvincular el CRM del WhatsApp de Luna Llena? Para volver a usar esta pestaña hay que escanear el QR de nuevo. El Inbox de Kapso sigue andando.')) return;
      try { await api('estado', { body: { accion: 'salir' } }); aviso('Desvinculado'); setTimeout(cargarEstado, 2500); } catch (e) { aviso(e.message, true); }
    };
    if (puedeEscribir() !== pieEscribible) pintarPie();
  }
  const puedeEscribir = () => !!(est && est.puente && est.conectado);

  // ---------- datos ----------
  async function poll() {
    clearTimeout(tPoll);
    if (cargando) return;
    cargando = true;
    try {
      const d = await api(`cambios?desde=${cursor}${sel ? '&jid=' + encodeURIComponent(sel) : ''}`);
      const primera = !cursor;
      cursor = d.cursor;
      let cambioLista = false;
      for (const c of d.chats) { chats.set(c.jid, c); cambioLista = true; }
      if (primera || cambioLista) pintarLista();
      // El estado del chat abierto pudo cambiar (desde el Inbox o desde Leads): se repinta la cabecera, salvo con el menú abierto.
      if (sel && d.chats.some((c) => c.jid === sel) && !($('wa-calif-pop') && !$('wa-calif-pop').hidden)) pintarCabeza();
      contarNoLeidos();
      if (sel && d.mensajes.length) {
        juntar(d.mensajes);
        pintarHilo({ mantener: true });
        const c = chats.get(sel);
        if (c && c.no_leidos > 0 && document.visibilityState === 'visible' && visible) leer(sel);
      }
    } catch (e) {
      if (e.status === 401 || e.status === 404) parado = true;
    } finally {
      cargando = false;
      if (!parado) tPoll = setTimeout(poll, visible && document.visibilityState === 'visible' ? 3000 : 20000);
    }
  }
  function juntar(lista) {
    const porId = new Map(msjs.map((m) => [m.id, m]));
    for (const m of lista) porId.set(m.id, { ...(porId.get(m.id) || {}), ...m });
    msjs = [...porId.values()].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1));
  }
  function ponerFiltro(f) {
    filtro = f;
    $('wa-filtros').querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.f === f)));
  }
  // Curiosos y no calificados: no están en "Interesados", y sus mensajes sin leer se cuentan aparte, en "Todos".
  const apartado = (c) => ['curioso', 'no_califica'].includes(c.ia_calificacion);
  function contarNoLeidos() {
    let n = 0, aparte = 0;
    for (const c of chats.values()) if (c.no_leidos > 0 && !c.archivado) { n++; if (apartado(c)) aparte++; }
    const ni = $('wa-n-in'), nc = $('wa-n-cu');
    if (ni) ni.textContent = n - aparte ? String(n - aparte) : '';
    if (nc) nc.textContent = aparte ? String(aparte) : '';
    const t = $('ib-tab-wa-tally'); if (t) t.textContent = n ? String(n) : '';
    const x = $('wa-n-nl'); if (x) x.textContent = n ? String(n) : '';
    let es = 0; for (const c of chats.values()) if (esperaDe(c) && !c.archivado) es++;
    const xe = $('wa-n-es'); if (xe) xe.textContent = es ? String(es) : '';
  }

  // ---------- lista ----------
  function visibles() {
    let l = [...chats.values()].filter((c) => c.ultimo_ts);
    if (filtro === 'archivados') l = l.filter((c) => c.archivado);
    else l = l.filter((c) => !c.archivado || (busca && true));
    if (filtro === 'no_leidos') l = l.filter((c) => c.no_leidos > 0);
    if (filtro === 'espera') l = l.filter((c) => esperaDe(c));
    // Con una búsqueda o un estado elegido se mira en todos: si no, un curioso parecería no existir.
    if (filtro === 'interesados' && !busca && !estadoF) l = l.filter((c) => !apartado(c));
    if (estadoF) l = l.filter((c) => { const col = estadoDe(c); return estadoF === 'sin_lead' ? !c.es_grupo && !col : !!col && col.color === estadoF; });
    if (busca) {
      const d = busca.replace(/\D/g, '');
      l = l.filter((c) => (c.nombre || '').toLowerCase().includes(busca) || (c.lead_nombre || '').toLowerCase().includes(busca)
        || (d.length >= 3 && (c.numero || '').includes(d)) || (c.ultimo_texto || '').toLowerCase().includes(busca));
    }
    return l.sort((a, b) => (b.fijado - a.fijado) || (b.ultimo_ts - a.ultimo_ts));
  }
  function avatar(c, chico) {
    const n = nombreChat(c);
    const f = fotos.get(c.jid);
    const img = typeof f === 'string' && f ? `<img src="${f}" alt="">` : esc(c.es_grupo ? '' : iniciales(n));
    const grupo = c.es_grupo && !(typeof f === 'string' && f) ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><circle cx="16.5" cy="9" r="2.6"/><path d="M2.5 19c.4-3.6 3.1-5.6 6.5-5.6s6.1 2 6.5 5.6zM15.6 13.6c2.9-.1 5.4 1.6 5.9 5.4h-4.6c-.2-2-.6-3.8-1.3-5.4z"/></svg>' : '';
    return `<span class="wa-av${chico ? ' wa-av-s' : ''}" data-foto="${esc(c.jid)}" style="background:${colorDe(c.jid)}">${grupo || img}</span>`;
  }
  // Los del formulario y los de Instagram con número que faltan contactar. Se piden al entrar a la pestaña y cada 5 minutos.
  function cargarContactar() {
    clearTimeout(tContactar);
    pContactar = api('contactar').then((d) => { porContactar = d.leads || []; pintarLista(); }).catch(() => {});
    if (visible) tContactar = setTimeout(cargarContactar, 300000);
    return pContactar;
  }
  const sufijo = (n) => String(n || '').replace(/\D/g, '').slice(-9);
  const contactarDe = (num) => porContactar.find((p) => sufijo(p.numero) === sufijo(num)) || null;
  function haceRato(iso) {
    const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    return m < 60 ? `hace ${m || 1} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} día${Math.round(m / 1440) === 1 ? '' : 's'}`;
  }
  function contactarHtml() {
    if (filtro !== 'interesados' || busca || estadoF || !porContactar.length) return '';
    return `<div class="wa-sec">Por contactar <i>${porContactar.length}</i></div>` + porContactar.map((p) => {
      const n = p.nombre || '+' + p.numero;
      const viaje = [p.destinos, p.personas ? `${p.personas} persona${p.personas === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
      return `
      <button type="button" class="ib-item wa-item wa-pc" data-pc="${esc(p.numero)}" title="Abre el chat con el mensaje listo para mandar">
        <span class="wa-av">${esc(iniciales(n))}</span>
        <span>
          <span class="ib-item-top"><b>${esc(n)}</b><time>${esc(haceRato(p.creado_en))}</time></span>
          <span class="ib-prev"><span>${p.origen === 'instagram' ? 'Dejó su número en Instagram' : p.a_medias ? 'Dejó el formulario a medias' : 'Completó el formulario'}${viaje ? ' · ' + esc(viaje) : ''}</span></span>
        </span>
      </button>`; }).join('') + '<div class="wa-sec">Chats</div>';
  }
  function pintarLista() {
    const host = $('wa-lista'); if (!host) return;
    const l = visibles();
    const pc = contactarHtml();
    if (!l.length && pc) { host.innerHTML = pc + '<div class="ib-vacio">Todavía no hay chats.</div>'; return; }
    if (!l.length) {
      host.innerHTML = `<div class="ib-vacio">${chats.size ? 'No hay chats con ese filtro.' : est && est.conectado ? 'Trayendo los chats del WhatsApp… (la primera vez tarda unos minutos)' : 'Todavía no hay chats. Escaneá el QR para traerlos.'}</div>`;
      return;
    }
    host.innerHTML = pc + l.slice(0, 400).map((c) => {
      const col = estadoDe(c);
      // El estado va también en texto, no solo en el color (igual que en el Inbox).
      const rotulo = !col ? '' : col.espera
        ? `<span class="wa-espera-tag">${col.espera === 'todo' ? '● ' : ''}${esc(col.lbl)} · hace ${haceMin(col.desde)}</span>`
        : col.alerta && col.color === 'pedido'
        ? `<span class="ib-alerta-tag">Pedido hace ${col.horas} h sin cotizar</span>`
        : `<span class="ib-estado">${esc(col.lbl)}${col.color === 'pedido' && col.horas != null ? ` · hace ${col.horas < 1 ? 'menos de 1' : col.horas} h` : ''}</span>`;
      return `
      <button type="button" class="ib-item wa-item" data-jid="${esc(c.jid)}" aria-current="${String(c.jid === sel)}" data-noleido="${c.no_leidos > 0 ? 1 : 0}"${col ? ` data-color="${col.color}"${col.alerta ? ` data-alerta="${col.alerta}"` : ''}${col.espera ? ` data-espera="${col.espera}"` : ''} title="${esc(col.lbl)}"` : ''}>
        ${avatar(c)}
        <span>
          <span class="ib-item-top"><b>${esc(nombreChat(c))}</b><time>${esc(cuandoLista(c.ultimo_ts))}</time></span>
          <span class="ib-prev">${c.ultimo_de_mi ? tildes(c.ultimo_estado || 2) : ''}<span>${esc(c.ultimo_texto || '')}</span>${c.lead_id > 0 && !col ? '<i class="wa-tag">Lead</i>' : ''}${c.fijado ? '<svg class="wa-fij" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-label="Fijado"><path d="M14 3l7 7-3 1-4 4 1 5-2 1-4-5-5 5-1-1 5-5-5-4 1-2 5 1 4-4z"/></svg>' : ''}${c.no_leidos > 0 ? `<i class="ib-nl">${c.no_leidos}</i>` : ''}</span>
          ${rotulo ? `<span class="ib-meta wa-meta">${rotulo}</span>` : ''}
        </span>
      </button>`; }).join('');
    cargarFotos(host);
  }
  // Fotos de perfil: solo las que se ven, de a una, y cacheadas.
  let obs = null;
  function cargarFotos(host) {
    if (!('IntersectionObserver' in window)) return;
    obs = obs || new IntersectionObserver((ents) => {
      for (const e of ents) if (e.isIntersecting) { obs.unobserve(e.target); traerFoto(e.target.dataset.foto); }
    }, { root: null, rootMargin: '200px' });
    host.querySelectorAll('[data-foto]').forEach((n) => { if (!fotos.has(n.dataset.foto)) obs.observe(n); });
  }
  async function traerFoto(jid) {
    if (!jid || fotos.has(jid) || !puedeEscribir()) return;
    fotos.set(jid, null);
    try {
      const r = await fetch('/api/waweb/foto?jid=' + encodeURIComponent(jid), { headers: { 'x-crm-token': token() } });
      fotos.set(jid, r.status === 200 ? URL.createObjectURL(await r.blob()) : '');
    } catch { fotos.set(jid, ''); return; }
    const u = fotos.get(jid);
    if (u) document.querySelectorAll(`[data-foto="${CSS_ESC(jid)}"]`).forEach((n) => { n.innerHTML = `<img src="${u}" alt="">`; });
  }
  const CSS_ESC = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&'));

  // ---------- chat ----------
  async function abrir(jid, empujar) {
    if (sel !== jid) { msjs = []; hayMas = true; cita = null; archivo = null; }
    sel = jid;
    $('wa-root').dataset.abierto = '1';
    const nuevo = '#/whatsapp?c=' + encodeURIComponent(jid);
    if (location.hash !== nuevo) { if (empujar) history.pushState({ waChat: 1 }, '', nuevo); else history.replaceState(history.state, '', nuevo); }
    $('wa-lista').querySelectorAll('[data-jid]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.jid === jid)));
    pintarCabeza();
    $('wa-hilo').innerHTML = '<div class="ib-vacio">Cargando…</div>';
    pintarPie();
    cargarFup(jid);
    try {
      const d = await api(`cambios?desde=0&jid=${encodeURIComponent(jid)}`);
      if (sel !== jid) return;
      msjs = []; juntar(d.mensajes);
      hayMas = d.mensajes.length >= 60;
      for (const c of d.chats) chats.set(c.jid, c);
      pintarHilo();
      pintarLista();
      const c = chats.get(jid);
      if (c && c.no_leidos > 0) leer(jid);
    } catch (e) { $('wa-hilo').innerHTML = `<div class="ib-vacio">No se pudo abrir: ${esc(e.message)}</div>`; }
  }
  function cerrar() {
    sel = null; msjs = [];
    if ($('wa-root')) $('wa-root').dataset.abierto = '0';
    pintarCabeza(); pintarPie(); pintarFup(null);
    if ($('wa-hilo')) $('wa-hilo').innerHTML = '<div class="ib-vacio">Elegí un chat de la lista.</div>';
    pintarLista();
  }
  async function leer(jid) {
    const c = chats.get(jid);
    if (c) { c.no_leidos = 0; contarNoLeidos(); pintarLista(); }
    try { await api('leer', { body: { jid } }); } catch {}
  }
  async function masViejos() {
    if (!sel || !hayMas || !msjs.length || masViejos.yendo) return;
    masViejos.yendo = true;
    const jid = sel;
    try {
      const d = await api(`mensajes?jid=${encodeURIComponent(jid)}&antes=${msjs[0].ts}`);
      if (sel !== jid) return;
      hayMas = d.hay_mas;
      const h = $('wa-hilo'), alto = h.scrollHeight;
      juntar(d.mensajes);
      pintarHilo({ mantener: true });
      h.scrollTop = h.scrollHeight - alto + h.scrollTop;
    } catch {} finally { masViejos.yendo = false; }
  }

  // Aviso arriba del chat cuando espera a una persona, con el botón para apagarlo.
  function pintarEspera(c) {
    const n = $('wa-espera'); if (!n) return;
    const e = esperaDe(c);
    if (!e) { n.hidden = true; n.innerHTML = ''; return; }
    n.hidden = false;
    n.dataset.espera = e === 'humano' ? 'todo' : 'barra';
    n.innerHTML = `<p><b>${e === 'humano' ? 'Necesita cotización o una persona.' : 'Pidió información.'}</b> Hace ${haceMin(c.espera_desde)} que espera${c.ultimo_de_mi ? ': contestó el bot, pero falta que responda una persona' : ''}. Se apaga solo cuando le escribís.</p>
      <button type="button" class="btn btn-ghost btn-sm" id="wa-atendido">Ya no hace falta que responda una persona</button>`;
    $('wa-atendido').onclick = async (ev) => {
      const b = ev.currentTarget; b.disabled = true;
      try {
        await api('atendido', { body: { jid: c.jid } });
        const x = chats.get(c.jid); if (x) { x.espera_desde = null; x.necesita = null; }
        pintarCabeza(); pintarLista(); contarNoLeidos();
      } catch (er) { b.disabled = false; aviso(er.message, true); }
    };
  }
  function pintarCabeza() {
    const h = $('wa-head'); if (!h) return;
    const c = sel && chats.get(sel);
    pintarEspera(c);
    if (!c) { h.innerHTML = ''; fichaSiCambio(); return; }
    const col = estadoDe(c);
    const sub = (c.es_grupo ? 'Grupo' : c.numero ? '+' + c.numero : 'Número oculto por WhatsApp') + (col ? ' · ' + col.lbl : '');
    const equipo = window.crmRol !== 'cotizador';
    // Etiqueta del lead, tocable: el mismo control del Inbox.
    const cal = c.ia_calificacion || '';
    const califs = typeof IB_CALIF !== 'undefined' ? [['', 'Sin calificar'], ...IB_CALIF] : [];
    const calif = col && califs.length ? ` <span class="ib-calif-w">
        <button type="button" class="ib-chip-c ib-calif" id="wa-calif" data-c="${esc(cal)}" aria-haspopup="true" aria-expanded="false" aria-controls="wa-calif-pop" title="${c.ia_calificacion_por === 'persona' ? 'Calificación puesta por una persona' : 'Calificación de la IA'} · tocá para cambiarla">${esc(califLbl(cal))}<svg class="ib-calif-fl" width="10" height="10" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <span class="ib-calif-pop" id="wa-calif-pop" role="radiogroup" aria-label="Calificación" hidden>${califs.filter(([k]) => k !== cal).map(([k, lbl]) => `<button type="button" class="ib-chip-c" role="radio" aria-checked="false" data-c="${k}" data-calif="${k}">${lbl}</button>`).join('')}</span>
      </span>` : '';
    const lead = c.lead_id > 0 ? (window.crmRol === 'cotizador' ? `<span class="wa-tag">Lead: ${esc(c.lead_nombre || '#' + c.lead_id)}</span>` : `<button type="button" class="btn btn-ghost btn-sm" id="wa-lead">Ver lead${c.lead_nombre ? ': ' + esc(c.lead_nombre) : ''}</button>`)
      : c.es_grupo ? '' : `<button type="button" class="btn btn-ghost btn-sm" id="wa-buscar-lead" title="Busca en el CRM un lead con este número">Buscar lead</button>${equipo ? '<button type="button" class="btn btn-ghost btn-sm" id="wa-crear-lead" title="Crea un lead con el nombre y el número de este chat, para poder darle estado">+ Crear lead</button>' : ''}`;
    h.innerHTML = `<button type="button" class="btn btn-ghost btn-sm ib-volver" id="wa-volver">Chats</button>
      ${avatar(c, true)}
      <div class="ib-head-quien"><b>${esc(nombreChat(c))}${calif}</b><small>${esc(sub)}</small></div>
      <div class="wa-head-acc">${lead}${!c.es_grupo && c.numero ? `<a class="btn btn-ghost btn-sm" href="#/inbox?numero=${esc(c.numero)}" title="El mismo chat en el Inbox de Kapso (con IA, plantillas y pedidos)">Abrir en Inbox</a>` : ''}</div>`;
    const v = $('wa-volver'); if (v) v.onclick = () => { if (history.state && history.state.waChat) history.back(); else { cerrar(); history.replaceState(null, '', '#/whatsapp'); } };
    const l = $('wa-lead'); if (l) l.onclick = () => { if (typeof window.abrirDrawer === 'function') window.abrirDrawer(c.lead_id); else location.hash = '#/leads/tabla'; };
    const bl = $('wa-buscar-lead'); if (bl) bl.onclick = async () => {
      try { const r = await api('lead', { body: { jid: c.jid } }); if (r.lead_id) { aviso('Lead encontrado'); cursor = Math.max(0, cursor - 60000); poll(); } else aviso('No hay ningún lead con este número en el CRM'); }
      catch (e) { aviso(e.message, true); }
    };
    const bc = $('wa-crear-lead'); if (bc) bc.onclick = () => {
      // El formulario está en la ficha de la derecha; si la ficha no se ve (celular), se pregunta acá mismo.
      const n = $('wa-nl-nombre');
      if (n && n.offsetParent) { n.focus(); n.select(); return; }
      const nombre = prompt('Nombre del lead:', nombreSugerido(c));
      if (nombre === null) return;
      let wa = c.numero ? '+' + c.numero : '';
      if (!c.numero) { wa = prompt('WhatsApp con código de país (WhatsApp no muestra el número de este contacto; si no lo sabés, dejalo vacío):', ''); if (wa === null) return; }
      crearLead(c, nombre, wa, bc);
    };
    const cf = $('wa-calif'), pop = $('wa-calif-pop');
    if (cf && pop) {
      const cerrarPop = () => { pop.hidden = true; cf.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', fuera, true); document.removeEventListener('keydown', tecla); };
      const fuera = (e) => { if (!e.target.closest('.ib-calif-w')) cerrarPop(); };
      const tecla = (e) => { if (e.key === 'Escape') { cerrarPop(); cf.focus(); } };
      cf.addEventListener('click', () => {
        if (!pop.hidden) return cerrarPop();
        pop.hidden = false; cf.setAttribute('aria-expanded', 'true');
        document.addEventListener('click', fuera, true); document.addEventListener('keydown', tecla);
        const p = pop.querySelector('button'); if (p) p.focus();
      });
      pop.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-calif]'); if (!b) return;
        const nuevo = b.dataset.calif;
        cerrarPop();
        if (!await preguntar(`¿Cambiar la calificación de ${nombreChat(c)} de "${califLbl(cal)}" a "${califLbl(nuevo)}"? La IA ya no la va a cambiar.`)) return;
        try {
          await api('lead', { body: { jid: c.jid, accion: 'calificacion', ia_calificacion: nuevo } });
          // El sondeo pudo haber cambiado el objeto del chat mientras tanto: se toca el que está en la lista ahora.
          for (const x of new Set([c, chats.get(c.jid) || c])) { x.ia_calificacion = nuevo || null; x.ia_calificacion_por = nuevo ? 'persona' : null; }
          // La ficha y el Inbox leen el mismo lead: se les avisa el cambio sin esperar la próxima recarga.
          try { const l = leads.find((x) => x.id === c.lead_id); if (l) { l.ia_calificacion = c.ia_calificacion; l.ia_calificacion_por = c.ia_calificacion_por; } } catch {}
          pintarCabeza(); pintarLista(); contarNoLeidos();
          cursor = Math.max(0, cursor - 60000); poll();   // y se vuelve a pedir, por si venía una respuesta vieja en camino
        } catch (x) { aviso(x.message, true); }
      });
    }
    cargarFotos(h);
    fichaSiCambio();
  }

  // Nombre para el lead nuevo: el del chat, o el que puso la persona en su WhatsApp (último mensaje suyo).
  function nombreSugerido(c) {
    if (c.nombre || c.lead_nombre) return c.nombre || c.lead_nombre;
    for (let i = msjs.length - 1; i >= 0; i--) if (msjs[i].jid === c.jid && !msjs[i].de_mi && msjs[i].autor_nombre) return msjs[i].autor_nombre;
    return '';
  }
  async function crearLead(c, nombre, whatsapp, boton) {
    if (boton) boton.disabled = true;
    try {
      const r = await api('lead', { body: { jid: c.jid, accion: 'crear', nombre: String(nombre || '').trim(), whatsapp: String(whatsapp || '').trim() } });
      aviso(r.creado ? 'Lead creado' : 'Ya había un lead con este número: quedó unido al chat');
      for (const x of new Set([c, chats.get(c.jid) || c])) { x.lead_id = r.lead_id; if (nombre && !x.lead_nombre) x.lead_nombre = String(nombre).trim(); }
      if (typeof load === 'function') load();   // que Leads y la ficha ya lo tengan
      pintarCabeza(); pintarLista();
      cursor = Math.max(0, cursor - 60000); poll();
    } catch (e) { aviso(e.message, true); if (boton) boton.disabled = false; }
  }
  // Cuando llegan los mensajes, el nombre sugerido puede aparecer recién ahí.
  function rellenarNombreLead() {
    const n = $('wa-nl-nombre'), c = sel && chats.get(sel);
    if (n && c && !n.value && !n.dataset.tocado) n.value = nombreSugerido(c);
  }

  function burbuja(m, prev) {
    const c = chats.get(sel) || {};
    if (m.tipo === 'sistema') return `<div class="wa-sistema">${esc(m.texto || '')}</div>`;
    const dir = m.de_mi ? 'out' : 'in';
    const seguido = prev && prev.de_mi === m.de_mi && prev.autor_jid === m.autor_jid && m.ts - prev.ts < 300 && prev.tipo !== 'sistema';
    let autor = '';
    if (c.es_grupo && !m.de_mi && !seguido) autor = `<span class="ib-msj-autor" style="color:${colorDe(m.autor_jid || '')}">${esc(m.autor_nombre || (m.autor_jid ? '+' + m.autor_jid.split('@')[0] : ''))}</span>`;
    else if (m.de_mi && m.enviado_por === 'IA' && !seguido) autor = '<span class="ib-msj-autor">IA · bot</span>';
    else if (m.de_mi && m.enviado_por && !seguido) autor = `<span class="ib-msj-autor">${esc(m.enviado_por)} · desde el CRM</span>`;
    const citaH = m.cita_id ? `<button type="button" class="wa-cita" data-ir="${esc(m.cita_id)}"><b>${esc(m.cita_autor || '')}</b><span>${esc(m.cita_texto || '')}</span></button>` : '';
    let cuerpo = '';
    const k = esc(m.jid + '|' + m.id);
    const url = medios.get(m.jid + '|' + m.id);
    if (m.borrado) cuerpo = `<div class="wa-txt">${m.de_mi ? 'Eliminaste este mensaje' : 'Se eliminó este mensaje'}</div>`;
    else {
      if (m.tipo === 'imagen') cuerpo += `<button type="button" class="wa-img" data-media="${k}" data-ver="1">${url ? `<img src="${url}" alt="Foto">` : '<span class="wa-cargar">Ver foto</span>'}</button>`;
      else if (m.tipo === 'sticker') cuerpo += `<span class="wa-stk" data-media="${k}" data-auto="1">${url ? `<img src="${url}" alt="Sticker">` : '<span class="wa-cargar">Sticker</span>'}</span>`;
      else if (m.tipo === 'video') cuerpo += `<div class="wa-img">${url ? `<video src="${url}" controls preload="metadata"></video>` : `<button type="button" class="wa-cargar" data-media="${k}">▶ Ver video ${seg(m.media_seg)}</button>`}</div>`;
      else if (m.tipo === 'audio') cuerpo += `<div class="wa-audio">${url ? `<audio src="${url}" controls autoplay></audio>` : `<button type="button" class="wa-cargar" data-media="${k}">▶ Escuchar audio ${seg(m.media_seg)}</button>`}</div>`;
      else if (m.tipo === 'documento') cuerpo += `<button type="button" class="wa-doc" data-media="${k}" data-bajar="1"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/></svg><span>${esc(m.media_nombre || 'Documento')}</span></button>`;
      else if (m.tipo === 'ubicacion') cuerpo += `<a class="wa-doc" href="https://maps.google.com/?q=${encodeURIComponent(m.media_nombre || '')}" target="_blank" rel="noopener">📍 <span>${esc(m.texto || 'Ver ubicación')}</span></a>`;
      if (m.texto && m.tipo !== 'ubicacion') cuerpo += `<div class="wa-txt">${m.tipo === 'contacto' ? '👤 ' : ''}${formato(m.texto)}</div>`;
    }
    let reac = '';
    try { const r = m.reacciones ? Object.values(JSON.parse(m.reacciones)) : []; if (r.length) reac = `<span class="wa-reac">${[...new Set(r)].map(esc).join('')}${r.length > 1 ? `<small>${r.length}</small>` : ''}</span>`; } catch {}
    const pie = `<span class="ib-msj-pie">${m.editado ? 'Editado · ' : ''}${hora(m.ts)}${m.de_mi ? ' ' + tildes(m.estado || 1) : ''}</span>`;
    const resp = !m.borrado && puedeEscribir() ? `<button type="button" class="wa-resp" data-citar="${esc(m.id)}">Responder</button>` : '';
    return `<div class="ib-msj wa-msj" id="wam-${esc(m.id)}" data-dir="${dir}" data-tipo="${esc(m.tipo)}" data-borrado="${m.borrado ? 1 : 0}" data-reac="${reac ? 1 : 0}"${seguido ? ' style="margin-top:-1px"' : ''}>${autor}${citaH}${cuerpo}${pie}${reac}${resp}</div>`;
  }

  function pintarHilo(o = {}) {
    const h = $('wa-hilo'); if (!h || !sel) return;
    const abajo = h.scrollHeight - h.scrollTop - h.clientHeight < 80;
    if (!msjs.length) { h.innerHTML = '<div class="ib-vacio">No hay mensajes guardados de este chat todavía.</div>'; return; }
    let html = hayMas ? '<div class="wa-mas"><button type="button" class="wa-cargar" data-mas="1">Ver mensajes anteriores</button></div>' : '';
    let dia = '', prev = null;
    for (const m of msjs) {
      const d = etiquetaDia(m.ts);
      if (d !== dia) { html += `<div class="ib-dia">${esc(d)}</div>`; dia = d; prev = null; }
      html += burbuja(m, prev);
      prev = m;
    }
    h.innerHTML = html;
    rellenarNombreLead();
    h.querySelectorAll('[data-auto]').forEach((n) => cargarMedia(n.dataset.media, n));
    if (!o.mantener || abajo) h.scrollTop = h.scrollHeight;
  }

  async function cargarMedia(k, nodo, accion) {
    const [jid, id] = k.split('|');
    let url = medios.get(k);
    if (!url) {
      if (nodo) nodo.querySelectorAll('.wa-cargar').forEach((x) => { x.textContent = 'Cargando…'; });
      try {
        const r = await fetch(`/api/waweb/media?jid=${encodeURIComponent(jid)}&id=${encodeURIComponent(id)}`, { headers: { 'x-crm-token': token() } });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'no se pudo bajar');
        url = URL.createObjectURL(await r.blob());
        medios.set(k, url);
      } catch (e) {
        if (nodo) nodo.querySelectorAll('.wa-cargar').forEach((x) => { x.textContent = 'No se pudo cargar'; });
        aviso('Archivo: ' + e.message, true);
        return;
      }
    }
    const m = msjs.find((x) => x.jid === jid && x.id === id);
    if (accion === 'bajar') { const a = document.createElement('a'); a.href = url; a.download = (m && m.media_nombre) || 'archivo'; a.click(); return; }
    const n = $('wam-' + id);
    if (n && m) { const tmp = document.createElement('div'); tmp.innerHTML = burbuja(m, null); n.replaceWith(tmp.firstElementChild); }
  }

  function clicHilo(e) {
    const ir = e.target.closest('[data-ir]');
    if (ir) {
      const n = $('wam-' + ir.dataset.ir);
      if (n) { n.scrollIntoView({ block: 'center', behavior: 'smooth' }); n.classList.add('wa-salto'); setTimeout(() => n.classList.remove('wa-salto'), 1400); }
      else aviso('Ese mensaje es más viejo: subí en el chat para encontrarlo');
      return;
    }
    if (e.target.closest('[data-mas]')) { masViejos(); return; }
    const ci = e.target.closest('[data-citar]');
    if (ci) { cita = msjs.find((m) => m.id === ci.dataset.citar) || null; pintarPie(); const t = $('wa-txt'); if (t) t.focus(); return; }
    const md = e.target.closest('[data-media]');
    if (md) {
      const url = medios.get(md.dataset.media);
      if (url && md.dataset.ver) { verGrande(url); return; }
      cargarMedia(md.dataset.media, md, md.dataset.bajar ? 'bajar' : null);
    }
  }
  function verGrande(url) {
    const d = document.createElement('div');
    d.className = 'wa-visor'; d.innerHTML = `<img src="${url}" alt="">`;
    d.onclick = () => d.remove();
    document.addEventListener('keydown', function f(ev) { if (ev.key === 'Escape') { d.remove(); document.removeEventListener('keydown', f); } });
    document.body.appendChild(d);
  }


  // ---------- barra lateral: ficha del lead, pedidos y "Analizar chat" (la misma del Inbox) ----------
  // Usa las piezas del Inbox del panel (ibColorDe, ibDatosViaje, wrBloque, ibPintarPedidoForm…); el análisis
  // va a /api/waweb/radar porque lee los mensajes del QR. Al chat se lo nombra 'qr:<jid>'.
  let fichaClave = null, fichaLead = null, fichaJid = null, fichaPedidos = [], ctActivo = true;
  const panelApi = (ruta, opt) => window.api(ruta, opt);
  const radarUrl = (jid, accion) => '/api/waweb/radar?jid=' + encodeURIComponent(jid) + (accion ? '&accion=' + accion : '');
  function fichaSiCambio() {
    const c = sel && chats.get(sel);
    const clave = c && !c.es_grupo ? c.jid + ':' + (c.lead_id > 0 ? c.lead_id : 0) : '';
    if (clave === fichaClave) return;
    fichaClave = clave;
    cargarFicha();
  }
  async function cargarFicha() {
    const box = $('wa-ficha'); if (!box) return;
    const f = $('wa-pedido'); if (f && f.dataset.jid !== sel) f.hidden = true;
    const c = sel && chats.get(sel);
    fichaLead = null; fichaJid = c ? c.jid : null; fichaPedidos = [];
    if (!c) { box.innerHTML = ''; return; }
    if (c.es_grupo) { box.innerHTML = '<h3>Grupo</h3><p>Los grupos no tienen lead.</p>'; return; }
    if (!(c.lead_id > 0)) {
      if (window.crmRol === 'cotizador') { box.innerHTML = '<h3>Lead</h3><p>Este chat todavía no tiene lead.</p>'; return; }
      box.innerHTML = `<h3>Lead</h3><p>Este chat todavía no tiene lead. Crealo para darle estado, pedir cotización y analizar el chat.</p>
        <form class="wa-nl" id="wa-nl">
          <label>Nombre<input id="wa-nl-nombre" autocomplete="off" maxlength="120" value="${esc(nombreSugerido(c))}" placeholder="Nombre del cliente"></label>
          <label>WhatsApp<input id="wa-nl-wa" type="tel" inputmode="tel" autocomplete="off" value="${c.numero ? '+' + esc(c.numero) : ''}" placeholder="+51 984 000 000"${c.numero ? ' readonly' : ''}></label>
          ${c.numero ? '' : '<p class="hint">WhatsApp no muestra el número de este contacto (escribió desde su usuario). Si te lo pasó, ponelo; si no, el lead se crea igual sin número.</p>'}
          <button type="submit" class="btn btn-primary btn-sm" id="wa-nl-ok">+ Crear lead</button>
        </form>`;
      $('wa-nl-nombre').addEventListener('input', (e) => { e.target.dataset.tocado = '1'; });
      $('wa-nl').addEventListener('submit', (e) => { e.preventDefault(); crearLead(c, $('wa-nl-nombre').value, $('wa-nl-wa').value, $('wa-nl-ok')); });
      return;
    }
    box.innerHTML = '<div class="hint">Cargando…</div>';
    const jid = c.jid;
    try {
      const r = await panelApi(radarUrl(jid, 'ficha'), { method: 'POST', body: '{}' });
      if (fichaJid !== jid) return;
      fichaLead = r.lead;
    } catch (e) { if (fichaJid === jid) box.innerHTML = `<div class="hint">No se pudo cargar la ficha: ${esc(e.message)}</div>`; return; }
    pintarFicha();
    cargarPedidos();
  }
  function pintarFicha() {
    const box = $('wa-ficha'), l = fichaLead, c = fichaJid && chats.get(fichaJid);
    if (!box || !c) return;
    if (!l) { box.innerHTML = '<h3>Lead</h3><p>No se encontró el lead de este chat.</p>'; return; }
    const etapa = typeof ETAPAS !== 'undefined' ? (ETAPAS.find((e) => e.key === l.etapa) || { label: l.etapa || '—' }).label : l.etapa;
    const { itTxt, fecha, diasTot } = ibDatosViaje(l);
    let col = { color: '', lbl: '' };
    try { col = ibColorDe({ ...(leads.find((x) => x.id === l.id) || {}), ...l }); } catch {}
    const grande = (k, v, cls = '') => `<div class="${cls}"><span>${k}</span>${v || v === 0 ? `<b${cls.includes('ib-ancho') && itTxt ? ' class="ib-itin"' : ''}>${esc(String(v))}</b>` : '<b class="ib-vacio-dato">—</b>'}</div>`;
    const chico = (k, v) => v || v === 0 ? `<dt>${k}</dt><dd>${esc(String(v))}</dd>` : '';
    const orig = typeof IB_ORIGEN_LBL !== 'undefined' ? IB_ORIGEN_LBL[l.ia_origen] || l.ia_origen : l.ia_origen;
    const flecha = '<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    box.innerHTML = `
      <div class="ib-ficha-cab" data-color="${esc(col.color)}"><h3>Lead</h3>${col.lbl ? `<span class="ib-estado">${esc(col.lbl)}</span>` : ''}${l.score ? `<span class="ib-score" title="Calificación del lead">${esc(String(l.score))}<small>/10</small></span>` : ''}</div>
      <div class="ib-clave">
        ${grande(itTxt ? 'Itinerario' : 'Destinos', itTxt || l.destinos, 'ib-ancho')}
        ${grande('Fecha', fecha)}${grande('Días', diasTot)}
        ${grande('Personas', l.personas)}${grande('País', l.pais)}
        ${grande('Pasajes', l.pasajes, 'ib-ancho')}
      </div>
      <dl class="ib-chicos">
        ${chico('Etapa', etapa)}${chico('Origen', orig)}${chico('WhatsApp', l.whatsapp)}
        ${chico('Código web', l.codigo_web)}${chico('Mail', l.email)}${chico('Presupuesto', l.presupuesto_pp)}
        ${chico('Residencia', l.residencia)}${chico('Ocasión', l.ocasion)}
      </dl>
      <div id="wa-pedidos"></div>
      <div class="ib-ficha-acc"><button type="button" class="btn btn-primary btn-sm" id="wa-nuevo-pedido" title="Arma la cotización en Cotizaciones con lo que dice el chat"${ctActivo ? '' : ' hidden'}>Nuevo pedido</button><button type="button" class="btn btn-ghost btn-sm" id="wa-abrir-lead">Abrir panel lateral</button>${l.manychat_id && typeof MANYCHAT_CHAT === 'function' ? `<a class="btn btn-ghost btn-sm" href="${esc(MANYCHAT_CHAT(l.manychat_id))}" target="_blank" rel="noopener">Abrir chat en ManyChat</a>` : ''}</div>
      <div id="wa-wr" style="margin-top:8px"></div>
      ${l.ia_resumen ? `<details class="ib-desp"><summary>${flecha}Resumen de la IA</summary><p>${esc(l.ia_resumen)}</p></details>` : ''}`;
    $('wa-nuevo-pedido').onclick = nuevoPedido;
    $('wa-abrir-lead').onclick = () => {
      if (window.crmRol === 'cotizador') return alert('La ficha completa del lead la ve el equipo. Los datos del viaje están en el pedido.');
      if (typeof window.abrirDrawer === 'function') window.abrirDrawer(l.id); else location.hash = '#/leads/tabla';
    };
    pintarPedidos();
    wrBloque('qr:' + c.jid, l.id, null, $('wa-wr'), String(c.ultimo_ts || ''));
  }
  async function cargarPedidos() {
    const l = fichaLead, jid = fichaJid; if (!l) return;
    try { const r = await panelApi('/api/ct/pedidos?lead=' + l.id); if (fichaJid !== jid) return; fichaPedidos = r.pedidos || []; ctActivo = true; }
    catch (e) { if (e.message === 'unauthorized') return; fichaPedidos = []; ctActivo = false; }
    pintarPedidos();
  }
  function pintarPedidos() {
    const box = $('wa-pedidos'), b = $('wa-nuevo-pedido');
    if (b) b.hidden = !ctActivo;
    if (!box) return;
    const est = typeof IB_PEDIDO_ESTADO !== 'undefined' ? IB_PEDIDO_ESTADO : {};
    box.innerHTML = fichaPedidos.map((p) => `<a class="ib-ped-chip" data-estado="${esc(p.estado)}" href="#/cotizaciones/pedido/${p.id}" title="Abrir el pedido en Cotizaciones">
      <b>Pedido #${p.id}</b> · ${esc(est[p.estado] || p.estado)}${p.fecha_tentativa ? ' · fecha tentativa' : ''}
      <small>hace ${esc(ibHace(p.estado_desde))}${p.total_venta_cent ? ' · US$ ' + (p.total_venta_cent / 100).toLocaleString('es-PE', { maximumFractionDigits: 0 }) : ''}</small></a>`).join('');
  }
  // Lo mismo que hace el Inbox antes del pedido: si hay mensajes nuevos se analiza el chat y los cambios pasan al lead.
  async function analisisParaPedido(jid) {
    const id = 'qr:' + jid, c = chats.get(jid) || {}, clave = String(c.ultimo_ts || '');
    let d = await panelApi(radarUrl(jid));
    const habla = msjs.some((m) => m.jid === jid && !m.de_mi) || (!!c.ultimo_ts && !c.ultimo_de_mi);
    let aviso = '';
    // Sin chat, sale del formulario y del reporte de Instagram.
    if ((habla || window.crmRol !== 'cotizador') && (!d.reporte || d.viejo)) {
      try { d = await panelApi(radarUrl(jid), { method: 'POST', body: '{}' }); }
      catch (e) { if (e.message === 'unauthorized' || (habla && !d.reporte)) throw e; aviso = !habla ? wrSinFicha(e) : 'No se pudo analizar los mensajes nuevos (' + e.message + '): sale con el análisis anterior.'; }
    }
    let dt = d.reporte && d.reporte.datos;
    const aplicables = dt ? (dt.cambios || []).filter((x) => WR_APLICABLES.includes(x.dato)) : [];
    if (aplicables.length && !d.reporte.aplicado_en && fichaLead) {
      const r = await panelApi(radarUrl(jid, 'aplicar'), { method: 'POST', body: '{}' });
      Object.assign(fichaLead, r.campos || {});
      try { const enLista = leads.find((x) => x.id === fichaLead.id); if (enLista) Object.assign(enLista, r.campos || {}); } catch {}
      d = await panelApi(radarUrl(jid));
      dt = d.reporte && d.reporte.datos;
      aviso += (aviso ? ' ' : '') + 'Ficha ajustada con el chat: ' + aplicables.map((x) => `${(WR_DATO[x.dato] || x.dato).toLowerCase()} ${x.antes} → ${x.ahora}`).join(', ') + '.';
    }
    wrCache[id] = { clave, d };
    if ($('wa-wr') && fichaJid === jid) wrPintar(id, fichaLead && fichaLead.id, $('wa-wr'), d, clave);
    if (!dt) return { an: null, aviso: aviso || (habla ? '' : 'La persona todavía no escribió: se precarga con lo que tiene la ficha.') };
    if (dt.origen === 'ficha') aviso = [aviso, wrDeFicha(dt)].filter(Boolean).join(' ');
    return { an: dt, aviso };
  }
  // "Nuevo pedido": abre el Pre-pedido (día por día) con este chat a la izquierda, precargado con el análisis del chat.
  async function nuevoPedido() {
    const jid = fichaJid, lead = fichaLead;
    if (!jid || !lead) return;
    const f = $('wa-pedido'); if (f) f.hidden = true;
    const c0 = chats.get(jid) || {};
    const cargando = (async () => {
      let an = null, aviso = '';
      try { ({ an, aviso } = await analisisParaPedido(jid)); }
      catch (e) { if (e.message === 'unauthorized') throw e; aviso = 'No se pudo leer el chat (' + e.message + '): se precarga con lo que tiene la ficha.'; }
      await cargarPedidos();
      const ya = fichaJid === jid ? fichaPedidos.find((p) => !['cerrada', 'perdida'].includes(p.estado)) : null;
      if (fichaJid === jid) pintarFicha();
      return { datos: ibPrecargaPedido(fichaJid === jid && fichaLead ? fichaLead : lead, an),
        aviso: [aviso, ya ? `Ya hay un pedido abierto (#${ya.id}). Si creás otro, queda aparte.` : ''].filter(Boolean).join(' ') };
    })();
    window.prePedido.abrir({ cargando, cargandoTxt: c0.ultimo_ts ? 'Leyendo el chat…' : 'Leyendo el formulario y el reporte de Instagram…',
      chat: { nodo: $('wa-hilo'), titulo: lead.nombre || c0.nombre || '' },
      extra: { origen: 'inbox', lead_id: lead.id, conversacion_id: null },
      onListo: async (r) => { await cargarPedidos(); if (r && r.id) location.hash = '#/cotizaciones/pedido/' + r.id; } });
  }
  async function crearPedido(e) {
    e.preventDefault();
    const f = $('wa-pedido'), ok = $('wa-np-ok'), res = $('wa-np-res'), lead = fichaLead;
    ibNpRaiz = f;
    if (!lead || f.dataset.jid !== fichaJid || !ibNpValidar()) return;
    const v = ibNpLeer();
    ok.disabled = true; res.textContent = 'Creando y armando el borrador…';
    let usuario = ''; try { usuario = localStorage.getItem('ct_usuario') || ''; } catch {}
    try {
      const r = await panelApi('/api/ct/pedidos', { method: 'POST', headers: { 'x-crm-usuario': encodeURIComponent(usuario) },
        body: JSON.stringify({ ...v, servicios: [], origen: 'inbox', lead_id: lead.id, conversacion_id: null }) });
      f.hidden = true;
      if (typeof toast === 'function') toast('Pedido creado: borrador armado', { tipo: 'ok', ms: 5000 });
      await cargarPedidos();
      if (r && r.id) location.hash = '#/cotizaciones/pedido/' + r.id;
    } catch (err) {
      if (err.message === 'unauthorized') return;
      res.textContent = 'No se pudo crear: ' + err.message;
      ok.disabled = false;
    }
  }
  // Lo llama el panel después de "Analizar chat" / "Actualizar el lead": la ficha muestra lo nuevo.
  async function trasAnalisis(jid, d, campos) {
    if (jid !== fichaJid || !fichaLead) return;
    try { const r = await panelApi(radarUrl(jid, 'ficha'), { method: 'POST', body: '{}' }); if (fichaJid === jid && r.lead) fichaLead = r.lead; } catch {}
    pintarFicha();
    const f = $('wa-pedido');
    if (f && !f.hidden && f.dataset.jid === jid && campos) { ibNpRaiz = f; ibPintarPedidoForm(ibPrecargaPedido(fichaLead, d.reporte && d.reporte.datos)); ibNpRaiz = f; ibNpValidar(); }
  }

  // ---------- seguimiento automático de la cotización (23 h) ----------
  // Un renglón arriba de la caja, solo si hay uno programado en este chat.
  function pintarFup(f) {
    const d = $('wa-fup'); if (!d) return;
    d.hidden = !f;
    if (!f) { d.innerHTML = ''; return; }
    d.innerHTML = `<span>Seguimiento automático: ${esc(window.fechaHoraPeru ? window.fechaHoraPeru(f.vence) : f.vence)}</span><button type="button" id="wa-fup-no">No mandarlo</button>`;
    $('wa-fup-no').onclick = async () => {
      const jid = sel;
      try { await api('fup', { body: { jid } }); if (sel === jid) pintarFup(null); aviso('Listo: no se manda'); } catch (e) { aviso(e.message, true); }
    };
  }
  async function cargarFup(jid) {
    pintarFup(null);
    try { const r = await api('fup?jid=' + encodeURIComponent(jid)); if (sel === jid) pintarFup(r.fup); } catch { /* el chat anda igual */ }
  }

  // ---------- escribir ----------
  let archivo = null;   // { nombre, mime, base64, tam }
  let pieEscribible = null;   // lo que mostraba el pie la última vez: así el chequeo de estado (cada 15 s) no lo repinta si no cambió
  function pintarPie() {
    const p = $('wa-pie'); if (!p) return;
    pieEscribible = sel ? puedeEscribir() : null;
    if (!sel) { p.innerHTML = ''; return; }
    if (!puedeEscribir()) {
      p.innerHTML = `<div class="wa-off">WhatsApp por QR desconectado: no se puede escribir desde acá. ${chats.get(sel) && chats.get(sel).numero ? `<a href="#/inbox?numero=${esc(chats.get(sel).numero)}">Escribile desde el Inbox (respaldo)</a>.` : ''}</div>`;
      return;
    }
    const viejo = $('wa-txt');
    const borrador = viejo ? viejo.value : '';
    // Si estaba escribiendo, el foco y el cursor vuelven a la caja nueva (antes se perdían cada vez que se repintaba).
    const foco = !!(viejo && document.activeElement === viejo);
    const ini = viejo ? viejo.selectionStart : 0, fin = viejo ? viejo.selectionEnd : 0;
    p.innerHTML = `
      <div class="wa-citando" ${cita ? '' : 'hidden'}>${cita ? `<div class="wa-cita"><b>${cita.de_mi ? 'Tú' : esc(cita.autor_nombre || nombreChat(chats.get(sel) || {}))}</b><span>${esc(cita.texto || '(' + cita.tipo + ')')}</span></div><button type="button" class="wa-x" id="wa-sin-cita" aria-label="No responder a ese mensaje">×</button>` : ''}</div>
      <div class="wa-archivo" ${archivo ? '' : 'hidden'}>${archivo ? `📎 <span>${esc(archivo.nombre)} · ${(archivo.tam / 1048576).toFixed(1)} MB</span><button type="button" class="wa-x" id="wa-sin-archivo" aria-label="Sacar el archivo">×</button>` : ''}</div>
      <form class="ib-comp" id="wa-form">
        <button type="button" class="wa-adj" id="wa-adj" aria-label="Adjuntar foto o archivo" title="Adjuntar foto o archivo (hasta 16 MB)"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7L10 17.7a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/></svg></button>
        <input type="file" id="wa-file" hidden>
        <textarea id="wa-txt" rows="1" placeholder="${archivo ? 'Agregá un comentario (opcional)' : 'Escribí un mensaje'}" aria-label="Mensaje"></textarea>
        <button type="submit" class="ib-send" id="wa-send" aria-label="Enviar"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4l17.4-7.5c.8-.4.8-1.5 0-1.9L3.4 3.6c-.7-.3-1.4.2-1.4.9L2 9.1c0 .5.4.9.9 1l12.1 1.9-12.1 1.9c-.5.1-.9.5-.9 1l.1 4.6c0 .7.7 1.2 1.3.9z"/></svg></button>
      </form>`;
    const t = $('wa-txt');
    t.value = borrador;
    if (foco) { t.focus(); try { t.setSelectionRange(ini, fin); } catch {} }
    const crecer = () => { t.style.height = 'auto'; t.style.height = Math.min(160, t.scrollHeight) + 'px'; };
    crecer();
    t.addEventListener('input', crecer);
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(pointer:fine)').matches) { e.preventDefault(); enviar(); } });
    $('wa-form').addEventListener('submit', (e) => { e.preventDefault(); enviar(); });
    $('wa-adj').onclick = () => $('wa-file').click();
    $('wa-file').onchange = (e) => { const f = e.target.files[0]; if (f) elegirArchivo(f); };
    const sc = $('wa-sin-cita'); if (sc) sc.onclick = () => { cita = null; pintarPie(); };
    const sa = $('wa-sin-archivo'); if (sa) sa.onclick = () => { archivo = null; pintarPie(); };
    // Pegar una captura o arrastrar un archivo al chat también adjunta.
    t.addEventListener('paste', (e) => { const f = [...(e.clipboardData && e.clipboardData.files || [])][0]; if (f) { e.preventDefault(); elegirArchivo(f); } });
  }
  function elegirArchivo(f) {
    if (f.size > 16 * 1048576) { aviso('El archivo pasa los 16 MB', true); return; }
    const lector = new FileReader();
    lector.onload = () => { archivo = { nombre: f.name || 'archivo', mime: f.type || 'application/octet-stream', base64: String(lector.result).split(',')[1] || '', tam: f.size }; pintarPie(); $('wa-txt') && $('wa-txt').focus(); };
    lector.readAsDataURL(f);
  }
  let mandando = false;
  async function enviar() {
    const t = $('wa-txt'); if (!t || !sel || mandando) return;
    const texto = t.value.trim();
    if (!texto && !archivo) return;
    mandando = true;
    $('wa-send').disabled = true;
    const jid = sel, citaId = cita ? cita.id : null, arch = archivo;
    // Se ve al toque, con el relojito; cuando el puente responde pasa a una tilde.
    const tmp = { jid, id: 'tmp-' + Date.now(), de_mi: 1, ts: Math.floor(Date.now() / 1000), tipo: arch ? (/^image\//.test(arch.mime) ? 'imagen' : 'documento') : 'texto', texto: texto || null, media_nombre: arch ? arch.nombre : null, estado: 1, enviado_por: usuario() || null, cita_id: citaId, cita_texto: cita ? cita.texto : null, cita_autor: cita ? (cita.de_mi ? 'Tú' : cita.autor_nombre) : null };
    juntar([tmp]); pintarHilo();
    t.value = ''; cita = null; archivo = null; pintarPie();
    { const t2 = $('wa-txt'); if (t2) t2.focus(); }
    try {
      const r = await api('enviar', { body: { jid, texto, cita_id: citaId, archivo: arch ? { nombre: arch.nombre, mime: arch.mime, base64: arch.base64 } : null } });
      msjs = msjs.filter((m) => m.id !== tmp.id);
      if (/vercel\.app\//.test(texto)) setTimeout(() => cargarFup(jid), 800);
      if (r.mensaje && sel === jid) juntar([{ ...r.mensaje, enviado_por: tmp.enviado_por }]);
      const cj = chats.get(jid);
      if (cj && contactarDe(cj.numero)) { porContactar = porContactar.filter((p) => sufijo(p.numero) !== sufijo(cj.numero)); pintarLista(); }
      if (sel === jid) pintarHilo();
    } catch (e) {
      msjs = msjs.filter((m) => m.id !== tmp.id);
      if (sel === jid) { pintarHilo(); const t2 = $('wa-txt'); if (t2 && !t2.value) t2.value = texto; }
      aviso('No se mandó: ' + e.message, true);
    } finally {
      mandando = false;
      const b = $('wa-send'); if (b) b.disabled = false;
    }
  }

  // ---------- entrada desde el panel ----------
  function leerHash() {
    const i = location.hash.indexOf('?');
    const q = new URLSearchParams(i < 0 ? '' : location.hash.slice(i + 1));
    return q.get('c') || null;
  }
  // #/whatsapp?numero=<n>: lo usa el botón "Abrir WhatsApp" de un lead.
  // &texto=<mensaje>: lo deja escrito en la caja sin mandarlo (lo usa "Mandar por WhatsApp" de la propuesta).
  function textoDelHash() {
    const i = location.hash.indexOf('?');
    const q = new URLSearchParams(i < 0 ? '' : location.hash.slice(i + 1));
    return String(q.get('texto') || '').slice(0, 4000) || null;
  }
  function numeroDelHash() {
    const i = location.hash.indexOf('?');
    const q = new URLSearchParams(i < 0 ? '' : location.hash.slice(i + 1));
    const d = String(q.get('numero') || '').replace(/\D/g, '').slice(0, 15);
    return d.length >= 8 ? d : null;
  }
  async function abrirNumero(num, texto) {
    history.replaceState(history.state, '', '#/whatsapp');   // el número se resuelve una sola vez
    await pContactar;
    const pend = texto ? { mensaje: texto } : contactarDe(num);
    // El mensaje sugerido queda en la caja, sin mandar: se puede cambiar antes de tocar Enviar.
    const precargar = () => { const t = $('wa-txt'); if (pend && t) { t.value = pend.mensaje; t.dispatchEvent(new Event('input')); t.focus(); t.setSelectionRange(t.value.length, t.value.length); } };
    const ya = [...chats.values()].find((c) => !c.es_grupo && c.numero && sufijo(c.numero) === sufijo(num));
    if (ya) { const p = abrir(ya.jid, true); precargar(); return p; }
    if (sel) cerrar();
    $('wa-hilo').innerHTML = `<div class="ib-vacio">Buscando el chat de +${esc(num)}…</div>`;
    try {
      const r = await api('chat', { body: { numero: num } });
      chats.set(r.chat.jid, r.chat);
      const p = abrir(r.chat.jid, true); precargar();
      await p;
    } catch (e) {
      const motivo = e.status === 404 ? `+${num} no tiene WhatsApp.` : `No se pudo abrir el chat de +${num}: ${e.message}.`;
      $('wa-hilo').innerHTML = `<div class="ib-vacio">${esc(motivo)} <a href="https://wa.me/${esc(num)}${pend ? '?text=' + encodeURIComponent(pend.mensaje) : ''}" target="_blank" rel="noopener">Abrirlo en WhatsApp, fuera del CRM</a></div>`;
    }
  }
  function mostrar() {
    armar();
    if (!visible) ponerFiltro('interesados');   // al entrar siempre arranca en Interesados
    visible = true;
    $('wa-banda').hidden = false;
    cargarContactar();
    // Los chats ya pueden estar cargados (el contador de la pestaña los trae de fondo): se pintan al armar.
    if (chats.size) { pintarLista(); contarNoLeidos(); }
    const jid = leerHash(), num = jid ? null : numeroDelHash();
    if (num) abrirNumero(num, textoDelHash());
    else if (jid && jid !== sel) abrir(jid, false);
    else if (!jid && sel) cerrar();
    cargarEstado();
    clearTimeout(tPoll); poll();
  }
  function ocultar() { visible = false; clearTimeout(tEstado); clearTimeout(tContactar); const tb = $('wa-banda'); if (tb) tb.hidden = true; }
  window.addEventListener('popstate', () => { if (visible && !leerHash() && sel) cerrar(); });
  document.addEventListener('visibilitychange', () => { if (visible && document.visibilityState === 'visible') { clearTimeout(tPoll); poll(); } });

  // Contador de no leídos en la pestaña aunque se esté en otra sección (cada 20 s, solo si hay sesión).
  // La pestaña aparece solo en el CRM que tiene el puente configurado (Luna Llena).
  async function arrancarFondo() {
    if (!token() || arrancarFondo.hecho) return;
    arrancarFondo.hecho = true;
    try { est = await api('estado'); } catch { return; }
    if (est.motivo === 'sin_secreto') return;
    const b = document.querySelector('#ib-tabs [data-ib="whatsapp"]');
    if (b) b.hidden = false;
    window.wa.activa = true;   // el panel muestra "Abrir WhatsApp" en los leads
    if (document.querySelector('#lead-body table') && typeof window.render === 'function') window.render();
    if (!tPoll && !visible) tPoll = setTimeout(poll, 1000);
  }
  window.wa = { mostrar, ocultar, arrancarFondo, trasAnalisis };
})();
