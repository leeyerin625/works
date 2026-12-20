/**
 * D1 데이터베이스 읽기/쓰기.
 * 표 구조는 migrations/0001_init.sql 에 있다.
 */
import type { ApplicationForMail } from "./mime";

export type MailStatus = "pending" | "sent" | "failed";

/** 관리자 API 가 돌려주는 신청서 한 건 */
export interface ApplicationItem extends ApplicationForMail {
  read: boolean;
  mailStatus: MailStatus;
  mailError: string | null;
}

/** 표에 저장된 모양 그대로의 한 줄 */
interface ApplicationRow {
  id: string;
  created_at: string;
  package_id: string;
  package_name: string;
  tier: string | null;
  name: string;
  email: string;
  discord: string | null;
  message: string;
  page: string | null;
  is_read: number;
  mail_status: MailStatus;
  mail_error: string | null;
}

const APPLICATION_COLUMNS =
  "id, created_at, package_id, package_name, tier, name, email, discord, message, page, is_read, mail_status, mail_error";

function toItem(row: ApplicationRow): ApplicationItem {
  return {
    id: row.id,
    createdAt: row.created_at,
    packageId: row.package_id,
    packageName: row.package_name,
    tier: row.tier,
    name: row.name,
    email: row.email,
    discord: row.discord,
    message: row.message,
    page: row.page,
    read: row.is_read === 1,
    mailStatus: row.mail_status,
    mailError: row.mail_error,
  };
}

// ---------------------------------------------------------------------------
// 신청서
// ---------------------------------------------------------------------------

