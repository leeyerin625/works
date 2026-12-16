/**
 * 실제 git으로 게시 흐름을 끝까지 시험한다: 임시 bare 원격 + 두 PC의 clone.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { revOf } from '../../editor/lib/content-files';
import { githubAccounts, pinWorkingAccount } from '../../editor/lib/sync-core.mjs';
import {
  api,
  git,
  isolateGit,
  makeGitFixture,
  readJsonFile,
  removeDir,
  startApp,
  tempDir,
  writeJson,
  type GitFixture,
  type Running,
} from './helpers';

const T = 90_000;

let fx: GitFixture | null = null;
let r: Running | null = null;
const extraDirs: string[] = [];

afterEach(async () => {
  await r?.close();
  r = null;
  if (fx) removeDir(fx.dir);
  fx = null;
  for (const d of extraDirs.splice(0)) removeDir(d);
});

async function setup(): Promise<{ fx: GitFixture; r: Running }> {
  fx = makeGitFixture();
  r = await startApp(fx.pc);
  return { fx, r };
}

const cpath = (root: string, rel: string) => path.join(root, 'content', ...rel.split('/'));
const rev = (root: string, rel: string) => revOf(fs.readFileSync(cpath(root, rel)));
const remoteHead = (f: GitFixture) => git(f.remote, 'rev-parse', 'refs/heads/main');

/** 다른 PC에서 파일을 고쳐 게시한다 */
function publishFromOther(f: GitFixture, rel: string, data: unknown, message = 'other edit'): string {
  git(f.other, 'pull', '-q', '--rebase', 'origin', 'main');
  writeJson(cpath(f.other, rel), data);
  git(f.other, 'add', '-A');
  git(f.other, 'commit', '-q', '-m', message);
  git(f.other, 'push', '-q', 'origin', 'HEAD:main');
  return git(f.other, 'rev-parse', 'HEAD');
}

