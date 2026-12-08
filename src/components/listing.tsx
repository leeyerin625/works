/** 목록 블록 공통: 제목줄, 필터 막대, 항목 고르기 상태, 더보기, 가로 넘기기 */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useSite } from '../app/ctx';
import type { Audience, Block, BlockHead, List, ListBlock, SourceSort } from '../shared/types';
import { isEmptyLine } from '../shared/rich';
import { RTxt } from './richtext';
import { categoryCounts, hasAudience, selectItems, type Selected, type ViewFilter } from '../shared/select';
import { Btn, Chip, Dropdown, IconBtn, Segmented, Txt } from './ui';
import { Icon } from './Icon';

export function useHeadSetter(block: Block) {
  const { edit } = useSite();
  return <K extends keyof BlockHead>(key: K): ((v: NonNullable<BlockHead[K]>) => void) | null =>
    edit ? (v) => edit.updateBlock(block.id, (b) => ({ ...b, head: { ...b.head, [key]: v } }) as Block) : null;
}

/**
 * 작은 주의 문구 (모든 블록 공통, head.caution). 비어 있으면 안 보인다.
 * placeholder를 주면 편집 화면에서 비어 있어도 자리를 보여 준다 (글+이미지 블록).
 */
export function CautionView({ block, placeholder }: { block: Block; placeholder?: string }) {
  const { edit } = useSite();
  const set = useHeadSetter(block);
  const v = block.head.caution ?? { c: [] };
  if (isEmptyLine(v) && !(edit && placeholder)) return null;
  return (
    <p class="notice bcaution">
      <Icon name="info" size={16} stroke={2} />
      <RTxt v={v} set={set('caution')} placeholder={placeholder ?? '작은 주의 문구'} />
    </p>
  );
}

/** 블록 제목줄: 영문 작은 제목 + 제목 + 설명 + 작은 주의 문구 (+ 오른쪽) */
export function BlockHeadView({
  block,
  right,
  size = 'md',
  class: cls,
}: {
  block: Block;
  right?: ComponentChildren;
  size?: 'md' | 'lg';
  class?: string;
}) {
  const { edit } = useSite();
  const set = useHeadSetter(block);
  const h = block.head;
  if (!edit && !h.eyebrow && isEmptyLine(h.title) && isEmptyLine(h.desc) && isEmptyLine(h.caution) && !right) return null;
  return (
    <div class={`bhead bhead--${size}${cls ? ' ' + cls : ''}`}>
      <div class="bhead__l">
        <Txt v={h.eyebrow ?? ''} set={set('eyebrow')} class="eyebrow" placeholder="영문 작은 제목" />
        <RTxt v={h.title ?? { c: [] }} set={set('title')} as="h2" class="bhead__t" placeholder="제목" />
        <RTxt v={h.desc ?? { c: [] }} set={set('desc')} as="p" class="bhead__d" placeholder="설명 한 줄" />
        <CautionView block={block} />
      </div>
      {right && <div class="bhead__r">{right}</div>}
    </div>
  );
}

export interface ListState {
  /** 필터까지 적용한 전체 */
  all: Selected[];
  /** 지금 화면에 보이는 것 */
  shown: Selected[];
  filter: ViewFilter;
  setFilter: (f: Partial<ViewFilter>) => void;
  /** 필터 막대를 쓸 수 있는 하나뿐인 목록 */
  singleList: List | null;
  counts: Map<string | null, number>;
  more: () => void;
  canMore: boolean;
  /** 필터 전 전체 개수 */
  total: number;
}

export function useListState(block: ListBlock): ListState {
  const { data, edit } = useSite();
  const s = block.props;
  const [filter, setF] = useState<ViewFilter>({ categoryId: null, audience: null, sort: null });
  const [count, setCount] = useState(s.limit);
  useEffect(() => setCount(s.limit), [s.limit]);
  const singleList =
    s.source.mode === 'auto' && s.source.listIds.length === 1 ? data.lists[s.source.listIds[0]]?.list ?? null : null;
  // 경력은 직접 고른 것도 년·월 최신순
  const opts = { includeHidden: !!edit, sortManual: block.type === 'career' ? ('new' as const) : undefined };
  const base = useMemo(() => selectItems(data.lists, s, { ...filter, categoryId: null, audience: null }, opts), [data, s, filter.sort, !!edit]);
  const all = useMemo(() => selectItems(data.lists, s, filter, opts), [data, s, filter, !!edit]);
  const counts = useMemo(() => categoryCounts(base), [base]);
  const limit = s.limit > 0 ? count : Infinity;
  return {
    all,
    shown: all.slice(0, limit),
    filter,
    setFilter: (f) => {
      setF((old) => ({ ...old, ...f }));
      setCount(s.limit);
    },
    singleList,
    counts,
    more: () => setCount((c) => c + (s.limit || 9)),
    canMore: s.more === 'loadMore' && s.limit > 0 && all.length > count,
    total: base.length,
  };
}

const SORT_LABEL: Record<SourceSort, string> = { new: '최신순', old: '오래된순', manual: '추천순' };

