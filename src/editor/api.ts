/** 편집기 서버(editor/server.ts)와 주고받기. 약속은 editor/API.md */
import type { Media, SiteConfig } from '../shared/types';

export class ApiError extends Error {
  code: string;
  status: number;
  detail?: string;
  extra: Record<string, unknown>;
  constructor(code: string, message: string, status: number, extra: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.detail = typeof extra.detail === 'string' ? extra.detail : undefined;
    this.extra = extra;
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown, raw?: { data: Blob; type: string }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: {
        'X-Editor': '1',
        ...(raw ? { 'Content-Type': raw.type || 'application/octet-stream' } : body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: raw ? raw.data : body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('E_EDITOR_DOWN', '편집기 프로그램에 연결할 수 없어요. 바탕화면의 편집기를 다시 열어 주세요.', 0);
  }
  let j: any = null;
  try {
    j = await res.json();
  } catch {
    /* 빈 응답 */
  }
  if (!res.ok || !j || j.ok === false) {
    const { code, message, ...rest } = j ?? {};
    throw new ApiError(code || `E_HTTP_${res.status}`, message || `요청이 실패했어요 (${res.status})`, res.status, rest);
  }
  return j as T;
}

export interface EditorState {
  config: SiteConfig;
  mediaBase: string;
  localMedia: boolean;
  keys: { r2: boolean; apply: boolean };
  repo: { branch: string; head: string; dirty: number; ahead: number } | null;
  platform: string;
}

export interface StartupStep {
  id: 'sync' | 'media' | 'apply';
  ok: boolean;
  code?: string;
  message: string;
  unread?: number;
  /** 공개를 기다리는 후기 수 (예전 Worker면 0) */
  reviewsPending?: number;
  local?: boolean;
  detail?: string;
}

/** 이 PC에서 게시했지만 아직 사이트에 올라가지 않은 게시 (올리기가 실패했을 때 남는다) */
export interface Unpublished {
  count: number;
  messages: string[];
}

export interface ChangeFile {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  before: any;
  after: any;
}

export interface HistoryItem {
  commit: string;
  date: string;
  message: string;
  author: string;
}

export interface Application {
  id: string;
  createdAt: string;
  packageId: string;
  packageName: string;
  tier: string | null;
  name: string;
  email: string;
  discord: string | null;
  message: string;
  page: string | null;
  read: boolean;
  mailStatus: 'pending' | 'sent' | 'failed';
  mailError: string | null;
}

export async function uploadMedia(kind: 'image' | 'gif' | 'video', file: File, size?: { w: number; h: number }): Promise<Media> {
  const q = new URLSearchParams({ kind, name: file.name });
  if (size) {
    q.set('w', String(size.w));
    q.set('h', String(size.h));
  }
  const r = await api<{ media: Media }>('POST', `/api/media?${q}`, undefined, { data: file, type: file.type });
  return r.media;
}

export function openExternal(url: string) {
  return api('POST', '/api/open', { url }).catch(() => {
    window.open(url, '_blank', 'noopener');
  });
}
