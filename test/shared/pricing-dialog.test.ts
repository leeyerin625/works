// @vitest-environment happy-dom
/** 가격표 목록: 표 사이 간격, App 맨 위에서 여는 신청서의 화면 잠금·포커스 (최종 리뷰 Important 1·2) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { SiteContext } from '../../src/app/ctx';
import { BlockView } from '../../src/blocks';
import { ApplyForm } from '../../src/components/apply';
import { newBlock, newItem } from '../../src/shared/defaults';
import { pricingApplyTarget } from '../../src/shared/pricing';
import type { PackageItem } from '../../src/shared/types';
import { CTX } from './site-ctx';

const col = { id: 'a', name: 'STANDARD', price: '22,000원', note: '', headline: '', desc: '', recommended: false };
const it1: PackageItem = { ...(newItem('package') as PackageItem), id: 'q1', name: '배너', tiers: [col] };
const it2: PackageItem = { ...(newItem('package') as PackageItem), id: 'q2', name: '상세', tiers: [col] };
const list = { format: 4, id: 'l1', kind: 'package' as const, name: '가격표', categories: [], order: [] };
const ctx = {
  ...CTX,
  data: {
    lists: { l1: { list, items: [it1, it2] } },
    config: { applyUrl: '', turnstileSiteKey: '' },
    site: { contacts: [] },
  } as any,
};

let host: HTMLElement;
const mount = (node: any, value: any = ctx) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(h(SiteContext.Provider, { value }, node), host));
};
afterEach(() => {
  act(() => render(null, host));
  host.remove();
  document.head.querySelectorAll('style').forEach((s) => s.remove());
  document.documentElement.classList.remove('locked');
});

describe('가격표 사이 간격', () => {
  it('표만 보일 때(표 + 자세히 보기) 둘째 가격표 위에 56px 간격이 있다', () => {
    const style = document.createElement('style');
    style.textContent = readFileSync('src/styles/main.css', 'utf8');
    document.head.appendChild(style);
    mount(h(BlockView, { block: { ...newBlock('pricing', ['l1'], 'package'), variant: 'compact' } as any }));
    const its = host.querySelectorAll('.lb--pricing .it');
    expect(its.length).toBe(2);
    expect(getComputedStyle(its[1]).marginTop).toBe('56px');
  });
  it('내용을 모두 펼치면(기본) 패키지 사이를 더 띄우고 선으로 나눈다', () => {
    const style = document.createElement('style');
    style.textContent = readFileSync('src/styles/main.css', 'utf8');
    document.head.appendChild(style);
    mount(h(BlockView, { block: newBlock('pricing', ['l1'], 'package') }));
    const its = host.querySelectorAll('.lb--pricing-full .it');
    expect(its.length).toBe(2);
    expect(getComputedStyle(its[1]).marginTop).toBe('72px');
    expect(getComputedStyle(its[1].querySelector('.kd--inline')!).borderTopWidth).toBe('1px');
  });
});

describe('카테고리 칩과 휴대폰 등급 탭', () => {
  it('칩을 바꿔도 앞 가격표에서 고른 등급이 새로 맨 위에 온 가격표로 옮겨 가지 않는다', () => {
    const cols = ['A', 'B', 'C'].map((n) => ({ id: n, name: n, price: '', note: '', headline: '', desc: '', recommended: false }));
    const p1: PackageItem = { ...it1, tiers: cols, categoryIds: ['cat_a'] };
    const p2: PackageItem = { ...it2, tiers: cols, categoryIds: ['cat_b'] };
    const l = { ...list, categories: [{ id: 'cat_a', name: '배너' }, { id: 'cat_b', name: '영상' }] };
    mount(h(BlockView, { block: newBlock('pricing', ['l1'], 'package') }), { ...ctx, data: { ...ctx.data, lists: { l1: { list: l, items: [p1, p2] } } } });
    const tabs = () => [...host.querySelector('.ptab')!.querySelectorAll<HTMLButtonElement>('.ptab__tab')];
    // '전체'에서 맨 위 가격표의 3번째 등급을 고르고, 다른 가격표만 보이는 칩을 누른다
    const first = host.querySelector('.ptab__t')!.textContent;
    const other = first === '배너' ? { title: '상세', chip: '영상' } : { title: '배너', chip: '배너' };
    act(() => tabs()[2].click());
    expect(tabs()[2].getAttribute('aria-selected')).toBe('true');
    const chip = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(other.chip))!;
    act(() => chip.click());
    expect(host.querySelectorAll('.ptab')).toHaveLength(1);
    expect(host.querySelector('.ptab__t')?.textContent).toBe(other.title);
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
  });
});

describe('가격표 신청서 창', () => {
  it('열면 뒤 화면을 잠그고 창으로 포커스를 옮기며, 닫으면 둘 다 되돌린다', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    mount(h(ApplyForm, { target: pricingApplyTarget(it1, col), onClose: () => {} }));
    expect(document.documentElement.classList.contains('locked')).toBe(true);
    expect(document.activeElement).toBe(host.querySelector('[role="dialog"]'));
    act(() => render(null, host));
    expect(document.documentElement.classList.contains('locked')).toBe(false);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('확인 칸(Turnstile)을 불러오지 못하면 신청서에도 안내한다', async () => {
    (window as any).turnstile = {
      render: (_el: HTMLElement, o: Record<string, () => void>) => {
        setTimeout(() => o['error-callback']!(), 0);
        return 'w1';
      },
      reset() {},
      remove() {},
    };
    try {
      const online = { ...ctx, data: { ...ctx.data, config: { applyUrl: 'https://apply.test/', turnstileSiteKey: 'k' } } };
      mount(h(ApplyForm, { target: pricingApplyTarget(it1, col), onClose: () => {} }), online);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(host.textContent).toContain('확인 칸을 불러오지 못했어요. 광고 차단을 잠시 끄거나 다른 브라우저에서 다시 열어 주세요.');
    } finally {
      delete (window as any).turnstile;
    }
  });

  it('긴 추적 꼬리표(?fbclid=…)로 들어와도 신청서의 page는 경로만 보낸다', async () => {
    const before = location.href;
    history.replaceState(null, '', '/generalmenu?fbclid=' + 'x'.repeat(300));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    (window as any).turnstile = {
      render: (_el: HTMLElement, o: { callback: (t: string) => void }) => {
        setTimeout(() => o.callback('tok'), 0);
        return 'w1';
      },
      reset() {},
      remove() {},
    };
    const tick = () =>
      act(async () => {
        await new Promise((r) => setTimeout(r, 0));
        await new Promise((r) => setTimeout(r, 0));
      });
    try {
      const online = { ...ctx, data: { ...ctx.data, config: { applyUrl: 'https://apply.test/', turnstileSiteKey: 'k' } } };
      mount(h(ApplyForm, { target: pricingApplyTarget(it1, col), onClose: () => {} }), online);
      await tick();
      const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
        el.value = value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      act(() => {
        for (const el of host.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type]), input[type="text"], textarea')) type(el, '테스트 내용입니다');
        type(host.querySelector<HTMLInputElement>('input[type="email"]')!, 'a@b.test');
        const consent = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
        consent.checked = true;
        consent.dispatchEvent(new Event('change', { bubbles: true }));
      });
      act(() => {
        host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await tick();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
      expect(body.page).toBe('/generalmenu');
    } finally {
      history.replaceState(null, '', before);
      vi.unstubAllGlobals();
      delete (window as any).turnstile;
    }
  });

  it('이미 잠긴 화면(패키지 상세 창) 위에서 닫으면 잠금을 그대로 둔다', () => {
    document.documentElement.classList.add('locked');
    mount(h(ApplyForm, { target: pricingApplyTarget(it1, col), onClose: () => {} }));
    act(() => render(null, host));
    expect(document.documentElement.classList.contains('locked')).toBe(true);
  });
});
