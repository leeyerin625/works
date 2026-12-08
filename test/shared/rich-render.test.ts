/** 서식 글 그리기 (components/richtext.tsx)와 회귀: 옛 글을 바꿔 그려도 보이는 모양이 같다 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { h } from 'preact';
import { RichDocView, RichLineView } from '../../src/components/richtext';
import { docFromLegacy, lineFromLegacy, type LegacyMode } from '../../src/shared/rich';
import type { RichLine } from '../../src/shared/types';
import { Inline, Rich } from './legacy-render';
import { render } from './site-ctx';

/**
 * 허용 차이: 링크의 target·rel (spec §5의 3번), 줄바꿈을 걸친 강조가 em 둘로 나뉨 (2번),
 * 링크의 rt-link 클래스 (main.css에서 .rich a와 한 규칙이라 모양이 같다)
 */
const norm = (s: string) =>
  s
    .replace(/ (target|rel)="[^"]*"/g, '')
    .replace(/ class="rt-link"/g, '')
    .replace(/<\/em><br\/><em class="hl">/g, '<br/>');

describe('RichLineView', () => {
  it('서식 겹침 순서', () => {
    const v: RichLine = { c: [{ t: 'x', m: { hl: 1, b: 1, i: 1, u: 1, s: 1, color: 'ac', font: 'do-hyeon', size: 'xl', href: 'https://a.com' } }] };
    expect(render(h(RichLineView, { v, as: 'p' }))).toBe(
      '<p><a class="rt-link" href="https://a.com" target="_blank" rel="noopener noreferrer"><em class="hl"><strong><em><u><s><span class="rt-c-ac rt-f-do-hyeon rt-s-xl">x</span></s></u></em></strong></em></a></p>',
    );
  });
  it('직접 고른 색은 style, 정렬은 태그 클래스', () => {
    const html = render(h(RichLineView, { v: { a: 'center', c: [{ t: 'x', m: { color: '#ff8a8a' } }] }, as: 'h2', class: 'bhead__t' }));
    expect(html.startsWith('<h2 class="bhead__t rt-a-center"><span style="color')).toBe(true);
    expect(html).toContain('#ff8a8a');
  });
  it('빈 글은 그리지 않는다', () => {
    expect(render(h(RichLineView, { v: { c: [{ t: ' ' }] }, as: 'p' }))).toBe('');
  });
  it('서식 글의 링크는 rt-link: 사이트 CSS가 긴 글 링크(.rich a)와 같은 모양으로 그린다', () => {
    const html = render(h(RichLineView, { v: { c: [{ t: '문의', m: { href: 'page:about' } }] }, as: 'p', class: 'bhead__d' }));
    expect(html).toMatch(/<a [^>]*class="rt-link"[^>]*>문의<\/a>/);
    const css = readFileSync('src/styles/main.css', 'utf8');
    const rule = (sel: string) => new RegExp(`(^|[\\s,}])${sel.replace('.', '\\.')}\\s*[,{][^}]*\\}`, 'm').exec(css)?.[0] ?? '';
    for (const sel of ['.rt-link', '.rich a']) {
      expect(rule(sel)).toContain('color: var(--ac)');
      expect(rule(sel)).toContain('text-decoration: underline');
    }
  });
  it('page: 링크는 사이트 주소로, mailto는 새 탭 아님', () => {
    const html = render(h(RichLineView, { v: { c: [{ t: 'a', m: { href: 'page:about#b_1' } }, { t: 'm', m: { href: 'mailto:x@y.z' } }] } }));
    expect(html).toContain('<a class="rt-link" href="/about#b-b_1">a</a>');
    expect(html).toContain('<a class="rt-link" href="mailto:x@y.z">m</a>');
  });
});

describe('RichDocView 이미지', () => {
  it('GIF는 .gif, 아니면 -2400.webp', () => {
    const html = render(h(RichDocView, { v: { blocks: [{ img: { key: 'k1', alt: '설명' } }, { img: { key: 'k2', type: 'gif', w: 4, h: 3 } }] } }));
    expect(html).toContain('<img src="https://m.test/k1-2400.webp" alt="설명" loading="lazy" decoding="async"/>');
    expect(html).toContain('<figcaption>설명</figcaption>');
    expect(html).toContain('src="https://m.test/k2.gif"');
    expect(html).toContain('width="4"');
  });
});

describe('회귀: 옛 글을 바꿔 그려도 보이는 모양이 같다', () => {
  const LINES: [string, LegacyMode][] = [
    ['제목을 입력하세요\n**강조할 문구**', 'inline'],
    ['**a\nb** c', 'inline'],
    ['2**3** **', 'inline'],
    ['그냥 글', 'inline'],
    ['a **b** c', 'plain'],
  ];
  for (const [s, mode] of LINES)
    it(`한 줄 글 ${mode}: ${JSON.stringify(s)}`, () => {
      const old = render(h('p', null, mode === 'inline' ? h(Inline, { text: s }) : s));
      const now = render(h(RichLineView, { v: lineFromLegacy(s, mode), as: 'p' }));
      expect(norm(now)).toBe(norm(old));
    });

  const DOCS = [
    '첫 문단 **굵게** [링크](https://a.com) [안](/about)\n둘째 줄\n\n## 소제목\n\n- 하나\n- **둘**\n\n1. 가\n2) 나\n\n![설명](media:m/2026/12/k1)\n\n![](https://x.com/a.png)\n\n## 두\n줄',
    '[메일](mailto:a@b.c) 끝',
    '한 줄',
  ];
  for (const s of DOCS)
    it(`긴 글: ${JSON.stringify(s.slice(0, 20))}`, () => {
      expect(norm(render(h(RichDocView, { v: docFromLegacy(s) })))).toBe(norm(render(h(Rich, { text: s }))));
    });
});
