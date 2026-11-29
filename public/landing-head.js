// до отрисовки: включаем анимации и уводим старые ссылки #/… в приложение
document.documentElement.classList.replace('no-js', 'js');
if (/^#\//.test(location.hash)) location.replace('/app' + location.hash);
