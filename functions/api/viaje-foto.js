// Foto del banco de destinos (Travel Book, propuestas). Pública: solo sirve archivos de la categoría foto.
import { fotoPublica } from '../_lib/op-mas.js';

export const onRequestGet = ({ request, env }) => {
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!(id > 0)) return new Response('No disponible', { status: 404 });
  return fotoPublica(env, id);
};
