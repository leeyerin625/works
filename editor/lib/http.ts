/**
 * HTTP 도우미: JSON 응답, 본문 읽기, 요청 막기(Host·Origin·X-Editor).
 */
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { messageFor } from './messages';

/** 실패 응답 `{ ok:false, code, message, ...extra }` */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: Record<string, unknown>;
  constructor(status: number, code: string, message?: string, extra: Record<string, unknown> = {}) {
    super(message ?? messageFor(code));
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
  toJSON() {
    return { ok: false, code: this.code, message: this.message, ...this.extra };
  }
}

/** 상태 코드를 직접 정하는 응답 (신청 Worker 응답을 그대로 넘길 때) */
export class JsonResponse {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, body: unknown) {
    this.status = status;
    this.body = body;
  }
}

/** 바이트를 그대로 보내는 응답 (후기 사진을 편집 화면에 보여 줄 때) */
export class BinaryResponse {
  readonly status: number;
  readonly type: string;
  readonly data: Buffer;
  constructor(status: number, type: string, data: Buffer) {
    this.status = status;
    this.type = type;
    this.data = data;
  }
}

export function sendBinary(res: ServerResponse, out: BinaryResponse): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(out.status, {
    'Content-Type': out.type,
    'Content-Length': out.data.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(out.data);
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(text);
}

export function sendError(res: ServerResponse, err: ApiError): void {
  sendJson(res, err.status, err.toJSON());
}

/**
 * 본문을 끝까지 읽는다. limit을 넘으면 나머지는 읽어 버리고 413 E_TOO_BIG.
 */
export function readBody(req: IncomingMessage, limit: number, tooBigMessage?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        over = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (over) reject(new ApiError(413, 'E_TOO_BIG', tooBigMessage));
      else resolve(Buffer.concat(chunks));
    });
    req.on('error', (e) => reject(e));
  });
}

export async function readJson(req: IncomingMessage, limit = 1024 * 1024): Promise<unknown> {
  const buf = await readBody(req, limit);
  if (buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new ApiError(400, 'E_BAD_REQUEST');
  }
}

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * 이 PC의 편집 화면에서 온 요청인지 본다. 막아야 하면 이유를 준다.
 * - Host: 127.0.0.1:<port> / localhost:<port> 만 (DNS 리바인딩 막기)
 * - Origin이 있으면 http://127.0.0.1:<port> / http://localhost:<port> 만
 * - 데이터를 바꾸는 요청은 X-Editor: 1 필요 (다른 사이트에서 보낸 요청 막기)
 */
export function checkGuard(req: { method?: string; headers: IncomingHttpHeaders }, port: number): string | null {
  const host = String(req.headers.host ?? '').toLowerCase();
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return 'host';
  const origin = req.headers.origin;
  if (origin !== undefined) {
    const o = String(origin).toLowerCase();
    if (o !== `http://127.0.0.1:${port}` && o !== `http://localhost:${port}`) return 'origin';
  }
  if (MUTATING.has(String(req.method ?? 'GET').toUpperCase()) && req.headers['x-editor'] !== '1') return 'x-editor';
  return null;
}
