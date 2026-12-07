/**
 * 파일을 읽을 때 형식을 맞춘다.
 * - 빠진 칸은 기본값으로 채운다 (손으로 고친 파일이나 옛 형식도 읽히게).
 * - format이 지금보다 크면(더 새 편집기에서 만든 파일) 오류를 낸다.
 * 형식을 바꿀 때는 FORMAT_VERSION을 올리고 여기에 옛 형식 → 새 형식 변환을 더한다.
 */
import { FORMAT_VERSION } from './types';
import type {
  Block,
  ContactEntry,
  Item,
  List,
  ListBlockSettings,
  ListKind,
  Page,
  Row,
  SiteSettings,
} from './types';
import { BLOCK_VARIANTS, LAYOUT_CELLS, newBlock, newItem } from './defaults';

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

export function migrateBlock(raw: any): Block {
  const base = newBlock(raw?.type);
  const variants = BLOCK_VARIANTS[base.type];
  const b: any = {
    id: str(raw.id, base.id),
    type: base.type,
    variant: variants.includes(raw.variant) ? raw.variant : variants[0],
    head: { eyebrow: str(raw.head?.eyebrow), title: str(raw.head?.title), desc: str(raw.head?.desc) },
    props: { ...base.props, ...(raw.props ?? {}) },
  };
  if (['cards', 'presets', 'circles', 'posts', 'career'].includes(b.type)) {
    b.props = { ...b.props, ...migrateListSettings(raw.props, base.props as ListBlockSettings) };
  }
  if (b.type === 'hero') b.props.slides = arr(b.props.slides);
  if (b.type === 'pageTitle') b.props.listIds = arr(b.props.listIds);
  if (b.type === 'shortcuts') b.props.buttons = arr(b.props.buttons);
  if (b.type === 'contact') b.props.contactIds = arr(b.props.contactIds);
  return b as Block;
}

function migrateRow(raw: any): Row {
  const layout = (raw.layout in LAYOUT_CELLS ? raw.layout : '1') as Row['layout'];
  const n = LAYOUT_CELLS[layout];
  const cells = arr<any>(raw.cells).slice(0, n).map((c) => (c ? migrateBlock(c) : null));
  while (cells.length < n) cells.push(null);
  return { id: str(raw.id), layout, band: bool(raw.band), cells };
}

export function migratePage(raw: any): Page {
  checkFormat(raw, `페이지 ${raw?.id ?? ''}`);
  return {
    format: FORMAT_VERSION,
    id: str(raw.id),
    slug: str(raw.slug),
    title: str(raw.title, raw.id),
    showInMenu: bool(raw.showInMenu, true),
    seo: { title: raw.seo?.title, description: raw.seo?.description, image: raw.seo?.image ?? null },
    rows: arr<any>(raw.rows).map(migrateRow),
    shelf: arr<any>(raw.shelf).map(migrateBlock),
  };
}

export function migrateList(raw: any): List {
  checkFormat(raw, `목록 ${raw?.id ?? ''}`);
  const kind = raw.kind as ListKind;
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
  const item: any = { ...base, ...raw, kind, format: FORMAT_VERSION };
  item.hidden = bool(raw.hidden);
  item.deletedAt = raw.deletedAt ?? null;
  item.categoryId = raw.categoryId ?? null;
  for (const k of Object.keys(base)) {
    if (Array.isArray(base[k]) && !Array.isArray(item[k])) item[k] = [];
  }
  if (kind === 'preset') {
    item.prices = {
      personal: { price: raw.prices?.personal?.price ?? null, url: str(raw.prices?.personal?.url) },
      company: { price: raw.prices?.company?.price ?? null, url: str(raw.prices?.company?.url) },
    };
  }
  if (kind === 'package') {
    const lines = (v: unknown) =>
      Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : str(v).split('\n').map((s) => s.trim()).filter(Boolean);
    item.tiers = item.tiers.map((t: any) => ({
      id: str(t?.id),
      name: str(t?.name),
      price: str(t?.price),
      note: str(t?.note),
      features: lines(t?.features),
      recommended: bool(t?.recommended),
    }));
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
  return item as Item;
}
