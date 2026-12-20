/**
 * 편집기 서버의 핵심. 저장소 폴더(root)를 받아 Node http 핸들러를 만든다.
 * server.ts는 이것을 실제 폴더·Vite와 이어 붙이기만 한다. 시험은 임시 폴더로 돌린다.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { callApply, applyTarget, checkApplyId, fetchApplyBinary } from './apply-proxy';
import { applyKey, mediaMode, r2Keys, readKeys, readSiteConfig, secretValues } from './config';
import { applyContentChanges, listContentFiles, contentFile, parseContentChanges, readAllContent } from './content-files';
import {
  contentChanges,
  discard,
  gitFail,
  history,
  isAncestor,
  mediaRefsInHistory,
  publish,
  repoBytes,
  repoState,
  restore,
  unpublished,
  keptPaths,
  updateToLatest,
} from './git';
import { ApiError, BinaryResponse, JsonResponse, checkGuard, isObject, readBody, readJson, sendBinary, sendError, sendJson } from './http';
import { createLogger, editorDir, type Logger } from './log';
import {
  LocalMediaStore,
  UPLOAD_LIMITS,
  computeUnused,
  contentTypeOf,
  extractMediaKeys,
  isSafeMediaName,
  prepareUpload,
  startDownloadAll,
  type DownloadJob,
  type MediaStore,
  type UploadKind,
} from './media';
import { messageFor } from './messages';
import { normalizeOpenUrl, openFolder, openUrl } from './open';
import { codeChangesBetween, headRev } from './code-update.mjs';
import { describeR2Check, R2Client, r2CheckResult } from './r2';
import { gitEnv, runGit, syncRepo } from './sync-core.mjs';

export const APP_ID = 'yerin-editor';
export const R2_LIMIT_BYTES = 10737418240;
const IDLE_MS = 20 * 60 * 1000;
/** 이 시간 안에 편집 화면의 요청이 있었으면 탭이 열려 있다고 본다 (숨은 탭은 1분에 한 번만 깨어난다) */
const TAB_MS = 90_000;
/** 다시 켜기 전에 열린 탭의 답을 기다리는 시간 */
const ASK_MS = 8_000;

/** Vite 개발 서버에서 쓰는 부분 */
export interface ViteLike {
  middlewares: (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void;
  transformIndexHtml(url: string, html: string): Promise<string>;
  /** HMR 연결로 편집 화면에 알린다 */
  ws?: { send(event: string, payload?: unknown): void };
}

export interface EditorAppOptions {
  /** 저장소 폴더 (content/, site.config.json, editor.html, .editor/가 있는 곳) */
  root: string;
  /** Host·Origin 검사에 쓰는 포트 */
  port: number;
  log?: Logger;
  /** 이 시간 동안 /api 요청이 없으면 onIdle (0이면 끔) */
  idleMs?: number;
  onIdle?: () => void;
  /**
   * 새 코드로 다시 켠다. spawnLauncher면 꺼지기 전에 실행기(launch.mjs --restart)를 띄워야 한다.
   * 실행기가 직접 요청한 경우(아이콘을 눌렀을 때)는 실행기가 이어서 켜므로 false.
   */
  onRestart?: (o: { spawnLauncher: boolean }) => void;
  /** 최신 내용을 받은 뒤 새 코드가 들어왔으면 스스로 다시 켠다 (실행기가 띄운 서버에서만 켠다) */
  autoRestart?: boolean;
  /** 다시 켜기 전에 탭의 답을 기다리는 시간 (시험용) */
  restartAskMs?: number;
}

export type EditorApp = ((req: IncomingMessage, res: ServerResponse) => void) & {
  setVite(vite: ViteLike | Promise<ViteLike>): void;
  /** 저장소 작업이나 내려받기가 진행 중인지 */
  isBusy(): boolean;
  close(): void;
};

/** 저장소를 바꾸는 작업은 한 번에 하나씩 */
export function createLock() {
  let tail: Promise<unknown> = Promise.resolve();
  let running = 0;
  return {
    run<T>(fn: () => Promise<T>): Promise<T> {
      running++;
      const p = tail.then(fn);
      tail = p.catch(() => {});
      return p.finally(() => {
        running--;
      });
    },
    get busy() {
      return running > 0;
    },
  };
}

interface Ctx {
  root: string;
  port: number;
  log: Logger;
  lock: ReturnType<typeof createLock>;
  jobs: Map<string, DownloadJob>;
  updates: Updates;
}

/** 새 코드로 다시 켜기 */
interface Updates {
  /** 서버가 켜질 때마다 새로 정한다. 편집 화면은 이것이 바뀌면 새 서버가 뜬 것으로 안다 */
  bootId: string;
  /** 서버를 켤 때의 커밋 */
  bootRev: Promise<string>;
  /** 다시 켜는 중이면 바꾸는 요청을 받지 않는다 */
  readonly restarting: boolean;
  /** 새 코드가 들어왔지만 아직 다시 켜지 못했다 */
  readonly updateReady: boolean;
  request(spawnLauncher: boolean, from: string): Promise<{ ok: true; tabs: boolean }>;
  answer(id: string, answer: string): void;
  /** 최신 내용을 받은 뒤 부른다 */
  afterSync(): void;
}

interface Step {
  id: 'sync' | 'media' | 'apply';
  ok: boolean;
  code?: string;
  message: string;
  [k: string]: unknown;
}

// ---------- 단계 확인 ----------

const stripContent = (paths: string[] = []) => paths.map((p) => (p.startsWith('content/') ? p.slice(8) : p));

async function runSync(ctx: Ctx): Promise<Step> {
  const branch = readSiteConfig(ctx.root).branch;
  const r = await ctx.lock.run(() => syncRepo(ctx.root, { branch }));
  ctx.log(`sync ${r.ok ? 'ok' : r.code}`);
  ctx.updates.afterSync();
  const step: Step = { id: 'sync', ok: r.ok, message: r.message };
  if (r.code) step.code = r.code;
  if (r.detail) step.detail = r.detail;
  if (r.conflicts) step.conflicts = stripContent(r.conflicts);
  return step;
}

/** 실행기가 1분 안에 받은 결과가 있으면 그것을 쓴다 */
function launcherSync(root: string): Step | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(editorDir(root), 'last-sync.json'), 'utf8')) as Record<string, unknown>;
    const at = Date.parse(String(raw.at));
    if (!Number.isFinite(at) || Date.now() - at > 60_000 || at > Date.now() + 5_000) return null;
    const step: Step = { id: 'sync', ok: raw.ok === true, message: String(raw.message ?? '') };
    if (typeof raw.code === 'string') step.code = raw.code;
    if (!step.message) step.message = step.ok ? '최신 내용을 받았어요' : messageFor(step.code ?? 'E_SYNC');
    return step;
  } catch {
    return null;
  }
}

