/** 패키지 신청 폼 (06-2) + 신청 서버에 닿지 않을 때 메일로 보내기 (06-3) */
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSite } from '../app/ctx';
import type { ApplyTarget } from '../shared/types';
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

const PRIVACY = '수집 항목: 이름, 이메일, 디스코드 · 목적: 신청 확인과 연락 · 보관: 1년';

type Phase = 'form' | 'sending' | 'done' | 'fallback';

export function ApplyForm({ target, onClose }: { target: ApplyTarget; onClose: () => void }) {
  const { data, edit } = useSite();
  const { applyUrl, turnstileSiteKey } = data.config;
  const ownerEmail = data.site.contacts.find((c) => c.type === 'email')?.value ?? '';
  const online = !!applyUrl && !!turnstileSiteKey && !edit;
  const [phase, setPhase] = useState<Phase>(online ? 'form' : 'form');
  const [v, setV] = useState({ name: '', email: '', discord: '', message: '', consent: false });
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

  const validate = () => {
    const e: Record<string, string> = {};
    if (!v.name.trim()) e.name = '이름 또는 닉네임을 적어 주세요';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) e.email = '이메일 주소를 확인해 주세요';
    if (!v.message.trim()) e.message = '요청 사항을 적어 주세요';
    if (!v.consent) e.consent = '개인정보 수집·이용에 동의해 주세요';
    setErrs(e);
    return !Object.keys(e).length;
  };

  const mailBody = [
    `패키지: ${target.name}${target.tier ? ` (${target.tier})` : ''}`,
    `이름: ${v.name}`,
    `이메일: ${v.email}`,
    v.discord ? `디스코드: ${v.discord}` : '',
    '',
    '요청 사항:',
    v.message,
  ]
    .filter((l, i) => l !== '' || i === 4)
    .join('\n');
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
          discord: v.discord.trim(),
          message: v.message.trim(),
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
      <div class="modal modal--apply" role="dialog" aria-modal="true" aria-label="패키지 신청하기" tabIndex={-1} ref={dlg}>
        <span class="sheet-grip" aria-hidden="true" />
        <div class="ap__head">
          <h2>{phase === 'fallback' ? '메일로 신청하기' : phase === 'done' ? '신청을 보냈어요' : '패키지 신청하기'}</h2>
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
            <p class="ap__sub">연락처를 남겨주시면 담당자가 확인 후 연락드려요.</p>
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
            <Field label="디스코드 ID (선택)">
              <input value={v.discord} onInput={set('discord')} placeholder="discord_id" maxLength={64} />
            </Field>
            <Field label="요청 사항" req err={errs.message}>
              <textarea
                value={v.message}
                onInput={set('message')}
                rows={4}
                maxLength={3000}
                placeholder="원하는 컨셉, 희망 일정, 참고 자료 링크 등을 자유롭게 적어주세요."
              />
            </Field>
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
