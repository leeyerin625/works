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

/** 보낸 페이지 주소(참고용): 거절하지 않고 200자로 자른다. 문자열이 아니거나 제어 문자가 있으면 비운다 */
const PAGE_MAX = 200;
function pageValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v || CONTROL_RE.test(v)) return null;
  return v.slice(0, PAGE_MAX);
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
  // 긴 추적 꼬리표(?fbclid= 등)로 들어온 방문자도 신청할 수 있게 자르기만 한다
  const page = pageValue(body.page);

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

// ---------------------------------------------------------------------------
// 후기
// ---------------------------------------------------------------------------

export const REVIEW_NAME_MAX = 20;
export const REVIEW_BODY_MIN = 10;
export const REVIEW_BODY_MAX = 1500;
export const REVIEW_IMAGES_MAX = 5;
/** 사진 한 장 최대 크기 (사이트가 긴 변 2000px JPEG로 줄여 보낸다) */
export const REVIEW_IMAGE_BYTES_MAX = 4 * 1024 * 1024;
/** 사진 긴 변 최대 픽셀. 작은 파일로 아주 큰 그림을 만들어 보는 사람의 브라우저를 멈추게 하는 것을 막는다 */
export const REVIEW_IMAGE_SIDE_MAX = 4096;

export type ReviewImageType = "image/jpeg" | "image/png" | "image/webp";

/** 검사를 통과한 후기 (문자열은 앞뒤 공백 제거됨, 빈 선택 항목은 null) */
export interface ReviewInput {
  name: string;
  menuId: string | null;
  menuName: string | null;
  body: string;
  page: string | null;
  turnstileToken: string;
  images: { bytes: Uint8Array; type: ReviewImageType }[];
}

/** 파일 앞부분으로 사진 형식을 알아낸다 (보낸 사람이 붙인 이름 · 형식은 믿지 않는다) */
export function sniffImage(bytes: Uint8Array): ReviewImageType | null {
  const at = (i: number, ...v: number[]) => v.every((b, k) => bytes[i + k] === b);
  if (bytes.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (bytes.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (bytes.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

/**
 * 사진 머리에 적힌 가로 · 세로(px). JPEG는 SOF 구간, PNG는 IHDR, WebP는 VP8X · VP8L · VP8 구간에서 읽는다.
 * 머리가 잘렸거나 찾을 수 없으면 null (그런 사진은 받지 않는다).
 */
export function imageSize(bytes: Uint8Array): { w: number; h: number } | null {
  const n = bytes.length;
  const u16 = (i: number) => (bytes[i]! << 8) | bytes[i + 1]!;
  const u32 = (i: number) => ((bytes[i]! << 24) | (bytes[i + 1]! << 16) | (bytes[i + 2]! << 8) | bytes[i + 3]!) >>> 0;
  const le16 = (i: number) => bytes[i]! | (bytes[i + 1]! << 8);
  const le24 = (i: number) => bytes[i]! | (bytes[i + 1]! << 8) | (bytes[i + 2]! << 16);
  const type = sniffImage(bytes);
  if (type === "image/png") {
    // 8바이트 서명 뒤 첫 구간이 IHDR: 길이(4) 'IHDR'(4) 가로(4) 세로(4)
    if (n < 24 || bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return null;
    return { w: u32(16), h: u32(20) };
  }
  if (type === "image/webp") {
    if (n < 16) return null;
    const tag = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
    if (tag === "VP8X") return n < 30 ? null : { w: le24(24) + 1, h: le24(27) + 1 };
    if (tag === "VP8L") {
      if (n < 25 || bytes[20] !== 0x2f) return null;
      const bits = (bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24)) >>> 0;
      return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (tag === "VP8 ") {
      if (n < 30 || bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
      return { w: le16(26) & 0x3fff, h: le16(28) & 0x3fff };
    }
    return null;
  }
  if (type === "image/jpeg") {
    // SOI(FFD8) 뒤 구간을 차례로 넘기며 SOF(C0~CF, C4 · C8 · CC 제외)를 찾는다. 그림 자료(SOS)가 먼저 나오면 포기
    let i = 2;
    while (i + 3 < n) {
      if (bytes[i] !== 0xff) return null;
      const m = bytes[i + 1]!;
      if (m === 0xff) {
        i += 1;
        continue;
      }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        i += 2;
        continue;
      }
      if (m === 0xda || m === 0xd9) return null;
      const len = u16(i + 2);
      if (len < 2) return null;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        if (i + 9 > n) return null;
        return { w: u16(i + 7), h: u16(i + 5) };
      }
      i += 2 + len;
    }
    return null;
  }
  return null;
}

/**
 * 후기 폼(multipart)을 검사한다. 사진 바이트를 읽어야 하므로 비동기다.
 * 통과하면 정리된 값을, 실패하면 문제가 있는 칸 이름 목록(name · body · menuId · menuName · page · images)을 돌려준다.
 */
export async function validateReview(form: FormData): Promise<{ ok: true; value: ReviewInput } | { ok: false; fields: string[] }> {
  const fields: string[] = [];
  const text = (key: string, rule: TextRule): string | null => {
    const raw = form.get(key);
    if (raw === null) {
      if (!rule.optional) fields.push(key);
      return null;
    }
    if (typeof raw !== "string") {
      fields.push(key);
      return null;
    }
    let value = raw.trim();
    if (rule.multiline) value = normalizeMultiline(value);
    else if (CONTROL_RE.test(value)) {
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

  const name = text("name", { min: 1, max: REVIEW_NAME_MAX });
  const menuId = text("menuId", { min: 0, max: 80, optional: true });
  const menuName = text("menuName", { min: 0, max: 100, optional: true });
  const body = text("body", { min: REVIEW_BODY_MIN, max: REVIEW_BODY_MAX, multiline: true });
  const page = pageValue(form.get("page"));
  const rawToken = form.get("turnstileToken");
  const turnstileToken = typeof rawToken === "string" ? rawToken.trim() : "";

  const images: ReviewInput["images"] = [];
  const files = form.getAll("images");
  if (files.length > REVIEW_IMAGES_MAX) fields.push("images");
  else {
    for (const f of files) {
      if (typeof f === "string" || f.size === 0 || f.size > REVIEW_IMAGE_BYTES_MAX) {
        fields.push("images");
        break;
      }
      const bytes = new Uint8Array(await f.arrayBuffer());
      const type = sniffImage(bytes);
      const size = type ? imageSize(bytes) : null;
      if (!type || !size || !size.w || !size.h || Math.max(size.w, size.h) > REVIEW_IMAGE_SIDE_MAX) {
        fields.push("images");
        break;
      }
      images.push({ bytes, type });
    }
  }

  if (fields.length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: {
      name: name as string,
      // 메뉴 이름만 있고 id가 없으면 버린다 (사이트의 공개 패키지에서만 고른다)
      menuId,
      menuName: menuId ? menuName : null,
      body: body as string,
      page,
      turnstileToken,
      images,
    },
  };
}
