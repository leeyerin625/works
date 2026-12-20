/**
 * content/ 폴더의 파일 형식.
 *
 * 폴더 구조
 *   content/site.json                      사이트 설정 (SiteSettings)
 *   content/pages/<pageId>.json            페이지 (Page)
 *   content/lists/<listId>/list.json       목록 정보와 카테고리 (List)
 *   content/lists/<listId>/items/<itemId>.json  항목 하나 (Item)
 *
 * 모든 파일에는 `format`(형식 버전)이 있다. 형식이 바뀌면 shared/migrate.ts가 옛 형식을 새 형식으로 고친다.
 *   형식 3: 블록 제목·설명·본문 같은 글은 서식 글(RichLine), 항목의 긴 글은 RichDoc (아래 '서식 글').
 *   형식 4: 가격표 목록(pricing)과 가격표 목록 블록(pricing)을 더했다. 옛 형식에서 바꿀 것은 없다.
 *   형식 5: 가격표 목록을 패키지로 합쳤다(가격표 항목·등급 포함 내용·패키지 원형 블록을 읽을 때 바꾼다).
 *   형식 6: 작품 썸네일은 따로 올린 이미지만(갤러리 첫 이미지를 복사해 두던 값은 읽을 때 지운다),
 *           협업의 링크 하나(url) → 페이지 여러 개(links), 패키지마다 신청서 작성란(applyForm).
 *   형식 7: 줄 배경색(bg). 옛 '배경 띠'(band)는 밝은 회색(bg: 'gray')으로 읽는다.
 *   형식 8: 작품을 샘플로 보일 메뉴(menus), 패키지 등급마다 신청서 작성란(tiers[].form).
 *           등급에 작성란이 없으면 읽을 때 패키지 작성란(applyForm)을 복사해 넣는다.
 *   형식 9: 페이지 종류(kind: 일반·메뉴페이지·후기페이지), 줄의 이동 박스 글자(nav), 후기 목록(review)과 후기 목록 블록(reviews).
 * 개발자용 공개 설정은 저장소 루트의 site.config.json(SiteConfig)에, 비밀 값은 .editor/keys.json에 둔다.
 */

export const FORMAT_VERSION = 9;

// ---------- 공통 ----------

export type Audience = 'company' | 'personal';
export type ListKind = 'work' | 'preset' | 'collab' | 'package' | 'post' | 'career' | 'review';

/** R2에 올린 파일. key는 확장자 없는 기본 이름이다 (예: m/2026/12/k3j9x2ab01). */
export interface ImageMedia {
  type: 'image';
  /** 목록용 `<key>-800.webp`, 상세용 `<key>-2400.webp` */
  key: string;
  w: number;
  h: number;
  alt?: string;
}
export interface GifMedia {
  type: 'gif';
  /** `<key>.gif` */
  key: string;
  w: number;
  h: number;
  alt?: string;
}
export interface VideoFileMedia {
  type: 'video';
  /** `<key>.mp4` — 히어로 배경용 짧은 영상(15초·10MB 이하, 소리 없이 반복) */
  key: string;
  w: number;
  h: number;
}
/** YouTube·Vimeo 링크. 영상 파일은 올리지 않는다. */
export interface VideoLink {
  type: 'youtube' | 'vimeo';
  /** 영상 id */
  id: string;
  url: string;
  /** 직접 올린 썸네일 (없으면 YouTube 썸네일을 자동으로 쓴다) */
  thumb?: ImageMedia;
}
export type StillMedia = ImageMedia | GifMedia;
export type Media = ImageMedia | GifMedia | VideoFileMedia;
export type GalleryEntry = ImageMedia | GifMedia | VideoLink;

/** 다른 목록의 항목을 가리킨다. */
export interface ItemRef {
  listId: string;
  itemId: string;
}

/**
 * 링크. 다음 중 하나.
 *   'page:<pageId>'              사이트 안의 페이지
 *   'page:<pageId>#<blockId>'    페이지의 특정 블록
 *   'https://…', 'mailto:…'      바깥 주소
 */
export type Href = string;

export interface LinkButton {
  label: string;
  href: Href;
}

