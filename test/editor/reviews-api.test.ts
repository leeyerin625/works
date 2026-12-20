/** 편집기 서버가 후기 Worker 관리 API를 대신 부르기 · 사진을 받아 이미지로 처리하기 (가짜 Worker) */
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, removeDir, startApp, tempDir, writeJson, type Running } from './helpers';

const KEY = 'k'.repeat(43);

interface Seen {
  method: string;
  url: string;
  auth: string;
  body: string;
}
interface Fake {
  status: number;
  type: string;
  body: Buffer | string;
}

let worker: http.Server;
let workerBase = '';
let seen: Seen[] = [];
/** 경로(method + url 앞부분)별 응답 */
let replies: Record<string, Fake> = {};

let root: string;
let r: Running;

const jpeg = (w: number, h: number, color = '#c33') => sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer();

beforeAll(async () => {
  worker = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      seen.push({ method: req.method ?? '', url: req.url ?? '', auth: String(req.headers.authorization ?? ''), body: Buffer.concat(chunks).toString('utf8') });
      const key = Object.keys(replies).find((k) => `${req.method} ${req.url}`.startsWith(k));
      const f = key ? replies[key]! : { status: 404, type: 'application/json', body: JSON.stringify({ ok: false, error: 'notfound' }) };
      res.writeHead(f.status, { 'Content-Type': f.type });
      res.end(f.body);
    });
  });
  await new Promise<void>((resolve) => worker.listen(0, '127.0.0.1', resolve));
  workerBase = `http://127.0.0.1:${(worker.address() as AddressInfo).port}`;

  root = tempDir('reviews');
  writeJson(path.join(root, 'site.config.json'), { siteUrl: '', mediaBaseUrl: '', branch: 'main', applyUrl: workerBase });
  writeJson(path.join(root, 'content', 'site.json'), { format: 1 });
  writeJson(path.join(root, '.editor', 'keys.json'), { apply: { adminKey: KEY } });
  r = await startApp(root);
});
afterAll(async () => {
  await r.close();
  await new Promise<void>((resolve) => {
    worker.closeAllConnections();
    worker.close(() => resolve());
  });
  removeDir(root);
});
beforeEach(() => {
  seen = [];
  replies = {};
});

const jsonReply = (status: number, body: unknown): Fake => ({ status, type: 'application/json', body: JSON.stringify(body) });
const localFile = (name: string) => path.join(root, '.editor', 'local-media', ...name.split('/'));

describe('후기 목록', () => {
  it('목록: Worker 응답을 그대로, Worker 404 → E_REVIEWS_NOT_DEPLOYED', async () => {
    replies['GET /admin/reviews?'] = jsonReply(200, { ok: true, items: [{ id: 'r1', name: '하나' }], pending: 1 });
    const ok = await api(r, 'GET', '/api/reviews/list');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ ok: true, items: [{ id: 'r1', name: '하나' }], pending: 1 });
    expect(seen[0]).toMatchObject({ method: 'GET', auth: `Bearer ${KEY}` });
    expect(seen[0]!.url).toMatch(/^\/admin\/reviews\?limit=200$/);

    replies = {};
    const old = await api(r, 'GET', '/api/reviews/list');
    expect(old.status).toBe(502);
    expect(old.body).toMatchObject({ ok: false, code: 'E_REVIEWS_NOT_DEPLOYED', message: 'Worker를 새로 배포해야 후기를 받을 수 있어요' });
  });
});

describe('사진', () => {
  it('사진: 바이트와 Content-Type 그대로', async () => {
    const img = await jpeg(20, 10);
    replies['GET /admin/reviews/rv_1/images/2'] = { status: 200, type: 'image/jpeg', body: img };
    const res = await fetch(`${r.base}/api/reviews/rv_1/images/2`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(Buffer.from(await res.arrayBuffer()).equals(img)).toBe(true);
    expect(seen[0]).toMatchObject({ method: 'GET', url: '/admin/reviews/rv_1/images/2', auth: `Bearer ${KEY}` });
  });

  it('사진: Worker 404는 E_NOT_FOUND', async () => {
    const res = await api(r, 'GET', '/api/reviews/rv_1/images/3');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('E_NOT_FOUND');
  });

  it('n이 1~5가 아니거나 숫자가 아니면 400', async () => {
    for (const n of ['0', '6', 'a', '1.5']) {
      const res = await api(r, 'GET', `/api/reviews/rv_1/images/${n}`);
      expect(res.status, n).toBe(400);
    }
    expect(seen).toEqual([]);
  });
});

describe('사진을 이미지로', () => {
  it('media: 고른 사진만 받아 처리해 ImageMedia 2개(800 · 2400 webp 파일이 local-media에 생김)', async () => {
    replies['GET /admin/reviews/rv_2/images/1'] = { status: 200, type: 'image/jpeg', body: await jpeg(300, 200) };
    replies['GET /admin/reviews/rv_2/images/3'] = { status: 200, type: 'image/jpeg', body: await jpeg(100, 400, '#36c') };
    const res = await api(r, 'POST', '/api/reviews/rv_2/media', { images: [1, 3] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.media).toHaveLength(2);
    expect(res.body.media[0]).toMatchObject({ type: 'image', w: 300, h: 200 });
    expect(res.body.media[1]).toMatchObject({ type: 'image', w: 100, h: 400 });
    for (const m of res.body.media) {
      expect(m.key).toMatch(/^m\/\d{4}\/\d{2}\/[a-z0-9]{10}$/);
      expect(fs.existsSync(localFile(`${m.key}-800.webp`))).toBe(true);
      expect(fs.existsSync(localFile(`${m.key}-2400.webp`))).toBe(true);
    }
    expect(seen.map((s) => s.url)).toEqual(['/admin/reviews/rv_2/images/1', '/admin/reviews/rv_2/images/3']);
  });

  it('media: 사진 하나라도 못 받으면 아무것도 올리지 않고 오류', async () => {
    const before = fs.existsSync(path.join(root, '.editor', 'local-media')) ? listAll(path.join(root, '.editor', 'local-media')).length : 0;
    replies['GET /admin/reviews/rv_3/images/1'] = { status: 200, type: 'image/jpeg', body: await jpeg(50, 50) };
    // 2번은 없음 (Worker 404)
    const res = await api(r, 'POST', '/api/reviews/rv_3/media', { images: [1, 2] });
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('E_REVIEW_IMAGE');
    const after = fs.existsSync(path.join(root, '.editor', 'local-media')) ? listAll(path.join(root, '.editor', 'local-media')).length : 0;
    expect(after).toBe(before);
  });

  it('media: images가 배열이 아니거나 1~5 밖이면 400, 빈 배열이면 media 0개', async () => {
    expect((await api(r, 'POST', '/api/reviews/rv_4/media', { images: 'x' })).status).toBe(400);
    expect((await api(r, 'POST', '/api/reviews/rv_4/media', { images: [0] })).status).toBe(400);
    expect((await api(r, 'POST', '/api/reviews/rv_4/media', { images: [1, 1] })).status).toBe(400);
    const empty = await api(r, 'POST', '/api/reviews/rv_4/media', { images: [] });
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ ok: true, media: [] });
    expect(seen).toEqual([]);
  });
});

