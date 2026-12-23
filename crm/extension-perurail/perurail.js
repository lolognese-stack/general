// Corre en https://book.perurail.com/, y solo hace algo en la pestaña que abre la extensión.
// 1. En el buscador completa los campos como lo haría una persona. No toca "Buscar": eso lo hace la persona.
// 2. En la lista de trenes lee el texto que está a la vista y lo manda al cotizador. No elige trenes ni compra.
(() => {
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'se', 'oct', 'nov', 'dic'];
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const cambio = (e) => e.dispatchEvent(new Event('change', { bubbles: true }));
  const clic = (e) => ['mousedown', 'mouseup', 'click'].forEach((t) => e.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true })));
  async function hasta(f, ms = 8000) {
    for (const fin = Date.now() + ms; Date.now() < fin; await pausa(100)) { const v = f(); if (v) return v; }
    return null;
  }

  // ---------- 1. buscador ----------
  const elegida = (s) => ((s && s.selectedOptions[0] && s.selectedOptions[0].text) || '').trim();
  const opcion = (s, nombre) => s && [...s.options].find((o) => o.text.trim().toLowerCase() === nombre.toLowerCase());
  async function ponerLista(id, nombre) {
    const s = $(id);
    if (elegida(s).toLowerCase() === nombre.toLowerCase()) return;
    const o = await hasta(() => opcion($(id), nombre));
    if (!o) return;
    $(id).value = o.value; cambio($(id));
    await pausa(1500); // al cambiar el origen se cargan los destinos, y al cambiar el destino se arma el calendario
  }
  const mesVisto = () => {
    const t = (($('.datepicker-days .datepicker-switch') || {}).textContent || '').toLowerCase(), a = t.match(/\d{4}/);
    return a ? Number(a[0]) * 12 + MESES.findIndex((m) => t.trim().startsWith(m)) : null;
  };
  const fechaTxt = (f) => f.split('-').reverse().join('/');
  async function ponerFecha(fecha) {
    const campo = $('#Filtros_Ida_Fecha');
    if (campo.value === fechaTxt(fecha)) return;
    const [a, m, d] = fecha.split('-').map(Number), pedido = a * 12 + m - 1;
    if (!$('.datepicker-days')) campo.dispatchEvent(new FocusEvent('focus'));
    if (!await hasta(() => mesVisto() !== null, 3000)) return;
    for (let i = 0; i < 36 && mesVisto() !== pedido; i++) {
      const b = $(`.datepicker-days .${mesVisto() < pedido ? 'next' : 'prev'}`), antes = mesVisto();
      if (!b) break;
      clic(b); await pausa(40);
      if (mesVisto() === antes) break; // no hay más meses a la venta
    }
    const dia = mesVisto() === pedido && [...document.querySelectorAll('.datepicker-days td.day')].find((t) => !/\b(old|new|disabled)\b/.test(t.className) && t.textContent.trim() === String(d));
    if (dia) clic(dia); else clic(document.body); // tocar afuera cierra el calendario
    await pausa(300);
  }
  const personas = (d) => `${d.adultos}-${d.ninos}-${d.infantes}`;
  const puestas = () => ['Adultos', 'Ninno', 'Infante_SinAsiento'].map((x) => $(`#Filtros_${x}_Total`).value).join('-');
  // Siempre, aunque ya coincida: al cambiar el origen la página vuelve a 2 adultos sin actualizar lo que muestra.
  async function ponerPersonas(d) {
    clic($('#datanropasajeros')); await pausa(200);
    for (const [id, v] of [['Filtros_Adultos_Total', d.adultos], ['Filtros_Ninno_Total', d.ninos], ['Filtros_Infante_SinAsiento_Total', d.infantes]]) {
      const e = document.getElementById(id); e.value = v; cambio(e);
    }
    clic($('#btnpasajeros')); await pausa(200);
  }
  // Lo que todavía no quedó como en la línea.
  const faltan = (d) => [
    d.desde && elegida($('#Filtros_Ida_Origen')).toLowerCase() !== d.desde.toLowerCase() && 'el origen',
    d.hasta && elegida($('#Filtros_Ida_Destino')).toLowerCase() !== d.hasta.toLowerCase() && 'el destino',
    d.fecha && $('#Filtros_Ida_Fecha').value !== fechaTxt(d.fecha) && 'la fecha',
    ($('#hdndatanumeropax').value !== personas(d) || puestas() !== personas(d)) && 'los pasajeros',
  ].filter(Boolean);

  function cartel(texto) {
    let c = $('#ll-cartel');
    if (!c) {
      c = document.createElement('div'); c.id = 'll-cartel'; c.setAttribute('role', 'status');
      c.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:16px;transform:translateX(-50%);max-width:min(92vw,560px);padding:12px 18px;border-radius:10px;background:#0b1f3a;color:#fff;font:600 15px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.3);pointer-events:none';
      document.body.append(c);
    }
    c.textContent = texto;
  }
  async function completar(d) {
    cartel('Cargando los datos de la cotización…');
    // La página termina de armarse sola después de cargar y puede pisar lo puesto: se repasa hasta que quede.
    await hasta(() => $('#Filtros_Ida_Destino') && $('#Filtros_Ida_Destino').options.length > 1 && $('#Filtros_Ida_Fecha').value, 15000);
    const idioma = $('#ddlang');
    if (idioma && idioma.value !== 'es-PE') { idioma.value = 'es-PE'; cambio(idioma); await pausa(2500); }
    for (let i = 0; i < 4; i++) {
      $('#lblOneWay').click();
      if (d.desde) await ponerLista('#Filtros_Ida_Origen', d.desde);
      if (d.hasta) await ponerLista('#Filtros_Ida_Destino', d.hasta);
      if (d.fecha) await ponerFecha(d.fecha);
      await ponerPersonas(d);
      await pausa(700);
      if (!faltan(d).length) break;
    }
    const f = faltan(d);
    if (!d.fecha) f.unshift('la fecha');
    if (!d.desde || !d.hasta) f.unshift('el tramo');
    const b = $('#btnSiguiente');
    b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true });
    cartel(f.length ? `No pude poner ${f.join(', ').replace(/, ([^,]+)$/, ' y $1')}. Completalo y tocá Buscar.` : 'Datos cargados. Tocá Buscar y los trenes van solos al cotizador.');
  }

  // ---------- 2. lista de trenes ----------
  async function leerLista() {
    const texto = () => document.body.innerText;
    // Sin precios y sin "Cargando" durante 10 segundos: ese día no hay trenes.
    let quieta = Date.now();
    await hasta(() => { const t = texto(); if (/cargando/i.test(t)) { quieta = Date.now(); return false; } return /USD\s*\d/.test(t) || Date.now() - quieta > 10000; }, 60000);
    // Espera a que deje de crecer, para no mandar la lista por la mitad.
    for (let antes = '', i = 0; i < 20; i++) { const t = texto(); if (t === antes) break; antes = t; await pausa(500); }
    return texto().replace(/(Sesión:\s*#)\d+/i, '$1').slice(0, 60000);
  }

  let puerto;
  try { puerto = chrome.runtime.connect({ name: 'perurail' }); } catch { return; }
  const vivo = setInterval(() => { try { puerto.postMessage({ tipo: 'vivo' }); } catch { clearInterval(vivo); } }, 20000);
  puerto.onDisconnect.addListener(() => clearInterval(vivo));
  puerto.onMessage.addListener(async (m) => {
    if (m.tipo !== 'datos') return;
    try {
      if (/access denied/i.test(document.title)) throw new Error('PeruRail no dejó abrir su página. Probá más tarde o entrá a mano.');
      if (/^\/Reservas\/Trenes/i.test(location.pathname)) { cartel('Leyendo los trenes…'); puerto.postMessage({ tipo: 'lista', texto: await leerLista() }); }
      else if ($('#frmBuscaTren')) await completar(m.datos);
    } catch (e) { const c = $('#ll-cartel'); if (c) c.remove(); puerto.postMessage({ tipo: 'error', mensaje: e.message }); }
  });
  puerto.postMessage({ tipo: 'listo' });
})();
