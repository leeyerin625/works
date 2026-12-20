// @vitest-environment happy-dom
/** 편집기: 받은 후기 공개 순서 · 후기 탭 · 후기 수정 창 (가짜 api) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, render, type VNode } from 'preact';
import { act } from 'preact/test-utils';

vi.mock('../../src/editor/api', async (orig) => ({ ...(await orig<typeof import('../../src/editor/api')>()), api: vi.fn() }));

import { api, ApiError } from '../../src/editor/api';
import { EdCtx, type EdUi } from '../../src/editor/ectx';
import { store } from '../../src/editor/store';
import { findReviewItem, inboxCount, publishReview, type InboxReview } from '../../src/editor/reviews';
import { ReviewsTab } from '../../src/editor/ReviewsTab';
import { ItemForm } from '../../src/editor/ItemForm';
import { ApplyDialog } from '../../src/editor/ApplyDialog';
import { itemPath, listPath, parseContent, SITE_PATH } from '../../src/shared/content';
import { newItem, newList } from '../../src/shared/defaults';
import type { ImageMedia, ReviewItem } from '../../src/shared/types';

const apiMock = vi.mocked(api);
const img = (key: string): ImageMedia => ({ type: 'image', key, w: 800, h: 600 });

let files: Record<string, unknown> = {};
let writes: [string, unknown | null][][] = [];
function useFiles(init: Record<string, unknown>) {
  files = { [SITE_PATH]: { format: 9 }, ...init };
  store.content = parseContent(files);
  writes = [];
  vi.spyOn(store, 'writeMany').mockImplementation((entries) => {
    writes.push(entries);
    for (const [p, d] of entries) {
      if (d === null) delete files[p];
      else files[p] = JSON.parse(JSON.stringify(d));
    }
    store.content = parseContent(files);
  });
}
const reviewList = (id: string, name: string, items: ReviewItem[] = []) => ({
  [listPath(id)]: { ...newList(id, 'review', name), order: items.map((i) => i.id) },
  ...Object.fromEntries(items.map((i) => [itemPath(id, i.id), i])),
});
const reviewItem = (id: string, sourceId: string, extra: Partial<ReviewItem> = {}): ReviewItem => ({
  ...(newItem('review') as ReviewItem),
  id,
  name: '둘',
  text: '이미 공개한 후기예요',
  sourceId,
  ...extra,
});

const inbox = (id: string, extra: Partial<InboxReview> = {}): InboxReview => ({
  id,
  createdAt: '2026-12-01T03:00:00.000Z',
  name: '하나',
  menuId: 'k1',
  menuName: '방송영상 패키지',
  body: '정말 꼼꼼하게 작업해 주셨어요.\n다음에도 맡길게요!',
  imageCount: 3,
  page: '/menu',
  read: false,
  status: 'pending',
  itemId: null,
  publishedAt: null,
  ...extra,
});

/** 경로별 가짜 응답 */
function routes(map: Record<string, (body: any) => unknown>) {
  apiMock.mockImplementation(async (method: string, path: string, body?: unknown) => {
    const key = Object.keys(map).find((k) => `${method} ${path}`.startsWith(k));
    if (!key) throw new Error(`unexpected ${method} ${path}`);
    return map[key]!(body) as any;
  });
}
const calls = () => apiMock.mock.calls.map(([m, p, b]) => [m, p, b]);

let root: HTMLElement | null = null;
const ed = {
  toast: vi.fn(),
  confirm: vi.fn(async () => true),
  error: vi.fn(),
  open: vi.fn(),
  goPage: vi.fn(),
  pageId: 'home',
  mediaBase: '/__media',
} as unknown as EdUi;
async function mount(node: VNode<any>) {
  root = document.createElement('div');
  document.body.appendChild(root);
  await act(() => render(h(EdCtx.Provider, { value: ed }, node), root!));
  await flush();
  return root;
}
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const $$ = <T extends Element>(sel: string, scope: ParentNode = root!) => [...scope.querySelectorAll<T>(sel)];
const button = (text: string, scope: ParentNode = root!) => $$<HTMLButtonElement>('button', scope).find((b) => b.textContent?.trim() === text);
const click = async (el: Element) => {
  await act(() => (el as HTMLElement).click());
  await flush();
};

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.mockReset();
});
afterEach(async () => {
  if (root) await act(() => render(null, root!));
  document.body.innerHTML = '';
  root = null;
  vi.restoreAllMocks();
});

