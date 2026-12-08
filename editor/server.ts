/**
 * 편집기 서버 (담당자 PC에서만). 실행: `tsx editor/server.ts` 또는 `node editor/launch.mjs`.
 * - http://127.0.0.1:5179 에서만 듣는다.
 * - /api/*, /__media/* 는 lib/app.ts, 나머지는 Vite(미들웨어 모드)가 editor.html과 소스 파일을 준다.
 * - 20분 동안 /api 요청이 없으면 스스로 꺼진다.
 * - 새 코드가 들어오면 실행기(launch.mjs --restart)를 띄우고 꺼진다. 실행기가 최신 내용을 받아 다시 켠다.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ViteDevServer } from 'vite';
import { createEditorApp } from './lib/app';
import { createLogger } from './lib/log';

const PORT = 5179;
const HMR_PORT = 5180;
const HOST = '127.0.0.1';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const log = createLogger(root);

let vite: ViteDevServer | null = null;
let closing = false;

async function shutdown(reason: string, code = 0): Promise<void> {
  if (closing) return;
  closing = true;
  log(`stopping: ${reason}`);
  app.close();
  const force = setTimeout(() => process.exit(code), 3000);
  force.unref();
  try {
    await vite?.close();
  } catch {
    /* 무시 */
  }
  server.close(() => process.exit(code));
  server.closeAllConnections?.();
}

const app = createEditorApp({
  root,
  port: PORT,
  log,
  onIdle: () => void shutdown('20분 동안 편집 화면이 없어서 꺼요'),
  // 실행기가 띄운 서버만 스스로 다시 켠다 (개발 중 npm run editor:dev는 그대로 둔다)
  autoRestart: process.env.YERIN_LAUNCHED === '1',
  onRestart: ({ spawnLauncher }) => {
    if (spawnLauncher) startLauncherForRestart();
    void shutdown('새 코드로 다시 켜요');
  },
});

/** 이 서버가 꺼진 뒤 실행기가 최신 내용을 받고 다시 켠다 (브라우저는 열지 않는다: 열린 탭이 스스로 새로 고친다) */
function startLauncherForRestart(): void {
  try {
    const logFile = path.join(root, '.editor', 'editor.log');
    const fd = fs.openSync(logFile, 'a');
    const child = spawn(process.execPath, [path.join(root, 'editor', 'launch.mjs'), '--restart'], {
      cwd: root,
      detached: true,
      stdio: ['ignore', fd, fd],
      windowsHide: true,
      env: process.env,
    });
    fs.closeSync(fd);
    child.on('error', (e) => log(`실행기를 띄우지 못했어요: ${e.message}`));
    child.unref();
    log(`실행기 다시 띄움 (pid ${child.pid})`);
  } catch (e) {
    log(`실행기를 띄우지 못했어요: ${(e as Error).message}`);
  }
}

const server = http.createServer(app);

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    const msg = `포트 ${PORT}을(를) 다른 프로그램이 쓰고 있어서 편집기를 켤 수 없어요. 편집기가 이미 켜져 있는지 확인해 주세요. (EADDRINUSE ${HOST}:${PORT})`;
    console.error(msg);
    log(msg);
  } else {
    console.error(`편집기 서버 오류: ${e.message}`);
    log(`server error: ${e.message}`);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const msg = `Yerin 편집기: http://${HOST}:${PORT}/`;
  console.log(msg);
  log(`listening ${HOST}:${PORT} (node ${process.version}, pid ${process.pid})`);
  const ready = (async () => {
    const { createServer } = await import('vite');
    vite = await createServer({
      root,
      configFile: path.join(root, 'vite.config.ts'),
      appType: 'custom',
      clearScreen: false,
      server: {
        middlewareMode: true,
        // HMR 연결도 이 PC 안에서만
        hmr: { port: HMR_PORT, host: HOST },
        fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.editor/**'] },
        watch: { ignored: ['**/.editor/**'] },
      },
    });
    return vite;
  })();
  ready.catch((e: unknown) => {
    const m = (e as Error)?.stack ?? String(e);
    console.error(`Vite를 시작하지 못했어요: ${m}`);
    log(`vite failed: ${m.split('\n').slice(0, 3).join(' ')}`);
  });
  app.setVite(ready);
});

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (e) => log(`unhandledRejection: ${(e as Error)?.message ?? String(e)}`));
process.on('uncaughtException', (e) => {
  log(`uncaughtException: ${e.stack?.split('\n').slice(0, 3).join(' ') ?? e.message}`);
  console.error(e);
  void shutdown('uncaughtException', 1);
});
