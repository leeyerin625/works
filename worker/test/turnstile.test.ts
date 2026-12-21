import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "../src/turnstile";

/** siteverify 응답을 흉내 내는 가짜 fetch */
function fakeFetch(status: number, body: unknown): typeof fetch {
  return (async () =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Turnstile 확인", () => {
  it("success 면 통과", async () => {
    expect(await verifyTurnstile("s", "t", null, fakeFetch(200, { success: true, "error-codes": [] }))).toBe("pass");
  });

  it("토큰이 잘못되면 fail (200 으로 와도)", async () => {
    const r = await verifyTurnstile("s", "t", null, fakeFetch(200, { success: false, "error-codes": ["invalid-input-response"] }));
    expect(r).toBe("fail");
  });

  it("토큰이 잘못되면 fail (Cloudflare 가 400 으로 답해도)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await verifyTurnstile("s", "t", null, fakeFetch(400, { success: false, "error-codes": ["invalid-input-response"] }));
    expect(r).toBe("fail");
  });

  it("비밀키가 틀리면 error 이고, 로그에 오류 코드를 남긴다 (Cloudflare 는 400 으로 답한다)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await verifyTurnstile("s", "t", null, fakeFetch(400, { success: false, "error-codes": ["invalid-input-secret"] }));
    expect(r).toBe("error");
    expect(log.mock.calls.flat().join(" ")).toContain("invalid-input-secret");
  });

  it("본문이 JSON 이 아닌 서버 오류는 error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await verifyTurnstile("s", "t", null, fakeFetch(502, "<html>bad gateway</html>"))).toBe("error");
  });

  it("토큰이 비었으면 Cloudflare 에 묻지 않고 fail", async () => {
    const f = vi.fn();
    expect(await verifyTurnstile("s", "", null, f as unknown as typeof fetch)).toBe("fail");
    expect(f).not.toHaveBeenCalled();
  });
});
