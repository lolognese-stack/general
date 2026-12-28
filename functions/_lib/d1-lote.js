// Junta en un solo batch las consultas que se piden a la vez. En el plan gratis cada llamada tiene 50 consultas de D1
// y un batch cuenta como una: así una lista que hace varias consultas por fila no se queda sin cupo al crecer.
//
//   const e = conLote(env);
//   await Promise.all(filas.map((f) => armarFila(e, f)));   // armarFila sigue usando env.DB.prepare(...) como siempre
//
// Solo rinde con trabajo en paralelo: en un for con await cada consulta sale sola, igual que sin esto.
const MAXIMO = 90;

export function conLote(env) {
  const db = env.DB;
  let cola = [];
  const pedir = (st, armar) => new Promise((ok, mal) => {
    cola.push({ st, armar, ok, mal });
    if (cola.length === 1) setTimeout(vaciar, 0);
  });
  async function vaciar() {
    const todo = cola; cola = [];
    for (let i = 0; i < todo.length; i += MAXIMO) await mandar(todo.slice(i, i + MAXIMO));
  }
  async function mandar(l) {
    let r;
    try { r = await db.batch(l.map((x) => x.st)); } catch (e) {
      // Un batch es una transacción: si una consulta falla no quedó hecha ninguna. Se repiten de a una y el error
      // le llega solo a la que lo tiene (hay código que tolera una tabla que falta).
      if (l.length === 1) return l[0].mal(e);
      for (const x of l) await mandar([x]);
      return;
    }
    l.forEach((x, i) => x.ok(x.armar(r[i])));
  }
  const envolver = (st) => ({
    bind: (...a) => envolver(st.bind(...a)),
    all: () => pedir(st, (r) => r),
    run: () => pedir(st, (r) => r),
    first: () => pedir(st, (r) => (r.results && r.results[0]) || null),
  });
  return Object.create(env, { DB: { value: { prepare: (sql) => envolver(db.prepare(sql)) } } });
}
