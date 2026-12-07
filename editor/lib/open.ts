/**
 * 기본 브라우저·메일 앱·탐색기로 열기. 셸을 거치지 않는다 (주소 속 & 같은 글자가 명령이 되지 않게).
 */
import { spawn } from 'node:child_process';

function launch(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    } catch (e) {
      reject(e);
    }
  });
}

/** http·https·mailto 주소만 연다. 아니면 null. */
export function normalizeOpenUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 4000) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'mailto:') return null;
  const href = u.href;
  if (/[\s"<>]/.test(href)) return null;
  return href;
}

export function openUrl(url: string): Promise<void> {
  if (process.platform === 'win32') return launch('rundll32.exe', ['url.dll,FileProtocolHandler', url]);
  if (process.platform === 'darwin') return launch('open', [url]);
  return launch('xdg-open', [url]);
}

export function openFolder(dir: string): Promise<void> {
  if (process.platform === 'win32') return launch('explorer.exe', [dir]);
  if (process.platform === 'darwin') return launch('open', [dir]);
  return launch('xdg-open', [dir]);
}