/** 새 신청서 저장 (메일 상태는 "pending" 으로 시작) */
export async function insertApplication(db: D1Database, app: ApplicationForMail): Promise<void> {
  await db
    .prepare(
      `INSERT INTO applications (id, created_at, package_id, package_name, tier, name, email, discord, message, page)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      app.id,
      app.createdAt,
      app.packageId,
      app.packageName,
      app.tier,
      app.name,
      app.email,
      app.discord,
      app.message,
      app.page,
    )
    .run();
}

/** 메일 보낸 결과 기록 */
export async function updateMailStatus(
  db: D1Database,
  id: string,
  status: MailStatus,
  error: string | null,
): Promise<void> {
  await db.prepare("UPDATE applications SET mail_status = ?, mail_error = ? WHERE id = ?").bind(status, error, id).run();
}

/** 신청서 한 건 */
export async function getApplication(db: D1Database, id: string): Promise<ApplicationItem | null> {
  const row = await db
    .prepare(`SELECT ${APPLICATION_COLUMNS} FROM applications WHERE id = ?`)
    .bind(id)
    .first<ApplicationRow>();
  return row ? toItem(row) : null;
}

/** 최신순 목록. before 를 주면 그 시각보다 앞선 것만 */
export async function listApplications(db: D1Database, limit: number, before: string | null): Promise<ApplicationItem[]> {
  const { results } = await db
    .prepare(
      `SELECT ${APPLICATION_COLUMNS} FROM applications
       WHERE (?1 IS NULL OR created_at < ?1)
       ORDER BY created_at DESC, id DESC
       LIMIT ?2`,
    )
    .bind(before, limit)
    .all<ApplicationRow>();
  return results.map(toItem);
}

/** 전체 개수와 안 읽은 개수 */
export async function countApplications(db: D1Database): Promise<{ total: number; unread: number }> {
  const row = await db
    .prepare("SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END), 0) AS unread FROM applications")
    .first<{ total: number; unread: number }>();
  return { total: Number(row?.total ?? 0), unread: Number(row?.unread ?? 0) };
}

/** 읽음 표시 바꾸기. 바뀐 줄이 있으면 true */
export async function setApplicationRead(db: D1Database, id: string, read: boolean): Promise<boolean> {
  const result = await db.prepare("UPDATE applications SET is_read = ? WHERE id = ?").bind(read ? 1 : 0, id).run();
  return result.meta.changes > 0;
}

/** 신청서 삭제 */
export async function deleteApplication(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM applications WHERE id = ?").bind(id).run();
}

// ---------------------------------------------------------------------------
// 신청 횟수 제한
// ---------------------------------------------------------------------------

/**
 * 같은 IP(해시)에서 최근 windowMs 동안 max 번보다 적게 신청했으면 기록을 남기고 true.
 * 세는 것과 기록을 한 문장으로 처리해서 동시에 여러 번 눌러도 숫자가 어긋나지 않는다.
 */
export async function tryConsumeRateLimit(
  db: D1Database,
  ipHash: string,
  now: Date,
  max: number,
  windowMs: number,
): Promise<boolean> {
  const since = new Date(now.getTime() - windowMs).toISOString();
  const result = await db
    .prepare(
      `INSERT INTO rate_limits (ip_hash, created_at)
       SELECT ?1, ?2
       WHERE (SELECT COUNT(*) FROM rate_limits WHERE ip_hash = ?1 AND created_at > ?3) < ?4`,
    )
    .bind(ipHash, now.toISOString(), since, max)
    .run();
  return result.meta.changes > 0;
}

// ---------------------------------------------------------------------------
// 설정
// ---------------------------------------------------------------------------

export const SETTING_NOTIFY_EMAIL = "notifyEmail";

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function putSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(key, value, new Date().toISOString())
    .run();
}

export async function deleteSetting(db: D1Database, key: string): Promise<void> {
  await db.prepare("DELETE FROM settings WHERE key = ?").bind(key).run();
}

// ---------------------------------------------------------------------------
// 정기 정리
// ---------------------------------------------------------------------------

/** 오래된 신청서와 신청 횟수 기록을 지운다. 지운 개수를 돌려준다 */
export async function cleanupOldRows(
  db: D1Database,
  applicationsBefore: string,
  rateLimitsBefore: string,
): Promise<{ applications: number; rateLimits: number }> {
  const [apps, rates] = await db.batch([
    db.prepare("DELETE FROM applications WHERE created_at < ?").bind(applicationsBefore),
    db.prepare("DELETE FROM rate_limits WHERE created_at < ?").bind(rateLimitsBefore),
  ]);
  return { applications: apps?.meta.changes ?? 0, rateLimits: rates?.meta.changes ?? 0 };
}

// ---------------------------------------------------------------------------
// 후기 (표 구조는 migrations/0002_reviews.sql)
// ---------------------------------------------------------------------------

export type ReviewStatus = "pending" | "published";

/** 새로 저장할 후기 */
export interface ReviewRecord {
  id: string;
  createdAt: string;
  name: string;
  menuId: string | null;
  menuName: string | null;
  body: string;
  imageCount: number;
  page: string | null;
}

/** 관리자 API 가 돌려주는 후기 한 건 */
export interface ReviewItem extends ReviewRecord {
  read: boolean;
  status: ReviewStatus;
  itemId: string | null;
  publishedAt: string | null;
}

interface ReviewRow {
  id: string;
  created_at: string;
  name: string;
  menu_id: string | null;
  menu_name: string | null;
  body: string;
  image_count: number;
  page: string | null;
  is_read: number;
  status: ReviewStatus;
  item_id: string | null;
  published_at: string | null;
}

const REVIEW_COLUMNS = "id, created_at, name, menu_id, menu_name, body, image_count, page, is_read, status, item_id, published_at";

function toReview(row: ReviewRow): ReviewItem {
  return {
    id: row.id,
    createdAt: row.created_at,
    name: row.name,
    menuId: row.menu_id,
    menuName: row.menu_name,
    body: row.body,
    imageCount: Number(row.image_count),
    page: row.page,
    read: row.is_read === 1,
    status: row.status,
    itemId: row.item_id,
    publishedAt: row.published_at,
  };
}

export async function insertReview(db: D1Database, r: ReviewRecord): Promise<void> {
  await db
    .prepare(
      `INSERT INTO reviews (id, created_at, name, menu_id, menu_name, body, image_count, page)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(r.id, r.createdAt, r.name, r.menuId, r.menuName, r.body, r.imageCount, r.page)
    .run();
}

/** 최신순 목록 */
export async function listReviews(db: D1Database, limit: number): Promise<ReviewItem[]> {
  const { results } = await db
    .prepare(`SELECT ${REVIEW_COLUMNS} FROM reviews ORDER BY created_at DESC, id DESC LIMIT ?`)
    .bind(limit)
    .all<ReviewRow>();
  return results.map(toReview);
}

export async function getReview(db: D1Database, id: string): Promise<ReviewItem | null> {
  const row = await db.prepare(`SELECT ${REVIEW_COLUMNS} FROM reviews WHERE id = ?`).bind(id).first<ReviewRow>();
  return row ? toReview(row) : null;
}

/** 읽음 · 공개 표시 바꾸기. 공개 표시는 itemId 와 함께, 공개한 시각을 남긴다. 바뀐 줄이 있으면 true */
export async function updateReview(
  db: D1Database,
  id: string,
  patch: { read?: boolean; status?: "published"; itemId?: string },
  now: Date,
): Promise<boolean> {
  const sets: string[] = [];
  const args: unknown[] = [];
  if (patch.read !== undefined) {
    sets.push("is_read = ?");
    args.push(patch.read ? 1 : 0);
  }
  if (patch.status === "published") {
    // 공개하면 읽은 것으로도 친다
    sets.push("status = 'published'", "item_id = ?", "published_at = ?", "is_read = 1");
    args.push(patch.itemId ?? null, now.toISOString());
  }
  if (!sets.length) return false;
  const result = await db
    .prepare(`UPDATE reviews SET ${sets.join(", ")} WHERE id = ?`)
    .bind(...args, id)
    .run();
  return result.meta.changes > 0;
}

export async function deleteReview(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM reviews WHERE id = ?").bind(id).run();
}

/** 아직 공개하지 않은 후기 수 */
export async function countPendingReviews(db: D1Database): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM reviews WHERE status = 'pending'").first<{ n: number }>();
  return Number(row?.n ?? 0);
}

/**
 * 정리할 후기 id: 공개한 지 오래된 후기(이미 사이트 내용에 옮겼다)와 보관 기간이 지난 공개 대기 후기.
 * 지우지는 않는다. 사진을 먼저 지운 뒤 deleteReviews 로 행을 지운다 (사진 지우기가 실패하면 행이 남아 다음에 다시 시도).
 */
export async function findExpiredReviews(db: D1Database, publishedBefore: string, createdBefore: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT id FROM reviews
       WHERE (status = 'published' AND published_at < ?1) OR (status = 'pending' AND created_at < ?2)`,
    )
    .bind(publishedBefore, createdBefore)
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

/** 후기 행 여러 개 지우기 */
export async function deleteReviews(db: D1Database, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await db.batch(ids.map((id) => db.prepare("DELETE FROM reviews WHERE id = ?").bind(id)));
}
