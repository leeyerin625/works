#!/usr/bin/env node
// @ts-check
'use strict';
/**
 * Yerin 편집기 설치 도우미.
 * editor/setup/build.mjs가 이 파일을 Node 단일 실행 파일("Yerin 편집기 설치.exe")로 만든다.
 * 새 PC에서 두 번 누르면 아래를 차례로 하고, 이미 된 단계는 건너뛴다.
 * 이미 설치된 PC에서 누르면 확인만 하고 편집기를 연다 (고장 났을 때 고치는 용도로도 쓴다).
 *
 *  1. Git · Node.js 확인 (없으면 winget으로 설치)
 *  2. 사이트 폴더 받기 (%USERPROFILE%\yerin-site)
 *  3. 열쇠 파일(keys.json) 넣기 — 실행 파일 안에는 열쇠를 넣지 않는다
 *  4. 게시 기록에 남을 이름·이메일 (이 폴더에만 적는다)
 *  5. GitHub 로그인 (담당자 본인 계정. 편집기는 토큰을 만들지 않는다)
 *  6. 편집기에 필요한 파일 내려받기 (npm ci)
 *  7. 바탕화면 아이콘
 *  8. 편집기 열기
 *
 * 개발용: node editor/setup/setup.cjs [--dir 폴더] [--keys 파일] [--yes] [--no-shortcut] [--no-launch]
 * 단일 실행 파일 안에서는 require로 내장 모듈만 쓸 수 있다. 다른 파일을 불러오지 않는다.
 */
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const APP = 'Yerin 편집기';
const MIN_NODE = [20, 19];
const STEPS = 8;

// ---------- 순수 함수 (test/editor/setup.test.ts) ----------

const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

/**
 * 열쇠 파일 내용을 점검한다. 값은 화면에 보여 주지 않는다.
 * @param {string} text
 * @returns {{ ok: boolean, data: any, problems: string[], hints: string[] }}
 *   ok가 false면 쓸 수 없는 파일. hints는 쓰되 확인이 필요한 것.
 */
function checkKeys(text) {
  /** @type {string[]} */
  const problems = [];
  /** @type {string[]} */
  const hints = [];
  let data = null;
  try {
    data = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  } catch {
    return { ok: false, data: null, problems: ['열쇠 파일 형식(JSON)이 아니에요. 개발자에게 받은 keys.json을 그대로 골라 주세요.'], hints };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data) || (!data.r2 && !data.apply)) {
    return { ok: false, data: null, problems: ['열쇠 파일에 r2·apply 항목이 없어요. 다른 파일을 고른 것 같아요.'], hints };
  }
  const r2 = data.r2;
  if (!r2) hints.push('이미지 저장소 열쇠(r2)가 없어요. 이미지를 올릴 수 없어요.');
  else {
    const s = (/** @type {unknown} */ v) => (typeof v === 'string' ? v.trim() : '');
    if (!HEX32.test(s(r2.accountId))) hints.push('r2.accountId가 32자리 계정 ID 모양이 아니에요 (0~9, a~f 32자). 이대로면 이미지 저장소에 연결하지 못해요.');
    if (!BUCKET.test(s(r2.bucket))) hints.push('r2.bucket이 버킷 이름 모양이 아니에요 (소문자·숫자·하이픈).');
    if (!HEX32.test(s(r2.accessKeyId))) hints.push('r2.accessKeyId는 보통 32자리예요.');
    if (!HEX64.test(s(r2.secretAccessKey))) hints.push('r2.secretAccessKey는 보통 64자리예요.');
  }
  if (!data.apply || typeof data.apply.adminKey !== 'string' || !data.apply.adminKey.trim()) {
    hints.push('신청 목록 열쇠(apply.adminKey)가 없어요. 편집기에서 신청 목록을 볼 수 없어요.');
  }
  return { ok: true, data, problems, hints };
}

/**
 * GitHub가 커밋을 그 계정 것으로 알아보는 비공개 이메일
 * @param {number | null} id
 * @param {string} login
 */
function noreplyEmail(id, login) {
  return id ? `${id}+${login}@users.noreply.github.com` : `${login}@users.noreply.github.com`;
}

/**
 * "https://github.com/a/b.git"이 a/b 저장소인가
 * @param {string} url
 * @param {string} repo
 */
function sameRepo(url, repo) {
  const norm = (/** @type {string} */ s) =>
    s
      .trim()
      .toLowerCase()
      .replace(/^git@github\.com:/, 'github.com/')
      .replace(/^[a-z+]+:\/\/([^@/]+@)?/, '')
      .replace(/\.git$/, '')
      .replace(/\/+$/, '');
  return norm(url) === `github.com/${repo.toLowerCase()}`;
}

