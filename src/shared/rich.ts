/**
 * 서식 글(RichLine·RichDoc) 도우미.
 * - 정리: 파일에서 읽은 값은 믿지 않는다. 모르는 칸·값은 버린다 (편집기가 쓴 파일도, 손으로 고친 파일도 같은 길).
 * - 옛 글 변환: 형식 2까지의 문자열을 지금 화면이 해석하던 그대로 바꾼다 (ui.tsx의 Inline, rich.tsx의 Rich).
 * - 순수 글자, 빈 글 판단, 쓴 글꼴 모으기.
 */
import type { Align, ColorToken, FontId, Marks, RichBlock, RichDoc, RichImage, RichLine, SizeStep, Span } from './types';

// ---------- 정해진 값 ----------

export const FONT_IDS: readonly FontId[] = ['noto-serif', 'nanum-myeongjo', 'black-han-sans', 'do-hyeon', 'nanum-pen'];

/** label: 편집기에 보일 이름, family: CSS, css2: Google Fonts css2의 family 값 */
export const FONTS: Record<FontId, { label: string; family: string; css2: string }> = {
  'noto-serif': { label: 'Noto Serif KR', family: "'Noto Serif KR', serif", css2: 'Noto+Serif+KR:wght@400;700' },
  'nanum-myeongjo': { label: '나눔명조', family: "'Nanum Myeongjo', serif", css2: 'Nanum+Myeongjo:wght@400;700;800' },
  'black-han-sans': { label: 'Black Han Sans', family: "'Black Han Sans', sans-serif", css2: 'Black+Han+Sans' },
  'do-hyeon': { label: '도현', family: "'Do Hyeon', sans-serif", css2: 'Do+Hyeon' },
  'nanum-pen': { label: '나눔손글씨 펜', family: "'Nanum Pen Script', cursive", css2: 'Nanum+Pen+Script' },
};

export const SIZE_STEPS: readonly SizeStep[] = ['xs', 's', 'l', 'xl', 'xxl'];
export const SIZE_EM: Record<SizeStep, string> = { xs: '0.75em', s: '0.875em', l: '1.25em', xl: '1.5em', xxl: '2em' };
export const SIZE_LABEL: Record<SizeStep, string> = { xs: '아주 작게', s: '작게', l: '크게', xl: '더 크게', xxl: '아주 크게' };

export const COLOR_TOKENS: readonly ColorToken[] = ['t1', 't2', 't3', 'ac'];
export const COLOR_LABEL: Record<ColorToken, string> = { t1: '흰색', t2: '회색', t3: '연회색', ac: '포인트 하늘색' };
/** 고정 팔레트 (어두운 배경에서 읽히는 색) */
export const PALETTE: readonly string[] = ['#ff8a8a', '#ffb86b', '#ffe08a', '#8fe3a8', '#b9a6ff', '#ff9ad5'];

const ALIGNS: readonly Align[] = ['center', 'right'];
const FLAGS = ['b', 'i', 'u', 's', 'hl'] as const;
/** 편집기 '안 쓰는 이미지' 검사(editor/lib/media.ts)가 알아보는 글자와 같다 */
const KEY_RE = /^[A-Za-z0-9/_-]+$/;

export const emptyLine = (): RichLine => ({ c: [] });
export const emptyDoc = (): RichDoc => ({ blocks: [] });

const isObj = (v: unknown): v is Record<string, unknown> => v != null && typeof v === 'object' && !Array.isArray(v);
const scalar = (v: unknown): v is string | number | boolean => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

// ---------- 값 하나씩 정리 ----------

/** 사이트 링크 규칙 (shared/href.ts의 resolveHref·safeUrl과 같은 범위). 맞지 않으면 null */
export function cleanHref(h: unknown): string | null {
  if (typeof h !== 'string') return null;
  const v = h.trim();
  if (!v || /[\s\u0000-\u001f\u007f]/.test(v)) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(v);
  if (scheme && !/^(https?|mailto|tel|page)$/i.test(scheme[1])) return null;
  return v;
}

/** 이름표(t1·t2·t3·ac) 또는 #rrggbb(소문자로). 그 밖은 null */
export function cleanColor(c: unknown): string | null {
  if (typeof c !== 'string') return null;
  if ((COLOR_TOKENS as readonly string[]).includes(c)) return c;
  return /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
}

function cleanAlign(a: unknown): Align | null {
  return (ALIGNS as readonly unknown[]).includes(a) ? (a as Align) : null;
}

