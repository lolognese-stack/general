/* Operación (Goat y Álvaro): cada venta es un viaje con su llegada, su día de Machu Picchu y sus reservas.
   Sección del panel #/operacion/hoy | calendario | viajes | ideas | viaje/<id>. Pensada primero para el celular.
   Habla con /api/op/operacion/*. Las ventanas, los pagos y la venta nueva son los de op-4c1f6a.js (window.op.ui). */
(function () {
  'use strict';
  const R = () => document.getElementById('view-operacion');
  const U = () => window.op.ui, esc = (s) => U().esc(s);
  const api = (r, opt) => U().api('operacion/' + r, opt);
  const esAdmin = () => window.crmRol === 'admin';
  const falla = (e) => U().aviso(e.message || String(e), true);
  const TABS = [['hoy', 'Hoy'], ['calendario', 'Calendario'], ['viajes', 'Viajes'], ['ideas', 'Ideas']];
  let ruta = { tab: 'hoy', id: null }, vuelta = 'hoy', pantalla = 'Hoy', mes = '', dia = '', busca = '', soloFalta = false, viaje = null, pedido = 0;

  // ---------- fechas ----------
  const hoyISO = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const mas = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const entre = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const sem = (f) => new Date(f + 'T12:00:00Z').getUTCDay();
  const fc = (f) => (f ? `${Number(f.slice(8))} ${MESES[Number(f.slice(5, 7)) - 1].slice(0, 3)}` : 'sin fecha');
  const fl = (f) => (f === hoyISO() ? 'Hoy' : f === mas(hoyISO(), 1) ? 'Mañana' : `${DIAS[sem(f)][0].toUpperCase()}${DIAS[sem(f)].slice(1)} ${fc(f)}`);
  const viajaEn = (n) => (n > 1 ? `viaja en ${n} días` : n === 1 ? 'viaja mañana' : n === 0 ? 'viaja hoy' : 'está de viaje');
  const pax = (n) => `${n} ${n === 1 ? 'pasajero' : 'pasajeros'}`;
  const CIRCUITOS = [['', 'Sin aclarar'], ['1-A', '1-A Montaña Machu Picchu'], ['1-B', '1-B Terraza superior'], ['1-C', '1-C Portada Intipunku'], ['1-D', '1-D Puente Inka'], ['2-A', '2-A Clásico'], ['2-B', '2-B Terraza inferior'], ['3-A', '3-A Huayna Picchu'], ['3-B', '3-B Realeza'], ['3-C', '3-C Gran Caverna'], ['3-D', '3-D Huchuy Picchu']];
  const EST = { falta: 'Falta', pedido: 'Pedido', listo: 'Listo', no_va: 'No hace falta' };
  const ir = (r) => { location.hash = '#/operacion/' + r; };
  const aViaje = (id) => `#/operacion/viaje/${encodeURIComponent(id)}`;
  const estado = (e, t) => (e && e !== 'no_va' ? `<span class="on-est ${e}">${t}: ${EST[e].toLowerCase()}</span>` : '');
  const sena = (v) => (v.sena ? '' : ' <span class="on-chip">sin seña</span>');

  // ---------- pantallas ----------
  const marco = (html) => { const c = document.getElementById('on-body'); if (c) c.innerHTML = html; return c; };
  const vacio = (t) => `<p class="on-vacio">${t}</p>`;
  const bloque = (t, html, extra = '') => `<section class="on-card"><div class="on-h"><h3>${t}</h3>${extra}</div>${html}</section>`;

  async function vistaHoy() {
    const h = await api('hoy'), dias = [h.hoy, mas(h.hoy, 1)];
    const fila = (v, f, der, sub) => `<a class="on-fila" href="${aViaje(v.id)}"><span class="on-hora">${der}</span><span class="on-tx"><b>${esc(v.nombre)}</b>${sena(v)}<small>${pax(v.pax)}${sub ? ' · ' + sub : ''}</small></span></a>`;
    const grupo = (xs, fecha, pinta) => dias.map((d) => { const l = xs.filter((x) => fecha(x) === d); return l.length ? `<h4>${fl(d)}</h4>${l.map(pinta).join('')}` : ''; }).join('');
    const total = h.falta.reduce((a, v) => a + v.cosas.length, 0);
    return () => {
      const c = marco(`${h.problemas.map((p) => `<div class="on-alerta"><b>Problema: ${esc(p.nombre)}</b><p>${esc(p.texto)}</p><small>${esc(p.autor || '')}</small><div class="on-acc"><a class="btn btn-sm btn-ghost" href="${aViaje(p.venta_id)}">Ver el viaje</a><button class="btn btn-sm btn-ghost" data-res="${p.id}">Ya está resuelto</button></div></div>`).join('')}
        ${h.anular.map((v) => `<div class="on-alerta"><b>Se canceló la venta de ${esc(v.nombre)}</b><p>Viajaba el ${fc(v.fecha_inicio)} y tenía ${v.n === 1 ? 'una reserva pedida o lista' : `${v.n} reservas pedidas o listas`}. Hay que anularlas.</p><div class="on-acc"><a class="btn btn-sm btn-ghost" href="#/op/venta/${encodeURIComponent(v.id)}">Ver la venta</a><button class="btn btn-sm btn-ghost" data-anu="${esc(v.id)}">Ya las anulé</button></div></div>`).join('')}
        <div class="on-dos"><div>
        ${bloque('Llegan', grupo(h.llegan, (v) => v.llegada.fecha, (v) => fila(v, 0, esc(v.llegada.hora || '—'), [v.llegada.hora ? '' : '<span class="on-rojo">sin horario</span>', v.llegada.estimado ? 'horario sin confirmar' : '', esc(v.llegada.vuelo || ''), estado(v.traslado, 'traslado')].filter(Boolean).join(' · '))) || vacio('Nadie llega hoy ni mañana.'))}
        ${bloque('Machu Picchu', grupo(h.machu, (v) => v.fecha, (v) => fila(v, 0, esc((v.mp && v.mp.hora) || '—'), [v.mp && v.mp.circuito ? 'circuito ' + esc(v.mp.circuito) : 'circuito sin cargar', estado(v.entradas, 'entradas'), estado(v.trenes, 'trenes')].filter(Boolean).join(' · '))) || vacio('Nadie va hoy ni mañana.'))}
        ${h.salen.length ? bloque('Se van', grupo(h.salen, (v) => v.salida.fecha, (v) => fila(v, 0, esc(v.salida.hora || '—'), [esc(v.salida.vuelo || ''), estado(v.traslado, 'traslado')].filter(Boolean).join(' · ')))) : ''}
        </div><div>
        ${bloque('Falta resolver', h.falta.map((v) => `<a class="on-fila falta" href="${aViaje(v.id)}"><span class="on-tx"><b>${esc(v.nombre)}</b><small>${viajaEn(v.dias)}</small>${v.cosas.map((x) => `<span class="on-cosa">${esc(x.titulo)}${x.era_para ? ` <small>(estaba para el ${fc(x.era_para)})</small>` : ''}${x.responsable === 'goat' ? ' <small>(lo hace Goat)</small>' : ''}</span>`).join('')}</span></a>`).join('') || vacio('Todo al día.'), total ? `<span class="on-n">${total}</span>` : '')}
        </div></div>
        <p class="on-pie">${h.proximos ? `${h.en_viaje} de viaje ahora · ${h.proximos} ${h.proximos === 1 ? 'viaje' : 'viajes'} en curso o por venir${h.sin_sena ? ` · ${h.sin_sena} sin seña` : ''}` : 'Todavía no hay viajes por venir. Las ventas nuevas aparecen solas.'}</p>`);
      c.querySelectorAll('[data-res]').forEach((b) => { b.onclick = () => hacer(b, () => api(`problemas/${b.dataset.res}/resolver`, { body: {} }), 'Resuelto'); });
      c.querySelectorAll('[data-anu]').forEach((b) => { b.onclick = () => hacer(b, () => api(`viajes/${encodeURIComponent(b.dataset.anu)}/anulado`, { body: {} }), 'Listo'); });
    };
  }
  async function hacer(b, fn, texto) { b.disabled = true; try { await fn(); U().aviso(texto); mostrar(); } catch (e) { b.disabled = false; falla(e); } }

  const TIPO = { llegada: 'Llega', machu: 'Machu Picchu', salida: 'Se va', servicio: '' };
  async function vistaCalendario() {
    if (!mes) mes = hoyISO().slice(0, 7);
    if (!dia || dia.slice(0, 7) !== mes) dia = hoyISO().slice(0, 7) === mes ? hoyISO() : mes + '-01';
    const d = await api('calendario?mes=' + mes);
    const de = (f) => d.eventos.filter((e) => e.fecha === f);
    const primero = mas(mes + '-01', -((sem(mes + '-01') + 6) % 7)), [y, m] = mes.split('-').map(Number), dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const celdas = Math.ceil((entre(primero, mes + '-01') + dias) / 7) * 7;
    const otro = (n) => { const x = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); mes = x; dia = ''; mostrar(); };
    const pintar = () => {
      const enViaje = d.viajes.filter((v) => v.fecha_inicio <= dia && v.fecha_fin >= dia), evs = de(dia);
      const c = marco(`<div class="on-dos"><section class="on-card"><div class="on-mes"><button class="btn btn-ghost" data-m="-1" aria-label="Mes anterior">‹</button><h3>${MESES[m - 1]} ${y}</h3><button class="btn btn-ghost" data-m="1" aria-label="Mes siguiente">›</button></div>
        <div class="on-grilla"><i>L</i><i>M</i><i>M</i><i>J</i><i>V</i><i>S</i><i>D</i>${Array.from({ length: celdas }, (_, i) => { const f = mas(primero, i), es = de(f), t = [...new Set(es.map((e) => e.tipo))]; return f.slice(0, 7) !== mes ? '<span></span>' : `<button data-d="${f}" class="${f === d.hoy ? 'hoy' : ''}" aria-pressed="${f === dia}" aria-label="${fc(f)}: ${es.length} ${es.length === 1 ? 'cosa' : 'cosas'}">${Number(f.slice(8))}<span class="on-ptos">${['llegada', 'machu', 'salida'].filter((x) => t.includes(x)).map((x) => `<i class="${x}"></i>`).join('')}</span></button>`; }).join('')}</div>
        <p class="on-ley"><i class="llegada"></i> Llega <i class="machu"></i> Machu Picchu <i class="salida"></i> Se va</p></section>
        <section class="on-card"><div class="on-h"><h3>${fl(dia)}</h3></div>${evs.map((e) => `<a class="on-fila" href="${aViaje(e.venta_id)}"><span class="on-hora">${esc(e.hora || '—')}</span><span class="on-tx"><b>${e.tipo === 'servicio' ? esc(e.texto) : TIPO[e.tipo]}: ${esc(e.nombre)}</b>${sena(e)}<small>${pax(e.pax)}${e.texto && e.tipo !== 'servicio' ? ` · ${e.tipo === 'machu' ? 'circuito ' : ''}${esc(e.texto)}` : ''}${e.tipo === 'machu' ? ' · ' + (estado(e.estado, 'entradas') || 'sin entradas') : e.tipo === 'llegada' && e.estado === 'falta' ? ' · <span class="on-rojo">confirmar horario</span>' : ''}</small></span></a>`).join('') || vacio('Ese día no llega nadie ni hay Machu Picchu.')}
          ${enViaje.length ? `<h4>De viaje ese día</h4><p class="on-lista">${enViaje.map((v) => `<a href="${aViaje(v.id)}">${esc(v.nombre)}</a>`).join(', ')}</p>` : ''}</section></div>
        <p class="on-pie"><button class="on-link" id="on-google">Verlo en mi Google Calendar</button></p>`);
      c.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => otro(Number(b.dataset.m)); });
      c.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { dia = b.dataset.d; pintar(); }; });
      c.querySelector('#on-google').onclick = googleCalendar;
    };
    return pintar;
  }
  async function googleCalendar() {
    try {
      const { token } = await api('ics'), url = `${location.origin}/api/op/ics?k=${token}`;
      await U().modal('Verlo en Google Calendar', `<p>Se agrega una sola vez, desde una computadora. Después aparece también en la app del celular.</p>
        <ol class="on-ol"><li>Copia este link: <input readonly value="${esc(url)}" aria-label="Link del calendario"><button type="button" class="btn btn-sm btn-ghost" id="on-copiar">Copiar</button></li><li>Abre <a href="https://calendar.google.com/calendar/u/0/r/settings/addbyurl" target="_blank" rel="noopener">Google Calendar, Agregar por URL</a>.</li><li>Pégalo y toca Agregar calendario.</li></ol>
        <p class="op-mut">Es solo para mirar: los cambios se hacen aquí. Google puede tardar horas en actualizarlo. No compartas el link: quien lo tenga ve los nombres de los clientes.</p>`, { ok: '', alAbrir: (d) => { d.querySelector('#on-copiar').onclick = async (e) => { const i = d.querySelector('input'); try { await navigator.clipboard.writeText(url); } catch (x) { i.select(); document.execCommand('copy'); } e.target.textContent = 'Copiado'; }; } });
    } catch (e) { falla(e); }
  }

  async function vistaViajes() {
    const vs = await api('viajes');
    return () => {
      const c = marco(`<div class="on-barra"><input id="on-q" type="search" placeholder="Buscar por nombre" aria-label="Buscar por nombre" value="${esc(busca)}"><button class="btn btn-primary" id="on-nueva">+ Nueva venta</button></div>
        <label class="on-check"><input type="checkbox" id="on-f" ${soloFalta ? 'checked' : ''}> Solo los que tienen algo en rojo</label><div class="on-card" id="on-vl"></div><p class="on-pie"><a href="#/op/ventas">Todas las ventas y clientes</a></p>`);
      const lista = () => {
        const n = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), l = vs.filter((v) => (!busca || n(`#${v.nro} ${v.nombre} ${v.viaje}`).includes(n(busca))) && (!soloFalta || v.rojos));
        c.querySelector('#on-vl').innerHTML = l.map((v) => `<a class="on-fila" href="${aViaje(v.id)}"><span class="on-fecha"><b>${Number(v.fecha_inicio.slice(8))}</b>${MESES[Number(v.fecha_inicio.slice(5, 7)) - 1].slice(0, 3)}</span><span class="on-tx"><b>${v.nro ? `#${v.nro} ` : ''}${esc(v.nombre)}</b>${sena(v)}<small>${pax(v.pax)} · ${viajaEn(entre(hoyISO(), v.fecha_inicio))}${v.mp && v.mp.fecha ? ` · Machu Picchu ${fc(v.mp.fecha)}` : ''}</small>${v.rojos ? `<small class="on-rojo">${v.rojos === 1 ? 'Falta 1 cosa' : `Faltan ${v.rojos} cosas`}</small>` : ''}</span></a>`).join('') || vacio(vs.length ? 'No hay viajes con esa búsqueda.' : 'Todavía no hay viajes por venir. Cuando se registra una venta, aparece aquí sola.');
      };
      c.querySelector('#on-q').oninput = (e) => { busca = e.target.value; lista(); };
      c.querySelector('#on-f').onchange = (e) => { soloFalta = e.target.checked; lista(); };
      c.querySelector('#on-nueva').onclick = () => window.op.nuevaVenta().catch(falla);
      lista();
    };
  }

  // ---------- un viaje ----------
  const guardarViaje = async (promesa, texto = 'Guardado') => { try { viaje = await promesa; pintarViaje(); U().aviso(texto); return viaje; } catch (e) { falla(e); return null; } };
  const rutaV = (x = '') => `viajes/${encodeURIComponent(viaje.id)}${x}`;
  async function vistaViaje() { viaje = await api('viajes/' + encodeURIComponent(ruta.id)); return pintarViaje; }
  function pintarViaje() {
    const v = viaje, m = v.saldo.moneda, dato = (t, val, b, malo) => `<div class="on-dato"><span><small>${t}</small><b class="${malo ? 'on-rojo' : ''}">${val}</b></span>${b ? `<button class="btn btn-sm btn-ghost" data-ed="${b}">Editar</button>` : ''}</div>`;
    const punta = (p) => [p.fecha ? fc(p.fecha) : '', esc(p.hora || ''), esc(p.vuelo || '')].filter(Boolean).join(' · ');
    const nota = [...v.notas_pasajeros.map((n) => `${esc(n.nombre)}: ${esc(n.nota)}`), v.nota_cliente && `Al reservar escribió: ${esc(v.nota_cliente)}`, v.notas && esc(v.notas)].filter(Boolean);
    const fila = (x) => `<div class="on-res ${x.rojo ? 'rojo' : ''} ${x.estado}"><button class="on-res-t" ${x.auto ? `data-auto="${x.clave}"` : `data-r="${esc(x.clave)}"`}><b>${esc(x.titulo)}</b><small>${[x.fecha && (x.hasta ? `${fc(x.fecha)} al ${fc(x.hasta)}` : fc(x.fecha)), x.detalle && esc(x.detalle), x.codigo && 'código ' + esc(x.codigo), x.archivo_id && 'con archivo', x.responsable === 'goat' && 'lo hace Goat', x.nota && esc(x.nota)].filter(Boolean).join(' · ')}</small>${x.era_para ? `<small class="on-rojo">Estaba para el ${fc(x.era_para)}: el viaje cambió de fecha.</small>` : ''}</button>
      ${x.auto ? '' : x.estado === 'no_va' ? '<small class="on-nova">No hace falta</small>' : `<div class="on-seg" role="group" aria-label="${esc(x.titulo)}">${['falta', 'pedido', 'listo'].map((e) => `<button data-e="${e}" data-c="${esc(x.clave)}" aria-pressed="${x.estado === e}">${EST[e]}</button>`).join('')}</div>`}</div>`;
    const orden = { falta: 0, pedido: 1, listo: 2, no_va: 3 }, rs = [...v.reservas].sort((a, b) => (b.rojo - a.rojo) || orden[a.estado] - orden[b.estado] || String(a.fecha || '').localeCompare(String(b.fecha || '')));
    const tel = (rol, n) => { const x = v.contactos.find((c) => c.rol === rol && c.nombre === n); return x && x.telefono ? ` <a href="tel:${esc(x.telefono.replace(/[^\d+]/g, ''))}">${esc(x.telefono)}</a>` : ''; };
    const dias = v.servicios.filter((s) => s.tipo !== 'hotel');
    const abiertos = v.problemas.filter((p) => !p.resuelto_en);
    const c = marco(`<a class="on-volver" href="#/operacion/${vuelta}">‹ Volver</a>
      <header class="on-vh"><div><h2>${v.nro ? `#${v.nro} ` : ''}${esc(v.nombre)}${sena(v)}</h2><p>${esc(v.viaje)}<br>${fc(v.fecha_inicio)}${v.fecha_fin !== v.fecha_inicio ? ' al ' + fc(v.fecha_fin) : ''} · ${pax(v.pax)} · ${viajaEn(entre(hoyISO(), v.fecha_inicio))}</p></div><button class="btn btn-primary" id="on-chat">Ir al chat</button></header>
      ${v.sena ? '' : '<div class="on-nota">Todavía no pagó la seña: no compres nada de este viaje.</div>'}
      ${v.fuera_de_fecha ? `<div class="on-nota">Hay servicios con una fecha fuera del viaje. <a href="#/op/venta/${encodeURIComponent(v.id)}/servicios">Revisar las fechas</a></div>` : ''}
      ${abiertos.map((p) => `<div class="on-alerta"><b>Problema abierto</b><p>${esc(p.texto)}</p><div class="on-acc"><button class="btn btn-sm btn-ghost" data-res="${p.id}">Ya está resuelto</button></div></div>`).join('')}
      <div class="on-dos"><div>
      <section class="on-card">${v.varios_dias ? dato('Llegada', v.llegada.revisar ? 'Confirmar: cambió la fecha' : v.llegada.hora ? punta(v.llegada) + (v.llegada.estimado ? ' (sin confirmar)' : '') : `${fc(v.llegada.fecha)} · falta el horario`, 'llegada', v.llegada.falta) : ''}
        ${dato('Machu Picchu', v.mp ? [v.mp.fecha ? fc(v.mp.fecha) : 'falta el día', esc(v.mp.hora || ''), v.mp.circuito ? 'circuito ' + esc(v.mp.circuito) : 'circuito sin cargar'].filter(Boolean).join(' · ') : 'No va', 'mp', v.mp && !v.mp.fecha)}
        ${v.varios_dias ? dato('Salida', punta(v.salida), 'salida') : ''}
        <div class="on-dato"><span><small>Falta cobrar</small><b class="${v.saldo.vencido > 0 ? 'on-rojo' : ''}">${v.saldo.falta > 0 ? U().money(v.saldo.falta, m) : 'Nada, está pago'}</b>${v.saldo.falta > 0 ? `<small>${v.saldo.vencido > 0 ? `vencido ${U().money(v.saldo.vencido, m)} · ` : v.saldo.proxima && v.saldo.proxima.monto > 0 ? `hasta el ${fc(v.saldo.proxima.fecha)} · ` : ''}pagó ${U().money(v.saldo.pagado, m)} de ${U().money(v.saldo.total, m)}</small>` : ''}</span>${v.saldo.falta > 0 ? '<button class="btn btn-sm btn-ghost" id="on-pago">Registrar pago</button>' : ''}</div></section>
      ${bloque('Reservas', rs.map(fila).join('') || vacio('No hay nada para reservar.'), '<button class="btn btn-sm btn-ghost" id="on-mas">+ Agregar</button>')}
      </div><div>
      ${bloque('Notas del viaje', nota.length ? `<ul class="on-ul">${nota.map((n) => `<li>${n}</li>`).join('')}</ul>` : vacio('Alergias, dieta, cumpleaños, luna de miel…'), '<button class="btn btn-sm btn-ghost" data-ed="notas">Editar</button>')}
      ${bloque('Día por día', dias.map((s) => `<button class="on-fila" data-s="${s.id}"><span class="on-hora">${esc(s.hora || '—')}</span><span class="on-tx"><b>${esc(s.descripcion)}</b><small>${fc(s.fecha)}${s.punto_recojo ? ' · recojo en ' + esc(s.punto_recojo) : ''}</small><small>${[s.guia && 'Guía ' + esc(s.guia), s.chofer && 'Chofer ' + esc(s.chofer)].filter(Boolean).join(' · ') || (s.del_pasajero ? 'Lo compró el pasajero' : 'Sin guía ni chofer')}</small></span></button>${[['guia', s.guia], ['chofer', s.chofer]].filter(([r, n]) => n && tel(r, n)).map(([r, n]) => `<p class="on-tel">${esc(n)}:${tel(r, n)}</p>`).join('')}`).join('') || vacio('La venta no tiene servicios cargados.'))}
      ${v.archivos.length ? bloque('Archivos', v.archivos.map((a) => `<button class="on-fila" data-a="${a.id}"><span class="on-tx"><b>${esc(a.tipo || 'Archivo')}</b><small>${esc(a.nombre)}</small></span></button>`).join('')) : ''}
      ${bloque('Mensajes listos', MENSAJES.map((x, i) => `<button class="on-fila" data-msj="${i}"><span class="on-tx"><b>${x.t}</b></span></button>`).join(''))}
      <section class="on-card on-fin"><button class="btn btn-ghost on-peligro" id="on-prob">Avisar un problema a Goat</button><a href="#/op/venta/${encodeURIComponent(v.id)}">Ver la venta completa</a></section>
      ${v.historial.length ? `<details class="on-hist"><summary>Últimos cambios</summary><ul class="on-ul">${v.historial.map((h) => `<li>${esc(h.detalle.replace(/^Operación: /, ''))} <small>${esc(String(h.autor || '').replace(/^panel:/, ''))}, ${fc(h.creado_en.slice(0, 10))}</small></li>`).join('')}</ul></details>` : ''}
      </div></div>`);
    const on = (s, fn) => c.querySelectorAll(s).forEach((b) => { b.onclick = () => fn(b); });
    on('#on-chat', (b) => window.irAlChatDeVenta(v.id, b));
    on('#on-pago', () => window.op.cobrar(v.id, () => mostrar()).catch(falla));
    on('#on-mas', nuevaReserva);
    on('#on-prob', problema);
    on('[data-res]', (b) => guardarViaje(api(`problemas/${b.dataset.res}/resolver`, { body: {} }), 'Resuelto'));
    on('[data-ed]', (b) => editar(b.dataset.ed));
    on('[data-auto]', (b) => (b.dataset.auto === 'pasaportes' ? (location.hash = `#/op/venta/${encodeURIComponent(v.id)}/viajeros`) : editar(b.dataset.auto === 'llegada' ? 'llegada' : 'mp')));
    on('[data-r]', (b) => editarReserva(v.reservas.find((x) => x.clave === b.dataset.r)));
    on('[data-e]', (b) => { if (b.getAttribute('aria-pressed') === 'true') return; b.closest('.on-seg').querySelectorAll('button').forEach((x) => { x.disabled = true; }); guardarViaje(api(rutaV('/reservas'), { method: 'PUT', body: { clave: b.dataset.c, estado: b.dataset.e } })).then((r) => { if (!r) pintarViaje(); }); });
    on('[data-s]', (b) => editarServicio(v.servicios.find((s) => s.id === Number(b.dataset.s))));
    on('[data-a]', (b) => window.op.abrirArchivo(b.dataset.a));
    on('[data-msj]', (b) => mensaje(MENSAJES[b.dataset.msj]));
  }
  async function editar(que) {
    const v = viaje, { modal, campo, inp, sel } = U(), p = v[que] || {}; let o;
    if (que === 'notas') o = await modal('Notas del viaje', campo('Lo que hay que saber de este viaje', `<textarea name="notas" rows="5" placeholder="Alergias, dieta, cumpleaños, luna de miel…">${esc(v.notas || '')}</textarea>`));
    else if (que === 'mp') o = await modal('Machu Picchu', `<div class="op-2">${campo('Día', inp('mp_fecha', p.fecha || '', `type="date" min="${v.fecha_inicio}" max="${v.fecha_fin}"`))}${campo('Hora de ingreso', inp('mp_hora', p.hora || '', 'type="time"'))}</div>${campo('Circuito', sel('mp_circuito', CIRCUITOS, p.circuito || ''))}`);
    else o = await modal(que === 'llegada' ? 'Llegada' : 'Salida', `<div class="op-2">${campo('Día', inp(que + '_fecha', p.fecha || '', 'type="date"'))}${campo('Hora', inp(que + '_hora', p.hora || '', 'type="time"'))}</div>${campo('Vuelo o bus', inp(que + '_vuelo', p.vuelo || '', 'placeholder="LA2047 · Cruz del Sur" autocapitalize="characters"'))}`);
    if (o) guardarViaje(api(rutaV(), { method: 'PATCH', body: o }));
  }
  async function editarReserva(x) {
    const { modal, campo, inp, sel, leerArchivo } = U();
    const o = await modal(x.titulo, `<div class="op-2">${campo('Cómo está', sel('estado', Object.entries(EST).filter(([k]) => k !== 'no_va' || x.puede_no_va), x.estado))}${campo('Quién se ocupa', sel('responsable', [['alvaro', 'Álvaro'], ['goat', 'Goat']], x.responsable))}</div>
      ${campo('Código de reserva', inp('codigo', x.codigo || ''))}${campo('Nota', inp('nota', x.nota || ''))}
      ${campo(x.archivo_id ? 'Cambiar el archivo' : 'Entrada, ticket o voucher', '<input type="file" name="archivo" accept="image/*,application/pdf">', 'Foto o PDF de hasta 1,4 MB. El cliente lo ve en su Travel Book.')}
      ${x.archivo_id ? `<button type="button" class="btn btn-sm btn-ghost" data-ver="${x.archivo_id}">Ver el archivo</button>` : ''}`, { alAbrir: (d) => { const b = d.querySelector('[data-ver]'); if (b) b.onclick = () => window.op.abrirArchivo(b.dataset.ver); } });
    if (!o) return;
    try { const body = { clave: x.clave, estado: o.estado, responsable: o.responsable, codigo: o.codigo, nota: o.nota }; if (o.archivo) body.archivo = await leerArchivo(o.archivo); await guardarViaje(api(rutaV('/reservas'), { method: 'PUT', body })); } catch (e) { falla(e); }
  }
  async function nuevaReserva() {
    const { modal, campo, inp } = U(), o = await modal('Agregar algo para reservar', `${campo('Qué es', inp('titulo', '', 'required placeholder="Cena de aniversario, boleto turístico…"'))}${campo('Día (opcional)', inp('fecha', '', `type="date" min="${viaje.fecha_inicio}" max="${viaje.fecha_fin}"`), 'No cambia el precio de la venta.')}`, { ok: 'Agregar' });
    if (o) guardarViaje(api(rutaV('/reservas'), { body: o }), 'Agregado');
  }
  async function editarServicio(s) {
    const v = viaje, { modal, campo, inp } = U(), t = (rol, n) => (v.contactos.find((c) => c.rol === rol && c.nombre === n) || {}).telefono || '';
    const nombres = (rol, cfg) => [...new Set([...cfg, ...v.contactos.filter((c) => c.rol === rol).map((c) => c.nombre)])].map((n) => `<option value="${esc(n)}">`).join('');
    const o = await modal(s.descripcion, `<div class="op-2">${campo('Hora', inp('hora', s.hora || '', 'type="time"'))}${campo('Punto de recojo', inp('punto_recojo', s.punto_recojo || ''))}</div>
      <div class="op-2">${campo('Guía', inp('guia', s.guia || '', 'list="on-guias" autocomplete="off"'))}${campo('Teléfono del guía', inp('guia_tel', t('guia', s.guia), 'type="tel"'))}</div>
      <div class="op-2">${campo('Chofer', inp('chofer', s.chofer || '', 'list="on-choferes" autocomplete="off"'))}${campo('Teléfono del chofer', inp('chofer_tel', t('chofer', s.chofer), 'type="tel"'))}</div><datalist id="on-guias">${nombres('guia', v.guias)}</datalist><datalist id="on-choferes">${nombres('chofer', v.choferes)}</datalist>`,
      { alAbrir: (d) => ['guia', 'chofer'].forEach((rol) => { d.querySelector(`[name=${rol}]`).onchange = (e) => { d.querySelector(`[name=${rol}_tel]`).value = t(rol, e.target.value.trim()); }; }) });
    if (o) guardarViaje(api('servicios/' + s.id, { method: 'PATCH', body: o }));
  }
  async function problema() {
    const { modal, campo, aviso } = U(), o = await modal('Avisar un problema a Goat', campo('Qué pasó', '<textarea name="texto" rows="4" required placeholder="Perdieron el tren, el hotel no tiene la reserva…"></textarea>', 'Le llega un aviso al celular y queda marcado en Hoy hasta que se resuelva.'), { ok: 'Avisar' });
    if (!o) return;
    const r = await guardarViaje(api(rutaV('/problemas'), { body: o }), 'Quedó anotado');
    if (r) aviso(r.celulares ? 'Goat ya recibió el aviso' : 'Quedó anotado, pero Goat no tiene los avisos activados en su celular: llámalo.', !r.celulares);
  }

  // ---------- mensajes para el cliente: se preparan, los manda una persona ----------
  const MENSAJES = [
    { t: 'Pedir los datos de llegada', f: () => '¿Nos compartes los datos de tu llegada? Necesitamos el día, la hora y el número de vuelo (o la empresa de bus), así te esperamos a tiempo.' },
    { t: 'Pedir los pasaportes', f: (v) => `Para comprar ${v.mp ? 'las entradas a Machu Picchu y los trenes' : 'tus entradas y pasajes'} necesitamos una foto de la página principal del pasaporte de cada pasajero (${pax(v.pax)}). Que se lean bien el nombre, el número y la fecha de nacimiento, por favor.` },
    { t: 'Preguntar por alergias, dieta y festejos', f: () => 'Queremos dejar todo listo para tu viaje. ¿Alguien del grupo tiene alergias, sigue alguna dieta o festeja algo especial esos días?' },
    { t: 'Contarle el día de Machu Picchu', si: (v) => v.mp && v.mp.fecha, f: (v) => { const s = v.servicios.find((x) => x.fecha === v.mp.fecha && x.tipo !== 'hotel' && (x.punto_recojo || x.guia)) || {}; return [`Tu visita a Machu Picchu es el ${DIAS[sem(v.mp.fecha)]} ${Number(v.mp.fecha.slice(8))} de ${MESES[Number(v.mp.fecha.slice(5, 7)) - 1]}${v.mp.hora ? `, a las ${v.mp.hora}` : ''}${v.mp.circuito ? `, por el circuito ${v.mp.circuito}` : ''}.`, s.punto_recojo && `Te recogemos en ${s.punto_recojo}${s.hora ? ` a las ${s.hora}` : ''}.`, s.guia && `Tu guía es ${s.guia}.`, 'Lleva tu pasaporte original: lo piden en el tren y en la entrada.'].filter(Boolean).join(' '); } },
    { t: 'Confirmarle quién lo recibe', si: (v) => v.varios_dias, f: (v) => { const s = v.servicios.find((x) => x.fecha === v.llegada.fecha && x.tipo === 'traslado') || {}; return `Te esperamos el ${DIAS[sem(v.llegada.fecha)]} ${Number(v.llegada.fecha.slice(8))} de ${MESES[Number(v.llegada.fecha.slice(5, 7)) - 1]}${v.llegada.hora ? ` a las ${v.llegada.hora}` : ''}${v.llegada.vuelo ? ` (${v.llegada.vuelo})` : ''}.${s.chofer ? ` Te recibe ${s.chofer} con un cartel con tu nombre.` : ' Vas a ver un cartel con tu nombre.'} Si algo cambia, escríbenos por aquí.`; } },
  ];
  async function mensaje(m) {
    const v = viaje, { modal, campo, aviso } = U();
    if (m.si && !m.si(v)) return aviso('Primero carga ese dato en el viaje.', true);
    const o = await modal(m.t, campo('Revísalo antes de mandarlo', `<textarea name="texto" rows="7" required>${esc(`Hola ${v.nombre.trim().split(/\s+/)[0]}! ${m.f(v)}`)}</textarea>`, 'Se abre el chat con el mensaje escrito. Sale recién cuando tocas Enviar allá.'), { ok: 'Abrir el chat' });
    if (!o) return;
    const num = String(v.whatsapp || '').replace(/\D/g, '');
    if (num.length < 8) return aviso('Esta venta no tiene WhatsApp. Cárgalo en la venta completa.', true);
    if (window.wa && window.wa.activa) location.hash = `#/whatsapp?numero=${num}&texto=${encodeURIComponent(o.texto)}`;
    else window.open(`https://wa.me/${num}?text=${encodeURIComponent(o.texto)}`, '_blank', 'noopener');
  }

  // ---------- ideas ----------
  const EST_IDEA = [['nueva', 'Nueva'], ['en_marcha', 'En marcha'], ['hecha', 'Hecha'], ['descartada', 'Descartada']];
  const cuerpoIdea = () => { const { campo } = U(); return campo('Qué le agregarías o cambiarías', '<textarea name="texto" rows="4" required placeholder="Me gustaría que…"></textarea>', 'Puedes dictarla con el micrófono del teclado.') + campo('Captura de pantalla (opcional)', '<input type="file" name="captura" accept="image/*">'); };
  async function mandarIdea(o, desde) {
    const body = { texto: o.texto, pantalla: desde };
    if (o.captura && o.captura.size) body.captura = await U().leerArchivo(o.captura);
    const r = await api('ideas', { body }); U().aviso('Idea guardada'); return r;
  }
  async function anotarIdea() {
    const o = await U().modal('Anotar una idea', cuerpoIdea(), { ok: 'Guardar idea' });
    if (o) mandarIdea(o, pantalla).catch(falla);
  }
  async function vistaIdeas() {
    let l = await api('ideas');
    const pintar = () => {
      const c = marco(`<form class="on-card" id="on-if">${cuerpoIdea()}<button class="btn btn-primary">Guardar idea</button></form>
        ${bloque('Ideas anotadas', l.map((i) => `<div class="on-idea ${i.estado}"><p>${esc(i.texto)}</p><small>${esc(i.autor || '')} · ${fc(i.creado_en.slice(0, 10))}${i.pantalla ? ' · desde ' + esc(i.pantalla) : ''}</small><div class="on-acc">${esAdmin() ? `<select data-i="${i.id}" aria-label="Estado de la idea">${EST_IDEA.map(([k, n]) => `<option value="${k}" ${k === i.estado ? 'selected' : ''}>${n}</option>`).join('')}</select>` : `<b>${EST_IDEA.find(([k]) => k === i.estado)[1]}</b>`}${i.captura ? `<button class="btn btn-sm btn-ghost" data-cap="${i.id}">Ver captura</button>` : ''}</div></div>`).join('') || vacio('Todavía no hay ideas. Escribe aquí lo que falte o moleste al usar Operación.'))}`);
      c.querySelector('#on-if').onsubmit = async (e) => { e.preventDefault(); const f = e.target, b = f.querySelector('button.btn-primary'); b.disabled = true; try { l = await mandarIdea({ texto: f.texto.value, captura: f.captura.files[0] }, null); pintar(); } catch (er) { b.disabled = false; falla(er); } };
      c.querySelectorAll('[data-i]').forEach((s) => { s.onchange = async () => { try { l = await api('ideas/' + s.dataset.i, { method: 'PATCH', body: { estado: s.value } }); U().aviso('Guardado'); pintar(); } catch (e) { falla(e); } }; });
      c.querySelectorAll('[data-cap]').forEach((b) => { b.onclick = () => verCaptura(b.dataset.cap); });
    };
    return pintar;
  }
  async function verCaptura(id) {
    try {
      const r = await fetch(`/api/op/operacion/ideas/${id}/captura`, { headers: { 'x-crm-token': localStorage.getItem('crm_token') || '' } });
      if (!r.ok) throw new Error('No se pudo abrir la captura');
      const url = URL.createObjectURL(await r.blob()); await U().modal('Captura', `<img src="${url}" alt="Captura de la idea" style="max-width:100%;border-radius:8px">`, { ok: '' }); URL.revokeObjectURL(url);
    } catch (e) { falla(e); }
  }

  // ---------- marco ----------
  async function mostrar() {
    const r = R(); if (!r || !window.op) return;
    const yo = ++pedido, clave = ruta.id ? 'viaje/' + ruta.id : ruta.tab, nueva = r.dataset.pantalla !== clave;
    if (!document.getElementById('on-body')) r.innerHTML = `<style>${CSS}</style><nav class="on-tabs" id="on-tabs" aria-label="Operación"></nav><div id="on-body"></div><p class="on-pie" id="on-idea-p"><button class="on-link" id="on-idea">Anotar una idea para mejorar esta pantalla</button></p>`;
    document.getElementById('on-tabs').innerHTML = TABS.map(([k, n]) => `<a href="#/operacion/${k}" aria-current="${ruta.id ? k === vuelta : k === ruta.tab}">${n}</a>`).join('');
    document.getElementById('on-idea-p').hidden = !ruta.id && ruta.tab === 'ideas'; document.getElementById('on-idea').onclick = anotarIdea;
    pantalla = ruta.id ? 'un viaje' : (TABS.find(([k]) => k === ruta.tab) || TABS[0])[1];
    if (nueva) { marco('<p class="on-vacio">Cargando…</p>'); r.dataset.pantalla = clave; const m = document.querySelector('.main'); if (m) m.scrollTop = 0; window.scrollTo(0, 0); }
    try {
      await U().listo();
      const pintar = await (ruta.id ? vistaViaje : { hoy: vistaHoy, calendario: vistaCalendario, viajes: vistaViajes, ideas: vistaIdeas }[ruta.tab])();
      if (yo === pedido) pintar();   // si ya se fue a otra pantalla, no la pisa
    } catch (e) { if (yo === pedido) marco(`<p class="on-vacio">No se pudo cargar: ${esc(e.message)}</p>`); }
  }
  function setRuta(s) {
    const p = String(s || '').split('/').filter(Boolean);
    if (p[0] === 'viaje' && p[1]) { if (!ruta.id) vuelta = ruta.tab; let id = p[1]; try { id = decodeURIComponent(id); } catch (e) {} ruta = { tab: vuelta, id }; } else ruta = { tab: TABS.some(([k]) => k === p[0]) ? p[0] : 'hoy', id: null };
  }
  const CSS = `#view-operacion{max-width:1100px;font-size:15px;line-height:1.4}#view-operacion h2,#view-operacion h3,#view-operacion h4,#view-operacion p{margin:0}
.on-tabs{display:grid;grid-template-columns:repeat(4,1fr);border-bottom:1px solid var(--line);margin-bottom:14px;position:sticky;top:0;background:var(--bg,var(--surface));box-shadow:0 -16px 0 var(--bg,var(--surface));z-index:5}.on-fila:has(+.on-tel){border-bottom:0;padding-bottom:2px}.on-tabs a{padding:12px 4px;text-align:center;color:var(--ink-3);text-decoration:none;font-weight:600;font-size:14px;border-bottom:2px solid transparent}.on-tabs a[aria-current=true]{color:var(--ink);border-color:var(--ink)}
.on-dos>div,.on-dos{display:grid;gap:12px;align-content:start;min-width:0}@media(min-width:900px){.on-dos{grid-template-columns:1fr 1fr;align-items:start}.on-tabs{grid-template-columns:repeat(4,130px)}}
.on-card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px;min-width:0}.on-h{display:flex;justify-content:space-between;align-items:center;gap:8px;min-height:32px}.on-card h3{font-size:16px}.on-card h4{font-size:13px;color:var(--ink-3);padding:10px 0 2px;font-weight:600}.on-n{font-weight:700;color:var(--danger)}
.on-fila{display:flex;gap:12px;align-items:flex-start;width:100%;padding:11px 0;border:0;border-bottom:1px solid var(--line);background:none;color:var(--ink);text-decoration:none;text-align:left;font:inherit;cursor:pointer}.on-fila:last-child{border-bottom:0;padding-bottom:2px}.on-tx{display:grid;gap:2px;min-width:0;flex:1;overflow-wrap:anywhere;grid-template-columns:minmax(0,1fr)}.on-tx small,.on-dato small,.on-res small,.on-idea small,.on-hist small{color:var(--ink-3);font-size:13px}.on-tx>b+.on-chip{justify-self:start}.on-hora{font-variant-numeric:tabular-nums;font-weight:700;min-width:46px}.on-fecha{display:grid;text-align:center;min-width:38px;font-size:12px;color:var(--ink-3)}.on-fecha b{font-size:19px;color:var(--ink);line-height:1.1}
#view-operacion .on-rojo{color:var(--danger)}.on-est.falta{color:var(--danger)}.on-est.listo{color:var(--si,#1E7B4F)}.on-chip{font-size:12px;font-weight:600;color:var(--ink-2);border:1px solid var(--line);border-radius:5px;padding:1px 6px;white-space:nowrap}.on-cosa{color:var(--danger);font-size:14px}.on-vacio,.on-pie{color:var(--ink-3);font-size:14px;padding:8px 0}.on-pie{text-align:center;padding:14px 0 4px}.on-link{border:0;background:none;color:inherit;font:inherit;text-decoration:underline;cursor:pointer;padding:8px}.on-pie a{color:inherit}
.on-alerta,.on-nota{border:1px solid var(--line);border-left:4px solid var(--danger);border-radius:10px;padding:12px 14px;margin-bottom:12px;background:var(--surface);overflow-wrap:anywhere}.on-nota{border-left-color:var(--ink-3)}.on-acc{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px}
.on-mes{display:flex;align-items:center;justify-content:space-between}.on-mes h3::first-letter{text-transform:uppercase}.on-mes .btn{min-width:44px;font-size:20px}.on-grilla{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;margin-top:8px}.on-grilla>i{font-style:normal;text-align:center;font-size:12px;color:var(--ink-3);padding:4px 0}.on-grilla button{border:1px solid transparent;border-radius:8px;background:none;color:var(--ink);font:inherit;min-height:46px;padding:5px 0 3px;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px}.on-grilla button.hoy{font-weight:800;text-decoration:underline}.on-grilla button[aria-pressed=true]{border-color:var(--ink);background:var(--surface-2)}.on-ptos{display:flex;gap:3px;height:7px}.on-ptos i,.on-ley i{width:7px;height:7px;border-radius:50%;display:inline-block}.on-ptos .llegada,.on-ley .llegada{background:#2F6FDB}.on-ptos .machu,.on-ley .machu{background:#2E8B57}.on-ptos .salida,.on-ley .salida{background:var(--ink-3)}#view-operacion .on-ley{color:var(--ink-3);font-size:12px;margin-top:10px}.on-ley i+i,.on-ley i:not(:first-child){margin-left:10px}.on-lista a{color:var(--ink)}
.on-barra{display:flex;gap:8px}.on-barra input{flex:1;min-width:0;font:inherit;padding:10px 12px;border:1px solid var(--line);border-radius:9px;background:var(--surface);color:var(--ink)}.on-barra .btn{white-space:nowrap}.on-check{display:flex;gap:8px;align-items:center;padding:12px 2px;font-size:14px}
.on-volver{display:inline-block;padding:4px 0 10px;color:var(--ink-3);text-decoration:none}.on-vh{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;margin-bottom:12px}.on-vh h2{font-size:21px;overflow-wrap:anywhere}.on-vh p{color:var(--ink-3);font-size:14px}.on-vh .btn{flex:none}
.on-dato{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--line)}.on-dato:first-child{padding-top:0}.on-dato:last-child{border:0;padding-bottom:0}.on-dato span{display:grid;min-width:0}.on-dato .btn{flex:none}
.on-res{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;padding:10px 0 10px 10px;border-bottom:1px solid var(--line);border-left:3px solid transparent}.on-res.rojo{border-left-color:var(--danger)}.on-res:last-child{border-bottom:0}.on-res-t{flex:1 1 170px;min-width:0;display:grid;gap:1px;text-align:left;border:0;background:none;color:var(--ink);font:inherit;padding:0;cursor:pointer;overflow-wrap:anywhere}.on-res.no_va .on-res-t{opacity:.6}.on-seg{display:flex;border:1px solid var(--line);border-radius:8px;overflow:hidden;flex:none}.on-seg button{border:0;border-left:1px solid var(--line);background:none;color:var(--ink-3);font:inherit;font-size:13px;padding:0 11px;min-height:38px;cursor:pointer}.on-seg button:first-child{border-left:0}.on-seg button[aria-pressed=true]{background:var(--surface-2);color:var(--ink);font-weight:700}.on-res.rojo .on-seg button[data-e=falta]{color:var(--danger)}.on-seg button[data-e=listo][aria-pressed=true]{color:var(--si,#1E7B4F)}
.on-ul{margin:4px 0 0;padding-left:18px;overflow-wrap:anywhere}.on-ul li{margin:4px 0}.on-tel{font-size:14px;padding:0 0 10px 58px}.on-tel a{color:var(--ink)}.on-fin{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;font-size:14px}.on-fin a{color:var(--ink-2)}.on-peligro{color:var(--danger)!important}.on-hist{font-size:14px;color:var(--ink-2)}.on-hist summary{cursor:pointer;padding:8px 0}
.on-idea{padding:12px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}.on-idea:last-child{border:0}.on-idea p{white-space:pre-wrap}.on-idea.hecha p,.on-idea.descartada p{color:var(--ink-3)}.on-idea select{font:inherit;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink)}#on-if{margin-bottom:12px}#on-if .op-f{display:grid;gap:4px;margin-bottom:10px;font-size:14px}#on-if .op-f span{font-weight:600}#on-if .op-f small{color:var(--ink-3)}#on-if textarea{font:inherit;padding:10px;border:1px solid var(--line);border-radius:9px;background:var(--surface);color:var(--ink);width:100%;box-sizing:border-box}.on-ol{padding-left:18px}.on-ol li{margin:8px 0}`;

  window.operacion = { mostrar, setRuta, ruta: () => (ruta.id ? 'viaje/' + encodeURIComponent(ruta.id) : ruta.tab) };
})();
