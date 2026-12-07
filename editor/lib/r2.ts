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

  /** 버킷 HEAD → 상태 코드 */
  async headBucket(): Promise<number> {
    const res = await this.send(this.base, { method: 'HEAD', timeoutMs: 15_000 });
    return res.status;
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
