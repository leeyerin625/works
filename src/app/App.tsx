/** 사이트 한 페이지 전체: 헤더 + 줄·칸·블록 + 푸터 + 상세 창. 방문자 화면과 편집기가 함께 쓴다. */
import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { SiteContext, useSite, type EditApi, type SiteContextValue, type UiApi, type ViewData } from './ctx';
import type { ApplyTarget, Page, Row } from '../shared/types';
import { cellWidths } from '../shared/defaults';
import type { Selected } from '../shared/select';
import { BlockView } from '../blocks';
import { A, IconBtn, Img } from '../components/ui';
import { CONTACT_ICON, Icon } from '../components/Icon';
import { ItemModal, Lightbox } from '../components/modals';
import { ApplyForm } from '../components/apply';
import { ContactLink } from '../blocks/basic';
import { pageUrl } from '../shared/href';

// ---------- 헤더 · 푸터 ----------

function Logo() {
  const { data } = useSite();
  const s = data.site;
  if (s.logoImage) return <Img media={s.logoImage} alt={s.logoText} class="logo__img" eager />;
  return (
    <span class="logo__t">
      {s.logoText}
      <i>.</i>
    </span>
  );
}

function Header({ overHero }: { overHero: boolean }) {
  const { data, page, link } = useSite();
  const [solid, setSolid] = useState(!overHero);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!overHero) return;
    const h = () => setSolid(window.scrollY > 40);
    h();
    window.addEventListener('scroll', h, { passive: true });
    return () => window.removeEventListener('scroll', h);
  }, [overHero]);
  useEffect(() => {
    document.documentElement.classList.toggle('locked', menu);
  }, [menu]);
  const nav = data.pages.filter((p) => p.showInMenu);
  const target = data.site.contactTarget;
  const contactHref = target ? `page:${target.pageId}#${target.blockId}` : 'page:about';
  const home = data.pages.find((p) => p.slug === '') ?? data.pages[0];
  return (
    <header class={`hdr${overHero ? ' hdr--over' : ''}${solid ? ' hdr--solid' : ''}${menu ? ' hdr--menu' : ''}`}>
      <div class="hdr__in">
        <a class="logo" href={pageUrl(link, home)} aria-label={`${data.site.logoText} 홈`}>
          <Logo />
        </a>
        <nav class="nav" aria-label="메뉴">
          {nav.map((p) => (
            <A href={`page:${p.id}`} class={`nav__i${p.id === page.id ? ' nav__i--on' : ''}`}>
              {p.title}
            </A>
          ))}
        </nav>
        <div class="hdr__r">
          <A href={contactHref} class="btn btn--primary btn--sm hdr__contact">
            <Icon name="mail" size={17} stroke={2} />
            <span>Contact</span>
          </A>
          <A href={contactHref} class="hdr__mail" label="Contact">
            <Icon name="mail" size={20} stroke={2} />
          </A>
          <IconBtn name={menu ? 'x' : 'menu'} label={menu ? '메뉴 닫기' : '메뉴 열기'} class="hdr__burger" onClick={() => setMenu((v) => !v)} />
        </div>
      </div>
      {menu && (
        <div class="mmenu">
          <nav aria-label="메뉴">
            {nav.map((p) => (
              <A href={`page:${p.id}`} class={`mmenu__i${p.id === page.id ? ' mmenu__i--on' : ''}`} onClick={() => setMenu(false)}>
                <span>{p.title}</span>
                <Icon name="arrowRight" size={22} />
              </A>
            ))}
          </nav>
          <A href={contactHref} class="btn btn--primary btn--lg w100" onClick={() => setMenu(false)}>
            <Icon name="mail" size={19} stroke={2} />
            <span>Contact</span>
          </A>
          <Socials />
          <p class="mmenu__c">{data.site.footerText}</p>
        </div>
      )}
    </header>
  );
}

function Socials() {
  const { data } = useSite();
  return (
    <div class="socials">
      {data.site.contacts
        .filter((c) => c.value)
        .map((c) => (
          <ContactLink c={c} class="ibtn">
            <Icon name={CONTACT_ICON[c.type] ?? 'link'} size={20} title={c.label} />
          </ContactLink>
        ))}
    </div>
  );
}

function Footer() {
  const { data } = useSite();
  return (
    <footer class="ftr">
      <div class="ftr__in">
        <div>
          <span class="logo logo--sm">
            <Logo />
          </span>
          {data.site.tagline && <p class="ftr__tag">{data.site.tagline}</p>}
          <p class="ftr__c">{data.site.footerText}</p>
        </div>
        <Socials />
      </div>
    </footer>
  );
}

// ---------- 줄 · 칸 ----------

function RowView({ row, index }: { row: Row; index: number }) {
  const { edit } = useSite();
  const widths = cellWidths(row.layout);
  const isHero = row.layout === '1' && row.cells[0]?.type === 'hero';
  const cells = row.cells.map((b, ci) => {
    const inner = b ? <BlockView block={b} /> : null;
    const content = edit ? (
      <edit.CellFrame row={row} rowIndex={index} cellIndex={ci} width={widths[ci]} block={b}>
        {inner}
      </edit.CellFrame>
    ) : (
      inner
    );
    return (
      <div class={`cell cell--${widths[ci]}${b ? '' : ' cell--empty'}`} key={b?.id ?? `e${ci}`}>
        {content}
      </div>
    );
  });
  const section = (
    <section class={`row row--l${row.layout.replace(/-/g, '')}${row.band ? ' row--band' : ''}${isHero ? ' row--hero' : ''}`} data-row={row.id}>
      <div class="row__in">{cells}</div>
    </section>
  );
  return edit ? (
    <edit.RowFrame row={row} index={index}>
      {section}
    </edit.RowFrame>
  ) : (
    section
  );
}

