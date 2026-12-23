// Une el cotizador con Tu Boleto: por cada búsqueda abre la página oficial en una pestaña de fondo, le pasa la fecha,
// reenvía lo que lee al panel y cierra la pestaña. Una búsqueda a la vez.
const SITIO = 'https://tuboleto.cultura.pe/llaqta_machupicchu';
const TOPE_MS = 4 * 60 * 1000;
let actual = null; // { panel, tabId, fecha, tope }

function terminar(mensaje) {
  const b = actual;
  if (!b) return;
  actual = null;
  clearTimeout(b.tope);
  if (mensaje) { try { b.panel.postMessage(mensaje); } catch { /* el panel ya se cerró */ } }
  if (b.tabId) chrome.tabs.remove(b.tabId).catch(() => {});
}

chrome.runtime.onConnect.addListener((puerto) => {
  if (puerto.name === 'panel') {
    puerto.onMessage.addListener(async (m) => {
      if (m.tipo !== 'buscar' || !/^\d{4}-\d{2}-\d{2}$/.test(m.fecha || '')) return;
      if (actual) { puerto.postMessage({ tipo: 'error', mensaje: 'Ya hay una búsqueda en curso. Esperá a que termine.' }); return; }
      const b = actual = { panel: puerto, tabId: null, fecha: m.fecha, tope: setTimeout(() => terminar({ tipo: 'error', mensaje: 'Tu Boleto tardó demasiado. Probá de nuevo.' }), TOPE_MS) };
      try {
        const t = await chrome.tabs.create({ url: SITIO, active: false });
        b.tabId = t.id;
        if (actual !== b) chrome.tabs.remove(t.id).catch(() => {});
      } catch (e) { if (actual === b) terminar({ tipo: 'error', mensaje: e.message }); }
    });
    puerto.onDisconnect.addListener(() => { if (actual && actual.panel === puerto) terminar(); });
    return;
  }
  // La página de Tu Boleto abierta por la persona también carga el script: solo se usa la pestaña de la búsqueda.
  if (puerto.name === 'tuboleto') {
    const b = actual;
    if (!b || !puerto.sender.tab || puerto.sender.tab.id !== b.tabId) return;
    puerto.onMessage.addListener((m) => {
      if (actual !== b) return;
      if (m.tipo === 'ruta') b.panel.postMessage(m); else terminar(m);
    });
    puerto.onDisconnect.addListener(() => { if (actual === b) terminar({ tipo: 'error', mensaje: 'Se cerró la pestaña de Tu Boleto antes de terminar.' }); });
    puerto.postMessage({ tipo: 'buscar', fecha: b.fecha });
  }
});