/**
 * "v22.11.0" → 20.19 이상인가
 * @param {string} v
 */
function nodeOk(v) {
  const m = /^v?(\d+)\.(\d+)/.exec(String(v).trim());
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  return major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
}

/**
 * git push --dry-run 결과 → 로그인 상태
 * @param {number | null} status
 * @param {string} text stdout + stderr
 * @returns {'ok' | 'auth' | 'denied' | 'offline'}
 */
function pushCheck(status, text) {
  if (status === 0) return 'ok';
  const t = text.toLowerCase();
  // 로그인은 됐고 올릴 내용이 어긋났을 뿐
  if (/\[rejected\]|non-fast-forward|fetch first/.test(t)) return 'ok';
  if (/could not resolve host|failed to connect|timed out|connection (was )?reset|network is unreachable/.test(t)) return 'offline';
  if (/\b403\b|permission to .* denied|write access .* not granted/.test(t)) return 'denied';
  return 'auth';
}

/**
 * 인자 읽기
 * @param {string[]} argv
 */
function parseArgs(argv) {
  const o = { dir: '', keys: '', yes: false, shortcut: true, launch: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dir') o.dir = argv[++i] ?? '';
    else if (a === '--keys') o.keys = argv[++i] ?? '';
    else if (a === '--yes' || a === '-y') o.yes = true;
    else if (a === '--no-shortcut') o.shortcut = false;
    else if (a === '--no-launch') o.launch = false;
  }
  return o;
}

/**
 * 파일 고르기 창(PowerShell)의 출력에서 고른 파일 경로. 고르지 않았으면 ''.
 * PowerShell은 출력이 파이프로 나갈 때 진행 메시지를 CLIXML(#< CLIXML, <Objs …>)로 섞어 보낼 수 있다:
 * 그 줄을 경로로 읽으면 없는 파일을 열게 된다. C:\… 또는 \\서버\… 모양의 줄만 경로로 본다.
 * @param {string} output
 */
function pickedPath(output) {
  const paths = String(output)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^(?:[a-zA-Z]:\\|\\\\)/.test(l));
  return paths.pop() ?? '';
}

module.exports = { checkKeys, noreplyEmail, sameRepo, nodeOk, pushCheck, parseArgs, pickedPath };

// ---------- 설정 ----------

/** @returns {{ repo: string, branch: string, folder: string, version: string }} */
function loadConfig() {
  let raw = '';
  try {
    const sea = require('node:sea');
    if (sea.isSea()) raw = String(sea.getAsset('setup.json', 'utf8'));
  } catch {
    /* 단일 실행 파일이 아니다 */
  }
  if (!raw) {
    // 개발 중: 저장소의 site.config.json
    const site = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'site.config.json'), 'utf8'));
    raw = JSON.stringify({ repo: site.githubRepo, branch: site.branch || 'main', folder: 'yerin-site', version: 'dev' });
  }
  const c = JSON.parse(raw);
  if (typeof c.repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(c.repo)) {
    throw new Stop('설치 도우미에 저장소 정보가 없어요. 개발자에게 새로 만들어 달라고 해 주세요.');
  }
  return { repo: c.repo, branch: c.branch || 'main', folder: c.folder || 'yerin-site', version: c.version || '' };
}

// ---------- 화면 ----------

class Stop extends Error {}

