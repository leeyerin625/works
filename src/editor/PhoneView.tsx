/**
 * 휴대폰 화면 미리 보기. 편집 화면 안에 휴대폰 너비의 iframe(/?embed=phone)을 띄우고
 * 내용은 postMessage로 넘긴다 (iframe이 따로 불러오지 않게).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { App } from '../app/App';
import type { ViewData } from '../app/ctx';

interface ViewMsg {
  type: 'yerin:view';
  data: ViewData;
  pageId: string;
  mediaBase: string;
}

export function PhoneFrame({ data, pageId, mediaBase, onGo }: { data: ViewData; pageId: string; mediaBase: string; onGo: (pageId: string) => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const latest = useRef<ViewMsg>({ type: 'yerin:view', data, pageId, mediaBase });
  latest.current = { type: 'yerin:view', data, pageId, mediaBase };
  const post = () => ref.current?.contentWindow?.postMessage(latest.current, location.origin);
  useEffect(post, [data, pageId, mediaBase]);
  useEffect(() => {
    const h = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== ref.current?.contentWindow) return;
      if (e.data?.type === 'yerin:ready') post();
      if (e.data?.type === 'yerin:go' && typeof e.data.pageId === 'string') onGo(e.data.pageId);
    };
    window.addEventListener('message', h);
    return () => window.removeEventListener('message', h);
  }, [onGo]);
  return (
    <div class="ephone">
      <p class="ephone__note">휴대폰에서는 칸이 왼쪽 → 오른쪽 순서로 한 줄씩 쌓여요. 주황 숫자가 보이는 순서예요. 고치려면 PC 화면으로 돌아가 주세요.</p>
      <div class="ephone__dev">
        <iframe ref={ref} src="/?embed=phone" title="휴대폰 화면 미리 보기" />
      </div>
    </div>
  );
}

/** iframe 안쪽 */
export function EmbedApp() {
  const [msg, setMsg] = useState<ViewMsg | null>(null);
  useEffect(() => {
    document.documentElement.classList.add('embed-phone');
    const h = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== window.parent) return;
      if (e.data?.type === 'yerin:view') setMsg(e.data as ViewMsg);
    };
    window.addEventListener('message', h);
    window.parent.postMessage({ type: 'yerin:ready' }, location.origin);
    // 링크는 부모 편집 화면이 페이지를 바꾸게
    const click = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      e.preventDefault();
      const slug = url.pathname.replace(/^\/+|\/+$/g, '');
      const pages = (window as unknown as { __pages?: ViewData['pages'] }).__pages ?? [];
      const p = pages.find((x) => x.slug === slug);
      if (p) window.parent.postMessage({ type: 'yerin:go', pageId: p.id }, location.origin);
      if (url.hash) document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView({ behavior: 'smooth' });
    };
    document.addEventListener('click', click);
    return () => {
      window.removeEventListener('message', h);
      document.removeEventListener('click', click);
    };
  }, []);
  const prevPage = useRef('');
  useEffect(() => {
    if (!msg) return;
    (window as unknown as { __pages?: ViewData['pages'] }).__pages = msg.data.pages;
    if (prevPage.current !== msg.pageId) window.scrollTo(0, 0);
    prevPage.current = msg.pageId;
  }, [msg]);
  if (!msg) return null;
  return <App data={msg.data} pageId={msg.pageId} base="" mediaBase={msg.mediaBase} />;
}
