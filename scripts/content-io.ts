/** content/ 폴더 읽기 (빌드·검사가 같이 쓴다) */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export function readJsonFiles(dir: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.json')) {
        const rel = relative(dir, full).split(sep).join('/');
        try {
          out[rel] = JSON.parse(readFileSync(full, 'utf8'));
        } catch (e) {
          throw new Error(`content/${rel}: JSON 형식이 잘못됐어요 (${(e as Error).message})`);
        }
      }
    }
  };
  walk(dir);
  return out;
}
