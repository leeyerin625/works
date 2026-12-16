/**
 * 게시·게시 기록·되돌리기·바뀐 내용 보기. 모두 content/ 폴더만 다룬다.
 */
import fsp from 'node:fs/promises';
import {
  checkRepo,
  classifyGitError,
  cleanupStaleState,
  deniedAccount,
  deniedMessage,
  gitDetail,
  isLoginProblem,
  keepLocalVersions,
  pinWorkingAccount,
  readKept,
  rebaseInProgress,
  remoteOwner,
  runGit,
  syncRepo,
  unmergedPaths,
  writeKept,
  type GitResult,
} from './sync-core.mjs';
import { ApiError } from './http';
import { CONTENT_DIR, contentFile, contentRoot, deleteContentFile, validateContentPath, writeFileAtomic } from './content-files';

export { runGit };

/** git 실패 → ApiError (detail: git 출력 마지막 20줄) */
export function gitFail(code: string, r?: GitResult | null, extra: Record<string, unknown> = {}): ApiError {
  const status =
    code === 'E_NO_GIT' || code === 'E_NOT_REPO'
      ? 500
      : code === 'E_OFFLINE' || code === 'E_AUTH' || code === 'E_DENIED' || code === 'E_PUSH'
        ? 502
        : code === 'E_MERGE' || code === 'E_CONFLICT'
          ? 409
          : code === 'E_SECRET' || code === 'E_GIT_IDENTITY'
            ? 422
            : 500;
  const account = code === 'E_DENIED' && r ? deniedAccount(r) : '';
  return new ApiError(status, code, undefined, { ...(r ? { detail: gitDetail(r) } : {}), ...(account ? { account } : {}), ...extra });
}

/** 권한 없음(E_DENIED) 안내에 로그인한 계정과 저장소 주인 이름을 넣는다 */
async function withDeniedMessage(root: string, e: ApiError): Promise<ApiError> {
  const account = typeof e.extra.account === 'string' ? e.extra.account : '';
  return new ApiError(e.status, e.code, deniedMessage(account, await remoteOwner(root)), e.extra);
}

async function git(root: string, args: string[], opts?: Parameters<typeof runGit>[2]): Promise<GitResult> {
  const r = await runGit(root, args, opts);
  if (r.notFound) throw gitFail('E_NO_GIT', r);
  return r;
}

/** git이 없거나 저장소가 아니면 던진다 */
export async function requireRepo(root: string): Promise<void> {
  const bad = await checkRepo(root);
  if (bad) throw gitFail(bad.code ?? 'E_NOT_REPO', null, { detail: bad.detail ?? '' });
}

export async function hasHead(root: string): Promise<boolean> {
  return (await git(root, ['rev-parse', '--verify', '-q', 'HEAD'])).code === 0;
}

/** 저장소 최상위에서 root까지의 경로 (보통 '') */
async function repoPrefix(root: string): Promise<string> {
  const r = await git(root, ['rev-parse', '--show-prefix']);
  return r.code === 0 ? r.stdout.trim() : '';
}

/** `git status --porcelain -z -uall -- content` → content/ 기준 경로 */
export async function changedContentPaths(root: string): Promise<string[]> {
  const prefix = await repoPrefix(root);
  const r = await git(root, ['status', '--porcelain', '-z', '-uall', '--', CONTENT_DIR]);
  if (r.code !== 0) throw gitFail(classifyGitError(r) ?? 'E_NOT_REPO', r);
  const parts = r.stdout.split('\0');
  const out = new Set<string>();
  const add = (p: string) => {
    const full = p.startsWith(prefix) ? p.slice(prefix.length) : p;
    if (full.startsWith(`${CONTENT_DIR}/`)) out.add(full.slice(CONTENT_DIR.length + 1));
  };
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (!entry || entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    add(entry.slice(3));
    if (xy[0] === 'R' || xy[0] === 'C') add(parts[++i] ?? '');
  }
  return [...out].sort();
}