async function save(rr: Running, root: string, rel: string, data: unknown) {
  const exists = fs.existsSync(cpath(root, rel));
  const res = await api(rr, 'PUT', '/api/content', {
    writes: [{ path: rel, data, baseRev: exists ? rev(root, rel) : null }],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

describe('publish', () => {
  it(
    'commits content/, rebases on the remote and pushes; then "nothing to publish"',
    async () => {
      const { fx, r } = await setup();
      // 다른 PC가 먼저 다른 파일을 게시해 둔다 (pull --rebase가 실제로 일하게)
      publishFromOther(fx, 'lists/design/list.json', { format: 1, id: 'design', name: 'Design works' });

      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'Home', rows: [{ id: 'r1' }] });
      await save(r, fx.pc, 'lists/design/items/w_new.json', { format: 1, id: 'w_new' });
      // content/ 밖의 수정은 게시에 들어가지 않는다
      fs.writeFileSync(path.join(fx.pc, 'site.config.json'), '{"siteUrl":"https://changed.example"}\n');

      const changes = await api(r, 'GET', '/api/changes');
      expect(changes.status).toBe(200);
      expect(changes.body.files.map((f: any) => [f.path, f.status])).toEqual([
        ['lists/design/items/w_new.json', 'added'],
        ['pages/home.json', 'modified'],
      ]);
      const home = changes.body.files.find((f: any) => f.path === 'pages/home.json');
      expect(home.before).toEqual({ format: 1, id: 'home', title: 'Home', rows: [] });
      expect(home.after.rows).toEqual([{ id: 'r1' }]);

      const state = await api(r, 'GET', '/api/state');
      expect(state.body.repo).toMatchObject({ branch: 'main', dirty: 2, ahead: 0 });
      expect(state.body.localMedia).toBe(true);
      expect(state.body.mediaBase).toBe('/__media');

      const pub = await api(r, 'POST', '/api/publish', { message: 'Home: 줄 1개 추가 · 작품 1개 추가' });
      expect(pub.status, JSON.stringify(pub.body)).toBe(200);
      expect(pub.body.ok).toBe(true);
      expect(pub.body.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(remoteHead(fx)).toBe(pub.body.commit);

      // 원격의 다른 PC 수정 위에 올라갔다
      expect(git(fx.pc, 'log', '--format=%s', '-3').split('\n')).toEqual([
        'Home: 줄 1개 추가 · 작품 1개 추가',
        'other edit',
        'first',
      ]);
      // 커밋에는 content/만
      const files = git(fx.pc, 'show', '--name-only', '--format=', 'HEAD').split('\n').filter(Boolean).sort();
      expect(files).toEqual(['content/lists/design/items/w_new.json', 'content/pages/home.json']);
      expect(git(fx.pc, 'status', '--porcelain', '--', 'site.config.json')).toBe('M site.config.json');
      expect(readJsonFile(cpath(fx.pc, 'lists/design/list.json'))).toMatchObject({ name: 'Design works' });

      const again = await api(r, 'POST', '/api/publish', { message: 'x' });
      expect(again).toEqual({ status: 200, body: { ok: true, nothing: true } });
      expect((await api(r, 'GET', '/api/changes')).body.files).toEqual([]);
    },
    T,
  );

  it(
    'uses the default message when empty',
    async () => {
      const { fx, r } = await setup();
      await save(r, fx.pc, 'site.json', { format: 1, logoText: 'Y' });
      const pub = await api(r, 'POST', '/api/publish', { message: '   ' });
      expect(pub.status).toBe(200);
      expect(git(fx.pc, 'log', '-1', '--format=%s')).toBe('사이트 내용 수정');
    },
    T,
  );

  it(
    'E_MERGE: aborts the rebase and keeps the local edit',
    async () => {
      const { fx, r } = await setup();
      const otherHead = publishFromOther(fx, 'pages/home.json', { format: 1, id: 'home', title: 'From other PC', rows: [] });
      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'From this PC', rows: [] });

      const pub = await api(r, 'POST', '/api/publish', { message: 'my edit' });
      expect(pub.status).toBe(409);
      expect(pub.body).toMatchObject({ ok: false, code: 'E_MERGE', conflicts: ['pages/home.json'] });
      expect(typeof pub.body.message).toBe('string');
      expect(pub.body.message).not.toMatch(/커밋|푸시|브랜치/);
      expect(pub.body.detail).toContain('CONFLICT');
      expect(pub.body.detail.split('\n').length).toBeLessThanOrEqual(20);

      // rebase는 취소됐고, 수정은 PC에 (내 커밋으로) 그대로 남았다
      const gitDir = git(fx.pc, 'rev-parse', '--absolute-git-dir');
      expect(fs.existsSync(path.join(gitDir, 'rebase-merge'))).toBe(false);
      expect(fs.existsSync(path.join(gitDir, 'rebase-apply'))).toBe(false);
      expect(readJsonFile(cpath(fx.pc, 'pages/home.json'))).toMatchObject({ title: 'From this PC' });
      expect(git(fx.pc, 'log', '-1', '--format=%s')).toBe('my edit');
      expect(git(fx.pc, 'status', '--porcelain', '--', 'content')).toBe('');
      expect(remoteHead(fx)).toBe(otherHead);

      const state = await api(r, 'GET', '/api/state');
      expect(state.body.repo.ahead).toBe(1);
      expect((await api(r, 'GET', '/api/changes')).body.unpublished).toEqual({ count: 1, messages: ['my edit'] });
    },
    T,
  );

  it(
    'E_DENIED: 권한 없는 계정이면 로그인 대신 권한 안내. 수정은 "아직 안 올라간 게시"로 남고 다음 게시에 올라간다',
    async () => {
      const { fx, r } = await setup();
      // GitHub가 쓰기 권한 없는 계정에 돌려주는 거절을 흉내 낸다
      const hook = path.join(fx.remote, 'hooks', 'pre-receive');
      fs.writeFileSync(hook, '#!/bin/sh\necho "Permission to leeyerin625/works.git denied to someone-else." >&2\nexit 1\n', { mode: 0o755 });
      const before = remoteHead(fx);
      await save(r, fx.pc, 'site.json', { format: 1, logoText: 'laptop edit' });

      const pub = await api(r, 'POST', '/api/publish', { message: '로고 글자 바꿈' });
      expect(pub.status, JSON.stringify(pub.body)).toBe(502);
      expect(pub.body).toMatchObject({ ok: false, code: 'E_DENIED', account: 'someone-else' });
      expect(pub.body.message).toContain('(someone-else)');
      expect(pub.body.message).not.toMatch(/커밋|푸시|브랜치/);
      expect(remoteHead(fx)).toBe(before);

      // 바뀐 곳(마지막 커밋과의 차이)에는 없지만 '아직 안 올라간 게시'로 보인다
      const changes = await api(r, 'GET', '/api/changes');
      expect(changes.body.files).toEqual([]);
      expect(changes.body.unpublished).toEqual({ count: 1, messages: ['로고 글자 바꿈'] });
      expect(readJsonFile(cpath(fx.pc, 'site.json'))).toMatchObject({ logoText: 'laptop edit' });

      // 권한이 생기면 새 수정 없이도 다시 게시해서 올릴 수 있다
      fs.rmSync(hook);
      const again = await api(r, 'POST', '/api/publish', { message: 'unused' });
      expect(again.status, JSON.stringify(again.body)).toBe(200);
      expect(again.body.commit).toBe(git(fx.pc, 'rev-parse', 'HEAD'));
      expect(remoteHead(fx)).toBe(again.body.commit);
      expect((await api(r, 'GET', '/api/changes')).body.unpublished).toEqual({ count: 0, messages: [] });
    },
    T,
  );

  it(
    'pushes a commit left over from an earlier failed publish',
    async () => {
      const { fx, r } = await setup();
      await save(r, fx.pc, 'site.json', { format: 1, logoText: 'offline edit' });
      // 올리기 전에 실패한 상황: 커밋만 있고 원격에는 없다
      git(fx.pc, 'add', '-A', '--', 'content');
      git(fx.pc, 'commit', '-q', '-m', 'left over');
      const pub = await api(r, 'POST', '/api/publish', { message: 'unused' });
      expect(pub.status).toBe(200);
      expect(pub.body.commit).toBe(git(fx.pc, 'rev-parse', 'HEAD'));
      expect(remoteHead(fx)).toBe(pub.body.commit);
    },
    T,
  );

  it(
    'E_SECRET when staged content contains a value from keys.json',
    async () => {
      const { fx, r } = await setup();
      writeJson(path.join(fx.pc, '.editor', 'keys.json'), {
        r2: { accountId: 'acc', accessKeyId: 'AKIDEXAMPLE123', secretAccessKey: 'sEcReT/very+long', bucket: 'yerin-media' },
      });
      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', note: 'oops sEcReT/very+long', rows: [] });
      const before = remoteHead(fx);
      const pub = await api(r, 'POST', '/api/publish', { message: 'leak' });
      expect(pub.status).toBe(422);
      expect(pub.body.code).toBe('E_SECRET');
      expect(remoteHead(fx)).toBe(before);
      expect(git(fx.pc, 'log', '-1', '--format=%s')).toBe('first');
    },
    T,
  );

  it(
    'E_GIT_IDENTITY when git has no name/email',
    async () => {
      const { fx, r } = await setup();
      git(fx.pc, 'config', '--unset', 'user.name');
      git(fx.pc, 'config', '--unset', 'user.email');
      await save(r, fx.pc, 'site.json', { format: 1 });
      const pub = await api(r, 'POST', '/api/publish', { message: 'x' });
      expect(pub.status).toBe(422);
      expect(pub.body.code).toBe('E_GIT_IDENTITY');
      // 이 저장소에 이름을 몰래 넣지 않았다
      expect(() => git(fx.pc, 'config', '--get', 'user.name')).toThrow();
    },
    T,
  );
});

