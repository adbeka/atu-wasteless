// лендинг: навигация, наклон карточки, появление блоков, живой список
(function () {
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // навигация: после 40px прокрутки бренд и кнопки собираются в пилюлю
  var hdr = document.getElementById('hdr');
  var pill = hdr.querySelector('.nav-pill');
  function spread() { var w = innerWidth; pill.style.setProperty('--spread', w >= 960 ? Math.max(0, (w - 940) / 2 - 24) + 'px' : '0px'); }
  function onScroll() { hdr.classList.toggle('is-scrolled', scrollY > 40); tilt(); }
  // карточка продукта выпрямляется при прокрутке
  var card = document.getElementById('tilt');
  function tilt() {
    if (reduce) return;
    var r = card.getBoundingClientRect(); var p = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight * 0.9)));
    card.style.setProperty('--rx', (20 * (1 - p)).toFixed(2) + 'deg');
  }
  spread(); onScroll();
  addEventListener('resize', spread); addEventListener('scroll', function () { requestAnimationFrame(onScroll); }, { passive: true });
  // появление блоков (контент виден и без скрипта)
  var rv = [].slice.call(document.querySelectorAll('.rv'));
  if (!('IntersectionObserver' in window) || reduce) rv.forEach(function (e) { e.classList.add('in'); });
  else {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); if (e.target.querySelector('[data-count]') || e.target.dataset.count) count(e.target); } }); }, { rootMargin: '0px 0px -6%' });
    rv.forEach(function (e) { io.observe(e); });
    function net() { rv.forEach(function (e) { var r = e.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) e.classList.add('in'); }); }
    addEventListener('load', net); setTimeout(net, 1200);
  }
  // счётчики «набегают» один раз
  function count(root) {
    root.querySelectorAll('[data-count]').forEach(function (el) {
      if (el.dataset.done || reduce) return; el.dataset.done = 1;
      var to = +el.dataset.count, small = el.querySelector('small'), t0 = performance.now();
      function f(t) { var k = Math.min(1, (t - t0) / 1400), v = Math.round(to * (1 - Math.pow(1 - k, 3)));
        el.firstChild.nodeValue = v.toLocaleString('ru-RU'); if (k < 1) requestAnimationFrame(f); }
      if (el.firstChild && el.firstChild.nodeType === 3) requestAnimationFrame(f);
      if (small) el.appendChild(small);
    });
  }
  // живой список: новая запись каждые 4,2 с, пока карточка на экране и вкладка видима
  var FEED = [['a2', 'ИН', 'Пищевые отходы из зала', 'inn · Telegram', 'tbo', 'ТБО', '14,2 кг'], ['a4', 'КЦ', 'Картонная тара', 'canella · весы', 'ok', 'вторсырьё', '1,8 кг'],
    ['a1', 'ИС', 'Очистки овощей', 'iskander · фраза', 'ac', 'компост', '17,9 кг'], ['a5', 'ТП', 'Мясные кости', 'tpp · форма', 'ac', 'биогаз', '2,6 кг'], ['a3', 'ИН', 'Обрезки мясопродуктов', 'inn · весы', 'tbo', 'ТБО', '3,1 кг']];
  var rows = document.getElementById('rows'), cnt = document.getElementById('cnt'), cnt2 = document.getElementById('cnt2'), n = 47, i = 0, visible = true;
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; }).observe(card);
  if (!reduce) setInterval(function () {
    if (!visible || document.hidden) return;
    var f = FEED[i++ % FEED.length], now = new Date(), tm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    var d = document.createElement('div'); d.className = 'row new';
    d.innerHTML = '<span class="av ' + f[0] + '">' + f[1] + '</span><span class="t"><b>' + f[2] + '</b><small>' + f[3] + ' · ' + tm + '</small></span><span class="tag ' + f[4] + ' m-hide">' + f[5] + '</span><span class="kg">' + f[6] + '</span>';
    rows.querySelector('.sel') && rows.querySelector('.sel').classList.remove('sel');
    rows.insertBefore(d, rows.firstChild); if (rows.children.length > 8) rows.removeChild(rows.lastChild);
    n++; cnt.textContent = n + ' записей'; cnt2.textContent = n;
  }, 4200);
})();
