/**
 * 사이트 위에 얹는 편집 도구 (EditApi 구현).
 * 줄 도구 · 블록 머리표 · 빈 칸 · 항목 버튼 · '+ 추가' 칸 · 카테고리 고치기 · 꺼내 둔 블록
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { EditApi } from '../app/ctx';
import { Icon } from '../components/Icon';
import type { Block, Item, List, ListBlock, RowLayout } from '../shared/types';
import { BLOCK_LABEL, BLOCK_LIST_KINDS, blockFitMessage, blockFitsCell, cellWidths, isListBlockType, LAYOUT_LABEL, LAYOUTS, LIST_KIND_LABEL } from '../shared/defaults';
import { manualOrder, store } from './store';
import { useEd } from './ectx';
import { BlockPicker } from './BlockPicker';
import { PickerDialog } from './Picker';
import { ItemForm } from './ItemForm';
import { CategoryDialog } from './Categories';
import { RichInline } from './rich/RichInline';
import { plainLine } from '../shared/rich';
import { defaultRowBg, ROW_BGS, rowBg } from '../shared/rowbg';
import { NavDialog, NavInput } from './NavDialog';
import type { Page } from '../shared/types';

// ---------- 끌기 상태 (한 번에 하나) ----------

type Drag = { kind: 'row'; index: number } | { kind: 'block'; blockId: string; type: Block['type'] } | { kind: 'item'; listId: string; itemId: string } | null;
let drag: Drag = null;
function startDrag(d: Drag, e: DragEvent) {
  drag = d;
  e.dataTransfer?.setData('text/x-yerin', d?.kind ?? '');
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  document.documentElement.classList.add(`edrag-${d?.kind}`);
}
function endDrag() {
  if (drag) document.documentElement.classList.remove(`edrag-${drag.kind}`);
  drag = null;
}
/** 끌기가 어디서 끝나든(놓을 수 없는 곳 포함) 표시를 지운다 */
function useDragClear(active: unknown, clear: () => void) {
  useEffect(() => {
    if (!active) return;
    const h = () => clear();
    document.addEventListener('dragend', h);
    document.addEventListener('drop', h);
    return () => {
      document.removeEventListener('dragend', h);
      document.removeEventListener('drop', h);
    };
  }, [active]);
}

// ---------- 칸 모양 아이콘 ----------

export function LayoutIcon({ layout, on }: { layout: RowLayout; on?: boolean }) {
  const parts = layout.split('-').map(Number);
  const sum = parts.reduce((a, b) => a + b, 0);
  return (
    <span class={`elay${on ? ' elay--on' : ''}`}>
      {parts.map((n) => (
        <i style={{ flex: n / sum }} />
      ))}
    </span>
  );
}

// ---------- 줄 ----------

/** 줄 도구의 배경색 고르기. 준비된 색 · 직접 고르기 · 기본으로 */
function RowBgPicker({ row, index }: { row: import('../shared/types').Row; index: number }) {
  const ed = useEd();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const cur = rowBg(row);
  const def = ROW_BGS.find((p) => p.id === defaultRowBg(row));
  const picked = row.bg ?? def?.id;
  const set = (bg: string | null) => store.setRowBg(ed.pageId, index, bg);
  return (
    <div class="erow__dd" ref={ref}>
      <button type="button" class={`erow__btn${open ? ' erow__btn--on' : ''}`} title="줄 배경색" aria-label="줄 배경색" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span class="erow__sw" style={{ background: cur.color }} />
      </button>
      {open && (
        <div class="ebg" role="dialog" aria-label="줄 배경색">
          <b class="ebg__t">줄 배경색</b>
          <div class="ebg__sws">
            {ROW_BGS.map((p) => (
              <button type="button" class={`ebg__sw${picked === p.id ? ' on' : ''}`} aria-pressed={picked === p.id} aria-label={p.label} onClick={() => set(p.id)}>
                <i style={{ background: p.color }} />
                <small>{p.label}</small>
              </button>
            ))}
          </div>
          <label class={`ebg__custom${row.bg?.startsWith('#') ? ' on' : ''}`}>
            <input type="color" aria-label="직접 고르기" value={cur.color} onChange={(e) => set((e.currentTarget as HTMLInputElement).value.toLowerCase())} />
            <span>직접 고르기</span>
            {row.bg?.startsWith('#') && <code>{row.bg}</code>}
          </label>
          <p class="ebg__note">밝은 색을 고르면 이 줄의 글자가 자동으로 어두워져요.</p>
          <button type="button" class="ebg__reset" disabled={!row.bg} onClick={() => set(null)}>
            기본 색으로 ({def?.label})
          </button>
        </div>
      )}
    </div>
  );
}

