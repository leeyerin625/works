import { FORMAT_VERSION } from './types';
import type {
  Block,
  BlockType,
  Item,
  ItemOfKind,
  List,
  ListBlockSettings,
  ListKind,
  Page,
  PageKind,
  Row,
  RowLayout,
} from './types';
import { ID_PREFIX, newId } from './ids';
import { emptyDoc, emptyLine, lineFromLegacy } from './rich';
import { defaultApplyForm } from './apply';

/** 기본 글 (형식 3): 페이지 글은 서식 글로. inl = '**x**'가 포인트 강조 / txt = 글자 그대로 */
const inl = (s: string) => lineFromLegacy(s, 'inline');
const txt = (s: string) => lineFromLegacy(s, 'plain');

/** 패키지 표 기본 글자 */
export const PRICING_DESC_LABEL = '패키지 설명';
export const PRICING_BUTTON_LABEL = '구매하기';

export const LIST_KIND_LABEL: Record<ListKind, string> = {
  work: '작품',
  preset: '프리셋',
  collab: '협업',
  package: '패키지',
  post: '게시글',
  career: '경력',
  review: '후기',
};

export const PAGE_KIND_LABEL: Record<PageKind, string> = { basic: '일반', menu: '메뉴페이지', review: '후기페이지' };

export const BLOCK_LABEL: Record<BlockType, string> = {
  hero: '히어로 슬라이드',
  pageTitle: '페이지 제목',
  banner: '배너',
  textImage: '글 + 이미지',
  cards: '카드 목록',
  presets: '프리셋 목록',
  circles: '원형 목록',
  posts: '게시글 목록',
  career: '경력',
  shortcuts: '바로가기 버튼',
  contact: '연락처',
  pricing: '메뉴판 목록',
  reviews: '후기 목록',
};

export const BLOCK_DESC: Record<BlockType, string> = {
  hero: '대표작이 배경에서 자동으로 넘어가는 첫 화면',
  pageTitle: '큰 영문 제목 + 최근 업데이트 날짜',
  banner: '이미지 + 문구 + 버튼',
  textImage: '소개 글과 이미지를 나란히',
  cards: '작품 카드를 격자나 가로 넘기기로',
  presets: '프리셋 썸네일·가격 카드',
  circles: '협업 작가를 원형 이미지로',
  posts: '공지·작업 일지 같은 게시글',
  career: '년·월 최신순 경력 줄',
  shortcuts: '다른 페이지로 가는 큰 카드·버튼',
  contact: '이메일 복사·디스코드·유튜브·X',
  pricing: '패키지 등급·가격 비교표 + 신청 버튼',
  reviews: '방문자가 보낸 후기를 카드로',
};

export const VARIANT_LABEL: Record<string, string> = {
  default: '기본',
  large: '크게',
  normal: '보통',
  imageLeft: '이미지 왼쪽',
  imageRight: '이미지 오른쪽',
  textOnly: '글만',
  grid3: '3열',
  grid4: '4열',
  grid2: '2열 크게',
  grid5: '5열',
  carousel: '가로로 넘기기',
  list: '목록형',
  cards: '카드형',
  bigCards: '큰 카드',
  buttons: '버튼',
  panel: '한 줄씩',
  masonry: '벽돌 카드',
};

export const BLOCK_VARIANTS: Record<BlockType, string[]> = {
  hero: ['default'],
  pageTitle: ['default'],
  banner: ['large', 'normal'],
  textImage: ['imageLeft', 'imageRight', 'textOnly'],
  cards: ['grid3', 'grid4', 'grid2', 'carousel'],
  presets: ['grid4', 'grid3'],
  circles: ['grid5', 'grid4', 'carousel'],
  posts: ['list', 'cards'],
  career: ['default'],
  shortcuts: ['bigCards', 'buttons'],
  contact: ['cards', 'panel'],
  pricing: ['default', 'compact'],
  reviews: ['masonry'],
};

/** 블록마다 다르게 부르는 모양 이름 (VARIANT_LABEL보다 먼저 본다) */
export const BLOCK_VARIANT_LABEL: Partial<Record<BlockType, Record<string, string>>> = {
  pricing: { default: '내용 모두 펼치기', compact: '표 + 자세히 보기' },
};

export function variantLabel(type: BlockType, variant: string): string {
  return BLOCK_VARIANT_LABEL[type]?.[variant] ?? VARIANT_LABEL[variant] ?? variant;
}

