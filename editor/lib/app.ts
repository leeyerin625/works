/**
 * 편집기 서버의 핵심. 저장소 폴더(root)를 받아 Node http 핸들러를 만든다.
 * server.ts는 이것을 실제 폴더·Vite와 이어 붙이기만 한다. 시험은 임시 폴더로 돌린다.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { callApply, applyTarget, checkApplyId } from './apply-proxy';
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
} from './git';
import { ApiError, JsonResponse, checkGuard, isObject, readBody, readJson, sendError, sendJson } from './http';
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
import { describeR2Check, R2Client, r2CheckResult } from './r2';
import { gitEnv, runGit, syncRepo } from './sync-core.mjs';

export const APP_ID = 'yerin-editor';
export const R2_LIMIT_BYTES = 10737418240;
const IDLE_MS = 20 * 60 * 1000;

/** Vite 개발 서버에서 쓰는 부분 */
export interface ViteLike {
  middlewares: (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void;
  transformIndexHtml(url: string, html: string): Promise<string>;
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
  if (!applyTarget(root)) return { id: 'apply', ok: false, code: 'E_APPLY_NOT_SET', message: messageFor('E_APPLY_NOT_SET'), unread: 0 };
  try {
    const r = await callApply(root, 'GET', '/admin/ping');
    const body = isObject(r.body) ? r.body : {};
    if (r.status >= 200 && r.status < 300 && body.ok !== false) {
      return { id: 'apply', ok: true, message: '신청 목록에 연결했어요', unread: Number(body.unread) || 0 };
    }
    return { id: 'apply', ok: false, code: 'E_APPLY_UNREACHABLE', message: messageFor('E_APPLY_UNREACHABLE'), unread: 0 };
  } catch (e) {
    const code = e instanceof ApiError ? e.code : 'E_APPLY_UNREACHABLE';
    return { id: 'apply', ok: false, code, message: messageFor(code), unread: 0 };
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
  { method: 'GET', re: /^\/api\/ping$/, run: async () => ({ ok: true, app: APP_ID }) },
  { method: 'POST', re: /^\/api\/heartbeat$/, run: async () => ({ ok: true }) },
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
    run: async (ctx) => ({ ok: true, files: await ctx.lock.run(() => contentChanges(ctx.root)) }),
  },
  {
    method: 'POST',
    re: /^\/api\/discard$/,
    run: async (ctx) => {
      await ctx.lock.run(() => discard(ctx.root));
      ctx.log('discard ok');
      return { ok: true };
    },
  },
  {
    method: 'POST',
    re: /^\/api\/publish$/,
    run: async (ctx, req) => {
      const body = await readJson(req);
      const message = isObject(body) ? str(body.message, 1000) : '';
      const result = await ctx.lock.run(() =>
        publish(ctx.root, {
          message,
          branch: readSiteConfig(ctx.root).branch,
          secrets: secretValues(readKeys(ctx.root)),
        }),
      );
      ctx.log('nothing' in result ? 'publish: nothing to publish' : `publish ok ${result.commit.slice(0, 12)}`);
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

const HIDDEN_PATH = /(^|\/)\.(editor|git)(\/|$)/i;

export function createEditorApp(opts: EditorAppOptions): EditorApp {
  const root = path.resolve(opts.root);
  const log = opts.log ?? createLogger(root);
  const ctx: Ctx = { root, port: opts.port, log, lock: createLock(), jobs: new Map() };
  let vite: Promise<ViteLike> | null = null;
  let lastApi = Date.now();

  const isBusy = () => ctx.lock.busy || [...ctx.jobs.values()].some((j) => !j.finished);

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
