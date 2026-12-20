/** 목록 이름 바꾸기 (블록 넣기 창의 목록 칩 아래, 블록 설정의 연결한 목록 아래) */
import { useState } from 'preact/hooks';
import { Icon } from '../components/Icon';
import { EBtn, Input } from './fields';
import { store } from './store';
import { useEd } from './ectx';

export const LIST_NAME_MAX = 40;

export function ListRename({ listId }: { listId: string }) {
  const ed = useEd();
  const lw = store.lists[listId];
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  if (!lw) return null;
  const save = () => {
    const n = name.trim();
    if (!n) return ed.toast('목록 이름을 적어 주세요', 'warn');
    if (n !== lw.list.name) {
      const blocks = store.renameList(listId, n);
      ed.toast(blocks ? `목록 이름을 바꿨어요 · 같은 이름이던 블록 제목 ${blocks}개도 함께 바꿨어요` : '목록 이름을 바꿨어요');
    }
    setEditing(false);
  };
  if (!editing)
    return (
      <button
        type="button"
        class="elink elistname"
        onClick={() => {
          setName(lw.list.name);
          setEditing(true);
        }}
      >
        <Icon name="edit" size={14} />'{lw.list.name}' 목록 이름 바꾸기
      </button>
    );
  return (
    <div class="erow2 erow2--fit elistname__edit">
      <Input value={name} onChange={setName} placeholder="목록 이름" maxLength={LIST_NAME_MAX} autoFocus onEnter={save} />
      <EBtn kind="secondary" onClick={save}>
        저장
      </EBtn>
      <EBtn kind="ghost" onClick={() => setEditing(false)}>
        취소
      </EBtn>
    </div>
  );
}