describe('GitHub 계정 고르기 (pinWorkingAccount)', () => {
  it(
    '올리기 권한이 확인된 계정을 이 사이트 폴더 설정에만 적는다',
    async () => {
      fx = makeGitFixture();
      const key = 'credential.https://github.com.username';
      // 시험 환경에는 Git Credential Manager 설정이 없다 → 고를 계정도 없다
      expect(await githubAccounts(fx.pc)).toEqual([]);
      expect(await pinWorkingAccount(fx.pc, 'main')).toBe('');
      expect(() => git(fx!.pc, 'config', '--local', '--get', key)).toThrow();

      expect(await pinWorkingAccount(fx.pc, 'main', ['yerin'])).toBe('yerin');
      expect(git(fx.pc, 'config', '--local', '--get', key)).toBe('yerin');
      // 이미 적힌 계정이면 바꾼 것이 없다
      expect(await pinWorkingAccount(fx.pc, 'main', ['yerin'])).toBe('');

      // 온라인이 앞서 있어 올릴 내용이 어긋나도 권한은 통과한 것으로 본다
      publishFromOther(fx, 'pages/home.json', { format: 1, id: 'home', title: 'newer', rows: [] });
      expect(await pinWorkingAccount(fx.pc, 'main', ['other-account'])).toBe('other-account');
      expect(git(fx.pc, 'config', '--local', '--get', key)).toBe('other-account');
    },
    T,
  );
});

