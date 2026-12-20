/**
 * 후기 받기와 관리자 API.
 *
 * - 공개: POST /reviews  사이트 방문자가 보낸 후기(글 + 사진 최대 5장)를 D1 과 비공개 R2 버킷에 저장하고 알림 메일을 보낸다.
 * - 관리자: GET /admin/reviews, GET /admin/reviews/<id>/images/<n>, PATCH · DELETE /admin/reviews/<id>
 *   편집기가 후기를 읽고, 공개할 때 사진을 받아 사이트 내용에 옮긴 뒤 공개 표시를 남긴다.
 * - 사진 키: <id>/<n> (n = 1부터)
 */
import { corsHeaders, isAllowedOrigin } from "./cors";
import {
  countPendingReviews,
  deleteReview,
  insertReview,
  listReviews,
  tryConsumeRateLimit,
  updateReview,
  type ReviewRecord,
} from "./db";
import type { Env } from "./env";
import { json, readJsonBody } from "./http";
import { getNotifyAddress, sendReviewNotification } from "./mail";
import { randomId, sha256Hex } from "./security";
import { verifyTurnstile } from "./turnstile";
import { parseLimit, REVIEW_IMAGES_MAX, validateReview } from "./validate";

/** 후기 요청 본문 최대 크기 (사진 5장 × 4MB 를 넉넉히 덮는다) */
const REVIEW_BODY_MAX = 16 * 1024 * 1024;
const ADMIN_BODY_MAX = 8 * 1024;
/** 같은 IP 에서 한 시간에 받을 수 있는 후기 수 */
const REVIEW_RATE_MAX = 3;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ITEM_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/** 원격 D1 에 0002_reviews.sql 을 아직 적용하지 않았을 때의 오류 */
function isMissingTable(err: unknown): boolean {
  return /no such table/i.test(err instanceof Error ? err.message : String(err));
}

function imageKeys(id: string): string[] {
  return Array.from({ length: REVIEW_IMAGES_MAX }, (_, i) => `${id}/${i + 1}`);
}

/** 후기 사진을 모두 지운다 (없는 키는 그냥 넘어간다) */
export async function cleanupReviewImages(env: Env, ids: string[]): Promise<void> {
  if (!env.REVIEW_IMAGES || !ids.length) return;
  const keys = ids.flatMap(imageKeys);
  for (let i = 0; i < keys.length; i += 1000) await env.REVIEW_IMAGES.delete(keys.slice(i, i + 1000));
}

// ---------------------------------------------------------------------------
// 공개: 후기 보내기
// ---------------------------------------------------------------------------

export async function handleReviewSubmit(request: Request, env: Env): Promise<Response> {
  // 1) 허용된 사이트에서 온 요청인지
  const origin = request.headers.get("Origin");
  if (!isAllowedOrigin(origin, env.ALLOWED_ORIGINS)) return json(403, { ok: false, error: "origin" });
  const cors = corsHeaders(origin);

  // 2) 크기 확인 + 폼 읽기 + 입력값 검사
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > REVIEW_BODY_MAX) return json(413, { ok: false, error: "too_large" }, cors);
  if (!(request.headers.get("Content-Type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    return json(400, { ok: false, error: "invalid", fields: [] }, cors);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(400, { ok: false, error: "invalid", fields: [] }, cors);
  }
  const checked = await validateReview(form);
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
    console.error("TURNSTILE_SECRET 비밀값이 설정되지 않아 후기를 받을 수 없어요.");
    return json(500, { ok: false, error: "server" }, cors);
  }
  if (input.images.length && !env.REVIEW_IMAGES) {
    console.error("REVIEW_IMAGES(R2 버킷) 바인딩이 없어 사진이 있는 후기를 받을 수 없어요.");
    return json(500, { ok: false, error: "server" }, cors);
  }

  // 4) 같은 IP 에서 너무 자주 보내는지. 신청과 따로 세도록 해시에 review: 를 붙인다
  const ipHash = await sha256Hex(`review:${ip ?? "unknown"}${env.IP_SALT ?? ""}`);
  const now = new Date();
  try {
    const allowed = await tryConsumeRateLimit(env.DB, ipHash, now, REVIEW_RATE_MAX, RATE_WINDOW_MS);
    if (!allowed) return json(429, { ok: false, error: "rate" }, cors);
  } catch (err) {
    if (isMissingTable(err)) return json(404, { ok: false, error: "notfound" }, cors);
    throw err;
  }

  // 5) 저장: 행 → 사진. 사진 저장이 하나라도 실패하면 올린 사진과 행을 지운다
  const review: ReviewRecord = {
    id: randomId(12),
    createdAt: now.toISOString(),
    name: input.name,
    menuId: input.menuId,
    menuName: input.menuName,
    body: input.body,
    imageCount: input.images.length,
    page: input.page,
  };
  try {
    await insertReview(env.DB, review);
  } catch (err) {
    if (isMissingTable(err)) {
      console.error("reviews 표가 없어요. npm run db:init:remote 로 0002_reviews.sql 을 적용해 주세요.");
      return json(404, { ok: false, error: "notfound" }, cors);
    }
    throw err;
  }
  const put: string[] = [];
  try {
    for (const [i, img] of input.images.entries()) {
      const key = `${review.id}/${i + 1}`;
      await env.REVIEW_IMAGES!.put(key, img.bytes, { httpMetadata: { contentType: img.type } });
      put.push(key);
    }
  } catch (err) {
    console.error(`후기 사진 저장 실패 (${review.id}):`, err);
    try {
      if (put.length) await env.REVIEW_IMAGES!.delete(put);
      await deleteReview(env.DB, review.id);
    } catch (cleanupErr) {
      console.error(`실패한 후기 정리 중 오류 (${review.id}):`, cleanupErr);
    }
    return json(500, { ok: false, error: "server" }, cors);
  }

  // 6) 알림 메일. 실패해도 후기는 이미 저장됐으므로 성공으로 답한다
  try {
    const result = await sendReviewNotification(env, review, await getNotifyAddress(env));
    if (result.status === "failed") console.error(`후기 알림 메일 실패 (${review.id}): ${result.error}`);
  } catch (err) {
    console.error(`후기 알림 메일 처리 중 오류 (${review.id}):`, err);
  }

  return json(200, { ok: true, id: review.id }, cors);
}

