// Corre en la página oficial https://tuboleto.cultura.pe/llaqta_machupicchu, solo en la pestaña que abre la extensión.
// Hace lo mismo que una persona: elige circuito, ruta y fecha en los desplegables, y lee los horarios que muestra la
// página. No arma pedidos propios al servidor, no toca la cantidad de boletos, el captcha ni "Comprar".
(() => {
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

  // Espera a que f() dé algo. Mira cambios de la página y respuestas de red además del reloj: en una pestaña de
  // fondo Chrome frena los relojes a uno por segundo.
  function hasta(f, que, ms = 20000) {
    return new Promise((ok, mal) => {
      let listo = false, mo, po, reloj, tope;
      const cerrar = () => { listo = true; mo.disconnect(); po.disconnect(); clearInterval(reloj); clearTimeout(tope); };
      const mirar = () => { if (listo) return; let v; try { v = f(); } catch (e) { cerrar(); mal(e); return; } if (v) { cerrar(); ok(v); } };
      mo = new MutationObserver(mirar); po = new PerformanceObserver(mirar);
      mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      po.observe({ type: 'resource' });
      reloj = setInterval(mirar, 150);
      tope = setTimeout(() => { if (!listo) { cerrar(); mal(new Error('La página de Tu Boleto no respondió: ' + que)); } }, ms);
      mirar();
    });
  }

  const pedidos = (parte) => performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/' + parte));
  // Corre `accion` y espera la respuesta que dispara. Si el sitio la rechaza se avisa: nunca pasa por "agotado".
  async function conRespuesta(parte, accion) {
    const antes = pedidos(parte).length;
    await accion();
    const r = await hasta(() => pedidos(parte)[antes], 'consulta de ' + (parte.includes('horarios') ? 'horarios' : 'fechas'));
    if (r.responseStatus >= 400) throw new Error('Tu Boleto rechazó la consulta (código ' + r.responseStatus + '). Probá de nuevo en unos minutos.');
    await pausa(250);
  }

  const selects = () => document.querySelectorAll('mat-select');
  // En una pestaña de fondo las animaciones no corren: listas, calendarios y fondos ya cerrados pueden seguir en la
  // página con datos de la ruta anterior. Antes de abrir algo se descarta lo que ya estaba, y si está abierto lo dice
  // su control (aria-expanded, toggle-active).
  const viejos = new WeakSet();
  const descartar = (sel) => document.querySelectorAll(sel).forEach((e) => viejos.add(e));
  const ultimo = (sel) => [...document.querySelectorAll(sel)].filter((e) => !viejos.has(e)).pop() || null;
  const panelDe = (s) => `[id="${s.id}-panel"]`;
  const opcionesDe = (s) => [...(ultimo(panelDe(s))?.querySelectorAll('mat-option') || [])];
  const tocarFondo = () => (ultimo('.cdk-overlay-backdrop-showing') || ultimo('.cdk-overlay-backdrop'))?.click();
  const txt = (e) => (e.textContent || '').replace(/\s+/g, ' ').trim();
  async function abrir(i, que) {
    // La lista no se abre mientras no tenga opciones cargadas: se reintenta el clic hasta que abra.
    let clic = 0;
    return hasta(() => {
      const s = selects()[i];
      if (!s) return null;
      if (s.getAttribute('aria-expanded') !== 'true') {
        if (Date.now() - clic > 400) { clic = Date.now(); descartar(panelDe(s)); s.querySelector('.mat-mdc-select-trigger').click(); }
        return null;
      }
      const o = opcionesDe(s); return o.length && o;
    }, que);
  }
  // Cierra tocando afuera, como una persona; insiste porque el fondo puede tardar en aparecer.
  function cerrarSelect(i) {
    const abierto = () => selects()[i].getAttribute('aria-expanded') === 'true';
    let clic = 0;
    return hasta(() => {
      if (abierto() && Date.now() - clic > 400) { clic = Date.now(); tocarFondo(); }
      return !abierto();
    }, 'cerrar la lista');
  }
  async function elegir(i, texto, que) {
    const o = (await abrir(i, que)).find((x) => txt(x) === texto);
    if (!o) throw new Error('Tu Boleto ya no muestra "' + texto + '".');
    o.click();
    await hasta(() => selects()[i].getAttribute('aria-expanded') !== 'true', que);
  }

  const calAbierto = () => !!document.querySelector('.mat-datepicker-toggle-active');
  const calendario = () => (calAbierto() ? ultimo('.mat-calendar') : null);
  const celdas = () => [...(calendario()?.querySelectorAll('.mat-calendar-body-cell') || [])];
  const botonPeriodo = () => calendario()?.querySelector('.mat-calendar-period-button');
  const habilitada = (c) => c.getAttribute('aria-disabled') !== 'true';

  // Deja el calendario abierto en el mes pedido, con las fechas de la ruta ya cargadas. Entra siempre por la lista de
  // meses, aunque ya esté en ese mes: así el mes se dibuja de nuevo con la respuesta de esta ruta. En segundo plano el
  // calendario puede no haberse cerrado y seguir mostrando los días de la ruta anterior.
  async function irAlMes(anio, mes) {
    let clic = 0;
    await hasta(() => {
      if (!calAbierto() && Date.now() - clic > 400) { clic = Date.now(); descartar('.mat-calendar'); document.querySelector('mat-datepicker-toggle button').click(); }
      return celdas().length && botonPeriodo();
    }, 'calendario');
    const enMes = () => { const b = botonPeriodo(); return b && txt(b).replace(/^0/, '') === `${mes}/${anio}`; };
    botonPeriodo().click();
    (await hasta(() => celdas().find((c) => txt(c) === String(anio)), 'años del calendario')).click();
    const meses = await hasta(() => { const c = calendario()?.querySelectorAll('mat-year-view .mat-calendar-body-cell'); return c && c.length === 12 && c; }, 'meses del calendario');
    await conRespuesta('consulta-fechas-disponibles', () => meses[mes - 1].click());
    await hasta(() => enMes() && celdas().length > 27, 'mes del calendario');
  }
  async function leerRuta(ruta, [anio, mes, dia]) {
    await conRespuesta('consulta-fechas-disponibles', () => elegir(1, ruta, 'rutas'));
    await irAlMes(anio, mes);
    const delDia = () => celdas().find((c) => (c.getAttribute('aria-label') || '').toLowerCase() === `${dia} de ${MESES[mes - 1]} de ${anio}`);
    if (!delDia()) throw new Error('No encontré el ' + dia + '/' + mes + '/' + anio + ' en el calendario de Tu Boleto.');
    if (!habilitada(delDia())) await pausa(500);
    const dias = celdas().filter(habilitada).map((c) => parseInt(txt(c), 10));
    if (!habilitada(delDia())) { tocarFondo(); return { horarios: [], dias }; }
    await conRespuesta('consulta-horarios', () => delDia().click());
    const horarios = (await abrir(2, 'horarios')).map((o) => {
      const [hora, cupo] = [...o.querySelectorAll('p')].map(txt);
      const n = /^\d+/.exec(cupo || '');
      return { hora, cupos: n && habilitada(o) ? Number(n[0]) : 0 };
    }).filter((h) => /^\d{2}:\d{2}$/.test(h.hora));
    await cerrarSelect(2);
    if (!horarios.length) throw new Error('Tu Boleto no mostró los horarios de ' + ruta + '.');
    return { horarios, dias };
  }

  // Vuelve a leer hasta que lo leído cumpla la condición.
  async function releer(leer, sirve) {
    for (let i = 0; i < 40; i++) { const v = await leer(); if (sirve(v)) return v; await pausa(200); }
    throw new Error('Tu Boleto no mostró las rutas del circuito.');
  }

  async function buscar(fecha, avisar) {
    performance.setResourceTimingBufferSize(3000);
    const partes = fecha.split('-').map(Number);
    const circuitos = (await abrir(0, 'circuitos')).map(txt);
    let hechas = 0;
    for (const circuito of circuitos) {
      await elegir(0, circuito, 'circuitos');
      // Las rutas del circuito anterior siguen en la lista hasta que cargan las nuevas (1-A, 2-A, 3-A…).
      const n = (/\d/.exec(circuito) || [''])[0];
      const rutas = (await releer(() => abrir(1, 'rutas'), (o) => txt(o[0]).includes(`Ruta ${n}-`))).map(txt);
      for (const ruta of rutas) {
        const clave = (/(\d-[A-Z])/.exec(ruta) || [])[1] || null;
        const r = await leerRuta(ruta, partes);
        avisar({ tipo: 'ruta', clave, circuito, ruta, ...r });
        hechas++;
      }
    }
    if (!hechas) throw new Error('Tu Boleto no mostró ninguna ruta.');
    avisar({ tipo: 'fin' });
  }

  const puerto = chrome.runtime.connect({ name: 'tuboleto' });
  puerto.onMessage.addListener((m) => {
    if (m.tipo !== 'buscar') return;
    buscar(m.fecha, (x) => puerto.postMessage(x)).catch((e) => puerto.postMessage({ tipo: 'error', mensaje: e.message }));
  });
})();
