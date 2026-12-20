/**
 * 파일을 읽을 때 형식을 맞춘다.
 * - 빠진 칸은 기본값으로 채운다 (손으로 고친 파일이나 옛 형식도 읽히게).
 * - format이 지금보다 크면(더 새 편집기에서 만든 파일) 오류를 낸다.
 * 형식을 바꿀 때는 FORMAT_VERSION을 올리고 여기에 옛 형식 → 새 형식 변환을 더한다.
 *   형식 2 → 3: 블록 글은 칸마다 정한 해석(toLine의 inline/plain)으로, 항목 긴 글은 toDoc으로 서식 글이 된다.
 *   이미 서식 글이면 정리(sanitize)만 한다.
 *   형식 4 → 5: 가격표 목록·항목(pricing)은 패키지로, 등급의 포함 내용(features)은 설명(desc)으로 읽는다. 시작 가격(priceFrom)은 지운다.
 *   형식 5 → 6: 작품 썸네일이 갤러리 이미지를 복사해 둔 값이면 지운다(이제 썸네일은 따로 올린 이미지만, 없으면 갤러리 첫 이미지).
 *   협업의 링크 하나(url)는 페이지 목록(links)으로, 패키지에는 기본 신청서 작성란(applyForm)을 넣는다.
 *   형식 6 → 7: 줄의 '배경 띠'(band: true)는 밝은 회색 배경(bg: 'gray')이 된다.
 *   형식 7 → 8: 작품에 샘플로 보일 메뉴(menus, 없으면 빈 목록). 패키지 등급마다 작성란(form):
 *   등급에 작성란이 없으면 패키지 작성란(applyForm)을 복사한다(질문 id가 같아 읽을 때마다 바뀌지 않는다).
 *   형식 8 → 9: 페이지 종류(kind)가 없으면 'basic'(제목으로 추측하지 않는다). 줄의 이동 박스 글자(nav)는 정리하고 비면 없앤다.
 *   후기 항목(review)은 새 종류라 옛 형식에서 바꿀 것이 없다.
 */
import { FORMAT_VERSION } from './types';
import type {
  Block,
  ContactEntry,
  Item,
  ItemRef,
  ImageMedia,
  List,
  ListBlockSettings,
  ListKind,
  Page,
  PageKind,
  Row,
  SiteSettings,
} from './types';
import { BLOCK_VARIANTS, LAYOUT_CELLS, LIST_BLOCK_TYPES, newBlock, newItem, PRICING_BUTTON_LABEL, PRICING_DESC_LABEL } from './defaults';
import { cleanRows, PRICING_MAX_COLUMNS } from './pricing';
import { cleanApplyForm } from './apply';
import { isEmptyLine, toDoc, toLine } from './rich';
import { cleanRowBg } from './rowbg';
import { cleanNav } from './nav';

export class FormatError extends Error {}

function checkFormat(raw: any, what: string): void {
  if (raw == null || typeof raw !== 'object') throw new FormatError(`${what}: 파일 내용이 비어 있어요`);
  const f = Number(raw.format ?? 1);
  if (f > FORMAT_VERSION) {
    throw new FormatError(`${what}: 더 새 편집기에서 만든 파일이에요 (형식 ${f}). '최신 내용 받기'를 해 주세요.`);
  }
}

const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : v == null ? d : String(v));
const bool = (v: unknown, d = false): boolean => (typeof v === 'boolean' ? v : d);
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export function migrateSite(raw: any): SiteSettings {
  checkFormat(raw, 'site.json');
  return {
    format: FORMAT_VERSION,
    logoText: str(raw.logoText, 'Yerin'),
    logoImage: raw.logoImage ?? null,
    tagline: str(raw.tagline),
    contacts: arr<ContactEntry>(raw.contacts).map((c) => ({
      id: str(c.id),
      type: (c.type ?? 'link') as ContactEntry['type'],
      label: str(c.label),
      value: str(c.value),
      url: str(c.url),
    })),
    footerText: str(raw.footerText),
    contactTarget: raw.contactTarget ?? null,
    pageOrder: arr<string>(raw.pageOrder),
    seo: {
      title: str(raw.seo?.title),
      description: str(raw.seo?.description),
      shareImage: raw.seo?.shareImage ?? null,
    },
  };
}