/** 목록을 보여 주는 블록이 쓸 수 있는 목록 종류 */
export const BLOCK_LIST_KINDS: Partial<Record<BlockType, ListKind[]>> = {
  hero: ['work'],
  cards: ['work'],
  presets: ['preset'],
  circles: ['collab'],
  posts: ['post'],
  career: ['career'],
  pricing: ['package'],
  reviews: ['review'],
};

export const LIST_BLOCK_TYPES: BlockType[] = ['cards', 'presets', 'circles', 'posts', 'career', 'pricing', 'reviews'];

export function isListBlockType(t: BlockType): boolean {
  return LIST_BLOCK_TYPES.includes(t);
}

/** 칸 폭 종류. full = 한 칸 줄, wide = 2/3, half = 1/2, third = 1/3 */
export type CellWidth = 'full' | 'wide' | 'half' | 'third';

export function cellWidths(layout: RowLayout): CellWidth[] {
  switch (layout) {
    case '1':
      return ['full'];
    case '1-1':
      return ['half', 'half'];
    case '2-1':
      return ['wide', 'third'];
    case '1-2':
      return ['third', 'wide'];
    case '1-1-1':
      return ['third', 'third', 'third'];
  }
}

export const LAYOUT_CELLS: Record<RowLayout, number> = { '1': 1, '1-1': 2, '2-1': 2, '1-2': 2, '1-1-1': 3 };
export const LAYOUTS: RowLayout[] = ['1', '1-1', '2-1', '1-2', '1-1-1'];
export const LAYOUT_LABEL: Record<RowLayout, string> = {
  '1': '한 칸',
  '1-1': '반반',
  '2-1': '넓게+좁게',
  '1-2': '좁게+넓게',
  '1-1-1': '세 칸',
};

/** 블록이 놓일 수 있는 칸 (명세 5.3) */
export function blockFitsCell(type: BlockType, width: CellWidth): boolean {
  switch (type) {
    case 'hero':
    case 'pageTitle':
      return width === 'full';
    case 'cards':
    case 'presets':
    case 'pricing':
    case 'reviews':
      return width !== 'third';
    default:
      return true;
  }
}

export function blockFitMessage(type: BlockType): string {
  if (type === 'hero' || type === 'pageTitle') return '이 블록은 한 칸 줄에만 넣을 수 있어요';
  if (type === 'cards' || type === 'presets' || type === 'pricing' || type === 'reviews') return '이 블록은 넓은 칸이나 반 칸에만 넣을 수 있어요';
  return '';
}

export function defaultListSettings(listIds: string[], kind: ListKind | null): ListBlockSettings {
  const manualOrder = kind === 'preset' || kind === 'collab' || kind === 'package' || kind === 'review';
  return {
    source: { mode: 'auto', listIds, categoryId: null, sort: manualOrder ? 'manual' : 'new' },
    filterBar: listIds.length === 1,
    limit: 9,
    more: 'loadMore',
    open: 'detail',
  };
}

export function newBlock(type: BlockType, listIds: string[] = [], kind: ListKind | null = null): Block {
  const id = newId(ID_PREFIX.block);
  const head = { eyebrow: '', title: emptyLine(), desc: emptyLine() };
  switch (type) {
    case 'hero':
      return {
        id,
        type,
        variant: 'default',
        head,
        props: {
          subtitle: txt('Graphic Designer · Video Editor · Product Manager'),
          title: inl('제목을 입력하세요\n**강조할 문구**'),
          body: emptyLine(),
          button: null,
          slides: [],
          interval: 6,
        },
      };
    case 'pageTitle':
      return { id, type, variant: 'default', head: { eyebrow: 'PAGE', title: txt('Title'), desc: emptyLine() }, props: { listIds } };
    case 'banner':
      return {
        id,
        type,
        variant: 'normal',
        head: { eyebrow: '', title: inl('배너 제목'), desc: emptyLine() },
        props: { image: null, text: emptyLine(), button: null },
      };
    case 'textImage':
      return {
        id,
        type,
        variant: 'imageLeft',
        head: { eyebrow: '', title: inl('제목'), desc: emptyLine() },
        props: { image: null, subtitle: emptyLine(), body: inl('내용을 입력하세요.'), note: emptyLine() },
      };
    case 'cards':
      return { id, type, variant: 'grid3', head, props: { ...defaultListSettings(listIds, kind), limit: 9 } };
    case 'presets':
      return { id, type, variant: 'grid4', head, props: { ...defaultListSettings(listIds, kind), limit: 8 } };
    case 'circles':
      return { id, type, variant: 'grid5', head, props: { ...defaultListSettings(listIds, kind), limit: 10 } };
    case 'posts':
      return { id, type, variant: 'list', head, props: { ...defaultListSettings(listIds, kind), limit: 10 } };
    case 'career':
      return {
        id,
        type,
        variant: 'default',
        head: { eyebrow: 'CAREER', title: inl('경력'), desc: emptyLine() },
        props: { ...defaultListSettings(listIds, kind), filterBar: false, limit: 0, more: 'none' },
      };
    case 'shortcuts':
      return {
        id,
        type,
        variant: 'bigCards',
        head,
        props: {
          buttons: [{ id: newId(ID_PREFIX.shortcut), eyebrow: '', label: '바로가기', desc: '', href: 'page:home', image: null }],
        },
      };
    case 'contact':
      return {
        id,
        type,
        variant: 'cards',
        head: { eyebrow: 'CONTACT', title: inl('Contact'), desc: emptyLine() },
        props: { contactIds: [] },
      };
    case 'pricing':
      return { id, type, variant: 'default', head, props: { ...defaultListSettings(listIds, kind), limit: 0, more: 'none' } };
    case 'reviews':
      return {
        id,
        type,
        variant: 'masonry',
        head,
        props: { ...defaultListSettings(listIds, kind), filterBar: false, limit: 12, more: 'loadMore', open: 'detail', writeButton: true },
      };
  }
}

