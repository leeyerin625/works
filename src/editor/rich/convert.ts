/**
 * 편집기(Tiptap JSON) ↔ 저장 형식(RichLine·RichDoc) 변환. 순수 함수 (Tiptap은 형만 쓴다).
 *
 * Tiptap 쪽 이름 (extensions.ts가 같은 이름으로 확장을 만든다)
 *   노드: doc, paragraph(textAlign), heading(level 3, textAlign), bulletList, orderedList, listItem, hardBreak, text,
 *         image(key, mtype, src, alt, width, height)
 *   마크: bold, italic, underline, strike, hl, link(href), textStyle(color, font, size — 값은 저장 형식의 id 그대로)
 *
 * 편집기 → 저장은 언제나 마지막에 shared/rich.ts의 정리를 지난다.
 */
import type { JSONContent } from '@tiptap/core';
import type { Align, FontId, Marks, RichDoc, RichLine, Span } from '../../shared/types';
import { FONT_IDS, FONTS, sanitizeDoc, sanitizeLine } from '../../shared/rich';
import { ROW_BGS } from '../../shared/rowbg';

// ---------- 저장 형식 → 편집기 ----------

function marksToPM(m: Marks | undefined): JSONContent['marks'] {
  if (!m) return undefined;
  const out: NonNullable<JSONContent['marks']> = [];
  if (m.b) out.push({ type: 'bold' });
  if (m.i) out.push({ type: 'italic' });
  if (m.u) out.push({ type: 'underline' });
  if (m.s) out.push({ type: 'strike' });
  if (m.hl) out.push({ type: 'hl' });
  if (m.href) out.push({ type: 'link', attrs: { href: m.href } });
  if (m.color || m.font || m.size) out.push({ type: 'textStyle', attrs: { color: m.color ?? null, font: m.font ?? null, size: m.size ?? null } });
  return out.length ? out : undefined;
}

function spansToPM(c: Span[]): JSONContent[] {
  return c.map((s) => {
    if ('br' in s) return { type: 'hardBreak' };
    const marks = marksToPM(s.m);
    return marks ? { type: 'text', text: s.t, marks } : { type: 'text', text: s.t };
  });
}

function textblock(type: 'paragraph' | 'heading', c: Span[], a?: Align): JSONContent {
  const node: JSONContent = { type };
  if (type === 'heading') node.attrs = a ? { level: 3, textAlign: a } : { level: 3 };
  else if (a) node.attrs = { textAlign: a };
  if (c.length) node.content = spansToPM(c);
  return node;
}

export function lineToPM(l: RichLine): JSONContent {
  return { type: 'doc', content: [textblock('paragraph', l.c, l.a)] };
}

