/**
 * 실패 코드 → 담당자에게 보여 줄 쉬운 한국어 안내.
 * (개발 용어 대신 게시·최신 내용 받기 같은 말을 쓴다.)
 */
import { SYNC_MESSAGES } from './sync-core.mjs';

export const MESSAGES: Record<string, string> = {
  E_FORBIDDEN: '이 PC의 편집 화면에서만 쓸 수 있어요.',
  E_NOT_FOUND: '찾을 수 없어요.',
  E_BAD_REQUEST: '요청 내용이 올바르지 않아요. 화면을 새로 고친 뒤 다시 시도해 주세요.',
  E_BAD_PATH: '파일 이름이 올바르지 않아요.',
  E_INTERNAL: '알 수 없는 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.',
  E_BUSY: '다른 작업을 마무리하는 중이에요. 잠시 뒤 다시 시도해 주세요.',
  E_BUSY_RESTART: '게시하거나 이미지를 올리는 중이라 지금은 새 버전으로 바꾸지 않았어요. 끝난 뒤 다시 눌러 주세요.',
  E_RESTART_LATER: '열려 있는 창이 있어서 새 버전으로 바꾸지 않았어요. 창을 닫은 뒤 "지금 바꾸기"를 눌러 주세요.',
  E_RESTART_OFF: '이 편집기는 스스로 다시 켤 수 없어요. 편집기를 껐다가 다시 열어 주세요.',
  E_RESTARTING: '편집기를 새 버전으로 바꾸는 중이에요. 잠시 뒤 다시 시도해 주세요.',

  E_CONFLICT_FILE: '다른 창이나 다른 PC에서 먼저 바뀐 내용이 있어요. 새로 불러온 뒤 다시 저장해 주세요.',
  E_WRITE: '파일을 저장하지 못했어요. 다시 시도해 주세요.',

  E_NO_GIT: SYNC_MESSAGES.E_NO_GIT,
  E_NOT_REPO: SYNC_MESSAGES.E_NOT_REPO,
  E_OFFLINE: '인터넷에 연결할 수 없어요. 연결을 확인한 뒤 다시 시도해 주세요.',
  E_AUTH: SYNC_MESSAGES.E_AUTH,
  E_DENIED: SYNC_MESSAGES.E_DENIED,
  E_CONFLICT: SYNC_MESSAGES.E_CONFLICT,
  E_SYNC: SYNC_MESSAGES.E_SYNC,

  E_SECRET: '게시할 내용에 비밀 열쇠가 섞여 있어서 게시를 멈췄어요. 개발자에게 알려 주세요.',
  E_GIT_IDENTITY: '이 PC에 게시하는 사람의 이름과 이메일이 설정되어 있지 않아요. 개발자에게 알려 주세요.',
  E_MERGE:
    '다른 곳에서 먼저 게시한 내용과 겹치는 파일이 있어서 게시하지 못했어요. 이 PC의 수정은 그대로 남아 있어요. 개발자에게 알려 주세요.',
  E_KEPT:
    "다른 PC에서 게시한 수정이 빠진 채로 남은 곳이 있어서 게시를 멈췄어요. 그대로 게시하면 다른 PC에서 게시한 수정이 사이트에서 사라져요. 먼저 '최신 게시 받기'를 눌러 주세요.",
  E_PUSH: '게시하지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  E_PUBLISH: '게시를 준비하다가 문제가 생겼어요. 개발자에게 알려 주세요.',
  E_NO_HISTORY: '아직 게시한 기록이 없어서 되돌릴 수 없어요.',
  E_RESTORE: '되돌리지 못했어요. 다시 시도해 주세요.',

  E_MEDIA_KEYS: '이미지 저장소 열쇠가 없어요. 개발자에게 알려 주세요.',
  E_MEDIA_KEYS_WRONG: '이미지 저장소 열쇠가 맞지 않아요. 개발자에게 알려 주세요.',
  E_MEDIA_UNREACHABLE: '이미지 저장소에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.',
  E_TOO_BIG: '파일이 너무 커요.',
  E_BAD_IMAGE: '이미지를 열 수 없어요. JPG·PNG·WebP 파일로 다시 올려 주세요.',
  E_UPLOAD: '파일을 올리지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.',

  E_APPLY_NOT_SET: '신청 목록이 아직 연결되지 않았어요. 개발자에게 알려 주세요.',
  E_APPLY_UNREACHABLE: '신청 목록에 연결하지 못했어요. 편집은 그대로 할 수 있어요.',
  E_APPLY_AUTH: '신청 목록 열쇠가 맞지 않아요. 개발자에게 알려 주세요.',
  E_REVIEWS_NOT_DEPLOYED: 'Worker를 새로 배포해야 후기를 받을 수 있어요',
  E_REVIEW_IMAGE: '후기 사진을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.',

  E_BAD_URL: '열 수 없는 주소예요.',
};

export function messageFor(code: string): string {
  return MESSAGES[code] ?? MESSAGES.E_INTERNAL;
}
