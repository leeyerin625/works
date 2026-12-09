/** 가격표 하나 그리기 (components/pricing.tsx) */
import { describe, expect, it } from 'vitest';
import { h } from 'preact';
import { PricingTable } from '../../src/components/pricing';
import { newItem } from '../../src/shared/defaults';
import type { PackageItem } from '../../src/shared/types';
import { render } from './site-ctx';

const tier = (o: object) => ({ note: '', recommended: false, ...o });
const cols = [
  tier({ id: 'a', name: 'STANDARD', price: '22,000원', headline: '배너 디자인', desc: '사이즈 : 1500*1500px\n정사각형' }),
  tier({ id: 'b', name: 'DELUXE', price: '', headline: '', desc: '' }),
] as PackageItem['tiers'];
const make = (patch: Partial<PackageItem> = {}) =>
  ({
    ...(newItem('package') as PackageItem),
    name: '배너·상세페이지 디자인',
    tiers: cols,
    rows: [
      { id: 'r1', label: '보정작업', type: 'check', cells: { b: '1' } },
      { id: 'r2', label: '시안개수', type: 'text', cells: {} },
      { id: 'r3', label: '작업일', type: 'text', cells: { a: '2일', b: '9일' } },
    ],
    ...patch,
  }) as PackageItem;
const html = (p?: Partial<PackageItem>) => render(h(PricingTable, { item: make(p), onBuy: () => {} }));
const htmlWith = (p: Partial<PackageItem>, props: object = {}) => render(h(PricingTable, { item: make(p), onBuy: () => {}, ...props }));

describe('PricingTable', () => {
  it('머리: 이름과 가격, 가격이 빈 열은 이름만', () => {
    const s = html();
    expect(s).toContain('<span class="ptab__n">STANDARD</span><strong class="ptab__p">22,000원</strong>');
    expect(s).toMatch(/<span class="ptab__n">DELUXE<\/span><\/th>/);
  });
  it('설명 행: descLabel + 굵은 첫 줄 + 설명', () => {
    const s = html();
    expect(s).toContain('패키지 설명');
    expect(s).toContain('<strong>배너 디자인</strong>');
    expect(s).toContain('사이즈 : 1500*1500px\n정사각형');
  });
  it('check 행은 ✓/— , 빈 text 행은 감춘다', () => {
    const s = html();
    expect(s).toContain('보정작업');
    expect(s).toContain('class="ptab__no"');
    expect(s).not.toContain('시안개수');
    expect(s).toContain('9일');
  });
  it('버튼은 열마다 buttonLabel, 신청을 끄면 모두 꺼진다', () => {
    expect(html().match(/구매하기/g)?.length).toBeGreaterThanOrEqual(2);
    const off = html({ applyOpen: false });
    expect(off).not.toContain('구매하기');
    expect(off).toContain('지금은 신청을 받지 않아요');
    expect(off).toMatch(/disabled/);
  });
  it('등급이 없으면 표 대신 신청하기 버튼 하나', () => {
    const s = html({ tiers: [] });
    expect(s).toContain('배너·상세페이지 디자인');
    expect(s).not.toContain('ptab__tbl');
    expect(s).toMatch(/ptab__solo[^]*신청하기/);
    const off = html({ tiers: [], applyOpen: false });
    expect(off).toMatch(/ptab__solo[^]*지금은 신청을 받지 않아요/);
  });
  it('note는 가격 아래, 추천은 첫 추천 등급만 강조', () => {
    const three = [
      tier({ id: 'a', name: 'A', price: '1원', note: 'VAT 별도' }),
      tier({ id: 'b', name: 'B', price: '2원', recommended: true }),
      tier({ id: 'c', name: 'C', price: '3원', recommended: true }),
    ] as PackageItem['tiers'];
    const s = html({ tiers: three });
    expect(s).toContain('<strong class="ptab__p">1원</strong><span class="ptab__note">VAT 별도</span>');
    expect(s.match(/ptab__head--rec/g)).toHaveLength(1);
    const wide = s.slice(s.indexOf('ptab__wide'), s.indexOf('ptab__narrow'));
    expect(wide.match(/ptab__rec"/g)).toHaveLength(1);
    expect(s).toMatch(/aria-selected="true"[^>]*>B</);
  });
  it('대표 이미지와 자세히 보기', () => {
    const avatar = { type: 'image', key: 'k', w: 10, h: 10, alt: '' } as any;
    const s = htmlWith({ avatar, cautions: '주의' }, { onDetail: () => {} });
    expect(s).toContain('ptab__av');
    expect(s).toContain('자세히 보기');
    expect(htmlWith({ cautions: '주의' })).not.toContain('자세히 보기');
    expect(htmlWith({}, { onDetail: () => {} })).not.toContain('자세히 보기');
  });
});
