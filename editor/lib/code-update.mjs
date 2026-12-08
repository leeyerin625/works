// @ts-check
/**
 * 편집기를 켠 뒤 "새 코드"가 들어왔는지 본다. 의존성 없는 순수 Node 모듈이다.
 * 실행기(launch.mjs, npm ci 전에 돈다)와 편집기 서버(lib/app.ts)가 함께 쓴다. 타입은 code-update.d.mts.
 *
 * 게시한 내용(content/)·Worker·문서·공개 설정만 바뀐 것은 편집기를 다시 켤 이유가 아니다.
 * site.config.json은 서버가 요청마다 새로 읽는다.
 */
import { runGit } from './sync-core.mjs';

const SKIP_DIRS = ['content/', 'worker/', '.github/', 'docs/'];
const SKIP_FILES = new Set(['CNAME', 'site.config.json', '.gitignore', '.gitattributes']);

/**
 * 편집기를 다시 켜야 하는 파일인가
 * @param {string} p 저장소 기준 경로
 */
export function isCodePath(p) {
  const s = String(p).replace(/\\/g, '/').replace(/^\.\//, '').trim();
  if (!s) return false;
  if (SKIP_DIRS.some((d) => s.startsWith(d))) return false;
  if (SKIP_FILES.has(s)) return false;
  if (/\.md$/i.test(s)) return false;
  return true;
}

/**
 * 지금 커밋. 없거나 알 수 없으면 ''.
 * @param {string} root
 */
export async function headRev(root) {
  const r = await runGit(root, ['rev-parse', '--verify', '--quiet', 'HEAD'], { timeout: 15_000 });
  return r.code === 0 ? r.stdout.trim() : '';
}

/**
 * from 이후 to 쪽에 들어온 코드 파일. 알 수 없으면(커밋이 없거나 git 실패) null.
 * 두 커밋이 갈라진 곳(merge-base)에서 to까지만 본다 (`from...to`): from에만 있는 것은 "새 코드"가 아니다.
 * 게시하면서 이 PC의 커밋이 GitHub 쪽 위로 옮겨져도(rebase) GitHub에서 온 코드는 빠짐없이 잡힌다.
 * @param {string} root
 * @param {string} from
 * @param {string} to
 * @returns {Promise<string[] | null>}
 */
export async function codeChangesBetween(root, from, to) {
  if (!from || !to) return null;
  if (from === to) return [];
  const r = await runGit(root, ['-c', 'core.quotepath=false', 'diff', '--name-only', '--no-renames', '-z', `${from}...${to}`, '--'], {
    timeout: 30_000,
  });
  if (r.code !== 0) return null;
  return r.stdout.split('\0').filter(isCodePath);
}

/**
 * 여러 비교 결과를 합친다. 하나라도 알 수 없으면(null) 나머지로만 판단한다.
 * @param {(string[] | null)[]} lists
 */
export function mergeChanges(lists) {
  const known = lists.filter((l) => l !== null);
  if (!known.length) return null;
  return [...new Set(known.flat())].sort();
}
