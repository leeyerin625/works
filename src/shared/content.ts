/**
 * content/ 파일 묶음 ↔ 사이트 내용(SiteData). 브라우저(편집기)와 Node(빌드·편집기 서버)에서 함께 쓴다.
 */
import type { Item, List, ListWithItems, Page, SiteConfig, SiteData, SiteSettings } from './types';
import { fixPackageBlocks, migrateItem, migrateList, migratePage, migrateSite } from './migrate';

export const SITE_PATH = 'site.json';
export const pagePath = (id: string) => `pages/${id}.json`;
export const listPath = (id: string) => `lists/${id}/list.json`;
export const itemPath = (listId: string, itemId: string) => `lists/${listId}/items/${itemId}.json`;

/** content/ 안의 경로가 무엇을 가리키는지 */
export type ContentPathInfo =
  | { kind: 'site' }
  | { kind: 'page'; pageId: string }
  | { kind: 'list'; listId: string }
  | { kind: 'item'; listId: string; itemId: string }
  | { kind: 'other' };

export function parseContentPath(p: string): ContentPathInfo {
  if (p === SITE_PATH) return { kind: 'site' };
  let m = /^pages\/([\w-]+)\.json$/.exec(p);
  if (m) return { kind: 'page', pageId: m[1] };
  m = /^lists\/([\w-]+)\/list\.json$/.exec(p);
  if (m) return { kind: 'list', listId: m[1] };
  m = /^lists\/([\w-]+)\/items\/([\w-]+)\.json$/.exec(p);
  if (m) return { kind: 'item', listId: m[1], itemId: m[2] };
  return { kind: 'other' };
}

export interface ParsedContent {
  site: SiteSettings;
  pages: Page[];
  lists: Record<string, ListWithItems>;
  /** 읽다가 문제가 생긴 파일 */
  problems: { path: string; message: string }[];
}

/** 파일 묶음(경로 → JSON)을 읽는다. 페이지는 site.pageOrder 순서대로. */
export function parseContent(files: Record<string, unknown>): ParsedContent {
  const problems: ParsedContent['problems'] = [];
  let site: SiteSettings;
  try {
    site = migrateSite(files[SITE_PATH] ?? {});
  } catch (e) {
    problems.push({ path: SITE_PATH, message: (e as Error).message });
    site = migrateSite({});
  }
  const pages: Page[] = [];
  const lists: Record<string, ListWithItems> = {};
  const itemFiles: { path: string; listId: string; raw: unknown }[] = [];

  for (const [path, raw] of Object.entries(files)) {
    const info = parseContentPath(path);
    try {
      if (info.kind === 'page') {
        const page = migratePage(raw);
        page.id = info.pageId;
        pages.push(page);
      } else if (info.kind === 'list') {
        const list = migrateList(raw);
        list.id = info.listId;
        lists[list.id] = { list, items: [] };
      } else if (info.kind === 'item') {
        itemFiles.push({ path, listId: info.listId, raw });
      }
    } catch (e) {
      problems.push({ path, message: (e as Error).message });
    }
  }
  for (const f of itemFiles) {
    const entry = lists[f.listId];
    if (!entry) {
      problems.push({ path: f.path, message: '목록 파일(list.json)이 없는 항목이에요' });
      continue;
    }
    try {
      const item = migrateItem(f.raw, entry.list.kind);
      item.id = parseContentPath(f.path).kind === 'item' ? (parseContentPath(f.path) as { itemId: string }).itemId : item.id;
      entry.items.push(item);
    } catch (e) {
      problems.push({ path: f.path, message: (e as Error).message });
    }
  }
  // 패키지를 연결한 원형 블록은 목록 종류를 알아야 고칠 수 있어서 목록을 다 읽은 뒤에 바꾼다
  for (const page of pages) fixPackageBlocks(page, (id) => lists[id]?.list.kind);
  for (const entry of Object.values(lists)) entry.items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const order = new Map(site.pageOrder.map((id, i) => [id, i]));
  pages.sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999) || a.id.localeCompare(b.id));
  return { site, pages, lists, problems };
}

/** 사이트 내용 → 파일 묶음 (편집기가 저장할 때) */
export function contentToFiles(c: { site: SiteSettings; pages: Page[]; lists: Record<string, ListWithItems> }) {
  const files: Record<string, unknown> = { [SITE_PATH]: c.site };
  for (const p of c.pages) files[pagePath(p.id)] = p;
  for (const { list, items } of Object.values(c.lists)) {
    files[listPath(list.id)] = list;
    for (const it of items) files[itemPath(list.id, it.id)] = it;
  }
  return files;
}

export function isPublicItem(it: Item): boolean {
  return !it.hidden && !it.deletedAt;
}

/** 방문자에게 보낼 내용: 숨긴 항목과 휴지통 항목을 뺀다. */
export function toPublicData(c: ParsedContent, config: SiteConfig, version: string): SiteData {
  const lists: Record<string, ListWithItems> = {};
  for (const [id, { list, items }] of Object.entries(c.lists)) {
    lists[id] = { list, items: items.filter(isPublicItem) };
  }
  return {
    site: c.site,
    config: {
      siteUrl: config.siteUrl,
      mediaBaseUrl: config.mediaBaseUrl,
      applyUrl: config.applyUrl,
      turnstileSiteKey: config.turnstileSiteKey,
    },
    pages: c.pages.map((p) => ({ ...p, shelf: [] })),
    lists,
    version,
  };
}

export function findItem(data: Pick<SiteData, 'lists'>, listId: string, itemId: string): Item | undefined {
  return data.lists[listId]?.items.find((i) => i.id === itemId);
}

export function findItemById(data: Pick<SiteData, 'lists'>, itemId: string): { list: List; item: Item } | undefined {
  for (const { list, items } of Object.values(data.lists)) {
    const item = items.find((i) => i.id === itemId);
    if (item) return { list, item };
  }
  return undefined;
}
