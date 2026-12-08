/** 목록 항목 카드: 작품 카드, 프리셋 카드, 원형(협업·패키지), 게시글, 경력 */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { useSite } from '../app/ctx';
import type { Block, CareerItem, CollabItem, Item, List, PackageItem, PostItem, PresetItem, WorkItem } from '../shared/types';
import { coverOf, isVideoLink } from '../shared/media';
import { fmtDate, fmtPrice, fmtYm } from '../shared/format';
import { safeUrl } from '../shared/href';
import { Img, Tag } from './ui';
import { Icon } from './Icon';

export const AUD_LABEL = { company: '기업', personal: '개인' } as const;

export function catName(list: List, id: string | null): string {
  if (!id) return '';
  return list.categories.find((c) => c.id === id)?.name ?? '';
}

/** 항목의 카테고리 이름들 (목록의 카테고리 순서, 지워진 카테고리는 뺀다) */
export function catNames(list: List, ids: string[]): string[] {
  return list.categories.filter((c) => ids.includes(c.id)).map((c) => c.name);
}

/** 카테고리 태그들 (포인트 색) */
export function CatTags({ list, ids }: { list: List; ids: string[] }) {
  return (
    <>
      {catNames(list, ids).map((n) => (
        <Tag label={n} accent />
      ))}
    </>
  );
}

/** 편집 모드: 숨긴 항목은 흐리게 + 수정·숨기기·삭제 */
export function ItemFrame({
  list,
  item,
  block,
  class: cls,
  children,
}: {
  list: List;
  item: Item;
  block: Block;
  class?: string;
  children: ComponentChildren;
}) {
  const { edit } = useSite();
  return (
    <div class={`it${item.hidden ? ' it--hidden' : ''}${cls ? ' ' + cls : ''}`}>
      {children}
      {edit && <edit.ItemTools list={list} item={item} block={block} />}
    </div>
  );
}

const RATIO: Record<string, string> = { '4:3': '4 / 3', '16:9': '16 / 9', '1:1': '1 / 1', '3:4': '3 / 4' };

export function WorkCard({ list, item, onOpen, big }: { list: List; item: WorkItem; onOpen: () => void; big?: boolean }) {
  const { mediaBase } = useSite();
  const cover = coverOf(mediaBase, item.thumb, item.gallery);
  const isVideo = item.gallery.some(isVideoLink);
  const ratio = RATIO[list.thumbRatio ?? '4:3'];
  return (
    <button type="button" class={`wcard${big ? ' wcard--big' : ''}`} onClick={onOpen}>
      <div class="wcard__th" style={{ aspectRatio: ratio }}>
        <Img src={cover} alt={item.title} />
        {isVideo && (
          <span class="playdot" aria-hidden="true">
            <Icon name="play" size={18} fill stroke={1.5} />
          </span>
        )}
        {item.duration && <span class="dur">{item.duration}</span>}
      </div>
      <div class="wcard__b">
        <strong class="wcard__t">{item.title || '제목 없음'}</strong>
        <div class="meta">
          {item.client && <span>{item.client}</span>}
          {item.client && item.date && <i class="dot" />}
          {item.date && <span class="meta__d">{fmtDate(item.date)}</span>}
        </div>
        <div class="tags">
          <CatTags list={list} ids={item.categoryIds} />
          <Tag label={AUD_LABEL[item.audience]} />
        </div>
      </div>
    </button>
  );
}

export function presetPriceLabel(it: PresetItem): string {
  const ps = [it.prices.personal.price, it.prices.company.price].filter((p): p is number => p != null);
  if (!ps.length) return '';
  const min = Math.min(...ps);
  return ps.length > 1 && Math.max(...ps) !== min ? `${fmtPrice(min)}~` : fmtPrice(min);
}

export function presetBuyUrl(it: PresetItem): string {
  return it.prices.personal.url || it.prices.company.url || '';
}

