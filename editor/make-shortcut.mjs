#!/usr/bin/env node
// @ts-check
/**
 * 바탕화면에 "Yerin 편집기" 바로가기를 만든다 (의존성 없는 순수 Node).
 * - Windows: .editor/start.vbs(창 없이 node editor/launch.mjs) + 바탕화면\Yerin 편집기.lnk
 * - macOS:   ~/Desktop/Yerin 편집기.app (osacompile)
 * node 경로는 지금 실행 중인 node(process.execPath)를 그대로 적는다.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDITOR_DIR = path.join(ROOT, '.editor');
const NAME = 'Yerin 편집기';
const NODE = process.execPath;

function windows() {
  fs.mkdirSync(EDITOR_DIR, { recursive: true });
  const vbsPath = path.join(EDITOR_DIR, 'start.vbs');
  const launch = path.join(ROOT, 'editor', 'launch.mjs');
  const q = (s) => s.replace(/"/g, '""'); // VBScript 문자열 안의 " 는 ""
  const vbs = [
    "' Yerin 편집기를 창 없이 켠다 (editor/make-shortcut.mjs가 만든 파일)",
    'Set sh = CreateObject("WScript.Shell")',
    `sh.CurrentDirectory = "${q(ROOT)}"`,
    `sh.Run """${q(NODE)}"" ""${q(launch)}""", 0, False`,
    '',
  ].join('\r\n');
  // 한글 경로도 되도록 UTF-16LE(BOM)로 쓴다 (WSH가 읽을 수 있는 유니코드 형식)
  fs.writeFileSync(vbsPath, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(vbs, 'utf16le')]));

  // 값은 환경 변수로 넘겨 따옴표 문제를 피한다. 바탕화면이 OneDrive로 옮겨졌어도 GetFolderPath가 실제 위치를 준다.
  const ps = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    "$desktop = [Environment]::GetFolderPath('Desktop')",
    '$lnk = Join-Path $desktop ($env:YERIN_NAME + \'.lnk\')',
    '$ws = New-Object -ComObject WScript.Shell',
    '$s = $ws.CreateShortcut($lnk)',
    "$s.TargetPath = Join-Path $env:SystemRoot 'System32\\wscript.exe'",
    "$s.Arguments = '\"' + $env:YERIN_VBS + '\"'",
    '$s.WorkingDirectory = $env:YERIN_ROOT',
    '$s.Description = $env:YERIN_NAME',
    '$s.Save()',
    'Write-Output $lnk',
  ].join('\n');
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
    {
      env: { ...process.env, YERIN_NAME: NAME, YERIN_VBS: vbsPath, YERIN_ROOT: ROOT },
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  ).trim();
  return out.split(/\r?\n/).pop() || `${NAME}.lnk`;
}

function mac() {
  const app = path.join(os.homedir(), 'Desktop', `${NAME}.app`);
  // AppleScript 문자열: \ 와 " 를 이스케이프. 셸에는 quoted form of 로 넘긴다.
  const as = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const script =
    `do shell script "cd " & quoted form of ${as(ROOT)} & " && " & quoted form of ${as(NODE)} & ` +
    `" editor/launch.mjs > /dev/null 2>&1 &"`;
  fs.rmSync(app, { recursive: true, force: true });
  execFileSync('osacompile', ['-o', app, '-e', script], { stdio: ['ignore', 'ignore', 'inherit'] });
  return app;
}

try {
  if (process.platform === 'win32') {
    const where = windows();
    console.log(`바탕화면에 '${NAME}' 바로가기를 만들었어요. 두 번 누르면 편집기가 열려요.\n(${where})`);
  } else if (process.platform === 'darwin') {
    const where = mac();
    console.log(`바탕화면에 '${NAME}' 앱을 만들었어요. 두 번 누르면 편집기가 열려요.\n(${where})`);
  } else {
    console.log('바로가기 만들기는 Windows와 macOS에서만 돼요. 이 PC에서는 터미널에서 npm run editor 로 여세요.');
  }
} catch (e) {
  console.error(`바로가기를 만들지 못했어요: ${/** @type {Error} */ (e).message}`);
  process.exitCode = 1;
}
