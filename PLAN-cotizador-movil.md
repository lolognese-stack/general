# Plan: cotizar cómodo desde el celular (y lo que pasa a la compu)

Decidido con Lorenzo el 21/12/2026: grilling sobre capturas del cotizador a 390 px (banco local) + selección punto por punto de 60 consejos de 7 reels de diseño.
Estado: **armado, sin ejecutar**. Lorenzo pidió dejarlo listo y arrancar cuando él diga.

Rama `cotiz-movil` (worktree `repo/crm-cotiz-movil`), sale de `origin/deploy-cotizador` = producción (3da3138). Rebasar antes de empezar.
Tres PR: **1) celular**, **2) compu**, **3) propuesta del cliente**. Cada uno: probar → merge a `deploy-cotizador` → deploy con `deploy-demo.py` (ver crm-plantilla-clientes).

## Lo que se vio en el celular (antes)

Capturas: `node crm/banco/capturas-movil.mjs . <salida> <reales>` (reales = volcado de ct_* de producción, ver `crm/banco/datos-reales.mjs`).

- Pedido: 3 botones a lo ancho arriba (Exportar #N, Pegar de Opus, Ir al chat del cliente, panel ~20809). El precio p/p aparece a ~1.500 px y "Siguiente paso" todavía más abajo.
- Pestañas (`tabBtn`, panel ~21564) cortadas: "Conversación" a medias, Datos/Historial fuera de la pantalla.
- Tarjeta del día (panel ~21061): "+ Paquete desde este día", "× Sacar día" y "+ Agregar" apilados y desalineados. Cada línea suma ↑ Día / ↓ Día / Cambiar.
- Pedidos: las 4 bandejas (`BANDEJAS_EQUIPO` / `BANDEJAS_COTIZADOR`, panel ~20363) apiladas; las vacías ocupan media pantalla con "—".
- Franja gris en el borde derecho de toda la vista de Cotizaciones (revisar qué la causa: ¿desvanecido de scroll o desborde horizontal?).
- **Bug**: en el Pre-pedido la barra `.pp-pie` (prepedido-4c1f6a.js:95, "Listo para armar." + botón de crear) queda debajo del menú inferior del celular: el botón para crear no se ve.
- Ventanas (`abrirDialogo` → `#ct-dlg`, panel ~20216): cajas centradas; con el teclado abierto el botón principal queda tapado.

## PR 1 — Celular (estructura)

1. **Pedido con barra fija abajo** (arriba del menú del celular) — *Sticky action bar, Main button same spot, Total price upfront, One primary button*: precio p/p en vivo + el único botón lleno (el "Siguiente paso" de la columna derecha). Tocar el precio abre una hoja con total, ganancia y Te falta. Exportar / Pegar de Opus / Ir al chat → menú ⋯ en la cabecera. Cabecera compacta: `‹ Pedidos · #N Nombre · ⋯`, una línea de datos (pax · fechas · ciudad). La cabecera se achica al scrollear (*Sticky header shrink*). Progreso compacto "Paso 2 de 6 · Borrador listo" (*Show progress*).
2. **Tarjeta del día** — *Hick's law, Separate destructive actions*: cabecera `Día N · fecha · ciudad · ⋯`; ⋯ = Paquete desde este día y, separado por una línea, Sacar día (sigue con `mantenerParaConfirmar`, mantener apretado, sin ventana). "+ Agregar" ancho al pie del día (*Fitts*). Líneas limpias (foto, nombre, pax, precio, ›); tocar la línea abre su hoja con mover ↑↓ y Cambiar. Borrar va abajo a la izquierda de la hoja, lejos de Guardar (basurita sin confirmar, como hoy).
3. **Hojas desde abajo, SIN rebote** — *No bounce on everyday UI, Stage the focus, Rubber band*: solo en el celular (en la compu siguen centradas). Casi toda la altura, buscador arriba, botón principal fijo al pie. Se cierran deslizando hacia abajo o tocando afuera; al tirar hacia arriba más allá del tope se estiran con resistencia y vuelven. El fondo se atenúa. Siguen siendo `<dialog>` + `showModal()` (regla del 17/12: todo overlay que se abra desde un dialog modal es dialog modal).
4. **Pestañas** — *Underline sweep, Masked scroll edges*: las 6 quedan, fila deslizable con el dedo, bordes que se desvanecen, subrayado que viaja entre pestañas, fila pegada arriba al scrollear.
5. **Pedidos** — *Empty states teach, Badge pop, Stagger list rows*: fila de bandejas con contador, deslizable (bordes que se desvanecen), una bandeja a la vez; abre en la primera con algo "mía". Bandeja vacía = texto que explica qué cae ahí. El contador salta cuando cambia. El buscador busca en todas. Filas que entran escalonadas (50 ms). "+ Pedido" único botón negro; Pegar chat / Pegar o subir Excel → ⋯. Tarjeta: `#N Nombre · precio p/p`, `pax · fecha · ciudad`, "Falta N cosas" en rojo.
6. **Pre-pedido**: arreglar la barra tapada. Barra fija con **total estimado p/p** + "Crear pedido" como único botón lleno (el endpoint `POST /api/ct/pre-pedido/previa` hoy devuelve líneas sin precio: sumar el total en el servidor desde `armarDesdePlan`, sin guardar). ⋯ por día (Paquete; Sacar día separado). "Ver el chat" abre el chat en una hoja. Campos con *Floating label* (la etiqueta vive dentro del campo y sube al escribir; reemplaza a "labels above inputs").

## En los dos aparatos (mismo código, va en PR 1)

Funciones:
- **Buscador que perdona errores** — *Forgiving search* (`buscadorServicioHtml/Enlazar`, panel ~21985, y la lista `+ Tour` del Pre-pedido): sin tildes, sin espacios, distancia de edición chica por palabra. "machupichu", "vale sagrado", "citytur" tienen que encontrar.
- **Recientes arriba del buscador** — *Recently viewed*: los últimos 5 servicios usados (en cualquier pedido, por aparato en localStorage) primero, a un toque.
- **Volver donde estabas** — *Preserve scroll position*: de un pedido a la lista vuelve a la misma bandeja y el mismo scroll; al cerrar una hoja el itinerario no salta.
- **Respuesta al instante** — *Doherty threshold*: al agregar, mover o editar una línea se ve el cambio enseguida y el total se recalcula por detrás (< 400 ms percibidos); si el servidor falla, se deshace y avisa.
- **Floating label** en Agregar, Editar línea y los demás formularios del cotizador.
- **Íconos con texto** — *Icons need labels*: ningún botón del cotizador queda solo con ícono (mover, borrar, ⋯ tienen texto o etiqueta visible).
- **Líneas de texto legibles** — *Readable line length*: notas, descripciones y textos largos a ~65 caracteres por línea.

Movimiento (solo transform/opacity, nada en bucle):
- *Pulse to confirm success*: el total late una vez al recalcularse (scale 1 → 1.04 → 1); "Guardado" igual.
- *Crossfade icons w/ blur*: ⋯ ↔ ✕ y Copiar → ✓ cambian con un desenfoque corto.
- *Tactile buttons*: `:active` → scale(.97).
- *Dropdowns in 150–250 ms* + *Start popovers at 0.95, not 0* + *Make exits shorter*: menús ⋯ y listas del buscador entran en ~200 ms desde 0.95 y salen en ~120 ms. Siguen creciendo desde el botón (origin-aware, ya existe).
- *Strong ease-out* para entradas y *Ease in-out for moves* para lo que cambia de lugar.
- *Anticipation* + *Move in arcs*: al mover una línea a otro día, un retroceso mínimo y viaja en arco hasta su lugar nuevo.
- *Stagger list rows*: pedidos, resultados del buscador y días del itinerario al abrir.
- *Squash & stretch*: ya existe en los interruptores del estilo nuevo (p. ej. "tentativa" del Pre-pedido).

Visual:
- *Alignment lines* (reel de charles.unemployed): títulos, fotos, textos y botones sobre 2-3 líneas verticales, márgenes parejos.
- *Concentric radius*: radio de adentro = radio de afuera − relleno (línea dentro del día, tarjeta dentro de la bandeja, contenido de la hoja).
- *Alpha borders*: bordes semitransparentes en vez de grises fijos (revisar tema oscuro y estilo viejo).
- *Layered shadows*: tarjetas, hojas y barra fija con 3-4 sombras suaves (fijas, nunca animadas).
- *Balanced headlines*: `text-wrap: balance` en nombre del pedido, títulos de día y servicios.
- *Optical centering*: íconos de ▶, +, ⋯ y ✕ corridos a ojo donde se vean torcidos.

## PR 2 — Compu

- La tarjeta del día igual que en el celular: Agregar al pie, Paquete/Sacar día en ⋯, tocar la línea para editar. (Las hojas siguen centradas en la compu.)
- Revisar que todo lo compartido quede bien con la columna fija de la derecha (ahí no hace falta barra fija).

## PR 3 — Propuesta del cliente (`functions/_lib/propuesta-pagina.js`)

- *Bottom sheet spring*, solo acá (en el CRM no hay rebote): en el celular, "Ver el precio de cada cosa" (hoy un `<details>`, línea ~262) abre una hoja desde abajo que se pasa un poco y se asienta. En la compu sigue como acordeón. Si a Lorenzo se le ocurre otro lugar de la propuesta, se suma.

## Descartado

Expand the same element, Reveal with masks, Filter reflow, Spotlight border, Accordion glide, Scroll reveal stagger, OTP auto-advance, Labels above inputs (lo reemplaza Floating label), Errors explain the fix, Selected states, Explain disabled buttons, Tabular numbers, Live preview, Inline validation, Address autocomplete, Smart defaults, Follow-through, Bottom sheet spring en el CRM, atajos de teclado, bandejas en fila en la compu.

## Reglas al hacerlo

- Mirar todo con el estilo nuevo prendido y apagado (`estilo_nuevo` en localStorage).
- Animar solo opacity/transform; nada infinito sobre sombras, filtros o colores. El desenfoque del crossfade es de una vez, corto.
- `prefers-reduced-motion`: sin arcos, sin escalonado, sin pulso.
- Nada de `confirm(`: usar `preguntar(`; fricción, si hace falta, en el mismo botón.
- Sin píldoras de colores saturados (las negras sí).
- El panel está en CRLF: editar normalizando a LF y volviendo a CRLF, o con ediciones de una línea.
- Ids y `data-*` existentes intactos (las pruebas `crm/banco/navegar-*.mjs` dependen de ellos); correr las que tocan el pedido y el Pre-pedido.
- Prueba nueva `crm/banco/navegar-cotizador-movil.mjs` (390 px, táctil): barra fija visible, botón de crear del Pre-pedido visible, ⋯ del día, hoja de Agregar con botón visible, pestañas deslizables, bandeja única, buscador con "machupichu", recientes, volver a la misma bandeja.
