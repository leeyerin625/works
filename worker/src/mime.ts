/**
 * 알림 메일의 내용(제목, 글, HTML)과 메일 원문(MIME)을 만든다.
 * 외부 라이브러리 없이 직접 만들며, 네트워크를 쓰지 않는 순수 함수만 모았다.
 */

/** 메일에 넣을 신청서 정보 */
export interface ApplicationForMail {
  id: string;
  createdAt: string;
  packageId: string;
  packageName: string;
  tier: string | null;
  name: string;
  email: string;
  discord: string | null;
  message: string;
  page: string | null;
}

export interface NotificationContent {
  subject: string;
  text: string;
  html: string;
}

const encoder = new TextEncoder();

/** 메일 강조 색 */
const ACCENT = "#8FD3FF";

// ---------------------------------------------------------------------------
// 글자 다루기
// ---------------------------------------------------------------------------

/** HTML 안에 넣을 글자를 안전하게 바꾼다 (<, >, &, 따옴표) */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 바이트를 base64 글자로 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

/** UTF-8 글자를 base64 로 바꾸고 76글자마다 줄을 나눈다 (메일 본문용) */
export function base64Lines(text: string, lineLength = 76): string {
  const b64 = bytesToBase64(encoder.encode(text));
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += lineLength) lines.push(b64.slice(i, i + lineLength));
  return lines.join("\r\n");
}

/** 메일 머리글에 그대로 써도 되는 글자(영문, 숫자, 기본 기호)만 있는지 */
function isPlainAscii(value: string): boolean {
  return /^[\x20-\x7e]*$/.test(value);
}

/**
 * RFC 2047 방식으로 머리글(제목, 이름)을 인코딩한다.
 * 한글 같은 글자는 =?UTF-8?B?...?= 형태로 바뀌고,
 * 한 덩어리가 75글자를 넘지 않도록 글자 단위로 나눈다.
 */
export function encodeHeaderWord(value: string): string {
  if (isPlainAscii(value) && !value.includes("=?")) return value;
  // =?UTF-8?B? (10) + ?= (2) = 12글자, 나머지 63글자 안에 base64 60글자(45바이트)
  const maxBytes = 45;
  const words: string[] = [];
  let chunk = "";
  let chunkBytes = 0;
  for (const ch of value) {
    const n = encoder.encode(ch).length;
    if (chunk && chunkBytes + n > maxBytes) {
      words.push(chunk);
      chunk = "";
      chunkBytes = 0;
    }
    chunk += ch;
    chunkBytes += n;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${bytesToBase64(encoder.encode(w))}?=`).join("\r\n ");
}

/** "이름 <주소>" 형태의 주소 머리글 값을 만든다 */
export function formatAddress(address: string, displayName?: string | null): string {
  assertHeaderSafe(address);
  const name = displayName?.trim();
  if (!name) return `<${address}>`;
  if (isPlainAscii(name) && !name.includes("=?")) {
    if (/^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~ ]+$/.test(name)) return `${name} <${address}>`;
    return `"${name.replace(/(["\\])/g, "\\$1")}" <${address}>`;
  }
  return `${encodeHeaderWord(name)} <${address}>`;
}

/** 머리글 값에 줄바꿈이 섞이면 다른 머리글을 끼워 넣을 수 있으므로 막는다 */
function assertHeaderSafe(value: string): void {
  if (/[\r\n]/.test(value)) throw new Error("메일 머리글에 줄바꿈이 들어 있어요.");
}

// ---------------------------------------------------------------------------
// 날짜
// ---------------------------------------------------------------------------

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** 메일 Date 머리글 형식 (예: Mon, 07 Dec 2026 12:34:56 +0000) */
export function formatRfc5322Date(date: Date): string {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return (
    `${days[date.getUTCDay()]}, ${pad2(date.getUTCDate())} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()} ` +
    `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())} +0000`
  );
}

/** 한국 시간으로 보기 좋게 (예: 2026.12.07 (월) 21:34 KST) */
export function formatKst(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return iso;
  const kst = new Date(time + 9 * 60 * 60 * 1000);
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  return (
    `${kst.getUTCFullYear()}.${pad2(kst.getUTCMonth() + 1)}.${pad2(kst.getUTCDate())} ` +
    `(${days[kst.getUTCDay()]}) ${pad2(kst.getUTCHours())}:${pad2(kst.getUTCMinutes())} KST`
  );
}

