/** 형식 9: 페이지 종류 · 줄의 이동 박스 글자 · 후기 항목 · 후기 목록 블록 */
import { describe, expect, it } from 'vitest';
import { FORMAT_VERSION } from '../../src/shared/types';
import type { Block, ListWithItems, Page, PackageItem, ReviewItem, ReviewsBlock, Row } from '../../src/shared/types';
import { migrateItem, migratePage } from '../../src/shared/migrate';
import { BLOCK_LABEL, newBlock, newItem, newList, newPage, newRow, PAGE_KIND_LABEL } from '../../src/shared/defaults';
import { autoNavLabel, cleanNav, fillNav, navEntries, NAV_MAX } from '../../src/shared/nav';
import { formatYmdDot, reviewInputErrors } from '../../src/shared/review';
import { itemDate, itemTitle } from '../../src/shared/select';
import { validateContent } from '../../src/shared/validate';
import { lineFromText } from '../../src/shared/rich';

const img = (key: string) => ({ type: 'image' as const, key, w: 1200, h: 900 });

function pkg(id: string, name: string, hidden = false): PackageItem {
  return { ...(newItem('package') as PackageItem), id, name, hidden };
}
function lw(id: string, name: string, items: ListWithItems['items'], kind: ListWithItems['list']['kind'] = 'package'): ListWithItems {
  return { list: { ...newList(id, kind, name) }, items };
}
function rowWith(block: Block | null): Row {
  const r = newRow('1');
  r.cells = [block];
  return r;
}
function pricingBlock(listIds: string[], eyebrow = '', title = ''): Block {
  const b = newBlock('pricing', listIds, 'package');
  b.head = { ...b.head, eyebrow, title: lineFromText(title) };
  return b;
}

describe('형식 9 읽기', () => {
  it('형식 버전은 9', () => {
    expect(FORMAT_VERSION).toBe(9);
  });

  it('페이지 종류: 없거나 모르는 값은 basic', () => {
    expect(migratePage({ format: 8, id: 'p', slug: 'p', rows: [] }).kind).toBe('basic');
    expect(migratePage({ format: 9, id: 'p', slug: 'p', kind: 'shop', rows: [] }).kind).toBe('basic');
    expect(migratePage({ format: 9, id: 'p', slug: 'p', kind: 'menu', rows: [] }).kind).toBe('menu');
    expect(migratePage({ format: 9, id: 'p', slug: 'p', kind: 'review', rows: [] }).kind).toBe('review');
  });

  it('줄 nav: 앞뒤 공백 지우고 20자로, 비면 없앤다', () => {
    const p = migratePage({
      format: 9,
      id: 'p',
      slug: 'p',
      rows: [
        { id: 'r1', layout: '1', cells: [null], nav: '  공지  ' },
        { id: 'r2', layout: '1', cells: [null], nav: '가'.repeat(25) },
        { id: 'r3', layout: '1', cells: [null], nav: '   ' },
        { id: 'r4', layout: '1', cells: [null], nav: 3 },
      ],
    });
    expect(p.rows[0].nav).toBe('공지');
    expect(p.rows[1].nav).toBe('가'.repeat(NAV_MAX));
    expect('nav' in p.rows[2]).toBe(false);
    expect('nav' in p.rows[3]).toBe(false);
  });

  it('cleanNav', () => {
    expect(cleanNav(' 방송영상 ')).toBe('방송영상');
    expect(cleanNav('')).toBeUndefined();
    expect(cleanNav(null)).toBeUndefined();
  });

  it('후기 항목 정리: 올바른 이미지만, 모양이 틀린 메뉴는 null', () => {
    const it = migrateItem(
      { format: 9, id: 'rv_1', name: '하나', text: '좋았어요', sourceId: 'abc', menu: 'x', images: [img('m/a'), null, { type: 'image', key: '' }, 'y', img('m/b')] },
      'review',
    ) as ReviewItem;
    expect(it.kind).toBe('review');
    expect(it.menu).toBeNull();
    expect(it.images.map((m) => m.key)).toEqual(['m/a', 'm/b']);
    const it2 = migrateItem({ format: 9, id: 'rv_2', menu: { itemId: 'k1', name: '방송영상 패키지' } }, 'review') as ReviewItem;
    expect(it2.menu).toEqual({ itemId: 'k1', name: '방송영상 패키지' });
    expect(it2.name).toBe('');
    expect(it2.text).toBe('');
    expect(it2.sourceId).toBe('');
  });
});