export function newRow(layout: RowLayout = '1'): Row {
  return { id: newId(ID_PREFIX.row), layout, cells: Array.from({ length: LAYOUT_CELLS[layout] }, () => null) };
}

export function newPage(id: string, slug: string, title: string): Page {
  return {
    format: FORMAT_VERSION,
    id,
    slug,
    title,
    kind: 'basic',
    showInMenu: true,
    seo: {},
    rows: [newRow('1')],
    shelf: [],
  };
}

export function newList(id: string, kind: ListKind, name: string): List {
  return {
    format: FORMAT_VERSION,
    id,
    kind,
    name,
    categories: [],
    order: [],
    ...(kind === 'work' ? { thumbRatio: '4:3' as const } : {}),
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

export function todayYmd(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function newItem<K extends ListKind>(kind: K): ItemOfKind<K> {
  const base = {
    format: FORMAT_VERSION,
    id: newId(ID_PREFIX[kind]),
    createdAt: nowIso(),
    updatedAt: nowIso(),
    hidden: false,
    deletedAt: null,
    categoryIds: [] as string[],
  };
  let item: Item;
  switch (kind) {
    case 'work':
      item = {
        ...base,
        kind: 'work',
        title: '',
        client: '',
        audience: 'personal',
        date: todayYmd(),
        thumb: null,
        gallery: [],
        scope: '',
        body: emptyDoc(),
        duration: '',
        heroVideo: null,
        link: '',
        menus: [],
      };
      break;
    case 'preset':
      item = {
        ...base,
        kind: 'preset',
        title: '',
        badge: '',
        thumb: null,
        gallery: [],
        body: emptyDoc(),
        includes: '',
        compat: '',
        license: '개인: 개인 채널 · 비상업 용도\n기업: 상업 · 광고 용도 사용 가능',
        prices: { personal: { price: null, url: '' }, company: { price: null, url: '' } },
        notice: '디지털 상품 특성상 다운로드 후에는 환불이 어렵습니다.',
      };
      break;
    case 'collab':
      item = { ...base, kind: 'collab', name: '', avatar: null, audience: 'personal', benefit: '', links: [] };
      break;
    case 'package':
      item = {
        ...base,
        kind: 'package',
        name: '',
        summary: '',
        avatar: null,
        banner: null,
        members: [],
        tiers: [],
        descLabel: PRICING_DESC_LABEL,
        rows: [],
        buttonLabel: PRICING_BUTTON_LABEL,
        steps: [],
        stepsNote: '',
        examples: [],
        cautions: '',
        refund: '',
        applyOpen: true,
        applyForm: defaultApplyForm(),
      };
      break;
    case 'post':
      item = { ...base, kind: 'post', title: '', date: todayYmd(), cover: null, body: emptyDoc(), pinned: false, images: [] };
      break;
    case 'career':
      item = { ...base, kind: 'career', ym: todayYmd().slice(0, 7), title: '', desc: '', tag: '' };
      break;
    case 'review':
      item = { ...base, kind: 'review', name: '', menu: null, text: '', images: [], sourceId: '' };
      break;
    default:
      throw new Error(`알 수 없는 목록 종류: ${String(kind)}`);
  }
  return item as ItemOfKind<K>;
}