function migrateListSettings(raw: any, fallback: ListBlockSettings): ListBlockSettings {
  const src = raw?.source;
  let source: ListBlockSettings['source'] = fallback.source;
  if (src?.mode === 'manual') source = { mode: 'manual', refs: arr(src.refs) };
  else if (src?.mode === 'auto')
    source = {
      mode: 'auto',
      listIds: arr<string>(src.listIds),
      categoryId: src.categoryId ?? null,
      sort: src.sort === 'old' || src.sort === 'manual' ? src.sort : 'new',
    };
  return {
    source,
    filterBar: bool(raw?.filterBar, fallback.filterBar),
    limit: Number.isFinite(raw?.limit) ? Math.max(0, Math.floor(raw.limit)) : fallback.limit,
    more: raw?.more === 'none' || raw?.more === 'link' || raw?.more === 'loadMore' ? raw.more : fallback.more,
    morePageId: raw?.morePageId ?? fallback.morePageId,
    open: raw?.open === 'lightbox' || raw?.open === 'link' ? raw.open : 'detail',
  };
}

/** 값이 없음·빈 글자·빈 서식 글 */
const blank = (v: unknown): boolean =>
  v == null || (typeof v === 'string' ? v === '' : typeof v === 'object' && isEmptyLine(toLine(v, 'plain')));

export function migrateBlock(raw: any): Block {
  const base = newBlock(raw?.type);
  const variants = BLOCK_VARIANTS[base.type];
  // 형식 1: 작은 주의 문구는 글+이미지 블록의 props.caution에만 있었다
  const caution = blank(raw.head?.caution) && base.type === 'textImage' ? raw.props?.caution : raw.head?.caution;
  const b: any = {
    id: str(raw.id, base.id),
    type: base.type,
    variant: variants.includes(raw.variant) ? raw.variant : variants[0],
    head: {
      eyebrow: str(raw.head?.eyebrow),
      // 페이지 제목 블록의 큰 제목은 예전에도 글자 그대로였다
      title: toLine(raw.head?.title, base.type === 'pageTitle' ? 'plain' : 'inline'),
      desc: toLine(raw.head?.desc, 'inline'),
      caution: toLine(caution, 'plain'),
    },
    props: { ...base.props, ...(raw.props ?? {}) },
  };
  if (b.type === 'textImage') {
    delete b.props.caution;
    b.props.subtitle = toLine(b.props.subtitle, 'plain');
    b.props.body = toLine(b.props.body, 'inline');
    b.props.note = toLine(b.props.note, 'inline');
  }
  if (b.type === 'hero') {
    b.props.subtitle = toLine(b.props.subtitle, 'plain');
    b.props.title = toLine(b.props.title, 'inline');
    b.props.body = toLine(b.props.body, 'inline');
  }
  if (b.type === 'banner') b.props.text = toLine(b.props.text, 'inline');
  if (LIST_BLOCK_TYPES.includes(b.type)) {
    b.props = { ...b.props, ...migrateListSettings(raw.props, base.props as ListBlockSettings) };
  }
  if (b.type === 'hero') b.props.slides = arr(b.props.slides);
  if (b.type === 'pageTitle') b.props.listIds = arr(b.props.listIds);
  if (b.type === 'shortcuts') b.props.buttons = arr(b.props.buttons);
  if (b.type === 'contact') b.props.contactIds = arr(b.props.contactIds);
  if (b.type === 'reviews') b.props.writeButton = bool(b.props.writeButton, true);
  return b as Block;
}

function migrateRow(raw: any): Row {
  const layout = (raw.layout in LAYOUT_CELLS ? raw.layout : '1') as Row['layout'];
  const n = LAYOUT_CELLS[layout];
  const cells = arr<any>(raw.cells).slice(0, n).map((c) => (c ? migrateBlock(c) : null));
  while (cells.length < n) cells.push(null);
  const bg = cleanRowBg(raw.bg) ?? (raw.band === true ? 'gray' : undefined);
  const row: Row = bg ? { id: str(raw.id), layout, bg, cells } : { id: str(raw.id), layout, cells };
  const nav = cleanNav(raw.nav);
  if (nav) row.nav = nav;
  return row;
}

const PAGE_KINDS: PageKind[] = ['basic', 'menu', 'review'];

export function migratePage(raw: any): Page {
  checkFormat(raw, `페이지 ${raw?.id ?? ''}`);
  return {
    format: FORMAT_VERSION,
    id: str(raw.id),
    slug: str(raw.slug),
    title: str(raw.title, raw.id),
    kind: PAGE_KINDS.includes(raw.kind) ? raw.kind : 'basic',
    showInMenu: bool(raw.showInMenu, true),
    seo: { title: raw.seo?.title, description: raw.seo?.description, image: raw.seo?.image ?? null },
    rows: arr<any>(raw.rows).map(migrateRow),
    shelf: arr<any>(raw.shelf).map(migrateBlock),
  };
}

