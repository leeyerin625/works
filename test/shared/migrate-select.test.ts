/** 형식 2·3 변환(여러 카테고리·주의 문구)과 항목 고르기 */
import { describe, expect, it } from 'vitest';
import { migrateBlock, migrateItem } from '../../src/shared/migrate';
import { categoryCounts, selectItems } from '../../src/shared/select';
import { FORMAT_VERSION } from '../../src/shared/types';
import type { CareerItem, CollabItem, ListWithItems, WorkItem } from '../../src/shared/types';

const iso = '2026-01-01T00:00:00.000Z';

function collab(id: string, categoryIds: string[]): CollabItem {
  const it = migrateItem({ id, name: id, createdAt: iso, updatedAt: iso }, 'collab') as CollabItem;
  return { ...it, categoryIds };
}

function career(id: string, ym: string): CareerItem {
  return migrateItem({ id, ym, title: id, createdAt: iso, updatedAt: iso }, 'career') as CareerItem;
}

describe('migrateItem: 여러 카테고리', () => {
  it('형식 버전은 5', () => {
    expect(FORMAT_VERSION).toBe(5);
  });

  it('옛 categoryId 하나를 배열로 바꾼다', () => {
    const it = migrateItem({ format: 1, id: 'c1', categoryId: 'cat_a' }, 'collab');
    expect(it.categoryIds).toEqual(['cat_a']);
    expect('categoryId' in it).toBe(false);
    expect(it.format).toBe(FORMAT_VERSION);
  });

  it('옛 categoryId가 null이면 빈 배열', () => {
    expect(migrateItem({ format: 1, id: 'c1', categoryId: null }, 'collab').categoryIds).toEqual([]);
    expect(migrateItem({ format: 1, id: 'c1' }, 'work').categoryIds).toEqual([]);
  });

  it('이미 배열이면 그대로 (겹친 id·빈 글자는 뺀다)', () => {
    const it = migrateItem({ format: 2, id: 'c1', categoryIds: ['cat_a', 'cat_b', 'cat_a', ''] }, 'collab');
    expect(it.categoryIds).toEqual(['cat_a', 'cat_b']);
  });

  it('작품에 작업물 확인 링크 칸이 생긴다', () => {
    const w = migrateItem({ format: 1, id: 'w1', title: 't' }, 'work') as WorkItem;
    expect(w.link).toBe('');
  });
});

describe('migrateBlock: 작은 주의 문구', () => {
  it('글+이미지 블록의 옛 props.caution을 head.caution으로 옮긴다', () => {
    const b = migrateBlock({
      id: 'b1',
      type: 'textImage',
      variant: 'imageLeft',
      head: { title: 'About' },
      props: { body: '본문', caution: '일러스트는 작업하지 않습니다.' },
    });
    expect(b.head.caution).toEqual({ c: [{ t: '일러스트는 작업하지 않습니다.' }] });
    expect('caution' in (b.props as object)).toBe(false);
  });

  it('head.caution이 이미 있으면 그것을 쓴다', () => {
    const b = migrateBlock({ id: 'b1', type: 'textImage', head: { caution: '새 문구' }, props: { caution: '옛 문구' } });
    expect(b.head.caution).toEqual({ c: [{ t: '새 문구' }] });
  });

  it('다른 블록도 head.caution을 지킨다', () => {
    const b = migrateBlock({ id: 'b2', type: 'career', head: { title: '경력', caution: '주의' }, props: {} });
    expect(b.head.caution).toEqual({ c: [{ t: '주의' }] });
  });
});

describe('selectItems: 여러 카테고리', () => {
  const lists: Record<string, ListWithItems> = {
    collabs: {
      list: { format: 2, id: 'collabs', kind: 'collab', name: '협업', categories: [{ id: 'a', name: '영상' }, { id: 'b', name: '디자인' }], order: [] },
      items: [collab('x', ['a', 'b']), collab('y', ['b']), collab('z', [])],
    },
  };
  const ids = (es: { item: { id: string } }[]) => es.map((e) => e.item.id).sort();

  it('블록의 보여줄 카테고리: 하나라도 포함하면 보인다', () => {
    const es = selectItems(lists, { source: { mode: 'auto', listIds: ['collabs'], categoryId: 'b', sort: 'manual' } });
    expect(ids(es)).toEqual(['x', 'y']);
  });

  it('필터 칩: 카테고리 고르기와 카테고리 없음', () => {
    const src = { source: { mode: 'auto' as const, listIds: ['collabs'], categoryId: null, sort: 'manual' as const } };
    expect(ids(selectItems(lists, src, { categoryId: 'a', audience: null, sort: null }))).toEqual(['x']);
    expect(ids(selectItems(lists, src, { categoryId: '__none', audience: null, sort: null }))).toEqual(['z']);
  });

  it('칩 숫자는 카테고리마다 센다', () => {
    const es = selectItems(lists, { source: { mode: 'auto', listIds: ['collabs'], categoryId: null, sort: 'manual' } });
    const c = categoryCounts(es);
    expect(c.get(null)).toBe(3);
    expect(c.get('a')).toBe(1);
    expect(c.get('b')).toBe(2);
    expect(c.get('__none')).toBe(1);
  });
});

describe('selectItems: 직접 고른 경력', () => {
  const lists: Record<string, ListWithItems> = {
    career: {
      list: { format: 2, id: 'career', kind: 'career', name: '경력', categories: [], order: [] },
      items: [career('old', '2024-03'), career('new', '2026-12'), career('mid', '2025-07'), career('skip', '2026-01')],
    },
  };
  const refs = ['old', 'new', 'mid'].map((itemId) => ({ listId: 'career', itemId }));

  it('sortManual 없이는 고른 순서', () => {
    const es = selectItems(lists, { source: { mode: 'manual', refs } });
    expect(es.map((e) => e.item.id)).toEqual(['old', 'new', 'mid']);
  });

  it("sortManual 'new'면 고른 것만 년·월 최신순", () => {
    const es = selectItems(lists, { source: { mode: 'manual', refs } }, undefined, { sortManual: 'new' });
    expect(es.map((e) => e.item.id)).toEqual(['new', 'mid', 'old']);
  });
});
