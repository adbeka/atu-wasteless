// Аварийный вход владельца, когда почта не работает и пароль забыт.
// Задаёт пользователю временный пароль, закрывает его сессии. По желанию — сбрасывает 2FA (если потерян телефон).
// Запуск на сервере Railway:  railway ssh -- node scripts/set-password.js <e-mail> [--reset-2fa]
// Локально:                   DATABASE_URL=... node scripts/set-password.js <e-mail>
// Временный пароль печатается только в ваш терминал — после входа смените его в Профиле.
const crypto = require('crypto');
const { db, init, hashPassword } = require('../db');

(async () => {
  const email = String(process.argv[2] || '').trim().toLowerCase();
  const reset2fa = process.argv.includes('--reset-2fa');
  if (!email.includes('@')) { console.error('Укажите e-mail: node scripts/set-password.js you@example.com [--reset-2fa]'); process.exit(1); }
  await init();
  const u = await db.prepare('SELECT id, full_name, role, active, totp_enabled FROM users WHERE lower(email)=?').get(email);
  if (!u) { console.error('Пользователь с таким e-mail не найден.'); process.exit(1); }
  const temp = 'Wl' + crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x') + crypto.randomInt(10, 99);
  await db.prepare('UPDATE users SET pass_hash=?, active=1 WHERE id=?').run(hashPassword(temp), u.id);
  if (reset2fa) await db.prepare('UPDATE users SET totp_enabled=0, totp_secret=NULL, totp_recovery=NULL, totp_last_step=-1 WHERE id=?').run(u.id);
  await db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  console.log(`\n${u.full_name} (${u.role})\nВременный пароль: ${temp}`);
  console.log(u.totp_enabled && !reset2fa ? 'Двухфакторный вход включён — после пароля понадобится код из приложения (или резервный код).' : reset2fa ? '2FA сброшена — включите её заново в Профиле.' : '');
  console.log('Войдите и сразу смените пароль: Профиль → Пароль.\n');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(2); });
