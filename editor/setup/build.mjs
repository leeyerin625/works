#!/usr/bin/env node
// @ts-check
/**
 * 설치 도우미 실행 파일 만들기: npm run editor:setup-exe → dist-setup/Yerin 편집기 설치.exe
 *
 * Node 단일 실행 파일(SEA): 지금 이 node.exe를 복사하고 setup.cjs와 setup.json을 넣는다.
 * - Windows에서 만들어야 Windows용이 나온다 (이 PC의 node.exe를 쓴다).
 * - setup.json에는 공개 정보만 넣는다 (저장소 이름·브랜치·버전). 열쇠는 넣지 않는다.
 * - 서명하지 않은 파일이라 처음 실행할 때 Windows가 "PC를 보호했습니다"를 띄운다 (추가 정보 → 실행).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postject from 'postject';

/**
 * node.exe의 Authenticode 서명을 떼어 낸다. 내용을 넣으면 서명이 어차피 깨지고,
 * 깨진 서명은 서명이 없는 것보다 백신이 더 의심한다. (signtool remove /s 와 같은 일)
 * PE 헤더의 보안 디렉터리 항목을 0으로 하고, 파일 끝의 인증서 표를 잘라 낸다.
 * @param {Buffer} buf
 */
function stripSignature(buf) {
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('node.exe가 PE 파일이 아니에요');
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  const dirs = opt + (magic === 0x20b ? 112 : 96);
  const entry = dirs + 4 * 8; // IMAGE_DIRECTORY_ENTRY_SECURITY
  const at = buf.readUInt32LE(entry);
  const size = buf.readUInt32LE(entry + 4);
  if (!at || !size) return buf;
  const out = Buffer.from(buf);
  out.writeUInt32LE(0, entry);
  out.writeUInt32LE(0, entry + 4);
  return at + size >= buf.length - 8 ? out.subarray(0, at) : out;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = path.join(ROOT, 'dist-setup');
const EXE = path.join(OUT_DIR, 'Yerin 편집기 설치.exe');
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

if (process.platform !== 'win32') {
  console.error('Windows에서 실행해 주세요. 이 PC의 node.exe로 Windows용 실행 파일을 만들어요.');
  process.exit(1);
}

const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
const repo = String(site.githubRepo ?? '').trim();
if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
  console.error('site.config.json의 githubRepo(사용자/저장소)를 먼저 채워 주세요.');
  process.exit(1);
}
let version = 'dev';
try {
  version = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
} catch {
  /* git 없음 */
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
const setupJson = path.join(OUT_DIR, 'setup.json');
fs.writeFileSync(setupJson, `${JSON.stringify({ repo, branch: site.branch || 'main', folder: 'yerin-site', version }, null, 2)}\n`);

const blob = path.join(OUT_DIR, 'sea-prep.blob');
const seaConfig = path.join(OUT_DIR, 'sea-config.json');
fs.writeFileSync(
  seaConfig,
  JSON.stringify(
    {
      main: path.join(ROOT, 'editor', 'setup', 'setup.cjs'),
      output: blob,
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
      assets: { 'setup.json': setupJson },
    },
    null,
    2,
  ),
);
execFileSync(process.execPath, ['--experimental-sea-config', seaConfig], { stdio: 'inherit' });

fs.writeFileSync(EXE, stripSignature(fs.readFileSync(process.execPath)));
await postject.inject(EXE, 'NODE_SEA_BLOB', fs.readFileSync(blob), { sentinelFuse: FUSE });

for (const f of [blob, seaConfig, setupJson]) fs.rmSync(f, { force: true });
const mb = (fs.statSync(EXE).size / 1024 / 1024).toFixed(0);
console.log(`\n만들었어요: ${EXE} (${mb}MB, Node ${process.version}, 저장소 ${repo}, 버전 ${version})`);
console.log('이 파일 하나만 담당자에게 주면 돼요. 열쇠 파일(keys.json)은 따로, 안전한 방법으로 전해 주세요.');
