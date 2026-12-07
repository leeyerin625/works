/**
 * content/ 검사만 한다 (빌드 없이). 문제가 있으면 종료 코드 1.
 *   npm run check:content
 *   CONTENT_DIR=다른폴더 npm run check:content
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseContent } from '../src/shared/content';
import { validateContent } from '../src/shared/validate';
import { readJsonFiles } from './content-io';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.env.CONTENT_DIR ? resolve(process.env.CONTENT_DIR) : join(ROOT, 'content');

try {
  const parsed = parseContent(readJsonFiles(dir));
  const { errors, warnings } = validateContent(parsed);
  for (const w of warnings) console.warn(`알림  content/${w.path}: ${w.message}`);
  for (const e of errors) console.error(`문제  content/${e.path}: ${e.message}`);
  const items = Object.values(parsed.lists).reduce((n, l) => n + l.items.length, 0);
  console.log(`\n페이지 ${parsed.pages.length}개 · 목록 ${Object.keys(parsed.lists).length}개 · 항목 ${items}개 · 문제 ${errors.length} · 알림 ${warnings.length}`);
  process.exit(errors.length ? 1 : 0);
} catch (e) {
  console.error(`문제  ${(e as Error).message}`);
  process.exit(1);
}
