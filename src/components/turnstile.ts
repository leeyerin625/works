/** Cloudflare Turnstile(자동 입력 방지) 불러오기와 위젯: 신청서와 후기 쓰기 창이 함께 쓴다 */
import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

declare global {
  interface Window {
    turnstile?: {
      render(el: HTMLElement, opts: Record<string, unknown>): string;
      reset(id?: string): void;
      remove(id?: string): void;
    };
  }
}

/** 확인 칸을 불러오지 못했을 때(광고 차단 · 일부 앱 안 브라우저) 칸 자리에 보이는 안내 */
export const TURNSTILE_FAIL = '확인 칸을 불러오지 못했어요. 광고 차단을 잠시 끄거나 다른 브라우저에서 다시 열어 주세요.';

let turnstileLoading: Promise<void> | null = null;
export function loadTurnstile(): Promise<void> {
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

/**
 * enabled인 동안 ref 칸에 확인 위젯을 그린다. 꺼지면(보내는 중 등) 위젯을 지우고 받은 확인 값도 비운다
 * (확인 값은 한 번만 쓸 수 있어서, 다시 켜지면 새로 받는다).
 */
export function useTurnstile(ref: RefObject<HTMLElement>, siteKey: string, enabled: boolean): { token: string; reset(): void; error: boolean } {
  const [token, setToken] = useState('');
  const [error, setError] = useState(false);
  const widget = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || !siteKey) return;
    let alive = true;
    loadTurnstile()
      .then(() => {
        if (!alive || !ref.current || !window.turnstile || widget.current) return;
        setError(false);
        widget.current = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          theme: 'dark',
          language: 'ko',
          callback: (t: string) => {
            if (!alive) return;
            setToken(t);
            setError(false);
          },
          'expired-callback': () => alive && setToken(''),
          'error-callback': () => {
            if (!alive) return;
            setToken('');
            setError(true);
          },
        });
      })
      .catch(() => {
        if (!alive) return;
        setToken('');
        setError(true);
      });
    return () => {
      alive = false;
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
      setToken('');
    };
  }, [enabled, siteKey]);
  return {
    token,
    error,
    reset() {
      setToken('');
      if (widget.current && window.turnstile) window.turnstile.reset(widget.current);
    },
  };
}
