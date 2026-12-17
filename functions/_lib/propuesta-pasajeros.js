// Datos de cada pasajero para las entradas a Machu Picchu y el tren, pedidos al final de la propuesta.
//
// Cuándo aparece: la propuesta incluye Machu Picchu (tour con entrada) o el tren (detectarMachuPicchu).
// Orden que ve el cliente: 1) datos de cada pasajero, 2) acepta los términos (dentro del mismo formulario),
// 3) abona la seña. Los campos son los del boleto oficial de Machu Picchu (procedencia, país, tarifa, documento, nombres,
// fecha de nacimiento, sexo, correo). El boleto es nominal e intransferible: un dato mal escrito lo invalida.
//
// Dónde quedan: tablas propuesta_pasajeros (una fila por visitante) y propuesta_pasajeros_envio (una fila por propuesta,
// con la versión de términos aceptada y cuándo). El número de documento y la fecha de nacimiento se guardan cifrados
// (_lib/cifrado.js, secret PASAPORTES_KEY) y se borran 30 días después del viaje. Se ven en el CRM: Propuestas y el pedido.
//
// REGLA: el servidor valida todo de nuevo (validarEnvio); lo que valida el navegador es solo comodidad.

import { cifrar, descifrar } from './cifrado.js';

export const PROCEDENCIAS = [
  { id: 'extranjero', nombre: 'Extranjero' },
  { id: 'peruano', nombre: 'Peruano' },
  { id: 'can', nombre: 'Comunidad Andina' },
  { id: 'cusqueno', nombre: 'Ciudadano cusqueño' },
  { id: 'residente', nombre: 'Residente extranjero en el Perú' },
];
export const TARIFAS = [
  { id: 'general', nombre: 'General' },
  { id: 'estudiante', nombre: 'Estudiante pregrado' },
  { id: 'menor', nombre: 'Menor de edad (3-17 años)' },
  { id: 'gratis', nombre: 'Menor de 3 años (ingreso gratis)' },
];
export const SEXOS = [{ id: 'M', nombre: 'Masculino' }, { id: 'F', nombre: 'Femenino' }];
export const DOCUMENTOS = {
  dni: 'DNI',
  die: 'Documento de Identidad Extranjero',
  pasaporte: 'Pasaporte',
  ce: 'Carné de extranjería',
};
// Qué documentos admite cada procedencia. Extranjero: los dos del boleto oficial. Peruanos y cusqueños: solo DNI.
// Comunidad Andina y residente: ver nota en el reporte (no estaban en las capturas; se dejó lo razonable).
export const DOCS_POR_PROCEDENCIA = {
  extranjero: ['die', 'pasaporte'],
  peruano: ['dni'],
  can: ['die', 'pasaporte'],
  cusqueno: ['dni'],
  residente: ['ce', 'pasaporte'],
};
export const PAIS_CAN = ['Bolivia', 'Colombia', 'Ecuador'];
export const MAX_VISITANTES = 20;