describe('publishReview', () => {
  it('publishReview: 후기 목록 없으면 "후기" 목록 만들고, 항목을 order 맨 앞에, PATCH {status:"published", itemId}', async () => {
    useFiles({});
    routes({ 'POST /api/reviews/rv1/media': () => ({ ok: true, media: [img('m/a')] }), 'PATCH /api/reviews/rv1': () => ({ ok: true }) });
    const out = await publishReview(inbox('rv1'), [1]);
    expect(out.patched).toBe(true);
    expect(out.existed).toBe(false);
    const lw = store.lists[out.listId]!;
    expect(lw.list).toMatchObject({ kind: 'review', name: '후기', order: [out.itemId] });
    const it = lw.items.find((i) => i.id === out.itemId) as ReviewItem;
    expect(it).toMatchObject({
      kind: 'review',
      name: '하나',
      menu: { itemId: 'k1', name: '방송영상 패키지' },
      text: '정말 꼼꼼하게 작업해 주셨어요.\n다음에도 맡길게요!',
      images: [img('m/a')],
      sourceId: 'rv1',
      createdAt: '2026-12-01T03:00:00.000Z',
      hidden: false,
    });
    // 항목 파일과 list.json을 한 번에 쓴다
    expect(writes).toHaveLength(1);
    // 사진 처리 → 쓰기 → 공개 표시
    expect(calls()).toEqual([
      ['POST', '/api/reviews/rv1/media', { images: [1] }],
      ['PATCH', '/api/reviews/rv1', { status: 'published', itemId: out.itemId }],
    ]);
  });

  it('목록이 이미 있으면 그 목록 맨 앞에 넣는다 · 메뉴가 없으면 menu null', async () => {
    const old = reviewItem('rv_old', 'other');
    useFiles(reviewList('rl', '받은 후기', [old]));
    routes({ 'POST /api/reviews/': () => ({ ok: true, media: [] }), 'PATCH /api/reviews/': () => ({ ok: true }) });
    const out = await publishReview(inbox('rv2', { menuId: null, menuName: null }), [2]);
    expect(out.listId).toBe('rl');
    expect(store.lists.rl!.list.order).toEqual([out.itemId, 'rv_old']);
    expect((store.lists.rl!.items.find((i) => i.id === out.itemId) as ReviewItem).menu).toBeNull();
  });

  it('고른 사진만 media로 보낸다 ([1,3]) · 사진을 하나도 안 고르면 media를 부르지 않는다', async () => {
    useFiles({});
    routes({ 'POST /api/reviews/': () => ({ ok: true, media: [img('m/1'), img('m/3')] }), 'PATCH /api/reviews/': () => ({ ok: true }) });
    await publishReview(inbox('rv3'), [1, 3]);
    expect(calls()[0]).toEqual(['POST', '/api/reviews/rv3/media', { images: [1, 3] }]);
    apiMock.mockClear();
    const out = await publishReview(inbox('rv4'), []);
    expect(calls().map((c) => c[0])).toEqual(['PATCH']);
    expect((store.lists[out.listId]!.items.find((i) => i.id === out.itemId) as ReviewItem).images).toEqual([]);
  });

  it('같은 sourceId가 이미 있으면 새로 만들지 않는다', async () => {
    useFiles(reviewList('rl', '후기', [reviewItem('rv_x', 'rv5')]));
    routes({ 'PATCH /api/reviews/rv5': () => ({ ok: true }) });
    const out = await publishReview(inbox('rv5'), [1, 2]);
    expect(out).toEqual({ listId: 'rl', itemId: 'rv_x', patched: true, existed: true });
    expect(writes).toEqual([]);
    expect(calls()).toEqual([['PATCH', '/api/reviews/rv5', { status: 'published', itemId: 'rv_x' }]]);
    expect(findReviewItem('rv5')).toMatchObject({ listId: 'rl', item: { id: 'rv_x' } });
    expect(findReviewItem('nope')).toBeNull();
  });

  it('media 실패 → throw, 항목 · 목록 파일을 쓰지 않음, PATCH 안 함', async () => {
    useFiles({});
    routes({
      'POST /api/reviews/': () => {
        throw new ApiError('E_REVIEW_IMAGE', '후기 사진을 받지 못했어요.', 502);
      },
    });
    await expect(publishReview(inbox('rv6'), [1])).rejects.toMatchObject({ code: 'E_REVIEW_IMAGE' });
    expect(writes).toEqual([]);
    expect(calls().map((c) => c[0])).toEqual(['POST']);
  });

  it('PATCH 실패 → 항목은 남고 patched=false', async () => {
    useFiles({});
    routes({
      'POST /api/reviews/': () => ({ ok: true, media: [] }),
      'PATCH /api/reviews/': () => {
        throw new ApiError('E_APPLY_UNREACHABLE', 'x', 502);
      },
    });
    const out = await publishReview(inbox('rv7'), [1]);
    expect(out.patched).toBe(false);
    expect(findReviewItem('rv7')?.item.id).toBe(out.itemId);
  });
});