// ---------- 서식 글 (형식 3부터) ----------
// HTML은 저장하지 않는다. 정해진 서식만 담고, 화면은 components/richtext.tsx가 그린다.
// 읽을 때 shared/rich.ts가 모르는 칸·값을 버린다.

/** 글꼴. 기본(Pretendard)은 저장하지 않는다 */
export type FontId = 'noto-serif' | 'nanum-myeongjo' | 'black-han-sans' | 'do-hyeon' | 'nanum-pen';
/** 글자 크기 단계 (그 자리 기본 크기에 대한 비율). 보통은 저장하지 않는다 */
export type SizeStep = 'xs' | 's' | 'l' | 'xl' | 'xxl';
/** 사이트 색 이름표 (CSS 변수 --t1 등) */
export type ColorToken = 't1' | 't2' | 't3' | 'ac';
/** 정렬. 왼쪽은 저장하지 않는다 */
export type Align = 'center' | 'right';

/** 글자 서식. b 굵게, i 기울임, u 밑줄, s 취소선, hl 포인트 강조(연하늘 굵게) */
export interface Marks {
  b?: 1;
  i?: 1;
  u?: 1;
  s?: 1;
  hl?: 1;
  /** 이름표(ColorToken) 또는 #rrggbb */
  color?: string;
  font?: FontId;
  size?: SizeStep;
  href?: Href;
}
export type Span = { t: string; m?: Marks } | { br: 1 };
/** 페이지 글 (블록 제목·설명 등). 정렬은 글 전체에 하나 */
export interface RichLine {
  a?: Align;
  c: Span[];
}
/** 긴 글 속 이미지. key는 R2 기본 이름 (GIF면 <key>.gif, 아니면 <key>-2400.webp) */
export interface RichImage {
  key?: string;
  type?: 'gif';
  src?: string;
  alt?: string;
  w?: number;
  h?: number;
}
export type RichBlock =
  | { p: Span[]; a?: Align }
  | { h: Span[]; a?: Align }
  | { ul: Span[][] }
  | { ol: Span[][] }
  | { img: RichImage };
/** 항목의 긴 글 (작품 내용·프리셋 소개·게시글 본문) */
export interface RichDoc {
  blocks: RichBlock[];
}

// ---------- 사이트 설정 ----------

export type ContactType = 'email' | 'discord' | 'youtube' | 'x' | 'instagram' | 'link';

export interface ContactEntry {
  id: string;
  type: ContactType;
  /** 화면에 보이는 이름 (예: 이메일, 디스코드) */
  label: string;
  /** 화면에 보이는 값 (예: leeyl625@gmail.com, @leeyl625) */
  value: string;
  /** 누르면 열 주소. 이메일은 비워 두면 복사한다. */
  url?: string;
}

export interface SiteSettings {
  format: number;
  /** 로고 글자. 끝의 점은 포인트 색으로 자동으로 붙는다. */
  logoText: string;
  logoImage?: ImageMedia | null;
  /** 로고 아래·푸터에 쓰는 한 줄 소개 */
  tagline: string;
  contacts: ContactEntry[];
  footerText: string;
  /** 헤더 오른쪽 Contact 버튼이 이동할 곳 */
  contactTarget: { pageId: string; blockId: string } | null;
  /** 메뉴에 보이는 순서 (페이지 id) */
  pageOrder: string[];
  seo: {
    /** 사이트 제목 (검색 결과·탭 이름) */
    title: string;
    description: string;
    shareImage?: ImageMedia | null;
  };
}

/** 저장소 루트의 site.config.json. 개발자가 정하는 공개 값. 편집기는 읽기만 한다. */
export interface SiteConfig {
  /** 사이트 주소 (끝에 / 없이). 예: https://www.yerin-studio.com */
  siteUrl: string;
  /** 이미지 주소. 예: https://media.yerin-studio.com (비우면 편집기의 내 PC 보관 모드) */
  mediaBaseUrl: string;
  /** 신청 Worker 주소. 예: https://yerin-apply.<계정>.workers.dev (비우면 신청은 메일 보내기로만) */
  applyUrl: string;
  /** Cloudflare Turnstile 사이트 키 (공개 값) */
  turnstileSiteKey: string;
  /** GitHub 저장소 (예: yerin-studio/portfolio). 저장 공간 표시에 쓴다. */
  githubRepo: string;
  /** 게시할 브랜치 */
  branch: string;
  /** 검색 엔진에 노출할지 */
  allowIndexing: boolean;
}

