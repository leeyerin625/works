import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db", () => ({
  SETTING_NOTIFY_EMAIL: "notifyEmail",
  getSetting: vi.fn(async () => null),
  tryConsumeRateLimit: vi.fn(async () => true),
  insertReview: vi.fn(async () => {}),
  listReviews: vi.fn(async () => []),
  getReview: vi.fn(async () => null),
  updateReview: vi.fn(async () => true),
  deleteReview: vi.fn(async () => {}),
  countPendingReviews: vi.fn(async () => 2),
  findExpiredReviews: vi.fn(async () => []),
  deleteReviews: vi.fn(async () => {}),
  countApplications: vi.fn(async () => ({ total: 4, unread: 1 })),
  cleanupOldRows: vi.fn(async () => ({ applications: 0, rateLimits: 0 })),
}));

import * as db from "../src/db";
import worker from "../src/index";
import type { Env } from "../src/env";
import { sha256Hex } from "../src/security";
import { imageSize, sniffImage, validateReview } from "../src/validate";
import { buildReviewMail } from "../src/mime";

const ORIGIN = "https://www.example.com";
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const be32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0));
/** 머리(가로 · 세로가 적힌 곳)까지만 있는 사진 바이트 */
function jpeg(w: number, h: number): Uint8Array {
  const app0 = [0xff, 0xe0, ...be16(16), ...ascii("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const sof0 = [0xff, 0xc0, ...be16(17), 8, ...be16(h), ...be16(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof0, 0xff, 0xda, 0, 2]);
}
function png(w: number, h: number): Uint8Array {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...ascii("IHDR"), ...be32(w), ...be32(h), 8, 2, 0, 0, 0]);
}
function webp(chunk: "VP8X" | "VP8L" | "VP8 ", w: number, h: number): Uint8Array {
  let body: number[];
  if (chunk === "VP8X") body = [0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)];
  else if (chunk === "VP8L") {
    const bits = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14);
    body = [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255];
  } else body = [0, 0, 0, 0x9d, 0x01, 0x2a, w & 255, (w >> 8) & 0x3f, h & 255, (h >> 8) & 0x3f];
  return new Uint8Array([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBP"), ...ascii(chunk), body.length, 0, 0, 0, ...body]);
}
const JPEG = jpeg(32, 16);
const PNG = png(20, 10);
const WEBP = webp("VP8X", 64, 48);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]);

function fakeR2(failOn?: string) {
  const store = new Map<string, { bytes: Uint8Array; type?: string }>();
  return {
    store,
    put: vi.fn(async (key: string, value: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) => {
      if (failOn && key === failOn) throw new Error("r2 down");
      store.set(key, { bytes: new Uint8Array(value as ArrayBuffer), type: opts?.httpMetadata?.contentType });
      return {};
    }),
    get: vi.fn(async (key: string) => {
      const v = store.get(key);
      if (!v) return null;
      return { body: new Blob([v.bytes]).stream(), httpMetadata: { contentType: v.type } };
    }),
    delete: vi.fn(async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    }),
  };
}

function makeEnv(over: Partial<Env> = {}, r2 = fakeR2()): { env: Env; r2: ReturnType<typeof fakeR2> } {
  const env = {
    DB: {} as D1Database,
    REVIEW_IMAGES: r2 as unknown as R2Bucket,
    ALLOWED_ORIGINS: ORIGIN,
    ALLOW_NO_TURNSTILE: "1",
    IP_SALT: "salt",
    ADMIN_KEY: "admin-secret",
    RETENTION_DAYS: "365",
    ...over,
  } as Env;
  return { env, r2 };
}

function form(over: Record<string, string> = {}, images: Uint8Array[] = []): FormData {
  const fd = new FormData();
  const base = { name: "하나", menuId: "k1", menuName: "방송영상 패키지", body: "정말 만족스러웠어요. 다음에도 부탁드려요!", page: "/review", turnstileToken: "tok", ...over };
  for (const [k, v] of Object.entries(base)) fd.append(k, v);
  images.forEach((b, i) => fd.append("images", new File([b], `review-${i + 1}.jpg`, { type: "image/jpeg" })));
  return fd;
}

function post(fd: FormData, origin = ORIGIN): Request {
  return new Request("https://w.test/reviews", { method: "POST", body: fd, headers: { Origin: origin, "CF-Connecting-IP": "1.2.3.4" } });
}
function admin(path: string, init: RequestInit = {}, key = "admin-secret"): Request {
  return new Request(`https://w.test${path}`, { ...init, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
}
const call = (req: Request, env: Env) => worker.fetch(req as never, env);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.tryConsumeRateLimit).mockResolvedValue(true);
});

