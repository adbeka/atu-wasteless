// Двухфакторный вход (TOTP, RFC 6238): 6 цифр, шаг 30 с — Google/Microsoft Authenticator, 1Password и т.п.
// Секрет в базе хранится зашифрованным (AES-256-GCM, ключ из APP_SECRET), резервные коды — только хэшами.
const crypto = require('crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function unbase32(s) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, val = 0; const out = [];
  for (const ch of clean) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function hotp(secret, counter) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
const step = (t = Date.now()) => Math.floor(t / 30000);
// проверка кода с допуском ±1 шаг (часы телефона могут отставать); возвращает номер шага или null
function verify(secret, code, lastStep = -1) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const now = step();
  for (const s of [now, now - 1, now + 1]) {
    if (s <= lastStep) continue; // один и тот же код дважды не принимаем (защита от повтора)
    if (crypto.timingSafeEqual(Buffer.from(hotp(secret, s)), Buffer.from(c))) return s;
  }
  return null;
}
const newSecret = () => base32(crypto.randomBytes(20));
const otpauthUrl = (secret, account, issuer = 'Wasteless') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

// --- шифрование секрета ---
// Ключ: APP_SECRET (задайте в Railway один раз и не меняйте — иначе 2FA придётся сбросить всем).
const key = () => crypto.createHash('sha256').update(process.env.APP_SECRET || 'wasteless-dev-only-key').digest();
function seal(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${enc.toString('base64')}`;
}
function open(sealed) {
  const [v, iv, tag, enc] = String(sealed || '').split('.');
  if (v !== 'v1') return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8');
  } catch { return null; }
}

// --- резервные коды: 10 штук вида 4f2a-91c7, хранятся хэшами, каждый срабатывает один раз ---
const hashCode = (c) => crypto.createHash('sha256').update('wl-recovery:' + String(c).toLowerCase().replace(/[^0-9a-f]/g, '')).digest('hex');
function newRecoveryCodes() {
  const codes = Array.from({ length: 10 }, () => { const h = crypto.randomBytes(4).toString('hex'); return `${h.slice(0, 4)}-${h.slice(4)}`; });
  return { codes, hashes: codes.map(hashCode) };
}
// возвращает оставшиеся хэши, если код подошёл, иначе null
function useRecovery(hashes, code) {
  const h = hashCode(code);
  const list = Array.isArray(hashes) ? hashes : [];
  return list.includes(h) ? list.filter((x) => x !== h) : null;
}

module.exports = { newSecret, otpauthUrl, verify, hotp, step, seal, open, newRecoveryCodes, useRecovery };
