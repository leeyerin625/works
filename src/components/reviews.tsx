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

/** 차례대로 지금 가장 낮은 열에 넣는다 (같으면 왼쪽). 왼쪽 위부터 읽는 순서가 목록 순서와 거의 같다 */
export function masonry<T>(items: T[], cols: number, weight: (t: T) => number): T[][] {
  const n = Math.max(1, cols);
  const out: T[][] = Array.from({ length: n }, () => []);
  const hs = new Array<number>(n).fill(0);
  for (const it of items) {
    let c = 0;
    for (let i = 1; i < n; i++) if (hs[i] < hs[c] - 1e-9) c = i;
    out[c].push(it);
    hs[c] += weight(it);
  }
  return out;
}

/** 카드 사진의 비율 (너비/높이). 4:5보다 길면 4:5로 자르고, 2:1보다 넓으면 2:1로 자른다 */
function photoRatio(it: ReviewItem): number {
  return Math.min(2, Math.max(0.8, aspect(it.images[0], 4 / 3)));
}

/** 카드 높이 짐작 (카드 폭 1 기준): 사진 높이 + 글 줄 수 */
export function reviewWeight(it: ReviewItem): number {
  const photo = it.images.length ? 1 / photoRatio(it) : 0;
  const lines = Math.min(8, Math.ceil(it.text.length / 28) + (it.text.match(/\n/g)?.length ?? 0));
  return photo + 0.25 + lines * 0.075;
}

/** 블록 폭에 맞춘 열 수: 900px 이상 3열, 300px 이상 2열(휴대폰 대부분), 그보다 좁으면 1열. 서버에서 그릴 때는 3열 */
export function useColumnCount(ref: RefObject<HTMLElement>): number {
  const [cols, setCols] = useState(3);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      setCols(w >= 900 ? 3 : w >= 300 ? 2 : 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return cols;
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
  const cols = useColumnCount(ref);
  // 후기 목록이 아닌 목록이 연결돼 있어도 후기만 그린다 (내용 검사가 알려 준다)
  const shown = st.shown.filter((e) => e.item.kind === 'review');
  const scope = st.all.filter((e) => e.item.kind === 'review').map((e) => e.item.id);
  const canWrite = block.props.writeButton && !!data.config.applyUrl && !!data.config.turnstileSiteKey;
  const write = canWrite ? (
    <Btn kind="primary" size="sm" iconLeft="edit" class="rvl__write" onClick={() => (edit ? ui.toast('편집기에서는 보낼 수 없어요') : ui.openReviewForm())}>
      후기 쓰기
    </Btn>
  ) : null;
  const columns = masonry(shown, cols, (e) => reviewWeight(e.item as ReviewItem));
  return (
    <div class="lb rvl">
      <BlockHeadView block={block} right={write} />
      {shown.length > 0 && (
        <div class="rvl__grid" ref={ref} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {columns.map((col, ci) => (
            <div class="rvl__col" key={ci}>
              {col.map((e) => (
                <ItemFrame key={e.item.id} list={e.list} item={e.item} block={block}>
                  <ReviewCard
                    list={e.list}
                    item={e.item as ReviewItem}
                    onOpen={() => (edit ? edit.editItem(e.list, e.item) : ui.openItem(e.item.id, scope))}
                  />
                </ItemFrame>
              ))}
            </div>
          ))}
        </div>
      )}
      {!shown.length && (
        <div ref={ref}>
          <Empty text="아직 공개된 후기가 없어요. 첫 후기를 남겨 주세요." />
        </div>
      )}
      <MoreButton st={st} />
    </div>
  );
}
