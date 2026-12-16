/**
 * 패키지 신청 폼 (06-2) + 신청 서버에 닿지 않을 때 메일로 보내기 (06-3).
 * 이름·이메일 칸은 고정이고, 그 아래 질문 칸은 패키지마다 편집기에서 정한다(형식 6, ApplyFormConfig).
 * 질문 칸의 답은 신청 서버가 받는 '요청 사항' 글 하나로 묶어 보낸다(shared/apply.ts) — 신청 서버는 그대로 둔다.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSite } from '../app/ctx';
import type { ApplyQuestion, ApplyTarget } from '../shared/types';
import {
  APPLY_INTRO,
  APPLY_MESSAGE_MAX,
  APPLY_SHORT_MAX,
  APPLY_TITLE,
  composeMessage,
  defaultApplyForm,
  missingAnswers,
  visibleQuestions,
  type ApplyAnswers,
} from '../shared/apply';
import { Btn, IconBtn, Img } from './ui';
import { Icon } from './Icon';
import { copyText } from '../blocks/basic';
import { useEscape } from './modals';

declare global {
  interface Window {
    turnstile?: {
      render(el: HTMLElement, opts: Record<string, unknown>): string;
      reset(id?: string): void;
      remove(id?: string): void;
    };
  }
}

let turnstileLoading: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (!turnstileLoading) {
    turnstileLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        turnstileLoading = null;
        reject(new Error('turnstile'));
      };
      document.head.appendChild(s);
    });
  }
  return turnstileLoading;
}

const PRIVACY = '수집 항목: 이름, 이메일, 신청서에 적은 내용 · 목적: 신청 확인과 연락 · 보관: 1년';

type Phase = 'form' | 'sending' | 'done' | 'fallback';

export function ApplyForm({ target, onClose }: { target: ApplyTarget; onClose: () => void }) {
  const { data, edit } = useSite();
  const { applyUrl, turnstileSiteKey } = data.config;
  const ownerEmail = data.site.contacts.find((c) => c.type === 'email')?.value ?? '';
  const online = !!applyUrl && !!turnstileSiteKey && !edit;
  const form = target.form ?? defaultApplyForm();
  const questions = visibleQuestions(form);
  const title = form.title.trim() || APPLY_TITLE;
  const intro = form.intro.trim() || APPLY_INTRO;
  const [phase, setPhase] = useState<Phase>('form');
  const [v, setV] = useState({ name: '', email: '', consent: false });
  const [answers, setAnswers] = useState<ApplyAnswers>({});
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [token, setToken] = useState('');
  const [failReason, setFailReason] = useState('');
  const [copied, setCopied] = useState(false);
  const tsRef = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const dlg = useRef<HTMLDivElement>(null);
  useEscape(onClose);

  // 가격표에서는 Modal 없이 App 맨 위에서 열리므로 화면 잠금·포커스를 직접 맡는다.
  // 패키지 상세 창(Modal) 위에서 열렸다면 이미 잠겨 있으니, 닫을 때 그 잠금은 풀지 않는다.
  useEffect(() => {
    const html = document.documentElement;
    const wasLocked = html.classList.contains('locked');
    const prev = document.activeElement as HTMLElement | null;
    html.classList.add('locked');
    dlg.current?.focus();
    return () => {
      if (!wasLocked) html.classList.remove('locked');
      prev?.focus?.();
    };
  }, []);

  useEffect(() => {
    if (!online || phase !== 'form') return;
    let alive = true;
    loadTurnstile()
      .then(() => {
        if (!alive || !tsRef.current || !window.turnstile || widget.current) return;
        widget.current = window.turnstile.render(tsRef.current, {
          sitekey: turnstileSiteKey,
          theme: 'dark',
          language: 'ko',
          callback: (t: string) => setToken(t),
          'expired-callback': () => setToken(''),
          'error-callback': () => setToken(''),
        });
      })
      .catch(() => alive && setToken(''));
    return () => {
      alive = false;
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
    };
  }, [online, phase]);

  const set = (k: keyof typeof v) => (e: Event) => {
    const t = e.currentTarget as HTMLInputElement;
    setV((o) => ({ ...o, [k]: t.type === 'checkbox' ? t.checked : t.value }));
    setErrs((o) => ({ ...o, [k]: '' }));
  };
  const answer = (id: string, a: string | string[]) => {
    setAnswers((o) => ({ ...o, [id]: a }));
    setErrs((o) => ({ ...o, [`q:${id}`]: '', message: '' }));
  };

  const message = composeMessage(form, answers);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!v.name.trim()) e.name = '이름 또는 닉네임을 적어 주세요';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) e.email = '이메일 주소를 확인해 주세요';
    for (const id of missingAnswers(form, answers)) {
      const q = questions.find((x) => x.id === id);
      e[`q:${id}`] = q && (q.type === 'choice' || q.type === 'multi') ? '하나 이상 골라 주세요' : '이 칸을 적어 주세요';
    }
    if (message.length > APPLY_MESSAGE_MAX) e.message = `적은 내용이 너무 길어요 (${message.length.toLocaleString()} / ${APPLY_MESSAGE_MAX.toLocaleString()}자). 조금 줄여 주세요`;
    if (!v.consent) e.consent = '개인정보 수집·이용에 동의해 주세요';
    setErrs(e);
    return !Object.keys(e).length;
  };

  const mailBody = [
    `패키지: ${target.name}${target.tier ? ` (${target.tier})` : ''}`,
    `이름: ${v.name}`,
    `이메일: ${v.email}`,
    '',
    message,
  ].join('\n');
  const mailto = `mailto:${ownerEmail}?subject=${encodeURIComponent(`[패키지 신청] ${target.name} · ${v.name || '이름'}`)}&body=${encodeURIComponent(mailBody)}`;

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!validate()) return;
    if (!online) {
      setFailReason(edit ? '편집기에서는 신청을 보내지 않아요.' : '');
      setPhase('fallback');
      return;
    }
    if (!token) {
      setErrs((o) => ({ ...o, bot: '아래 확인 칸이 끝날 때까지 잠시 기다려 주세요' }));
      return;
    }
    setPhase('sending');
    try {
      const res = await fetch(`${applyUrl.replace(/\/$/, '')}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packageId: target.id,
          packageName: target.name,
          tier: target.tier,
          name: v.name.trim(),
          email: v.email.trim(),
          // 질문 칸의 답은 모두 '요청 사항'에 칸 이름과 함께 담긴다
          discord: '',
          message,
          consent: true,
          turnstileToken: token,
          page: location.pathname + location.search,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.ok) return setPhase('done');
      if (res.status === 400 && Array.isArray(j.fields)) {
        const m: Record<string, string> = {};
        for (const f of j.fields) m[f] = '입력한 내용을 확인해 주세요';
        // 질문 칸 답은 '요청 사항' 하나로 가므로, 그 칸 오류는 질문 칸 아래에 따로 보인다
        if (m.message) m.message = '적은 내용을 확인해 주세요 (너무 길거나 지울 수 없는 글자가 있어요)';
        setErrs(m);
        setPhase('form');
        return;
      }
      setFailReason(res.status === 429 ? '짧은 시간에 신청이 많이 들어왔어요.' : '');
      setPhase('fallback');
    } catch {
      setFailReason('');
      setPhase('fallback');
    }
  };

  return (
    <div class="mwrap mwrap--apply" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="modal modal--apply" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={dlg}>
        <span class="sheet-grip" aria-hidden="true" />
        <div class="ap__head">
          <h2>{phase === 'fallback' ? '메일로 신청하기' : phase === 'done' ? '신청을 보냈어요' : title}</h2>
          <IconBtn name="x" label="닫기" onClick={onClose} size={40} />
        </div>
        {phase === 'done' ? (
          <div class="ap__done">
            <span class="ap__ok">
              <Icon name="check" size={28} stroke={2.4} />
            </span>
            <p>
              신청 내용이 담당자에게 전달됐어요.
              <br />
              확인 후 <b>{v.email}</b>로 연락드릴게요.
            </p>
            <Btn onClick={onClose}>닫기</Btn>
          </div>
        ) : phase === 'fallback' ? (
          <div class="ap__fb">
            <p class="notice">
              <Icon name="info" size={16} stroke={2} />
              <span>
                {failReason || '지금은 신청서를 받을 수 없어요.'} 아래 버튼으로 메일을 보내 주세요. 적어 주신 내용은 메일에 그대로
                담겨요.
              </span>
            </p>
            <pre class="ap__pre">{mailBody}</pre>
            <Btn size="lg" iconLeft="mail" href={mailto} class="w100">
              메일 앱 열기
            </Btn>
            <Btn
              kind="secondary"
              iconLeft={copied ? 'check' : 'copy'}
              class="w100"
              onClick={async () => {
                setCopied(await copyText(ownerEmail));
              }}
            >
              {copied ? '복사했어요' : `이메일 주소 복사 (${ownerEmail})`}
            </Btn>
          </div>
        ) : (
          <form class="ap__form" onSubmit={submit} noValidate>
            <p class="ap__sub">{intro}</p>
            <div class="ap__sum">
              <span class="ap__th">
                <Img media={target.avatar} alt="" />
              </span>
              <span>
                <strong>{target.name}</strong>
                {target.tier && <span>{target.tier}</span>}
              </span>
            </div>
            <Field label="이름 또는 닉네임" req err={errs.name}>
              <input value={v.name} onInput={set('name')} placeholder="홍길동" maxLength={50} autoComplete="name" />
            </Field>
            <Field label="이메일" req err={errs.email}>
              <input type="email" value={v.email} onInput={set('email')} placeholder="example@email.com" maxLength={254} autoComplete="email" />
            </Field>
            {questions.map((q) => (
              <Question q={q} value={answers[q.id]} onChange={(a) => answer(q.id, a)} err={errs[`q:${q.id}`]} />
            ))}
            {errs.message && <p class="ferr">{errs.message}</p>}
            <label class={`check${errs.consent ? ' check--err' : ''}`}>
              <input type="checkbox" checked={v.consent} onChange={set('consent')} />
              <span class="check__box">
                <Icon name="check" size={14} stroke={2.6} />
              </span>
              <span>개인정보 수집 및 이용에 동의합니다 (필수)</span>
            </label>
            <p class="ap__priv">{PRIVACY}</p>
            {online && <div class="ap__ts" ref={tsRef} />}
            {errs.bot && <p class="ferr">{errs.bot}</p>}
            <Btn type="submit" size="lg" iconRight={online ? 'send' : 'mail'} class="w100" disabled={phase === 'sending'}>
              {phase === 'sending' ? '보내는 중…' : online ? '신청 보내기' : '메일로 신청하기'}
            </Btn>
            <p class="ap__foot">{online ? '신청 내용은 담당자 이메일로 바로 전달됩니다.' : '메일 앱이 열리고, 적은 내용이 채워져요.'}</p>
          </form>
        )}
      </div>
    </div>
  );
}

function Field({ label, req, err, children }: { label: string; req?: boolean; err?: string; children: preact.ComponentChildren }) {
  return (
    <label class={`field${err ? ' field--err' : ''}`}>
      <span class="field__l">
        {label}
        {req && ' *'}
      </span>
      {children}
      {err && <span class="ferr">{err}</span>}
    </label>
  );
}

/** 질문 칸 하나: 한 줄 · 여러 줄 · 하나 고르기 · 여러 개 고르기 */
function Question({ q, value, onChange, err }: { q: ApplyQuestion; value: string | string[] | undefined; onChange: (v: string | string[]) => void; err?: string }) {
  const label = q.required ? q.label : `${q.label} (선택)`;
  if (q.type === 'choice' || q.type === 'multi') {
    const multi = q.type === 'multi';
    const picked = Array.isArray(value) ? value : [];
    const toggle = (o: string) =>
      onChange(multi ? (picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o]) : picked[0] === o && !q.required ? [] : [o]);
    return (
      <fieldset class={`field field--opts${err ? ' field--err' : ''}`}>
        <legend class="field__l">
          {label}
          {q.required && ' *'}
          {multi && <small class="field__h"> 여러 개 고를 수 있어요</small>}
        </legend>
        <div class="ap__opts" role={multi ? 'group' : 'radiogroup'}>
          {q.options.map((o) => {
            const on = picked.includes(o);
            return (
              <button type="button" role={multi ? 'checkbox' : 'radio'} aria-checked={on} class={`ap__opt${on ? ' ap__opt--on' : ''}`} onClick={() => toggle(o)}>
                {on && <Icon name="check" size={14} stroke={2.6} />}
                {o}
              </button>
            );
          })}
        </div>
        {err && <span class="ferr">{err}</span>}
      </fieldset>
    );
  }
  const text = typeof value === 'string' ? value : '';
  const onInput = (e: Event) => onChange((e.currentTarget as HTMLInputElement).value);
  return (
    <Field label={label} req={q.required} err={err}>
      {q.type === 'long' ? (
        <textarea value={text} onInput={onInput} rows={4} maxLength={APPLY_MESSAGE_MAX} placeholder={q.placeholder} />
      ) : (
        <input value={text} onInput={onInput} maxLength={APPLY_SHORT_MAX} placeholder={q.placeholder} />
      )}
    </Field>
  );
}