describe('history and restore', () => {
  it(
    'lists content commits and restores everything or a single file',
    async () => {
      const { fx, r } = await setup();
      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'v2', rows: [] });
      await save(r, fx.pc, 'pages/about.json', { format: 1, id: 'about', title: 'About' });
      const p2 = await api(r, 'POST', '/api/publish', { message: '두 번째 게시' });
      expect(p2.status).toBe(200);
      // content/ 밖만 바꾼 커밋은 기록에 나오지 않는다
      fs.writeFileSync(path.join(fx.pc, 'README.md'), 'readme\n');
      git(fx.pc, 'add', 'README.md');
      git(fx.pc, 'commit', '-q', '-m', 'readme only');

      const h = await api(r, 'GET', '/api/history');
      expect(h.status).toBe(200);
      expect(h.body.items.map((i: any) => i.message)).toEqual(['두 번째 게시', 'first']);
      expect(h.body.items[0]).toMatchObject({ commit: p2.body.commit, author: 'Yerin' });
      expect(Number.isNaN(Date.parse(h.body.items[0].date))).toBe(false);

      // 파일 하나: 그 커밋의 내용으로
      const one = await api(r, 'POST', '/api/history/restore', { commit: fx.firstCommit, path: 'pages/home.json' });
      expect(one).toEqual({ status: 200, body: { ok: true } });
      expect(readJsonFile(cpath(fx.pc, 'pages/home.json'))).toMatchObject({ title: 'Home' });
      expect(fs.existsSync(cpath(fx.pc, 'pages/about.json'))).toBe(true);

      // 파일 하나: 그 커밋에 없던 파일은 지운다
      const gone = await api(r, 'POST', '/api/history/restore', { commit: fx.firstCommit, path: 'pages/about.json' });
      expect(gone.status).toBe(200);
      expect(fs.existsSync(cpath(fx.pc, 'pages/about.json'))).toBe(false);

      // 전체: 새로 만든 (추적 안 된) 파일도 지운다
      await save(r, fx.pc, 'lists/design/items/w_tmp.json', { id: 'w_tmp' });
      await save(r, fx.pc, 'site.json', { format: 1, logoText: 'changed' });
      const all = await api(r, 'POST', '/api/history/restore', { commit: p2.body.commit });
      expect(all.status).toBe(200);
      expect(fs.existsSync(cpath(fx.pc, 'lists/design/items/w_tmp.json'))).toBe(false);
      expect(fs.existsSync(path.join(fx.pc, 'content', 'lists', 'design', 'items'))).toBe(false);
      expect(readJsonFile(cpath(fx.pc, 'site.json'))).toMatchObject({ logoText: 'Yerin' });
      expect(readJsonFile(cpath(fx.pc, 'pages/home.json'))).toMatchObject({ title: 'v2' });
      expect((await api(r, 'GET', '/api/changes')).body.files).toEqual([]);

      const toFirst = await api(r, 'POST', '/api/history/restore', { commit: fx.firstCommit });
      expect(toFirst.status).toBe(200);
      expect(fs.existsSync(cpath(fx.pc, 'pages/about.json'))).toBe(false);
      const changes = (await api(r, 'GET', '/api/changes')).body.files.map((f: any) => [f.path, f.status]);
      expect(changes).toEqual([
        ['pages/about.json', 'deleted'],
        ['pages/home.json', 'modified'],
      ]);
      // 되돌린 것은 게시 안 한 수정이라 게시할 수 있다
      const pub = await api(r, 'POST', '/api/publish', { message: '처음으로 되돌림' });
      expect(pub.status).toBe(200);
      expect(remoteHead(fx)).toBe(pub.body.commit);

      expect((await api(r, 'POST', '/api/history/restore', { commit: 'zzz' })).status).toBe(400);
      expect((await api(r, 'POST', '/api/history/restore', { commit: 'deadbeefdeadbeef' })).status).toBe(404);
      expect((await api(r, 'POST', '/api/history/restore', { commit: fx.firstCommit, path: '../x.json' })).status).toBe(400);
    },
    T,
  );
});

