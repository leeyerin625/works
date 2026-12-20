/** 블록 설정에 따라 보여 줄 항목을 고른다. 방문자 화면·빌드·편집기가 함께 쓴다. */
import type { Audience, Item, ItemRef, List, ListBlockSettings, ListWithItems, SourceSort } from './types';
import { isPublicItem } from './content';

export interface Selected {
  list: List;
  item: Item;
}

export interface ViewFilter {
  /** 필터 막대에서 고른 카테고리 (null = 전체, '__none' = 카테고리 없음) */
  categoryId: string | null;
  audience: Audience | null;
  sort: SourceSort | null;
}

export const EMPTY_FILTER: ViewFilter = { categoryId: null, audience: null, sort: null };

/** 날짜 정렬 기준 (작품·게시글은 작업 날짜, 경력은 년·월, 나머지는 올린 날짜) */
export function itemDate(it: Item): string {
  switch (it.kind) {
    case 'work':
    case 'post':
      return it.date || it.createdAt.slice(0, 10);
    case 'career':
      return it.ym;
    default:
      return it.createdAt;
  }
}

export function itemTitle(it: Item): string {
  switch (it.kind) {
    case 'work':
    case 'preset':
    case 'post':
    case 'career':
      return it.title;
    case 'collab':
    case 'package':
    case 'review':
      return it.name;
  }
}

function manualOrder(list: List, items: Item[]): Item[] {
  const pos = new Map(list.order.map((id, i) => [id, i]));
  return [...items].sort((a, b) => {
    const pa = pos.get(a.id);
    const pb = pos.get(b.id);
    if (pa != null && pb != null) return pa - pb;
    if (pa != null) return -1;
    if (pb != null) return 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function sortItems(entries: Selected[], sort: SourceSort): Selected[] {
  if (sort === 'manual') {
    // 목록별로 끌어서 정한 순서, 목록끼리는 연결한 순서
    const byList = new Map<string, Selected[]>();
    for (const e of entries) {
      const a = byList.get(e.list.id) ?? [];
      a.push(e);
      byList.set(e.list.id, a);
    }
    const out: Selected[] = [];
    for (const group of byList.values()) {
      const list = group[0].list;
      const sorted = manualOrder(list, group.map((g) => g.item));
      for (const it of sorted) out.push({ list, item: it });
    }
    return out;
  }
  const dir = sort === 'old' ? 1 : -1;
  return [...entries].sort((a, b) => {
    // 고정 글은 맨 위
    const pa = a.item.kind === 'post' && a.item.pinned ? 1 : 0;
    const pb = b.item.kind === 'post' && b.item.pinned ? 1 : 0;
    if (pa !== pb) return pb - pa;
    const c = itemDate(a.item).localeCompare(itemDate(b.item));
    if (c !== 0) return c * dir;
    return a.item.createdAt.localeCompare(b.item.createdAt) * dir;
  });
}

export function audienceOf(it: Item): Audience[] {
  if (it.kind === 'work' || it.kind === 'collab') return [it.audience];
  if (it.kind === 'preset') {
    const a: Audience[] = [];
    if (it.prices.personal.price != null) a.push('personal');
    if (it.prices.company.price != null) a.push('company');
    return a;
  }
  return [];
}

export function hasAudience(kind: List['kind']): boolean {
  return kind === 'work' || kind === 'collab' || kind === 'preset';
}

export interface SelectOptions {
  /** 편집기: 숨긴 항목도 (흐리게) 보여 준다. 휴지통 항목은 늘 뺀다 */
  includeHidden?: boolean;
  /** 직접 고른 항목도 이 순서로 정렬한다 (경력: 고른 것만, 년·월 최신순) */
  sortManual?: SourceSort;
}

/** 블록이 보여 줄 전체 항목 (필터 적용, 개수 자르기 전) */
export function selectItems(
  lists: Record<string, ListWithItems>,
  s: Pick<ListBlockSettings, 'source'>,
  filter: ViewFilter = EMPTY_FILTER,
  opts: SelectOptions = {},
): Selected[] {
  const visible = (it: Item) => !it.deletedAt && (opts.includeHidden || isPublicItem(it));
  let out: Selected[] = [];
  if (s.source.mode === 'manual') {
    for (const ref of s.source.refs) {
      const entry = lists[ref.listId];
      const item = entry?.items.find((i) => i.id === ref.itemId);
      if (entry && item && visible(item)) out.push({ list: entry.list, item });
    }
    if (opts.sortManual) out = sortItems(out, opts.sortManual);
  } else {
    const src = s.source;
    for (const id of src.listIds) {
      const entry = lists[id];
      if (!entry) continue;
      for (const item of entry.items) {
        if (!visible(item)) continue;
        if (src.categoryId && !item.categoryIds.includes(src.categoryId)) continue;
        out.push({ list: entry.list, item });
      }
    }
    out = sortItems(out, filter.sort ?? src.sort);
  }
  if (filter.categoryId) {
    out = out.filter((e) =>
      filter.categoryId === '__none' ? !e.item.categoryIds.length : e.item.categoryIds.includes(filter.categoryId!),
    );
  }
  if (filter.audience) out = out.filter((e) => audienceOf(e.item).includes(filter.audience!));
  return out;
}

/** 필터 칩 옆 숫자: 카테고리별 개수 (null = 전체, '__none' = 카테고리 없음). 여러 카테고리 항목은 카테고리마다 센다 */
export function categoryCounts(entries: Selected[]): Map<string | null, number> {
  const m = new Map<string | null, number>();
  m.set(null, entries.length);
  m.set('__none', 0);
  for (const e of entries) {
    const ids = e.item.categoryIds;
    if (!ids.length) m.set('__none', m.get('__none')! + 1);
    for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
  }
  return m;
}

/** 페이지 제목 블록의 '최근 업데이트': 연결한 목록에서 가장 최근에 올린 날짜 */
export function latestUpdate(lists: Record<string, ListWithItems>, listIds: string[]): string | null {
  let best: string | null = null;
  for (const id of listIds) {
    for (const it of lists[id]?.items ?? []) {
      if (!isPublicItem(it)) continue;
      const d = it.createdAt;
      if (!best || d > best) best = d;
    }
  }
  return best;
}

export function resolveRef(lists: Record<string, ListWithItems>, ref: ItemRef): Selected | null {
  const entry = lists[ref.listId];
  const item = entry?.items.find((i) => i.id === ref.itemId);
  return entry && item ? { list: entry.list, item } : null;
}

// ---------- 메뉴 샘플 (형식 8) ----------

/** 메뉴(패키지) 한 곳에 보일 샘플 최대 개수 */
export const SAMPLE_MAX = 5;

/**
 * 이 패키지를 '샘플로 보일 메뉴'로 고른 작품. 최근순(작업 날짜 → 올린 날짜), 숨긴·휴지통 작품은 뺀다.
 * 항목 id는 목록이 달라도 겹치지 않으므로 패키지 id로만 찾는다(목록을 옮겨도 이어진다).
 */
export function packageSamples(lists: Record<string, ListWithItems>, packageId: string): Selected[] {
  const out: Selected[] = [];
  for (const { list, items } of Object.values(lists ?? {})) {
    if (list.kind !== 'work') continue;
    for (const item of items) {
      if (item.kind !== 'work' || !isPublicItem(item)) continue;
      if ((item.menus ?? []).some((r) => r.itemId === packageId)) out.push({ list, item });
    }
  }
  return sortItems(out, 'new');
}