// ---------- 페이지 · 줄 · 칸 · 블록 ----------

export type RowLayout = '1' | '1-1' | '2-1' | '1-2' | '1-1-1';

export interface Row {
  id: string;
  layout: RowLayout;
  /** 줄 배경색. 준비된 색 이름(shared/rowbg.ts의 ROW_BGS) 또는 '#rrggbb'. 없으면 기본(히어로는 검정, 나머지는 남색) */
  bg?: string;
  /** 칸 수만큼. 빈 칸은 null */
  cells: (Block | null)[];
  /** 이동 박스에 보일 글자 (메뉴페이지에서만 쓴다). 비우거나 없으면 박스에 안 나온다. 최대 20자 */
  nav?: string;
}

/** 페이지 종류. 메뉴페이지에만 이동 박스가 보인다 */
export type PageKind = 'basic' | 'menu' | 'review';

export interface Page {
  format: number;
  id: string;
  /** 주소. Home은 ''. 영문 소문자·숫자·하이픈 */
  slug: string;
  /** 메뉴에 보이는 이름 */
  title: string;
  /** 페이지 종류. 없으면 'basic' */
  kind: PageKind;
  showInMenu: boolean;
  seo: { title?: string; description?: string; image?: ImageMedia | null };
  rows: Row[];
  /** 꺼내 둔 블록 (편집 모드에서만 보임) */
  shelf: Block[];
}

export type BlockType =
  | 'hero'
  | 'pageTitle'
  | 'banner'
  | 'textImage'
  | 'cards'
  | 'presets'
  | 'circles'
  | 'posts'
  | 'career'
  | 'shortcuts'
  | 'contact'
  | 'pricing'
  | 'reviews';

/** 모든 블록 공통: 영문 작은 제목, 제목, 설명 한 줄 */
export interface BlockHead {
  eyebrow?: string;
  title?: RichLine;
  desc?: RichLine;
  /** 작은 주의 문구 (예: 일러스트는 작업하지 않습니다.) — 모든 블록 공통 */
  caution?: RichLine;
}

export type SourceSort = 'new' | 'old' | 'manual';

export type Source =
  | {
      mode: 'auto';
      listIds: string[];
      /** null이면 전체 */
      categoryId: string | null;
      sort: SourceSort;
    }
  | {
      mode: 'manual';
      refs: ItemRef[];
    };

export interface ListBlockSettings {
  source: Source;
  /** 필터 막대 (연결한 목록이 하나일 때만) */
  filterBar: boolean;
  /** 한 번에 보여 줄 개수 (0이면 전부) */
  limit: number;
  /** 'loadMore': 아래에 더보기 버튼 / 'link': 제목 옆 '전체 보기' 링크 / 'none' */
  more: 'none' | 'loadMore' | 'link';
  morePageId?: string;
  /** 누르면: 상세 창 / 이미지만 크게 / 바로 링크 열기(프리셋 구매 페이지) */
  open: 'detail' | 'lightbox' | 'link';
}

interface BlockBase<T extends BlockType, V extends string, P> {
  id: string;
  type: T;
  variant: V;
  head: BlockHead;
  props: P;
}

export type HeroBlock = BlockBase<
  'hero',
  'default',
  {
    subtitle: RichLine;
    /** 줄바꿈 가능 */
    title: RichLine;
    body: RichLine;
    button: LinkButton | null;
    /** 직접 고른 작품 (자동 슬라이드) */
    slides: ItemRef[];
    /** 넘어가는 간격(초) */
    interval: number;
  }
>;

export type PageTitleBlock = BlockBase<'pageTitle', 'default', { listIds: string[] }>;

export type BannerBlock = BlockBase<
  'banner',
  'large' | 'normal',
  { image: StillMedia | null; text: RichLine; button: LinkButton | null }
>;

