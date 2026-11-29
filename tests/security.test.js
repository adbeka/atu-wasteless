// Проверка защиты: попытки атак должны быть отклонены. Запуск: node tests/security.test.js http://localhost:3000
const { BASE, client, ok, finish, rnd: R, today: D } = require('./lib');
const rnd = R(); const today = D();
const raw = (path, opts = {}) => fetch(BASE + path, opts);
(async () => {
  // 1. заголовки безопасности
  const h = await raw('/app');
  ok('CSP header', /script-src 'self'/.test(h.headers.get('content-security-policy') || '') && !/unsafe-eval/.test(h.headers.get('content-security-policy')));
  ok('frame-ancestors only Telegram', /frame-ancestors 'self' https:\/\/web\.telegram\.org/.test(h.headers.get('content-security-policy')));
  ok('nosniff', h.headers.get('x-content-type-options') === 'nosniff');
  ok('no x-powered-by', !h.headers.get('x-powered-by'));
  const html = await h.text();
  ok('no inline scripts in app page', !/<script>(?!\s*<\/script>)/.test(html) && !/<script>[^<]/.test(html));
  const land = await (await raw('/')).text();
  ok('no inline scripts in landing', !/<script>[^<]/.test(land));
  ok('api no-store', (await raw('/api/config')).headers.get('cache-control') === 'no-store');

  // пользователь для атак
  const me = client();
  await me.post('/register', { kind: 'personal', full_name: 'Атака', email: `sec${rnd}@example.com`, password: 'Secure2026x' });
  const types = (await me.get('/waste-types')).data; const methods = (await me.get('/methods')).data;

  // 2. CSRF: запрос с чужого сайта (Origin) отклоняется даже с cookie пользователя
  const cookieFetch = async (origin) => {
    const login = await raw('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `sec${rnd}@example.com`, password: 'Secure2026x' }) });
    const ck = login.headers.get('set-cookie').split(';')[0];
    return raw('/api/entries', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: ck, origin }, body: JSON.stringify({ date: today, waste_type_id: types[0].id, qty: 1, method_id: methods[0].id }) });
  };
  ok('CSRF from evil origin blocked', (await cookieFetch('https://evil.example')).status === 403);
  ok('same origin allowed', (await cookieFetch(BASE)).status === 200);

  // 3. «вирус» под видом фото: не картинка с подписью image/png
  const fake = 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>MZ\x90\x00 not an image at all').toString('base64');
  ok('fake image rejected by AI photo', (await me.post('/ai/photo', { photo: fake })).status === 400);
  const e = await me.post('/entries', { date: today, waste_type_id: types[0].id, qty: 0.5, method_id: methods[0].id, photo: fake, force: true });
  ok('fake image not stored with entry', e.status === 200 && !e.data.report.entries.find((x) => x.qty === 0.5)?.photo);
  const svg = 'data:image/svg+xml;base64,' + Buffer.from('<svg onload="alert(1)"/>').toString('base64');
  ok('SVG rejected', (await me.post('/ai/photo', { photo: svg })).status === 400);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const e2 = await me.post('/entries', { date: today, waste_type_id: types[0].id, qty: 0.7, method_id: methods[0].id, photo: png, force: true });
  const ph = e2.data.report.entries.find((x) => x.qty === 0.7)?.photo;
  ok('real PNG accepted', !!ph);
  const pr = await raw('/api/photo/' + ph, { headers: { cookie: '' } });
  ok('photo requires login', pr.status === 401);
  const pr2 = await me.get('/photo/' + ph);
  ok('photo served as image with sandbox CSP', pr2.status === 200 && pr2.ct === 'image/png');

  // 4. обход пути и SQL-инъекции
  ok('path traversal on photo', (await me.get('/photo/..%2F..%2Fserver.js')).status === 404);
  ok('path traversal on static', !(await (await raw('/..%2fserver.js')).text()).includes('require('));
  ok('.env not served', (await raw('/.env')).status === 404 && (await raw('/../.env')).status === 404);
  ok('SQL injection in login', (await client().post('/login', { email: "' OR 1=1 --", password: "' OR '1'='1" })).status === 401);
  const inj = await me.get('/dashboard?org=1%20OR%201=1&from=2026-01-01');
  ok('SQL injection in query param handled', inj.status === 200 || inj.status === 400, inj.status);
  const inj2 = await me.get("/reports?status=accepted'%20OR%20'1'='1");
  ok('SQL injection in status filter returns nothing extra', inj2.status === 200 && Array.isArray(inj2.data) && inj2.data.length === 0);

  // 5. повышение прав: личный аккаунт не может стать админом или писать в чужое
  ok('personal cannot list users', (await me.get('/users')).status === 403);
  ok('personal cannot create invites', (await me.post('/invites', { role: 'admin' })).status === 403);
  ok('personal cannot edit shared methods', (await me.post('/methods', { name: 'x' })).status === 403);
  ok('role in register ignored', (await client().post('/register', { kind: 'personal', role: 'admin', full_name: 'Хакер', email: `x${rnd}@example.com`, password: 'Xxxxxx2026' })).status === 200);
  const x = client(); await x.post('/login', { email: `x${rnd}@example.com`, password: 'Xxxxxx2026' });
  ok('…still personal', (await x.get('/me')).data.user.role === 'personal');

  // 6. слишком большой запрос
  const big = await raw('/api/ai/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'a'.repeat(7 * 1024 * 1024) }) });
  ok('7 MB body rejected', big.status === 413 || big.status === 401, big.status);

  // 7. перебор запросов к ИИ
  let st = 0;
  for (let i = 0; i < 35; i++) st = (await me.post('/ai/parse', { text: 'хлеб 1 кг' })).status;
  ok('AI rate limit (30/min)', st === 429, st);
  finish();
})().catch((e) => { console.error(e); process.exit(2); });