describe("입력 검사", () => {
  it("sniffImage: JPEG · PNG · WebP 머리 바이트, 그 밖 null", () => {
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(WEBP)).toBe("image/webp");
    expect(sniffImage(GIF)).toBeNull();
    expect(sniffImage(new Uint8Array([1, 2]))).toBeNull();
  });

  it("validateReview: page가 200자를 넘어도 거절하지 않고 200자로 자른다 (긴 추적 꼬리표)", async () => {
    const r = await validateReview(form({ page: "/review?fbclid=" + "x".repeat(300) }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.page).toBe(("/review?fbclid=" + "x".repeat(300)).slice(0, 200));
  });

  it("validateReview: 올바른 값은 ok, 메뉴가 비면 null", async () => {
    const r = await validateReview(form({ menuId: "", menuName: "" }, [JPEG, PNG]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.name).toBe("하나");
    expect(r.value.menuId).toBeNull();
    expect(r.value.menuName).toBeNull();
    expect(r.value.images.map((i) => i.type)).toEqual(["image/jpeg", "image/png"]);
  });

  it("validateReview: 닉네임 21자 · 후기 9자 · 사진 6장 · 4MB 넘는 사진 · GIF 바이트 → fields", async () => {
    const fields = async (fd: FormData) => {
      const r = await validateReview(fd);
      return r.ok ? [] : r.fields;
    };
    expect(await fields(form({ name: "가".repeat(21) }))).toEqual(["name"]);
    expect(await fields(form({ body: "가".repeat(9) }))).toEqual(["body"]);
    expect(await fields(form({}, [JPEG, JPEG, JPEG, JPEG, JPEG, JPEG]))).toEqual(["images"]);
    const big = new Uint8Array(4 * 1024 * 1024 + 1);
    big.set(JPEG);
    expect(await fields(form({}, [big]))).toEqual(["images"]);
    expect(await fields(form({}, [GIF]))).toEqual(["images"]);
  });

  it("imageSize: JPEG(SOF) · PNG(IHDR) · WebP(VP8X · VP8L · VP8) 머리에서 가로 · 세로를 읽고, 못 읽으면 null", () => {
    expect(imageSize(jpeg(2000, 1500))).toEqual({ w: 2000, h: 1500 });
    expect(imageSize(png(640, 4096))).toEqual({ w: 640, h: 4096 });
    expect(imageSize(webp("VP8X", 3000, 2000))).toEqual({ w: 3000, h: 2000 });
    expect(imageSize(webp("VP8L", 1200, 900))).toEqual({ w: 1200, h: 900 });
    expect(imageSize(webp("VP8 ", 800, 600))).toEqual({ w: 800, h: 600 });
    // SOF 없이 바로 그림 자료(SOS)가 나오는 JPEG, 잘린 PNG
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBeNull();
    expect(imageSize(png(10, 10).slice(0, 20))).toBeNull();
  });

  it("validateReview: 긴 변이 4096px를 넘거나 크기를 읽을 수 없는 사진은 images (4096px는 통과)", async () => {
    const fields = async (fd: FormData) => {
      const r = await validateReview(fd);
      return r.ok ? [] : r.fields;
    };
    expect(await fields(form({}, [png(4096, 4096), jpeg(4096, 100), webp("VP8X", 100, 4096)]))).toEqual([]);
    expect(await fields(form({}, [png(4097, 10)]))).toEqual(["images"]);
    expect(await fields(form({}, [jpeg(10, 40000)]))).toEqual(["images"]);
    expect(await fields(form({}, [webp("VP8X", 16383, 16383)]))).toEqual(["images"]);
    expect(await fields(form({}, [new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2])]))).toEqual(["images"]);
  });

  it("buildReviewMail: 제목과 본문(메뉴 · 글 앞 200자 · 사진 수)", () => {
    const m = buildReviewMail({ id: "r1", createdAt: "2026-12-20T03:00:00.000Z", name: "하나", menuName: "커버곡 패키지", body: "가".repeat(300), imageCount: 2, page: "/review" });
    expect(m.subject).toBe("[후기 도착] 하나");
    expect(m.text).toContain("커버곡 패키지");
    expect(m.text).toContain("가".repeat(200));
    expect(m.text).not.toContain("가".repeat(201));
    expect(m.text).toContain("사진: 2장");
    // 편집기 창 이름은 '받은 편지함'
    expect(m.text).toContain("편집기의 받은 편지함에서");
    expect(m.html).toContain("편집기의 받은 편지함에서");
    expect(m.text + m.html).not.toContain("받은 신청서 · 후기");
  });
});

