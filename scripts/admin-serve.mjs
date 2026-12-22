// 관리자 웹 정적 서버(12/22): 127.0.0.1에만 열어 이 PC 밖에서는 못 들어온다. 보안 머리글은 dist-admin/_headers 그대로
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';

const [dir = 'dist-admin', port = '8096'] = process.argv.slice(2);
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
  const file = normalize(join(dir, path === '/' ? 'index.html' : path));
  if (!file.startsWith(normalize(dir)) || path.startsWith('/_headers') || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, headers).end('not found');
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
}).listen(Number(port), '127.0.0.1');
