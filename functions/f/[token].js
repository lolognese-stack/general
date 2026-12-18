// /f/<token>/: formulario de pasajeros suelto que se le manda a un lead (ver _lib/formulario-pasajeros.js).
// En la web, lunallenatravel.vercel.app/f/<token>/ reescribe acá.
import { servirFormulario } from '../_lib/formulario-pasajeros.js';

export const onRequestGet = ({ env, params }) => servirFormulario(env, String(params.token || ''));