export function docToPM(d: RichDoc): JSONContent {
  const content: JSONContent[] = d.blocks.map((b) => {
    if ('p' in b) return textblock('paragraph', b.p, b.a);
    if ('h' in b) return textblock('heading', b.h, b.a);
    if ('ul' in b || 'ol' in b) {
      const items = 'ul' in b ? b.ul : b.ol;
      return {
        type: 'ul' in b ? 'bulletList' : 'orderedList',
        content: items.map((c) => ({ type: 'listItem', content: [textblock('paragraph', c)] })),
      };
    }
    const img = b.img;
    return {
      type: 'image',
      attrs: { key: img.key ?? null, mtype: img.type ?? null, src: img.src ?? null, alt: img.alt ?? null, width: img.w ?? null, height: img.h ?? null },
    };
  });
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

// ---------- 편집기 → 저장 형식 ----------

/** 마크 → 저장 형식의 서식 (값은 정리에서 거른다) */
function pmMarks(marks: JSONContent['marks']): Record<string, unknown> | undefined {
  if (!marks?.length) return undefined;
  const m: Record<string, unknown> = {};
  for (const mk of marks) {
    const at = mk.attrs ?? {};
    if (mk.type === 'bold') m.b = 1;
    else if (mk.type === 'italic') m.i = 1;
    else if (mk.type === 'underline') m.u = 1;
    else if (mk.type === 'strike') m.s = 1;
    else if (mk.type === 'hl') m.hl = 1;
    else if (mk.type === 'link') m.href = at.href;
    else if (mk.type === 'textStyle') {
      m.color = at.color;
      m.font = at.font;
      m.size = at.size;
    }
  }
  return m;
}

function inlineSpans(content: JSONContent[] | undefined): unknown[] {
  return (content ?? []).flatMap((n): unknown[] => {
    if (n.type === 'text') return [{ t: n.text ?? '', m: pmMarks(n.marks) }];
    if (n.type === 'hardBreak') return [{ br: 1 }];
    return [];
  });
}

/** 글자를 담는 노드 (문단·소제목)만, 순서대로 */
function textblocks(n: JSONContent): JSONContent[] {
  if (n.type === 'paragraph' || n.type === 'heading') return [n];
  return (n.content ?? []).flatMap(textblocks);
}

/** 문단이 여럿이면 br로 잇고, 정렬은 첫 문단 것 */
export function pmToLine(doc: JSONContent): RichLine {
  const tbs = textblocks(doc);
  const c: unknown[] = [];
  tbs.forEach((tb, i) => {
    if (i) c.push({ br: 1 });
    c.push(...inlineSpans(tb.content));
  });
  return sanitizeLine({ a: tbs[0]?.attrs?.textAlign, c });
}

/** 목록 항목: 안의 문단 여럿은 br로 잇고, 겹친 목록은 바깥 목록 항목 뒤로 펼친다 */
/** 목록을 항목 줄로 펼친다. 저장 형식의 목록에는 이미지가 없어서, 항목 안 이미지는 images에 모아 목록 뒤에 둔다 */
function listItems(list: JSONContent, out: unknown[][], images: JSONContent[]): void {
  for (const li of list.content ?? []) {
    const spans: unknown[] = [];
    const nested: JSONContent[] = [];
    for (const ch of li.content ?? []) {
      if (ch.type === 'bulletList' || ch.type === 'orderedList') nested.push(ch);
      else if (ch.type === 'image') images.push(ch);
      else if (ch.content?.length) {
        if (spans.length) spans.push({ br: 1 });
        spans.push(...inlineSpans(ch.content));
      }
    }
    out.push(spans);
    for (const nl of nested) listItems(nl, out, images);
  }
}

export function pmToDoc(doc: JSONContent): RichDoc {
  const blocks: unknown[] = [];
  const add = (n: JSONContent) => {
    const at = n.attrs ?? {};
    if (n.type === 'paragraph') blocks.push({ p: inlineSpans(n.content), a: at.textAlign });
    else if (n.type === 'heading') blocks.push({ h: inlineSpans(n.content), a: at.textAlign });
    else if (n.type === 'bulletList' || n.type === 'orderedList') {
      const items: unknown[][] = [];
      const images: JSONContent[] = [];
      listItems(n, items, images);
      blocks.push(n.type === 'bulletList' ? { ul: items } : { ol: items });
      images.forEach(add);
    } else if (n.type === 'image')
      blocks.push({ img: { key: at.key, type: at.mtype, src: at.src, alt: at.alt, w: at.width, h: at.height } });
    else (n.content ?? []).forEach(add);
  };
  (doc.content ?? []).forEach(add);
  return sanitizeDoc({ blocks });
}

// ---------- 붙여넣기 도우미 ----------

/** '#rgb', '#rrggbb', 'rgb(r, g, b)' → 소문자 '#rrggbb'. 그 밖(이름 색·투명도 있는 값 등)은 null */
export function cssColorToHex(s: string): string | null {
  const v = (s ?? '').trim().toLowerCase();
  const short = /^#([0-9a-f]{3})$/.exec(v);
  if (short) return `#${[...short[1]].map((c) => c + c).join('')}`;
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  const rgb = /^rgb\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*\)$/.exec(v);
  if (!rgb) return null;
  const n = rgb.slice(1, 4).map(Number);
  if (n.some((x) => x > 255)) return null;
  return `#${n.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** 기본 줄 배경 (남색, shared/rowbg.ts). 어두운 줄에서 읽히는 색만 남긴다 */
const SITE_BG = ROW_BGS.find((p) => p.id === 'navy')!.color;

const luminance = (hex: string) => {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};

/**
 * 바깥에서 붙여넣은 글자색. #rrggbb로 바꿀 수 있고 사이트 바탕에서 읽히는 색(명암비 3:1 이상)만 남긴다.
 * 구글 문서는 모든 글자에 검정을, 크롬은 웹 페이지의 계산된 글자색을 붙여서, 그대로 두면 어두운 사이트에서 글이 안 보인다.
 */
export function pastedColor(s: string): string | null {
  const hex = cssColorToHex(s);
  if (!hex) return null;
  return (luminance(hex) + 0.05) / (luminance(SITE_BG) + 0.05) >= 3 ? hex : null;
}

const firstFamily = (s: string) =>
  (s ?? '')
    .split(',')[0]
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .toLowerCase();

/** CSS font-family의 첫 이름이 목록의 글꼴이면 그 id */
export function fontIdFromFamily(s: string): FontId | null {
  const f = firstFamily(s);
  if (!f) return null;
  return FONT_IDS.find((id) => firstFamily(FONTS[id].family) === f) ?? null;
}
