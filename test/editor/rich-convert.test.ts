/** 편집기(Tiptap JSON) ↔ 저장 형식(RichLine·RichDoc) 변환 */
import { expect, it } from 'vitest';
import { cssColorToHex, docToPM, fontIdFromFamily, lineToPM, pastedColor, pmToDoc, pmToLine } from '../../src/editor/rich/convert';
import type { RichDoc, RichLine } from '../../src/shared/types';

const line: RichLine = {
  a: 'center',
  c: [{ t: 'a', m: { b: 1, hl: 1, color: 'ac', font: 'do-hyeon', size: 'l', href: 'page:about' } }, { br: 1 }, { t: 'b' }],
};
it('한 줄 글 왕복', () => expect(pmToLine(lineToPM(line))).toEqual(line));

it('Tiptap getJSON → 한 줄 글: 모르는 마크·값은 버리고 문단 여럿은 br로', () => {
  const pm = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { textAlign: 'right' },
        content: [
          { type: 'text', text: 'a', marks: [{ type: 'bold' }, { type: 'code' }, { type: 'textStyle', attrs: { color: 'rgb(1,2,3)', font: 'comic', size: 'xl' } }] },
          { type: 'hardBreak' },
          { type: 'text', text: 'b', marks: [{ type: 'link', attrs: { href: 'javascript:x', target: '_blank' } }] },
        ],
      },
      { type: 'paragraph', attrs: { textAlign: 'left' }, content: [{ type: 'text', text: 'c' }] },
    ],
  };
  expect(pmToLine(pm)).toEqual({ a: 'right', c: [{ t: 'a', m: { b: 1, size: 'xl' } }, { br: 1 }, { t: 'b' }, { br: 1 }, { t: 'c' }] });
});

it('긴 글 왕복', () => {
  const doc: RichDoc = {
    blocks: [
      { p: [{ t: 'p', m: { s: 1 } }], a: 'center' },
      { h: [{ t: 'h' }] },
      { ul: [[{ t: '1' }], [{ t: '2', m: { u: 1 } }]] },
      { ol: [[{ t: 'x' }]] },
      { img: { key: 'm/k', type: 'gif', alt: 'g', w: 10, h: 20 } },
      { img: { src: 'https://x.com/a.png' } },
    ],
  };
  expect(pmToDoc(docToPM(doc))).toEqual(doc);
});

it('목록 안 문단 여럿·겹친 목록은 펼친다', () => {
  const para = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const pm = {
    type: 'doc',
    content: [
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [para('a'), para('b'), { type: 'bulletList', content: [{ type: 'listItem', content: [para('c')] }] }] }],
      },
    ],
  };
  expect(pmToDoc(pm)).toEqual({ blocks: [{ ul: [[{ t: 'a' }, { br: 1 }, { t: 'b' }], [{ t: 'c' }]] }] });
});

it('목록 항목 안에 들어간 이미지는 버리지 않고 그 목록 뒤로 꺼낸다', () => {
  const para = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const img = (key: string) => ({ type: 'image', attrs: { key, mtype: null, src: null, alt: null, width: 10, height: 20 } });
  const pm = {
    type: 'doc',
    content: [
      { type: 'bulletList', content: [{ type: 'listItem', content: [para('ab'), img('k1')] }, { type: 'listItem', content: [para('c'), img('k2')] }] },
      para('d'),
    ],
  };
  expect(pmToDoc(pm)).toEqual({
    blocks: [{ ul: [[{ t: 'ab' }], [{ t: 'c' }]] }, { img: { key: 'k1', w: 10, h: 20 } }, { img: { key: 'k2', w: 10, h: 20 } }, { p: [{ t: 'd' }] }],
  });
});

it('빈 글', () => {
  expect(lineToPM({ c: [] })).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  expect(docToPM({ blocks: [] })).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  expect(pmToLine({ type: 'doc', content: [{ type: 'paragraph' }] })).toEqual({ c: [] });
  expect(pmToDoc({ type: 'doc', content: [{ type: 'paragraph' }, { type: 'heading', attrs: { level: 1 } }] })).toEqual({ blocks: [] });
});

it('붙여넣기용: 색·글꼴 알아보기', () => {
  expect(cssColorToHex('rgb(255, 0, 16)')).toBe('#ff0010');
  expect(cssColorToHex('#ABC')).toBe('#aabbcc');
  expect(cssColorToHex('#a1b2c3')).toBe('#a1b2c3');
  for (const c of ['red', 'rgba(0,0,0,0.5)', 'var(--t1)', '']) expect(cssColorToHex(c)).toBeNull();
  expect(fontIdFromFamily('"Nanum Myeongjo", serif')).toBe('nanum-myeongjo');
  expect(fontIdFromFamily('black han sans')).toBe('black-han-sans');
  expect(fontIdFromFamily('Comic Sans MS, cursive')).toBeNull();
});

it('붙여넣은 색: 어두운 사이트 배경에서 안 보이는 색(구글 문서의 검정 등)은 버린다', () => {
  for (const c of ['rgb(0, 0, 0)', '#000000', 'rgb(34, 34, 34)', '#333', '#0a0d12']) expect(pastedColor(c)).toBeNull();
  expect(pastedColor('rgb(255, 0, 0)')).toBe('#ff0000');
  expect(pastedColor('#FFFFFF')).toBe('#ffffff');
  expect(pastedColor('rgb(120, 120, 120)')).toBe('#787878');
  expect(pastedColor('red')).toBeNull();
});
