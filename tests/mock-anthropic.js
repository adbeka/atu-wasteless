// Заглушка Anthropic API для ручной проверки интерфейса без ключа.
// node tests/mock-anthropic.js  (порт 4600); сервер — с ANTHROPIC_BASE_URL=http://localhost:4600 (см. tests/ai.env)
const http = require('http');
http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b || '{}');
    const text = JSON.stringify(body.messages);
    const ids = [...(/Справочник видов: (\[.*?\])\\n/.exec(text)?.[1]?.matchAll(/\\"id\\":(\d+)/g) || [])].map((m) => +m[1]);
    const isPhoto = /Ты смотришь на фото/.test(body.system || '');
    const items = isPhoto
      ? [{ waste_type_id: ids[0], product_id: null, qty: 2.5, qty_source: 'estimate', confidence: 0.6, alternatives: ids.slice(1, 3), fragment: 'отходы в контейнере' }]
      : [{ waste_type_id: ids[0], product_id: null, qty: 3, fragment: 'фраза' }];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: 'msg_mock', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: isPhoto || !/conclusion|заключение/i.test(body.system || '') ? JSON.stringify({ items, note: 'Заглушка ИИ для проверки' }) : 'Тестовое заключение.' }] }));
  });
}).listen(4600, () => console.log('mock anthropic :4600'));
