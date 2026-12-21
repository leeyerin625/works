/**
 * Cloudflare Turnstile(자동 입력 방지) 확인.
 * 사이트의 Turnstile 위젯이 만든 토큰을 Cloudflare 에 보내 진짜 사람인지 확인한다.
 */

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** 토큰 최대 길이 (Cloudflare 안내 기준) */
const TOKEN_MAX = 2048;

/**
 * pass  : 통과
 * fail  : 봇으로 보이거나 토큰이 잘못됨 → 신청자에게 403 "bot"
 * error : 우리 쪽 설정 문제나 Cloudflare 장애 → 500 "server"
 */
export type TurnstileOutcome = "pass" | "fail" | "error";

/** 우리 쪽 문제(비밀 키 오류, Cloudflare 내부 오류)를 뜻하는 코드 */
const SERVER_SIDE_CODES = new Set(["missing-input-secret", "invalid-input-secret", "internal-error"]);

interface SiteverifyResponse {
  success?: boolean;
  "error-codes"?: string[];
}

export async function verifyTurnstile(
  secret: string,
  token: string,
  remoteIp: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<TurnstileOutcome> {
  if (!token || token.length > TOKEN_MAX) return "fail";

  const form = new URLSearchParams();
  form.set("secret", secret);
  form.set("response", token);
  if (remoteIp) form.set("remoteip", remoteIp);

  let status: number;
  let data: SiteverifyResponse | undefined;
  try {
    const response = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(8_000),
    });
    status = response.status;
    // Cloudflare 는 비밀키 오류 같은 실패를 400 + JSON 본문(error-codes)으로 답한다.
    // 그래서 상태 코드만 보고 버리지 않고, 본문의 오류 코드로 판단한다.
    data = (await response.json().catch(() => undefined)) as SiteverifyResponse | undefined;
  } catch (err) {
    console.error("Turnstile 확인 서버에 연결하지 못했어요:", err);
    return "error";
  }

  if (status === 200 && data?.success === true) return "pass";
  const codes = data?.["error-codes"] ?? [];
  if (!codes.length && status !== 200) {
    console.error(`Turnstile 확인 서버 응답 오류: ${status}`);
    return "error";
  }
  if (codes.some((c) => SERVER_SIDE_CODES.has(c))) {
    console.error(`Turnstile 설정/서버 문제 (${status}): ${codes.join(", ")}`);
    return "error";
  }
  console.warn(`Turnstile 확인 실패 (${status}): ${codes.join(", ")}`);
  return "fail";
}
