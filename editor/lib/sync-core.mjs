// @ts-check
/**
 * git 실행과 "최신 내용 받기"(sync). 의존성 없는 순수 Node 모듈이다.
 * 실행기(launch.mjs, npm ci 전에 돈다)와 편집기 서버(lib/git.ts)가 함께 쓴다.
 * 타입은 sync-core.d.mts.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** 화면에 보여 줄 쉬운 한국어 안내 */
export const SYNC_MESSAGES = {
  ok: '최신 내용을 받았어요',
  E_NO_GIT: '이 PC에 Git이 설치되어 있지 않아요. 개발자에게 알려 주세요.',
  E_NOT_REPO: '사이트 폴더가 GitHub와 연결되어 있지 않아요. 개발자에게 알려 주세요.',
  E_OFFLINE: '인터넷에 연결할 수 없어서 최신 내용을 받지 못했어요. 편집은 그대로 할 수 있어요.',
  E_AUTH: 'GitHub 로그인이 필요해요. GitHub 로그인을 누른 뒤 다시 시도해 주세요.',
  E_CONFLICT:
    '다른 곳에서 바뀐 내용과 이 PC에서 게시하지 않은 수정이 겹쳐서 최신 내용을 받지 못했어요. 이 PC의 수정은 그대로 있어요. 개발자에게 알려 주세요.',
  E_CONFLICT_KEPT:
    '다른 곳에서 바뀐 파일을 이 PC에서도 고친 상태라서, 그 파일은 이 PC의 수정을 남겨 두었어요. 나머지는 최신 내용을 받았어요.',
  E_SYNC: '최신 내용을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.',
};

/** 모든 git 명령에 쓰는 환경 변수. 숨은 창에서 입력을 기다리며 멈추지 않게 한다. */
export function gitEnv(extra = {}) {
  /** @type {NodeJS.ProcessEnv} */
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_OPTIONAL_LOCKS: '0',
    LC_ALL: 'C',
    ...extra,
  };
  if (!env.GIT_SSH_COMMAND && !env.GIT_SSH) env.GIT_SSH_COMMAND = 'ssh -o BatchMode=yes -o ConnectTimeout=20';
  return env;
}

/**
 * git을 실행한다. 실패해도 reject하지 않고 결과를 준다.
 * @param {string} cwd
 * @param {string[]} args
 * @param {{ timeout?: number, input?: string | Buffer, env?: Record<string, string> }} [opts]
 * @returns {Promise<import('./sync-core.d.mts').GitResult>}
 */
export function runGit(cwd, args, opts = {}) {
  const { timeout = 120_000, input, env } = opts;
  return new Promise((resolve) => {
    /** @param {any} err @param {Buffer} out @param {Buffer} errOut */
    const done = (err, out, errOut) => {
      const stdoutBuf = Buffer.isBuffer(out) ? out : Buffer.from(out ?? '');
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : -1) : 0,
        stdout: stdoutBuf.toString('utf8'),
        stdoutBuf,
        stderr: Buffer.isBuffer(errOut) ? errOut.toString('utf8') : String(errOut ?? ''),
        notFound: Boolean(err && err.code === 'ENOENT'),
        timedOut: Boolean(err && err.killed),
      });
    };
    let child;
    try {
      child = execFile(
        'git',
        args,
        { cwd, env: gitEnv(env), timeout, maxBuffer: 512 * 1024 * 1024, windowsHide: true, encoding: 'buffer' },
        done,
      );
    } catch (e) {
      done(e, Buffer.alloc(0), Buffer.from(String(/** @type {Error} */ (e).message ?? e)));
      return;
    }
    if (child.stdin) {
      child.stdin.on('error', () => {});
      if (input !== undefined) child.stdin.end(input);
      else child.stdin.end();
    }
  });
}

/** 주소 속 아이디·토큰을 가린다 */
export function maskSecrets(text) {
  return String(text)
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1***@')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,})\b/g, '***');
}

/** git 출력의 마지막 n줄 (실패 응답의 detail) */
export function gitDetail(r, lines = 20) {
  const text = typeof r === 'string' ? r : `${r.stderr ?? ''}\n${r.stdout ?? ''}`;
  return maskSecrets(text)
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== '')
    .slice(-lines)
    .join('\n');
}

const NOT_REPO_RE =
  /not a git repository|does not appear to be a git repository|no such remote|no remote repository specified|no configured push destination/i;