const TTY = Boolean(process.stdout.isTTY);
const paint = (/** @type {string} */ code, /** @type {string} */ s) => (TTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const LOG = path.join(os.tmpdir(), 'yerin-setup.log');

/** @param {string} s */
function logLine(s) {
  try {
    fs.appendFileSync(LOG, `${new Date().toISOString()} ${s.replace(/\x1b\[[0-9;]*m/g, '')}\n`);
  } catch {
    /* 무시 */
  }
}
const say = (s = '') => {
  process.stdout.write(`${s}\n`);
  logLine(s);
};
const ok = (/** @type {string} */ s) => say(`   ${paint('32', '✓')} ${s}`);
const warn = (/** @type {string} */ s) => say(`   ${paint('33', '!')} ${s}`);
const bad = (/** @type {string} */ s) => say(`   ${paint('31', '✗')} ${s}`);
let stepNo = 0;
const step = (/** @type {string} */ s) => {
  stepNo++;
  say();
  say(paint('1', `[${stepNo}/${STEPS}] ${s}`));
};

/** @type {ReturnType<typeof parseArgs>} */
let OPTS = parseArgs([]);
const interactive = () => !OPTS.yes && Boolean(process.stdin.isTTY);

/**
 * @param {string} question
 * @param {string} [def]
 */
async function ask(question, def = '') {
  if (!interactive()) {
    say(`   ${question} → ${def || '(그대로)'}`);
    return def;
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = await new Promise((resolve) => rl.question(`   ${question} `, resolve));
  rl.close();
  logLine(`   ${question} ${a}`);
  return String(a).trim() || def;
}

/** @param {string} question */
async function confirm(question) {
  const a = await ask(`${question} (Enter = 예, n = 아니요)`, 'y');
  return !/^n/i.test(a);
}

// ---------- 실행 ----------

/**
 * @param {string} cmd
 * @param {string[]} args
 * @param {import('node:child_process').SpawnSyncOptions} [opts]
 */
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, ...opts });
  const stdout = String(r.stdout ?? '');
  // out = 사람에게 보여 줄 전체 출력, stdout = 값으로 읽을 출력 (PowerShell 진행 메시지 등은 stderr로 온다)
  return { status: r.error ? null : r.status, out: `${stdout}${r.stderr ?? ''}`.trim(), stdout, error: r.error };
}

