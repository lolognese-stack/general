/* Setting › Instagram (#/instagram): puntuación, fecha de viaje y días de las personas que llegan por Instagram.
   Los números salen de /api/setting/instagram (functions/_lib/setting-instagram.js). Setting › General muestra
   los mismos tres promedios, con su propio filtro de fechas. */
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
  const PERIODOS = [['', 'Todo'], ['30', '30 días'], ['90', '90 días']];
  const TOPE = 100;
  let datos = null, falla = '', periodo = '', orden = 'score', desc = true, todas = false, visible = false, pedido = 0;

  const CSS = `
#view-instagram .ig-tres{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--s3);margin:var(--s4) 0 var(--s5)}
#view-instagram .ig-tres .wb-panel{margin:0}
#view-instagram .ig-tres h3{font-size:12.5px;font-weight:600;color:var(--ink-3);margin:var(--s4) 0 var(--s2)}
#view-instagram .ig-b{display:grid;grid-template-columns:minmax(92px,1.5fr) 1fr auto;gap:10px;align-items:center;font-size:12.5px;padding:4px 0;color:var(--ink-2)}
#view-instagram .ig-b i{display:block;height:8px;border-radius:4px;background:var(--surface-sunk);overflow:hidden}
#view-instagram .ig-b i::before{content:"";display:block;height:100%;width:var(--w);border-radius:4px;background:var(--cv-c2)}
#view-instagram .ig-b.resta i::before{background:var(--danger)}
#view-instagram .ig-b b{font-variant-numeric:tabular-nums;color:var(--ink);min-width:44px;text-align:right}
#view-instagram .ig-b small{color:var(--ink-3);font-size:11px}
#view-instagram th button{all:unset;cursor:pointer}
#view-instagram th button:focus-visible{outline:2px solid var(--glacier);outline-offset:2px}
#view-instagram th[aria-sort]:not([aria-sort="none"]){color:var(--ink)}
#view-instagram .ig-tabla{overflow-x:auto}
#view-instagram .ig-q b{color:var(--ink)}
#view-instagram .ig-q small,#view-instagram .ig-nada{color:var(--ink-3)}
#view-instagram .ig-q small{display:block;font-size:11.5px}
#view-instagram tr[data-id]{cursor:pointer}
#view-instagram .ig-pq{white-space:normal;color:var(--ink-3);font-size:12px;min-width:220px}
#view-instagram .ig-mas{margin-top:var(--s3)}
#cv-instagram .pf2-card{padding-bottom:var(--s4)}
@media (max-width:1000px){#view-instagram .ig-tres{grid-template-columns:1fr}}
@media (max-width:640px){
  #view-instagram .ig-pq,#view-instagram .ig-en{display:none}
  #view-instagram td,#view-instagram th{padding-left:8px;padding-right:8px}
  #view-instagram td{white-space:normal}
}`;
  document.head.appendChild(Object.assign(document.createElement('style'), { textContent: CSS }));

  // Los tres promedios: los mismos textos acá y en General.
  function promedios(r) {
    const s = r.score, f = r.fecha, d = r.dias;
    const top = f.meses.slice().sort((a, b) => b.personas - a.personas)[0];
    return [
      ['Puntuación promedio', s.promedio === null ? '—' : dec(s.promedio) + '/10', s.personas ? `<b>${s.personas}</b> de ${r.personas} con reporte · <b>${s.altos}</b> de 7 o más, <b>${s.medios}</b> de 5 o 6, <b>${s.bajos}</b> de 4 o menos` : 'todavía no hay reportes en este período'],
      ['Fecha promedio de viaje', f.promedio ? dia(f.promedio) : '—', f.personas ? `lo dijeron <b>${f.personas}</b> · el mes más pedido es <b>${mes(top.mes)}</b>` : 'nadie dijo fecha todavía'],
      ['Días promedio', d.promedio === null ? '—' : dec(d.promedio), d.personas ? `lo dijeron <b>${d.personas}</b>` : 'nadie dijo cuántos días todavía'],
    ];
  }
  const barra = (nombre, sub, valor, ancho, resta) => `<div class="ig-b${resta ? ' resta' : ''}"><span>${nombre}${sub ? `<small> · ${sub}</small>` : ''}</span><i style="--w:${Math.max(ancho, ancho ? 3 : 0).toFixed(1)}%"></i><b>${valor}</b></div>`;

  function detalle(r) {
    const s = r.score, maxA = Math.max(...s.senales.map((x) => Math.abs(x.aporte)), 0.01);
    const puntos = !s.personas ? '' : `<h3>Cuánto suma cada cosa, y a cuántos les suma</h3>${s.senales.map((x) => barra(esc(mayus(x.nombre)), pc(x.personas, s.personas),
      (x.aporte < 0 ? '−' : '+') + Math.abs(x.aporte).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }), Math.abs(x.aporte) / maxA * 100, x.aporte < 0)).join('')}`;
    const m = r.fecha.meses, maxM = Math.max(...m.map((x) => x.personas), 1), maxD = Math.max(...r.dias.tramos.map((x) => x.personas), 1);
    const fechas = `${m.length ? `<h3>En qué mes quieren viajar</h3>${m.map((x) => barra(mayus(mes(x.mes)), '', x.personas, x.personas / maxM * 100)).join('')}` : ''}
      ${r.fecha.pasadas ? `<p class="pf2-sub">${personas(r.fecha.pasadas)} con fecha que ya pasó: no ${r.fecha.pasadas === 1 ? 'entra' : 'entran'} en el promedio</p>` : ''}`;
    const cuantos = r.dias.personas ? `<h3>Cuántos días quieren</h3>${r.dias.tramos.map((x) => barra(x.tramo, '', x.personas, x.personas / maxD * 100)).join('')}` : '';
    return [puntos, fechas, cuantos];
  }

  const COLS = [['nombre', 'Persona'], ['score', 'Puntuación'], ['viaje_dia', 'Quiere viajar'], ['dias_max', 'Días'], ['entro', 'Escribió', 'ig-en'], ['desglose', 'Por qué esa puntuación', 'ig-pq']];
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
        <td class="ig-en">${p.entro ? dia(p.entro) : nada}</td><td class="ig-pq">${esc(p.desglose)}</td></tr>`).join('')}</tbody></table></div>
      ${todo.length > xs.length ? `<button type="button" class="btn btn-ghost btn-sm ig-mas" data-todas>Ver las ${todo.length}</button>` : ''}`;
  }

  function pintar() {
    const r = $('view-instagram');
    if (!r || !visible) return;
    const cab = `<div class="ag-sec-h cv-toolbar-top"><div class="cv-vswitch" role="group" aria-label="Período">${PERIODOS.map(([v, n]) => `<button type="button" data-per="${v}" aria-current="${v === periodo}">${n}</button>`).join('')}</div>
      <span class="hint">${datos ? `${personas(datos.resumen.personas)} · por cuándo ${datos.resumen.personas === 1 ? 'escribió' : 'escribieron'} por primera vez` : ''}</span></div>`;
    if (!datos) { r.innerHTML = cab + `<div class="wb-panel"><div class="pf2-empty">${falla ? 'No se pudo cargar: ' + esc(falla) : 'Cargando…'}</div></div>`; return; }
    if (!datos.personas.length) { r.innerHTML = cab + '<div class="wb-panel"><div class="pf2-empty">Nadie escribió por Instagram en este período.</div></div>'; return; }
    const det = detalle(datos.resumen);
    r.innerHTML = `${cab}<div class="ig-tres">${promedios(datos.resumen).map(([l, v, s], i) => `<section class="wb-panel"><div class="pf2-lbl">${l}</div><div class="pf2-val">${v}</div><div class="pf2-sub">${s}</div>${det[i]}</section>`).join('')}</div>
      <div class="ag-sec-h"><h2>Persona por persona</h2><span class="hint">tocá una para abrir su ficha</span></div>${tabla()}`;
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
  function abrir(e) { const f = e.target.closest('tr[data-id]'); if (f) window.abrirDrawer(Number(f.dataset.id)); }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-ig-ver]')) return window.irA('instagram');
    if (!e.target.closest('#view-instagram')) return;
    const p = e.target.closest('[data-per]'), o = e.target.closest('[data-orden]');
    if (p) { periodo = p.dataset.per; datos = null; todas = false; pintar(); cargar(); }
    else if (o) { const k = o.dataset.orden; desc = orden === k ? !desc : k === 'score' || k === 'entro' || k === 'dias_max'; orden = k; pintar(); const b = document.querySelector(`#view-instagram [data-orden="${k}"]`); if (b) b.focus(); }
    else if (e.target.closest('[data-todas]')) { todas = true; pintar(); }
    else abrir(e);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches && e.target.matches('#view-instagram tr[data-id]')) abrir(e); });

  // General: los mismos promedios, para las personas que escribieron en las fechas elegidas ahí.
  let gQ = null;
  async function general(desde, hasta) {
    const c = $('cv-instagram'), q = desde ? `?desde=${desde}&hasta=${hasta}` : '';
    if (!c || gQ === q) return;
    gQ = q;
    try {
      const { resumen } = await window.api('/api/setting/instagram' + q);
      if (gQ !== q) return;
      c.innerHTML = promedios(resumen).map(([l, v, s]) => `<div class="pf2-card"><div class="pf2-lbl">${l}</div><div class="pf2-val">${v}</div><div class="pf2-sub">${s}</div></div>`).join('');
    } catch (e) { if (gQ === q) { gQ = null; c.innerHTML = `<div class="pf2-empty">No se pudo cargar: ${esc(e.message)}</div>`; } }
  }

  window.igSetting = {
    mostrar() { visible = true; pintar(); cargar(); },
    ocultar() { visible = false; },
    recargar() { gQ = null; if (visible) cargar(); },
    general,
  };
})();
