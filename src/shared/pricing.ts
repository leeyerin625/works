/** 패키지 표: 방문자 화면·편집기·읽기 변환이 함께 쓰는 작은 계산 */
import type { ApplyFormConfig, ApplyTarget, PackageItem, PackageRow, PackageTier } from './types';
import { ID_PREFIX, newId } from './ids';
import { defaultApplyForm } from './apply';

export const PRICING_MAX_COLUMNS = 4;

/** 신청 서버(worker/src/validate.ts)가 받는 글자 수 */
const MAX_NAME = 100;
const MAX_TIER = 60;

const filled = (v: string | undefined): boolean => !!v && v.trim() !== '';

/** 편집기에서 표를 처음 만들 때 넣는 예시 */
export function pricingStarter(): Pick<PackageItem, 'tiers' | 'rows'> {
  const t = (name: string): PackageTier => ({ ...newTier(), name });
  const row = (label: string, type: PackageRow['type']): PackageRow => ({ id: newId(ID_PREFIX.pricingRow), label, type, cells: {} });
  return {
    tiers: [t('STANDARD'), t('DELUXE'), t('PREMIUM')],
    rows: [row('상업적 이용 가능', 'check'), row('작업일', 'text'), row('수정 횟수', 'text')],
  };
}

/** 모든 칸이 빈 새 등급. 작성란은 기본 작성란 */
export function newTier(): PackageTier {
  return { id: newId(ID_PREFIX.tier), name: '', price: '', note: '', headline: '', desc: '', recommended: false, form: defaultApplyForm() };
}

/** 등급의 신청서 작성란 (형식 8). 등급이 없거나 작성란이 없으면 패키지 작성란 */
export function tierForm(item: PackageItem, tier: PackageTier | null): ApplyFormConfig {
  return tier?.form ?? item.applyForm;
}

/** 신청서에 적히는 등급 글자: '이름 · 가격' (가격이 비면 이름만) */
export function pricingTierLabel(tier: PackageTier): string {
  const label = filled(tier.price) ? `${tier.name} · ${tier.price.trim()}` : tier.name;
  return label.slice(0, MAX_TIER);
}

/** 신청서에 넘기는 값. 등급을 안 골랐으면(표가 없는 패키지) tier는 빈 글자 */
export function pricingApplyTarget(item: PackageItem, tier: PackageTier | null): ApplyTarget {
  return { id: item.id, name: item.name.slice(0, MAX_NAME), tier: tier ? pricingTierLabel(tier) : '', avatar: item.avatar, form: tierForm(item, tier) };
}

/** check 칸: 공백이 아닌 값이면 ✓ */
export function isChecked(v: string | undefined): boolean {
  return filled(v);
}

/** 설명 행은 어느 등급에든 글이 있을 때만 보인다 */
export function hasDescRow(item: PackageItem): boolean {
  return item.tiers.some((t) => filled(t.headline) || filled(t.desc));
}

/** check 행은 늘, text 행은 지금 등급 가운데 값이 있는 칸이 하나라도 있을 때만 */
export function visibleRows(item: PackageItem): PackageRow[] {
  return item.rows.filter((r) => r.type === 'check' || item.tiers.some((t) => filled(r.cells[t.id])));
}

/** 등급을 빼고, 모든 행에서 그 등급 값도 뺀다 */
export function removeColumn(item: PackageItem, tierId: string): PackageItem {
  return {
    ...item,
    tiers: item.tiers.filter((t) => t.id !== tierId),
    rows: item.rows.map((r) => {
      const { [tierId]: _gone, ...cells } = r.cells;
      return { ...r, cells };
    }),
  };
}

/** 행 종류를 바꾸면 값을 비운다 (✓와 글자는 뜻이 달라서) */
export function changeRowType(row: PackageRow, type: PackageRow['type']): PackageRow {
  return row.type === type ? row : { ...row, type, cells: {} };
}

/** 처음 눈에 띄게 할 등급 자리: 첫 추천 등급, 없으면 0 */
export function recommendedIndex(item: PackageItem): number {
  const i = item.tiers.findIndex((t) => t.recommended);
  return i < 0 ? 0 : i;
}

/** '자세히 보기'로 열 내용이 있는지 */
export function hasDetail(item: PackageItem): boolean {
  return (
    item.members.length > 0 ||
    item.steps.length > 0 ||
    item.examples.length > 0 ||
    filled(item.stepsNote) ||
    filled(item.cautions) ||
    filled(item.refund) ||
    !!item.banner
  );
}

/** 행을 읽을 때 정리: 종류는 check/text만, 값은 글자, 지워진 등급의 값은 버린다 */
export function cleanRows(raw: unknown, tierIds: string[]): PackageRow[] {
  if (!Array.isArray(raw)) return [];
  const s = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
  return raw.map((r: any) => {
    const src = r?.cells && typeof r.cells === 'object' && !Array.isArray(r.cells) ? r.cells : {};
    const cells: Record<string, string> = {};
    for (const id of tierIds) if (src[id] != null) cells[id] = s(src[id]);
    return { id: s(r?.id), label: s(r?.label), type: r?.type === 'check' ? 'check' : 'text', cells };
  });
}
