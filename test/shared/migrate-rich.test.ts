/** 형식 3: 블록 글·항목 긴 글을 서식 글로 바꾸기 */
import { expect, it } from 'vitest';
import { FormatError, migrateBlock, migrateItem, migratePage } from '../../src/shared/migrate';
import { newBlock } from '../../src/shared/defaults';
import { FORMAT_VERSION } from '../../src/shared/types';
import type { BannerBlock, HeroBlock, PostItem, PresetItem, TextImageBlock, WorkItem } from '../../src/shared/types';

it('형식 2 블록 글을 칸마다 바꾼다', () => {
  const pt = migrateBlock({ format: 2, id: 'b1', type: 'pageTitle', head: { title: 'A **b**', desc: '**c**', caution: '**d**' }, props: {} });
  expect(pt.head.title).toEqual({ c: [{ t: 'A **b**' }] });
  expect(pt.head.desc).toEqual({ c: [{ t: 'c', m: { hl: 1 } }] });
  expect(pt.head.caution).toEqual({ c: [{ t: '**d**' }] });
  const ti = migrateBlock({ id: 'b2', type: 'textImage', head: { title: '**t**' }, props: { subtitle: '**s**', body: '**b**', note: 'n', caution: '옛 주의' } }) as TextImageBlock;
  expect(ti.head.title).toEqual({ c: [{ t: 't', m: { hl: 1 } }] });
  expect(ti.props.subtitle).toEqual({ c: [{ t: '**s**' }] });
  expect(ti.props.body).toEqual({ c: [{ t: 'b', m: { hl: 1 } }] });
  expect(ti.props.note).toEqual({ c: [{ t: 'n' }] });
  expect(ti.head.caution).toEqual({ c: [{ t: '옛 주의' }] });
  expect('caution' in (ti.props as object)).toBe(false);
  const hero = migrateBlock({ id: 'b3', type: 'hero', props: { subtitle: '**x**', title: 'a\n**b**', body: '' } }) as HeroBlock;
  expect(hero.props.subtitle).toEqual({ c: [{ t: '**x**' }] });
  expect(hero.props.title).toEqual({ c: [{ t: 'a' }, { br: 1 }, { t: 'b', m: { hl: 1 } }] });
  expect(hero.props.body).toEqual({ c: [] });
  expect((migrateBlock({ id: 'b4', type: 'banner', props: { text: '**t**' } }) as BannerBlock).props.text).toEqual({ c: [{ t: 't', m: { hl: 1 } }] });
});

it('형식 3 값은 정리만 한다', () => {
  const b = migrateBlock({ format: 3, id: 'b1', type: 'cards', head: { title: { c: [{ t: 'x', m: { font: 'nope', b: 1 } }] } }, props: {} });
  expect(b.head.title).toEqual({ c: [{ t: 'x', m: { b: 1 } }] });
});

it('손으로 고친 이상한 값도 읽힌다', () => {
  const b = migrateBlock({ id: 'b1', type: 'cards', head: { title: 123, desc: null, caution: { c: 'x' } }, props: {} });
  expect(b.head.title).toEqual({ c: [{ t: '123' }] });
  expect(b.head.desc).toEqual({ c: [] });
  expect(b.head.caution).toEqual({ c: [] });
});

it('항목 긴 글', () => {
  const w = migrateItem({ format: 2, id: 'w1', body: '**굵게**' }, 'work') as WorkItem;
  expect(w.body).toEqual({ blocks: [{ p: [{ t: '굵게', m: { b: 1 } }] }] });
  expect(w.format).toBe(FORMAT_VERSION);
  expect((migrateItem({ id: 'p1', body: null }, 'post') as PostItem).body).toEqual({ blocks: [] });
  expect((migrateItem({ id: 'p2' }, 'preset') as PresetItem).body).toEqual({ blocks: [] });
});

it('새 블록 기본값도 서식 글', () => {
  expect((newBlock('hero') as HeroBlock).props.title).toEqual({ c: [{ t: '제목을 입력하세요' }, { br: 1 }, { t: '강조할 문구', m: { hl: 1 } }] });
  expect(newBlock('cards').head.title).toEqual({ c: [] });
  expect(newBlock('career').head.title).toEqual({ c: [{ t: '경력' }] });
});

it('더 새 형식은 거절', () => {
  expect(() => migratePage({ format: FORMAT_VERSION + 1, id: 'x' })).toThrow(FormatError);
});
