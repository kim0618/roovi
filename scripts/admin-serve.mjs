// 관리자 웹 정적 서버(12/22): 127.0.0.1에만 열어 이 PC 밖에서는 못 들어온다. 보안 머리글은 dist-admin/_headers 그대로
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';

const [dir = 'dist-admin', port = '8096'] = process.argv.slice(2);
const ENV = new URL('../admin-web/.env.local', import.meta.url).pathname;
const headers = Object.fromEntries(
  readFileSync(join(dir, '_headers'), 'utf8').split('\n').filter((l) => /^\s+\S+:/.test(l)).map((l) => { const t = l.trim(); const i = t.indexOf(':'); return [t.slice(0, i), t.slice(i + 1).trim()]; }),
);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  // 탭 아이콘은 없음(브라우저가 저절로 찾는 것에 404 대신 빈 응답)
  if (path === '/favicon.ico') {
    res.writeHead(204, headers).end();
    return;
  }
  // 이 PC에서 띄울 때만 로그인 칸 채우기(12/24): admin-web/.env.local 값을 그때그때 읽어 준다(dist-admin에는 쓰지 않음).
  // 다른 사이트가 <script>로 끌어가지 못하게 같은 주소에서 부른 것만 주고, CORP 머리글도 붙인다
  if (path === '/autofill.js') {
    const same = req.headers['sec-fetch-site'] === 'same-origin' && req.headers.host === `127.0.0.1:${port}`;
    const env = existsSync(ENV) ? Object.fromEntries(readFileSync(ENV, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()])) : {};
    const body = same && env.ADMIN_EMAIL && env.ADMIN_PASSWORD ? `window.ROOVI_ADMIN_AUTOFILL=${JSON.stringify({ id: env.ADMIN_EMAIL, pw: env.ADMIN_PASSWORD })};` : '';
    res.writeHead(200, { ...headers, 'Content-Type': types['.js'], 'Cross-Origin-Resource-Policy': 'same-origin' }).end(body);
    return;
  }
  const file = normalize(join(dir, path === '/' ? 'index.html' : path));
  if (!file.startsWith(normalize(dir)) || path.startsWith('/_headers') || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, headers).end('not found');
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
}).listen(Number(port), '127.0.0.1');
