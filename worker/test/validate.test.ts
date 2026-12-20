import { describe, expect, it } from "vitest";
import {
  isValidEmail,
  normalizeMultiline,
  parseIsoDate,
  parseLimit,
  parseRetentionDays,
  validateApplication,
} from "../src/validate";

const valid = () => ({
  packageId: "basic",
  packageName: "베이직 패키지",
  tier: "스탠다드",
  name: "홍길동",
  email: "hong@example.com",
  discord: "hong#1234",
  message: "안녕하세요.\n작업 부탁드려요.",
  consent: true,
  turnstileToken: "token-abc",
  page: "/packages/basic",
});

describe("validateApplication", () => {
  it("올바른 신청서는 통과하고 앞뒤 공백을 지운다", () => {
    const result = validateApplication({ ...valid(), name: "  홍길동  ", email: " hong@example.com " });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.name).toBe("홍길동");
    expect(result.value.email).toBe("hong@example.com");
    expect(result.value.turnstileToken).toBe("token-abc");
  });

  it("선택 항목은 없거나 비어 있으면 null", () => {
    const { tier: _t, discord: _d, page: _p, ...rest } = valid();
    const result = validateApplication({ ...rest, discord: "   " });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.tier).toBeNull();
    expect(result.value.discord).toBeNull();
    expect(result.value.page).toBeNull();
  });

  it("객체가 아니면 fields 없이 실패", () => {
    expect(validateApplication(null)).toEqual({ ok: false, fields: [] });
    expect(validateApplication([1, 2])).toEqual({ ok: false, fields: [] });
    expect(validateApplication("x")).toEqual({ ok: false, fields: [] });
  });

  it("consent 는 정확히 true 여야 한다", () => {
    for (const consent of [false, "true", 1, undefined, null]) {
      const result = validateApplication({ ...valid(), consent });
      expect(result).toEqual({ ok: false, fields: ["consent"] });
    }
  });

  it("길이 제한을 지킨다", () => {
    const cases: Array<[string, unknown]> = [
      ["name", ""],
      ["name", "가".repeat(51)],
      ["packageName", "   "],
      ["packageName", "a".repeat(101)],
      ["packageId", "a".repeat(81)],
      ["tier", "a".repeat(61)],
      ["discord", "a".repeat(65)],
      ["message", ""],
      ["message", "a".repeat(3001)],
      ["email", `${"a".repeat(250)}@example.com`],
    ];
    for (const [field, value] of cases) {
      const result = validateApplication({ ...valid(), [field]: value });
      expect(result, `${field}`).toEqual({ ok: false, fields: [field] });
    }
  });

  it("경계값은 통과한다", () => {
    const result = validateApplication({
      ...valid(),
      name: "가".repeat(50),
      packageName: "a".repeat(100),
      packageId: "a".repeat(80),
      tier: "a".repeat(60),
      discord: "a".repeat(64),
      message: "a".repeat(3000),
      page: "a".repeat(200),
    });
    expect(result.ok).toBe(true);
  });

  it("page가 200자를 넘어도 거절하지 않고 200자로 자르며, 줄바꿈 같은 제어 문자가 있으면 비운다", () => {
    const long = validateApplication({ ...valid(), page: "/generalmenu?utm_source=" + "x".repeat(300) });
    expect(long.ok).toBe(true);
    if (long.ok) expect(long.value.page).toHaveLength(200);
    const bad = validateApplication({ ...valid(), page: "/a\r\nb" });
    expect(bad.ok).toBe(true);
    if (bad.ok) expect(bad.value.page).toBeNull();
  });

  it("필수 항목이 없거나 문자열이 아니면 실패하고 여러 칸을 한 번에 알려 준다", () => {
    const result = validateApplication({ consent: true, packageName: 3, name: "a" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.fields).toEqual(["packageId", "packageName", "email", "message"]);
  });

  it("한 줄 칸에 줄바꿈이 있으면 실패", () => {
    const result = validateApplication({ ...valid(), name: "홍\r\nBcc: x@y.z" });
    expect(result).toEqual({ ok: false, fields: ["name"] });
  });

  it("메시지의 줄바꿈은 \\n 으로 맞춘다", () => {
    const result = validateApplication({ ...valid(), message: "첫 줄\r\n둘째 줄\r셋째\u0000줄" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.message).toBe("첫 줄\n둘째 줄\n셋째줄");
  });

  it("turnstileToken 이 없으면 빈 문자열 (Turnstile 단계에서 거름)", () => {
    const { turnstileToken: _t, ...rest } = valid();
    const result = validateApplication(rest);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.turnstileToken).toBe("");
  });
});

describe("isValidEmail", () => {
  it.each(["a@b.co", "hong.gil+tag@naver.com", "x_y-z@sub.example.co.kr"])("%s 는 올바름", (email) => {
    expect(isValidEmail(email)).toBe(true);
  });
  it.each([
    "",
    "plain",
    "a@b",
    "a@@b.com",
    "a b@c.com",
    "a@b .com",
    '"a"@b.com',
    "<a@b.com>",
    "a@b.com\r\nBcc: c@d.com",
    "a,b@c.com",
    "홍길동@example.com",
  ])("%s 는 틀림", (email) => {
    expect(isValidEmail(email)).toBe(false);
  });
  it("254글자를 넘으면 틀림", () => {
    expect(isValidEmail(`${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(63)}.com`)).toBe(false);
  });
});

describe("작은 도우미", () => {
  it("normalizeMultiline", () => {
    expect(normalizeMultiline("  a\r\nb\tc\u0007  ")).toBe("a\nb\tc");
  });
  it("parseLimit", () => {
    expect(parseLimit(null)).toBe(100);
    expect(parseLimit("abc")).toBe(100);
    expect(parseLimit("0")).toBe(100);
    expect(parseLimit("20")).toBe(20);
    expect(parseLimit("999")).toBe(200);
  });
  it("parseIsoDate", () => {
    expect(parseIsoDate(null)).toBeNull();
    expect(parseIsoDate("")).toBeNull();
    expect(parseIsoDate("nope")).toBeUndefined();
    expect(parseIsoDate("2026-12-07T12:00:00+09:00")).toBe("2026-12-07T03:00:00.000Z");
  });
  it("parseRetentionDays", () => {
    expect(parseRetentionDays(undefined)).toBe(365);
    expect(parseRetentionDays("0")).toBe(365);
    expect(parseRetentionDays("x")).toBe(365);
    expect(parseRetentionDays("90")).toBe(90);
  });
});
