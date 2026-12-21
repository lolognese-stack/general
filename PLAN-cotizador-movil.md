# Plan: cotizar cómodo desde el celular (y lo que pasa a la compu)

Decidido con Lorenzo el 21/12/2026 en un grilling, sobre capturas del cotizador a 390 px (banco local) y 7 reels de consejos de diseño.
Estado: **armado, sin ejecutar**. Lorenzo pidió dejarlo listo y arrancar cuando él diga.

Rama `cotiz-movil` (worktree `repo/crm-cotiz-movil`), sale de `origin/deploy-cotizador` = producción (3da3138).
Dos PR: **1) celular**, **2) compu**. Cada uno: probar → merge a `deploy-cotizador` → deploy con `deploy-demo.py` (ver crm-plantilla-clientes).

## Lo que se vio en el celular (antes)

Capturas: `node crm/banco/capturas-movil.mjs . <salida> <reales>` (reales = volcado de ct_* de producción, ver `crm/banco/datos-reales.mjs`).

- Pedido: 3 botones a lo ancho arriba (Exportar #N, Pegar de Opus, Ir al chat del cliente, panel ~20809). El precio p/p aparece a ~1.500 px y "Siguiente paso" todavía más abajo.
- Pestañas (`tabBtn`, panel ~21564) cortadas: "Conversación" a medias, Datos/Historial fuera de la pantalla.
- Tarjeta del día (panel ~21061): "+ Paquete desde este día", "× Sacar día" y "+ Agregar" apilados y desalineados. Cada línea suma ↑ Día / ↓ Día / Cambiar.
- Pedidos: las 4 bandejas (`BANDEJAS_EQUIPO` / `BANDEJAS_COTIZADOR`, panel ~20363) apiladas; las vacías ocupan media pantalla con "—".
- Franja gris en el borde derecho de toda la vista de Cotizaciones (revisar qué la causa: ¿desvanecido de scroll o desborde horizontal?).
- **Bug**: en el Pre-pedido la barra `.pp-pie` (prepedido-4c1f6a.js:95, "Listo para armar." + botón de crear) queda debajo del menú inferior del celular: el botón para crear no se ve.
- Ventanas (`abrirDialogo` → `#ct-dlg`, panel ~20216): cajas centradas; con el teclado abierto el botón principal queda tapado.

## PR 1 — Celular

1. **Pedido con barra fija abajo** (arriba del menú del celular): precio p/p en vivo + el único botón lleno (el "Siguiente paso" de la columna derecha). Tocar el precio abre una hoja con total, ganancia y Te falta. Exportar / Pegar de Opus / Ir al chat → menú ⋯ en la cabecera. Cabecera compacta: `‹ Pedidos · #N Nombre · ⋯`, una línea de datos (pax · fechas · ciudad), barra de pasos.
2. **Tarjeta del día**: cabecera `Día N · fecha · ciudad · ⋯`; ⋯ = Paquete desde este día + Sacar día (sigue con `mantenerParaConfirmar`, mantener apretado, sin ventana). "+ Agregar" ancho al pie del día. Líneas limpias (foto, nombre, pax, precio, ›); tocar la línea abre su hoja con mover ↑↓, Cambiar y Borrar (basurita sin confirmar, como hoy).
3. **Hojas desde abajo, SIN rebote** (solo en el celular; en la compu siguen centradas): casi toda la altura, buscador arriba, botón principal fijo al pie, se cierran deslizando hacia abajo o tocando afuera. Entrada ~200 ms con ease-out; salida más corta. Siguen siendo `<dialog>` + `showModal()` (regla del 17/12: todo overlay que se abra desde un dialog modal es dialog modal).
4. **Pestañas**: las 6 quedan, fila deslizable con el dedo, bordes que se desvanecen (máscara), subrayado que viaja entre pestañas, fila pegada arriba al scrollear.
5. **Pedidos**: fila de bandejas con contador, deslizable, una bandeja a la vez; abre en la primera con algo "mía". Bandeja vacía = texto que explica qué cae ahí. El buscador busca en todas. Filas que entran escalonadas (50 ms). "+ Pedido" único botón negro; Pegar chat / Pegar o subir Excel → ⋯. Tarjeta: `#N Nombre · precio p/p`, `pax · fecha · ciudad`, "Falta N cosas" en rojo.
6. **Pre-pedido**: arreglar la barra tapada. Barra fija con **total estimado p/p** + "Crear pedido" como único botón lleno (el endpoint `POST /api/ct/pre-pedido/previa` hoy devuelve líneas sin precio: sumar el total en el servidor desde `armarDesdePlan`, sin guardar). ⋯ por día (Paquete, Sacar día). "Ver el chat" abre el chat en una hoja. Datos arriba con etiqueta encima del campo.

## En los dos aparatos (mismo código)

- **Buscador que perdona errores** (`buscadorServicioHtml/Enlazar`, panel ~21985, y la lista `+ Tour` del Pre-pedido): sin tildes, sin espacios, distancia de edición chica por palabra. "machupichu", "vale sagrado", "citytur" tienen que encontrar.
- **Recientes arriba del buscador**: los últimos 5 servicios usados (en cualquier pedido, por aparato en localStorage) primero, a un toque.
- **Volver donde estabas**: de un pedido a la lista vuelve a la misma bandeja y el mismo scroll; al cerrar una hoja el itinerario no salta.
- **Pulso del total**: cuando se recalcula, el precio late una vez (scale 1 → 1.04 → 1, solo transform).
- **Botón que se hunde**: `:active` → scale(.97), solo transform.
- **Alineación**: repaso del cotizador para que títulos, fotos, textos y botones caigan en 2-3 líneas verticales con márgenes parejos.

Descartados por Lorenzo: botón gris que explica por qué, números tabulares, atajos de teclado, bandejas en fila en la compu.

## PR 2 — Compu

- La tarjeta del día igual que en el celular: Agregar al pie, Paquete/Sacar día en ⋯, tocar la línea para editar. (Las hojas siguen centradas en la compu.)
- Revisar que lo compartido (buscador, recientes, volver, pulso, botón, alineación) quede bien con la columna fija de la derecha.

## Reglas al hacerlo

- Mirar todo con el estilo nuevo prendido y apagado (`estilo_nuevo` en localStorage).
- Animar solo opacity/transform; nada infinito sobre sombras, filtros o colores.
- Nada de `confirm(`: usar `preguntar(`; fricción, si hace falta, en el mismo botón.
- Sin píldoras de colores saturados (las negras sí).
- El panel está en CRLF: editar normalizando a LF y volviendo a CRLF, o con ediciones de una línea.
- Ids y `data-*` existentes intactos (las pruebas `crm/banco/navegar-*.mjs` dependen de ellos); correr las que tocan el pedido y el Pre-pedido.
- Prueba nueva `crm/banco/navegar-cotizador-movil.mjs` (390 px, táctil): barra fija visible, botón de crear del Pre-pedido visible, ⋯ del día, hoja de Agregar con botón visible, pestañas deslizables, bandeja única, buscador con "machupichu".
