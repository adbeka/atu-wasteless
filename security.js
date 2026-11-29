// Защита веб-приложения: заголовки безопасности, проверка источника запросов (CSRF),
// ограничение частоты запросов, проверка загружаемых изображений по сигнатуре файла.

// --- 1. Заголовки безопасности ---
// CSP: скрипты только свои (+ SDK Telegram для мини-приложения), никаких встроенных скриптов и eval;
// страницу можно встроить только в Telegram (мини-приложение), остальным — запрет (защита от кликджекинга).
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://telegram.org",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org",
].join('; ');

function headers(req, res, next) {
  res.setHeader('Content-Security-Policy', CSP + (req.secure ? '; upgrade-insecure-requests' : ''));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  // ответы API не кэшируются прокси и браузером (кроме того, что явно кэширует service worker приложения)
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
}

// --- 2. CSRF: изменяющие запросы к API принимаем только со своего сайта ---
// Браузер всегда шлёт Origin для POST/PUT/DELETE; если он чужой — запрос отклоняем.
// Без Origin и Referer (весы, скрипты, curl) — пропускаем: у них нет cookie пользователя.
const CSRF_EXEMPT = new Set(['/api/scale/entries']);
function sameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.path.startsWith('/api/') || CSRF_EXEMPT.has(req.path)) return next();
  const self = `${req.protocol}://${req.get('host')}`;
  const origin = req.get('origin') || (req.get('referer') ? (() => { try { return new URL(req.get('referer')).origin; } catch { return 'bad'; } })() : null);
  if (origin && origin !== self && origin !== 'null') return res.status(403).json({ error: 'Запрос с чужого сайта отклонён' });
  next();
}

// --- 3. Ограничение частоты запросов (в памяти процесса; для одного сервера достаточно) ---
const buckets = new Map();
function hit(key, limit, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now - b.start > windowMs) { b = { start: now, n: 0 }; buckets.set(key, b); }
  b.n++;
  return b.n > limit;
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (now - b.start > 24 * 3600e3) buckets.delete(k); }, 10 * 60e3).unref();
const LIMITS = {
  api: [600, 5 * 60e3],          // любой IP: 600 запросов за 5 минут
  ai: [30, 60e3],                // ИИ на пользователя: 30 в минуту
  aiDay: [500, 24 * 3600e3],     //                   и 500 в сутки (защита ключа и бюджета)
  upload: [60, 10 * 60e3],       // фото на пользователя: 60 за 10 минут
};
function rateLimit(req, res, next) {
  if (!req.path.startsWith('/api/')) return next();
  const tooMany = (msg) => res.status(429).json({ error: msg });
  if (hit('ip:' + req.ip, ...LIMITS.api)) return tooMany('Слишком много запросов. Подождите пару минут.');
  const who = req.user ? 'u:' + req.user.id : 'ip:' + req.ip;
  if (req.method === 'POST' && /^\/api\/ai\//.test(req.path)) {
    if (hit('ai:' + who, ...LIMITS.ai) || hit('aiday:' + who, ...LIMITS.aiDay)) return tooMany('Слишком много запросов к ИИ. Попробуйте позже или внесите вручную.');
  }
  if (req.method === 'POST' && (req.body?.photo || req.path === '/api/ai/photo') && hit('up:' + who, ...LIMITS.upload)) return tooMany('Слишком много фото подряд. Попробуйте через несколько минут.');
  next();
}

// --- 4. Изображения: тип определяем по первым байтам файла, а не по заявленному ---
// Не картинку (скрипт, HTML, исполняемый файл с подменённым расширением) не сохраняем.
function imageType(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}
// разбирает data:URL; возвращает { type, buf } только для настоящих JPEG/PNG/WebP до maxBytes
function parseImage(dataUrl, maxBytes = 4.5 * 1024 * 1024) {
  const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > maxBytes) return null;
  const type = imageType(buf);
  return type ? { type, buf } : null;
}

module.exports = { headers, sameOrigin, rateLimit, parseImage, imageType, CSP };
