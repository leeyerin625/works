// @vitest-environment happy-dom
/** 후기 목록 블록 · 카드 · 상세 창 (방문자 화면) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { SiteContext, type SiteContextValue } from '../../src/app/ctx';
import { Reviews } from '../../src/components/reviews';
import { ItemModal } from '../../src/components/modals';
import { newBlock, newItem, newList } from '../../src/shared/defaults';
import type { ReviewItem, ReviewsBlock } from '../../src/shared/types';
import { CTX } from './site-ctx';

const img = (key: string, w = 1200, h = 900) => ({ type: 'image' as const, key, w, h });

function review(id: string, over: Partial<ReviewItem> = {}): ReviewItem {
  return {
    ...newItem('review'),
    id,
    name: '하나',
    text: '정말 만족스러웠어요. 다음에도 부탁드려요!',
    sourceId: `s_${id}`,
    createdAt: '2026-12-20T03:00:00.000Z',
    ...over,
  } as ReviewItem;
}

const block = (over: Partial<ReviewsBlock['props']> = {}): ReviewsBlock => {
  const b = newBlock('reviews', ['rl'], 'review') as ReviewsBlock;
  return { ...b, props: { ...b.props, ...over } };
};

let host: HTMLElement | null = null;
function mount(node: preact.VNode<any>, items: ReviewItem[], over: Partial<SiteContextValue> = {}, config = { applyUrl: 'https://apply.test', turnstileSiteKey: 'k' }) {
  const ui = { openItem: vi.fn(), openReviewForm: vi.fn(), openLightbox: vi.fn(), openApply: vi.fn(), toast: vi.fn() };
  const value: SiteContextValue = {
    ...CTX,
    data: { site: {} as any, pages: [], lists: { rl: { list: newList('rl', 'review', '후기'), items } }, config: { siteUrl: '', mediaBaseUrl: '', ...config } },
    ui,
    ...over,
  };
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(h(SiteContext.Provider, { value }, node), host!));
  /** 같은 블록을 다른 항목으로 다시 그린다 (편집기에서 후기를 공개한 경우) */
  const rerender = (next: ReviewItem[]) => {
    const lists = { rl: { list: value.data.lists.rl!.list, items: next } };
    act(() => render(h(SiteContext.Provider, { value: { ...value, data: { ...value.data, lists } } }, node), host!));
  };
  return { el: host, ui, rerender };
}
afterEach(() => {
  if (host) render(null, host);
  document.body.innerHTML = '';
  host = null;
});

describe('벽돌 배치', () => {
  let observed: Element[] = [];
  beforeEach(() => {
    observed = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(el: Element) {
          observed.push(el);
        }
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('카드는 목록 순서대로 격자에 바로 놓인다 (열로 나눠 담지 않음)', () => {
    const names = ['하나', '둘', '셋', '넷'];
    const { el } = mount(h(Reviews, { block: block() }), names.map((name, i) => review(`r${i}`, { name })));
    const grid = el.querySelector('.rvl__grid')!;
    expect(grid.querySelector('.rvl__col')).toBeNull();
    expect([...grid.children].map((c) => c.querySelector('.rvc__m')!.textContent!.split(' · ')[0])).toEqual(names);
  });

  it('카드마다 높이를 재서 4px 줄을 그만큼 차지한다 (span = ceil((높이 + 간격) / 4))', () => {
    const heights = [301, 120];
    const rect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (!this.classList.contains('it')) return rect.call(this);
      return { height: heights[[...this.parentElement!.children].indexOf(this)] } as DOMRect;
    });
    const style = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((e: Element) =>
      e.classList?.contains('rvl__grid') ? ({ columnGap: '20px' } as CSSStyleDeclaration) : style(e),
    );
    const { el } = mount(h(Reviews, { block: block() }), [review('a'), review('b')]);
    const grid = el.querySelector<HTMLElement>('.rvl__grid')!;
    expect([...grid.children].map((c) => (c as HTMLElement).style.gridRowEnd)).toEqual(['span 81', 'span 35']);
    expect(grid.classList.contains('rvl__grid--m')).toBe(true);
    expect(observed).toHaveLength(2);
  });

  it('빈 목록에 첫 후기가 생기면 새 격자의 카드를 잰다', () => {
    const { el, rerender } = mount(h(Reviews, { block: block() }), []);
    expect(el.querySelector('.rvl__grid')).toBeNull();
    rerender([review('a')]);
    const grid = el.querySelector<HTMLElement>('.rvl__grid')!;
    expect(grid.classList.contains('rvl__grid--m')).toBe(true);
    expect(observed.filter((o) => o.isConnected)).toEqual([grid.children[0]]);
  });
});

describe('카드', () => {
  it('카드: 첫 사진 + 사진 수(2장 이상) + 글 + 닉네임 · 메뉴 · 2026.12.20', () => {
    const it = review('a', { images: [img('m/a'), img('m/b'), img('m/c')], menu: { itemId: 'k1', name: '방송영상 패키지' } });
    const { el } = mount(h(Reviews, { block: block() }), [it]);
    const card = el.querySelector('.rvc')!;
    expect(card.querySelector('img')!.getAttribute('src')).toBe('https://m.test/m/a-800.webp');
    expect(card.querySelector('.rvc__n')!.textContent).toContain('3');
    expect(card.querySelector('.rvc__t')!.textContent).toBe(it.text);
    expect(card.querySelector('.rvc__m')!.textContent).toBe('하나 · 방송영상 패키지 · 2026.12.20');
  });
  it('사진이 한 장이면 사진 수를 보이지 않는다', () => {
    const { el } = mount(h(Reviews, { block: block() }), [review('a', { images: [img('m/a')] })]);
    expect(el.querySelector('.rvc__n')).toBeNull();
  });
  it('사진 없는 카드는 .rvc--quote', () => {
    const { el } = mount(h(Reviews, { block: block() }), [review('a')]);
    expect(el.querySelector('.rvc')!.classList.contains('rvc--quote')).toBe(true);
    expect(el.querySelector('.rvc img')).toBeNull();
  });
  it('지워진 메뉴도 저장된 이름을 보인다', () => {
    const { el } = mount(h(Reviews, { block: block() }), [review('a', { menu: { itemId: 'gone', name: '옛 패키지' } })]);
    expect(el.querySelector('.rvc__m')!.textContent).toContain('옛 패키지');
  });
});

