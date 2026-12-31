/* Setting › Instagram (#/conversacion), la parte de arriba: puntuación, fecha de viaje, días, etiqueta de ManyChat y el
   contenido que más consultas trajo en la semana. Los números salen de /api/setting/instagram
   (functions/_lib/setting-instagram.js); el top, de pfTopConsultas (panel). Debajo siguen las estadísticas de siempre. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => window.esc(s);
  const dec = (n) => (n === null || n === undefined ? '—' : n.toLocaleString('es-AR', { maximumFractionDigits: 1 }));
  const pc = (n, t) => (t ? Math.round(n / t * 100) : 0) + '%';
  const personas = (n) => `${n} ${n === 1 ? 'persona' : 'personas'}`;
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const mes = (s) => `${MESES[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;   // "2027-03" -> "mar 2027"
  const dia = (s) => `${Number(s.slice(8, 10))} ${mes(s)}`;
  const mayus = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const tono = (n) => (n >= 7 ? 'si' : n >= 5 ? 'masomenos' : 'curioso');
  const dias = (p) => (!p.dias_max ? '' : p.dias_min === p.dias_max ? String(p.dias_max) : `${p.dias_min} a ${p.dias_max}`);
  const CORTO = { 'sin seguimientos': 'Contestó sin insistirle' };
  const PERIODOS = [['', 'Todo'], ['30', '30 días'], ['90', '90 días']];
  const TOPE = 100;
  let datos = null, falla = '', periodo = '', orden = 'score', desc = true, todas = false, visible = false, pedido = 0, huella = '';
  let desg = true;
  try { desg = localStorage.getItem('ig_desgloses') !== '0'; } catch { /* sin memoria */ }

  const CSS = `
#ig-raiz .ig-tres{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1.1fr) minmax(0,1.1fr);gap:var(--s3);margin:var(--s4) 0 var(--s5)}
#ig-raiz .ig-tres .wb-panel{margin:0}
#ig-raiz .ig-tres.sin{grid-template-columns:repeat(3,minmax(0,1fr))}
#ig-raiz .ig-tres h3{font-size:12.5px;font-weight:600;color:var(--ink-3);margin:var(--s4) 0 var(--s2)}
#ig-raiz .ig-cols{display:flex;align-items:flex-end;gap:6px}
#ig-raiz .ig-c{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;text-align:center;font-size:11px;line-height:1.25;color:var(--ink-2)}
#ig-raiz .ig-c b{font-size:12.5px;color:var(--ink);font-variant-numeric:tabular-nums}
#ig-raiz .ig-c i{width:100%;max-width:44px;height:110px;margin:4px 0 6px;display:flex;align-items:flex-end;border-bottom:1px solid var(--line)}
#ig-raiz .ig-c i::before{content:"";width:100%;height:var(--h);border-radius:4px 4px 0 0;background:var(--cv-c2)}
#ig-raiz .ig-c.resta i::before{background:var(--danger)}
#ig-raiz .ig-c span{height:3.8em;overflow:hidden;overflow-wrap:break-word;max-width:100%}
#ig-raiz .ig-c small{display:block;color:var(--ink-3);font-size:10.5px}
#ig-raiz .ig-etq{margin-bottom:var(--s5)}
#ig-raiz .ig-etq h3{font-size:12.5px;font-weight:600;color:var(--ink-3);margin:0 0 var(--s2)}
#ig-raiz .ig-etq .ig-c{max-width:150px}
#ig-raiz .top-c{grid-template-columns:repeat(3,minmax(0,170px));margin-bottom:var(--s5)}
#ig-raiz .pz-cell{max-width:190px}
.ig-est-t{font-size:19px;letter-spacing:-.01em;margin:var(--s5) 0 var(--s4);padding-top:var(--s5);border-top:1px solid var(--line)}
#ig-raiz th button{all:unset;cursor:pointer}
#ig-raiz th button:focus-visible{outline:2px solid var(--glacier);outline-offset:2px}
#ig-raiz th[aria-sort]:not([aria-sort="none"]){color:var(--ink)}
#ig-raiz .ig-tabla{overflow-x:auto}
#ig-raiz .ig-q b{color:var(--ink)}
#ig-raiz .ig-q small,#ig-raiz .ig-nada{color:var(--ink-3)}
#ig-raiz .ig-q small{display:block;font-size:11.5px}
#ig-raiz tr[data-id]{cursor:pointer}
#ig-raiz .ig-pq{white-space:normal;color:var(--ink-3);font-size:12px;min-width:220px}
#ig-raiz .ig-mas{margin-top:var(--s3)}
@media (max-width:1000px){#ig-raiz .ig-tres,#ig-raiz .ig-tres.sin{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){
  #ig-raiz .ig-cols{overflow-x:auto}
  #ig-raiz .ig-c{min-width:52px}
  #ig-raiz .ig-pq,#ig-raiz .ig-en,#ig-raiz .ig-tq{display:none}
  #ig-raiz td,#ig-raiz th{padding-left:8px;padding-right:8px}
  #ig-raiz td{white-space:normal}
}`;
  document.head.appendChild(Object.assign(document.createElement('style'), { textContent: CSS }));

  function promedios(r) {
    const s = r.score, f = r.fecha, d = r.dias;
    const top = f.meses.slice().sort((a, b) => b.personas - a.personas)[0];
    return [
      ['Puntuación promedio', s.promedio === null ? '—' : dec(s.promedio) + '/10', s.personas ? `<b>${s.personas}</b> de ${r.personas} con reporte · <b>${s.altos}</b> de 7 o más, <b>${s.medios}</b> de 5 o 6, <b>${s.bajos}</b> de 4 o menos` : 'todavía no hay reportes en este período'],
      ['Fecha promedio de viaje', f.promedio ? dia(f.promedio) : '—', f.personas ? `lo dijeron <b>${f.personas}</b> · el mes más pedido es <b>${mes(top.mes)}</b>` : 'nadie dijo fecha todavía'],
      ['Días promedio', d.promedio === null ? '—' : dec(d.promedio), d.personas ? `lo dijeron <b>${d.personas}</b>` : 'nadie dijo cuántos días todavía'],
    ];
  }
  const col = (nombre, sub, valor, alto, resta) => `<div class="ig-c${resta ? ' resta' : ''}"><b>${valor}</b><i style="--h:${Math.max(alto, alto ? 3 : 0).toFixed(1)}%"></i><span title="${nombre}">${nombre}${sub ? `<small>${sub}</small>` : ''}</span></div>`;
  const cols = (titulo, xs) => `<h3>${titulo}</h3><div class="ig-cols">${xs.join('')}</div>`;

  function detalle(r) {
    const s = r.score, alto = (xs, v) => v / Math.max(...xs, 0.01) * 100, uno = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
    const ap = s.senales.map((x) => Math.abs(x.aporte)), m = r.fecha.meses.slice(0, 8), pm = m.map((x) => x.personas), pd = r.dias.tramos.map((x) => x.personas);
    return [
      s.personas ? cols('Cuánto suma cada cosa, y a cuántos les suma', s.senales.map((x) => col(esc(mayus(CORTO[x.nombre] || x.nombre)), pc(x.personas, s.personas), (x.aporte < 0 ? '−' : '+') + Math.abs(x.aporte).toLocaleString('es-AR', uno), alto(ap, Math.abs(x.aporte)), x.aporte < 0))) : '',
      (m.length ? cols('En qué mes quieren viajar', m.map((x) => col(mayus(mes(x.mes)), '', x.personas, alto(pm, x.personas)))) : '')
        + (r.fecha.pasadas ? `<p class="pf2-sub">${personas(r.fecha.pasadas)} con fecha que ya pasó: no ${r.fecha.pasadas === 1 ? 'entra' : 'entran'} en el promedio</p>` : ''),
      r.dias.personas ? cols('Cuántos días quieren', r.dias.tramos.map((x) => col(x.tramo, '', x.personas, alto(pd, x.personas)))) : '',
    ];
  }
  // Por etiqueta de ManyChat: cuántas personas trajo cada una y con qué puntuación.
  function etiquetas() {
    const g = new Map();
    for (const p of datos.personas) { const nom = p.etiqueta || 'Sin etiqueta', k = p.etiqueta && window.pfEtq ? window.pfEtq(nom) : nom, x = g.get(k) || { nom, n: 0, s: [] }; x.n++; if (p.score) x.s.push(p.score); g.set(k, x); }
    const xs = [...g].sort((a, b) => (a[0] === 'Sin etiqueta') - (b[0] === 'Sin etiqueta') || b[1].n - a[1].n), ver = xs.slice(0, 8), max = Math.max(...ver.map(([, x]) => x.n), 1);
    return `<section class="wb-panel ig-etq">${cols('Personas por etiqueta de ManyChat' + (xs.length > 8 ? `, las 8 primeras de ${xs.length}` : ''), ver.map(([, x]) => col(esc(x.nom), x.s.length ? `puntuación ${dec(x.s.reduce((a, b) => a + b, 0) / x.s.length)}` : '', x.n, x.n / max * 100)))}</section>`;
  }
  // Las 3 piezas que más consultas trajeron en 7 días; si no hubo ninguna, las de 30.
  function top() {
    if (!window.pfTopConsultas) return '';
    let t = window.pfTopConsultas(hace(6), '', 3), sub = 'en los últimos 7 días';
    if (!t.items.length) { t = window.pfTopConsultas(hace(29), '', 3); sub = 'esta semana no hubo consultas con pieza: esto es de los últimos 30 días'; }
    window.pfTraerFotosFaltantes(t.items.map((x) => x.p));
    return `<div class="ag-sec-h"><h2>Lo que más consultas trajo <span class="hint">· ${t.items.length ? sub : 'últimos 30 días'}</span></h2><button type="button" class="btn btn-ghost btn-sm" data-ig-perf>Ver en Performance</button></div>
      ${t.items.length ? window.pfTopHtml(t.items) : '<div class="wb-panel"><div class="pf2-empty">Ninguna consulta de estos días tiene la etiqueta de una pieza.</div></div>'}`;
  }

  const COLS = [['nombre', 'Persona'], ['score', 'Puntuación'], ['viaje_dia', 'Quiere viajar'], ['dias_max', 'Días'], ['etiqueta', 'Etiqueta de ManyChat', 'ig-tq'], ['entro', 'Escribió', 'ig-en'], ['desglose', 'Por qué esa puntuación', 'ig-pq']];
  function filas() {
    const v = (p) => (orden === 'nombre' ? (p.nombre || p.ig).toLowerCase() : p[orden]);
    return datos.personas.slice().sort((a, b) => {
      const x = v(a), y = v(b), nx = x === null || x === '', ny = y === null || y === '';
      if (nx || ny) return nx - ny;   // sin dato, siempre al final
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'es')) * (desc ? -1 : 1);
    });
  }
  function tabla() {
    const todo = filas(), xs = todas ? todo : todo.slice(0, TOPE), nada = '<span class="ig-nada">—</span>';
    return `<div class="cv-tblwrap ig-tabla"><table><thead><tr>${COLS.map(([k, n, c]) => `<th class="${c || ''}"${k === 'desglose' ? '' : ` aria-sort="${orden === k ? (desc ? 'descending' : 'ascending') : 'none'}"`}>${k === 'desglose' ? n
      : `<button type="button" data-orden="${k}">${n}${orden === k ? (desc ? ' ↓' : ' ↑') : ''}</button>`}</th>`).join('')}</tr></thead>
      <tbody>${xs.map((p) => `<tr${p.lead_id ? ` data-id="${p.lead_id}" tabindex="0"` : ''}>
        <td class="ig-q"><b>${esc(p.nombre || (p.ig ? '@' + p.ig : 'Sin nombre'))}</b>${p.nombre && p.ig ? `<small>@${esc(p.ig)}</small>` : ''}</td>
        <td>${p.score ? `<span class="chip" data-score="${tono(p.score)}">${p.score}/10</span>` : '<span class="ig-nada">Sin reporte</span>'}</td>
        <td>${esc(p.viaje) || nada}</td><td>${dias(p) || nada}</td>
        <td class="ig-tq">${p.lead_id && window.agOptsEtiqueta ? `<select class="pz-cell" data-etq="${p.lead_id}" aria-label="Etiqueta de ManyChat">${window.agOptsEtiqueta(p.etiqueta)}</select>` : esc(p.etiqueta) || nada}</td>
        <td class="ig-en">${p.entro ? dia(p.entro) : nada}</td><td class="ig-pq">${esc(p.desglose)}</td></tr>`).join('')}</tbody></table></div>
      ${todo.length > xs.length ? `<button type="button" class="btn btn-ghost btn-sm ig-mas" data-todas>Ver las ${todo.length}</button>` : ''}`;
  }

  function pintar() {
    const r = $('ig-raiz');
    if (!r || !visible) return;
    const cab = `<div class="ag-sec-h cv-toolbar-top"><div class="cv-vswitch" role="group" aria-label="Período">${PERIODOS.map(([v, n]) => `<button type="button" data-per="${v}" aria-current="${v === periodo}">${n}</button>`).join('')}</div>
      <button type="button" class="ag-chk" data-desg role="switch" aria-checked="${desg}"><span class="ag-chk-box" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>Desgloses</button><span class="spacer"></span>
      <span class="hint">${datos ? `${personas(datos.resumen.personas)} · por cuándo ${datos.resumen.personas === 1 ? 'escribió' : 'escribieron'} por primera vez` : ''}</span></div>`;
    const vacio = (t) => `<div class="wb-panel"><div class="pf2-empty">${t}</div></div>`;
    let h;
    if (!datos) h = cab + vacio(falla ? 'No se pudo cargar: ' + esc(falla) : 'Cargando…');
    else if (!datos.personas.length) h = cab + vacio('Nadie escribió por Instagram en este período.') + top();
    else {
      const det = desg ? detalle(datos.resumen) : ['', '', ''];
      h = `${cab}<div class="ig-tres${desg ? '' : ' sin'}">${promedios(datos.resumen).map(([l, v, s], i) => `<section class="wb-panel"><div class="pf2-lbl">${l}</div><div class="pf2-val">${v}</div><div class="pf2-sub">${s}</div>${det[i]}</section>`).join('')}</div>
        ${desg ? etiquetas() : ''}${top()}
        <div class="ag-sec-h"><h2>Persona por persona</h2><span class="hint">tocá una para abrir su ficha</span></div>${tabla()}`;
    }
    // El panel repinta solo cada tanto: si nada cambió no se toca, para no perder el foco ni el scroll de la tabla.
    if (h !== huella) { huella = h; r.innerHTML = h; }
  }

  const hace = (n) => new Date(Date.now() - 5 * 36e5 - n * 864e5).toISOString().slice(0, 10);   // fecha de Perú
  async function cargar() {
    const mio = ++pedido;
    try {
      const d = await window.api('/api/setting/instagram' + (periodo ? '?desde=' + hace(Number(periodo)) : ''));
      if (mio !== pedido) return;
      datos = d; falla = '';
    } catch (e) { if (mio !== pedido) return; falla = e.message; datos = null; }
    pintar();
  }
  function abrir(e) { if (e.target.closest('select')) return; const f = e.target.closest('tr[data-id]'); if (f) window.abrirDrawer(Number(f.dataset.id)); }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#ig-raiz')) return;
    const p = e.target.closest('[data-per]'), o = e.target.closest('[data-orden]');
    if (p) { periodo = p.dataset.per; datos = null; todas = false; pintar(); cargar(); }
    else if (o) { const k = o.dataset.orden; desc = orden === k ? !desc : k === 'score' || k === 'entro' || k === 'dias_max'; orden = k; pintar(); const b = document.querySelector(`#ig-raiz [data-orden="${k}"]`); if (b) b.focus(); }
    else if (e.target.closest('[data-desg]')) { desg = !desg; try { localStorage.setItem('ig_desgloses', desg ? '1' : '0'); } catch { /* sin memoria */ } pintar(); }
    else if (e.target.closest('[data-ig-perf]')) { location.hash = '#/performance/informe'; }
    else if (e.target.closest('[data-todas]')) { todas = true; pintar(); }
    else abrir(e);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches && e.target.matches('#ig-raiz tr[data-id]')) abrir(e); });

  document.addEventListener('change', async (e) => {
    const c = e.target.closest && e.target.closest('#ig-raiz select[data-etq]');
    if (!c) return;
    const id = Number(c.dataset.etq), valor = c.value;
    c.blur();
    await window.agInlinePatch(id, 'etiqueta_manychat', valor);   // guarda y avisa si no pudo
    cargar();
  });

  window.igSetting = {
    mostrar() { visible = true; pintar(); cargar(); },
    ocultar() { visible = false; },
    repintar() { const a = document.activeElement; if (visible && !(a && a.matches('#ig-raiz select'))) pintar(); },
    recargar() { if (visible) cargar(); },
  };
})();
