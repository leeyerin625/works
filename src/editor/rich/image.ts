/**
 * 긴 글에 이미지 넣기. 이미지를 넣으면 그 이미지가 골라진 채로 남는데,
 * 그대로 바꿔 넣으면 바로 다음에 올린 이미지가 앞 이미지를 덮어쓴다. 골라진 이미지가 있으면 그 뒤에 넣는다.
 * 목록 속에 커서가 있으면 목록 항목 안에 들어가는데, 저장 형식의 목록에는 이미지가 없어서 그 목록 뒤에 넣는다.
 */
import { NodeSelection, type EditorState, type Transaction } from '@tiptap/pm/state';

export function insertImageTr(state: EditorState, attrs: Record<string, unknown>): Transaction {
  const node = state.schema.nodes.image.create(attrs);
  const sel = state.selection;
  const after = (pos: number) => {
    const tr = state.tr.insert(pos, node);
    return tr.setSelection(NodeSelection.create(tr.doc, pos)).scrollIntoView();
  };
  if (sel instanceof NodeSelection && sel.$from.depth === 0) return after(sel.to);
  if (sel.$from.depth > 1) return after(sel.$from.after(1));
  return state.tr.replaceSelectionWith(node).scrollIntoView();
}