export function PageBody({ page }: { page: Page }) {
  return (
    <main id="main" class="page">
      {page.rows.map((r, i) => (
        <RowView row={r} index={i} key={r.id} />
      ))}
    </main>
  );
}

// ---------- 전체 ----------

export interface AppProps {
  data: ViewData;
  pageId: string;
  base: string;
  mediaBase: string;
  edit?: EditApi | null;
  /** 편집기가 페이지 아래에 붙이는 것 (꺼내 둔 블록 등) */
  after?: ComponentChildren;
  /** 방문자 화면: 상세 창을 주소(?item=)에 남긴다 */
  syncUrl?: boolean;
}

function readItemParam(): string | null {
  if (typeof location === 'undefined') return null;
  return new URLSearchParams(location.search).get('item');
}

export function App({ data, pageId, base, mediaBase, edit = null, after, syncUrl = false }: AppProps) {
  const page = data.pages.find((p) => p.id === pageId) ?? data.pages[0];
  const [modal, setModal] = useState<{ id: string; scope: string[] } | null>(null);
  const [lightbox, setLightbox] = useState<{ entries: Selected[]; index: number } | null>(null);
  const [apply, setApply] = useState<ApplyTarget | null>(null);
  const [toast, setToast] = useState<{ msg: string; n: number } | null>(null);

  useEffect(() => {
    if (!syncUrl) return;
    const h = () => {
      const id = readItemParam();
      setModal(id ? { id, scope: [] } : null);
    };
    h();
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, [syncUrl]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  const ui: UiApi = useMemo(
    () => ({
      openItem(id, scope = []) {
        setModal((cur) => {
          if (syncUrl) {
            const url = new URL(location.href);
            url.searchParams.set('item', id);
            if (cur) history.replaceState({ item: id }, '', url);
            else history.pushState({ item: id }, '', url);
          }
          return { id, scope: scope.length ? scope : cur?.scope ?? [] };
        });
      },
      openLightbox(entries, index) {
        setLightbox({ entries, index });
      },
      openApply(target) {
        setApply(target);
      },
      toast(msg) {
        setToast((t) => ({ msg, n: (t?.n ?? 0) + 1 }));
      },
    }),
    [syncUrl],
  );

  const closeModal = useCallback(() => {
    if (syncUrl && readItemParam()) {
      if (history.state?.item) history.back();
      else {
        const url = new URL(location.href);
        url.searchParams.delete('item');
        history.replaceState(null, '', url);
        setModal(null);
      }
    } else setModal(null);
  }, [syncUrl]);

  const ctx: SiteContextValue = useMemo(
    () => ({ data, page, base, mediaBase, link: { base, pages: data.pages }, ui, edit }),
    [data, page, base, mediaBase, ui, edit],
  );
  const overHero = page.rows[0]?.cells[0]?.type === 'hero' && page.rows[0].layout === '1';

  return (
    <SiteContext.Provider value={ctx}>
      <div class={`site${overHero ? ' site--hero' : ''}${edit ? ' site--edit' : ''}`}>
        <a class="skip" href="#main">
          본문 바로가기
        </a>
        <Header overHero={overHero} />
        <PageBody page={page} />
        {after}
        <Footer />
        {modal && <ItemModal itemId={modal.id} scope={modal.scope} onClose={closeModal} />}
        {lightbox && <Lightbox entries={lightbox.entries} index={lightbox.index} onClose={() => setLightbox(null)} />}
        {apply && <ApplyForm target={apply} onClose={() => setApply(null)} />}
        {toast && (
          <div class="toast" role="status" key={toast.n}>
            <Icon name="check" size={16} stroke={2.4} />
            {toast.msg}
          </div>
        )}
      </div>
    </SiteContext.Provider>
  );
}

/** 없는 주소 (404.html) */
export function NotFound({ data, base, mediaBase }: { data: ViewData; base: string; mediaBase: string }) {
  const page: Page = { format: 1, id: '__404', slug: '__404', title: '404', showInMenu: false, seo: {}, rows: [], shelf: [] };
  const ctx: SiteContextValue = {
    data,
    page,
    base,
    mediaBase,
    link: { base, pages: data.pages },
    ui: { openItem() {}, openLightbox() {}, openApply() {}, toast() {} },
    edit: null,
  };
  return (
    <SiteContext.Provider value={ctx}>
      <div class="site">
        <Header overHero={false} />
        <main id="main" class="page nf">
          <p class="eyebrow">404</p>
          <h1>페이지를 찾을 수 없어요</h1>
          <p>주소가 바뀌었거나 지워진 페이지예요.</p>
          <a class="btn btn--primary btn--lg" href={`${base}/`}>
            <span>홈으로</span>
            <Icon name="arrowRight" size={19} stroke={2} />
          </a>
        </main>
        <Footer />
      </div>
    </SiteContext.Provider>
  );
}
