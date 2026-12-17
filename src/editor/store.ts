/**
 * 편집기의 내용 보관소.
 *  - 화면에서 고치면 바로 여기 반영하고(그래서 화면이 바로 바뀐다), 잠시 뒤 PC의 content/ 파일로 저장한다.
 *  - 저장할 때 파일마다 rev를 같이 보내 다른 창·다른 PC에서 바뀐 파일을 덮어쓰지 않는다.
 */
import { api, ApiError, type Unpublished } from './api';
import { itemPath, listPath, pagePath, parseContent, SITE_PATH, type ParsedContent } from '../shared/content';
import type { Block, Item, List, ListKind, ListWithItems, Page, Row, RowLayout, SiteSettings } from '../shared/types';
import { blockFitMessage, blockFitsCell, cellWidths, LAYOUT_CELLS, newList, newRow } from '../shared/defaults';
import { ID_PREFIX, newId } from '../shared/ids';
import { plainLine } from '../shared/rich';

type Listener = () => void;

export const TRASH_DAYS = 30;

export class EditorStore {
  files: Record<string, unknown> = {};
  revs: Record<string, string | null> = {};
  content: ParsedContent = { site: null as unknown as SiteSettings, pages: [], lists: {}, problems: [] };
  version = 0;
  saving = false;
  saveError: ApiError | null = null;
  dirty = 0;
  /** 올리기에 실패해 PC에만 남은 게시 */
  unpublished: Unpublished = { count: 0, messages: [] };
  /** 받기에서 겹쳐 이 PC 쪽이 남은 파일 (content/ 기준). 그대로 게시하면 다른 PC의 게시를 되돌린다 */
  kept: string[] = [];
  private pending = new Map<string, unknown | null>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> | null = null;
  private changesTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<Listener>();
  onConflict: ((paths: string[]) => void) | null = null;
  onSaveError: ((e: ApiError) => void) | null = null;

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  async load() {
    const r = await api<{ files: Record<string, { data: unknown; rev: string }> }>('GET', '/api/content');
    this.files = {};
    this.revs = {};
    for (const [p, f] of Object.entries(r.files)) {
      this.files[p] = f.data;
      this.revs[p] = f.rev;
    }
    this.pending.clear();
    this.content = parseContent(this.files);
    this.emit();
    this.refreshChanges();
  }

  async refreshChanges() {
    try {
      const r = await api<{ files: unknown[]; unpublished?: Unpublished; kept?: string[] }>('GET', '/api/changes');
      this.dirty = r.files.length;
      this.unpublished = r.unpublished ?? { count: 0, messages: [] };
      this.kept = r.kept ?? [];
      this.emit();
    } catch {
      /* 게시 정보는 다음 기회에 */
    }
  }
  private scheduleChanges() {
    if (this.changesTimer) clearTimeout(this.changesTimer);
    this.changesTimer = setTimeout(() => this.refreshChanges(), 600);
  }

