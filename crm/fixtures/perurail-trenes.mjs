// Texto tal como queda al copiar (Ctrl+A, Ctrl+C) la lista de trenes de book.perurail.com, 23/12/2026. Recortado.
const cabeza = (ruta, fechas, pax) => `\nSesión: #00000000\n\n1\nBÚSQUEDA\n2\nTRENES\n3\nDATOS DE PASAJEROS\n4\nCONFIRMACIÓN Y PAGO\n${ruta}\n${fechas}\n${pax}\n\n\n`;
const pie = '© TODOS LOS DERECHOS RESERVADOS\nPerurail S.A. - Av. Armendariz Nro. 480 Int. 601, Miraflores, Lima, Perú\nTérminos y condiciones\nPolítica de privacidad\n';
const barra = 'lun 08 feb\nmar 09 feb\nmié 10 feb\njue 11 feb\nvie 12 feb\n\n';
export const IDA_OLLANTA = cabeza('Ollantaytambo <-> MachuPicchu', 'mié 10 feb - mié 10 feb', 2) + 'Seleccionar Ida\nOllantaytambo > MachuPicchu\n\n' + barra
  + '05:05\n\nOllantaytambo\n1 hr. 32 min\n06:37\n\nMachu Picchu\nTren\n\nExpedition 71.\nUSD 70.00\n'
  + '07:45\n\nOllantaytambo\n1 hr. 30 min\n09:15\n\nMachu Picchu\nTren\n\nExpedition 83.\nUSD 70.00\nVistadome Observatory 83.\nUSD 144.00\n'
  + '10:53\n\nOllantaytambo\n1 hr. 31 min\n12:24\n\nMachu Picchu\nTren\n\nHiram Bingham 11.\nUSD 630.00\n' + pie;
// Con un tren ya tocado: la página agrega el detalle del servicio (con horas adentro) y el resumen al pie.
export const IDA_CUSCO = cabeza('Ciudad de Cusco <-> MachuPicchu', 'mié 10 feb - jue 11 feb', 1) + 'Seleccionar Ida\nCiudad de Cusco > MachuPicchu\n\n' + barra
  + '03:20\n\nWanchaq\n4 hr. 20 min\n07:40\n\nMachu Picchu\nBus + Tren\n\nExpedition 81.\nUSD 75.00\n\n\nAsientos amplios y cómodos\n\nEquipaje de mano: 8 kg / 115 cm lineales\n\nBeneficios en hoteles, restaurantes y más\n(1) Disponible en estación Ollantaytambo (Av. Ferrocarril s/n).\n(2) Disponible en estación Ollantaytambo (Av. Ferrocarril s/n) de 04:15 a 21:00 hrs y estación Machu Picchu (Av. Machu Picchu Pueblo s/n, Barrio Las Orquídeas) de 05:00 a 22:00 hrs.\n'
  + '05:40\n\nWanchaq\n4 hr. 14 min\n09:54\n\nMachu Picchu\nBus + Tren\n\nExpedition 33.\nUSD 83.00\nVistadome Observatory 33.\nUSD 163.00\n' + pie;
export const VUELTA_CUSCO = cabeza('Ciudad de Cusco <-> MachuPicchu', 'mié 10 feb - jue 11 feb', 1) + 'Seleccionar Retorno\n'
  + '08:53\n\nEstación\nMachu Picchu\n4 hr. 42 min\n13:35\n\nEstación\nWanchaq\nTren + Bus\n\nExpedition 72.\nUSD 75.00\n'
  + '20:50\n\nEstación\nMachu Picchu\n3 hr. 55 min\n00:45\n\nEstación\nWanchaq\nBus + Tren\n\nExpedition 86.\nUSD 87.00\n' + pie + 'IDA\nExpedition 81.\nHorario: 03:20 - 07:40\nRetorno\nSeleccionar Retorno\nTOTAL\n$ 75\nS/ 262\n';
export const CARGANDO = cabeza('Ciudad de Cusco <-> MachuPicchu', 'jue 11 feb - jue 11 feb', 1) + 'Seleccionar Ida\nCiudad de Cusco > MachuPicchu\n\n' + barra + ' Cargando...\n' + pie;
export const FORMULARIO = 'Sesión: #00000000\n1\nBÚSQUEDA\nCOMPRAR BOLETOS DE TREN\nIda y retorno\nSolo ida\nORIGEN\nCiudad de Cusco\n' + pie;
// Lo que manda la extensión (innerText, sin renglones vacíos). Con un solo tren la página lo marca sola y agrega el resumen.
export const EXT_UN_TREN = 'Sesión: #\n \nInglés\nEspañol\nPortugués\nFrancés\nAlemán\n1\nBÚSQUEDA\n2\nTRENES\n3\nDATOS DE PASAJEROS\n4\nCONFIRMACIÓN Y PAGO\nUrubamba <-> MachuPicchu\ndom 20 jun - dom 20 jun\n2\nSeleccionar Ida\nUrubamba > MachuPicchu\nOrdenar por\nTipo de tren\nTipo de viaje\nHora de salida\nPrecios\nvie 18 jun\nsáb 19 jun\ndom 20 jun\nlun 21 jun\nmar 22 jun\n06:06\nUrubamba\n3 hr. 9 min\n09:15\nMachu Picchu\nTren\nVistadome Observatory 83.\nUSD 160.00\n© TODOS LOS DERECHOS RESERVADOS\nTérminos y condiciones\nPolítica de privacidad\nIDA\nVistadome Observatory 83.\nHorario: 06:06 - 09:15\nTOTAL\n$ 320\nS/ 1118\nCONTINUAR \nLeyendo los trenes…';
