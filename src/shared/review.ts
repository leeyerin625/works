/** 후기 쓰기 입력 제한과 검사 (방문자 화면). 신청 Worker의 검사와 숫자를 맞춘다 */

export const REVIEW_NAME_MAX = 20;
export const REVIEW_TEXT_MIN = 10;
export const REVIEW_TEXT_MAX = 1500;
export const REVIEW_IMAGES_MAX = 5;
/** 브라우저에서 고를 수 있는 원본 사진 한 장 크기 */
export const REVIEW_PICK_BYTES_MAX = 20 * 1024 * 1024;

export type ReviewField = 'name' | 'text' | 'agree' | 'images';

export function reviewInputErrors(v: { name: string; text: string; agree: boolean; images: number }): Partial<Record<ReviewField, string>> {
  const out: Partial<Record<ReviewField, string>> = {};
  const name = v.name.trim();
  if (!name) out.name = '닉네임을 적어 주세요';
  else if (name.length > REVIEW_NAME_MAX) out.name = `닉네임은 ${REVIEW_NAME_MAX}자까지 쓸 수 있어요`;
  const text = v.text.trim();
  if (text.length < REVIEW_TEXT_MIN) out.text = `후기를 ${REVIEW_TEXT_MIN}자 이상 적어 주세요`;
  else if (text.length > REVIEW_TEXT_MAX) out.text = `후기는 ${REVIEW_TEXT_MAX}자까지 쓸 수 있어요`;
  if (!v.agree) out.agree = '공개 동의에 체크해 주세요';
  if (v.images > REVIEW_IMAGES_MAX) out.images = `사진은 ${REVIEW_IMAGES_MAX}장까지 올릴 수 있어요`;
  return out;
}

/** 2026-12-20T… → 2026.12.20 (한국 시간 기준 날짜) */
export function formatYmdDot(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso.slice(0, 10).replace(/-/g, '.');
  const kst = new Date(t + 9 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${kst.getUTCFullYear()}.${p(kst.getUTCMonth() + 1)}.${p(kst.getUTCDate())}`;
}
