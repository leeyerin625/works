/** 서식 글 (형식 3): 정리·옛 글 변환·순수 글자·글꼴 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FONT_IDS,
  cleanColor,
  cleanHref,
  collectFonts,
  docFromLegacy,
  googleFontsHref,
  isEmptyDoc,
  isEmptyLine,
  lineFromLegacy,
  plainDoc,
  plainLine,
  sanitizeDoc,
  sanitizeLine,
  toDoc,
  toLine,
} from '../../src/shared/rich';

describe('cleanHref: 사이트 링크 규칙', () => {
  it('허용', () => {
    for (const h of ['https://a.com/x', 'http://a.com', 'page:about', 'page:about#b_1', 'mailto:a@b.c', 'tel:010', '#top', '/about', 'www.example.com'])
      expect(cleanHref(h)).toBe(h);
    expect(cleanHref('  page:about  ')).toBe('page:about');
  });
  it('거절', () => {
    for (const h of ['javascript:alert(1)', 'JaVaScRiPt:x', 'data:text/html,x', 'vbscript:x', 'a b', '', '   '])
      expect(cleanHref(h)).toBeNull();
    expect(cleanHref(3)).toBeNull();
  });
});

describe('cleanColor', () => {
  it('이름표와 #rrggbb만 (소문자로)', () => {
    expect(cleanColor('ac')).toBe('ac');
    expect(cleanColor('#FFAA00')).toBe('#ffaa00');
    for (const c of ['#fa0', 'red', 'rgb(1,2,3)', 'expression(alert(1))', 'var(--x)', 5]) expect(cleanColor(c)).toBeNull();
  });
});

describe('sanitizeLine / sanitizeDoc', () => {
  it('모르는 칸·값은 버린다', () => {
    expect(
      sanitizeLine({ a: 'center', c: [{ t: 'a', m: { b: true, font: 'comic', size: 'huge', color: 'url(x)', href: 'javascript:x', zz: 1 } }, { br: 1 }, { t: 5 }] }),
    ).toEqual({ a: 'center', c: [{ t: 'a', m: { b: 1 } }, { br: 1 }, { t: '5' }] });
    expect(sanitizeLine({ a: 'left', c: 'x' })).toEqual({ c: [] });
    expect(sanitizeLine(null)).toEqual({ c: [] });
  });
  it('같은 서식 이웃은 합치고, 빈 글자는 버리고, t 속 \\n은 br로', () => {
    expect(sanitizeLine({ c: [{ t: 'a', m: { hl: 1 } }, { t: '' }, { t: 'b', m: { hl: 1 } }, { t: 'x\ny', m: {} }] })).toEqual({
      c: [{ t: 'ab', m: { hl: 1 } }, { t: 'x' }, { br: 1 }, { t: 'y' }],
    });
  });
  it('긴 글 블록', () => {
    expect(
      sanitizeDoc({
        blocks: [
          { p: [{ t: 'a' }], a: 'right' },
          { h: [{ t: 'h' }] },
          { ul: [[{ t: '1' }], 'bad', [{ t: '2' }]] },
          { ol: [] },
          { img: { key: 'm/2026/12/abc', type: 'gif', alt: 3, w: 10, h: 'x', zz: 1 } },
          { img: { src: 'javascript:x' } },
          { img: { key: '../x"y' } },
          { table: [] },
          'bad',
        ],
      }),
    ).toEqual({
      blocks: [
        { p: [{ t: 'a' }], a: 'right' },
        { h: [{ t: 'h' }] },
        { ul: [[{ t: '1' }], [{ t: '2' }]] },
        { img: { key: 'm/2026/12/abc', type: 'gif', alt: '3', w: 10 } },
      ],
    });
    expect(sanitizeDoc({ blocks: [{ img: { src: 'https://x.com/a.png' } }] })).toEqual({ blocks: [{ img: { src: 'https://x.com/a.png' } }] });
    expect(sanitizeDoc(undefined)).toEqual({ blocks: [] });
  });
});

describe('옛 글 변환', () => {
  it('inline: **x** → hl, \\n → br (Inline과 같은 해석)', () => {
    expect(lineFromLegacy('제목을 입력하세요\n**강조할 문구**', 'inline')).toEqual({ c: [{ t: '제목을 입력하세요' }, { br: 1 }, { t: '강조할 문구', m: { hl: 1 } }] });
    expect(lineFromLegacy('**a\nb** c', 'inline')).toEqual({ c: [{ t: 'a', m: { hl: 1 } }, { br: 1 }, { t: 'b', m: { hl: 1 } }, { t: ' c' }] });
    expect(lineFromLegacy('2**3** **', 'inline')).toEqual({ c: [{ t: '2' }, { t: '3', m: { hl: 1 } }, { t: ' **' }] });
    expect(lineFromLegacy('', 'inline')).toEqual({ c: [] });
  });
  it('plain: ** 는 글자 그대로', () => {
    expect(lineFromLegacy('a **b** c', 'plain')).toEqual({ c: [{ t: 'a **b** c' }] });
  });
  it('긴 글 (Rich와 같은 해석)', () => {
    const src =
      '첫 문단 **굵게** [링크](https://a.com) [안](page:about)\n둘째 줄\n\n## 소제목\n\n- 하나\n- **둘**\n\n1. 가\n2) 나\n\n![설명](media:m/2026/12/k1)\n\n![](https://x.com/a.png)\n\n## 두\n줄';
    expect(docFromLegacy(src)).toEqual({
      blocks: [
        {
          p: [
            { t: '첫 문단 ' },
            { t: '굵게', m: { b: 1 } },
            { t: ' ' },
            { t: '링크', m: { href: 'https://a.com' } },
            { t: ' ' },
            { t: '안', m: { href: 'page:about' } },
            { br: 1 },
            { t: '둘째 줄' },
          ],
        },
        { h: [{ t: '소제목' }] },
        { ul: [[{ t: '하나' }], [{ t: '둘', m: { b: 1 } }]] },
        { ol: [[{ t: '가' }], [{ t: '나' }]] },
        { img: { key: 'm/2026/12/k1', alt: '설명' } },
        { img: { src: 'https://x.com/a.png' } },
        { p: [{ t: '## 두' }, { br: 1 }, { t: '줄' }] },
      ],
    });
  });
  it('막힌 링크는 글자만, 빈 줄·CRLF', () => {
    expect(docFromLegacy('[x](javascript:void)')).toEqual({ blocks: [{ p: [{ t: 'x' }] }] });
    expect(docFromLegacy('')).toEqual({ blocks: [] });
    expect(docFromLegacy('\n\na\n\n')).toEqual({ blocks: [{ p: [{ t: 'a' }] }] });
    expect(docFromLegacy('a\r\n\r\nb')).toEqual({ blocks: [{ p: [{ t: 'a' }] }, { p: [{ t: 'b' }] }] });
  });
  it('toLine / toDoc', () => {
    expect(toLine('**a**', 'inline')).toEqual({ c: [{ t: 'a', m: { hl: 1 } }] });
    expect(toLine({ c: [{ t: 'a' }] }, 'inline')).toEqual({ c: [{ t: 'a' }] });
    expect(toLine(undefined, 'plain')).toEqual({ c: [] });
    expect(toLine(123, 'plain')).toEqual({ c: [{ t: '123' }] });
    expect(toDoc(null)).toEqual({ blocks: [] });
  });
});

describe('순수 글자·빈 글', () => {
  it('plainLine / plainDoc / isEmpty*', () => {
    expect(plainLine({ c: [{ t: 'a', m: { b: 1 } }, { br: 1 }, { t: 'b' }] })).toBe('a\nb');
    expect(plainLine(undefined)).toBe('');
    expect(plainDoc({ blocks: [{ h: [{ t: 'H' }] }, { ul: [[{ t: '1' }], [{ t: '2' }]] }, { img: { key: 'k' } }] })).toBe('H\n\n1\n2');
    expect(isEmptyLine({ c: [{ t: '  ' }, { br: 1 }] })).toBe(true);
    expect(isEmptyLine(undefined)).toBe(true);
    expect(isEmptyDoc({ blocks: [{ img: { key: 'k' } }] })).toBe(false);
    expect(isEmptyDoc({ blocks: [{ p: [{ t: ' ' }] }] })).toBe(true);
  });
});

describe('글꼴', () => {
  it('쓴 글꼴만 모아 Google Fonts 링크 하나로', () => {
    expect(collectFonts({ pages: [{ x: { c: [{ t: 'a', m: { font: 'do-hyeon' } }, { t: 'b', m: { font: 'nope' } }] } }] })).toEqual(new Set(['do-hyeon']));
    expect(googleFontsHref([])).toBeNull();
    expect(googleFontsHref(['nanum-pen', 'noto-serif'])).toBe(
      'https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;700&family=Nanum+Pen+Script&display=swap',
    );
  });
});

it('편집기 화면은 글꼴 5개를 모두 불러온다', () => {
  const html = readFileSync(new URL('../../editor.html', import.meta.url), 'utf8');
  expect(html).toContain(googleFontsHref(FONT_IDS)!);
});
