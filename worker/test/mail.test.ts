import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { sendNotification, toMailError } from "../src/mail";
import type { ApplicationForMail } from "../src/mime";
import { verifyTurnstile } from "../src/turnstile";

const app: ApplicationForMail = {
  id: "AbC123_-xYz9",
  createdAt: "2026-12-07T12:34:56.000Z",
  packageId: "basic",
  packageName: "베이직 패키지",
  tier: null,
  name: "홍길동",
  email: "hong@example.com",
  discord: null,
  message: "안녕하세요",
  page: null,
};

function makeEnv(over: Partial<Env> = {}): { env: Env; sent: Array<{ from: string; to: string; raw: string }> } {
  const sent: Array<{ from: string; to: string; raw: string }> = [];
  const env = {
    DB: {} as D1Database,
    MAIL_FROM: "noreply@yerin-studio.com",
    MAILER: {
      send: vi.fn(async (message: { from: string; to: string; raw: string }) => {
        sent.push(message);
        return { messageId: "x" };
      }),
    },
    ...over,
  } as unknown as Env;
  return { env, sent };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sendNotification", () => {
  it("기본: Email Routing(MAILER)으로 보낸다", async () => {
    const { env, sent } = makeEnv();
    const result = await sendNotification(env, app, "owner@example.com");
    expect(result).toEqual({ status: "sent", error: null });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.from).toBe("noreply@yerin-studio.com");
    expect(sent[0]?.to).toBe("owner@example.com");
    expect(sent[0]?.raw).toContain("Reply-To: =?UTF-8?B?");
    expect(sent[0]?.raw).toContain("<hong@example.com>");
    expect(sent[0]?.raw).toMatch(/Message-ID: <AbC123_-xYz9\.[A-Za-z0-9_-]+@yerin-studio\.com>/);
  });

  it("RESEND_API_KEY 가 있으면 Resend 로 보낸다", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "r1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { env, sent } = makeEnv({ RESEND_API_KEY: "re_test" });
    const result = await sendNotification(env, app, "owner@example.com");
    expect(result).toEqual({ status: "sent", error: null });
    expect(sent).toHaveLength(0);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      from: "Yerin 사이트 <noreply@yerin-studio.com>",
      to: ["owner@example.com"],
      reply_to: "hong@example.com",
      subject: "[패키지 신청] 베이직 패키지 · 홍길동",
    });
    expect(body.html).toContain("안녕하세요");
    expect(body.text).toContain("안녕하세요");
  });

  it("Resend 가 거절하면 실패 사유를 남긴다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("domain not verified", { status: 403 })));
    const { env } = makeEnv({ RESEND_API_KEY: "re_test" });
    const result = await sendNotification(env, app, "owner@example.com");
    expect(result.status).toBe("failed");
    expect(result.error).toContain("403");
  });

  it("발송 오류는 예외 대신 failed 로 돌려준다 (최대 300글자)", async () => {
    const { env } = makeEnv({
      MAILER: { send: vi.fn(async () => Promise.reject(new Error("x".repeat(500)))) } as unknown as SendEmail,
    });
    const result = await sendNotification(env, app, "owner@example.com");
    expect(result.status).toBe("failed");
    expect(result.error?.length).toBe(300);
  });

  it("알림 주소나 보내는 주소가 없으면 failed", async () => {
    const { env, sent } = makeEnv();
    expect((await sendNotification(env, app, null)).status).toBe("failed");
    const noFrom = makeEnv({ MAIL_FROM: "" });
    expect((await sendNotification(noFrom.env, app, "owner@example.com")).status).toBe("failed");
    const noMailer = makeEnv({ MAILER: undefined });
    const r = await sendNotification(noMailer.env, app, "owner@example.com");
    expect(r.status).toBe("failed");
    expect(r.error).toContain("MAILER");
    expect(sent).toHaveLength(0);
  });

  it("toMailError", () => {
    expect(toMailError(new Error("boom"))).toBe("boom");
    expect(toMailError("plain")).toBe("plain");
    expect(toMailError(new Error(""))).toBe("Error");
  });
});

describe("verifyTurnstile", () => {
  const ok = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));

  it("성공이면 pass, 보낸 값 확인", async () => {
    const f = ok({ success: true });
    expect(await verifyTurnstile("secret", "tok", "1.2.3.4", f as unknown as typeof fetch)).toBe("pass");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const form = init.body as URLSearchParams;
    expect(form.get("secret")).toBe("secret");
    expect(form.get("response")).toBe("tok");
    expect(form.get("remoteip")).toBe("1.2.3.4");
  });

  it("토큰이 틀리면 fail", async () => {
    const f = ok({ success: false, "error-codes": ["invalid-input-response"] });
    expect(await verifyTurnstile("secret", "tok", null, f as unknown as typeof fetch)).toBe("fail");
  });

  it("토큰이 비었으면 묻지 않고 fail", async () => {
    const f = ok({ success: true });
    expect(await verifyTurnstile("secret", "", null, f as unknown as typeof fetch)).toBe("fail");
    expect(f).not.toHaveBeenCalled();
  });

  it("비밀 키 문제나 연결 실패는 error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const bad = ok({ success: false, "error-codes": ["invalid-input-secret"] });
    expect(await verifyTurnstile("secret", "tok", null, bad as unknown as typeof fetch)).toBe("error");
    const down = vi.fn(async () => {
      throw new Error("network");
    });
    expect(await verifyTurnstile("secret", "tok", null, down as unknown as typeof fetch)).toBe("error");
  });
});
