/** 긴 글에 이미지 넣기: 고른 이미지를 덮어쓰지 않고 그 뒤에 넣는다 */
import { expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { docExtensions } from '../../src/editor/rich/extensions';
import { insertImageTr } from '../../src/editor/rich/image';

const schema = getSchema(docExtensions({ mediaBase: 'https://m.test' }));
const keys = (s: EditorState) => {
  const out: string[] = [];
  s.doc.descendants((n) => {
    if (n.type.name === 'image') out.push(n.attrs.key);
  });
  return out;
};

it('방금 넣은(고른) 이미지 뒤에 다음 이미지를 넣는다', () => {
  const doc = schema.nodeFromJSON({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }, { type: 'image', attrs: { key: 'k1', mtype: 'gif' } }],
  });
  const state = EditorState.create({ schema, doc, selection: NodeSelection.create(doc, 3) });
  const next = state.apply(insertImageTr(state, { key: 'k2' }));
  expect(keys(next)).toEqual(['k1', 'k2']);
  expect(next.doc.firstChild!.textContent).toBe('a');
});

it('목록 글에 커서가 있으면 이미지는 목록 안이 아니라 그 목록 뒤에 넣는다', () => {
  const doc = schema.nodeFromJSON({
    type: 'doc',
    content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ab' }] }] }] }],
  });
  // pos 4 = 'a'와 'b' 사이 (doc > ul > li > p)
  for (const at of [4, 5]) {
    const state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, at) });
    const next = state.apply(insertImageTr(state, { key: 'k1' }));
    expect(next.doc.childCount).toBe(2);
    expect(next.doc.child(0).type.name).toBe('bulletList');
    expect(next.doc.child(0).textContent).toBe('ab');
    expect(next.doc.child(1).type.name).toBe('image');
  }
});

it('글자 사이에 커서가 있으면 그 자리에 넣고 글자는 지킨다', () => {
  const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ab' }] }] });
  const state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, 3) });
  const next = state.apply(insertImageTr(state, { key: 'k1' }));
  expect(keys(next)).toEqual(['k1']);
  expect(next.doc.textContent).toBe('ab');
});