describe('discard', () => {
  it(
    'throws away unpublished edits, new files and deletions',
    async () => {
      const { fx, r } = await setup();
      await save(r, fx.pc, 'pages/home.json', { changed: true });
      await save(r, fx.pc, 'lists/new/list.json', { id: 'new' });
      const del = await api(r, 'PUT', '/api/content', { deletes: [{ path: 'site.json', baseRev: rev(fx.pc, 'site.json') }] });
      expect(del.status).toBe(200);
      expect((await api(r, 'GET', '/api/changes')).body.files).toHaveLength(3);

      const res = await api(r, 'POST', '/api/discard');
      expect(res).toEqual({ status: 200, body: { ok: true } });
      expect(readJsonFile(cpath(fx.pc, 'pages/home.json'))).toMatchObject({ title: 'Home' });
      expect(fs.existsSync(cpath(fx.pc, 'site.json'))).toBe(true);
      expect(fs.existsSync(path.join(fx.pc, 'content', 'lists', 'new'))).toBe(false);
      expect(git(fx.pc, 'status', '--porcelain', '--', 'content')).toBe('');
      expect((await api(r, 'GET', '/api/state')).body.repo.dirty).toBe(0);
    },
    T,
  );
});

describe('sync (최신 내용 받기)', () => {
  it(
    'pulls remote changes and keeps unpublished local edits',
    async () => {
      const { fx, r } = await setup();
      publishFromOther(fx, 'lists/design/list.json', { format: 1, id: 'design', name: 'Renamed elsewhere' });
      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'local draft', rows: [] });

      const res = await api(r, 'POST', '/api/sync');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ ok: true, id: 'sync' });
      expect(readJsonFile(cpath(fx.pc, 'lists/design/list.json'))).toMatchObject({ name: 'Renamed elsewhere' });
      expect(readJsonFile(cpath(fx.pc, 'pages/home.json'))).toMatchObject({ title: 'local draft' });
    },
    T,
  );

  it(
    'same file changed on both sides: keeps this PC\'s version and reports E_CONFLICT',
    async () => {
      const { fx, r } = await setup();
      publishFromOther(fx, 'pages/home.json', { format: 1, id: 'home', title: 'remote', rows: [] });
      publishFromOther(fx, 'site.json', { format: 1, logoText: 'remote logo' }, 'other edit 2');
      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'local', rows: [] });

      const res = await api(r, 'POST', '/api/sync');
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ ok: false, code: 'E_CONFLICT', id: 'sync', conflicts: ['pages/home.json'] });
      // 깨진 JSON(겹침 표시)이 남지 않고 이 PC의 수정이 남는다
      expect(readJsonFile(cpath(fx.pc, 'pages/home.json'))).toMatchObject({ title: 'local' });
      expect(readJsonFile(cpath(fx.pc, 'site.json'))).toMatchObject({ logoText: 'remote logo' });
      expect(git(fx.pc, 'diff', '--name-only', '--diff-filter=U')).toBe('');
      const content = await api(r, 'GET', '/api/content');
      expect(Object.values(content.body.files).some((f: any) => f.parseError)).toBe(false);
    },
    T,
  );

  it(
    'startup reuses a fresh launcher result',
    async () => {
      const { fx, r } = await setup();
      writeJson(path.join(fx.pc, '.editor', 'last-sync.json'), {
        at: new Date().toISOString(),
        ok: false,
        code: 'E_OFFLINE',
        message: '인터넷에 연결할 수 없어요',
      });
      const res = await api(r, 'POST', '/api/startup');
      expect(res.status).toBe(200);
      expect(res.body.steps.map((s: any) => s.id)).toEqual(['sync', 'media', 'apply']);
      expect(res.body.steps[0]).toEqual({ id: 'sync', ok: false, code: 'E_OFFLINE', message: '인터넷에 연결할 수 없어요' });
      expect(res.body.steps[1]).toMatchObject({ id: 'media', ok: true, local: true });
      expect(res.body.steps[2]).toMatchObject({ id: 'apply', ok: false, code: 'E_APPLY_NOT_SET', unread: 0 });
    },
    T,
  );
});

