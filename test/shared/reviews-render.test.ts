// @vitest-environment happy-dom
/** 후기 목록 블록 · 카드 · 상세 창 (방문자 화면) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { SiteContext, type SiteContextValue } from '../../src/app/ctx';
import { masonry, reviewWeight, Reviews, useColumnCount } from '../../src/components/reviews';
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
  return { el: host, ui };
}
afterEach(() => {
  if (host) render(null, host);
  document.body.innerHTML = '';
  host = null;
});

describe('masonry', () => {
  it('masonry는 차례를 지키며 가장 낮은 열에 넣는다', () => {
    const idx = (cols: number[][]) => cols;
    expect(idx(masonry([0, 1, 2, 3], 2, (i) => [3, 1, 1, 1][i]))).toEqual([[0], [1, 2, 3]]);
    expect(masonry([0, 1, 2, 3, 4], 3, () => 1)).toEqual([[0, 3], [1, 4], [2]]);
  });
  it('reviewWeight: 사진이 있으면 더 무겁고, 글이 길면 더 무겁다', () => {
    const plain = reviewWeight(review('a'));
    expect(reviewWeight(review('b', { images: [img('m/a')] }))).toBeGreaterThan(plain);
    expect(reviewWeight(review('c', { text: '가'.repeat(600) }))).toBeGreaterThan(plain);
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

describe('열 수', () => {
  function cols(width: number): string {
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: width });
    function T() {
      return h('i', null, String(useColumnCount({ current: el })));
    }
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() => render(h(T, null), host!));
    const out = host.textContent!;
    render(null, host);
    return out;
  }
  it('휴대폰 블록 폭(335 · 350px)은 2열, 아주 좁으면(299px) 1열, 900px 이상 3열', () => {
    expect(cols(335)).toBe('2');
    expect(cols(350)).toBe('2');
    expect(cols(299)).toBe('1');
    expect(cols(600)).toBe('2');
    expect(cols(900)).toBe('3');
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
