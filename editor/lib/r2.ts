/**
 * Cloudflare R2 (S3 호환 API) — aws4fetch로 서명한다.
 */
import { AwsClient } from 'aws4fetch';
import type { R2Keys } from './config';

export interface StoredObject {
  /** 파일 이름 (예: m/2026/12/abc-800.webp) */
  name: string;
  size: number;
  /** ISO 시각 */
  uploaded: string;
}

export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function tag(block: string, name: string): string | null {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(block);
  return m ? decodeXml(m[1] ?? '') : null;
}

/** ListObjectsV2 응답 XML을 읽는다 */
export function parseListObjectsXml(xml: string): { objects: StoredObject[]; truncated: boolean; next: string | null } {
  const objects: StoredObject[] = [];
  for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const block = m[1] ?? '';
    const name = tag(block, 'Key');
    if (name === null) continue;
    objects.push({
      name,
      size: Number(tag(block, 'Size') ?? 0) || 0,
      uploaded: tag(block, 'LastModified') ?? '',
    });
  }
  // <Contents> 밖의 값만 본다
  const outer = xml.replace(/<Contents>[\s\S]*?<\/Contents>/g, '');
  return {
    objects,
    truncated: (tag(outer, 'IsTruncated') ?? '').trim().toLowerCase() === 'true',
    next: tag(outer, 'NextContinuationToken'),
  };
}

/** Buffer → fetch 본문 */
function body(buf: Buffer): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(buf.byteLength);
  out.set(buf);
  return out;
}

// ---------- 연결 확인 진단 (시작 화면의 '개발자에게 보낼 내용') ----------

/** 연결 확인 한 번의 결과 */
export interface R2CheckOutcome {
  status?: number;
  /** R2 오류 응답 XML의 <Code> (예: NoSuchBucket) */
  code?: string | null;
  /** fetch가 던진 오류 */
  error?: unknown;
}

const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

/** 열쇠 값의 모양을 점검한다. 실패 원인 힌트로만 쓰고, 이것으로 막지는 않는다 */
export function r2KeyHints(keys: R2Keys): string[] {
  const out: string[] = [];
  if (!HEX32.test(keys.accountId)) {
    out.push('accountId가 32자리 계정 ID 모양이 아니에요. 주소 전체나 Zone ID를 넣지 않았는지 확인해 주세요.');
  }
  if (!BUCKET.test(keys.bucket)) {
    out.push('bucket이 버킷 이름 모양이 아니에요 (소문자·숫자·하이픈 3~63자). 주소가 아니라 이름만 넣어요.');
  }
  if (!HEX32.test(keys.accessKeyId)) {
    out.push('accessKeyId는 보통 32자리예요. API 토큰 값(Token value)을 넣지 않았는지 확인해 주세요.');
  }
  if (!HEX64.test(keys.secretAccessKey)) {
    out.push('secretAccessKey는 보통 64자리예요. Secret Access Key를 그대로 넣었는지 확인해 주세요.');
  }
  return out;
}

