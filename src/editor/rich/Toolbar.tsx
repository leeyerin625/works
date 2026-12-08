/**
 * 서식 막대. 단추를 눌러도 편집 칸의 초점·선택이 그대로 있게 mousedown을 막는다
 * (링크 입력칸·색 고르기처럼 초점이 필요한 칸만 예외).
 */
import type { Editor } from '@tiptap/core';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { COLOR_LABEL, COLOR_TOKENS, FONT_IDS, FONTS, PALETTE, SIZE_LABEL, SIZE_STEPS, cleanHref } from '../../shared/rich';
import type { FontId, SizeStep } from '../../shared/types';
import { HrefInput } from '../fields';

type Pop = null | 'font' | 'size' | 'color' | 'link';

function TB({ on, title, onClick, disabled, children, class: cls = '' }: { on?: boolean; title: string; onClick: () => void; disabled?: boolean; children: ComponentChildren; class?: string }) {
  return (
    <button type="button" class={`ertb__b${on ? ' ertb__b--on' : ''} ${cls}`} title={title} aria-label={title} aria-pressed={on} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

function AlignIcon({ a }: { a: 'left' | 'center' | 'right' }) {
  const rows = { left: [[2, 14], [2, 10], [2, 12]], center: [[2, 14], [4, 12], [3, 13]], right: [[2, 14], [6, 14], [4, 14]] }[a];
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {rows.map(([x1, x2], i) => (
        <line x1={x1} x2={x2} y1={4 + i * 4} y2={4 + i * 4} stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      ))}
    </svg>
  );
}

const swatch = (c: string) => (c.startsWith('#') ? c : `var(--${c})`);

/**
 * 팝오버를 연 뒤 창이나 잘리는 부모(패널처럼 overflow가 있는 상자) 오른쪽을 넘으면 왼쪽으로 당기고, 그래도 넓으면 폭을 줄인다.
 * (막대가 줄바꿈된 패널, 오른쪽 단 글 위의 막대)
 */
function fitPop(el: HTMLElement | null) {
  if (!el) return;
  let left = 0;
  let right = window.innerWidth;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (getComputedStyle(p).overflowX === 'visible') continue;
    const r = p.getBoundingClientRect();
    left = Math.max(left, r.left);
    right = Math.min(right, r.right);
    break;
  }
  const room = right - left - 16;
  if (el.offsetWidth > room) el.style.width = `${Math.max(160, room)}px`;
  const r = el.getBoundingClientRect();
  const over = r.right - (right - 8);
  if (over > 0) el.style.left = `${-Math.max(0, Math.min(over, r.left - (left + 8)))}px`;
}

