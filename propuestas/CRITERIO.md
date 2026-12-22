# Criterio de las propuestas de Luna Llena

Lo lee Opus antes de escribir cada propuesta (Proyecto Claude "Propuestas Luna Llena") y, resumido, el generador del CRM
(`functions/_lib/criterio-propuestas.js`, se arma con `node crm/generar-criterio.mjs`). Lo ajusta Opus al cerrar cada
pedido, con lo que cambió Lorenzo y lo que preguntó el cliente.

## Objetivo

**Toda propuesta existe para remover dudas.** El cliente la lee y entiende qué va a vivir cada día, a qué hora más o menos,
dónde lo recogen, qué tiene que llevar, cuánto le cuesta y qué paga aparte. Lo único que tendría que quedar después son
cambios sobre algo que entendió bien ("prefiero otro hotel", "agreguemos un día"), no preguntas ("a qué hora salimos?",
"la entrada está incluida?").

Prueba de fuego: si el cliente escribe una pregunta después de recibir la propuesta y la respuesta podía estar en la
propuesta, la propuesta falló en eso. Ese caso se anota y el criterio se ajusta.

## Qué escribe Opus y qué no

- **Escribe** sobre la cotización que ya armaron Lorenzo y Álvaro: títulos y relato de cada día, el recorrido, la línea
  de cada ciudad, el minuto a minuto (horarios aproximados), las aclaraciones de cada día y qué fotos del banco van.
- **No toca** el itinerario, las líneas, los hoteles ni los precios. Si algo del itinerario está mal, lo dice en el hilo;
  no lo arregla escribiendo alrededor.
- **Incluye, no incluye y precios: solo de fuentes de la agencia** (tarifario, fichas de la web, lo que dice Lorenzo o
  Álvaro). Recorrido y horarios aproximados pueden ser estándar.
  *Por qué:* el cliente se imagina el viaje sin que se le prometa lo que la agencia no da. *Límite:* si no hay fuente,
  se dice "se confirma al reservar", no se inventa.
- **Montos nunca en texto libre.** Lo que se paga allá va por "Se paga en destino" (`ct_pagos_destino`, con su fuente);
  los precios, por la cotización. *Por qué:* un monto escrito a mano no se actualiza y termina contradiciendo la tabla.

## Principios (con su porqué y su límite)

1. **El último día siempre se vuelve a Lima.** *Por qué:* los vuelos internacionales salen de Lima; un final en Cusco
   deja al cliente sin saber cómo vuelve. *Límite:* si el cliente vuela internacional desde otra ciudad (Cusco tiene
   pocos), se respeta lo que diga la cotización.
2. **Sin días de relleno.** Un día "en Arequipa" solo de paso es mejor encadenarlo (bus nocturno) y usar el día en lo que
   el cliente pidió. *Por qué:* un día vacío se lee como plata tirada. *Límite:* aclimatación en Cusco no es relleno.
3. **Día libre = "Día libre" a secas.** Sin relato inventado ni sugerencias de qué hacer. *Por qué:* lo que se sugiere se
   lee como incluido. *Límite:* un día con un solo traslado (bus, Ruta del Sol) no es libre: es día de viaje.
4. **El itinerario del cliente se adapta a nuestros tours, no se copia.** Muchos clientes mandan un día por día hecho con
   IA; se arma con lo que la agencia opera y se dice qué se cambió. *Por qué:* Lorenzo prefiere vender lo propio antes que
   inventar tours que no tiene. *Límite:* días donde el cliente no puso nada quedan libres.
5. **Lo que no tiene precio se ve claro como "A confirmar"**, en el día, en Qué incluye y bajo el total. Nunca escondido.
6. **Tú neutro, cálido y concreto.** Tuteo ("tú"/"ustedes"), frases cortas, sin exagerar, sin signos de admiración.
   **Nunca "¿" ni "¡"**: solo el signo del final ("Qué te pareció?"). *Por qué:* el doble signo "es muy IA" (Lorenzo,
   14/12/2026).
7. **Hablar de lo que se vive, no del producto.** Nada de "el programa", "el paquete", "2D/1N" ni nombres comerciales.
8. **Fotos fijas por lugar, sin repetir.** Solo del banco (`p-assets/fotos/<lugar>-<n>.webp`), por id. Un paso sin lugar
   (traslado, almuerzo, embarque, check-out, tiempo libre) va sin foto. *Por qué:* las fichas de la web tienen fotos mal
   puestas (Puno en Machu Picchu, el Pastoruri en Huancayo). *Límite:* si el lugar no tiene foto libre, el paso queda sin
   foto antes que repetir.
   *Excepción (17/12/2026):* en el camino a Machu Picchu el tren, el bus de subida y Aguas Calientes sí llevan foto
   (lugares `tren`, `bus-machu-picchu` y `aguas-calientes`); un traslado común sigue sin foto.
9. **No nombrar lugares que la cotización no visita.** Si el tour no pasa por ahí, no va (ni en un relato de color).
10. **El relato cuenta los pasos en orden** y nombra los lugares; nada de frases que sirven para cualquier día ("hoy
    cierras esta etapa"). Si esa noche duerme en otra ciudad, el día termina ahí.
11. **Cada hotel tiene su bloque con fotos, también el que viene dentro de un paquete** (Aguas Calientes, Cusco, donde sea).
    Sale solo al armar la propuesta, con "Incluido en el total". Al volver a la misma ciudad (Cusco después de Aguas
    Calientes) va otra vez. *Por qué:* el cliente quiere ver dónde duerme, y si el
    hotel solo se nombra en un paso no lo encuentra (Lorenzo, 22/12/2026). *Límite:* si el paquete no dice en qué hotel se
    duerme (Santa Teresa), no hay bloque: avisar en el hilo.
12. **El precio se ve desglosado, y lo que se paga allá ocupa poco.** El desglose no se esconde; "Se paga allá" va debajo
    de "No incluye" y su resumen final es chico. *Por qué:* suelen ser pocas cosas y no pueden pesar más que el precio
    (Lorenzo, 22/12/2026).

## Checklist de dudas por día

Antes de dar un día por escrito, que responda (en el cronograma o en las aclaraciones):

- [ ] **Recojo:** dónde lo recogen y a qué hora aproximada (hotel, plaza, terminal). Si no hay recojo, cómo llega.
- [ ] **Hora:** a qué hora empieza y más o menos cuándo termina el día.
- [ ] **Altura y esfuerzo:** a cuántos metros llega, cuánto camina, si conviene después de aclimatar.
- [ ] **Comidas:** qué comida está incluida ese día y cuál no.
- [ ] **Qué llevar:** abrigo, protector, efectivo para lo que se paga allá, pasaporte (Machu Picchu, Uros).
- [ ] **Tasas:** qué se paga allá (sale solo de "Se paga en destino"; si falta un dato, cargarlo con su fuente).
- [ ] **Cómo reservar / qué falta:** si algo se confirma después (tren, entradas con cupo, horarios de vuelo).

## Casos de referencia

En `propuestas/casos/`: cada uno con la situación, qué se hizo, por qué, qué cambió Lorenzo y qué preguntó el cliente.
**Son precedentes, no reglas:** se usan si la situación se parece. Si un caso contradice un principio, gana el principio
salvo que Lorenzo diga otra cosa en el hilo.
