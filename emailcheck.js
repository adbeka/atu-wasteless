// Проверка e-mail при регистрации: формат, служебные домены, частые опечатки, существование домена (DNS MX/A).
// Ошибки DNS, кроме «домена нет», не блокируют регистрацию (fail-open), результат кэшируется на сутки.
const dns = require('dns').promises;

const RESERVED = /@(telegram\.wasteless|wasteless\.demo)$/; // служебные адреса бота и демо
const LOCAL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const POPULAR = ['gmail.com', 'mail.ru', 'yandex.ru', 'yandex.kz', 'outlook.com', 'hotmail.com', 'icloud.com', 'yahoo.com', 'inbox.ru', 'list.ru'];
const NOT_TYPOS = new Set(['email.ru', 'mail.kz', 'bk.ru', 'ya.ru', 'gmail.kz']);

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
  {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); // перестановка: gmial
  }
  return d[a.length][b.length];
}
const suggest = (domain) => POPULAR.find((p) => p !== domain && lev(p, domain) === 1);

// синтаксис; возвращает текст ошибки или null
function formatError(mail) {
  if (!mail) return 'Укажите e-mail';
  if (mail.length > 254) return 'Слишком длинный e-mail';
  const at = mail.lastIndexOf('@');
  if (at < 1 || mail.indexOf('@') !== at) return 'Укажите корректный e-mail';
  if (/[а-яё]/i.test(mail)) return 'E-mail пишется латиницей';
  const local = mail.slice(0, at), domain = mail.slice(at + 1);
  if (local.length > 64 || !LOCAL.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return 'Укажите корректный e-mail';
  const labels = domain.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l)) || !/^[a-z]{2,}$/.test(labels.at(-1))) return 'Укажите корректный e-mail';
  if (RESERVED.test(mail)) return 'Этот адрес нельзя использовать';
  if (!NOT_TYPOS.has(domain)) { const s = suggest(domain); if (s) return `Похоже на опечатку — может быть, ${local}@${s}?`; }
  return null;
}

const cache = new Map();
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), ms))]);
// true — домен принимает почту, false — точно нет, null — не удалось проверить
async function domainAcceptsMail(domain) {
  const hit = cache.get(domain);
  if (hit && hit.until > Date.now()) return hit.ok;
  let ok = null;
  try {
    const mx = await withTimeout(dns.resolveMx(domain), 3000);
    ok = mx.some((r) => r.exchange && r.exchange !== '.'); // «null MX» (RFC 7505) = почту не принимает
  } catch (e) {
    if (e.code === 'ENOTFOUND') ok = false;
    else if (e.code === 'ENODATA') { // MX нет — по RFC 5321 почта идёт на A/AAAA
      ok = await withTimeout(dns.resolve(domain), 3000).then((a) => a.length > 0, (e2) => (['ENOTFOUND', 'ENODATA'].includes(e2.code) ? false : null));
    }
  }
  if (ok !== null) cache.set(domain, { ok, until: Date.now() + 864e5 });
  return ok;
}

// полная проверка; возвращает текст ошибки или null
async function emailError(mail) {
  const f = formatError(mail);
  if (f) return f;
  if (process.env.EMAIL_DNS_CHECK === '0') return null;
  const domain = mail.slice(mail.lastIndexOf('@') + 1);
  if ((await domainAcceptsMail(domain)) === false) {
    const s = suggest(domain);
    return s ? `Домена ${domain} не существует — может быть, ${s}?` : `Домен ${domain} не принимает почту — проверьте адрес`;
  }
  return null;
}
const normalize = (e) => String(e || '').trim().toLowerCase();
// логин: e-mail или простое имя для входа (латиница/кириллица, цифры, . _ -; можно телефон с +)
const USERNAME = /^\+?[\p{L}\p{N}][\p{L}\p{N}._-]{2,39}$/u;
async function loginError(login) {
  if (!login) return 'Укажите логин';
  if (login.includes('@')) return emailError(login);
  if (!USERNAME.test(login)) return 'Логин: от 3 до 40 символов — буквы, цифры, точка, дефис или _ (например erlan.povar)';
  return null;
}

module.exports = { loginError, emailError, formatError, domainAcceptsMail, normalize };
