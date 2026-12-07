/**
 * 응답(JSON)을 만들고 요청 본문(JSON)을 읽는 도구.
 */

/** JSON 응답을 만든다. 개인 정보가 오가므로 캐시는 하지 않는다 */
export function json(status: number, body: unknown, headers?: Record<string, string>): Response {
  const h = new Headers(headers);
  h.set("Content-Type", "application/json; charset=utf-8");
  h.set("Cache-Control", "no-store");
  h.set("X-Content-Type-Options", "nosniff");
  return new Response(JSON.stringify(body), { status, headers: h });
}

/**
 * 요청 본문을 JSON 으로 읽는다.
 * 너무 크거나 JSON 이 아니면 undefined 를 돌려준다.
 */
export async function readJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) return undefined;
  let text: string;
  try {
    text = await request.text();
  } catch {
    return undefined;
  }
  if (new TextEncoder().encode(text).length > maxBytes) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
