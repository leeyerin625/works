/** 가격표 목록 블록 그리기, 패키지 신청 대상 */
import { describe, expect, it } from 'vitest';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { SiteContext } from '../../src/app/ctx';
import { BlockView } from '../../src/blocks';
import { newBlock, newItem } from '../../src/shared/defaults';
import { pricingApplyTarget } from '../../src/shared/pricing';
import type { PackageItem } from '../../src/shared/types';
import { CTX } from './site-ctx';

const list = { format: 4, id: 'l1', kind: 'package' as const, name: '가격표', categories: [{ id: 'cat_a', name: '배너' }], order: [] };
const it1: PackageItem = {
  ...(newItem('package') as PackageItem),
  id: 'q1',
  name: '배너 디자인',
  categoryIds: ['cat_a'],
  tiers: [{ id: 'a', name: 'STANDARD', price: '22,000원', note: '', headline: '', desc: '', recommended: false }],
};
const it2: PackageItem = { ...(newItem('package') as PackageItem), id: 'q2', name: '상세페이지', tiers: [{ id: 'a', name: 'PREMIUM', price: '990,000원', note: '', headline: '', desc: '', recommended: false }] };
const ctx = { ...CTX, data: { ...CTX.data, site: { contacts: [] }, lists: { l1: { list, items: [it1, it2] } } } as any };
const withDetail: PackageItem = { ...it1, steps: [{ id: 's1', title: '시안 작업', duration: '1주' }], cautions: '수정은 2회까지' };
const ctx2 = { ...ctx, data: { ...ctx.data, lists: { l1: { list, items: [withDetail] } } } as any };

describe('메뉴판 목록 블록', () => {
  it('메뉴판 목록 블록은 패키지 표를 그린다', () => {
    const s = renderToString(h(SiteContext.Provider, { value: ctx }, h(BlockView, { block: newBlock('pricing', ['l1'], 'package') })));
    expect(s).toContain('blk--pricing');
    expect(s).toMatch(/>배너</);
    expect(s).toContain('배너 디자인');
    expect(s).toContain('상세페이지');
    expect(s).not.toContain('기업');
  });
  it('기본 모양은 자세히 보기 창의 내용(작업 과정·주의사항)을 블록 안에 펼치고, 자세히 보기 링크는 없다', () => {
    const s = renderToString(h(SiteContext.Provider, { value: ctx2 }, h(BlockView, { block: newBlock('pricing', ['l1'], 'package') })));
    expect(s).toContain('kd--inline');
    expect(s).toContain('작업 과정 및 기간');
    expect(s).toContain('시안 작업');
    expect(s).toContain('수정은 2회까지');
    expect(s).not.toContain('ptab__more');
  });
  it('표 + 자세히 보기 모양은 표와 자세히 보기 링크만', () => {
    const block = { ...newBlock('pricing', ['l1'], 'package'), variant: 'compact' } as any;
    const s = renderToString(h(SiteContext.Provider, { value: ctx2 }, h(BlockView, { block })));
    expect(s).not.toContain('kd--inline');
    expect(s).not.toContain('시안 작업');
    expect(s).toContain('ptab__more');
  });
});

describe('패키지 신청 대상', () => {
  it('등급이 있으면 이름 · 가격, 없으면 빈 tier', () => {
    const pkg = { ...(newItem('package') as PackageItem), id: 'k1', name: '데뷔' };
    const tier = { id: 't', name: 'Standard', price: '₩550,000', note: '', headline: '', desc: '', recommended: false };
    expect(pricingApplyTarget(pkg, tier)).toMatchObject({ id: 'k1', name: '데뷔', tier: 'Standard · ₩550,000' });
    expect(pricingApplyTarget(pkg, null).tier).toBe('');
  });
});