async function stepMedia(root: string, log: Logger): Promise<Step> {
  const keys = readKeys(root);
  const mode = mediaMode(readSiteConfig(root), keys);
  if (mode.local) return { id: 'media', ok: true, local: true, message: '내 PC 보관 모드예요 (개발용)' };
  const k = r2Keys(keys);
  if (!k) {
    const missing = (['accountId', 'accessKeyId', 'secretAccessKey', 'bucket'] as const).filter((n) => !String(keys.r2?.[n] ?? '').trim());
    const detail = keys.r2 ? `.editor/keys.json의 r2에 빈 칸: ${missing.join(', ')}` : '.editor/keys.json에 r2가 없거나 파일을 읽지 못했어요';
    log(`startup media E_MEDIA_KEYS | ${detail}`);
    return { id: 'media', ok: false, code: 'E_MEDIA_KEYS', message: messageFor('E_MEDIA_KEYS'), detail };
  }
  const outcome = await new R2Client(k).check();
  const result = r2CheckResult(outcome);
  if (result === 'ok') return { id: 'media', ok: true, message: '이미지 저장소에 연결했어요' };
  const detail = describeR2Check(k, outcome);
  log(`startup media ${result} | ${detail}`);
  // 4xx는 열쇠·버킷 설정 문제 (code는 화면 안내용으로 E_MEDIA_KEYS를 쓴다)
  if (result === 'E_MEDIA_KEYS_WRONG') {
    return { id: 'media', ok: false, code: 'E_MEDIA_KEYS', message: messageFor('E_MEDIA_KEYS_WRONG'), status: outcome.status, detail };
  }
  return { id: 'media', ok: false, code: 'E_MEDIA_UNREACHABLE', message: messageFor('E_MEDIA_UNREACHABLE'), status: outcome.status, detail };
}

async function stepApply(root: string): Promise<Step> {
  const none = { unread: 0, reviewsPending: 0 };
  if (!applyTarget(root)) return { id: 'apply', ok: false, code: 'E_APPLY_NOT_SET', message: messageFor('E_APPLY_NOT_SET'), ...none };
  try {
    const r = await callApply(root, 'GET', '/admin/ping');
    const body = isObject(r.body) ? r.body : {};
    if (r.status >= 200 && r.status < 300 && body.ok !== false) {
      // 예전 Worker는 reviewsPending을 주지 않는다 → 0
      return { id: 'apply', ok: true, message: '신청 목록에 연결했어요', unread: Number(body.unread) || 0, reviewsPending: Number(body.reviewsPending) || 0 };
    }
    return { id: 'apply', ok: false, code: 'E_APPLY_UNREACHABLE', message: messageFor('E_APPLY_UNREACHABLE'), ...none };
  } catch (e) {
    const code = e instanceof ApiError ? e.code : 'E_APPLY_UNREACHABLE';
    return { id: 'apply', ok: false, code, message: messageFor(code), ...none };
  }
}

// ---------- 이미지 ----------

function mediaStore(root: string): MediaStore {
  const keys = readKeys(root);
  if (mediaMode(readSiteConfig(root), keys).local) return new LocalMediaStore(root);
  const k = r2Keys(keys);
  if (!k) throw new ApiError(400, 'E_MEDIA_KEYS');
  return new R2Client(k);
}

async function listMedia(store: MediaStore) {
  try {
    return await store.list();
  } catch {
    throw new ApiError(502, 'E_MEDIA_UNREACHABLE');
  }
}

/** 지금 content/(휴지통 항목 포함) + 최근 게시 20개에서 쓰는 키 */
async function usedMediaKeys(ctx: Ctx): Promise<Set<string>> {
  return ctx.lock.run(async () => {
    const texts: string[] = [];
    for (const rel of await listContentFiles(ctx.root)) texts.push(await fsp.readFile(contentFile(ctx.root, rel), 'utf8'));
    texts.push(await mediaRefsInHistory(ctx.root, 20));
    return extractMediaKeys(texts.join('\n'));
  });
}

