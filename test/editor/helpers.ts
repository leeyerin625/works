/** 편집기 서버 시험 도우미: 임시 폴더, 서버 띄우기, git 실행 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createEditorApp, type EditorApp, type EditorAppOptions } from '../../editor/lib/app';

export function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `yerin-editor-${prefix}-`));
}

export function removeDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

export function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

export function readJsonFile(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export interface Running {
  base: string;
  port: number;
  app: EditorApp;
  close(): Promise<void>;
}

/** root로 편집기 앱을 띄운다 (임의 포트, Host 검사도 그 포트로) */
export async function startApp(root: string, extra: Partial<EditorAppOptions> = {}): Promise<Running> {
  let app: EditorApp | null = null;
  const server = http.createServer((req, res) => app!(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  app = createEditorApp({ root, port, idleMs: 0, log: () => {}, ...extra });
  return {
    base: `http://127.0.0.1:${port}`,
    port,
    app,
    close: () =>
      new Promise<void>((resolve) => {
        app?.close();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export interface ApiResult {
  status: number;
  body: Record<string, any>;
}

/** 편집 화면처럼 요청한다 (바꾸는 요청에는 X-Editor: 1) */
export async function api(
  r: Running,
  method: string,
  p: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<ApiResult> {
  const mutating = method !== 'GET' && method !== 'HEAD';
  const res = await fetch(`${r.base}${p}`, {
    method,
    headers: {
      ...(mutating ? { 'X-Editor': '1' } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed: Record<string, any>;
  try {
    parsed = JSON.parse(text) as Record<string, any>;
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, body: parsed };
}

/** 원하는 Host·Origin 머리글로 보낸다 (fetch는 Host를 못 바꾼다) */
export function rawRequest(
  port: number,
  method: string,
  p: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

// ---------- git ----------

let gitConfigured = false;

/** 이 PC의 git 설정(전역·시스템)이 시험에 끼어들지 않게 한다 */
export function isolateGit(): void {
  if (gitConfigured) return;
  const dir = tempDir('gitcfg');
  const cfg = path.join(dir, 'gitconfig');
  fs.writeFileSync(cfg, '[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
  process.env.GIT_CONFIG_GLOBAL = cfg;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  delete process.env.GIT_AUTHOR_NAME;
  delete process.env.GIT_AUTHOR_EMAIL;
  delete process.env.GIT_COMMITTER_NAME;
  delete process.env.GIT_COMMITTER_EMAIL;
  gitConfigured = true;
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function setIdentity(cwd: string, name: string): void {
  git(cwd, 'config', 'user.name', name);
  git(cwd, 'config', 'user.email', `${name.toLowerCase().replace(/\s+/g, '')}@example.test`);
}

export interface GitFixture {
  dir: string;
  remote: string;
  /** 편집기를 돌리는 PC */
  pc: string;
  /** 다른 PC */
  other: string;
  firstCommit: string;
}

/** 빈 원격(bare) + 첫 게시 + 두 PC의 clone */
export function makeGitFixture(): GitFixture {
  isolateGit();
  const dir = tempDir('git');
  const remote = path.join(dir, 'remote.git');
  git(dir, 'init', '-q', '--bare', '-b', 'main', remote);

  const seed = path.join(dir, 'seed');
  git(dir, 'clone', '-q', remote, seed);
  setIdentity(seed, 'Seed');
  fs.writeFileSync(path.join(seed, '.gitignore'), 'node_modules/\n.editor/\n');
  fs.writeFileSync(path.join(seed, '.gitattributes'), '* text=auto eol=lf\n');
  writeJson(path.join(seed, 'site.config.json'), { siteUrl: '', mediaBaseUrl: '', applyUrl: '', branch: 'main' });
  writeJson(path.join(seed, 'content', 'site.json'), { format: 1, logoText: 'Yerin', pageOrder: ['home'] });
  writeJson(path.join(seed, 'content', 'pages', 'home.json'), { format: 1, id: 'home', title: 'Home', rows: [] });
  writeJson(path.join(seed, 'content', 'lists', 'design', 'list.json'), { format: 1, id: 'design', name: 'Design' });
  git(seed, 'add', '-A');
  git(seed, 'commit', '-q', '-m', 'first');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');
  const firstCommit = git(seed, 'rev-parse', 'HEAD');

  const pc = path.join(dir, 'pc');
  git(dir, 'clone', '-q', remote, pc);
  setIdentity(pc, 'Yerin');
  const other = path.join(dir, 'other');
  git(dir, 'clone', '-q', remote, other);
  setIdentity(other, 'Other');
  return { dir, remote, pc, other, firstCommit };
}
