/**
 * yerin-apply Worker
 *
 * - 사이트 방문자의 "패키지 신청"을 받아 D1 에 저장하고 주인에게 알림 메일을 보낸다.
 * - 주인 PC 의 편집기는 관리자 열쇠(ADMIN_KEY)로 신청서를 읽고 관리한다.
 * - 사이트 방문자의 후기를 받아 두고(reviews.ts), 편집기가 공개하면 사이트 내용에 옮겨진다.
 * - 매일 한 번(한국 시간 새벽 3시) 보관 기간이 지난 신청서와 후기를 지운다.
 */
import { corsHeaders, isAllowedOrigin, preflightHeaders } from "./cors";
import {
  cleanupOldRows,
  countApplications,
  countPendingReviews,
  deleteApplication,
  deleteReviews,
  deleteSetting,
  findExpiredReviews,
  getApplication,
  getSetting,
  insertApplication,
  listApplications,
  putSetting,
  setApplicationRead,
  SETTING_NOTIFY_EMAIL,
  tryConsumeRateLimit,
  updateMailStatus,
} from "./db";
import type { Env } from "./env";
import { json, readJsonBody } from "./http";
import { getNotifyAddress, sendNotification } from "./mail";
import type { ApplicationForMail } from "./mime";
import { cleanupReviewImages, handleReviewAdmin, handleReviewSubmit } from "./reviews";
import { isAdminAuthorized, randomId, sha256Hex } from "./security";
import { verifyTurnstile } from "./turnstile";
import { isValidEmail, parseIsoDate, parseLimit, parseRetentionDays, validateApplication } from "./validate";

/** 신청서 본문 최대 크기 (바이트) */
const APPLY_BODY_MAX = 64 * 1024;
/** 관리자 API 본문 최대 크기 (바이트) */
const ADMIN_BODY_MAX = 8 * 1024;
/** 같은 IP 에서 한 시간에 받을 수 있는 신청 수 */
const RATE_MAX = 5;
const RATE_WINDOW_MS = 60 * 60 * 1000;
/** 신청 횟수 기록 보관 기간 */
const RATE_KEEP_MS = 2 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 공개한 후기는 사이트 내용에 옮겼으므로 30일 뒤 지운다 */
const PUBLISHED_REVIEW_KEEP_MS = 30 * DAY_MS;

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (err) {
      console.error("요청 처리 중 오류:", err);
      const origin = request.headers.get("Origin");
      const headers = isAllowedOrigin(origin, env.ALLOWED_ORIGINS) ? corsHeaders(origin) : undefined;
      return json(500, { ok: false, error: "server" }, headers);
    }
  },

  async scheduled(_controller, env): Promise<void> {
    await runCleanup(env);
  },
} satisfies ExportedHandler<Env>;

// ---------------------------------------------------------------------------
// 길 안내(라우터)
// ---------------------------------------------------------------------------

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const origin = request.headers.get("Origin");
  const allowed = isAllowedOrigin(origin, env.ALLOWED_ORIGINS);
  const cors = allowed ? corsHeaders(origin) : undefined;

  // 브라우저의 사전 확인 요청: 허용된 사이트에만 CORS 머리글을 준다
  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: allowed ? preflightHeaders(origin) : {} });
  }

  if (path === "/health" && method === "GET") {
    return json(200, { ok: true }, cors);
  }

  if (path === "/apply" && method === "POST") {
    return handleApply(request, env);
  }

  if (path === "/reviews" && method === "POST") {
    return handleReviewSubmit(request, env);
  }

  if (path === "/admin" || path.startsWith("/admin/")) {
    return handleAdmin(request, env, url, path, method);
  }

  return notFound(cors);
}

function notFound(headers?: Record<string, string>): Response {
  return json(404, { ok: false, error: "notfound" }, headers);
}

// ---------------------------------------------------------------------------
// 공개: 패키지 신청
// ---------------------------------------------------------------------------