/** 여러 blob을 한 번에 읽는다 (`git cat-file --batch`). 없으면 null. */
async function readBlobs(root: string, specs: string[]): Promise<(Buffer | null)[]> {
  if (specs.length === 0) return [];
  const r = await git(root, ['cat-file', '--batch'], { input: specs.join('\n') + '\n' });
  if (r.code !== 0) throw gitFail('E_NOT_REPO', r);
  const buf = r.stdoutBuf;
  const out: (Buffer | null)[] = [];
  let pos = 0;
  for (let i = 0; i < specs.length; i++) {
    const nl = buf.indexOf(0x0a, pos);
    if (nl < 0) {
      out.push(null);
      continue;
    }
    const header = buf.subarray(pos, nl).toString('utf8');
    pos = nl + 1;
    const m = /^[0-9a-f]+ (\w+) (\d+)$/.exec(header);
    if (!m) {
      out.push(null); // missing / ambiguous
      continue;
    }
    const size = Number(m[2]);
    out.push(m[1] === 'blob' ? Buffer.from(buf.subarray(pos, pos + size)) : null);
    pos += size + 1;
  }
  return out;
}

function parseJsonBytes(b: Buffer | null): { value: unknown; parseError: boolean } {
  if (b === null) return { value: null, parseError: false };
  try {
    return { value: JSON.parse(b.toString('utf8')), parseError: false };
  } catch {
    return { value: null, parseError: true };
  }
}

export interface ChangeEntry {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  before: unknown;
  after: unknown;
  parseError?: true;
}

/** 마지막 게시(HEAD)와 지금 content/의 차이 */
export async function contentChanges(root: string): Promise<ChangeEntry[]> {
  await requireRepo(root);
  const paths = await changedContentPaths(root);
  const prefix = await repoPrefix(root);
  const head = await hasHead(root);
  const befores = head ? await readBlobs(root, paths.map((p) => `HEAD:${prefix}${CONTENT_DIR}/${p}`)) : paths.map(() => null);
  const files: ChangeEntry[] = [];
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    const beforeBytes = befores[i] ?? null;
    let afterBytes: Buffer | null = null;
    try {
      afterBytes = await fsp.readFile(contentFile(root, p));
    } catch {
      afterBytes = null;
    }
    if (beforeBytes === null && afterBytes === null) continue;
    if (beforeBytes !== null && afterBytes !== null && beforeBytes.equals(afterBytes)) continue;
    const before = parseJsonBytes(beforeBytes);
    const after = parseJsonBytes(afterBytes);
    const entry: ChangeEntry = {
      path: p,
      status: beforeBytes === null ? 'added' : afterBytes === null ? 'deleted' : 'modified',
      before: before.value,
      after: after.value,
    };
    if (before.parseError || after.parseError) entry.parseError = true;
    files.push(entry);
  }
  return files;
}

export async function aheadCount(root: string, branch: string): Promise<number> {
  if (!(await hasHead(root))) return 0;
  const remote = await git(root, ['rev-parse', '--verify', '-q', `refs/remotes/origin/${branch}`]);
  const range = remote.code === 0 ? [`refs/remotes/origin/${branch}..HEAD`] : ['HEAD'];
  const r = await git(root, ['rev-list', '--count', ...range]);
  return r.code === 0 ? Number(r.stdout.trim()) || 0 : 0;
}

export interface Unpublished {
  /** 이 PC에서 게시했지만 아직 사이트(GitHub)에 올라가지 않은 게시 수 */
  count: number;
  /** 그 게시 메모 (최근 것부터 5개) */
  messages: string[];
}

/**
 * 게시하다 올리기에서 실패하면 커밋만 PC에 남는다. 그러면 content/는 마지막 커밋과 같아서
 * "바뀐 곳"(contentChanges)에는 안 보이므로 따로 센다: 받아 둔 origin/<branch> 이후의 content/ 커밋.
 */
export async function unpublished(root: string, branch: string): Promise<Unpublished> {
  const none: Unpublished = { count: 0, messages: [] };
  if (!(await hasHead(root))) return none;
  const remote = await git(root, ['rev-parse', '--verify', '-q', `refs/remotes/origin/${branch}`]);
  if (remote.code !== 0) return none;
  const r = await git(root, ['log', '--format=%s', `refs/remotes/origin/${branch}..HEAD`, '--', CONTENT_DIR]);
  if (r.code !== 0) return none;
  const messages = r.stdout
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  return { count: messages.length, messages: messages.slice(0, 5) };
}

export interface RepoState {
  branch: string;
  head: string;
  dirty: number;
  ahead: number;
  error?: string;
}

