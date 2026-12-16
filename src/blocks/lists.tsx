/** 목록 블록: 카드 목록, 프리셋 목록, 원형 목록, 게시글 목록, 경력, 가격표 목록 */
import { useSite } from '../app/ctx';
import type {
  CardsBlock,
  CareerBlock,
  CareerItem,
  CirclesBlock,
  CollabItem,
  ListBlock,
  PackageItem,
  PostItem,
  PostsBlock,
  PresetItem,
  PresetsBlock,
  PricingBlock,
  WorkItem,
} from '../shared/types';
import type { Selected } from '../shared/select';
import { safeUrl } from '../shared/href';
import { BlockHeadView, Empty, FilterBar, MoreButton, SeeAll, useCarousel, useListState, type ListState } from '../components/listing';
import { CareerRow, CircleItem, ItemFrame, PostCard, PostRow, PresetCard, WorkCard, presetBuyUrl } from '../components/cards';
import { PricingTable } from '../components/pricing';
import { PackageView } from '../components/modals';
import { pricingApplyTarget } from '../shared/pricing';

function useOpen(block: ListBlock, st: ListState) {
  const { ui, edit } = useSite();
  return (e: Selected, i: number) => () => {
    if (edit) return edit.editItem(e.list, e.item);
    if (block.props.open === 'lightbox') return ui.openLightbox(st.all, i);
    if (block.props.open === 'link' && e.item.kind === 'preset') {
      const u = presetBuyUrl(e.item);
      if (u) {
        window.open(safeUrl(u), '_blank', 'noopener');
        return;
      }
    }
    // 협업은 연결한 페이지들과 협업 혜택이 보이는 창을 연다 (이전·다음은 없다)
    ui.openItem(e.item.id, st.all.map((x) => x.item.id));
  };
}

function AddTile({ block, variant }: { block: ListBlock; variant: 'card' | 'preset' | 'circle' | 'row' | 'table' }) {
  const { edit } = useSite();
  return edit ? <edit.AddTile block={block} variant={variant} /> : null;
}

// ---------- 카드 목록 (작품) ----------

export function Cards({ block }: { block: CardsBlock }) {
  const { edit } = useSite();
  const st = useListState(block);
  const open = useOpen(block, st);
  const car = useCarousel();
  const isCar = block.variant === 'carousel';
  const items = st.shown.map((e, i) => (
    <ItemFrame list={e.list} item={e.item} block={block} class={isCar ? 'car__it' : undefined}>
      <WorkCard list={e.list} item={e.item as WorkItem} onOpen={open(e, i)} big={block.variant === 'grid2'} />
    </ItemFrame>
  ));
  return (
    <div class="lb">
      <BlockHeadView block={block} right={isCar ? car.arrows : <SeeAll block={block} />} />
      <FilterBar block={block} st={st} />
      {block.props.filterBar && st.singleList && <hr class="lb__hr" />}
      {isCar ? (
        <>
          <div class="car" ref={car.ref}>
            {items}
            <AddTile block={block} variant="card" />
          </div>
          {st.shown.length > 0 && car.bar}
        </>
      ) : (
        <div class={`grid grid--cards grid--${block.variant}`}>
          {items}
          <AddTile block={block} variant="card" />
        </div>
      )}
      {!st.shown.length && !edit && <Empty />}
      <MoreButton st={st} />
      <MobileSeeAll block={block} />
    </div>
  );
}

function MobileSeeAll({ block }: { block: ListBlock }) {
  return (
    <div class="lb__all">
      <SeeAll block={block} />
    </div>
  );
}

// ---------- 프리셋 목록 ----------

export function Presets({ block }: { block: PresetsBlock }) {
  const { edit } = useSite();
  const st = useListState(block);
  const open = useOpen(block, st);
  return (
    <div class="lb">
      <BlockHeadView block={block} right={<SeeAll block={block} />} />
      <FilterBar block={block} st={st} style={block.props.more === 'link' ? 'inline' : 'row'} />
      {block.props.filterBar && st.singleList && block.props.more !== 'link' && <hr class="lb__hr" />}
      <div class={`grid grid--presets grid--${block.variant}`}>
        {st.shown.map((e, i) => (
          <ItemFrame list={e.list} item={e.item} block={block}>
            <PresetCard list={e.list} item={e.item as PresetItem} onOpen={open(e, i)} linkMode={block.props.open === 'link'} />
          </ItemFrame>
        ))}
        <AddTile block={block} variant="preset" />
      </div>
      {!st.shown.length && !edit && <Empty />}
      <MoreButton st={st} />
      <MobileSeeAll block={block} />
    </div>
  );
}

// ---------- 원형 목록 (협업) ----------