describe('블록', () => {
  it('블록: writeButton이 켜지면 "후기 쓰기" 버튼, 누르면 ui.openReviewForm', () => {
    const { el, ui } = mount(h(Reviews, { block: block() }), [review('a')]);
    const btn = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('후기 쓰기'))!;
    expect(btn).toBeTruthy();
    act(() => btn.click());
    expect(ui.openReviewForm).toHaveBeenCalledTimes(1);
  });
  it('writeButton이 꺼지거나 신청 주소·Turnstile 키가 비면 후기 쓰기 버튼이 없다', () => {
    const has = (el: HTMLElement) => [...el.querySelectorAll('button')].some((b) => b.textContent?.includes('후기 쓰기'));
    expect(has(mount(h(Reviews, { block: block({ writeButton: false }) }), []).el)).toBe(false);
    render(null, host!);
    expect(has(mount(h(Reviews, { block: block() }), [], {}, { applyUrl: '', turnstileSiteKey: 'k' }).el)).toBe(false);
    render(null, host!);
    expect(has(mount(h(Reviews, { block: block() }), [], {}, { applyUrl: 'https://a', turnstileSiteKey: '' }).el)).toBe(false);
  });
  it('공개 후기 없음 → "아직 공개된 후기가 없어요. 첫 후기를 남겨 주세요."', () => {
    const { el } = mount(h(Reviews, { block: block() }), []);
    expect(el.textContent).toContain('아직 공개된 후기가 없어요. 첫 후기를 남겨 주세요.');
  });
  it('limit 12 → 카드 12개 + 더 보기', () => {
    const items = Array.from({ length: 15 }, (_, i) => review(`r${i}`));
    const { el } = mount(h(Reviews, { block: block() }), items);
    expect(el.querySelectorAll('.rvc').length).toBe(12);
    const more = el.querySelector('.more button') as HTMLButtonElement;
    expect(more).toBeTruthy();
    act(() => more.click());
    expect(el.querySelectorAll('.rvc').length).toBe(15);
  });
  it('숨긴 · 휴지통 후기는 방문자 화면에 없다', () => {
    const { el } = mount(h(Reviews, { block: block() }), [review('a'), review('b', { hidden: true }), review('c', { deletedAt: '2026-12-20T00:00:00.000Z' })]);
    expect(el.querySelectorAll('.rvc').length).toBe(1);
  });
  it('카드 누르면 ui.openItem(id, scope)', () => {
    const { el, ui } = mount(h(Reviews, { block: block() }), [review('a'), review('b')]);
    act(() => (el.querySelectorAll<HTMLButtonElement>('.rvc')[1]).click());
    expect(ui.openItem).toHaveBeenCalledWith('b', ['a', 'b']);
  });
  it('후기가 아닌 항목은 그리지 않는다', () => {
    const { el } = mount(h(Reviews, { block: block() }), [review('a'), { ...(newItem('post') as any), id: 'n1', title: '글' }]);
    expect(el.querySelectorAll('.rvc').length).toBe(1);
  });
});

describe('상세 창', () => {
  it('사진을 누르면 그 사진부터 크게 보기 (ui.openLightbox)', () => {
    const it = review('a', { images: [img('m/a'), img('m/b')] });
    const { el, ui } = mount(h(ItemModal, { itemId: 'a', scope: [], onClose: () => {} }), [it]);
    const zoom = [...el.querySelectorAll<HTMLButtonElement>('.modal--review .gstack__zoom')];
    expect(zoom).toHaveLength(2);
    expect(zoom[1]!.getAttribute('aria-label')).toBe('하나님의 후기 사진 2 크게 보기');
    act(() => zoom[1]!.click());
    expect(ui.openLightbox).toHaveBeenCalledTimes(1);
    const [entries, index] = ui.openLightbox.mock.calls[0]!;
    expect(index).toBe(1);
    expect(entries.map((e: any) => e.item.gallery[0].key)).toEqual(['m/a', 'm/b']);
  });

  it('ItemModal(review) → 사진 쌓기 + 글 전체', () => {
    const long = '첫 줄\n둘째 줄 ' + '가'.repeat(900);
    const it = review('a', { text: long, images: [img('m/a'), img('m/b')], menu: { itemId: 'k1', name: '커버곡 패키지' } });
    const { el } = mount(h(ItemModal, { itemId: 'a', scope: [], onClose: () => {} }), [it]);
    const modal = el.querySelector('.modal--review')!;
    expect(modal).toBeTruthy();
    expect(modal.querySelectorAll('.gstack img').length).toBe(2);
    expect(modal.querySelector('.rvd__t')!.textContent).toBe(long);
    expect(modal.textContent).toContain('커버곡 패키지');
    expect(modal.textContent).toContain('2026.12.20');
  });
});
