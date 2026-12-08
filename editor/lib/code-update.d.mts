/** code-update.mjs 타입 */

export function isCodePath(p: string): boolean;
export function headRev(root: string): Promise<string>;
export function codeChangesBetween(root: string, from: string, to: string): Promise<string[] | null>;
export function mergeChanges(lists: (string[] | null)[]): string[] | null;