export type TextImageBlock = BlockBase<
  'textImage',
  'imageLeft' | 'imageRight' | 'textOnly',
  {
    image: StillMedia | null;
    /** 제목 아래 포인트 색 소제목 */
    subtitle: RichLine;
    /** 본문 */
    body: RichLine;
    /** 작은 글씨 본문 */
    note: RichLine;
  }
>;

export type CardsBlock = BlockBase<'cards', 'grid3' | 'grid4' | 'grid2' | 'carousel', ListBlockSettings>;
export type PresetsBlock = BlockBase<'presets', 'grid4' | 'grid3', ListBlockSettings>;
export type CirclesBlock = BlockBase<'circles', 'grid5' | 'grid4' | 'carousel', ListBlockSettings>;
export type PostsBlock = BlockBase<'posts', 'list' | 'cards', ListBlockSettings>;
export type CareerBlock = BlockBase<'career', 'default', ListBlockSettings>;
/** default: 패키지 내용(참여 작가·과정·예시·주의사항)을 표와 함께 모두 펼쳐 보인다 / compact: 표만, 나머지는 '자세히 보기' 창 */
export type PricingBlock = BlockBase<'pricing', 'default' | 'compact', ListBlockSettings>;
/** 후기 목록. 연결한 후기 목록의 항목을 벽돌 카드로 보인다 */
export type ReviewsBlock = BlockBase<
  'reviews',
  'masonry',
  ListBlockSettings & {
    /** 블록 위에 '후기 쓰기' 버튼을 보일지 */
    writeButton: boolean;
  }
>;

export interface ShortcutButton {
  id: string;
  eyebrow: string;
  label: string;
  desc: string;
  href: Href;
  /** 배경 이미지 (큰 카드). 비우면 연결한 목록의 최신 썸네일을 쓴다 */
  image: StillMedia | null;
  /** 큰 카드에 겹쳐 보일 썸네일을 가져올 목록 */
  listId?: string;
}
export type ShortcutsBlock = BlockBase<'shortcuts', 'bigCards' | 'buttons', { buttons: ShortcutButton[] }>;

export type ContactBlock = BlockBase<
  'contact',
  'cards' | 'panel',
  {
    /** 보여 줄 연락처 id (비우면 전부) */
    contactIds: string[];
  }
>;

export type Block =
  | HeroBlock
  | PageTitleBlock
  | BannerBlock
  | TextImageBlock
  | CardsBlock
  | PresetsBlock
  | CirclesBlock
  | PostsBlock
  | CareerBlock
  | ShortcutsBlock
  | ContactBlock
  | PricingBlock
  | ReviewsBlock;

export type ListBlock = CardsBlock | PresetsBlock | CirclesBlock | PostsBlock | CareerBlock | PricingBlock | ReviewsBlock;

// ---------- 목록 · 카테고리 · 항목 ----------

export interface Category {
  id: string;
  name: string;
}

export interface List {
  format: number;
  id: string;
  kind: ListKind;
  name: string;
  categories: Category[];
  /** 끌어서 정한 순서 (프리셋·협업·패키지). 여기에 없는 항목은 뒤에 최신순으로 붙는다 */
  order: string[];
  /** 썸네일 비율 (작품 목록) */
  thumbRatio?: '4:3' | '16:9' | '1:1' | '3:4';
}

interface ItemBase<K extends ListKind> {
  format: number;
  id: string;
  kind: K;
  /** 올린 날짜 (자동) */
  createdAt: string;
  updatedAt: string;
  /** 숨기기 (공개 끔) */
  hidden: boolean;
  /** 휴지통에 넣은 시각 (30일 뒤 편집기가 지운다) */
  deletedAt: string | null;
  /** 카테고리 (형식 2부터 여러 개). 없으면 빈 배열. 편집기는 작품·협업만 여러 개 고르게 한다 */
  categoryIds: string[];
}

