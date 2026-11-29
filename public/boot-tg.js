// внутри Telegram: разворачиваем на весь экран и красим шапку в цвет бренда
(function () { var tg = window.Telegram && window.Telegram.WebApp; if (!tg || !tg.initData) return;
  document.documentElement.classList.add('in-tg'); tg.ready(); tg.expand();
  try { tg.setHeaderColor('#15275a'); tg.setBackgroundColor('#f4f6fa'); } catch (e) {}
  // Telegram кладёт служебные параметры в #hash — возвращаем адрес нашего роутера
  if (/tgWebApp/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search + '#/me'); })();
