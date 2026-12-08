/** E05 직접 고르기: 히어로 대표작·주요 포트폴리오에 넣을 항목을 골라 순서 정하기 */
import { useMemo, useState } from 'preact/hooks';
import type { Block, HeroBlock, Item, ItemRef, ListBlock } from '../shared/types';
import { BLOCK_LIST_KINDS, isListBlockType } from '../shared/defaults';
import { itemTitle, itemDate } from '../shared/select';
import { coverOf } from '../shared/media';
import { fmtDate } from '../shared/format';
import { Icon } from '../components/Icon';
import { Dialog, EBtn, EIcon, Input } from './fields';
import { store } from './store';
import { useEd } from './ectx';

function refsOf(b: Block): ItemRef[] {
  if (b.type === 'hero') return b.props.slides;
  if (isListBlockType(b.type)) {
    const s = (b as ListBlock).props.source;
    return s.mode === 'manual' ? s.refs : [];
  }
  return [];
}

export function thumbOf(base: string, it: Item): string {
  const x = it as any;
  return coverOf(base, x.thumb ?? x.avatar ?? x.cover ?? null, x.gallery ?? []);
}

export function PickerDialog({ blockId, onClose }: { blockId: string; onClose: () => void }) {
  const ed = useEd();
  const at = store.findBlock(blockId);
  const block = at?.block;
  const kinds = block ? BLOCK_LIST_KINDS[block.type] ?? [] : [];
  const lists = store.listsOfKind(kinds);
  const [refs, setRefs] = useState<ItemRef[]>(block ? refsOf(block) : []);
  const [tab, setTab] = useState<string>(lists[0]?.list.id ?? '');
  const [q, setQ] = useState('');
  const isHero = block?.type === 'hero';
  // 경력은 고른 순서와 관계없이 년·월 최신순으로 보인다
  const isCareer = block?.type === 'career';

  const pool = useMemo(() => {
    const lw = store.lists[tab];
    if (!lw) return [];
    const s = q.trim().toLowerCase();
    return lw.items
      .filter((it) => !it.deletedAt)
      .filter((it) => !s || itemTitle(it).toLowerCase().includes(s))
      .sort((a, b) => itemDate(b).localeCompare(itemDate(a)));
  }, [tab, q, store.version]);

  if (!block) return null;
  const itemOf = (r: ItemRef) => store.lists[r.listId]?.items.find((x) => x.id === r.itemId);
  // 경력: 오른쪽 목록도 방문자 화면처럼 년·월 최신순
  const shownRefs = isCareer
    ? [...refs].sort((a, b) => {
        const ia = itemOf(a);
        const ib = itemOf(b);
        return (ib ? itemDate(ib) : '').localeCompare(ia ? itemDate(ia) : '');
      })
    : refs;
  const has = (r: ItemRef) => refs.some((x) => x.listId === r.listId && x.itemId === r.itemId);
  const toggle = (r: ItemRef) => setRefs((o) => (has(r) ? o.filter((x) => !(x.listId === r.listId && x.itemId === r.itemId)) : [...o, r]));
  const move = (i: number, d: number) =>
    setRefs((o) => {
      const a = [...o];
      const j = i + d;
      if (j < 0 || j >= a.length) return a;
      [a[i], a[j]] = [a[j], a[i]];
      return a;
    });
  const save = () => {
    store.updateBlock(blockId, (b) => {
      if (b.type === 'hero') return { ...b, props: { ...b.props, slides: refs } } as HeroBlock;
      const lb = b as ListBlock;
      return { ...lb, props: { ...lb.props, source: { mode: 'manual', refs }, filterBar: false } } as ListBlock;
    });
    onClose();
  };

  return (
    <Dialog
      title={isHero ? '대표작 고르기' : isCareer ? '보여 줄 경력 고르기' : '항목 직접 고르기'}
      sub={isHero ? '히어로 배경에서 자동으로 넘어갈 작품을 골라 순서를 정하세요' : isCareer ? '고른 경력만 년·월 최신순으로 보여요' : '여러 목록에서 골라 순서대로 담아요'}
      onClose={onClose}
      size="xl"
      foot={
        <>
          <EBtn kind="secondary" onClick={onClose}>
            취소
          </EBtn>
          <EBtn icon="check" onClick={save}>
            {refs.length}개 저장
          </EBtn>
        </>
      }
    >
      <div class="epk">
        <div class="epk__pool">
          <div class="epk__tabs">
            {lists.map((lw) => (
              <button type="button" class={`echip${tab === lw.list.id ? ' echip--on' : ''}`} onClick={() => setTab(lw.list.id)}>
                {lw.list.name}
              </button>
            ))}
            <Input value={q} onChange={setQ} placeholder="제목으로 찾기" icon="search" class="epk__q" />
          </div>
          <div class="epk__grid">
            {pool.map((it) => {
              const r = { listId: tab, itemId: it.id };
              const on = has(r);
              const n = refs.findIndex((x) => x.listId === tab && x.itemId === it.id);
              return (
                <button type="button" class={`epk__it${on ? ' epk__it--on' : ''}${it.hidden ? ' epk__it--hid' : ''}`} onClick={() => toggle(r)}>
                  <span class="epk__th">
                    {thumbOf(ed.mediaBase, it) ? <img src={thumbOf(ed.mediaBase, it)} alt="" /> : <span class="ph" />}
                    {on && <b class="epk__n">{isCareer ? '✓' : n + 1}</b>}
                  </span>
                  <strong>{itemTitle(it) || '(제목 없음)'}</strong>
                  <small>
                    {fmtDate(itemDate(it))}
                    {it.hidden ? ' · 숨김' : ''}
                  </small>
                </button>
              );
            })}
            {!pool.length && <p class="emuted">이 목록에 항목이 없어요.</p>}
          </div>
        </div>
        <div class="epk__sel">
          <h3>{isCareer ? '고른 경력' : '고른 순서'}</h3>
          {!refs.length && <p class="emuted">왼쪽에서 눌러 담으세요.</p>}
          <ol>
            {shownRefs.map((r, i) => {
              const it = itemOf(r);
              return (
                <li class={!it || it.deletedAt ? 'epk__gone' : ''}>
                  <b>{i + 1}</b>
                  <span>
                    {it && !it.deletedAt ? itemTitle(it) : '지워진 항목'}
                    <small>{store.lists[r.listId]?.list.name}</small>
                  </span>
                  {!isCareer && (
                    <>
                      <EIcon name="chevronUp" label="위로" onClick={() => move(i, -1)} disabled={i === 0} />
                      <EIcon name="chevronDown" label="아래로" onClick={() => move(i, 1)} disabled={i === refs.length - 1} />
                    </>
                  )}
                  <EIcon name="x" label="빼기" onClick={() => setRefs((o) => o.filter((x) => !(x.listId === r.listId && x.itemId === r.itemId)))} />
                </li>
              );
            })}
          </ol>
          {isHero && (
            <p class="emuted">
              <Icon name="info" size={13} /> 작품에 '히어로용 짧은 영상'이 있으면 배경에서 영상이 재생돼요.
            </p>
          )}
        </div>
      </div>
    </Dialog>
  );
}
