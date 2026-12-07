/**
 * 보안 관련 작은 도구 모음: 관리자 열쇠 비교, 무작위 ID, 해시.
 */

const encoder = new TextEncoder();

/**
 * 두 문자열이 같은지 "항상 같은 시간"에 비교한다.
 * 보통의 === 비교는 앞글자부터 다르면 바로 멈춰서, 응답 시간 차이로 열쇠를 추측당할 수 있다.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  const length = Math.max(x.length, y.length);
  let diff = x.length ^ y.length;
  for (let i = 0; i < length; i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

/** "Authorization: Bearer <열쇠>" 머리글에서 열쇠 부분만 꺼낸다 */
export function readBearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header.trim());
  return match?.[1] ?? null;
}

/** 관리자 열쇠가 맞는지 확인. 서버에 열쇠가 설정되지 않았으면 항상 거절 */
export function isAdminAuthorized(header: string | null, adminKey: string | undefined): boolean {
  const expected = adminKey?.trim();
  if (!expected) return false;
  const token = readBearerToken(header);
  if (token === null) return false;
  return constantTimeEqual(token, expected);
}

const ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** 주소창에 그대로 써도 되는 무작위 ID (기본 12글자) */
export function randomId(length = 12): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const b of bytes) out += ID_ALPHABET.charAt(b & 63);
  return out;
}

/** 글자를 SHA-256 으로 바꾼 16진수 문자열 */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