export async function repoState(root: string, branch: string): Promise<RepoState> {
  const empty: RepoState = { branch: '', head: '', dirty: 0, ahead: 0 };
  const bad = await checkRepo(root);
  if (bad) return { ...empty, error: bad.code };
  const b = await git(root, ['branch', '--show-current']);
  const head = (await hasHead(root)) ? (await git(root, ['rev-parse', '--short=7', 'HEAD'])).stdout.trim() : '';
  const dirty = (await changedContentPaths(root)).length;
  return { branch: b.stdout.trim(), head, dirty, ahead: await aheadCount(root, branch) };
}

export interface HistoryItem {
  commit: string;
  date: string;
  message: string;
  author: string;
}

/** content/를 바꾼 최근 커밋 20개 */
export async function history(root: string, limit = 20): Promise<HistoryItem[]> {
  await requireRepo(root);
  if (!(await hasHead(root))) return [];
  const r = await git(root, ['log', `-n${limit}`, '--format=%H%x1f%cI%x1f%an%x1f%s%x1e', '--', CONTENT_DIR]);
  if (r.code !== 0) throw gitFail('E_NOT_REPO', r);
  return r.stdout
    .split('\x1e')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((rec) => {
      const [commit = '', date = '', author = '', message = ''] = rec.split('\x1f');
      return { commit, date, message, author };
    });
}

async function resolveCommit(root: string, commit: unknown): Promise<string> {
  if (typeof commit !== 'string' || !/^[0-9a-fA-F]{4,64}$/.test(commit)) throw new ApiError(400, 'E_BAD_REQUEST');
  const r = await git(root, ['rev-parse', '--verify', '-q', `${commit}^{commit}`]);
  if (r.code !== 0) throw new ApiError(404, 'E_NOT_FOUND');
  return r.stdout.trim();
}

async function commitHasContent(root: string, sha: string): Promise<boolean> {
  const prefix = await repoPrefix(root);
  const r = await git(root, ['ls-tree', '--name-only', sha, '--', `${prefix}${CONTENT_DIR}`]);
  return r.code === 0 && r.stdout.trim() !== '';
}

