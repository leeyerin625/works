/**
 * 새 코드로 다시 켜기: 어떤 파일이 "코드"인지, 서버의 /api/restart 약속, 최신 내용을 받은 뒤 스스로 다시 켜기.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { codeChangesBetween, isCodePath, mergeChanges } from '../../editor/lib/code-update.mjs';
import type { ViteLike } from '../../editor/lib/app';
import { api, git, makeGitFixture, removeDir, startApp, writeJson, type GitFixture, type Running } from './helpers';

const T = 60_000;

let fx: GitFixture | null = null;
let r: Running | null = null;

afterEach(async () => {
  await r?.close();
  r = null;
  if (fx) removeDir(fx.dir);
  fx = null;
});

function commitAndPush(dir: string, files: Record<string, string>, message: string): void {
  for (const [rel, text] of Object.entries(files)) {
    const f = path.join(dir, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
  git(dir, 'push', '-q', 'origin', 'HEAD:main');
}

/** HMR 대신 보낸 알림을 모은다 */
function fakeVite() {
  const sent: { event: string; payload: any }[] = [];
  const vite: ViteLike = {
    middlewares: (_req, _res, next) => next(),
    transformIndexHtml: async (_u, html) => html,
    ws: { send: (event, payload) => void sent.push({ event, payload }) },
  };
  return { vite, sent };
}

describe('isCodePath (다시 켤 이유가 되는 파일)', () => {
  it('편집기·사이트 코드와 의존성 목록은 코드다', () => {
    for (const p of ['editor/lib/app.ts', 'src/editor/editor.css', 'package-lock.json', 'editor.html', 'editor\\lib\\r2.ts']) {
      expect(isCodePath(p), p).toBe(true);
    }
  });
  it('게시한 내용·Worker·문서·공개 설정은 코드가 아니다', () => {
    for (const p of ['content/site.json', 'worker/src/index.ts', 'README.md', 'docs/a.html', '.github/workflows/deploy.yml', 'site.config.json', 'CNAME', '']) {
      expect(isCodePath(p), p).toBe(false);
    }
  });
});

describe('mergeChanges', () => {
  it('알 수 없는 쪽(null)은 빼고 합친다', () => {
    expect(mergeChanges([null, ['b', 'a'], ['a']])).toEqual(['a', 'b']);
    expect(mergeChanges([null, null])).toBeNull();
    expect(mergeChanges([[], null])).toEqual([]);
  });
});

describe('codeChangesBetween (실제 git)', () => {
  it(
    '내용만 바뀐 게시는 무시하고, 코드 파일(한글 이름 포함)만 돌려준다',
    async () => {
      fx = makeGitFixture();
      commitAndPush(fx.other, { 'content/site.json': '{"format":1,"logoText":"Y2","pageOrder":["home"]}\n' }, '게시');
      git(fx.pc, 'fetch', '-q', 'origin', 'main');
      expect(await codeChangesBetween(fx.pc, fx.firstCommit, 'origin/main')).toEqual([]);

      commitAndPush(fx.other, { 'editor/lib/x.ts': 'export {};\n', 'src/한글.ts': 'export {};\n', 'README.md': '# a\n' }, '코드');
      git(fx.pc, 'fetch', '-q', 'origin', 'main');
      expect(await codeChangesBetween(fx.pc, fx.firstCommit, 'origin/main')).toEqual(['editor/lib/x.ts', 'src/한글.ts']);
      expect(await codeChangesBetween(fx.pc, fx.firstCommit, fx.firstCommit)).toEqual([]);
      expect(await codeChangesBetween(fx.pc, 'f'.repeat(40), 'origin/main')).toBeNull();

      // 이 PC에만 있는 코드 커밋은 GitHub 쪽에서 온 "새 코드"가 아니다
      git(fx.pc, 'merge', '-q', '--ff-only', 'origin/main');
      fs.writeFileSync(path.join(fx.pc, 'editor', 'local.ts'), 'export {};\n');
      git(fx.pc, 'add', '-A');
      git(fx.pc, 'commit', '-q', '-m', '이 PC에서만');
      const local = git(fx.pc, 'rev-parse', 'HEAD');
      expect(await codeChangesBetween(fx.pc, local, 'origin/main')).toEqual([]);
      expect(await codeChangesBetween(fx.pc, fx.firstCommit, local)).toEqual(['editor/lib/x.ts', 'editor/local.ts', 'src/한글.ts']);
    },
    T,
  );
});

