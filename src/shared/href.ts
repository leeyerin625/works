import type { Href, Page } from './types';

export interface LinkContext {
  /** 사이트 기본 경로 ('' 또는 '/portfolio') */
  base: string;
  pages: Pick<Page, 'id' | 'slug'>[];
}

export function pageUrl(ctx: LinkContext, page: Pick<Page, 'slug'> | undefined): string {
  if (!page) return `${ctx.base}/`;
  return page.slug ? `${ctx.base}/${page.slug}` : `${ctx.base}/`;
}

export function blockAnchor(blockId: string): string {
  return `b-${blockId}`;
}

export interface ResolvedHref {
  url: string;
  external: boolean;
  /** 같은 사이트의 어느 페이지인지 (page: 링크) */
  pageId?: string;
  blockId?: string;
}

export function resolveHref(ctx: LinkContext, href: Href | null | undefined): ResolvedHref {
  const h = (href ?? '').trim();
  if (h.startsWith('page:')) {
    const [pageId, blockId] = h.slice(5).split('#');
    const page = ctx.pages.find((p) => p.id === pageId);
    const url = pageUrl(ctx, page) + (blockId ? `#${blockAnchor(blockId)}` : '');
    return { url, external: false, pageId, blockId };
  }
  if (/^(https?:|mailto:|tel:)/i.test(h)) return { url: h, external: !h.startsWith('mailto:') && !h.startsWith('tel:') };
  if (h.startsWith('#')) return { url: h, external: false };
  // 같은 사이트 경로 (/about). 아래의 'https://' 붙이기에 걸리면 https:///about로 깨진다
  if (h.startsWith('/')) return { url: h, external: false };
  if (!h) return { url: '#', external: false };
  // 프로토콜 없이 쓴 주소 (www.example.com)
  return { url: `https://${h}`, external: true };
}

/** 안전한 바깥 주소만 (javascript: 같은 것 막기) */
export function safeUrl(u: string): string {
  return /^(https?:|mailto:|tel:|\/|#)/i.test(u.trim()) ? u.trim() : '#';
}

/** 바깥 주소로 열 수 있게: 프로토콜 없이 쓴 주소(www.example.com)는 https://를 붙인다 */
export function outUrl(u: string): string {
  const h = u.trim();
  if (!h) return '';
  if (/^(https?:|mailto:|tel:)/i.test(h)) return h;
  if (/^[a-z][a-z0-9+.-]*:/i.test(h)) return ''; // javascript: 같은 다른 프로토콜은 열지 않는다
  return `https://${h.replace(/^\/+/, '')}`;
}

/** 링크 이름: 적은 이름, 없으면 주소의 도메인 (www. 뺌) */
export function linkLabel(label: string, url: string): string {
  if (label.trim()) return label.trim();
  const u = outUrl(url);
  try {
    return new URL(u).hostname.replace(/^www\./, '') || url.trim();
  } catch {
    return url.trim();
  }
}
