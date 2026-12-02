// El content script de Instagram no puede hablarle al CRM directo (CORS):
// le pide acá la lista de posts que ya están en el ideador.
//
// /api/ideas lee la tabla entera en D1 (~500 filas por llamada). Antes cada
// pestaña de Instagram lo pedía cada 2 min y en cada cambio de pestaña, y eso
// se comió el límite diario de 5M filas leídas. Ahora hay un solo caché
// compartido por todas las pestañas: se pide al CRM como mucho una vez cada
// CACHE_MS, y los posts que se guardan desde la extensión se suman a mano.
importScripts('comun.js');

const CACHE_MS = 30 * 60 * 1000;
// El service worker de MV3 se apaga a los ~30 s sin uso: el caché vive en
// chrome.storage.session (dura mientras Chrome esté abierto), no en memoria.
let enCurso = null;    // promesa compartida si hay un pedido en vuelo

async function claveActual() {
  const { crmUrl, crmToken } = await chrome.storage.local.get(['crmUrl', 'crmToken']);
  return `${crmUrl || ''}|${crmToken || ''}`;
}

async function codigosGuardados() {
  const clave = await claveActual();
  const { cacheIdeas: c } = await chrome.storage.session.get('cacheIdeas');
  if (c && c.clave === clave && Date.now() - c.ts < CACHE_MS) return c.codigos;
  if (enCurso) return enCurso;
  enCurso = apiCrm('/api/ideas')
    .then(async (ideas) => {
      const codigos = [...new Set(ideas.filter((i) => i.tipo !== 'hook').map((i) => i.codigo).filter(Boolean))];
      await chrome.storage.session.set({ cacheIdeas: { clave, ts: Date.now(), codigos } });
      return codigos;
    })
    .finally(() => { enCurso = null; });
  return enCurso;
}

chrome.storage.onChanged.addListener(async (cambios, area) => {
  if (area !== 'local') return;
  if (cambios.crmToken || cambios.crmUrl) return chrome.storage.session.remove('cacheIdeas');
  const codigo = cambios.ultimaGuardada?.newValue?.codigo;
  if (!codigo) return;
  const { cacheIdeas: c } = await chrome.storage.session.get('cacheIdeas');
  if (c && !c.codigos.includes(codigo)) {
    c.codigos.push(codigo);
    await chrome.storage.session.set({ cacheIdeas: c });
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  if (msg?.tipo !== 'guardados') return false;
  codigosGuardados()
    .then((codigos) => responder({ ok: true, codigos }))
    .catch((e) => responder({ ok: false, sinConexion: !!e.sinConexion, error: e.message }));
  return true;
});

// --- Actualizar los números de todas las ideas ---------------------------------
// Recorre las ideas de a una, despacio, pidiéndole los números del post a una
// pestaña de Instagram (instagram.js, con la sesión de quien usa la extensión).
// El ritmo es a propósito lento: muchas consultas seguidas con la misma cuenta
// hacen que Instagram pida verificación o corte un rato.
// El estado queda en chrome.storage.local.actIdeas (lo muestra el popup) y lo ya
// actualizado en ideasAct (código -> hora), así frenar y seguir no repite.

const PAUSA_MIN = 5000;
const PAUSA_MAX = 8000;
const DESCANSO_CADA = 40;          // cada tantos posts, un descanso largo
const DESCANSO_MS = 60 * 1000;
const RECIENTE_MS = 20 * 3600 * 1000; // lo actualizado hace menos de esto se saltea
let corriendo = false;

async function estadoAct(x) {
  await chrome.storage.local.set({ actIdeas: { ...x, ts: Date.now() } });
}

// El service worker se apaga a los ~30 s sin llamar a ninguna API de Chrome
// (un setTimeout solo no lo mantiene): se espera en tramos, tocando storage.
async function dormir(ms) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    await new Promise((r) => setTimeout(r, Math.min(10000, fin - Date.now())));
    const { actIdeasFrenar } = await chrome.storage.local.get('actIdeasFrenar');
    if (actIdeasFrenar) return;
  }
}

async function respondeIg(tabId) {
  try { return !!(await chrome.tabs.sendMessage(tabId, { tipo: 'ping-ig' }))?.ok; } catch { return false; }
}

// Una pestaña de Instagram donde corre instagram.js: la que se pidió, la que ya
// se usó, o una nueva en segundo plano.
async function pestanaIg(preferida) {
  if (preferida && await respondeIg(preferida)) return preferida;
  const { actIdeasTab } = await chrome.storage.session.get('actIdeasTab');
  if (actIdeasTab && await respondeIg(actIdeasTab)) return actIdeasTab;
  const tab = await chrome.tabs.create({ url: 'https://www.instagram.com/', active: false });
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await respondeIg(tab.id)) {
      await chrome.storage.session.set({ actIdeasTab: tab.id });
      return tab.id;
    }
  }
  throw new Error('No se pudo abrir Instagram en una pestaña.');
}

