/**
 * 알림 메일 보내기.
 *
 * 기본은 Cloudflare Email Routing(MAILER 바인딩)으로 보내고,
 * 비밀값 RESEND_API_KEY 가 설정되어 있으면 Resend 서비스로 대신 보낸다.
 * 어느 쪽이든 sendNotification() 하나만 부르면 된다.
 */
import { EmailMessage } from "cloudflare:email";
import { getSetting, SETTING_NOTIFY_EMAIL } from "./db";
import type { Env } from "./env";
import {
  buildNotificationContent,
  buildRawEmail,
  buildReviewMail,
  domainOf,
  type ApplicationForMail,
  type NotificationContent,
  type ReviewForMail,
} from "./mime";
import { randomId } from "./security";
import { isValidEmail } from "./validate";

/** 보내는 사람 이름 */
export const FROM_NAME = "Yerin 사이트";

/** 실패 사유를 저장할 때의 최대 글자 수 */
export const MAIL_ERROR_MAX = 300;

const RESEND_URL = "https://api.resend.com/emails";

export type MailResult = { status: "sent"; error: null } | { status: "failed"; error: string };

/** 오류를 사람이 읽을 수 있는 짧은 글로 (최대 300글자) */
export function toMailError(err: unknown): string {
  const message = err instanceof Error ? err.message || err.name : String(err);
  const chars = Array.from(message.trim() || "알 수 없는 오류");
  return chars.length > MAIL_ERROR_MAX ? chars.slice(0, MAIL_ERROR_MAX).join("") : chars.join("");
}

/**
 * 새 신청 알림 메일을 보낸다.
 * 실패해도 예외를 던지지 않고 { status: "failed", error } 로 돌려준다.
 */
export async function sendNotification(env: Env, app: ApplicationForMail, to: string | null): Promise<MailResult> {
  try {
    const from = (env.MAIL_FROM ?? "").trim();
    if (!isValidEmail(from)) throw new Error("보내는 주소(MAIL_FROM) 설정이 비어 있거나 올바르지 않아요.");
    const target = (to ?? "").trim();
    if (!isValidEmail(target)) {
      throw new Error("알림 받을 주소(설정의 notifyEmail 또는 NOTIFY_TO)가 비어 있거나 올바르지 않아요.");
    }
    const content = buildNotificationContent(app);
    await deliver(env, from, target, { id: app.id, replyTo: app.email, replyToName: app.name }, content);
    return { status: "sent", error: null };
  } catch (err) {
    return { status: "failed", error: toMailError(err) };
  }
}

/**
 * 새 후기 알림 메일을 보낸다 (답장은 보내는 주소로 간다: 후기 쓴 사람의 연락처는 받지 않는다).
 * 실패해도 예외를 던지지 않고 { status: "failed", error } 로 돌려준다.
 */
export async function sendReviewNotification(env: Env, r: ReviewForMail, to: string | null): Promise<MailResult> {
  try {
    const from = (env.MAIL_FROM ?? "").trim();
    if (!isValidEmail(from)) throw new Error("보내는 주소(MAIL_FROM) 설정이 비어 있거나 올바르지 않아요.");
    const target = (to ?? "").trim();
    if (!isValidEmail(target)) {
      throw new Error("알림 받을 주소(설정의 notifyEmail 또는 NOTIFY_TO)가 비어 있거나 올바르지 않아요.");
    }
    await deliver(env, from, target, { id: r.id, replyTo: from, replyToName: FROM_NAME }, buildReviewMail(r));
    return { status: "sent", error: null };
  } catch (err) {
    return { status: "failed", error: toMailError(err) };
  }
}

/** 알림 받을 주소: 편집기에서 정한 주소 → 없으면 NOTIFY_TO */
export async function getNotifyAddress(env: Env): Promise<string | null> {
  let saved: string | null = null;
  try {
    saved = await getSetting(env.DB, SETTING_NOTIFY_EMAIL);
  } catch (err) {
    console.error("설정을 읽지 못해 NOTIFY_TO 를 씁니다:", err);
  }
  const fallback = env.NOTIFY_TO?.trim() || null;
  return saved?.trim() || fallback;
}

/** 메일 한 통의 답장 주소와 Message-ID 에 쓸 번호 */
interface Envelope {
  id: string;
  replyTo: string;
  replyToName: string | null;
}

async function deliver(env: Env, from: string, to: string, envelope: Envelope, content: NotificationContent): Promise<void> {
  const resendKey = env.RESEND_API_KEY?.trim();
  if (resendKey) {
    await sendViaResend(resendKey, from, to, envelope, content);
  } else {
    await sendViaEmailRouting(env, from, to, envelope, content);
  }
}

/** Cloudflare Email Routing 으로 보내기 (메일 원문을 직접 만들어 넘긴다) */
async function sendViaEmailRouting(
  env: Env,
  from: string,
  to: string,
  envelope: Envelope,
  content: NotificationContent,
): Promise<void> {
  if (!env.MAILER) throw new Error("메일 발송 바인딩(MAILER)이 연결되어 있지 않아요.");
  const raw = buildRawEmail({
    from,
    fromName: FROM_NAME,
    to,
    replyTo: envelope.replyTo,
    replyToName: envelope.replyToName,
    subject: content.subject,
    text: content.text,
    html: content.html,
    messageId: `<${envelope.id}.${randomId(10)}@${domainOf(from)}>`,
  });
  await env.MAILER.send(new EmailMessage(from, to, raw));
}

/** Resend 로 보내기 */
async function sendViaResend(
  apiKey: string,
  from: string,
  to: string,
  envelope: Envelope,
  content: NotificationContent,
): Promise<void> {
  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: `${FROM_NAME} <${from}>`,
      to: [to],
      reply_to: envelope.replyTo,
      subject: content.subject,
      html: content.html,
      text: content.text,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Resend 응답 ${response.status}: ${detail.slice(0, 200)}`);
  }
}
