/**
 * dist/를 GitHub Pages처럼 띄워 본다 (개발자 확인용).
 *   /about → about.html, 없는 주소 → 404.html (상태 404)
 *
 *   npm run preview                  http://127.0.0.1:4173
 *   PORT=5000 npm run preview
 *   BASE_PATH=/portfolio npm run preview   (임시 주소 user.github.io/portfolio 흉내)
 *   MEDIA_DIR=경로                   /__media/ 아래로 그 폴더를 보여 준다 (기본: .editor/local-media)
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 4173);
const BASE = (process.env.BASE_PATH || '').replace(/\/+$/, '');
const MEDIA_DIR = resolve(process.env.MEDIA_DIR || join(ROOT, '.editor', 'local-media'));

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.woff2': 'font/woff2',
};

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/가 없어요. 먼저 npm run build 를 실행하세요.');
  process.exit(1);
}

function inside(root: string, p: string): string | null {
  const full = normalize(join(root, p));
  return full === root || full.startsWith(root + sep) ? full : null;
}

function isFile(p: string | null): p is string {
  try {
    return !!p && statSync(p).isFile();
  } catch {
    return false;
  }
}

createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url || '/', 'http://x').pathname);
  const send = (file: string, status = 200) => {
    const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(status, {
      'Content-Type': type,
      'Cache-Control': extname(file) === '.html' || file.endsWith('version.json') ? 'no-cache' : 'public, max-age=60',
    });
    createReadStream(file).pipe(res);
  };

  if (path.startsWith('/__media/')) {
    const f = inside(MEDIA_DIR, path.slice('/__media/'.length));
    if (isFile(f)) return send(f);
    res.writeHead(404).end();
    return;
  }
  if (BASE) {
    if (path === BASE) {
      res.writeHead(301, { Location: `${BASE}/` }).end();
      return;
    }
    if (!path.startsWith(`${BASE}/`)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end(`이 주소는 ${BASE}/ 아래에서 열려요`);
      return;
    }
    path = path.slice(BASE.length);
  }
  const rel = path.replace(/^\/+/, '');
  const candidates = [rel, rel ? `${rel}.html` : 'index.html', rel.endsWith('/') ? `${rel}index.html` : `${rel}/index.html`];
  for (const c of candidates) {
    const f = inside(DIST, c);
    if (isFile(f)) return send(f);
  }
  send(join(DIST, '404.html'), 404);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`미리보기: http://127.0.0.1:${PORT}${BASE}/`);
  if (existsSync(MEDIA_DIR)) console.log(`이미지 폴더: ${MEDIA_DIR} → /__media/`);
});
