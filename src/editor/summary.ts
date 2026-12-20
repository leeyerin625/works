/** 게시 전 '바뀐 곳 요약' (E16). 예: "Home: 줄 1개 추가 · 디자인 작품 2개 추가" */
import type { ChangeFile } from './api';
import { parseContentPath } from '../shared/content';
import type { Page } from '../shared/types';
import { store } from './store';
import { LIST_KIND_LABEL } from '../shared/defaults';
import { migrateList, migratePage } from '../shared/migrate';

export interface SummaryLine {
  group: string;
  text: string;
}

function blocksOf(p: Page | null | undefined): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of p?.rows ?? []) for (const c of r.cells) if (c) m.set(c.id, JSON.stringify(c));
  return m;
}

/** 저장하면서 빠진 칸이 채워지는 것(예: seo: {} → { image: null })은 바뀐 것으로 치지 않게 같은 형식으로 맞춰 비교한다 */
function norm<T>(fn: (raw: any) => T, raw: unknown): T | null {
  if (!raw) return null;
  try {
    return fn(raw);
  } catch {
    return raw as T;
  }
}

function pageLine(rawBefore: unknown, rawAfter: unknown): string[] {
  const before = norm(migratePage, rawBefore);
  const after = norm(migratePage, rawAfter);
  if (!before && after) return ['새 페이지'];
  if (before && !after) return ['페이지 삭제'];
  if (!before || !after) return [];
  const out: string[] = [];
  const dr = (after.rows?.length ?? 0) - (before.rows?.length ?? 0);
  if (dr > 0) out.push(`줄 ${dr}개 추가`);
  if (dr < 0) out.push(`줄 ${-dr}개 삭제`);
  const b = blocksOf(before);
  const a = blocksOf(after);
  let added = 0;
  let changed = 0;
  let removed = 0;
  for (const [id, j] of a) {
    if (!b.has(id)) added++;
    else if (b.get(id) !== j) changed++;
  }
  for (const id of b.keys()) if (!a.has(id)) removed++;
  if (added) out.push(`블록 ${added}개 추가`);
  if (removed) out.push(`블록 ${removed}개 뺌`);
  if (changed) out.push(`블록 ${changed}개 수정`);
  const order = (p: Page) => p.rows.map((r) => r.id).join();
  if (!dr && !added && !removed && !changed && order(before) !== order(after)) out.push('줄 순서 변경');
  if (!dr && before.rows.some((r, i) => (r.bg ?? '') !== (after.rows[i]?.bg ?? ''))) out.push('배경색 수정');
  // 이동 박스 글자(nav)는 배치가 아니라 페이지 정보로 친다
  const rowsNoNav = (p: Page) => JSON.stringify(p.rows.map(({ nav: _nav, ...r }) => r));
  const navOf = (p: Page) => JSON.stringify(p.rows.map((r) => [r.id, r.nav ?? '']));
  if (!out.length && (before.rows.some((r, i) => r.layout !== after.rows[i]?.layout) || rowsNoNav(before) !== rowsNoNav(after))) out.push('배치 수정');
  if (
    before.title !== after.title ||
    before.slug !== after.slug ||
    before.kind !== after.kind ||
    before.showInMenu !== after.showInMenu ||
    JSON.stringify(before.seo) !== JSON.stringify(after.seo) ||
    navOf(before) !== navOf(after)
  )
    out.push('페이지 정보 수정');
  if (!out.length && JSON.stringify(before.shelf) !== JSON.stringify(after.shelf)) out.push('꺼내 둔 블록 정리');
  return out;
}

/** content/ 기준 경로 → 담당자가 알아볼 이름. 예: "Home", "작품 '봄 일러스트'" */
export function pathLabel(path: string, files: ChangeFile[] = []): string {
  const f = files.find((x) => x.path === path);
  const v = f?.after ?? f?.before;
  const info = parseContentPath(path);
  if (info.kind === 'site') return '사이트 설정';
  if (info.kind === 'page') return v?.title ?? store.pages.find((p) => p.id === info.pageId)?.title ?? info.pageId;
  if (info.kind === 'list') return v?.name ?? store.lists[info.listId]?.list.name ?? info.listId;
  if (info.kind === 'item') {
    const lw = store.lists[info.listId];
    const unit = lw ? LIST_KIND_LABEL[lw.list.kind] : '항목';
    const it = lw?.items.find((i) => i.id === info.itemId) as { title?: string } | undefined;
    const title = v?.title ?? it?.title;
    return title ? `${unit} '${title}'` : `${lw?.list.name ?? info.listId} ${unit}`;
  }
  return path;
}

export function summarize(files: ChangeFile[]): { lines: SummaryLine[]; message: string } {
  const lines: SummaryLine[] = [];
  const items = new Map<string, { add: number; mod: number; del: number; trash: number; restore: number }>();
  for (const f of files) {
    const info = parseContentPath(f.path);
    if (info.kind === 'site') lines.push({ group: '사이트 설정', text: '사이트 설정 수정' });
    else if (info.kind === 'page') {
      const title = (f.after ?? f.before)?.title ?? info.pageId;
      for (const t of pageLine(f.before, f.after)) lines.push({ group: title, text: t });
    } else if (info.kind === 'list') {
      const name = (f.after ?? f.before)?.name ?? info.listId;
      if (f.status === 'added') lines.push({ group: name, text: '새 목록' });
      else if (f.status === 'deleted') lines.push({ group: name, text: '목록 삭제' });
      else {
        const b = norm(migrateList, f.before);
        const a = norm(migrateList, f.after);
        if (JSON.stringify(b?.categories) !== JSON.stringify(a?.categories)) lines.push({ group: name, text: '카테고리 수정' });
        else if (JSON.stringify(b?.order) !== JSON.stringify(a?.order)) lines.push({ group: name, text: '순서 변경' });
        else if (JSON.stringify(b) !== JSON.stringify(a)) lines.push({ group: name, text: '목록 설정 수정' });
      }
    } else if (info.kind === 'item') {
      const c = items.get(info.listId) ?? { add: 0, mod: 0, del: 0, trash: 0, restore: 0 };
      if (f.status === 'added') c.add++;
      else if (f.status === 'deleted') c.del++;
      else if (!f.before?.deletedAt && f.after?.deletedAt) c.trash++;
      else if (f.before?.deletedAt && !f.after?.deletedAt) c.restore++;
      else c.mod++;
      items.set(info.listId, c);
    }
  }
  for (const [listId, c] of items) {
    const lw = store.lists[listId];
    const name = lw?.list.name ?? listId;
    const unit = lw ? LIST_KIND_LABEL[lw.list.kind] : '항목';
    const parts = [
      c.add && `${unit} ${c.add}개 추가`,
      c.mod && `${unit} ${c.mod}개 수정`,
      c.trash && `${c.trash}개 휴지통으로`,
      c.restore && `${c.restore}개 되살림`,
      c.del && `${c.del}개 완전히 지움`,
    ].filter(Boolean) as string[];
    for (const t of parts) lines.push({ group: name, text: t });
  }
  // 같은 그룹은 한 줄로
  const grouped = new Map<string, string[]>();
  for (const l of lines) grouped.set(l.group, [...(grouped.get(l.group) ?? []), l.text]);
  const message = [...grouped].map(([g, ts]) => `${g}: ${[...new Set(ts)].join(', ')}`).join(' · ');
  return { lines, message: message.length > 180 ? `${message.slice(0, 177)}…` : message || '사이트 내용 수정' };
}
