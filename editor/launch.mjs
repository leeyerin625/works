#!/usr/bin/env node
// @ts-check
/**
 * 편집기 실행기 (의존성 없는 순수 Node — npm ci 전에 돈다).
 * 1. 이미 떠 있으면(/api/ping): GitHub에 새 코드가 있는지 본다.
 *    없으면 브라우저만 연다. 있으면 서버에 다시 켜 달라고 하고(/api/restart), 꺼지면 2로 간다.
 *    게시 중이거나 열린 창이 있어 서버가 미루면 브라우저만 연다.
 * 2. 최신 내용 받기 (git pull --rebase --autostash) → .editor/last-sync.json
 * 3. package-lock.json이 바뀌었거나 node_modules가 없으면 npm ci
 * 4. 서버를 띄우고 준비되면 브라우저로 http://127.0.0.1:5179/ 를 연다.
 *    편집 탭이 열려 있던 채로 다시 켠 경우에는 열지 않는다 (그 탭이 스스로 새로 고친다).
 *
 * --restart: 편집기 서버가 새 코드를 받고 띄운 경우. 그 서버가 꺼질 때까지 기다렸다가 2부터 한다.
 * 기록은 .editor/editor.log.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeChangesBetween, mergeChanges } from './lib/code-update.mjs';
import { runGit, syncRepo } from './lib/sync-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDITOR_DIR = path.join(ROOT, '.editor');
const LOG_FILE = path.join(EDITOR_DIR, 'editor.log');
const ORIGIN = 'http://127.0.0.1:5179';
const APP_URL = `${ORIGIN}/`;
const IS_WIN = process.platform === 'win32';
const RESTART = process.argv.includes('--restart');

// 바탕화면 바로가기로 켜면 PATH가 짧을 수 있다: 이 node가 있는 폴더를 앞에 둔다 (npm이 node를 찾게)
process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ''}`;

fs.mkdirSync(EDITOR_DIR, { recursive: true });
trimLog();

function log(message) {
  try {
    fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} [launch] ${String(message).replace(/\r?\n/g, ' | ')}\n`);
  } catch {
    /* 무시 */
  }
}