const faltaNumero = (i) => i.likes == null || i.comentarios == null;

async function actualizarIdeas(preferida) {
  if (corriendo) return;
  corriendo = true;
  let hechas = 0, ok = 0, sinDatos = 0, total = 0;
  const cuenta = () => ({ hechas, total, ok, sinDatos });
  try {
    await chrome.storage.local.remove('actIdeasFrenar');
    await estadoAct({ estado: 'corriendo', ...cuenta(), mensaje: 'Preparando…' });
    const ideas = await apiCrm('/api/ideas');
    const { ideasAct = {} } = await chrome.storage.local.get('ideasAct');
    const ahora = Date.now();
    // Un mismo post puede estar como idea y como hook: se consulta una vez.
    const porCodigo = new Map();
    for (const i of ideas) {
      if (!i.codigo || i.tipo === 'audio' || ahora - (ideasAct[i.codigo] || 0) < RECIENTE_MS) continue;
      if (!porCodigo.has(i.codigo)) porCodigo.set(i.codigo, []);
      porCodigo.get(i.codigo).push(i);
    }
    // Primero las que no tienen números; después el resto.
    const codigos = [...porCodigo.keys()].sort((a, b) =>
      porCodigo.get(b).some(faltaNumero) - porCodigo.get(a).some(faltaNumero));
    total = codigos.length;
    if (!total) return await estadoAct({ estado: 'listo', ...cuenta(), mensaje: 'Todas las ideas ya estaban al día.' });

    let tab = await pestanaIg(preferida);
    for (const codigo of codigos) {
      const { actIdeasFrenar } = await chrome.storage.local.get('actIdeasFrenar');
      if (actIdeasFrenar) return await estadoAct({ estado: 'frenado', ...cuenta(), mensaje: 'Frenado. Podés seguir cuando quieras.' });
      await estadoAct({ estado: 'corriendo', ...cuenta() });

      let r;
      try { r = await chrome.tabs.sendMessage(tab, { tipo: 'datos-ig', codigo }); }
      catch {
        // Se cerró la pestaña: se abre otra y se reintenta una vez.
        tab = await pestanaIg();
        r = await chrome.tabs.sendMessage(tab, { tipo: 'datos-ig', codigo }).catch(() => null);
      }
      if (r?.sinSesion) return await estadoAct({ estado: 'error', ...cuenta(), mensaje: 'Instagram no tiene la sesión iniciada en este Chrome. Entrá a instagram.com con tu cuenta y tocá Seguir.' });
      if (r?.frenar) return await estadoAct({ estado: 'frenado', ...cuenta(), mensaje: 'Instagram pidió ir más despacio. Dejalo descansar una hora y tocá Seguir.' });

      if (r?.ok) {
        const d = r.datos;
        for (const idea of porCodigo.get(codigo)) {
          const cambios = {};
          for (const k of ['views', 'likes', 'comentarios']) if (d[k] != null && d[k] !== idea[k]) cambios[k] = d[k];
          if (!idea.creador && d.creador) cambios.creador = d.creador;
          if (!idea.caption && d.caption) cambios.caption = d.caption;
          if (Object.keys(cambios).length) await apiCrm(`/api/ideas/${idea.id}`, { method: 'PATCH', body: cambios });
        }
        ideasAct[codigo] = Date.now();
        await chrome.storage.local.set({ ideasAct });
        ok++;
      } else {
        sinDatos++;
      }
      hechas++;
      await estadoAct({ estado: 'corriendo', ...cuenta() });
      if (hechas < total) await dormir(hechas % DESCANSO_CADA === 0 ? DESCANSO_MS : PAUSA_MIN + Math.random() * (PAUSA_MAX - PAUSA_MIN));
    }
    await estadoAct({ estado: 'listo', ...cuenta(), mensaje: '' });
  } catch (e) {
    await estadoAct({ estado: 'error', ...cuenta(), mensaje: e.sinConexion ? MSJ_DESCONECTADA : (e.message || 'Se cortó.') });
  } finally {
    corriendo = false;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  if (msg?.tipo === 'act-ideas-iniciar') {
    actualizarIdeas(msg.tabId);
    responder({ ok: true });
    return false;
  }
  if (msg?.tipo === 'act-ideas-frenar') {
    chrome.storage.local.set({ actIdeasFrenar: true }).then(() => responder({ ok: true }));
    return true;
  }
  return false;
});
