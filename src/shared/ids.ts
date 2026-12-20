const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** 겹치지 않는 짧은 id. 예: newId('w') → 'w_k3j9x2ab01' */
export function newId(prefix: string, length = 10): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return `${prefix}_${s}`;
}

export const ID_PREFIX = {
  work: 'w',
  preset: 'p',
  collab: 'c',
  package: 'k',
  post: 'n',
  career: 'r',
  review: 'rv',
  pricingRow: 'pr',
  row: 'row',
  block: 'b',
  category: 'cat',
  list: 'l',
  page: 'pg',
  tier: 't',
  step: 's',
  question: 'aq',
  shortcut: 'sc',
  contact: 'ct',
} as const;

/** 주소로 쓸 수 있는 문자열인지 (영문 소문자·숫자·하이픈) */
export function isValidSlug(s: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(s);
}

export const RESERVED_SLUGS = new Set(['assets', 'data', 'api', 'version.json', '404', 'media', 'editor', '__media']);