/** 묻지 않는 git (로그인 창도 띄우지 않는다). PATH가 바뀔 수 있어 그때그때 만든다 */
const quietEnv = () => ({ ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' });

/** @param {string} url */
function openUrl(url) {
  spawn('cmd', ['/c', 'start', '""', url], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/** 설치 프로그램이 PATH를 바꿔도 이 창에는 바로 반영되지 않는다 */
function refreshPath() {
  const r = run('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    "$ProgressPreference = 'SilentlyContinue'; [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')",
  ]);
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const la = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const known = [path.join(pf, 'Git', 'cmd'), path.join(pf, 'nodejs'), path.join(la, 'Programs', 'Git', 'cmd')].filter((p) => fs.existsSync(p));
  process.env.PATH = [...known, r.status === 0 ? r.stdout.trim() : '', process.env.PATH ?? ''].filter(Boolean).join(path.delimiter);
}

function gitVersion() {
  const r = run('git', ['--version']);
  return r.status === 0 ? r.out : null;
}

/** @returns {{ path: string, version: string } | null} */
function nodeInfo() {
  const r = run('node', ['-p', 'process.execPath + "|" + process.version']);
  if (r.status !== 0) return null;
  const [p, v] = r.stdout.trim().split(/\r?\n/).pop()?.split('|') ?? [];
  return p && v ? { path: p, version: v } : null;
}

/** @param {string} id */
function wingetInstall(id) {
  const r = spawnSync(
    'winget',
    ['install', '--id', id, '-e', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'],
    { stdio: 'inherit' },
  );
  return r.status === 0;
}

// ---------- 단계 ----------

/** @returns {Promise<string>} node.exe 경로 */
async function stepTools() {
  step('필요한 프로그램 확인 (Git · Node.js)');
  refreshPath();
  let git = gitVersion();
  let node = nodeInfo();
  if (git) ok(`Git: ${git.replace(/^git version /, '')}`);
  if (node && nodeOk(node.version)) ok(`Node.js: ${node.version}`);
  else if (node) warn(`Node.js ${node.version}은(는) 너무 오래됐어요. 새 버전이 필요해요.`);

  const need = [];
  if (!git) need.push({ id: 'Git.Git', name: 'Git' });
  if (!node || !nodeOk(node.version)) need.push({ id: 'OpenJS.NodeJS.LTS', name: 'Node.js' });
  if (need.length) {
    const names = need.map((n) => n.name).join(', ');
    if (run('winget', ['--version']).status !== 0) {
      bad(`${names}이(가) 없는데, 이 PC에서는 자동으로 설치할 수 없어요.`);
      say('   브라우저에서 설치 페이지를 열게요. 설치를 마친 뒤 이 설치 도우미를 다시 실행해 주세요.');
      if (!git) openUrl('https://git-scm.com/download/win');
      if (!node || !nodeOk(node.version)) openUrl('https://nodejs.org/ko/download');
      throw new Stop('Git과 Node.js를 설치한 뒤 다시 실행해 주세요.');
    }
    say(`   ${names}을(를) 설치할게요. 몇 분 걸려요. 설치하면 각 프로그램의 사용 약관에 동의하게 돼요.`);
    say('   "이 앱이 디바이스를 변경할 수 있도록 허용하시겠어요?" 창이 뜨면 "예"를 눌러 주세요.');
    if (!(await confirm('설치할까요?'))) throw new Stop('설치를 그만뒀어요.');
    for (const n of need) {
      say(`   ${n.name} 설치 중…`);
      if (!wingetInstall(n.id)) warn(`${n.name} 설치가 끝나지 않았어요. 다시 확인해 볼게요.`);
    }
    refreshPath();
    git = gitVersion();
    node = nodeInfo();
    if (!git) throw new Stop('Git을 찾지 못했어요. PC를 다시 켠 뒤 이 설치 도우미를 다시 실행해 주세요.');
    if (!node || !nodeOk(node.version)) throw new Stop('Node.js를 찾지 못했어요. PC를 다시 켠 뒤 이 설치 도우미를 다시 실행해 주세요.');
    ok(`Git: ${git.replace(/^git version /, '')}`);
    ok(`Node.js: ${node.version}`);
  }
  return node.path;
}

/**
 * @param {{ repo: string, branch: string }} cfg
 * @param {string} dir
 */
async function stepFolder(cfg, dir) {
  step('사이트 폴더 받기');
  const url = `https://github.com/${cfg.repo}.git`;
  if (fs.existsSync(path.join(dir, '.git'))) {
    const r = run('git', ['-C', dir, 'remote', 'get-url', 'origin'], { env: quietEnv() });
    if (r.status !== 0 || !sameRepo(r.out, cfg.repo)) {
      throw new Stop(`${dir} 폴더가 이미 있는데 다른 저장소예요. 개발자에게 알려 주세요.`);
    }
    ok(`이미 받아 두었어요: ${dir}`);
    say('   최신 내용은 편집기를 열 때 받아요.');
    return;
  }
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) {
    throw new Stop(`${dir} 폴더가 이미 있고 다른 파일이 들어 있어요. 그 폴더 이름을 바꾼 뒤 다시 실행해 주세요.`);
  }
  say(`   ${dir} 에 받을게요. 이 폴더는 지우거나 옮기지 마세요.`);
  const r = spawnSync('git', ['clone', '--branch', cfg.branch, url, dir], { stdio: 'inherit', env: { ...process.env, LC_ALL: 'C' } });
  if (r.status !== 0) throw new Stop('사이트 폴더를 받지 못했어요. 인터넷 연결을 확인한 뒤 다시 실행해 주세요.');
  ok('받았어요');
}

/** Windows 파일 고르기 창. 고르지 않으면 '' */
function pickFile() {
  const ps = [
    "$ProgressPreference = 'SilentlyContinue'",
    'Add-Type -AssemblyName System.Windows.Forms',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }',
    '$d = New-Object System.Windows.Forms.OpenFileDialog',
    "$d.Title = '열쇠 파일(keys.json)을 골라 주세요'",
    "$d.Filter = '열쇠 파일 (*.json)|*.json|모든 파일 (*.*)|*.*'",
    "$d.InitialDirectory = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads'",
    "if ($d.ShowDialog($owner) -eq 'OK') { Write-Output $d.FileName }",
  ].join('\n');
  const r = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')]);
  return r.status === 0 ? pickedPath(r.stdout) : '';
}

/** @param {string} dir */
async function stepKeys(dir) {
  step('열쇠 파일 넣기');
  const target = path.join(dir, '.editor', 'keys.json');
  if (fs.existsSync(target)) {
    const c = checkKeys(fs.readFileSync(target, 'utf8'));
    if (c.ok) {
      ok('이미 들어 있어요');
      for (const h of c.hints) warn(h);
      if (!c.hints.length || !(await confirmReplace())) return;
    } else {
      warn('들어 있는 열쇠 파일을 읽을 수 없어요. 새로 골라 주세요.');
    }
  }

  const home = os.homedir();
  const candidates = [
    OPTS.keys,
    path.join(path.dirname(process.execPath), 'keys.json'),
    path.join(home, 'Downloads', 'keys.json'),
    path.join(home, 'Desktop', 'keys.json'),
  ].filter((p) => p && fs.existsSync(p) && path.resolve(p) !== path.resolve(target));

  for (let tries = 0; tries < 3; tries++) {
    let file = '';
    const found = candidates.shift();
    if (found && (OPTS.keys === found || (await confirm(`${found} 을(를) 쓸까요?`)))) file = found;
    if (!file) {
      if (!interactive()) break;
      say('   개발자에게 받은 keys.json을 고르는 창을 열게요.');
      file = pickFile();
    }
    if (!file) break;
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      bad('고른 파일을 열지 못했어요. 다시 골라 주세요.');
      continue;
    }
    const c = checkKeys(text);
    if (!c.ok) {
      for (const p of c.problems) bad(p);
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify(c.data, null, 2)}\n`);
    ok('넣었어요');
    for (const h of c.hints) warn(h);
    say('   고른 원래 파일은 이제 지워도 돼요. 메신저나 메일로 다시 보내지 마세요.');
    return;
  }
  warn('열쇠 파일 없이 넘어가요. 이미지 올리기와 신청 목록이 꺼져 있어요.');
  say('   열쇠 파일을 받으면 이 설치 도우미를 다시 실행해 주세요.');
}

async function confirmReplace() {
  return (await ask('다른 열쇠 파일로 바꿀까요? (y = 바꾸기, Enter = 그대로)', 'n')).toLowerCase().startsWith('y');
}

/** @param {string} login */
async function githubId(login) {
  try {
    const res = await fetch(`https://api.github.com/users/${encodeURIComponent(login)}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'yerin-editor-setup' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const j = /** @type {{ id?: unknown, login?: unknown }} */ (await res.json());
    return typeof j.id === 'number' ? { id: j.id, login: typeof j.login === 'string' ? j.login : login } : null;
  } catch {
    return null;
  }
}

