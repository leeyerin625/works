/**
 * content 검사. 빌드·편집기·`npm run check:content`가 같이 쓴다.
 *   errors   — 이대로는 사이트를 만들 수 없다 (빌드가 멈춘다)
 *   warnings — 사이트는 만들어지지만 어딘가가 비어 보인다 (편집기가 알려 준다)
 */
import type { Block, Href, ListWithItems, Page, SiteSettings } from './types';
import type { ParsedContent } from './content';
import { isValidSlug, RESERVED_SLUGS } from './ids';
import { isListBlockType } from './defaults';
import { plainLine } from './rich';

export interface Problem {
  path: string;
  message: string;
}

export interface ValidationResult {
  errors: Problem[];
  warnings: Problem[];
}

export function allBlocks(page: Page): Block[] {
  const out: Block[] = [];
  for (const r of page.rows) for (const c of r.cells) if (c) out.push(c);
  return out;
}

function pageIdOf(href: Href | null | undefined): string | null {
  if (!href || !href.startsWith('page:')) return null;
  return href.slice(5).split('#')[0] || null;
}

export function validateContent(c: Pick<ParsedContent, 'site' | 'pages' | 'lists' | 'problems'>): ValidationResult {
  const errors: Problem[] = [...c.problems];
  const warnings: Problem[] = [];
  const pageIds = new Set(c.pages.map((p) => p.id));
  const lists: Record<string, ListWithItems> = c.lists;
  const site: SiteSettings | null = c.site;

  // 주소
  const slugs = new Map<string, string>();
  for (const p of c.pages) {
    const path = `pages/${p.id}.json`;
    if (p.slug !== '' && (!isValidSlug(p.slug) || RESERVED_SLUGS.has(p.slug)))
      errors.push({ path, message: `쓸 수 없는 주소예요: '${p.slug}' (영어 소문자·숫자·하이픈만)` });
    const other = slugs.get(p.slug);
    if (other != null) errors.push({ path, message: `주소가 '${other}' 페이지와 겹쳐요` });
    slugs.set(p.slug, p.id);
  }
  if (c.pages.length && !c.pages.some((p) => p.slug === ''))
    errors.push({ path: 'pages/', message: 'Home 페이지(주소가 빈 페이지)가 없어요' });
  if (!c.pages.length) errors.push({ path: 'pages/', message: '페이지가 하나도 없어요' });

  // 블록이 가리키는 것들
  const blockIds = new Map<string, string>();
  const checkHref = (path: string, href: Href | null | undefined, what: string) => {
    const id = pageIdOf(href);
    if (id && !pageIds.has(id)) warnings.push({ path, message: `${what}: 지워진 페이지를 가리켜요` });
  };
  const hasItem = (listId: string, itemId: string) => !!lists[listId]?.items.some((it) => it.id === itemId && !it.deletedAt);

  for (const p of c.pages) {
    const path = `pages/${p.id}.json`;
    for (const b of [...allBlocks(p), ...p.shelf]) {
      const prev = blockIds.get(b.id);
      if (prev) warnings.push({ path, message: `블록 번호 '${b.id}'가 '${prev}' 페이지에도 있어요` });
      blockIds.set(b.id, p.id);
    }
    for (const b of allBlocks(p)) {
      const where = `${path} › ${plainLine(b.head.title) || b.type}`;
      if (isListBlockType(b.type)) {
        const s = (b as Extract<Block, { type: 'cards' }>).props;
        if (s.source.mode === 'auto') {
          for (const id of s.source.listIds) if (!lists[id]) warnings.push({ path: where, message: `지워진 목록('${id}')을 보여 주려고 해요` });
          if (!s.source.listIds.length) warnings.push({ path: where, message: '보여 줄 목록이 정해지지 않았어요' });
        } else {
          const missing = s.source.refs.filter((r) => !hasItem(r.listId, r.itemId)).length;
          if (missing) warnings.push({ path: where, message: `직접 고른 항목 ${missing}개가 지워졌어요` });
        }
        if (b.type === 'reviews' && s.source.mode === 'auto' && s.source.listIds.some((id) => lists[id] && lists[id].list.kind !== 'review'))
          warnings.push({ path: where, message: '후기 목록 블록에 후기 목록이 아닌 목록이 연결돼 있어요 (그 목록은 안 보여요)' });
        if (s.more === 'link') {
          if (!s.morePageId) warnings.push({ path: where, message: "'전체 보기'가 갈 페이지가 정해지지 않았어요" });
          else if (!pageIds.has(s.morePageId)) warnings.push({ path: where, message: "'전체 보기'가 지워진 페이지를 가리켜요" });
        }
      } else if (b.type === 'hero') {
        const missing = b.props.slides.filter((r) => !hasItem(r.listId, r.itemId)).length;
        if (missing) warnings.push({ path: where, message: `대표작 ${missing}개가 지워졌어요` });
        checkHref(where, b.props.button?.href, '버튼');
      } else if (b.type === 'banner') {
        checkHref(where, b.props.button?.href, '버튼');
      } else if (b.type === 'shortcuts') {
        for (const btn of b.props.buttons) {
          checkHref(where, btn.href, `'${btn.label}' 바로가기`);
          if (btn.listId && !lists[btn.listId]) warnings.push({ path: where, message: `'${btn.label}' 바로가기: 지워진 목록을 가리켜요` });
        }
      } else if (b.type === 'pageTitle') {
        for (const id of b.props.listIds) if (!lists[id]) warnings.push({ path: where, message: `지워진 목록('${id}')을 가리켜요` });
      } else if (b.type === 'contact' && site) {
        const ids = new Set(site.contacts.map((x) => x.id));
        const missing = b.props.contactIds.filter((id) => !ids.has(id)).length;
        if (missing) warnings.push({ path: where, message: `지워진 연락처 ${missing}개를 가리켜요` });
      }
    }
  }

  // 이동 박스 글자는 메뉴페이지에서만 쓴다
  for (const p of c.pages) {
    if (p.kind !== 'menu' && p.rows.some((r) => r.nav))
      warnings.push({ path: `pages/${p.id}.json`, message: '메뉴페이지가 아니라서 이동 박스 글자가 보이지 않아요' });
  }

  // 사이트 설정
  if (site) {
    const t = site.contactTarget;
    if (t && (!pageIds.has(t.pageId) || blockIds.get(t.blockId) !== t.pageId))
      warnings.push({ path: 'site.json', message: "머리글 'Contact' 버튼이 지워진 블록을 가리켜요" });
  }

  // 목록·항목
  const sources = new Map<string, string>();
  for (const [id, lw] of Object.entries(lists)) {
    const cats = new Set(lw.list.categories.map((x) => x.id));
    for (const it of lw.items) {
      if (it.categoryIds.some((c) => !cats.has(c)))
        warnings.push({ path: `lists/${id}/items/${it.id}.json`, message: '지워진 카테고리에 들어 있어요 (그 카테고리는 안 보여요)' });
      if (it.kind === 'package' && !it.hidden && !it.deletedAt && !it.tiers.length)
        warnings.push({ path: `lists/${id}/items/${it.id}.json`, message: '등급이 없는 패키지예요 (표 대신 신청하기 버튼만 보여요)' });
      if (it.kind === 'review') {
        const path = `lists/${id}/items/${it.id}.json`;
        if (!it.name.trim() || !it.text.trim() || !it.sourceId) warnings.push({ path, message: '후기에 닉네임·글·받은 후기 번호 중 빈 것이 있어요' });
        if (it.sourceId && !it.deletedAt) {
          const prev = sources.get(it.sourceId);
          if (prev) warnings.push({ path, message: `같은 후기가 두 번 들어 있어요 ('${prev}'와 같은 후기)` });
          else sources.set(it.sourceId, it.id);
        }
      }
    }
  }

  return { errors, warnings };
}
