/** sync-core.mjs 타입 */

export interface GitResult {
  /** 종료 코드 (실행 못 하면 -1) */
  code: number;
  stdout: string;
  stdoutBuf: Buffer;
  stderr: string;
  /** git이 설치되어 있지 않음 */
  notFound: boolean;
  /** 제한 시간을 넘겨 멈춤 */
  timedOut: boolean;
}

export interface GitRunOptions {
  timeout?: number;
  input?: string | Buffer;
  env?: Record<string, string>;
}

export type GitErrorCode = 'E_NO_GIT' | 'E_NOT_REPO' | 'E_AUTH' | 'E_DENIED' | 'E_OFFLINE' | 'E_CONFLICT';

export interface SyncResult {
  ok: boolean;
  code?: string;
  message: string;
  detail?: string;
  /** 겹친 파일 (저장소 기준 경로) */
  conflicts?: string[];
  /** 권한 없음(E_DENIED)일 때 로그인돼 있던 계정 */
  account?: string;
}

export const SYNC_MESSAGES: {
  ok: string;
  E_NO_GIT: string;
  E_NOT_REPO: string;
  E_OFFLINE: string;
  E_AUTH: string;
  E_DENIED: string;
  E_CONFLICT: string;
  E_CONFLICT_KEPT: string;
  E_SYNC: string;
};

export function gitEnv(extra?: Record<string, string>): NodeJS.ProcessEnv;
export function runGit(cwd: string, args: string[], opts?: GitRunOptions): Promise<GitResult>;
export function maskSecrets(text: string): string;
export function gitDetail(r: GitResult | string, lines?: number): string;
export function classifyGitError(r: GitResult): GitErrorCode | null;
export function deniedAccount(r: GitResult | string): string;
export function remoteOwner(root: string): Promise<string>;
export function deniedMessage(account?: string, owner?: string): string;
export function githubAccounts(root: string): Promise<string[]>;
export function parseGithubAccounts(r: GitResult): string[];
export function readKept(root: string): Record<string, string>;
export function writeKept(root: string, files: Record<string, string>): void;
export function pinWorkingAccount(root: string, branch: string, accounts?: string[]): Promise<string>;
export function isLoginProblem(code: string | null | undefined): boolean;
export function checkRepo(root: string): Promise<SyncResult | null>;
export function rebaseInProgress(root: string): Promise<boolean>;
export function unmergedPaths(root: string): Promise<string[]>;
export function keepLocalVersions(root: string, paths: string[]): Promise<void>;
export function cleanupStaleState(root: string): Promise<void>;
export function syncRepo(root: string, opts?: { branch?: string }): Promise<SyncResult>;
