import { createContext } from 'preact';
import type { RowBg } from '../shared/rowbg';
import { useContext } from 'preact/hooks';
import type { ComponentChildren, FunctionComponent } from 'preact';
import type { ApplyTarget, Block, Item, List, ListBlock, ListWithItems, Page, RichLine, Row, SiteConfig, SiteSettings } from '../shared/types';
import type { TagName } from '../components/ui';
import type { LinkContext } from '../shared/href';
import type { Selected } from '../shared/select';
import type { CellWidth } from '../shared/defaults';

/** 화면이 그릴 때 쓰는 사이트 내용 (방문자: 공개 항목만 / 편집기: 숨긴 항목 포함) */
export interface ViewData {
  site: SiteSettings;
  pages: Page[];
  lists: Record<string, ListWithItems>;
  config: Pick<SiteConfig, 'siteUrl' | 'mediaBaseUrl' | 'applyUrl' | 'turnstileSiteKey'>;
}

export interface UiApi {
  /** 상세 창 열기. scope는 이전·다음으로 넘길 항목 id 순서 */
  openItem(itemId: string, scope?: string[]): void;
  /** 이미지만 크게 보기 */
  openLightbox(entries: Selected[], index: number): void;
  /** 신청서 열기 (가격표의 '구매하기'). 블록 칸 안에 갇히지 않게 App 맨 위에 그린다 */
  openApply(target: ApplyTarget): void;
  /** 후기 쓰기 창 열기 (후기 목록 블록의 '후기 쓰기') */
  openReviewForm(): void;
  toast(message: string): void;
}

/** 페이지 위에서 바로 고치는 서식 글 (components/richtext.tsx의 RTxt가 쓴다) */
export interface RichEditProps {
  value: RichLine;
  onChange: (v: RichLine) => void;
  as: TagName;
  class?: string;
  placeholder?: string;
}

/** 편집기가 끼워 넣는 부품. 방문자 화면에서는 null */
export interface EditApi {
  /** 서식 글 편집 (Tiptap은 편집기 쪽에만 있다) */
  RichEdit: FunctionComponent<RichEditProps>;
  updateBlock(blockId: string, fn: (b: Block) => Block): void;
  RowFrame: FunctionComponent<{ row: Row; index: number; children: ComponentChildren }>;
  CellFrame: FunctionComponent<{ row: Row; rowIndex: number; cellIndex: number; width: CellWidth; block: Block | null; children: ComponentChildren }>;
  /** 항목 위에 얹는 수정·숨기기·삭제 */
  ItemTools: FunctionComponent<{ list: List; item: Item; block: Block }>;
  /** 목록 끝의 '+ 추가' 칸 */
  AddTile: FunctionComponent<{ block: ListBlock; variant: 'card' | 'preset' | 'circle' | 'row' | 'table' }>;
  /** 필터 막대의 카테고리 고치기 */
  CategoryTools: FunctionComponent<{ list: List; block: Block }>;
  /** 히어로·직접 고르기 블록이 비어 있을 때 */
  PickButton: FunctionComponent<{ block: Block; label: string }>;
  /** 클릭한 항목을 편집 창으로 열기 */
  editItem(list: List, item: Item): void;
  /** 메뉴페이지 이동 박스 위의 '이동 박스 고치기' */
  NavTools?: FunctionComponent<{ page: Page }>;
}

export interface SiteContextValue {
  data: ViewData;
  page: Page;
  base: string;
  mediaBase: string;
  link: LinkContext;
  ui: UiApi;
  edit: EditApi | null;
}

export const SiteContext = createContext<SiteContextValue>(null as unknown as SiteContextValue);

export function useSite(): SiteContextValue {
  return useContext(SiteContext);
}

/** 지금 그리는 줄의 배경 (서식 글의 직접 고른 색을 이 배경에서 읽히게 맞춘다). 줄 밖(상세 창 등)은 null */
export const RowBgContext = createContext<RowBg | null>(null);
