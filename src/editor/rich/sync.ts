/**
 * 서식 상자의 바깥 값 맞추기 (페이지 위에서 같은 글을 고쳤거나, 패널이 다른 블록으로 바뀐 경우).
 * 문서를 통째로 바꾸되 onUpdate를 부르지 않고, 되돌리기 기록에도 남기지 않는다:
 * 남기면 Ctrl+Z가 바꾸기 전 글(다른 블록의 글)을 이 칸에 되살려 그 블록에 저장한다.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';

export function replaceDocTr(state: EditorState, doc: PMNode): Transaction {
  return state.tr.replaceWith(0, state.doc.content.size, doc.content).setMeta('preventUpdate', true).setMeta('addToHistory', false);
}
