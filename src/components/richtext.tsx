/**
 * 서식 글 그리기 (형식 3). HTML을 받지 않고, 정해진 서식(shared/types.ts의 Marks)만 태그로 그린다.
 *   겹치는 순서 (바깥 → 안): a > em.hl > strong > em > u > s > span(색·글꼴·크기)
 *   색 이름표·글꼴·크기는 클래스(rt-c-*, rt-f-*, rt-s-*), 직접 고른 색만 style. 정렬은 감싸는 태그의 rt-a-* 클래스.
 */
import type { ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import { RowBgContext, useSite } from '../app/ctx';
import { readableOn, type RowBg } from '../shared/rowbg';
import type { Align, Marks, RichBlock, RichDoc, RichImage, RichLine, Span } from '../shared/types';
import { isEmptyLine } from '../shared/rich';
import { mediaUrl } from '../shared/media';
import { safeUrl } from '../shared/href';
import { A, type TagName } from './ui';

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ') || undefined;
const alignClass = (a?: Align) => (a ? `rt-a-${a}` : '');

function styled(t: string, m: Marks | undefined, bg: RowBg | null): ComponentChildren {
  if (!m) return t;
  let n: ComponentChildren = t;
  // 직접 고른 색은 지금 줄 배경에서 읽히게 맞춘다 (밝은 줄에 옅은 색, 어두운 줄에 짙은 색)
  const custom = m.color?.startsWith('#') ? (bg ? readableOn(m.color, bg) : m.color) : undefined;
  const cls = cx(m.color && !custom && `rt-c-${m.color}`, m.font && `rt-f-${m.font}`, m.size && `rt-s-${m.size}`);
  if (cls || custom) n = <span class={cls} style={custom ? { color: custom } : undefined}>{n}</span>;
  if (m.s) n = <s>{n}</s>;
  if (m.u) n = <u>{n}</u>;
  if (m.i) n = <em>{n}</em>;
  if (m.b) n = <strong>{n}</strong>;
  if (m.hl) n = <em class="hl">{n}</em>;
  // 사이트 기본 a는 보통 글자와 같아서, 서식 링크는 rt-link로 링크처럼 보이게 한다 (main.css의 .rich a와 같은 모양)
  if (m.href) n = <A href={m.href} class="rt-link">{n}</A>;
  return n;
}

/** 감싸는 태그 없이 글자만 */
export function RichSpans({ c }: { c: Span[] }) {
  const bg = useContext(RowBgContext);
  return <>{c.map((s, i) => ('br' in s ? <br key={i} /> : styled(s.t, s.m, bg)))}</>;
}

/** 페이지 글. 빈 글이면 아무것도 그리지 않는다 */
export function RichLineView({ v, as = 'span', class: cls }: { v: RichLine; as?: TagName; class?: string }) {
  if (isEmptyLine(v)) return null;
  const Tag = as as any;
  return (
    <Tag class={cx(cls, alignClass(v.a))}>
      <RichSpans c={v.c} />
    </Tag>
  );
}

/**
 * 고칠 수 있는 서식 글. 방문자 화면에서는 RichLineView, 편집 모드에서 set이 있으면 편집기가 끼워 준 RichEdit
 * (Tiptap은 편집기 쪽에만 있어서 방문자 묶음 파일에 들어가지 않는다).
 */
export function RTxt({
  v,
  set,
  as = 'span',
  class: cls,
  placeholder,
}: {
  v: RichLine;
  set?: ((v: RichLine) => void) | null;
  as?: TagName;
  class?: string;
  placeholder?: string;
}) {
  const { edit } = useSite();
  if (!edit || !set) return <RichLineView v={v} as={as} class={cls} />;
  return <edit.RichEdit value={v} onChange={set} as={as} class={cls} placeholder={placeholder ?? '글자 입력'} />;
}

/** 이미지 주소: 바깥 주소, GIF는 <key>.gif, 아니면 <key>-2400.webp */
export function richImgSrc(mediaBase: string, img: RichImage): string {
  if (img.src) return safeUrl(img.src);
  if (!img.key) return '';
  return mediaUrl(mediaBase, { type: img.type === 'gif' ? 'gif' : 'image', key: img.key, w: img.w ?? 0, h: img.h ?? 0 }, 'full');
}

function Block({ b, mediaBase }: { b: RichBlock; mediaBase: string }) {
  if ('p' in b)
    return (
      <p class={cx(alignClass(b.a))}>
        <RichSpans c={b.p} />
      </p>
    );
  if ('h' in b)
    return (
      <h3 class={cx(alignClass(b.a))}>
        <RichSpans c={b.h} />
      </h3>
    );
  if ('ul' in b || 'ol' in b) {
    const items = 'ul' in b ? b.ul : b.ol;
    const Tag = 'ul' in b ? 'ul' : 'ol';
    return (
      <Tag>
        {items.map((c, i) => (
          <li key={i}>
            <RichSpans c={c} />
          </li>
        ))}
      </Tag>
    );
  }
  const img = b.img;
  return (
    <figure>
      <img src={richImgSrc(mediaBase, img)} alt={img.alt ?? ''} loading="lazy" decoding="async" width={img.w} height={img.h} />
      {img.alt && <figcaption>{img.alt}</figcaption>}
    </figure>
  );
}

/** 항목의 긴 글 */
export function RichDocView({ v }: { v: RichDoc }) {
  const { mediaBase } = useSite();
  return (
    <div class="rich">
      {v.blocks.map((b, i) => (
        <Block key={i} b={b} mediaBase={mediaBase} />
      ))}
    </div>
  );
}
