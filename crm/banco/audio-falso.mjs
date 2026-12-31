// Para el banco: contesta a Claude y a ElevenLabs con respuestas de prueba, sin salir a internet ni gastar.
// Uso: node --import ./crm/banco/audio-falso.mjs crm/banco/servidor.mjs     (con ANTHROPIC_API_KEY y ELEVENLABS_API_KEY de mentira)
const real = globalThis.fetch;
// Un tono de 2 s (WAV: el navegador lo reproduce igual que un MP3).
function wav(seg) {
  const sr = 8000, n = sr * seg, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 10) * 3000), 44 + i * 2);
  return b;
}
const TEXTO = `Hola Ana, ya está tu viaje y te lo cuento rápido. Me dijiste que la Montaña de Colores la tienes pendiente hace años, así que la puse casi al final. Es lo más alto del viaje, y para ese momento ya llevan varios días acostumbrándose a la altura. Empiezan en Cusco con la ciudad y el Valle Sagrado, y de ahí siguen en tren a Machu Picchu. Después vuelven a Cusco para la montaña, y al otro día salen al aeropuerto. Queda en {PRECIO}, con los hoteles, los trenes, las entradas, los traslados y los tours con guía. Lo puse con hotel confort. Si prefieres otro, me dices y lo cambio.`;
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(typeof u === 'string' ? u : u.url || u);
  if (url.host === 'api.anthropic.com') {
    const hay = /la tengo pendiente hace años/.test(String(o.body));
    const d = { citas: hay ? ['la tengo pendiente hace años'] : [], texto: hay ? TEXTO : TEXTO.replace('Me dijiste que la Montaña de Colores la tienes pendiente hace años, así que la puse casi al final. Es', 'La Montaña de Colores la puse casi al final, porque es'),
      puntos: [{ titulo: 'Lo suyo', decir: 'La Montaña de Colores va casi al final, por la altura' }, { titulo: 'El recorrido', decir: 'Cusco, Valle Sagrado, Machu Picchu y la montaña' }, { titulo: 'El precio', decir: 'Queda en {PRECIO}' }] };
    return Response.json({ model: 'falso', content: [{ type: 'text', text: JSON.stringify(d) }], usage: { input_tokens: 10, output_tokens: 10 } });
  }
  if (url.host === 'api.elevenlabs.io') {
    if (url.pathname === '/v1/voices/add') return Response.json({ voice_id: 'voz-falsa', requires_verification: false });
    if (url.pathname.startsWith('/v1/text-to-speech/')) return new Response(wav(2), { headers: { 'content-type': 'audio/mpeg' } });
    return Response.json({ status: 'ok' });
  }
  return real(u, o);
};
