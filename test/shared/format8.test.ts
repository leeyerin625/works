// @vitest-environment happy-dom
/** 형식 8: 작품을 샘플로 보일 메뉴 · 등급마다 신청서 작성란 · 작품 이미지를 위아래로 · 창 안에서 스크롤 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { migrateItem } from '../../src/shared/migrate';
import { newItem } from '../../src/shared/defaults';
import { defaultApplyForm } from '../../src/shared/apply';
import { newTier, pricingApplyTarget, tierForm } from '../../src/shared/pricing';
import { packageSamples, SAMPLE_MAX } from '../../src/shared/select';
import { SiteContext } from '../../src/app/ctx';
import { ItemModal, menuSampleList } from '../../src/components/modals';
import type { ApplyFormConfig, ImageMedia, List, ListWithItems, PackageItem, VideoLink, WorkItem } from '../../src/shared/types';
import { CTX } from './site-ctx';

const img = (key: string, w = 1600, h = 900): ImageMedia => ({ type: 'image', key, w, h });
const yt: VideoLink = { type: 'youtube', id: 'abcDEF12345', url: 'https://youtu.be/abcDEF12345' };
const form = (label: string): ApplyFormConfig => ({ title: '신청', intro: '', questions: [{ id: 'q1', label, type: 'short', required: false, placeholder: '', options: [] }] });

describe('읽기 (형식 7 → 8)', () => {
  it('작품: 메뉴가 없으면 빈 목록, 모양이 틀린 것과 겹친 것은 버린다', () => {
    expect((migrateItem({ format: 7, id: 'w1' }, 'work') as WorkItem).menus).toEqual([]);
    const w = migrateItem(
      { format: 8, id: 'w1', menus: [{ listId: 'l1', itemId: 'k1' }, { listId: 'l1', itemId: 'k1' }, { listId: '', itemId: 'k2' }, null, 'x', { listId: 'l2', itemId: 'k3' }] },
      'work',
    ) as WorkItem;
    expect(w.menus).toEqual([
      { listId: 'l1', itemId: 'k1' },
      { listId: 'l2', itemId: 'k3' },
    ]);
  });

  it('패키지: 등급마다 패키지 작성란을 복사해 넣는다 (질문 id 그대로라 읽을 때마다 같다)', () => {
    const raw = { format: 7, id: 'k1', applyForm: form('희망 일정'), tiers: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] };
    const k = migrateItem(raw, 'package') as PackageItem;
    expect(k.tiers.map((t) => t.form)).toEqual([form('희망 일정'), form('희망 일정')]);
    expect(k.tiers[0].form).not.toBe(k.tiers[1].form);
    expect((migrateItem(raw, 'package') as PackageItem).tiers).toEqual(k.tiers);
  });

  it('패키지: 등급에 이미 작성란이 있으면 그것을 쓴다', () => {
    const k = migrateItem({ format: 8, id: 'k1', applyForm: form('공통'), tiers: [{ id: 'a', name: 'A', form: form('A만') }, { id: 'b', name: 'B' }] }, 'package') as PackageItem;
    expect(k.tiers[0].form?.questions[0].label).toBe('A만');
    expect(k.tiers[1].form?.questions[0].label).toBe('공통');
  });
});

describe('등급별 신청서', () => {
  const pkg: PackageItem = {
    ...(newItem('package') as PackageItem),
    id: 'k1',
    name: '데뷔',
    applyForm: form('공통'),
    tiers: [
      { ...newTier(), id: 'a', name: 'A', form: form('A 질문') },
      { ...newTier(), id: 'b', name: 'B', form: undefined },
    ],
  };
  it('등급 버튼을 누르면 그 등급의 작성란, 작성란이 없는 등급·등급 없는 패키지는 패키지 작성란', () => {
    expect(pricingApplyTarget(pkg, pkg.tiers[0]).form?.questions[0].label).toBe('A 질문');
    expect(pricingApplyTarget(pkg, pkg.tiers[1]).form?.questions[0].label).toBe('공통');
    expect(tierForm(pkg, null).questions[0].label).toBe('공통');
  });
  it('새 등급은 기본 작성란으로 시작한다', () => {
    expect(newTier().form).toEqual(defaultApplyForm());
  });
});

// ---------- 메뉴 샘플 ----------

const workList: List = { format: 8, id: 'design', kind: 'work', name: '디자인', categories: [], order: [], thumbRatio: '4:3' };
const videoList: List = { format: 8, id: 'video', kind: 'work', name: '영상', categories: [], order: [], thumbRatio: '16:9' };
const pkgList: List = { format: 8, id: 'menu', kind: 'package', name: '방송영상', categories: [], order: [] };
const work = (id: string, date: string, extra: Partial<WorkItem> = {}): WorkItem => ({
  ...(newItem('work') as WorkItem),
  id,
  title: `작품 ${id}`,
  date,
  createdAt: `${date}T00:00:00.000Z`,
  gallery: [img(`m/${id}`)],
  menus: [{ listId: 'menu', itemId: 'k1' }],
  ...extra,
});
const menu: PackageItem = { ...(newItem('package') as PackageItem), id: 'k1', name: '방송영상', tiers: [{ ...newTier(), id: 'a', name: 'A' }] };

function lists(works: WorkItem[], videos: WorkItem[] = [], pkg: PackageItem = menu): Record<string, ListWithItems> {
  return {
    design: { list: workList, items: works },
    video: { list: videoList, items: videos },
    menu: { list: pkgList, items: [pkg] },
  };
}

describe('메뉴 샘플 고르기', () => {
  it('이 메뉴를 고른 작품만, 최근순(작업 날짜), 숨긴·휴지통 작품은 뺀다', () => {
    const l = lists([
      work('w1', '2026-01-01'),
      work('w2', '2026-03-01'),
      work('w3', '2026-02-01', { hidden: true }),
      work('w4', '2026-04-01', { deletedAt: '2026-05-01T00:00:00.000Z' }),
      work('w5', '2026-05-01', { menus: [] }),
    ]);
    expect(packageSamples(l, 'k1').map((s) => s.item.id)).toEqual(['w2', 'w1']);
  });

  it('작품 다음에 직접 올린 예시, 모두 합쳐 5개까지', () => {
    const many = Array.from({ length: 4 }, (_, i) => work(`w${i}`, `2026-0${i + 1}-01`));
    const k = { ...menu, examples: [img('m/e1'), img('m/e2')] };
    const s = menuSampleList(lists(many, [], k), k);
    expect(SAMPLE_MAX).toBe(5);
    expect(s).toHaveLength(5);
    expect(s.map((x) => (x.kind === 'work' ? x.item.id : `ex${x.index}`))).toEqual(['w3', 'w2', 'w1', 'w0', 'ex0']);
  });
});

// ---------- 그리기 ----------

let host: HTMLElement | null = null;
const mount = (value: any, itemId: string) => {
  const el = document.createElement('div');
  host = el;
  document.body.appendChild(el);
  act(() => render(h(SiteContext.Provider, { value }, h(ItemModal, { itemId, scope: [itemId], onClose: vi.fn() })), el));
  return el;
};
afterEach(() => {
  if (!host) return;
  const el = host;
  act(() => render(null, el));
  el.remove();
  host = null;
  document.documentElement.classList.remove('locked');
});
const ctx = (l: Record<string, ListWithItems>) => ({
  ...CTX,
  ui: { openLightbox: vi.fn(), openItem: vi.fn(), openApply: vi.fn() } as any,
  data: { lists: l, config: { applyUrl: '', turnstileSiteKey: '' }, site: { contacts: [] } } as any,
});

describe('메뉴 창의 작업 예시', () => {
  it('샘플이 가로로 놓이고, 영상 작품은 16:9에 재생 표시, 이미지 작품은 목록 썸네일 비율', () => {
    const host = mount(ctx(lists([work('w1', '2026-01-01')], [work('v1', '2026-02-01', { gallery: [yt] })])), 'k1');
    const cards = [...host.querySelectorAll<HTMLElement>('.ksmp__row .ksmp')];
    expect(cards.map((c) => c.textContent)).toEqual(['작품 v1', '작품 w1']);
    expect(cards[0].classList.contains('ksmp--video')).toBe(true);
    expect(cards[0].querySelector('.playdot')).toBeTruthy();
    expect(cards[0].style.getPropertyValue('--ar')).toBe(String(16 / 9));
    expect(cards[1].querySelector('.playdot')).toBeNull();
    expect(cards[1].style.getPropertyValue('--ar')).toBe(String(4 / 3));
  });

  it('패키지 창에서 샘플을 누르면 그 위에 작품 창이 겹쳐 뜨고, 닫으면 패키지 창이 남는다', () => {
    const host = mount(ctx(lists([work('w1', '2026-01-01', { gallery: [img('m/a'), img('m/b'), yt] })])), 'k1');
    act(() => host.querySelector<HTMLElement>('.ksmp')!.click());
    expect(host.querySelectorAll('.modal')).toHaveLength(2);
    const wd = host.querySelector('.modal--work')!;
    // 작품 이미지·영상은 위아래로: 넘기기용 썸네일 줄이 없다
    expect(wd.querySelectorAll('.gstack > img')).toHaveLength(2);
    expect(wd.querySelectorAll('.gstack .gstack__v iframe')).toHaveLength(1);
    expect(wd.querySelector('.gal__th')).toBeNull();
    act(() => wd.querySelector<HTMLElement>('.modal__x')!.click());
    expect(host.querySelectorAll('.modal')).toHaveLength(1);
    expect(document.documentElement.classList.contains('locked')).toBe(true);
  });

  it('샘플이 없으면 작업 예시 칸이 없다', () => {
    const host = mount(ctx(lists([work('w1', '2026-01-01', { menus: [] })])), 'k1');
    expect(host.textContent).not.toContain('작업 예시');
  });
});

describe('창 안에서 스크롤', () => {
  it('창 내용은 스크롤 칸 안에, 닫기 단추는 그 밖에 있다', () => {
    const host = mount(ctx(lists([work('w1', '2026-01-01')])), 'w1');
    const modal = host.querySelector('.modal')!;
    expect(modal.querySelector(':scope > .modal__scroll .wd')).toBeTruthy();
    expect(modal.querySelector(':scope > .modal__x')).toBeTruthy();
  });
});