/** content/를 sha 시점과 똑같이 만든다 (그 시점에 없던 파일은 지운다) */
async function checkoutContent(root: string, sha: string): Promise<void> {
  if (await commitHasContent(root, sha)) {
    const r = await git(root, ['checkout', '--no-overlay', sha, '--', CONTENT_DIR]);
    if (r.code !== 0) throw gitFail('E_RESTORE', r);
  } else {
    await git(root, ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', CONTENT_DIR]);
    await fsp.rm(contentRoot(root), { recursive: true, force: true });
  }
  const clean = await git(root, ['clean', '-f', '-d', '-q', '--', CONTENT_DIR]);
  if (clean.code !== 0) throw gitFail('E_RESTORE', clean);
}

/** 게시 기록으로 되돌리기. path가 없으면 content/ 전체. 게시 안 한 수정이 된다. */
export async function restore(root: string, commit: unknown, relPath?: unknown): Promise<void> {
  await requireRepo(root);
  const sha = await resolveCommit(root, commit);
  if (relPath === undefined || relPath === null || relPath === '') {
    await checkoutContent(root, sha);
    return;
  }
  const rel = validateContentPath(relPath);
  if (!rel) throw new ApiError(400, 'E_BAD_PATH');
  const prefix = await repoPrefix(root);
  const [blob] = await readBlobs(root, [`${sha}:${prefix}${CONTENT_DIR}/${rel}`]);
  if (blob) await writeFileAtomic(root, contentFile(root, rel), blob);
  else await deleteContentFile(root, rel);
}

/** 게시 안 한 수정 버리기 */
export async function discard(root: string, branch = 'main'): Promise<void> {
  await requireRepo(root);
  if (!(await hasHead(root))) throw new ApiError(409, 'E_NO_HISTORY');
  await checkoutContent(root, 'HEAD');
  await keptPaths(root, branch);
}

/**
 * 받기에서 겹쳐 이 PC 쪽을 남긴 content 파일 중 아직 게시하지 않은 것 (content/ 기준 경로).
 * 그대로 게시하면 다른 곳에서 게시한 수정을 되돌리므로 게시 전에 경고한다.
 * 게시할 것이 없어진 파일(버렸거나 최신 게시로 맞춘 파일)은 기록에서 지운다.
 */
export async function keptPaths(root: string, branch: string): Promise<string[]> {
  const kept = readKept(root);
  const keys = Object.keys(kept);
  if (!keys.length) return [];
  const prefix = await repoPrefix(root);
  const toContent = (p: string) => {
    const full = p.startsWith(prefix) ? p.slice(prefix.length) : p;
    return full.startsWith(`${CONTENT_DIR}/`) ? full.slice(CONTENT_DIR.length + 1) : null;
  };
  // 게시하면 올라갈 것: 고친 파일 + 올리기에 실패해 PC에만 남은 커밋
  const pending = new Set(await changedContentPaths(root));
  if ((await aheadCount(root, branch)) > 0) {
    const d = await git(root, ['diff', '--name-only', '-z', `refs/remotes/origin/${branch}...HEAD`, '--', CONTENT_DIR]);
    for (const p of d.stdout.split('\0')) {
      const c = p && toContent(p);
      if (c) pending.add(c);
    }
  }
  const still: Record<string, string> = {};
  const out: string[] = [];
  for (const k of keys) {
    const c = toContent(k);
    if (c && pending.has(c)) {
      still[k] = kept[k]!;
      out.push(c);
    }
  }
  if (out.length !== keys.length) writeKept(root, still);
  return out.sort();
}

/** 겹침 기록에서 content/ 기준 경로들을 지운다 (이 PC의 내용으로 게시하기로 했을 때) */
async function forgetKept(root: string, paths: string[]): Promise<void> {
  if (!paths.length) return;
  const prefix = await repoPrefix(root);
  const gone = new Set(paths.map((p) => `${prefix}${CONTENT_DIR}/${p}`));
  const kept = readKept(root);
  writeKept(root, Object.fromEntries(Object.entries(kept).filter(([k]) => !gone.has(k))));
}

const LATEST_STASH = '최신 게시로 맞추기 전 보관';

/**
 * 최신 게시로 맞추기: 이 PC에서 게시 안 한 수정(content/)은 stash에 보관해 두고, GitHub의 최신 게시를 받는다.
 * 다른 PC에서 게시한 내용이 이 PC의 수정에 가려 보이지 않을 때 쓴다.
 * 올리기에 실패해 PC에만 남은 게시(커밋)와 content/ 밖의 파일은 그대로 둔다.
 * 받다가 실패하면 보관한 수정을 되돌려 놓고 던진다.
 */
export async function updateToLatest(root: string, branch: string): Promise<{ backup: boolean }> {
  await requireRepo(root);
  if (!(await hasHead(root))) throw new ApiError(409, 'E_NO_HISTORY');
  await cleanupStaleState(root);
  const status = await git(root, ['status', '--porcelain', '--untracked-files=all', '--', CONTENT_DIR]);
  if (status.code !== 0) throw gitFail('E_SYNC', status);
  const backup = status.stdout.trim() !== '';
  const before = (await git(root, ['rev-parse', 'HEAD'])).stdout.trim();
  const label = `${LATEST_STASH} ${new Date().toISOString()}`;
  if (backup) {
    const st = await git(root, ['stash', 'push', '--include-untracked', '-m', label, '--', CONTENT_DIR]);
    if (st.code !== 0) throw gitFail('E_SYNC', st);
  }
  const r = await syncRepo(root, { branch });
  const after = r.ok ? '' : (await git(root, ['rev-parse', 'HEAD'])).stdout.trim();
  // 실패해도 최신 게시는 받았고 content/ 밖의 파일만 겹쳤으면(개발 PC) content/는 최신이다
  if (r.ok || after !== before) {
    await keptPaths(root, branch);
    return { backup };
  }
  if (backup) await popStash(root, label);
  const code = r.code ?? 'E_SYNC';
  throw new ApiError(gitFail(code).status, code, r.message, {
    ...(r.detail ? { detail: r.detail } : {}),
    ...(r.conflicts ? { conflicts: stripContent(r.conflicts) } : {}),
  });
}

/** 메시지가 label인 stash를 꺼낸다 */
async function popStash(root: string, label: string): Promise<void> {
  const list = await git(root, ['stash', 'list', '--format=%gd%x1f%s']);
  const ref = list.stdout
    .split('\n')
    .map((l) => l.split('\x1f'))
    .find(([, s]) => s?.trim().endsWith(label))?.[0];
  if (ref) await git(root, ['stash', 'pop', '-q', ref]);
}

async function stagedPaths(root: string): Promise<string[]> {
  const prefix = await repoPrefix(root);
  const r = await git(root, ['diff', '--cached', '--name-only', '--no-renames', '-z']);
  if (r.code !== 0) throw gitFail('E_PUBLISH', r);
  return r.stdout
    .split('\0')
    .filter(Boolean)
    .map((p) => (p.startsWith(prefix) ? p.slice(prefix.length) : p));
}

async function configValue(root: string, key: string): Promise<string> {
  const r = await git(root, ['config', '--get', key]);
  return r.code === 0 ? r.stdout.trim() : '';
}

async function hasIdentity(root: string): Promise<boolean> {
  const env = process.env;
  const name = (await configValue(root, 'user.name')) || (env.GIT_AUTHOR_NAME && env.GIT_COMMITTER_NAME) || '';
  const email = (await configValue(root, 'user.email')) || (env.GIT_AUTHOR_EMAIL && env.GIT_COMMITTER_EMAIL) || '';
  return Boolean(name.trim() && email.trim());
}

const stripContent = (paths: string[]) =>
  paths.map((p) => (p.startsWith(`${CONTENT_DIR}/`) ? p.slice(CONTENT_DIR.length + 1) : p));

/** 게시 직전 최신 내용 받기 (`git pull --rebase`). 합칠 수 없으면 되돌리고 E_MERGE. */
async function pullBeforePush(root: string, branch: string): Promise<void> {
  const pull = await git(root, ['pull', '--rebase', '--autostash', 'origin', branch], { timeout: 120_000 });
  if (pull.code === 0) {
    const left = await unmergedPaths(root);
    if (left.length) await keepLocalVersions(root, left);
    return;
  }
  // 온라인에 아직 아무것도 없음 → 그대로 올린다
  if (/couldn't find remote ref/i.test(pull.stderr)) return;
  if (await rebaseInProgress(root)) {
    const conflicts = await unmergedPaths(root);
    await git(root, ['rebase', '--abort']);
    throw gitFail('E_MERGE', pull, { conflicts: stripContent(conflicts) });
  }
  const left = await unmergedPaths(root);
  if (left.length) await keepLocalVersions(root, left);
  const code = classifyGitError(pull);
  throw gitFail(code === 'E_CONFLICT' ? 'E_MERGE' : (code ?? 'E_PUSH'), pull);
}

export interface PublishOptions {
  message: string;
  branch: string;
  /** .editor/keys.json의 비밀 값들 */
  secrets: string[];
  /** 받기에서 겹쳐 이 PC 쪽을 남긴 파일이 있어도 이 PC의 내용으로 게시한다 (담당자가 경고를 보고 고른 경우) */
  overwriteKept?: boolean;
}

export type PublishResult = { ok: true; nothing: true } | { ok: true; commit: string };

/**
 * 게시: content/만 스테이지 → 비밀 검사 → 커밋 → pull --rebase → push.
 * 호출하는 쪽이 저장소 잠금을 잡고 부른다.
 */
export async function publish(root: string, opts: PublishOptions): Promise<PublishResult> {
  await requireRepo(root);
  await cleanupStaleState(root);
  const branch = opts.branch || 'main';

  // 0. 받기에서 겹쳐 이 PC 쪽을 남긴 파일은 다른 곳의 게시를 되돌린다 → 담당자가 고르기 전에는 올리지 않는다
  const kept = await keptPaths(root, branch);
  if (kept.length && !opts.overwriteKept) throw new ApiError(409, 'E_KEPT', undefined, { kept });

  // 1. content/만 스테이지
  const add = await git(root, ['add', '-A', '--', CONTENT_DIR]);
  if (add.code !== 0 && !/did not match any files/i.test(add.stderr)) throw gitFail('E_PUBLISH', add);
  const staged = await stagedPaths(root);
  if (staged.some((p) => p === '.editor' || p.startsWith('.editor/'))) throw gitFail('E_SECRET');
  const secrets = opts.secrets.filter((s) => s !== '');
  if (secrets.length && staged.length) {
    const diff = await git(root, ['diff', '--cached', '--no-color', '--no-ext-diff', '--text']);
    if (diff.code !== 0) throw gitFail('E_PUBLISH', diff);
    if (secrets.some((s) => diff.stdout.includes(s))) throw gitFail('E_SECRET');
  }

  // 2. 바뀐 것이 없으면 끝 (전에 올리다 실패한 게시가 남아 있으면 그것만 올린다)
  const contentStaged = staged.filter((p) => p.startsWith(`${CONTENT_DIR}/`));
  if (contentStaged.length === 0) {
    if ((await aheadCount(root, branch)) === 0) return { ok: true, nothing: true };
  } else {
    // 3. 커밋 (작성자는 PC의 git 설정)
    if (!(await hasIdentity(root))) throw gitFail('E_GIT_IDENTITY');
    const message = opts.message.trim() || '사이트 내용 수정';
    const commit = await git(root, ['commit', '-q', '-F', '-', '--', CONTENT_DIR], { input: message });
    if (commit.code !== 0) {
      if (/please tell me who you are|author identity unknown|empty ident/i.test(commit.stderr)) {
        throw gitFail('E_GIT_IDENTITY', commit);
      }
      throw gitFail('E_PUBLISH', commit);
    }
  }

  // 4·5. 최신 내용 받기 → 올리기
  //  - 그사이 누가 먼저 올렸으면 한 번 더
  //  - 로그인·권한 문제면 저장된 계정 중 되는 계정을 골라 한 번 더 (pinWorkingAccount)
  // 여기서 실패해도 커밋은 PC에 남고, 다음 게시 때 같이 올라간다 (unpublished()가 알려 준다).
  let retriedReject = false;
  let triedAccounts = false;
  for (;;) {
    try {
      await pullBeforePush(root, branch);
      const push = await git(root, ['push', 'origin', `HEAD:${branch}`], { timeout: 120_000 });
      if (push.code === 0) break;
      const rejected = /\[rejected\]|non-fast-forward|fetch first|failed to update ref/i.test(push.stderr);
      if (rejected && !retriedReject) {
        retriedReject = true;
        continue;
      }
      const code = classifyGitError(push);
      throw gitFail(code === 'E_AUTH' || code === 'E_DENIED' || code === 'E_OFFLINE' || code === 'E_NOT_REPO' ? code : 'E_PUSH', push);
    } catch (e) {
      if (!(e instanceof ApiError) || !isLoginProblem(e.code)) throw e;
      if (!triedAccounts) {
        triedAccounts = true;
        if (await pinWorkingAccount(root, branch)) continue;
      }
      throw e.code === 'E_DENIED' ? await withDeniedMessage(root, e) : e;
    }
  }
  await forgetKept(root, kept);
  const head = await git(root, ['rev-parse', 'HEAD']);
  return { ok: true, commit: head.stdout.trim() };
}

/** 게시된 커밋이 사이트에 반영된 커밋에 포함되는지 */
export async function isAncestor(root: string, commit: string, of: string): Promise<boolean> {
  if (!/^[0-9a-f]{4,64}$/i.test(commit) || !/^[0-9a-f]{4,64}$/i.test(of)) return false;
  const r = await runGit(root, ['merge-base', '--is-ancestor', commit, of]);
  return r.code === 0;
}

/** `git count-objects -v`의 size + size-pack (KiB) → 바이트 */
export async function repoBytes(root: string): Promise<number | null> {
  const r = await runGit(root, ['count-objects', '-v']);
  if (r.code !== 0) return null;
  const num = (k: string) => Number(new RegExp(`^${k}: (\\d+)`, 'm').exec(r.stdout)?.[1] ?? 0);
  return (num('size') + num('size-pack')) * 1024;
}

const KEY_GREP = '"key": *"[^"]+"|media:[A-Za-z0-9/_-]+';

/** 최근 게시 n개의 content/ 전체에서 이미지 키 문자열을 모은다 (git grep) */
export async function mediaRefsInHistory(root: string, n = 20): Promise<string> {
  const check = await checkRepo(root);
  if (check) return '';
  if (!(await hasHead(root))) return '';
  const log = await git(root, ['log', `-n${n}`, '--format=%H', '--', CONTENT_DIR]);
  if (log.code !== 0) throw gitFail('E_NOT_REPO', log);
  const prefix = await repoPrefix(root);
  const chunks: string[] = [];
  for (const sha of log.stdout.split(/\s+/).filter(Boolean)) {
    const r = await git(root, ['grep', '-h', '-o', '-E', KEY_GREP, sha, '--', `${prefix}${CONTENT_DIR}`]);
    if (r.code === 0) chunks.push(r.stdout);
    else if (r.code !== 1) throw gitFail('E_NOT_REPO', r); // 1 = 찾은 것 없음
  }
  return chunks.join('\n');
}