export interface WorkItem extends ItemBase<'work'> {
  title: string;
  client: string;
  audience: Audience;
  /** 작업 날짜 YYYY-MM-DD */
  date: string;
  /** 썸네일로만 쓰는 이미지 (형식 6부터 따로 올린다, 상세 창 이미지에는 안 들어간다). 없으면 갤러리 첫 이미지 */
  thumb: StillMedia | null;
  gallery: GalleryEntry[];
  /** 작업 범위 (선택) */
  scope: string;
  body: RichDoc;
  /** 영상 길이 표시 (선택, 예: 03:48) */
  duration: string;
  /** 히어로 슬라이드 배경용 짧은 영상 (선택) */
  heroVideo: VideoFileMedia | null;
  /** 작업물 확인 링크 (선택). 상세 창에 '작업물 확인하기' 버튼으로 새 탭에서 열린다 */
  link: string;
  /** 이 작품을 샘플로 보일 메뉴(패키지) (형식 8). 고른 메뉴의 '작업 예시'에 최근순으로 보인다 */
  menus: ItemRef[];
}

export interface PresetPrice {
  /** 원 단위 금액. null이면 이 라이선스는 팔지 않음 */
  price: number | null;
  /** 외부 판매 페이지 */
  url: string;
}

export interface PresetItem extends ItemBase<'preset'> {
  title: string;
  badge: '' | 'NEW' | 'BEST';
  thumb: StillMedia | null;
  gallery: GalleryEntry[];
  body: RichDoc;
  /** 구성 (한 줄에 하나) */
  includes: string;
  /** 호환 프로그램 (쉼표로 구분) */
  compat: string;
  /** 라이선스 설명 */
  license: string;
  prices: { personal: PresetPrice; company: PresetPrice };
  /** 아래 작은 안내 (예: 디지털 상품 특성상…) */
  notice: string;
}

/** 협업 작가·업체의 페이지 하나 (예: 포트폴리오, X, 유튜브) */
export interface CollabLink {
  /** 보이는 이름. 비면 주소의 도메인을 보여 준다 */
  label: string;
  url: string;
}

export interface CollabItem extends ItemBase<'collab'> {
  name: string;
  avatar: StillMedia | null;
  audience: Audience;
  /** 협업 혜택 (마우스를 올리면 보이고, 누르면 뜨는 창에도 보인다) */
  benefit: string;
  /** 연결한 페이지들 (형식 6부터 여러 개). 누르면 뜨는 창에 이름과 함께 보인다 */
  links: CollabLink[];
}

export interface PackageMember {
  /** 협업 목록에서 고른 경우 */
  ref: ItemRef | null;
  /** 직접 쓴 경우 (예: Yerin) */
  name: string;
  avatar: StillMedia | null;
  url: string;
  /** 맡은 일 */
  role: string;
}

export interface PackageTier {
  id: string;
  name: string;
  /** 표시 가격 (예: ₩1,800,000) */
  price: string;
  /** 가격 아래 작은 글씨 (예: VAT 별도) */
  note: string;
  /** 표의 설명 칸 첫 줄, 굵게 (예: 배너 디자인) */
  headline: string;
  /** 표의 설명 칸 나머지, 줄바꿈 그대로 */
  desc: string;
  recommended: boolean;
  /** 이 등급의 신청 버튼을 누르면 나오는 작성란 (형식 8). 없으면 패키지 작성란(applyForm) */
  form?: ApplyFormConfig;
}

/** 신청서 질문 칸의 종류: 한 줄 글 / 여러 줄 글 / 하나 고르기 / 여러 개 고르기 */
export type ApplyQuestionType = 'short' | 'long' | 'choice' | 'multi';

/** 신청서 질문 칸 하나. 이름·이메일 칸은 늘 맨 위에 있고 여기에 넣지 않는다 */
export interface ApplyQuestion {
  id: string;
  label: string;
  type: ApplyQuestionType;
  required: boolean;
  /** 입력 칸 안의 흐린 예시 글자 (글 칸만) */
  placeholder: string;
  /** 고를 수 있는 보기 (고르기 칸만) */
  options: string[];
}

/** 패키지 신청서 작성란 (형식 6). 답은 신청 서버의 '요청 사항' 하나로 묶어 보낸다 */
export interface ApplyFormConfig {
  /** 신청서 맨 위 제목 (예: 패키지 신청하기) */
  title: string;
  /** 제목 아래 안내 */
  intro: string;
  questions: ApplyQuestion[];
}

