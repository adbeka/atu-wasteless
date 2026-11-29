// Отправка писем. Два канала, выбирается автоматически:
//  1) SMTP (например Gmail): SMTP_USER + SMTP_PASS (для Gmail — «пароль приложения»), по желанию SMTP_HOST/SMTP_PORT/SMTP_FROM.
//     Gmail отправляет на любые адреса без своего домена, ~500 писем в сутки.
//  2) Resend (https://resend.com, HTTP API): RESEND_API_KEY + MAIL_FROM с подтверждённым доменом.
// Без настроек письма не уходят, а пишутся в лог сервера — удобно для разработки и тестов.
const nodemailer = require('nodemailer');
const smtpOn = () => !!(process.env.SMTP_USER && process.env.SMTP_PASS);
const provider = () => (smtpOn() ? 'smtp' : process.env.RESEND_API_KEY ? 'resend' : null);
const enabled = () => !!provider();
const FROM = () => (smtpOn()
  ? process.env.SMTP_FROM || `Wasteless <${process.env.SMTP_USER}>` // Gmail подменяет чужой адрес отправителя на свой
  : process.env.MAIL_FROM || 'Wasteless <onboarding@resend.dev>');
const last = []; // последние письма в режиме без настроек (для тестов)
// состояние доставки — показываем администратору платформы, чтобы сбои не терялись
const status = { lastOkAt: null, lastErrorAt: null, lastError: null, sent: 0, failed: 0 };

let transport = null, transportKey = '';
function smtp() {
  const port = Number(process.env.SMTP_PORT || 465);
  const key = [process.env.SMTP_HOST, port, process.env.SMTP_USER, process.env.SMTP_PASS].join('|');
  if (!transport || key !== transportKey) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com', port, secure: port === 465, requireTLS: port !== 465 && process.env.SMTP_TLS !== '0', // SMTP_TLS=0 — только для локальных тестов
      auth: { user: process.env.SMTP_USER, pass: String(process.env.SMTP_PASS).replace(/\s/g, '') }, // пароль приложения Google показывают с пробелами
      connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
      disableFileAccess: true, disableUrlAccess: true,
    });
    transportKey = key;
  }
  return transport;
}
// понятное объяснение частых ошибок
function explain(e) {
  const m = String(e?.message || e);
  if (/535|Username and Password not accepted|BadCredentials|Invalid login/i.test(m)) return 'SMTP: неверный логин или пароль приложения (нужен «Пароль приложения» Google, а не обычный пароль)';
  if (/resend\.dev domain is for testing|verify a domain/i.test(m)) return 'Resend: домен не подтверждён — письма уходят только владельцу аккаунта Resend';
  if (/ETIMEDOUT|ECONNREFUSED|ENOTFOUND|timeout/i.test(m)) return 'Почтовый сервер недоступен: ' + m.slice(0, 120);
  return m.slice(0, 240);
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function layout(title, body, button) {
  return `<!doctype html><html><body style="margin:0;background:#f4f6fa;font-family:Arial,Helvetica,sans-serif;color:#16213d">
  <div style="max-width:520px;margin:0 auto;padding:28px 16px">
    <div style="font-weight:800;font-size:20px;color:#15275a;margin-bottom:16px">🌿 Wasteless</div>
    <div style="background:#fff;border-radius:16px;padding:24px;border:1px solid #e1e6f0">
      <h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>
      ${body}
      ${button ? `<p style="margin:22px 0"><a href="${esc(button.url)}" style="background:#15275a;color:#fff;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:700;display:inline-block">${esc(button.text)}</a></p>
      <p style="font-size:12px;color:#66728c;word-break:break-all">Если кнопка не открывается, скопируйте ссылку: ${esc(button.url)}</p>` : ''}
    </div>
    <p style="font-size:12px;color:#66728c;margin-top:14px">Wasteless — учёт пищевых отходов. Вы получили это письмо, потому что ваш адрес указан в аккаунте.</p>
  </div></body></html>`;
}

async function send({ to, subject, html, text }) {
  const via = provider();
  if (!via) {
    console.log(`[mail] (почта не настроена, письмо не отправлено) → ${to}: ${subject}\n${text || ''}`);
    last.push({ to, subject, text }); if (last.length > 50) last.shift();
    return { sent: false };
  }
  try {
    if (via === 'smtp') {
      await smtp().sendMail({ from: FROM(), to, subject, html, text });
    } else {
      const r = await fetch(process.env.RESEND_API_URL || 'https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM(), to: [to], subject, html, text }),
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(`Resend ${r.status}: ${t.slice(0, 300)}`); }
    }
    status.sent++; status.lastOkAt = new Date().toISOString();
    return { sent: true };
  } catch (e) {
    status.failed++; status.lastErrorAt = new Date().toISOString(); status.lastError = explain(e);
    throw new Error(status.lastError);
  }
}
// без адресов и текста ошибок — для публичного /api/info (диагностика без входа)
const kind = (m) => (!m ? null : /пароль приложения/.test(m) ? 'auth' : /Resend: домен/.test(m) ? 'domain' : /недоступен/.test(m) ? 'network' : 'other');
const publicState = () => ({ via: provider(), sent: status.sent, failed: status.failed,
  failing: !!status.lastErrorAt && (!status.lastOkAt || status.lastErrorAt > status.lastOkAt), error: kind(status.lastError) });
const info = () => ({ provider: provider(), from: provider() ? FROM() : null, ...status });

const templates = {
  reset: ({ name, url }) => ({
    subject: 'Wasteless: восстановление пароля',
    text: `${name}, чтобы задать новый пароль, откройте ссылку (действует 1 час): ${url}\nЕсли вы не запрашивали сброс — просто проигнорируйте письмо.`,
    html: layout('Восстановление пароля', `<p>${esc(name)}, кто-то (надеемся, вы) запросил сброс пароля. Ссылка действует 1 час.</p><p style="color:#66728c">Если это были не вы — просто проигнорируйте письмо, пароль не изменится.</p>`, { url, text: 'Задать новый пароль' }),
  }),
  verify: ({ name, url }) => ({
    subject: 'Wasteless: подтвердите e-mail',
    text: `${name}, подтвердите адрес e-mail для Wasteless: ${url}`,
    html: layout('Подтвердите e-mail', `<p>${esc(name)}, добро пожаловать в Wasteless! Подтвердите адрес, чтобы мы могли восстановить доступ, если вы забудете пароль.</p>`, { url, text: 'Подтвердить e-mail' }),
  }),
  invite: ({ company, role, inviter, url }) => ({
    subject: `Приглашение в Wasteless: ${company}`,
    text: `${inviter} приглашает вас в «${company}» (${role}). Присоединиться: ${url}`,
    html: layout(`Вас приглашают в «${company}»`, `<p>${esc(inviter)} приглашает вас в Wasteless — учёт пищевых отходов компании.</p><p>Роль: <b>${esc(role)}</b>. Ссылка действует 7 дней.</p>`, { url, text: 'Присоединиться' }),
  }),
};
async function sendTemplate(kind, to, data) { const t = templates[kind](data); return send({ to, ...t }); }

module.exports = { enabled, provider, info, publicState, send, sendTemplate, last };