async function serveLocalMedia(ctx: Ctx, req: IncomingMessage, res: ServerResponse, rest: string): Promise<void> {
  const notFound = () => sendJson(res, 404, { ok: false, code: 'E_NOT_FOUND', message: messageFor('E_NOT_FOUND') });
  if (!mediaMode(readSiteConfig(ctx.root), readKeys(ctx.root)).local) return notFound();
  let name: string;
  try {
    name = decodeURIComponent(rest);
  } catch {
    return notFound();
  }
  if (!isSafeMediaName(name)) return notFound();
  const file = new LocalMediaStore(ctx.root).file(name);
  const st = await fsp.stat(file).catch(() => null);
  if (!st || !st.isFile()) return notFound();
  const headers: Record<string, string | number> = {
    'Content-Type': contentTypeOf(name),
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Accept-Ranges': 'bytes',
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
  let start = 0;
  let end = st.size - 1;
  let status = 200;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), st.size - 1);
    } else {
      start = Math.max(0, st.size - Number(range[2]));
    }
    if (start > end || start >= st.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
      res.end();
      return;
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || st.size === 0) {
    res.end();
    return;
  }
  fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
}

// ---------- GitHub 로그인 ----------

function startCredentialManagerLogin(root: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: boolean) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    try {
      const child = spawn('git', ['credential-manager', 'github', 'login'], {
        cwd: root,
        env: gitEnv({ GCM_INTERACTIVE: 'auto' }),
        stdio: 'ignore',
        windowsHide: true,
      });
      child.once('error', () => finish(false));
      child.once('exit', (code) => finish(code === 0));
      // 몇 초 안에 실패하지 않으면 로그인 창이 열린 것으로 본다
      setTimeout(() => finish(true), 3000).unref();
      setTimeout(() => child.kill(), 10 * 60_000).unref();
    } catch {
      finish(false);
    }
  });
}

async function githubLogin(root: string): Promise<{ ok: true; message: string }> {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    const v = await runGit(root, ['credential-manager', '--version'], { timeout: 15_000 });
    if (v.code === 0 && (await startCredentialManagerLogin(root))) {
      return { ok: true, message: 'GitHub 로그인 창을 열었어요. 로그인을 마친 뒤 다시 시도해 주세요.' };
    }
  }
  try {
    await openUrl('https://github.com/login');
  } catch {
    throw new ApiError(500, 'E_INTERNAL', '브라우저를 열지 못했어요. 직접 github.com에 로그인해 주세요.');
  }
  return { ok: true, message: '브라우저에서 GitHub에 로그인해 주세요. 로그인을 마친 뒤 다시 시도해 주세요.' };
}

// ---------- 게시 반영 확인 ----------