describe('/api/restart', () => {
  it(
    'ping은 켤 때의 커밋과 bootId를 준다. 다시 켜는 쪽이 없으면 E_RESTART_OFF',
    async () => {
      fx = makeGitFixture();
      r = await startApp(fx.pc);
      const p = await api(r, 'GET', '/api/ping');
      expect(p.body).toMatchObject({ ok: true, app: 'yerin-editor', rev: fx.firstCommit });
      expect(p.body.bootId).toMatch(/^[0-9a-f-]{36}$/);
      const res = await api(r, 'POST', '/api/restart', { from: 'launcher' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('E_RESTART_OFF');
    },
    T,
  );

  it(
    '편집 화면이 없으면 바로 다시 켜고, 그 뒤로는 바꾸는 요청을 받지 않는다',
    async () => {
      fx = makeGitFixture();
      const onRestart = vi.fn();
      r = await startApp(fx.pc, { onRestart });
      const res = await api(r, 'POST', '/api/restart', { from: 'launcher' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ ok: true, tabs: false });
      await vi.waitFor(() => expect(onRestart).toHaveBeenCalledWith({ spawnLauncher: false }), { timeout: 3000 });
      const save = await api(r, 'POST', '/api/heartbeat');
      expect(save.status).toBe(503);
      expect(save.body.code).toBe('E_RESTARTING');
    },
    T,
  );

  it(
    '편집 화면이 "나중에"라고 하면 미루고 "새 버전이 준비됐어요"를 알린다',
    async () => {
      fx = makeGitFixture();
      const onRestart = vi.fn();
      r = await startApp(fx.pc, { onRestart });
      const { vite, sent } = fakeVite();
      r.app.setVite(vite);
      await api(r, 'POST', '/api/heartbeat');

      const pending = api(r, 'POST', '/api/restart', { from: 'launcher' });
      await vi.waitFor(() => expect(sent.some((s) => s.event === 'yerin:restart')).toBe(true), { timeout: 3000 });
      const id = sent.find((s) => s.event === 'yerin:restart')!.payload.id;
      await api(r, 'POST', '/api/restart/answer', { id, answer: 'later' });
      const res = await pending;
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('E_RESTART_LATER');
      await vi.waitFor(() => expect(sent.some((s) => s.event === 'yerin:update-ready')).toBe(true), { timeout: 3000 });
      expect((await api(r, 'POST', '/api/heartbeat')).body.updateReady).toBe(true);
      expect(onRestart).not.toHaveBeenCalled();
    },
    T,
  );

  it(
    '편집 화면이 "준비됐어요"라고 하면 다시 켠다. 탭에서 누른 경우는 실행기를 새로 띄우게 한다',
    async () => {
      fx = makeGitFixture();
      const onRestart = vi.fn();
      r = await startApp(fx.pc, { onRestart });
      const { vite, sent } = fakeVite();
      r.app.setVite(vite);
      await api(r, 'POST', '/api/heartbeat');

      const pending = api(r, 'POST', '/api/restart', { from: 'tab' });
      await vi.waitFor(() => expect(sent.some((s) => s.event === 'yerin:restart')).toBe(true), { timeout: 3000 });
      await api(r, 'POST', '/api/restart/answer', { id: sent[0]!.payload.id, answer: 'ready' });
      const res = await pending;
      expect(res.body).toMatchObject({ ok: true, tabs: true });
      await vi.waitFor(() => expect(onRestart).toHaveBeenCalledWith({ spawnLauncher: true }), { timeout: 3000 });
    },
    T,
  );

  it(
    '탭이 답하지 않으면(이미 닫힘) 기다린 뒤 그대로 다시 켠다',
    async () => {
      fx = makeGitFixture();
      const onRestart = vi.fn();
      r = await startApp(fx.pc, { onRestart, restartAskMs: 200 });
      r.app.setVite(fakeVite().vite);
      await api(r, 'POST', '/api/heartbeat');
      const res = await api(r, 'POST', '/api/restart', { from: 'launcher' });
      expect(res.body).toMatchObject({ ok: true, tabs: true });
      await vi.waitFor(() => expect(onRestart).toHaveBeenCalledOnce(), { timeout: 3000 });
    },
    T,
  );
});

describe('최신 내용을 받은 뒤 스스로 다시 켜기 (autoRestart)', () => {
  it(
    '받은 내용에 코드가 있으면 실행기를 띄우며 다시 켜고, 내용만 바뀌었으면 그대로 둔다',
    async () => {
      fx = makeGitFixture();
      const onRestart = vi.fn();
      r = await startApp(fx.pc, { onRestart, autoRestart: true });

      writeJson(path.join(fx.other, 'content', 'site.json'), { format: 1, logoText: 'Y2', pageOrder: ['home'] });
      commitAndPush(fx.other, {}, '게시');
      expect((await api(r, 'POST', '/api/sync')).status).toBe(200);
      await new Promise((ok) => setTimeout(ok, 2000));
      expect(onRestart).not.toHaveBeenCalled();

      commitAndPush(fx.other, { 'src/new.ts': 'export {};\n' }, '코드');
      expect((await api(r, 'POST', '/api/sync')).status).toBe(200);
      await vi.waitFor(() => expect(onRestart).toHaveBeenCalledWith({ spawnLauncher: true }), { timeout: 8000 });
    },
    T,
  );
});