/**
 * @param {{ repo: string }} cfg
 * @param {string} dir
 */
async function stepIdentity(cfg, dir) {
  step('게시 기록에 남을 이름');
  // 이 사이트 폴더에 적은 것만 본다. PC 전체 설정(다른 사람·개인 이메일일 수 있다)은 공개 저장소의 게시 기록에 남기지 않는다
  const get = (/** @type {string} */ k) =>
    run('git', ['-C', dir, 'config', '--local', '--get', k], { env: quietEnv() }).out.split(/\r?\n/)[0] ?? '';
  const name = get('user.name');
  const email = get('user.email');
  if (name && email) {
    ok(`${name} (${email})`);
    return;
  }
  const owner = cfg.repo.split('/')[0] ?? '';
  const gh = await githubId(owner);
  if (!gh) warn('GitHub에서 계정 번호를 받지 못했어요. 게시 기록이 계정에 연결되지 않을 수 있어요.');
  const login = gh?.login ?? owner;
  const chosen = await ask(`게시 기록에 남을 이름 (Enter = ${login})`, login);
  const mail = noreplyEmail(gh?.id ?? null, login);
  run('git', ['-C', dir, 'config', 'user.name', chosen], { env: quietEnv() });
  run('git', ['-C', dir, 'config', 'user.email', mail], { env: quietEnv() });
  ok(`${chosen} (${mail}) — 이 사이트 폴더에만 적었어요`);
}

/**
 * @param {{ repo: string, branch: string }} cfg
 * @param {string} dir
 */
async function stepLogin(cfg, dir) {
  step('GitHub 로그인');
  const owner = cfg.repo.split('/')[0];
  const check = () => {
    const r = run('git', ['-C', dir, 'push', '--dry-run', '--porcelain', 'origin', `HEAD:refs/heads/${cfg.branch}`], {
      env: quietEnv(),
      timeout: 90_000,
    });
    return pushCheck(r.status, r.out);
  };
  for (let tries = 0; tries < 3; tries++) {
    const s = check();
    if (s === 'ok') {
      ok('로그인돼 있어요. 게시할 수 있어요.');
      return;
    }
    if (s === 'offline') {
      warn('인터넷에 연결할 수 없어서 로그인을 확인하지 못했어요. 나중에 편집기 시작 화면에서 확인해요.');
      return;
    }
    if (s === 'denied') {
      bad(`로그인한 GitHub 계정에 이 사이트를 게시할 권한이 없어요. ${owner} 계정으로 로그인해야 해요.`);
      if (!(await confirm('다른 계정으로 다시 로그인할까요?'))) break;
      // 저장된 github.com 로그인을 지운다
      spawnSync('git', ['credential', 'reject'], { input: 'protocol=https\nhost=github.com\n\n', env: quietEnv(), windowsHide: true });
    }
    if (!interactive()) break;
    say(`   GitHub 로그인 창을 열게요. ${owner} 계정으로 로그인해 주세요.`);
    spawnSync('git', ['-C', dir, 'push', '--dry-run', 'origin', `HEAD:refs/heads/${cfg.branch}`], { stdio: 'inherit' });
  }
  warn('GitHub 로그인을 마치지 못했어요. 편집기 시작 화면의 "GitHub 로그인"으로 다시 할 수 있어요.');
}

