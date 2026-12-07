/** 방문자 화면: 미리 그린 HTML에 동작을 붙인다 (hydrate). */
import { hydrate } from 'preact';
import { App } from './app/App';
import type { SiteData } from './shared/types';
import './styles/main.css';

interface Boot {
  pageId: string;
  base: string;
  dataUrl: string;
}

async function start() {
  const bootEl = document.getElementById('__boot');
  const root = document.getElementById('app');
  if (!bootEl || !root) return;
  const boot = JSON.parse(bootEl.textContent || '{}') as Boot;
  const res = await fetch(boot.dataUrl, { cache: 'force-cache' });
  if (!res.ok) return;
  const data = (await res.json()) as SiteData;
  hydrate(
    <App data={data} pageId={boot.pageId} base={boot.base} mediaBase={data.config.mediaBaseUrl} syncUrl />,
    root,
  );
  document.documentElement.classList.add('ready');
}

start().catch((e) => console.error(e));
