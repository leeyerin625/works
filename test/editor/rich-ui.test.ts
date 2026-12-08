// @vitest-environment happy-dom
/**
 * 서식 편집기 UI 연기 시험 (DOM). 브라우저 손 확인으로만 잡혔던 결함이 다시 생기지 않게 막는다:
 * 빨리 칠 때 글자가 사라짐, 되돌리기가 다른 블록 글을 데려옴, 페이지 위 편집의 초점·저장·끝내기, '직접 고르기' 색 창이 첫 움직임에 닫힘.
 * 글자 넣기는 브라우저가 글을 칠 때 ProseMirror가 만드는 것과 같은 insertText 변경으로 흉내 낸다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { h, render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { lineToPM, pmToLine } from '../../src/editor/rich/convert';
import { lineExtensions } from '../../src/editor/rich/extensions';
import { RichBox } from '../../src/editor/rich/RichBox';
import { RichInline } from '../../src/editor/rich/RichInline';
import { Toolbar } from '../../src/editor/rich/Toolbar';
import { plainLine } from '../../src/shared/rich';
import type { RichLine } from '../../src/shared/types';

const line = (t: string): RichLine => ({ c: [{ t }] });
/** Tiptap은 편집 칸(.ProseMirror)에 자기 Editor를 달아 둔다 */
const editorIn = (scope: ParentNode): Editor => (scope.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
/** 글 끝에 글자를 친다 */
const type = (e: Editor, text: string) => e.view.dispatch(e.state.tr.insertText(text, e.state.doc.content.size - 1));
/** Preact가 미뤄 둔 다시 그리기만 돌린다 (useEffect는 그리기 뒤 프레임까지 미뤄져 아직 돌지 않는다) */
const rerenderOnly = () => Promise.resolve();
/** 한 박자 늦춘 일(setTimeout)까지 끝내고 다시 그린다 */
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 10)));

let root: HTMLElement;
beforeEach(() => {
  root = document.createElement('div');
  document.body.appendChild(root);
});
afterEach(async () => {
  await act(() => render(null, root));
  document.body.innerHTML = '';
});

