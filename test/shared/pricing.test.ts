/** 패키지 표 (형식 5~6): 기본값 · 읽기 변환 · 계산 · 검사 */
import { describe, expect, it } from 'vitest';
import { FormatError, migrateBlock, migrateItem, migrateList } from '../../src/shared/migrate';
import { BLOCK_DESC, BLOCK_LABEL, BLOCK_LIST_KINDS, blockFitsCell, LIST_KIND_LABEL, newBlock, newItem } from '../../src/shared/defaults';
import {
  changeRowType,
  hasDescRow,
  hasDetail,
  pricingApplyTarget,
  pricingStarter,
  pricingTierLabel,
  recommendedIndex,
  removeColumn,
  visibleRows,
} from '../../src/shared/pricing';
import { validateContent } from '../../src/shared/validate';
import { defaultApplyForm } from '../../src/shared/apply';
import type { PackageItem, PackageRow, PackageTier } from '../../src/shared/types';

const tier = (id: string, name = id.toUpperCase(), price = '', recommended = false): PackageTier => ({
  id,
  name,
  price,
  note: '',
  headline: '',
  desc: '',
  recommended,
});
const item = (patch: Partial<PackageItem> = {}): PackageItem => ({ ...(newItem('package') as PackageItem), name: '배너', ...patch });

describe('패키지 표 기본값', () => {
  it('newItem은 등급·행이 비어 있고 기본 글자를 갖는다', () => {
    const it = newItem('package') as PackageItem;
    expect([it.tiers, it.rows, it.descLabel, it.buttonLabel, it.applyOpen]).toEqual([[], [], '패키지 설명', '구매하기', true]);
    expect('priceFrom' in it).toBe(false);
  });
  it('pricingStarter: STANDARD·DELUXE·PREMIUM, 행 3개(check·text·text)', () => {
    const s = pricingStarter();
    expect(s.tiers.map((c) => c.name)).toEqual(['STANDARD', 'DELUXE', 'PREMIUM']);
    expect(s.tiers.every((t) => t.recommended === false && t.price === '' && t.note === '')).toBe(true);
    expect(s.rows.map((r) => [r.label, r.type])).toEqual([
      ['상업적 이용 가능', 'check'],
      ['작업일', 'text'],
      ['수정 횟수', 'text'],
    ]);
  });
  it('블록: 모양 default, 끌어서 정한 순서, 전부 보이기, 더보기 없음, 좁은 칸 불가', () => {
    const b = newBlock('pricing', ['l1'], 'package');
    expect(b.variant).toBe('default');
    expect(b.props).toMatchObject({ filterBar: true, limit: 0, more: 'none', source: { mode: 'auto', listIds: ['l1'], sort: 'manual' } });
    expect(blockFitsCell('pricing', 'third')).toBe(false);
    expect(blockFitsCell('pricing', 'half')).toBe(true);
  });
  it('블록 이름·설명·목록 종류', () => {
    expect(BLOCK_LABEL.pricing).toBe('메뉴판 목록');
    expect(BLOCK_DESC.pricing).toBe('패키지 등급·가격 비교표 + 신청 버튼');
    expect(BLOCK_DESC.circles).toBe('협업 작가를 원형 이미지로');
    expect(BLOCK_LIST_KINDS.pricing).toEqual(['package']);
    expect(BLOCK_LIST_KINDS.circles).toEqual(['collab']);
    expect(Object.keys(LIST_KIND_LABEL)).not.toContain('pricing');
  });
});

