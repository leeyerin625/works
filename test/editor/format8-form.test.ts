// @vitest-environment happy-dom
/** 형식 8 편집기: 등급마다 신청서 작성란 · 작품에서 샘플로 보일 메뉴 고르기 · 목록 이름 바꾸기 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { ItemForm } from '../../src/editor/ItemForm';
import { EdCtx, type EdUi } from '../../src/editor/ectx';
import { store } from '../../src/editor/store';
import { newBlock, newItem } from '../../src/shared/defaults';
import { lineFromText, plainLine } from '../../src/shared/rich';
import type { Block, List, PackageItem, Page } from '../../src/shared/types';

const pkgList: List = { format: 8, id: 'l1', kind: 'package', name: '방송영상', categories: [], order: [] };
const workList: List = { format: 8, id: 'w', kind: 'work', name: '디자인', categories: [], order: [], thumbRatio: '4:3' };
const menu: PackageItem = { ...(newItem('package') as PackageItem), id: 'k1', name: '방송영상 패키지' };

let root: HTMLElement;
const ed = { toast: vi.fn(), confirm: vi.fn(async () => true) } as unknown as EdUi;
const open = async (listId: string) => {
  root = document.createElement('div');
  document.body.appendChild(root);
  await act(() => render(h(EdCtx.Provider, { value: ed }, h(ItemForm, { listId, onClose: () => {} })), root));
};
afterEach(async () => {
  if (root) await act(() => render(null, root));
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const $$ = <T extends Element>(sel: string, scope: ParentNode = root) => [...scope.querySelectorAll<T>(sel)];
const button = (text: string, scope: ParentNode = root) => $$<HTMLButtonElement>('button', scope).find((b) => b.textContent?.trim() === text)!;
const typeInto = async (el: HTMLInputElement | HTMLTextAreaElement, v: string) =>
  act(() => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const click = (el: Element) => act(() => (el as HTMLElement).click());

describe('등급마다 신청서 작성란', () => {
  it('등급 칩을 골라 그 등급의 질문만 고치고, 저장하면 등급마다 따로 들어간다', async () => {
    store.content = { ...store.content, pages: [], lists: { l1: { list: pkgList, items: [] } } };
    await open('l1');
    const add = vi.spyOn(store, 'addItem').mockImplementation(() => {});
    const tabs = $$<HTMLButtonElement>('.eaf__tiers [role=tab]');
    expect(tabs.map((t) => t.firstChild?.textContent)).toEqual(['STANDARD', 'DELUXE', 'PREMIUM']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');

    await click(tabs[1]);
    expect(root.querySelector('.eaf__now')!.textContent).toContain("'DELUXE' 등급");
    await click(button('질문 칸 추가'));
    const labels = $$<HTMLInputElement>('.eaq__label input');
    await typeInto(labels[labels.length - 1], '원하는 영상 길이');

    await typeInto(root.querySelector<HTMLInputElement>('.epk__name input')!, '방송영상');
    await click(button('저장'));
    const item = add.mock.calls[0][1] as PackageItem;
    expect(item.tiers.map((t) => t.form!.questions.length)).toEqual([2, 3, 2]);
    expect(item.tiers[1].form!.questions[2].label).toBe('원하는 영상 길이');
  });

  it("'모든 등급에 같게'는 지금 등급의 작성란을 다른 등급에 복사한다", async () => {
    store.content = { ...store.content, pages: [], lists: { l1: { list: pkgList, items: [] } } };
    await open('l1');
    const add = vi.spyOn(store, 'addItem').mockImplementation(() => {});
    await click(button('질문 칸 추가'));
    const labels = $$<HTMLInputElement>('.eaq__label input');
    await typeInto(labels[labels.length - 1], '마감일');
    await click(button('모든 등급에 같게'));
    await typeInto(root.querySelector<HTMLInputElement>('.epk__name input')!, '방송영상');
    await click(button('저장'));
    const item = add.mock.calls[0][1] as PackageItem;
    expect(item.tiers.map((t) => t.form!.questions.map((q) => q.label).at(-1))).toEqual(['마감일', '마감일', '마감일']);
  });
});

describe('작품: 샘플로 보일 메뉴', () => {
  it('메뉴 칩을 켜고 저장하면 작품에 메뉴가 들어간다', async () => {
    store.content = { ...store.content, pages: [], lists: { l1: { list: pkgList, items: [menu] }, w: { list: workList, items: [] } } };
    await open('w');
    const add = vi.spyOn(store, 'addItem').mockImplementation(() => {});
    const chip = $$<HTMLButtonElement>('.emenus .echip')[0];
    // 목록 이름과 패키지 이름이 다르면 목록 이름을 작게 함께 보인다
    expect(chip.textContent).toBe('방송영상 패키지방송영상');
    await click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    await typeInto($$<HTMLInputElement>('input').find((i) => i.placeholder.startsWith('예: 카페'))!, '데뷔 방송 오프닝');
    await click(button('저장'));
    expect(add.mock.calls[0][1]).toMatchObject({ kind: 'work', menus: [{ listId: 'l1', itemId: 'k1' }] });
  });
});

describe('목록 이름 바꾸기', () => {
  const block = (id: string, title: string): Block => {
    const b = newBlock('pricing', ['l1'], 'package');
    return { ...b, id, head: { ...b.head, title: lineFromText(title) } } as Block;
  };
  const page: Page = {
    format: 8,
    id: 'menu',
    slug: 'menu',
    title: 'Menu',
    kind: 'basic',
    showInMenu: true,
    seo: {},
    rows: [{ id: 'r1', layout: '1-1', cells: [block('b1', '방송영상'), block('b2', '방송 메뉴판')] }],
    shelf: [],
  };

  it('목록 이름과 제목이 같던 블록은 제목도 바꾸고, 다르게 고친 제목은 그대로 둔다', () => {
    store.content = { ...store.content, pages: [page], lists: { l1: { list: pkgList, items: [menu] } } };
    const write = vi.spyOn(store, 'writeMany').mockImplementation(() => {});
    expect(store.renameList('l1', '  방송 영상 메뉴 ')).toBe(1);
    const entries = Object.fromEntries(write.mock.calls[0][0]) as Record<string, any>;
    expect(entries['lists/l1/list.json'].name).toBe('방송 영상 메뉴');
    const cells = (entries['pages/menu.json'] as Page).rows[0].cells;
    expect(plainLine(cells[0]!.head.title)).toBe('방송 영상 메뉴');
    expect(plainLine(cells[1]!.head.title)).toBe('방송 메뉴판');
  });

  it('빈 이름이나 같은 이름이면 아무것도 쓰지 않는다', () => {
    store.content = { ...store.content, pages: [page], lists: { l1: { list: pkgList, items: [menu] } } };
    const write = vi.spyOn(store, 'writeMany').mockImplementation(() => {});
    expect(store.renameList('l1', '   ')).toBe(0);
    expect(store.renameList('l1', '방송영상')).toBe(0);
    expect(write).not.toHaveBeenCalled();
  });
});