describe('ReviewsTab', () => {
  const list = (items: InboxReview[]) => ({ ok: true, items, pending: items.filter((i) => i.status === 'pending').length });

  it('ReviewsTab: 공개 대기 카드에 공개 · 지우기, 공개함인데 이 PC에 항목 없음 → 다른 PC 안내', async () => {
    useFiles(reviewList('rl', '후기', [reviewItem('rv_here', 'p_here')]));
    const items = [inbox('r_wait'), inbox('p_far', { status: 'published', itemId: 'rv_far', name: '셋' }), inbox('p_here', { status: 'published', itemId: 'rv_here', name: '넷', imageCount: 0 })];
    routes({ 'GET /api/reviews/list': () => list(items) });
    const onPending = vi.fn();
    await mount(h(ReviewsTab, { onPending }));
    expect(onPending).toHaveBeenLastCalledWith(1);
    // 공개 대기 (기본)
    let cards = $$('.erv');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.textContent).toContain('하나');
    expect(cards[0]!.textContent).toContain('방송영상 패키지');
    expect(cards[0]!.textContent).toContain('다음에도 맡길게요!');
    expect(button('공개', cards[0])).toBeTruthy();
    expect(button('지우기', cards[0])).toBeTruthy();
    const checks = $$<HTMLInputElement>('input[type="checkbox"]', cards[0]);
    expect(checks).toHaveLength(3);
    expect(checks.every((c) => c.checked)).toBe(true);
    expect($$<HTMLImageElement>('img', cards[0]).map((i) => i.getAttribute('src'))).toEqual([1, 2, 3].map((n) => `/api/reviews/r_wait/images/${n}`));
    // 공개함
    await click(button('공개함 2')!);
    cards = $$('.erv');
    expect(cards).toHaveLength(2);
    const far = cards.find((c) => c.textContent!.includes('셋'))!;
    expect(far.textContent).toContain("다른 PC에서 공개한 후기일 수 있어요. '최신 게시 받기' 뒤에 확인해 주세요.");
    expect(button('공개', far)).toBeUndefined();
    expect(button('그래도 다시 공개', far)).toBeTruthy();
    const here = cards.find((c) => c.textContent!.includes('넷'))!;
    expect(here.textContent).toContain('공개함 · 후기');
    expect(button('목록에서 보기', here)).toBeTruthy();
    await click(button('목록에서 보기', here)!);
    expect(ed.open).toHaveBeenCalled();
  });

  it('공개 누르면: 체크한 사진만, 토스트, 카드는 공개함으로', async () => {
    useFiles({});
    routes({
      'GET /api/reviews/list': () => list([inbox('r1')]),
      'POST /api/reviews/r1/media': (b) => ({ ok: true, media: b.images.map((n: number) => img(`m/${n}`)) }),
      'PATCH /api/reviews/r1': () => ({ ok: true }),
    });
    const onPending = vi.fn();
    await mount(h(ReviewsTab, { onPending }));
    const card = $$('.erv')[0]!;
    await act(() => $$<HTMLInputElement>('input[type="checkbox"]', card)[1]!.click());
    await click(button('공개', card)!);
    expect(calls().find((c) => c[0] === 'POST')).toEqual(['POST', '/api/reviews/r1/media', { images: [1, 3] }]);
    expect(ed.toast).toHaveBeenCalledWith("후기를 목록에 넣었어요. '게시하기'를 누르면 사이트에 보여요.", 'ok');
    expect($$('.erv')).toHaveLength(0);
    expect(onPending).toHaveBeenLastCalledWith(0);
  });

  it('공개 대기 카드만 뺀 사진을 흐리게, 공개함 카드는 사진을 그대로', async () => {
    useFiles({});
    routes({
      'GET /api/reviews/list': () => list([inbox('r1')]),
      'POST /api/reviews/r1/media': (b) => ({ ok: true, media: b.images.map((n: number) => img(`m/${n}`)) }),
      'PATCH /api/reviews/r1': () => ({ ok: true }),
    });
    await mount(h(ReviewsTab, { onPending: () => {} }));
    const card = $$('.erv')[0]!;
    await act(() => $$<HTMLInputElement>('input[type="checkbox"]', card)[1]!.click());
    expect($$('.erv__ph--off', card)).toHaveLength(1);
    await click(button('공개', card)!);
    const tab = $$<HTMLButtonElement>('button').find((b) => b.textContent?.startsWith('공개함'))!;
    await click(tab);
    expect($$('.erv')).toHaveLength(1);
    expect($$('.erv__ph')).toHaveLength(3);
    expect($$('.erv__ph--off')).toHaveLength(0);
  });

  it('공개 표시 실패 → 카드에 "공개 표시를 못 했어요. 다시 시도", 다시 시도는 PATCH만', async () => {
    useFiles({});
    let fail = true;
    routes({
      'GET /api/reviews/list': () => list([inbox('r2', { imageCount: 0 })]),
      'PATCH /api/reviews/r2': () => {
        if (fail) throw new ApiError('E_APPLY_UNREACHABLE', 'x', 502);
        return { ok: true };
      },
    });
    await mount(h(ReviewsTab, { onPending: () => {} }));
    await click(button('공개', $$('.erv')[0]!)!);
    const card = $$('.erv')[0]!;
    expect(card.textContent).toContain('공개 표시를 못 했어요. 다시 시도');
    expect(writes).toHaveLength(1);
    fail = false;
    apiMock.mockClear();
    await click(button('다시 시도', card)!);
    expect(calls().map((c) => c[0])).toEqual(['PATCH']);
    expect(writes).toHaveLength(1);
    expect($$('.erv')).toHaveLength(0);
  });

  it('지우기: 확인 후 DELETE, 카드가 빠진다', async () => {
    useFiles({});
    routes({ 'GET /api/reviews/list': () => list([inbox('r3')]), 'DELETE /api/reviews/r3': () => ({ ok: true }) });
    await mount(h(ReviewsTab, { onPending: () => {} }));
    await click(button('지우기', $$('.erv')[0]!)!);
    expect(ed.confirm).toHaveBeenCalled();
    expect(calls().at(-1)).toEqual(['DELETE', '/api/reviews/r3', undefined]);
    expect($$('.erv')).toHaveLength(0);
  });

  it('Worker에 연결하지 못하면 후기 문구로 안내 (신청 목록 문구가 아님)', async () => {
    useFiles({});
    routes({
      'GET /api/reviews/list': () => {
        throw new ApiError('E_APPLY_UNREACHABLE', '신청 목록에 연결하지 못했어요.', 502);
      },
    });
    await mount(h(ReviewsTab, { onPending: () => {} }));
    expect(root!.textContent).toContain('후기 목록에 연결하지 못했어요');
    expect(root!.textContent).not.toContain('신청');
    expect(button('다시 시도')).toBeTruthy();
  });

  it('목록 404 → 배포 안내 문구', async () => {
    useFiles({});
    routes({
      'GET /api/reviews/list': () => {
        throw new ApiError('E_REVIEWS_NOT_DEPLOYED', 'Worker를 새로 배포해야 후기를 받을 수 있어요', 502);
      },
    });
    await mount(h(ReviewsTab, { onPending: () => {} }));
    expect(root!.textContent).toContain('Worker를 새로 배포해야 후기를 받을 수 있어요');
  });
});

