/**
 * Worker가 받는 설정값 모음.
 *
 * - 바인딩: wrangler.jsonc 에 연결해 둔 Cloudflare 기능(D1 데이터베이스, 메일 발송)
 * - vars: wrangler.jsonc 의 "vars" 에 적는 공개 설정값
 * - secrets: `npx wrangler secret put 이름` 으로 따로 넣는 비밀값 (파일에 절대 적지 않음)
 *
 * 값이 비어 있을 수도 있으므로 모두 선택(?)으로 두고, 쓰는 곳에서 확인한다.
 */
export interface Env {
  /** 신청서를 저장하는 D1 데이터베이스 */
  DB: D1Database;
  /** Cloudflare Email Routing 메일 발송 바인딩 */
  MAILER?: SendEmail;
  /** 후기 사진을 두는 비공개 R2 버킷 (yerin-review-images). 공개 주소를 붙이지 않는다 */
  REVIEW_IMAGES?: R2Bucket;

  // ---- vars (공개 설정) ----
  /** 신청을 받아 줄 사이트 주소 목록. 쉼표로 구분, 정확히 같은 주소만 허용 */
  ALLOWED_ORIGINS?: string;
  /** 알림 메일의 보내는 주소 (Email Routing 을 켠 도메인의 주소) */
  MAIL_FROM?: string;
  /** 알림 메일을 받을 기본 주소 (편집기에서 따로 지정하면 그 주소가 우선) */
  NOTIFY_TO?: string;
  /** 신청서를 보관하는 날 수. 기본 365 */
  RETENTION_DAYS?: string;
  /** "1" 이고 TURNSTILE_SECRET 이 없으면 봇 확인을 건너뜀 (로컬 개발 전용) */
  ALLOW_NO_TURNSTILE?: string;

  // ---- secrets (비밀값) ----
  /** 편집기가 관리자 API 를 부를 때 쓰는 열쇠 */
  ADMIN_KEY?: string;
  /** Cloudflare Turnstile 비밀 키 */
  TURNSTILE_SECRET?: string;
  /** IP 를 그대로 저장하지 않도록 섞는 소금값 */
  IP_SALT?: string;
  /** (선택) 설정하면 Email Routing 대신 Resend 로 메일을 보냄 */
  RESEND_API_KEY?: string;
}