/** 키 순서는 언제나 b i u s hl color font size href (이웃 합치기를 JSON 글자로 비교한다) */
export function sanitizeMarks(raw: unknown): Marks | undefined {
  if (!isObj(raw)) return undefined;
  const m: Marks = {};
  for (const k of FLAGS) if (raw[k]) m[k] = 1;
  const color = cleanColor(raw.color);
  if (color) m.color = color;
  if ((FONT_IDS as readonly unknown[]).includes(raw.font)) m.font = raw.font as FontId;
  if ((SIZE_STEPS as readonly unknown[]).includes(raw.size)) m.size = raw.size as SizeStep;
  const href = cleanHref(raw.href);
  if (href) m.href = href;
  return Object.keys(m).length ? m : undefined;
}

/** 빈 글자 버리기, 글자 속 줄바꿈 → br, 서식이 같은 이웃 글자 합치기. 들어온 배열은 바꾸지 않는다 */
export function normSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of spans) {
    if ('br' in s) {
      out.push({ br: 1 });
      continue;
    }
    const key = JSON.stringify(s.m ?? null);
    s.t.replace(/\r\n?/g, '\n')
      .split('\n')
      .forEach((part, i) => {
        if (i > 0) out.push({ br: 1 });
        if (!part) return;
        const prev = out[out.length - 1];
        if (prev && 't' in prev && JSON.stringify(prev.m ?? null) === key) prev.t += part;
        else out.push(s.m ? { t: part, m: s.m } : { t: part });
      });
  }
  return out;
}

function sanitizeSpans(raw: unknown): Span[] {
  if (!Array.isArray(raw)) return [];
  const spans: Span[] = [];
  for (const r of raw) {
    if (!isObj(r)) continue;
    if (r.br) {
      spans.push({ br: 1 });
      continue;
    }
    if (!scalar(r.t)) continue;
    const m = sanitizeMarks(r.m);
    spans.push(m ? { t: String(r.t), m } : { t: String(r.t) });
  }
  return normSpans(spans);
}

const hasText = (c: Span[]) => c.some((s) => 't' in s);

function sanitizeImage(raw: unknown): RichImage | null {
  if (!isObj(raw)) return null;
  const img: RichImage = {};
  const src = typeof raw.src === 'string' ? raw.src.trim() : '';
  if (typeof raw.key === 'string' && KEY_RE.test(raw.key)) {
    img.key = raw.key;
    if (raw.type === 'gif') img.type = 'gif';
  } else if (/^https?:\/\/\S+$/i.test(src)) img.src = src;
  else return null;
  if (scalar(raw.alt) && String(raw.alt) !== '') img.alt = String(raw.alt);
  for (const k of ['w', 'h'] as const) {
    const n = raw[k];
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) img[k] = Math.round(n);
  }
  return img;
}

function sanitizeBlock(raw: unknown): RichBlock | null {
  if (!isObj(raw)) return null;
  if ('p' in raw || 'h' in raw) {
    const isH = !('p' in raw);
    const c = sanitizeSpans(isH ? raw.h : raw.p);
    if (!hasText(c)) return null;
    const a = cleanAlign(raw.a);
    if (isH) return a ? { h: c, a } : { h: c };
    return a ? { p: c, a } : { p: c };
  }
  if ('ul' in raw || 'ol' in raw) {
    const isUl = 'ul' in raw;
    const list = isUl ? raw.ul : raw.ol;
    const items = (Array.isArray(list) ? list : []).map(sanitizeSpans).filter(hasText);
    if (!items.length) return null;
    return isUl ? { ul: items } : { ol: items };
  }
  if ('img' in raw) {
    const img = sanitizeImage(raw.img);
    return img ? { img } : null;
  }
  return null;
}

export function sanitizeLine(raw: unknown): RichLine {
  if (!isObj(raw)) return emptyLine();
  const c = sanitizeSpans(raw.c);
  const a = cleanAlign(raw.a);
  return a ? { a, c } : { c };
}

export function sanitizeDoc(raw: unknown): RichDoc {
  if (!isObj(raw) || !Array.isArray(raw.blocks)) return emptyDoc();
  return { blocks: raw.blocks.map(sanitizeBlock).filter((b): b is RichBlock => b != null) };
}

// ---------- 옛 글 (형식 2까지의 문자열) ----------

/** inline: 지금 Inline처럼 '**x**' = 포인트 강조 / plain: 글자 그대로. 둘 다 '\n' = 줄바꿈 */
export type LegacyMode = 'inline' | 'plain';

export function lineFromLegacy(s: string, mode: LegacyMode): RichLine {
  const text = s ?? '';
  if (mode === 'plain') return { c: normSpans([{ t: text }]) };
  const spans: Span[] = [];
  for (const part of text.split(/(\*\*[^*]+\*\*)/g)) {
    const strong = /^\*\*([^*]+)\*\*$/.exec(part);
    spans.push(strong ? { t: strong[1], m: { hl: 1 } } : { t: part });
  }
  return { c: normSpans(spans) };
}

/** 그냥 글자 → 한 줄 글 */
export const lineFromText = (s: string): RichLine => lineFromLegacy(s, 'plain');

