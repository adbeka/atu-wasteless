// ИИ по фото: подсказка → сохранение → журнал точности; активность объектов.
// Нужна заглушка Anthropic API: сервер запущен с ANTHROPIC_API_KEY=test ANTHROPIC_BASE_URL=http://localhost:4600
// (этот файл сам поднимает заглушку на :4600). Запуск: node tests/ai.test.js http://localhost:3017
const http = require('http');
const { client, ok, finish, rnd: R, today: D } = require('./lib');
const rnd = R(); const today = D();
let mode = 'estimate';
http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b || '{}');
    const text = JSON.stringify(body.messages);
    const ids = [...(/Справочник видов: (\[.*?\])\\n/.exec(text)?.[1]?.matchAll(/\\"id\\":(\d+)/g) || [])].map((m) => +m[1]);
    const isPhoto = /Ты смотришь на фото/.test(body.system || '');
    const items = isPhoto
      ? [{ waste_type_id: ids[0], product_id: null, qty: mode === 'scale' ? 3.15 : 2.5, qty_source: mode, confidence: mode === 'scale' ? 0.92 : 0.55, alternatives: [ids[1], 999999], fragment: 'кости в контейнере' }]
      : [{ waste_type_id: ids[0], product_id: null, qty: 3, fragment: 'фраза' }];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: 'msg_test', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ items, note: 'тест' }) }] }));
  });
}).listen(4600);
const tiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
(async () => {
  const eco = client();
  await eco.post('/register', { kind: 'company', company: 'AI test ' + rnd, industry: 'university', full_name: 'Эколог', email: `ai${rnd}@example.com`, password: 'Aitest2026' });
  await eco.post('/setup/atu');
  const orgs = (await eco.get('/orgs')).data.filter((o) => o.active);
  const tpp = orgs.find((o) => o.short === 'Кафедра ТПП');
  const inv = (await eco.post('/invites', { role: 'resp', org_id: tpp.id, max_uses: 2, days: 30 })).data;
  const lab = client();
  await lab.post('/join', { code: inv.code, full_name: 'Лаборант', email: `lab${rnd}@example.com`, password: 'Lab20266x' });
  const types = (await lab.get('/waste-types')).data;
  const methods = (await lab.get('/methods')).data;

  // 1. фото без табло: оценка веса, низкая уверенность, альтернативы
  const p1 = await lab.post('/ai/photo', { photo: tiny });
  ok('photo via AI', p1.status === 200 && p1.data.source === 'ai', JSON.stringify(p1.data).slice(0, 200));
  const it = p1.data.items?.[0] || {};
  ok('prediction id + confidence', it.prediction_id > 0 && it.confidence === 0.55);
  ok('estimate marked', it.qty_source === 'estimate');
  ok('alternatives valid only', it.alternatives?.length === 1 && it.alternatives[0].id === types[1].id, JSON.stringify(it.alternatives));
  // человек выбрал альтернативу и ввёл вес с весов
  const e1 = await lab.post('/entries', { date: today, waste_type_id: types[1].id, qty: 2.0, method_id: methods[0].id, photo_ref: p1.data.photo_ref, prediction_id: it.prediction_id, source: 'photo' });
  ok('entry saved with photo', e1.status === 200 && e1.data.report.entries[0].photo === p1.data.photo_ref);
  ok('foreign prediction cannot be linked', (await eco.get('/ai/accuracy')).data.photo.saved === 1);

  // 2. фото с табло: вес прочитан, вид верный
  mode = 'scale';
  const p2 = await lab.post('/ai/photo', { photo: tiny });
  const it2 = p2.data.items[0];
  ok('scale reading', it2.qty_source === 'scale' && it2.qty === 3.15);
  await lab.post('/entries', { date: today, waste_type_id: it2.waste_type_id, qty: 3.15, method_id: methods[0].id, prediction_id: it2.prediction_id, force: true });
  // 3. фраза
  const ph = await lab.post('/ai/parse', { text: 'кости 3 кг' });
  ok('phrase prediction id', ph.data.items[0]?.prediction_id > 0);
  await lab.post('/entries', { date: today, waste_type_id: ph.data.items[0].waste_type_id, qty: 3, method_id: methods[0].id, prediction_id: ph.data.items[0].prediction_id, force: true });

  const acc = (await eco.get('/ai/accuracy')).data;
  ok('accuracy photo: 2 saved, 50% type', acc.photo.saved === 2 && acc.photo.typeAccuracy === 50, JSON.stringify(acc.photo));
  ok('accuracy scale 100%', acc.photo.scaleReadings === 1 && acc.photo.scaleAccuracy === 100);
  ok('estimate error 25%', acc.photo.estimates === 1 && acc.photo.estimateErrorPct === 25);
  ok('phrase accuracy 100%', acc.phrase.saved === 1 && acc.phrase.typeAccuracy === 100);
  ok('lab cannot see accuracy', (await lab.get('/ai/accuracy')).status === 403);

  const act = (await eco.get('/activity')).data;
  const a = act.orgs.find((o) => o.short === 'Кафедра ТПП');
  ok('activity: lab has 3 today', a.today === 3 && a.people === 1);
  ok('activity: others silent', act.orgs.filter((o) => o.today === 0).length === 4);
  ok('lab activity only own org', (await lab.get('/activity')).data.orgs.length === 1);
  finish();
})().catch((e) => { console.error(e); process.exit(2); });
