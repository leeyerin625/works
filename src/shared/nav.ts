/** 메뉴페이지의 이동 박스: 줄마다 둔 글자(nav)와 자동 채우기 */
import type { Block, Item, ListBlockSettings, ListWithItems, Page, Row } from './types';
import { BLOCK_LABEL, isListBlockType } from './defaults';
import { plainLine } from './rich';

export const NAV_MAX = 20;

/** 줄 글자 정리: 앞뒤 공백을 지우고 20자로 자른다. 비면 undefined */
export function cleanNav(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\s+/g, ' ').trim().slice(0, NAV_MAX).trim();
  return s || undefined;
}

/** 이동 박스에 나올 항목 (메뉴페이지가 아니면 없음) */
export function navEntries(page: Page): { rowId: string; label: string }[] {
  if (page.kind !== 'menu') return [];
  const out: { rowId: string; label: string }[] = [];
  for (const r of page.rows) if (r.nav) out.push({ rowId: r.id, label: r.nav });
  return out;
}

/** content.ts의 isPublicItem과 같다 (content.ts를 부르면 migrate.ts와 서로 부르게 되어 여기 둔다) */
const isPublic = (it: Item) => !it.hidden && !it.deletedAt;

function itemName(it: Item): string {
  return 'name' in it ? it.name : 'title' in it ? it.title : '';
}

/**
 * 줄의 첫 블록에서 이동 박스 글자를 찾는다. 차례대로 처음 나오는 글자:
 * 블록 제목 → 목록 블록이 공개 항목 하나만 보이면 그 이름 → 연결한 목록이 하나면 목록 이름 → 영문 작은 제목 → 블록 종류 이름.
 */
export function autoNavLabel(row: Row, lists: Record<string, ListWithItems>): string {
  const b: Block | undefined = row.cells.find((c): c is Block => !!c);
  if (!b) return '';
  const pick = (s: string) => cleanNav(s) ?? '';
  const title = pick(plainLine(b.head.title));
  if (title) return title;
  if (isListBlockType(b.type)) {
    const src = (b.props as ListBlockSettings).source;
    const items =
      src.mode === 'auto'
        ? src.listIds.flatMap((id) => lists[id]?.items ?? [])
        : src.refs.flatMap((r) => lists[r.listId]?.items.filter((it) => it.id === r.itemId) ?? []);
    const visible = items.filter(isPublic);
    if (visible.length === 1) {
      const n = pick(itemName(visible[0]));
      if (n) return n;
    }
    if (src.mode === 'auto' && src.listIds.length === 1) {
      const n = pick(lists[src.listIds[0]]?.list.name ?? '');
      if (n) return n;
    }
  }
  return pick(b.head.eyebrow ?? '') || pick(BLOCK_LABEL[b.type]);
}

/** 모든 줄을 자동 글자로 채운 새 페이지. 빈 글자인 줄에는 nav를 두지 않는다 */
export function fillNav(page: Page, lists: Record<string, ListWithItems>): Page {
  return {
    ...page,
    rows: page.rows.map((r) => {
      const { nav: _old, ...rest } = r;
      const nav = autoNavLabel(r, lists);
      return nav ? { ...rest, nav } : rest;
    }),
  };
}
