/** 패키지를 연결한 원형 블록 → 메뉴판 목록 (목록을 다 읽은 뒤 고친다) */
import { describe, expect, it } from 'vitest';
import { parseContent } from '../../src/shared/content';
import { plainLine } from '../../src/shared/rich';

const iso = '2026-01-01T00:00:00.000Z';

function circles(over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
  return {
    id: 'b_menu',
    type: 'circles',
    variant: 'grid5',
    head: { title: '패키지', desc: '설명 한 줄' },
    props: {
      source: { mode: 'auto', listIds: ['packages'], categoryId: null, sort: 'manual' },
      filterBar: true,
      limit: 10,
      more: 'loadMore',
      ...props,
    },
    ...over,
  };
}

function load(rows: unknown[], shelf: unknown[] = []) {
  const files: Record<string, unknown> = {
    'site.json': { pageOrder: ['p'] },
    'pages/p.json': { format: 4, id: 'p', slug: 'menu', title: 'Menu', rows, shelf },
    'lists/packages/list.json': {
      format: 4,
      id: 'packages',
      kind: 'package',
      categories: [
        { id: 'cat_debut', name: '버튜버 데뷔' },
        { id: 'cat_cover', name: '커버곡 올인원' },
      ],
    },
    'lists/collabs/list.json': { format: 4, id: 'collabs', kind: 'collab', categories: [] },
    'lists/collabs2/list.json': { format: 4, id: 'collabs2', kind: 'collab', categories: [] },
    'lists/collabs/items/c1.json': { format: 4, id: 'c1', name: 'c1', createdAt: iso, updatedAt: iso },
  };
  const { pages, problems } = parseContent(files);
  expect(problems).toEqual([]);
  return pages[0];
}

const row = (layout: string, cells: unknown[]) => ({ id: 'r1', layout, cells });

describe('fixPackageBlocks', () => {
  it('담당자 Menu 페이지처럼 한 칸·자동·패키지 목록 하나인 원형 블록은 메뉴판 목록이 된다', () => {
    const b: any = load([row('1', [circles()])]).rows[0].cells[0];
    expect(b.type).toBe('pricing');
    expect(b.variant).toBe('default');
    expect(b.id).toBe('b_menu');
    expect(plainLine(b.head.title)).toBe('패키지');
    expect(plainLine(b.head.desc)).toBe('설명 한 줄');
    expect(b.props.limit).toBe(10);
    expect(b.props.source.listIds).toEqual(['packages']);
    expect(b.props.filterBar).toBe(true);
  });

  it('1/3 칸(1-1-1 줄)에 있어도 제자리에서 바꾼다', () => {
    const page = load([row('1-1-1', [null, null, circles()])]);
    expect(page.rows[0].cells[2]?.type).toBe('pricing');
  });

  it('협업과 패키지가 섞이면 패키지 목록만 빠지고 원형으로 남는다', () => {
    const b: any = load([
      row('1', [circles({}, { source: { mode: 'auto', listIds: ['collabs', 'packages'], categoryId: null, sort: 'manual' }, filterBar: true })]),
    ]).rows[0].cells[0];
    expect(b.type).toBe('circles');
    expect(b.props.source.listIds).toEqual(['collabs']);
    expect(b.props.filterBar).toBe(true);
  });

  it('직접 고른 항목이 모두 패키지면 메뉴판, 비어 있으면 그대로', () => {
    const manual = (refs: unknown[]) => circles({}, { source: { mode: 'manual', refs } });
    const page = load([
      row('1', [manual([{ listId: 'packages', itemId: 'k1' }])]),
      row('1', [manual([])]),
    ]);
    expect(page.rows[0].cells[0]?.type).toBe('pricing');
    expect(page.rows[1].cells[0]?.type).toBe('circles');
  });

  it('지워진 목록만 연결한 원형 블록은 그대로', () => {
    const page = load([
      row('1', [circles({}, { source: { mode: 'auto', listIds: ['gone'], categoryId: null, sort: 'manual' } })]),
    ]);
    expect(page.rows[0].cells[0]?.type).toBe('circles');
  });

  it('꺼내 둔 블록(shelf)도 바꾼다', () => {
    const page = load([], [circles()]);
    expect(page.shelf[0].type).toBe('pricing');
  });

  it('협업만 연결한 원형 블록은 그대로', () => {
    const page = load([
      row('1', [circles({}, { source: { mode: 'auto', listIds: ['collabs'], categoryId: null, sort: 'manual' } })]),
    ]);
    expect(page.rows[0].cells[0]?.type).toBe('circles');
  });

  it('직접 고른 항목이 패키지와 지워진 목록뿐이면 메뉴판이 되고 패키지 연결은 남는다', () => {
    const b: any = load([
      row('1', [circles({}, { source: { mode: 'manual', refs: [{ listId: 'packages', itemId: 'k1' }, { listId: 'gone', itemId: 'x' }] } })]),
    ]).rows[0].cells[0];
    expect(b.type).toBe('pricing');
    expect(b.props.source.refs.filter((r: any) => r.listId === 'packages')).toEqual([{ listId: 'packages', itemId: 'k1' }]);
  });

  it('직접 고른 항목이 협업과 패키지로 섞이면 협업 연결만 남은 원형이 된다', () => {
    const b: any = load([
      row('1', [circles({}, { source: { mode: 'manual', refs: [{ listId: 'collabs', itemId: 'c1' }, { listId: 'packages', itemId: 'k1' }] } })]),
    ]).rows[0].cells[0];
    expect(b.type).toBe('circles');
    expect(b.props.source.refs).toEqual([{ listId: 'collabs', itemId: 'c1' }]);
  });

  it('섞인 자동 블록에서 패키지 목록을 빼면 분류 고르개와 분류 선택도 풀린다', () => {
    const b: any = load([
      row('1', [
        circles({}, { source: { mode: 'auto', listIds: ['collabs', 'collabs2', 'packages'], categoryId: 'cat_debut', sort: 'manual' }, filterBar: true }),
      ]),
    ], []).rows[0].cells[0];
    expect(b.type).toBe('circles');
    expect(b.props.filterBar).toBe(false);
    expect(b.props.source.categoryId).toBeNull();
  });
});
