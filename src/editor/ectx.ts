import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { VNode } from 'preact';
import type { EditorState } from './api';

export interface ConfirmOpts {
  title: string;
  body?: string;
  ok?: string;
  cancel?: string;
  danger?: boolean;
}

/** 편집 화면 어디서나 쓰는 것들 */
export interface EdUi {
  state: EditorState;
  mediaBase: string;
  pageId: string;
  goPage(id: string): void;
  /** 대화 창 열기. render는 닫기 함수를 받는다 */
  open(render: (close: () => void) => VNode): void;
  toast(msg: string, kind?: 'ok' | 'warn' | 'err'): void;
  confirm(o: ConfirmOpts): Promise<boolean>;
  /** 오류를 쉬운 안내(E19)로 보여 준다 */
  error(e: unknown, title?: string): void;
  openPanel(blockId: string | null): void;
  panelBlockId: string | null;
}

export const EdCtx = createContext<EdUi>(null as unknown as EdUi);
export const useEd = () => useContext(EdCtx);
