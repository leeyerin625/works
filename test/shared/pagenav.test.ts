// @vitest-environment happy-dom
/** 메뉴페이지의 이동 박스 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { SiteContext } from '../../src/app/ctx';
import { activeRowId, PageNav } from '../../src/components/pagenav';
import { newPage, newRow } from '../../src/shared/defaults';
import type { Page } from '../../src/shared/types';
import { CTX } from './site-ctx';

const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));

function menuPage(navs: (string | undefined)[], kind: Page['kind'] = 'menu'): Page {
  const rows = navs.map((nav, i) => ({ ...newRow('1'), id: `r${i}`, ...(nav ? { nav } : {}) }));
  return { ...newPage('m', 'm', 'M'), kind, rows };
}

let host: HTMLElement | null = null;
function mount(page: Page, hidden = false): HTMLElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(h(SiteContext.Provider, { value: { ...CTX, page } }, h(PageNav, { page, hidden })), host!));
  return host;
}
function setMedia(wide: boolean, hover: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: q.includes('min-width') ? wide : q.includes('hover') ? hover : false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}
function addRowEls(tops: number[]) {
  tops.forEach((top, i) => {
    const el = document.createElement('section');
    el.setAttribute('data-row', `r${i}`);
    el.getBoundingClientRect = () => ({ top, bottom: top + 400, left: 0, right: 0, width: 0, height: 400, x: 0, y: top, toJSON() {} }) as DOMRect;
    document.body.appendChild(el);
  });
}

beforeEach(() => {
  document.documentElement.style.setProperty('--hdr', '64px');
  setMedia(true, true);
});
afterEach(() => {
  if (host) render(null, host);
  document.body.innerHTML = '';
  host = null;
});

describe('activeRowId', () => {
  it('위 끝이 offset을 지난 마지막 줄', () => {
    expect(activeRowId([{ id: 'a', top: -700 }, { id: 'b', top: -200 }, { id: 'c', top: 500 }], 64)).toBe('b');
  });
  it('모두 아래에 있으면 첫 줄, 없으면 null', () => {
    expect(activeRowId([{ id: 'a', top: 100 }, { id: 'b', top: 600 }], 64)).toBe('a');
    expect(activeRowId([], 64)).toBeNull();
  });
});

describe('PageNav', () => {
  it('메뉴페이지 + nav 있으면 줄 순서대로 버튼', () => {
    const el = mount(menuPage(['공지', undefined, '방송영상 패키지', 'Contact']));
    const nav = el.querySelector('nav[aria-label="페이지 안 이동"]');
    expect(nav).not.toBeNull();
    expect([...nav!.querySelectorAll('.pnav__it')].map((b) => b.textContent)).toEqual(['공지', '방송영상 패키지', 'Contact']);
  });

  it('일반 페이지 · nav 모두 빈 메뉴페이지 · hidden이면 그리지 않는다', () => {
    expect(mount(menuPage(['공지'], 'basic')).querySelector('nav')).toBeNull();
    render(null, host!);
    expect(mount(menuPage([undefined, undefined])).querySelector('nav')).toBeNull();
    render(null, host!);
    expect(mount(menuPage(['공지']), true).querySelector('nav')).toBeNull();
  });

  it('누르면 그 줄로 헤더 높이만큼 띄워 스크롤하고, 주소의 #은 그대로', () => {
    addRowEls([0, 900]);
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    const before = location.hash;
    const el = mount(menuPage(['공지', '방송영상']));
    act(() => (el.querySelectorAll<HTMLButtonElement>('.pnav__it')[1]).click());
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo.mock.calls[0][0].top).toBe(900 - 64);
    expect(location.hash).toBe(before);
  });

  it('지금 줄 버튼에 aria-current="true", 스크롤하면 바뀐다', async () => {
    addRowEls([0, 900]);
    const el = mount(menuPage(['공지', '방송영상']));
    await wait();
    const btns = () => [...el.querySelectorAll('.pnav__it')].map((b) => b.getAttribute('aria-current'));
    expect(btns()).toEqual(['true', null]);
    document.querySelectorAll<HTMLElement>('[data-row]').forEach((s, i) => {
      const top = i === 0 ? -900 : 30;
      s.getBoundingClientRect = () => ({ top, bottom: top + 400 }) as DOMRect;
    });
    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
      await wait();
    });
    expect(btns()).toEqual([null, 'true']);
  });

  describe('페이지 끝', () => {
    const setScroll = (scrollY: number, scrollHeight: number) => {
      Object.defineProperty(window, 'scrollY', { value: scrollY, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
      Object.defineProperty(document.documentElement, 'scrollHeight', { value: scrollHeight, configurable: true });
    };
    const current = (el: HTMLElement) => el.querySelector('[aria-current="true"]')?.textContent;
    const scroll = async () =>
      act(async () => {
        window.dispatchEvent(new Event('scroll'));
        await wait();
      });
    afterEach(() => {
      setScroll(0, 0);
      vi.restoreAllMocks();
    });

    it('문서 끝까지 내리면 화면에 보이는 마지막 항목을 강조한다', async () => {
      // 마지막 두 줄이 짧아서 위 끝이 헤더 아래까지 올라오지 못한다
      addRowEls([-1500, -600, 300, 550]);
      setScroll(2000, 2800);
      const el = mount(menuPage(['공지', '굿즈 패키지', 'Contact', '협업']));
      await scroll();
      expect(current(el)).toBe('협업');
    });

    it('스크롤이 없는 짧은 페이지에서는 첫 항목 그대로', async () => {
      addRowEls([0, 300]);
      setScroll(0, 800);
      const el = mount(menuPage(['공지', 'Contact']));
      await scroll();
      expect(current(el)).toBe('공지');
    });

    it('페이지 끝에서도 누른 항목을 유지하고, 위로 스크롤하면 다시 위치로 계산한다', async () => {
      addRowEls([-1500, -600, 300, 550]);
      setScroll(2000, 2800);
      window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
      const el = mount(menuPage(['공지', '굿즈 패키지', 'Contact', '협업']));
      act(() => el.querySelectorAll<HTMLButtonElement>('.pnav__it')[2]!.click());
      await scroll();
      expect(current(el)).toBe('Contact');
      // 스크롤 애니메이션이 끝난 뒤에도 끝에 머물러 있고 그 줄이 보이면 그대로
      const now = Date.now();
      vi.spyOn(Date, 'now').mockReturnValue(now + 5000);
      await scroll();
      expect(current(el)).toBe('Contact');
      // 사용자가 위로 올리면 위치로 계산
      setScroll(1200, 2800);
      await scroll();
      expect(current(el)).toBe('굿즈 패키지');
    });
  });

  it('마우스 · 터치로 눌러 이동하면 버튼 포커스를 풀어 박스가 펼친 채 남지 않는다 (키보드는 포커스 유지)', () => {
    addRowEls([0, 900]);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    const el = mount(menuPage(['공지', 'Contact']));
    const [a, b] = [...el.querySelectorAll<HTMLButtonElement>('.pnav__it')];
    b!.focus();
    expect(document.activeElement).toBe(b);
    act(() => {
      b!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    expect(document.activeElement).not.toBe(b);
    a!.focus();
    act(() => {
      a!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    });
    expect(document.activeElement).toBe(a);
  });

  it('좁은 터치 화면: 첫 누름은 펼치고, 다음 누름에 이동한 뒤 접힌다', () => {
    setMedia(false, false);
    addRowEls([0, 900]);
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    const el = mount(menuPage(['공지', '방송영상']));
    const nav = () => el.querySelector('nav')!;
    act(() => el.querySelectorAll<HTMLButtonElement>('.pnav__it')[1].click());
    expect(scrollTo).not.toHaveBeenCalled();
    expect(nav().classList.contains('pnav--open')).toBe(true);
    act(() => el.querySelectorAll<HTMLButtonElement>('.pnav__it')[1].click());
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(nav().classList.contains('pnav--open')).toBe(false);
  });
});