describe('ReviewFields', () => {
  it('ReviewFields: 글 입력 칸 없음, 사진 지우기 후 저장하면 images에서 빠짐', async () => {
    const it0 = reviewItem('rv_e', 's_e', { name: '다섯', text: '사진이 예뻐요 정말로', images: [img('m/x'), img('m/y')], menu: { itemId: 'k1', name: '굿즈 패키지' } });
    useFiles(reviewList('rl', '후기', [it0]));
    const upd = vi.spyOn(store, 'updateItem').mockImplementation(() => {});
    await mount(h(ItemForm, { listId: 'rl', item: store.lists.rl!.items[0], onClose: () => {} }));
    expect($$('textarea')).toHaveLength(0);
    expect($$<HTMLInputElement>('input').some((i) => i.value === '다섯' || i.value === '사진이 예뻐요 정말로')).toBe(false);
    expect(root!.textContent).toContain('다섯');
    expect(root!.textContent).toContain('굿즈 패키지');
    expect(root!.textContent).toContain('사진이 예뻐요 정말로');
    expect(root!.textContent).toContain('사이트에서 내려가요. 이미 게시한 기록은 저장소에 남아요.');
    await click($$<HTMLButtonElement>('button[aria-label="사진 1 지우기"]')[0]!);
    expect(ed.confirm).toHaveBeenCalled();
    await click(button('저장')!);
    expect(upd).toHaveBeenCalledTimes(1);
    expect((upd.mock.calls[0]![1] as ReviewItem).images).toEqual([img('m/y')]);
  });
});