describe("POST /reviews", () => {
  it("허용 안 된 Origin 403", async () => {
    const { env } = makeEnv();
    const res = await call(post(form(), "https://evil.test"), env);
    expect(res.status).toBe(403);
    expect(db.insertReview).not.toHaveBeenCalled();
  });

  it("성공하면 insertReview 1번 + R2 put 사진 수만큼 + { ok:true, id }", async () => {
    const { env, r2 } = makeEnv();
    const res = await call(post(form({}, [JPEG, PNG])), env);
    expect(res.status).toBe(200);
    const j = (await res.json()) as { ok: boolean; id: string };
    expect(j.ok).toBe(true);
    expect(j.id).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(db.insertReview).toHaveBeenCalledTimes(1);
    const row = vi.mocked(db.insertReview).mock.calls[0]![1];
    expect(row).toMatchObject({ id: j.id, name: "하나", menuId: "k1", menuName: "방송영상 패키지", imageCount: 2, page: "/review" });
    expect(r2.put).toHaveBeenCalledTimes(2);
    expect([...r2.store.keys()]).toEqual([`${j.id}/1`, `${j.id}/2`]);
    expect(r2.store.get(`${j.id}/2`)!.type).toBe("image/png");
  });

  it("입력 오류는 400 fields", async () => {
    const { env } = makeEnv();
    const res = await call(post(form({ body: "짧음" })), env);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "invalid", fields: ["body"] });
  });

  it("R2 put 실패 → 올린 사진 delete + deleteReview + 500", async () => {
    const r2 = fakeR2();
    const { env } = makeEnv({}, r2);
    r2.put.mockImplementation(async (key: string, value: ArrayBuffer | Uint8Array) => {
      if (key.endsWith("/2")) throw new Error("r2 down");
      r2.store.set(key, { bytes: new Uint8Array(value as ArrayBuffer) });
      return {};
    });
    const res = await call(post(form({}, [JPEG, JPEG, JPEG])), env);
    expect(res.status).toBe(500);
    expect(db.deleteReview).toHaveBeenCalledTimes(1);
    expect(r2.store.size).toBe(0);
  });

  it("횟수 제한 해시는 review: 접두로 신청과 따로 (최대 3)", async () => {
    const { env } = makeEnv();
    await call(post(form()), env);
    const [, hash, , max] = vi.mocked(db.tryConsumeRateLimit).mock.calls[0]!;
    expect(hash).toBe(await sha256Hex("review:1.2.3.4salt"));
    expect(max).toBe(3);
    vi.mocked(db.tryConsumeRateLimit).mockResolvedValue(false);
    const res = await call(post(form()), env);
    expect(res.status).toBe(429);
  });

  it("알림 메일이 실패해도 200", async () => {
    const { env } = makeEnv({
      MAIL_FROM: "noreply@example.com",
      NOTIFY_TO: "owner@example.com",
      MAILER: { send: vi.fn(async () => { throw new Error("mail down"); }) } as unknown as SendEmail,
    });
    const res = await call(post(form()), env);
    expect(res.status).toBe(200);
    expect(env.MAILER!.send).toHaveBeenCalledTimes(1);
  });

  it("후기 표가 아직 없으면(원격 D1 적용 전) 404", async () => {
    const { env } = makeEnv();
    vi.mocked(db.insertReview).mockRejectedValueOnce(new Error("D1_ERROR: no such table: reviews: SQLITE_ERROR"));
    const res = await call(post(form()), env);
    expect(res.status).toBe(404);
  });
});

