# Trenes de PeruRail · extensión de Chrome

Acompaña el botón **Buscar trenes** del cotizador. Abre <https://book.perurail.com/> en una pestaña, completa tramo,
fecha y pasajeros con los datos de la línea y espera. La persona toca **Buscar**; cuando aparecen los trenes, la
extensión manda la lista al cotizador, cierra la pestaña y vuelve al CRM.

## Instalar (una vez por computadora)

1. Abrir `chrome://extensions` y activar **Modo de desarrollador** (arriba a la derecha).
2. **Cargar descomprimida** y elegir esta carpeta.
3. Recargar el CRM.

Sin la extensión, y en el celular, el botón sigue andando: se copia la lista de PeruRail y se pega en la ventana.

## Límites, a propósito

- El **Buscar** de PeruRail lo toca la persona. Su sitio rechaza los navegadores automáticos: no automatizar ese paso
  ni hacer pasar la extensión por otra cosa. Si PeruRail no deja entrar, se avisa y no se reintenta.
- Una búsqueda por pedido, siempre en una pestaña a la vista. No recorre fechas ni busca sola.
- Solo lee la lista. No elige trenes, no carga pasajeros ni compra.
- Grupos de 12 o más van por otro camino en PeruRail: se busca para 11 y el cotizador lo avisa.

## Si deja de andar

Casi seguro cambió la web. `perurail.js` depende de los campos `Filtros_Ida_Origen`, `Filtros_Ida_Destino`,
`Filtros_Ida_Fecha`, `hdndatanumeropax` y de la dirección `/Reservas/Trenes`. Lo que no pueda completar lo dice en el
cartel, para ponerlo a mano. Si la lista llega pero no se entiende, mirar `functions/_lib/trenes.js`.

Prueba: `node crm/banco/navegar-extension-trenes.mjs <carpeta>` (con una página de mentira; la real, a mano).
