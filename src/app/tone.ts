/**
 * 스크롤에 따라 바뀌는 사이트 배경색.
 * 줄마다 톤(deep·base·lift)이 있고, 화면 속 기준선 근처에 걸친 줄들의 색을 걸친 길이만큼 섞는다.
 * 그래서 다음 줄이 기준선으로 올라오는 동안 배경이 그 줄의 톤으로 조금씩 바뀐다.
 * 색 값은 CSS(--tone-*)에만 있고, 여기서는 섞는 계산만 한다.
 */
import type { Row } from '../shared/types';

export type Tone = 'deep' | 'base' | 'lift';
export type Rgb = [number, number, number];
export type ToneColors = Record<Tone, Rgb>;
export const TONES: Tone[] = ['deep', 'base', 'lift'];

/** 줄의 배경 톤. 배경 띠를 켠 줄은 밝은 남색, 히어로·페이지 제목 줄은 가장 어둡게, 나머지는 중간 */
export function rowTone(row: Row): Tone {
  if (row.band) return 'lift';
  if (row.cells.some((b) => b?.type === 'hero' || b?.type === 'pageTitle')) return 'deep';
  return 'base';
}

/**
 * 기준선이 화면 위에서 몇 % 자리에 있는지 (0~1).
 * 맨 위 반 화면에서는 0 → 0.5, 중간에서는 0.5, 맨 아래 반 화면에서는 0.5 → 1.
 * 그래서 첫 화면은 첫 줄 색, 맨 아래는 푸터 색이 된다.
 */
export function probeRatio(scrollY: number, vh: number, docH: number): number {
  const max = docH - vh;
  if (max <= 0) return 0;
  if (max < vh) return clamp(scrollY / max);
  if (scrollY < vh / 2) return clamp(scrollY / vh);
  if (max - scrollY < vh / 2) return clamp(1 - (max - scrollY) / vh);
  return 0.5;
}

/** 구간: 문서 기준 시작 높이부터 다음 구간 시작까지 (마지막은 문서 끝까지) */
export interface ToneSegment {
  start: number;
  tone: Tone;
}

/** 지금 스크롤 위치의 배경색. 기준선 위아래로 (화면 높이 30%, 최대 260px)만큼 걸친 구간을 길이 비율로 섞는다 */
export function blendTone(segs: ToneSegment[], colors: ToneColors, scrollY: number, vh: number, docH: number): Rgb {
  const probe = scrollY + vh * probeRatio(scrollY, vh, docH);
  const half = Math.min(vh * 0.3, 260);
  const a = Math.max(0, probe - half);
  const b = Math.min(docH, probe + half);
  const sum = [0, 0, 0];
  let total = 0;
  segs.forEach((s, i) => {
    const end = i + 1 < segs.length ? segs[i + 1].start : docH;
    const len = Math.min(b, end) - Math.max(a, s.start);
    if (len <= 0) return;
    const c = colors[s.tone];
    for (let k = 0; k < 3; k++) sum[k] += c[k] * len;
    total += len;
  });
  if (!total) return colors[segs[0]?.tone ?? 'deep'];
  return sum.map((v) => Math.round(v / total)) as Rgb;
}

/** '#1a2840'·'#fff' → [r, g, b]. 다른 형식이면 null */
export function parseHex(v: string): Rgb | null {
  const m = v.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

function clamp(v: number): number {
  return Math.min(1, Math.max(0, v));
}
