/**
 * CORS: 어느 사이트에서 온 신청을 받아 줄지 정한다.
 * ALLOWED_ORIGINS 에 적힌 주소와 "정확히" 같을 때만 허용한다.
 */

/** "a,b, c" 형태의 설정을 주소 목록으로 바꾼다 (공백과 끝의 / 는 정리) */
export function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter((s) => s.length > 0);
}

/** 요청을 보낸 사이트 주소(Origin)가 허용 목록에 있는지 확인 */
export function isAllowedOrigin(origin: string | null, allowedRaw: string | undefined): origin is string {
  if (!origin || origin === "null") return false;
  return parseAllowedOrigins(allowedRaw).includes(origin);
}

/** 허용된 사이트에 돌려줄 CORS 머리글 */
export function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
  };
}

/** 브라우저의 사전 확인(OPTIONS) 요청에 돌려줄 머리글 */
export function preflightHeaders(origin: string): Record<string, string> {
  return {
    ...corsHeaders(origin),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}