describe('최신 게시로 맞추기 (POST /api/latest)', () => {
  const stashes = (root: string) => git(root, 'stash', 'list', '--format=%s');

  it(
    '게시 안 한 수정은 따로 보관하고, 다른 PC에서 게시한 최신 내용으로 바꾼다',
    async () => {
      const { fx, r } = await setup();
      publishFromOther(fx, 'pages/home.json', { format: 1, id: 'home', title: 'remote', rows: [] });
      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'local', rows: [] });
      await save(r, fx.pc, 'lists/design/items/w_new.json', { format: 1, id: 'w_new' });

      const res = await api(r, 'POST', '/api/latest');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ ok: true, backup: true });
      expect(readJsonFile(cpath(fx.pc, 'pages/home.json'))).toMatchObject({ title: 'remote' });
      expect(fs.existsSync(cpath(fx.pc, 'lists/design/items/w_new.json'))).toBe(false);
      expect(git(fx.pc, 'status', '--porcelain', '--', 'content')).toBe('');
      // 버린 수정은 stash에 남아 되살릴 수 있다
      expect(stashes(fx.pc)).toContain('최신 게시로 맞추기 전 보관');
      expect(git(fx.pc, 'show', 'stash@{0}:content/pages/home.json')).toContain('"local"');
      expect(git(fx.pc, 'show', 'stash@{0}^3:content/lists/design/items/w_new.json')).toContain('w_new');
    },
    T,
  );

  it(
    '시작할 때 겹쳐서 이 PC 쪽을 남긴 파일도 최신 게시 내용으로 바꾼다',
    async () => {
      const { fx, r } = await setup();
      publishFromOther(fx, 'pages/home.json', { format: 1, id: 'home', title: 'remote', rows: [] });
      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'local', rows: [] });
      expect((await api(r, 'POST', '/api/sync')).body).toMatchObject({ code: 'E_CONFLICT' });
      expect(readJsonFile(cpath(fx.pc, 'pages/home.json'))).toMatchObject({ title: 'local' });

      const res = await api(r, 'POST', '/api/latest');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(readJsonFile(cpath(fx.pc, 'pages/home.json'))).toMatchObject({ title: 'remote' });
      expect(git(fx.pc, 'status', '--porcelain', '--', 'content')).toBe('');
    },
    T,
  );

  it(
    '게시 안 한 수정이 없으면 받기만 하고 보관하지 않는다',
    async () => {
      const { fx, r } = await setup();
      publishFromOther(fx, 'lists/design/list.json', { format: 1, id: 'design', name: 'Renamed elsewhere' });

      const res = await api(r, 'POST', '/api/latest');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ ok: true, backup: false });
      expect(readJsonFile(cpath(fx.pc, 'lists/design/list.json'))).toMatchObject({ name: 'Renamed elsewhere' });
      expect(stashes(fx.pc)).toBe('');
    },
    T,
  );

  it(
    '올리기에 실패해 PC에만 남은 게시와 content/ 밖의 파일은 그대로 둔다',
    async () => {
      const { fx, r } = await setup();
      writeJson(cpath(fx.pc, 'lists/design/list.json'), { format: 1, id: 'design', name: 'committed here' });
      git(fx.pc, 'commit', '-q', '-am', 'not uploaded yet');
      writeJson(path.join(fx.pc, 'site.config.json'), { siteUrl: '', mediaBaseUrl: '', applyUrl: '', branch: 'main', dev: true });
      publishFromOther(fx, 'pages/home.json', { format: 1, id: 'home', title: 'remote', rows: [] });

      const res = await api(r, 'POST', '/api/latest');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ ok: true, backup: false });
      expect(readJsonFile(cpath(fx.pc, 'pages/home.json'))).toMatchObject({ title: 'remote' });
      expect(readJsonFile(cpath(fx.pc, 'lists/design/list.json'))).toMatchObject({ name: 'committed here' });
      expect(git(fx.pc, 'rev-list', '--count', 'origin/main..HEAD')).toBe('1');
      expect(readJsonFile(path.join(fx.pc, 'site.config.json'))).toMatchObject({ dev: true });
    },
    T,
  );

  it(
    '받다가 실패하면 보관한 수정을 되돌려 놓는다',
    async () => {
      const { fx, r } = await setup();
      writeJson(cpath(fx.pc, 'pages/home.json'), { format: 1, id: 'home', title: 'committed here', rows: [] });
      git(fx.pc, 'commit', '-q', '-am', 'not uploaded yet');
      await save(r, fx.pc, 'site.json', { format: 1, logoText: 'local draft', pageOrder: ['home'] });
      publishFromOther(fx, 'pages/home.json', { format: 1, id: 'home', title: 'remote', rows: [] });
      const before = git(fx.pc, 'rev-parse', 'HEAD');

      const res = await api(r, 'POST', '/api/latest');
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ ok: false, code: 'E_CONFLICT' });
      expect(git(fx.pc, 'rev-parse', 'HEAD')).toBe(before);
      expect(readJsonFile(cpath(fx.pc, 'site.json'))).toMatchObject({ logoText: 'local draft' });
      expect(stashes(fx.pc)).toBe('');
    },
    T,
  );
});