/** 줄 도구의 '이동 박스' (메뉴페이지에서만): 이 줄의 박스 글자만 고치는 작은 칸 */
function RowNavButton({ row }: { row: import('../shared/types').Row }) {
  const ed = useEd();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') setOpen(false);
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const page = store.page(ed.pageId);
  if (!page) return null;
  return (
    <div class="erow__dd" ref={ref}>
      <button
        type="button"
        class={`erow__btn erow__nav${row.nav ? ' erow__nav--on' : ''}${open ? ' erow__btn--on' : ''}`}
        title={row.nav ? `이동 박스: ${row.nav}` : '이동 박스에 안 보임'}
        aria-label="이동 박스"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="menu" size={15} stroke={2.2} />
        <span>{row.nav ? row.nav : '이동 박스'}</span>
      </button>
      {open && (
        <div class="ebg enavpop" role="dialog" aria-label="이동 박스 글자">
          <b class="ebg__t">이동 박스 글자</b>
          <NavInput page={page} row={row} autoFocus />
          <p class="ebg__note">비우면 이동 박스에서 빠져요 · 20자까지</p>
          <button
            type="button"
            class="ebg__reset"
            onClick={() => {
              setOpen(false);
              ed.open((close) => <NavDialog pageId={page.id} onClose={close} />);
            }}
          >
            모든 줄 한꺼번에 고치기
          </button>
        </div>
      )}
    </div>
  );
}

/** 사이트의 이동 박스 아래에 붙는 '이동 박스 고치기' */
function NavTools({ page }: { page: Page }) {
  const ed = useEd();
  return (
    <button type="button" class="enavtools" onClick={() => ed.open((close) => <NavDialog pageId={page.id} onClose={close} />)}>
      <Icon name="edit" size={13} />
      이동 박스 고치기
    </button>
  );
}

