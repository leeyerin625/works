/** 스크롤에 따라 바뀌는 사이트 배경색 */
import { describe, expect, it } from 'vitest';
import { blendTone, parseHex, probeRatio, rowTone, type ToneColors } from '../../src/app/tone';
import type { Block, Row } from '../../src/shared/types';

const blk = (type: string) => ({ id: `b_${type}`, type, variant: 'default', props: {} }) as unknown as Block;
const row = (cells: (Block | null)[], band?: boolean): Row => ({ id: 'r', layout: '1', cells, band });

const COLORS: ToneColors = { deep: [0, 0, 0], base: [100, 100, 100], lift: [200, 200, 200] };

describe('줄의 배경 톤', () => {
  it('배경 띠를 켠 줄은 밝은 남색(lift)', () => {
    expect(rowTone(row([blk('shortcuts')], true))).toBe('lift');
  });
  it('히어로·페이지 제목 줄은 가장 어둡게(deep)', () => {
    expect(rowTone(row([blk('hero')]))).toBe('deep');
    expect(rowTone(row([blk('pageTitle')]))).toBe('deep');
  });
  it('담당자가 띠를 켰으면 제목 줄이어도 띠를 따른다', () => {
    expect(rowTone(row([blk('pageTitle')], true))).toBe('lift');
  });
  it('나머지 줄과 빈 줄은 중간(base)', () => {
    expect(rowTone(row([blk('cards'), null]))).toBe('base');
    expect(rowTone(row([null]))).toBe('base');
  });
});

describe('기준선 위치', () => {
  const vh = 800;
  it('맨 위에서는 화면 맨 위, 반 화면 내려가면 화면 가운데', () => {
    expect(probeRatio(0, vh, 5000)).toBe(0);
    expect(probeRatio(200, vh, 5000)).toBe(0.25);
    expect(probeRatio(400, vh, 5000)).toBe(0.5);
    expect(probeRatio(2000, vh, 5000)).toBe(0.5);
  });
  it('맨 아래 반 화면에서는 화면 가운데에서 맨 아래로', () => {
    const max = 5000 - vh;
    expect(probeRatio(max - 400, vh, 5000)).toBe(0.5);
    expect(probeRatio(max - 200, vh, 5000)).toBe(0.75);
    expect(probeRatio(max, vh, 5000)).toBe(1);
  });
  it('한 화면보다 조금 긴 페이지는 위에서 아래로 고르게', () => {
    expect(probeRatio(0, vh, 1000)).toBe(0);
    expect(probeRatio(100, vh, 1000)).toBe(0.5);
    expect(probeRatio(200, vh, 1000)).toBe(1);
  });
  it('스크롤할 것이 없으면 맨 위', () => {
    expect(probeRatio(0, vh, 600)).toBe(0);
  });
});

describe('배경색 섞기', () => {
  const vh = 800;
  const H = 4000;
  // 0~1000 deep, 1000~2000 lift, 2000~3500 base, 3500~ deep(푸터)
  const segs = [
    { start: 0, tone: 'deep' as const },
    { start: 1000, tone: 'lift' as const },
    { start: 2000, tone: 'base' as const },
    { start: 3500, tone: 'deep' as const },
  ];

  it('맨 위에서는 첫 줄 색 그대로', () => {
    expect(blendTone(segs, COLORS, 0, vh, H)).toEqual([0, 0, 0]);
  });
  it('기준선이 한 줄 한가운데 있으면 그 줄 색', () => {
    // 기준선 = 1100 + 400 = 1500
    expect(blendTone(segs, COLORS, 1100, vh, H)).toEqual([200, 200, 200]);
  });
  it('기준선이 두 줄 경계에 있으면 반반', () => {
    // 기준선 = 1600 + 400 = 2000 (lift | base)
    expect(blendTone(segs, COLORS, 1600, vh, H)).toEqual([150, 150, 150]);
  });
  it('경계에 가까워질수록 조금씩 섞인다', () => {
    const a = blendTone(segs, COLORS, 1500, vh, H)[0];
    const b = blendTone(segs, COLORS, 1550, vh, H)[0];
    const c = blendTone(segs, COLORS, 1600, vh, H)[0];
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
  });
  it('맨 아래에서는 푸터 색', () => {
    expect(blendTone(segs, COLORS, H - vh, vh, H)).toEqual([0, 0, 0]);
  });
  it('구간이 없으면 deep', () => {
    expect(blendTone([], COLORS, 0, vh, H)).toEqual([0, 0, 0]);
  });
});

describe('색 읽기', () => {
  it('#rrggbb와 #rgb를 읽는다', () => {
    expect(parseHex(' #1a2840 ')).toEqual([26, 40, 64]);
    expect(parseHex('#fff')).toEqual([255, 255, 255]);
  });
  it('읽을 수 없으면 null', () => {
    expect(parseHex('')).toBeNull();
    expect(parseHex('rgb(1, 2, 3)')).toBeNull();
  });
});
