# Proyecto Claude · CRM Luna Llena Travel

Brief para el Proyecto de claude.ai/code (coordinador + hilos). Estado al 9/12/2026.

---

## 1. Qué busca Lorenzo (el norte)

Un solo lugar donde Luna Llena Travel (agencia receptiva en Cusco, Perú) maneja TODO el viaje de un cliente,
sin saltar entre apps:

contenido de Instagram → lead → WhatsApp → pedido → cotización (Álvaro) → propuesta → venta → operación → posventa.

Criterios que repite:
- **Control humano en lo que sale al cliente.** Nada se manda solo: el CRM prepara (mensaje precargado,
  propuesta lista) y una persona revisa y toca Enviar. (Último cambio, 9/12: "Mandar por WhatsApp" abre el chat
  con el texto escrito en vez de mandarlo.)
- **Menos pasos, menos ruido.** Un botón principal por pantalla; nada que ocupe espacio sin aportar.
- **Se siente como WhatsApp** donde hay chat (Inbox, pestaña WhatsApp, Equipo).
- **Diseño:** nada de botones píldora redondos y coloridos ("baratos"). Rediseñar = cambiar la experiencia, no recolorear.
- **Gratis o casi:** sin tarjeta en Cloudflare (sin R2), plan Free en todo, cuenta CF al tope de 5 crons
  (usar alarmas de Durable Object, nunca un cron nuevo).
- **IA por criterio, no literal:** al setter se le corrige con principio + porqué + límite, nunca "si dicen X responde Y".

## 2. Dónde vive

- Código: GitHub `lolognese-stack/general` (público), **rama `deploy-cotizador` = producción**. `main` está divergida: no deployar desde ahí.
- Producción: Cloudflare Pages `crm-plantilla` → https://crm-plantilla.pages.dev/panel-4c1f6a (D1 `crm-plantilla`).
- Deploy SIEMPRE con:
  `python deploy-demo.py "#FF7A00" "#161616" --nombre "Luna Llena Travel" --favicon <ruta absoluta a luna-llena-d3-luna-grande-icono.svg> --accent-dark "#FFB066"`
  Antes: `--seco` y diff del panel contra producción (`curl crm-plantilla.pages.dev/panel-4c1f6a.html`). Debe dar solo lo nuevo.
  Sin los flags el CRM vuelve gris y se llama "CRM".
- Workers aparte: `setter-worker` (sale de repo/plantilla-crm local, NO de GitHub), `app-avisos` (reloj + Sala del chat),
  `luna-ig-sync` (Instagram vía Windsor).
- Puente de WhatsApp por QR: `repo/wa-puente` (Baileys) en la PC de Lorenzo + túnel de Cloudflare. Sin PC prendida, no sale nada por QR.
- Pruebas: `wrangler dev` no anda en esa PC (Smart App Control bloquea workerd). Banco local en `crm/banco/` (Node + node:sqlite)
  y suites `node crm/probar-*.mjs`.

## 3. Qué tiene hoy el CRM (por sección)

| Sección | Qué hace |
|---|---|
| **Inbox** | Chats de Kapso (API oficial, respaldo) + pestaña **WhatsApp** por QR (canal principal desde 8/12): grupos, medios, reacciones, estados del lead, "Por contactar" con mensaje precargado, Crear lead, aviso push al instante. |
| **Setter IA** | "Sofía" contesta de noche (21–9) y finde; criterio v5; sugerencias para aprobar; analíticas. |
| **Leads / Pipeline** | Score, ficha con resumen de la persona (IG + web + WA), análisis de WhatsApp con Claude, itinerario por día, botón Abrir WhatsApp. |
| **Cotizaciones › Pedidos** | Pedido rediseñado (8/12): cabecera, pasos, pestañas Itinerario/Precios/Excel/Datos/Historial, columna fija con siguiente paso y "Te falta". Tarifario, buscador de servicios, traslados con tipo, paquetes de la web, actividades de varios días. Exporta a Excel/Sheets con la paleta de Álvaro. |
| **Propuesta** | Página para el cliente (textos IA desde la ficha de la web), precio por ítem, cronograma hora por hora, "Tarifa estimativa" para lo de prueba, seguimientos días 2–90. Mandar por WhatsApp = abre chat precargado. |
| **Ventas / Operación** | Cobros, seña, servicios, guías y choferes, finanzas, calendario, link único del cliente (Confirmación/Travel Book), opcionales, factura anotada, Nubefact (sin probar). Rol `operativo` sin montos. |
| **Equipo** | Chat interno tipo Slack: canales, directos, hilos por pedido/lead/viaje, "Pedir aprobación" (reemplaza Pasar a Álvaro), "Me toca", tareas, conexión en vivo. |
| **Contenido** | Planificador (Kanban, Personalizado), Ideas/Hooks/Sin inspiración, Filtro CSV, Historias, Ángulos. Versión de celular aparte: `/contenido-4c1f6a` (lógica duplicada: tocar ambas). |
| **Estadísticas** | Performance (IG por Windsor, diagnóstico por pieza), Formulario, Web (visita → lead → venta), Anuncios. |
| **App** | PWA: celular recortado (Hoy/Inbox/Leads/Ventas), compu = CRM completo + avisos push. |

