// Respuesta inventada con la forma que documenta https://serpapi.com/google-flights-api. No son vuelos ni precios reales.
export function respuestaSerpApi(q) {
  const de = q.get('departure_id'), a = q.get('arrival_id'), dia = q.get('outbound_date');
  const manana = new Date(Date.parse(dia + 'T12:00:00Z') + 86400e3).toISOString().slice(0, 10);
  const v = (airline, flight_number, sale, llega, price, diaLlega = dia) => ({ flights: [{ departure_airport: { id: de, name: de, time: `${dia} ${sale}` }, arrival_airport: { id: a, name: a, time: `${diaLlega} ${llega}` }, duration: 85, airline, flight_number, travel_class: 'Economy' }], total_duration: 85, price, type: 'One way' });
  const escala = v('LATAM', 'LA 2001', '07:00', '08:25', 40);
  escala.flights.push({ ...escala.flights[0], flight_number: 'LA 2002' });
  return { search_metadata: { status: 'Success' }, best_flights: [v('Sky Airline', 'H2 5007', '14:45', '16:10', 69), v('LATAM', 'LA 2047', '05:10', '06:35', 67)],
    other_flights: [v('JetSMART', 'JA 7313', '19:25', '20:45', 49), v('LATAM', 'LA 2399', '23:40', '01:00', 90, manana), v('LATAM', 'LA 2047', '05:10', '06:35', 67), escala, v('LATAM', 'LA 2500', '09:00', '10:25', undefined)] };
}
