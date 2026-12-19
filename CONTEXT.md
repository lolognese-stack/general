# Cotizaciones de Luna Llena

Cómo se pasa del pedido de un cliente (en el chat o en el formulario) a una cotización y a la propuesta que recibe. Glosario del cotizador del CRM.

## Pedido y Pre-pedido

**Pre-pedido**:
El viaje escrito día por día (Desde → Hasta y los tours de cada día) antes de crear el pedido. Lo que dice el Pre-pedido es lo que se arma. Solo sirve para arrancar: después de crear el pedido, los cambios se hacen en el Itinerario.
_Evitar_: borrador del pedido, formulario de pedido

**Pedido**:
Lo que pidió un cliente para un viaje: personas, fecha, días y Pre-pedido. Tiene una o varias versiones de cotización.
_Evitar_: solicitud, consulta

**Día**:
Una fila del Pre-pedido: sale de una ciudad (Desde), termina en otra o en la misma (Hasta) y puede tener tours. La noche del día es en su Hasta.
_Evitar_: jornada, tramo

**Día libre**:
Un día sin tour y sin viaje. Queda vacío: el sistema no lo llena solo (solo con "Sugerir tours para los días libres").
_Evitar_: día vacío, hueco

**Llegada**:
El Desde del día 1 cuando el cliente llega desde afuera de Perú. Suma el recojo en el aeropuerto.

**Salida**:
El Hasta del último día cuando el cliente se va del país desde ahí. Si termina en otra ciudad, el último día es "<ciudad> → Lima" (vuelo de conexión).

## Transporte

**Ruta**:
Cómo se va de una ciudad a otra (avión, bus, bus turístico, tren, auto o por su cuenta). Vale para las dos direcciones y define los traslados de cada punta.
_Evitar_: trayecto, conexión

**Medio**:
El transporte de un día de viaje. Sale de la Ruta y se puede cambiar en ese día.

**Termina en**:
La ciudad donde deja un tour al terminar, cuando no es la ciudad donde empieza (la Ruta del Sol termina en Puno).

## Hoteles

**Nivel de hotel**:
Básico, Intermedio o Lujo: elige qué hotel se cotiza. Es interno; el cliente nunca lo ve.
_Evitar_: categoría (para esto), Económico, Confort, Premium

**Estrellas**:
La categoría del hotel que ve el cliente en la propuesta (3★). Un hotel sin estrellas no muestra categoría.

## Precio

**A confirmar**:
Algo del viaje que todavía no tiene precio: no suma al total, pero el cliente lo ve marcado en la propuesta.
_Evitar_: sin precio, pendiente

**Ámbar**:
Un tour del Pre-pedido que no se reconoció en el tarifario ni en la web. Hay que elegir el tour o dejarlo A confirmar antes de crear el pedido.
_Evitar_: error, desconocido

**Paquete desde este día**:
Un paquete del tarifario (2 días o más) puesto desde un día del Pre-pedido o del Itinerario: ocupa ese día y los siguientes con sus ciudades y entra como una sola línea; sus noches incluidas no se cobran dos veces. Si llega al último día, el viaje se alarga y el último día queda después.
_Evitar_: cargar paquete, insertar paquete

**Paquete de la web**:
Un paquete publicado en la web que carga sus días en el Pre-pedido. Se cotiza a su precio mientras sus días queden igual; si se tocan, se cotiza por componentes.

**Versión**:
Una cotización del pedido. "Nueva versión" copia la actual y la deja editable; la anterior queda en el historial.

## WhatsApp

**Chat derivado**:
Un chat del WhatsApp de Luna Llena (el del QR) que el equipo le pasa a Álvaro con "Derivar a Álvaro", desde la pestaña WhatsApp o la ficha del lead. Álvaro lo ve y lo contesta desde su celular con el mismo número, le llegan sus avisos, y la IA de ese chat queda en pausa. "Quitar derivación" se lo saca y, si la IA estaba en pausa por la derivación, vuelve a contestar. Álvaro no ve ningún otro chat.
_Evitar_: asignar, transferir

**Nota de voz**:
Audio grabado manteniendo apretado el micrófono. Llega al cliente como nota de voz de WhatsApp, no como archivo.