describe('기본값', () => {
  it('newBlock reviews', () => {
    const b = newBlock('reviews', ['l1'], 'review') as ReviewsBlock;
    expect(b.variant).toBe('masonry');
    expect(b.props.limit).toBe(12);
    expect(b.props.more).toBe('loadMore');
    expect(b.props.writeButton).toBe(true);
    expect(b.props.filterBar).toBe(false);
    expect(b.props.source).toEqual({ mode: 'auto', listIds: ['l1'], categoryId: null, sort: 'manual' });
  });

  it('newItem review · newPage kind · 이름표', () => {
    const r = newItem('review');
    expect(r).toMatchObject({ kind: 'review', name: '', menu: null, text: '', images: [], sourceId: '' });
    expect(r.id.startsWith('rv_')).toBe(true);
    expect(newPage('x', 'x', 'X').kind).toBe('basic');
    expect(PAGE_KIND_LABEL).toEqual({ basic: '일반', menu: '메뉴페이지', review: '후기페이지' });
    expect(BLOCK_LABEL.reviews).toBe('후기 목록');
  });

  it('itemTitle · itemDate: 후기는 닉네임과 보낸 시각', () => {
    const r: ReviewItem = { ...newItem('review'), name: '하나', createdAt: '2026-12-20T01:02:03.000Z' };
    expect(itemTitle(r)).toBe('하나');
    expect(itemDate(r)).toBe('2026-12-20T01:02:03.000Z');
  });
});

describe('이동 박스 글자', () => {
  const lists: Record<string, ListWithItems> = {
    one: lw('one', '방송영상', [pkg('k1', '방송영상 패키지'), pkg('k2', '숨긴 패키지', true)]),
    two: lw('two', '프로젝트', [pkg('k3', 'A'), pkg('k4', 'B')]),
  };

  it('블록 제목이 있으면 제목', () => {
    expect(autoNavLabel(rowWith(pricingBlock(['one'], 'X', '메뉴판')), lists)).toBe('메뉴판');
  });
  it('제목이 비고 공개 항목이 하나면 그 항목 이름', () => {
    expect(autoNavLabel(rowWith(pricingBlock(['one'], 'YERIN 작가 X 협업 의뢰')), lists)).toBe('방송영상 패키지');
  });
  it('공개 항목이 둘이고 목록이 하나면 목록 이름', () => {
    expect(autoNavLabel(rowWith(pricingBlock(['two'], 'YERIN')), lists)).toBe('프로젝트');
  });
  it('목록이 없으면 영문 작은 제목, 그것도 없으면 블록 종류 이름', () => {
    const contact = newBlock('contact');
    contact.head = { ...contact.head, eyebrow: 'CONTACT', title: lineFromText('') };
    expect(autoNavLabel(rowWith(contact), lists)).toBe('CONTACT');
    const bare = newBlock('banner');
    bare.head = { ...bare.head, eyebrow: '', title: lineFromText('') };
    expect(autoNavLabel(rowWith(bare), lists)).toBe(BLOCK_LABEL.banner);
  });
  it('빈 줄은 빈 글자, 20자로 자른다', () => {
    expect(autoNavLabel(rowWith(null), lists)).toBe('');
    expect(autoNavLabel(rowWith(pricingBlock(['one'], '', '가'.repeat(30))), lists)).toBe('가'.repeat(20));
  });

  it('fillNav: 새 객체, 빈 글자 줄에는 nav를 두지 않는다', () => {
    const page: Page = { ...newPage('m', 'm', 'M'), kind: 'menu', rows: [rowWith(pricingBlock(['one'])), rowWith(null)] };
    const filled = fillNav(page, lists);
    expect(filled).not.toBe(page);
    expect(filled.rows[0].nav).toBe('방송영상 패키지');
    expect('nav' in filled.rows[1]).toBe(false);
    expect(page.rows[0].nav).toBeUndefined();
  });

  it('navEntries는 메뉴페이지에서만, nav 있는 줄만 차례대로', () => {
    const rows = [{ ...rowWith(null), id: 'a', nav: '공지' }, { ...rowWith(null), id: 'b' }, { ...rowWith(null), id: 'c', nav: 'Contact' }];
    const page: Page = { ...newPage('m', 'm', 'M'), kind: 'menu', rows };
    expect(navEntries(page)).toEqual([
      { rowId: 'a', label: '공지' },
      { rowId: 'c', label: 'Contact' },
    ]);
    expect(navEntries({ ...page, kind: 'basic' })).toEqual([]);
  });
});