describe('RichBox', () => {
  /** 블록 설정 패널처럼, 받은 값을 바로 자기 상태에 넣어 다시 그리는 부모 */
  function Panel({ initial, onChange }: { initial: RichLine; onChange: (v: RichLine) => void }) {
    const [v, setV] = useState(initial);
    return h(RichBox, {
      kind: 'line',
      value: v,
      onChange: (x: RichLine) => {
        setV(x);
        onChange(x);
      },
    });
  }

  it('글자를 치면 onChange가 새 값으로 불리고, 다시 그리는 사이에 빨리 쳐도 앞 글자가 사라지지 않는다', async () => {
    const onChange = vi.fn();
    await act(() => render(h(Panel, { initial: line('가'), onChange }), root));
    const e = editorIn(root);
    type(e, 'a');
    await rerenderOnly();
    type(e, 'b');
    await rerenderOnly();
    type(e, 'c');
    await act(async () => {});
    expect(plainLine(onChange.mock.lastCall?.[0])).toBe('가abc');
    expect(e.state.doc.textContent).toBe('가abc');
  });

  it('바깥에서 value가 바뀌면 그 글로 맞추고 onChange는 부르지 않는다', async () => {
    const onChange = vi.fn();
    await act(() => render(h(RichBox, { kind: 'line', value: line('처음 글'), onChange }), root));
    // 저장된 글의 키 순서가 편집기가 내는 순서(t, m)와 달라도 바뀐 것으로 치지 않는다
    const outside = { c: [{ m: { b: 1 }, t: '바깥에서 고친 글' }] } as RichLine;
    await act(() => render(h(RichBox, { kind: 'line', value: outside, onChange }), root));
    expect(editorIn(root).state.doc.textContent).toBe('바깥에서 고친 글');
    expect(editorIn(root).isActive('bold')).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('바깥 값으로 바꾼 뒤 되돌리기를 해도 바꾸기 전 글(다른 블록의 글)로 돌아가지 않는다', async () => {
    const onChange = vi.fn();
    await act(() => render(h(RichBox, { kind: 'line', value: line('A블록'), onChange }), root));
    const e = editorIn(root);
    type(e, '!');
    // 패널이 다른 블록으로 바뀜
    await act(() => render(h(RichBox, { kind: 'line', value: line('B블록'), onChange }), root));
    onChange.mockClear();
    type(e, 'x');
    await act(() => {
      for (let i = 0; i < 5; i++) e.commands.undo();
    });
    expect(e.state.doc.textContent).toBe('B블록');
    expect(onChange.mock.calls.map(([v]) => plainLine(v))).toEqual(['B블록x', 'B블록']);
  });
});

describe('RichInline', () => {
  /** 페이지 위 글을 눌러 편집을 시작하고, 글 끝에 '!'를 친다 */
  async function startEditing() {
    const onChange = vi.fn();
    await act(() => render(h(RichInline, { value: line('제목'), onChange, as: 'h2' }), root));
    await act(() => (root.querySelector('.etext') as HTMLElement).click());
    await settle(); // autofocus
    const e = editorIn(root);
    type(e, '!');
    return { e, onChange };
  }
  const editing = () => root.querySelector('.rt-edit') !== null;
  const bar = () => document.querySelector<HTMLElement>('.rt-bar');

  it("막대 안('직접 고르기' 색 칸)으로 초점이 옮겨 가도 편집이 이어진다", async () => {
    const { e, onChange } = await startEditing();
    expect(e.isFocused).toBe(true);
    await act(() => bar()!.querySelector<HTMLButtonElement>('button[title="글자 색"]')!.click());
    await act(() => bar()!.querySelector<HTMLInputElement>('.ertb__custom input')!.focus());
    expect(e.isFocused).toBe(false);
    await settle();
    expect(editing()).toBe(true);
    expect(bar()).not.toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('바깥을 누르면 저장하고 끝나며, 막대가 body에 남지 않는다', async () => {
    const { onChange } = await startEditing();
    expect(bar()).not.toBeNull();
    await act(() => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(plainLine(onChange.mock.lastCall?.[0])).toBe('제목!');
    expect(editing()).toBe(false);
    expect(bar()).toBeNull();
  });

  it('Esc를 누르면 저장하지 않고 끝나며, 막대가 body에 남지 않는다', async () => {
    const { e, onChange } = await startEditing();
    await act(() => {
      e.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await settle();
    expect(onChange).not.toHaveBeenCalled();
    expect(editing()).toBe(false);
    expect(root.textContent).toBe('제목');
    expect(bar()).toBeNull();
  });
});

describe('Toolbar 직접 고르기 색', () => {
  it('색 창을 움직이는 동안(input)은 팝오버가 열려 있고, 고르면(change) 색이 들어가며 닫힌다', async () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const e = new Editor({ element: { mount }, extensions: lineExtensions({ onEnter: () => {} }), content: lineToPM(line('색 바꿀 글')) });
    e.commands.selectAll();
    await act(() => render(h(Toolbar, { editor: e, mode: 'line' }), root));
    await act(() => root.querySelector<HTMLButtonElement>('button[title="글자 색"]')!.click());
    const pick = () => root.querySelector<HTMLInputElement>('.ertb__custom input');
    expect(pick()).not.toBeNull();

    await act(() => {
      pick()!.value = '#ff8a8a';
      pick()!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(pick()).not.toBeNull();
    expect(pmToLine(e.getJSON()).c).toEqual([{ t: '색 바꿀 글' }]);

    await act(() => {
      pick()!.value = '#FF8A8A';
      pick()!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(pick()).toBeNull();
    expect(root.querySelector('.ertb__pop')).toBeNull();
    expect(pmToLine(e.getJSON()).c).toEqual([{ t: '색 바꿀 글', m: { color: '#ff8a8a' } }]);
    e.destroy();
  });
});