/** 옛 긴 글의 줄 안 서식: '**굵게**', '[글자](주소)' (지금 Rich와 같은 정규식) */
function legacyInline(text: string): Span[] {
  const out: Span[] = [];
  const re = /(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ t: text.slice(last, m.index) });
    if (m[1]) out.push({ t: m[1].slice(2, -2), m: { b: 1 } });
    else {
      const mm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(m[2])!;
      const href = cleanHref(mm[2]);
      out.push(href ? { t: mm[1], m: { href } } : { t: mm[1] });
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}

/** 옛 긴 글 (지금 Rich와 같은 규칙). 옛 'media:키'는 GIF인지 알 수 없어 type을 넣지 않는다 */
export function docFromLegacy(s: string): RichDoc {
  const blocks: unknown[] = [];
  for (const b of (s ?? '').replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    if (!b.trim()) continue;
    const lines = b.split('\n');
    const img = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(b.trim());
    if (img) {
      blocks.push({ img: img[2].startsWith('media:') ? { key: img[2].slice(6), alt: img[1] } : { src: img[2], alt: img[1] } });
    } else if (/^#{2,3}\s/.test(lines[0]) && lines.length === 1) {
      blocks.push({ h: legacyInline(lines[0].replace(/^#+\s/, '')) });
    } else if (lines.every((l) => /^\s*[-*·]\s/.test(l))) {
      blocks.push({ ul: lines.map((l) => legacyInline(l.replace(/^\s*[-*·]\s/, ''))) });
    } else if (lines.every((l) => /^\s*\d+[.)]\s/.test(l))) {
      blocks.push({ ol: lines.map((l) => legacyInline(l.replace(/^\s*\d+[.)]\s/, ''))) });
    } else {
      const c: Span[] = [];
      lines.forEach((l, i) => {
        if (i) c.push({ br: 1 });
        c.push(...legacyInline(l));
      });
      blocks.push({ p: c });
    }
  }
  return sanitizeDoc({ blocks });
}

/** 파일에서 읽은 값 → 한 줄 글. 글자(옛 형식)는 mode대로 바꾸고, 그 밖은 정리한다 */
export function toLine(v: unknown, mode: LegacyMode): RichLine {
  if (v == null) return emptyLine();
  if (scalar(v)) return lineFromLegacy(String(v), mode);
  return sanitizeLine(v);
}

/** 파일에서 읽은 값 → 긴 글 */
export function toDoc(v: unknown): RichDoc {
  if (v == null) return emptyDoc();
  if (scalar(v)) return docFromLegacy(String(v));
  return sanitizeDoc(v);
}

// ---------- 순수 글자 · 빈 글 ----------

export function plainSpans(c: Span[]): string {
  return (c ?? []).map((s) => ('br' in s ? '\n' : s.t)).join('');
}

/** 줄바꿈은 '\n' */
export function plainLine(l: RichLine | undefined): string {
  return l ? plainSpans(l.c) : '';
}

function blockText(b: RichBlock): string | null {
  if ('p' in b) return plainSpans(b.p);
  if ('h' in b) return plainSpans(b.h);
  if ('ul' in b) return b.ul.map(plainSpans).join('\n');
  if ('ol' in b) return b.ol.map(plainSpans).join('\n');
  return null;
}

/** 블록 사이 빈 줄, 목록 항목 사이 줄바꿈, 이미지는 건너뜀 */
export function plainDoc(d: RichDoc | undefined): string {
  return (d?.blocks ?? [])
    .map(blockText)
    .filter((t): t is string => t != null)
    .join('\n\n');
}

export function isEmptyLine(l: RichLine | undefined): boolean {
  return !plainLine(l).trim();
}

export function isEmptyDoc(d: RichDoc | undefined): boolean {
  return !(d?.blocks ?? []).some((b) => 'img' in b || !!blockText(b)?.trim());
}

// ---------- 글꼴 ----------

/** 아무 객체 트리에서 서식에 쓴 글꼴을 모은다 (사이트 전체 내용을 넘기면 된다) */
export function collectFonts(v: unknown): Set<FontId> {
  const out = new Set<FontId>();
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (isObj(x)) {
      if (isObj(x.m) && (FONT_IDS as readonly unknown[]).includes(x.m.font)) out.add(x.m.font as FontId);
      Object.values(x).forEach(walk);
    }
  };
  walk(v);
  return out;
}

/** 쓴 글꼴만 담은 Google Fonts css2 링크 하나. 하나도 없으면 null */
export function googleFontsHref(fonts: Iterable<FontId>): string | null {
  const set = new Set(fonts);
  const fam = FONT_IDS.filter((f) => set.has(f)).map((f) => `family=${FONTS[f].css2}`);
  return fam.length ? `https://fonts.googleapis.com/css2?${fam.join('&')}&display=swap` : null;
}
