// Загрузка до приложения: SDK Telegram — только внутри мини-приложения (?tg=1), чтобы обычный сайт не зависел от telegram.org
if (/[?&]tg=1/.test(location.search)) document.write('<script src="https://telegram.org/js/telegram-web-app.js"><\/script>');
