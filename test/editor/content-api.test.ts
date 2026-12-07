import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { revOf, serializeJson, writeFileAtomic } from '../../editor/lib/content-files';
import { api, readJsonFile, removeDir, startApp, tempDir, writeJson, type Running } from './helpers';

let root: string;
let r: Running;

const cfile = (rel: string) => path.join(root, 'content', ...rel.split('/'));
const fileRev = (rel: string) => revOf(fs.readFileSync(cfile(rel)));

beforeEach(async () => {
  root = tempDir('content');
  writeJson(cfile('site.json'), { format: 1, logoText: 'Yerin' });
  writeJson(cfile('pages/home.json'), { format: 1, id: 'home' });
  writeJson(cfile('lists/design/items/w_old.json'), { format: 1, id: 'w_old' });
  fs.writeFileSync(cfile('pages/broken.json'), '{ not json');
  fs.writeFileSync(cfile('notes.txt'), 'ignored');
  r = await startApp(root);
});

afterEach(async () => {
  await r.close();
  removeDir(root);
});

describe('GET /api/content', () => {
  it('returns every .json under content/ with rev', async () => {
    const res = await api(r, 'GET', '/api/content');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.files).sort()).toEqual([
      'lists/design/items/w_old.json',
      'pages/broken.json',
      'pages/home.json',
      'site.json',
    ]);
    expect(res.body.files['site.json']).toEqual({ data: { format: 1, logoText: 'Yerin' }, rev: fileRev('site.json') });
    expect(res.body.files['site.json'].rev).toMatch(/^[0-9a-f]{12}$/);
    expect(res.body.files['pages/broken.json']).toMatchObject({ data: null, parseError: true });
  });
});