export function migrateList(raw: any): List {
  checkFormat(raw, `목록 ${raw?.id ?? ''}`);
  // 형식 4의 가격표 목록은 패키지 목록으로 읽는다
  const kind = (raw.kind === 'pricing' ? 'package' : raw.kind) as ListKind;
  return {
    format: FORMAT_VERSION,
    id: str(raw.id),
    kind,
    name: str(raw.name, raw.id),
    categories: arr<any>(raw.categories).map((c) => ({ id: str(c.id), name: str(c.name) })),
    order: arr<string>(raw.order),
    ...(kind === 'work' ? { thumbRatio: raw.thumbRatio ?? '4:3' } : {}),
  };
}

export function migrateItem(raw: any, kind: ListKind): Item {
  checkFormat(raw, `항목 ${raw?.id ?? ''}`);
  const base: any = newItem(kind);
  // 형식 4의 가격표 항목은 패키지로: 제목 → 이름, 열 → 등급 (열 id가 등급 id가 되어 행 값이 그대로 맞는다)
  if (kind === 'package' && (raw.kind === 'pricing' || Array.isArray(raw.columns))) {
    const { title, columns, ...rest } = raw;
    raw = {
      ...rest,
      name: str(rest.name || title),
      tiers: Array.isArray(columns)
        ? columns.map((c: any) => ({ id: c?.id, name: c?.name, price: c?.price, headline: c?.headline, desc: c?.desc, note: '', recommended: false }))
        : rest.tiers,
    };
  }
  const item: any = { ...base, ...raw, kind, format: FORMAT_VERSION };
  item.hidden = bool(raw.hidden);
  if (kind === 'work' || kind === 'preset' || kind === 'post') item.body = toDoc(raw.body);
  item.deletedAt = raw.deletedAt ?? null;
  // 형식 1: categoryId 하나 → 형식 2: categoryIds 여러 개
  const cats = Array.isArray(raw.categoryIds) ? raw.categoryIds : raw.categoryId ? [raw.categoryId] : [];
  item.categoryIds = [...new Set(cats.map((c: unknown) => str(c)).filter(Boolean))];
  delete item.categoryId;
  for (const k of Object.keys(base)) {
    if (Array.isArray(base[k]) && !Array.isArray(item[k])) item[k] = [];
  }
  if (kind === 'work') {
    // 형식 5까지는 저장할 때 갤러리 첫 이미지를 썸네일에 복사해 두었다. 그런 값은 '따로 올린 썸네일'이 아니므로 지운다
    // (따로 올린 썸네일은 새로 올린 파일이라 갤러리와 키가 겹치지 않는다).
    const thumbKey = raw.thumb?.key;
    if (!raw.thumb || (thumbKey && item.gallery.some((g: any) => g && g.key === thumbKey))) item.thumb = null;
    item.link = str(raw.link);
    item.menus = cleanRefs(raw.menus);
  }
  if (kind === 'collab') {
    const links: any[] = Array.isArray(raw.links) ? raw.links : str(raw.url).trim() ? [{ label: '', url: raw.url }] : [];
    item.links = links
      .filter((l) => l && typeof l === 'object')
      .map((l) => ({ label: str(l.label), url: str(l.url) }))
      .filter((l) => l.label.trim() || l.url.trim());
    delete item.url;
  }
  if (kind === 'preset') {
    item.prices = {
      personal: { price: raw.prices?.personal?.price ?? null, url: str(raw.prices?.personal?.url) },
      company: { price: raw.prices?.company?.price ?? null, url: str(raw.prices?.company?.url) },
    };
  }
  if (kind === 'package') {
    item.name = str(item.name);
    item.summary = str(item.summary);
    item.applyForm = cleanApplyForm(raw.applyForm);
    item.tiers = item.tiers.slice(0, PRICING_MAX_COLUMNS).map((t: any) => {
      // 옛 등급의 포함 내용은 설명 칸으로 (설명이 이미 있으면 그대로 둔다)
      const features = Array.isArray(t?.features) ? t.features.map((x: unknown) => str(x)).filter(Boolean).join('\n') : str(t?.features);
      const desc = str(t?.desc);
      return {
        id: str(t?.id),
        name: str(t?.name),
        price: str(t?.price),
        note: str(t?.note),
        headline: str(t?.headline),
        desc: desc.trim() ? desc : features,
        recommended: bool(t?.recommended),
        // 형식 7까지는 패키지에 작성란이 하나였다. 등급마다 그 작성란으로 시작한다
        form: t?.form && typeof t.form === 'object' ? cleanApplyForm(t.form) : structuredClone(item.applyForm),
      };
    });
    item.rows = cleanRows(raw.rows, item.tiers.map((t: { id: string }) => t.id));
    item.descLabel = str(raw.descLabel).trim() ? str(raw.descLabel) : PRICING_DESC_LABEL;
    item.buttonLabel = str(raw.buttonLabel).trim() ? str(raw.buttonLabel) : PRICING_BUTTON_LABEL;
    delete item.priceFrom;
    item.steps = item.steps.map((s: any) => ({ id: str(s?.id), title: str(s?.title), duration: str(s?.duration) }));
    item.members = item.members.map((m: any) => ({
      ref: m?.ref?.listId && m?.ref?.itemId ? { listId: str(m.ref.listId), itemId: str(m.ref.itemId) } : null,
      name: str(m?.name),
      avatar: m?.avatar ?? null,
      url: str(m?.url),
      role: str(m?.role),
    }));
    item.applyOpen = raw.applyOpen !== false;
  }
  if (kind === 'review') {
    item.name = str(raw.name);
    item.text = str(raw.text);
    item.sourceId = str(raw.sourceId);
    const m = raw.menu;
    item.menu = m && typeof m === 'object' && str(m.itemId) ? { itemId: str(m.itemId), name: str(m.name) } : null;
    item.images = arr<any>(raw.images).filter(isImageMedia);
  }
  return item as Item;
}

