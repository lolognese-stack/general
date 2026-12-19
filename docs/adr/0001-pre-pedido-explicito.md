# El pedido se arma desde un Pre-pedido explícito, no desde destinos y noches

Hasta diciembre de 2026 el pedido era una lista de destinos con noches más excursiones sueltas, y el armado adivinaba el resto (en qué día va cada tour, la vuelta a Lima, la conexión a Machu Picchu, rellenar días vacíos con la IA). Salían versiones que el equipo rehacía a mano (Mireia, pedido 34: mes equivocado, paquetes con hotel que no pidió, traslados de más). Decidimos que el pedido se cree desde un Pre-pedido día por día (Desde → Hasta + tours), que la persona ve y corrige antes de crear, y que el sistema solo sume lo lógico: traslados según la tabla de Rutas y hoteles según el Nivel. Lo que se ve en el Pre-pedido es lo que se arma.

## Consecuencias

- `regresoALima`, `ubicarDestinos` y `conexionMachuPicchu` no se usan en este flujo; el viejo (destinos + noches) sigue para pedidos anteriores y para "Volver a armar".
- Un día sin tour queda como Día libre: la IA solo propone tours si alguien pide "Sugerir tours para los días libres".
- Lo que no se reconoce no se adivina: queda en ámbar y bloquea "Crear pedido" hasta elegir el tour o dejarlo A confirmar.
- El Pre-pedido crea solo la versión 1 y no se vuelve a abrir. Desde el 19/12/2026 todo cambio posterior (días, tours, "Paquete desde este día") se hace en el Itinerario de la versión que se edita; se sacó "Rearmar desde el Pre-pedido" porque pisaba los precios y cambios hechos a mano.
- "Paquete desde este día" (Pre-pedido e Itinerario) pone un paquete del tarifario como una sola línea que ocupa ese día y los siguientes; sus noches incluidas no se cobran dos veces. El último día del viaje sigue siendo el último: si el paquete llega hasta él, el viaje se alarga.
- Los traslados dependen de que la tabla de Rutas esté completa: una ruta que falta pide elegir el medio a mano y entra A confirmar.
