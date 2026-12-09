// @vitest-environment happy-dom
/** 패키지 상세 창: 등급 카드 대신 같은 표, 메일 문의 링크, 신청서 열고 닫기 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { SiteContext } from '../../src/app/ctx';
import { ItemModal } from '../../src/components/modals';
import { newItem } from '../../src/shared/defaults';
import type { PackageItem } from '../../src/shared/types';
import { CTX } from './site-ctx';

const tier = { id: 'a', name: 'STANDARD', price: '22,000원', note: '', headline: '', desc: '', recommended: false };
const pkg: PackageItem = { ...(newItem('package') as PackageItem), id: 'k1', name: '데뷔 패키지', tiers: [tier], cautions: '주의' };
const list = { format: 4, id: 'l1', kind: 'package' as const, name: '패키지', categories: [], order: [] };
const mk = (contacts: any[] = []) => ({
  ...CTX,
  ui: { openLightbox() {}, openItem() {}, openApply() {} } as any,
  data: {
    lists: { l1: { list, items: [pkg] } },
    config: { applyUrl: '', turnstileSiteKey: '' },
    site: { contacts },
  } as any,
});

let host: HTMLElement;
let onClose = vi.fn();
const mount = (value: any) => {
  onClose = vi.fn();
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(h(SiteContext.Provider, { value }, h(ItemModal, { itemId: 'k1', scope: ['k1'], onClose })), host));
};
afterEach(() => {
  act(() => render(null, host));
  host.remove();
  document.documentElement.classList.remove('locked');
});

describe('패키지 상세 창', () => {
  it('상세 창에는 등급 카드 대신 같은 표가 있고 아래 막대가 없다', () => {
    mount(mk());
    expect(host.querySelector('.kd__menu .ptab__tbl')).toBeTruthy();
    expect(host.querySelector('.kd__tiers')).toBeNull();
    expect(host.querySelector('.kd__bar')).toBeNull();
    expect(host.textContent).not.toContain('자세히 보기');
    expect(host.querySelector('.kd__menu .ptab__h')).toBeNull();
  });

  it('메일 연락처가 있으면 메일로 문의하기 링크', () => {
    mount(mk([{ type: 'email', value: 'a@b.kr' }]));
    const a = host.querySelector<HTMLAnchorElement>('a.kd__ask')!;
    expect(a.getAttribute('href')!.startsWith('mailto:a@b.kr')).toBe(true);
    expect(decodeURIComponent(a.getAttribute('href')!)).toContain('[패키지 문의] 데뷔 패키지');
    expect(a.textContent).toContain('메일로 문의하기');
  });

  it('연락처가 없으면 문의 링크가 없다', () => {
    mount(mk());
    expect(host.querySelector('.kd__ask')).toBeNull();
  });

  it('상세 창 표에서 구매하기를 누르면 신청서가 열리고, 닫으면 신청서만 닫힌다', () => {
    mount(mk());
    expect(host.querySelector('.modal--apply')).toBeNull();
    const buy = [...host.querySelectorAll<HTMLButtonElement>('.ptab__buy')].find((b) => b.textContent?.includes('구매하기'))!;
    act(() => buy.click());
    expect(host.querySelector('.modal--apply')).toBeTruthy();
    const close = host.querySelector<HTMLButtonElement>('.modal--apply button[aria-label="닫기"]')!;
    act(() => close.click());
    expect(host.querySelector('.modal--apply')).toBeNull();
    expect(host.querySelector('.kd')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('신청서 위에서 Esc를 누르면 신청서만 닫히고, 한 번 더 누르면 상세 창이 닫힌다', () => {
    mount(mk());
    const buy = [...host.querySelectorAll<HTMLButtonElement>('.ptab__buy')].find((b) => b.textContent?.includes('구매하기'))!;
    act(() => buy.click());
    expect(host.querySelector('.modal--apply')).toBeTruthy();
    const esc = () => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    esc();
    expect(host.querySelector('.modal--apply')).toBeNull();
    expect(host.querySelector('.kd')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    esc();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
