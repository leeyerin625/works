-- yerin-apply 처음 표 만들기
-- 적용: npx wrangler d1 migrations apply yerin-apply --remote  (로컬은 --local)
-- 시간은 모두 UTC ISO 형식 문자열 (예: 2026-12-07T12:34:56.789Z) 이라 글자 순서 = 시간 순서

-- 패키지 신청서
CREATE TABLE IF NOT EXISTS applications (
  id           TEXT PRIMARY KEY,                 -- 무작위 12글자
  created_at   TEXT NOT NULL,                    -- 받은 시각
  package_id   TEXT NOT NULL,
  package_name TEXT NOT NULL,
  tier         TEXT,
  name         TEXT NOT NULL,
  email        TEXT NOT NULL,
  discord      TEXT,
  message      TEXT NOT NULL,
  page         TEXT,                             -- 신청한 페이지
  is_read      INTEGER NOT NULL DEFAULT 0,       -- 0 = 안 읽음, 1 = 읽음
  mail_status  TEXT NOT NULL DEFAULT 'pending'
               CHECK (mail_status IN ('pending', 'sent', 'failed')),
  mail_error   TEXT                              -- 메일 실패 사유 (최대 300글자)
);

-- 최신순 목록, 보관 기간 정리용
CREATE INDEX IF NOT EXISTS idx_applications_created_at ON applications (created_at);

-- 신청 횟수 제한 기록 (IP 는 소금값과 섞은 SHA-256 해시로만 저장, 2일 뒤 삭제)
CREATE TABLE IF NOT EXISTS rate_limits (
  ip_hash    TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_hash_time ON rate_limits (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_rate_limits_created_at ON rate_limits (created_at);

-- 편집기에서 바꾸는 설정 (예: notifyEmail = 알림 받을 주소)
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
