/**
 * 긴 글에 이미지 넣기. 이미지를 넣으면 그 이미지가 골라진 채로 남는데,
 * 그대로 바꿔 넣으면 바로 다음에 올린 이미지가 앞 이미지를 덮어쓴다. 골라진 이미지가 있으면 그 뒤에 넣는다.
 */
import { NodeSelection, type EditorState, type Transaction } from '@tiptap/pm/state';

export function insertImageTr(state: EditorState, attrs: Record<string, unknown>): Transaction {
  const node = state.schema.nodes.image.create(attrs);
  const sel = state.selection;
  if (sel instanceof NodeSelection) {
    const tr = state.tr.insert(sel.to, node);
    return tr.setSelection(NodeSelection.create(tr.doc, sel.to)).scrollIntoView();
  }
  return state.tr.replaceSelectionWith(node).scrollIntoView();
}