  /** 파일 하나 쓰기(null이면 지우기). 화면은 바로 바뀌고 저장은 잠시 뒤 */
  write(path: string, data: unknown | null) {
    this.writeMany([[path, data]]);
  }
  writeMany(entries: [string, unknown | null][]) {
    for (const [path, data] of entries) {
      if (data === null) delete this.files[path];
      else this.files[path] = JSON.parse(JSON.stringify(data));
      this.pending.set(path, data === null ? null : this.files[path]);
    }
    this.content = parseContent(this.files);
    this.emit();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 350);
  }

  get hasPending() {
    return this.pending.size > 0 || !!this.flushing;
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.flushing) {
      await this.flushing;
      if (this.pending.size) return this.flush();
      return;
    }
    if (!this.pending.size) return;
    const batch = [...this.pending.entries()];
    this.pending.clear();
    const writes = batch.filter(([, d]) => d !== null).map(([path, data]) => ({ path, data, baseRev: this.revs[path] ?? null }));
    // 한 번도 저장되지 않은 파일(rev 없음)은 지울 것도 없다
    const deletes = batch
      .filter(([path, d]) => d === null && this.revs[path] != null)
      .map(([path]) => ({ path, baseRev: this.revs[path] ?? null }));
    if (!writes.length && !deletes.length) return;
    this.saving = true;
    this.emit();
    this.flushing = (async () => {
      try {
        const r = await api<{ revs: Record<string, string | null> }>('PUT', '/api/content', { writes, deletes });
        for (const [p, rev] of Object.entries(r.revs)) {
          if (rev === null) delete this.revs[p];
          else this.revs[p] = rev;
        }
        this.saveError = null;
      } catch (e) {
        const err = e as ApiError;
        this.saveError = err;
        if (err.code === 'E_CONFLICT_FILE') this.onConflict?.((err.extra.conflicts as string[]) ?? []);
        else {
          // 다시 시도할 수 있게 되돌려 둔다 (그사이 새로 고친 것이 있으면 그쪽이 이긴다)
          for (const [p, d] of batch) if (!this.pending.has(p)) this.pending.set(p, d);
          this.onSaveError?.(err);
        }
      } finally {
        this.saving = false;
        this.flushing = null;
        this.emit();
        this.scheduleChanges();
      }
    })();
    await this.flushing;
  }

  // ---------- 찾기 ----------

  get site(): SiteSettings {
    return this.content.site;
  }
  get pages(): Page[] {
    return this.content.pages;
  }
  get lists(): Record<string, ListWithItems> {
    return this.content.lists;
  }
  page(id: string): Page | undefined {
    return this.pages.find((p) => p.id === id);
  }
  listsOfKind(kinds: ListKind[]): ListWithItems[] {
    return Object.values(this.lists).filter((l) => kinds.includes(l.list.kind));
  }
  findBlock(blockId: string): { page: Page; row?: number; cell?: number; shelf?: number; block: Block } | null {
    for (const page of this.pages) {
      for (let r = 0; r < page.rows.length; r++)
        for (let c = 0; c < page.rows[r].cells.length; c++) {
          const b = page.rows[r].cells[c];
          if (b?.id === blockId) return { page, row: r, cell: c, block: b };
        }
      const s = page.shelf.findIndex((b) => b.id === blockId);
      if (s >= 0) return { page, shelf: s, block: page.shelf[s] };
    }
    return null;
  }

  // ---------- 저장 단위 ----------

  savePage(page: Page) {
    this.write(pagePath(page.id), page);
  }
  saveSite(site: SiteSettings) {
    this.write(SITE_PATH, site);
  }
  saveList(list: List) {
    this.write(listPath(list.id), list);
  }
  saveItem(listId: string, item: Item, touch = true) {
    this.write(itemPath(listId, item.id), touch ? { ...item, updatedAt: new Date().toISOString() } : item);
  }

  /** 페이지 복사본을 고쳐서 저장 */
  editPage(pageId: string, fn: (p: Page) => void | string) {
    const cur = this.page(pageId);
    if (!cur) return;
    const p: Page = structuredClone(cur);
    const msg = fn(p);
    if (typeof msg === 'string') return msg;
    this.savePage(p);
    return undefined;
  }

  // ---------- 블록 ----------

  updateBlock(blockId: string, fn: (b: Block) => Block) {
    const at = this.findBlock(blockId);
    if (!at) return;
    this.editPage(at.page.id, (p) => {
      if (at.shelf != null) p.shelf[at.shelf] = fn(p.shelf[at.shelf]);
      else p.rows[at.row!].cells[at.cell!] = fn(p.rows[at.row!].cells[at.cell!]!);
    });
  }

  /** 블록을 칸으로 옮긴다. 칸에 블록이 있으면 자리를 바꾼다. 못 놓으면 안내 문구를 돌려준다 */
  moveBlock(blockId: string, pageId: string, rowIndex: number, cellIndex: number): string | undefined {
    const at = this.findBlock(blockId);
    if (!at || at.page.id !== pageId) return '다른 페이지로는 옮길 수 없어요';
    if (at.row === rowIndex && at.cell === cellIndex) return;
    return this.editPage(pageId, (p) => {
      const row = p.rows[rowIndex];
      const widths = cellWidths(row.layout);
      if (!blockFitsCell(at.block.type, widths[cellIndex])) return blockFitMessage(at.block.type);
      const target = row.cells[cellIndex];
      if (at.shelf != null) {
        p.shelf.splice(at.shelf, 1);
        if (target) p.shelf.push(target);
      } else {
        const fromRow = p.rows[at.row!];
        const fromW = cellWidths(fromRow.layout)[at.cell!];
        if (target && !blockFitsCell(target.type, fromW)) return `자리를 바꾸면 '${plainLine(target.head.title) || target.type}' 블록이 맞지 않아요. ${blockFitMessage(target.type)}`;
        fromRow.cells[at.cell!] = target;
      }
      row.cells[cellIndex] = at.block;
    });
  }

  placeNewBlock(pageId: string, rowIndex: number, cellIndex: number, block: Block) {
    return this.editPage(pageId, (p) => {
      const row = p.rows[rowIndex];
      if (!blockFitsCell(block.type, cellWidths(row.layout)[cellIndex])) return blockFitMessage(block.type);
      if (row.cells[cellIndex]) p.shelf.push(row.cells[cellIndex]!);
      row.cells[cellIndex] = block;
    });
  }

  toShelf(blockId: string) {
    const at = this.findBlock(blockId);
    if (!at || at.shelf != null) return;
    this.editPage(at.page.id, (p) => {
      p.rows[at.row!].cells[at.cell!] = null;
      p.shelf.push(at.block);
    });
  }

  deleteFromShelf(blockId: string) {
    const at = this.findBlock(blockId);
    if (!at || at.shelf == null) return;
    this.editPage(at.page.id, (p) => {
      p.shelf.splice(at.shelf!, 1);
    });
  }

  duplicateBlock(blockId: string) {
    const at = this.findBlock(blockId);
    if (!at) return;
    const copy = cloneBlock(at.block);
    this.editPage(at.page.id, (p) => {
      // 바로 옆 빈 칸이 맞으면 거기에, 아니면 꺼내 둔 블록으로
      if (at.row != null) {
        const row = p.rows[at.row];
        const w = cellWidths(row.layout);
        const free = row.cells.findIndex((c, i) => !c && blockFitsCell(copy.type, w[i]));
        if (free >= 0) {
          row.cells[free] = copy;
          return;
        }
      }
      p.shelf.push(copy);
    });
    return copy;
  }

  // ---------- 줄 ----------

  addRow(pageId: string, index: number, layout: RowLayout) {
    this.editPage(pageId, (p) => {
      p.rows.splice(index, 0, newRow(layout));
    });
  }

  moveRow(pageId: string, from: number, to: number) {
    if (from === to || from + 1 === to) return;
    this.editPage(pageId, (p) => {
      const [r] = p.rows.splice(from, 1);
      p.rows.splice(to > from ? to - 1 : to, 0, r);
    });
  }

  /** 칸 나누기 바꾸기. 남거나 맞지 않는 블록은 꺼내 둔 블록으로. 옮긴 개수를 돌려준다 */
  setLayout(pageId: string, rowIndex: number, layout: RowLayout): number {
    let moved = 0;
    this.editPage(pageId, (p) => {
      const row: Row = p.rows[rowIndex];
      const blocks = row.cells.filter((c): c is Block => !!c);
      const widths = cellWidths(layout);
      const cells: (Block | null)[] = Array.from({ length: LAYOUT_CELLS[layout] }, () => null);
      for (const b of blocks) {
        const slot = cells.findIndex((c, i) => !c && blockFitsCell(b.type, widths[i]));
        if (slot >= 0) cells[slot] = b;
        else {
          p.shelf.push(b);
          moved++;
        }
      }
      row.layout = layout;
      row.cells = cells;
    });
    return moved;
  }

  /** 줄 배경색. null이면 기본 배경으로 */
  setRowBg(pageId: string, rowIndex: number, bg: string | null) {
    this.editPage(pageId, (p) => {
      const row = p.rows[rowIndex];
      if (bg) row.bg = bg;
      else delete row.bg;
    });
  }

  deleteRow(pageId: string, rowIndex: number) {
    this.editPage(pageId, (p) => {
      const [row] = p.rows.splice(rowIndex, 1);
      for (const b of row.cells) if (b) p.shelf.push(b);
    });
  }

  // ---------- 목록·항목 ----------

  createList(kind: ListKind, name: string): List {
    const list = newList(newId(ID_PREFIX.list), kind, name.trim() || '새 목록');
    this.saveList(list);
    return list;
  }

  addItem(listId: string, item: Item) {
    const lw = this.lists[listId];
    if (!lw) return;
    const now = new Date().toISOString();
    const it = { ...item, createdAt: now, updatedAt: now };
    const entries: [string, unknown][] = [[itemPath(listId, it.id), it]];
    if (!lw.list.order.includes(it.id)) entries.push([listPath(listId), { ...lw.list, order: [it.id, ...lw.list.order] }]);
    this.writeMany(entries);
  }

  updateItem(listId: string, item: Item) {
    this.saveItem(listId, item);
  }

  setHidden(listId: string, item: Item, hidden: boolean) {
    this.saveItem(listId, { ...item, hidden });
  }

  trashItem(listId: string, item: Item) {
    this.saveItem(listId, { ...item, deletedAt: new Date().toISOString() });
  }
  restoreItem(listId: string, item: Item) {
    this.saveItem(listId, { ...item, deletedAt: null });
  }
  /** 휴지통에서 완전히 지우기 (이미지는 지우지 않는다) */
  purgeItem(listId: string, itemId: string) {
    const lw = this.lists[listId];
    const entries: [string, unknown | null][] = [[itemPath(listId, itemId), null]];
    if (lw && lw.list.order.includes(itemId)) entries.push([listPath(listId), { ...lw.list, order: lw.list.order.filter((x) => x !== itemId) }]);
    this.writeMany(entries);
  }
  /** 30일 지난 휴지통 항목 비우기. 지운 개수 */
  purgeExpired(): number {
    const limit = Date.now() - TRASH_DAYS * 86400_000;
    const entries: [string, unknown | null][] = [];
    for (const lw of Object.values(this.lists)) {
      const gone = lw.items.filter((it) => it.deletedAt && Date.parse(it.deletedAt) < limit).map((it) => it.id);
      if (!gone.length) continue;
      for (const id of gone) entries.push([itemPath(lw.list.id, id), null]);
      if (gone.some((id) => lw.list.order.includes(id)))
        entries.push([listPath(lw.list.id), { ...lw.list, order: lw.list.order.filter((x) => !gone.includes(x)) }]);
    }
    if (entries.length) this.writeMany(entries);
    return entries.filter(([p]) => p.includes('/items/')).length;
  }

  /** 끌어서 정한 순서 (프리셋·협업·패키지) */
  reorderItem(listId: string, itemId: string, beforeItemId: string | null) {
    const lw = this.lists[listId];
    if (!lw) return;
    const ids = manualOrder(lw).filter((x) => x !== itemId);
    const at = beforeItemId ? ids.indexOf(beforeItemId) : ids.length;
    ids.splice(at < 0 ? ids.length : at, 0, itemId);
    this.saveList({ ...lw.list, order: ids });
  }

  // ---------- 카테고리 ----------

  saveCategories(listId: string, categories: List['categories'], removed: string[]) {
    const lw = this.lists[listId];
    if (!lw) return;
    const entries: [string, unknown][] = [[listPath(listId), { ...lw.list, categories }]];
    if (removed.length)
      for (const it of lw.items)
        if (it.categoryIds.some((c) => removed.includes(c)))
          entries.push([itemPath(listId, it.id), { ...it, categoryIds: it.categoryIds.filter((c) => !removed.includes(c)) }]);
    this.writeMany(entries);
  }
}

/** 지금 보이는 순서 (order에 없는 새 항목은 앞에) */
export function manualOrder(lw: ListWithItems): string[] {
  const live = lw.items.filter((it) => !it.deletedAt).map((it) => it.id);
  const inOrder = lw.list.order.filter((id) => live.includes(id));
  const rest = live.filter((id) => !inOrder.includes(id)).reverse();
  return [...rest, ...inOrder];
}

/** 블록 복제: 블록·바로가기 버튼 번호를 새로 */
export function cloneBlock(b: Block): Block {
  const c = structuredClone(b) as Block;
  c.id = newId(ID_PREFIX.block);
  if (c.type === 'shortcuts') c.props.buttons = c.props.buttons.map((x) => ({ ...x, id: newId(ID_PREFIX.shortcut) }));
  return c;
}

export function clonePageContent(p: Page): Pick<Page, 'rows' | 'shelf'> {
  return {
    rows: p.rows.map((r) => ({ ...structuredClone(r), id: newId(ID_PREFIX.row), cells: r.cells.map((c) => (c ? cloneBlock(c) : null)) })),
    shelf: [],
  };
}

export const store = new EditorStore();
