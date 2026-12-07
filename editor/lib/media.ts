/**
 * 이미지·영상 올리기, 내 PC 보관 모드, 안 쓰는 파일 찾기, 모두 내려받기.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ApiError } from './http';
import { editorDir } from './log';
import type { StoredObject } from './r2';

// ---------- 저장소 ----------

export interface MediaStore {
  readonly kind: 'r2' | 'local';
  put(name: string, data: Buffer, contentType: string): Promise<void>;
  list(): Promise<StoredObject[]>;
  remove(name: string): Promise<void>;
  get(name: string): Promise<Buffer>;
}

const NAME_RE = /^[A-Za-z0-9_\-.]+(\/[A-Za-z0-9_\-.]+)*$/;

/** 파일 이름이 안전한지 (`..` 금지, 쓸 수 있는 글자만) */
export function isSafeMediaName(name: string): boolean {
  return NAME_RE.test(name) && name.length <= 300 && !name.split('/').some((s) => s === '.' || s === '..');
}

export function localMediaDir(root: string): string {
  return path.join(editorDir(root), 'local-media');
}

/** 내 PC 보관 모드: .editor/local-media/<이름> */
export class LocalMediaStore implements MediaStore {
  readonly kind = 'local' as const;
  private readonly dir: string;
  constructor(root: string) {
    this.dir = localMediaDir(root);
  }
  file(name: string): string {
    if (!isSafeMediaName(name)) throw new ApiError(400, 'E_BAD_PATH');
    return path.join(this.dir, ...name.split('/'));
  }
  async put(name: string, data: Buffer): Promise<void> {
    const f = this.file(name);
    await fsp.mkdir(path.dirname(f), { recursive: true });
    await fsp.writeFile(f, data, { flag: 'wx' });
  }
  async list(): Promise<StoredObject[]> {
    const out: StoredObject[] = [];
    const walk = async (dir: string, rel: string) => {
      let entries: fs.Dirent[];
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) await walk(full, r);
        else if (e.isFile()) {
          const st = await fsp.stat(full);
          out.push({ name: r, size: st.size, uploaded: st.mtime.toISOString() });
        }
      }
    };
    await walk(this.dir, '');
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  async remove(name: string): Promise<void> {
    await fsp.rm(this.file(name), { force: true });
  }
  async get(name: string): Promise<Buffer> {
    return fsp.readFile(this.file(name));
  }
}

// ---------- 키와 형식 ----------

const KEY_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** `m/YYYY/MM/<랜덤 10자>` */
export function newMediaKey(now = new Date()): string {
  const bytes = randomBytes(10);
  let id = '';
  for (const b of bytes) id += KEY_CHARS[b % KEY_CHARS.length];
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `m/${now.getFullYear()}/${mm}/${id}`;
}

export const MEDIA_SUFFIXES = ['-800.webp', '-2400.webp', '.gif', '.mp4'] as const;

/** 파일 이름에서 기본 키를 구한다. 편집기가 만든 형식이 아니면 null. */
export function baseKeyOf(name: string): string | null {
  for (const s of MEDIA_SUFFIXES) {
    if (name.endsWith(s) && name.length > s.length) return name.slice(0, -s.length);
  }
  return null;
}

export function contentTypeOf(name: string): string {
  const ext = path.extname(name).toLowerCase();
  return (
    { '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }[
      ext
    ] ?? 'application/octet-stream'
  );
}

