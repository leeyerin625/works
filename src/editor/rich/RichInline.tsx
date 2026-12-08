/**
 * 페이지 위에서 바로 고치는 서식 글 (EditApi.RichEdit). components/ui.tsx의 Txt와 같은 몸짓:
 *   누르면 그 자리에서 편집, 막대는 글 위에 떠 있다.
 *   Enter·바깥 누르기 = 저장하고 끝, Shift+Enter = 줄바꿈, Esc = 편집 전으로.
 *   막대 안(글꼴 목록·색 고르기·링크 칸)으로 초점이 옮겨 가도 편집은 이어진다.
 */
import './rich.css';
import { Editor } from '@tiptap/core';
import { render, type ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { RichEditProps } from '../../app/ctx';
import { RichSpans } from '../../components/richtext';
import { isEmptyLine } from '../../shared/rich';
import { lineToPM, pmToLine } from './convert';
import { lineExtensions } from './extensions';
import { Toolbar } from './Toolbar';

/** 편집 막대(56px) 아래로만 막대를 띄운다 */
const TOP_LIMIT = 64;

/**
 * body 바로 아래에 따로 그린다 (블록의 overflow·transform에 막대가 잘리지 않게).
 * preact/compat의 createPortal은 쓰지 않는다: compat은 불러오기만 해도 화면 전체의 onChange를 input 이벤트로,
 * onBlur를 focusout으로 바꿔서 '직접 고르기' 색 창이 처음 움직이자마자 닫힌다. 막대 안은 context를 쓰지 않는다.
 */
function BodyLayer({ children }: { children: ComponentChildren }) {
  const [root] = useState(() => document.createElement('div'));
  useLayoutEffect(() => {
    document.body.appendChild(root);
    return () => {
      render(null, root);
      root.remove();
    };
  }, []);
  useLayoutEffect(() => {
    render(<>{children}</>, root);
  });
  return null;
}

export function RichInline({ value, onChange, as, class: cls, placeholder }: RichEditProps) {
  const tag = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const Tag = as as any;

  useEffect(() => {
    if (!editing) return;
    const el = tag.current!;
    const host = document.createElement('div');
    host.className = 'rt-edit__host';
    el.appendChild(host);
    const start = JSON.stringify(value);
    let done = false;

    const place = () => {
      const r = el.getBoundingClientRect();
      const b = bar.current;
      const h = b?.offsetHeight ?? 44;
      const w = b?.offsetWidth ?? 600;
      const top = r.top - h - 8 < TOP_LIMIT ? r.bottom + 8 : r.top - h - 8;
      setPos({ top, left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) });
    };
    const cleanup = () => {
      document.removeEventListener('mousedown', outside, true);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      e.destroy();
      host.remove();
    };
    // 편집기 이벤트 처리 도중에 없애지 않게 한 박자 늦춘다
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      setTimeout(() => {
        const next = pmToLine(e.getJSON());
        cleanup();
        setEditor(null);
        setPos(null);
        setEditing(false);
        if (save && JSON.stringify(next) !== start) onChange(next);
      }, 0);
    };
    const outside = (ev: MouseEvent) => {
      const t = ev.target as Node;
      if (el.contains(t) || bar.current?.contains(t)) return;
      finish(true);
    };

    const e = new Editor({
      element: { mount: host },
      extensions: lineExtensions({ placeholder, onEnter: () => finish(true) }),
      content: lineToPM(value),
      autofocus: 'end',
      editorProps: {
        handleKeyDown: (_view, ev) => {
          if (ev.key !== 'Escape') return false;
          finish(false);
          return true;
        },
      },
      onBlur: ({ event }) => {
        const to = (event as FocusEvent).relatedTarget as Node | null;
        if (to && bar.current?.contains(to)) return;
        finish(true);
      },
    });
    e.on('transaction', place);
    document.addEventListener('mousedown', outside, true);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    setEditor(e);
    requestAnimationFrame(place);
    return () => {
      if (done) return;
      done = true;
      cleanup();
    };
  }, [editing]);

  if (editing)
    return (
      <>
        <Tag
          ref={tag}
          class={`${cls ?? ''} etext etext--on rt-edit`}
          onClick={(ev: MouseEvent) => ev.stopPropagation()}
          onMouseDown={(ev: MouseEvent) => ev.stopPropagation()}
        />
        {editor && (
          <BodyLayer>
            <div ref={bar} class="rt-bar" style={pos ? { top: `${pos.top}px`, left: `${pos.left}px` } : { visibility: 'hidden' }}>
              <Toolbar editor={editor} mode="line" />
            </div>
          </BodyLayer>
        )}
      </>
    );

  const empty = isEmptyLine(value);
  return (
    <Tag
      ref={tag}
      class={`${cls ?? ''} etext${empty ? ' etext--empty' : ''}${value.a ? ` rt-a-${value.a}` : ''}`}
      title="눌러서 고치기"
      data-placeholder={placeholder}
      onClick={(ev: MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        setEditing(true);
      }}
    >
      {empty ? placeholder ?? '글자 입력' : <RichSpans c={value.c} />}
    </Tag>
  );
}
