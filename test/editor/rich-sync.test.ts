/** 서식 상자의 바깥 값 맞추기: 되돌리기(Ctrl+Z)가 바깥에서 들어온 값(다른 블록의 글)을 데려오지 않는다 */
import { expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { history, undo } from '@tiptap/pm/history';
import { EditorState } from '@tiptap/pm/state';
import { lineToPM } from '../../src/editor/rich/convert';
import { lineExtensions } from '../../src/editor/rich/extensions';
import { replaceDocTr } from '../../src/editor/rich/sync';

const schema = getSchema(lineExtensions({ onEnter: () => {} }));
const doc = (t: string) => schema.nodeFromJSON(lineToPM({ c: [{ t }] }));

it('바깥 값으로 바꾼 뒤 친 글자만 되돌리고, 바꾸기 전 글로는 돌아가지 않는다', () => {
  let s = EditorState.create({ schema, doc: doc('A제목'), plugins: [history()] });
  s = s.apply(s.tr.insertText('!', s.doc.content.size - 1));
  const tr = replaceDocTr(s, doc('B제목'));
  expect(tr.getMeta('preventUpdate')).toBe(true);
  s = s.apply(tr);
  expect(s.doc.textContent).toBe('B제목');
  s = s.apply(s.tr.insertText('x', s.doc.content.size - 1));
  for (let i = 0; i < 5; i++) undo(s, (t) => (s = s.apply(t)));
  expect(s.doc.textContent).toBe('B제목');
});
