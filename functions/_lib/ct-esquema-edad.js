// Agrega las columnas de edad del cotizador (migración 079) la primera vez que corre cada Function, si todavía no están.
// Así se puede desplegar el código sin aplicar la migración antes. Una vez por instancia; si falla, se reintenta en la próxima.
const COLUMNAS = [
  ['ct_pedidos', 'adultos', 'INTEGER'], ['ct_pedidos', 'menores', 'TEXT'],
  ['ct_tarifas', 'edad_desde', 'INTEGER'], ['ct_tarifas', 'edad_hasta', 'INTEGER'], ['ct_tarifas', 'pct_adulto', 'REAL'],
  ['ct_servicios', 'web_dia', 'INTEGER'],   // migración 080: el servicio es un solo día de su ficha
  ['ct_lineas', 'desglose', 'TEXT'], ['ct_lineas', 'aviso_edad', 'TEXT'],
  ['ct_web_productos', 'info', 'TEXT'],   // migración 083: horarios y qué llevar de cada ficha de la web
  ['ct_pedidos', 'plan', 'TEXT'], ['ct_servicios', 'termina_en', 'TEXT'], ['ct_hoteles', 'estrellas', 'INTEGER'],   // migración 084: Pre-pedido
  ['ct_hoteles', 'descripcion', 'TEXT'],   // migración 085: lo que el cliente lee del hotel en la propuesta
  ['ct_lineas', 'ajuste_hab', 'TEXT'],   // migración 091: "Habitación triple: USD x menos por persona"
  ['ct_hoteles', 'servicios', 'TEXT'],   // migración 097: servicios del hotel, uno por renglón (checklist en la propuesta)
  ['ct_lineas', 'recargo_mp_cent', 'INTEGER'],   // migración 104: recargo por montaña (rutas 1-A y 3-A)
  ['ct_lineas', 'vuelo_estimado', 'INTEGER'],   // migración 105: elegido en el buscador, todavía sin reservar
];
let listo = null;
export function asegurarEsquemaEdad(env) {
  if (!listo) {
    listo = (async () => {
      const tablas = [...new Set(COLUMNAS.map((c) => c[0]))];
      const info = await env.DB.batch(tablas.map((t) => env.DB.prepare(`PRAGMA table_info(${t})`)));
      const tiene = new Set();
      tablas.forEach((t, i) => info[i].results.forEach((c) => tiene.add(`${t}.${c.name}`)));
      for (const [t, c, tipo] of COLUMNAS) {
        if (!tiene.has(`${t}.${c}`)) await env.DB.prepare(`ALTER TABLE ${t} ADD COLUMN ${c} ${tipo}`).run();
      }
    })().catch((e) => { listo = null; throw e; });
  }
  return listo;
}
