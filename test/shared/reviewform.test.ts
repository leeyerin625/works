// @vitest-environment happy-dom
/** 후기 쓰기 창 (방문자 화면) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { SiteContext, type SiteContextValue } from '../../src/app/ctx';
import { ReviewForm } from '../../src/components/reviewform';
import { newItem, newList } from '../../src/shared/defaults';
import type { PackageItem } from '../../src/shared/types';
import { CTX } from './site-ctx';

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const flush = async () => {
  await act(async () => {
    await wait(0);
    await wait(0);
  });
};

function pkg(id: string, name: string, hidden = false): PackageItem {
  return { ...(newItem('package') as PackageItem), id, name, hidden };
}

let host: HTMLElement | null = null;
let fetchMock: ReturnType<typeof vi.fn>;

function mount(opts: { edit?: boolean; shrink?: (f: File) => Promise<Blob> } = {}) {
  const value: SiteContextValue = {
    ...CTX,
    data: {
      site: { contacts: [] } as any,
      pages: [],
      lists: {
        pk: { list: newList('pk', 'package', '패키지'), items: [pkg('k1', '커버곡 패키지'), pkg('k2', '숨긴 패키지', true)] },
        pk2: { list: newList('pk2', 'package', '방송'), items: [pkg('k3', '방송영상 패키지')] },
      },
      config: { siteUrl: '', mediaBaseUrl: '', applyUrl: 'https://apply.test/', turnstileSiteKey: 'site-key' },
    },
    edit: opts.edit ? ({} as any) : null,
  };
  const shrink = opts.shrink ?? (async (f: File) => new Blob([`small:${f.name}`], { type: 'image/jpeg' }));
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(h(SiteContext.Provider, { value }, h(ReviewForm, { onClose: () => {}, shrink })), host!));
  return host;
}

function type(el: HTMLElement, sel: string, v: string) {
  const i = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(sel)!;
  act(() => {
    i.value = v;
    i.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function check(el: HTMLElement) {
  const c = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  act(() => {
    c.checked = true;
    c.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
async function pick(el: HTMLElement, files: File[]) {
  const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(0);
  });
  await flush();
}
async function submit(el: HTMLElement) {
  await act(async () => {
    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(0);
  });
  await flush();
}
const file = (name: string, type = 'image/jpeg') => new File(['x'], name, { type });
async function fillValid(el: HTMLElement) {
  type(el, 'input[name="name"]', '하나');
  type(el, 'textarea[name="body"]', '정말 만족스러웠어요. 다음에도 부탁드려요!');
  check(el);
}
function respond(status: number, body: unknown) {
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  (window as any).turnstile = {
    render: (_el: HTMLElement, o: { callback: (t: string) => void }) => {
      setTimeout(() => o.callback('tok'), 0);
      return 'w1';
    },
    reset() {},
    remove() {},
  };
  URL.createObjectURL = vi.fn(() => 'blob:preview') as any;
  URL.revokeObjectURL = vi.fn() as any;
});
afterEach(() => {
  if (host) render(null, host);
  document.body.innerHTML = '';
  host = null;
  vi.unstubAllGlobals();
  delete (window as any).turnstile;
});

describe('후기 쓰기 창', () => {
  it('칸별 오류: 빈 닉네임, 9자 후기, 동의 안 함 → 보내지 않음', async () => {
    const el = mount();
    await flush();
    type(el, 'textarea[name="body"]', '가'.repeat(9));
    await submit(el);
    expect(fetchMock).not.toHaveBeenCalled();
    const errs = [...el.querySelectorAll('.ferr')].map((e) => e.textContent);
    expect(errs).toContain('닉네임을 적어 주세요');
    expect(errs).toContain('후기를 10자 이상 적어 주세요');
    expect(errs).toContain('공개 동의에 체크해 주세요');
  });

  it('글자 수 n/1500 표시', async () => {
    const el = mount();
    type(el, 'textarea[name="body"]', '가나다');
    expect(el.textContent).toContain('3/1500');
  });

  it('메뉴 고르기는 공개 패키지 이름, 기본 "고르지 않음"', () => {
    const el = mount();
    const sel = el.querySelector<HTMLSelectElement>('select[name="menu"]')!;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['고르지 않음', '커버곡 패키지', '방송영상 패키지']);
    expect(sel.value).toBe('');
  });

  it('보내기: POST <applyUrl>/reviews, FormData 필드와 사진 2장', async () => {
    const el = mount();
    await flush();
    await fillValid(el);
    const sel = el.querySelector<HTMLSelectElement>('select[name="menu"]')!;
    act(() => {
      sel.value = 'k3';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await pick(el, [file('a.jpg'), file('b.png', 'image/png')]);
    respond(200, { ok: true });
    await submit(el);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://apply.test/reviews');
    expect(init.method).toBe('POST');
    const fd = init.body as FormData;
    expect(fd.get('name')).toBe('하나');
    expect(fd.get('menuId')).toBe('k3');
    expect(fd.get('menuName')).toBe('방송영상 패키지');
    expect(fd.get('body')).toBe('정말 만족스러웠어요. 다음에도 부탁드려요!');
    expect(fd.get('turnstileToken')).toBe('tok');
    expect(typeof fd.get('page')).toBe('string');
    const imgs = fd.getAll('images') as File[];
    expect(imgs.length).toBe(2);
    expect(imgs.map((f) => f.name)).toEqual(['review-1.jpg', 'review-2.jpg']);
  });

  it('확인 칸을 불러오지 못하면 그 자리에 안내하고, 보내기를 눌러도 같은 안내 (보내지 않음)', async () => {
    (window as any).turnstile.render = (_el: HTMLElement, o: Record<string, () => void>) => {
      setTimeout(() => o['error-callback']!(), 0);
      return 'w1';
    };
    const el = mount();
    await flush();
    const msg = '확인 칸을 불러오지 못했어요. 광고 차단을 잠시 끄거나 다른 브라우저에서 다시 열어 주세요.';
    expect(el.textContent).toContain(msg);
    await fillValid(el);
    await submit(el);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(el.textContent).not.toContain('잠시 기다려 주세요');
    expect(el.textContent).toContain(msg);
  });

  it('확인 칸이 오류 뒤 다시 시도해 성공하면 안내가 사라지고 보낼 수 있다', async () => {
    (window as any).turnstile.render = (_el: HTMLElement, o: Record<string, (t?: string) => void>) => {
      setTimeout(() => o['error-callback']!(), 0);
      setTimeout(() => o.callback!('tok2'), 5);
      return 'w1';
    };
    const el = mount();
    await flush();
    await act(async () => {
      await wait(10);
    });
    expect(el.textContent).not.toContain('확인 칸을 불러오지 못했어요');
    await fillValid(el);
    respond(200, { ok: true });
    await submit(el);
    expect((fetchMock.mock.calls[0]![1].body as FormData).get('turnstileToken')).toBe('tok2');
  });

  it('긴 추적 꼬리표(?fbclid=…)로 들어와도 page는 경로만 보내 거절되지 않는다', async () => {
    const before = location.href;
    history.replaceState(null, '', '/review?fbclid=' + 'x'.repeat(300));
    try {
      const el = mount();
      await flush();
      await fillValid(el);
      respond(200, { ok: true });
      await submit(el);
      const fd = fetchMock.mock.calls[0]![1].body as FormData;
      expect(fd.get('page')).toBe('/review');
    } finally {
      history.replaceState(null, '', before);
    }
  });

  it('성공 → "후기가 접수됐어요. 확인한 뒤 사이트에 올라가요."', async () => {
    const el = mount();
    await flush();
    await fillValid(el);
    respond(200, { ok: true });
    await submit(el);
    expect(el.textContent).toContain('후기가 접수됐어요. 확인한 뒤 사이트에 올라가요.');
  });

  it('404 → "지금은 후기를 받을 수 없어요. 잠시 뒤 다시 시도해 주세요."', async () => {
    const el = mount();
    await flush();
    await fillValid(el);
    respond(404, { ok: false, error: 'notfound' });
    await submit(el);
    expect(el.textContent).toContain('지금은 후기를 받을 수 없어요. 잠시 뒤 다시 시도해 주세요.');
    // 적은 내용은 그대로
    expect(el.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe('하나');
  });

  it('429 → 너무 자주 보냄 안내', async () => {
    const el = mount();
    await flush();
    await fillValid(el);
    respond(429, { ok: false, error: 'rate' });
    await submit(el);
    expect(el.textContent).toContain('짧은 시간에 후기를 많이 보냈어요');
  });

  it('403 bot → 봇 확인 안내', async () => {
    const el = mount();
    await flush();
    await fillValid(el);
    respond(403, { ok: false, error: 'bot' });
    await submit(el);
    expect(el.textContent).toContain('자동 입력 방지 확인');
  });

  it('400 fields → 그 칸에 오류', async () => {
    const el = mount();
    await flush();
    await fillValid(el);
    respond(400, { ok: false, error: 'invalid', fields: ['body'] });
    await submit(el);
    const field = el.querySelector('textarea[name="body"]')!.closest('.field')!;
    expect(field.classList.contains('field--err')).toBe(true);
  });

  it('못 여는 사진은 빼고 "JPG · PNG로 올려 주세요", 나머지 입력 그대로', async () => {
    const el = mount({
      shrink: async (f) => {
        if (f.name.endsWith('.heic')) throw new Error('decode');
        return new Blob(['s'], { type: 'image/jpeg' });
      },
    });
    await fillValid(el);
    await pick(el, [file('a.jpg'), file('b.heic', 'image/heic')]);
    expect(el.querySelectorAll('.rvf__ph').length).toBe(1);
    expect(el.textContent).toContain('JPG · PNG로 올려 주세요');
    expect(el.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe('하나');
  });

  it('6번째 사진은 고를 수 없다', async () => {
    const el = mount();
    await pick(el, [1, 2, 3, 4, 5, 6].map((n) => file(`${n}.jpg`)));
    expect(el.querySelectorAll('.rvf__ph').length).toBe(5);
    expect(el.textContent).toContain('사진은 5장까지 올릴 수 있어요');
    expect(el.querySelector<HTMLInputElement>('input[type="file"]')!.disabled).toBe(true);
  });

  it('사진 빼기', async () => {
    const el = mount();
    await pick(el, [file('a.jpg'), file('b.jpg')]);
    act(() => el.querySelector<HTMLButtonElement>('.rvf__ph button')!.click());
    expect(el.querySelectorAll('.rvf__ph').length).toBe(1);
  });

  it('편집기 안(edit)에서는 보내기 막힘 + "편집기에서는 보낼 수 없어요"', async () => {
    const el = mount({ edit: true });
    await flush();
    await fillValid(el);
    await submit(el);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(el.textContent).toContain('편집기에서는 보낼 수 없어요');
  });
});
