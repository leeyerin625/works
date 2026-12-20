/**
 * 패키지 신청 Worker 관리 API를 대신 부른다. 열쇠는 서버에만 있고 화면에는 주지 않는다.
 */
import { ApiError, JsonResponse } from './http';
import { applyKey, readKeys, readSiteConfig } from './config';

export interface ApplyTarget {
  url: string;
  key: string;
}

/** applyUrl과 열쇠. 하나라도 없으면 null. */
export function applyTarget(root: string): ApplyTarget | null {
  const url = readSiteConfig(root).applyUrl.replace(/\/+$/, '');
  const key = applyKey(readKeys(root));
  return url && key ? { url, key } : null;
}

/** Worker에 보낼 요청. 설정 없음 E_APPLY_NOT_SET, 연결 실패 E_APPLY_UNREACHABLE, 401 E_APPLY_AUTH. */
async function workerFetch(root: string, method: string, workerPath: string, accept: string, body: unknown, timeoutMs: number): Promise<Response> {
  const target = applyTarget(root);
  if (!target) throw new ApiError(400, 'E_APPLY_NOT_SET');
  let res: Response;
  try {
    res = await fetch(`${target.url}${workerPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${target.key}`,
        Accept: accept,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
  } catch {
    throw new ApiError(502, 'E_APPLY_UNREACHABLE');
  }
  if (res.status === 401) throw new ApiError(502, 'E_APPLY_AUTH');
  return res;
}

/** 사진처럼 JSON이 아닌 응답을 바이트로 받는다 (maxBytes를 넘으면 E_APPLY_UNREACHABLE). 오류 코드는 callApply와 같다. */
export async function fetchApplyBinary(
  root: string,
  workerPath: string,
  maxBytes = 8 * 1024 * 1024,
  timeoutMs = 20_000,
): Promise<{ status: number; type: string; data: Buffer }> {
  const res = await workerFetch(root, 'GET', workerPath, '*/*', undefined, timeoutMs);
  let data: Buffer;
  try {
    data = Buffer.from(await res.arrayBuffer());
  } catch {
    throw new ApiError(502, 'E_APPLY_UNREACHABLE', undefined, { status: res.status });
  }
  if (data.length > maxBytes) throw new ApiError(502, 'E_APPLY_UNREACHABLE', undefined, { status: res.status });
  return { status: res.status, type: (res.headers.get('content-type') ?? '').split(';')[0]!.trim(), data };
}

/**
 * Worker에 요청을 보내고 응답을 그대로 넘긴다.
 * 설정 없음 E_APPLY_NOT_SET, 연결 실패 E_APPLY_UNREACHABLE, 401 E_APPLY_AUTH.
 */
export async function callApply(
  root: string,
  method: string,
  workerPath: string,
  body?: unknown,
  timeoutMs = 15_000,
): Promise<JsonResponse> {
  const res = await workerFetch(root, method, workerPath, 'application/json', body, timeoutMs);
  const text = await res.text().catch(() => '');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(502, 'E_APPLY_UNREACHABLE', undefined, { status: res.status });
  }
  return new JsonResponse(res.status, json);
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function checkApplyId(id: string): string {
  if (!ID_RE.test(id)) throw new ApiError(400, 'E_BAD_REQUEST');
  return id;
}
