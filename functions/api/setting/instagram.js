// GET /api/setting/instagram?desde=YYYY-MM-DD&hasta=YYYY-MM-DD → { resumen, personas }  (sin fechas = todo)
//
// Setting › Instagram y las tarjetas de Instagram en Setting › General. El período es por cuándo la persona escribió por
// primera vez (o, si no se sabe, cuándo entró su lead). Solo el equipo.
import { rolDe, json } from '../../_lib/auth.js';
import { personasDeInstagram, resumir } from '../../_lib/setting-instagram.js';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export async function onRequestGet({ request, env }) {
  if (!rolDe(request, env)) return json({ error: 'unauthorized' }, 401);
  const q = new URL(request.url).searchParams;
  const limite = (k, si) => (FECHA.test(q.get(k) || '') ? q.get(k) : si);
  const desde = limite('desde', ''), hasta = limite('hasta', '9999-12-31');
  const personas = (await personasDeInstagram(env.DB)).filter((f) => f.entro >= desde && f.entro <= hasta);
  return json({ resumen: resumir(personas), personas });
}
