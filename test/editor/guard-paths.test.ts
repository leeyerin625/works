import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validateContentPath } from '../../editor/lib/content-files';
import { checkGuard } from '../../editor/lib/http';
import { normalizeOpenUrl } from '../../editor/lib/open';
import {
  classifyGitError,
  deniedAccount,
  deniedMessage,
  gitDetail,
  parseGithubAccounts,
  type GitResult,
} from '../../editor/lib/sync-core.mjs';
import { api, rawRequest, removeDir, startApp, tempDir, writeJson, type Running } from './helpers';

describe('validateContentPath', () => {
  it.each(['site.json', 'pages/home.json', 'lists/design/items/w_abc-1.json', 'lists/a.b/list.json'])('accepts %s', (p) => {
    expect(validateContentPath(p)).toBe(p);
  });

  it.each([
    '',
    '../secret.json',
    'pages/../../x.json',
    'pages/./home.json',
    '/abs.json',
    'C:/x.json',
    'pages\\home.json',
    'pages/home.txt',
    'pages/home',
    'pages//home.json',
    'pages/홈.json',
    'pages/home .json',
    'pages/con.json',
    'NUL/a.json',
    '.json',
    'pages/.json',
    'a'.repeat(301) + '.json',
  ])('rejects %j', (p) => {
    expect(validateContentPath(p)).toBeNull();
  });

  it('rejects non-strings', () => {
    expect(validateContentPath(undefined)).toBeNull();
    expect(validateContentPath(42)).toBeNull();
    expect(validateContentPath(['site.json'])).toBeNull();
  });
});

describe('checkGuard', () => {
  const port = 5179;
  const req = (method: string, headers: Record<string, string>) => ({ method, headers });

  it('allows GET from 127.0.0.1 and localhost on the editor port', () => {
    expect(checkGuard(req('GET', { host: '127.0.0.1:5179' }), port)).toBeNull();
    expect(checkGuard(req('GET', { host: 'localhost:5179' }), port)).toBeNull();
    expect(checkGuard(req('GET', { host: 'LOCALHOST:5179' }), port)).toBeNull();
  });

  it('rejects other Host headers (DNS rebinding)', () => {
    expect(checkGuard(req('GET', { host: 'evil.example:5179' }), port)).toBe('host');
    expect(checkGuard(req('GET', { host: '127.0.0.1' }), port)).toBe('host');
    expect(checkGuard(req('GET', { host: '127.0.0.1:80' }), port)).toBe('host');
    expect(checkGuard(req('GET', { host: '192.168.0.5:5179' }), port)).toBe('host');
    expect(checkGuard(req('GET', {}), port)).toBe('host');
  });

  it('rejects foreign Origin headers', () => {
    const h = { host: '127.0.0.1:5179', 'x-editor': '1' };
    expect(checkGuard(req('POST', { ...h, origin: 'http://127.0.0.1:5179' }), port)).toBeNull();
    expect(checkGuard(req('POST', { ...h, origin: 'http://localhost:5179' }), port)).toBeNull();
    expect(checkGuard(req('POST', { ...h, origin: 'https://evil.example' }), port)).toBe('origin');
    expect(checkGuard(req('GET', { host: '127.0.0.1:5179', origin: 'http://localhost:3000' }), port)).toBe('origin');
    expect(checkGuard(req('GET', { host: '127.0.0.1:5179', origin: 'null' }), port)).toBe('origin');
  });

  it('requires X-Editor: 1 on mutating requests only', () => {
    const host = { host: '127.0.0.1:5179' };
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(checkGuard(req(m, host), port)).toBe('x-editor');
      expect(checkGuard(req(m, { ...host, 'x-editor': '0' }), port)).toBe('x-editor');
      expect(checkGuard(req(m, { ...host, 'x-editor': '1' }), port)).toBeNull();
    }
    expect(checkGuard(req('GET', host), port)).toBeNull();
  });
});

