/** 설치 도우미(editor/setup/setup.cjs)의 판단 함수 */
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

interface SetupLib {
  checkKeys(text: string): { ok: boolean; data: any; problems: string[]; hints: string[] };
  noreplyEmail(id: number | null, login: string): string;
  sameRepo(url: string, repo: string): boolean;
  nodeOk(v: string): boolean;
  pushCheck(status: number | null, text: string): 'ok' | 'auth' | 'denied' | 'offline';
  parseArgs(argv: string[]): { dir: string; keys: string; yes: boolean; shortcut: boolean; launch: boolean };
  pickedPath(output: string): string;
}

const lib = createRequire(import.meta.url)('../../editor/setup/setup.cjs') as SetupLib;

const GOOD = {
  r2: { accountId: '0123456789abcdef0123456789abcdef', accessKeyId: 'abcdef0123456789abcdef0123456789', secretAccessKey: 'a'.repeat(64), bucket: 'yerin-media' },
  apply: { adminKey: 'k'.repeat(43) },
};

describe('checkKeys (열쇠 파일 점검)', () => {
  it('바른 파일은 힌트 없이 통과한다. 메모장이 붙인 BOM도 읽는다', () => {
    const c = lib.checkKeys('\uFEFF' + JSON.stringify(GOOD));
    expect(c.ok).toBe(true);
    expect(c.hints).toEqual([]);
    expect(c.data.r2.bucket).toBe('yerin-media');
  });
  it('JSON이 아니거나 r2·apply가 없으면 쓸 수 없다', () => {
    expect(lib.checkKeys('hello').ok).toBe(false);
    expect(lib.checkKeys('{"a":1}').ok).toBe(false);
    expect(lib.checkKeys('[]').ok).toBe(false);
  });
  it('계정 ID 자리에 다른 값(44자 등)이 들어가면 알려 주고, 값은 보여 주지 않는다', () => {
    const wrong = '2ZVA8YP5jAZrCiTPzhoVoKWmEeTyAfU98K8mfbL7rCNx';
    const c = lib.checkKeys(JSON.stringify({ ...GOOD, r2: { ...GOOD.r2, accountId: wrong } }));
    expect(c.ok).toBe(true);
    expect(c.hints.join('\n')).toMatch(/accountId/);
    expect(c.hints.join('\n')).not.toContain(wrong);
  });
  it('r2나 adminKey가 빠지면 무엇이 꺼지는지 알려 준다', () => {
    expect(lib.checkKeys(JSON.stringify({ apply: GOOD.apply })).hints.join('\n')).toMatch(/이미지/);
    expect(lib.checkKeys(JSON.stringify({ r2: GOOD.r2 })).hints.join('\n')).toMatch(/신청 목록/);
  });
});

describe('pickedPath (파일 고르기 창의 출력)', () => {
  // 실제로 본 출력: 고른 경로 뒤에 PowerShell 진행 메시지(CLIXML)가 붙어 와서, 그 줄을 파일 이름으로 열다 ENOENT가 났다
  const CLIXML =
    '#< CLIXML\r\n<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04"><Obj S="progress" RefId="0"><TN RefId="0"><T>System.Management.Automation.PSCustomObject</T></TN><MS><I64 N="SourceId">1</I64></MS></Obj></Objs>';
  it('고른 경로 뒤에 진행 메시지가 붙어도 경로만 돌려준다', () => {
    expect(lib.pickedPath(`C:\\Users\\me\\Downloads\\keys.json\r\n${CLIXML}`)).toBe('C:\\Users\\me\\Downloads\\keys.json');
  });
  it('고르지 않았으면(진행 메시지만 오면) 빈 값', () => {
    expect(lib.pickedPath(CLIXML)).toBe('');
    expect(lib.pickedPath('')).toBe('');
  });
  it('절대 경로가 아닌 줄은 경로로 보지 않는다', () => {
    expect(lib.pickedPath('keys.json')).toBe('');
    expect(lib.pickedPath('\\\\server\\share\\keys.json\r\n')).toBe('\\\\server\\share\\keys.json');
  });
});

describe('그 밖의 판단', () => {
  it('noreplyEmail: 계정 번호가 있으면 번호+이름 형식', () => {
    expect(lib.noreplyEmail(123, 'leeyerin625')).toBe('123+leeyerin625@users.noreply.github.com');
    expect(lib.noreplyEmail(null, 'a')).toBe('a@users.noreply.github.com');
  });
  it('sameRepo: https·ssh·.git·대소문자 차이는 같은 저장소로 본다', () => {
    expect(lib.sameRepo('https://github.com/LeeYerin625/works.git', 'leeyerin625/works')).toBe(true);
    expect(lib.sameRepo('git@github.com:leeyerin625/works.git', 'leeyerin625/works')).toBe(true);
    expect(lib.sameRepo('https://user@github.com/leeyerin625/works/', 'leeyerin625/works')).toBe(true);
    expect(lib.sameRepo('https://github.com/someone/works.git', 'leeyerin625/works')).toBe(false);
  });
  it('nodeOk: 20.19 이상', () => {
    expect(lib.nodeOk('v20.19.0')).toBe(true);
    expect(lib.nodeOk('v24.1.0')).toBe(true);
    expect(lib.nodeOk('v20.18.3')).toBe(false);
    expect(lib.nodeOk('v18.20.0')).toBe(false);
    expect(lib.nodeOk('')).toBe(false);
  });
  it('pushCheck: git push --dry-run 결과로 로그인 상태를 가른다', () => {
    expect(lib.pushCheck(0, 'Everything up-to-date')).toBe('ok');
    expect(lib.pushCheck(1, ' ! [rejected]        HEAD -> main (fetch first)')).toBe('ok');
    expect(lib.pushCheck(128, 'fatal: could not read Username for \'https://github.com\': terminal prompts disabled')).toBe('auth');
    expect(lib.pushCheck(128, 'remote: Permission to a/b.git denied to someone.\nfatal: ... returned error: 403')).toBe('denied');
    expect(lib.pushCheck(128, "fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com")).toBe('offline');
  });
  it('parseArgs', () => {
    expect(lib.parseArgs(['C:\\x.exe', '--dir', 'D:\\s', '--keys', 'k.json', '--yes', '--no-launch'])).toEqual({
      dir: 'D:\\s',
      keys: 'k.json',
      yes: true,
      shortcut: true,
      launch: false,
    });
  });
});