Personas: Lorenzo (dueño, admin), Álvaro (cotizador, +51 930 299 443), José (equipo). Número del negocio: +51 982 360 927.

## 4. Pendientes abiertos

1. **Probar con gente real:** envío de propuesta por QR, aviso push de un mensaje entrante, push del chat Equipo en iPhone; revisar a José en Equipo › Personas y cargar guías.
2. **Riesgo `@lid`:** chats sin número pueden avisar doble o partir el chat.
3. **~27 fichas de la web sin itinerario hora por hora** (cuatrimotos combinados, kayak, treks Choquequirao/Salkantay 4D/Ausangate, etc.).
4. **Plantillas de Meta** (`propuesta_viaje_lista`, `retomar_viaje`) pendientes: solo afectan al respaldo de Kapso.
5. **Tarifario de proveedores vacío y márgenes `markup_*` sin definir** (lo decide Lorenzo); Huayhuash con precio estimativo.
6. **`main` ↔ `deploy-cotizador` divergidas** sin mergear.
7. Sin probar: pegado del presupuesto en Google Sheets real; Nubefact real.
8. Sacar "Copiar para WhatsApp" de la tarjeta de aprobación después del 22/12/2026.
9. A futuro: app nativa con Expo (~8 h estimadas; Apple US$ 99/año).

---

## 5. Instrucciones del proyecto (pegar tal cual)

- Hablá en español rioplatense con Lorenzo; lo que ve el cliente va en español neutro con "tú".
- Nada que salga al cliente se manda solo: el CRM prepara el mensaje y una persona lo revisa y lo envía.
- Producción = rama `deploy-cotizador`; deployar solo con `deploy-demo.py` y los flags de Luna Llena, después de diffear el panel contra producción.
- Commit, push y deploy sin preguntar cuando el trabajo está terminado y probado; preguntar solo lo destructivo o irreversible.
- No commitear cambios ajenos que estén sin commitear en el mismo archivo.
- Sin crons nuevos (tope de 5): usar alarmas de Durable Object. Sin servicios pagos ni R2.
- Antes de un plan grande, grilling; aprobar el plan no significa ejecutarlo ya.
- Diseño: sin botones píldora coloridos; un botón principal por pantalla; nada que ocupe lugar sin aportar.
- Al setter IA se lo corrige por criterio (principio + porqué + límite), nunca con frases literales.
- Todo SELECT de mensajes que lea la IA filtra `tipo <> 'nota'`.

## 6. Hilos sugeridos para arrancar

1. **Prueba real de punta a punta** (vos + Claude): un pedido de prueba con `numeros_prueba`, propuesta por QR precargada, push entrante, chat Equipo en el iPhone. Produce: lista de fallas.
2. **Itinerarios faltantes de la web** (Claude): cargar hora por hora en las ~27 fichas con los docx de Álvaro y el catálogo 2027. Produce: PR en la web + re-vincular en el CRM.
3. **Márgenes y tarifario** (vos): definir `markup_*` y pedir tarifas a proveedores. Produce: decisión.
4. **Unificar `main` y `deploy-cotizador`** (Claude): merge cuidadoso sin perder nada en vivo. Produce: PR.
