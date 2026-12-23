// Para el banco: contesta los pedidos a SerpApi con la respuesta de prueba, sin salir a internet.
// Uso: node --import ./crm/banco/serpapi-falso.mjs crm/banco/servidor.mjs
import { respuestaSerpApi } from '../fixtures/serpapi-vuelos.mjs';
const real = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const url = new URL(typeof u === 'string' ? u : u.url || u);
  return url.host === 'serpapi.com' ? Response.json(respuestaSerpApi(url.searchParams)) : real(u, o);
};
