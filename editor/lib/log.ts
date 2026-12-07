/**
 * .editor/editor.log 기록. 짧게 유지하고, 비밀 값이나 요청 본문은 쓰지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { maskSecrets } from './sync-core.mjs';

export type Logger = (message: string) => void;

const MAX_BYTES = 1024 * 1024;
const KEEP_BYTES = 256 * 1024;

export function editorDir(root: string): string {
  return path.join(root, '.editor');
}

/** 너무 길어진 기록은 뒷부분만 남긴다 */
export function trimLogFile(file: string): void {
  try {
    const size = fs.statSync(file).size;
    if (size <= MAX_BYTES) return;
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(KEEP_BYTES);
    fs.readSync(fd, buf, 0, KEEP_BYTES, size - KEEP_BYTES);
    fs.closeSync(fd);
    const text = buf.toString('utf8');
    fs.writeFileSync(file, text.slice(text.indexOf('\n') + 1));
  } catch {
    /* 기록 정리는 실패해도 괜찮다 */
  }
}

export function createLogger(root: string, opts: { echo?: boolean } = {}): Logger {
  const file = path.join(editorDir(root), 'editor.log');
  let writes = 0;
  try {
    fs.mkdirSync(editorDir(root), { recursive: true });
    trimLogFile(file);
  } catch {
    /* 무시 */
  }
  return (message: string) => {
    const line = `${new Date().toISOString()} [server] ${maskSecrets(message).replace(/\r?\n/g, ' | ')}\n`;
    if (opts.echo) process.stdout.write(line);
    try {
      fs.appendFileSync(file, line);
      if (++writes % 200 === 0) trimLogFile(file);
    } catch {
      /* 기록을 못 남겨도 편집은 계속한다 */
    }
  };
}