const CONFLICT_RE = /\bCONFLICT\b|could not apply|would be overwritten by|resolve all conflicts|needs merge|unmerged/i;
const AUTH_RE =
  /authentication failed|could not read username|could not read password|terminal prompts disabled|permission denied \(|permission to \S+ denied|\b40[13]\b|repository not found|invalid username or password|invalid credentials|bad credentials/i;
const OFFLINE_RE =
  /could not resolve host|unable to access|failed to connect|timed out|connection refused|network is unreachable|could not connect|connection reset|remote end hung up|ssl_|tls connection|proxy/i;

/**
 * git 실패를 분류한다. 모르면 null.
 * @param {import('./sync-core.d.mts').GitResult} r
 * @returns {import('./sync-core.d.mts').GitErrorCode | null}
 */
export function classifyGitError(r) {
  if (r.notFound) return 'E_NO_GIT';
  if (r.timedOut) return 'E_OFFLINE';
  const text = `${r.stderr}\n${r.stdout}`;
  if (NOT_REPO_RE.test(text)) return 'E_NOT_REPO';
  if (CONFLICT_RE.test(text)) return 'E_CONFLICT';
  if (AUTH_RE.test(text)) return 'E_AUTH';
  if (OFFLINE_RE.test(text)) return 'E_OFFLINE';
  return null;
}

/**
 * git이 있고 root가 git 작업 폴더인지 본다. 문제가 없으면 null.
 * @returns {Promise<import('./sync-core.d.mts').SyncResult | null>}
 */
export async function checkRepo(root) {
  const v = await runGit(root, ['--version'], { timeout: 20_000 });
  if (v.notFound || v.code !== 0) return failure('E_NO_GIT', v);
  const inside = await runGit(root, ['rev-parse', '--is-inside-work-tree'], { timeout: 20_000 });
  if (inside.code !== 0 || inside.stdout.trim() !== 'true') return failure('E_NOT_REPO', inside);
  return null;
}

async function gitDir(root) {
  const r = await runGit(root, ['rev-parse', '--absolute-git-dir']);
  return r.code === 0 ? r.stdout.trim() : null;
}

export async function rebaseInProgress(root) {
  const dir = await gitDir(root);
  if (!dir) return false;
  return fs.existsSync(path.join(dir, 'rebase-merge')) || fs.existsSync(path.join(dir, 'rebase-apply'));
}

/** 합치다 겹친 파일 (저장소 기준 경로) */
export async function unmergedPaths(root) {
  const r = await runGit(root, ['diff', '--name-only', '--diff-filter=U', '-z']);
  if (r.code !== 0) return [];
  return [...new Set(r.stdout.split('\0').filter(Boolean))];
}

/**
 * 자동 보관(autostash)을 다시 꺼내다 겹친 파일은 이 PC의 수정을 남긴다.
 * (stash apply에서 "theirs"가 보관해 둔 이 PC의 수정이다.) 보관 항목은 만약을 위해 지우지 않는다.
 */
export async function keepLocalVersions(root, paths) {
  for (const p of paths) {
    const r = await runGit(root, ['checkout', '--theirs', '--', p]);
    if (r.code !== 0) {
      // 이 PC에서 지운 파일: 지운 상태를 남긴다
      await runGit(root, ['rm', '-q', '--cached', '--ignore-unmatch', '--', p]);
      fs.rmSync(path.join(root, p), { force: true });
    }
  }
  await runGit(root, ['reset', '-q']);
}

/** 서버가 꺼지는 등으로 남은 반쯤 된 상태를 정리한다 */
export async function cleanupStaleState(root) {
  const dir = await gitDir(root);
  if (!dir) return;
  if (fs.existsSync(path.join(dir, 'rebase-merge')) || fs.existsSync(path.join(dir, 'rebase-apply'))) {
    const r = await runGit(root, ['rebase', '--abort']);
    if (r.code !== 0) await runGit(root, ['rebase', '--quit']);
  }
  if (fs.existsSync(path.join(dir, 'MERGE_HEAD'))) await runGit(root, ['merge', '--abort']);
  const lock = path.join(dir, 'index.lock');
  try {
    if (Date.now() - fs.statSync(lock).mtimeMs > 2 * 60_000) fs.rmSync(lock, { force: true });
  } catch {
    /* 없음 */
  }
  const left = await unmergedPaths(root);
  if (left.length) await keepLocalVersions(root, left);
}

/**
 * @param {string} code
 * @param {import('./sync-core.d.mts').GitResult | null} [r]
 * @param {Partial<import('./sync-core.d.mts').SyncResult>} [extra]
 * @returns {import('./sync-core.d.mts').SyncResult}
 */
function failure(code, r, extra = {}) {
  const message = /** @type {Record<string, string>} */ (SYNC_MESSAGES)[code] ?? SYNC_MESSAGES.E_SYNC;
  return { ok: false, code, message, ...(r ? { detail: gitDetail(r) } : {}), ...extra };
}

/**
 * 최신 내용 받기: git fetch 후 git pull --rebase --autostash. 게시 안 한 수정은 그대로 남는다.
 * @param {string} root
 * @param {{ branch?: string }} [opts]
 * @returns {Promise<import('./sync-core.d.mts').SyncResult>}
 */
export async function syncRepo(root, opts = {}) {
  const branch = opts.branch || 'main';
  const pre = await checkRepo(root);
  if (pre) return pre;
  await cleanupStaleState(root);

  const fetch = await runGit(root, ['fetch', '--prune', 'origin'], { timeout: 90_000 });
  if (fetch.code !== 0) {
    const code = classifyGitError(fetch);
    return failure(code === 'E_CONFLICT' ? 'E_SYNC' : (code ?? 'E_SYNC'), fetch);
  }
  // 온라인에 아직 아무것도 없으면 받을 것도 없다
  const remote = await runGit(root, ['rev-parse', '--verify', '-q', `refs/remotes/origin/${branch}`]);
  if (remote.code !== 0) return { ok: true, message: SYNC_MESSAGES.ok };

  const pull = await runGit(root, ['pull', '--rebase', '--autostash', 'origin', branch], { timeout: 120_000 });
  if (pull.code !== 0) {
    if (await rebaseInProgress(root)) {
      const conflicts = await unmergedPaths(root);
      await runGit(root, ['rebase', '--abort']);
      return failure('E_CONFLICT', pull, { conflicts });
    }
    const left = await unmergedPaths(root);
    if (left.length) {
      await keepLocalVersions(root, left);
      return failure('E_CONFLICT', pull, { conflicts: left, message: SYNC_MESSAGES.E_CONFLICT_KEPT });
    }
    return failure(classifyGitError(pull) ?? 'E_SYNC', pull);
  }
  // 받기는 됐지만 보관해 둔 수정을 다시 꺼내다 겹친 경우
  const left = await unmergedPaths(root);
  if (left.length) {
    await keepLocalVersions(root, left);
    return failure('E_CONFLICT', pull, { conflicts: left, message: SYNC_MESSAGES.E_CONFLICT_KEPT });
  }
  return { ok: true, message: SYNC_MESSAGES.ok };
}
