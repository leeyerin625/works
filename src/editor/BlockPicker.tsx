/** E03 블록 넣기: 13종 중 고르기 → (목록 블록이면) 목록 고르기·새 목록 만들기 */
import { useState } from 'preact/hooks';
import type { BlockType, ListKind } from '../shared/types';
import { BLOCK_DESC, BLOCK_LABEL, BLOCK_LIST_KINDS, blockFitMessage, blockFitsCell, isListBlockType, LIST_KIND_LABEL, newBlock, type CellWidth } from '../shared/defaults';
import { Icon, type IconName } from '../components/Icon';
import { Dialog, EBtn, Input, Seg } from './fields';
import { store } from './store';
import { useEd } from './ectx';
import { emptyLine, isEmptyLine, lineFromText } from '../shared/rich';
import { ListRename } from './ListName';

const ORDER: BlockType[] = ['hero', 'pageTitle', 'banner', 'textImage', 'cards', 'presets', 'pricing', 'circles', 'posts', 'reviews', 'career', 'shortcuts', 'contact'];
const ICON: Record<BlockType, IconName> = {
  hero: 'sparkle',
  pageTitle: 'file',
  banner: 'image',
  textImage: 'file',
  cards: 'layers',
  presets: 'cart',
  circles: 'users',
  posts: 'pin',
  career: 'clock',
  shortcuts: 'arrowUpRight',
  contact: 'mail',
  pricing: 'tag',
  reviews: 'edit',
};

export function BlockPicker({ pageId, rowIndex, cellIndex, width, onClose }: { pageId: string; rowIndex: number; cellIndex: number; width: CellWidth; onClose: () => void }) {
  const ed = useEd();
  const [type, setType] = useState<BlockType | null>(null);
  const kinds = type ? BLOCK_LIST_KINDS[type] ?? [] : [];
  const needsList = !!type && isListBlockType(type);
  const [listId, setListId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<ListKind>('work');
  const [creating, setCreating] = useState(false);

  const place = () => {
    if (!type) return;
    let lid = listId;
    let kind: ListKind | null = kinds[0] ?? null;
    if (needsList) {
      if (creating) {
        if (!newName.trim()) return ed.toast('새 목록 이름을 적어 주세요', 'warn');
        kind = kinds.length > 1 ? newKind : kinds[0];
        lid = store.createList(kind, newName).id;
      } else if (!lid) return ed.toast('보여 줄 목록을 골라 주세요', 'warn');
      else kind = store.lists[lid]?.list.kind ?? kind;
    }
    const b = newBlock(type, lid ? [lid] : [], kind);
    if (needsList && lid && isEmptyLine(b.head.title) && type !== 'career') b.head.title = lineFromText(store.lists[lid]?.list.name ?? (creating ? newName.trim() : ''));
    if (type === 'pageTitle') {
      const page = store.page(pageId);
      b.head = { eyebrow: (page?.title ?? 'PAGE').toUpperCase(), title: lineFromText(page?.title ?? 'Title'), desc: emptyLine() };
    }
    const msg = store.placeNewBlock(pageId, rowIndex, cellIndex, b);
    if (msg) return ed.toast(msg, 'warn');
    onClose();
    ed.openPanel(b.id);
  };

  const lists = kinds.length ? store.listsOfKind(kinds) : [];
  return (
    <Dialog
      title="블록 넣기"
      sub={`이 칸에 넣을 블록을 고르세요 · 칸 폭: ${{ full: '한 칸', wide: '넓은 칸', half: '반 칸', third: '좁은 칸' }[width]}`}
      onClose={onClose}
      size="lg"
      foot={
        <>
          <EBtn kind="secondary" onClick={onClose}>
            취소
          </EBtn>
          <EBtn icon="plus" onClick={place} disabled={!type}>
            넣기
          </EBtn>
        </>
      }
    >
      <div class="epick">
        {ORDER.map((t) => {
          const fits = blockFitsCell(t, width);
          return (
            <button
              type="button"
              class={`epick__t${type === t ? ' epick__t--on' : ''}`}
              disabled={!fits}
              title={fits ? '' : blockFitMessage(t)}
              onClick={() => {
                setType(t);
                setListId(null);
                setCreating(false);
                const k = BLOCK_LIST_KINDS[t];
                if (k) setNewKind(k[0]);
                const ls = k ? store.listsOfKind(k) : [];
                if (ls.length === 1) setListId(ls[0].list.id);
              }}
            >
              <span class="epick__ic">
                <Icon name={ICON[t]} size={20} stroke={2} />
              </span>
              <strong>{BLOCK_LABEL[t]}</strong>
              <small>{fits ? BLOCK_DESC[t] : blockFitMessage(t)}</small>
            </button>
          );
        })}
      </div>
      {needsList && (
        <div class="epick__lists">
          <h3>어떤 목록을 보여 줄까요?</h3>
          <div class="epick__lrow">
            {lists.map((lw) => (
              <button
                type="button"
                class={`echip${!creating && listId === lw.list.id ? ' echip--on' : ''}`}
                onClick={() => {
                  setCreating(false);
                  setListId(lw.list.id);
                }}
              >
                {lw.list.name}
                <small>{lw.items.filter((i) => !i.deletedAt).length}개</small>
              </button>
            ))}
            <button type="button" class={`echip echip--new${creating ? ' echip--on' : ''}`} onClick={() => setCreating(true)}>
              <Icon name="plus" size={13} stroke={2.6} />새 목록 만들기
            </button>
          </div>
          {creating && (
            <div class="erow2">
              <Input value={newName} onChange={setNewName} placeholder="목록 이름 (예: 일러스트 작품)" autoFocus onEnter={place} />
              {kinds.length > 1 && <Seg value={newKind} onChange={setNewKind} options={kinds.map((k) => ({ value: k, label: LIST_KIND_LABEL[k] }))} />}
            </div>
          )}
          {/* key: 다른 목록을 고르면 고치던 이름 칸을 닫는다 */}
          {!creating && listId && store.lists[listId] && <ListRename key={listId} listId={listId} />}
        </div>
      )}
    </Dialog>
  );
}