async function publishStatus(root: string, commit: string) {
  const { siteUrl } = readSiteConfig(root);
  if (!siteUrl) return { ok: true, live: false, unknown: true };
  let liveCommit: string | null = null;
  try {
    const res = await fetch(`${siteUrl.replace(/\/+$/, '')}/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { ok: true, live: false, liveCommit: null };
    const j = (await res.json()) as unknown;
    const v = typeof j === 'string' ? j : isObject(j) ? (j.commit ?? j.version ?? j.sha) : null;
    liveCommit = typeof v === 'string' && v ? v.trim() : null;
  } catch {
    return { ok: true, live: false, liveCommit: null, unreachable: true };
  }
  let live = false;
  if (liveCommit && commit) {
    live =
      liveCommit === commit ||
      (liveCommit.length >= 7 && commit.startsWith(liveCommit)) ||
      (commit.length >= 7 && liveCommit.startsWith(commit)) ||
      (await isAncestor(root, commit, liveCommit));
  }
  return { ok: true, live, liveCommit };
}

// ---------- 경로 ----------

type Handler = (ctx: Ctx, req: IncomingMessage, url: URL, m: RegExpExecArray) => Promise<unknown>;
interface Route {
  method: string;
  re: RegExp;
  run: Handler;
}

const str = (v: unknown, max = 2000): string => (typeof v === 'string' ? v.slice(0, max) : '');

const routes: Route[] = [
  {
    method: 'GET',
    re: /^\/api\/ping$/,
    run: async (ctx) => ({ ok: true, app: APP_ID, bootId: ctx.updates.bootId, rev: await ctx.updates.bootRev }),
  },
  { method: 'POST', re: /^\/api\/heartbeat$/, run: async (ctx) => ({ ok: true, updateReady: ctx.updates.updateReady }) },
  {
    // 새 코드로 다시 켜기. from: 'launcher'(아이콘을 눌렀을 때 실행기가) | 'tab'(편집 화면의 '지금 바꾸기')
    method: 'POST',
    re: /^\/api\/restart$/,
    run: async (ctx, req) => {
      const body = await readJson(req, 4 * 1024);
      const from = isObject(body) && body.from === 'tab' ? 'tab' : 'launcher';
      return ctx.updates.request(from === 'tab', from);
    },
  },
  {
    method: 'POST',
    re: /^\/api\/restart\/answer$/,
    run: async (ctx, req) => {
      const body = await readJson(req, 4 * 1024);
      if (!isObject(body)) throw new ApiError(400, 'E_BAD_REQUEST');
      ctx.updates.answer(str(body.id, 100), str(body.answer, 20));
      return { ok: true };
    },
  },
  {
    method: 'GET',
    re: /^\/api\/state$/,
    run: async (ctx) => {
      const config = readSiteConfig(ctx.root);
      const keys = readKeys(ctx.root);
      const mode = mediaMode(config, keys);
      const repo = await ctx.lock.run(() => repoState(ctx.root, config.branch));
      return {
        ok: true,
        config,
        mediaBase: mode.base,
        localMedia: mode.local,
        keys: { r2: r2Keys(keys) !== null, apply: applyKey(keys) !== '' },
        repo,
        platform: process.platform,
      };
    },
  },
  {
    method: 'POST',
    re: /^\/api\/startup$/,
    run: async (ctx) => {
      const sync = launcherSync(ctx.root) ?? (await runSync(ctx));
      const media = await stepMedia(ctx.root, ctx.log);
      const apply = await stepApply(ctx.root);
      return { ok: true, steps: [sync, media, apply] };
    },
  },
  {
    method: 'POST',
    re: /^\/api\/sync$/,
    run: async (ctx) => {
      const step = await runSync(ctx);
      if (step.ok) return step;
      const code = step.code ?? 'E_SYNC';
      const extra: Record<string, unknown> = { id: 'sync' };
      if (step.detail) extra.detail = step.detail;
      if (step.conflicts) extra.conflicts = step.conflicts;
      throw new ApiError(gitFail(code).status, code, step.message, extra);
    },
  },
  { method: 'POST', re: /^\/api\/login$/, run: async (ctx) => githubLogin(ctx.root) },

  // 내용
  {
    method: 'GET',
    re: /^\/api\/content$/,
    run: async (ctx) => ({ ok: true, files: await ctx.lock.run(() => readAllContent(ctx.root)) }),
  },
  {
    method: 'PUT',
    re: /^\/api\/content$/,
    run: async (ctx, req) => {
      const changes = parseContentChanges(await readJson(req, 32 * 1024 * 1024));
      let result;
      try {
        result = await ctx.lock.run(() => applyContentChanges(ctx.root, changes));
      } catch (e) {
        if (e instanceof ApiError) throw e;
        ctx.log(`content write failed: ${(e as Error).message}`);
        throw new ApiError(500, 'E_WRITE');
      }
      if (!result.ok) throw new ApiError(409, 'E_CONFLICT_FILE', undefined, { conflicts: result.conflicts });
      return result;
    },
  },

  // 게시
  {
    method: 'GET',
    re: /^\/api\/changes$/,
    run: async (ctx) => {
      const branch = readSiteConfig(ctx.root).branch;
      return await ctx.lock.run(async () => ({
        ok: true,
        files: await contentChanges(ctx.root),
        unpublished: await unpublished(ctx.root, branch),
        kept: await keptPaths(ctx.root, branch),
      }));
    },
  },
  {
    method: 'POST',
    re: /^\/api\/discard$/,
    run: async (ctx) => {
      await ctx.lock.run(() => discard(ctx.root, readSiteConfig(ctx.root).branch));
      ctx.log('discard ok');
      return { ok: true };
    },
  },
  {
    method: 'POST',
    re: /^\/api\/latest$/,
    run: async (ctx) => {
      const r = await ctx.lock.run(() => updateToLatest(ctx.root, readSiteConfig(ctx.root).branch));
      ctx.log(`latest ok${r.backup ? ' (게시 안 한 수정은 stash에 보관)' : ''}`);
      // 받은 최신 내용에 새 코드가 섞였을 수 있다
      ctx.updates.afterSync();
      return {
        ok: true,
        backup: r.backup,
        message: r.backup ? '최신 게시 내용으로 바꿨어요. 이 PC에서 게시 안 한 수정은 따로 보관해 두었어요.' : '최신 게시 내용을 받았어요.',
      };
    },
  },
  {
    method: 'POST',
    re: /^\/api\/publish$/,
    run: async (ctx, req) => {
      const body = await readJson(req);
      const message = isObject(body) ? str(body.message, 1000) : '';
      const overwriteKept = isObject(body) && body.overwriteKept === true;
      const result = await ctx.lock.run(() =>
        publish(ctx.root, {
          message,
          branch: readSiteConfig(ctx.root).branch,
          secrets: secretValues(readKeys(ctx.root)),
          overwriteKept,
        }),
      );
      if (overwriteKept) ctx.log('publish: 겹친 파일을 이 PC의 내용으로 게시');
      ctx.log('nothing' in result ? 'publish: nothing to publish' : `publish ok ${result.commit.slice(0, 12)}`);
      // 게시하면서 받은 최신 내용에 새 코드가 섞였을 수 있다
      ctx.updates.afterSync();
      return result;
    },
  },
  {
    method: 'GET',
    re: /^\/api\/publish\/status$/,
    run: async (ctx, _req, url) => publishStatus(ctx.root, (url.searchParams.get('commit') ?? '').trim()),
  },
  {
    method: 'GET',
    re: /^\/api\/history$/,
    run: async (ctx) => ({ ok: true, items: await ctx.lock.run(() => history(ctx.root, 20)) }),
  },
  {
    method: 'POST',
    re: /^\/api\/history\/restore$/,
    run: async (ctx, req) => {
      const body = await readJson(req);
      if (!isObject(body)) throw new ApiError(400, 'E_BAD_REQUEST');
      await ctx.lock.run(() => restore(ctx.root, body.commit, body.path));
      ctx.log(`restore ${str(body.commit, 12)}${body.path ? ` ${str(body.path, 200)}` : ' (all)'}`);
      return { ok: true };
    },
  },

  // 이미지·영상
  {
    method: 'POST',
    re: /^\/api\/media$/,
    run: async (ctx, req, url) => {
      const kind = url.searchParams.get('kind') as UploadKind | null;
      if (kind !== 'image' && kind !== 'gif' && kind !== 'video') throw new ApiError(400, 'E_BAD_REQUEST');
      const store = mediaStore(ctx.root);
      const limit = UPLOAD_LIMITS[kind];
      const data = await readBody(req, limit.bytes, limit.message);
      const num = (k: string) => {
        const v = Number(url.searchParams.get(k));
        return Number.isFinite(v) ? v : undefined;
      };
      const prepared = await prepareUpload(kind, data, {
        contentType: String(req.headers['content-type'] ?? ''),
        name: url.searchParams.get('name') ?? '',
        w: num('w'),
        h: num('h'),
      });
      try {
        for (const f of prepared.files) await store.put(f.name, f.data, f.type);
      } catch (e) {
        ctx.log(`upload failed: ${(e as Error).message}`);
        throw new ApiError(502, 'E_UPLOAD');
      }
      ctx.log(`upload ${kind} ${prepared.media.key} (${store.kind})`);
      return { ok: true, media: prepared.media };
    },
  },
  {
    method: 'GET',
    re: /^\/api\/media\/usage$/,
    run: async (ctx) => {
      const k = r2Keys(readKeys(ctx.root));
      let r2: { bytes: number; objects: number; limitBytes: number } | null = null;
      let r2Error: { code: string; message: string } | undefined;
      if (k) {
        try {
          const objects = await new R2Client(k).list();
          r2 = { bytes: objects.reduce((s, o) => s + o.size, 0), objects: objects.length, limitBytes: R2_LIMIT_BYTES };
        } catch {
          r2Error = { code: 'E_MEDIA_UNREACHABLE', message: messageFor('E_MEDIA_UNREACHABLE') };
        }
      }
      const bytes = await repoBytes(ctx.root);
      return { ok: true, r2, repo: bytes === null ? null : { bytes }, ...(r2Error ? { r2Error } : {}) };
    },
  },
  {
    method: 'GET',
    re: /^\/api\/media\/unused$/,
    run: async (ctx) => {
      const store = mediaStore(ctx.root);
      const objects = await listMedia(store);
      const used = await usedMediaKeys(ctx);
      return { ok: true, ...computeUnused(objects, used) };
    },
  },
  {
    method: 'POST',
    re: /^\/api\/media\/delete$/,
    run: async (ctx, req) => {
      const body = await readJson(req);
      const names = isObject(body) && Array.isArray(body.names) ? body.names.filter((n): n is string => typeof n === 'string') : null;
      if (!names) throw new ApiError(400, 'E_BAD_REQUEST');
      const store = mediaStore(ctx.root);
      const objects = await listMedia(store);
      const unused = new Set(computeUnused(objects, await usedMediaKeys(ctx)).items.map((i) => i.name));
      const targets = [...new Set(names)].filter((n) => unused.has(n));
      let deleted = 0;
      try {
        for (let i = 0; i < targets.length; i += 6) {
          await Promise.all(
            targets.slice(i, i + 6).map(async (n) => {
              await store.remove(n);
              deleted++;
            }),
          );
        }
      } catch {
        ctx.log(`media delete stopped after ${deleted}`);
        throw new ApiError(502, 'E_MEDIA_UNREACHABLE', undefined, { deleted });
      }
      ctx.log(`media delete ${deleted}`);
      return { ok: true, deleted };
    },
  },
  {
    method: 'POST',
    re: /^\/api\/media\/download-all$/,
    run: async (ctx) => {
      const store = mediaStore(ctx.root);
      if (ctx.jobs.size > 20) {
        for (const [id, j] of ctx.jobs) if (j.finished) ctx.jobs.delete(id);
      }
      const job = startDownloadAll(store, ctx.jobs, {
        log: ctx.log,
        onDone: (j) => {
          ctx.log(`download-all done ${j.done}/${j.total}`);
          openFolder(j.folder).catch(() => {});
        },
      });
      return { ok: true, jobId: job.id };
    },
  },
  {
    method: 'GET',
    re: /^\/api\/media\/download-all\/([A-Za-z0-9-]{1,64})$/,
    run: async (ctx, _req, _url, m) => {
      const job = ctx.jobs.get(m[1] ?? '');
      if (!job) throw new ApiError(404, 'E_NOT_FOUND');
      const { done, total, finished, folder, error } = job;
      return { ok: true, done, total, finished, folder, ...(error ? { error } : {}) };
    },
  },

  // 패키지 신청
  {
    method: 'GET',
    re: /^\/api\/apply\/list$/,
    run: async (ctx, _req, url) => {
      const q = new URLSearchParams({ limit: '200' });
      const before = url.searchParams.get('before');
      if (before) q.set('before', before);
      return callApply(ctx.root, 'GET', `/admin/applications?${q.toString()}`);
    },
  },
  { method: 'GET', re: /^\/api\/apply\/settings$/, run: async (ctx) => callApply(ctx.root, 'GET', '/admin/settings') },
  {
    method: 'PUT',
    re: /^\/api\/apply\/settings$/,
    run: async (ctx, req) => callApply(ctx.root, 'PUT', '/admin/settings', await readJson(req, 16 * 1024)),
  },
  {
    method: 'POST',
    re: /^\/api\/apply\/([^/]+)\/resend$/,
    run: async (ctx, _req, _url, m) =>
      callApply(ctx.root, 'POST', `/admin/applications/${checkApplyId(m[1] ?? '')}/resend`, undefined, 30_000),
  },
  {
    method: 'PATCH',
    re: /^\/api\/apply\/(?!list$|settings$)([^/]+)$/,
    run: async (ctx, req, _url, m) =>
      callApply(ctx.root, 'PATCH', `/admin/applications/${checkApplyId(m[1] ?? '')}`, await readJson(req, 16 * 1024)),
  },
  {
    method: 'DELETE',
    re: /^\/api\/apply\/(?!list$|settings$)([^/]+)$/,
    run: async (ctx, _req, _url, m) => callApply(ctx.root, 'DELETE', `/admin/applications/${checkApplyId(m[1] ?? '')}`),
  },

  // 받은 후기 (Worker 관리 API를 대신 부른다. 사진은 받아서 사이트 이미지로 만든다)
  {
    method: 'GET',
    re: /^\/api\/reviews\/list$/,
    run: async (ctx) => {
      const r = await callApply(ctx.root, 'GET', '/admin/reviews?limit=200');
      // 예전 Worker(후기 경로 없음)나 표를 아직 만들지 않은 D1은 404
      if (r.status === 404) throw new ApiError(502, 'E_REVIEWS_NOT_DEPLOYED');
      return r;
    },
  },
  {
    method: 'GET',
    re: /^\/api\/reviews\/([^/]+)\/images\/([^/]+)$/,
    run: async (ctx, _req, _url, m) => {
      const id = checkApplyId(m[1] ?? '');
      const n = reviewImageNo(m[2]);
      const r = await fetchApplyBinary(ctx.root, `/admin/reviews/${id}/images/${n}`);
      if (r.status === 404) throw new ApiError(404, 'E_NOT_FOUND');
      if (r.status !== 200 || !r.type.startsWith('image/')) throw new ApiError(502, 'E_APPLY_UNREACHABLE', undefined, { status: r.status });
      return new BinaryResponse(200, r.type, r.data);
    },
  },
  {
    method: 'POST',
    re: /^\/api\/reviews\/([^/]+)\/media$/,
    run: async (ctx, req, _url, m) => {
      const id = checkApplyId(m[1] ?? '');
      const body = await readJson(req, 16 * 1024);
      const raw = isObject(body) ? body.images : null;
      if (!Array.isArray(raw) || raw.length > 5) throw new ApiError(400, 'E_BAD_REQUEST');
      const nums = raw.map((v) => reviewImageNo(v));
      if (new Set(nums).size !== nums.length) throw new ApiError(400, 'E_BAD_REQUEST');
      if (!applyTarget(ctx.root)) throw new ApiError(400, 'E_APPLY_NOT_SET');
      const store = mediaStore(ctx.root);
      // 1) 고른 사진을 모두 받는다. 하나라도 못 받으면 아무것도 올리지 않는다
      const got: { n: number; type: string; data: Buffer }[] = [];
      for (const n of nums) {
        let r: { status: number; type: string; data: Buffer };
        try {
          r = await fetchApplyBinary(ctx.root, `/admin/reviews/${id}/images/${n}`);
        } catch (e) {
          if (e instanceof ApiError && (e.code === 'E_APPLY_AUTH' || e.code === 'E_APPLY_NOT_SET')) throw e;
          throw new ApiError(502, 'E_REVIEW_IMAGE');
        }
        if (r.status !== 200 || !r.type.startsWith('image/') || !r.data.length) throw new ApiError(502, 'E_REVIEW_IMAGE', undefined, { image: n, status: r.status });
        got.push({ n, type: r.type, data: r.data });
      }
      // 2) 모두 사이트 이미지(800 · 2400 WebP)로 만든다
      const prepared = [];
      for (const g of got) prepared.push(await prepareUpload('image', g.data, { contentType: g.type, name: `review-${g.n}.jpg` }));
      // 3) 차례로 올린다
      try {
        for (const p of prepared) for (const f of p.files) await store.put(f.name, f.data, f.type);
      } catch (e) {
        ctx.log(`review media upload failed: ${(e as Error).message}`);
        throw new ApiError(502, 'E_UPLOAD');
      }
      ctx.log(`review media ${id} ×${prepared.length} (${store.kind})`);
      return { ok: true, media: prepared.map((p) => ({ type: 'image' as const, key: p.media.key, w: p.media.w, h: p.media.h })) };
    },
  },
  {
    method: 'PATCH',
    re: /^\/api\/reviews\/(?!list$)([^/]+)$/,
    run: async (ctx, req, _url, m) => callApply(ctx.root, 'PATCH', `/admin/reviews/${checkApplyId(m[1] ?? '')}`, await readJson(req, 16 * 1024)),
  },
  {
    method: 'DELETE',
    re: /^\/api\/reviews\/(?!list$)([^/]+)$/,
    run: async (ctx, _req, _url, m) => callApply(ctx.root, 'DELETE', `/admin/reviews/${checkApplyId(m[1] ?? '')}`, undefined, 30_000),
  },

  // 열기
  {
    method: 'POST',
    re: /^\/api\/open$/,
    run: async (_ctx, req) => {
      const body = await readJson(req);
      const url = normalizeOpenUrl(isObject(body) ? body.url : null);
      if (!url) throw new ApiError(400, 'E_BAD_URL');
      try {
        await openUrl(url);
      } catch {
        throw new ApiError(500, 'E_INTERNAL', '주소를 열지 못했어요.');
      }
      return { ok: true };
    },
  },
];

async function handleApi(ctx: Ctx, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const method = String(req.method ?? 'GET').toUpperCase();
  try {
    let pathMatched = false;
    for (const r of routes) {
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const out = await r.run(ctx, req, url, m);
      if (out instanceof JsonResponse) sendJson(res, out.status, out.body);
      else if (out instanceof BinaryResponse) sendBinary(res, out);
      else sendJson(res, 200, out);
      return;
    }
    throw new ApiError(pathMatched ? 405 : 404, 'E_NOT_FOUND');
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status >= 409 && e.status !== 413) ctx.log(`${method} ${url.pathname} → ${e.status} ${e.code}`);
      sendError(res, e);
    } else {
      ctx.log(`${method} ${url.pathname} → 500 ${(e as Error)?.stack?.split('\n').slice(0, 3).join(' ') ?? String(e)}`);
      sendError(res, new ApiError(500, 'E_INTERNAL'));
    }
  }
}

/** 후기 사진 번호: Worker와 같이 1~5 */
function reviewImageNo(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 5) throw new ApiError(400, 'E_BAD_REQUEST');
  return n;
}

const HIDDEN_PATH = /(^|\/)\.(editor|git)(\/|$)/i;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 새 코드로 다시 켜기.
 * - 게시·이미지 작업 중이면 하지 않는다 (E_BUSY_RESTART).
 * - 편집 탭이 열려 있으면 먼저 묻는다: 탭은 PC에 저장을 마치고 'ready', 대화 창이 열려 있으면 'later'.
 *   답이 없으면(탭이 이미 닫힘) 그대로 진행한다.
 * - 'later'이면 "새 버전이 준비됐어요" 띠를 띄우게 하고, 탭에서 '지금 바꾸기'를 누를 때 다시 한다.
 */
function createUpdates(o: {
  root: string;
  log: Logger;
  opts: EditorAppOptions;
  isBusy: () => boolean;
  tabOpen: () => boolean;
  vite: () => Promise<ViteLike> | null;
}): Updates {
  const { root, log, opts } = o;
  const askMs = opts.restartAskMs ?? ASK_MS;
  const bootRev = headRev(root).catch(() => '');
  const waiting = new Map<string, (a: 'ready' | 'later') => void>();
  let restarting = false;
  let updateReady = false;
  let checking = false;

  async function ws() {
    const p = o.vite();
    const v = p ? await p.catch(() => null) : null;
    return v?.ws ?? null;
  }

  function markReady() {
    updateReady = true;
    void ws().then((w) => w?.send('yerin:update-ready', {}));
  }

  async function askTabs(): Promise<'ready' | 'later' | 'none'> {
    const w = await ws();
    if (!w) return 'none';
    const id = randomUUID();
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        waiting.delete(id);
        resolve('none');
      }, askMs);
      waiting.set(id, (a) => {
        clearTimeout(t);
        waiting.delete(id);
        resolve(a);
      });
      w.send('yerin:restart', { id });
    });
  }

  async function request(spawnLauncher: boolean, from: string): Promise<{ ok: true; tabs: boolean }> {
    const tabs = o.tabOpen();
    if (restarting) return { ok: true, tabs };
    if (!opts.onRestart) throw new ApiError(409, 'E_RESTART_OFF');
    if (o.isBusy()) throw new ApiError(409, 'E_BUSY_RESTART');
    if (tabs) {
      const a = await askTabs();
      if (a === 'later') {
        log(`restart 미룸 (${from}): 편집 화면에서 아직 쓰는 중`);
        markReady();
        throw new ApiError(409, 'E_RESTART_LATER');
      }
      if (o.isBusy()) throw new ApiError(409, 'E_BUSY_RESTART');
      if (restarting) return { ok: true, tabs };
    }
    restarting = true;
    log(`restart (${from}${tabs ? ', 편집 화면 열려 있음' : ''})`);
    const onRestart = opts.onRestart;
    // 응답을 먼저 보낸다
    setTimeout(() => onRestart({ spawnLauncher }), 300).unref?.();
    return { ok: true, tabs };
  }

  function afterSync() {
    if (!opts.autoRestart || restarting || checking) return;
    checking = true;
    void (async () => {
      try {
        const now = await headRev(root);
        const changed = await codeChangesBetween(root, await bootRev, now);
        if (!changed?.length) return;
        const list = changed.slice(0, 5).join(', ') + (changed.length > 5 ? ` 외 ${changed.length - 5}개` : '');
        log(`새 코드가 들어왔어요: ${list}`);
        await sleep(1_000);
        for (let i = 0; i < 20 && !restarting; i++) {
          try {
            await request(true, 'sync');
            return;
          } catch (e) {
            if (e instanceof ApiError && e.code === 'E_BUSY_RESTART') {
              await sleep(15_000);
              continue;
            }
            if (!(e instanceof ApiError && e.code === 'E_RESTART_LATER')) log(`restart 못 함: ${(e as Error)?.message ?? String(e)}`);
            return;
          }
        }
        markReady();
      } catch (e) {
        log(`새 코드 확인 실패: ${(e as Error)?.message ?? String(e)}`);
      } finally {
        checking = false;
      }
    })();
  }

  return {
    bootId: randomUUID(),
    bootRev,
    get restarting() {
      return restarting;
    },
    get updateReady() {
      return updateReady;
    },
    request,
    answer(id, answer) {
      const f = waiting.get(id);
      if (f) f(answer === 'later' ? 'later' : 'ready');
    },
    afterSync,
  };
}

export function createEditorApp(opts: EditorAppOptions): EditorApp {
  const root = path.resolve(opts.root);
  const log = opts.log ?? createLogger(root);
  let vite: Promise<ViteLike> | null = null;
  let lastApi = Date.now();
  let lastTab = 0;
  const lock = createLock();
  const jobs = new Map<string, DownloadJob>();
  const isBusy = () => lock.busy || [...jobs.values()].some((j) => !j.finished);
  const updates = createUpdates({ root, log, opts, isBusy, tabOpen: () => Date.now() - lastTab < TAB_MS, vite: () => vite });
  const ctx: Ctx = { root, port: opts.port, log, lock, jobs, updates };

  const idleMs = opts.idleMs ?? IDLE_MS;
  let timer: NodeJS.Timeout | null = null;
  if (idleMs > 0 && opts.onIdle) {
    const onIdle = opts.onIdle;
    timer = setInterval(() => {
      if (Date.now() - lastApi > idleMs && !isBusy()) onIdle();
    }, Math.min(60_000, idleMs));
    timer.unref();
  }

  const notFound = (res: ServerResponse) =>
    sendJson(res, 404, { ok: false, code: 'E_NOT_FOUND', message: messageFor('E_NOT_FOUND') });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const blocked = checkGuard(req, ctx.port);
    if (blocked) {
      sendJson(res, 403, { ok: false, code: 'E_FORBIDDEN', message: messageFor('E_FORBIDDEN') });
      return;
    }
    let url: URL;
    let decodedPath: string;
    try {
      url = new URL(req.url ?? '/', `http://127.0.0.1:${ctx.port}`);
      decodedPath = decodeURIComponent(url.pathname);
    } catch {
      sendJson(res, 400, { ok: false, code: 'E_BAD_REQUEST', message: messageFor('E_BAD_REQUEST') });
      return;
    }

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      lastApi = Date.now();
      const launcherCall = /^\/api\/(ping|restart)$/.test(url.pathname);
      if (!launcherCall) lastTab = lastApi;
      const method = String(req.method ?? 'GET').toUpperCase();
      if (updates.restarting && method !== 'GET' && method !== 'HEAD' && !url.pathname.startsWith('/api/restart')) {
        sendJson(res, 503, { ok: false, code: 'E_RESTARTING', message: messageFor('E_RESTARTING') });
        return;
      }
      await handleApi(ctx, req, res, url);
      return;
    }
    if (url.pathname.startsWith('/__media/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return notFound(res);
      await serveLocalMedia(ctx, req, res, url.pathname.slice('/__media/'.length));
      return;
    }
    // 열쇠·저장소 내부 파일은 어떤 경로로도 주지 않는다
    if (HIDDEN_PATH.test(decodedPath) || HIDDEN_PATH.test(url.pathname)) return notFound(res);

    const v = vite ? await vite.catch(() => null) : null;
    const accept = String(req.headers.accept ?? '');
    if ((req.method === 'GET' || req.method === 'HEAD') && accept.includes('text/html')) {
      const raw = await fsp.readFile(path.join(root, 'editor.html'), 'utf8');
      const html = v ? await v.transformIndexHtml(url.pathname + url.search, raw) : raw;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }
    if (!v) return notFound(res);
    v.middlewares(req, res, (err?: unknown) => {
      if (err) {
        log(`vite error ${url.pathname}: ${(err as Error)?.message ?? String(err)}`);
        if (!res.headersSent) sendJson(res, 500, { ok: false, code: 'E_INTERNAL', message: messageFor('E_INTERNAL') });
        else res.end();
        return;
      }
      notFound(res);
    });
  }

  const app = ((req: IncomingMessage, res: ServerResponse) => {
    handle(req, res).catch((e: unknown) => {
      log(`request failed ${req.url}: ${(e as Error)?.message ?? String(e)}`);
      if (!res.headersSent) sendJson(res, 500, { ok: false, code: 'E_INTERNAL', message: messageFor('E_INTERNAL') });
      else res.end();
    });
  }) as EditorApp;
  app.setVite = (v) => {
    vite = Promise.resolve(v);
  };
  app.isBusy = isBusy;
  app.close = () => {
    if (timer) clearInterval(timer);
  };
  return app;
}
