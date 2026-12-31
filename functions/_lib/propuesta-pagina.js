// Plantilla de propuesta: UN renderizador datos_json -> HTML.
//
// Une lo que antes eran tres piezas: el render del armador (luna-llena-armador/functions/_lib/propuesta-render.js),
// su estilo y motor (ll.css / ll.js, ahora en /p-assets/) y las inyecciones de venta de luna-llena-propuestas
// (scripts/build.mjs + _venta/: vencimiento, cómo reservar, medios de pago, cancelación, FAQ, testimonios por tag,
// barra inferior). Acá salen directo, sin regex sobre un HTML ya armado.
//
// Fijo de la plantilla (CONFIG_PROPUESTA): estructura, quiénes somos, cómo reservar, medios de pago, cancelación,
// FAQ, testimonios, términos. Cambia por cliente (datos_json): portada, recorrido, días, fotos, incluye, precio,
// vencimiento, versión.
//
// REGLA: acá solo hay precios de venta. Nada de netos, márgenes, proveedores ni notas internas.

import { CONFIG_PROPUESTA } from './propuesta-config.js';
import { EQUIPO, WEB, URL_TRIPADVISOR } from './propuesta-confianza.js';

// Razón social y RUC con botón Copiar + link a la consulta de SUNAT (página Contacto de la web).
const VERIFICAR_RUC = `${WEB}/contacto/#empresa`;
import { detectarMachuPicchu, queEmitimos, seccionPasajeros } from './propuesta-pasajeros.js';
import { viajerosTxt } from './edades.js';
import { recorridoHtml, paradasDe, lineaDeTiempo, fotoSegura } from './ct-mapa.js';
import { conFotosNitidas, fotoGrande } from './ct-fotos.js';

