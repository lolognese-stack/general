# Circuitos de Machu Picchu · extensión de Chrome

Alimenta el botón **Ver circuitos disponibles** del cotizador. Abre la página oficial
<https://tuboleto.cultura.pe/llaqta_machupicchu> en una pestaña de fondo, elige circuito, ruta y fecha en los
desplegables, lee los horarios con lugar y cierra la pestaña. Tarda alrededor de medio minuto por fecha.

## Instalar (una vez por computadora)

1. Abrir `chrome://extensions` y activar **Modo de desarrollador** (arriba a la derecha).
2. **Cargar descomprimida** y elegir esta carpeta.
3. Recargar el CRM.

En el celular no hay extensiones: el botón ofrece el link a la web oficial.

## Límites, a propósito

- Solo lee. No reserva, no toca el captcha ni "Comprar".
- Las consultas las hace la propia página oficial. No copiar su firma (`code` + `timestamp`) para llamar a la API desde
  un servidor: es el control que puso el sitio contra eso.
- Una búsqueda a la vez, y el panel guarda cada fecha 10 minutos.
- Si el sitio rechaza o no responde, se muestra el error: nunca se informa como "sin lugar".

## Si deja de andar

Casi seguro cambió la web oficial. `tuboleto.js` depende de los desplegables de Angular Material (`mat-select`,
`mat-calendar`) y de los pedidos `consulta-fechas-disponibles` y `consulta-horarios`. En una pestaña de fondo las
animaciones no corren y quedan listas y calendarios viejos en la página: ver los comentarios del archivo.

Probar contra la web de verdad: `node crm/banco/navegar-circuitos-disponibles.mjs <carpeta> real`
