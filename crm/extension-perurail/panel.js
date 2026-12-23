// Corre en el panel del CRM: pasa los pedidos de búsqueda a la extensión y devuelve la lista a la página.
(() => {
  const CANAL = 'll-perurail';
  document.documentElement.dataset.llPerurail = chrome.runtime.getManifest().version;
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
    // Chrome duerme la extensión a los 30 segundos sin mensajes, y con ella se pierde la búsqueda.
    const vivo = setInterval(() => p.postMessage({ tipo: 'vivo' }), 20000);
    let cerrada = false;
    const cerrar = () => { cerrada = true; clearInterval(vivo); if (puerto === p) puerto = null; };
    p.onMessage.addListener((r) => { cerrar(); responder(m.id, r); p.disconnect(); });
    p.onDisconnect.addListener(() => { if (cerrada) return; cerrar(); responder(m.id, { tipo: 'error', mensaje: 'Se cortó la búsqueda. Probá de nuevo.' }); });
    p.postMessage({ tipo: 'buscar', datos: m.datos });
  });
})();