function trimLog() {
  try {
    const size = fs.statSync(LOG_FILE).size;
    if (size < 1024 * 1024) return;
    const keep = 256 * 1024;
    const fd = fs.openSync(LOG_FILE, 'r');
    const buf = Buffer.alloc(keep);
    fs.readSync(fd, buf, 0, keep, size - keep);
    fs.closeSync(fd);
    const text = buf.toString('utf8');
    fs.writeFileSync(LOG_FILE, text.slice(text.indexOf('\n') + 1));
  } catch {
    /* 없음 */
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @returns {Promise<{ bootId: string, rev: string } | null>} 떠 있는 편집기 서버 */
async function pingInfo() {
  try {
    const res = await fetch(`${ORIGIN}/api/ping`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    const j = await res.json();
    if (!j || j.app !== 'yerin-editor') return null;
    return { bootId: String(j.bootId ?? ''), rev: String(j.rev ?? '') };
  } catch {
    return null;
  }
}

async function ping() {
  return (await pingInfo()) !== null;
}

/** 서버가 꺼질 때까지 기다린다 */
async function waitDown(ms) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (!(await ping())) return true;
    await sleep(300);
  }
  return false;
}

/**
 * 떠 있는 서버(rev에서 켠)보다 새 코드가 있나. 이 PC에서 이미 받은 것(HEAD)과 GitHub(origin)을 함께 본다.
 * @param {string} rev
 * @param {string} branch
 */
async function newCodeSince(rev, branch) {
  if (!rev) return null;
  const f = await runGit(ROOT, ['fetch', '--quiet', 'origin', branch], { timeout: 30_000 });
  if (f.code !== 0) log(`새 코드 확인: GitHub에서 받지 못함 (${(f.stderr || f.stdout).trim().split(/\r?\n/).pop() ?? f.code})`);
  return mergeChanges([
    await codeChangesBetween(ROOT, rev, 'HEAD'),
    f.code === 0 ? await codeChangesBetween(ROOT, rev, `origin/${branch}`) : null,
  ]);
}

/**
 * 이미 떠 있는 서버를 새 코드로 다시 켤지 정한다.
 * @param {{ bootId: string, rev: string }} info
 * @returns {Promise<'keep' | { tabs: boolean }>} keep: 그대로 둔다. 아니면 꺼졌다.
 */
async function restartIfNewCode(info) {
  const changed = await newCodeSince(info.rev, readBranch());
  if (!changed || !changed.length) return 'keep';
  const list = changed.slice(0, 5).join(', ') + (changed.length > 5 ? ` 외 ${changed.length - 5}개` : '');
  log(`새 코드가 있어요 (${list}) → 편집기를 다시 켠다`);
  /** @type {Response} */
  let res;
  try {
    res = await fetch(`${ORIGIN}/api/restart`, {
      method: 'POST',
      headers: { 'X-Editor': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'launcher' }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    log(`다시 켜기 요청 실패: ${/** @type {Error} */ (e).message}`);
    return 'keep';
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.ok) {
    log(`다시 켜기 미룸: ${j.code ?? res.status}`);
    return 'keep';
  }
  if (!(await waitDown(20_000))) {
    log('다시 켜기: 이전 서버가 꺼지지 않았다');
    return 'keep';
  }
  return { tabs: Boolean(j.tabs) };
}

/** 기본 브라우저로 연다 */
function openBrowser(target) {
  try {
    const child = IS_WIN
      ? spawn('cmd', ['/c', 'start', '""', target], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore', windowsHide: true })
      : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [target], { detached: true, stdio: 'ignore' });
    child.on('error', (e) => log(`open failed: ${e.message}`));
    child.unref();
  } catch (e) {
    log(`open failed: ${/** @type {Error} */ (e).message}`);
  }
}

/** 창이 없는 실행이라 문제가 생기면 안내 페이지를 브라우저로 띄운다 */
function showError(message) {
  log(`error: ${message}`);
  console.error(message);
  const file = path.join(EDITOR_DIR, 'launch-error.html');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>Yerin 편집기</title>
<style>body{font-family:system-ui,-apple-system,'Malgun Gothic',sans-serif;max-width:560px;margin:80px auto;padding:0 24px;line-height:1.7;color:#222}
h1{font-size:22px}p{font-size:16px}code{background:#f3f3f3;padding:2px 6px;border-radius:4px;font-size:13px}</style></head>
<body><h1>편집기를 열지 못했어요</h1><p>${esc(message)}</p>
<p>바탕화면의 <b>Yerin 편집기</b>를 한 번 더 눌러 보세요. 계속 안 되면 개발자에게 이 화면과 <code>.editor/editor.log</code> 파일을 보내 주세요.</p></body></html>`;
  try {
    fs.writeFileSync(file, html);
    if (IS_WIN) {
      spawn('explorer.exe', [file], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    } else {
      openBrowser(file);
    }
  } catch {
    /* 무시 */
  }
}

function readBranch() {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
    return typeof c.branch === 'string' && c.branch.trim() ? c.branch.trim() : 'main';
  } catch {
    return 'main';
  }
}

function lockHash() {
  try {
    return createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'package-lock.json'))).digest('hex');
  } catch {
    return '';
  }
}

function openLogFd() {
  return fs.openSync(LOG_FILE, 'a');
}

/** npm ci (Windows는 npm.cmd를 셸로) */
function npmCi() {
  return new Promise((resolve) => {
    const fd = openLogFd();
    log('npm ci 시작');
    const child = spawn(IS_WIN ? 'npm.cmd' : 'npm', ['ci', '--no-audit', '--no-fund'], {
      cwd: ROOT,
      shell: IS_WIN,
      stdio: ['ignore', fd, fd],
      windowsHide: true,
      env: process.env,
    });
    const timer = setTimeout(() => child.kill(), 15 * 60_000);
    child.on('error', (e) => {
      clearTimeout(timer);
      log(`npm ci 실행 실패: ${e.message}`);
      fs.closeSync(fd);
      resolve(false);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      log(`npm ci 끝 (code ${code})`);
      try {
        fs.closeSync(fd);
      } catch {
        /* 무시 */
      }
      resolve(code === 0);
    });
  });
}

function startServer() {
  const fd = openLogFd();
  // tsx 4는 `node --import tsx`를 지원한다 (cwd 기준으로 node_modules/tsx를 찾는다)
  const child = spawn(process.execPath, ['--import', 'tsx', path.join('editor', 'server.ts')], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
    // 실행기가 띄운 서버만 새 코드를 받으면 스스로 다시 켠다
    env: { ...process.env, YERIN_LAUNCHED: '1' },
  });
  fs.closeSync(fd);
  return child;
}

async function main() {
  let openAfter = !RESTART;
  if (RESTART) {
    if (!(await waitDown(30_000))) {
      log('다시 켜기: 이전 서버가 30초 안에 꺼지지 않아서 그만둔다');
      return;
    }
    log('다시 켜기: 최신 내용을 받고 새로 켠다');
  } else {
    const info = await pingInfo();
    if (info) {
      const r = await restartIfNewCode(info);
      if (r === 'keep') {
        log('이미 켜져 있음 → 브라우저만 연다');
        openBrowser(APP_URL);
        return;
      }
      openAfter = !r.tabs;
    }
  }

  // 1. 최신 내용 받기
  const sync = await syncRepo(ROOT, { branch: readBranch() });
  const lastSync = { at: new Date().toISOString(), ok: sync.ok, ...(sync.code ? { code: sync.code } : {}), message: sync.message };
  fs.writeFileSync(path.join(EDITOR_DIR, 'last-sync.json'), JSON.stringify(lastSync, null, 2) + '\n');
  log(`sync ${sync.ok ? 'ok' : `${sync.code}${sync.detail ? ` — ${sync.detail.split('\n').slice(-3).join(' / ')}` : ''}`}`);

  // 2. 필요하면 npm ci
  const hash = lockHash();
  const hashFile = path.join(EDITOR_DIR, 'lock-hash');
  const oldHash = fs.existsSync(hashFile) ? fs.readFileSync(hashFile, 'utf8').trim() : '';
  if (!fs.existsSync(path.join(ROOT, 'node_modules')) || hash !== oldHash) {
    const ok = await npmCi();
    if (!ok) {
      showError('편집기에 필요한 파일을 내려받지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
      process.exitCode = 1;
      return;
    }
    fs.writeFileSync(hashFile, `${hash}\n`);
  }

  // 3. 서버 띄우기
  const child = startServer();
  let exited = null;
  child.on('exit', (code) => {
    exited = code ?? -1;
  });
  child.on('error', (e) => {
    log(`server spawn failed: ${e.message}`);
    exited = -1;
  });
  child.unref();
  log(`server 시작 (pid ${child.pid})`);

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await ping()) {
      if (openAfter) {
        openBrowser(APP_URL);
        log('준비됨 → 브라우저를 열었다');
      } else {
        log('준비됨 → 열려 있던 편집 화면이 새로 고친다');
      }
      return;
    }
    if (exited !== null) {
      // 다른 실행기가 먼저 띄웠을 수도 있다
      if (await ping()) {
        if (openAfter) openBrowser(APP_URL);
        return;
      }
      showError(`편집기 서버가 바로 꺼졌어요 (code ${exited}).`);
      process.exitCode = 1;
      return;
    }
    await sleep(500);
  }
  showError('편집기 서버가 1분 안에 준비되지 않았어요.');
  process.exitCode = 1;
}

main().catch((e) => {
  showError(`알 수 없는 문제가 생겼어요: ${e?.message ?? e}`);
  process.exitCode = 1;
});