// ---------------------------------------------------------------------------
// 알림 메일 내용
// ---------------------------------------------------------------------------

/** 메일 제목: [패키지 신청] 패키지 이름 · 신청자 이름 */
export function buildSubject(app: Pick<ApplicationForMail, "packageName" | "name">): string {
  return `[패키지 신청] ${app.packageName} · ${app.name}`;
}

/** 알림 메일의 제목, 글 본문, HTML 본문을 만든다. 신청자가 쓴 글은 모두 안전하게 바꿔 넣는다 */
export function buildNotificationContent(app: ApplicationForMail): NotificationContent {
  const subject = buildSubject(app);
  const received = formatKst(app.createdAt);
  const packageLine = app.tier ? `${app.packageName} · ${app.tier}` : app.packageName;

  const textLines = [
    "새 패키지 신청이 들어왔어요.",
    "",
    `패키지: ${packageLine}`,
    `이름: ${app.name}`,
    `이메일: ${app.email}`,
    `디스코드: ${app.discord ?? "-"}`,
    `받은 시간: ${received}`,
  ];
  if (app.page) textLines.push(`신청한 페이지: ${app.page}`);
  textLines.push("", "[메시지]", app.message, "", "----", "이 메일에 답장하면 신청자에게 바로 전달돼요.", `신청 번호: ${app.id}`);
  const text = textLines.join("\n").replace(/\r?\n/g, "\r\n");

  const e = escapeHtml;
  const row = (label: string, valueHtml: string): string =>
    `<tr>` +
    `<td style="padding:6px 12px 6px 0;width:88px;vertical-align:top;color:#9aa3ae;font-size:13px;white-space:nowrap;">${label}</td>` +
    `<td style="padding:6px 0;vertical-align:top;color:#e8eaed;font-size:14px;word-break:break-all;">${valueHtml}</td>` +
    `</tr>`;

  const rows = [
    row("이름", e(app.name)),
    row(
      "이메일",
      `<a href="mailto:${e(app.email)}" style="color:${ACCENT};text-decoration:none;">${e(app.email)}</a>`,
    ),
    row("디스코드", app.discord ? e(app.discord) : `<span style="color:#6f7682;">-</span>`),
    row("받은 시간", e(received)),
  ];
  if (app.page) rows.push(row("신청한 페이지", e(app.page)));

  const messageHtml = e(app.message).replace(/\r?\n/g, "<br>");
  const font = `-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif`;

  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${e(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#14161a;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#14161a;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#1d2026;border:1px solid #2c3038;border-radius:12px;font-family:${font};color:#e8eaed;">
<tr><td style="padding:24px 24px 8px;">
<div style="font-size:13px;color:${ACCENT};letter-spacing:0.04em;">새 패키지 신청</div>
<div style="font-size:20px;font-weight:700;color:#ffffff;margin-top:6px;line-height:1.4;">${e(app.packageName)}</div>
${app.tier ? `<div style="font-size:14px;color:${ACCENT};margin-top:4px;">${e(app.tier)}</div>` : ""}
</td></tr>
<tr><td style="padding:8px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="line-height:1.6;">
${rows.join("\n")}
</table>
</td></tr>
<tr><td style="padding:12px 24px 8px;">
<div style="font-size:13px;color:${ACCENT};margin-bottom:8px;">메시지</div>
<div style="background:#14161a;border:1px solid #2c3038;border-radius:8px;padding:14px 16px;font-size:14px;line-height:1.7;color:#e8eaed;word-break:break-word;">${messageHtml}</div>
</td></tr>
<tr><td style="padding:16px 24px 24px;font-size:13px;line-height:1.6;color:#a9b0bb;">
이 메일에 답장하면 신청자에게 바로 전달돼요.<br>
<span style="color:#6f7682;">신청 번호 ${e(app.id)}</span>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, text, html: html.replace(/\r?\n/g, "\r\n") };
}

// ---------------------------------------------------------------------------
// 후기 알림 메일
// ---------------------------------------------------------------------------

/** 메일에 넣을 후기 정보 (사진은 붙이지 않고 수만 적는다) */
export interface ReviewForMail {
  id: string;
  createdAt: string;
  name: string;
  menuName: string | null;
  body: string;
  imageCount: number;
  page: string | null;
}

/** 후기 도착 알림: 제목 [후기 도착] 닉네임, 본문에 메뉴 · 글 앞 200자 · 사진 수 */
export function buildReviewMail(r: ReviewForMail): NotificationContent {
  const subject = `[후기 도착] ${r.name}`;
  const chars = Array.from(r.body);
  const excerpt = chars.length > 200 ? `${chars.slice(0, 200).join("")}…` : r.body;
  const received = formatKst(r.createdAt);
  const lines = [
    "새 후기가 들어왔어요. 편집기의 받은 신청서 · 후기 창에서 확인하고 공개할 수 있어요.",
    "",
    `닉네임: ${r.name}`,
    `메뉴: ${r.menuName ?? "-"}`,
    `사진: ${r.imageCount}장`,
    `받은 시간: ${received}`,
  ];
  if (r.page) lines.push(`보낸 페이지: ${r.page}`);
  lines.push("", "[후기 앞부분]", excerpt, "", "----", `후기 번호: ${r.id}`);
  const text = lines.join("\n").replace(/\r?\n/g, "\r\n");
  const e = escapeHtml;
  const font = `-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif`;
  const html = `<!DOCTYPE html>
<html lang="ko">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#14161a;font-family:${font};color:#e8eaed;">
<div style="max-width:560px;margin:0 auto;background:#1d2026;border:1px solid #2c3038;border-radius:12px;padding:24px;">
<div style="font-size:13px;color:${ACCENT};">새 후기</div>
<div style="font-size:20px;font-weight:700;color:#ffffff;margin-top:6px;">${e(r.name)}</div>
<div style="font-size:14px;color:#a9b0bb;margin-top:8px;">메뉴 ${e(r.menuName ?? "-")} · 사진 ${r.imageCount}장 · ${e(received)}</div>
<div style="margin-top:16px;background:#14161a;border:1px solid #2c3038;border-radius:8px;padding:14px 16px;font-size:14px;line-height:1.7;word-break:break-word;">${e(excerpt).replace(/\r?\n/g, "<br>")}</div>
<div style="margin-top:16px;font-size:13px;color:#a9b0bb;">편집기의 받은 신청서 · 후기 창에서 확인하고 공개할 수 있어요.<br><span style="color:#6f7682;">후기 번호 ${e(r.id)}</span></div>
</div>
</body>
</html>`;
  return { subject, text, html: html.replace(/\r?\n/g, "\r\n") };
}

// ---------------------------------------------------------------------------
// 메일 원문(MIME)
// ---------------------------------------------------------------------------

export interface RawEmailOptions {
  from: string;
  fromName: string;
  to: string;
  replyTo: string;
  replyToName?: string | null;
  subject: string;
  text: string;
  html: string;
  messageId: string;
  date?: Date;
  boundary?: string;
}

/**
 * 메일 원문을 만든다.
 * 글 본문과 HTML 본문을 함께 담고(multipart/alternative), 둘 다 UTF-8 + base64 로 넣는다.
 */
export function buildRawEmail(opts: RawEmailOptions): string {
  const boundary = opts.boundary ?? `=_yerin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  assertHeaderSafe(opts.messageId);
  assertHeaderSafe(opts.to);
  const headers = [
    `From: ${formatAddress(opts.from, opts.fromName)}`,
    `To: ${formatAddress(opts.to)}`,
    `Reply-To: ${formatAddress(opts.replyTo, opts.replyToName)}`,
    `Subject: ${encodeHeaderWord(opts.subject)}`,
    `Date: ${formatRfc5322Date(opts.date ?? new Date())}`,
    `Message-ID: ${opts.messageId}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const part = (type: string, body: string): string =>
    [`--${boundary}`, `Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64", "", base64Lines(body)].join(
      "\r\n",
    );
  return [headers.join("\r\n"), "", part("text/plain", opts.text), part("text/html", opts.html), `--${boundary}--`, ""].join(
    "\r\n",
  );
}

/** 주소에서 도메인 부분만 (Message-ID 용) */
export function domainOf(address: string): string {
  const at = address.lastIndexOf("@");
  return at >= 0 ? address.slice(at + 1) : "localhost";
}
