// Мини-SMTP-приёмник для тестов: принимает любые письма, пароль "badpass" отклоняет (535). Письма — GET http://localhost:<port+1>/
const net = require('net'), http = require('http');
const PORT = Number(process.argv[2] || 2525);
const inbox = [];
net.createServer((s) => {
  let data = false, buf = '', msg = { to: [], body: '' };
  const say = (l) => s.write(l + '\r\n');
  say('220 mock ESMTP');
  s.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data) { if (line === '.') { data = false; inbox.push(msg); msg = { to: [], body: '' }; say('250 queued'); } else msg.body += line + '\n'; continue; }
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === 'EHLO' || cmd === 'HELO') { s.write('250-mock\r\n250 AUTH PLAIN LOGIN\r\n'); }
      else if (cmd === 'AUTH') {
        const plain = Buffer.from(line.split(' ')[2] || '', 'base64').toString();
        plain.endsWith('\0badpass') ? say('535 5.7.8 Username and Password not accepted. BadCredentials') : say('235 ok');
      }
      else if (cmd === 'MAIL') { msg.from = line; say('250 ok'); }
      else if (cmd === 'RCPT') { msg.to.push(line.match(/<(.*)>/)?.[1]); say('250 ok'); }
      else if (cmd === 'DATA') { data = true; say('354 go'); }
      else if (cmd === 'QUIT') { say('221 bye'); s.end(); }
      else say('250 ok');
    }
  });
  s.on('error', () => {});
}).listen(PORT);
http.createServer((_q, r) => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(inbox)); }).listen(PORT + 1);
console.log('mock smtp on', PORT);
