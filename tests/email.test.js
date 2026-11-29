// Проверка e-mail при регистрации: формат, опечатки, служебные домены, DNS. Без сервера.
// Запуск: node tests/email.test.js   (DNS-часть требует интернет)
const E = require('../emailcheck');
let pass = 0, failN = 0;
const ok = (n, c) => { c ? pass++ : (failN++, console.log('FAIL', n)); };
(async () => {
  const f = (m) => E.formatError(E.normalize(m));
  ok('valid', f('ivan.petrov+wl@atu.edu.kz') === null);
  ok('trim + lower', E.normalize('  Ivan@Gmail.COM ') === 'ivan@gmail.com');
  for (const m of ['a@b..com', 'a..b@mail.ru', '.a@mail.ru', 'a b@mail.ru', '<x>@mail.ru', 'a@mail.r', 'a@-x.com', 'a@b@c.com', 'noat.ru', '@mail.ru'])
    ok('bad format ' + m, f(m) === 'Укажите корректный e-mail');
  ok('cyrillic', /латиницей/.test(f('иван@mail.ru')));
  ok('too long', /длинный/.test(f('a'.repeat(250) + '@mail.ru')));
  ok('reserved tg', /нельзя/.test(f('tg1@telegram.wasteless')));
  ok('reserved demo', /нельзя/.test(f('x@wasteless.demo')));
  for (const [m, s] of [['ivan@gmial.com', 'gmail.com'], ['ivan@gmail.co', 'gmail.com'], ['ivan@mial.ru', 'mail.ru'], ['ivan@outlok.com', 'outlook.com']])
    ok('typo ' + m, f(m)?.includes('@' + s));
  for (const m of ['ivan@mail.kz', 'ivan@yandex.kz', 'ivan@email.ru', 'ivan@bk.ru']) ok('not a typo ' + m, f(m) === null);
  if (process.env.EMAIL_DNS_CHECK !== '0') {
    ok('dns gmail ok', (await E.emailError('ivan@gmail.com')) === null);
    ok('dns missing domain', /не принимает/.test(await E.emailError(`x@no-such-wl-${Date.now()}.kz`)));
    ok('dns null MX (example.com)', /не принимает/.test(await E.emailError('x@example.com')));
  }
  console.log(`email: ${pass} passed, ${failN} failed`);
  process.exit(failN ? 1 : 0);
})();
