/**
 * preact/compat은 import만 해도 화면 전체의 이벤트 뜻을 바꾼다 (onChange → input 이벤트, onBlur → focusout).
 * 그러면 '직접 고르기' 색 창이 처음 움직이자마자 닫힌다. 사이트·편집기 코드는 compat 없이 쓴다.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : /\.(ts|tsx)$/.test(d.name) ? [path.join(dir, d.name)] : []));

it('src 안 어디에도 preact/compat을 불러오지 않는다', () => {
  const hits = files('src').filter((f) => /from\s+['"]preact\/compat['"]|import\(\s*['"]preact\/compat['"]/.test(readFileSync(f, 'utf8')));
  expect(hits).toEqual([]);
});
