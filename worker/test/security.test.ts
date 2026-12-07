import { describe, expect, it } from "vitest";
import { isAllowedOrigin, parseAllowedOrigins, preflightHeaders } from "../src/cors";
import { constantTimeEqual, isAdminAuthorized, randomId, readBearerToken, sha256Hex } from "../src/security";

const ORIGINS = "https://www.yerin-studio.com, https://yerin-studio.github.io/ ,http://127.0.0.1:5179";

describe("CORS 허용 주소", () => {
  it("목록을 정리한다 (공백, 끝의 / 제거)", () => {
    expect(parseAllowedOrigins(ORIGINS)).toEqual([
      "https://www.yerin-studio.com",
      "https://yerin-studio.github.io",
      "http://127.0.0.1:5179",
    ]);
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins(" , ")).toEqual([]);
  });

  it("정확히 같은 주소만 허용", () => {
    expect(isAllowedOrigin("https://www.yerin-studio.com", ORIGINS)).toBe(true);
    expect(isAllowedOrigin("https://yerin-studio.github.io", ORIGINS)).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:5179", ORIGINS)).toBe(true);
  });

  it("비슷하지만 다른 주소는 거절", () => {
    for (const origin of [
      "http://www.yerin-studio.com",
      "https://yerin-studio.com",
      "https://www.yerin-studio.com.evil.com",
      "https://evil-yerin-studio.github.io",
      "http://127.0.0.1:5180",
      "http://localhost:5179",
      "HTTPS://WWW.YERIN-STUDIO.COM",
      "null",
      "",
    ]) {
      expect(isAllowedOrigin(origin, ORIGINS), origin).toBe(false);
    }
    expect(isAllowedOrigin(null, ORIGINS)).toBe(false);
    expect(isAllowedOrigin("https://www.yerin-studio.com", undefined)).toBe(false);
  });

  it("사전 확인 머리글", () => {
    const h = preflightHeaders("https://www.yerin-studio.com");
    expect(h["Access-Control-Allow-Origin"]).toBe("https://www.yerin-studio.com");
    expect(h["Access-Control-Allow-Methods"]).toContain("POST");
    expect(h["Access-Control-Allow-Headers"]).toBe("Content-Type");
    expect(h.Vary).toBe("Origin");
  });
});

describe("constantTimeEqual", () => {
  it("같으면 true, 다르면 false", () => {
    expect(constantTimeEqual("abc", "abc")).toBe(true);
    expect(constantTimeEqual("", "")).toBe(true);
    expect(constantTimeEqual("한글키", "한글키")).toBe(true);
    expect(constantTimeEqual("abc", "abd")).toBe(false);
    expect(constantTimeEqual("abc", "ab")).toBe(false);
    expect(constantTimeEqual("ab", "abc")).toBe(false);
    expect(constantTimeEqual("abc", "")).toBe(false);
    expect(constantTimeEqual("a\u0000", "a")).toBe(false);
  });
});

describe("관리자 열쇠 확인", () => {
  it("Bearer 머리글에서 열쇠를 꺼낸다", () => {
    expect(readBearerToken("Bearer abc123")).toBe("abc123");
    expect(readBearerToken("bearer   abc123  ")).toBe("abc123");
    expect(readBearerToken("Basic abc123")).toBeNull();
    expect(readBearerToken("Bearer")).toBeNull();
    expect(readBearerToken("Bearer a b")).toBeNull();
    expect(readBearerToken(null)).toBeNull();
  });

  it("열쇠가 맞을 때만 통과", () => {
    expect(isAdminAuthorized("Bearer secret-key", "secret-key")).toBe(true);
    expect(isAdminAuthorized("Bearer secret-kez", "secret-key")).toBe(false);
    expect(isAdminAuthorized(null, "secret-key")).toBe(false);
  });

  it("서버에 열쇠가 없으면 항상 거절", () => {
    expect(isAdminAuthorized("Bearer ", undefined)).toBe(false);
    expect(isAdminAuthorized("Bearer anything", "")).toBe(false);
    expect(isAdminAuthorized("Bearer anything", "   ")).toBe(false);
  });
});

describe("randomId / sha256Hex", () => {
  it("주소에 써도 되는 12글자", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const id = randomId();
      expect(id).toMatch(/^[A-Za-z0-9_-]{12}$/);
      ids.add(id);
    }
    expect(ids.size).toBe(500);
  });

  it("SHA-256 16진수", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