describe('받은 편지함 탭', () => {
  it('신청서 | 후기 탭, 후기 탭에서 공개 대기 수가 바뀌면 탭 이름과 onPending이 따라간다', async () => {
    useFiles({});
    routes({
      'GET /api/apply/list': () => ({ ok: true, items: [], unread: 0 }),
      'GET /api/reviews/list': () => ({ ok: true, items: [inbox('r9', { imageCount: 0 })], pending: 1 }),
      'DELETE /api/reviews/r9': () => ({ ok: true }),
    });
    const onPending = vi.fn();
    await mount(h(ApplyDialog, { onClose: () => {}, onUnread: () => {}, onPending, pending: 1 }));
    const tabs = () => $$('.ebox-tabs button').map((b) => b.textContent);
    expect(tabs()).toEqual(['신청서', '후기 1']);
    await click(button('후기 1')!);
    expect($$('.erv')).toHaveLength(1);
    await click(button('지우기', $$('.erv')[0]!)!);
    expect(onPending).toHaveBeenLastCalledWith(0);
    expect(tabs()).toEqual(['신청서', '후기']);
  });
});

describe('아이콘 숫자', () => {
  it('아이콘 숫자 = 신청 unread + reviewsPending', () => {
    expect(inboxCount(2, 3)).toBe(5);
    expect(inboxCount(2, null)).toBe(2);
    expect(inboxCount(null, 4)).toBe(4);
    expect(inboxCount(null, null)).toBeNull();
    expect(inboxCount(0, 0)).toBe(0);
  });
});
