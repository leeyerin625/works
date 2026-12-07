/** 내 PC 보관 모드(R2 없음)로 올리기·보기·안 쓰는 파일·지우기, 그리고 자동 종료 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEditorApp } from '../../editor/lib/app';
import { removeDir, startApp, tempDir, writeJson, type Running } from './helpers';

let root: string;
let r: Running;

beforeAll(async () => {
  root = tempDir('media');
  writeJson(path.join(root, 'site.config.json'), { siteUrl: '', mediaBaseUrl: '', branch: 'main' });
  writeJson(path.join(root, 'content', 'site.json'), { format: 1 });
  r = await startApp(root);
});
afterAll(async () => {
  await r.close();
  removeDir(root);
});

async function upload(query: string, body: Buffer, type: string) {
  const res = await fetch(`${r.base}/api/media?${query}`, {
    method: 'POST',
    headers: { 'X-Editor': '1', 'Content-Type': type },
    body: new Uint8Array(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

const localFile = (name: string) => path.join(root, '.editor', 'local-media', ...name.split('/'));

describe('local media mode', () => {
  let imageKey = '';

  it('image: auto-orients and makes 800 / 2400 WebP without enlarging', async () => {
    // 300x100 JPEG, EXIF 방향 6 (90도 돌려서 보여야 함)
    const jpg = await sharp({ create: { width: 300, height: 100, channels: 3, background: '#d33' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const res = await upload('kind=image&name=photo.jpg', jpg, 'image/jpeg');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.media).toMatchObject({ type: 'image', w: 100, h: 300 });
    imageKey = res.body.media.key;
    expect(imageKey).toMatch(/^m\/\d{4}\/\d{2}\/[a-z0-9]{10}$/);
    const small = await sharp(fs.readFileSync(localFile(`${imageKey}-800.webp`))).metadata();
    expect([small.format, small.width, small.height]).toEqual(['webp', 100, 300]);
  });

  it('image: long side capped at 800 and 2400', async () => {
    const png = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#39f' } }).png().toBuffer();
    const res = await upload('kind=image&name=big.png', png, 'image/png');
    expect(res.status).toBe(200);
    expect(res.body.media).toMatchObject({ w: 2400, h: 1200 });
    const small = await sharp(fs.readFileSync(localFile(`${res.body.media.key}-800.webp`))).metadata();
    expect([small.width, small.height]).toEqual([800, 400]);
  });

  it('serves uploaded files under /__media with Range support', async () => {
    const res = await fetch(`${r.base}/__media/${imageKey}-2400.webp`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    const part = await fetch(`${r.base}/__media/${imageKey}-2400.webp`, { headers: { Range: 'bytes=0-9' } });
    expect(part.status).toBe(206);
    expect((await part.arrayBuffer()).byteLength).toBe(10);
    expect((await fetch(`${r.base}/__media/../../site.config.json`)).status).toBe(404);
    expect((await fetch(`${r.base}/__media/m/2026/01/missing-800.webp`)).status).toBe(404);
  });

  it('gif: keeps the file, reads size, refuses over 8MB', async () => {
    const gif = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#0a0' } }).gif().toBuffer();
    const ok = await upload('kind=gif&name=a.gif', gif, 'image/gif');
    expect(ok.status).toBe(200);
    expect(ok.body.media).toMatchObject({ type: 'gif', w: 40, h: 30 });
    expect(fs.readFileSync(localFile(`${ok.body.media.key}.gif`)).equals(gif)).toBe(true);

    const big = await upload('kind=gif&name=b.gif', Buffer.alloc(8 * 1024 * 1024 + 1), 'image/gif');
    expect(big.status).toBe(413);
    expect(big.body.code).toBe('E_TOO_BIG');

    const notGif = await upload('kind=gif&name=c.gif', await sharp({ create: { width: 2, height: 2, channels: 3, background: '#000' } }).png().toBuffer(), 'image/gif');
    expect(notGif.body.code).toBe('E_BAD_IMAGE');
  });

  it('video: mp4 only, 10MB max, w/h from the query', async () => {
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(64)]);
    const ok = await upload('kind=video&name=clip.mp4&w=1920&h=1080', mp4, 'video/mp4');
    expect(ok.status).toBe(200);
    expect(ok.body.media).toMatchObject({ type: 'video', w: 1920, h: 1080 });
    expect((await upload('kind=video&name=clip.mov', Buffer.from('not a video at all'), 'video/quicktime')).body.code).toBe('E_BAD_IMAGE');
    const big = await upload('kind=video&name=big.mp4', Buffer.alloc(10 * 1024 * 1024 + 1), 'video/mp4');
    expect(big.body.code).toBe('E_TOO_BIG');
  });

  it('bad image bytes → E_BAD_IMAGE', async () => {
    const res = await upload('kind=image&name=x.jpg', Buffer.from('definitely not an image'), 'image/jpeg');
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('E_BAD_IMAGE');
  });

  it('unused: only old files nobody uses; delete re-checks before removing', async () => {
    const headers = { 'X-Editor': '1', 'Content-Type': 'application/json' };
    // 방금 올린 파일은 아직 "안 쓰는 파일"이 아니다
    let unused = (await (await fetch(`${r.base}/api/media/unused`)).json()) as Record<string, any>;
    expect(unused).toEqual({ ok: true, items: [], bytes: 0 });

    // 모든 파일을 오래전에 올린 것처럼 만든다
    const old = new Date('2025-01-01T00:00:00Z');
    const walk = (d: string): string[] =>
      fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of walk(path.join(root, '.editor', 'local-media'))) fs.utimesSync(f, old, old);

    // 하나는 content/에서 쓰는 중
    writeJson(path.join(root, 'content', 'pages', 'home.json'), { id: 'home', image: { type: 'image', key: imageKey, w: 1, h: 1 } });
    unused = (await (await fetch(`${r.base}/api/media/unused`)).json()) as Record<string, any>;
    const names: string[] = unused.items.map((i: any) => i.name);
    expect(names.length).toBe(4); // 큰 PNG 두 장 + GIF + MP4
    expect(names.some((n) => n.startsWith(imageKey))).toBe(false);
    expect(unused.bytes).toBe(unused.items.reduce((s: number, i: any) => s + i.size, 0));

    const del = await fetch(`${r.base}/api/media/delete`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ names: [...names, `${imageKey}-800.webp`, '../../site.config.json'] }),
    });
    expect(await del.json()).toEqual({ ok: true, deleted: 4 });
    expect(fs.existsSync(localFile(`${imageKey}-800.webp`))).toBe(true);
    expect(fs.existsSync(path.join(root, 'site.config.json'))).toBe(true);
    for (const n of names) expect(fs.existsSync(localFile(n))).toBe(false);
  });

  it('usage: r2 is null without keys', async () => {
    const res = (await (await fetch(`${r.base}/api/media/usage`)).json()) as Record<string, any>;
    expect(res).toMatchObject({ ok: true, r2: null });
  });

  it('upload without R2 keys but with mediaBaseUrl → E_MEDIA_KEYS', async () => {
    writeJson(path.join(root, 'site.config.json'), { mediaBaseUrl: 'https://media.example.test', branch: 'main' });
    try {
      const res = await upload('kind=image&name=a.png', Buffer.from('x'), 'image/png');
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('E_MEDIA_KEYS');
      const state = (await (await fetch(`${r.base}/api/state`)).json()) as Record<string, any>;
      expect(state).toMatchObject({ localMedia: false, mediaBase: 'https://media.example.test', keys: { r2: false, apply: false } });
      expect((await fetch(`${r.base}/__media/${imageKey}-800.webp`)).status).toBe(404);
    } finally {
      writeJson(path.join(root, 'site.config.json'), { mediaBaseUrl: '', branch: 'main' });
    }
  });
});

describe('idle auto-exit', () => {
  it('calls onIdle when no /api request arrives in time', async () => {
    let idle = 0;
    const dir = tempDir('idle');
    const app = createEditorApp({ root: dir, port: 1, idleMs: 40, log: () => {}, onIdle: () => idle++ });
    await new Promise((res) => setTimeout(res, 200));
    app.close();
    removeDir(dir);
    expect(idle).toBeGreaterThan(0);
  });
});
