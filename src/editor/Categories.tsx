/** E11 카테고리 고치기: 추가 · 이름 바꾸기 · 순서 · 지우기(항목은 '카테고리 없음'으로) */
import { useState } from 'preact/hooks';
import type { Category } from '../shared/types';
import { ID_PREFIX, newId } from '../shared/ids';
import { Dialog, EBtn, EIcon, Input, Note } from './fields';
import { store } from './store';
import { useEd } from './ectx';

export function CategoryDialog({ listId, onClose, startAdding }: { listId: string; onClose: () => void; startAdding?: boolean }) {
  const ed = useEd();
  const lw = store.lists[listId];
  const [cats, setCats] = useState<Category[]>(() => (lw ? lw.list.categories.map((c) => ({ ...c })) : []));
  const [removed, setRemoved] = useState<string[]>([]);
  const [name, setName] = useState('');
  if (!lw) return null;
  const count = (id: string) => lw.items.filter((it) => it.categoryIds.includes(id) && !it.deletedAt).length;
  const add = () => {
    const n = name.trim();
    if (!n) return;
    if (cats.some((c) => c.name === n)) return ed.toast('같은 이름의 카테고리가 있어요', 'warn');
    setCats((o) => [...o, { id: newId(ID_PREFIX.category), name: n }]);
    setName('');
  };
  const move = (i: number, d: number) =>
    setCats((o) => {
      const a = [...o];
      const j = i + d;
      if (j < 0 || j >= a.length) return a;
      [a[i], a[j]] = [a[j], a[i]];
      return a;
    });
  const remove = async (c: Category) => {
    const n = count(c.id);
    const ok = await ed.confirm({
      title: `'${c.name}' 카테고리를 지울까요?`,
      body: n
        ? `항목 ${n}개에서 이 카테고리가 빠져요. 항목은 지우지 않아요. 다른 카테고리가 없는 항목은 '카테고리 없음'이 되어 방문자 화면의 '전체'에서만 보여요.`
        : '이 카테고리에 든 항목은 없어요.',
      ok: '지우기',
      danger: true,
    });
    if (!ok) return;
    setCats((o) => o.filter((x) => x.id !== c.id));
    setRemoved((o) => [...o, c.id]);
  };
  const save = () => {
    const list = cats.map((c) => ({ ...c, name: c.name.trim() })).filter((c) => c.name);
    store.saveCategories(listId, list, removed);
    onClose();
  };
  return (
    <Dialog
      title="카테고리 고치기"
      sub={`${lw.list.name} 목록의 카테고리 · 필터 막대의 칩 순서와 같아요`}
      onClose={onClose}
      size="sm"
      foot={
        <>
          <EBtn kind="secondary" onClick={onClose}>
            취소
          </EBtn>
          <EBtn icon="check" onClick={save}>
            저장
          </EBtn>
        </>
      }
    >
      <div class="ecats">
        {cats.map((c, i) => (
          <div class="ecats__row">
            <Input value={c.name} onChange={(v) => setCats((o) => o.map((x) => (x.id === c.id ? { ...x, name: v } : x)))} />
            <small>{count(c.id)}개</small>
            <EIcon name="chevronUp" label="앞으로" onClick={() => move(i, -1)} disabled={i === 0} />
            <EIcon name="chevronDown" label="뒤로" onClick={() => move(i, 1)} disabled={i === cats.length - 1} />
            <EIcon name="trash" label="지우기" danger onClick={() => remove(c)} />
          </div>
        ))}
        {!cats.length && <p class="emuted">아직 카테고리가 없어요.</p>}
        <div class="erow2 erow2--fit">
          <Input value={name} onChange={setName} placeholder="새 카테고리 이름" autoFocus={startAdding} onEnter={add} />
          <EBtn kind="secondary" icon="plus" onClick={add}>
            추가
          </EBtn>
        </div>
        <Note>
          '기업 / 개인'은 카테고리와 따로 있는 고정 구분이라 여기서 고치지 않아요.
        </Note>
      </div>
    </Dialog>
  );
}
