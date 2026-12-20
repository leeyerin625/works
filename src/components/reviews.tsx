/** 후기 목록 블록: 벽돌 카드 + 상세 창 (방문자가 보낸 후기 중 관리자가 공개한 것) */
import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSite } from '../app/ctx';
import type { Item, List, ReviewItem, ReviewsBlock } from '../shared/types';
import { aspect } from '../shared/media';
import { formatYmdDot } from '../shared/review';
import { BlockHeadView, Empty, MoreButton, useListState } from './listing';
import { ItemFrame } from './cards';
import { Btn, Img } from './ui';
import { Icon } from './Icon';
import { GalleryStack } from './modals';

/** 카드 사진의 비율 (너비/높이). 4:5보다 길면 4:5로 자르고, 2:1보다 넓으면 2:1로 자른다 */
function photoRatio(it: ReviewItem): number {
  return Math.min(2, Math.max(0.8, aspect(it.images[0], 4 / 3)));
}

/** 벽돌 배치의 줄 단위 높이(px). 카드는 자기 높이만큼 이 줄을 차지한다 */
const ROW_UNIT = 4;

/**
 * 벽돌 배치: 카드는 목록 순서대로 격자에 놓이고(읽기 · Tab 순서 = 목록 순서), 열 수는 CSS(블록 폭 기준)가 정한다.
 * 카드마다 높이를 재서 grid-row-end: span N을 매긴 뒤 격자를 4px 줄 모드로 바꾼다.
 * 재기 전(서버에서 그린 화면 · JS 전)에는 보통 격자로 보인다. key가 바뀌면(카드 추가 · 순서 변경) 다시 잰다.
 */
export function useMasonry(ref: RefObject<HTMLElement>, key: string): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const grid = ref.current;
    if (!grid) {
      setReady(false);
      return;
    }
    const items = [...grid.children] as HTMLElement[];
    const fit = (el: HTMLElement) => {
      const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
      const h = el.getBoundingClientRect().height;
      el.style.gridRowEnd = `span ${Math.max(1, Math.ceil((h + gap) / ROW_UNIT))}`;
    };
    items.forEach(fit);
    setReady(true);
    if (typeof ResizeObserver === 'undefined') {
      const all = () => items.forEach(fit);
      window.addEventListener('resize', all);
      return () => window.removeEventListener('resize', all);
    }
    // 열 수가 바뀌거나(폭) 글꼴 · 사진이 늦게 들어와 높이가 바뀌면 그 카드만 다시 잰다
    const ro = new ResizeObserver((es) => es.forEach((e) => fit(e.target as HTMLElement)));
    items.forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [key]);
  return ready;
}

function metaLine(it: ReviewItem): string {
  return [it.name, it.menu?.name, it.createdAt ? formatYmdDot(it.createdAt) : ''].filter(Boolean).join(' · ');
}

export function ReviewCard({ item, onOpen }: { list: List; item: ReviewItem; onOpen: () => void }) {
  const first = item.images[0];
  const n = item.images.length;
  return (
    <button type="button" class={`rvc${first ? '' : ' rvc--quote'}`} onClick={onOpen}>
      {first && (
        <div class="rvc__ph" style={{ aspectRatio: String(photoRatio(item)) }}>
          <Img media={first} alt="" />
          {n > 1 && (
            <span class="rvc__n" aria-label={`사진 ${n}장`}>
              <Icon name="image" size={13} />
              {n}
            </span>
          )}
        </div>
      )}
      <div class="rvc__b">
        <p class="rvc__t">{item.text}</p>
        <p class="rvc__m">{metaLine(item)}</p>
      </div>
    </button>
  );
}

export function ReviewDetail({ list, item }: { list: List; item: ReviewItem }) {
  const { ui } = useSite();
  const title = `${item.name}님의 후기 사진`;
  // 사진을 누르면 그 사진부터 크게 보기 (Lightbox는 항목의 gallery[0]을 그린다)
  const zoom = (i: number) =>
    ui.openLightbox(
      item.images.map((m) => ({ list, item: { ...item, title, gallery: [m] } as unknown as Item })),
      i,
    );
  return (
    <article class="rvd">
      {item.images.length > 0 && <GalleryStack entries={item.images} title={title} onOpen={zoom} />}
      <div class="rvd__in">
        <p class="rvd__m">{metaLine(item)}</p>
        <p class="rvd__t">{item.text}</p>
      </div>
    </article>
  );
}

export function Reviews({ block }: { block: ReviewsBlock }) {
  const { ui, edit, data } = useSite();
  const st = useListState(block);
  const ref = useRef<HTMLDivElement>(null);
  // 후기 목록이 아닌 목록이 연결돼 있어도 후기만 그린다 (내용 검사가 알려 준다)
  const shown = st.shown.filter((e) => e.item.kind === 'review');
  const measured = useMasonry(ref, shown.map((e) => e.item.id).join(','));
  const scope = st.all.filter((e) => e.item.kind === 'review').map((e) => e.item.id);
  const canWrite = block.props.writeButton && !!data.config.applyUrl && !!data.config.turnstileSiteKey;
  const write = canWrite ? (
    <Btn kind="primary" size="sm" iconLeft="edit" class="rvl__write" onClick={() => (edit ? ui.toast('편집기에서는 보낼 수 없어요') : ui.openReviewForm())}>
      후기 쓰기
    </Btn>
  ) : null;
  return (
    <div class="lb rvl">
      <BlockHeadView block={block} right={write} />
      {shown.length > 0 && (
        <div class={`rvl__grid${measured ? ' rvl__grid--m' : ''}`} ref={ref}>
          {shown.map((e) => (
            <ItemFrame key={e.item.id} list={e.list} item={e.item} block={block}>
              <ReviewCard
                list={e.list}
                item={e.item as ReviewItem}
                onOpen={() => (edit ? edit.editItem(e.list, e.item) : ui.openItem(e.item.id, scope))}
              />
            </ItemFrame>
          ))}
        </div>
      )}
      {!shown.length && <Empty text="아직 공개된 후기가 없어요. 첫 후기를 남겨 주세요." />}
      <MoreButton st={st} />
    </div>
  );
}