describe('guard over HTTP', () => {
  let root: string;
  let r: Running;
  beforeAll(async () => {
    root = tempDir('guard');
    fs.writeFileSync(path.join(root, 'editor.html'), '<!doctype html><title>editor</title>');
    writeJson(path.join(root, '.editor', 'keys.json'), { apply: { adminKey: 'top-secret' } });
    r = await startApp(root);
  });
  afterAll(async () => {
    await r.close();
    removeDir(root);
  });

  it('answers ping', async () => {
    const res = await api(r, 'GET', '/api/ping');
    expect(res.status).toBe(200);
    // 실행기가 보는 값: app(이 편집기인지), bootId(새로 켜졌는지), rev(켤 때의 커밋. git 저장소가 아니면 '')
    expect(res.body).toMatchObject({ ok: true, app: 'yerin-editor', rev: '' });
    expect(typeof res.body.bootId).toBe('string');
  });

  it('403 for a guarded POST without X-Editor', async () => {
    const res = await fetch(`${r.base}/api/heartbeat`, { method: 'POST' });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ ok: false, code: 'E_FORBIDDEN' });
    expect((await api(r, 'POST', '/api/heartbeat')).status).toBe(200);
  });

  it('403 for a wrong Host header', async () => {
    const res = await rawRequest(r.port, 'GET', '/api/ping', { Host: `attacker.example:${r.port}` });
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body)).toMatchObject({ ok: false, code: 'E_FORBIDDEN' });
  });

  it('403 for a foreign Origin', async () => {
    const res = await rawRequest(r.port, 'POST', '/api/heartbeat', {
      Host: `127.0.0.1:${r.port}`,
      Origin: 'https://attacker.example',
      'X-Editor': '1',
    });
    expect(res.status).toBe(403);
  });

  it('serves editor.html for any page path', async () => {
    for (const p of ['/', '/about', '/some-slug']) {
      const res = await rawRequest(r.port, 'GET', p, { Host: `127.0.0.1:${r.port}`, Accept: 'text/html' });
      expect(res.status).toBe(200);
      expect(res.body).toContain('<title>editor</title>');
    }
  });

  it('never serves .editor files', async () => {
    for (const p of ['/.editor/keys.json', '/%2Eeditor/keys.json', '/.git/config']) {
      const res = await rawRequest(r.port, 'GET', p, { Host: `127.0.0.1:${r.port}`, Accept: 'text/html,*/*' });
      expect(res.status).toBe(404);
      expect(res.body).not.toContain('top-secret');
    }
  });

  it('404 JSON for unknown API paths', async () => {
    const res = await api(r, 'GET', '/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('E_NOT_FOUND');
  });
});

describe('normalizeOpenUrl', () => {
  it('only allows http, https and mailto', () => {
    expect(normalizeOpenUrl('https://example.com/a?b=1&c=2')).toBe('https://example.com/a?b=1&c=2');
    expect(normalizeOpenUrl('mailto:hello@example.com')).toBe('mailto:hello@example.com');
    expect(normalizeOpenUrl('file:///C:/Windows/system32/calc.exe')).toBeNull();
    expect(normalizeOpenUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeOpenUrl('not a url')).toBeNull();
    expect(normalizeOpenUrl(12)).toBeNull();
  });
});