export function Toolbar({ editor, mode, onImage, busy }: { editor: Editor; mode: 'line' | 'doc'; onImage?: () => void; busy?: boolean }) {
  const [, force] = useState(0);
  const [pop, setPop] = useState<Pop>(null);
  const [href, setHref] = useState('');
  useEffect(() => {
    const f = () => force((n) => n + 1);
    editor.on('transaction', f);
    return () => {
      editor.off('transaction', f);
    };
  }, [editor]);

  const st = editor.getAttributes('textStyle') as { color?: string | null; font?: FontId | null; size?: SizeStep | null };
  const run = () => editor.chain().focus();
  const style = (attrs: Record<string, string | null>) => {
    run().setMark('textStyle', attrs).removeEmptyTextStyle().run();
    setPop(null);
  };
  const toggle = (p: Exclude<Pop, null>) => {
    if (p === 'link') setHref((editor.getAttributes('link').href as string | undefined) ?? '');
    setPop((cur) => (cur === p ? null : p));
  };
  const align = (a: 'left' | 'center' | 'right') => (a === 'left' ? !editor.isActive({ textAlign: 'center' }) && !editor.isActive({ textAlign: 'right' }) : editor.isActive({ textAlign: a }));
  const canLink = !editor.state.selection.empty || editor.isActive('link');
  const hrefOk = cleanHref(href) !== null && !/^page:(#|$)/.test(href);

  return (
    <div
      class={`ertb ertb--${mode}`}
      role="toolbar"
      aria-label="글자 서식"
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest('input, select, textarea')) e.preventDefault();
      }}
    >
      <div class="ertb__g">
        <div class="ertb__dd">
          <TB title="글꼴" on={pop === 'font'} onClick={() => toggle('font')} class="ertb__b--wide">
            <span class={st.font ? `rt-f-${st.font}` : ''}>{st.font ? FONTS[st.font].label : '기본 글꼴'}</span>
            <Icon name="chevronDown" size={14} stroke={2} />
          </TB>
          {pop === 'font' && (
            <div ref={fitPop} class="ertb__pop ertb__list">
              <button type="button" class={!st.font ? 'on' : ''} onClick={() => style({ font: null })}>
                기본 (Pretendard)
              </button>
              {FONT_IDS.map((f) => (
                <button type="button" class={`rt-f-${f}${st.font === f ? ' on' : ''}`} onClick={() => style({ font: f })}>
                  {FONTS[f].label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div class="ertb__dd">
          <TB title="글자 크기" on={pop === 'size'} onClick={() => toggle('size')} class="ertb__b--wide">
            <span>{st.size ? SIZE_LABEL[st.size] : '보통'}</span>
            <Icon name="chevronDown" size={14} stroke={2} />
          </TB>
          {pop === 'size' && (
            <div ref={fitPop} class="ertb__pop ertb__list">
              {(['xs', 's'] as SizeStep[]).map((s) => (
                <button type="button" class={st.size === s ? 'on' : ''} onClick={() => style({ size: s })}>
                  {SIZE_LABEL[s]}
                </button>
              ))}
              <button type="button" class={!st.size ? 'on' : ''} onClick={() => style({ size: null })}>
                보통
              </button>
              {SIZE_STEPS.filter((s) => s !== 'xs' && s !== 's').map((s) => (
                <button type="button" class={st.size === s ? 'on' : ''} onClick={() => style({ size: s })}>
                  {SIZE_LABEL[s]}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div class="ertb__g">
        <TB title="굵게 (Ctrl+B)" on={editor.isActive('bold')} onClick={() => run().toggleBold().run()}>
          <b>B</b>
        </TB>
        <TB title="기울임 (Ctrl+I)" on={editor.isActive('italic')} onClick={() => run().toggleItalic().run()}>
          <i>I</i>
        </TB>
        <TB title="밑줄 (Ctrl+U)" on={editor.isActive('underline')} onClick={() => run().toggleUnderline().run()}>
          <u>U</u>
        </TB>
        <TB title="취소선 (Ctrl+Shift+S)" on={editor.isActive('strike')} onClick={() => run().toggleStrike().run()}>
          <s>S</s>
        </TB>
        <TB title="강조 — 연하늘 굵게" on={editor.isActive('hl')} onClick={() => run().toggleMark('hl').run()} class="ertb__b--wide">
          <span class="ertb__hl">✦ 강조</span>
        </TB>
      </div>
      <div class="ertb__g">
        <div class="ertb__dd">
          <TB title="글자 색" on={pop === 'color'} onClick={() => toggle('color')}>
            <span class="ertb__sw" style={{ background: st.color ? swatch(st.color) : 'transparent' }} />
          </TB>
          {pop === 'color' && (
            <div ref={fitPop} class="ertb__pop ertb__colors">
              <div class="ertb__sws">
                {[...COLOR_TOKENS, ...PALETTE].map((c) => (
                  <button
                    type="button"
                    class={`ertb__sw ertb__sw--b${st.color === c ? ' on' : ''}`}
                    style={{ background: swatch(c) }}
                    title={c.startsWith('#') ? c : COLOR_LABEL[c as keyof typeof COLOR_LABEL]}
                    aria-label={c.startsWith('#') ? c : COLOR_LABEL[c as keyof typeof COLOR_LABEL]}
                    onClick={() => style({ color: c })}
                  />
                ))}
              </div>
              <label class="ertb__custom">
                <input
                  type="color"
                  value={st.color?.startsWith('#') ? st.color : '#ffffff'}
                  onChange={(e) => style({ color: (e.currentTarget as HTMLInputElement).value.toLowerCase() })}
                />
                직접 고르기
              </label>
              <button type="button" class="ertb__none" onClick={() => style({ color: null })}>
                색 없애기
              </button>
            </div>
          )}
        </div>
        <div class="ertb__dd">
          <TB title="링크" on={pop === 'link' || editor.isActive('link')} disabled={!canLink} onClick={() => toggle('link')}>
            <Icon name="link" size={15} stroke={2} />
          </TB>
          {pop === 'link' && (
            <div ref={fitPop} class="ertb__pop ertb__link">
              <HrefInput value={href} onChange={setHref} />
              <div class="ertb__row">
                <button
                  type="button"
                  class="ertb__ok"
                  disabled={!hrefOk}
                  onClick={() => {
                    run().extendMarkRange('link').setLink({ href: href.trim() }).run();
                    setPop(null);
                  }}
                >
                  적용
                </button>
                {editor.isActive('link') && (
                  <button
                    type="button"
                    class="ertb__none"
                    onClick={() => {
                      run().extendMarkRange('link').unsetLink().run();
                      setPop(null);
                    }}
                  >
                    링크 없애기
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      <div class="ertb__g">
        {(['left', 'center', 'right'] as const).map((a) => (
          <TB title={a === 'left' ? '왼쪽 정렬' : a === 'center' ? '가운데 정렬' : '오른쪽 정렬'} on={align(a)} onClick={() => run().setTextAlign(a).run()}>
            <AlignIcon a={a} />
          </TB>
        ))}
      </div>
      {mode === 'doc' && (
        <div class="ertb__g">
          <TB title="소제목" on={editor.isActive('heading')} onClick={() => run().toggleHeading({ level: 3 }).run()} class="ertb__b--wide">
            소제목
          </TB>
          <TB title="점 목록" on={editor.isActive('bulletList')} onClick={() => run().toggleBulletList().run()} class="ertb__b--wide">
            • 목록
          </TB>
          <TB title="번호 목록" on={editor.isActive('orderedList')} onClick={() => run().toggleOrderedList().run()} class="ertb__b--wide">
            1. 목록
          </TB>
          {onImage && (
            <TB title="이미지 넣기" onClick={onImage} disabled={busy} class="ertb__b--wide">
              <Icon name="image" size={15} stroke={2} /> {busy ? '올리는 중…' : '이미지'}
            </TB>
          )}
        </div>
      )}
      <div class="ertb__g">
        <TB title="서식 지우기" onClick={() => run().unsetAllMarks().unsetTextAlign().run()} class="ertb__b--wide">
          서식 지우기
        </TB>
      </div>
    </div>
  );
}
