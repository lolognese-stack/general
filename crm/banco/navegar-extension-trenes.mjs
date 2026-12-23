// Prueba en navegador de la extensión de trenes (crm/extension-perurail) junto con el cotizador.
// Uso: node crm/banco/navegar-extension-trenes.mjs <carpeta-de-capturas>
// No entra a PeruRail, que rechaza los navegadores automáticos: usa una página de mentira con los mismos campos
// (ids, calendario y listas que cargan tarde). Si PeruRail cambia su web, esta prueba no se entera: probar a mano.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { IDA_OLLANTA } from '../fixtures/perurail-trenes.mjs';

const salida = process.argv[2] || '.';
const panel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puppeteer = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'))('puppeteer-core');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const H = { 'x-crm-token': 'tok-admin', 'content-type': 'application/json' };

// ---------- PeruRail de mentira ----------
const FORM = `<!doctype html><meta charset="utf-8"><title>Búsqueda de Trenes</title><body style="font:16px sans-serif;height:1500px"><select id="ddlang"><option value="es-PE">Español</option></select>
<form id="frmBuscaTren" action="/Reservas/Trenes"><label id="lblOneWay">Solo ida</label><select id="Filtros_Ida_Origen"><option value="1">Ciudad de Cusco</option><option value="2">Ollantaytambo</option></select>
<select id="Filtros_Ida_Destino"><option value="">[Seleccionar]</option><option value="9">Puno</option></select><input id="Filtros_Ida_Fecha" name="f" readonly value="01/01/2026"><input type="hidden" id="hdndatanumeropax" name="p" value="2-0-0">
<div id="datanropasajeros">Pasajeros</div><input id="Filtros_Adultos_Total"><input id="Filtros_Ninno_Total"><input id="Filtros_Infante_SinAsiento_Total"><a id="btnpasajeros">Aplicar</a><button id="btnSiguiente">BUSCAR</button></form>
<script>
const $ = (s) => document.querySelector(s), f = $('#Filtros_Ida_Fecha'), N = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SETIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
let ym = 2026 * 12, tope = 1e9;
$('#Filtros_Ida_Origen').onchange = () => setTimeout(() => { $('#Filtros_Ida_Destino').innerHTML = '<option value="">[Seleccionar]</option><option value="9">Puno</option><option value="6">MachuPicchu</option>'; $('#Filtros_Ida_Destino').value = '9'; }, 600);
// Al elegir el destino la página arma el calendario de nuevo y pisa la fecha, tarde.
$('#Filtros_Ida_Destino').onchange = () => setTimeout(() => { f.value = '01/01/2026'; }, 1900);
function dibujar() { let c = $('.datepicker'); if (!c) { c = document.createElement('div'); c.className = 'datepicker'; document.body.append(c); }
  const a = Math.floor(ym / 12), m = ym % 12, n = new Date(a, m + 1, 0).getDate();
  c.innerHTML = '<div class="datepicker-days"><b class="prev">«</b><b class="datepicker-switch">' + N[m] + ' ' + a + '</b><b class="next">»</b><table><tr><td class="old day">28</td>' + Array.from({ length: n }, (_, i) => '<td class="day">' + (i + 1) + '</td>').join('') + '<td class="new day">1</td></tr></table></div>';
  c.querySelector('.prev').onclick = () => { ym--; dibujar(); }; c.querySelector('.next').onclick = () => { ym++; dibujar(); };
  c.querySelectorAll('.day').forEach((d) => { d.onclick = () => { f.value = (d.className === 'day' ? d.textContent : '99').padStart(2, '0') + '/' + String(m + 1).padStart(2, '0') + '/' + a; c.remove(); }; }); }
f.addEventListener('focus', dibujar);
$('#btnpasajeros').onclick = () => { $('#hdndatanumeropax').value = ['Adultos', 'Ninno', 'Infante_SinAsiento'].map((x) => $('#Filtros_' + x + '_Total').value).join('-'); };
</script>`;
let lista = '', modo = 'bien', visitas = 0;
const falso = http.createServer((q, r) => {
  r.setHeader('content-type', 'text/html; charset=utf-8');
  if (q.url === '/') { visitas++; r.end(modo === 'negado' ? '<title>Access Denied</title>Access Denied' : FORM); return; }
  // Los trenes aparecen un rato después que la página, como en la web real.
  if (q.url.startsWith('/Reservas/Trenes')) { r.end(`<!doctype html><meta charset="utf-8"><title>Trenes</title><pre id="x">Cargando...</pre><script>setTimeout(() => { document.querySelector('#x').textContent = ${JSON.stringify(lista)}; }, 1200)</script>`); return; }
  r.statusCode = 404; r.end();
});
await new Promise((ok) => falso.listen(0, '127.0.0.1', ok));
const web = `http://127.0.0.1:${falso.address().port}/`;

