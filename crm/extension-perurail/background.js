// Une el cotizador con PeruRail: abre la web oficial en una pestaña a la vista, le pasa los datos de la línea para que
// complete el formulario, espera a que la persona toque Buscar y le devuelve la lista al panel. Una búsqueda a la vez.
const SITIO = 'https://book.perurail.com/';
const TOPE_MS = 15 * 60 * 1000;
let actual = null; // { panel, panelTab, abierta, tabId, datos, tope }

function terminar(mensaje) {
  const b = actual;
  if (!b) return;
  actual = null;
  clearTimeout(b.tope);
  if (mensaje) { try { b.panel.postMessage(mensaje); } catch { /* el panel ya se cerró */ } }
  // Con la lista leída se vuelve al CRM. Si algo falló, la pestaña queda para que la persona vea qué pasó.
  if (mensaje && mensaje.tipo === 'lista') {
    if (b.panelTab) chrome.tabs.update(b.panelTab, { active: true }).catch(() => {});
    if (b.tabId) chrome.tabs.remove(b.tabId).catch(() => {});
  }
}

chrome.runtime.onConnect.addListener((puerto) => {
  if (puerto.name === 'panel') {
    puerto.onMessage.addListener(async (m) => {
      if (m.tipo !== 'buscar') return; // los "vivo" solo mantienen despierto este script
      if (actual) terminar({ tipo: 'error', mensaje: 'Se empezó otra búsqueda de trenes.' });
      const b = actual = { panel: puerto, panelTab: puerto.sender.tab && puerto.sender.tab.id, tabId: null, datos: m.datos, tope: setTimeout(() => terminar({ tipo: 'error', mensaje: 'Pasó mucho tiempo sin que aparezca la lista de PeruRail. Probá de nuevo.' }), TOPE_MS) };
      try {
        b.abierta = chrome.tabs.create({ url: SITIO, active: true }).then((t) => { b.tabId = t.id; });
        await b.abierta;
      } catch (e) { if (actual === b) terminar({ tipo: 'error', mensaje: e.message }); }
    });
    puerto.onDisconnect.addListener(() => { if (actual && actual.panel === puerto) terminar(); });
    return;
  }
  // La web de PeruRail abierta por la persona también carga el script: solo se usa la pestaña de la búsqueda.
  if (puerto.name === 'perurail') {
    puerto.onMessage.addListener(async (m) => {
      const b = actual;
      if (!b || m.tipo === 'vivo') return;
      // La página puede cargar antes de que Chrome diga qué pestaña abrió.
      try { await b.abierta; } catch { return; }
      if (actual !== b || !puerto.sender.tab || puerto.sender.tab.id !== b.tabId) return;
      if (m.tipo === 'listo') puerto.postMessage({ tipo: 'datos', datos: b.datos });
      else if (m.tipo === 'lista' || m.tipo === 'error') terminar(m);
    });
  }
});
// Al pasar de una página a otra de PeruRail se corta el puerto: que se cerró de verdad lo dice la pestaña.
chrome.tabs.onRemoved.addListener((id) => { if (actual && actual.tabId === id) terminar({ tipo: 'error', mensaje: 'Se cerró la pestaña de PeruRail antes de ver los trenes.' }); });