describe('후기 입력 검사', () => {
  const ok = { name: '하나', text: '정말 만족스러웠어요!', agree: true, images: 2 };
  it('올바른 값은 오류 없음', () => {
    expect(reviewInputErrors(ok)).toEqual({});
  });
  it('칸별 오류', () => {
    expect(Object.keys(reviewInputErrors({ ...ok, name: '  ' }))).toEqual(['name']);
    expect(Object.keys(reviewInputErrors({ ...ok, name: '가'.repeat(21) }))).toEqual(['name']);
    expect(Object.keys(reviewInputErrors({ ...ok, text: '가'.repeat(9) }))).toEqual(['text']);
    expect(Object.keys(reviewInputErrors({ ...ok, text: '가'.repeat(1501) }))).toEqual(['text']);
    expect(Object.keys(reviewInputErrors({ ...ok, agree: false }))).toEqual(['agree']);
    expect(Object.keys(reviewInputErrors({ ...ok, images: 6 }))).toEqual(['images']);
  });
  it('formatYmdDot: 한국 시간 날짜', () => {
    expect(formatYmdDot('2026-12-20T03:00:00.000Z')).toBe('2026.12.20');
    expect(formatYmdDot('2026-12-20T15:00:00.000Z')).toBe('2026.12.21');
  });
});

describe('검사', () => {
  const home: Page = { ...newPage('home', '', 'Home') };
  const review = (id: string, sourceId: string): ReviewItem => ({ ...newItem('review'), id, name: '하나', text: '좋았어요 정말로요', sourceId });

  it('같은 sourceId 후기가 둘이면 경고', () => {
    const lists = { rl: lw('rl', '후기', [review('rv_a', 's1'), review('rv_b', 's1')], 'review') };
    const { warnings } = validateContent({ site: null!, pages: [home], lists, problems: [] });
    expect(warnings.some((w) => w.message.includes('두 번'))).toBe(true);
  });

  it('후기 목록 블록이 후기 목록이 아닌 목록에 연결되면 경고', () => {
    const page: Page = { ...newPage('rv', 'review', 'Review'), kind: 'review', rows: [rowWith(newBlock('reviews', ['wl'], 'work'))] };
    const lists = { wl: lw('wl', '작품', [], 'work') };
    const { warnings } = validateContent({ site: null!, pages: [home, page], lists, problems: [] });
    expect(warnings.some((w) => w.message.includes('후기 목록'))).toBe(true);
  });

  it('일반 페이지의 nav는 알림', () => {
    const page: Page = { ...newPage('g', 'g', 'G'), rows: [{ ...rowWith(null), nav: '공지' }] };
    const { warnings, errors } = validateContent({ site: null!, pages: [home, page], lists: {}, problems: [] });
    expect(errors).toEqual([]);
    expect(warnings.some((w) => w.message.includes('이동 박스'))).toBe(true);
  });

  it('후기 필수 값이 비면 경고(빌드는 멈추지 않음)', () => {
    const lists = { rl: lw('rl', '후기', [{ ...review('rv_a', ''), name: '' }], 'review') };
    const { warnings, errors } = validateContent({ site: null!, pages: [home], lists, problems: [] });
    expect(errors).toEqual([]);
    expect(warnings.some((w) => w.path.includes('rv_a'))).toBe(true);
  });
});
