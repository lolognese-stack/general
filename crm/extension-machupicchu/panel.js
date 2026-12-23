// Corre en el panel del CRM: pasa los pedidos de búsqueda a la extensión y devuelve los resultados a la página.
(() => {
  const CANAL = 'll-machupicchu';
  document.documentElement.dataset.llMachupicchu = chrome.runtime.getManifest().version;
  const responder = (id, m) => window.postMessage({ canal: CANAL, para: 'panel', id, ...m }, location.origin);
  let puerto = null;
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window || e.origin !== location.origin || !m || m.canal !== CANAL || m.para !== 'extension') return;
    if (m.tipo === 'cancelar') { if (puerto) puerto.disconnect(); puerto = null; return; }
    if (m.tipo !== 'buscar') return;
    if (puerto) puerto.disconnect();
    let p;
    // Extensión recargada con el panel abierto: este script quedó viejo.
    try { p = chrome.runtime.connect({ name: 'panel' }); } catch { responder(m.id, { tipo: 'error', mensaje: 'La extensión se actualizó. Recargá el CRM.' }); return; }
    puerto = p;
    let cerrada = false;
    p.onMessage.addListener((r) => { if (r.tipo !== 'ruta') { cerrada = true; if (puerto === p) puerto = null; } responder(m.id, r); if (cerrada) p.disconnect(); });
    p.onDisconnect.addListener(() => { if (puerto === p) puerto = null; if (!cerrada) responder(m.id, { tipo: 'error', mensaje: 'Se cortó la búsqueda. Probá de nuevo.' }); });
    p.postMessage({ tipo: 'buscar', fecha: m.fecha });
  });
})();