function RowFrame({ row, index, children }: { row: import('../shared/types').Row; index: number; children: ComponentChildren }) {
  const ed = useEd();
  const [over, setOver] = useState<'before' | 'after' | null>(null);
  const [adding, setAdding] = useState(false);
  useDragClear(over, () => setOver(null));
  const isHero = row.layout === '1' && row.cells[0]?.type === 'hero';
  const remove = async () => {
    const n = row.cells.filter(Boolean).length;
    const ok = await ed.confirm({
      title: '이 줄을 지울까요?',
      body: n ? `줄 안의 블록 ${n}개는 지우지 않고 '꺼내 둔 블록'으로 옮겨요.` : undefined,
      ok: '줄 지우기',
      danger: true,
    });
    if (ok) store.deleteRow(ed.pageId, index);
  };
  return (
    <div
      class={`erow${isHero ? ' erow--hero' : ''}${over ? ` erow--drop-${over}` : ''}`}
      onDragOver={(e) => {
        if (drag?.kind !== 'row') return;
        e.preventDefault();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        setOver(e.clientY < r.top + r.height / 2 ? 'before' : 'after');
      }}
      onDragLeave={(e) => {
        if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(null);
      }}
      onDrop={(e) => {
        if (drag?.kind !== 'row') return;
        e.preventDefault();
        const to = over === 'after' ? index + 1 : index;
        store.moveRow(ed.pageId, drag.index, to);
        setOver(null);
        endDrag();
      }}
    >
      <div class="erow__tools">
        <span
          class="erow__grip"
          draggable
          title="끌어서 줄 순서 바꾸기"
          onDragStart={(e) => startDrag({ kind: 'row', index }, e)}
          onDragEnd={() => {
            endDrag();
            setOver(null);
          }}
        >
          <Icon name="grip" size={15} stroke={3} />
          <b>줄 {index + 1}</b>
        </span>
        <i class="erow__sep" />
        {LAYOUTS.map((l) => (
          <button
            type="button"
            class="erow__lay"
            title={LAYOUT_LABEL[l]}
            aria-pressed={l === row.layout}
            onClick={() => {
              if (l === row.layout) return;
              const moved = store.setLayout(ed.pageId, index, l);
              if (moved) ed.toast(`블록 ${moved}개를 '꺼내 둔 블록'으로 옮겼어요`, 'warn');
            }}
          >
            <LayoutIcon layout={l} on={l === row.layout} />
          </button>
        ))}
        <i class="erow__sep" />
        {!isHero && <RowBgPicker row={row} index={index} />}
        {store.page(ed.pageId)?.kind === 'menu' && <RowNavButton row={row} />}
        <button type="button" class="erow__btn" title="줄 지우기" onClick={remove}>
          <Icon name="trash" size={15} stroke={2.2} />
        </button>
      </div>
      {children}
      <div class="erow__add">
        {adding ? (
          <AddRowMenu
            onPick={(l) => {
              store.addRow(ed.pageId, index + 1, l);
              setAdding(false);
            }}
            onClose={() => setAdding(false)}
          />
        ) : (
          <button type="button" class="epill" onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} stroke={2.6} />줄 추가
          </button>
        )}
      </div>
    </div>
  );
}

