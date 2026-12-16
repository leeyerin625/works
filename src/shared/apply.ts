/** 패키지 신청서 작성란: 기본값, 읽을 때 정리, 답을 '요청 사항' 글 하나로 묶기 (방문자 화면·편집기·읽기 변환이 함께 쓴다) */
import type { ApplyFormConfig, ApplyQuestion, ApplyQuestionType } from './types';

/** 신청 서버(worker/src/validate.ts)가 받는 '요청 사항' 최대 글자 수 */
export const APPLY_MESSAGE_MAX = 3000;
/** 한 줄 칸 최대 글자 수 */
export const APPLY_SHORT_MAX = 200;
/** 질문 칸 최대 개수 */
export const APPLY_MAX_QUESTIONS = 12;
/** 고르기 칸 보기 최대 개수 */
export const APPLY_MAX_OPTIONS = 12;

export const APPLY_TITLE = '패키지 신청하기';
export const APPLY_INTRO = '연락처를 남겨주시면 담당자가 확인 후 연락드려요.';

export const APPLY_TYPE_LABEL: Record<ApplyQuestionType, string> = {
  short: '한 줄',
  long: '여러 줄',
  choice: '하나 고르기',
  multi: '여러 개 고르기',
};

const TYPES = Object.keys(APPLY_TYPE_LABEL) as ApplyQuestionType[];

/**
 * 기본 작성란 (형식 5까지의 신청서와 같은 칸).
 * id를 고정해 두어, 읽을 때마다 새 id가 생겨 '바뀐 곳'으로 잡히는 일이 없게 한다.
 */
export function defaultApplyForm(): ApplyFormConfig {
  return {
    title: APPLY_TITLE,
    intro: APPLY_INTRO,
    questions: [
      { id: 'aq_discord', label: '디스코드 ID', type: 'short', required: false, placeholder: 'discord_id', options: [] },
      {
        id: 'aq_message',
        label: '요청 사항',
        type: 'long',
        required: true,
        placeholder: '원하는 컨셉, 희망 일정, 참고 자료 링크 등을 자유롭게 적어주세요.',
        options: [],
      },
    ],
  };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));

/** 파일에서 읽은 작성란 정리. 없으면 기본 작성란 */
export function cleanApplyForm(raw: unknown): ApplyFormConfig {
  if (raw == null || typeof raw !== 'object') return defaultApplyForm();
  const r = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const questions: ApplyQuestion[] = (Array.isArray(r.questions) ? r.questions : [])
    .filter((q): q is Record<string, unknown> => !!q && typeof q === 'object')
    .map((q, i) => {
      let id = str(q.id) || `aq_${i}`;
      while (seen.has(id)) id = `${id}_`;
      seen.add(id);
      const type = TYPES.includes(q.type as ApplyQuestionType) ? (q.type as ApplyQuestionType) : 'short';
      return {
        id,
        label: str(q.label),
        type,
        required: q.required === true,
        placeholder: str(q.placeholder),
        options: [...new Set((Array.isArray(q.options) ? q.options : []).map((o) => str(o).trim()).filter(Boolean))].slice(0, APPLY_MAX_OPTIONS),
      };
    })
    .slice(0, APPLY_MAX_QUESTIONS);
  return { title: str(r.title), intro: str(r.intro), questions };
}

/** 고르기 칸인지 */
export function isChoice(q: ApplyQuestion): boolean {
  return q.type === 'choice' || q.type === 'multi';
}

/** 방문자 화면에 보일 질문: 이름이 비었거나, 고르기 칸인데 보기가 없는 칸은 뺀다 */
export function visibleQuestions(form: ApplyFormConfig): ApplyQuestion[] {
  return form.questions.filter((q) => q.label.trim() !== '' && (!isChoice(q) || q.options.length > 0));
}

/** 답: 글 칸은 글자, 고르기 칸은 고른 보기들 */
export type ApplyAnswers = Record<string, string | string[]>;

export function answerText(q: ApplyQuestion, a: string | string[] | undefined): string {
  if (Array.isArray(a)) return a.filter((x) => q.options.includes(x)).join(', ');
  return (a ?? '').trim();
}

/** 필수 칸 중 비어 있는 칸의 id */
export function missingAnswers(form: ApplyFormConfig, answers: ApplyAnswers): string[] {
  return visibleQuestions(form)
    .filter((q) => q.required && !answerText(q, answers[q.id]))
    .map((q) => q.id);
}

/**
 * 답을 신청 서버의 '요청 사항' 글 하나로 묶는다. 빈 답은 뺀다.
 *   [디스코드 ID]
 *   yerin
 *
 *   [요청 사항]
 *   …
 * 신청 서버는 요청 사항이 비면 받지 않으므로, 적은 것이 없으면 '(적은 내용 없음)'.
 */
export function composeMessage(form: ApplyFormConfig, answers: ApplyAnswers): string {
  const parts = visibleQuestions(form)
    .map((q) => ({ q, a: answerText(q, answers[q.id]) }))
    .filter((x) => x.a)
    .map(({ q, a }) => `[${q.label.trim()}]\n${a}`);
  return parts.length ? parts.join('\n\n') : '(적은 내용 없음)';
}
