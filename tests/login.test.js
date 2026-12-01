// Вход по логину (без e-mail): регистрация, вход, приглашение, создание админом, профиль, «Забыли пароль?».
// Запуск: node tests/login.test.js http://localhost:3000
const { client, ok, finish, rnd: R } = require('./lib');
const rnd = R();
(async () => {
  const login = `Atu.Admin${rnd}`, pw = 'Admin2026x';
  const a = client();
  const r = await a.post('/register', { kind: 'company', company: 'Login Co ' + rnd, industry: 'horeca', full_name: 'Админ', email: login, password: pw });
  ok('register company with username', r.status === 200);
  ok('stored lowercase', (await a.get('/me')).data.user?.email === login.toLowerCase());
  ok('login by username (any case)', (await client().post('/login', { email: login.toUpperCase(), password: pw })).status === 200);
  ok('wrong password message says login', /логин/.test((await client().post('/login', { email: login, password: 'nope12345' })).data.error));
  ok('duplicate username rejected', /занят/.test((await client().post('/register', { kind: 'personal', full_name: 'Тест', email: login, password: pw })).data.error));
  for (const bad of ['ab', 'a b c', 'x/y', '.start', 'a'.repeat(41)])
    ok('bad username ' + JSON.stringify(bad), (await client().post('/register', { kind: 'personal', full_name: 'Тест', email: bad, password: pw })).status === 400);
  ok('cyrillic username ok', (await client().post('/register', { kind: 'personal', full_name: 'Ерлан', email: `ерлан.повар${rnd}`, password: pw })).status === 200);
  ok('phone as login ok', (await client().post('/register', { kind: 'personal', full_name: 'Тел', email: `+7701${rnd.slice(0, 7).replace(/\D/g, '1')}${Date.now() % 1000}`, password: pw })).status === 200);
  ok('email still works', (await client().post('/register', { kind: 'personal', full_name: 'Почта', email: `mail${rnd}@example.com`, password: pw })).status === 200);

  // приглашение
  const inv = (await a.post('/invites', { role: 'reviewer', max_uses: 2, days: 7 })).data;
  const j = client();
  ok('join with username', (await j.post('/join', { code: inv.code, full_name: 'Эколог', email: `eco${rnd}`, password: pw })).status === 200);
  ok('joined user logs in', (await client().post('/login', { email: `eco${rnd}`, password: pw })).status === 200);

  // админ создаёт пользователя по логину
  const cu = await a.post('/users', { full_name: 'Повар', email: `povar${rnd}`, password: pw, role: 'reviewer' });
  ok('admin creates user with username', cu.status === 200);
  ok('admin rejects bad username', (await a.post('/users', { full_name: 'Повар', email: 'x y', password: pw, role: 'reviewer' })).status === 400);

  // профиль: сменить логин
  ok('profile: change login', (await j.put('/me/profile', { full_name: 'Эколог', email: `eco2${rnd}` })).status === 200);
  ok('login with new username', (await client().post('/login', { email: `eco2${rnd}`, password: pw })).status === 200);

  // «Забыли пароль?» для логина без @ — без письма, тот же ответ
  const fg = await client().post('/password/forgot', { email: login });
  ok('forgot for username: ok, no mail', fg.status === 200 && fg.data.ok);
  finish();
})().catch((e) => { console.error(e); process.exit(2); });