export function AddRowMenu({ onPick, onClose }: { onPick: (l: RowLayout) => void; onClose: () => void }) {
  return (
    <div class="eaddrow" onMouseLeave={onClose}>
      <span>칸 나누기를 고르세요</span>
      {LAYOUTS.map((l) => (
        <button type="button" onClick={() => onPick(l)} title={LAYOUT_LABEL[l]}>
          <LayoutIcon layout={l} />
          <small>{LAYOUT_LABEL[l]}</small>
        </button>
      ))}
      <button type="button" class="eaddrow__x" onClick={onClose} title="닫기">
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}

// ---------- 칸 · 블록 머리표 ----------

function blockName(b: Block): string {
  const kinds = BLOCK_LIST_KINDS[b.type];
  if (kinds && isListBlockType(b.type)) {
    const s = (b as ListBlock).props.source;
    const names = s.mode === 'auto' ? s.listIds.map((id) => store.lists[id]?.list.name).filter(Boolean) : ['직접 고르기'];
    if (names.length) return `${BLOCK_LABEL[b.type]} · ${names.join(', ')}`;
  }
  return BLOCK_LABEL[b.type];
}

function CellFrame({
  row,
  rowIndex,
  cellIndex,
  width,
  block,
  children,
}: {
  row: import('../shared/types').Row;
  rowIndex: number;
  cellIndex: number;
  width: import('../shared/defaults').CellWidth;
  block: Block | null;
  children: ComponentChildren;
}) {
  const ed = useEd();
  const [over, setOver] = useState<'ok' | 'bad' | null>(null);
  const [badMsg, setBadMsg] = useState('');
  useDragClear(over, () => setOver(null));
  const selected = !!block && ed.panelBlockId === block.id;

  const onDragOver = (e: DragEvent) => {
    if (drag?.kind !== 'block' || (block && drag.blockId === block.id)) return;
    if (blockFitsCell(drag.type, width)) {
      e.preventDefault();
      setOver('ok');
    } else {
      setOver('bad');
      setBadMsg(blockFitMessage(drag.type));
    }
  };
  const onDrop = (e: DragEvent) => {
    if (drag?.kind !== 'block') return;
    e.preventDefault();
    const msg = store.moveBlock(drag.blockId, ed.pageId, rowIndex, cellIndex);
    if (msg) ed.toast(msg, 'warn');
    endDrag();
    setOver(null);
  };
  const leave = (e: DragEvent) => {
    if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(null);
  };

  if (!block)
    return (
      <div class={`ecell ecell--empty${over ? ` ecell--${over}` : ''}`} onDragOver={onDragOver} onDragLeave={leave} onDrop={onDrop}>
        <button type="button" class="ecell__put" onClick={() => ed.open((close) => <BlockPicker pageId={ed.pageId} rowIndex={rowIndex} cellIndex={cellIndex} width={width} onClose={close} />)}>
          <Icon name="plus" size={18} stroke={2.4} />
          <span>블록 넣기</span>
          <small>또는 다른 칸의 블록을 끌어다 놓기</small>
        </button>
        {over === 'bad' && <span class="ecell__bad">{badMsg}</span>}
      </div>
    );

  const kinds = BLOCK_LIST_KINDS[block.type];
  const listBlock = isListBlockType(block.type) ? (block as ListBlock) : null;
  const addLabel = listBlock && kinds ? `${LIST_KIND_LABEL[kinds[0]]} 추가` : null;
  return (
    <div
      class={`ecell${selected ? ' ecell--sel' : ''}${over ? ` ecell--${over}` : ''}${row.layout === '1' && block.type === 'hero' ? ' ecell--hero' : ''}`}
      onDragOver={onDragOver}
      onDragLeave={leave}
      onDrop={onDrop}
    >
      <div class="ehead">
        <span
          class="ehead__grip"
          draggable
          title="끌어서 다른 칸으로 옮기기"
          onDragStart={(e) => startDrag({ kind: 'block', blockId: block.id, type: block.type }, e)}
          onDragEnd={() => {
            endDrag();
            setOver(null);
          }}
        >
          <Icon name="grip" size={14} stroke={3} />
          <span>{blockName(block)}</span>
        </span>
        {listBlock && addLabel && <AddButton block={listBlock} label={addLabel} compact />}
        <button type="button" class="ehead__b" title="블록 설정" onClick={() => ed.openPanel(selected ? null : block.id)}>
          <Icon name="settings" size={14} stroke={2.2} />
        </button>
        <button
          type="button"
          class="ehead__b"
          title="칸에서 빼기 (꺼내 둔 블록으로)"
          onClick={() => {
            store.toShelf(block.id);
            if (selected) ed.openPanel(null);
            ed.toast("'꺼내 둔 블록'으로 옮겼어요. 페이지 맨 아래에 있어요.");
          }}
        >
          <Icon name="x" size={14} stroke={2.4} />
        </button>
      </div>
      {children}
      {over === 'bad' && <span class="ecell__bad">{badMsg}</span>}
    </div>
  );
}

// ---------- 항목 ----------

function sortedManually(block: Block, list: List): boolean {
  if (!isListBlockType(block.type)) return false;
  const s = (block as ListBlock).props.source;
  return s.mode === 'auto' && s.sort === 'manual' && s.listIds.length === 1 && s.listIds[0] === list.id;
}

function ItemTools({ list, item, block }: { list: List; item: Item; block: Block }) {
  const ed = useEd();
  const [over, setOver] = useState(false);
  const canDrag = sortedManually(block, list);
  useDragClear(over, () => setOver(false));
  const trash = async () => {
    const ok = await ed.confirm({
      title: '휴지통으로 옮길까요?',
      body: `30일 동안 '사이트 설정 → 보관함 → 휴지통'에서 되살릴 수 있어요.`,
      ok: '휴지통으로',
      danger: true,
    });
    if (ok) {
      store.trashItem(list.id, item);
      ed.toast('휴지통으로 옮겼어요');
    }
  };
  return (
    <div
      class={`eitem${over ? ' eitem--over' : ''}`}
      onDragOver={(e) => {
        if (drag?.kind === 'item' && drag.listId === list.id && drag.itemId !== item.id && canDrag) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (drag?.kind !== 'item') return;
        e.preventDefault();
        store.reorderItem(list.id, drag.itemId, item.id);
        setOver(false);
        endDrag();
      }}
    >
      {item.hidden && (
        <span class="eitem__hid">
          <Icon name="eyeOff" size={12} stroke={2.2} />
          숨김
        </span>
      )}
      <div class="eitem__acts">
        {canDrag && (
          <span class="eitem__b eitem__grip" draggable title="끌어서 순서 바꾸기" onDragStart={(e) => startDrag({ kind: 'item', listId: list.id, itemId: item.id }, e)} onDragEnd={endDrag}>
            <Icon name="grip" size={13} stroke={3} />
          </span>
        )}
        <button type="button" class="eitem__b" onClick={() => ed.open((close) => <ItemForm listId={list.id} item={item} onClose={close} />)}>
          <Icon name="edit" size={13} stroke={2.2} />
          수정
        </button>
        <button type="button" class="eitem__b" onClick={() => store.setHidden(list.id, item, !item.hidden)}>
          <Icon name={item.hidden ? 'eye' : 'eyeOff'} size={13} stroke={2.2} />
          {item.hidden ? '보이기' : '숨기기'}
        </button>
        <button type="button" class="eitem__b eitem__b--danger" onClick={trash}>
          <Icon name="trash" size={13} stroke={2.2} />
          삭제
        </button>
      </div>
    </div>
  );
}

/** 블록이 보여 주는 목록에 새 항목 넣기 (직접 고르기 블록은 고르기 창) */
function addTarget(block: ListBlock): { listId: string | null; categoryId: string | null; manual: boolean } {
  const s = block.props.source;
  if (s.mode === 'manual') return { listId: null, categoryId: null, manual: true };
  return { listId: s.listIds.find((id) => store.lists[id]) ?? null, categoryId: s.categoryId, manual: false };
}

function AddButton({ block, label, compact }: { block: ListBlock; label: string; compact?: boolean }) {
  const ed = useEd();
  const t = addTarget(block);
  const onClick = (e: MouseEvent) => {
    e.stopPropagation();
    if (t.manual) return ed.open((close) => <PickerDialog blockId={block.id} onClose={close} />);
    if (!t.listId) return ed.openPanel(block.id);
    ed.open((close) => <ItemForm listId={t.listId!} categoryId={t.categoryId} listChoices={block.props.source.mode === 'auto' ? block.props.source.listIds : undefined} onClose={close} />);
  };
  if (compact)
    return (
      <button type="button" class="ehead__add" onClick={onClick}>
        <Icon name="plus" size={12} stroke={3} />
        {t.manual ? '고르기' : label}
      </button>
    );
  return null;
}

function AddTile({ block, variant }: { block: ListBlock; variant: 'card' | 'preset' | 'circle' | 'row' | 'table' }) {
  const ed = useEd();
  const t = addTarget(block);
  const kind = BLOCK_LIST_KINDS[block.type]?.[0];
  const kindLabel = t.listId ? LIST_KIND_LABEL[store.lists[t.listId]?.list.kind ?? kind ?? 'work'] : kind ? LIST_KIND_LABEL[kind] : '항목';
  const label = t.manual ? '항목 고르기' : `${kindLabel} 추가`;
  const open = () => {
    if (t.manual) return ed.open((close) => <PickerDialog blockId={block.id} onClose={close} />);
    if (!t.listId) return ed.openPanel(block.id);
    ed.open((close) => <ItemForm listId={t.listId!} categoryId={t.categoryId} listChoices={block.props.source.mode === 'auto' ? block.props.source.listIds : undefined} onClose={close} />);
  };
  return (
    <button type="button" class={`eadd eadd--${variant}`} onClick={open}>
      <span class="eadd__in">
        <Icon name="plus" size={variant === 'row' ? 16 : 22} stroke={2.4} />
        <span>{label}</span>
      </span>
    </button>
  );
}

// ---------- 카테고리 ----------

function CategoryTools({ list }: { list: List; block: Block }) {
  const ed = useEd();
  return (
    <span class="ecat">
      <button type="button" class="ecat__b" onClick={() => ed.open((close) => <CategoryDialog listId={list.id} onClose={close} startAdding />)}>
        <Icon name="plus" size={12} stroke={3} />
        카테고리
      </button>
      {list.categories.length > 0 && (
        <button type="button" class="ecat__b ecat__b--ghost" onClick={() => ed.open((close) => <CategoryDialog listId={list.id} onClose={close} />)}>
          <Icon name="edit" size={12} stroke={2.4} />
          고치기
        </button>
      )}
    </span>
  );
}

function PickButton({ block, label }: { block: Block; label: string }) {
  const ed = useEd();
  return (
    <button type="button" class="epill epill--float" onClick={() => ed.open((close) => <PickerDialog blockId={block.id} onClose={close} />)}>
      <Icon name="sliders" size={14} stroke={2.4} />
      {label}
    </button>
  );
}

// ---------- 페이지 아래: 줄 추가 · 꺼내 둔 블록 ----------

export function PageBottom() {
  const ed = useEd();
  const page = store.page(ed.pageId);
  const [adding, setAdding] = useState(false);
  if (!page) return null;
  return (
    <div class="epage-end">
      <div class="epage-end__add">
        {adding ? (
          <AddRowMenu
            onPick={(l) => {
              store.addRow(page.id, page.rows.length, l);
              setAdding(false);
            }}
            onClose={() => setAdding(false)}
          />
        ) : (
          <button type="button" class="epill" onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} stroke={2.6} />
            {page.rows.length ? '맨 아래에 줄 추가' : '첫 줄 만들기'}
          </button>
        )}
      </div>
      <Shelf />
    </div>
  );
}