const CERT_CODES = new Set([
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

function causeOf(err: unknown): { code: string; message: string } {
  const cause = err instanceof Error ? (err as { cause?: unknown }).cause : undefined;
  return {
    code: cause && typeof cause === 'object' ? String((cause as { code?: unknown }).code ?? '') : '',
    message: cause instanceof Error ? cause.message.replace(/\s+/g, ' ').trim() : '',
  };
}

/**
 * 없는 계정 ID 주소(<accountId>.r2.cloudflarestorage.com)에는 R2가 HTTP 응답 없이
 * TLS 핸드셰이크에서 끊는다 (SSL alert 40). 일반 인터넷 문제와 구별한다.
 */
function isHandshakeRejected(err: unknown): boolean {
  const c = causeOf(err);
  return /HANDSHAKE_FAILURE/.test(c.code) || /alert handshake failure|SSL alert number 40/i.test(c.message);
}

/** fetch가 던진 오류를 한 줄로 (원인 코드 포함) */
export function fetchErrorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return '응답 없음 (시간 초과)';
  const { code, message: causeMsg } = causeOf(err);
  let text = err.message;
  if (causeMsg && causeMsg !== err.message) text += ` — ${causeMsg}`;
  if (code && !text.includes(code)) text += ` (${code})`;
  if (CERT_CODES.has(code)) text += ' — 백신이나 회사망이 HTTPS를 검사하고 있는 것 같아요';
  if (isHandshakeRejected(err)) text += ' — R2가 그런 계정 ID를 모를 때 이렇게 끊어요. accountId를 다시 확인해 주세요';
  return text;
}

/** 결과 → 시작 화면 코드. 4xx와 없는 계정 ID는 설정 문제, 5xx·그 밖의 연결 실패는 연결 문제 */
export function r2CheckResult(r: R2CheckOutcome): 'ok' | 'E_MEDIA_KEYS_WRONG' | 'E_MEDIA_UNREACHABLE' {
  if (r.status !== undefined && r.status >= 200 && r.status < 300) return 'ok';
  if (r.status !== undefined && r.status >= 400 && r.status < 500) return 'E_MEDIA_KEYS_WRONG';
  if (r.error !== undefined && isHandshakeRejected(r.error)) return 'E_MEDIA_KEYS_WRONG';
  return 'E_MEDIA_UNREACHABLE';
}

const CODE_HINTS: Record<string, string> = {
  NoSuchBucket: '그 이름의 버킷이 없어요. bucket 이름, 버킷이 디자이너 계정에 있는지, 지역(Location)이 자동인지 확인해 주세요.',
  InvalidAccessKeyId: 'accessKeyId가 틀렸거나 그 API 토큰이 지워졌어요.',
  SignatureDoesNotMatch: 'secretAccessKey가 accessKeyId와 짝이 맞지 않아요.',
  AccessDenied: '이 토큰에 이 버킷 권한이 없어요 (Object Read & Write, 이 버킷 포함).',
  Unauthorized: '열쇠를 받아 주지 않았어요. accountId·accessKeyId·secretAccessKey를 다시 확인해 주세요.',
};

/** 개발자에게 보낼 내용. 비밀 열쇠는 담지 않는다 */
export function describeR2Check(keys: R2Keys, r: R2CheckOutcome): string {
  const lines = [`확인한 곳: https://${keys.accountId}.r2.cloudflarestorage.com/${keys.bucket}`];
  if (r.error !== undefined) lines.push(`결과: 연결 실패 — ${fetchErrorText(r.error)}`);
  else lines.push(`결과: HTTP ${r.status ?? '?'}${r.code ? ` ${r.code}` : ''}`);
  const hints = [...(r.code && CODE_HINTS[r.code] ? [CODE_HINTS[r.code]!] : []), ...r2KeyHints(keys)];
  for (const h of hints) lines.push(`· ${h}`);
  return lines.join('\n');
}

export class R2Error extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class R2Client {
  readonly kind = 'r2' as const;
  private readonly client: AwsClient;
  private readonly base: string;

  constructor(keys: R2Keys) {
    this.client = new AwsClient({
      accessKeyId: keys.accessKeyId,
      secretAccessKey: keys.secretAccessKey,
      service: 's3',
      region: 'auto',
    });
    this.base = `https://${encodeURIComponent(keys.accountId)}.r2.cloudflarestorage.com/${encodeURIComponent(keys.bucket)}`;
  }

  private url(name: string): string {
    return `${this.base}/${name.split('/').map(encodeURIComponent).join('/')}`;
  }

  private async send(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
    const { timeoutMs = 60_000, ...rest } = init;
    return this.client.fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
  }

  /**
   * 연결 확인: 파일 목록을 1개만 요청한다. 던지지 않는다.
   * HEAD와 달리 실패하면 본문에 R2 오류 코드(<Code>)가 와서 원인을 알 수 있다.
   * 목록 읽기는 Object Read & Write 토큰이 늘 할 수 있는 일이다.
   */
  async check(): Promise<R2CheckOutcome> {
    try {
      const res = await this.send(`${this.base}?list-type=2&max-keys=1`, { method: 'GET', timeoutMs: 15_000 });
      if (res.ok) return { status: res.status };
      const text = await res.text().catch(() => '');
      return { status: res.status, code: tag(text, 'Code') };
    } catch (error) {
      return { error };
    }
  }

  async put(name: string, data: Buffer, contentType: string): Promise<void> {
    const res = await this.send(this.url(name), {
      method: 'PUT',
      body: body(data),
      headers: { 'Content-Type': contentType, 'Cache-Control': IMMUTABLE_CACHE },
      timeoutMs: 180_000,
    });
    if (!res.ok) throw new R2Error(res.status, `R2 PUT ${res.status}`);
  }

  async list(): Promise<StoredObject[]> {
    const all: StoredObject[] = [];
    let token: string | null = null;
    for (let page = 0; page < 10_000; page++) {
      const q = new URLSearchParams({ 'list-type': '2', 'max-keys': '1000' });
      if (token) q.set('continuation-token', token);
      const res = await this.send(`${this.base}?${q.toString()}`, { method: 'GET' });
      if (!res.ok) throw new R2Error(res.status, `R2 LIST ${res.status}`);
      const parsed = parseListObjectsXml(await res.text());
      all.push(...parsed.objects);
      if (!parsed.truncated || !parsed.next) break;
      token = parsed.next;
    }
    return all;
  }

  async remove(name: string): Promise<void> {
    const res = await this.send(this.url(name), { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw new R2Error(res.status, `R2 DELETE ${res.status}`);
  }

  async get(name: string): Promise<Buffer> {
    const res = await this.send(this.url(name), { method: 'GET', timeoutMs: 300_000 });
    if (!res.ok) throw new R2Error(res.status, `R2 GET ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}