/** 카테고리 칩 + 기업/개인 + 정렬 */
export function FilterBar({
  block,
  st,
  style = 'row',
}: {
  block: ListBlock;
  st: ListState;
  /** row: 칩 왼쪽·조절 오른쪽 (Design 페이지) / inline: 칩 뒤에 기업·개인 칩 (Home) */
  style?: 'row' | 'inline';
}) {
  const { edit } = useSite();
  const list = st.singleList;
  if (!block.props.filterBar || !list) return null;
  const src = block.props.source;
  const fixedCat = src.mode === 'auto' ? src.categoryId : null;
  const showChips = !fixedCat && (list.categories.length > 0 || !!edit);
  const showAud = hasAudience(list.kind);
  const dated = list.kind === 'work' || list.kind === 'post';
  const sortValue: SourceSort = st.filter.sort ?? (src.mode === 'auto' ? src.sort : 'new');
  const hasNone = (st.counts.get('__none') ?? 0) > 0;
  const chips = showChips ? (
    <div class="fbar__chips">
      <Chip label="전체" count={style === 'row' ? st.counts.get(null) ?? 0 : undefined} active={!st.filter.categoryId} onClick={() => st.setFilter({ categoryId: null })} />
      {list.categories.map((c) => (
        <Chip
          label={c.name}
          count={style === 'row' ? st.counts.get(c.id) ?? 0 : undefined}
          active={st.filter.categoryId === c.id}
          onClick={() => st.setFilter({ categoryId: c.id })}
        />
      ))}
      {edit && hasNone && (
        <Chip label="카테고리 없음" active={st.filter.categoryId === '__none'} onClick={() => st.setFilter({ categoryId: '__none' })} />
      )}
      {edit && <edit.CategoryTools list={list} block={block} />}
    </div>
  ) : null;
  const audLabel = list.kind === 'preset' ? ['기업용', '개인용'] : ['기업', '개인'];
  if (style === 'inline') {
    return (
      <div class="fbar fbar--inline">
        {chips}
        {showAud && (
          <div class="fbar__chips">
            {showChips && <span class="vdiv" aria-hidden="true" />}
            <Chip label={audLabel[0]} active={st.filter.audience === 'company'} onClick={() => st.setFilter({ audience: st.filter.audience === 'company' ? null : 'company' })} />
            <Chip label={audLabel[1]} active={st.filter.audience === 'personal'} onClick={() => st.setFilter({ audience: st.filter.audience === 'personal' ? null : 'personal' })} />
          </div>
        )}
      </div>
    );
  }
  return (
    <div class="fbar fbar--row">
      {chips ?? <div />}
      <div class="fbar__right">
        {showAud && (
          <Segmented<'all' | Audience>
            label="기업 또는 개인"
            items={[
              { value: 'all', label: '전체' },
              { value: 'company', label: audLabel[0] },
              { value: 'personal', label: audLabel[1] },
            ]}
            value={st.filter.audience ?? 'all'}
            onChange={(v) => st.setFilter({ audience: v === 'all' ? null : v })}
          />
        )}
        {dated && (
          <Dropdown<SourceSort>
            label="정렬"
            value={sortValue === 'manual' ? 'new' : sortValue}
            options={[
              { value: 'new', label: SORT_LABEL.new },
              { value: 'old', label: SORT_LABEL.old },
            ]}
            onChange={(v) => st.setFilter({ sort: v })}
          />
        )}
      </div>
    </div>
  );
}

export function MoreButton({ st }: { st: ListState }) {
  if (!st.canMore) return null;
  return (
    <div class="more">
      <Btn kind="ghost" iconRight="chevronDown" onClick={st.more}>
        더보기 <span class="more__n">{st.shown.length} / {st.all.length}</span>
      </Btn>
    </div>
  );
}

export function SeeAll({ block }: { block: ListBlock }) {
  const { data } = useSite();
  const s = block.props;
  if (s.more !== 'link' || !s.morePageId || !data.pages.some((p) => p.id === s.morePageId)) return null;
  return (
    <Btn kind="text" iconRight="arrowRight" href={`page:${s.morePageId}`}>
      전체 보기
    </Btn>
  );
}

export function Empty({ text = '곧 업데이트될 예정이에요.' }: { text?: string }) {
  return (
    <div class="empty">
      <Icon name="sparkle" size={18} />
      <span>{text}</span>
    </div>
  );
}

/** 가로로 넘기기: 화살표 + 진행 막대 */
export function useCarousel() {
  const ref = useRef<HTMLDivElement>(null);
  const [prog, setProg] = useState({ left: 0, width: 1, canPrev: false, canNext: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      const width = el.scrollWidth > 0 ? el.clientWidth / el.scrollWidth : 1;
      setProg({
        left: max > 0 ? (el.scrollLeft / max) * (1 - width) : 0,
        width,
        canPrev: el.scrollLeft > 4,
        canNext: el.scrollLeft < max - 4,
      });
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);
  const go = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const first = el.firstElementChild as HTMLElement | null;
    const step = first ? first.getBoundingClientRect().width + 24 : el.clientWidth * 0.8;
    el.scrollBy({ left: dir * step * Math.max(1, Math.floor(el.clientWidth / step)), behavior: 'smooth' });
  };
  const arrows = (
    <div class="arrows">
      <IconBtn name="chevronLeft" label="이전" onClick={() => go(-1)} disabled={!prog.canPrev} />
      <IconBtn name="chevronRight" label="다음" onClick={() => go(1)} disabled={!prog.canNext} />
    </div>
  );
  const bar = (
    <div class="cprog" aria-hidden="true">
      <div class="cprog__f" style={{ left: `${prog.left * 100}%`, width: `${prog.width * 100}%` }} />
    </div>
  );
  return { ref, arrows, bar, scrollable: prog.canNext || prog.canPrev };
}