async function handleApply(request: Request, env: Env): Promise<Response> {
  // 1) 허용된 사이트에서 온 요청인지
  const origin = request.headers.get("Origin");
  if (!isAllowedOrigin(origin, env.ALLOWED_ORIGINS)) {
    return json(403, { ok: false, error: "origin" });
  }
  const cors = corsHeaders(origin);

  // 2) 본문 읽기 + 입력값 검사
  const body = await readJsonBody(request, APPLY_BODY_MAX);
  if (body === undefined) return json(400, { ok: false, error: "invalid", fields: [] }, cors);
  const checked = validateApplication(body);
  if (!checked.ok) return json(400, { ok: false, error: "invalid", fields: checked.fields }, cors);
  const input = checked.value;

  const ip = request.headers.get("CF-Connecting-IP");

  // 3) Turnstile(사람인지) 확인
  const secret = env.TURNSTILE_SECRET?.trim();
  if (secret) {
    const outcome = await verifyTurnstile(secret, input.turnstileToken, ip);
    if (outcome === "fail") return json(403, { ok: false, error: "bot" }, cors);
    if (outcome === "error") return json(500, { ok: false, error: "server" }, cors);
  } else if (env.ALLOW_NO_TURNSTILE !== "1") {
    console.error("TURNSTILE_SECRET 비밀값이 설정되지 않아 신청을 받을 수 없어요.");
    return json(500, { ok: false, error: "server" }, cors);
  }

  // 4) 같은 IP 에서 너무 자주 보내는지 (IP 는 소금값과 섞은 해시로만 저장)
  const salt = env.IP_SALT ?? "";
  if (!salt) console.warn("IP_SALT 비밀값이 비어 있어요. 설정해 주세요.");
  const ipHash = await sha256Hex(`${ip ?? "unknown"}${salt}`);
  const now = new Date();
  const allowed = await tryConsumeRateLimit(env.DB, ipHash, now, RATE_MAX, RATE_WINDOW_MS);
  if (!allowed) return json(429, { ok: false, error: "rate" }, cors);

  // 5) 저장
  const app: ApplicationForMail = {
    id: randomId(12),
    createdAt: now.toISOString(),
    packageId: input.packageId,
    packageName: input.packageName,
    tier: input.tier,
    name: input.name,
    email: input.email,
    discord: input.discord,
    message: input.message,
    page: input.page,
  };
  await insertApplication(env.DB, app);

  // 6) 알림 메일 → 결과 기록. 여기서 실패해도 신청은 이미 저장됐으므로 성공으로 답한다
  try {
    const notifyTo = await getNotifyAddress(env);
    const result = await sendNotification(env, app, notifyTo);
    if (result.status === "failed") console.error(`알림 메일 실패 (${app.id}): ${result.error}`);
    await updateMailStatus(env.DB, app.id, result.status, result.error);
  } catch (err) {
    console.error(`알림 메일 처리 중 오류 (${app.id}):`, err);
  }

  return json(200, { ok: true, id: app.id }, cors);
}

// ---------------------------------------------------------------------------
// 관리자 API (편집기 전용)
// ---------------------------------------------------------------------------

