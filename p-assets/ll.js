/* Motor de la propuesta Luna Llena Travel: barra de progreso del viaje, animaciones y reseñas. */
(function () {
  document.documentElement.classList.add('js');
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Entrada suave de cada bloque
  var rv = $$('.rv');
  if ('IntersectionObserver' in window && !reduce) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    rv.forEach(function (el) { io.observe(el); });
  } else rv.forEach(function (el) { el.classList.add('in'); });

  // Barra de arriba: en qué día del viaje estás. Línea vertical al costado de los días (como la web): se llena al bajar
  // y pinta el círculo de cada día y el punto de cada horario del cronograma.
  var bar = $('#pbar'), where = $('#pbar-where'), bottom = $('#bottom');
  var days = $$('[data-day]');
  var total = days.length;
  var cover = $('.cover');
  var flow = $('.flow'), linea = $('.flow__linea'), relleno = linea ? $('i', linea) : null;
  var puntos = $$('.flow [data-day], .flow .tl__i');
  var CENTRO = 32;   // del borde de arriba de un día o de un horario al centro de su punto
  var geo = [], pgeo = [], lin = null;
  function medir() {
    var y = window.pageYOffset;
    geo = days.map(function (d) { var r = d.getBoundingClientRect(); return { top: r.top + y, bottom: r.bottom + y, el: d }; });
    pgeo = puntos.map(function (p) { return { top: p.getBoundingClientRect().top + y + CENTRO, el: p }; });
    lin = null;
    if (!flow || !linea || !geo.length) return;
    var base = flow.getBoundingClientRect().top + y;
    var a = geo[0].top + CENTRO, b = geo[geo.length - 1].bottom;
    linea.style.top = (a - base) + 'px'; linea.style.height = Math.max(0, b - a) + 'px';
    lin = { a: a, b: b };
  }
  function pintar() {
    var y = window.pageYOffset, h = window.innerHeight;
    var pasoPortada = cover ? cover.offsetHeight * 0.6 : 300;
    if (bar) bar.classList.toggle('on', y > pasoPortada);
    if (bottom) bottom.classList.toggle('on', y > pasoPortada);
    if (!geo.length) return;
    var ref = y + h * 0.45;
    var ini = geo[0].top, fin = geo[geo.length - 1].bottom;
    if (lin && relleno) relleno.style.height = Math.min(lin.b - lin.a, Math.max(0, ref - lin.a)).toFixed(1) + 'px';
    pgeo.forEach(function (p) { p.el.classList.toggle('on', p.top <= ref); });
    var actual = -1;
    for (var i = 0; i < geo.length; i++) if (geo[i].top <= ref) actual = i;
    if (actual < 0) { where.innerHTML = 'Tu viaje <b>empieza aquí</b>'; return; }
    var d = geo[actual].el;
    var after = ref > fin;
    where.innerHTML = after
      ? 'Viaje completo · <b>tu inversión</b>'
      : 'Día <b>' + d.getAttribute('data-day') + '</b> de ' + total + ' · ' + d.getAttribute('data-place');
  }
  var ticking = false;
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(function () { pintar(); ticking = false; }); } }, { passive: true });
  window.addEventListener('resize', function () { medir(); pintar(); });
  window.addEventListener('load', function () { medir(); pintar(); setTimeout(function () { medir(); pintar(); }, 1200); });
  medir(); pintar();

  // Listas desplegables de cada día: al abrir o cerrar cambia el alto, así que se vuelve a medir. Al imprimir van todas abiertas.
  var dsp = $$('details.dsp');
  dsp.forEach(function (x) { x.addEventListener('toggle', function () { medir(); pintar(); }); });
  window.addEventListener('beforeprint', function () { dsp.forEach(function (x) { x.open = true; }); });

  // Mapa del recorrido: el número del mapa y su fila de la lista van juntos; una sola fila abierta a la vez.
  var filas = $$('.pa'), marcas = $$('.mp__p');
  function marcar() {
    var ab = filas.filter(function (f) { return f.open; })[0], id = ab && ab.getAttribute('data-parada');
    marcas.forEach(function (m) { m.classList.toggle('on', m.getAttribute('data-parada') === id); });
  }
  filas.forEach(function (f) {
    f.addEventListener('toggle', function () {
      if (f.open) filas.forEach(function (o) { if (o !== f) o.open = false; });
      marcar(); medir(); pintar();
    });
  });
  marcas.forEach(function (m) {
    m.addEventListener('click', function () {
      var f = filas.filter(function (x) { return x.getAttribute('data-parada') === m.getAttribute('data-parada'); })[0];
      if (f) f.open = true;
    });
  });
  marcar();

  // Documentos de la agencia: la foto se agranda al tocarla (sin JS, el link abre la imagen).
  $$('[data-lb]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      var lb = document.createElement('div'), img = document.createElement('img'), x = document.createElement('button');
      lb.className = 'lb'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true');
      img.src = a.getAttribute('href'); img.alt = ($('img', a) || {}).alt || '';
      x.type = 'button'; x.setAttribute('aria-label', 'Cerrar'); x.textContent = '×';
      lb.appendChild(img); lb.appendChild(x); document.body.appendChild(lb);
      function cerrar() { if (lb.parentNode) lb.parentNode.removeChild(lb); document.removeEventListener('keydown', tecla); a.focus(); }
      function tecla(ev) { if (ev.key === 'Escape') cerrar(); }
      lb.addEventListener('click', cerrar); document.addEventListener('keydown', tecla); x.focus();
    });
  });

  // Reseñas rotativas
  var rs = $$('.resena'), dots = $$('.dots button'), cur = 0, timer;
  function ver(i) {
    cur = i;
    rs.forEach(function (r, k) { r.classList.toggle('on', k === i); r.setAttribute('aria-hidden', k !== i); });
    dots.forEach(function (d, k) { d.classList.toggle('on', k === i); });
  }
  dots.forEach(function (d, k) { d.addEventListener('click', function () { ver(k); clearInterval(timer); }); });
  if (rs.length > 1 && !reduce) timer = setInterval(function () { ver((cur + 1) % rs.length); }, 8000);
})();
