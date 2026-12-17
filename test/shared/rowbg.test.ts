/** 줄 배경색 */
import { describe, expect, it } from 'vitest';
import { defaultRowBg, isLightColor, luminance, readableOn, ROW_BGS, rowBg } from '../../src/shared/rowbg';
import type { Block, Row } from '../../src/shared/types';

const blk = (type: string) => ({ id: `b_${type}`, type, variant: 'default', props: {} }) as unknown as Block;
const row = (cells: (Block | null)[], band?: boolean): Row => ({ id: 'r', layout: '1', cells, band });
const color = (id: string) => ROW_BGS.find((p) => p.id === id)!.color;

describe('따로 고르지 않은 줄의 배경', () => {
  it('히어로 줄은 검정', () => {
    expect(defaultRowBg(row([blk('hero')]))).toBe('black');
  });
  it('배경 띠를 켠 줄은 밝은 회색', () => {
    expect(defaultRowBg(row([blk('shortcuts')], true))).toBe('gray');
  });
  it('나머지 줄과 빈 줄은 남색', () => {
    expect(defaultRowBg(row([blk('pageTitle')]))).toBe('navy');
    expect(defaultRowBg(row([blk('cards'), null]))).toBe('navy');
    expect(defaultRowBg(row([null]))).toBe('navy');
  });
  it('색과 밝기를 함께 준다', () => {
    expect(rowBg(row([blk('cards')], true))).toEqual({ color: color('gray'), light: true });
    expect(rowBg(row([blk('cards')]))).toEqual({ color: color('navy'), light: false });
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
