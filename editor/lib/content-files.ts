/**
 * content/ 폴더 읽기·쓰기. 경로 검사, rev(겹쳐 쓰기 막기), 반쯤 쓴 파일이 남지 않는 저장.
 */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ApiError, isObject } from './http';
import { editorDir } from './log';

export const CONTENT_DIR = 'content';

const PATH_CHARS = /^[A-Za-z0-9_\-/.]+$/;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/**
 * content/ 기준 상대 경로인지 본다. `..`·절대 경로·역슬래시 금지, `.json`으로 끝남, `[A-Za-z0-9_\-/.]`만.
 * 올바르면 그 경로, 아니면 null.
 */
export function validateContentPath(p: unknown): string | null {
  if (typeof p !== 'string' || p.length === 0 || p.length > 300) return null;
  if (!PATH_CHARS.test(p)) return null;
  if (p.startsWith('/') || !p.endsWith('.json')) return null;
  const segs = p.split('/');
  for (const s of segs) {
    if (s === '' || s === '.' || s === '..') return null;
    if (WINDOWS_RESERVED.test(s.split('.')[0] ?? '')) return null;
    if (s.endsWith('.') && s !== segs[segs.length - 1]) return null;
  }
  const last = segs[segs.length - 1];
  if (last === '.json') return null;
  return p;
}

/** 파일 바이트의 sha1 앞 12자 */
export function revOf(bytes: Buffer | string): string {
  return createHash('sha1').update(bytes).digest('hex').slice(0, 12);
}

/** 저장 형식: 2칸 들여쓰기 + 끝 줄바꿈 */
export function serializeJson(data: unknown): string {
  return JSON.stringify(data, null, 2) + '\n';
}

export function contentRoot(root: string): string {
  return path.join(root, CONTENT_DIR);
}

export function contentFile(root: string, rel: string): string {
  return path.join(contentRoot(root), ...rel.split('/'));
}

/** content/ 아래 모든 .json (하위 폴더 포함). content/ 기준, `/` 구분, 정렬. */
export async function listContentFiles(root: string): Promise<string[]> {
  const base = contentRoot(root);
  const out: string[] = [];
  const walk = async (dir: string, rel: string) => {
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw e;
    }
    for (const ent of entries) {
      const childRel = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) await walk(path.join(dir, ent.name), childRel);
      else if (ent.isFile() && ent.name.endsWith('.json')) out.push(childRel);
    }
  };
  await walk(base, '');
  return out.sort();
}

export interface ContentEntry {
  data: unknown;
  rev: string;
  parseError?: true;
}

export async function readAllContent(root: string): Promise<Record<string, ContentEntry>> {
  const files: Record<string, ContentEntry> = {};
  for (const rel of await listContentFiles(root)) {
    const bytes = await fsp.readFile(contentFile(root, rel));
    const rev = revOf(bytes);
    try {
      files[rel] = { data: JSON.parse(bytes.toString('utf8')), rev };
    } catch {
      files[rel] = { data: null, rev, parseError: true };
    }
  }
  return files;
}

