/* Audio que acompaña una propuesta (migración 113), desde la pestaña WhatsApp.
   La IA propone el texto a partir del chat, el vendedor lo edita, lo escucha con su voz (ElevenLabs) o lo graba él, y
   recién ahí lo manda. Nada sale solo. Habla con /api/waweb/audio, /api/waweb/voces y manda por /api/waweb/enviar. */
(function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const N = () => window.wa.notas;
  const AVISO = 'Te dejo un audio con el resumen. Es mi voz, generada con inteligencia artificial.';
  const RESPUESTA = 'Sí, es mi voz generada con inteligencia artificial. El texto lo revisé yo antes de mandártelo.';
  const PREGUNTA = { primera: 'así como está te gusta o le cambiarías algo?', cambio: 'ahora sí es el viaje que querían?' };
  const CARACTERES_POR_SEGUNDO = 13;
  const reloj = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const fecha = (iso) => { try { return new Date(iso).toLocaleDateString('es', { timeZone: 'America/Lima', day: 'numeric', month: 'short' }); } catch { return ''; } };
  let pinDicho = '';   // se pide una vez por sesión; no se guarda en el dispositivo

  const CSS = `
.wau{border:1px solid var(--line);border-radius:16px;padding:0;width:calc(100% - 24px);max-width:580px;max-height:calc(100dvh - 32px);background:var(--surface);color:var(--ink);font-size:14px;line-height:1.45;box-shadow:var(--shadow-lift)}
.wau::backdrop{background:rgba(10,10,11,.35)}
.wau [hidden]{display:none!important}
.wau-cab{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 20px 12px;background:var(--surface);border-bottom:1px solid var(--line-soft)}
.wau-cab h3{margin:0;font-size:17px;letter-spacing:-.01em}
.wau-cuerpo{display:grid;gap:16px;padding:16px 20px 20px}
.wau-cuerpo section{display:grid;gap:10px}
.wau label{display:grid;gap:4px;font-size:12.5px;font-weight:600;color:var(--ink-2)}
.wau input,.wau textarea,.wau select{width:100%;box-sizing:border-box;font:inherit;font-weight:400;font-size:14px;color:var(--ink);background:var(--surface-2);border:1px solid var(--line);border-radius:8px;padding:9px 11px}
.wau textarea{resize:vertical;line-height:1.5}
.wau p{margin:0}
.wau small,.wau .wau-nota{font-size:12.5px;font-weight:400;color:var(--ink-2)}
.wau-tipos{display:flex;gap:8px;flex-wrap:wrap}
.wau-tipos button{border:1px solid var(--line);background:var(--surface);color:var(--ink-2);border-radius:999px;padding:6px 14px;min-height:36px;font:inherit;font-size:13px;cursor:pointer}
.wau-tipos button[aria-pressed="true"]{background:var(--ink);border-color:var(--ink);color:var(--surface)}
.wau blockquote{margin:0;padding:8px 12px;border-radius:8px;background:var(--surface-sunk);overflow-wrap:anywhere}
.wau blockquote small{display:block}
.wau-acc{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.wau-acc .wau-pin{width:120px}
.wau audio{width:100%}
.wau .wau-check{display:flex;align-items:flex-start;gap:8px;font-weight:400;font-size:13px}
.wau .wau-check input{width:auto;margin:3px 0 0;flex:none}
.wau ol,.wau ul{margin:0;padding-left:20px;display:grid;gap:6px}
.wau-link{border:0;background:none;padding:4px 0;font:inherit;font-size:13px;color:var(--ink);text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.wau-err{color:var(--danger)}
.wau-ojo{font-size:13px;padding:8px 12px;border:1px solid var(--line);border-radius:8px}
.wau details summary{cursor:pointer;font-size:13px;font-weight:600}
.wau details[open] summary{margin-bottom:8px}
.wau details p + p{margin-top:8px}
.wau-voz{display:grid;gap:4px;padding:12px 0;border-top:1px solid var(--line-soft)}`;

  function ventana(titulo) {
    if (!document.getElementById('wau-css')) { const s = document.createElement('style'); s.id = 'wau-css'; s.textContent = CSS; document.head.append(s); }
    const d = document.createElement('dialog'); d.className = 'wau'; d.setAttribute('aria-labelledby', 'wau-t');
    d.innerHTML = `<div class="wau-cab"><h3 id="wau-t">${esc(titulo)}</h3><button type="button" class="btn btn-ghost btn-sm" data-x>Cerrar</button></div><div class="wau-cuerpo"></div>`;
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal();
    return d;
  }

  // ---------- el audio ----------
  let abierta = null;
  function abrir({ jid, datos }) {
    if (abierta) return;
    if (!N().usuario()) { if (window.usuario) window.usuario.abrir(); return; }
    const d = ventana('Audio para la propuesta'), q = (s) => d.querySelector(s), cuerpo = q('.wau-cuerpo');
    abierta = d;
    const ps = datos.propuestas;
    let p = ps[0], tipo = p.tipo, borrador = null, audio = null, avisado = false, ocupado = false, grab = null, aMano = false;
    const conVoz = datos.voz && datos.hay_clave;

    cuerpo.innerHTML = `
      <section>
        ${ps.length > 1 ? `<label>Propuesta<select data-p>${ps.map((x) => `<option value="${x.id}">${esc(x.nombre)} · pedido ${x.pedido_id} · versión ${x.version}</option>`).join('')}</select></label>` : `<p class="wau-nota">${esc(p.nombre)} · pedido ${p.pedido_id} · versión ${p.version}</p>`}
        <p class="wau-ojo" data-sinlink>El link de esta propuesta todavía no salió por este chat. Va antes que el audio.</p>
        <div class="wau-tipos" role="group" aria-label="Qué presenta el audio">
          <button type="button" data-tipo="primera">Primera propuesta</button><button type="button" data-tipo="cambio">Cambio grande</button></div>
        <label data-cambio-l>Qué cambió (opcional si hay una versión anterior)<input data-cambio maxlength="400" autocomplete="off" placeholder="Saqué Humantay y sumé dos noches en Puno"></label>
        <div class="wau-acc"><button type="button" class="btn btn-primary" data-redactar>Proponer texto</button></div>
      </section>
      <section data-texto hidden>
        <div data-frases></div>
        <p class="wau-ojo" data-sinleer hidden></p>
        <label data-txt-l>Texto del audio<textarea data-txt rows="9" maxlength="1200"></textarea></label>
        <small data-largo></small>
        <div data-puntos></div>
        <div class="wau-acc" data-voz-acc><input class="wau-pin" data-pin type="password" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="PIN de voz" aria-label="PIN de voz"><button type="button" class="btn btn-primary" data-generar>Generar con mi voz</button><button type="button" class="wau-link" data-mano>Grabarlo yo</button></div>
        <small data-paga hidden>Cada vez que generás se vuelve a pagar.</small>
        <div class="wau-acc" data-mano-acc><button type="button" class="btn btn-primary" data-grabar>Grabar</button><span data-reloj aria-live="off"></span><button type="button" class="wau-link" data-ia>Usar mi voz generada</button></div>
      </section>
      <section data-listo hidden>
        <audio controls data-audio></audio>
        <div data-aviso-caja><label class="wau-check"><input type="checkbox" data-aviso checked><span>Avisarle antes que es una voz generada</span></label>
          <input data-aviso-txt maxlength="300" aria-label="Mensaje de aviso" value="${esc(AVISO)}"></div>
        <div class="wau-acc"><button type="button" class="btn btn-primary" data-mandar>Mandar nota de voz</button><small data-escucha>Escuchalo hasta el final para poder mandarlo.</small></div>
      </section>
      <p class="wau-err" role="alert" data-err></p>
      <details><summary>Cómo funciona</summary>
        <p>La IA lee el chat y la propuesta y propone un texto. Vos lo corregís, lo escuchás y lo mandás: nada sale solo. Llega como una nota de voz común. Después queda escrita la pregunta en la caja, sin mandar.</p>
        <p><b>Si el cliente pregunta si es una voz generada, se le dice la verdad.</b> Podés contestar: «${esc(RESPUESTA)}»</p>
        <p>Solo se usa la voz de quien dio su permiso por escrito, y puede pedir que se borre cuando quiera.</p></details>
      ${datos.admin ? '<div><button type="button" class="wau-link" data-voces>Voces del equipo y permisos</button></div>' : ''}`;

    const err = (t) => { q('[data-err]').textContent = t || ''; if (t) q('[data-err]').scrollIntoView({ block: 'nearest' }); };
    const sacarAudio = () => { if (audio) URL.revokeObjectURL(audio.url); audio = null; q('[data-audio]').removeAttribute('src'); q('[data-audio]').load(); q('[data-listo]').hidden = true; };
    const pintar = () => {
      d.querySelectorAll('[data-tipo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tipo === tipo)));
      q('[data-cambio-l]').hidden = tipo !== 'cambio';
      q('[data-sinlink]').hidden = !!p.mandada;
      q('[data-redactar]').textContent = borrador ? 'Proponer otro texto' : 'Proponer texto';
      q('[data-redactar]').className = borrador ? 'btn btn-ghost btn-sm' : 'btn btn-primary';
      q('[data-texto]').hidden = !borrador;
      const mano = aMano || !conVoz;
      q('[data-voz-acc]').hidden = mano; q('[data-mano-acc]').hidden = !mano; q('[data-ia]').hidden = !conVoz;
      q('[data-txt-l]').hidden = mano; q('[data-largo]').hidden = mano;
      q('[data-paga]').hidden = mano || !(audio && audio.origen === 'voz');
      q('[data-pin]').hidden = !!pinDicho;
      d.querySelectorAll('button:not([data-x]),input,select,textarea').forEach((x) => { x.disabled = ocupado; });
      if (grab) d.querySelectorAll('button:not([data-grabar]):not([data-x])').forEach((x) => { x.disabled = true; });
      if (audio) q('[data-mandar]').disabled = ocupado || !audio.escuchado;
      if (!borrador) return;
      const motivo = !datos.voz ? 'No tenés una voz cargada' : !datos.hay_clave ? 'Falta la clave de ElevenLabs en el servidor' : '';
      q('[data-puntos]').hidden = !mano;
      q('[data-puntos]').innerHTML = `<p class="wau-nota">${motivo ? motivo + ': grabalo vos con estos puntos.' : 'Contalo con tus palabras, no hace falta leerlo.'} Entre ${borrador.segundos.join(' y ')} segundos.</p>
        <ol style="margin-top:8px">${borrador.puntos.map((x) => `<li><b>${esc(x.titulo)}.</b> ${esc(x.decir)}</li>`).join('')}</ol>`;
      largo();
    };
    const largo = () => {
      const t = q('[data-txt]').value.trim(), s = Math.round(t.length / CARACTERES_POR_SEGUNDO), [min, max] = borrador.segundos;
      q('[data-largo]').textContent = `Unos ${s} segundos (lo ideal es de ${min} a ${max}).${t.includes(borrador.precio) ? '' : ` Ojo: ya no dice «${borrador.precio}», el precio de la propuesta.`}`;
    };
    const trabajando = async (boton, texto, fn) => {
      const antes = boton.textContent; ocupado = true; err(''); pintar(); boton.textContent = texto;
      let fallo = null;
      try { await fn(); } catch (e) { fallo = e; }
      ocupado = false; boton.textContent = antes;
      if (abierta !== d) return;
      pintar();
      if (fallo) err(fallo.message);
    };
    const ponerAudio = (blob, origen, seg) => {
      sacarAudio();
      audio = { blob, origen, seg, url: URL.createObjectURL(blob), escuchado: origen === 'mano' };
      const a = q('[data-audio]'); a.src = audio.url;
      q('[data-listo]').hidden = false;
      q('[data-aviso-caja]').hidden = origen === 'mano'; q('[data-escucha]').hidden = origen === 'mano';
      if (origen === 'voz') a.play().catch(() => {});   // si el navegador no lo deja, se toca play
    };

    if (ps.length > 1) q('[data-p]').onchange = (e) => { p = ps.find((x) => x.id === Number(e.target.value)); tipo = p.tipo; borrador = null; sacarAudio(); pintar(); };
    d.querySelectorAll('[data-tipo]').forEach((b) => { b.onclick = () => { if (tipo === b.dataset.tipo) return; tipo = b.dataset.tipo; borrador = null; sacarAudio(); pintar(); }; });
    q('[data-redactar]').onclick = (e) => trabajando(e.currentTarget, 'Leyendo el chat…', async () => {
      const r = await N().api('audio', { body: { jid, accion: 'redactar', propuesta_id: p.id, tipo, cambio: tipo === 'cambio' ? q('[data-cambio]').value : '' } });
      if (abierta !== d) return;
      sacarAudio(); borrador = r;
      q('[data-txt]').value = r.texto;
      q('[data-frases]').innerHTML = r.frases.length
        ? `<p class="wau-nota" style="margin-bottom:6px">Se apoya en lo que escribió el cliente:</p>${r.frases.map((f) => `<blockquote>«${esc(f.texto)}»<small>${esc(fecha(f.en))}</small></blockquote>`).join('')}`
        : '<p class="wau-nota">No encontré nada personal en el chat para mencionar: el texto parte de cuántos son, los días y la altura.</p>';
      q('[data-sinleer]').hidden = !r.audios_sin_leer;
      q('[data-sinleer]').textContent = r.audios_sin_leer ? `El cliente mandó ${r.audios_sin_leer === 1 ? 'un audio que la IA no puede leer' : `${r.audios_sin_leer} audios que la IA no puede leer`}. Si ahí contó algo, sumalo al texto.` : '';
    });
    q('[data-txt]').addEventListener('input', () => { if (audio && audio.origen === 'voz') { sacarAudio(); pintar(); } else largo(); });   // si cambia el texto, el audio de antes ya no vale
    q('[data-mano]').onclick = () => { aMano = true; sacarAudio(); pintar(); };
    q('[data-ia]').onclick = () => { aMano = false; sacarAudio(); pintar(); };

    const generar = () => trabajando(q('[data-generar]'), 'Generando…', async () => {
      const pin = pinDicho || q('[data-pin]').value.trim();
      const r = await fetch('/api/waweb/audio', { method: 'POST', headers: { 'content-type': 'application/json', 'x-crm-token': localStorage.getItem('crm_token') || '', 'x-crm-usuario': encodeURIComponent(N().usuario()) },
        body: JSON.stringify({ jid, accion: 'generar', id: borrador.id, texto: q('[data-txt]').value, pin }) });
      if (!r.ok) {
        const x = await r.json().catch(() => ({}));
        if (x.pin) { pinDicho = ''; q('[data-pin]').value = ''; }
        throw new Error(x.error || 'No se pudo generar (' + r.status + ')');
      }
      pinDicho = pin; q('[data-pin]').value = '';
      const blob = await r.blob();
      if (abierta === d) ponerAudio(new Blob([blob], { type: 'audio/mpeg' }), 'voz');
    });
    q('[data-generar]').onclick = generar;
    q('[data-pin]').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); generar(); } };

    const escuchado = () => { const a = q('[data-audio]'); if (audio && !audio.escuchado && a.duration && a.currentTime >= a.duration - 0.4) { audio.escuchado = true; q('[data-escucha]').hidden = true; pintar(); } };
    q('[data-audio]').addEventListener('timeupdate', escuchado); q('[data-audio]').addEventListener('ended', escuchado);

    q('[data-grabar]').onclick = async () => {
      if (grab) { if (grab.rec) grab.rec.stop(); return; }
      if (!N().grabable()) return err('Este navegador no puede grabar: usá el micrófono de WhatsApp en el celular.');
      err(''); sacarAudio();
      const g = grab = { partes: [] };
      try { g.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
      catch { grab = null; pintar(); return err('Sin permiso para el micrófono: activalo en el navegador.'); }
      const soltar = () => { clearInterval(g.reloj); g.stream.getTracks().forEach((x) => x.stop()); };
      if (abierta !== d) return soltar();
      const mt = N().tipoGrabacion();
      g.rec = new MediaRecorder(g.stream, mt ? { mimeType: mt, audioBitsPerSecond: 32000 } : undefined);
      g.rec.ondataavailable = (e) => { if (e.data && e.data.size) g.partes.push(e.data); };
      g.rec.onstop = () => {
        const seg = Math.round((Date.now() - g.t0) / 1000); soltar(); grab = null;
        if (abierta !== d) return;
        q('[data-grabar]').textContent = 'Grabar de nuevo'; q('[data-reloj]').textContent = '';
        const blob = new Blob(g.partes, { type: (g.rec.mimeType || mt || 'audio/webm').split(';')[0] });
        if (seg < 1 || blob.size < 1500) err('No se grabó nada: probá de nuevo.'); else ponerAudio(blob, 'mano', seg);
        pintar();
      };
      g.t0 = Date.now(); g.rec.start(250);
      g.reloj = setInterval(() => { const s = (Date.now() - g.t0) / 1000; q('[data-reloj]').textContent = reloj(s); if (s >= 300) g.rec.stop(); }, 250);
      pintar(); q('[data-grabar]').textContent = 'Terminar';
    };

    q('[data-mandar]').onclick = (e) => trabajando(e.currentTarget, 'Mandando…', async () => {
      const voz = audio.origen === 'voz', avisa = voz && q('[data-aviso]').checked, txt = q('[data-aviso-txt]').value.trim();
      if (avisa && !txt) throw new Error('Escribí el aviso o destildalo.');
      const a = q('[data-audio]'), seg = audio.seg || Math.round(a.duration) || null; a.pause();
      try {
        // El aviso va primero y una sola vez: si después falla el audio, al reintentar no se repite.
        if (avisa && !avisado) { await N().mandarA(jid, { texto: txt }); avisado = true; }
        await N().mandarA(jid, { texto: '', archivo: { nombre: N().nombreNota(audio.blob.type), mime: audio.blob.type, base64: await N().aBase64(audio.blob), nota_voz: true, seg }, audio_propuesta: { id: borrador.id, origen: audio.origen, aviso: avisado } });
      } catch (x) {
        throw new Error((x.datos && x.datos.dudoso) || !x.status ? `${x.message}. Mirá el chat antes de repetir: puede haber salido.` : `No se mandó: ${x.message}`);
      }
      sacarAudio(); d.close();
      N().aviso('Nota de voz mandada');
      N().refrescar(jid); N().dejarEscrito(jid, PREGUNTA[borrador.tipo]);
    });

    const salir = () => { if (!ocupado && (!(audio || grab) || confirm('El audio todavía no se mandó y se pierde al cerrar. ¿Cerrar igual?'))) d.close(); };
    q('[data-x]').onclick = salir;
    d.addEventListener('cancel', (e) => { e.preventDefault(); salir(); });
    d.addEventListener('close', () => { abierta = null; if (grab && grab.rec && grab.rec.state === 'recording') grab.rec.stop(); if (audio) URL.revokeObjectURL(audio.url); });
    const vs = q('[data-voces]'); if (vs) vs.onclick = () => voces();
    pintar();
  }

  // ---------- voces del equipo (solo administrador) ----------
  async function voces() {
    const d = ventana('Voces del equipo'), c = d.querySelector('.wau-cuerpo');
    d.querySelector('[data-x]').onclick = () => d.close();
    c.innerHTML = '<p>Cargando…</p>';
    let r; try { r = await N().api('voces'); } catch (e) { c.innerHTML = `<p class="wau-err">${esc(e.message)}</p>`; return; }
    const pintar = (lista) => {
      const vivas = lista.filter((v) => !v.baja_en), bajas = lista.filter((v) => v.baja_en), libres = r.personas.filter((n) => !vivas.some((v) => v.persona === n));
      const una = (v) => `<div class="wau-voz"><b>${esc(v.persona)}</b><small>Permiso de ${esc(v.persona)} del ${esc(v.permiso_fecha)}, registrado por ${esc(v.registrado_por)} el ${esc(v.creada_en.slice(0, 10))}${v.baja_en ? `. Voz borrada el ${esc(v.baja_en.slice(0, 10))}${v.baja_por ? ` por ${esc(v.baja_por)}` : ''}` : ''}</small>
        <details><summary>Ver el permiso</summary><blockquote>${esc(v.permiso_texto)}</blockquote></details>
        ${v.baja_en ? '' : `<div class="wau-acc"><button type="button" class="btn btn-ghost btn-sm" data-pin-de="${v.id}">Cambiar PIN</button><button type="button" class="btn btn-ghost btn-sm" data-baja="${v.id}">Borrar la voz</button></div>`}</div>`;
      c.innerHTML = `${r.hay_clave ? '' : '<p class="wau-ojo">Falta la clave de ElevenLabs. Se carga en Cloudflare Pages como secreto ELEVENLABS_API_KEY y después hay que volver a publicar.</p>'}
        <section>${vivas.length ? vivas.map(una).join('') : '<p class="wau-nota">Todavía no hay voces cargadas.</p>'}</section>
        <form style="display:grid;gap:12px"><h4 style="margin:0">Cargar una voz</h4>
          <label>De quién es${libres.length ? `<select name="persona" required><option value="">Elegí</option>${libres.map((n) => `<option>${esc(n)}</option>`).join('')}</select>` : '<input name="persona" maxlength="40" required>'}</label>
          <label>Fecha en que dio el permiso<input type="date" name="permiso_fecha" required></label>
          <label>El permiso, tal como lo escribió<textarea name="permiso_texto" rows="4" required placeholder="Autorizo a Luna Llena Travel a clonar mi voz con ElevenLabs para mandar audios a clientes. Puedo pedir que la borren cuando quiera."></textarea></label>
          <label>Audio con su voz: 1 a 2 minutos, sin ruido ni otra gente<input type="file" name="archivo" accept="audio/*" required></label>
          <label>PIN de 4 a 8 números, que solo sepa esa persona<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="new-password" required></label>
          <label class="wau-check"><input type="checkbox" required><span>Tengo guardado el permiso escrito por esa persona</span></label>
          <div class="wau-acc"><button class="btn btn-primary" ${r.hay_clave ? '' : 'disabled'}>Cargar la voz</button></div></form>
        <p class="wau-err" role="alert"></p>
        ${bajas.length ? `<details><summary>Voces borradas (${bajas.length})</summary>${bajas.map(una).join('')}</details>` : ''}`;
      const err = (t) => { c.querySelector('.wau-err').textContent = t; };
      const hacer = async (b, body) => { b.disabled = true; try { pintar((await N().api('voces', { body })).voces); N().aviso('Listo'); } catch (e) { b.disabled = false; err(e.message); } };
      c.querySelectorAll('[data-baja]').forEach((b) => { b.onclick = () => { if (confirm('Se borra la voz en ElevenLabs y no se puede recuperar. El registro del permiso queda. ¿Borrar?')) hacer(b, { accion: 'baja', id: b.dataset.baja }); }; });
      c.querySelectorAll('[data-pin-de]').forEach((b) => { b.onclick = () => { const pin = prompt('PIN nuevo, de 4 a 8 números:'); if (pin) hacer(b, { accion: 'pin', id: b.dataset.pinDe, pin: pin.trim() }); }; });
      c.querySelector('form').onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(e.target), b = e.target.querySelector('.btn-primary'); b.disabled = true; b.textContent = 'Cargando…'; err('');
        try {
          const x = await fetch('/api/waweb/voces', { method: 'POST', headers: { 'x-crm-token': localStorage.getItem('crm_token') || '', 'x-crm-usuario': encodeURIComponent(N().usuario()) }, body: f });
          const j = await x.json().catch(() => ({}));
          if (!x.ok) throw new Error(j.error || 'No se pudo cargar (' + x.status + ')');
          pintar(j.voces); N().aviso('Voz cargada');
        } catch (x) { b.disabled = false; b.textContent = 'Cargar la voz'; err(x.message); }
      };
    };
    pintar(r.voces);
  }

  window.waAudio = { abrir, voces };
})();