describe('패키지 표 읽기 (migrate)', () => {
  it('등급은 4개까지, 행 type은 check/text만, 없는 등급 열쇠는 버린다', () => {
    const it = migrateItem(
      {
        id: 'k1',
        name: 'x',
        tiers: [tier('a'), tier('b'), tier('c'), tier('d'), tier('e')],
        rows: [
          { id: 'r1', label: 'L', type: 'weird', cells: { a: '1', zz: '2', b: 3 } },
          { id: 'r2', label: 'M', type: 'check', cells: 'no' },
        ],
      },
      'package',
    ) as PackageItem;
    expect(it.tiers.map((c) => c.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(it.rows[0]).toEqual({ id: 'r1', label: 'L', type: 'text', cells: { a: '1', b: '3' } });
    expect(it.rows[1].cells).toEqual({});
  });
  it('tiers·rows가 없으면 빈 배열, 빈 글자는 기본값, applyOpen은 false일 때만 끈다', () => {
    const it = migrateItem({ id: 'k2', name: 'x', descLabel: '', buttonLabel: '' }, 'package') as PackageItem;
    expect([it.tiers, it.rows, it.descLabel, it.buttonLabel, it.applyOpen]).toEqual([[], [], '패키지 설명', '구매하기', true]);
    expect((migrateItem({ id: 'k3', applyOpen: false }, 'package') as PackageItem).applyOpen).toBe(false);
  });
  it('형식 9로 읽고, 메뉴판 블록의 목록 설정을 채운다', () => {
    expect(migrateItem({ id: 'k4' }, 'package').format).toBe(9);
    const b = migrateBlock({ id: 'b1', type: 'pricing', props: { source: { mode: 'auto', listIds: ['l1'], sort: 'old' } } });
    expect(b.type).toBe('pricing');
    expect(b.props).toMatchObject({ source: { sort: 'old' }, limit: 0, more: 'none' });
  });
  it('옛 패키지: 포함 내용은 설명으로, 시작 가격은 지운다, 형식 9', () => {
    const k = migrateItem(
      {
        format: 3,
        id: 'k1',
        name: '데뷔',
        priceFrom: '₩300,000~',
        tiers: [{ id: 't1', name: 'Standard', price: '₩550,000', note: '약 4주', features: ['모델링', '', '리깅'], recommended: true }],
      },
      'package',
    ) as PackageItem;
    expect(k.format).toBe(9);
    // 작성란이 없던 패키지라 등급 작성란은 기본 작성란
    expect(k.tiers[0]).toEqual({ id: 't1', name: 'Standard', price: '₩550,000', note: '약 4주', headline: '', desc: '모델링\n리깅', recommended: true, form: defaultApplyForm() });
    expect('features' in k.tiers[0]).toBe(false);
    expect('priceFrom' in k).toBe(false);
    expect(k.rows).toEqual([]);
    expect(k.descLabel).toBe('패키지 설명');
    expect(k.buttonLabel).toBe('구매하기');
  });
  it('설명이 이미 있으면 포함 내용으로 덮지 않는다', () => {
    const k = migrateItem({ format: 4, id: 'k1', tiers: [{ id: 't1', desc: '그대로', features: ['x'] }] }, 'package') as PackageItem;
    expect(k.tiers[0].desc).toBe('그대로');
  });
  it('가격표 목록·항목(형식 4)은 패키지로 읽는다 — 열 id가 등급 id라 행 값이 그대로 맞는다', () => {
    expect(migrateList({ format: 4, id: 'l1', kind: 'pricing', name: '가격표', categories: [], order: ['q1'] }).kind).toBe('package');
    const k = migrateItem(
      {
        format: 4,
        id: 'q1',
        kind: 'pricing',
        title: '배너 디자인',
        summary: '한 줄',
        categoryIds: ['cat_a'],
        columns: [{ id: 'pc_a', name: 'STANDARD', price: '22,000원', headline: '배너', desc: '1500px' }],
        rows: [{ id: 'pr_1', label: '작업일', type: 'text', cells: { pc_a: '2일', pc_gone: 'x' } }],
        descLabel: '구성',
        buttonLabel: '신청',
        applyOpen: false,
      },
      'package',
    ) as PackageItem;
    expect(k).toMatchObject({ kind: 'package', name: '배너 디자인', summary: '한 줄', categoryIds: ['cat_a'], descLabel: '구성', buttonLabel: '신청', applyOpen: false });
    expect(k.tiers).toEqual([{ id: 'pc_a', name: 'STANDARD', price: '22,000원', note: '', headline: '배너', desc: '1500px', recommended: false, form: defaultApplyForm() }]);
    expect(k.rows).toEqual([{ id: 'pr_1', label: '작업일', type: 'text', cells: { pc_a: '2일' } }]);
    expect('title' in k || 'columns' in k).toBe(false);
  });
  it('형식 9보다 새 파일은 거절', () => {
    expect(() => migrateItem({ format: 10, id: 'k1' }, 'package')).toThrow(FormatError);
  });
});

describe('패키지 표 계산', () => {
  it('등급 글자: 가격이 비면 이름만, 60자로 자른다', () => {
    expect(pricingTierLabel(tier('a', 'STANDARD', '22,000원'))).toBe('STANDARD · 22,000원');
    expect(pricingTierLabel(tier('a', 'STANDARD', '  '))).toBe('STANDARD');
    expect(pricingTierLabel(tier('a', 'N'.repeat(50), 'P'.repeat(50))).length).toBe(60);
  });
  it('신청 대상: 패키지 이름·등급 글자, 이름은 100자', () => {
    const t = pricingApplyTarget(item({ id: 'k9', name: 'T'.repeat(120) }), tier('a', 'DELUXE', '220,000원'));
    expect(t).toMatchObject({ id: 'k9', name: 'T'.repeat(100), tier: 'DELUXE · 220,000원', avatar: null });
    // 패키지마다 정한 작성란이 함께 간다
    expect(t.form?.questions.map((q) => q.label)).toEqual(['디스코드 ID', '요청 사항']);
  });
  it('신청 대상: 등급이 없으면 tier가 빈 글자', () => {
    const k = { ...(newItem('package') as PackageItem), id: 'k1', name: '데뷔' };
    expect(pricingApplyTarget(k, null)).toMatchObject({ id: 'k1', name: '데뷔', tier: '', avatar: null });
  });
  it('설명 행은 어느 등급에든 글이 있을 때만', () => {
    expect(hasDescRow(item({ tiers: [tier('a'), tier('b')] }))).toBe(false);
    expect(hasDescRow(item({ tiers: [tier('a'), { ...tier('b'), desc: '수정 2회' }] }))).toBe(true);
  });
  it('보이는 행: check는 늘, text는 지금 등급 중 값이 있을 때만 (지운 등급의 값은 세지 않는다)', () => {
    const rows: PackageRow[] = [
      { id: 'r1', label: '보정', type: 'check', cells: {} },
      { id: 'r2', label: '빈 글', type: 'text', cells: { a: ' ', gone: '3일' } },
      { id: 'r3', label: '작업일', type: 'text', cells: { b: '9일' } },
    ];
    expect(visibleRows(item({ tiers: [tier('a'), tier('b')], rows })).map((r) => r.id)).toEqual(['r1', 'r3']);
  });
  it('등급 지우기는 모든 행에서 그 등급 값을 뺀다', () => {
    const it = removeColumn(item({ tiers: [tier('a'), tier('b')], rows: [{ id: 'r', label: 'x', type: 'text', cells: { a: '1', b: '2' } }] }), 'a');
    expect(it.tiers.map((c) => c.id)).toEqual(['b']);
    expect(it.rows[0].cells).toEqual({ b: '2' });
  });
  it('행 종류를 바꾸면 값을 비운다, 같은 종류면 그대로', () => {
    const r = { id: 'r', label: 'x', type: 'text' as const, cells: { a: '2일' } };
    expect(changeRowType(r, 'check').cells).toEqual({});
    expect(changeRowType(r, 'text')).toBe(r);
  });
  it('추천 자리: 첫 추천 등급, 없으면 0', () => {
    expect(recommendedIndex(item({ tiers: [tier('a'), tier('b', 'B', '', true), tier('c', 'C', '', true)] }))).toBe(1);
    expect(recommendedIndex(item({ tiers: [tier('a'), tier('b')] }))).toBe(0);
    expect(recommendedIndex(item({ tiers: [] }))).toBe(0);
  });
  it('자세히 보기: 자세한 내용이 하나라도 있을 때만', () => {
    const base = newItem('package') as PackageItem;
    const member = { ref: null, name: 'Y', avatar: null, url: '', role: '' };
    const img = { kind: 'image', src: 'a.png', alt: '' } as any;
    expect(hasDetail(base)).toBe(false);
    expect(hasDetail({ ...base, cautions: '  ' })).toBe(false);
    expect(hasDetail({ ...base, members: [member] })).toBe(true);
    expect(hasDetail({ ...base, steps: [{ id: 's', title: 'x', duration: '' }] })).toBe(true);
    expect(hasDetail({ ...base, stepsNote: 'x' })).toBe(true);
    expect(hasDetail({ ...base, examples: [{} as any] })).toBe(true);
    expect(hasDetail({ ...base, cautions: 'x' })).toBe(true);
    expect(hasDetail({ ...base, refund: 'x' })).toBe(true);
    expect(hasDetail({ ...base, banner: img })).toBe(true);
  });
});

describe('패키지 표 검사', () => {
  it('등급이 없는 공개 패키지는 경고 (숨긴 것·휴지통은 뺀다)', () => {
    const list = { format: 5, id: 'l1', kind: 'package' as const, name: '패키지', categories: [], order: [] };
    const res = validateContent({
      site: null as any,
      pages: [],
      problems: [],
      lists: {
        l1: {
          list,
          items: [item({ id: 'k1' }), item({ id: 'k2', deletedAt: '2026-01-01' }), item({ id: 'k3', hidden: true }), item({ id: 'k4', tiers: [tier('a')] })],
        },
      },
    });
    expect(res.warnings.filter((w) => w.message.includes('등급')).map((w) => w.path)).toEqual(['lists/l1/items/k1.json']);
  });
});