/** @param {string} file */
function sha1(file) {
  try {
    return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return '';
  }
}

/**
 * @param {string} dir
 * @param {string} nodePath
 */
async function stepInstall(dir, nodePath) {
  step('편집기에 필요한 파일 내려받기');
  const hash = sha1(path.join(dir, 'package-lock.json'));
  const hashFile = path.join(dir, '.editor', 'lock-hash');
  const old = fs.existsSync(hashFile) ? fs.readFileSync(hashFile, 'utf8').trim() : '';
  if (fs.existsSync(path.join(dir, 'node_modules')) && hash && hash === old) {
    ok('이미 준비돼 있어요');
    return;
  }
  say('   몇 분 걸려요. 창을 닫지 말고 기다려 주세요.');
  const nodeDir = path.dirname(nodePath);
  const npm = path.join(nodeDir, 'npm.cmd');
  // .cmd는 셸로만 실행할 수 있다. 경로에 빈칸이 있어 따옴표로 감싼다
  const r = spawnSync(`"${npm}" ci --no-audit --no-fund`, {
    cwd: dir,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, PATH: `${nodeDir}${path.delimiter}${process.env.PATH ?? ''}` },
  });
  if (r.status !== 0) {
    throw new Stop('필요한 파일을 내려받지 못했어요. 인터넷 연결을 확인하고, 편집기가 켜져 있으면 끈 뒤 다시 실행해 주세요.');
  }
  fs.mkdirSync(path.dirname(hashFile), { recursive: true });
  fs.writeFileSync(hashFile, `${hash}\n`);
  ok('받았어요');
}

/**
 * @param {string} dir
 * @param {string} nodePath
 */
function stepShortcut(dir, nodePath) {
  step('바탕화면 아이콘');
  if (!OPTS.shortcut) {
    say('   건너뛰어요 (--no-shortcut)');
    return;
  }
  const r = run(nodePath, [path.join(dir, 'editor', 'make-shortcut.mjs')], { cwd: dir });
  if (r.status !== 0) {
    warn(`아이콘을 만들지 못했어요: ${r.out.split(/\r?\n/).pop() ?? ''}`);
    return;
  }
  ok(`바탕화면에 '${APP}' 아이콘을 만들었어요`);
}

/**
 * @param {string} dir
 * @param {string} nodePath
 */
function stepLaunch(dir, nodePath) {
  step('편집기 열기');
  if (!OPTS.launch) {
    say('   건너뛰어요 (--no-launch)');
    return;
  }
  spawn(nodePath, [path.join(dir, 'editor', 'launch.mjs')], { cwd: dir, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  ok('편집기를 여는 중이에요. 잠시 뒤 브라우저가 열려요.');
}

async function main() {
  OPTS = parseArgs(process.argv.slice(1));
  process.title = `${APP} 설치`;
  const cfg = loadConfig();
  say(paint('1', `${APP} 설치 도우미${cfg.version ? ` (${cfg.version})` : ''}`));
  say(`사이트: github.com/${cfg.repo}`);
  if (process.platform !== 'win32') throw new Stop('이 설치 도우미는 Windows용이에요.');

  const dir = path.resolve(OPTS.dir || process.env.YERIN_SETUP_DIR || path.join(os.homedir(), cfg.folder));
  const nodePath = await stepTools();
  await stepFolder(cfg, dir);
  await stepKeys(dir);
  await stepIdentity(cfg, dir);
  await stepLogin(cfg, dir);
  await stepInstall(dir, nodePath);
  stepShortcut(dir, nodePath);
  stepLaunch(dir, nodePath);

  say();
  say(paint('32', '설치를 마쳤어요.'));
  say(`다음부터는 바탕화면의 '${APP}'를 두 번 누르면 돼요. 새 버전은 편집기를 열 때 저절로 받아요.`);
}

if (require.main === module) {
  main()
    .catch((e) => {
      say();
      bad(e instanceof Stop ? e.message : `알 수 없는 문제가 생겼어요: ${e?.message ?? e}`);
      if (!(e instanceof Stop)) logLine(String(e?.stack ?? e));
      say(`이 창을 사진으로 찍어 개발자에게 보내 주세요. (기록: ${LOG})`);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (interactive()) await ask('창을 닫으려면 Enter를 누르세요.');
    });
}