/** 올린 이미지 모양이 맞는지 (key가 있고 크기가 숫자) */
function isImageMedia(m: any): m is ImageMedia {
  return !!m && typeof m === 'object' && m.type === 'image' && typeof m.key === 'string' && !!m.key && Number.isFinite(m.w) && Number.isFinite(m.h);
}

/** 다른 항목 가리키기 정리: 모양이 맞는 것만, 같은 것은 하나만 */
function cleanRefs(raw: unknown): ItemRef[] {
  const seen = new Set<string>();
  const out: ItemRef[] = [];
  for (const r of arr<any>(raw)) {
    const listId = str(r?.listId);
    const itemId = str(r?.itemId);
    if (!listId || !itemId || seen.has(itemId)) continue;
    seen.add(itemId);
    out.push({ listId, itemId });
  }
  return out;
}

// ---------- 패키지를 연결한 원형 블록 → 메뉴판 목록 ----------

/**
 * 원형 블록은 협업 목록용이고 패키지는 메뉴판 목록으로 보여 준다.
 * 목록 종류는 블록 하나만 봐서는 알 수 없어서, 목록을 다 읽은 뒤 페이지마다 불러 그 자리에서 고친다.
 * 패키지만 연결했으면 메뉴판 블록으로 바꾸고, 섞여 있으면 패키지 연결만 뺀다. 칸 폭은 보지 않는다.
 */
export function fixPackageBlocks(page: Page, kindOf: (listId: string) => ListKind | undefined): void {
  const fix = (b: Block): Block => {
    if (b.type !== 'circles') return b;
    const props = b.props as ListBlockSettings;
    const source = props.source;
    const toMenu = (): Block => ({ id: b.id, type: 'pricing', variant: 'default', head: b.head, props: b.props }) as unknown as Block;
    if (source.mode === 'auto') {
      const known = source.listIds.filter((id) => kindOf(id) !== undefined);
      if (known.length === 0) return b;
      if (known.every((id) => kindOf(id) === 'package')) return toMenu();
      if (known.some((id) => kindOf(id) === 'package')) {
        source.listIds = source.listIds.filter((id) => kindOf(id) !== 'package');
        if (source.listIds.length !== 1) props.filterBar = false;
        source.categoryId = null; // 분류가 패키지 목록 것일 수 있다
      }
      return b;
    }
    const known = source.refs.filter((r) => kindOf(r.listId) !== undefined);
    if (known.length === 0) return b;
    if (known.every((r) => kindOf(r.listId) === 'package')) return toMenu();
    source.refs = source.refs.filter((r) => kindOf(r.listId) !== 'package');
    return b;
  };
  for (const row of page.rows) row.cells = row.cells.map((c) => (c ? fix(c) : c));
  page.shelf = page.shelf.map(fix);
}