/** JSON 글이나 git grep 출력에서 `"key": "…"` 값과 본문 속 `media:<key>`를 모두 모은다 */
export function extractMediaKeys(text: string): Set<string> {
  const keys = new Set<string>();
  for (const m of text.matchAll(/"key"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
    try {
      keys.add(JSON.parse(`"${m[1]}"`) as string);
    } catch {
      keys.add(m[1] ?? '');
    }
  }
  for (const m of text.matchAll(/media:([A-Za-z0-9/_-]+)/g)) keys.add(m[1] ?? '');
  keys.delete('');
  return keys;
}

export interface UnusedItem {
  name: string;
  key: string;
  size: number;
  uploaded: string;
}

/** 방금 올려 아직 저장 전일 수 있는 파일은 지우지 않도록 이 시간 동안은 "안 쓰는 파일"로 치지 않는다 */
export const UNUSED_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * 쓰는 곳이 없는 파일. 편집기가 만든 이름(-800.webp, -2400.webp, .gif, .mp4)만 대상으로 한다.
 */
export function computeUnused(
  objects: StoredObject[],
  usedKeys: Set<string>,
  opts: { now?: number; graceMs?: number } = {},
): { items: UnusedItem[]; bytes: number } {
  const now = opts.now ?? Date.now();
  const grace = opts.graceMs ?? UNUSED_GRACE_MS;
  const items: UnusedItem[] = [];
  for (const o of objects) {
    const key = baseKeyOf(o.name);
    if (key === null || usedKeys.has(key)) continue;
    const t = Date.parse(o.uploaded);
    if (grace > 0 && Number.isFinite(t) && now - t < grace) continue;
    items.push({ name: o.name, key, size: o.size, uploaded: o.uploaded });
  }
  items.sort((a, b) => a.name.localeCompare(b.name));
  return { items, bytes: items.reduce((s, i) => s + i.size, 0) };
}

// ---------- 올리기 ----------

export type UploadKind = 'image' | 'gif' | 'video';

export const UPLOAD_LIMITS: Record<UploadKind, { bytes: number; message: string }> = {
  image: { bytes: 60 * 1024 * 1024, message: '이미지가 너무 커요. 60MB 이하로 줄여서 올려 주세요.' },
  gif: { bytes: 8 * 1024 * 1024, message: 'GIF가 너무 커요. 8MB 이하만 올릴 수 있어요.' },
  video: { bytes: 10 * 1024 * 1024, message: '영상이 너무 커요. 10MB 이하만 올릴 수 있어요.' },
};

export interface PreparedUpload {
  files: { name: string; data: Buffer; type: string }[];
  media: { type: UploadKind; key: string; w: number; h: number };
}

type SharpFn = typeof import('sharp').default;

/** sharp는 올릴 때만 불러온다 (서버가 빨리 뜨게) */
async function loadSharp(): Promise<SharpFn> {
  return (await import('sharp')).default;
}

const BAD_IMAGE = () => new ApiError(422, 'E_BAD_IMAGE');

/** 올린 파일을 R2에 올릴 파일들로 바꾼다 */
export async function prepareUpload(
  kind: UploadKind,
  data: Buffer,
  info: { contentType: string; name: string; w?: number; h?: number },
  key = newMediaKey(),
): Promise<PreparedUpload> {
  if (data.length === 0) throw BAD_IMAGE();
  if (data.length > UPLOAD_LIMITS[kind].bytes) throw new ApiError(413, 'E_TOO_BIG', UPLOAD_LIMITS[kind].message);

  if (kind === 'image') {
    const sharp = await loadSharp();
    try {
      const base = sharp(data, { failOn: 'error' }).autoOrient();
      const make = (size: number) =>
        base
          .clone()
          .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer({ resolveWithObject: true });
      const small = await make(800);
      const large = await make(2400);
      return {
        files: [
          { name: `${key}-800.webp`, data: small.data, type: 'image/webp' },
          { name: `${key}-2400.webp`, data: large.data, type: 'image/webp' },
        ],
        media: { type: 'image', key, w: large.info.width, h: large.info.height },
      };
    } catch {
      throw BAD_IMAGE();
    }
  }

  if (kind === 'gif') {
    const sharp = await loadSharp();
    let meta;
    try {
      meta = await sharp(data, { animated: true }).metadata();
    } catch {
      throw BAD_IMAGE();
    }
    if (meta.format !== 'gif' || !meta.width) throw new ApiError(422, 'E_BAD_IMAGE', 'GIF 파일이 아니에요. GIF만 올려 주세요.');
    return {
      files: [{ name: `${key}.gif`, data, type: 'image/gif' }],
      media: { type: 'gif', key, w: meta.width, h: meta.pageHeight ?? meta.height ?? 0 },
    };
  }

  // video: mp4만
  const ct = info.contentType.toLowerCase();
  const looksMp4 = data.length > 12 && data.subarray(4, 8).toString('latin1') === 'ftyp';
  if (!(ct.startsWith('video/mp4') || info.name.toLowerCase().endsWith('.mp4')) || !looksMp4) {
    throw new ApiError(422, 'E_BAD_IMAGE', 'MP4 영상만 올릴 수 있어요.');
  }
  const dim = (v: number | undefined) => (v !== undefined && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
  return {
    files: [{ name: `${key}.mp4`, data, type: 'video/mp4' }],
    media: { type: 'video', key, w: dim(info.w), h: dim(info.h) },
  };
}

// ---------- 모두 내려받기 ----------

export interface DownloadJob {
  id: string;
  done: number;
  total: number;
  finished: boolean;
  folder: string;
  error?: string;
}

export function downloadsDir(): string {
  if (process.platform === 'win32') return path.join(process.env.USERPROFILE || os.homedir(), 'Downloads');
  return path.join(os.homedir(), 'Downloads');
}

export function downloadFolderName(now = new Date()): string {
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  return `Yerin-이미지-${ymd}`;
}

/** 모든 파일을 폴더 구조 그대로 내려받는다. 끝나면 onDone(folder). */
export function startDownloadAll(
  store: MediaStore,
  jobs: Map<string, DownloadJob>,
  opts: { baseDir?: string; onDone?: (job: DownloadJob) => void; log?: (m: string) => void } = {},
): DownloadJob {
  const folder = path.join(opts.baseDir ?? downloadsDir(), downloadFolderName());
  const job: DownloadJob = { id: randomUUID(), done: 0, total: 0, finished: false, folder };
  jobs.set(job.id, job);
  void (async () => {
    try {
      const objects = (await store.list()).filter((o) => isSafeMediaName(o.name));
      job.total = objects.length;
      await fsp.mkdir(folder, { recursive: true });
      let next = 0;
      const worker = async () => {
        while (next < objects.length) {
          const o = objects[next++];
          if (!o) break;
          const target = path.join(folder, ...o.name.split('/'));
          const st = await fsp.stat(target).catch(() => null);
          if (!st || st.size !== o.size) {
            const data = await store.get(o.name);
            await fsp.mkdir(path.dirname(target), { recursive: true });
            await fsp.writeFile(target, data);
          }
          job.done++;
        }
      };
      await Promise.all(Array.from({ length: 4 }, worker));
      opts.onDone?.(job);
    } catch (e) {
      job.error = '내려받다가 멈췄어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
      opts.log?.(`download-all failed: ${(e as Error).message}`);
    } finally {
      job.finished = true;
    }
  })();
  return job;
}
