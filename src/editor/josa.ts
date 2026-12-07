/** 받침에 맞는 조사 붙이기. josa('게시글', '을', '를') → '게시글을'. 한글·숫자가 아니면 '을(를)'처럼 둘 다 쓴다. */
const DIGIT_BATCHIM = [true, true, false, true, false, false, true, true, true, false]; // 영일이삼사오육칠팔구

export function josa(word: string, withBatchim: string, without: string): string {
  const w = word.replace(/['"’”)\]\s.]+$/, '');
  const ch = w.charAt(w.length - 1);
  const code = ch.charCodeAt(0) - 0xac00;
  let has: boolean | null = null;
  if (code >= 0 && code <= 11171) has = code % 28 !== 0;
  else if (/[0-9]/.test(ch)) has = DIGIT_BATCHIM[Number(ch)];
  if (has === null) return `${word}${withBatchim}(${without})`;
  return word + (has ? withBatchim : without);
}
