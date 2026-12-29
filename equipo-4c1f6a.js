/* Equipo (#/equipo): el chat interno. Canales, directos, hilos y menciones. Habla solo con /api/chat/*.
   Rutas: #/equipo (lista), #/equipo/<canal>, #/equipo/<canal>/h/<mensaje> (hilo abierto).
   Los mensajes van en fila plana, sin burbuja: la burbuja ya significa "cliente" en WhatsApp e Inbox.
   La sección aparece solo si el servidor dice que el chat está activado (secret CHAT_ACTIVO + migración 075). */
(function () {
  'use strict';
  const R = () => document.getElementById('view-equipo');
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const token = () => { try { return localStorage.getItem('crm_token') || ''; } catch { return ''; } };
  const sinAcentos = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const tactil = () => !!(window.matchMedia && matchMedia('(hover:none)').matches);
  const angosto = () => !!(window.matchMedia && matchMedia('(max-width:760px)').matches);
  const aviso = (t, error) => (window.toast ? window.toast(t, error ? { tipo: 'error' } : {}) : console.log(t));

  // ---------- quién soy: un solo nombre para todo el CRM ----------
  // Antes había dos (ct_usuario en Cotizaciones, op_usuario en Operación). Ahora manda crm_usuario y los
  // otros dos se mantienen iguales, así las secciones que ya existían siguen leyendo lo de siempre.
  const soy = {
    nombre() {
      try {
        let n = localStorage.getItem('crm_usuario');
        if (!n) { n = localStorage.getItem('op_usuario') || localStorage.getItem('ct_usuario') || ''; if (n) soy.poner(n); }
        return n || '';
      } catch { return ''; }
    },
    poner(n) {
      n = String(n || '').trim().slice(0, 40);
      if (!n) return;
      let antes = ''; try { antes = localStorage.getItem('crm_usuario') || ''; } catch {}
      try { localStorage.setItem('crm_usuario', n); localStorage.setItem('ct_usuario', n); localStorage.setItem('op_usuario', n); } catch {}
      if (n !== antes) document.dispatchEvent(new CustomEvent('crm:usuario'));   // usuario-4c1f6a.js: el botón del menú y los avisos
    },
  };
  window.crmSoy = soy;

  async function api(r, opt = {}) {
    const res = await fetch('/api/chat/' + r, {
      method: opt.method || (opt.body ? 'POST' : 'GET'),
      headers: { 'x-crm-token': token(), 'x-crm-usuario': encodeURIComponent(soy.nombre()), ...(opt.body ? { 'content-type': 'application/json' } : {}) },
      body: opt.body ? JSON.stringify(opt.body) : undefined,
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(d.error || 'No se pudo (' + res.status + ')'); e.status = res.status; e.datos = d; throw e; }
    return d;
  }

  // ---------- estado ----------
  let activo = false, arrancado = false, visible = false;
  let yo = null, rol = null, puedePersonas = false, elegir = null;   // elegir = { personas, puede_sumar } si falta decir quién soy
  let personas = [], canales = [], rev = null;
  let sel = null, hiloId = null;            // canal e hilo abiertos (ids)
  let msjs = [], hayMas = false;            // mensajes del canal abierto
  let hilo = null;                          // { raiz, respuestas } del hilo abierto
  let leidoAlAbrir = 0;                     // para la raya de "Nuevos"
  let cargandoCanal = false, cargandoHilo = false;
  let cola = [];                            // mensajes que todavía no confirmó el servidor
  let editando = null, menuDe = null, borrarDe = null;
  let fallos = 0, tPoll = null, sincronizando = false;
  let ruta = { canal: null, hilo: null };
  let sug = null;                           // autocompletar de @: { en, desde, lista, i }
  const borradores = new Map();             // texto a medio escribir por canal / hilo
  let tmpId = 0;

  const canalSel = () => canales.find((c) => c.id === sel) || null;
  const persona = (id) => personas.find((p) => p.id === id);
  const ROLES_DE = { equipo: ['admin', 'cliente'], cotizador: ['cotizador'], operativo: ['operativo'] };
  const GRUPO_TXT = { equipo: 'equipo', cotizador: 'cotizador', operativo: 'guía o chofer' };
  const veCanal = (c, p) => (c.tipo === 'directo' ? p.id === c.con_id || (yo && p.id === yo.id) : (ROLES_DE[p.grupo] || []).some((r) => (c.roles || []).includes(r)));
  const esEquipo = () => rol === 'admin' || rol === 'cliente';
  const QUIEN_ENTRA = { admin: 'equipo', cliente: 'equipo', cotizador: 'cotizador', operativo: 'guías y choferes' };
  const quienesTxt = (c) => [...new Set((c.roles || []).map((r) => QUIEN_ENTRA[r]).filter(Boolean))].join(', ');

  // ---------- fechas ----------
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const fecha = (s) => new Date(String(s || '').replace(' ', 'T') + 'Z');
  const hora = (s) => fecha(s).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false });
  const mismoDia = (a, b) => a.toDateString() === b.toDateString();
  function etiquetaDia(s) {
    const d = fecha(s), hoy = new Date(), ayer = new Date(Date.now() - 864e5);
    if (mismoDia(d, hoy)) return 'Hoy';
    if (mismoDia(d, ayer)) return 'Ayer';
    if (Date.now() - d < 6 * 864e5) return DIAS[d.getDay()];
    return `${d.getDate()} ${MESES[d.getMonth()]}${d.getFullYear() !== hoy.getFullYear() ? ' ' + d.getFullYear() : ''}`;
  }
  const iniciales = (n) => (String(n || '?').match(/\p{L}|\d/gu) || ['?']).slice(0, 2).join('').toUpperCase();

  // ---------- iconos (un solo trazo, sin emojis) ----------
  const ico = (d, t = 18) => `<svg class="eq-i" width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    hash: ico('<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>'),
    x: ico('<path d="M18 6 6 18M6 6l12 12"/>'),
    check: ico('<path d="M20 6 9 17l-5-5"/>', 15),
    clip: ico('<path d="m21 12-8.5 8.5a5 5 0 0 1-7-7L14 5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.4a1.7 1.7 0 0 1-2.4-2.4L15.5 8"/>'),
    doc: ico('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>', 16),
    ojo: ico('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 15),
    fuego: ico('<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5S12.500 5.500 12 3c-2.200 2-3 3.900-2 6 .5 1 1 1.600 1 3a2.500 2.500 0 0 1-5 0c-.600.700-1 1.800-1 3a7 7 0 0 0 7 7z"/>', 15),
    alerta: ico('<path d="M12 9v4M12 17h.01"/><path d="M10.300 3.900 1.800 18a2 2 0 0 0 1.700 3h17a2 2 0 0 0 1.700-3L13.700 3.900a2 2 0 0 0-3.400 0z"/>', 15),
    cal: ico('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>', 15),
    tarea: ico('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m8 12 3 3 5-6"/>', 15),
    bandeja: ico('<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>'),
    atras: ico('<path d="m15 18-6-6 6-6"/>', 20),
    arroba: ico('<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>'),
    mas: ico('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>'),
    red: ico('<path d="M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5.2-2.7M19 12.9a10 10 0 0 0-2-1.5M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8A15 15 0 0 0 10.7 5.1M12 20h.01"/>', 16),
    gente: ico('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>', 16),
    abajo: ico('<path d="M12 5v14M19 12l-7 7-7-7"/>', 16),
  };

  // ---------- estilos: solo tokens del panel, ningún color propio ----------
  const CSS = `
#view-equipo:not([hidden]){padding:0;overflow:hidden;display:flex;flex-direction:column;min-height:0}
.eq{flex:1;min-height:0;display:grid;grid-template-columns:248px minmax(0,1fr);grid-template-rows:minmax(0,1fr);background:var(--surface);border-top:1px solid var(--line);font-size:14px;line-height:1.5}
.eq[data-hilo="1"]{grid-template-columns:248px minmax(0,1fr) minmax(300px,360px)}
.eq button{font:inherit;color:inherit;cursor:pointer}
.eq :focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.eq-i{flex:none}
.eq-lista{background:var(--surface-2);border-right:1px solid var(--line);overflow:auto;padding:var(--s3) var(--s2);min-height:0}
.eq-soy{display:flex;align-items:center;gap:var(--s2);padding:0 var(--s2) var(--s2);font-size:12px;color:var(--ink-3)}
.eq-soy button{border:0;background:none;padding:6px 0;color:var(--ink-2);font-weight:600;font-size:12px}
.eq-soy button:hover{color:var(--ink);text-decoration:underline}
.eq-soy .eq-per{margin-left:auto;display:inline-flex;align-items:center;gap:4px}
.eq-grupo{font-size:12px;font-weight:600;color:var(--ink-3);padding:var(--s4) var(--s2) var(--s1)}
.eq-item{display:flex;align-items:center;gap:var(--s2);width:100%;min-height:34px;padding:0 var(--s2);border:0;background:none;border-radius:var(--radius-sm);text-align:left;color:var(--ink-2);transition:background-color .15s ease-out}
.eq-item:hover{background:var(--glacier-soft)}
.eq-item[aria-current="true"]{background:var(--surface-sunk);color:var(--ink);font-weight:600}
.eq-item.nuevo{color:var(--ink);font-weight:600}
.eq-item .eq-nom{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.eq-item small{color:var(--ink-3);font-weight:400;font-size:12px;white-space:nowrap}
.eq-n{margin-left:auto;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--ink)}
.eq-n.mencion{background:var(--brand);color:var(--brand-on);border-radius:var(--radius-sm);padding:0 6px}
.eq-av{width:22px;height:22px;border-radius:var(--radius-sm);background:var(--surface-sunk);color:var(--ink-2);font-size:11px;font-weight:700;display:grid;place-items:center;flex:none}
.eq-av.g{width:32px;height:32px;font-size:13px}
.eq-conv,.eq-hilo{display:flex;flex-direction:column;min-width:0;min-height:0;position:relative}
.eq-hilo{border-left:1px solid var(--line)}
.eq-cab{display:flex;align-items:center;gap:var(--s2);min-height:52px;padding:0 var(--s4);border-bottom:1px solid var(--line);flex:none}
.eq-cab b{font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.eq-cab small{color:var(--ink-3);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.eq-ic{border:0;background:none;width:36px;height:36px;border-radius:var(--radius-sm);display:grid;place-items:center;color:var(--ink-2);flex:none;transition:background-color .15s ease-out}
.eq-ic:hover{background:var(--glacier-soft);color:var(--ink)}
.eq-cab .eq-cerrar{margin-left:auto}
.eq-volver{display:none}
.eq-sinred{display:flex;gap:var(--s2);align-items:center;background:var(--masomenos-bg);color:var(--masomenos);font-size:13px;font-weight:600;padding:6px var(--s4);flex:none}
.eq-msjs{flex:1;min-height:0;overflow:auto;padding:var(--s3) 0;overscroll-behavior:contain}
.eq-dia{display:flex;align-items:center;gap:var(--s3);padding:var(--s2) var(--s4);color:var(--ink-3);font-size:12px;font-weight:600}
.eq-dia::before,.eq-dia::after{content:"";flex:1;height:1px;background:var(--line-soft)}
.eq-dia.nuevos{color:var(--danger)}
.eq-dia.nuevos::before,.eq-dia.nuevos::after{background:var(--danger);opacity:.45}
.eq-m{display:grid;grid-template-columns:32px minmax(0,1fr);gap:var(--s3);padding:6px var(--s4);position:relative}
.eq-m:hover,.eq-m:focus-within{background:var(--surface-2)}
.eq-m.sigue{padding-top:1px;padding-bottom:1px}
.eq-m.sigue .eq-hh{font-size:11px;color:var(--ink-3);font-variant-numeric:tabular-nums;text-align:right;line-height:21px;visibility:hidden}
.eq-m.sigue:hover .eq-hh{visibility:visible}
.eq-q{display:flex;align-items:baseline;gap:var(--s2)}
.eq-q b{font-size:14px}
.eq-q time,.eq-ed{font-size:12px;color:var(--ink-3);font-variant-numeric:tabular-nums}
.eq-t{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink)}
.eq-t a{color:inherit;text-decoration:underline}
.eq-arroba{font-weight:600;background:var(--glacier-soft);border-radius:4px;padding:0 3px}
.eq-arroba.yo{background:var(--masomenos-bg);color:var(--masomenos)}
.eq-borrado{color:var(--ink-3);font-style:italic;margin:0}
.eq-resp{display:inline-flex;align-items:center;gap:var(--s2);margin-top:2px;border:0;background:none;padding:3px 0;font-size:13px;font-weight:600;color:var(--ink-2)}
.eq-resp:hover{color:var(--ink);text-decoration:underline}
.eq-resp.nuevo{color:var(--ink)}
.eq-resp.nuevo::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--danger)}
.eq-acc{position:absolute;top:2px;right:var(--s4);display:flex;gap:2px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-sm);box-shadow:var(--shadow);opacity:0;pointer-events:none;transition:opacity .15s ease-out}
.eq-m:hover .eq-acc,.eq-m:focus-within .eq-acc,.eq-acc[data-abierto="1"]{opacity:1;pointer-events:auto}
.eq-acc button{border:0;background:none;padding:4px 10px;font-size:12px;font-weight:600;color:var(--ink-2);border-radius:4px;min-height:28px}
.eq-acc button:hover{background:var(--glacier-soft);color:var(--ink)}
.eq-acc button.peligro{color:var(--danger)}
.eq-acc span{align-self:center;padding:0 6px;font-size:12px;color:var(--ink-2)}
.eq-pend{opacity:.55}
.eq-fallo{color:var(--danger);font-size:12px;font-weight:600;display:flex;gap:var(--s2);align-items:center}
.eq-fallo button{border:0;background:none;padding:2px 0;font-weight:700;text-decoration:underline;color:var(--danger)}
.eq-editar textarea{width:100%;border:1px solid var(--ink);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink);font:inherit;padding:var(--s2);resize:vertical;min-height:60px}
.eq-editar div{display:flex;gap:var(--s2);margin-top:var(--s1);align-items:center}
.eq-editar small{color:var(--ink-3);font-size:12px}
.eq-btn{min-height:36px;padding:0 var(--s4);border-radius:var(--radius-sm);border:1px solid var(--line);background:var(--surface);font-weight:600;font-size:13px;transition:background-color .15s ease-out,opacity .15s ease-out}
.eq-btn:hover{background:var(--glacier-soft)}
.eq-btn.p{background:var(--brand);color:var(--brand-on);border-color:var(--brand)}
.eq-btn.p:hover{opacity:.88}
.eq-btn[disabled]{opacity:.45;cursor:not-allowed}
.eq-esc{flex:none;margin:var(--s2) var(--s4) var(--s4);border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);padding:var(--s2);position:relative}
.eq-esc:focus-within{border-color:var(--ink)}
.eq-esc textarea:focus-visible{outline:0}
.eq-hilo .eq-ayuda{display:none}
.eq-hilo .eq-barra .eq-btn{margin-left:auto}
.eq-esc textarea{display:block;width:100%;border:0;outline:0;background:none;color:var(--ink);font:inherit;resize:none;min-height:40px;max-height:160px;padding:var(--s1) var(--s2)}
.eq-barra{display:flex;align-items:center;gap:var(--s1)}
.eq-ayuda{margin-left:auto;font-size:12px;color:var(--ink-3)}
.eq-barra .eq-btn{margin-left:var(--s2)}
.eq-auto{position:absolute;left:0;bottom:calc(100% + 6px);border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--surface);box-shadow:var(--shadow);width:min(260px,100%);padding:var(--s1);z-index:5}
.eq-auto button{display:flex;align-items:center;gap:var(--s2);width:100%;padding:6px var(--s2);border:0;background:none;border-radius:4px;text-align:left;min-height:34px}
.eq-auto button[aria-selected="true"]{background:var(--surface-sunk)}
.eq-auto small{color:var(--ink-3);margin-left:auto;font-size:12px}
.eq-nuevos{position:absolute;left:50%;transform:translateX(-50%);bottom:112px;z-index:4;display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:var(--surface);border-radius:var(--radius-sm);box-shadow:var(--shadow);padding:6px 12px;font-size:12px;font-weight:700}
.eq-vacio{margin:auto;text-align:center;color:var(--ink-2);padding:var(--s5);max-width:44ch}
.eq-vacio b{display:block;color:var(--ink);font-size:15px;margin-bottom:var(--s1)}
.eq-esq{padding:var(--s4)}
.eq-esq i{display:block;height:12px;border-radius:4px;background:var(--surface-sunk);margin:0 0 var(--s3) 44px}
.eq-esq i:nth-child(3n+1){width:30%}.eq-esq i:nth-child(3n+2){width:72%}.eq-esq i:nth-child(3n){width:55%;margin-bottom:var(--s5)}
.eq-ver-mas{display:block;margin:0 auto var(--s3)}
.eq-elegir{margin:auto;max-width:420px;width:100%;padding:var(--s5)}
.eq-elegir h2{font-size:18px;margin:0 0 var(--s1)}
.eq-elegir p{color:var(--ink-2);margin:0 0 var(--s4)}
.eq-elegir .eq-nombres{display:grid;gap:var(--s2)}
.eq-elegir .eq-btn{min-height:44px;text-align:left;font-size:15px}
.eq-elegir form{display:flex;gap:var(--s2);margin-top:var(--s4)}
.eq-elegir label{display:block;font-size:12px;font-weight:600;color:var(--ink-2);margin-top:var(--s5)}
.eq-elegir input,.eq-dlg input,.eq-dlg select{border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink);font:inherit;padding:8px 10px;min-height:40px;min-width:0}
.eq-elegir input{flex:1}
.eq-dlg{border:1px solid var(--line);border-radius:var(--radius);padding:var(--s5);width:calc(100% - 32px);max-width:520px;background:var(--surface);color:var(--ink);font-size:14px}
.eq-dlg::backdrop{background:rgba(0,0,0,.45)}
.eq-dlg h3{margin:0 0 var(--s1);font-size:17px}
.eq-dlg p{color:var(--ink-2);margin:0 0 var(--s4)}
.eq-dlg .eq-fila{display:grid;grid-template-columns:minmax(0,1fr) 150px 116px;gap:var(--s2);align-items:center;margin-bottom:var(--s2)}
.eq-dlg .eq-fila.baja input,.eq-dlg .eq-fila.baja select{opacity:.5}
.eq-dlg .eq-pie{display:flex;justify-content:flex-end;gap:var(--s2);margin-top:var(--s4)}
.eq-dlg .eq-err{color:var(--danger);font-size:13px;font-weight:600;min-height:20px;margin-top:var(--s2)}
.eq-obj{border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--surface);padding:var(--s2) var(--s3);max-width:520px;margin-top:2px}
.eq-obj-t{font-size:12px;font-weight:700;color:var(--ink-3)}
.eq-obj b{display:block;font-size:15px}
.eq-obj p{margin:0;color:var(--ink-2);font-size:13px}
.eq-obj a,.eq-apr a,.eq-mt a,.eq-w-links a{color:var(--ink);font-weight:600;font-size:13px}
.eq-ctx{font-size:12px;color:var(--ink-3);margin:0}
.eq-link{border:0;background:none;padding:3px 0;font-weight:600;font-size:13px;color:var(--ink-2);text-decoration:underline}
.eq-link:hover{color:var(--ink)}
.eq-apr{margin-top:var(--s1);border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);max-width:520px;overflow:hidden}
.eq-apr-cab{display:flex;align-items:center;gap:var(--s2);padding:var(--s2) var(--s3);background:var(--surface-2);border-bottom:1px solid var(--line-soft);font-size:12px;font-weight:700;color:var(--ink-2)}
.eq-apr-cab i{font-style:normal;color:var(--danger)}
.eq-apr-est{margin-left:auto;display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.eq-apr-est[data-e="pendiente"]{color:var(--masomenos)}
.eq-apr-est[data-e="aprobada"]{color:var(--si)}
.eq-apr-est[data-e="cambios"]{color:var(--danger)}
.eq-apr-c{padding:var(--s3)}
.eq-apr-c h3{margin:0 0 var(--s2);font-size:15px;font-weight:700}
.eq-apr dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--s2) var(--s4);margin:0}
.eq-apr dt{font-size:12px;color:var(--ink-3)}
.eq-apr dd{margin:0;font-weight:600;font-variant-numeric:tabular-nums}
.eq-apr-nota{margin:var(--s3) 0 0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink)}
.eq-apr-nota small{display:block;font-size:12px;color:var(--ink-3)}
.eq-apr-falta{margin-top:var(--s3);padding:var(--s2) var(--s3);background:var(--masomenos-bg);color:var(--masomenos);border-radius:var(--radius-sm);font-size:13px}
.eq-apr-falta ul{margin:4px 0 0;padding-left:18px}
.eq-apr-pie{display:flex;align-items:center;gap:var(--s2);padding:var(--s3);border-top:1px solid var(--line-soft);flex-wrap:wrap;font-size:13px;color:var(--ink-2)}
.eq-apr-pie .eq-der{margin-left:auto;display:flex;gap:var(--s3);align-items:center}
.eq-apr-pie textarea{flex-basis:100%;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink);font:inherit;padding:var(--s2);min-height:64px;resize:vertical}
.eq-apr-pie textarea:focus-visible{outline:0;border-color:var(--ink)}
.eq-apr-preg{flex-basis:100%;margin:0;color:var(--ink);font-weight:600}
.eq-mt-sec{font-size:12px;font-weight:600;color:var(--ink-3);margin:0;padding:var(--s4) var(--s4) var(--s2)}
.eq-mt-ap{padding:0 var(--s4) var(--s3)}
.eq-mt-fila{display:flex;gap:var(--s3);align-items:flex-start;padding:var(--s3) var(--s4);border-top:1px solid var(--line-soft)}
.eq-mt-t{min-width:0;flex:1}
.eq-mt-t small{color:var(--ink-3);font-size:12px}
.eq-mt-t p{margin:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.eq-mt-acc{display:flex;gap:var(--s2);flex:none}
.eq-mt-acc .eq-btn{min-height:32px;padding:0 var(--s3);display:inline-flex;align-items:center;text-decoration:none}
.eq-item.eq-metoca{border:1px solid var(--line);background:var(--surface);min-height:44px;color:var(--ink);font-weight:600}
.eq.eq-w{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--radius);max-height:min(70vh,620px);min-height:240px;overflow:hidden}
.eq-w .eq-msjs{min-height:90px}
.eq-w-cab{min-height:44px;flex-wrap:wrap;padding-top:6px;padding-bottom:6px}
.eq-w-links{margin-left:auto;display:flex;gap:var(--s3);flex-wrap:wrap}
.eq-w .eq-esc{margin:var(--s2) var(--s3) var(--s3)}
/* Dentro de Cotizaciones, Operación o la ficha del lead mandan los estilos de esa sección: acá se pisan a propósito. */
.eq-w .eq-esc textarea{background:none!important;border:0!important;box-shadow:none!important;outline:0!important;padding:var(--s1) var(--s2)!important;min-height:40px!important;width:100%!important;margin:0!important;border-radius:0!important}
.eq-w .eq-btn{min-height:36px!important;padding:0 var(--s4)!important;border-radius:var(--radius-sm)!important;border:1px solid var(--line)!important;background:var(--surface)!important;color:var(--ink)!important;font-weight:600!important;font-size:13px!important;width:auto!important}
.eq-w .eq-btn.p{background:var(--brand)!important;color:var(--brand-on)!important;border-color:var(--brand)!important}
.eq-w .eq-apr-pie textarea{border:1px solid var(--line)!important;background:var(--surface)!important;padding:var(--s2)!important;min-height:64px!important}
.eq-w .eq-link{border:0!important;background:none!important;padding:3px 0!important;min-height:0!important;width:auto!important}
@media (max-width:760px){
  .eq-apr dl{grid-template-columns:repeat(2,minmax(0,1fr))}
  .eq-apr-pie .eq-btn{flex:1}
  .eq-apr-pie .eq-der{margin-left:0;flex-basis:100%;justify-content:space-between}
  .eq-mt-fila{flex-wrap:wrap}
  .eq-mt-acc{flex-basis:100%}
  .eq-mt-acc .eq-btn{min-height:44px;flex:1;justify-content:center}
  .eq-link{min-height:44px}
}
.eq-sis{margin-top:2px;border:1px solid var(--line);border-left:3px solid var(--tono,var(--ink-2));border-radius:var(--radius-sm);background:var(--surface);padding:var(--s2) var(--s3);max-width:520px}
.eq-sis[data-tono="cobro"]{--tono:var(--danger)}
.eq-sis[data-tono="lead"]{--tono:var(--masomenos)}
.eq-sis[data-tono="vista"]{--tono:var(--curioso)}
.eq-sis[data-tono="ok"]{--tono:var(--si)}
.eq-sis-et{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--tono,var(--ink-2))}
.eq-sis-tit{font-weight:600}
.eq-sis-sub{color:var(--ink-2);font-size:13px}
.eq-sis ul{margin:4px 0;padding-left:18px;font-size:13px;color:var(--ink-2)}
.eq-sis a{color:var(--ink);font-weight:600;font-size:13px}
.eq-sis li a{font-weight:400}
.eq-adjs{display:flex;flex-wrap:wrap;align-items:flex-start;gap:var(--s2);margin-top:var(--s1)}
.eq-img{border:1px solid var(--line);border-radius:var(--radius-sm);padding:0;background:var(--surface-sunk);width:min(320px,100%);max-height:260px;overflow:hidden;display:block}
.eq-img img{display:block;width:100%;height:100%;object-fit:cover}
.eq-adj{display:flex;align-items:center;gap:var(--s2);border:1px solid var(--line);border-radius:var(--radius-sm);padding:var(--s2) var(--s3);max-width:320px;font-size:13px;background:var(--surface);min-height:40px;text-align:left}
.eq-adj:hover{background:var(--glacier-soft)}
.eq-adj span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.eq-adj small{color:var(--ink-3);margin-left:auto;font-variant-numeric:tabular-nums;white-space:nowrap}
.eq-por-mandar{display:flex;flex-wrap:wrap;gap:var(--s2);padding:var(--s1) var(--s1) var(--s2)}
.eq-chip-adj{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:var(--radius-sm);padding:2px 2px 2px 6px;font-size:12px;max-width:100%}
.eq-chip-adj img{width:28px;height:28px;object-fit:cover;border-radius:4px}
.eq-chip-adj span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:160px}
.eq-chip-adj small{color:var(--ink-3)}
.eq-chip-adj .eq-ic{width:28px;height:28px}
.eq-tarea{display:flex;align-items:center;gap:var(--s2);flex-wrap:wrap;margin-top:var(--s1);font-size:13px;color:var(--ink-2)}
.eq-tarea[data-hecha="1"]{color:var(--si)}
.eq-tarea b{color:inherit}
@media (max-width:760px){.eq-chip-adj .eq-ic{width:44px;height:44px}}
@media (prefers-reduced-motion:no-preference){
  .eq[data-hilo="1"] .eq-hilo{animation:eq-entra .2s ease-out}
  .eq-m.recien{animation:eq-aparece .15s ease-out}
}
@keyframes eq-entra{from{transform:translateX(16px);opacity:0}to{transform:none;opacity:1}}
@keyframes eq-aparece{from{opacity:0}to{opacity:1}}
@media (hover:none){
  /* Sin mouse no hay "pasar por arriba": un botón de tres puntos a la derecha abre las acciones del mensaje. */
  .eq-acc{opacity:1;pointer-events:auto;box-shadow:none;border:0;background:none;top:0;right:var(--s1)}
  .eq-acc .eq-mas{width:44px;height:44px;padding:0;display:grid;place-items:center;color:var(--ink-3)}
  .eq-acc:not([data-abierto="1"]) button:not(.eq-mas){display:none}
  .eq-acc[data-abierto="1"]{position:static;grid-column:2;margin-top:2px}
  .eq-acc[data-abierto="1"] .eq-mas{display:none}
  .eq-acc[data-abierto="1"] button{padding:6px 14px 6px 0;min-height:40px;font-size:13px}
  .eq-m:not(.sigue) .eq-q{padding-right:40px}
  .eq-m.sigue .eq-hh{visibility:visible}
}
@media (hover:hover){.eq-acc .eq-mas{display:none}}
@media (max-width:1100px) and (min-width:761px){
  .eq[data-hilo="1"]{grid-template-columns:200px minmax(0,1fr) minmax(280px,340px)}
  .eq{grid-template-columns:200px minmax(0,1fr)}
}
@media (max-width:760px){
  .eq,.eq[data-hilo="1"]{grid-template-columns:minmax(0,1fr);border-top:0}
  .eq[data-nivel="lista"] .eq-conv,.eq[data-nivel="lista"] .eq-hilo,
  .eq[data-nivel="canal"] .eq-lista,.eq[data-nivel="canal"] .eq-hilo,
  .eq[data-nivel="hilo"] .eq-lista,.eq[data-nivel="hilo"] .eq-conv{display:none}
  .eq-lista{border-right:0;background:var(--surface);padding:var(--s2)}
  .eq-hilo{border-left:0}
  .eq-item{min-height:48px;font-size:16px;padding:0 var(--s3)}
  .eq-soy button{min-height:44px}
  .eq-cab{min-height:56px;padding:0 var(--s2)}
  .eq-volver{display:grid}
  .eq-ic{width:44px;height:44px}
  .eq-cab .eq-cerrar{display:none}
  .eq-m{padding-left:var(--s3);padding-right:var(--s3);font-size:15px}
  .eq-esc{margin:var(--s2)}
  .eq-esc textarea{font-size:16px}
  .eq-btn{min-height:44px}
  .eq-ayuda{display:none}
  .eq-barra .eq-btn{margin-left:auto}
  .eq-nuevos{bottom:96px}
  .eq-dlg .eq-fila{grid-template-columns:minmax(0,1fr) 112px 104px}
  .eq-dlg{padding:var(--s4)}
}`;

  { const st = document.createElement('style'); st.id = 'eq-css'; st.textContent = CSS; document.head.appendChild(st); }

  // ---------- texto de un mensaje: links y menciones ----------
  function formato(texto, canal) {
    let s = esc(texto);
    s = s.replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)"']/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
    const gente = personas.filter((p) => !canal || veCanal(canal, p)).sort((a, b) => b.nombre.length - a.nombre.length);
    const nombres = gente.map((p) => esc(p.nombre).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (canal && canal.tipo === 'canal') nombres.push('todos');
    if (!nombres.length) return s;
    const re = new RegExp('(^|[^\\p{L}\\p{N}@/])@(' + nombres.join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
    return s.replace(re, (m, antes, n) => {
      const mio = yo && (sinAcentos(n) === sinAcentos(yo.nombre) || sinAcentos(n) === 'todos');
      return `${antes}<span class="eq-arroba${mio ? ' yo' : ''}">@${n}</span>`;
    });
  }

  // ---------- pintar ----------
  function nivel() { return hiloId ? 'hilo' : sel || enMeToca ? 'canal' : 'lista'; }

  function esqueleto() {
    R().innerHTML = `<div class="eq" id="eq" data-nivel="lista">
      <nav class="eq-lista" id="eq-lista" aria-label="Canales y directos"></nav>
      <section class="eq-conv" id="eq-conv" aria-label="Conversación"></section>
      <aside class="eq-hilo" id="eq-hilo" aria-label="Hilo" hidden></aside></div>`;
    R().addEventListener('click', alTocar);
    R().addEventListener('keydown', alTeclear);
    R().addEventListener('input', alEscribir);
    R().addEventListener('submit', alEnviarForm);
    R().addEventListener('paste', (e) => {
      const t = e.target;
      if (!t || !t.matches || !t.matches('.eq-esc textarea')) return;
      // Pegar una imagen (una captura, por ejemplo) la adjunta.
      const pegados = [...((e.clipboardData && e.clipboardData.files) || [])].filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf');
      if (pegados.length) { e.preventDefault(); sumarAdjuntos(t.dataset.clave, pegados); return; }
      setTimeout(() => crecer(t), 0);
    });
    R().addEventListener('change', (e) => { const t = e.target; if (t && t.matches && t.matches('input[data-adj]') && t.files.length) { const fs = [...t.files]; const clave = t.dataset.adj; t.value = ''; sumarAdjuntos(clave, fs); } });
  }

  function pintarTodo() {
    if (!R()) return;
    if (!$('eq')) esqueleto();
    const eq = $('eq');
    if (elegir) { eq.dataset.nivel = 'canal'; eq.dataset.hilo = '0'; $('eq-lista').innerHTML = ''; $('eq-hilo').hidden = true; pintarElegir(); return; }
    eq.dataset.nivel = nivel();
    eq.dataset.hilo = hiloId ? '1' : '0';
    pintarLista(); pintarConv(); pintarHilo();
  }

  function pintarElegir() {
    const lista = elegir.personas || [];
    $('eq-conv').innerHTML = `<div class="eq-elegir">
      <h2>¿Quién sos?</h2>
      <p>Tu nombre sale en cada mensaje. Se elige una vez y queda para todo el CRM en este dispositivo.</p>
      ${lista.length ? `<div class="eq-nombres">${lista.map((p) => `<button type="button" class="eq-btn" data-soy="${esc(p.nombre)}">${esc(p.nombre)}</button>`).join('')}</div>`
        : `<p><b>Todavía no hay nadie cargado con tu acceso.</b></p>`}
      ${elegir.puede_sumar ? `<label for="eq-otro">No estás en la lista</label><form data-f="sumarme"><input id="eq-otro" name="nombre" maxlength="40" placeholder="Tu nombre" autocomplete="off" required><button class="eq-btn p">Sumarme</button></form>`
        : lista.length ? '' : `<p>Pedile a alguien del equipo que te sume en Equipo › Personas.</p>`}
    </div>`;
  }

  function itemCanal(c) {
    const nuevo = c.no_leidos > 0;
    const n = c.tipo === 'directo' ? c.no_leidos : c.menciones;
    const cuenta = n > 0 ? `<span class="eq-n mencion" aria-label="${n} para vos">${c.mas && c.tipo === 'directo' ? '99+' : n}</span>`
      : nuevo ? `<span class="eq-n" aria-label="${c.no_leidos} sin leer">${c.mas ? '99+' : c.no_leidos}</span>` : '';
    const p = c.tipo === 'directo' ? persona(c.con_id) : null;
    return `<button type="button" class="eq-item${nuevo ? ' nuevo' : ''}" data-canal="${c.id}" aria-current="${c.id === sel}">
      ${c.tipo === 'directo' ? `<span class="eq-av">${esc(iniciales(c.nombre))}</span>` : I.hash}
      <span class="eq-nom">${esc(c.nombre)}</span>${p && p.grupo === 'operativo' ? '<small>guía</small>' : ''}${cuenta}</button>`;
  }

  function pintarLista() {
    const cs = canales.filter((c) => c.tipo === 'canal');
    const ds = canales.filter((c) => c.tipo === 'directo');
    const conDirecto = new Set(ds.map((c) => c.con_id));
    const otros = personas.filter((p) => yo && p.id !== yo.id && !conDirecto.has(p.id));
    $('eq-lista').innerHTML = `<div class="eq-soy"><button type="button" data-a="cambiar-soy" title="Cambiar quién usa este dispositivo">Soy ${esc(yo ? yo.nombre : '')}</button>
        ${puedePersonas ? `<button type="button" class="eq-per" data-a="personas">${I.gente}Personas</button>` : ''}</div>
      <button type="button" class="eq-item eq-metoca" data-a="metoca" aria-current="${enMeToca}">${I.bandeja}<span class="eq-nom">Me toca</span>${meTocaN > 0 ? `<span class="eq-n mencion" aria-label="${meTocaN} cosas te esperan">${meTocaN > 99 ? '99+' : meTocaN}</span>` : ''}</button>
      <div class="eq-grupo">Canales</div>${cs.map(itemCanal).join('')}
      <div class="eq-grupo">Directos</div>${ds.map(itemCanal).join('')}
      ${otros.map((p) => `<button type="button" class="eq-item" data-directo="${p.id}"><span class="eq-av">${esc(iniciales(p.nombre))}</span><span class="eq-nom">${esc(p.nombre)}</span>${p.grupo === 'operativo' ? '<small>guía</small>' : ''}</button>`).join('')}
      ${!ds.length && !otros.length ? '<div class="eq-grupo" style="font-weight:400">Todavía no hay nadie más en la lista.</div>' : ''}`;
    pintarContador();
  }

  // El número del menú: lo que es para mí (directos sin leer y menciones).
  function pintarContador() {
    const n = meTocaN + canales.reduce((s, c) => s + (c.tipo === 'directo' ? c.no_leidos : 0), 0);
    const t = $('nav-equipo-tally');
    if (t) t.textContent = n > 0 ? (n > 99 ? '99+' : String(n)) : '';
  }

  function filaMensaje(m, previo, canal, enHilo, sinAcciones) {
    const comun = m.tipo === 'texto';
    const sigue = comun && previo && previo.tipo === 'texto' && !previo.borrado && previo.autor_id === m.autor_id && mismoDia(fecha(previo.creado_en), fecha(m.creado_en)) && fecha(m.creado_en) - fecha(previo.creado_en) < 5 * 60e3;
    const p = persona(m.autor_id);
    const nombre = p ? p.nombre : m.autor;
    const mio = yo && m.autor_id === yo.id;
    let cuerpo;
    if (m.borrado) cuerpo = '<p class="eq-borrado">Mensaje borrado</p>';
    else if (editando === m.id) cuerpo = `<form class="eq-editar" data-f="editar" data-id="${m.id}"><textarea name="texto" aria-label="Editar mensaje" maxlength="4000">${esc(m.texto)}</textarea><div><button class="eq-btn p">Guardar</button><button type="button" class="eq-btn" data-a="no-editar">Cancelar</button><small>Esc cancela</small></div></form>`;
    else if (m.tipo === 'objeto') cuerpo = tarjetaObjeto(m);
    else if (m.tipo === 'aprobacion') cuerpo = tarjetaAprobacion(m);
    else if (m.tipo === 'aviso') cuerpo = tarjetaAviso(m);
    else cuerpo = `${m.texto || !(m.archivos || []).length ? `<p class="eq-t">${formato(m.texto, canal)}${m.editado ? ' <span class="eq-ed">(editado)</span>' : ''}</p>` : ''}${adjuntosHtml(m)}${tareaHtml(m)}`;
    // Una respuesta que también se muestra en el canal (la tarjeta de aprobación): lleva a su conversación.
    const resp = !enHilo && m.hilo_id ? `<button type="button" class="eq-resp" data-hilo="${m.hilo_id}">Ver la conversación</button>`
      : !enHilo && m.respuestas_n > 0
      ? `<button type="button" class="eq-resp${m.ultima_respuesta_id > leidoAlAbrir && m.ultima_respuesta_id > (canal ? canal.leido : 0) ? ' nuevo' : ''}" data-hilo="${m.id}">${m.respuestas_n} ${m.respuestas_n === 1 ? 'respuesta' : 'respuestas'}${m.ultima_respuesta_en ? ' · última ' + hora(m.ultima_respuesta_en) : ''}</button>` : '';
    let acc = '';
    const puedeTarea = comun && !m.borrado && !m.tarea && puedeTareas();
    if (!m.borrado && editando !== m.id) {
      const confirmar = borrarDe === m.id;
      acc = `<div class="eq-acc" data-abierto="${menuDe === m.id || confirmar ? 1 : 0}">${confirmar
        ? `<span>¿Borrar?</span><button type="button" class="peligro" data-a="borrar-si" data-id="${m.id}">Sí, borrar</button><button type="button" data-a="borrar-no">No</button>`
        : `<button type="button" class="eq-mas" data-a="menu" data-id="${m.id}" aria-label="Acciones del mensaje">${I.mas}</button>
           ${enHilo ? '' : `<button type="button" data-hilo="${m.hilo_id || m.id}">Responder</button>`}
           ${puedeTarea ? `<button type="button" data-a="tarea" data-id="${m.id}">Tarea</button>` : ''}
           ${mio && comun ? `<button type="button" data-a="editar" data-id="${m.id}">Editar</button><button type="button" class="peligro" data-a="borrar" data-id="${m.id}">Borrar</button>` : ''}`}</div>`;
      if (sinAcciones || (enHilo && !(mio && comun) && !puedeTarea)) acc = '';
    }
    return `<div class="eq-m${sigue ? ' sigue' : ''}" data-m="${m.id}">
      ${sigue ? `<span class="eq-hh">${hora(m.creado_en)}</span>` : `<span class="eq-av g" aria-hidden="true">${esc(iniciales(nombre))}</span>`}
      <div>${sigue ? '' : `<div class="eq-q"><b>${esc(nombre)}</b><time datetime="${esc(m.creado_en)}">${hora(m.creado_en)}</time></div>`}${cuerpo}${resp}</div>${acc}</div>`;
  }

  function filaCola(q) {
    return `<div class="eq-m${q.estado === 'error' ? '' : ' eq-pend'}" data-tmp="${q.tmp}"><span class="eq-av g" aria-hidden="true">${esc(iniciales(yo ? yo.nombre : ''))}</span>
      <div><div class="eq-q"><b>${esc(yo ? yo.nombre : '')}</b><time>${q.estado === 'error' ? '' : 'enviando…'}</time></div><p class="eq-t">${esc(q.texto)}${(q.archivos || []).length ? `${q.texto ? ' · ' : ''}${q.archivos.length === 1 ? '1 adjunto' : q.archivos.length + ' adjuntos'}` : ''}</p>
      ${q.estado === 'error' ? `<div class="eq-fallo" role="alert">No se envió: ${esc(q.error || 'sin conexión')}. <button type="button" data-a="reintentar" data-tmp="${q.tmp}">Reintentar</button><button type="button" data-a="descartar" data-tmp="${q.tmp}">Descartar</button></div>` : ''}</div></div>`;
  }

  function listaMensajes(lista, canal, enHilo, sinAcciones) {
    let html = '', previo = null, rayaPuesta = false;
    for (const m of lista) {
      if (!previo || !mismoDia(fecha(previo.creado_en), fecha(m.creado_en))) { html += `<div class="eq-dia">${etiquetaDia(m.creado_en)}</div>`; previo = null; }
      if (!enHilo && !rayaPuesta && leidoAlAbrir && m.id > leidoAlAbrir && !(yo && m.autor_id === yo.id)) { html += '<div class="eq-dia nuevos">Nuevos</div>'; rayaPuesta = true; previo = null; }
      html += filaMensaje(m, previo, canal, enHilo, sinAcciones);
      previo = m;
    }
    return html;
  }

  function escribirHtml(donde, canal) {
    const clave = donde === 'hilo' ? 'h' + hiloId : 'c' + sel;
    const marca = donde === 'hilo' ? 'Responder en el hilo' : canal.tipo === 'directo' ? `Escribirle a ${canal.nombre}` : `Escribir en #${canal.nombre}`;
    return `<form class="eq-esc" data-f="enviar" data-donde="${donde}"><div class="eq-auto" id="eq-auto-${donde}" role="listbox" aria-label="Personas" hidden></div>
      ${porMandarHtml(clave)}<textarea name="texto" rows="1" maxlength="4000" placeholder="${esc(marca)}" aria-label="${esc(marca)}" data-clave="${clave}">${esc(borradores.get(clave) || '')}</textarea>
      <div class="eq-barra"><button type="button" class="eq-ic" data-a="clip" aria-label="Adjuntar imagen o PDF" title="Adjuntar imagen o PDF (también podés pegar una imagen)">${I.clip}</button><input type="file" data-adj="${clave}" accept="image/*,application/pdf" multiple hidden>
        <button type="button" class="eq-ic" data-a="arroba" aria-label="Nombrar a alguien" title="Nombrar a alguien">${I.arroba}</button>
        <span class="eq-ayuda">Enter envía · Shift+Enter baja de línea</span><button class="eq-btn p">Enviar</button></div></form>`;
  }

  function pintarConv() {
    const c = canalSel();
    const el = $('eq-conv');
    if (enMeToca) return pintarMeToca(el);
    if (!c) {
      el.innerHTML = `<div class="eq-vacio"><b>Elegí un canal</b>O escribile a alguien de la lista.</div>`;
      return;
    }
    const cabecera = `<header class="eq-cab"><button type="button" class="eq-ic eq-volver" data-a="volver" aria-label="Volver a la lista">${I.atras}</button>
      ${c.tipo === 'directo' ? `<span class="eq-av">${esc(iniciales(c.nombre))}</span>` : I.hash}<b>${esc(c.nombre)}</b>
      <small>${c.tipo === 'directo' ? 'Mensaje directo' : esc(quienesTxt(c))}</small></header>`;
    const pend = cola.filter((q) => q.canal_id === sel && !q.hilo_id);
    let cuerpo;
    if (cargandoCanal) cuerpo = `<div class="eq-esq" aria-label="Cargando">${'<i></i>'.repeat(9)}</div>`;
    else if (!msjs.length && !pend.length) cuerpo = `<div class="eq-vacio"><b>Todavía no hay mensajes</b>${c.tipo === 'directo' ? `Lo que escribas acá lo ven solo ${esc(c.nombre)} y vos.` : `Escribí el primero en #${esc(c.nombre)}.`}</div>`;
    else cuerpo = `${hayMas ? '<button type="button" class="eq-btn eq-ver-mas" data-a="anteriores">Ver anteriores</button>' : ''}${listaMensajes(msjs, c, false)}${pend.map(filaCola).join('')}`;
    const vieja = el.querySelector('.eq-msjs');
    const abajo = !vieja || pegadoAbajo(vieja), pos = vieja ? vieja.scrollTop : 0;
    const foco = focoActual(el);
    el.innerHTML = `${cabecera}${fallos >= 2 ? `<div class="eq-sinred" role="status">${I.red}Sin conexión. Reintentando.</div>` : ''}
      <div class="eq-msjs" id="eq-msjs" role="log" aria-live="polite" aria-label="Mensajes" style="display:flex;flex-direction:column"><div style="margin-top:auto"></div>${cuerpo}</div>
      <button type="button" class="eq-nuevos" id="eq-nuevos" data-a="bajar" hidden>${I.abajo}Mensajes nuevos</button>${escribirHtml('canal', c)}`;
    const caja = $('eq-msjs');
    if (abajo) caja.scrollTop = caja.scrollHeight; else caja.scrollTop = pos;
    caja.addEventListener('scroll', alScroll, { passive: true });
    devolverFoco(el, foco);
    el.querySelectorAll('.eq-esc textarea').forEach(crecer);
    cargarImagenes();
  }

  function pintarHilo() {
    const el = $('eq-hilo');
    el.hidden = !hiloId;
    if (!hiloId) { el.innerHTML = ''; return; }
    const c = canalSel();
    const pend = cola.filter((q) => q.hilo_id === hiloId);
    let cuerpo;
    if (cargandoHilo || !hilo) cuerpo = `<div class="eq-esq" aria-label="Cargando">${'<i></i>'.repeat(6)}</div>`;
    else cuerpo = `${filaMensaje(hilo.raiz, null, c, true)}<div class="eq-dia">${hilo.respuestas.length ? `${hilo.respuestas.length} ${hilo.respuestas.length === 1 ? 'respuesta' : 'respuestas'}` : 'Sin respuestas todavía'}</div>${listaMensajes(hilo.respuestas, c, true).replace(/<div class="eq-dia">Hoy<\/div>/, '')}${pend.map(filaCola).join('')}`;
    const vieja = el.querySelector('.eq-msjs');
    const abajo = !vieja || pegadoAbajo(vieja), pos = vieja ? vieja.scrollTop : 0;
    const foco = focoActual(el);
    el.innerHTML = `<header class="eq-cab"><button type="button" class="eq-ic eq-volver" data-a="cerrar-hilo" aria-label="Volver al canal">${I.atras}</button><b>Hilo</b>
      <small>${c ? (c.tipo === 'directo' ? esc(c.nombre) : '#' + esc(c.nombre)) : ''}</small><button type="button" class="eq-ic eq-cerrar" data-a="cerrar-hilo" aria-label="Cerrar el hilo">${I.x}</button></header>
      <div class="eq-msjs" role="log" aria-live="polite" aria-label="Respuestas del hilo">${cuerpo}</div>${c ? escribirHtml('hilo', c) : ''}`;
    const caja = el.querySelector('.eq-msjs');
    if (abajo) caja.scrollTop = caja.scrollHeight; else caja.scrollTop = pos;
    devolverFoco(el, foco);
    el.querySelectorAll('.eq-esc textarea').forEach(crecer);
    cargarImagenes();
  }

  const pegadoAbajo = (caja) => caja.scrollHeight - caja.scrollTop - caja.clientHeight < 60;
  function focoActual(cont) {
    const a = document.activeElement;
    if (!a || !cont.contains(a) || !a.matches('textarea')) return null;
    return { clave: a.dataset.clave || (a.closest('[data-f="editar"]') ? 'editar' : ''), ini: a.selectionStart, fin: a.selectionEnd, valor: a.value };
  }
  function devolverFoco(cont, f) {
    if (!f) return;
    const t = f.clave === 'editar' ? cont.querySelector('[data-f="editar"] textarea') : cont.querySelector(`textarea[data-clave="${f.clave}"]`);
    if (!t) return;
    if (f.clave === 'editar') t.value = f.valor;
    t.focus({ preventScroll: true });
    try { t.setSelectionRange(f.ini, f.fin); } catch {}
  }
  function crecer(t) { t.style.height = 'auto'; t.style.height = Math.min(160, t.scrollHeight) + 'px'; }
  function alScroll() {
    const caja = $('eq-msjs');
    if (caja && pegadoAbajo(caja)) { const b = $('eq-nuevos'); if (b) b.hidden = true; marcarLeido(); }
  }

  // ---------- avisos del sistema ----------
  // Borde de color + icono + etiqueta escrita: el color nunca va solo.
  const AVISO = { propuesta_vista: ['vista', 'ojo'], propuesta_aceptada: ['ok', 'check'], lead_caliente: ['lead', 'fuego'], cobro_vencido: ['cobro', 'alerta'], servicios: ['dia', 'cal'] };
  const interna = (u) => (typeof u === 'string' && u.startsWith('#/') ? u : '');
  function tarjetaAviso(m) {
    const d = m.datos || {};
    const [tono, ic] = AVISO[d.clase] || ['dia', 'cal'];
    return `<div class="eq-sis" data-tono="${tono}"><div class="eq-sis-et">${I[ic] || ''}${esc(d.etiqueta || 'Aviso')}</div>
      ${d.titulo ? `<div class="eq-sis-tit">${esc(d.titulo)}</div>` : ''}${d.sub ? `<div class="eq-sis-sub">${esc(d.sub)}</div>` : ''}
      ${(d.lineas || []).length ? `<ul>${d.lineas.map((l) => `<li>${interna(l.url) ? `<a href="${esc(l.url)}">${esc(l.t)}</a>` : esc(l.t)}</li>`).join('')}${d.mas ? `<li>y ${d.mas} más</li>` : ''}</ul>` : ''}
      ${interna(d.url) ? `<a href="${esc(d.url)}">${esc(d.url_txt || 'Abrir')}</a>` : ''}</div>`;
  }

  // ---------- adjuntos ----------
  const peso = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  const blobs = new Map();      // id del archivo → dirección local, ya bajado
  const bajando = new Map();    // id → promesa
  function traerArchivo(id) {
    if (blobs.has(id)) return Promise.resolve(blobs.get(id));
    if (!bajando.has(id)) {
      bajando.set(id, fetch('/api/chat/archivos/' + id, { headers: { 'x-crm-token': token(), 'x-crm-usuario': encodeURIComponent(soy.nombre()) } })
        .then((r) => { if (!r.ok) throw new Error('No se pudo abrir el archivo'); return r.blob(); })
        .then((b) => { const u = URL.createObjectURL(b); blobs.set(id, u); bajando.delete(id); return u; })
        .catch((e) => { bajando.delete(id); throw e; }));
    }
    return bajando.get(id);
  }
  function adjuntosHtml(m) {
    if (!m.archivos || !m.archivos.length) return '';
    return `<div class="eq-adjs">${m.archivos.map((a) => (a.mime.startsWith('image/')
      ? `<button type="button" class="eq-img" data-arch="${a.id}" aria-label="Abrir la imagen ${esc(a.nombre)}" style="aspect-ratio:${a.ancho && a.alto ? a.ancho + '/' + a.alto : '4/3'}"><img data-arch-img="${a.id}" alt="${esc(a.nombre)}"${blobs.has(a.id) ? ` src="${blobs.get(a.id)}"` : ''}></button>`
      : `<button type="button" class="eq-adj" data-arch="${a.id}" data-pdf="1">${I.doc}<span>${esc(a.nombre)}</span><small>${peso(a.tamano)}</small></button>`)).join('')}</div>`;
  }
  // Trae las imágenes que quedaron a la vista (el <img> no puede mandar el token: se piden por fetch).
  function cargarImagenes() {
    document.querySelectorAll('img[data-arch-img]:not([src])').forEach((img) => {
      const id = Number(img.dataset.archImg);
      traerArchivo(id).then((u) => document.querySelectorAll(`img[data-arch-img="${id}"]`).forEach((x) => { if (!x.getAttribute('src')) x.src = u; })).catch(() => { img.alt = 'No se pudo cargar la imagen'; });
    });
  }
  function abrirArchivo(t) {
    const id = Number(t.dataset.arch);
    if (blobs.has(id)) { window.open(blobs.get(id), '_blank', 'noopener'); return; }
    // La pestaña se abre ya (con el toque) y se llena cuando llega el archivo: si no, el navegador la bloquea.
    const w = window.open('', '_blank');
    traerArchivo(id).then((u) => { if (w) w.location = u; else { const a = document.createElement('a'); a.href = u; a.download = (t.querySelector('span') || {}).textContent || 'archivo'; a.click(); } })
      .catch((e) => { if (w) w.close(); aviso(e.message, true); });
  }

  // Lo que se está por mandar: por cada campo de escribir, sus adjuntos ya achicados.
  const adjuntos = new Map();   // clave del campo → [{ nombre, mime, datos, tamano, ancho, alto, previa }]
  const IMG_OBJETIVO = 300 * 1024, IMG_TOPE = 400 * 1024, PDF_TOPE = 1024 * 1024, MAX_ADJ = 4;
  const aBase64 = (blob) => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => mal(new Error('No se pudo leer el archivo')); r.readAsDataURL(blob); });
  const aBlob = (canvas, tipo, q) => new Promise((ok) => canvas.toBlob(ok, tipo, q));
  // Achica una imagen en el navegador hasta unos 300 KB (lado máximo 1600 px). Los PDF van tal cual, hasta 1 MB.
  async function prepararArchivo(f) {
    if (f.type === 'application/pdf') {
      if (f.size > PDF_TOPE) throw new Error(`${f.name} pesa ${peso(f.size)}: los PDF van hasta 1 MB`);
      return { nombre: f.name || 'documento.pdf', mime: 'application/pdf', datos: await aBase64(f), tamano: f.size };
    }
    if (!f.type.startsWith('image/')) throw new Error('Solo se pueden adjuntar imágenes y PDF');
    let bmp;
    try { bmp = await createImageBitmap(f); } catch { throw new Error(`No se pudo leer ${f.name || 'la imagen'}. Probá con JPG o PNG.`); }
    let lado = 1600, q = 0.82, blob = null, w = 0, h = 0;
    for (let i = 0; i < 8; i++) {
      const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
      w = Math.max(1, Math.round(bmp.width * k)); h = Math.max(1, Math.round(bmp.height * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(bmp, 0, 0, w, h);
      blob = await aBlob(c, 'image/webp', q);
      if (!blob || blob.type !== 'image/webp') blob = await aBlob(c, 'image/jpeg', q);
      if (blob && blob.size <= IMG_OBJETIVO) break;
      if (q > 0.6) q -= 0.12; else { lado = Math.round(lado * 0.75); q = 0.78; }
    }
    if (bmp.close) bmp.close();
    if (!blob || blob.size > IMG_TOPE) throw new Error('No se pudo achicar esa imagen lo suficiente');
    const base = String(f.name || 'imagen').replace(/\.[^.]+$/, '') || 'imagen';
    return { nombre: base + (blob.type === 'image/webp' ? '.webp' : '.jpg'), mime: blob.type, datos: await aBase64(blob), tamano: blob.size, ancho: w, alto: h, previa: URL.createObjectURL(blob) };
  }
  async function sumarAdjuntos(clave, archivos) {
    const lista = adjuntos.get(clave) || [];
    for (const f of archivos) {
      if (lista.length >= MAX_ADJ) { aviso(`Hasta ${MAX_ADJ} adjuntos por mensaje`, true); break; }
      try { lista.push(await prepararArchivo(f)); } catch (e) { aviso(e.message, true); }
    }
    adjuntos.set(clave, lista);
    pintarConv(); pintarHilo();
  }
  function porMandarHtml(clave) {
    const lista = adjuntos.get(clave) || [];
    if (!lista.length) return '';
    return `<div class="eq-por-mandar">${lista.map((a, i) => `<span class="eq-chip-adj">${a.previa ? `<img src="${a.previa}" alt="">` : I.doc}<span>${esc(a.nombre)}</span><small>${peso(a.tamano)}</small><button type="button" class="eq-ic" data-a="quitar-adj" data-clave="${esc(clave)}" data-i="${i}" aria-label="Quitar ${esc(a.nombre)}">${I.x}</button></span>`).join('')}</div>`;
  }

  // ---------- tareas desde un mensaje ----------
  const puedeTareas = () => rol === 'admin' || rol === 'cliente' || rol === 'cotizador';
  function tareaHtml(m) {
    const t = m.tarea;
    if (!t) return '';
    const mia = yo && [t.para, t.por].some((x) => sinAcentos(x) === sinAcentos(yo.nombre));
    return `<div class="eq-tarea" data-hecha="${t.hecha ? 1 : 0}">${t.hecha ? I.check : I.tarea}<span><b>${t.hecha ? 'Tarea hecha' : 'Tarea'}</b> · ${esc(t.para)}${t.vence && !t.hecha ? ' · vence el ' + diaMes(t.vence) : ''}${t.titulo && t.titulo !== String(m.texto || '').replace(/\s+/g, ' ').trim() ? ' · ' + esc(t.titulo) : ''}</span>
      ${!t.hecha && (mia || esEquipo()) ? `<button type="button" class="eq-link" data-a="tarea-hecha" data-id="${t.id}">Marcar hecha</button>` : ''}</div>`;
  }
  function todosLosMensajes() {
    const l = [...msjs, ...(hilo ? [hilo.raiz, ...hilo.respuestas] : []), ...((mt && mt.menciones) || [])];
    for (const w of widgets) if (w.datos) l.push(...w.datos.respuestas);
    return l;
  }
  async function tareaHecha(id) {
    try { await api(`tareas/${id}/cerrar`, { method: 'POST' }); } catch (er) { return aviso(er.message, true); }
    for (const m of todosLosMensajes()) if (m.tarea && m.tarea.id === id) m.tarea.hecha = true;
    if (mt && mt.tareas.some((t) => t.id === id)) { mt.tareas = mt.tareas.filter((t) => t.id !== id); meTocaN = Math.max(0, meTocaN - 1); }
    aviso('Tarea hecha');
    repintar();
  }
  function crearTareaDlg(id) {
    const m = todosLosMensajes().find((x) => x.id === id);
    if (!m) return;
    const gente = personas.slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
    const d = document.createElement('dialog'); d.className = 'eq-dlg';
    const campo = 'width:100%;margin-top:4px;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink);font:inherit;padding:8px 10px;min-height:40px';
    d.innerHTML = `<h3>Crear tarea</h3><p>Queda en Operación › Hoy y en "Me toca" de quien la hace. Cerrarla en un lado la cierra en el otro.</p>
      <label style="display:block;font-size:12px;font-weight:600;color:var(--ink-2)">Qué hay que hacer<br><input data-c="titulo" maxlength="200" style="${campo}" value="${esc(String(m.texto || '').replace(/\s+/g, ' ').trim().slice(0, 200))}"></label>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin-top:12px">
        <label style="font-size:12px;font-weight:600;color:var(--ink-2)">Quién la hace<br><select data-c="para" style="${campo}">${gente.map((p) => `<option value="${p.id}"${yo && p.id === yo.id ? ' selected' : ''}>${esc(p.nombre)}${yo && p.id === yo.id ? ' (yo)' : ''}</option>`).join('')}</select></label>
        <label style="font-size:12px;font-weight:600;color:var(--ink-2)">Para cuándo (opcional)<br><input type="date" data-c="vence" style="${campo}"></label></div>
      <div class="eq-err" role="alert"></div>
      <div class="eq-pie"><button type="button" class="eq-btn" data-x>Cancelar</button><button type="button" class="eq-btn p" data-ok>Crear tarea</button></div>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => d.remove());
    d.querySelector('[data-x]').onclick = () => d.close();
    const ok = d.querySelector('[data-ok]');
    ok.onclick = async () => {
      ok.disabled = true;
      try {
        const r = await api(`mensajes/${id}/tarea`, { body: { para_id: Number(d.querySelector('[data-c="para"]').value), vence: d.querySelector('[data-c="vence"]').value || undefined, titulo: d.querySelector('[data-c="titulo"]').value } });
        d.close();
        if (r.mensaje) { tomarCambio(r.mensaje); if (hilo && hilo.raiz.id === r.mensaje.id) hilo.raiz = r.mensaje; }
        menuDe = null;
        aviso('Tarea creada');
        huboMovimiento(); sincronizar().then(programar);
        repintar();
      } catch (er) { d.querySelector('.eq-err').textContent = er.message; ok.disabled = false; }
    };
    d.showModal();
  }

  // ---------- tarjetas: la del objeto (pedido, lead, viaje) y la de aprobación ----------
  // Sus datos vienen en m.vivo, leídos en el servidor al mostrarlas: nunca son una foto vieja.
  const usd = (c) => (c == null ? '—' : 'US$ ' + (c / 100).toLocaleString('es', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2, useGrouping: 'always' }));
  const diaMes = (iso) => { const p = String(iso || '').slice(0, 10).split('-').map(Number); return p.length === 3 && p[1] >= 1 && p[1] <= 12 && p[2] ? `${p[2]} ${MESES[p[1] - 1]}` : String(iso || ''); };
  const rango = (a, b) => (a ? diaMes(a) + (b && b !== a ? ' – ' + diaMes(b) : '') : 'sin fecha');
  const TIPO_TXT = { pedido: 'Pedido', lead: 'Lead', venta: 'Viaje' };
  const ABRIR_TXT = { pedido: 'Abrir pedido', venta: 'Abrir viaje' };
  const EST_AP = { pendiente: 'Pendiente', aprobada: 'Aprobada', cambios: 'Pidió cambios', reemplazada: 'Reemplazada' };
  let apAbierta = null;   // { id, modo: 'aprobar' | 'cambios' }: la tarjeta que está pidiendo confirmación

  function tarjetaObjeto(m) {
    const v = m.vivo || {};
    const tipo = TIPO_TXT[m.objeto_tipo] || 'Ficha';
    if (v.borrado) return `<div class="eq-obj"><span class="eq-obj-t">${tipo}</span><p>Ya no existe en el CRM.</p></div>`;
    const sub = [v.estado, v.pasajeros ? `${v.pasajeros} ${v.pasajeros === 1 ? 'pasajero' : 'pasajeros'}` : '', v.fecha_inicio ? rango(v.fecha_inicio, v.fecha_fin) : '', (v.destinos || []).join(', ')].filter(Boolean).join(' · ');
    return `<div class="eq-obj"><span class="eq-obj-t">${tipo}</span><b>${esc(v.titulo || '')}</b><p>${esc(sub)}</p>${v.url ? `<a href="${esc(v.url)}">${ABRIR_TXT[m.objeto_tipo] || 'Abrir'}</a>` : ''}</div>`;
  }

  function tarjetaAprobacion(m) {
    const v = m.vivo;
    if (!v) return '<p class="eq-borrado">Pedido de aprobación</p>';
    const p = v.pedido || {};
    const viva = v.estado === 'pendiente' && !v.caduca;
    const estado = v.caduca ? 'reemplazada' : v.estado;
    const paraMi = yo && v.pedida_a_id === yo.id;
    const cab = `<div class="eq-apr-cab">${v.urgente && viva ? '<i>Urgente ·</i>' : ''}Pedido de aprobación · para ${esc(v.pedida_a)}<span class="eq-apr-est" data-e="${estado}">${estado === 'aprobada' ? I.check : ''}${v.caduca ? 'Sin efecto' : EST_AP[estado] || estado}</span></div>`;
    const dato = (t, x) => `<div><dt>${t}</dt><dd>${x}</dd></div>`;
    const datos = `<dl>${dato('Fechas', esc(rango(p.fecha_inicio, p.fecha_fin)))}${dato('Pasajeros', p.pasajeros ?? '—')}${dato('Versión', 'v' + v.version)}
      ${v.pp_cent != null ? dato('Por persona', usd(v.pp_cent)) : ''}${v.total_cent != null ? dato('Total', usd(v.total_cent)) : ''}${v.margen_pct != null ? dato('Margen', String(v.margen_pct).replace('.', ',') + ' %') : ''}</dl>`;
    let avisos = '';
    if (viva) {
      if (v.cambio) avisos += '<div class="eq-apr-falta"><b>Cambió desde que se pidió.</b> Estos son los datos de ahora.</div>';
      if (v.usa_prueba) avisos += '<div class="eq-apr-falta">Tiene precios de prueba.</div>';
      if (v.falta_n) avisos += `<div class="eq-apr-falta"><b>Te falta:</b><ul>${(v.falta || []).map((x) => `<li>${esc(x)}</li>`).join('')}${v.falta_n > (v.falta || []).length ? `<li>y ${v.falta_n - v.falta.length} más</li>` : ''}</ul></div>`;
      else if (v.bloqueo) avisos += `<div class="eq-apr-falta">${esc(v.bloqueo)}</div>`;
    } else if (v.caduca) avisos = `<div class="eq-apr-falta">${esc(v.porque || 'Este pedido de aprobación quedó sin efecto.')}</div>`;
    else if (v.estado === 'cambios' && v.motivo) avisos = `<p class="eq-apr-nota"><small>${esc(v.resuelta_por || '')} pidió:</small>${esc(v.motivo)}</p>`;
    else if (v.estado === 'aprobada' && v.motivo) avisos = `<p class="eq-apr-nota"><small>Nota de ${esc(v.resuelta_por || '')}:</small>${esc(v.motivo)}</p>`;
    const abrir = `<a href="${esc(v.url)}">Abrir pedido</a>`;
    let pie;
    if (!viva) {
      pie = `${v.resuelta_por && !v.caduca && v.estado !== 'reemplazada' ? `${v.estado === 'aprobada' ? I.check : ''}<span>${esc(v.resuelta_por)} · ${v.resuelta_en ? etiquetaDia(v.resuelta_en).toLowerCase() + ' ' + hora(v.resuelta_en) : ''}</span>` : ''}<span class="eq-der">${abrir}</span>`;
    } else if (apAbierta && apAbierta.id === v.id && apAbierta.modo === 'aprobar') {
      pie = `<p class="eq-apr-preg">¿Aprobar la versión ${v.version} por ${usd(v.total_cent)}? Aprobada no se edita.</p><button type="button" class="eq-btn p" data-ap="si" data-id="${v.id}">Sí, aprobar</button><button type="button" class="eq-btn" data-ap="cancelar" data-id="${v.id}">No</button>`;
    } else if (apAbierta && apAbierta.id === v.id && apAbierta.modo === 'cambios') {
      pie = `<textarea data-clave="ap${v.id}" maxlength="2000" aria-label="Qué hay que cambiar" placeholder="Qué hay que cambiar (obligatorio)">${esc(borradores.get('ap' + v.id) || '')}</textarea>
        <button type="button" class="eq-btn p" data-ap="enviar" data-id="${v.id}">Enviar pedido de cambios</button><button type="button" class="eq-btn" data-ap="cancelar" data-id="${v.id}">Cancelar</button>`;
    } else {
      // Un solo botón principal: "Aprobar", y solo para la persona a la que se le pidió.
      pie = `<button type="button" class="eq-btn${paraMi ? ' p' : ''}" data-ap="aprobar" data-id="${v.id}"${v.puede_aprobar ? '' : ' disabled title="' + esc(v.bloqueo || '') + '"'}>Aprobar</button>
        <button type="button" class="eq-btn" data-ap="cambios" data-id="${v.id}">Pedir cambios</button>
        <span class="eq-der">${v.whatsapp ? `<button type="button" class="eq-link" data-ap="wa" data-id="${v.id}" title="Copia el mensaje con el link para pegárselo por WhatsApp">Copiar para WhatsApp</button>` : ''}${abrir}</span>`;
    }
    return `<div class="eq-apr" data-apr="${v.id}">${cab}<div class="eq-apr-c"><h3>${esc(p.nombre || 'Pedido')}${(p.destinos || []).length ? ' · ' + esc(p.destinos.join(', ')) : ''}</h3>${datos}
      ${v.nota ? `<p class="eq-apr-nota"><small>Nota de ${esc(v.pedida_por)}:</small>${esc(v.nota)}</p>` : ''}${avisos}</div><div class="eq-apr-pie">${pie}</div></div>`;
  }

  function buscarAp(id) {
    const todos = [...msjs, ...(hilo ? hilo.respuestas : []), ...((mt && mt.aprobaciones) || [])];
    for (const w of widgets) if (w.datos) todos.push(...w.datos.respuestas);
    return todos.find((m) => m.tipo === 'aprobacion' && m.vivo && m.vivo.id === id);
  }
  function repintar() { if (visible) pintarTodo(); for (const w of widgets) if (w.el.isConnected) pintarW(w); }
  // Vuelve a pedir todo lo que está a la vista (después de un "cambió desde que la abriste").
  async function refrescar() {
    if (sel) {
      try { const d = await api('mensajes?canal=' + sel); msjs = d.mensajes; hayMas = d.hay_mas; } catch {}
      if (hiloId) { try { hilo = await api('hilo?id=' + hiloId); } catch {} }
    }
    if (enMeToca) await cargarMeToca();
    for (const w of widgets) cargarW(w);
    repintar();
  }

  async function accionTarjeta(t) {
    const id = Number(t.dataset.id), que = t.dataset.ap;
    const m = buscarAp(id);
    if (!m) return;
    if (que === 'aprobar' || que === 'cambios') {
      apAbierta = { id, modo: que }; repintar();
      const x = document.querySelector(`[data-apr="${id}"] ${que === 'cambios' ? 'textarea' : '[data-ap="si"]'}`); if (x) x.focus({ preventScroll: true });
      return;
    }
    if (que === 'cancelar') { apAbierta = null; return repintar(); }
    if (que === 'wa') {
      try { await navigator.clipboard.writeText(m.vivo.whatsapp); aviso('Mensaje copiado: pegáselo por WhatsApp'); } catch { aviso('No se pudo copiar', true); }
      return;
    }
    if (que !== 'si' && que !== 'enviar') return;
    const caja = t.closest('.eq-apr');
    const texto = que === 'enviar' ? ((caja && caja.querySelector('textarea')) || { value: '' }).value.trim() : '';
    if (que === 'enviar' && !texto) return aviso('Escribí qué hay que cambiar', true);
    t.disabled = true;
    try {
      const d = await api(`aprobaciones/${id}/${que === 'si' ? 'aprobar' : 'pedir-cambios'}`, { body: { huella: m.vivo.huella, texto } });
      apAbierta = null; borradores.delete('ap' + id);
      if (d.mensaje) tomarCambio(d.mensaje);
      aviso(que === 'si' ? 'Aprobada. Para armar la propuesta, abrí el pedido.' : 'Pedido de cambios enviado');
      if (mt) mt.aprobaciones = mt.aprobaciones.filter((x) => !(x.vivo && x.vivo.id === id));
      meTocaN = Math.max(0, meTocaN - (yo && m.vivo.pedida_a_id === yo.id ? 1 : 0));
      // El pedido abierto en Cotizaciones se entera y se repinta con el estado nuevo.
      try { window.dispatchEvent(new CustomEvent('equipo:aprobacion', { detail: { pedido_id: d.pedido_id } })); } catch {}
    } catch (er) {
      aviso(er.message, true);
      if (er.datos && er.datos.cambio) { apAbierta = null; return refrescar(); }
    }
    repintar();
  }

  // "Pedir aprobación a…": reemplaza a "Pasar a Álvaro". Por dentro hace lo mismo y además deja la tarjeta.
  function pedirAprobacion({ cotizacion_id, falta = 0, nota = '', urgente = false, alTerminar } = {}) {
    const gente = personas.filter((p) => yo && p.id !== yo.id && (p.grupo === 'cotizador' || p.grupo === 'equipo')).sort((a, b) => (a.grupo === 'cotizador' ? 0 : 1) - (b.grupo === 'cotizador' ? 0 : 1) || a.nombre.localeCompare(b.nombre));
    if (!gente.length) return aviso('No hay a quién pedírsela: sumá a alguien en Equipo › Personas', true);
    const d = document.createElement('dialog'); d.className = 'eq-dlg';
    d.innerHTML = `<h3>Pedir aprobación</h3>
      <p>Le llega un aviso al celular y le queda en "Me toca". La tarjeta se ve en #cotizaciones y en la conversación del pedido.</p>
      <label style="display:block;font-size:12px;font-weight:600;color:var(--ink-2)">A quién<br><select data-c="a" style="width:100%;margin-top:4px">${gente.map((p) => `<option value="${p.id}">${esc(p.nombre)}${p.grupo === 'cotizador' ? ' · cotizador' : ''}</option>`).join('')}</select></label>
      ${falta ? `<p style="margin:12px 0 0">Le van a aparecer ${falta} cosa${falta > 1 ? 's' : ''} en "Te falta". Hasta resolverlas no se puede aprobar.</p>` : ''}
      <label style="display:block;font-size:12px;font-weight:600;color:var(--ink-2);margin-top:12px">Nota (opcional)<br><textarea data-c="nota" maxlength="1000" rows="3" style="width:100%;margin-top:4px;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink);font:inherit;padding:8px 10px" placeholder="Lo que tenga que saber: qué pidió el cliente, qué dudas hay…">${esc(nota)}</textarea></label>
      <label style="display:flex;gap:8px;align-items:center;margin-top:12px;min-height:32px"><input type="checkbox" data-c="urgente"${urgente ? ' checked' : ''}> Urgente</label>
      <div class="eq-err" role="alert"></div>
      <div class="eq-pie"><button type="button" class="eq-btn" data-x>Cancelar</button><button type="button" class="eq-btn p" data-ok>Pedir aprobación</button></div>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => d.remove());
    d.querySelector('[data-x]').onclick = () => d.close();
    const ok = d.querySelector('[data-ok]');
    ok.onclick = async () => {
      ok.disabled = true;
      try {
        const r = await api('aprobaciones', { body: { cotizacion_id, a_id: Number(d.querySelector('[data-c="a"]').value), nota: d.querySelector('[data-c="nota"]').value, urgente: d.querySelector('[data-c="urgente"]').checked } });
        d.close();
        aviso(`Aprobación pedida a ${r.a}`);
        huboMovimiento(); sincronizar().then(programar);
        if (alTerminar) alTerminar(r);
      } catch (er) { d.querySelector('.eq-err').textContent = er.message; ok.disabled = false; }
    };
    d.showModal();
  }

  // ---------- "Me toca" ----------
  let enMeToca = false, mt = null, meTocaN = 0, cargandoMt = false;
  async function cargarMeToca() {
    if (cargandoMt) return;
    cargandoMt = true;
    try { mt = await api('metoca'); meTocaN = mt.aprobaciones.length + mt.menciones.length + mt.tareas.length; } catch (e) { if (!mt) mt = { aprobaciones: [], menciones: [], tareas: [], error: e.message }; }
    cargandoMt = false;
    if (visible && enMeToca) { pintarConv(); pintarLista(); } else pintarContador();
  }
  function abrirMeToca() {
    sel = null; hiloId = null; hilo = null; msjs = []; enMeToca = true;
    pintarTodo();
    cargarMeToca();
  }
  function pintarMeToca(el) {
    const cab = `<header class="eq-cab"><button type="button" class="eq-ic eq-volver" data-a="volver" aria-label="Volver a la lista">${I.atras}</button>${I.bandeja}<b>Me toca</b><small>Lo que espera algo tuyo</small></header>`;
    let cuerpo;
    if (!mt) cuerpo = `<div class="eq-esq" aria-label="Cargando">${'<i></i>'.repeat(6)}</div>`;
    else if (!(mt.aprobaciones.length + mt.menciones.length + mt.tareas.length)) cuerpo = `<div class="eq-vacio"><b>No hay nada esperándote</b>${mt.error ? esc(mt.error) : 'Acá aparecen las aprobaciones que te piden, cuando te nombran y tus tareas.'}</div>`;
    else {
      cuerpo = '';
      if (mt.aprobaciones.length) cuerpo += `<h3 class="eq-mt-sec">Aprobaciones que te pidieron · ${mt.aprobaciones.length}</h3>${mt.aprobaciones.map((m) => `<div class="eq-mt-ap">${tarjetaAprobacion(m)}<button type="button" class="eq-link" data-a="mt-abrir" data-c="${m.canal_id}" data-h="${m.hilo_id || m.id}">Ver la conversación del pedido</button></div>`).join('')}`;
      if (mt.menciones.length) cuerpo += `<h3 class="eq-mt-sec">Te nombraron · ${mt.menciones.length}</h3>${mt.menciones.map((m) => {
        const c = canales.find((x) => x.id === m.canal_id);
        return `<div class="eq-mt-fila"><span class="eq-av g" aria-hidden="true">${esc(iniciales(m.autor))}</span>
          <div class="eq-mt-t"><b>${esc(m.autor)}</b> <small>${m.canal ? 'en #' + esc(m.canal) : 'por mensaje directo'} · ${etiquetaDia(m.creado_en).toLowerCase()} ${hora(m.creado_en)}</small><p>${formato(m.texto, c)}</p></div>
          <div class="eq-mt-acc"><button type="button" class="eq-btn" data-a="mt-abrir" data-c="${m.canal_id}" data-h="${m.hilo_id || m.id}">Abrir</button><button type="button" class="eq-btn" data-a="mt-listo" data-id="${m.mencion_id}">Listo</button></div></div>`;
      }).join('')}`;
      if (mt.tareas.length) cuerpo += `<h3 class="eq-mt-sec">Tus tareas · ${mt.tareas.length}</h3>${mt.tareas.map((t) => `<div class="eq-mt-fila">
          <div class="eq-mt-t"><b>${esc(t.titulo)}</b> <small>${t.vence ? 'vence el ' + diaMes(t.vence) : 'sin fecha'}${t.por ? ' · la pidió ' + esc(t.por) : ''}${t.prioridad === 'urgente' ? ' · urgente' : ''}</small>${t.nota ? `<p>${esc(t.nota)}</p>` : ''}</div>
          <div class="eq-mt-acc">${t.venta_id ? `<a class="eq-btn" href="#/op/venta/${encodeURIComponent(t.venta_id)}">Abrir la venta</a>` : ''}<button type="button" class="eq-btn" data-a="tarea-hecha" data-id="${t.id}">Hecha</button></div></div>`).join('')}`;
    }
    const foco = focoActual(el);
    el.innerHTML = `${cab}<div class="eq-msjs eq-mt" id="eq-msjs">${cuerpo}</div>`;
    devolverFoco(el, foco);
  }
  async function mencionLista(id) {
    try { await api(`menciones/${id}/listo`, { method: 'POST' }); } catch (er) { return aviso(er.message, true); }
    if (mt) mt.menciones = mt.menciones.filter((m) => m.mencion_id !== id);
    meTocaN = Math.max(0, meTocaN - 1);
    pintarConv(); pintarLista();
  }

  // ---------- la conversación de un pedido, lead o viaje, metida en su ficha ----------
  // window.equipo.montar(elemento, 'pedido' | 'lead' | 'venta', id). Sin <form> adentro: las fichas ya son un form.
  const widgets = new Set();
  const QUE_TXT = { pedido: 'este pedido', lead: 'este lead', venta: 'este viaje' };
  function montar(el, tipo, id) {
    if (!el) return;
    for (const w of widgets) if (w.el === el || !w.el.isConnected) widgets.delete(w);
    if (!activo || !yo) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    const w = { el, tipo, id: String(id), datos: null, error: '', clave: 'o' + tipo + id, enviando: false };
    widgets.add(w);
    if (!el.dataset.eqListo) {
      el.dataset.eqListo = '1';
      el.addEventListener('click', (e) => {
        const t = e.target.closest('button'); const mio = [...widgets].find((x) => x.el === el);
        if (!t || !mio) return;
        if (t.dataset.ap) return accionTarjeta(t);
        if (t.dataset.arch) return abrirArchivo(t);
        if (t.dataset.a === 'tarea-hecha') return tareaHecha(Number(t.dataset.id));
        if (t.dataset.w === 'enviar') return enviarW(mio);
      });
      el.addEventListener('keydown', (e) => {
        const mio = [...widgets].find((x) => x.el === el);
        if (mio && e.target.matches && e.target.matches('[data-w-esc] textarea') && e.key === 'Enter' && !e.shiftKey && !e.isComposing && !tactil()) { e.preventDefault(); e.stopPropagation(); enviarW(mio); }
      });
      el.addEventListener('input', (e) => { const t = e.target; if (t.matches && t.matches('textarea[data-clave]')) { borradores.set(t.dataset.clave, t.value); if (t.closest('[data-w-esc]')) crecer(t); } });
    }
    pintarW(w); cargarW(w);
    huboMovimiento(); programar();
  }
  async function cargarW(w) {
    try { w.datos = await api(`objeto?tipo=${w.tipo}&id=${encodeURIComponent(w.id)}`); w.error = ''; }
    catch (e) { w.error = e.status === 403 ? 'no' : e.message; }
    if (w.el.isConnected && widgets.has(w)) pintarW(w);
  }
  function pintarW(w) {
    if (w.error === 'no') { w.el.hidden = true; w.el.innerHTML = ''; return; }   // este acceso no ve esa conversación
    const d = w.datos, que = QUE_TXT[w.tipo] || 'esto';
    const c = d ? canales.find((x) => x.id === d.canal_id) : null;
    const vieja = w.el.querySelector('.eq-msjs');
    const abajo = !vieja || pegadoAbajo(vieja), pos = vieja ? vieja.scrollTop : 0;
    const foco = focoActual(w.el);
    const cuerpo = !d ? (w.error ? `<div class="eq-vacio">${esc(w.error)}</div>` : `<div class="eq-esq" aria-label="Cargando">${'<i></i>'.repeat(3)}</div>`)
      : d.respuestas.length ? listaMensajes(d.respuestas, c, true, true)
      : `<div class="eq-vacio"><b>Todavía nadie escribió sobre ${que}</b>Lo que escribas acá también se ve en #${esc(d.canal)}.</div>`;
    w.el.innerHTML = `<div class="eq eq-w"><header class="eq-cab eq-w-cab"><b>Conversación del equipo</b><small>${d ? '#' + esc(d.canal) : ''}</small>
        <span class="eq-w-links">${(d ? d.hermanos : []).map((h) => `<a href="${esc(h.url)}">${TIPO_TXT[h.tipo] || ''}: ${esc(h.titulo)}</a>`).join('')}${d && d.raiz ? `<a href="#/equipo/${d.canal_id}/h/${d.raiz.id}">Abrir en Equipo</a>` : ''}</span></header>
      <div class="eq-msjs" role="log" aria-live="polite" aria-label="Conversación del equipo">${cuerpo}</div>
      <div class="eq-esc" data-w-esc><textarea rows="1" maxlength="4000" placeholder="Escribirle al equipo sobre ${que}" aria-label="Escribirle al equipo sobre ${que}" data-clave="${w.clave}">${esc(borradores.get(w.clave) || '')}</textarea>
        <div class="eq-barra"><span class="eq-ayuda">Enter envía · Shift+Enter baja de línea</span><button type="button" class="eq-btn p" data-w="enviar"${w.enviando ? ' disabled' : ''}>Enviar</button></div></div></div>`;
    const caja = w.el.querySelector('.eq-msjs');
    if (abajo) caja.scrollTop = caja.scrollHeight; else caja.scrollTop = pos;
    devolverFoco(w.el, foco);
    w.el.querySelectorAll('[data-w-esc] textarea').forEach(crecer);
    cargarImagenes();
  }
  async function enviarW(w) {
    const t = w.el.querySelector('[data-w-esc] textarea');
    const texto = t ? t.value.trim() : '';
    if (!texto || w.enviando) return;
    w.enviando = true; pintarW(w);
    try {
      await api('objeto', { body: { tipo: w.tipo, id: w.id, texto } });
      borradores.delete(w.clave);
      huboMovimiento();
    } catch (er) { aviso(er.message, true); }
    w.enviando = false;
    await cargarW(w);
    const caja = w.el.querySelector('.eq-msjs'); if (caja) caja.scrollTop = caja.scrollHeight;
    const t2 = w.el.querySelector('[data-w-esc] textarea'); if (t2 && !tactil()) t2.focus({ preventScroll: true });
  }
  const hayWidgetALaVista = () => [...widgets].some((w) => w.el.isConnected && w.el.offsetParent !== null);

  // ---------- datos ----------
  function tomarInicio(d) {
    activo = !!d.activo;
    if (!activo) return;
    rol = d.rol;
    if (d.elegir) { elegir = { personas: d.personas || [], puede_sumar: !!d.puede_sumar }; yo = null; return; }
    elegir = null; yo = d.yo; personas = d.personas || []; canales = d.canales || []; rev = d.rev; puedePersonas = !!d.puede_personas; meTocaN = d.me_toca || 0;
    if (yo && yo.nombre !== soy.nombre()) soy.poner(yo.nombre);
  }

  async function cargarInicio() {
    const d = await api('inicio');
    tomarInicio(d);
    return d;
  }

  async function abrirCanal(id, conHilo) {
    const c = canales.find((x) => x.id === id);
    if (!c) { sel = null; hiloId = null; hilo = null; msjs = []; pintarTodo(); return; }
    const cambia = sel !== id;
    enMeToca = false;
    sel = id;
    try { localStorage.setItem('eq_canal', String(id)); } catch {}
    if (cambia) {
      msjs = []; hayMas = false; cargandoCanal = true; leidoAlAbrir = c.no_leidos ? c.leido : 0; editando = menuDe = borrarDe = null;
      hiloId = conHilo || null; hilo = null; cargandoHilo = !!hiloId;
      pintarTodo();
      try {
        const d = await api('mensajes?canal=' + id);
        if (sel !== id) return;
        msjs = d.mensajes; hayMas = d.hay_mas;
      } catch (e) { if (sel === id) aviso(e.message, true); }
      cargandoCanal = false;
      if (sel !== id) return;
      pintarTodo();
      const caja = $('eq-msjs'); if (caja) caja.scrollTop = caja.scrollHeight;
      marcarLeido();
      if (hiloId) cargarHilo(hiloId);
      if (!angosto() && !tactil() && !hiloId) { const t = R().querySelector('#eq-conv .eq-esc textarea'); if (t) t.focus({ preventScroll: true }); }
    } else if ((conHilo || null) !== hiloId) {
      hiloId = conHilo || null; hilo = null; cargandoHilo = !!hiloId;
      pintarTodo();
      if (hiloId) cargarHilo(hiloId);
    }
  }

  async function cargarHilo(id) {
    try {
      const d = await api('hilo?id=' + id);
      if (hiloId !== id) return;
      hilo = d;
    } catch (e) {
      if (hiloId !== id) return;
      aviso(e.message, true); cargandoHilo = false; ir(sel, null, true); return;
    }
    cargandoHilo = false;
    pintarTodo();
    const caja = R().querySelector('#eq-hilo .eq-msjs'); if (caja) caja.scrollTop = caja.scrollHeight;
    if (!tactil()) { const t = R().querySelector('#eq-hilo .eq-esc textarea'); if (t) t.focus({ preventScroll: true }); }
  }

  let tLeer = null;
  function marcarLeido() {
    const c = canalSel();
    if (!c || !visible || document.visibilityState !== 'visible' || c.leido >= c.ultimo_id) return;
    const caja = $('eq-msjs');
    if (caja && !pegadoAbajo(caja)) return;
    const hasta = c.ultimo_id;
    c.leido = hasta; c.no_leidos = 0; c.menciones = 0; c.mas = false;
    pintarLista();
    clearTimeout(tLeer);
    tLeer = setTimeout(() => api('leer', { body: { canal_id: c.id, hasta } }).catch(() => {}), 400);
  }

  function poner(lista, m) {
    const i = lista.findIndex((x) => x.id === m.id);
    if (i >= 0) { lista[i] = m; return false; }
    lista.push(m); lista.sort((a, b) => a.id - b.id);
    return true;
  }

  // Aplica lo que cambió: mensajes nuevos, editados, borrados y contadores.
  function aplicar(d) {
    if (d.rev === undefined) return;
    const habia = rev;
    rev = d.rev;
    if (!d.canales) return;
    if (habia !== null && habia !== rev) huboMovimiento();
    const leidos = new Map(canales.map((c) => [c.id, c.leido]));
    canales = d.canales.map((c) => (leidos.has(c.id) && leidos.get(c.id) > c.leido ? { ...c, leido: leidos.get(c.id), no_leidos: c.id === sel ? 0 : c.no_leidos, menciones: c.id === sel ? 0 : c.menciones } : c));
    if (d.personas) personas = d.personas;
    if (sel && !canalSel()) { sel = null; hiloId = null; hilo = null; }
    // "Me toca": si cambió la cuenta o hubo movimiento, se vuelve a pedir la lista (solo si se está mirando).
    if (d.me_toca !== undefined) { const antes = meTocaN; meTocaN = d.me_toca; if (enMeToca && visible && (antes !== meTocaN || (d.cambios || []).length)) cargarMeToca(); }
    // Las conversaciones metidas en las fichas: se recargan si les llegó algo.
    for (const w of widgets) {
      if (!w.el.isConnected) { widgets.delete(w); continue; }
      const r = w.datos && w.datos.raiz;
      if (d.recargar || (d.cambios || []).some((m) => (r ? m.id === r.id || m.hilo_id === r.id : m.objeto_tipo === w.tipo && String(m.objeto_id) === w.id))) cargarW(w);
    }
    if (d.recargar && habia !== null && sel) { const id = sel, h = hiloId; sel = null; abrirCanal(id, h); return; }
    // Una aprobación se resolvió (acá o en otro dispositivo): el pedido abierto en Cotizaciones se repinta.
    for (const m of d.cambios || []) if (m.tipo === 'aprobacion' && m.vivo && m.vivo.estado !== 'pendiente' && m.vivo.pedido_id) { try { window.dispatchEvent(new CustomEvent('equipo:aprobacion', { detail: { pedido_id: m.vivo.pedido_id } })); } catch {} }
    let nuevosAjenos = 0;
    for (const m of d.cambios || []) {
      if (m.canal_id !== sel) continue;
      if (!m.hilo_id || m.en_canal) {
        const conocido = msjs.some((x) => x.id === m.id);
        if (conocido || !msjs.length || m.id > msjs[0].id || !hayMas) { if (poner(msjs, m) && !(yo && m.autor_id === yo.id)) nuevosAjenos++; }
      }
      if (!m.hilo_id && hilo && hilo.raiz.id === m.id) hilo.raiz = m;
      if (m.hilo_id && hilo && m.hilo_id === hiloId) poner(hilo.respuestas, m);
    }
    const caja = $('eq-msjs');
    const estabaAbajo = !caja || pegadoAbajo(caja);
    if (visible) {
      pintarTodo();
      if (nuevosAjenos && !estabaAbajo) { const b = $('eq-nuevos'); if (b) b.hidden = false; }
      if (estabaAbajo) marcarLeido();
    } else pintarContador();
  }

  async function sincronizar() {
    if (sincronizando || !activo || elegir || !token()) return;
    sincronizando = true;
    try {
      const d = await api('sync' + (rev === null ? '' : '?rev=' + rev));
      const estabaCaido = fallos >= 2;
      fallos = 0;
      aplicar(d);
      if (estabaCaido && visible) pintarConv();
    } catch (e) {
      if (e.status === 403 && e.datos && e.datos.elegir) { try { await cargarInicio(); } catch {} if (visible) pintarTodo(); }
      else if (e.status === 401 || e.status === 404) { activo = false; }
      else { fallos++; if (fallos === 2 && visible) pintarConv(); }
    }
    sincronizando = false;
  }

  // ---------- conexión en vivo ----------
  // Un WebSocket a la Sala (Worker app-avisos). Por ahí solo llega "hay algo nuevo": los cambios se le piden
  // igual al CRM, que decide qué puede ver cada uno. Si no conecta o se cae, el chat sigue preguntando cada tanto.
  let ws = null, enVivo = false, conectando = false, intentos = 0, tReconectar = null, tLatido = null, tPong = null;
  async function conectarVivo() {
    if (!activo || !yo || elegir || ws || conectando || !('WebSocket' in window) || document.visibilityState !== 'visible') return;
    conectando = true;
    let d = null;
    try { d = await api('pase', { method: 'POST' }); } catch { d = null; }
    conectando = false;
    if (!d || !d.vivo || !d.url || !d.pase) { if (d && d.vivo === false) return; return reintentarVivo(); }   // sin Sala en este CRM: no se insiste
    let s;
    try { s = new WebSocket(d.url + '?pase=' + encodeURIComponent(d.pase)); } catch { return reintentarVivo(); }
    ws = s;
    s.onopen = () => {
      if (ws !== s) return;
      enVivo = true; intentos = 0;
      sincronizar().then(programar);   // por si algo cambió mientras conectaba
      clearInterval(tLatido);
      tLatido = setInterval(() => {
        if (ws !== s || s.readyState !== 1) return;
        try { s.send('ping'); } catch {}
        clearTimeout(tPong); tPong = setTimeout(() => { try { s.close(); } catch {} }, 10000);   // sin respuesta: está muerta
      }, 45000);
    };
    s.onmessage = (e) => {
      if (e.data === 'pong') { clearTimeout(tPong); return; }
      let m = null; try { m = JSON.parse(e.data); } catch {}
      if (m && m.t === 'rev' && m.rev !== rev) { huboMovimiento(); sincronizar().then(programar); }
    };
    const fin = () => {
      if (ws !== s) return;
      ws = null; enVivo = false; clearInterval(tLatido); clearTimeout(tPong);
      programar(); reintentarVivo();
    };
    s.onclose = fin; s.onerror = () => { try { s.close(); } catch {} };
  }
  function reintentarVivo() {
    clearTimeout(tReconectar);
    if (!activo) return;
    intentos++;
    tReconectar = setTimeout(conectarVivo, Math.min(300000, [3000, 8000, 20000, 60000][Math.min(intentos - 1, 3)] * (intentos > 4 ? 5 : 1)));
  }
  function cortarVivo() { clearTimeout(tReconectar); const s = ws; ws = null; enVivo = false; clearInterval(tLatido); clearTimeout(tPong); if (s) { try { s.close(); } catch {} } }

  // Con la sección a la vista pregunta cada 3 s mientras hay movimiento; si nadie escribe hace un minuto baja a 6 s,
  // y a los cinco minutos a 10 s. De fondo o con la pestaña tapada, cada 20 s. Cada pregunta es una llamada al
  // servidor y la cuenta tiene un tope por día: así una pantalla abierta y quieta gasta la tercera parte.
  let movimiento = Date.now();
  const huboMovimiento = () => { movimiento = Date.now(); };
  function programar() {
    clearTimeout(tPoll);
    if (!activo) return;
    const quieto = Date.now() - movimiento;
    // Con la conexión en vivo andando, preguntar es solo una red de seguridad: una vez por minuto.
    const ms = enVivo ? 60000 : (visible || hayWidgetALaVista()) && document.visibilityState === 'visible' ? (quieto < 60e3 ? 3000 : quieto < 300e3 ? 6000 : 10000) : 20000;
    tPoll = setTimeout(async () => { await sincronizar(); programar(); }, ms);
  }

  // ---------- enviar ----------
  async function mandar(q) {
    q.estado = 'enviando'; q.error = '';
    if (visible) { pintarConv(); pintarHilo(); bajar(q.hilo_id ? 'hilo' : 'canal'); }
    try {
      const d = await api('mensajes', { body: { canal_id: q.canal_id, hilo_id: q.hilo_id || undefined, texto: q.texto, archivos: (q.archivos || []).length ? q.archivos.map(({ previa, ...a }) => a) : undefined } });
      // Lo recién subido ya está en esta compu: no hace falta volver a bajarlo para mostrarlo.
      (d.mensaje.archivos || []).forEach((a, i) => { const local = (q.archivos || [])[i]; if (local && local.previa) blobs.set(a.id, local.previa); });
      cola = cola.filter((x) => x !== q);
      const m = d.mensaje;
      if (m.canal_id === sel) {
        if (!m.hilo_id) poner(msjs, m);
        else if (hilo && m.hilo_id === hiloId) {
          poner(hilo.respuestas, m);
          const raiz = msjs.find((x) => x.id === m.hilo_id);
          if (raiz) { raiz.respuestas_n = hilo.respuestas.length; raiz.ultima_respuesta_id = m.id; raiz.ultima_respuesta_en = m.creado_en; }
        }
      }
      const c = canales.find((x) => x.id === m.canal_id);
      if (c) { c.ultimo_id = Math.max(c.ultimo_id, m.id); c.leido = Math.max(c.leido, m.id); }
      leidoAlAbrir = 0;
    } catch (e) {
      q.estado = 'error'; q.error = e.status ? e.message : 'sin conexión';
      if (e.status === 403 && e.datos && e.datos.elegir) { try { await cargarInicio(); } catch {} }
    }
    if (visible) { pintarTodo(); bajar(q.hilo_id ? 'hilo' : 'canal'); }
  }
  function bajar(donde) {
    const caja = donde === 'hilo' ? R().querySelector('#eq-hilo .eq-msjs') : $('eq-msjs');
    if (caja) caja.scrollTop = caja.scrollHeight;
  }

  function enviarDe(form) {
    const t = form.querySelector('textarea');
    const texto = t.value.trim();
    const adj = adjuntos.get(t.dataset.clave) || [];
    if ((!texto && !adj.length) || !sel) return;
    const enHilo = form.dataset.donde === 'hilo';
    const q = { tmp: ++tmpId, canal_id: sel, hilo_id: enHilo ? hiloId : null, texto, archivos: adj, estado: 'enviando' };
    adjuntos.delete(t.dataset.clave);
    cola.push(q);
    borradores.delete(t.dataset.clave);
    t.value = ''; crecer(t); cerrarSug();
    mandar(q);
    t.focus({ preventScroll: true });
  }

  // ---------- autocompletar @ ----------
  function candidatos(pref) {
    const c = canalSel();
    if (!c) return [];
    const p = sinAcentos(pref);
    const lista = personas.filter((x) => yo && x.id !== yo.id && veCanal(c, x)).map((x) => ({ nombre: x.nombre, sub: GRUPO_TXT[x.grupo] || '' }));
    if (c.tipo === 'canal' && esEquipo()) lista.push({ nombre: 'todos', sub: 'avisa a todo el canal' });
    return lista.filter((x) => sinAcentos(x.nombre).startsWith(p) || sinAcentos(x.nombre).split(' ').some((w) => w.startsWith(p))).slice(0, 6);
  }
  function mirarSug(t) {
    const antes = t.value.slice(0, t.selectionStart);
    const m = antes.match(/(^|[\s(])@([\p{L}\p{N}.'-]*(?: [\p{L}\p{N}.'-]*)?)$/u);
    const donde = t.closest('form').dataset.donde;
    if (!m) return cerrarSug();
    const lista = candidatos(m[2]);
    if (!lista.length) return cerrarSug();
    sug = { en: donde, desde: antes.length - m[2].length - 1, lista, i: sug && sug.en === donde ? Math.min(sug.i, lista.length - 1) : 0 };
    pintarSug();
  }
  function pintarSug() {
    ['canal', 'hilo'].forEach((d) => {
      const caja = $('eq-auto-' + d);
      if (!caja) return;
      if (!sug || sug.en !== d) { caja.hidden = true; caja.innerHTML = ''; return; }
      caja.hidden = false;
      caja.innerHTML = sug.lista.map((x, i) => `<button type="button" role="option" aria-selected="${i === sug.i}" data-sug="${i}"><span class="eq-av">${x.nombre === 'todos' ? '@' : esc(iniciales(x.nombre))}</span>${esc(x.nombre)}<small>${esc(x.sub)}</small></button>`).join('');
    });
  }
  function cerrarSug() { if (sug) { sug = null; pintarSug(); } }
  function elegirSug(i) {
    if (!sug) return;
    const t = R().querySelector(`form[data-donde="${sug.en}"] textarea`);
    const x = sug.lista[i];
    if (!t || !x) return cerrarSug();
    const fin = t.selectionStart;
    t.value = t.value.slice(0, sug.desde) + '@' + x.nombre + ' ' + t.value.slice(fin);
    const pos = sug.desde + x.nombre.length + 2;
    t.focus({ preventScroll: true }); t.setSelectionRange(pos, pos);
    borradores.set(t.dataset.clave, t.value);
    cerrarSug();
  }

  // ---------- navegación ----------
  const rutaTxt = () => (ruta.canal ? '/' + ruta.canal + (ruta.hilo ? '/h/' + ruta.hilo : '') : '');
  function setRuta(t) {
    if (/^metoca/.test(String(t || ''))) { ruta = { canal: 'metoca', hilo: null }; return; }
    const m = String(t || '').match(/^(\d+)(?:\/h\/(\d+))?/);
    ruta = m ? { canal: Number(m[1]), hilo: m[2] ? Number(m[2]) : null } : { canal: null, hilo: null };
  }
  function ir(canal, hiloNuevo, reemplazar) {
    const h = '#/equipo' + (canal ? '/' + canal + (hiloNuevo ? '/h/' + hiloNuevo : '') : '');
    if (location.hash.split('?')[0] === h) return;
    if (reemplazar) { history.replaceState(null, '', h); setRuta(h.slice(9)); seguirRuta(); } else location.hash = h;
  }
  // Lleva la pantalla a lo que dice la URL.
  function seguirRuta() {
    if (!activo || elegir || !yo) return;
    let c = ruta.canal;
    if (!c && !angosto()) {
      // En la compu siempre hay un canal abierto: el último usado o el primero.
      let ultimo = 0; try { ultimo = Number(localStorage.getItem('eq_canal')) || 0; } catch {}
      const d = canales.find((x) => x.id === ultimo) || canales[0];
      if (d) { ir(d.id, null, true); return; }
    }
    if (c === 'metoca') { if (!enMeToca) abrirMeToca(); else pintarTodo(); return; }
    enMeToca = false;
    if (c && !canales.some((x) => x.id === c)) { ir(null, null, true); return; }
    if (!c) { sel = null; hiloId = null; hilo = null; msjs = []; pintarTodo(); return; }
    abrirCanal(c, ruta.hilo);
  }

  async function mostrar() {
    if (!R()) return;
    visible = true;
    if (!$('eq')) esqueleto();
    if (!arrancado) {
      $('eq-conv').innerHTML = `<div class="eq-esq" aria-label="Cargando">${'<i></i>'.repeat(9)}</div>`;
      await arrancarFondo();
    }
    // Sin chat (no respondió al arrancar): se sale de Equipo DESPUÉS de que irA() termine. Hecho en el
    // momento, irA() volvía a poner #/equipo al final y los dos se pasaban la dirección sin fin (CPU al 100%).
    if (!activo) { setTimeout(() => { if (location.hash.startsWith('#/equipo')) location.hash = window.crmRol === 'operativo' ? '#/op/ventas' : window.crmRol === 'cotizador' ? '#/cotizaciones/pedidos' : '#/leads/pipeline'; }, 0); return; }
    huboMovimiento();
    pintarTodo();
    seguirRuta();
    sincronizar().then(programar);
  }
  function ocultar() { if (!visible) return; visible = false; cerrarSug(); programar(); }

  // La llama el panel al iniciar sesión: decide si la sección existe y arranca el contador del menú.
  let pArranque = null;
  function arrancarFondo() {
    if (pArranque) return pArranque;
    pArranque = (async () => {
      if (!token()) { pArranque = null; return; }
      try { await cargarInicio(); } catch { activo = false; }
      arrancado = true;
      const b = document.querySelector('.nav [data-seccion="equipo"]');
      if (b) b.hidden = !activo;
      if (window.appOrdenarBarra) window.appOrdenarBarra();
      if (activo) { pintarContador(); programar(); conectarVivo(); }
    })();
    return pArranque;
  }

  // ---------- eventos ----------
  function alTocar(e) {
    const t = e.target.closest('button,[data-soy]');
    if (!t || !R().contains(t)) { if (menuDe) { menuDe = null; pintarConv(); pintarHilo(); } return; }
    if (t.dataset.ap) return accionTarjeta(t);
    if (t.dataset.arch) return abrirArchivo(t);
    if (t.dataset.sug !== undefined) return elegirSug(Number(t.dataset.sug));
    if (t.dataset.soy) return decirSoy(t.dataset.soy);
    if (t.dataset.canal) return ir(Number(t.dataset.canal), null);
    if (t.dataset.directo) return abrirDirecto(Number(t.dataset.directo));
    if (t.dataset.hilo) return ir(sel, Number(t.dataset.hilo));
    const a = t.dataset.a, id = Number(t.dataset.id);
    if (!a) return;
    if (a === 'volver') return ir(null, null);
    if (a === 'metoca') return ir('metoca', null);
    if (a === 'clip') { const f = t.closest('form').querySelector('input[data-adj]'); if (f) f.click(); return; }
    if (a === 'quitar-adj') { const l = adjuntos.get(t.dataset.clave) || []; const [q] = l.splice(Number(t.dataset.i), 1); if (q && q.previa) URL.revokeObjectURL(q.previa); pintarConv(); return pintarHilo(); }
    if (a === 'tarea') return crearTareaDlg(id);
    if (a === 'tarea-hecha') return tareaHecha(id);
    if (a === 'mt-abrir') return ir(Number(t.dataset.c), Number(t.dataset.h) || null);
    if (a === 'mt-listo') return mencionLista(id);
    if (a === 'cerrar-hilo') return ir(sel, null);
    if (a === 'bajar') { bajar('canal'); t.hidden = true; return marcarLeido(); }
    if (a === 'anteriores') return anteriores();
    if (a === 'menu') { menuDe = menuDe === id ? null : id; borrarDe = null; pintarConv(); return pintarHilo(); }
    if (a === 'editar') { editando = id; menuDe = borrarDe = null; pintarConv(); pintarHilo(); const x = R().querySelector('[data-f="editar"] textarea'); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } return; }
    if (a === 'no-editar') { editando = null; pintarConv(); return pintarHilo(); }
    if (a === 'borrar') { borrarDe = id; pintarConv(); return pintarHilo(); }
    if (a === 'borrar-no') { borrarDe = menuDe = null; pintarConv(); return pintarHilo(); }
    if (a === 'borrar-si') return borrarMensaje(id);
    if (a === 'reintentar') { const q = cola.find((x) => x.tmp === Number(t.dataset.tmp)); if (q) mandar(q); return; }
    if (a === 'descartar') { cola = cola.filter((x) => x.tmp !== Number(t.dataset.tmp)); pintarConv(); return pintarHilo(); }
    if (a === 'arroba') { const x = t.closest('form').querySelector('textarea'); const p = x.selectionStart; const sep = p && !/\s/.test(x.value[p - 1]) ? ' ' : ''; x.value = x.value.slice(0, p) + sep + '@' + x.value.slice(x.selectionEnd); x.focus(); x.setSelectionRange(p + sep.length + 1, p + sep.length + 1); return mirarSug(x); }
    if (a === 'cambiar-soy') return cambiarSoy();
    if (a === 'personas') return abrirPersonas();
  }

  function alTeclear(e) {
    const t = e.target;
    if (t.matches && t.matches('.eq-esc textarea')) {
      if (sug) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sug.i = (sug.i + (e.key === 'ArrowDown' ? 1 : -1) + sug.lista.length) % sug.lista.length; return pintarSug(); }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return elegirSug(sug.i); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return cerrarSug(); }
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !tactil()) { e.preventDefault(); return enviarDe(t.closest('form')); }
    }
    if (t.matches && t.matches('[data-f="editar"] textarea')) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); editando = null; pintarConv(); return pintarHilo(); }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !tactil()) { e.preventDefault(); return guardarEdicion(t.closest('form')); }
    }
    if (e.key === 'Escape' && hiloId && !document.querySelector('dialog[open]')) { e.preventDefault(); ir(sel, null); }
  }
  function alEscribir(e) {
    const t = e.target;
    if (!t.matches || !t.matches('textarea[data-clave]')) return;
    borradores.set(t.dataset.clave, t.value);
    if (!t.matches('.eq-esc textarea')) return;   // el texto de "pedir cambios" de una tarjeta: solo se guarda
    crecer(t);
    if (Date.now() - movimiento > 60e3) { huboMovimiento(); programar(); } else huboMovimiento();
    mirarSug(t);
  }
  function alEnviarForm(e) {
    const f = e.target;
    if (!f.dataset || !f.dataset.f) return;
    e.preventDefault();
    if (f.dataset.f === 'enviar') return enviarDe(f);
    if (f.dataset.f === 'editar') return guardarEdicion(f);
    if (f.dataset.f === 'sumarme') return sumarme(f);
  }

  async function guardarEdicion(f) {
    const id = Number(f.dataset.id), texto = f.querySelector('textarea').value.trim();
    if (!texto) return aviso('El mensaje no puede quedar vacío', true);
    const b = f.querySelector('.eq-btn.p'); if (b) b.disabled = true;
    try { const d = await api('mensajes/' + id, { method: 'PATCH', body: { texto } }); tomarCambio(d.mensaje); editando = null; }
    catch (er) { aviso(er.message, true); if (b) b.disabled = false; return; }
    pintarConv(); pintarHilo();
  }
  async function borrarMensaje(id) {
    try { const d = await api('mensajes/' + id, { method: 'DELETE' }); tomarCambio(d.mensaje); }
    catch (er) { aviso(er.message, true); }
    borrarDe = menuDe = null; pintarConv(); pintarHilo();
  }
  function tomarCambio(m) {
    const i = msjs.findIndex((x) => x.id === m.id); if (i >= 0) msjs[i] = m;
    if (hilo) { if (hilo.raiz.id === m.id) hilo.raiz = m; const j = hilo.respuestas.findIndex((x) => x.id === m.id); if (j >= 0) hilo.respuestas[j] = m; }
    for (const w of widgets) if (w.datos) { const k = w.datos.respuestas.findIndex((x) => x.id === m.id); if (k >= 0) w.datos.respuestas[k] = m; }
  }
  async function anteriores() {
    if (!msjs.length) return;
    const caja = $('eq-msjs'), alto = caja.scrollHeight;
    try {
      const d = await api(`mensajes?canal=${sel}&antes=${msjs[0].id}`);
      msjs = d.mensajes.concat(msjs); hayMas = d.hay_mas;
      pintarConv();
      const c2 = $('eq-msjs'); c2.scrollTop = c2.scrollHeight - alto;
    } catch (er) { aviso(er.message, true); }
  }
  async function abrirDirecto(pid) {
    try {
      const d = await api('directos', { body: { persona_id: pid } });
      if (!canales.some((c) => c.id === d.canal.id)) canales.push(d.canal);
      ir(d.canal.id, null);
    } catch (er) { aviso(er.message, true); }
  }

  // ---------- quién soy ----------
  async function decirSoy(nombre) {
    soy.poner(nombre);
    try { await cargarInicio(); } catch (er) { aviso(er.message, true); }
    if (window.ct && window.ct.pintarSoy) window.ct.pintarSoy();
    pintarTodo(); seguirRuta(); sincronizar().then(programar); conectarVivo();
  }
  async function sumarme(f) {
    const nombre = f.nombre.value.trim();
    if (!nombre) return;
    try { await api('personas', { body: { nombre, grupo: 'equipo' } }); await decirSoy(nombre); }
    catch (er) { aviso(er.message, true); }
  }
  function cambiarSoy() {
    const mios = personas.filter((p) => yo && p.grupo === yo.grupo);
    const d = document.createElement('dialog'); d.className = 'eq-dlg';
    d.innerHTML = `<h3>¿Quién usa este dispositivo?</h3><p>Vale para todo el CRM: chat, cotizaciones y operación.</p>
      <div class="eq-nombres" style="display:grid;gap:8px">${mios.map((p) => `<button type="button" class="eq-btn" style="min-height:44px;text-align:left" data-n="${esc(p.nombre)}"${yo && p.id === yo.id ? ' aria-current="true"' : ''}>${esc(p.nombre)}${yo && p.id === yo.id ? ' · ahora' : ''}</button>`).join('')}</div>
      <div class="eq-pie"><button type="button" class="eq-btn" data-x>Cerrar</button></div>`;
    document.body.appendChild(d);
    const cerrar = () => { d.close(); d.remove(); };
    d.addEventListener('close', () => d.remove());
    d.querySelector('[data-x]').onclick = cerrar;
    d.querySelectorAll('[data-n]').forEach((b) => (b.onclick = async () => { cerrar(); sel = null; hiloId = null; hilo = null; msjs = []; rev = null; await decirSoy(b.dataset.n); }));
    d.showModal();
  }
  // Para Cotizaciones y Operación: el mismo "¿quién sos?" con la lista cerrada. Devuelve el nombre elegido o ''.
  async function elegirSoy() {
    if (!activo) return '';
    let lista = [];
    try { const d = await api('inicio'); lista = d.elegir ? d.personas : d.personas.filter((p) => d.yo && p.grupo === d.yo.grupo); } catch { return ''; }
    return new Promise((ok) => {
      const d = document.createElement('dialog'); d.className = 'eq-dlg';
      d.innerHTML = `<h3>¿Quién usa este dispositivo?</h3><p>Queda registrado en lo que hagas. Vale para todo el CRM.</p>
        <div style="display:grid;gap:8px">${lista.map((p) => `<button type="button" class="eq-btn" style="min-height:44px;text-align:left" data-n="${esc(p.nombre)}">${esc(p.nombre)}</button>`).join('') || '<p>Todavía no hay nadie cargado con tu acceso. Pedile al equipo que te sume en Equipo › Personas.</p>'}</div>
        <div class="eq-pie"><button type="button" class="eq-btn" data-x>Cancelar</button></div>`;
      document.body.appendChild(d);
      let elegido = '';
      d.addEventListener('close', () => { d.remove(); ok(elegido); });
      d.querySelector('[data-x]').onclick = () => d.close();
      d.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => { elegido = b.dataset.n; soy.poner(elegido); d.close(); cargarInicio().then(() => { if (visible) { pintarTodo(); seguirRuta(); } }).catch(() => {}); }));
      d.showModal();
    });
  }

  // ---------- personas (solo el equipo) ----------
  async function abrirPersonas() {
    let lista;
    try { lista = (await api('personas')).personas; } catch (er) { return aviso(er.message, true); }
    const d = document.createElement('dialog'); d.className = 'eq-dlg';
    document.body.appendChild(d);
    const opciones = (g) => Object.entries({ equipo: 'Equipo', cotizador: 'Cotizador', operativo: 'Guía o chofer' }).map(([k, n]) => `<option value="${k}"${k === g ? ' selected' : ''}>${n}</option>`).join('');
    const pintar = (error) => {
      d.innerHTML = `<h3>Personas</h3><p>Quiénes pueden escribir en el chat. El acceso tiene que coincidir con el link con el que entra cada uno: así un guía no puede escribir con el nombre de alguien del equipo.</p>
        ${lista.map((p) => `<div class="eq-fila${p.activo ? '' : ' baja'}" data-p="${p.id}"><input value="${esc(p.nombre)}" maxlength="40" aria-label="Nombre" data-c="nombre"><select aria-label="Acceso de ${esc(p.nombre)}" data-c="grupo">${opciones(p.grupo)}</select>
          <button type="button" class="eq-btn" data-c="activo">${p.activo ? 'Dar de baja' : 'Reactivar'}</button></div>`).join('')}
        <form class="eq-fila" style="margin-top:16px"><input name="nombre" maxlength="40" placeholder="Nombre nuevo" aria-label="Nombre nuevo" required><select name="grupo" aria-label="Acceso">${opciones('equipo')}</select><button class="eq-btn p">Sumar</button></form>
        <div class="eq-err" role="alert">${esc(error || '')}</div>
        <div class="eq-pie"><button type="button" class="eq-btn" data-x>Listo</button></div>`;
    };
    const guardar = async (id, cuerpo) => {
      try { lista = (await api(id ? 'personas/' + id : 'personas', { method: id ? 'PATCH' : 'POST', body: cuerpo })).personas; pintar(); }
      catch (er) { pintar(er.message); }
    };
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-x]')) return d.close();
      const b = e.target.closest('[data-c="activo"]');
      if (b) { const id = Number(b.closest('[data-p]').dataset.p); const p = lista.find((x) => x.id === id); guardar(id, { activo: !p.activo }); }
    });
    d.addEventListener('change', (e) => {
      const f = e.target.closest('[data-p]'); if (!f) return;
      const c = e.target.dataset.c;
      if (c === 'nombre' || c === 'grupo') guardar(Number(f.dataset.p), { [c]: e.target.value });
    });
    d.addEventListener('submit', (e) => { e.preventDefault(); guardar(null, { nombre: e.target.nombre.value, grupo: e.target.grupo.value }); });
    d.addEventListener('close', () => { d.remove(); cargarInicio().then(() => { if (visible) pintarTodo(); }).catch(() => {}); });
    pintar();
    d.showModal();
  }

  document.addEventListener('visibilitychange', () => { if (activo && document.visibilityState === 'visible') { sincronizar().then(programar); if (visible) marcarLeido(); if (!ws) { intentos = 0; conectarVivo(); } } else programar(); });
  window.addEventListener('online', () => { if (activo && !ws) { intentos = 0; conectarVivo(); } });

  window.equipo = { mostrar, ocultar, arrancarFondo, ruta: rutaTxt, setRuta, elegirSoy, montar, pedirAprobacion, get activo() { return activo; }, get enVivo() { return enVivo; }, cortarVivo };
})();