// ---------------------------------------------------------------------------
// 관리자 API (열쇠 확인은 index.ts 의 handleAdmin 이 먼저 한다)
// ---------------------------------------------------------------------------

/** /admin/reviews 아래 경로를 처리한다. 내 경로가 아니면 null */
export async function handleReviewAdmin(request: Request, env: Env, path: string, method: string, url: URL): Promise<Response | null> {
  if (path !== "/admin/reviews" && !path.startsWith("/admin/reviews/")) return null;
  try {
    return await routeReviewAdmin(request, env, path, method, url);
  } catch (err) {
    // 원격 D1 에 후기 표가 아직 없으면 Worker 를 새로 배포하지 않은 것과 같이 404 로 알린다
    if (isMissingTable(err)) return json(404, { ok: false, error: "notfound" });
    throw err;
  }
}

async function routeReviewAdmin(request: Request, env: Env, path: string, method: string, url: URL): Promise<Response> {
  const notFound = () => json(404, { ok: false, error: "notfound" });

  if (path === "/admin/reviews" && method === "GET") {
    const limit = parseLimit(url.searchParams.get("limit"));
    const [items, pending] = await Promise.all([listReviews(env.DB, limit), countPendingReviews(env.DB)]);
    return json(200, { ok: true, items, pending });
  }

  const img = /^\/admin\/reviews\/([^/]+)\/images\/([^/]+)$/.exec(path);
  if (img) {
    const id = img[1] ?? "";
    const n = Number(img[2]);
    if (method !== "GET" || !ID_RE.test(id) || !Number.isInteger(n) || n < 1 || n > REVIEW_IMAGES_MAX || !env.REVIEW_IMAGES) return notFound();
    const obj = await env.REVIEW_IMAGES.get(`${id}/${n}`);
    if (!obj) return notFound();
    return new Response(obj.body, {
      status: 200,
      headers: {
        "Content-Type": obj.httpMetadata?.contentType || "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const one = /^\/admin\/reviews\/([^/]+)$/.exec(path);
  if (one) {
    const id = one[1] ?? "";
    if (!ID_RE.test(id)) return notFound();

    if (method === "PATCH") {
      const body = await readJsonBody(request, ADMIN_BODY_MAX);
      const b = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
      if (!b) return json(400, { ok: false, error: "invalid", fields: [] });
      const patch: { read?: boolean; status?: "published"; itemId?: string } = {};
      const fields: string[] = [];
      if ("read" in b) {
        if (typeof b.read === "boolean") patch.read = b.read;
        else fields.push("read");
      }
      if ("status" in b) {
        // 공개 표시는 사이트 내용에 넣은 항목 id 와 함께 보낸다
        if (b.status !== "published") fields.push("status");
        else if (typeof b.itemId !== "string" || !ITEM_ID_RE.test(b.itemId)) fields.push("itemId");
        else {
          patch.status = "published";
          patch.itemId = b.itemId;
        }
      }
      if (!fields.length && patch.read === undefined && !patch.status) fields.push("read", "status");
      if (fields.length) return json(400, { ok: false, error: "invalid", fields });
      const changed = await updateReview(env.DB, id, patch, new Date());
      if (!changed) return notFound();
      return json(200, { ok: true });
    }

    if (method === "DELETE") {
      // 사진을 먼저 지운다. 이미 지워진 후기여도 결과는 같으므로 성공으로 답한다
      await cleanupReviewImages(env, [id]);
      await deleteReview(env.DB, id);
      return json(200, { ok: true });
    }
  }

  return notFound();
}
