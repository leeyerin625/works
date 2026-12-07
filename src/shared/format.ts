const KST = 'Asia/Seoul';

function parts(iso: string): { y: string; m: string; d: string } | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-');
    return { y, m, d };
  }
  if (/^\d{4}-\d{2}$/.test(iso)) {
    const [y, m] = iso.split('-');
    return { y, m, d: '' };
  }
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: KST, year: 'numeric', month: '2-digit', day: '2-digit' });
  const [y, m, d] = f.format(new Date(t)).split('-');
  return { y, m, d };
}

/** 2026.11.30 */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const p = parts(iso);
  if (!p) return '';
  return p.d ? `${p.y}.${p.m}.${p.d}` : `${p.y}.${p.m}`;
}

/** 2026.10 */
export function fmtYm(ym: string): string {
  const p = parts(ym);
  return p ? `${p.y}.${p.m}` : ym;
}

/** ₩15,000 */
export function fmtPrice(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '';
  return `₩${Math.round(n).toLocaleString('en-US')}`;
}

/** 2026년 12월 7일 오후 3:20 */
export function fmtDateTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: KST,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(t));
}