async function handleAdmin(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response> {
  if (!env.ADMIN_KEY?.trim()) console.error("ADMIN_KEY 비밀값이 설정되지 않아 관리자 API 를 쓸 수 없어요.");
  if (!isAdminAuthorized(request.headers.get("Authorization"), env.ADMIN_KEY)) {
    return json(401, { ok: false, error: "auth" });
  }

  if (path === "/admin/ping" && method === "GET") {
    const counts = await countApplications(env.DB);
    // 후기 표가 아직 없어도(원격 D1 적용 전) 신청서 확인은 그대로 되게 0 으로 답한다
    const reviewsPending = await countPendingReviews(env.DB).catch((err: unknown) => {
      console.error("공개 대기 후기 수를 세지 못했어요:", err);
      return 0;
    });
    return json(200, { ok: true, unread: counts.unread, total: counts.total, reviewsPending });
  }

  const review = await handleReviewAdmin(request, env, path, method, url);
  if (review) return review;

  if (path === "/admin/applications" && method === "GET") {
    const limit = parseLimit(url.searchParams.get("limit"));
    const before = parseIsoDate(url.searchParams.get("before"));
    if (before === undefined) return json(400, { ok: false, error: "invalid", fields: ["before"] });
    const [items, counts] = await Promise.all([listApplications(env.DB, limit, before), countApplications(env.DB)]);
    return json(200, { ok: true, items, unread: counts.unread });
  }

  if (path === "/admin/settings") {
    if (method === "GET") {
      const notifyEmail = await getSetting(env.DB, SETTING_NOTIFY_EMAIL);
      return json(200, { ok: true, notifyEmail });
    }
    if (method === "PUT") {
      const body = await readJsonBody(request, ADMIN_BODY_MAX);
      if (typeof body !== "object" || body === null || !("notifyEmail" in body)) {
        return json(400, { ok: false, error: "invalid", fields: ["notifyEmail"] });
      }
      const value = (body as { notifyEmail: unknown }).notifyEmail;
      // null 을 보내면 저장된 주소를 지우고 NOTIFY_TO 로 되돌린다
      if (value === null) {
        await deleteSetting(env.DB, SETTING_NOTIFY_EMAIL);
        return json(200, { ok: true });
      }
      const email = typeof value === "string" ? value.trim() : "";
      if (!isValidEmail(email)) return json(400, { ok: false, error: "invalid", fields: ["notifyEmail"] });
      await putSetting(env.DB, SETTING_NOTIFY_EMAIL, email);
      return json(200, { ok: true });
    }
    return notFound();
  }

  const match = /^\/admin\/applications\/([^/]+)(\/resend)?$/.exec(path);
  if (match) {
    const id = match[1] ?? "";
    if (!ID_RE.test(id)) return notFound();
    const isResend = Boolean(match[2]);

    if (isResend && method === "POST") {
      const app = await getApplication(env.DB, id);
      if (!app) return notFound();
      const result = await sendNotification(env, app, await getNotifyAddress(env));
      await updateMailStatus(env.DB, id, result.status, result.error);
      return json(200, { ok: true, mailStatus: result.status, mailError: result.error });
    }

    if (!isResend && method === "PATCH") {
      const body = await readJsonBody(request, ADMIN_BODY_MAX);
      const read = typeof body === "object" && body !== null ? (body as { read?: unknown }).read : undefined;
      if (typeof read !== "boolean") return json(400, { ok: false, error: "invalid", fields: ["read"] });
      const changed = await setApplicationRead(env.DB, id, read);
      if (!changed) return notFound();
      return json(200, { ok: true });
    }

    if (!isResend && method === "DELETE") {
      // 이미 지워진 신청서여도 결과는 같으므로 성공으로 답한다
      await deleteApplication(env.DB, id);
      return json(200, { ok: true });
    }
  }

  return notFound();
}

// ---------------------------------------------------------------------------
// 정기 정리 (cron)
// ---------------------------------------------------------------------------

async function runCleanup(env: Env, now = Date.now()): Promise<void> {
  const days = parseRetentionDays(env.RETENTION_DAYS);
  const applicationsBefore = new Date(now - days * DAY_MS).toISOString();
  const rateLimitsBefore = new Date(now - RATE_KEEP_MS).toISOString();
  const removed = await cleanupOldRows(env.DB, applicationsBefore, rateLimitsBefore);
  console.log(
    `정기 정리 완료: 신청서 ${removed.applications}건(보관 ${days}일), 신청 횟수 기록 ${removed.rateLimits}건 삭제`,
  );
  try {
    const ids = await findExpiredReviews(env.DB, new Date(now - PUBLISHED_REVIEW_KEEP_MS).toISOString(), applicationsBefore);
    // 사진을 먼저 지운다: 실패하면 행이 남아 있어서 다음 정리 때 다시 시도한다 (행만 지워지고 사진이 남지 않게)
    await cleanupReviewImages(env, ids);
    await deleteReviews(env.DB, ids);
    console.log(`후기 정리 완료: ${ids.length}건 삭제`);
  } catch (err) {
    console.error("후기 정리 중 오류:", err);
  }
}