describe('겹쳐서 이 PC 쪽을 남긴 파일은 게시 전에 경고한다', () => {
  /** 다른 PC가 home.json을 고쳐 게시했는데, 이 PC에도 게시 안 한 home.json 수정이 있어서 받기에서 겹친 상태 */
  async function keptHome() {
    const { fx, r } = await setup();
    publishFromOther(fx, 'pages/home.json', { format: 1, id: 'home', title: 'remote', rows: [] });
    await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'local', rows: [] });
    expect((await api(r, 'POST', '/api/sync')).body).toMatchObject({ code: 'E_CONFLICT', conflicts: ['pages/home.json'] });
    return { fx, r };
  }

  it(
    '바뀐 곳 목록에 겹친 파일을 알려 준다',
    async () => {
      const { r } = await keptHome();
      const res = await api(r, 'GET', '/api/changes');
      expect(res.status).toBe(200);
      expect(res.body.kept).toEqual(['pages/home.json']);
    },
    T,
  );

  it(
    '확인 없이 게시하면 막고, 확인하면 이 PC의 내용으로 게시한다',
    async () => {
      const { fx, r } = await keptHome();
      const head = remoteHead(fx);

      const refused = await api(r, 'POST', '/api/publish', { message: 'try' });
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ ok: false, code: 'E_KEPT', kept: ['pages/home.json'] });
      expect(remoteHead(fx)).toBe(head);
      expect(git(fx.pc, 'rev-list', '--count', 'origin/main..HEAD')).toBe('0');

      const ok = await api(r, 'POST', '/api/publish', { message: 'overwrite', overwriteKept: true });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(remoteHead(fx)).not.toBe(head);
      expect(git(fx.remote, 'show', 'main:content/pages/home.json')).toContain('"local"');
      expect((await api(r, 'GET', '/api/changes')).body.kept).toEqual([]);

      // 게시한 뒤에 같은 파일을 다시 고치는 건 평범한 수정이다
      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'local 2', rows: [] });
      expect((await api(r, 'GET', '/api/changes')).body.kept).toEqual([]);
      expect((await api(r, 'POST', '/api/publish', { message: 'normal' })).status).toBe(200);
    },
    T,
  );

  it(
    '최신 게시 받기나 수정 버리기를 하면 경고가 사라진다',
    async () => {
      const { fx, r } = await keptHome();
      expect((await api(r, 'POST', '/api/latest')).status).toBe(200);
      expect((await api(r, 'GET', '/api/changes')).body.kept).toEqual([]);
      // 그다음 같은 파일을 고쳐도 경고하지 않는다
      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'after latest', rows: [] });
      expect((await api(r, 'GET', '/api/changes')).body.kept).toEqual([]);
    },
    T,
  );

  it(
    '겹친 파일을 손으로 최신 게시와 같게 되돌려도 경고가 사라진다',
    async () => {
      const { fx, r } = await keptHome();
      expect((await api(r, 'POST', '/api/discard')).status).toBe(200);
      expect((await api(r, 'GET', '/api/changes')).body.kept).toEqual([]);
      await save(r, fx.pc, 'pages/home.json', { format: 1, id: 'home', title: 'after discard', rows: [] });
      expect((await api(r, 'GET', '/api/changes')).body.kept).toEqual([]);
    },
    T,
  );
});

