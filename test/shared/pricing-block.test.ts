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
const ctx = { ...CTX, data: { ...CTX.data, lists: { l1: { list, items: [it1, it2] } } } as any };

describe('메뉴판 목록 블록', () => {
  it('메뉴판 목록 블록은 패키지 표를 그린다', () => {
    const s = renderToString(h(SiteContext.Provider, { value: ctx }, h(BlockView, { block: newBlock('pricing', ['l1'], 'package') })));
    expect(s).toContain('blk--pricing');
    expect(s).toMatch(/>배너</);
    expect(s).toContain('배너 디자인');
    expect(s).toContain('상세페이지');
    expect(s).not.toContain('기업');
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
