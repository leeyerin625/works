/** 줄 배경색 */
import { describe, expect, it } from 'vitest';
import { cleanRowBg, defaultRowBg, isLightColor, luminance, readableOn, ROW_BGS, rowBg } from '../../src/shared/rowbg';
import { migratePage } from '../../src/shared/migrate';
import { FORMAT_VERSION, type Block, type Row } from '../../src/shared/types';

const blk = (type: string) => ({ id: `b_${type}`, type, variant: 'default', props: {} }) as unknown as Block;
const row = (cells: (Block | null)[], bg?: string): Row => ({ id: 'r', layout: '1', cells, ...(bg ? { bg } : {}) });
const color = (id: string) => ROW_BGS.find((p) => p.id === id)!.color;

describe('따로 고르지 않은 줄의 배경', () => {
  it('히어로 줄은 검정', () => {
    expect(defaultRowBg(row([blk('hero')]))).toBe('black');
  });
  it('나머지 줄과 빈 줄은 남색', () => {
    expect(defaultRowBg(row([blk('pageTitle')]))).toBe('navy');
    expect(defaultRowBg(row([blk('cards'), null]))).toBe('navy');
    expect(defaultRowBg(row([null]))).toBe('navy');
  });
});

describe('고른 줄 배경', () => {
  it('준비된 색 이름과 직접 고른 색을 쓴다', () => {
    expect(rowBg(row([blk('cards')], 'gray'))).toEqual({ color: color('gray'), light: true });
    expect(rowBg(row([blk('cards')], '#ffd400'))).toEqual({ color: '#ffd400', light: true });
    expect(rowBg(row([blk('cards')], '#7a1f2b'))).toEqual({ color: '#7a1f2b', light: false });
  });
  it('고르지 않았거나 알 수 없는 값이면 기본 배경', () => {
    expect(rowBg(row([blk('cards')]))).toEqual({ color: color('navy'), light: false });
    expect(rowBg(row([blk('cards')], 'purple'))).toEqual({ color: color('navy'), light: false });
  });
  it('저장 값 정리: 색 이름·#rrggbb만 (소문자로)', () => {
    expect(cleanRowBg('blue')).toBe('blue');
    expect(cleanRowBg(' #AABBCC ')).toBe('#aabbcc');
    expect(cleanRowBg('#abc')).toBeUndefined();
    expect(cleanRowBg('red')).toBeUndefined();
    expect(cleanRowBg(3)).toBeUndefined();
  });
});

describe('형식 7: 줄 배경색 읽기', () => {
  const page = (format: number, rows: any[]) => migratePage({ format, id: 'p', slug: 'p', title: 'P', rows });
  it('옛 배경 띠는 밝은 회색이 된다', () => {
    const p = page(6, [{ id: 'a', layout: '1', band: true, cells: [null] }, { id: 'b', layout: '1', band: false, cells: [null] }]);
    expect(p.format).toBe(FORMAT_VERSION);
    expect(p.rows[0]).toEqual({ id: 'a', layout: '1', bg: 'gray', cells: [null] });
    expect(p.rows[1]).toEqual({ id: 'b', layout: '1', cells: [null] });
  });
  it('고른 배경색은 남기고, 이상한 값은 버린다', () => {
    const p = page(7, [{ id: 'a', layout: '1', bg: '#FFFFFF', cells: [null] }, { id: 'b', layout: '1', bg: 'url(x)', cells: [null] }]);
    expect(p.rows[0].bg).toBe('#ffffff');
    expect('bg' in p.rows[1]).toBe(false);
  });
});

describe('밝은 배경인지', () => {
  it('준비된 색: 검정·남색·파랑은 어둡고, 밝은 회색·흰색은 밝다', () => {
    const light = Object.fromEntries(ROW_BGS.map((p) => [p.id, isLightColor(p.color)]));
    expect(light).toEqual({ black: false, navy: false, blue: false, gray: true, white: true });
  });
  it('중간 밝기는 더 잘 읽히는 글자색 쪽으로', () => {
    expect(isLightColor('#ffd400')).toBe(true); // 노랑: 어두운 글자
    expect(isLightColor('#7a1f2b')).toBe(false); // 자주: 밝은 글자
  });
  it('읽을 수 없는 값은 어두운 배경으로 본다', () => {
    expect(isLightColor('red')).toBe(false);
    expect(luminance('#fff')).toBeNull();
  });
});

describe('서식 글의 직접 고른 색', () => {
  const gray = { color: color('gray'), light: true };
  const navy = { color: color('navy'), light: false };
  it('이미 잘 읽히는 색은 그대로', () => {
    expect(readableOn('#c4cfda', navy)).toBe('#c4cfda');
    expect(readableOn('#b42318', gray)).toBe('#b42318');
  });
  it('밝은 줄의 옅은 색은 진하게, 어두운 줄의 짙은 색은 밝게', () => {
    const onGray = readableOn('#c4cfda', gray);
    const onNavy = readableOn('#1d2939', navy);
    expect(luminance(onGray)!).toBeLessThan(luminance('#c4cfda')!);
    expect(luminance(onNavy)!).toBeGreaterThan(luminance('#1d2939')!);
    const ratio = (a: string, b: string) => {
      const [x, y] = [luminance(a)!, luminance(b)!];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    expect(ratio(onGray, gray.color)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(onNavy, navy.color)).toBeGreaterThanOrEqual(4.5);
  });
  it('읽을 수 없는 값은 그대로 둔다', () => {
    expect(readableOn('red', gray)).toBe('red');
  });
});