describe('changes without any commit', () => {
  it(
    'reports every content file as added',
    async () => {
      isolateGit();
      const root = tempDir('nocommit');
      extraDirs.push(root);
      git(root, 'init', '-q', '-b', 'main');
      writeJson(cpath(root, 'site.json'), { format: 1 });
      writeJson(cpath(root, 'pages/home.json'), { id: 'home' });
      fs.writeFileSync(cpath(root, 'pages/bad.json'), '{oops');
      r = await startApp(root);
      const res = await api(r, 'GET', '/api/changes');
      expect(res.status).toBe(200);
      expect(res.body.files).toEqual([
        { path: 'pages/bad.json', status: 'added', before: null, after: null, parseError: true },
        { path: 'pages/home.json', status: 'added', before: null, after: { id: 'home' } },
        { path: 'site.json', status: 'added', before: null, after: { format: 1 } },
      ]);
      expect((await api(r, 'GET', '/api/history')).body.items).toEqual([]);
      expect((await api(r, 'GET', '/api/state')).body.repo).toMatchObject({ branch: 'main', head: '', dirty: 3, ahead: 0 });
      expect((await api(r, 'POST', '/api/discard')).body.code).toBe('E_NO_HISTORY');
    },
    T,
  );

  it(
    'E_NOT_REPO outside a git repository',
    async () => {
      const root = tempDir('norepo');
      extraDirs.push(root);
      r = await startApp(root);
      const res = await api(r, 'GET', '/api/changes');
      expect(res.body.code).toBe('E_NOT_REPO');
      const state = await api(r, 'GET', '/api/state');
      expect(state.body.repo).toMatchObject({ dirty: 0, error: 'E_NOT_REPO' });
    },
    T,
  );
});