function Shelf() {
  const ed = useEd();
  const page = store.page(ed.pageId);
  const [over, setOver] = useState(false);
  useDragClear(over, () => setOver(false));
  if (!page) return null;
  return (
    <div
      class={`eshelf${over ? ' eshelf--over' : ''}`}
      onDragOver={(e) => {
        if (drag?.kind === 'block' && !page.shelf.some((b) => b.id === (drag as { blockId: string }).blockId)) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (drag?.kind !== 'block') return;
        e.preventDefault();
        store.toShelf(drag.blockId);
        endDrag();
        setOver(false);
      }}
    >
      <div class="eshelf__h">
        <strong>
          <Icon name="box" size={16} stroke={2.2} />
          꺼내 둔 블록
          <span class="ebadge">{page.shelf.length}</span>
        </strong>
        <span>칸에서 뺀 블록이에요. 빈 칸으로 다시 끌어다 놓거나, 여기서 완전히 지울 수 있어요. 방문자에게는 보이지 않아요.</span>
      </div>
      {page.shelf.length > 0 && (
        <div class="eshelf__list">
          {page.shelf.map((b) => (
            <span class="eshelf__b" draggable onDragStart={(e) => startDrag({ kind: 'block', blockId: b.id, type: b.type }, e)} onDragEnd={endDrag}>
              <Icon name="grip" size={14} stroke={3} />
              <span>
                {BLOCK_LABEL[b.type]}
                {plainLine(b.head.title) ? ` · ${plainLine(b.head.title).replace(/\n/g, ' ')}` : ''}
              </span>
              <button
                type="button"
                title="완전히 지우기"
                onClick={async () => {
                  const ok = await ed.confirm({ title: '이 블록을 완전히 지울까요?', body: '블록만 지워요. 목록의 항목과 이미지는 그대로 남아요. 게시 기록으로 되돌릴 수 있어요.', ok: '지우기', danger: true });
                  if (ok) store.deleteFromShelf(b.id);
                }}
              >
                <Icon name="trash" size={14} stroke={2.2} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- EditApi ----------

export function makeEditApi(open: (list: List, item: Item) => void): EditApi {
  return {
    updateBlock: (id, fn) => store.updateBlock(id, fn),
    RichEdit: RichInline,
    RowFrame,
    CellFrame,
    ItemTools,
    AddTile,
    CategoryTools,
    PickButton,
    NavTools,
    editItem: open,
  };
}

export function cellWidthOf(layout: RowLayout, i: number) {
  return cellWidths(layout)[i];
}

export { manualOrder };