export const ASSETS_VENTA = 'https://luna-llena-propuestas.vercel.app';
export const CRM_PUBLICO = 'https://crm-plantilla.pages.dev';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const escBr = (s) => esc(s).replace(/&lt;br\s*\/?&gt;/gi, '<br>');
const SEPARADORES = new RegExp('[' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');
const jsonEnScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(SEPARADORES, (c) => '\\u' + c.charCodeAt(0).toString(16));
const pad2 = (n) => String(n).padStart(2, '0');
const txt = (v, max = 700) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const TITULO_ACL = { recojo: 'Recojo', altura: 'Altura', comidas: 'Comidas', llevar: 'Llevar', clima: 'Clima', reserva: 'Para reservar' };
const lista = (v, max = 8, len = 80) => (Array.isArray(v) ? v.map((x) => txt(x, len)).filter(Boolean).slice(0, max) : []);
const usdR = (n) => `USD ${new Intl.NumberFormat('en-US').format(Math.round(n))}`;
const usdD = (n) => 'USD ' + new Intl.NumberFormat('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n);
const ddmm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
const ddmmaaaa = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
export const hoyLima = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
export const SLUG_OK = /^[a-z0-9][a-z0-9-]{2,60}$/;

const CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12l4.2 4L19 6.8"/></svg>';
const CRUZ = '<svg viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
// Checklist con ícono: 'si' = ✓, 'no' = ✗, 'punto' = •.
const checklist = (xs, tipo = 'punto') => `<ul class="ck ck--${tipo}">${xs.map((x) => `<li>${tipo === 'si' ? CHECK : tipo === 'no' ? CRUZ : '<i aria-hidden="true"></i>'}<span>${esc(x)}</span></li>`).join('')}</ul>`;
// Documentos de la agencia que se muestran en "Agencia registrada" (fotos en p-assets/agencia, recortadas; sin DNI ni RUC personal).
const DOCUMENTOS = [
  { foto: 'constancia-gercetur', titulo: 'Constancia Gercetur N° 204-2026', detalle: 'Inscrita en el Directorio Nacional de Prestadores de Servicios Turísticos' },
  { foto: 'licencia-funcionamiento', titulo: 'Licencia de funcionamiento', detalle: 'Municipalidad Provincial del Cusco' },
  { foto: 'carne-guia-4807', titulo: 'Carné de guía de turismo N° 4807', detalle: 'Álvaro Oblitas Mora, guía oficial' },
];
const AVION = '<svg viewBox="0 0 24 24"><path d="M3 13l18-5-7 7-5 1-2 4-2-1 1-4-3-2Z"/></svg>';
const ICONOS = {
  persona: '<svg viewBox="0 0 16 20" width="13" height="16" fill="currentColor"><circle cx="8" cy="5" r="4"/><path d="M0 20c0-5 3.6-8.5 8-8.5s8 3.5 8 8.5z"/></svg>',
  compartir: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>',
  escudo: '<svg viewBox="0 0 24 24"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
  tarjeta: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M3 10h18M7 15h4"/></svg>',
  banco: '<svg viewBox="0 0 24 24"><path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/></svg>',
  efectivo: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="10" rx="1"/><circle cx="12" cy="12" r="2.5"/></svg>',
  billetera: '<svg viewBox="0 0 24 24"><path d="M4 7h14a2 2 0 012 2v8a2 2 0 01-2 2H4z"/><path d="M4 7l11-3v3M16 13h2"/></svg>',
};

// Bandera (emoji) del país de origen; si no está en la lista, no se pone nada.
const ISO = { mexico: 'MX', argentina: 'AR', chile: 'CL', colombia: 'CO', peru: 'PE', uruguay: 'UY', paraguay: 'PY', bolivia: 'BO', ecuador: 'EC', venezuela: 'VE', brasil: 'BR', espana: 'ES', 'estados unidos': 'US', canada: 'CA', 'costa rica': 'CR', panama: 'PA', guatemala: 'GT', 'republica dominicana': 'DO', 'puerto rico': 'PR', francia: 'FR', alemania: 'DE', italia: 'IT', 'reino unido': 'GB', portugal: 'PT' };
export function bandera(pais) {
  const iso = ISO[String(pais || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()];
  return iso ? String.fromCodePoint(...[...iso].map((l) => 0x1F1E6 + l.charCodeAt(0) - 65)) : '';
}

// Foto a pantalla completa: la grande encima de la del banco, que se ve mientras la grande baja (o si no llega).
const fondo = (que, u) => { const g = fotoGrande(u, 2400); return g ? `--${que}-image:url('${esc(g)}');--${que}-base:url('${esc(u)}')` : `--${que}-image:url('${esc(u)}')`; };
// Foto de un día (hasta 820 px de ancho en pantalla): al doble para que se vea nítida en celulares y pantallas retina.
const imgDia = (u, alt) => {
  const g = fotoGrande(u, 1640), chica = fotoGrande(u, 900);
  return `<img src="${esc(u)}"${g && g !== chica ? ` srcset="${esc(chica)} 900w, ${esc(g)} 1640w" sizes="(max-width: 860px) 100vw, 820px"` : g ? ` srcset="${esc(g)} 2x"` : ''} alt="${esc(alt)}" loading="lazy">`;
};
const MES_LARGO = { ENE: 'enero', FEB: 'febrero', MAR: 'marzo', ABR: 'abril', MAY: 'mayo', JUN: 'junio', JUL: 'julio', AGO: 'agosto', SEP: 'septiembre', OCT: 'octubre', NOV: 'noviembre', DIC: 'diciembre' };
const DIA_LARGO = { DOM: 'Domingo', LUN: 'Lunes', MAR: 'Martes', 'MIÉ': 'Miércoles', JUE: 'Jueves', VIE: 'Viernes', 'SÁB': 'Sábado' };
// Cómo se marca cada día: "Día 3", la fecha completa y el lugar, escritos sobre su foto (lo eligió Lorenzo, 22/12/2026).
export function marcaDia(it) {
  const m = String(it.label || '').split(' · ').slice(1).join(' · ').match(/^(\S+) (\d+) (\S+)$/);
  const fecha = m ? `${DIA_LARGO[m[1]] || m[1]} ${m[2]} de ${MES_LARGO[m[3]] || m[3].toLowerCase()}` : '';
  const lugar = it.empieza_en && it.ciudad && it.empieza_en !== it.ciudad ? `${it.empieza_en} → ${it.ciudad}` : it.ciudad || it.lugar || '';
  return `<div class="dfot"><b>Día ${Number(it.dia)}</b><span>${esc([fecha, lugar].filter(Boolean).join(' · '))}</span></div>`;
}

// Config efectivo: el de la plantilla + lo que el CRM pise (propuestas_config › 'plantilla', JSON parcial).
export function configEfectivo(pisado) {
  const base = JSON.parse(JSON.stringify(CONFIG_PROPUESTA));
  if (!pisado || typeof pisado !== 'object') return base;
  for (const k of Object.keys(base)) {
    if (pisado[k] === undefined) continue;
    base[k] = Array.isArray(base[k]) || typeof base[k] !== 'object' || base[k] === null ? pisado[k] : { ...base[k], ...pisado[k] };
  }
  return base;
}

// Quiénes somos (autoridad): pared de fotos de viajeros de la web.
export function bandaAutoridad() {
  const figs = [];
  for (let k = 0; k < 32; k++) {
    const idx = (k * 29) % 64;
    const fila = (idx >> 3) + 1, pos = idx & 7;
    const r = ((((k * 37) % 19) - 9) / 2).toFixed(1);
    figs.push(`<figure style="--r:${r}deg"><span style="background-image:url(${WEB}/assets/viajeros/fila-${fila}.webp);background-position:${(pos * 100 / 7).toFixed(2)}% 0"></span></figure>`);
  }
  return `<section class="vjb" id="autoridad"><div class="shell">
      <div class="vjb__head"><p class="eyebrow rv">Quiénes somos</p><h2 class="h2 rv"><b>+1000</b> viajeros ya recorrieron Perú con nosotros</h2>
        <p class="vjb__lead rv">Somos una agencia de Cusco, operamos nuestros propios tours y te acompañamos desde el primer mensaje hasta el último día del viaje.</p></div>
      <div class="vjb__cifras rv"><div><b>+8</b><span>años armando viajes por Perú</span></div><div>${ICONOS.escudo}<span>Agencia registrada en Perú</span></div><a href="${esc(URL_TRIPADVISOR)}" target="_blank" rel="noopener"><b>4,9<small>★</small></b><span>en TripAdvisor</span></a></div>
      <div class="vjb__wall rv" role="img" aria-label="Fotos de grupos que viajaron con Luna Llena">${figs.join('')}</div>
      <p class="vjb__pie rv">Fotos reales de quienes viajaron con nosotros.</p>
      <div class="vjb__sellos rv" aria-label="Reconocimientos"><img src="${WEB}/assets/logos/mincetur.webp" alt="MINCETUR" loading="lazy"><img src="${WEB}/assets/logos/travelers-choice.webp" alt="Tripadvisor Travelers’ Choice" loading="lazy"><img src="${WEB}/assets/logos/safe-travels.webp" alt="Safe Travels, WTTC" loading="lazy"><img src="${WEB}/assets/logos/promperu.webp" alt="PromPerú" loading="lazy"></div>
    </div></section>`;
}

// "Puedes cancelar hasta el DD/MM/AAAA": los términos admiten cancelar hasta 20 días antes del viaje (30 con trekking).
export function fechaCancelacion(d) {
  if (d.cancelacionHasta) return d.cancelacionHasta;
  if (!d.viaje || !d.viaje.inicio) return null;
  const dias = (d.tags || []).includes('trekking') ? 30 : 20;
  const f = new Date(d.viaje.inicio + 'T12:00:00Z');
  f.setUTCDate(f.getUTCDate() - dias);
  return { fecha: f.toISOString().slice(0, 10), dias };
}

// Condiciones de pago (31/12/2026): las propuestas nuevas llevan d.condiciones = 2 y usan el config vigente. Las que el cliente ya
// recibió no lo tienen: conservan el saldo, los términos y la respuesta sobre pagos que se les prometió (condicionesAnteriores).
export const condicionesNuevas = (d) => Number(d && d.condiciones) >= 2;
export function configDe(d, cfg) {
  const a = cfg.condicionesAnteriores;
  if (!a || condicionesNuevas(d)) return cfg;
  return { ...cfg, terminos: a.terminos, pago: { ...cfg.pago, saldoDias: null, ...a.pago }, faq: cfg.faq.map((f) => (a.faq[f.id] ? { ...f, respuesta: a.faq[f.id] } : f)) };
}

function rellenar(texto, pago) {
  const v = { seña: pago['señaPorcentaje'], saldoCuando: pago.saldoCuando, recargoTarjeta: pago.recargoTarjeta, igvFactura: pago.igvFactura };
  return texto.replace(/\{([\wñ]+)\}/g, (m, k) => (v[k] ?? m));
}

// opciones: { slug, cfg, hoy, vista: bool (vista previa interna), banda: texto de la banda roja, assets }
//   pagina: 'reservar' = la página aparte de "Cómo reservar" (/<slug>/reservar/), solo en las propuestas con d.plantilla >= 2.
//   vista previa = sin el script de seguimiento, con los placeholders visibles y sin canonical público.
export function renderPagina(datos, opciones = {}) {
  const d = conFotosNitidas(datos);
  const cfg = configDe(d, opciones.cfg || configEfectivo());
  const nuevas = condicionesNuevas(d);
  const slug = opciones.slug || d.slug || '';
  const hoy = opciones.hoy || hoyLima();
  const vista = Boolean(opciones.vista);
  // Plantilla corta (31/12/2026): sin "El recorrido", línea de tiempo arriba de los días, listas de cada día desplegables y la
  // reserva en su propia página. La llevan las propuestas nuevas (armarDatos pone plantilla: 2); las que ya se mandaron quedan igual.
  const corta = Number(d.plantilla) >= 2;
  const enReserva = corta && opciones.pagina === 'reservar';
  const crm = opciones.crm || CRM_PUBLICO;
  const assets = opciones.assets || ASSETS_VENTA;
  const sitio = (cfg.sitio || ASSETS_VENTA).replace(/\/$/, '');
  const pago = { ...cfg.pago, ...(d.pago || {}) };
  const viaje = d.viaje || {};
  const personas = Number(viaje.pasajeros) || 2;
  const total = Number(d.precio && d.precio.totalPP) || 0;
  // Con menores no hay un precio parejo por persona (los menores pagan menos): se muestra el total del grupo y el reparto.
  const menoresViaje = Array.isArray(viaje.menores) ? viaje.menores.filter((e) => Number.isInteger(e)) : [];
  const conMenores = menoresViaje.length > 0 && Number(d.precio && d.precio.totalGrupo) > 0;
  const grupoTxt = conMenores ? viajerosTxt({ adultos: Number(viaje.adultos) || Math.max(0, personas - menoresViaje.length), edades: menoresViaje }) : '';
  const vencida = Boolean(d.validUntil && hoy > d.validUntil) && !vista;
  const tags = new Set(d.tags || []);
  const terminos = cfg.terminos.url;
  const ph = (t) => `<span class="venta-ph">Falta: ${esc(t)}</span>`;

  const wa = (t) => `https://wa.me/${cfg.agencia.whatsapp}?text=${encodeURIComponent(t)}`;
  const ref = `la propuesta N° ${d.numero} (${d.cliente})`;
  const waDuda = wa(`Hola Luna Llena Travel, tengo una duda sobre ${ref}.`);
  const waReservar = wa(`Hola Luna Llena Travel, quiero reservar ${ref}.`);
  const waVencida = wa(`Hola Luna Llena Travel, ${ref} venció y quiero actualizarla.`);
  const online = pago.reservaOnline === true;   // apagada por defecto: "Quiero reservar" abre WhatsApp
  // Formulario de datos de cada pasajero (Machu Picchu / tren) al final de la página: APAGADO desde el 21/12/2026.
  // En su lugar "Cómo reservar" pide la foto de los pasaportes por WhatsApp. Se vuelve a prender con
  // pago.formularioPasajeros: true en propuesta-config.js; opciones.formularioMP true/false lo fuerza (pruebas).
  // d.pasajerosMP = true/false fuerza si la propuesta tiene Machu Picchu.
  const mpViaje = detectarMachuPicchu(d);
  const conFormulario = opciones.formularioMP === true || (opciones.formularioMP !== false && pago.formularioPasajeros === true);
  const mp = conFormulario ? mpViaje : { aplica: false };
  // Propuesta armada por la IA sin aprobar (ct_propuestas.ia_pendiente, Plan B 2): aviso arriba, "Precio estimado" y
  // Reservar bloqueado hasta que la apruebe un agente. Viene de la fila, no de datos_json: al aprobar se apaga sola.
  const ia = opciones.ia && opciones.ia.pendiente ? opciones.ia : null;
  const aFormulario = mp.aplica && !vencida && !online && !ia;
  const urlViaje = `/${slug}/`, urlReservar = `/${slug}/reservar/`;
  const hrefReservar = ia ? '#ia-aviso' : vencida ? waVencida : online ? `/${slug}/reservar/` : aFormulario ? '#pasajeros' : waReservar;
  const destinoReservar = ia || ((online || aFormulario) && !vencida) ? '' : ' target="_blank" rel="noreferrer"';
  const BLOQ = 'opacity:.55;pointer-events:none;cursor:not-allowed';
  const iaAviso = ia ? `<div id="ia-aviso" role="note" style="background:#FFF4E5;border-bottom:3px solid #FF7A00;color:#161616;padding:18px 20px;font:500 15px/1.5 Manrope,system-ui,sans-serif">
    <div style="max-width:760px;margin:0 auto"><b style="display:block;font-size:17px;font-weight:800;margin-bottom:4px">Esta propuesta la armó una IA: es una maqueta</b>
    Puede tener errores. Un agente de Luna Llena la revisa y la aprueba ${esc(ia.cuando || 'a las 9')}. Hasta entonces el precio es estimado y la reserva queda bloqueada.</div></div>` : '';

  const vence = (clase) => d.validUntil
    ? `<p class="${clase}"><span class="venta-vigente">Propuesta válida hasta el <b>${ddmm(d.validUntil)}</b></span><span class="venta-vencio">Esta propuesta venció el <b>${ddmm(d.validUntil)}</b></span></p>`
    : `<p class="${clase} venta-solo-preview">${ph('fecha de vencimiento (validUntil)')}</p>`;

  const logosPago = (medios) => (medios.length
    ? `<ul class="venta-logos">${medios.map((m) => `<li>${m.logo ? `<img src="${esc(m.logo.startsWith('/') ? assets + m.logo : m.logo)}" alt="${esc(m.nombre)}" loading="lazy">` : `<span>${esc(m.nombre)}</span>`}</li>`).join('')}</ul>`
    : ph('medios de pago (config › pago.mediosDePago)'));

  const canc = fechaCancelacion(d);
  const cancelaBreve = !canc
    ? 'Puedes cancelar hasta 20 días antes del viaje (30 días en programas de trekking).'
    : `Puedes cancelar hasta el <b class="venta-riesgo__fecha">${ddmmaaaa(typeof canc === 'string' ? canc : canc.fecha)}</b>${typeof canc === 'string' ? '' : `, ${canc.dias} días antes del viaje`}.`;
  const cancelaHtml = !canc ? '' : `<p class="venta-cancela rv"><b>Puedes cancelar cuando quieras hasta el ${ddmmaaaa(typeof canc === 'string' ? canc : canc.fecha)}</b>${typeof canc === 'string' ? '' : ` (${canc.dias} días antes del viaje)`}, según nuestros <a href="${esc(terminos)}">términos y condiciones</a>.</p>`;

  // ----- portada -----
  const paisOrigen = esc(viaje.paisOrigen || '');
  const flag = bandera(viaje.paisOrigen);
  const espera = personas > 1 ? 'los está esperando' : 'te está esperando';
  const titulo = viaje.pais ? `${esc(d.cliente)}, ${esc(viaje.pais)} ${espera}.` : `${esc(d.cliente)}, ${escBr(txt(d.portada && d.portada.lugar, 80))} ${espera}.`;
  const portada = `<header class="cover" id="inicio" style="${fondo('cover', fotoSegura(d.portada && d.portada.foto, d.portada && d.portada.lugar, viaje.nombre))}">
    <div class="cover__top"><div class="shell"><div class="cover__logo"><img src="${WEB}/assets/logo.svg" alt=""><span>Luna Llena Travel</span></div></div></div>
    <div class="shell cover__body">
      <h1>${titulo}</h1>
      <div class="cover__meta">${paisOrigen ? `<div><b>Desde</b>${flag ? `<span class="venta-bandera" aria-hidden="true">${flag}</span>` : ''}${paisOrigen}</div>` : ''}<div><b>Fechas</b><span class="venta-fechas" aria-hidden="true"><i></i><i></i><i></i></span>${esc(viaje.fechas || 'Fechas a confirmar')}</div><div><b>Viajeros</b><span class="venta-viajeros" aria-hidden="true">${ICONOS.persona.repeat(Math.min(personas, 6))}</span>${personas} ${personas === 1 ? 'viajero' : 'viajeros'}</div></div>
      ${vence('venta-vence venta-vence--hero')}
      ${corta ? '<a class="btn" href="#itinerario">Ver el viaje ↓</a>' : '<a class="btn" href="#recorrido">Ver el recorrido ↓</a>'}
    </div>
  </header>`;

  // ----- video de bienvenida (opcional) -----
  let video = '';
  if (d.videoUrl) {
    const yt = d.videoUrl.match(/(?:youtu\.be\/|v=|shorts\/)([\w-]{11})/);
    const vm = d.videoUrl.match(/vimeo\.com\/(\d+)/);
    const embed = yt ? `https://www.youtube-nocookie.com/embed/${yt[1]}?autoplay=1&rel=0` : vm ? `https://player.vimeo.com/video/${vm[1]}?autoplay=1` : '';
    const player = embed
      ? `<button type="button" class="venta-video__play" data-embed="${esc(embed)}"${yt ? ` style="--poster:url('https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg')"` : ''} aria-label="Reproducir video de bienvenida"><span></span></button>`
      : `<video src="${esc(d.videoUrl)}" controls preload="metadata" playsinline></video>`;
    video = `
  <section class="venta-video" id="bienvenida"><div class="narrow"><span class="eyebrow">Un saludo antes de empezar</span><div class="venta-video__marco">${player}</div></div></section>`;
  }

  // ----- recorrido: ciudades -----
  const ciudades = Array.isArray(d.ciudades) ? d.ciudades : [];
  // Viaje de un solo lugar (p. ej. solo Cusco): sin "Capítulo 01" ni títulos de "puerta de entrada", porque no hay nada más después.
  const unSoloLugar = ciudades.length <= 1 && (Array.isArray(d.flujo) ? d.flujo : []).filter((x) => x && x.t === 'cap').length <= 1;
  const ciudadesHtml = ciudades.map((c, i) => {
    const t = lista(c.tags, 4);
    const titulo = unSoloLugar ? c.nombre : txt(c.titulo, 80) || c.nombre;
    return `<article class="city rv" style="--photo:url('${esc(c.foto)}')"><span class="city__n">${pad2(i + 1)}</span><div class="city__in"><p class="city__date">${esc([c.rango, c.nombre].filter(Boolean).join(' · '))}</p><h3>${escBr(titulo)}</h3>${c.noches > 0 ? `<p class="city__hotel">${c.noches} ${c.noches === 1 ? 'noche' : 'noches'}${c.propio ? ' · alojamiento por tu cuenta' : ` en <b>${esc(c.hotel)}</b>`}</p>` : ''}${txt(c.linea, 200) ? `<p class="city__line">${esc(txt(c.linea, 200))}</p>` : ''}${t.length ? `<div class="tags">${t.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}</div></article>`;
  }).join('\n');

  // ----- día por día -----
  const flujo = (Array.isArray(d.flujo) ? d.flujo : []).map((x) => {
    const it = x && (x.t === 'cap' || x.t === 'dia') ? { ...x, foto: fotoSegura(x.foto, x.t === 'cap' ? x.ciudad : x.lugar, x.titulo, x.ciudad, (ciudades[0] || {}).nombre) } : x;
    if (it.t === 'cap') {
      const pills = [it.noches ? `${it.noches} ${it.noches === 1 ? 'noche' : 'noches'}` : 'De paso', ...lista(it.pills, 3).filter((x) => !/^\d+ noches?$/.test(x))].slice(0, 4);
      return `<section class="chapter" data-city-start="${esc(it.ciudad)}" style="${fondo('chapter', it.foto)}"><div class="chapter__in rv">${unSoloLugar ? (it.fecha ? `<span class="chapter__step">${esc(it.fecha)}</span>` : '') : `<span class="chapter__step">${esc(`Capítulo ${pad2(it.n)}${it.fecha ? ' · ' + it.fecha : ''}`)}</span>`}<h3>${escBr(unSoloLugar ? it.ciudad : txt(it.titulo, 80) || it.ciudad)}</h3>${txt(it.copy, 300) ? `<p>${esc(txt(it.copy, 300))}</p>` : ''}<div class="pills">${pills.map((x) => `<span>${esc(x)}</span>`).join('')}</div></div></section>`;
    }
    if (it.t === 'dia') {
      const momentos = Array.isArray(it.momentos) ? it.momentos : [];
      const crono = momentos.length ? `<div class="tl"><p class="tl__t">Cronograma del día</p><ol>${momentos.map((m) => `<li class="tl__i"><time>${esc(m.time)}</time><div class="tl__c">${m.image ? `<img src="${esc(m.image)}" alt="${esc(m.title)}" loading="lazy">` : ''}${m.title ? `<h5>${esc(m.title)}</h5>` : ''}${m.text ? `<p>${esc(m.text)}</p>` : ''}</div></li>`).join('')}</ol></div>` : '';
      const chips = lista(it.chips, 5);
      const gal = (Array.isArray(it.galeria) ? it.galeria : []).filter((g) => g && /^https:\/\//.test(g.src || '')).slice(0, 4);
      const galeria = gal.length ? `<div class="gal gal--${gal.length}">${gal.map((g) => `<img src="${esc(g.src)}" alt="${esc(g.alt || it.titulo)}" loading="lazy">`).join('')}</div>` : '';
      const relato = it.sinRelato ? '' : txt(it.relato, 700);
      // Lo que no incluye y qué llevar ese día (sale de la ficha de la web de cada tour).
      const noInc = lista(it.no_incluye, 6, 110), llevar = lista(it.llevar, 8, 90);
      const bloqueDx = (t, xs, tipo) => (xs.length ? `<div class="dx__b"><p class="tl__t">${t}</p>${checklist(xs, tipo)}</div>` : '');
      const confirmar = lista(it.confirmar, 6, 110).map((x) => `${x}: tarifa a confirmar, no está sumada al total`);
      // Lo que se paga allá (tasas de ingreso: ct_pagos_destino) y las aclaraciones del día (recojo, altura, comidas…).
      const pagos = (Array.isArray(it.pagos) ? it.pagos : []).slice(0, 6).map((p) => `${txt(p && p.concepto, 100)}: ${txt(p && p.monto, 40)}${p && p.nota ? ` (${txt(p.nota, 80)})` : ''}`).filter((x) => !/^: /.test(x));
      const acl = (Array.isArray(it.aclaraciones) ? it.aclaraciones : []).slice(0, 8).map((a) => (a && a.texto ? `${TITULO_ACL[a.tipo] && a.tipo !== 'otro' ? `${TITULO_ACL[a.tipo]}: ` : ''}${txt(a.texto, 260)}` : '')).filter(Boolean);
      // Dos columnas: lo que cuesta y no entra a la izquierda ("Se paga allá" debajo de "No incluye": suele ser corto), y lo que
      // hay que saber a la derecha. Una columna vacía no deja hueco.
      // Plantilla corta: "No incluye", "Qué llevar" y "Se paga allá" van cerrados y se abren al tocarlos; lo demás queda a la vista.
      const desplegable = (t, xs, tipo) => (xs.length ? `<details class="dsp"><summary>${t}</summary>${checklist(xs, tipo)}</details>` : '');
      const plegados = corta ? desplegable('No incluye', noInc, 'no') + desplegable('Qué llevar', llevar, 'si') + desplegable('Se paga allá', pagos, 'punto') : '';
      const cols = corta ? [bloqueDx('Precio', confirmar, 'punto'), bloqueDx('Para tener en cuenta', acl, 'punto')].filter(Boolean) : [
        bloqueDx('Precio', confirmar, 'punto') + bloqueDx('No incluye', noInc, 'no') + bloqueDx('Se paga allá', pagos, 'punto'),
        bloqueDx('Para tener en cuenta', acl, 'punto') + bloqueDx('Qué llevar', llevar, 'si'),
      ].filter(Boolean);
      const extra = cols.length ? `<div class="dx${cols.length === 1 ? ' dx--1' : ''}">${cols.map((c) => `<div class="dx__c">${c}</div>`).join('')}</div>` : '';
      return `<article class="day day--${esc(it.kind)} rv"${corta ? ` id="dia-${Number(it.dia)}"` : ''} data-day="${pad2(it.dia)}" data-place="${esc(it.lugar || it.ciudad)}"><div class="day__photo">${imgDia(it.foto, it.titulo)}${marcaDia(it)}</div><div class="day__body"><p class="day__kicker">${esc(it.kicker || it.ciudad)}</p><h4>${esc(it.titulo)}</h4>${relato ? `<p>${esc(relato)}</p>` : ''}${chips.length ? `<div class="chips">${chips.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}${galeria}${crono}${extra}${plegados ? `<div class="dsps">${plegados}</div>` : ''}</div></article>`;
    }
    if (it.t === 'hotel') {
      // Fotos propias del hotel (habitación, recepción, desayuno, baño): la primera va arriba, el resto acá.
      const galeriaHotel = (h) => { const fs = (Array.isArray(h.galeria) ? h.galeria : []).filter((u) => /^https:\/\//.test(u)).slice(0, 3); return fs.length ? `<div class="hotel__gal">${fs.map((u) => `<img src="${esc(u)}" alt="${esc(h.nombre)}" loading="lazy">`).join('')}</div>` : ''; };
      const filas = (it.filas || []).filter((f) => f && f[1]);
      return `<article class="hotel rv"><div class="hotel__img" style="--photo:url('${esc(it.foto)}')"><span class="hotel__nights">${it.noches} ${it.noches === 1 ? 'noche' : 'noches'}</span></div><div class="hotel__body"><p class="hotel__city">Check-in · día ${pad2(it.dia)} · ${esc(it.ciudad)}</p><h3>${esc(it.nombre)}</h3>${(Array.isArray(it.descripcion) ? it.descripcion : []).slice(0, 6).map((x) => `<p class="hotel__desc">${esc(x)}</p>`).join('')}${Array.isArray(it.servicios) && it.servicios.length ? `<div class="hotel__srv">${checklist(it.servicios, 'si')}</div>` : ''}<dl>${filas.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${galeriaHotel(it)}</div></article>`;
    }
    if (it.t === 'vuelo') {
      if (it.foto) return `<div class="flight flight--foto rv" style="--photo:url('${esc(it.foto)}')">${AVION}<p>${esc(it.texto)}${it.detalle ? `<small>${esc(it.detalle)}</small>` : ''}</p>${it.precio ? `<div class="px">${esc(it.precio)}${it.confirmado ? '' : '<small>Tarifa estimativa</small>'}</div>` : ''}</div>`;
      return `<div class="flight rv">${AVION}<p>${esc(it.texto)}${it.detalle ? `<small>${esc(it.detalle)}</small>` : ''}</p>${it.precio ? `<div class="px">${esc(it.precio)}${it.confirmado ? '' : '<small>Tarifa estimativa</small>'}</div>` : ''}</div>`;
    }
    return '';
  }).filter(Boolean);
  const fin = d.final || {};
  const mapa = recorridoHtml(d, { assets: crm });
  const nDias = Number(viaje.dias) || 0, nDest = (mapa && paradasDe(d).length) || Number(viaje.destinos) || ciudades.length;
  // "Un viaje que se va revelando" solo tiene sentido en viajes largos; en 1 a 3 días, un título directo.
  const cabezaItinerario = nDias === 1
    ? `<span class="eyebrow rv">Tu día</span><h2 class="h2 rv">Todo el día,<br>paso a paso.</h2><p class="lead rv">Lo que vas a vivir, en el orden en que lo vas a vivir.</p>`
    : nDias > 1 && nDias <= 3
      ? `<span class="eyebrow rv">Día por día</span><h2 class="h2 rv">Tu viaje,<br>paso a paso.</h2><p class="lead rv">Cada día, uno debajo del otro, tal como lo vas a vivir.</p>`
      : `<span class="eyebrow rv">Día por día</span><h2 class="h2 rv">Un viaje que se<br>va revelando.</h2><p class="lead rv">Cada día, uno debajo del otro, tal como lo vas a vivir. A medida que avanzas, la barra de arriba marca en qué parte del viaje estás.</p>`;

  // Plantilla corta: título centrado y, abajo, los destinos con sus fechas; cada uno lleva a su día.
  const linea = corta ? lineaDeTiempo(d) : [];
  const cabezaCorta = `<div class="head viaje-cab rv"><h2 class="h2">${nDias === 1 ? 'Tu viaje, paso a paso' : `Tu viaje${viaje.pais ? ` por ${esc(viaje.pais)}` : ''},<br>día por día`}</h2>
      ${linea.length > 1 ? `<ol class="lt${linea.length > 7 ? ' lt--larga' : ''}" aria-label="Destinos y fechas">${linea.map((x) => `<li><a href="#dia-${x.desde}"><b>${esc(x.nombre)}</b><span>${esc(x.fecha)}</span></a></li>`).join('')}</ol>` : ''}</div>`;

  // ----- incluye -----
  const inc = d.incluye || {};
  const items = (Array.isArray(inc.items) ? inc.items : []).map((it) => ({ title: txt(it && it.title, 90), detail: [txt(it && it.detail, 160), it && it.confirmar ? 'Tarifa a confirmar' : ''].filter(Boolean).join(' · ') })).filter((it) => it.title).slice(0, 16);
  const noIncluye = txt(inc.no_incluye, 300) || 'Vuelos internacionales, propinas y gastos personales.';
  // Como checklist ✗: un ítem por coma o punto y coma.
  const noIncluyeLista = noIncluye.split(/\s*[;,·]\s*/).map((x) => x.replace(/\.$/, '').trim()).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1));

  const incluyeHtml = `<section class="sec sec--paper" id="incluye"><div class="shell inc">
      <div><span class="eyebrow rv">Lo importante ya está resuelto</span><h2 class="h2 rv">Viajar sin<br>hacer planillas.</h2>${txt(inc.copy, 300) ? `<p class="lead rv">${esc(txt(inc.copy, 300))}</p>` : ''}</div>
      <div class="rv"><ul class="checks">${items.map((it) => `<li>${CHECK}<span>${esc(it.title)}${it.detail ? `<small>${esc(it.detail)}</small>` : ''}</span></li>`).join('')}</ul><div class="no"><b>No incluye</b>${checklist(noIncluyeLista, 'no')}</div></div>
    </div></section>`;
  // Plantilla corta: después de los viajeros y antes de la tarifa, como una lista en columnas.
  const incluyeCorto = `<section class="sec" id="incluye"><div class="shell">
      <h2 class="h2 inc2__t rv">Qué incluye tu viaje</h2>
      <ul class="inc2 rv">${items.map((it) => `<li>${CHECK}<div><b>${esc(it.title)}</b>${it.detail ? `<small>${esc(it.detail)}</small>` : ''}</div></li>`).join('')}</ul>
      <p class="inc2__no rv"><b>No incluye:</b> ${esc(noIncluyeLista.join(' · '))}</p>
    </div></section>`;

  // ----- inversión -----
  // Ítems: texto suelto (propuestas viejas o paquete) o { t, pp, nota, total? } con el precio de cada cosa, siempre a la vista (Lorenzo, 22/12/2026).
  // Con total (habitaciones de hotel) se muestra el precio de la habitación entera, no por persona.
  const itemsPrecio = (xs) => {
    if (!xs.length) return '';
    if (xs.every((x) => typeof x === 'string')) return `<ul>${xs.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
    return `<div class="det"><ol>${xs.map((x) => typeof x === 'string' ? `<li><span>${esc(x)}</span></li>`
      : `<li><span>${esc(x.t)}${x.nota ? `<em>${esc(x.nota)}</em>` : ''}</span><b>${Number(x.total) > 0 ? `${esc(usdR(x.total))} <small>total</small>` : Number(x.pp) > 0 ? `${esc(usdR(x.pp))} <small>p/p</small>` : x.falta ? 'A confirmar' : 'Incluido'}</b></li>`).join('')}</ol></div>`;
  };
  const filasPrecio = (Array.isArray(d.precio && d.precio.filas) ? d.precio.filas : []).map((f) => `<div class="row rv"><div><h4>${esc(f.titulo)}</h4><small>${esc(f.detalle || '')}</small></div><div class="amt">${!(Number(f.montoPP) > 0) && (f.items || []).some((x) => x && x.falta) ? 'A confirmar' : `${esc(usdR(f.montoPP))} <small>p/p</small>`}</div>${itemsPrecio(f.items || [])}</div>`).join('\n');
  const notaExtra = txt(d.precio && d.precio.nota, 400);
  const faltan = lista(d.precio && d.precio.aConfirmar, 20, 90);
  const notaFaltan = faltan.length ? ` Tarifa a confirmar, no sumada al total: ${esc(faltan.join(', '))}.` : '';
  // "Lo que pagas allá": tasas de ingreso y boletos que no van en el precio (ct_pagos_destino), con el total aproximado por persona.
  const pd = d.pagosDestino && Array.isArray(d.pagosDestino.items) ? d.pagosDestino : null;
  const fmtM = (n, mon) => `${mon} ${new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
  const totalAlla = pd ? [Number(pd.totalPen) > 0 ? fmtM(pd.totalPen, 'S/') : '', Number(pd.totalUsd) > 0 ? `~${fmtM(pd.totalUsd, 'USD')}` : ''].filter(Boolean).join(' · ') : '';
  // Resumen chico a propósito (Lorenzo, 22/12/2026): el detalle está en cada día; acá alcanza con saber que existe y cuánto suma.
  const pagosAlla = pd && pd.items.length ? `<div class="alla rv"><p><b>Lo que pagas allá</b>${totalAlla ? `, aprox. ${esc(totalAlla)} por persona` : ''}. No está en el precio y puede cambiar.</p><ul>${pd.items.slice(0, 12).map((p) => `<li>${esc(txt(p.concepto, 100))}: ${esc(txt(p.monto, 40))}${p.nota ? ` (${esc(txt(p.nota, 80))})` : ''}${p.dia ? `, día ${esc(String(p.dia))}` : ''}</li>`).join('')}</ul></div>` : '';
  const notaInv = `Valor referencial por persona. No incluye vuelo internacional. Sujeto a disponibilidad al momento de reservar.${notaFaltan}${notaExtra ? ' ' + esc(notaExtra) : ''}`;
  const conf = cfg.agencia.confianza || [];
  const confianzaInv = conf.length
    ? `\n      <ul class="venta-confianza rv">${conf.map((c) => `<li>${c.icono && ICONOS[c.icono] ? ICONOS[c.icono] : `<b>${esc(c.cifra)}</b>`}<span>${esc(c.texto.replace(/\{(\w+)\}/g, (m, k) => cfg.agencia[k] ?? m))}${c.texto.includes('{ruc}') ? ` · <a href="${VERIFICAR_RUC}" target="_blank" rel="noopener">Verificar en SUNAT</a>` : ''}</span></li>`).join('')}</ul>`
    : '';
  const notaTarjeta = pago.recargoTarjeta ? `<p class="venta-nota">Con tarjeta se suma un ${pago.recargoTarjeta}%${nuevas ? ', solo sobre lo que pagas con tarjeta' : ''}.</p>` : '';
  const riesgo = `<div class="venta-riesgo rv">
        <div class="venta-riesgo__item">${ICONOS.escudo}<div><b>Cancelación</b><p>${cancelaBreve}</p><a href="${esc(terminos)}">Ver términos y condiciones</a></div></div>
        <div class="venta-riesgo__item venta-riesgo__item--medios"><div><b>Medios de pago</b>${logosPago(pago.mediosDePago || [])}${notaTarjeta}</div></div>
      </div>`;

  // ----- cómo reservar -----
  // Con las condiciones nuevas, si faltan menos de saldoDias (20) para el viaje se paga el 100 % al reservar.
  const todoYa = nuevas && Number(pago.saldoDias) > 0 && Boolean(viaje.inicio) && (Date.parse(viaje.inicio) - Date.parse(hoy)) / 864e5 < pago.saldoDias;
  const pctReserva = todoYa ? 100 : pago['señaPorcentaje'];
  const seña = Math.round(total * personas * pctReserva) / 100;
  const paraTodos = `${esc(usdD(seña))} en total para ${personas} ${personas === 1 ? 'viajero' : 'viajeros'}.`;
  const conTarjeta = nuevas && pago.recargoTarjeta && seña > 0 ? ` Con tarjeta se suma un ${pago.recargoTarjeta}%, solo sobre lo que pagas con tarjeta: serían ${esc(usdD(Math.round(seña * (100 + Number(pago.recargoTarjeta))) / 100))}.` : '';
  const tituloPago = todoYa ? 'Pagas el 100%' : `Abonas la seña del ${pago['señaPorcentaje']}%`;
  const textoPago = !nuevas ? `${paraTodos} El saldo se paga ${esc(pago.saldoCuando)}.`
    : todoYa ? `${paraTodos} Faltan menos de ${pago.saldoDias} días para tu viaje, por eso se paga el 100% al reservar.${conTarjeta}`
      : `${paraTodos} El saldo se paga ${esc(pago.saldoCuando)}. También puedes pagar el 100% al reservar. Si viajas en menos de ${pago.saldoDias} días, se paga el 100% al reservar.${conTarjeta}`;
  const sinEntradas = nuevas ? ' Si no se consiguen las entradas a Machu Picchu, te ofrecemos otro circuito, horario o día. Si ninguna opción te sirve, te devolvemos toda la seña.' : '';
  const tieneMP = tags.has('machu-picchu') || mpViaje.aplica;
  const emitimosMP = mpViaje.aplica ? queEmitimos(mpViaje) : 'las entradas a Machu Picchu';
  const cal = cfg.calcomUrl
    ? `<a class="btn btn--lg venta-btn--linea" href="${esc(cfg.calcomUrl)}" target="_blank" rel="noopener" data-cta="llamada">Agendar llamada de 10 min</a>`
    : `<span class="venta-ph venta-ph--btn">Falta: link de Cal.com (config › calcomUrl)</span>`;
  // Con Machu Picchu / tren el orden es: datos de cada pasajero -> términos (dentro del mismo formulario) -> seña.
  const emitimos = mp.aplica ? queEmitimos(mp) : '';
  const pasosMP = `
        <li><span class="venta-pasos__n">01</span><div><h3>Validamos el itinerario y la disponibilidad</h3><p>Revisamos contigo fechas, servicios y horarios, y ajustamos lo que haga falta antes de reservar.</p></div></li>
        <li><span class="venta-pasos__n">02</span><div><h3>Nos envías los datos de cada pasajero</h3><p>Son los que pide el boleto oficial de Machu Picchu: procedencia, documento, nombre completo, fecha de nacimiento y sexo. Con ellos reservamos ${esc(emitimos)}, que tienen cupos limitados. <a href="#pasajeros" data-cta="ver-pasajeros">Completar el formulario ↓</a></p></div></li>
        <li><span class="venta-pasos__n">03</span><div><h3>Aceptas los términos y condiciones</h3><p>Los aceptas dentro del mismo formulario. Están completos en <a href="${esc(terminos)}">nuestros términos</a>.</p></div></li>
        <li><span class="venta-pasos__n">04</span><div><h3>${tituloPago}</h3><p>${textoPago} Coordinamos contigo el medio de pago. Aceptamos:</p>${logosPago(pago.mediosDePago || [])}</div></li>
        <li><span class="venta-pasos__n">05</span><div><h3>Confirmamos tu reserva en menos de 24 h</h3><p>Emitimos ${esc(emitimos)} y te enviamos la confirmación del viaje.${sinEntradas}</p></div></li>`;
  const pasosBase = `
        <li><span class="venta-pasos__n">01</span><div><h3>Validamos el itinerario y la disponibilidad</h3><p>Revisamos contigo fechas, servicios y horarios, y ajustamos lo que haga falta antes de reservar.</p></div></li>
        <li><span class="venta-pasos__n">02</span><div><h3>Coordinamos el medio de pago</h3><p>Elegimos juntos la forma más cómoda de pagar desde tu país. Aceptamos:</p>${logosPago(pago.mediosDePago || [])}</div></li>
        <li><span class="venta-pasos__n">03</span><div><h3>Aceptas los términos y condiciones</h3><p>Están completos en <a href="${esc(terminos)}">nuestros términos</a>.</p></div></li>
        <li><span class="venta-pasos__n">04</span><div><h3>${tituloPago}</h3><p>${textoPago}</p></div></li>
        <li><span class="venta-pasos__n">05</span><div><h3>Reservamos y confirmamos en menos de 24 h</h3><p>${tieneMP ? `Con ${todoYa ? 'el pago' : 'la seña'} y los pasaportes, reservamos primero ${esc(emitimosMP)} y después el resto de los servicios. Te enviamos la confirmación del viaje.${sinEntradas}` : `Con ${todoYa ? 'el pago' : 'la seña'} y los pasaportes, reservamos todos los servicios y te enviamos la confirmación del viaje.`}</p></div></li>`;
  // Foto de los pasaportes por WhatsApp (reemplaza al formulario): no es un requisito, es para reservar apenas decidan.
  const unoSolo = personas === 1;
  const waPasaportes = wa('Hola, ya quiero reservar, te paso la foto de los pasaportes');
  const pasaportes = mp.aplica || ia ? '' : `
      <div class="pasap rv">
        <div class="pasap__txt">
          <h3>${unoSolo ? 'Mándanos la foto de tu pasaporte' : 'Mándanos la foto de los pasaportes'}</h3>
          <p>No es un paso previo ni te compromete a nada. ${unoSolo ? 'La pedimos' : 'Las pedimos'} para tener los datos listos: el día que decidas avanzar, reservamos todo en el momento, sin volver a pedirte nada.</p>${tieneMP ? `
          <p class="pasap__mp"><b>Machu Picchu va primero.</b> Es lo más importante del viaje y lo que más rápido se agota: las entradas tienen cupo por día y en temporada alta se terminan con semanas de anticipación. Con ${unoSolo ? 'tu pasaporte' : 'los pasaportes'} a mano, reservamos ${esc(emitimosMP)} apenas confirmes.</p>` : ''}
        </div>
        <a class="btn btn--wa btn--lg" href="${esc(waPasaportes)}" target="_blank" rel="noreferrer" data-cta="pasaportes">Enviar por WhatsApp</a>
      </div>`;
  const reserva = `
    <section class="sec" id="reserva"><div class="shell venta-reserva">
      <div class="head"><span class="eyebrow rv">Cómo reservar</span><h2 class="h2 rv">Así reservas<br>tu viaje.</h2></div>${pasaportes}
      <ol class="venta-pasos rv">${mp.aplica ? pasosMP : pasosBase}
      </ol>
      ${cancelaHtml}
      ${vence('venta-vence venta-vence--reserva rv')}
      <div class="venta-botones rv">
        <a class="btn btn--wa btn--lg" href="${esc(waDuda)}" target="_blank" rel="noreferrer" data-cta="duda">Tengo una duda</a>
        ${cal}
        ${ia ? `<a class="btn btn--lg venta-btn--linea" href="#ia-aviso" aria-disabled="true" style="${BLOQ}" data-cta="reservar-bloqueado">Disponible cuando el equipo la apruebe</a>` : `<a class="btn btn--lg venta-btn--linea" href="${esc(hrefReservar)}"${destinoReservar} data-vencida-href="${esc(waVencida)}" data-cta="reservar">Quiero reservar</a>`}
      </div>
    </div></section>`;

  // ----- testimonios por tag + equipo -----
  const tests = cfg.testimonios.filter((t) => t.tags.some((x) => tags.has(x)));
  const resenaHtml = (r) => `<blockquote class="venta-resena"><div class="resena__s" aria-label="5 de 5 estrellas">★★★★★</div><h4>${esc(r.t)}</h4><p>“${esc(r.p)}”</p><small>${esc(r.n)} · ${esc(r.f)} · ${esc(r.src)}</small></blockquote>`;
  const resenas = tests.length
    ? `<div class="venta-resenas rv" data-venta-carrusel><div class="venta-resenas__pista">${tests.map(resenaHtml).join('')}</div>${tests.length > 1 ? `<div class="venta-dots">${tests.map((r, i) => `<button type="button" aria-label="Reseña ${i + 1}"${i === 0 ? ' class="on"' : ''}></button>`).join('')}</div>` : ''}</div>\n      `
    : '';
  const guias = EQUIPO.map((g) => `<li><img src="${WEB}/cotizar/equipo/${g.foto}.webp" alt="${esc(g.nombre)}" loading="lazy"><b>${esc(g.nombre)}</b><span>Guía oficial</span></li>`).join('');
  const confianza = `<section class="sec" id="confianza"><div class="shell aut">
      <p class="eyebrow rv">Lo que dicen</p>
      ${resenas}<div class="equipo rv"><h3>Quiénes te van a atender</h3><p class="equipo__sub">Nuestros guías oficiales de turismo también responden tu WhatsApp: sabes con quién hablas desde el primer mensaje.</p>
        <div class="lider"><img src="${WEB}/cotizar/equipo/1.webp" alt="Álvaro Oblitas Mora" loading="lazy"><div><b>Álvaro Oblitas Mora</b><span>Dueño y guía principal</span></div></div>
        <ul class="guias">${guias}</ul></div>
      <div class="docs rv"><h3>Agencia registrada</h3><p class="docs__sub">Los documentos de Luna Llena Travel, tal como están colgados en nuestra oficina de Cusco. Toca uno para verlo grande.</p>
        <ul>${DOCUMENTOS.map((x) => `<li><a href="${crm}/p-assets/agencia/${x.foto}.webp" data-lb target="_blank" rel="noopener"><img src="${crm}/p-assets/agencia/${x.foto}.webp" alt="${esc(x.titulo)}" loading="lazy"></a><b>${esc(x.titulo)}</b><span>${esc(x.detalle)}</span></li>`).join('')}</ul></div>
    </div></section>`;

  // ----- preguntas frecuentes -----
  const faq = cfg.faq.map((f) => {
    const r = f.respuesta ? `<p>${esc(rellenar(f.respuesta, pago))}</p>` : '';
    const todo = f.todo ? `<p>${ph(f.todo)}</p>` : '';
    return `<details class="${f.respuesta ? '' : 'venta-solo-preview'}"><summary>${esc(f.pregunta)}</summary><div>${r}${todo}</div></details>`;
  }).join('');
  const faqHtml = `
    <section class="sec sec--paper" id="preguntas"><div class="shell venta-faq">
      <div class="head"><span class="eyebrow rv">Preguntas frecuentes</span><h2 class="h2 rv">Lo que suelen<br>preguntarnos.</h2></div>
      <div class="venta-faq__lista rv">${faq}</div>
    </div></section>`;

  // ----- por qué reservar con nosotros y no por tu cuenta (antes de "Cómo reservar") -----
  const BENEFICIOS = [
    ['Te acompañamos todo el viaje', 'Antes, durante y hasta que vuelves a casa tienes un WhatsApp que responde, con personas que conocen tu itinerario.', 'Por tu cuenta, cada hotel, tren y tour es un contacto distinto.'],
    ['Si algo falla, lo resolvemos nosotros', 'Un tren que cambia de horario, un traslado que no llega, un error en una entrada: lo arreglamos con nuestros contactos locales, sin que pierdas el día.', 'Por tu cuenta, lo resuelves tú, en el lugar y contra reloj.'],
    ['Experiencia en el terreno', 'Somos guías oficiales y armamos estos recorridos todo el año: sabemos qué horario conviene, dónde aclimatarse y qué evitar.', 'Por tu cuenta, lo aprendes sobre la marcha.'],
    ['Todo encaja', 'Tren, entradas, tours y hoteles coordinados entre sí, con horarios pensados para que llegues a tiempo y sin correr.', 'Por tu cuenta, cada reserva va por separado y los horarios no siempre cuadran.'],
  ];
  const porQue = `
    <section class="sec" id="con-nosotros"><div class="shell">
      <div class="head"><span class="eyebrow rv">Con nosotros o por tu cuenta</span><h2 class="h2 rv">No viajas<br>solo.</h2><p class="lead rv">Puedes reservar cada cosa por tu cuenta. La diferencia es quién está del otro lado cuando algo cambia.</p></div>
      <ul class="porque rv">${BENEFICIOS.map(([t, p, s], i) => `<li><span class="porque__n">${pad2(i + 1)}</span><h3>${esc(t)}</h3><p>${esc(p)}</p><small>${esc(s)}</small></li>`).join('')}</ul>
    </div></section>`;

  // ----- datos de los pasajeros para Machu Picchu / tren (al final de la página) -----
  const pasajerosHtml = mp.aplica
    ? seccionPasajeros(d, {
      slug, personas, sena: seña, pago, mp, notaTarjeta, ultimoPaso: nuevas ? `Último paso: ${todoYa ? 'el pago del 100%' : `la seña del ${pago['señaPorcentaje']}%`}. ${textoPago}` : null, vencida, vista, inicio: viaje.inicio || null,
      terminos: { url: terminos, version: cfg.terminos.version },
      logos: logosPago(pago.mediosDePago || []),
      waPago: wa(`Hola Luna Llena Travel, ya envié los datos de los pasajeros de ${ref} y quiero ${todoYa ? 'pagar la reserva' : 'abonar la seña'}.`),
    })
    : '';

  // ----- compartir -----
  const textoCompartir = `Mira nuestro viaje${viaje.pais ? ` a ${viaje.pais}` : ''} con ${cfg.agencia.nombre}: ${sitio}/${slug}/`;

  // ----- datos que la página declara (el CRM los lee para validar la reserva) -----
  const datosVenta = {
    slug, numero: d.numero, cliente: d.cliente, validUntil: d.validUntil, version: d.version, status: d.status || 'enviada',
    viaje: { nombre: viaje.nombre, inicio: viaje.inicio, fin: viaje.fin },
    pasajeros: personas,
    precio: { totalPP: total },
    pago: { 'señaPorcentaje': pctReserva, recargoTarjeta: pago.recargoTarjeta, saldoCuando: pago.saldoCuando },
    terminosVersion: cfg.terminos.version,
    machuPicchu: mp.aplica,
  };
  const clases = [vencida && 'venta-vencida', vista && 'venta-preview'].filter(Boolean).join(' ');
  const lugares = [...new Set(ciudades.map((c) => c.nombre))];
  const tituloPagina = `Propuesta para ${d.cliente} — ${lugares.join(', ')} · Luna Llena Travel`;
  const banda = opciones.banda
    ? `<div role="status" style="position:sticky;top:0;z-index:9999;background:#B3261E;color:#fff;font:700 14px/1.3 system-ui,sans-serif;text-align:center;padding:10px 14px;letter-spacing:.02em">${esc(opciones.banda)}</div>`
    : '';
  const banderaUsada = flag ? `\n  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Color+Emoji&text=${encodeURIComponent(flag)}&display=swap">` : '';

  const cuerpoViaje = `  <div class="pbar" id="pbar" aria-label="Progreso del viaje">
    <div class="pbar__row"><a class="pbar__logo" href="#inicio"><img src="${WEB}/assets/logo.svg" alt=""><span>Luna Llena Travel</span></a><div class="pbar__where" id="pbar-where">Tu viaje</div><a class="pbar__cta" href="#inversion">Ver tarifa</a></div>
  </div>

  ${portada}${video}

  <main>
${corta ? '' : `    <section class="sec" id="recorrido"><div class="shell">
      <div class="head"><span class="eyebrow rv">El recorrido</span><h2 class="h2 rv">${nDest} ${nDest === 1 ? 'destino' : 'destinos'}.<br>Una sola historia.</h2>${txt(d.recorrido && d.recorrido.copy, 300) ? `<p class="lead rv">${esc(txt(d.recorrido.copy, 300))}</p>` : ''}</div>
      <div class="stats rv"><div><b>${nDias}</b><span>${nDias === 1 ? 'día' : 'días'}</span></div><div><b>${Math.max(0, nDias - 1)}</b><span>noches</span></div><div><b>${nDest}</b><span>${nDest === 1 ? 'destino' : 'destinos'}</span></div><div><b>${personas}</b><span>${personas === 1 ? 'viajero' : 'viajeros'}</span></div></div>
      ${mapa || `<div class="cities">${ciudadesHtml}</div>`}
    </div></section>

`}    <section class="sec sec--paper" id="itinerario"><div class="shell">
      ${corta ? cabezaCorta : `<div class="head">${cabezaItinerario}</div>`}
    </div>
    <div class="narrow flow">
      <div class="flow__linea" aria-hidden="true"><i></i></div>
      ${flujo.join('\n      ')}
      <div class="finish rv"><p>${esc(fin.stats || '')}</p><h3>${esc(txt(fin.titulo, 90) || 'Una historia completa, sin correrla.')}</h3><span>${esc(txt(fin.nota, 240) || 'Vuelos internacionales no incluidos. La propuesta se adapta al horario de llegada y salida del pasajero.')}</span></div>
    </div></section>

    ${corta ? '' : incluyeHtml}

    ${bandaAutoridad()}
    ${corta ? incluyeCorto : ''}

    <section class="sec sec--paper" id="inversion"><div class="shell invest">
      <div class="head">${corta ? '<h2 class="h2 rv">La tarifa<br>de tu viaje.</h2>' : '<span class="eyebrow rv">La inversión del viaje</span><h2 class="h2 rv">Lo que incluye<br>cada parte.</h2>'}<p class="lead rv">${esc(txt(d.precio && d.precio.copy, 240) || 'El detalle de cada parte del viaje, y abajo el total por persona.')}</p></div>
      <div class="rows">${filasPrecio}
</div>
      ${conMenores
        ? `<div class="total rv"><div><span>${ia ? 'Precio estimado del grupo' : 'Inversión total del grupo'}</span><small>${esc(grupoTxt)}${d.precio.ventaAdultos != null && d.precio.ventaMenores != null ? ` · adultos ${esc(usdR(d.precio.ventaAdultos))} · menores ${esc(usdR(d.precio.ventaMenores))}` : ''}</small></div><b>${esc(usdD(d.precio.totalGrupo))}</b></div>`
        : `<div class="total rv"><div><span>${ia ? 'Precio estimado por pasajero' : 'Inversión total por pasajero'}</span><small>${(d.ciudades || []).some((c) => c.noches > 0 && !c.propio) ? `En habitación ${personas === 1 ? 'simple' : 'doble'} · ` : ''}${personas} ${personas === 1 ? 'pasajero' : 'pasajeros'}: ${esc(usdR(total * personas))}</small></div><b>${esc(usdD(total))}</b></div>`}${confianzaInv}
      ${ia ? `<p class="rv" style="margin:10px 0 0;font-weight:700;color:#B35500">Precio estimado: lo confirma un agente al aprobar la propuesta.</p>` : ''}
      ${pagosAlla}
      ${vence('venta-vence venta-vence--precio rv')}
      ${corta ? '' : riesgo}
      <p class="invest__note">${notaInv}</p>
      <div class="cta rv"><p>¿${personas === 1 ? 'Te imaginas' : 'Se imaginan'} en este viaje? Podemos ajustar ritmo, tours y categoría de hotel hasta que sea exactamente el viaje que buscas.</p><a class="btn btn--lg" href="${corta ? urlReservar : '#reserva'}"${corta ? ' data-pagina="reservar"' : ''} data-cta="ver-reserva">Ver cómo reservar ${corta ? '→' : '↓'}</a></div>
    </div></section>
${corta ? '' : `    ${porQue}
    ${reserva}

    ${confianza}
    ${faqHtml}${ia ? '' : pasajerosHtml}
`}  </main>`;
  const precioTxt = conMenores ? `${usdD(d.precio.totalGrupo)} total` : `${usdD(total)} p/p`;
  // Página aparte de la reserva: volver al viaje siempre a la vista (arriba, fijo) y otra vez al final.
  const volver = (clase) => `<a class="${clase}" href="${urlViaje}#inversion" data-pagina="viaje" data-cta="volver-viaje">← Volver a tu viaje</a>`;
  const cuerpoReserva = `  <div class="vuelta"><div class="vuelta__in">${volver('vuelta__a')}<span>Propuesta de ${esc(d.cliente)}</span></div></div>
  <main class="pag-reserva">
    ${reserva.trim().replace('<div class="head"><span class="eyebrow rv">Cómo reservar</span><h2 class="h2 rv">Así reservas<br>tu viaje.</h2></div>', () => `<div class="head"><h1 class="h2 rv">Así reservas<br>tu viaje.</h1><p class="lead rv">${esc([viaje.nombre, viaje.fechas, `${personas} ${personas === 1 ? 'viajero' : 'viajeros'}`, precioTxt].filter(Boolean).join(' · '))}</p></div>`)}
    ${ia ? '' : pasajerosHtml}
    ${porQue}
    ${confianza}
    ${faqHtml}
    <p class="vuelta__fin">${volver('btn btn--lg venta-btn--linea')}</p>
  </main>`;
  const botonBarra = corta && !enReserva ? '<a class="btn" href="#inversion" data-cta="barra-tarifa">Ver tarifa</a>'
    : ia ? `<a class="btn" href="#ia-aviso" aria-disabled="true" style="${BLOQ}" data-cta="barra-reserva-bloqueado">Por aprobar</a>`
      : enReserva ? `<a class="btn" href="${esc(hrefReservar)}"${destinoReservar} data-vencida-href="${esc(waVencida)}" data-cta="barra-reserva">Reservar</a>`
        : `<a class="btn" href="${aFormulario ? '#pasajeros' : '#reserva'}" data-cta="barra-reserva">Reservar</a>`;

  return `<!DOCTYPE html>
<html lang="es"${clases ? ` class="${clases}"` : ''}>
<head>
  <meta charset="utf-8">
  <meta name="robots" content="noindex,nofollow,noarchive">
  <meta name="referrer" content="no-referrer">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#1E1B18">
  <title>${esc(tituloPagina)}</title>
  <link rel="icon" href="${WEB}/assets/logo.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@200;300;400;500;600;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="${crm}/p-assets/ll.css?v=20261231a">
<style>
@media print{ .pbar,.bottom,.btn--pdf,.btn--wa{display:none!important} .rv{opacity:1!important;transform:none!important} }
</style>
  <link rel="stylesheet" href="${assets}/_venta/venta.css">${banderaUsada}
</head>
<body>
  ${banda}${iaAviso}
  <script id="venta-datos" type="application/json">${JSON.stringify(datosVenta).replace(/</g, '\\u003c')}</script>
  <div class="venta-aviso-vencida" role="status">Esta propuesta venció. <a href="${esc(waVencida)}" target="_blank" rel="noreferrer" data-cta="vencida">Escríbenos para actualizarla</a></div>
  <script>const quote = ${jsonEnScript({ traveler: d.cliente, total, personas })};</script>

${enReserva ? cuerpoReserva : cuerpoViaje}

  <footer class="foot"><div class="shell">Luna Llena Travel · Agencia de viajes en Perú · Respondemos en horario de Perú · Propuesta N° ${esc(d.numero)} · <a href="${esc(terminos)}">Términos y condiciones</a><br>${esc(cfg.agencia.razonSocial)} · RUC ${esc(cfg.agencia.ruc)} · <a href="${VERIFICAR_RUC}" target="_blank" rel="noopener">Verificar en SUNAT</a></div></footer>

  <aside class="bottom" id="bottom" aria-label="Resumen de la propuesta"><div class="shell"><div><b>${conMenores ? esc(usdD(d.precio.totalGrupo)) + ' total' : esc(usdD(total)) + ' p/p'}</b>${ia ? ' <small>estimado</small>' : ''}</div><a class="btn venta-compartir" href="https://wa.me/?text=${esc(encodeURIComponent(textoCompartir))}" target="_blank" rel="noreferrer" data-cta="compartir" data-compartir="${esc(textoCompartir)}" aria-label="Compartir">${ICONOS.compartir}</a> ${botonBarra}</div></aside>
  <script src="${crm}/p-assets/ll.js?v=20261231a"></script>
${vista ? `  <script>/* vista previa: va dentro de un cuadro (srcdoc) del CRM, que muestra ahí mismo la otra página */
document.addEventListener('click', function (e) {
  var a = e.target.closest('a'); if (!a || window.parent === window) return;
  var h = a.getAttribute('href') || '', n = h.length > 1 && h[0] === '#' ? document.getElementById(h.slice(1)) : null;
  if (a.hasAttribute('data-pagina')) { e.preventDefault(); window.parent.postMessage({ propuestaPagina: a.getAttribute('data-pagina') }, '*'); }
  else if (n) { e.preventDefault(); n.scrollIntoView(); }   // dentro del cuadro, un link a #seccion recargaría el CRM
});</script>\n` : `  <script src="${assets}/_venta/venta.js" defer></script>\n`}</body>
</html>
`;
}
