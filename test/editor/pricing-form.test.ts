// @vitest-environment happy-dom
/** 패키지 입력 창 (editor/ItemForm.tsx의 PackageFields·MenuFields): 예시로 시작, 등급 없이 저장 막기, 행 종류 바꾸면 값 비우기 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { ItemForm } from '../../src/editor/ItemForm';
import { EdCtx, type EdUi } from '../../src/editor/ectx';
import { store } from '../../src/editor/store';

const list = { format: 5, id: 'l1', kind: 'package' as const, name: '패키지', categories: [], order: [] };
let root: HTMLElement;
const ed = { toast: vi.fn() } as unknown as EdUi;

beforeEach(async () => {
  store.content = { ...store.content, lists: { l1: { list, items: [] } } };
  root = document.createElement('div');
  document.body.appendChild(root);
  await act(() => render(h(EdCtx.Provider, { value: ed }, h(ItemForm, { listId: 'l1', onClose: () => {} })), root));
});
afterEach(async () => {
  await act(() => render(null, root));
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

describe('패키지 입력 창', () => {
  it('새 패키지 입력 창은 STANDARD·DELUXE·PREMIUM 등급 칸 3개로 시작한다', () => {
    expect($$<HTMLInputElement>('.epcol__name input').map((i) => i.value)).toEqual(['STANDARD', 'DELUXE', 'PREMIUM']);
  });

  it('새 패키지에는 시작 가격 칸이 없고, 등급 카드에 작은 글씨·추천 칸이 있다', () => {
    expect(root.textContent).not.toContain('시작 가격 표기');
    const card = root.querySelector('.epcol')!;
    expect($$<HTMLInputElement>('input', card).some((i) => i.placeholder === '가격 아래 작은 글씨 (예: VAT 별도)')).toBe(true);
    expect(card.textContent).toContain('추천 표시');
  });

  it('저장하면 등급·행·버튼 글자가 패키지 항목으로 들어간다', async () => {
    const add = vi.spyOn(store, 'addItem').mockImplementation(() => {});
    await typeInto(root.querySelector<HTMLInputElement>('.epk__name input')!, '데뷔');
    await typeInto($$<HTMLInputElement>('.epcol input').find((i) => i.placeholder.startsWith('가격 ('))!, '22,000원');
    await click(button('저장'));
    expect(add).toHaveBeenCalledTimes(1);
    const item = add.mock.calls[0][1] as any;
    expect(item.kind).toBe('package');
    expect(item.tiers[0].price).toBe('22,000원');
    expect(item.rows).toHaveLength(3);
    expect(item.buttonLabel).toBe('구매하기');
    expect('priceFrom' in item).toBe(false);
  });

  it('등급을 모두 빼고 저장하면 등급을 하나 이상 넣어 달라고 한다', async () => {
    const add = vi.spyOn(store, 'addItem').mockImplementation(() => {});
    await typeInto(root.querySelector<HTMLInputElement>('.epk__name input')!, '배너 디자인');
    for (let i = 0; i < 3; i++) await click(root.querySelector('button[aria-label="등급 빼기"]')!);
    expect($$('.epcol')).toHaveLength(0);
    await click(button('저장'));
    expect(root.querySelector('.ebad')?.textContent).toBe('등급을 하나 이상 넣어 주세요');
    expect(add).not.toHaveBeenCalled();
  });

  it('이름이 빈 등급이 있으면 저장하지 않고 등급 이름을 적어 달라고 한다', async () => {
    const add = vi.spyOn(store, 'addItem').mockImplementation(() => {});
    await typeInto(root.querySelector<HTMLInputElement>('.epk__name input')!, '배너 디자인');
    await typeInto($$<HTMLInputElement>('.epcol__name input')[1], '  ');
    await click(button('저장'));
    expect(root.querySelector('.ebad')?.textContent).toBe('등급 이름을 모두 적어 주세요');
    expect(add).not.toHaveBeenCalled();
  });

  it('등급을 빼면 누른 버튼도 그 등급과 함께 사라진다 (포커스가 옆 등급 빼기 버튼에 남지 않음)', async () => {
    const btn = root.querySelector<HTMLButtonElement>('button[aria-label="등급 빼기"]')!;
    await click(btn);
    expect($$<HTMLInputElement>('.epcol__name input').map((i) => i.value)).toEqual(['DELUXE', 'PREMIUM']);
    expect(btn.isConnected).toBe(false);
  });

  it('등급을 오른쪽으로 옮기면 누른 버튼이 그 등급과 함께 옮겨 간다', async () => {
    const btn = root.querySelector<HTMLButtonElement>('button[aria-label="오른쪽으로"]')!;
    await click(btn);
    expect($$<HTMLInputElement>('.epcol__name input').map((i) => i.value)).toEqual(['DELUXE', 'STANDARD', 'PREMIUM']);
    expect(btn.closest('.epcol')!.querySelector<HTMLInputElement>('.epcol__name input')!.value).toBe('STANDARD');
  });

  it('행을 빼면 누른 버튼도 그 행과 함께 사라진다', async () => {
    const btn = root.querySelector<HTMLButtonElement>('button[aria-label="행 빼기"]')!;
    await click(btn);
    expect(btn.isConnected).toBe(false);
  });

  it('행 종류를 글자에서 ✓/—로 바꾸면 그 행 값이 비워진다', async () => {
    const row = () => $$<HTMLElement>('.eprow').find((r) => r.querySelector<HTMLInputElement>('.eprow__label input')?.value === '작업일')!;
    await typeInto(row().querySelector('textarea')!, '2일');
    expect(row().querySelector('textarea')!.value).toBe('2일');
    await click(button('✓/—', row()));
    expect(row().querySelector('textarea')).toBeNull();
    expect($$<HTMLInputElement>('input[type="checkbox"]', row()).every((c) => !c.checked)).toBe(true);
    await click(button('글자', row()));
    expect($$<HTMLTextAreaElement>('textarea', row()).map((t) => t.value)).toEqual(['', '', '']);
  });
});
