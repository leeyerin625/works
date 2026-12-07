/**
 * site.config.json(공개 설정)과 .editor/keys.json(비밀 열쇠) 읽기.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { SiteConfig } from '../../src/shared/types';
import { editorDir } from './log';

export const DEFAULT_CONFIG: SiteConfig = {
  siteUrl: '',
  mediaBaseUrl: '',
  applyUrl: '',
  turnstileSiteKey: '',
  githubRepo: '',
  branch: 'main',
  allowIndexing: true,
};

export interface R2Keys {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

export interface EditorKeys {
  r2?: Partial<R2Keys>;
  apply?: { adminKey?: string };
}

function readJsonFile(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function readSiteConfig(root: string): SiteConfig {
  const raw = readJsonFile(path.join(root, 'site.config.json'));
  const c: SiteConfig = { ...DEFAULT_CONFIG };
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>;
    for (const k of ['siteUrl', 'mediaBaseUrl', 'applyUrl', 'turnstileSiteKey', 'githubRepo', 'branch'] as const) {
      if (typeof r[k] === 'string') c[k] = (r[k] as string).trim();
    }
    if (typeof r.allowIndexing === 'boolean') c.allowIndexing = r.allowIndexing;
  }
  if (!c.branch) c.branch = 'main';
  return c;
}

export function readKeys(root: string): EditorKeys {
  const raw = readJsonFile(path.join(editorDir(root), 'keys.json'));
  return raw && typeof raw === 'object' ? (raw as EditorKeys) : {};
}

/** R2 열쇠 네 가지가 다 있으면 그 값, 아니면 null */
export function r2Keys(keys: EditorKeys): R2Keys | null {
  const r = keys.r2;
  if (!r) return null;
  const out = {
    accountId: String(r.accountId ?? '').trim(),
    accessKeyId: String(r.accessKeyId ?? '').trim(),
    secretAccessKey: String(r.secretAccessKey ?? '').trim(),
    bucket: String(r.bucket ?? '').trim(),
  };
  return out.accountId && out.accessKeyId && out.secretAccessKey && out.bucket ? out : null;
}

export function applyKey(keys: EditorKeys): string {
  return String(keys.apply?.adminKey ?? '').trim();
}

/** keys.json 안의 모든 비어 있지 않은 문자열 값 (게시 전 비밀 검사용) */
export function secretValues(keys: unknown): string[] {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === 'string') {
      if (v.trim() !== '') out.add(v.trim());
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(keys);
  return [...out];
}

export interface MediaMode {
  /** 내 PC 보관 모드 (R2 열쇠도 mediaBaseUrl도 없음) */
  local: boolean;
  /** 화면이 이미지 주소 앞에 붙일 값 */
  base: string;
}

export function mediaMode(config: SiteConfig, keys: EditorKeys): MediaMode {
  const base = config.mediaBaseUrl.replace(/\/+$/, '');
  const local = !r2Keys(keys) && !base;
  return { local, base: local ? '/__media' : base };
}
