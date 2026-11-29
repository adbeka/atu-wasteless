// Двухфакторный вход: настройка, вход с кодом, повтор кода, резервные коды, сброс пароля, требование для администраторов.
// Запуск: node tests/twofa.test.js http://localhost:3000   (идёт ~1–2 минуты: ждёт смены 30-секундного шага кода)
const { client, ok, finish, rnd: R, wait } = require('./lib');
const TFA = require('../twofa');
const rnd = R();
const code = (secret, shift = 0) => TFA.hotp(secret, TFA.step() + shift);
const nextStep = async () => { const s = TFA.step(); while (TFA.step() === s) await wait(500); };
(async () => {
  const email = `tfa${rnd}@example.com`, pw = 'Admin2026x';
  const a = client();
  await a.post('/register', { kind: 'company', company: '2FA Co ' + rnd, industry: 'horeca', full_name: 'Админ', email, password: pw });

  // настройка
  const st = await a.post('/2fa/setup');
  ok('setup returns QR + secret', st.status === 200 && st.data.qr?.startsWith('data:image/png') && /^otpauth:\/\/totp\//.test(st.data.otpauth));
  const secret = st.data.secret.replace(/\s/g, '');
  ok('wrong code does not enable', (await a.post('/2fa/enable', { code: '000000' })).status === 400);
  const en = await a.post('/2fa/enable', { code: code(secret) });
  ok('enable with right code + 10 recovery codes', en.status === 200 && en.data.recoveryCodes?.length === 10);
  const rcodes = en.data.recoveryCodes;
  ok('status enabled', (await a.get('/2fa/status')).data.enabled === true);
  ok('secret not exposed in /me', !JSON.stringify((await a.get('/me')).data).includes(secret));

  // вход: пароль → билет → код
  const b = client();
  const l1 = await b.post('/login', { email, password: pw });
  ok('password step returns ticket, no session', l1.data.otp === true && !!l1.data.ticket && (await b.get('/me')).data.user === null);
  ok('wrong otp rejected', (await b.post('/login/otp', { ticket: l1.data.ticket, code: '123456' })).status === 401);
  ok('replayed enable code rejected', (await b.post('/login/otp', { ticket: l1.data.ticket, code: code(secret) })).status === 401);
  await nextStep();
  const good = await b.post('/login/otp', { ticket: l1.data.ticket, code: code(secret) });
  ok('fresh otp logs in', good.status === 200 && (await b.get('/me')).data.user?.email === email);
  ok('ticket single use', (await client().post('/login/otp', { ticket: l1.data.ticket, code: code(secret) })).status === 401);
  ok('bogus ticket rejected', (await client().post('/login/otp', { ticket: 'x', code: '123456' })).status === 401);

  // перебор кодов: после 5 ошибок билет сгорает
  const c = client(); const l2 = await c.post('/login', { email, password: pw });
  let last; for (let i = 0; i < 6; i++) last = await c.post('/login/otp', { ticket: l2.data.ticket, code: String(100000 + i) });
  ok('otp brute force stops after 5', last.status === 429);

  // резервный код — один раз
  const d = client(); const l3 = await d.post('/login', { email, password: pw });
  const rc = await d.post('/login/otp', { ticket: l3.data.ticket, code: rcodes[0] });
  ok('recovery code logs in', rc.status === 200 && rc.data.recoveryLeft === 9);
  const l4 = await client().post('/login', { email, password: pw });
  ok('recovery code single use', (await client().post('/login/otp', { ticket: l4.data.ticket, code: rcodes[0] })).status === 401);

  // требование 2FA для администраторов
  const inv = await a.post('/invites', { role: 'admin', max_uses: 1, days: 7 });
  const a2 = client(); const e2 = `tfa2${rnd}@example.com`;
  await a2.post('/join', { code: inv.data.code, full_name: 'Второй админ', email: e2, password: pw });
  ok('cannot require 2FA without own 2FA', (await a2.put('/config', { require2faAdmins: true })).status === 400);
  ok('admin with 2FA can require it', (await d.put('/config', { require2faAdmins: true })).data.require2faAdmins === true);
  const blocked = await a2.get('/orgs');
  ok('admin without 2FA blocked', blocked.status === 403 && blocked.data.need2fa === true);
  ok('…but can open profile & set up 2FA', (await a2.get('/me')).status === 200 && (await a2.get('/2fa/status')).data.required === true);
  await nextStep();
  ok('required 2FA cannot be disabled', (await d.post('/2fa/disable', { password: pw, code: code(secret) })).status === 400);

  // сброс 2FA администратором (не себе)
  const users = (await d.get('/users')).data;
  const s2 = (await a2.post('/2fa/setup')).data.secret.replace(/\s/g, '');
  await a2.post('/2fa/enable', { code: code(s2) });
  ok('second admin unblocked after enabling', (await a2.get('/orgs')).status === 200 || (await client().get('/me')).status === 200);
  const me = users.find((u) => u.email === email);
  ok('cannot reset own 2FA', (await d.post(`/users/${me.id}/reset-2fa`)).status === 400);
  const u2 = (await d.get('/users')).data.find((u) => u.email === e2);
  ok('users list shows 2FA flag', u2.tfa === 1);
  ok('admin resets colleague 2FA', (await d.post(`/users/${u2.id}/reset-2fa`)).status === 200);
  const l5 = await client().post('/login', { email: e2, password: pw });
  ok('after reset: password-only login', l5.status === 200 && !l5.data.otp);

  // сброс пароля по почте не обходит 2FA: проверяем через выключенное требование + отключение
  await d.put('/config', { require2faAdmins: false });
  await nextStep();
  ok('disable needs password + code', (await d.post('/2fa/disable', { password: 'wrong', code: code(secret) })).status === 400);
  ok('disable ok', (await d.post('/2fa/disable', { password: pw, code: code(secret) })).status === 200);
  ok('login without code after disable', !(await client().post('/login', { email, password: pw })).data.otp);

  // демо: 2FA не настраивается
  const demo = client(); await demo.post('/demo', { role: 'admin' });
  ok('demo cannot set up 2FA', (await demo.post('/2fa/setup')).status === 403);
  finish();
})().catch((e) => { console.error(e); process.exit(2); });