export const PAISES = ['Afganistán', 'Albania', 'Alemania', 'Andorra', 'Angola', 'Antigua y Barbuda', 'Arabia Saudita', 'Argelia', 'Argentina', 'Armenia', 'Australia', 'Austria', 'Azerbaiyán', 'Bahamas', 'Bangladés', 'Barbados', 'Baréin', 'Bélgica', 'Belice', 'Benín', 'Bielorrusia', 'Birmania', 'Bolivia', 'Bosnia y Herzegovina', 'Botsuana', 'Brasil', 'Brunéi', 'Bulgaria', 'Burkina Faso', 'Burundi', 'Bután', 'Cabo Verde', 'Camboya', 'Camerún', 'Canadá', 'Catar', 'Chad', 'Chile', 'China', 'Chipre', 'Colombia', 'Comoras', 'Corea del Norte', 'Corea del Sur', 'Costa de Marfil', 'Costa Rica', 'Croacia', 'Cuba', 'Dinamarca', 'Dominica', 'Ecuador', 'Egipto', 'El Salvador', 'Emiratos Árabes Unidos', 'Eritrea', 'Eslovaquia', 'Eslovenia', 'España', 'Estados Unidos', 'Estonia', 'Esuatini', 'Etiopía', 'Filipinas', 'Finlandia', 'Fiyi', 'Francia', 'Gabón', 'Gambia', 'Georgia', 'Ghana', 'Granada', 'Grecia', 'Guatemala', 'Guinea', 'Guinea Ecuatorial', 'Guinea-Bisáu', 'Guyana', 'Haití', 'Honduras', 'Hungría', 'India', 'Indonesia', 'Irak', 'Irán', 'Irlanda', 'Islandia', 'Islas Marshall', 'Islas Salomón', 'Israel', 'Italia', 'Jamaica', 'Japón', 'Jordania', 'Kazajistán', 'Kenia', 'Kirguistán', 'Kiribati', 'Kuwait', 'Laos', 'Lesoto', 'Letonia', 'Líbano', 'Liberia', 'Libia', 'Liechtenstein', 'Lituania', 'Luxemburgo', 'Macedonia del Norte', 'Madagascar', 'Malasia', 'Malaui', 'Maldivas', 'Malí', 'Malta', 'Marruecos', 'Mauricio', 'Mauritania', 'México', 'Micronesia', 'Moldavia', 'Mónaco', 'Mongolia', 'Montenegro', 'Mozambique', 'Namibia', 'Nauru', 'Nepal', 'Nicaragua', 'Níger', 'Nigeria', 'Noruega', 'Nueva Zelanda', 'Omán', 'Países Bajos', 'Pakistán', 'Palaos', 'Palestina', 'Panamá', 'Papúa Nueva Guinea', 'Paraguay', 'Perú', 'Polonia', 'Portugal', 'Puerto Rico', 'Reino Unido', 'República Centroafricana', 'República Checa', 'República del Congo', 'República Democrática del Congo', 'República Dominicana', 'Ruanda', 'Rumanía', 'Rusia', 'Samoa', 'San Cristóbal y Nieves', 'San Marino', 'San Vicente y las Granadinas', 'Santa Lucía', 'Santo Tomé y Príncipe', 'Senegal', 'Serbia', 'Seychelles', 'Sierra Leona', 'Singapur', 'Siria', 'Somalia', 'Sri Lanka', 'Sudáfrica', 'Sudán', 'Sudán del Sur', 'Suecia', 'Suiza', 'Surinam', 'Tailandia', 'Taiwán', 'Tanzania', 'Tayikistán', 'Timor Oriental', 'Togo', 'Tonga', 'Trinidad y Tobago', 'Túnez', 'Turkmenistán', 'Turquía', 'Tuvalu', 'Ucrania', 'Uganda', 'Uruguay', 'Uzbekistán', 'Vanuatu', 'Vaticano', 'Venezuela', 'Vietnam', 'Yemen', 'Yibuti', 'Zambia', 'Zimbabue'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SEPARADORES = new RegExp('[' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');
const jsonEnScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(SEPARADORES, (c) => '\\u' + c.charCodeAt(0).toString(16));
const usdD = (n) => 'USD ' + new Intl.NumberFormat('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n);
const hoyPe = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------------------------
// ¿Esta propuesta incluye Machu Picchu (entrada) y/o el tren?
// Se mira solo lo que se vende (tours, entradas y traslados, paquete, "qué incluye"), nunca los hoteles ni los textos
// de relato: un hotel en Aguas Calientes o una frase bonita no emite una entrada. `d.pasajerosMP` (true/false) lo fuerza.
const RE_MP = /machu\s*picchu|aguas\s*calientes|inka\s*jungle|camino\s*inca/i;
const RE_TREN = /\btren\b|inca\s*rail|per[uú]\s*rail|vistadome|expedition|hiram\s*bingham/i;
const RE_ENTRADA = /\b(entradas?|boletos?|tickets?)\b/i;

export function detectarMachuPicchu(d) {
  if (d && typeof d.pasajerosMP === 'boolean') return { aplica: d.pasajerosMP, tren: false, entrada: d.pasajerosMP, forzado: true };
  const textos = [];
  for (const f of (d && d.precio && Array.isArray(d.precio.filas)) ? d.precio.filas : []) {
    if (/^(alojamiento|vuelos)/i.test(String(f.titulo || ''))) continue;
    for (const it of f.items || []) textos.push(typeof it === 'string' ? it : String((it && it.t) || ''));
  }
  for (const it of (d && d.incluye && Array.isArray(d.incluye.items)) ? d.incluye.items : []) textos.push(`${(it && it.title) || ''} ${(it && it.detail) || ''}`);
  // Un renglón que empieza con "Tren…" es solo el tren; cualquier otro que nombre Machu Picchu trae la entrada.
  const soloTren = (t) => /^\s*(tren|train)\b/i.test(t) && !RE_ENTRADA.test(t);
  const entrada = textos.some((t) => RE_MP.test(t) && !soloTren(t));
  const tren = textos.some((t) => RE_TREN.test(t) && (RE_MP.test(t) || /ollantaytambo|poroy/i.test(t)));
  return { aplica: entrada || tren, tren, entrada };
}

// Cómo se nombra en los textos: "las entradas a Machu Picchu y el tren" / "las entradas a Machu Picchu" / "el tren a Machu Picchu".
export function queEmitimos(mp) {
  if (mp.tren && mp.entrada) return 'las entradas a Machu Picchu y el tren';
  if (mp.tren) return 'el tren a Machu Picchu';
  return 'las entradas a Machu Picchu';
}

// ---------------------------------------------------------------------------------------------
// Validación (servidor y pruebas). Devuelve { error } o { pasajeros }.
const txt = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const NOMBRE = /^[\p{L}][\p{L}'’.\- ]{0,59}$/u;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ids = (xs) => xs.map((x) => x.id);

export function edadEn(nacimiento, ref) {
  if (!FECHA.test(nacimiento || '') || !FECHA.test(ref || '')) return null;
  let e = Number(ref.slice(0, 4)) - Number(nacimiento.slice(0, 4));
  if (ref.slice(5) < nacimiento.slice(5)) e--;
  return e;
}

export function validarEnvio(b, { hoy = hoyPe(), terminosVersion } = {}) {
  if (!b || b.acepta_terminos !== true) return { error: 'Falta aceptar los términos y condiciones' };
  if (b.terminos_version !== terminosVersion) return { error: 'Los términos cambiaron: recarga la página y vuelve a aceptarlos', cambioTerminos: true };
  const lista = Array.isArray(b.pasajeros) ? b.pasajeros : [];
  if (!lista.length) return { error: 'Faltan los datos de los pasajeros' };
  if (lista.length > MAX_VISITANTES) return { error: `Como máximo ${MAX_VISITANTES} visitantes por envío` };
  const out = [];
  const docs = new Set();
  for (let i = 0; i < lista.length; i++) {
    const p = lista[i] || {};
    const n = i + 1;
    const falla = (m) => ({ error: `Visitante ${n}: ${m}` });
    const procedencia = txt(p.procedencia, 20);
    if (!ids(PROCEDENCIAS).includes(procedencia)) return falla('elige la procedencia');
    const pais = txt(p.pais, 60);
    if (pais.length < 2) return falla('falta el país');
    if ((procedencia === 'peruano' || procedencia === 'cusqueno') && pais !== 'Perú') return falla('para peruanos y ciudadanos cusqueños el país es Perú');
    if (procedencia === 'can' && !PAIS_CAN.includes(pais)) return falla(`Comunidad Andina es Bolivia, Colombia o Ecuador`);
    const tarifa = txt(p.tarifa, 20);
    if (!ids(TARIFAS).includes(tarifa)) return falla('elige la tarifa');
    const docTipo = txt(p.doc_tipo, 20);
    if (!DOCS_POR_PROCEDENCIA[procedencia].includes(docTipo)) return falla('elige el tipo de documento');
    const docNumero = txt(p.doc_numero, 20).toUpperCase().replace(/\s/g, '');
    if (docTipo === 'dni' ? !/^\d{8}$/.test(docNumero) : !/^[A-Z0-9-]{5,20}$/.test(docNumero)) return falla(docTipo === 'dni' ? 'el DNI tiene 8 números' : 'revisa el número de documento');
    const clave = `${docTipo}:${docNumero}`;
    if (docs.has(clave)) return falla('ese documento ya está en otro visitante');
    docs.add(clave);
    const nombre = txt(p.nombre, 60), apellido1 = txt(p.apellido1, 60), apellido2 = txt(p.apellido2, 60);
    if (!NOMBRE.test(nombre)) return falla('revisa el nombre');
    if (!NOMBRE.test(apellido1)) return falla('revisa el primer apellido');
    if (apellido2 && !NOMBRE.test(apellido2)) return falla('revisa el segundo apellido');
    const nacimiento = txt(p.nacimiento, 10);
    if (!FECHA.test(nacimiento) || nacimiento < '1900-01-01' || nacimiento >= hoy || Number.isNaN(Date.parse(nacimiento))) return falla('revisa la fecha de nacimiento');
    const sexo = txt(p.sexo, 1);
    if (!ids(SEXOS).includes(sexo)) return falla('elige el sexo');
    const correo = txt(p.correo, 254);
    if (correo && !EMAIL.test(correo)) return falla('revisa el correo');
    out.push({ orden: n, procedencia, pais, tarifa, doc_tipo: docTipo, doc_numero: docNumero, nombre, apellido1, apellido2: apellido2 || null, nacimiento, sexo, correo: correo || null });
  }
  return { pasajeros: out };
}

// Avisos para quien emite los boletos (no frenan el envío del cliente): tarifa que no calza con la edad el día del viaje.
export function avisosDe(p, inicio) {
  const out = [];
  const e = edadEn(p.nacimiento, inicio || hoyPe());
  if (e === null) return out;
  if (p.tarifa === 'menor' && (e < 3 || e > 17)) out.push(`tarifa de menor pero tiene ${e} años el día del viaje`);
  if (p.tarifa === 'gratis' && e >= 3) out.push(`tarifa de menor de 3 años (gratis) pero tiene ${e} años el día del viaje`);
  if (p.tarifa !== 'menor' && p.tarifa !== 'gratis' && e < 18) out.push(e < 3 ? `tiene ${e} años el día del viaje: ingresa gratis, ¿corresponde la tarifa de menor de 3 años?` : `tiene ${e} años el día del viaje: ¿corresponde tarifa de menor?`);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Base de datos. Las tablas se crean solas la primera vez (CREATE IF NOT EXISTS): no hace falta aplicar la migración
// para que funcione; crm/migracion-078-pasajeros-machu-picchu.sql tiene el mismo esquema, para dejarlo registrado.
export const DDL = [
  `CREATE TABLE IF NOT EXISTS propuesta_pasajeros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL,
    orden INTEGER NOT NULL,
    procedencia TEXT NOT NULL,
    pais TEXT NOT NULL,
    tarifa TEXT NOT NULL,
    doc_tipo TEXT NOT NULL,
    doc_numero TEXT,
    nombre TEXT NOT NULL,
    apellido1 TEXT NOT NULL,
    apellido2 TEXT,
    nacimiento TEXT,
    sexo TEXT NOT NULL,
    correo TEXT,
    creado_en TEXT NOT NULL,
    actualizado_en TEXT NOT NULL,
    UNIQUE (slug, orden)
  )`,
  `CREATE TABLE IF NOT EXISTS propuesta_pasajeros_envio (
    slug TEXT PRIMARY KEY,
    pasajeros INTEGER NOT NULL,
    cotizados INTEGER,
    terminos_version TEXT NOT NULL,
    terminos_en TEXT NOT NULL,
    envios INTEGER NOT NULL DEFAULT 1,
    viaje_inicio TEXT,
    viaje_fin TEXT,
    enviado_en TEXT NOT NULL,
    actualizado_en TEXT NOT NULL
  )`,
];
// Solo escribe cuando llega un envío (poco frecuente), así que no hace falta recordar si ya se creó: IF NOT EXISTS no cuesta nada.
export async function asegurarTablas(env) {
  await env.DB.batch(DDL.map((s) => env.DB.prepare(s)));
}

// Guarda (o reemplaza) los datos de la propuesta: si el cliente corrige y vuelve a enviar, quedan los últimos.
export async function guardarPasajeros(env, { slug, pasajeros, d, terminosVersion }) {
  await asegurarTablas(env);
  const ahora = new Date().toISOString();
  const previo = await env.DB.prepare('SELECT envios FROM propuesta_pasajeros_envio WHERE slug = ?').bind(slug).first();
  const inicio = (d.viaje && d.viaje.inicio) || null, fin = (d.viaje && d.viaje.fin) || inicio;
  const st = [env.DB.prepare('DELETE FROM propuesta_pasajeros WHERE slug = ?').bind(slug)];
  for (const p of pasajeros) {
    st.push(env.DB.prepare(`INSERT INTO propuesta_pasajeros (slug, orden, procedencia, pais, tarifa, doc_tipo, doc_numero, nombre, apellido1, apellido2, nacimiento, sexo, correo, creado_en, actualizado_en)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(slug, p.orden, p.procedencia, p.pais, p.tarifa, p.doc_tipo, await cifrar(env, p.doc_numero), p.nombre, p.apellido1, p.apellido2, await cifrar(env, p.nacimiento), p.sexo, p.correo, ahora, ahora));
  }
  st.push(env.DB.prepare(`INSERT INTO propuesta_pasajeros_envio (slug, pasajeros, cotizados, terminos_version, terminos_en, envios, viaje_inicio, viaje_fin, enviado_en, actualizado_en)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
      ON CONFLICT (slug) DO UPDATE SET pasajeros = excluded.pasajeros, cotizados = excluded.cotizados, terminos_version = excluded.terminos_version, terminos_en = excluded.terminos_en,
        envios = propuesta_pasajeros_envio.envios + 1, viaje_inicio = excluded.viaje_inicio, viaje_fin = excluded.viaje_fin, actualizado_en = excluded.actualizado_en`)
    .bind(slug, pasajeros.length, Number(d.viaje && d.viaje.pasajeros) || null, terminosVersion, ahora, inicio, fin, ahora, ahora));
  await env.DB.batch(st);
  return { primera: !previo, envios: (previo ? previo.envios : 0) + 1, enviado_en: ahora };
}

// Lo que ve el CRM: los datos descifrados, con avisos de tarifa/edad. Sin tablas todavía = nada enviado.
export async function listarPasajeros(env, slug) {
  let envio, filas;
  try {
    envio = await env.DB.prepare('SELECT * FROM propuesta_pasajeros_envio WHERE slug = ?').bind(slug).first();
    filas = (await env.DB.prepare('SELECT * FROM propuesta_pasajeros WHERE slug = ? ORDER BY orden').bind(slug).all()).results;
  } catch { return { envio: null, pasajeros: [] }; }
  if (!envio) return { envio: null, pasajeros: [] };
  const pasajeros = await Promise.all(filas.map(async (f) => {
    const p = { ...f, doc_numero: await descifrar(env, f.doc_numero), nacimiento: await descifrar(env, f.nacimiento) };
    return { ...p, avisos: avisosDe(p, envio.viaje_inicio) };
  }));
  return { envio, pasajeros };
}

// slug -> { pasajeros, cotizados, enviado_en }, para la tabla de Propuestas y la tarjeta del pedido.
export async function resumenPasajeros(env) {
  try {
    const { results } = await env.DB.prepare('SELECT slug, pasajeros, cotizados, enviado_en, actualizado_en, envios FROM propuesta_pasajeros_envio').all();
    return Object.fromEntries(results.map((r) => [r.slug, r]));
  } catch { return {}; }
}

// 30 días después del viaje se borran el documento y la fecha de nacimiento (queda el nombre). A demanda, como los pasaportes de Ventas.
export async function purgarPasajerosMP(env) {
  try {
    const r = await env.DB.prepare(`UPDATE propuesta_pasajeros SET doc_numero = NULL, nacimiento = NULL, actualizado_en = ?
        WHERE (doc_numero IS NOT NULL OR nacimiento IS NOT NULL)
          AND slug IN (SELECT slug FROM propuesta_pasajeros_envio WHERE date(coalesce(viaje_fin, viaje_inicio)) < date('now', '-30 days'))`)
      .bind(new Date().toISOString()).run();
    return (r.meta && r.meta.changes) || 0;
  } catch { return 0; }
}

// ---------------------------------------------------------------------------------------------
// HTML de la sección (va al final de la propuesta). Estilo y script en línea: no dependen de ningún otro deploy.
const optionList = (xs, vacio = 'Selecciona') => `<option value="">${vacio}</option>` + xs.map((x) => `<option value="${esc(x.id)}">${esc(x.nombre)}</option>`).join('');

const ESTILO = `
.pm{background:var(--paper);border-top:1px solid var(--line)}
.pm .shell{max-width:860px}
.pm__prio{display:flex;gap:14px;align-items:flex-start;margin:0 0 26px;padding:16px 18px;background:var(--orange-soft);border-left:4px solid var(--orange);color:var(--ink)}
.pm__prio svg{flex:none;width:22px;height:22px;margin-top:2px;stroke:var(--orange-ink);fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.pm__prio b{display:block;font-weight:700;margin-bottom:2px}.pm__prio p{margin:0;font-size:.95rem;color:var(--ink-2)}
.pm__pasos{list-style:none;display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 24px;padding:0;counter-reset:pm}
.pm__pasos li{counter-increment:pm;padding:10px 12px;border:1px solid var(--line);background:#fff;font:600 .78rem/1.3 var(--head);color:var(--muted)}
.pm__pasos li:before{content:counter(pm);display:inline-grid;place-items:center;width:22px;height:22px;margin-right:8px;border-radius:50%;background:var(--line);color:var(--ink-2);font-size:.72rem}
.pm__pasos li.on{color:var(--ink);border-color:var(--orange)}.pm__pasos li.on:before{background:var(--orange);color:#fff}
.pm__pasos li.hecho{color:var(--ink)}.pm__pasos li.hecho:before{content:"✓";background:var(--wa);color:#fff}
.pm__nota{margin:0 0 22px;padding:14px 18px 14px 34px;background:#EAF2FE;border:1px solid #BFD3F2;color:#1E4C99;font-size:.9rem}
.pm__nota li{margin:3px 0}
.pm__card{margin:0 0 18px;background:#fff;border:1px solid var(--line);border-left:4px solid var(--orange)}
.pm__cab{display:flex;align-items:center;gap:10px;padding:14px 18px;background:#F7F3EC;border-bottom:1px solid var(--line)}
.pm__n{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:50%;background:var(--ink);color:#fff;font:700 .8rem/1 var(--head)}
.pm__cab b{font-weight:700}
.pm__est{margin-left:auto;padding:3px 10px;border-radius:10px;background:#FDF1CC;color:#7A5200;font:600 .7rem/1.4 var(--head)}
.pm__card.ok .pm__est{background:#D8F1E0;color:#146B34}
.pm__quitar{border:0;background:none;color:var(--muted);font:600 .78rem var(--head);text-decoration:underline;cursor:pointer;padding:4px}
.pm__grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px 18px;padding:18px}
.pm__grid label{display:flex;flex-direction:column;gap:6px;font:600 .82rem/1.2 var(--head);color:var(--ink-2)}
.pm__grid label i{font-style:normal;color:var(--orange-ink)}
.pm__grid input,.pm__grid select{width:100%;min-height:44px;padding:10px 12px;border:1px solid var(--line-2);border-radius:3px;background:#fff;color:var(--ink);font:400 1rem var(--head)}
.pm__grid input:focus,.pm__grid select:focus{outline:2px solid var(--orange);outline-offset:0;border-color:var(--orange)}
.pm__grid input[readonly]{background:#F3EEE6}
.pm__aviso{grid-column:1/-1;margin:-4px 0 0;font-size:.85rem;color:#8A4B00}
.pm__mas{display:inline-flex;align-items:center;gap:8px;margin:0 0 26px;padding:12px 20px;border:1px solid var(--ink);border-radius:2px;background:#fff;color:var(--ink);font:700 .86rem var(--head);cursor:pointer}
.pm__terms{display:flex;gap:12px;align-items:flex-start;margin:0 0 10px;padding:16px 18px;background:#fff;border:1px solid var(--line-2);cursor:pointer}
.pm__terms input{flex:none;width:22px;height:22px;margin-top:2px;accent-color:var(--orange)}
.pm__terms span{font-size:.95rem;color:var(--ink)}.pm__terms a{color:var(--orange-ink);font-weight:600}
.pm__error{margin:14px 0 0;padding:12px 16px;background:#FDECEA;border:1px solid #F0B8B2;color:#8E1B12;font-weight:600}
.pm__enviar{display:block;width:100%;margin:18px 0 0;padding:18px 24px;border:0;border-radius:2px;background:var(--orange);color:#fff;font:700 1rem var(--head);cursor:pointer}
.pm__enviar[disabled]{opacity:.55;cursor:not-allowed}
.pm__chico{margin:10px 0 0;color:var(--muted);font-size:.85rem}
.pm__ok{padding:24px;background:#fff;border:1px solid var(--wa);border-left:6px solid var(--wa)}
.pm__ok h3{font-weight:600;font-size:1.5rem;margin:0 0 8px}.pm__ok p{margin:0 0 14px;color:var(--ink-2)}
.pm__ok .venta-logos{margin:0 0 14px}
.pm__wa{display:inline-block;padding:15px 24px;background:var(--wa);color:#fff;border-radius:2px;font:700 .95rem var(--head);text-decoration:none}
.pm__bloq{margin:0 0 18px;padding:14px 18px;background:#FDECEA;border:1px solid #F0B8B2;color:#8E1B12;font-weight:600}
.pm__previo{margin:0 0 22px}
@media(max-width:720px){.pm__grid{grid-template-columns:1fr}.pm__pasos{grid-template-columns:1fr}}
`;

// Script del navegador. Sin backticks ni "${": va dentro de una plantilla.
const CLIENTE = String.raw`
(function(){
  var raiz=document.getElementById('pasajeros'); if(!raiz) return;
  var C=JSON.parse(document.getElementById('pm-datos').textContent);
  var form=document.getElementById('pm-form'), lista=document.getElementById('pm-lista'), tpl=document.getElementById('pm-tpl');
  var err=document.getElementById('pm-error'), ok=document.getElementById('pm-ok'), enviar=document.getElementById('pm-enviar');
  var terms=document.getElementById('pm-terminos'), pasos=raiz.querySelectorAll('.pm__pasos li'), mas=document.getElementById('pm-mas');
  var clave='ll-pm-'+C.slug;
  function $(q,r){return (r||raiz).querySelector(q);}
  function cards(){return Array.prototype.slice.call(lista.querySelectorAll('.pm__card'));}
  function campo(card,n){return card.querySelector('[name="'+n+'"]');}
  function val(card,n){var x=campo(card,n);return x?x.value.trim().replace(/\s+/g,' '):'';}
  function hoy(){var d=new Date(Date.now()-5*3600e3);return d.toISOString().slice(0,10);}
  function edad(nac,ref){var e=+ref.slice(0,4)-+nac.slice(0,4);if(ref.slice(5)<nac.slice(5))e--;return e;}
  var NOMBRE=/^[A-Za-zÀ-ÖØ-öø-ÿĀ-ſ][A-Za-zÀ-ÖØ-öø-ÿĀ-ſ'’.\- ]{0,59}$/;
  var EMAIL=/^[^\s@]{1,64}@[^\s@]{1,190}\.[A-Za-z]{2,}$/;

  function pintarDocs(card){
    var proc=val(card,'procedencia'), sel=campo(card,'doc_tipo'), actual=sel.value, ops=C.docsPorProcedencia[proc]||[];
    sel.innerHTML='<option value="">'+(proc?'Selecciona':'Primero elige la procedencia')+'</option>'+ops.map(function(id){return '<option value="'+id+'">'+C.documentos[id]+'</option>';}).join('');
    sel.disabled=!proc;
    if(ops.indexOf(actual)>=0) sel.value=actual; else if(ops.length===1) sel.value=ops[0];
    var pais=campo(card,'pais');
    if(proc==='peruano'||proc==='cusqueno'){pais.value='Perú';pais.readOnly=true;}
    else{
      if(pais.readOnly){pais.value='';}
      pais.readOnly=false;
      pais.setAttribute('list',proc==='can'?'pm-paises-can':'pm-paises');
      if(proc==='can'&&C.paisCan.indexOf(pais.value)<0) pais.value='';
    }
    ajustarDoc(card);
  }
  function ajustarDoc(card){
    var t=val(card,'doc_tipo'), n=campo(card,'doc_numero');
    n.inputMode=t==='dni'?'numeric':'text'; n.maxLength=t==='dni'?8:20;
    n.placeholder=t==='dni'?'8 números':'';
  }
  // Devuelve el primer problema de un visitante, o '' si está completo.
  function problema(card){
    var proc=val(card,'procedencia'), pais=val(card,'pais'), tipo=val(card,'doc_tipo'), num=val(card,'doc_numero').toUpperCase().replace(/\s/g,'');
    if(!proc) return ['procedencia','elige la procedencia'];
    if(pais.length<2) return ['pais','falta el país'];
    if(proc==='can'&&C.paisCan.indexOf(pais)<0) return ['pais','Comunidad Andina es Bolivia, Colombia o Ecuador'];
    if(!val(card,'tarifa')) return ['tarifa','elige la tarifa'];
    if(!tipo) return ['doc_tipo','elige el tipo de documento'];
    if(tipo==='dni'?!/^\d{8}$/.test(num):!/^[A-Z0-9-]{5,20}$/.test(num)) return ['doc_numero',tipo==='dni'?'el DNI tiene 8 números':'revisa el número de documento'];
    if(!NOMBRE.test(val(card,'nombre'))) return ['nombre','revisa el nombre'];
    if(!NOMBRE.test(val(card,'apellido1'))) return ['apellido1','revisa el primer apellido'];
    if(val(card,'apellido2')&&!NOMBRE.test(val(card,'apellido2'))) return ['apellido2','revisa el segundo apellido'];
    var nac=val(card,'nacimiento');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(nac)||nac<'1900-01-01'||nac>=hoy()) return ['nacimiento','revisa la fecha de nacimiento'];
    if(!val(card,'sexo')) return ['sexo','elige el sexo'];
    if(val(card,'correo')&&!EMAIL.test(val(card,'correo'))) return ['correo','revisa el correo'];
    return null;
  }
  function avisoEdad(card){
    var nac=val(card,'nacimiento'), t=val(card,'tarifa'), a=$('[data-pm-aviso]',card), m='';
    if(/^\d{4}-\d{2}-\d{2}$/.test(nac)&&t){
      var e=edad(nac,C.inicio||hoy());
      if(t==='menor'&&e<3) m='Esta persona tendrá '+e+' años el día del viaje: los menores de 3 años ingresan gratis, elige la tarifa de menor de 3 años.';
      else if(t==='menor'&&e>17) m='La tarifa de menor de edad es de 3 a 17 años y esta persona tendrá '+e+' el día del viaje. Revisa la fecha o la tarifa.';
      else if(t==='gratis'&&e>=3) m='La tarifa gratis es solo para menores de 3 años y esta persona tendrá '+e+' el día del viaje. Revisa la fecha o la tarifa.';
      else if(t!=='menor'&&t!=='gratis'&&e<3) m='Esta persona tendrá '+e+' años el día del viaje: los menores de 3 años ingresan gratis, elige la tarifa de menor de 3 años.';
      else if(t!=='menor'&&t!=='gratis'&&e<18) m='Esta persona tendrá '+e+' años el día del viaje: si es menor de 18 años, corresponde la tarifa de menor de edad.';
    }
    a.textContent=m; a.hidden=!m;
  }
  function numerar(){
    var cs=cards();
    cs.forEach(function(c,i){
      $('[data-pm-i]',c).textContent=i+1; $('[data-pm-n]',c).textContent=i+1; $('[data-pm-t]',c).textContent=cs.length;
      c.setAttribute('aria-label','Visitante '+(i+1)); $('[data-pm-quitar]',c).hidden=cs.length<2;
    });
    mas.hidden=cs.length>=C.max;
  }
  function refrescar(){
    var todos=true;
    cards().forEach(function(c){
      var p=problema(c); c.classList.toggle('ok',!p); if(p) todos=false;
      $('[data-pm-est]',c).textContent=p?'Datos pendientes':'Datos completos';
    });
    var t=terms.checked;
    pasos[0].className=todos?'hecho':'on';
    pasos[1].className=todos&&t?'hecho':(todos?'on':'');
    pasos[2].className=ok&&!ok.hidden?'hecho':(todos&&t?'on':'');
  }
  function agregar(){
    var cs=cards(); if(cs.length>=C.max) return;
    var nodo=tpl.content.firstElementChild.cloneNode(true);
    lista.appendChild(nodo); pintarDocs(nodo); numerar(); refrescar(); return nodo;
  }
  lista.addEventListener('change',function(e){
    var card=e.target.closest('.pm__card'); if(!card) return;
    if(e.target.name==='procedencia') pintarDocs(card);
    if(e.target.name==='doc_tipo') ajustarDoc(card);
    avisoEdad(card); refrescar();
  });
  lista.addEventListener('input',function(e){var card=e.target.closest('.pm__card'); if(card){avisoEdad(card);refrescar();}});
  lista.addEventListener('click',function(e){
    var q=e.target.closest('[data-pm-quitar]'); if(!q) return;
    var cs=cards(); if(cs.length<2) return; q.closest('.pm__card').remove(); numerar(); refrescar();
  });
  mas.addEventListener('click',function(){var n=agregar(); if(n){var p=n.querySelector('select,input'); if(p) p.focus();}});
  terms.addEventListener('change',refrescar);

  function mostrarError(m,card,nombre){
    err.textContent=m; err.hidden=false;
    var x=card&&nombre?campo(card,nombre):null;
    if(x){x.focus({preventScroll:true});x.scrollIntoView({block:'center',behavior:'smooth'});} else err.scrollIntoView({block:'center',behavior:'smooth'});
  }
  function mostrarOk(previo){
    $('[data-pm-ok-nuevo]').hidden=!!previo; $('[data-pm-ok-previo]').hidden=!previo;
    ok.hidden=false;
    if(!previo){form.hidden=true; ok.scrollIntoView({block:'start',behavior:'smooth'});}
    refrescar();
  }
  try{ if(localStorage.getItem(clave)){ /* solo un aviso: no se guarda ningún dato del pasajero en el navegador */
    var f=localStorage.getItem(clave); $('[data-pm-fecha]').textContent=f; mostrarOk(true);
  } }catch(x){}

  form.addEventListener('submit',function(e){
    e.preventDefault(); err.hidden=true;
    if(C.vista){mostrarError('Vista previa interna: acá no se envía nada.');return;}
    if(C.vencida){mostrarError('Esta propuesta venció: escríbenos para actualizarla antes de reservar.');return;}
    var cs=cards(), datos=[];
    for(var i=0;i<cs.length;i++){
      var p=problema(cs[i]);
      if(p){mostrarError('Visitante '+(i+1)+': '+p[1]+'.',cs[i],p[0]);return;}
      datos.push({procedencia:val(cs[i],'procedencia'),pais:val(cs[i],'pais'),tarifa:val(cs[i],'tarifa'),doc_tipo:val(cs[i],'doc_tipo'),
        doc_numero:val(cs[i],'doc_numero').toUpperCase().replace(/\s/g,''),nombre:val(cs[i],'nombre'),apellido1:val(cs[i],'apellido1'),
        apellido2:val(cs[i],'apellido2'),nacimiento:val(cs[i],'nacimiento'),sexo:val(cs[i],'sexo'),correo:val(cs[i],'correo')});
    }
    if(!terms.checked){mostrarError('Para continuar tienes que aceptar los términos y condiciones.');terms.focus({preventScroll:true});return;}
    enviar.disabled=true; var rotulo=enviar.textContent; enviar.textContent='Enviando…';
    fetch(C.api,{method:'POST',headers:{'content-type':'application/json'},credentials:'omit',
      body:JSON.stringify({tipo:'mp',slug:C.slug,acepta_terminos:true,terminos_version:C.terminosVersion,pasajeros:datos})})
    .then(function(r){return r.json().catch(function(){return {};}).then(function(j){return {r:r,j:j};});})
    .then(function(x){
      if(!x.r.ok||!x.j.ok){
        enviar.disabled=false; enviar.textContent=rotulo;
        mostrarError(x.j.error||'No pudimos guardar los datos. Inténtalo de nuevo o escríbenos por WhatsApp.');
        return;
      }
      try{var d=new Date(Date.now()-5*3600e3).toISOString(); localStorage.setItem(clave,d.slice(8,10)+'/'+d.slice(5,7));}catch(z){}
      form.reset(); mostrarOk(false);
    })
    .catch(function(){enviar.disabled=false;enviar.textContent=rotulo;mostrarError('No pudimos conectarnos. Revisa tu conexión e inténtalo de nuevo.');});
  });

  for(var k=0;k<C.personas;k++) agregar();
  numerar(); refrescar();
  if(C.vencida||C.vista){enviar.disabled=true;}
})();
`;

const ICONO_RELOJ = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

// ctx: { slug, personas, sena, pago, okCuerpo (opcional: reemplaza el texto de la seña del aviso final), terminos: { url, version }, logos (html de los medios de pago), waPago, vencida, vista, mp, api, inicio }
export function seccionPasajeros(d, ctx) {
  const { slug, personas, sena, pago, terminos, logos, waPago, vencida, vista, mp, inicio } = ctx;
  const emitimos = queEmitimos(mp);
  const plantillaCard = `<div class="pm__card" role="group">
      <div class="pm__cab"><span class="pm__n" data-pm-n>1</span><b>Visitante <span data-pm-i>1</span> de <span data-pm-t>${personas}</span></b><span class="pm__est" data-pm-est>Datos pendientes</span><button type="button" class="pm__quitar" data-pm-quitar hidden>Quitar</button></div>
      <div class="pm__grid">
        <label><span>Procedencia <i>*</i></span><select name="procedencia" required>${optionList(PROCEDENCIAS)}</select></label>
        <label><span>País <i>*</i></span><input name="pais" list="pm-paises" autocomplete="off" required></label>
        <label><span>Tarifa <i>*</i></span><select name="tarifa" required>${optionList(TARIFAS)}</select></label>
        <label><span>Tipo de documento <i>*</i></span><select name="doc_tipo" required disabled><option value="">Primero elige la procedencia</option></select></label>
        <label><span>Nro. de documento <i>*</i></span><input name="doc_numero" autocomplete="off" autocapitalize="characters" required></label>
        <span></span>
        <label><span>Nombre <i>*</i></span><input name="nombre" autocomplete="off" required></label>
        <label><span>Primer apellido <i>*</i></span><input name="apellido1" autocomplete="off" required></label>
        <label><span>Segundo apellido</span><input name="apellido2" autocomplete="off"></label>
        <label><span>Fecha de nacimiento <i>*</i></span><input name="nacimiento" type="date" min="1900-01-01" required></label>
        <label><span>Sexo <i>*</i></span><select name="sexo" required>${optionList(SEXOS)}</select></label>
        <label><span>Correo electrónico</span><input name="correo" type="email" autocomplete="off"></label>
        <p class="pm__aviso" data-pm-aviso hidden></p>
      </div>
    </div>`;
  const cliente = {
    slug, personas, api: ctx.api || '/api/propuesta-reserva/', terminosVersion: terminos.version, inicio: inicio || null, max: MAX_VISITANTES,
    vencida: !!vencida, vista: !!vista, documentos: DOCUMENTOS, docsPorProcedencia: DOCS_POR_PROCEDENCIA, paisCan: PAIS_CAN,
  };
  const ndat = personas === 1 ? 'del viajero' : 'de cada viajero';
  return `
    <section class="sec pm" id="pasajeros"><style>${ESTILO}</style><div class="shell">
      <div class="head"><span class="eyebrow rv">Para reservar</span><h2 class="h2 rv">Primero, los datos<br>${ndat}.</h2></div>
      <div class="pm__prio rv" role="note">${ICONO_RELOJ}<div><b>Los cupos son limitados: esto va primero.</b><p>${emitimos.charAt(0).toUpperCase() + emitimos.slice(1)} tienen cupos por día y se agotan. Con estos datos validamos la disponibilidad y los reservamos antes de que se acaben. Cuanto antes los envíes, más chances de asegurar tu fecha.</p></div></div>
      ${vencida ? '<p class="pm__bloq">Esta propuesta venció: escríbenos para actualizarla antes de reservar.</p>' : ''}
      <ol class="pm__pasos rv" aria-label="Pasos para reservar"><li class="on">Datos de los pasajeros</li><li>Términos y condiciones</li><li>Seña y pago</li></ol>
      <ul class="pm__nota rv">
        <li>Cada boleto es nominal e intransferible: escribe los datos tal como figuran en el documento.</li>
        <li>Para los ciudadanos peruanos, el único documento válido es el DNI.</li>
        <li>Los datos registrados serán verificados en el control de ingreso.</li>
      </ul>
      <div class="pm__ok" id="pm-ok" hidden tabindex="-1">
        <h3 data-pm-ok-nuevo>Recibimos tus datos ✓</h3><h3 data-pm-ok-previo hidden>Ya tenemos tus datos ✓ <small>(enviados el <span data-pm-fecha></span>)</small></h3>
        ${ctx.okCuerpo || `<p>Último paso: la seña del ${esc(pago['señaPorcentaje'])}%, <b>${esc(usdD(sena))}</b> en total para ${personas} ${personas === 1 ? 'viajero' : 'viajeros'}. El saldo se paga ${esc(pago.saldoCuando)}. Coordinamos contigo la forma de pago más cómoda desde tu país:</p>
        ${logos}${pago.recargoTarjeta ? `<p class="venta-nota">Con tarjeta se suma un ${esc(pago.recargoTarjeta)}%.</p>` : ''}
        <p><a class="pm__wa" href="${esc(waPago)}" target="_blank" rel="noreferrer" data-cta="pagar-sena">Coordinar el pago de la seña</a></p>`}
        <p class="pm__chico">Confirmamos tu reserva en menos de 24 h. Si algo de lo que enviaste cambió, puedes volver a enviar el formulario de abajo: queda lo último.</p>
      </div>
      <form id="pm-form" novalidate>
        <div id="pm-lista"></div>
        <template id="pm-tpl">${plantillaCard}</template>
        <button type="button" class="pm__mas" id="pm-mas">+ Agregar visitante</button>
        <label class="pm__terms"><input type="checkbox" id="pm-terminos" name="acepta"><span>Leí y acepto los <a href="${esc(terminos.url)}" target="_blank" rel="noopener">términos y condiciones</a> de Luna Llena Travel (incluye la política de cancelación).</span></label>
        <p class="pm__error" id="pm-error" role="alert" hidden></p>
        <button type="submit" class="pm__enviar" id="pm-enviar" data-cta="enviar-pasajeros">Enviar datos y seguir con la seña</button>
        <p class="pm__chico">Tus datos viajan cifrados y solo los usa el equipo para emitir ${esc(emitimos)}. Se borran 30 días después del viaje.</p>
      </form>
      <noscript><p class="pm__bloq">Necesitas JavaScript para completar este formulario. Si no puedes, escríbenos por WhatsApp.</p></noscript>
      <datalist id="pm-paises">${PAISES.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      <datalist id="pm-paises-can">${PAIS_CAN.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      <script id="pm-datos" type="application/json">${jsonEnScript(cliente)}</script>
      <script>${CLIENTE}</script>
    </div></section>`;
}