describe('PUT /api/content', () => {
  it('writes with the right baseRev and returns new revs', async () => {
    const base = fileRev('pages/home.json');
    const res = await api(r, 'PUT', '/api/content', {
      writes: [
        { path: 'pages/home.json', data: { format: 1, id: 'home', title: '홈' }, baseRev: base },
        { path: 'lists/design/items/w_new.json', data: { id: 'w_new' }, baseRev: null },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    const text = fs.readFileSync(cfile('pages/home.json'), 'utf8');
    expect(text).toBe(serializeJson({ format: 1, id: 'home', title: '홈' }));
    expect(text.endsWith('}\n')).toBe(true);
    expect(res.body.revs['pages/home.json']).toBe(revOf(text));
    expect(res.body.revs['lists/design/items/w_new.json']).toBe(fileRev('lists/design/items/w_new.json'));
  });

  it('409 and writes nothing when any baseRev is stale', async () => {
    const goodBase = fileRev('site.json');
    const before = fs.readFileSync(cfile('site.json'), 'utf8');
    const res = await api(r, 'PUT', '/api/content', {
      writes: [
        { path: 'site.json', data: { changed: true }, baseRev: goodBase },
        { path: 'pages/home.json', data: { changed: true }, baseRev: 'aaaaaaaaaaaa' },
        { path: 'pages/new.json', data: { id: 'new' }, baseRev: null },
      ],
      deletes: [{ path: 'lists/design/items/w_old.json', baseRev: fileRev('lists/design/items/w_old.json') }],
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ ok: false, code: 'E_CONFLICT_FILE', conflicts: ['pages/home.json'] });
    expect(typeof res.body.message).toBe('string');
    // 아무것도 바뀌지 않았다
    expect(fs.readFileSync(cfile('site.json'), 'utf8')).toBe(before);
    expect(fs.existsSync(cfile('pages/new.json'))).toBe(false);
    expect(fs.existsSync(cfile('lists/design/items/w_old.json'))).toBe(true);
  });

  it('409 when creating a file that already exists (baseRev null)', async () => {
    const res = await api(r, 'PUT', '/api/content', { writes: [{ path: 'site.json', data: {}, baseRev: null }] });
    expect(res.status).toBe(409);
    expect(res.body.conflicts).toEqual(['site.json']);
  });

  it('409 when deleting with a stale rev or a file that is already gone', async () => {
    const stale = await api(r, 'PUT', '/api/content', { deletes: [{ path: 'site.json', baseRev: '000000000000' }] });
    expect(stale.status).toBe(409);
    const gone = await api(r, 'PUT', '/api/content', { deletes: [{ path: 'pages/nope.json', baseRev: '000000000000' }] });
    expect(gone.status).toBe(409);
  });

  it('deletes files and removes empty folders', async () => {
    const res = await api(r, 'PUT', '/api/content', {
      deletes: [{ path: 'lists/design/items/w_old.json', baseRev: fileRev('lists/design/items/w_old.json') }],
    });
    expect(res.status).toBe(200);
    expect(res.body.revs).toEqual({ 'lists/design/items/w_old.json': null });
    expect(fs.existsSync(path.join(root, 'content', 'lists'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'content'))).toBe(true);
  });

  it('a second writer with the old rev gets 409 (two windows)', async () => {
    const base = fileRev('pages/home.json');
    const a = await api(r, 'PUT', '/api/content', { writes: [{ path: 'pages/home.json', data: { by: 'A' }, baseRev: base }] });
    const b = await api(r, 'PUT', '/api/content', { writes: [{ path: 'pages/home.json', data: { by: 'B' }, baseRev: base }] });
    expect(a.status).toBe(200);
    expect(b.status).toBe(409);
    expect(readJsonFile(cfile('pages/home.json'))).toEqual({ by: 'A' });
  });

  it('400 for bad paths, and nothing is written', async () => {
    for (const bad of ['../escape.json', 'pages/x.txt', 'pages\\x.json', '/abs.json', 'C:/x.json']) {
      const res = await api(r, 'PUT', '/api/content', {
        writes: [
          { path: 'pages/ok.json', data: {}, baseRev: null },
          { path: bad, data: {}, baseRev: null },
        ],
      });
      expect(res.status, bad).toBe(400);
      expect(res.body.code).toBe('E_BAD_PATH');
    }
    expect(fs.existsSync(cfile('pages/ok.json'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'escape.json'))).toBe(false);
  });

  it('400 for malformed bodies', async () => {
    expect((await api(r, 'PUT', '/api/content', { writes: 'nope' })).status).toBe(400);
    expect((await api(r, 'PUT', '/api/content', { writes: [{ path: 'a.json' }] })).status).toBe(400);
    expect(
      (
        await api(r, 'PUT', '/api/content', {
          writes: [{ path: 'a.json', data: 1, baseRev: null }],
          deletes: [{ path: 'a.json', baseRev: null }],
        })
      ).status,
    ).toBe(400);
  });

  it('403 without X-Editor', async () => {
    const res = await fetch(`${r.base}/api/content`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: [{ path: 'pages/x.json', data: {}, baseRev: null }] }),
    });
    expect(res.status).toBe(403);
    expect(fs.existsSync(cfile('pages/x.json'))).toBe(false);
  });
});

describe('writeFileAtomic', () => {
  it('replaces the file and leaves no temp files behind', async () => {
    const target = cfile('pages/home.json');
    await writeFileAtomic(root, target, 'first\n');
    await writeFileAtomic(root, target, 'second\n');
    expect(fs.readFileSync(target, 'utf8')).toBe('second\n');
    // 임시 파일은 content/ 밖(.editor/tmp)에서 만들고 다 옮겨진다
    expect(fs.readdirSync(path.join(root, '.editor', 'tmp'))).toEqual([]);
    expect(fs.readdirSync(path.dirname(target)).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('creates missing folders', async () => {
    const target = cfile('lists/new/items/a.json');
    await writeFileAtomic(root, target, '{}\n');
    expect(fs.readFileSync(target, 'utf8')).toBe('{}\n');
  });

  it('cleans up the temp file when the rename fails', async () => {
    // 대상 자리에 폴더가 있으면 rename이 실패한다
    const target = cfile('pages/dir.json');
    fs.mkdirSync(path.join(target, 'inner'), { recursive: true });
    await expect(writeFileAtomic(root, target, 'x')).rejects.toBeTruthy();
    expect(fs.readdirSync(path.join(root, '.editor', 'tmp'))).toEqual([]);
  });
});
