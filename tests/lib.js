// Общие помощники для сквозных тестов API. Запуск: node tests/<файл>.js http://localhost:3000
const BASE = process.argv[2] || process.env.TEST_BASE || 'http://localhost:3000';
function client() {
  let cookie = '';
  const call = async (method, path, body) => {
    const r = await fetch(BASE + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, data: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), ct };
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b), del: (p) => call('DELETE', p) };
}
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'PASS' : 'FAIL', name, extra]);
function finish() {
  const fails = results.filter((r) => r[0] === 'FAIL');
  for (const r of results) if (r[0] === 'FAIL' || process.env.VERBOSE) console.log(r.join(' | '));
  console.log(`${results.length - fails.length}/${results.length} passed`);
  process.exit(fails.length ? 1 : 0);
}
const rnd = () => Math.random().toString(36).slice(2, 8);
const today = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = { BASE, client, ok, finish, rnd, today, wait };
