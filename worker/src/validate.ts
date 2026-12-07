/**
 * 신청서 입력값 검사.
 * 사이트에서 보낸 값을 그대로 믿지 않고, 길이와 형식을 여기서 한 번 더 확인한다.
 */

/** 검사를 통과한 신청서 (문자열은 앞뒤 공백 제거됨, 빈 선택 항목은 null) */
export interface ApplicationInput {
  packageId: string;
  packageName: string;
  tier: string | null;
  name: string;
  email: string;
  discord: string | null;
  message: string;
  page: string | null;
  turnstileToken: string;
}

export type ValidationResult =
  | { ok: true; value: ApplicationInput }
  | { ok: false; fields: string[] };

/** 이메일 최대 길이 */
export const EMAIL_MAX = 254;

/**
 * 기본 이메일 형식 (브라우저의 type="email" 검사와 같은 규칙 + 도메인에 점 하나 이상).
 * 공백, 따옴표, <, >, 쉼표, 줄바꿈 같은 문자는 들어갈 수 없어서 메일 머리글에 넣어도 안전하다.
 */
const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

/** 한 줄짜리 칸에 들어가면 안 되는 제어 문자(줄바꿈, 탭 등) */
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

/** 메시지 칸에서 지울 제어 문자 (줄바꿈 \n 과 탭 \t 은 남김) */
// eslint-disable-next-line no-control-regex
const MULTILINE_STRIP_RE = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

/** 이메일 주소 형식이 맞는지 확인 */
export function isValidEmail(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= EMAIL_MAX && EMAIL_RE.test(value);
}

/** 여러 줄 글의 줄바꿈을 \n 하나로 맞추고 필요 없는 제어 문자를 지운다 */
export function normalizeMultiline(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(MULTILINE_STRIP_RE, "").trim();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface TextRule {
  min: number;
  max: number;
  optional?: boolean;
  multiline?: boolean;
}

/**
 * 신청서 본문을 검사한다.
 * 통과하면 정리된 값을, 실패하면 문제가 있는 칸 이름 목록을 돌려준다.
 */
export function validateApplication(body: unknown): ValidationResult {
  if (!isPlainObject(body)) return { ok: false, fields: [] };

  const fields: string[] = [];

  const text = (key: string, rule: TextRule): string | null => {
    const raw = body[key];
    if (raw === undefined || raw === null) {
      if (!rule.optional) fields.push(key);
      return null;
    }
    if (typeof raw !== "string") {
      fields.push(key);
      return null;
    }
    let value = raw.trim();
    if (rule.multiline) {
      value = normalizeMultiline(value);
    } else if (CONTROL_RE.test(value)) {
      fields.push(key);
      return null;
    }
    if (value.length < rule.min || value.length > rule.max) {
      fields.push(key);
      return null;
    }
    if (rule.optional && value === "") return null;
    return value;
  };

  const packageId = text("packageId", { min: 0, max: 80 });
  const packageName = text("packageName", { min: 1, max: 100 });
  const tier = text("tier", { min: 0, max: 60, optional: true });
  const name = text("name", { min: 1, max: 50 });

  let email = text("email", { min: 1, max: EMAIL_MAX });
  if (email !== null && !isValidEmail(email)) {
    fields.push("email");
    email = null;
  }

  const discord = text("discord", { min: 0, max: 64, optional: true });
  const message = text("message", { min: 1, max: 3000, multiline: true });
  const page = text("page", { min: 0, max: 200, optional: true });

  if (body.consent !== true) fields.push("consent");

  // Turnstile 토큰은 입력 칸이 아니므로 fields 에 넣지 않는다.
  // 비어 있거나 이상하면 Turnstile 확인 단계에서 "bot" 으로 걸러진다.
  const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken.trim() : "";

  if (fields.length > 0) return { ok: false, fields };

  return {
    ok: true,
    value: {
      packageId: packageId ?? "",
      packageName: packageName as string,
      tier,
      name: name as string,
      email: email as string,
      discord,
      message: message as string,
      page,
      turnstileToken,
    },
  };
}

/** 관리자 API 목록 조회의 개수(limit) 값 정리: 기본 100, 1~200 */
export function parseLimit(raw: string | null, fallback = 100, max = 200): number {
  if (raw === null || raw.trim() === "") return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, max);
}

/**
 * 날짜 문자열(ISO)을 UTC ISO 형식으로 맞춘다.
 * 비었으면 null, 날짜가 아니면 undefined.
 */
export function parseIsoDate(raw: string | null): string | null | undefined {
  if (raw === null || raw.trim() === "") return null;
  const time = Date.parse(raw.trim());
  if (Number.isNaN(time)) return undefined;
  return new Date(time).toISOString();
}

/** 보관 기간(일) 정리: 숫자가 아니거나 1보다 작으면 365 */
export function parseRetentionDays(raw: string | undefined): number {
  const n = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return 365;
  return n;
}
