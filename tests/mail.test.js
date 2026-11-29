// Почта через SMTP: письма подтверждения, сброса пароля, приглашения и тестовое письмо доходят до SMTP-сервера.
// Запуск: node tests/mock-smtp.js 2525 &   затем сервер с SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_TLS=0 SMTP_USER=bot@test.local SMTP_PASS=x EMAIL_DNS_CHECK=0
//         node tests/mail.test.js http://localhost:3000 2525
const { client, ok, finish, rnd: R, wait } = require('./lib');
const SMTP = Number(process.argv[3] || 2525);
const rnd = R();
const inbox = async () => (await fetch(`http://127.0.0.1:${SMTP + 1}/`)).json();
// разбираем MIME: части в base64 или quoted-printable → текст
const decode = (raw) => raw.split(/\n--/).map((part) => {
  const [head, ...rest] = part.split('\n\n'); const body = rest.join('\n\n');
  if (/transfer-encoding: base64/i.test(head)) return Buffer.from(body.replace(/\s/g, ''), 'base64').toString('utf8');
  if (/transfer-encoding: quoted-printable/i.test(head)) {
    const bytes = []; const t = body.replace(/=\n/g, '');
    for (let i = 0; i < t.length; i++) { if (t[i] === '=' && /^[0-9A-F]{2}$/.test(t.slice(i + 1, i + 3))) { bytes.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; } else bytes.push(...Buffer.from(t[i])); }
    return Buffer.from(bytes).toString('utf8');
  }
  return body;
}).join('\n');
const mailTo = async (to, re) => { for (let i = 0; i < 20; i++) { const m = (await inbox()).filter((x) => x.to.includes(to) && re.test(decode(x.body))).pop(); if (m) return decode(m.body); await wait(250); } return null; };
(async () => {
  const email = `mail${rnd}@example.com`, pw = 'Admin2026x';
  const a = client();
  ok('register', (await a.post('/register', { kind: 'company', company: 'Mail Co ' + rnd, industry: 'horeca', full_name: 'Админ', email, password: pw })).status === 200);
  const v = await mailTo(email, /verify\?token=/);
  ok('verify mail delivered', !!v);
  const vt = v?.match(/verify\?token=([\w-]+)/)?.[1];
  ok('verify link works', (await client().post('/verify', { token: vt })).status === 200);

  const st = (await a.get('/admin/mail-status')).data;
  ok('status: smtp, sent ≥1, from = SMTP user', st.provider === 'smtp' && st.sent >= 1 && /bot@test\.local/.test(st.from));

  const t = await a.post('/admin/mail-test');
  ok('test mail endpoint', t.status === 200 && t.data.to === email);
  ok('test mail delivered', !!(await mailTo(email, /почта Wasteless работает/)));

  await client().post('/password/forgot', { email });
  const r = await mailTo(email, /reset\?token=/);
  ok('reset mail delivered', !!r);
  const rt = r?.match(/reset\?token=([\w-]+)/)?.[1];
  ok('reset link works', (await client().post('/password/reset', { token: rt, password: 'NewPass2026' })).status === 200);
  ok('login with new password', (await client().post('/login', { email, password: 'NewPass2026' })).status === 200);

  ok('reset closed old sessions', (await a.get('/admin/mail-status')).status === 401);
  await a.post('/login', { email, password: 'NewPass2026' });
  const inv = await a.post('/invites', { role: 'reviewer', email: `boss${rnd}@example.com` });
  if (inv.status !== 200) console.log('invite:', inv.status, inv.data);
  ok('invite mailed', inv.data.mailed === true && !!(await mailTo(`boss${rnd}@example.com`, /join\?code=/)));

  const demo = client(); await demo.post('/demo', { role: 'admin' });
  ok('demo cannot send test mail', (await demo.post('/admin/mail-test')).status >= 400);
  ok('resp cannot see mail status', (await client().get('/admin/mail-status')).status === 401);

  // неверный пароль SMTP — понятная ошибка и статус «не доходят»
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP), SMTP_TLS: '0', SMTP_USER: 'bot@test.local', SMTP_PASS: 'badpass' });
  const M = require('../mailer');
  const err = await M.send({ to: 'x@example.com', subject: 's', text: 't' }).then(() => null, (e) => e.message);
  ok('bad password explained', /пароль приложения/.test(err || ''));
  ok('failure counted', M.info().failed === 1 && !!M.info().lastErrorAt);
  finish();
})().catch((e) => { console.error(e); process.exit(2); });
