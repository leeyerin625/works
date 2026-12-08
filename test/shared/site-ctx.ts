/** 그리기 시험용 SiteContext 값 (방문자 화면, 편집 없음) */
import { h, type VNode } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { SiteContext, type SiteContextValue } from '../../src/app/ctx';

export const CTX: SiteContextValue = {
  data: {} as any,
  page: {} as any,
  base: '',
  mediaBase: 'https://m.test',
  link: { base: '', pages: [{ id: 'home', slug: '' }, { id: 'about', slug: 'about' }] },
  ui: {} as any,
  edit: null,
};

export const render = (node: VNode<any>) => renderToString(h(SiteContext.Provider, { value: CTX }, node));
