// Резервная копия базы: все таблицы → JSON → gzip. Не зависит от pg_dump и работает одинаково на PostgreSQL и SQLite.
// Восстановление: node backup.js restore <файл.json.gz>  (в ПУСТУЮ базу; DATABASE_URL или DB_PATH указывают, в какую).
// Выгрузка вручную:  node backup.js dump [файл]
const zlib = require('zlib');
const fs = require('fs');
const { db, init, IS_PG } = require('./db');

// порядок важен: сначала таблицы, на которые ссылаются другие (внешние ключи)
const TABLES = ['tenants', 'settings', 'organizations', 'disposal_methods', 'products', 'users', 'sessions', 'invites', 'waste_types', 'reports',
  'entries', 'status_history', 'scale_devices', 'tg_links', 'ai_cache', 'org_goals', 'production', 'photos', 'auth_tokens', 'ai_predictions'];
const SKIP = new Set(['sessions', 'tg_links', 'ai_cache', 'auth_tokens']); // временное: входы, одноразовые коды, кэш ИИ — не нужно для восстановления

// withPhotos=false — без содержимого фото (только записи о них): копия остаётся маленькой
async function dump({ withPhotos = true } = {}) {
  const out = { format: 'wasteless-backup', version: 1, created_at: new Date().toISOString(), source: IS_PG ? 'postgres' : 'sqlite', tables: {} };
  for (const t of TABLES) {
    if (SKIP.has(t)) continue;
    let rows;
    try { rows = await db.prepare(`SELECT * FROM ${t}`).all(); } catch { continue; } // таблицы ещё нет — пропускаем
    if (t === 'photos') rows = withPhotos ? rows.map((r) => ({ ...r, data: Buffer.from(r.data).toString('base64') })) : [];
    out.tables[t] = rows;
  }
  const json = Buffer.from(JSON.stringify(out));
  const gz = zlib.gzipSync(json, { level: 9 });
  const counts = Object.fromEntries(Object.entries(out.tables).map(([k, v]) => [k, v.length]));
  return { buffer: gz, rawBytes: json.length, counts, created_at: out.created_at };
}

async function restore(buffer) {
  const data = JSON.parse(zlib.gunzipSync(buffer).toString('utf8'));
  if (data.format !== 'wasteless-backup') throw new Error('Это не резервная копия Wasteless');
  await init();
  const nonEmpty = (await db.prepare('SELECT COUNT(*) c FROM tenants').get()).c;
  if (nonEmpty) throw new Error('База не пустая: восстановление делается только в новую пустую базу, чтобы ничего не перезаписать');
  const stats = {};
  await db.tx(async () => {
    for (const t of TABLES) {
      const rows = data.tables[t]; if (!rows?.length) continue;
      const cols = Object.keys(rows[0]);
      const sql = `INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) ON CONFLICT DO NOTHING`;
      for (const r of rows) await db.prepare(sql).run(...cols.map((c) => (t === 'photos' && c === 'data' ? Buffer.from(r[c], 'base64') : r[c])));
      stats[t] = rows.length;
    }
    // в Postgres счётчики id продолжаем после восстановленных записей
    if (IS_PG) for (const t of TABLES) {
      if (!data.tables[t]?.length || !('id' in data.tables[t][0])) continue;
      await db.exec(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), (SELECT COALESCE(MAX(id), 1) FROM ${t}))`);
    }
  });
  return { created_at: data.created_at, source: data.source, stats };
}

module.exports = { dump, restore };

if (require.main === module) {
  // .env рядом с проектом, как у сервера
  try { for (const l of fs.readFileSync(require('path').join(__dirname, '.env'), 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(l); if (m && !l.trim().startsWith('#') && process.env[m[1]] == null) process.env[m[1]] = m[2]; } } catch {}
  const [cmd, file] = process.argv.slice(2);
  (async () => {
    if (cmd === 'dump') {
      await init();
      const r = await dump();
      const name = file || `wasteless-backup-${r.created_at.slice(0, 10)}.json.gz`;
      fs.writeFileSync(name, r.buffer);
      console.log(`Сохранено: ${name} (${(r.buffer.length / 1024).toFixed(0)} КБ)`, r.counts);
    } else if (cmd === 'restore' && file) {
      const r = await restore(fs.readFileSync(file));
      console.log(`Восстановлено из копии от ${r.created_at} (${r.source}):`, r.stats);
    } else {
      console.log('node backup.js dump [файл]   — сделать копию\nnode backup.js restore <файл> — восстановить в пустую базу');
    }
    await db.end();
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