export function PresetCard({
  list,
  item,
  onOpen,
  linkMode,
}: {
  list: List;
  item: PresetItem;
  onOpen: () => void;
  linkMode: boolean;
}) {
  const { mediaBase, edit } = useSite();
  const cover = coverOf(mediaBase, item.thumb, item.gallery);
  const url = presetBuyUrl(item);
  const body = (
    <>
      <div class="pcard__th">
        <Img src={cover} alt={item.title} />
        {item.badge && <span class="badge">{item.badge}</span>}
        <span class="pcard__cta">
          {linkMode && url ? '구매 페이지로 이동' : '자세히 보기'}
          <Icon name={linkMode && url ? 'arrowUpRight' : 'arrowRight'} size={15} stroke={2.2} />
        </span>
      </div>
      <div class="pcard__b">
        <div class="tags">
          <CatTags list={list} ids={item.categoryIds} />
        </div>
        <strong class="pcard__t">{item.title || '제목 없음'}</strong>
        {item.compat && <span class="pcard__c">{item.compat.split(',').map((s) => s.trim()).filter(Boolean).join(' · ')}</span>}
        <div class="pcard__p">
          <span>{presetPriceLabel(item)}</span>
          <Icon name="arrowUpRight" size={18} stroke={2} />
        </div>
      </div>
    </>
  );
  if (linkMode && url && !edit)
    return (
      <a class="pcard" href={safeUrl(url)} target="_blank" rel="noopener noreferrer">
        {body}
      </a>
    );
  return (
    <button type="button" class="pcard" onClick={onOpen}>
      {body}
    </button>
  );
}

/** 원형 이미지 + 이름 + 보조 글씨. 협업은 링크, 패키지는 상세 창 */
export function CircleItem({ list, item, onOpen }: { list: List; item: CollabItem | PackageItem; onOpen: () => void }) {
  const { edit } = useSite();
  const [revealed, setRevealed] = useState(false);
  const isCollab = item.kind === 'collab';
  const sub = isCollab
    ? [...catNames(list, item.categoryIds), AUD_LABEL[item.audience]].filter(Boolean).join(' · ')
    : [...catNames(list, item.categoryIds), item.priceFrom].filter(Boolean).join(' · ');
  const benefit = isCollab ? item.benefit : '';
  const inner = (
    <>
      <span class="circ__av">
        <Img media={item.avatar} alt={item.name} />
      </span>
      <strong class="circ__n">{item.name || '이름 없음'}</strong>
      {sub && <span class="circ__s">{sub}</span>}
      {benefit && (
        <span class="circ__bn">
          <Icon name="percent" size={14} stroke={2} />
          {benefit}
        </span>
      )}
    </>
  );
  if (isCollab && item.url && !edit) {
    return (
      <a
        class={`circ${revealed ? ' circ--rev' : ''}`}
        href={safeUrl(item.url)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          // 터치 기기: 처음 누르면 혜택 문구, 한 번 더 누르면 링크
          if (benefit && !revealed && matchMedia('(hover: none)').matches) {
            e.preventDefault();
            setRevealed(true);
          }
        }}
      >
        {inner}
      </a>
    );
  }
  return (
    <button type="button" class="circ" onClick={onOpen}>
      {inner}
    </button>
  );
}

export function PostRow({ list, item, onOpen }: { list: List; item: PostItem; onOpen: () => void }) {
  return (
    <button type="button" class="prow" onClick={onOpen}>
      <span class="prow__d">{fmtDate(item.date)}</span>
      <span class="prow__t">
        {item.pinned && (
          <span class="pin">
            <Icon name="pin" size={13} stroke={2} />
            고정
          </span>
        )}
        <strong>{item.title || '제목 없음'}</strong>
      </span>
      <Tag label={catNames(list, item.categoryIds).join(' · ')} accent />
      <Icon name="chevronRight" size={18} stroke={2} class="prow__a" />
    </button>
  );
}

export function PostCard({ list, item, onOpen }: { list: List; item: PostItem; onOpen: () => void }) {
  return (
    <button type="button" class="wcard pcardpost" onClick={onOpen}>
      <div class="wcard__th" style={{ aspectRatio: '16 / 9' }}>
        <Img media={item.cover} alt={item.title} />
        {item.pinned && <span class="badge">고정</span>}
      </div>
      <div class="wcard__b">
        <strong class="wcard__t">{item.title || '제목 없음'}</strong>
        <div class="meta">
          <span class="meta__d">{fmtDate(item.date)}</span>
        </div>
        <div class="tags">
          <CatTags list={list} ids={item.categoryIds} />
        </div>
      </div>
    </button>
  );
}

export function CareerRow({ item, first }: { item: CareerItem; first: boolean }) {
  return (
    <div class="crow">
      <span class={`crow__ym${first ? ' crow__ym--on' : ''}`}>{fmtYm(item.ym)}</span>
      <span class="crow__tx">
        <strong>{item.title}</strong>
        {item.desc && <span class="crow__d">{item.desc}</span>}
      </span>
      <Tag label={item.tag} />
    </div>
  );
}
