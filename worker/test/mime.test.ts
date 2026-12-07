import { describe, expect, it } from "vitest";
import {
  buildNotificationContent,
  buildRawEmail,
  buildSubject,
  encodeHeaderWord,
  escapeHtml,
  formatAddress,
  formatKst,
  formatRfc5322Date,
  type ApplicationForMail,
} from "../src/mime";

const decoder = new TextDecoder();

function base64ToText(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ""));
  return decoder.decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** RFC 2047 인코딩된 머리글을 원래 글자로 되돌린다 (테스트용) */
function decodeHeader(value: string): string {
  // 이어진 인코딩 덩어리 사이의 공백/줄 접힘은 무시한다 (RFC 2047)
  const unfolded = value.replace(/\?=\s+=\?/g, "?==?");
  return unfolded.replace(/=\?UTF-8\?B\?([A-Za-z0-9+/=]*)\?=/g, (_m, b64: string) => base64ToText(b64));
}

/** 메일 원문을 머리글과 각 부분 본문으로 나눈다 (테스트용) */
function parseRaw(raw: string) {
  const [head = "", ...rest] = raw.split("\r\n\r\n");
  const headers = new Map<string, string>();
  for (const line of head.replace(/\r\n /g, " ").split("\r\n")) {
    const i = line.indexOf(":");
    headers.set(line.slice(0, i).toLowerCase(), line.slice(i + 1).trim());
  }
  const boundary = /boundary="([^"]+)"/.exec(headers.get("content-type") ?? "")?.[1] ?? "";
  const body = rest.join("\r\n\r\n");
  const parts = body
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((p) => {
      const [ph = "", pb = ""] = p.replace(/^\r\n/, "").split("\r\n\r\n");
      return { headers: ph, body: base64ToText(pb) };
    });
  return { headers, parts, boundary, body };
}

const sample = (over: Partial<ApplicationForMail> = {}): ApplicationForMail => ({
  id: "AbC123_-xYz9",
  createdAt: "2026-12-07T12:34:56.000Z",
  packageId: "basic",
  packageName: "베이직 패키지",
  tier: "스탠다드",
  name: "홍길동",
  email: "hong@example.com",
  discord: "hong#1234",
  message: "안녕하세요!\n<script>alert('x')</script> & \"따옴표\"",
  page: "/packages/basic",
  ...over,
});

describe("escapeHtml", () => {
  it("HTML 특수문자를 바꾼다", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

describe("encodeHeaderWord (RFC 2047)", () => {
  it("영문만 있으면 그대로", () => {
    expect(encodeHeaderWord("Hello world")).toBe("Hello world");
  });

  it("한글은 =?UTF-8?B?...?= 로 바꾸고 되돌리면 원래 글자", () => {
    const subject = buildSubject({ packageName: "베이직 패키지", name: "홍길동" });
    expect(subject).toBe("[패키지 신청] 베이직 패키지 · 홍길동");
    const encoded = encodeHeaderWord(subject);
    expect(encoded).toMatch(/^=\?UTF-8\?B\?/);
    expect(decodeHeader(encoded)).toBe(subject);
  });

  it("긴 제목은 75글자 이하 덩어리로 나누고 글자를 쪼개지 않는다", () => {
    const subject = buildSubject({ packageName: "아주 긴 패키지 이름 🎨✨ ".repeat(6), name: "김예린" });
    const encoded = encodeHeaderWord(subject);
    const words = encoded.split("\r\n ");
    expect(words.length).toBeGreaterThan(1);
    for (const w of words) {
      expect(w.length).toBeLessThanOrEqual(75);
      expect(w).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
      // 각 덩어리가 혼자서도 올바른 UTF-8 이어야 한다
      const b64 = w.slice(10, -2);
      const bin = atob(b64);
      expect(() =>
        new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))),
      ).not.toThrow();
    }
    expect(decodeHeader(encoded)).toBe(subject);
  });

  it("=? 가 들어간 영문도 인코딩한다", () => {
    expect(encodeHeaderWord("a =?x?= b")).toMatch(/^=\?UTF-8\?B\?/);
  });
});

describe("formatAddress", () => {
  it("이름 없이", () => {
    expect(formatAddress("a@b.com")).toBe("<a@b.com>");
  });
  it("한글 이름은 인코딩", () => {
    const v = formatAddress("noreply@yerin-studio.com", "Yerin 사이트");
    expect(v).toMatch(/^=\?UTF-8\?B\?.+\?= <noreply@yerin-studio\.com>$/);
    expect(decodeHeader(v)).toBe("Yerin 사이트 <noreply@yerin-studio.com>");
  });
  it("특수문자가 있는 영문 이름은 따옴표로", () => {
    expect(formatAddress("a@b.com", 'Kim, "Y"')).toBe('"Kim, \\"Y\\"" <a@b.com>');
    expect(formatAddress("a@b.com", "Kim Yerin")).toBe("Kim Yerin <a@b.com>");
  });
  it("주소에 줄바꿈이 있으면 거절", () => {
    expect(() => formatAddress("a@b.com\r\nBcc: x@y.z")).toThrow();
  });
});