export interface PackageStep {
  id: string;
  title: string;
  duration: string;
}

export interface PackageItem extends ItemBase<'package'> {
  name: string;
  /** 제목 아래 한 줄 소개 */
  summary: string;
  avatar: StillMedia | null;
  banner: StillMedia | null;
  members: PackageMember[];
  /** 표의 열. 최대 4개 */
  tiers: PackageTier[];
  /** 설명 행의 왼쪽 이름. 모든 등급의 headline·desc가 비면 이 행은 안 보인다 */
  descLabel: string;
  /** 표의 행: 등급끼리 비교할 내용 */
  rows: PackageRow[];
  /** 신청 버튼 글자 */
  buttonLabel: string;
  steps: PackageStep[];
  /** 과정 아래 안내 (예: 총 소요 기간 약 8~10주) */
  stepsNote: string;
  examples: GalleryEntry[];
  cautions: string;
  refund: string;
  applyOpen: boolean;
  /** 신청 버튼을 누르면 나오는 작성란. 형식 8부터는 등급마다 따로 있고(tiers[].form), 이것은 등급이 없을 때만 쓴다 */
  applyForm: ApplyFormConfig;
}

export interface PostItem extends ItemBase<'post'> {
  title: string;
  date: string;
  cover: StillMedia | null;
  /** 본문 (소제목·목록·이미지를 넣을 수 있는 긴 글) */
  body: RichDoc;
  pinned: boolean;
  /** 본문에 넣은 이미지 */
  images: ImageMedia[];
}

export interface CareerItem extends ItemBase<'career'> {
  /** YYYY-MM */
  ym: string;
  title: string;
  /** 제목 옆 짧은 표시. 편집기는 '단기' · 'N개월' · '現' · 직접 입력 중에서 고른다 */
  desc: string;
  tag: string;
}

export interface PackageRow {
  id: string;
  /** 왼쪽 이름 (예: 상업적 이용 가능, 작업일) */
  label: string;
  /** check: 값이 있으면 ✓, 없으면 — / text: 글자 그대로(줄바꿈 가능) */
  type: 'check' | 'text';
  /** 등급 id → 값. check는 '1' 또는 '' */
  cells: Record<string, string>;
}

/** 방문자가 보낸 후기 (관리자가 공개하면 들어온다). 글·이미지는 고치지 않고 이미지 개별 삭제만 한다 */
export interface ReviewItem extends ItemBase<'review'> {
  /** 쓴 사람 닉네임 */
  name: string;
  /** 이용한 메뉴. 이름은 후기를 보낸 때의 이름 그대로 둔다 (메뉴가 지워져도 남게) */
  menu: { itemId: string; name: string } | null;
  /** 후기 글. 서식 없는 글, 줄바꿈 유지 */
  text: string;
  /** 공개한 이미지 */
  images: ImageMedia[];
  /** 받은 후기 id (신청 Worker). 같은 후기를 두 번 공개하지 않도록 쓴다 */
  sourceId: string;
}

export type Item = WorkItem | PresetItem | CollabItem | PackageItem | PostItem | CareerItem | ReviewItem;

/** 신청서에 넘기는 값 (패키지 표·상세 창). tier는 신청 서버로 가는 등급 글자, 없으면 '' */
export interface ApplyTarget {
  id: string;
  name: string;
  tier: string;
  avatar: StillMedia | null;
  /** 작성란. 없으면 기본 작성란 */
  form?: ApplyFormConfig;
}

export type ItemOfKind<K extends ListKind> = Extract<Item, { kind: K }>;

// ---------- 읽어 들인 전체 내용 ----------

export interface ListWithItems {
  list: List;
  items: Item[];
}

/** 방문자 화면과 편집기가 함께 쓰는 사이트 전체 내용 */
export interface SiteData {
  site: SiteSettings;
  config: Pick<SiteConfig, 'siteUrl' | 'mediaBaseUrl' | 'applyUrl' | 'turnstileSiteKey'>;
  pages: Page[];
  lists: Record<string, ListWithItems>;
  /** 빌드된 버전 (커밋 번호) */
  version: string;
}