/** 지금 파일의 rev. 없으면 null. */
export async function currentRev(file: string): Promise<string | null> {
  try {
    return revOf(await fsp.readFile(file));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

/**
 * 임시 파일(.editor/tmp/)에 다 쓴 뒤 rename한다. 반쯤 쓴 파일이 content/에 남지 않는다.
 * (Windows에서 다른 프로그램이 잠깐 잡고 있으면 몇 번 다시 시도한다.)
 */
export async function writeFileAtomic(root: string, file: string, data: Buffer | string): Promise<void> {
  const tmpDir = path.join(editorDir(root), 'tmp');
  await fsp.mkdir(tmpDir, { recursive: true });
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = path.join(tmpDir, `${path.basename(file)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  const fh = await fsp.open(tmp, 'w');
  try {
    await fh.writeFile(data);
    await fh.sync();
  } finally {
    await fh.close();
  }
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        await fsp.rename(tmp, file);
        return;
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code ?? '';
        if (attempt >= 6 || !RETRY_CODES.has(code)) throw e;
        await sleep(40 * (attempt + 1));
      }
    }
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

/** dir부터 위로 올라가며 빈 폴더를 지운다 (stopDir는 남긴다) */
export async function removeEmptyDirs(dir: string, stopDir: string): Promise<void> {
  const stop = path.resolve(stopDir);
  let cur = path.resolve(dir);
  while (cur !== stop && cur.startsWith(stop + path.sep)) {
    try {
      const left = await fsp.readdir(cur);
      if (left.length > 0) return;
      await fsp.rmdir(cur);
    } catch {
      return;
    }
    cur = path.dirname(cur);
  }
}

export async function deleteContentFile(root: string, rel: string): Promise<void> {
  const file = contentFile(root, rel);
  await fsp.rm(file, { force: true });
  await removeEmptyDirs(path.dirname(file), contentRoot(root));
}

interface WriteReq {
  path: string;
  data: unknown;
  baseRev: string | null;
}
interface DeleteReq {
  path: string;
  baseRev: string | null;
}

function parseRev(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw new ApiError(400, 'E_BAD_REQUEST');
  return v;
}

/** PUT /api/content 본문 검사 */
export function parseContentChanges(body: unknown): { writes: WriteReq[]; deletes: DeleteReq[] } {
  if (!isObject(body)) throw new ApiError(400, 'E_BAD_REQUEST');
  const rawWrites = body.writes ?? [];
  const rawDeletes = body.deletes ?? [];
  if (!Array.isArray(rawWrites) || !Array.isArray(rawDeletes)) throw new ApiError(400, 'E_BAD_REQUEST');
  const seen = new Set<string>();
  const bad: string[] = [];
  const take = (raw: unknown): string => {
    if (!isObject(raw)) throw new ApiError(400, 'E_BAD_REQUEST');
    const p = validateContentPath(raw.path);
    if (!p) {
      bad.push(String(raw.path));
      return '';
    }
    if (seen.has(p)) throw new ApiError(400, 'E_BAD_REQUEST', undefined, { path: p });
    seen.add(p);
    return p;
  };
  const writes: WriteReq[] = rawWrites.map((w) => {
    const p = take(w);
    const o = w as Record<string, unknown>;
    if (!('data' in o) || o.data === undefined) throw new ApiError(400, 'E_BAD_REQUEST', undefined, { path: p });
    return { path: p, data: o.data, baseRev: parseRev(o.baseRev) };
  });
  const deletes: DeleteReq[] = rawDeletes.map((d) => {
    const p = take(d);
    return { path: p, baseRev: parseRev((d as Record<string, unknown>).baseRev) };
  });
  if (bad.length) throw new ApiError(400, 'E_BAD_PATH', undefined, { paths: bad });
  return { writes, deletes };
}

/**
 * 모든 rev를 먼저 확인하고, 하나라도 어긋나면 아무것도 쓰지 않는다.
 * 호출하는 쪽이 저장소 잠금을 잡고 부른다.
 */
export async function applyContentChanges(
  root: string,
  changes: { writes: WriteReq[]; deletes: DeleteReq[] },
): Promise<{ ok: true; revs: Record<string, string | null> } | { ok: false; conflicts: string[] }> {
  const conflicts: string[] = [];
  for (const c of [...changes.writes, ...changes.deletes]) {
    const cur = await currentRev(contentFile(root, c.path));
    if (cur !== c.baseRev) conflicts.push(c.path);
  }
  if (conflicts.length) return { ok: false, conflicts };

  const revs: Record<string, string | null> = {};
  for (const w of changes.writes) {
    const text = serializeJson(w.data);
    await writeFileAtomic(root, contentFile(root, w.path), text);
    revs[w.path] = revOf(text);
  }
  for (const d of changes.deletes) {
    await deleteContentFile(root, d.path);
    revs[d.path] = null;
  }
  return { ok: true, revs };
}