describe("날짜", () => {
  it("Date 머리글 형식", () => {
    expect(formatRfc5322Date(new Date("2026-12-07T03:04:05Z"))).toBe("Mon, 07 Dec 2026 03:04:05 +0000");
  });
  it("한국 시간", () => {
    expect(formatKst("2026-12-07T12:34:56.000Z")).toBe("2026.12.07 (월) 21:34 KST");
    expect(formatKst("2026-12-31T15:00:00.000Z")).toBe("2027.01.01 (금) 00:00 KST");
  });
});

describe("알림 메일 내용", () => {
  it("글 본문에 필요한 정보와 답장 안내가 들어간다", () => {
    const { subject, text } = buildNotificationContent(sample());
    expect(subject).toBe("[패키지 신청] 베이직 패키지 · 홍길동");
    expect(text).toContain("패키지: 베이직 패키지 · 스탠다드");
    expect(text).toContain("이름: 홍길동");
    expect(text).toContain("이메일: hong@example.com");
    expect(text).toContain("디스코드: hong#1234");
    expect(text).toContain("받은 시간: 2026.12.07 (월) 21:34 KST");
    expect(text).toContain("이 메일에 답장하면 신청자에게 바로 전달돼요.");
    expect(text).not.toMatch(/[^\r]\n/);
  });

  it("HTML 에는 신청자가 쓴 글이 안전하게 바뀌어 들어간다", () => {
    const { html } = buildNotificationContent(
      sample({ name: "<b>홍</b>", packageName: "패키지 <img src=x onerror=alert(1)>", tier: '"티어"' }),
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>홍</b>");
    expect(html).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &amp; &quot;따옴표&quot;");
    expect(html).toContain("&lt;b&gt;홍&lt;/b&gt;");
    expect(html).toContain("&quot;티어&quot;");
    expect(html).toContain("안녕하세요!<br>");
    expect(html).toContain("#8FD3FF");
    expect(html).toContain("이 메일에 답장하면 신청자에게 바로 전달돼요.");
  });

  it("선택 항목이 없으면 - 로 표시", () => {
    const { text, html } = buildNotificationContent(sample({ tier: null, discord: null, page: null }));
    expect(text).toContain("패키지: 베이직 패키지\r\n");
    expect(text).toContain("디스코드: -");
    expect(text).not.toContain("신청한 페이지");
    expect(html).not.toContain("신청한 페이지");
  });
});

describe("buildRawEmail", () => {
  const app = sample();
  const content = buildNotificationContent(app);
  const raw = buildRawEmail({
    from: "noreply@yerin-studio.com",
    fromName: "Yerin 사이트",
    to: "owner@example.com",
    replyTo: app.email,
    replyToName: app.name,
    subject: content.subject,
    text: content.text,
    html: content.html,
    messageId: "<abc.123@yerin-studio.com>",
    date: new Date("2026-12-07T12:34:56Z"),
    boundary: "=_test_boundary",
  });

  it("줄 끝은 모두 CRLF", () => {
    expect(raw).not.toMatch(/[^\r]\n/);
    expect(raw.endsWith("\r\n")).toBe(true);
  });

  it("머리글", () => {
    const { headers } = parseRaw(raw);
    expect(decodeHeader(headers.get("from") ?? "")).toBe("Yerin 사이트 <noreply@yerin-studio.com>");
    expect(headers.get("to")).toBe("<owner@example.com>");
    expect(decodeHeader(headers.get("reply-to") ?? "")).toBe("홍길동 <hong@example.com>");
    expect(decodeHeader(headers.get("subject") ?? "")).toBe("[패키지 신청] 베이직 패키지 · 홍길동");
    expect(headers.get("date")).toBe("Mon, 07 Dec 2026 12:34:56 +0000");
    expect(headers.get("message-id")).toBe("<abc.123@yerin-studio.com>");
    expect(headers.get("mime-version")).toBe("1.0");
    expect(headers.get("content-type")).toBe('multipart/alternative; boundary="=_test_boundary"');
  });

  it("머리글 줄은 모두 영문(7bit)", () => {
    const head = raw.split("\r\n\r\n")[0] ?? "";
    expect(head).toMatch(/^[\x20-\x7e\r\n]*$/);
  });

  it("글/HTML 두 부분이 base64 로 들어가고 되돌리면 원래 내용", () => {
    const { parts, body } = parseRaw(raw);
    expect(parts).toHaveLength(2);
    expect(parts[0]?.headers).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(parts[0]?.headers).toContain("Content-Transfer-Encoding: base64");
    expect(parts[1]?.headers).toContain("Content-Type: text/html; charset=UTF-8");
    expect(parts[0]?.body).toBe(content.text);
    expect(parts[1]?.body).toBe(content.html);
    expect(body.trimEnd().endsWith("--=_test_boundary--")).toBe(true);
    for (const line of body.split("\r\n")) expect(line.length).toBeLessThanOrEqual(76);
  });
});
