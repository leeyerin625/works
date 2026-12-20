// @vitest-environment happy-dom
/** 형식 9 편집기: 페이지 종류 · 이동 박스 고치기 · 후기 목록 블록 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, render, type VNode } from 'preact';
import { act } from 'preact/test-utils';
import { EdCtx, type EdUi } from '../../src/editor/ectx';
import { store } from '../../src/editor/store';
import { NavDialog } from '../../src/editor/NavDialog';
import { NewPageDialog, PagesDialog } from '../../src/editor/PagesDialog';
import { BlockPanel } from '../../src/editor/BlockPanel';
import { SiteContext } from '../../src/app/ctx';
import { Reviews } from '../../src/components/reviews';
import { makeEditApi } from '../../src/editor/frames';
import { summarize } from '../../src/editor/summary';
import { newBlock, newItem, newList, newPage, newRow } from '../../src/shared/defaults';
import { migrateSite } from '../../src/shared/migrate';
import { lineFromText } from '../../src/shared/rich';
import type { Block, ListWithItems, PackageItem, Page, ReviewItem, ReviewsBlock, Row } from '../../src/shared/types';

const pkg = (id: string, name: string): PackageItem => ({ ...(newItem('package') as PackageItem), id, name });
function pricing(id: string, listId: string, eyebrow: string): Block {
  const b = newBlock('pricing', [listId], 'package');
  return { ...b, id, head: { ...b.head, eyebrow, title: lineFromText('') } };
}
function row(id: string, block: Block | null, nav?: string): Row {
  const r = newRow('1');
  return { ...r, id, cells: [block], ...(nav ? { nav } : {}) };
}
const lists = (): Record<string, ListWithItems> => ({
  l1: { list: newList('l1', 'package', '방송영상'), items: [pkg('k1', '방송영상 패키지')] },
  l2: { list: newList('l2', 'package', '프로젝트'), items: [pkg('k2', 'A'), pkg('k3', 'B')] },
});
function menuPage(navs: (string | undefined)[] = []): Page {
  const notice = newBlock('posts', [], 'post');
  notice.head = { ...notice.head, title: lineFromText('공지') };
  return {
    ...newPage('menu', 'menu', 'General Menu'),
    rows: [row('r1', notice, navs[0]), row('r2', pricing('b2', 'l1', 'YERIN 작가 개인 의뢰'), navs[1]), row('r3', pricing('b3', 'l2', 'YERIN'), navs[2]), row('r4', null, navs[3])],
  };
}

let written: [string, unknown | null][][] = [];
function useStore(pages: Page[], ls = lists()) {
  store.content = { site: { ...migrateSite({}), pageOrder: pages.map((p) => p.id) }, pages, lists: ls, problems: [] };
  written = [];
  vi.spyOn(store, 'writeMany').mockImplementation((entries) => {
    written.push(entries);
    // 화면이 바로 바뀌는 것처럼 content를 고친다
    for (const [path, data] of entries) {
      const m = /^pages\/(.+)\.json$/.exec(path);
      if (m && data) store.content = { ...store.content, pages: [...store.content.pages.filter((p) => p.id !== m[1]), data as Page] };
      if (path === 'site.json' && data) store.content = { ...store.content, site: data as any };
      const l = /^lists\/(.+)\/list\.json$/.exec(path);
      if (l && data) store.content = { ...store.content, lists: { ...store.content.lists, [l[1]]: { list: data as any, items: [] } } };
    }
  });
}
const pageNow = (id: string) => store.page(id)!;

let root: HTMLElement | null = null;
const ed = {
  toast: vi.fn(),
  confirm: vi.fn(async () => true),
  open: vi.fn(),
  goPage: vi.fn(),
  openPanel: vi.fn(),
  pageId: 'menu',
  mediaBase: '',
} as unknown as EdUi;
async function mount(node: VNode<any>) {
  root = document.createElement('div');
  document.body.appendChild(root);
  await act(() => render(h(EdCtx.Provider, { value: ed }, node), root!));
  return root;
}
const $$ = <T extends Element>(sel: string, scope: ParentNode = root!) => [...scope.querySelectorAll<T>(sel)];
const button = (text: string) => $$<HTMLButtonElement>('button').find((b) => b.textContent?.trim() === text)!;
const click = (el: Element) => act(() => (el as HTMLElement).click());
const typeInto = (el: HTMLInputElement, v: string) =>
  act(() => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(() => vi.clearAllMocks());
afterEach(async () => {
  if (root) await act(() => render(null, root!));
  document.body.innerHTML = '';
  root = null;
  vi.restoreAllMocks();
});

describe('store: 페이지 종류 · 이동 박스 글자', () => {
  it('setPageKind(menu)는 nav 없는 페이지를 자동 채우고 filled=true', () => {
    useStore([menuPage()]);
    expect(store.setPageKind('menu', 'menu')).toEqual({ filled: true });
    const p = pageNow('menu');
    expect(p.kind).toBe('menu');
    expect(p.rows.map((r) => r.nav)).toEqual(['공지', '방송영상 패키지', '프로젝트', undefined]);
  });

  it('nav가 이미 있으면 건드리지 않는다', () => {
    useStore([menuPage(['알림'])]);
    expect(store.setPageKind('menu', 'menu')).toEqual({ filled: false });
    expect(pageNow('menu').rows.map((r) => r.nav)).toEqual(['알림', undefined, undefined, undefined]);
  });

  it('basic으로 돌려도 nav는 남는다', () => {
    useStore([{ ...menuPage(['알림', '방송']), kind: 'menu' }]);
    store.setPageKind('menu', 'basic');
    const p = pageNow('menu');
    expect(p.kind).toBe('basic');
    expect(p.rows.map((r) => r.nav)).toEqual(['알림', '방송', undefined, undefined]);
  });

  it('setRowNav: 공백 정리 · 20자 · 빈 값이면 nav 삭제', () => {
    useStore([{ ...menuPage(['알림']), kind: 'menu' }]);
    store.setRowNav('menu', 'r2', '  방송영상   패키지 ');
    expect(pageNow('menu').rows[1].nav).toBe('방송영상 패키지');
    store.setRowNav('menu', 'r3', '가'.repeat(30));
    expect(pageNow('menu').rows[2].nav).toBe('가'.repeat(20));
    store.setRowNav('menu', 'r1', '   ');
    expect('nav' in pageNow('menu').rows[0]).toBe(false);
  });

  it('refillNav: 모든 줄을 자동 글자로 다시 채운다', () => {
    useStore([{ ...menuPage(['알림', 'x', 'y', 'z']), kind: 'menu' }]);
    store.refillNav('menu');
    expect(pageNow('menu').rows.map((r) => r.nav)).toEqual(['공지', '방송영상 패키지', '프로젝트', undefined]);
  });
});

describe('게시 전 바뀐 곳 요약', () => {
  it("종류 · 이동 박스 글자가 바뀌면 '페이지 정보 수정' (배치 수정이 아님)", () => {
    useStore([menuPage()]);
    const before = menuPage();
    const after = { ...before, kind: 'menu' as const, rows: before.rows.map((r, i) => (i === 0 ? { ...r, nav: '공지' } : r)) };
    const { lines } = summarize([{ path: 'pages/menu.json', status: 'modified', before, after }]);
    expect(lines.map((l) => l.text)).toEqual(['페이지 정보 수정']);
    const onlyNav = summarize([{ path: 'pages/menu.json', status: 'modified', before: after, after: { ...after, rows: after.rows.map((r, i) => (i === 1 ? { ...r, nav: '방송' } : r)) } }]);
    expect(onlyNav.lines.map((l) => l.text)).toEqual(['페이지 정보 수정']);
  });
});

describe('NavDialog', () => {
  it('줄마다 칸, 바꾸면 바로 저장, 다시 채우기', async () => {
    useStore([{ ...menuPage(['알림']), kind: 'menu' }]);
    await mount(h(NavDialog, { pageId: 'menu', onClose: () => {} }));
    const inputs = () => $$<HTMLInputElement>('.enav__row input');
    expect(inputs().length).toBe(4);
    expect(inputs()[0].value).toBe('알림');
    // 줄 번호와 블록 미리보기
    expect(root!.querySelector('.enav__row')!.textContent).toContain('줄 1');
    expect($$('.enav__row')[1].textContent).toContain('메뉴판 목록');
    await typeInto(inputs()[1], '방송');
    expect(pageNow('menu').rows[1].nav).toBe('방송');
    await click(button('줄 제목으로 다시 채우기'));
    expect(pageNow('menu').rows.map((r) => r.nav)).toEqual(['공지', '방송영상 패키지', '프로젝트', undefined]);
  });
});

describe('페이지 창', () => {
  it('페이지 설정에 종류 고르기, 목록에 "메뉴" · "후기" 표시', async () => {
    useStore([{ ...newPage('home', '', 'Home') }, { ...menuPage(), kind: 'menu' }, { ...newPage('rv', 'review', 'Review'), kind: 'review' }]);
    await mount(h(PagesDialog, { onClose: () => {} }));
    const badges = $$('.epages__kind').map((b) => b.textContent);
    expect(badges).toEqual(['메뉴', '후기']);
    // Home 설정 열기 → 종류 고르기
    await click($$<HTMLButtonElement>('button[aria-label="이름 · 주소 · 검색 설명"]')[0]);
    const sel = root!.querySelector<HTMLSelectElement>('.epages__edit select')!;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['일반', '메뉴페이지', '후기페이지']);
  });

  it('설정에서 메뉴페이지로 바꾸면 채우고 토스트', async () => {
    useStore([menuPage()]);
    await mount(h(PagesDialog, { onClose: () => {} }));
    await click($$<HTMLButtonElement>('button[aria-label="이름 · 주소 · 검색 설명"]')[0]);
    const sel = root!.querySelector<HTMLSelectElement>('.epages__edit select')!;
    await act(() => {
      sel.value = 'menu';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(pageNow('menu').kind).toBe('menu');
    expect(ed.toast).toHaveBeenCalledWith('이동 박스 글자를 줄 제목으로 채웠어요');
  });

  it('새 페이지(후기페이지) → 페이지 제목 줄 + 후기 목록 줄, 후기 목록 없으면 만든다', async () => {
    useStore([{ ...newPage('home', '', 'Home') }]);
    await mount(h(NewPageDialog, { onClose: () => {} }));
    await typeInto(root!.querySelector<HTMLInputElement>('input')!, 'Review');
    const sel = root!.querySelector<HTMLSelectElement>('select')!;
    await act(() => {
      sel.value = 'review';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await click(button('만들기'));
    const p = store.pages.find((x) => x.slug === 'review')!;
    expect(p.kind).toBe('review');
    expect(p.rows.map((r) => r.cells[0]?.type)).toEqual(['pageTitle', 'reviews']);
    const rl = Object.values(store.lists).find((l) => l.list.kind === 'review')!;
    expect(rl.list.name).toBe('후기');
    expect((p.rows[1].cells[0] as ReviewsBlock).props.source).toMatchObject({ mode: 'auto', listIds: [rl.list.id] });
    expect(store.site.pageOrder.at(-1)).toBe(p.id);
  });

  it('createReviewPage: 후기 목록이 이미 있으면 그것을 쓴다', () => {
    const ls = { ...lists(), rl: { list: newList('rl', 'review', '받은 후기'), items: [] } };
    useStore([{ ...newPage('home', '', 'Home') }], ls);
    const p = store.createReviewPage('Review', 'review');
    expect((p.rows[1].cells[0] as ReviewsBlock).props.source).toMatchObject({ listIds: ['rl'] });
    expect(Object.values(store.lists).filter((l) => l.list.kind === 'review').length).toBe(1);
  });
});

describe('후기 목록 블록 (편집기)', () => {
  const reviewsPage = (): Page => ({ ...newPage('rv', 'review', 'Review'), kind: 'review', rows: [row('r1', newBlock('reviews', ['rl'], 'review'))] });
  const rv: ReviewItem = { ...(newItem('review') as ReviewItem), id: 'rv_1', name: '하나', text: '좋았어요 정말로요', sourceId: 's1' };

  it('후기 목록 블록에는 + 추가 칸이 없다', async () => {
    const ls = { rl: { list: newList('rl', 'review', '후기'), items: [rv] } };
    useStore([reviewsPage()], ls);
    const block = reviewsPage().rows[0].cells[0] as ReviewsBlock;
    root = document.createElement('div');
    document.body.appendChild(root);
    const value = {
      data: { site: store.site, pages: store.pages, lists: store.lists, config: { siteUrl: '', mediaBaseUrl: '', applyUrl: '', turnstileSiteKey: '' } },
      page: store.pages[0],
      base: '',
      mediaBase: '',
      link: { base: '', pages: [] },
      ui: { toast: vi.fn(), openItem: vi.fn(), openReviewForm: vi.fn(), openLightbox: vi.fn(), openApply: vi.fn() },
      edit: makeEditApi(() => {}),
    } as any;
    await act(() => render(h(EdCtx.Provider, { value: ed }, h(SiteContext.Provider, { value }, h(Reviews, { block }))), root!));
    expect(root.querySelectorAll('.rvc').length).toBe(1);
    expect(root.querySelector('.eadd')).toBeNull();
  });

  it('블록 설정의 후기 쓰기 버튼 켜고 끄기', async () => {
    const ls = { rl: { list: newList('rl', 'review', '후기'), items: [] } };
    const page = reviewsPage();
    const block = page.rows[0].cells[0] as ReviewsBlock;
    useStore([page], ls);
    const upd = vi.spyOn(store, 'updateBlock').mockImplementation(() => {});
    await mount(h(BlockPanel, { blockId: block.id, onClose: () => {} }));
    const sw = $$<HTMLButtonElement>('button[role="switch"]').find((b) => b.parentElement!.textContent!.includes("'후기 쓰기' 버튼 보이기"))!;
    expect(sw).toBeTruthy();
    expect(sw.getAttribute('aria-checked')).toBe('true');
    await click(sw);
    const fn = upd.mock.calls.at(-1)![1];
    expect((fn(block) as ReviewsBlock).props.writeButton).toBe(false);
    expect(sw.parentElement!.textContent).toContain('받은 편지함에서 확인하고 공개해야');
    // 후기 목록에는 '항목을 누르면' 고르기가 없다 (상세 창만)
    expect(root!.textContent).not.toContain('항목을 누르면');
  });

  it('후기 블록 설정에는 후기 목록이 쓰지 않는 카테고리 · 필터 막대 칸이 없다 (개수 · 정렬은 있다)', async () => {
    const ls = { rl: { list: newList('rl', 'review', '후기'), items: [] } };
    const page = reviewsPage();
    useStore([page], ls);
    await mount(h(BlockPanel, { blockId: page.rows[0].cells[0]!.id, onClose: () => {} }));
    const text = root!.textContent!;
    for (const gone of ['보여줄 카테고리', '카테고리 고치기', '필터 막대 보이기']) expect(text, gone).not.toContain(gone);
    expect(text).toContain('한 번에 보여줄 개수');
    expect(text).toContain('정렬');
  });
});