describe('classifyGitError', () => {
  const r = (stderr: string, extra: Partial<GitResult> = {}): GitResult => ({
    code: 128,
    stdout: '',
    stdoutBuf: Buffer.alloc(0),
    stderr,
    notFound: false,
    timedOut: false,
    ...extra,
  });

  it('classifies common failures', () => {
    expect(classifyGitError(r('', { notFound: true }))).toBe('E_NO_GIT');
    expect(classifyGitError(r('fatal: not a git repository (or any of the parent directories): .git'))).toBe('E_NOT_REPO');
    expect(classifyGitError(r("fatal: Authentication failed for 'https://github.com/a/b.git/'"))).toBe('E_AUTH');
    expect(classifyGitError(r("fatal: could not read Username for 'https://github.com': terminal prompts disabled"))).toBe('E_AUTH');
    expect(classifyGitError(r("fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 401"))).toBe(
      'E_AUTH',
    );
    expect(classifyGitError(r('git@github.com: Permission denied (publickey).'))).toBe('E_AUTH');
    expect(classifyGitError(r("fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com"))).toBe(
      'E_OFFLINE',
    );
    expect(classifyGitError(r('fatal: unable to access: Failed to connect to github.com port 443'))).toBe('E_OFFLINE');
    expect(classifyGitError(r('', { timedOut: true }))).toBe('E_OFFLINE');
    expect(classifyGitError(r('CONFLICT (content): Merge conflict in content/pages/403.json'))).toBe('E_CONFLICT');
    expect(classifyGitError(r('something else entirely'))).toBeNull();
  });

  it('권한 없는 계정(E_DENIED)은 로그인 필요(E_AUTH)와 가른다', () => {
    const push403 =
      "remote: Permission to leeyerin625/works.git denied to someone-else.\nfatal: unable to access 'https://github.com/leeyerin625/works.git/': The requested URL returned error: 403";
    expect(classifyGitError(r(push403))).toBe('E_DENIED');
    expect(classifyGitError(r("fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 403"))).toBe(
      'E_DENIED',
    );
    // 비공개 저장소를 볼 수 없는 계정
    expect(classifyGitError(r("remote: Repository not found.\nfatal: repository 'https://github.com/a/b.git/' not found"))).toBe('E_DENIED');
    expect(classifyGitError(r('remote: Write access to repository not granted.'))).toBe('E_DENIED');
    // GCM에 계정이 여럿이라 고르지 못함 → 로그인 문제
    expect(
      classifyGitError(
        r("fatal: Cannot prompt because user interactivity has been disabled.\nfatal: could not read Username for 'https://github.com': terminal prompts disabled"),
      ),
    ).toBe('E_AUTH');

    expect(deniedAccount(push403)).toBe('someone-else');
    expect(deniedAccount('remote: Repository not found.')).toBe('');
    expect(deniedMessage('someone-else', 'leeyerin625')).toContain('(someone-else)');
    expect(deniedMessage('someone-else', 'leeyerin625')).toContain('leeyerin625 계정으로');
    expect(deniedMessage()).toContain('사이트 주인 계정으로');
    expect(deniedMessage()).not.toMatch(/커밋|푸시|브랜치/);
  });

  it('GCM 계정 목록은 stdout(2.x)이든 stderr(3.x)든 읽는다', () => {
    // GCM 2.9: 계정 이름을 stdout에
    expect(parseGithubAccounts(r('', { code: 0, stdout: 'NullD4201\n' }))).toEqual(['NullD4201']);
    // GCM 3.1: 같은 내용을 stderr에 (2026-12-09 노트북에서 이 때문에 계정 고르기가 통째로 건너뛰어졌다)
    expect(parseGithubAccounts(r('leeyl625\r\nleeyerin625\r\n', { code: 0 }))).toEqual(['leeyl625', 'leeyerin625']);
    // 둘 다 같은 이름을 내도 한 번만
    expect(parseGithubAccounts(r('a-b\n', { code: 0, stdout: 'a-b\n' }))).toEqual(['a-b']);
    // 계정 이름 꼴이 아닌 줄은 버린다
    expect(parseGithubAccounts(r('warning: something odd\n\n', { code: 0, stdout: 'yerin\n' }))).toEqual(['yerin']);
    // 실패했으면 없음
    expect(parseGithubAccounts(r('leeyl625\n', { code: 1 }))).toEqual([]);
  });

  it('does not treat local file permission errors as login problems', () => {
    expect(classifyGitError(r("error: unable to unlink old 'content/x.json': Permission denied"))).toBeNull();
  });

  it('detail keeps the last 20 lines and hides credentials', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
    lines.push("fatal: unable to access 'https://user:ghp_abcdefghijklmnop1234@github.com/a/b.git/'");
    const d = gitDetail(r(lines.join('\n')));
    expect(d.split('\n')).toHaveLength(20);
    expect(d).not.toContain('ghp_abcdefghijklmnop1234');
    expect(d).not.toContain('user:');
  });
});
