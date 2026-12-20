-- 후기 (방문자가 보낸 후기. 관리자가 편집기에서 공개하면 사이트 내용에 옮겨진다)
-- 적용: npx wrangler d1 migrations apply yerin-apply --remote  (로컬은 --local)
-- 사진은 R2 버킷 yerin-review-images 에 <id>/<n> 키로 둔다 (n = 1부터)

CREATE TABLE IF NOT EXISTS reviews (
  id           TEXT PRIMARY KEY,          -- 무작위 12글자
  created_at   TEXT NOT NULL,
  name         TEXT NOT NULL,
  menu_id      TEXT,
  menu_name    TEXT,
  body         TEXT NOT NULL,
  image_count  INTEGER NOT NULL DEFAULT 0,
  page         TEXT,                      -- 보낸 페이지 주소
  is_read      INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published')),
  item_id      TEXT,                      -- 공개한 콘텐츠 항목 id
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_reviews_created_at ON reviews (created_at);
