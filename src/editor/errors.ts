/** 오류 코드 → 담당자가 읽을 안내 (E19). 개발자 말(커밋·푸시·브랜치)은 쓰지 않는다. */

export type GuideAction = 'login' | 'retry' | 'continue' | 'report';

export interface Guide {
  title: string;
  body: string;
  actions: GuideAction[];
  /** 로그인 버튼 글자 (기본: GitHub 로그인) */
  loginLabel?: string;
  /** 서버가 보낸 안내(계정 이름 등이 들어 있음)를 본문 앞에 쓴다 */
  useMessage?: boolean;
}

const G: Record<string, Guide> = {
  E_EDITOR_DOWN: {
    title: '편집기 프로그램이 꺼져 있어요',
    body: '바탕화면의 "Yerin 편집기"를 다시 두 번 눌러 주세요. 고친 내용은 PC에 그대로 있어요.',
    actions: ['retry'],
  },
  E_NO_GIT: {
    title: 'Git이 설치되어 있지 않아요',
    body: '사이트 내용을 주고받는 프로그램(Git)이 이 PC에 없어요. 개발자에게 설치를 부탁해 주세요.',
    actions: ['report', 'continue'],
  },
  E_NOT_REPO: {
    title: '사이트 폴더를 찾지 못했어요',
    body: '편집기가 사이트 폴더 밖에서 열렸어요. 개발자에게 이 화면을 보내 주세요.',
    actions: ['report'],
  },
  E_OFFLINE: {
    title: '인터넷에 연결되어 있지 않아요',
    body: '인터넷 연결을 확인한 뒤 다시 시도해 주세요. 고친 내용은 PC에 그대로 있어요.',
    actions: ['retry', 'continue'],
  },
  E_AUTH: {
    title: 'GitHub에 로그인해 주세요',
    body: '아래 버튼을 누르면 브라우저에서 GitHub 로그인이 열려요. 로그인한 뒤 "다시 시도"를 눌러 주세요.',
    actions: ['login', 'retry', 'continue'],
  },
  E_DENIED: {
    title: '다른 GitHub 계정으로 로그인해 주세요',
    body: '로그인 창이 열리면 브라우저에 그 계정으로 로그인돼 있는지 먼저 확인해 주세요. 다른 계정으로 로그인돼 있으면 github.com에서 로그아웃한 뒤 다시 눌러 주세요.',
    actions: ['login', 'retry', 'continue'],
    loginLabel: '다른 계정으로 로그인',
    useMessage: true,
  },
  E_CONFLICT: {
    title: '최신 내용을 합치지 못했어요',
    body: "다른 PC에서 게시한 내용과 이 PC에서 게시 안 한 수정이 같은 곳을 고쳤어요. 편집 화면 위쪽 막대의 '최신 게시 받기'를 누르면 다른 PC에서 게시한 내용으로 바꿀 수 있어요. 그래도 안 되면 개발자에게 이 화면을 보내 주세요.",
    actions: ['report', 'continue'],
  },
  E_KEPT: {
    title: '다른 PC의 게시와 겹친 곳이 있어요',
    body: "다른 PC에서 게시한 수정이 빠진 채로 남은 곳이 있어서 게시를 멈췄어요. 그대로 게시하면 다른 PC에서 게시한 수정이 사이트에서 사라져요. 편집 화면 위쪽 막대의 '최신 게시 받기'를 눌러 다른 PC의 내용을 받은 뒤 다시 고쳐 주세요.",
    actions: ['continue'],
  },
  E_MERGE: {
    title: '같은 곳을 다른 곳에서도 고쳤어요',
    body: '다른 PC나 개발자가 같은 파일을 고쳐서 자동으로 합칠 수 없어요. 고친 내용은 PC에 그대로 있어요. 개발자에게 이 화면을 보내 주세요.',
    actions: ['report', 'retry'],
  },
  E_PUSH: {
    title: '사이트에 올리지 못했어요',
    body: '잠시 뒤 다시 시도해 주세요. 계속 안 되면 개발자에게 이 화면을 보내 주세요.',
    actions: ['retry', 'report'],
  },
  E_GIT_IDENTITY: {
    title: '이 PC의 이름 설정이 비어 있어요',
    body: '올린 사람 이름을 남기는 설정이 필요해요. 개발자에게 설치 안내의 "이름 설정" 단계를 부탁해 주세요.',
    actions: ['report'],
  },
  E_SECRET: {
    title: '비밀 열쇠가 섞여 올라갈 뻔했어요',
    body: '안전을 위해 올리기를 멈췄어요. 개발자에게 이 화면을 보내 주세요.',
    actions: ['report'],
  },
  E_MEDIA_KEYS: {
    title: '이미지 저장소 열쇠가 없어요',
    body: '이미지를 올리려면 열쇠 파일이 필요해요. 개발자에게 부탁해 주세요. 글과 배치는 그대로 고칠 수 있어요.',
    actions: ['continue', 'report'],
  },
  E_MEDIA_UNREACHABLE: {
    title: '이미지 저장소에 연결하지 못했어요',
    body: '인터넷 연결을 확인해 주세요. 글과 배치는 그대로 고칠 수 있어요.',
    actions: ['retry', 'continue'],
  },
  E_APPLY_NOT_SET: {
    title: '신청 목록이 아직 연결되지 않았어요',
    body: '신청 서버 설정이 아직 없어요. 편집은 그대로 할 수 있어요.',
    actions: ['continue'],
  },
  E_APPLY_UNREACHABLE: {
    title: '신청 목록에 연결하지 못했어요',
    body: '편집은 그대로 할 수 있어요. 신청 알림 메일은 계속 받아요.',
    actions: ['retry', 'continue'],
  },
  E_APPLY_AUTH: {
    title: '신청 목록 열쇠가 맞지 않아요',
    body: '개발자에게 신청 관리 열쇠를 확인해 달라고 부탁해 주세요. 편집은 그대로 할 수 있어요.',
    actions: ['report', 'continue'],
  },
  E_TOO_BIG: { title: '파일이 너무 커요', body: '움짤은 8MB, 영상은 10MB까지 올릴 수 있어요.', actions: [] },
  E_BAD_IMAGE: { title: '이미지를 읽지 못했어요', body: 'JPG·PNG·WEBP 파일인지 확인해 주세요.', actions: [] },
  E_REVIEWS_NOT_DEPLOYED: {
    title: 'Worker를 새로 배포해야 후기를 받을 수 있어요',
    body: '신청 서버(Worker)가 아직 후기를 받을 준비가 안 됐어요. 개발자에게 후기 사진 저장소(R2) 만들기, 데이터베이스(D1)에 후기 표 더하기, Worker 배포를 부탁해 주세요 (worker/README.md의 "후기 받기를 켜기"). 신청서와 편집은 그대로 쓸 수 있어요.',
    actions: ['report', 'continue'],
  },
  E_REVIEW_IMAGE: {
    title: '후기 사진을 받지 못했어요',
    body: '인터넷 연결을 확인한 뒤 다시 시도해 주세요. 아무것도 바뀌지 않았어요.',
    actions: ['retry'],
  },
  E_UPLOAD: { title: '이미지를 올리지 못했어요', body: '인터넷 연결을 확인한 뒤 다시 올려 주세요.', actions: ['retry'] },
  E_CONFLICT_FILE: {
    title: '다른 창에서 같은 내용을 고쳤어요',
    body: '편집기가 두 창 이상 열려 있거나, 다른 곳에서 파일이 바뀌었어요. 최신 내용을 다시 불러올게요.',
    actions: ['retry'],
  },
};

export function guideFor(code: string | undefined, fallbackMessage = ''): Guide {
  const g = code ? G[code] : undefined;
  if (g?.useMessage && fallbackMessage) return { ...g, body: `${fallbackMessage} ${g.body}` };
  if (g) return g;
  return { title: '문제가 생겼어요', body: fallbackMessage || '잠시 뒤 다시 시도해 주세요.', actions: ['retry', 'report'] };
}
