/** 한 줄 칸에 붙여넣기: 여러 문단(표 칸·여러 줄 글자 포함)은 줄바꿈으로 이은 한 문단이 된다 */
import { expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Slice } from '@tiptap/pm/model';
import { flattenToLine, lineExtensions } from '../../src/editor/rich/extensions';

const schema = getSchema(lineExtensions({ onEnter: () => {} }));
const red = [{ type: 'textStyle', attrs: { color: '#ff0000', font: null, size: null } }];

it('여러 문단은 줄바꿈으로 이어 한 문단으로 (빈 문단은 뺀다)', () => {
  const slice = Slice.fromJSON(schema, {
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '빨강', marks: red }] },
      { type: 'paragraph' },
      { type: 'paragraph', content: [{ type: 'text', text: '표' }] },
    ],
    openStart: 1,
    openEnd: 1,
  });
  const out = flattenToLine(slice, schema);
  expect(out.openStart).toBe(1);
  expect(out.openEnd).toBe(1);
  expect(out.content.childCount).toBe(1);
  const p = out.content.firstChild!;
  expect(p.type.name).toBe('paragraph');
  const kids: string[] = [];
  p.forEach((n) => kids.push(n.isText ? n.text! : n.type.name));
  expect(kids).toEqual(['빨강', 'hardBreak', '표']);
  expect(p.firstChild!.marks.map((m) => m.attrs.color)).toEqual(['#ff0000']);
});

it('문단 하나·글자만 붙일 때는 그대로', () => {
  const one = Slice.fromJSON(schema, { content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }], openStart: 1, openEnd: 1 });
  expect(flattenToLine(one, schema)).toBe(one);
  const inline = Slice.fromJSON(schema, { content: [{ type: 'text', text: 'b' }] });
  expect(flattenToLine(inline, schema)).toBe(inline);
});