describe("관리자 API", () => {
  it("열쇠 없으면 401", async () => {
    const { env } = makeEnv();
    const res = await call(admin("/admin/reviews", {}, "wrong"), env);
    expect(res.status).toBe(401);
  });

  it("GET 목록: items와 pending", async () => {
    const { env } = makeEnv();
    const item = { id: "r1", createdAt: "x", name: "하나", menuId: null, menuName: null, body: "b", imageCount: 0, page: null, read: false, status: "pending", itemId: null, publishedAt: null };
    vi.mocked(db.listReviews).mockResolvedValueOnce([item as never]);
    const res = await call(admin("/admin/reviews?limit=50"), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, items: [item], pending: 2 });
    expect(vi.mocked(db.listReviews).mock.calls[0]![1]).toBe(50);
  });

  it("GET 사진: 바이트와 Content-Type, 없으면 404", async () => {
    const { env, r2 } = makeEnv();
    r2.store.set("r1/1", { bytes: PNG, type: "image/png" });
    const res = await call(admin("/admin/reviews/r1/images/1"), env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    expect((await call(admin("/admin/reviews/r1/images/2"), env)).status).toBe(404);
    expect((await call(admin("/admin/reviews/r1/images/x"), env)).status).toBe(404);
  });

  it("PATCH: published는 itemId 필수, read만 보내도 된다", async () => {
    const { env } = makeEnv();
    const patch = (body: unknown) => call(admin("/admin/reviews/r1", { method: "PATCH", body: JSON.stringify(body) }), env);
    expect((await patch({ status: "published" })).status).toBe(400);
    expect((await patch({ status: "hidden", itemId: "rv_1" })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    expect((await patch({ status: "published", itemId: "rv_abc" })).status).toBe(200);
    expect(vi.mocked(db.updateReview).mock.calls[0]!.slice(1, 3)).toEqual(["r1", { status: "published", itemId: "rv_abc" }]);
    expect((await patch({ read: true })).status).toBe(200);
    vi.mocked(db.updateReview).mockResolvedValueOnce(false);
    expect((await patch({ read: true })).status).toBe(404);
  });

  it("DELETE는 R2 사진도 지운다 (없어도 성공)", async () => {
    const { env, r2 } = makeEnv();
    r2.store.set("r1/1", { bytes: JPEG });
    r2.store.set("r1/2", { bytes: JPEG });
    r2.store.set("r2/1", { bytes: JPEG });
    const res = await call(admin("/admin/reviews/r1", { method: "DELETE" }), env);
    expect(res.status).toBe(200);
    expect(db.deleteReview).toHaveBeenCalledWith(env.DB, "r1");
    expect([...r2.store.keys()]).toEqual(["r2/1"]);
  });

  it("/admin/ping에 reviewsPending (기존 필드는 그대로)", async () => {
    const { env } = makeEnv();
    const res = await call(admin("/admin/ping"), env);
    expect(await res.json()).toEqual({ ok: true, unread: 1, total: 4, reviewsPending: 2 });
  });

  it("/admin/ping: 후기 표가 없어도 멈추지 않는다", async () => {
    const { env } = makeEnv();
    vi.mocked(db.countPendingReviews).mockRejectedValueOnce(new Error("no such table: reviews"));
    const res = await call(admin("/admin/ping"), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, unread: 1, total: 4, reviewsPending: 0 });
  });
});

describe("정기 정리", () => {
  it("공개 30일 지난 것과 RETENTION_DAYS 지난 공개 대기 후기 삭제 + 사진 삭제", async () => {
    const { env, r2 } = makeEnv({ RETENTION_DAYS: "100" });
    r2.store.set("old1/1", { bytes: JPEG });
    r2.store.set("keep/1", { bytes: JPEG });
    vi.mocked(db.findExpiredReviews).mockResolvedValueOnce(["old1"]);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T00:00:00.000Z"));
    try {
      await worker.scheduled({} as ScheduledController, env);
    } finally {
      vi.useRealTimers();
    }
    const [, publishedBefore, createdBefore] = vi.mocked(db.findExpiredReviews).mock.calls[0]!;
    expect(publishedBefore).toBe("2026-11-20T00:00:00.000Z");
    expect(createdBefore).toBe("2026-09-11T00:00:00.000Z");
    expect([...r2.store.keys()]).toEqual(["keep/1"]);
    expect(vi.mocked(db.deleteReviews)).toHaveBeenCalledWith(env.DB, ["old1"]);
    // 사진을 먼저 지우고 행을 나중에 지운다
    expect(r2.delete.mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(db.deleteReviews).mock.invocationCallOrder.at(-1)!);
  });

  it("사진 지우기가 실패하면 후기 행을 남겨 둔다 (다음 정리 때 다시 시도)", async () => {
    const { env, r2 } = makeEnv();
    r2.delete.mockRejectedValueOnce(new Error("r2 down"));
    vi.mocked(db.findExpiredReviews).mockResolvedValueOnce(["old1"]);
    vi.mocked(db.deleteReviews).mockClear();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await worker.scheduled({} as ScheduledController, env);
    expect(vi.mocked(db.deleteReviews)).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
