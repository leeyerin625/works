/**
 * 메뉴페이지의 페이지 안 이동 박스 (화면 오른쪽 가운데에 고정).
 * - 넓은 화면(본문 오른쪽 여백에 박스가 들어가는 폭)은 글자 박스를 펼쳐 둔다.
 * - 좁은 화면은 점 막대만 보이고, 마우스를 올리면 펼쳐진다. 터치 화면은 처음 누르면 펼치고, 항목을 누르면 이동한 뒤 접는다.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Page } from '../shared/types';
import { navEntries } from '../shared/nav';
import { useSite } from '../app/ctx';

/** 본문(1200px + 좌우 24px) 오른쪽 여백에 펼친 박스가 들어가는 화면 폭 */
const WIDE_QUERY = '(min-width: 1600px)';
const HOVER_QUERY = '(hover: hover)';

/** 위 끝이 offset을 지난(offset 이하) 마지막 줄. 모두 아래에 있으면 첫 줄 */
export function activeRowId(tops: { id: string; top: number }[], offset: number): string | null {
  if (!tops.length) return null;
  let cur = tops[0].id;
  for (const t of tops) if (t.top - offset <= 1) cur = t.id;
  return cur;
}

function media(q: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
}

function headerOffset(): number {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hdr'));
  return Number.isFinite(v) ? v : 64;
}

function rowEl(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`);
}

/** 줄을 감싼 스크롤 칸 (편집기의 편집 칸). 없으면 null = 창이 스크롤된다 */
function scrollBox(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p && p !== document.body; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 2) return p;
  }
  return null;
}

/** 스크롤이 있는 페이지를 끝까지 내렸는지와 보이는 영역의 아래 끝 (짧아서 스크롤이 없으면 false) */
function bottomState(box: HTMLElement | null): { atBottom: boolean; viewBottom: number } {
  if (box) {
    const r = box.getBoundingClientRect();
    const scrolls = box.scrollHeight > box.clientHeight + 2;
    return { atBottom: scrolls && box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 2, viewBottom: r.bottom };
  }
  const h = document.documentElement.scrollHeight;
  const scrolls = h > window.innerHeight + 2;
  return { atBottom: scrolls && window.scrollY > 0 && window.innerHeight + window.scrollY >= h - 2, viewBottom: window.innerHeight };
}

/** 누른 항목을 이 시간(ms) 동안은 스크롤 위치와 상관없이 강조한다 (부드러운 스크롤이 끝날 때까지) */
const PIN_MS = 1200;

export function PageNav({ page, hidden }: { page: Page; hidden: boolean }) {
  const { edit } = useSite();
  const entries = useMemo(() => navEntries(page), [page]);
  const [active, setActive] = useState<string | null>(entries[0]?.rowId ?? null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLElement>(null);
  /** 눌러서 이동한 항목. 페이지 끝이라 그 줄이 헤더 아래까지 못 올라와도 강조를 유지한다 */
  const pinned = useRef<{ id: string; until: number } | null>(null);
  const key = entries.map((e) => e.rowId).join(',');

  // 지금 보고 있는 줄
  useEffect(() => {
    if (!entries.length) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const offset = headerOffset() + 8;
      const tops = entries.flatMap((e) => {
        const el = rowEl(e.rowId);
        return el ? [{ id: e.rowId, top: el.getBoundingClientRect().top }] : [];
      });
      const { atBottom, viewBottom } = bottomState(scrollBox(rowEl(entries[0].rowId)));
      const visible = (id: string) => tops.some((t) => t.id === id && t.top < viewBottom);
      const pin = pinned.current;
      if (pin) {
        // 스크롤 애니메이션 중이거나, 끝에 머물러 그 줄이 보이는 동안은 누른 항목 그대로
        if (Date.now() < pin.until || (atBottom && visible(pin.id))) {
          setActive(pin.id);
          return;
        }
        pinned.current = null;
      }
      if (atBottom) {
        // 마지막 줄들이 짧으면 위 끝이 헤더 아래까지 올라오지 못하므로, 화면에 보이는 마지막 항목
        const last = [...tops].reverse().find((t) => t.top < viewBottom);
        if (last) {
          setActive(last.id);
          return;
        }
      }
      setActive(activeRowId(tops, offset) ?? entries[0].rowId);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    // 편집기는 페이지가 창이 아니라 편집 칸 안에서 스크롤되므로 문서의 모든 스크롤도 듣는다
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [key]);

  // 펼친 박스 밖을 누르면 접는다
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', h);
    return () => document.removeEventListener('pointerdown', h);
  }, [open]);

  if (hidden || !entries.length) return null;

  const go = (rowId: string, ev: MouseEvent) => {
    // 좁은 터치 화면에서 접힌 상태면 먼저 펼쳐서 글자를 보여 준다
    if (!open && !media(WIDE_QUERY) && !media(HOVER_QUERY)) {
      setOpen(true);
      return;
    }
    const el = rowEl(rowId);
    if (el) {
      const behavior = media('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth';
      // 편집기는 편집 칸이 스크롤되므로 줄을 끌어다 보인다 (헤더 높이는 줄의 scroll-margin-top)
      if (edit) el.scrollIntoView({ block: 'start', behavior });
      else window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - headerOffset(), behavior });
    }
    pinned.current = { id: rowId, until: Date.now() + PIN_MS };
    setActive(rowId);
    setOpen(false);
    // 마우스 · 터치로 누르면 브라우저가 버튼에 포커스를 줘서 :focus-within이 박스를 펼친 채 둔다. 키보드(detail 0)는 그대로 둔다
    if (ev.detail > 0) (ev.currentTarget as HTMLElement | null)?.blur();
  };

  const Tools = edit?.NavTools;
  return (
    <nav ref={ref} class={`pnav${open ? ' pnav--open' : ''}`} aria-label="페이지 안 이동">
      <ol class="pnav__list">
        {entries.map((e) => {
          const on = e.rowId === active;
          return (
            <li key={e.rowId}>
              <button type="button" class={`pnav__it${on ? ' pnav__it--on' : ''}`} aria-current={on ? 'true' : undefined} onClick={(ev) => go(e.rowId, ev)}>
                <i class="pnav__dot" aria-hidden="true" />
                <span class="pnav__t">{e.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {Tools && <Tools page={page} />}
    </nav>
  );
}