export function Circles({ block }: { block: CirclesBlock }) {
  const { edit } = useSite();
  const st = useListState(block);
  const open = useOpen(block, st);
  const car = useCarousel();
  const isCar = block.variant === 'carousel';
  const items = st.shown.map((e, i) => (
    <ItemFrame list={e.list} item={e.item} block={block} class={isCar ? 'car__it car__it--circ' : undefined}>
      <CircleItem list={e.list} item={e.item as CollabItem} onOpen={open(e, i)} />
    </ItemFrame>
  ));
  return (
    <div class="lb">
      <BlockHeadView block={block} right={isCar ? car.arrows : <SeeAll block={block} />} />
      <FilterBar block={block} st={st} style={block.props.more === 'link' ? 'inline' : 'row'} />
      {block.props.filterBar && st.singleList && block.props.more !== 'link' && <hr class="lb__hr" />}
      {isCar ? (
        <>
          <div class="car car--circ" ref={car.ref}>
            {items}
            <AddTile block={block} variant="circle" />
          </div>
          {st.shown.length > 0 && car.bar}
        </>
      ) : (
        <div class={`grid grid--circles grid--${block.variant}`}>
          {items}
          <AddTile block={block} variant="circle" />
        </div>
      )}
      {!st.shown.length && !edit && <Empty />}
      <MoreButton st={st} />
      <MobileSeeAll block={block} />
    </div>
  );
}

// ---------- 게시글 목록 ----------

export function Posts({ block }: { block: PostsBlock }) {
  const { edit } = useSite();
  const st = useListState(block);
  const open = useOpen(block, st);
  const asCards = block.variant === 'cards';
  return (
    <div class="lb">
      <BlockHeadView block={block} right={<SeeAll block={block} />} />
      <FilterBar block={block} st={st} style="inline" />
      <div class={asCards ? 'grid grid--cards grid--grid3' : 'plist'}>
        {st.shown.map((e, i) => (
          <ItemFrame list={e.list} item={e.item} block={block}>
            {asCards ? (
              <PostCard list={e.list} item={e.item as PostItem} onOpen={open(e, i)} />
            ) : (
              <PostRow list={e.list} item={e.item as PostItem} onOpen={open(e, i)} />
            )}
          </ItemFrame>
        ))}
        <AddTile block={block} variant={asCards ? 'card' : 'row'} />
      </div>
      {!st.shown.length && !edit && <Empty text="아직 올린 글이 없어요." />}
      <MoreButton st={st} />
      <MobileSeeAll block={block} />
    </div>
  );
}

// ---------- 경력 ----------

export function Career({ block }: { block: CareerBlock }) {
  const { edit } = useSite();
  const st = useListState(block);
  return (
    <div class="career">
      <BlockHeadView block={block} class="career__h" />
      <div class="career__rows">
        {st.shown.map((e, i) => (
          <ItemFrame list={e.list} item={e.item} block={block}>
            <CareerRow item={e.item as CareerItem} first={i === 0} />
          </ItemFrame>
        ))}
        <AddTile block={block} variant="row" />
        {!st.shown.length && !edit && <Empty />}
        <MoreButton st={st} />
      </div>
    </div>
  );
}

// ---------- 가격표 목록 ----------

export function Pricing({ block }: { block: PricingBlock }) {
  const { ui, edit } = useSite();
  const st = useListState(block);
  // 기본: 상세 창에 있던 내용까지 모두 펼친다 / compact: 표만, 나머지는 '자세히 보기' 창
  const full = block.variant !== 'compact';
  return (
    <div class={`lb lb--pricing${full ? ' lb--pricing-full' : ''}`}>
      <BlockHeadView block={block} right={<SeeAll block={block} />} />
      <FilterBar block={block} st={st} />
      {block.props.filterBar && st.singleList && <hr class="lb__hr" />}
      {st.shown.map((e) => {
        const item = e.item as PackageItem;
        // 편집 화면에서는 신청서 대신 입력 창
        const onBuy = (tier: Parameters<typeof pricingApplyTarget>[1]) =>
          edit ? edit.editItem(e.list, item) : ui.openApply(pricingApplyTarget(item, tier));
        return (
          // key: 칩을 바꿔 순서가 달라져도 휴대폰에서 고른 등급(PricingTable 안 상태)이 다른 가격표로 옮겨 가지 않게
          <ItemFrame key={item.id} list={e.list} item={item} block={block}>
            {full ? (
              <PackageView list={e.list} item={item} inline onBuy={onBuy} />
            ) : (
              <PricingTable item={item} onBuy={onBuy} onDetail={() => ui.openItem(item.id, st.all.map((x) => x.item.id))} />
            )}
          </ItemFrame>
        );
      })}
      <AddTile block={block} variant="table" />
      {!st.shown.length && !edit && <Empty />}
      <MoreButton st={st} />
      <MobileSeeAll block={block} />
    </div>
  );
}
