/**
 * 줄 배경색. 줄마다 자기 배경을 칠해 페이지를 칸칸이 나눈다.
 * 밝은 배경이면 그 줄 안의 글자·카드·선 색을 밝은 화면용으로 바꾼다 (styles/main.css의 .row--light).
 */
import type { Row } from './types';

export interface RowBgPreset {
  id: string;
  label: string;
  color: string;
}

/** 고를 수 있는 배경색. 순서대로 편집기에 보인다 */
export const ROW_BGS: RowBgPreset[] = [
  { id: 'black', label: '검정', color: '#0a0d12' },
  { id: 'navy', label: '남색', color: '#121d31' },
  { id: 'blue', label: '파랑', color: '#1a4597' },
  { id: 'gray', label: '밝은 회색', color: '#eef2f7' },
  { id: 'white', label: '흰색', color: '#ffffff' },
];

export interface RowBg {
  color: string;
  /** 밝은 배경 (글자를 어둡게) */
  light: boolean;
}

/** 따로 고르지 않은 줄의 배경. 히어로는 검정, 나머지는 남색 */
export function defaultRowBg(row: Row): string {
  return row.cells.some((b) => b?.type === 'hero') ? 'black' : 'navy';
}

/** 저장된 값 정리: 준비된 색 이름이나 #rrggbb(소문자)만 남긴다 */
export function cleanRowBg(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (ROW_BGS.some((p) => p.id === s)) return s;
  return /^#[0-9a-f]{6}$/.test(s) ? s : undefined;
}

/** 색 이름·#rrggbb → #rrggbb */
export function bgColor(v: string): string {
  return ROW_BGS.find((p) => p.id === v)?.color ?? (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : ROW_BGS[0].color);
}

/** 줄 배경색과 밝기 */
export function rowBg(row: Row): RowBg {
  const color = bgColor(cleanRowBg(row.bg) ?? defaultRowBg(row));
  return { color, light: isLightColor(color) };
}

/** 어두운 글자(#101828)가 밝은 글자(#eef3f8)보다 잘 읽히는 배경인지 */
export function isLightColor(hex: string): boolean {
  const l = luminance(hex);
  if (l === null) return false;
  return contrast(l, DARK_TEXT) > contrast(l, LIGHT_TEXT);
}

/** 밝은 줄·어두운 줄의 기본 글자색 (styles/main.css의 .row--light --t1, :root --t1) */
const DARK_TEXT = luminance('#101828') as number;
const LIGHT_TEXT = luminance('#eef3f8') as number;

function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** #rrggbb의 상대 휘도. 다른 형식이면 null */
export function luminance(hex: string): number | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const ch = [0, 2, 4]
    .map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/**
 * 서식 글에서 직접 고른 글자색을 줄 배경에서 읽히게 맞춘다.
 * 명암비가 4.5:1보다 낮으면 그 줄의 기본 글자색 쪽으로 조금씩 섞는다 (색 느낌은 남기고 밝기만 당긴다).
 */
export function readableOn(color: string, bg: RowBg): string {
  const c = rgb(color);
  const b = luminance(bg.color);
  if (!c || b === null) return color;
  const target = rgb(bg.light ? '#101828' : '#eef3f8')!;
  for (let k = 0; k <= 10; k++) {
    const mixed = c.map((v, i) => Math.round(v + ((target[i] - v) * k) / 10));
    const hex = `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    if (contrast(luminance(hex) as number, b) >= 4.5) return hex;
  }
  return bg.light ? '#101828' : '#eef3f8';
}

function rgb(hex: string): number[] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
}