// ---------- cotizador ----------
const puerto = 8900 + Math.floor(Math.random() * 90), base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await pausa(150); } }
const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify({ tipo: 'manual', dia: 2, descripcion: 'Tren Ollantaytambo → Aguas Calientes' }) });
if (!r.ok) throw new Error(await r.text());
const id = (await r.json()).lineas.find((l) => /^Tren Ollanta/.test(l.descripcion)).id;
const linea = async () => (await (await fetch(`${base}/api/ct/cotizaciones/1`, { headers: H })).json()).lineas.find((l) => l.id === id);
const { fecha, pasajeros } = await linea(), d = new Date(fecha + 'T12:00:00Z');
const dia = `${['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getUTCDay()]} ${fecha.slice(8)} ${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'][d.getUTCMonth()]}`;
lista = IDA_OLLANTA.replace('mié 10 feb - mié 10 feb', `${dia} - ${dia}`);

// La extensión del repo, apuntada a las dos páginas de prueba.
const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-pr-'));
fs.cpSync(path.join(panel, 'crm', 'extension-perurail'), ext, { recursive: true });
const cambiar = (f, fn) => fs.writeFileSync(path.join(ext, f), fn(fs.readFileSync(path.join(ext, f), 'utf8')));
cambiar('manifest.json', (t) => { const m = JSON.parse(t); m.content_scripts.forEach((c) => c.matches.push('http://127.0.0.1/*')); return JSON.stringify(m); });
cambiar('background.js', (t) => { assert.ok(t.includes('https://book.perurail.com/')); return t.replace('https://book.perurail.com/', web); });
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, pipe: true, enableExtensions: [ext] });
const errores = [], p = await navegador.newPage();
await p.setViewport({ width: 1440, height: 1000 });
p.on('pageerror', (e) => errores.push(e.message));
const foto = (pg, n) => pg.screenshot({ path: path.join(salida, `et-${n}.png`) });
const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e, errores); await p.bringToFront(); await foto(p, 'falla'); await navegador.close(); process.exit(1); } };
const texto = () => p.$eval('#ct-dlg', (x) => x.innerText.replace(/\s+/g, ' '));
const abrirDlg = async () => { await p.bringToFront(); await p.waitForSelector(`[data-trenes="${id}"]`, { visible: true, timeout: 15000 }); await p.$eval(`[data-trenes="${id}"]`, (x) => x.click()); await p.waitForSelector('#ct-tr-abrir', { visible: true }); };
const pestana = async () => (await navegador.waitForTarget((t) => t.url() === web, { timeout: 10000 })).page();
const cartel = (pg, re) => pg.waitForFunction((s) => new RegExp(s).test(document.querySelector('#ll-cartel')?.textContent || ''), { timeout: 30000 }, re.source);

await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });
let pr;
await paso('con la extensión: botón para abrir PeruRail, y pegar a mano queda como respaldo', async () => {
  await abrirDlg(); assert.match(await texto(), /Tocá Buscar allá.*Pegar la lista a mano/); assert.equal(visitas, 0, 'abrió PeruRail sin que se lo pidan'); await foto(p, '1-ventana');
});
await paso('completa el formulario aunque la página lo pise tarde, y no toca Buscar', async () => {
  await p.click('#ct-tr-abrir'); pr = await pestana(); await cartel(pr, /Datos cargados/);
  assert.deepEqual(await pr.evaluate(() => [document.querySelector('#Filtros_Ida_Origen').selectedOptions[0].text, document.querySelector('#Filtros_Ida_Destino').selectedOptions[0].text, document.querySelector('#Filtros_Ida_Fecha').value, document.querySelector('#hdndatanumeropax').value.split('-').reduce((a, b) => a + Number(b), 0)]),
    ['Ollantaytambo', 'MachuPicchu', fecha.split('-').reverse().join('/'), pasajeros]);
  await foto(pr, '2-perurail'); await pausa(1500); assert.equal(pr.url(), web);
});
await paso('la persona tarda más de 30 segundos en buscar: la búsqueda sigue viva', () => pausa(33000));
await paso('Buscar: la lista llega al cotizador, se cierra PeruRail y vuelve el CRM', async () => {
  await pr.click('#btnSiguiente'); await p.waitForSelector('dialog[open] [data-tr]', { timeout: 20000 });
  assert.equal((await p.$$('dialog[open] .vu-fila')).length, 4); await pausa(300); assert.ok(pr.isClosed()); await foto(p, '3-lista');
});
await paso('elegir carga el tren', async () => {
  await p.click('dialog[open] [data-tr="1"]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal((await linea()).descripcion, 'Tren Ollantaytambo → Aguas Calientes (PeruRail Expedition 83)');
});
await paso('cerrar la pestaña de PeruRail se avisa', async () => {
  await abrirDlg(); await p.click('#ct-tr-abrir'); pr = await pestana(); await cartel(pr, /./); await pr.close();
  await p.waitForSelector('dialog[open] .mp-err'); assert.match(await texto(), /Se cerró la pestaña/);
});
await paso('si PeruRail no deja entrar, lo dice y no insiste', async () => {
  modo = 'negado'; const antes = visitas; await p.click('#ct-tr-abrir');
  await p.waitForFunction(() => /no dejó abrir/.test(document.querySelector('#ct-tr-res').textContent), { timeout: 15000, polling: 200 }); await pausa(2000); assert.equal(visitas, antes + 1);
});
assert.deepEqual(errores, []);
console.log('todo ok');
await navegador.close(); fs.rmSync(ext, { recursive: true, force: true });
process.exit(0);
