# Cotizador interno (Cotizaciones)

Lorenzo carga el pedido, el sistema arma el borrador y Álvaro lo revisa y aprueba entrando al CRM con su acceso.
Sección nativa del panel: `#/cotizaciones/<pestaña>` (menú "Cotizaciones"). La página suelta `/cotizaciones-4c1f6a` y
`/r/` quedaron como redirección a esa sección. Todo es interno: netos y margen nunca salen en nada que vea el cliente.

**Acceso de Álvaro (rol `cotizador`):** secret de Pages `CRM_COTIZADOR_TOKEN`. Con ese token el panel solo muestra
Cotizaciones y el resto de la API da 401 (`rolDe` no lo reconoce; solo `/api/ct/*` y `/api/yo` usan `rolDeCotizaciones`).
Aprueba o pide cambios desde el mismo editor (`POST /api/ct/cotizaciones/:id/aprobar` y `/pedir-cambios`).

## Piezas

| Qué | Dónde |
|---|---|
| Tablas (`ct_*`) | `crm/migracion-058-cotizador-interno.sql` |
| Tarifas de prueba (precios inventados) | `crm/seed-cotizador-ilustrativo.sql` (lo genera `crm/generar-seed-cotizador.mjs`) |
| Lectura de planillas e importador | `functions/_lib/tarifario.js` · tests `node crm/probar-tarifario.mjs` |
| Cálculo y borrador automático | `functions/_lib/cotizar.js` · tests `node crm/probar-cotizar.mjs` |
| Pedidos, líneas, versiones | `functions/_lib/ct-cotizaciones.js` |
| Link de revisión | `functions/_lib/ct-revision.js`, `functions/api/revision/`, página `r/index.html` |
| Paso a la propuesta web | `functions/_lib/ct-propuesta.js` · tests `node crm/probar-propuesta.mjs` |
| API del CRM | `functions/api/ct/[[ruta]].js` (token del CRM) |

## Reglas

- Precio de una línea = tarifa vigente para la fecha, la temporada y el tamaño del grupo; PEN se pasa a USD con el tipo
  de cambio; venta = neto × (1 + margen). Las tarifas marcadas "precio de venta" (lo que opera Luna Llena) no llevan margen.
- Machu Picchu con montaña: elegir la ruta 1-A o 3-A en la línea suma USD 10 por persona, igual al costo y a la venta (sin
  margen). También sobre el precio de un paquete web. Un precio escrito a mano es el final y ya lo incluye.
- Lo que se cambia a mano (neto, venta o margen de una línea, tarifas, configuración) queda en `ct_cambios_precio`
  con quién, cuándo y motivo. "Quién" lo elige cada dispositivo ("Soy Lorenzo / Soy Álvaro"); el link de revisión firma
  como "<revisor> (link)".
- Cada cotización guarda la configuración con la que se calculó (`config_json`). Aprobada = no se edita: versión nueva.
- PRECIOS DE PRUEBA: si una línea usa una tarifa de prueba o la cotización usa un valor de configuración sin confirmar.
  Se puede revisar y aprobar, pero no marcar como enviada ni pasar a la propuesta web.
- (Retirado en la Fase 1 del plan Cotizaciones en el CRM: ya no se generan links; `/api/revision/*` sigue en pie solo para links viejos.) Link de revisión: `/r/#<token>`. El token va después del `#` (no llega al servidor ni queda en logs); en la base solo
  su SHA-256. Vence a los 30 días; generar uno nuevo invalida el anterior. Desde el link solo se tocan precios y notas.

## Propuesta web

Cotización aprobada → "Preparar propuesta web": texto para el armador (Cotizador › Propuesta del panel) y paquete
`.json` con el `propuesta.json`. En `luna-llena-propuestas`: `node scripts/desde-cotizacion.mjs paquete.json pagina.html`
(ver su README). No se publica sola: la página la arma la IA del armador y alguien la revisa antes de publicar.

## Publicar

1. `npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-058-cotizador-interno.sql`
2. Seed de prueba (opcional): `npx wrangler d1 execute crm-plantilla --remote --file crm/seed-cotizador-ilustrativo.sql`
3. Tarifas reales: pestaña Importar con "Reemplazar las de prueba" (no van en git: el repo es público).
4. Deploy del CRM con `deploy-demo.py` (flags de Luna Llena) y diff contra producción, como siempre.

## Itinerarios y armado automático (Fase 3 del plan Cotizaciones en el CRM)

- Pestaña **Itinerarios**: "Actualizar desde la web" lee `/data/catalogo.json` y las fichas de la web publicada (`WEB_URL`,
  por defecto lunallenatravel.vercel.app) en tandas de 30, muestra qué cambió y recién ahí aplica (`ct_web_*`, migración 060).
  Une solos los servicios del tarifario con su tour por nombre (`ct_servicios.web_id`); se corrigen en la misma pestaña.
- Armado (`_lib/ct-armado.js`, funciones puras con `crm/probar-armado.mjs`): paquete publicado tal cual (mismas ciudades y días),
  a medida (hoteles del tarifario + tours en los días libres), dos borradores A/B si los días no alcanzan, destino que la web no
  tiene = línea ILUSTRATIVA sin precio. La IA (`ct-armado-ia.js`, solo con ANTHROPIC_API_KEY) propone tours por clave sin ver
  precios; el código valida y completa. Sin IA queda el orden base.
- Precio de la web = sugerido: la línea sale "sin confirmar" y, junto con las ilustraciones y el precio del paquete, **bloquea
  la aprobación** hasta que se confirme o se corrija. En paquetes se ven los dos totales y se marca cuál vale.
- Reglas de viaje (`ct_reglas`, Configuración): avisan, no bloquean; "de prueba" hasta que alguien las valide.