describe('고치기 · 지우기', () => {
  it('PATCH · DELETE는 Worker로 그대로', async () => {
    replies['PATCH /admin/reviews/rv_5'] = jsonReply(200, { ok: true });
    replies['DELETE /admin/reviews/rv_5'] = jsonReply(200, { ok: true });
    const p = await api(r, 'PATCH', '/api/reviews/rv_5', { status: 'published', itemId: 'rv_abc' });
    expect(p.status).toBe(200);
    expect(seen[0]).toMatchObject({ method: 'PATCH', url: '/admin/reviews/rv_5', auth: `Bearer ${KEY}` });
    expect(JSON.parse(seen[0]!.body)).toEqual({ status: 'published', itemId: 'rv_abc' });
    const d = await api(r, 'DELETE', '/api/reviews/rv_5');
    expect(d.status).toBe(200);
    expect(seen[1]).toMatchObject({ method: 'DELETE', url: '/admin/reviews/rv_5' });
    // 잘못된 id는 Worker에 보내지 않는다
    expect((await api(r, 'DELETE', '/api/reviews/a.b')).status).toBe(400);
    expect(seen).toHaveLength(2);
  });

  it('열쇠 없으면 E_APPLY_NOT_SET', async () => {
    const other = tempDir('reviews-nokey');
    writeJson(path.join(other, 'site.config.json'), { siteUrl: '', mediaBaseUrl: '', branch: 'main', applyUrl: workerBase });
    writeJson(path.join(other, 'content', 'site.json'), { format: 1 });
    const r2 = await startApp(other);
    try {
      for (const [m, p] of [
        ['GET', '/api/reviews/list'],
        ['GET', '/api/reviews/rv_1/images/1'],
        ['POST', '/api/reviews/rv_1/media'],
        ['PATCH', '/api/reviews/rv_1'],
        ['DELETE', '/api/reviews/rv_1'],
      ] as const) {
        const res = await api(r2, m, p, m === 'POST' ? { images: [1] } : m === 'PATCH' ? { read: true } : undefined);
        expect(res.status, `${m} ${p}`).toBe(400);
        expect(res.body.code).toBe('E_APPLY_NOT_SET');
      }
    } finally {
      await r2.close();
      removeDir(other);
    }
    expect(seen).toEqual([]);
  });
});

describe('시작 확인', () => {
  it('ping의 reviewsPending을 넘기고, 없으면 0', async () => {
    // 실행기가 방금 받은 결과가 있으면 git 받기를 건너뛴다
    const lastSync = () => writeJson(path.join(root, '.editor', 'last-sync.json'), { at: new Date().toISOString(), ok: true, message: 'ok' });
    lastSync();
    replies['GET /admin/ping'] = jsonReply(200, { ok: true, unread: 2, reviewsPending: 3 });
    const res = await api(r, 'POST', '/api/startup', { sync: false });
    const step = (res.body.steps as any[]).find((s) => s.id === 'apply');
    expect(step).toMatchObject({ ok: true, unread: 2, reviewsPending: 3 });

    replies['GET /admin/ping'] = jsonReply(200, { ok: true, unread: 1 });
    lastSync();
    const res2 = await api(r, 'POST', '/api/startup', { sync: false });
    expect((res2.body.steps as any[]).find((s) => s.id === 'apply')).toMatchObject({ ok: true, unread: 1, reviewsPending: 0 });
  });
});

function listAll(dir: string): string[] {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name);
}
