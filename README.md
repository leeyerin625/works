# Yerin 포트폴리오 사이트

디자이너 Yerin의 포트폴리오 사이트와, 담당자 PC에서만 도는 편집기다.

- **방문자 화면**: `content/`의 JSON을 읽어 페이지마다 HTML을 미리 만들고(prerender), 브라우저에서 Preact로 이어 붙인다. GitHub Pages에 정적 파일로 올라간다.
- **편집기**: 담당자 PC의 `127.0.0.1:5179`에서만 열린다. 방문자 화면과 같은 컴포넌트에 편집 기능을 씌운 것이다. "게시하기"를 누르면 `content/`만 커밋해 `main`에 푸시하고, GitHub Actions가 사이트를 다시 만든다.
- **이미지**: Cloudflare R2(`media.<도메인>`). 편집기가 올릴 때 WebP 두 크기(800·2400)로 바꾼다.
- **패키지 신청**: Cloudflare Worker + D1(`worker/`). 알림 메일은 Email Routing. Worker가 안 되면 방문자 화면이 메일 쓰기(mailto)로 넘어간다.

담당자(디자이너)용 설명은 저장소 밖 `docs/deploy-guide.html`, `docs/domain-cloudflare-guide.html`에 있다. 이 문서는 개발자용이다.

## 폴더

| 폴더·파일 | 내용 |
| --- | --- |
| `content/` | 사이트 내용. `site.json`, `pages/<id>.json`, `lists/<종류>/…`. 형식 버전은 각 파일의 `format` (`src/shared/types.ts`의 `FORMAT_VERSION`) |
| `src/shared/` | 내용 형식·읽기·검사·옛 형식 변환(`migrate.ts`). 빌드·편집기·방문자 화면이 함께 쓴다 |
| `src/app`, `src/blocks`, `src/components` | 방문자 화면 |
| `src/editor/` | 편집 화면 (편집 바, 블록 패널, 대화상자, 휴대폰 미리 보기) |
| `editor/` | 편집기 서버(`server.ts`, `lib/`), 실행기(`launch.mjs`), 바로가기 만들기(`make-shortcut.mjs`), API 약속(`API.md`) |
| `scripts/` | `build.tsx`(사이트 만들기), `check-content.ts`(내용 검사), `preview.ts`(dist 미리 보기) |
| `worker/` | 패키지 신청 Worker. 따로 설치·배포한다 → [`worker/README.md`](worker/README.md) |
| `test/` | 사이트·편집기 단위 테스트 (Worker 테스트는 `worker/test/`) |
| `.github/workflows/` | `deploy.yml`(사이트 올리기), `check.yml`(코드 검사) |
| `site.config.json` | 공개 설정 (아래 표). 저장소에 들어간다 |
| `.editor/` | 편집기 열쇠·기록·임시 파일. **저장소에서 빠진다** (`.gitignore`) |

## 명령

Node 20.19 이상 (CI는 22).

```bash
npm ci
npm run editor:dev        # 편집기 서버만 띄우기 → http://127.0.0.1:5179
npm run editor            # 담당자용 실행기: 최신 내용 받기 → (필요하면 npm ci) → 서버 → 브라우저
npm run editor:shortcut   # 바탕화면에 "Yerin 편집기" 바로가기 만들기 (Windows .lnk / macOS .app)
npm run build             # content/ → dist/
npm run preview           # dist/를 GitHub Pages처럼 띄우기 → http://127.0.0.1:4173
npm run check:content     # content/ 검사 (빌드 전에 CI가 돌린다)
npm run typecheck
npm test                  # test/ 만. Worker는 cd worker && npm test
```

빌드 환경 변수 (CI가 넣거나 시험용):

| 이름 | 뜻 |
| --- | --- |
| `BASE_PATH` | 하위 경로. 임시 주소 `user.github.io/repo`일 때 `/repo`. 내 도메인이면 비어 있다 |
| `SITE_URL` | `site.config.json`의 `siteUrl` 덮어쓰기 (CI는 Pages 주소를 넣는다) |
| `MEDIA_BASE_URL` | 이미지 주소 덮어쓰기 (시험용, 예: `/__media`) |
| `CONTENT_DIR` | 다른 content 폴더로 빌드 (시험용) |
| `GITHUB_SHA` | `version.json`에 적는 버전. 없으면 `git rev-parse`, 그것도 없으면 `dev` |

## 처음 올리기

1. 디자이너 계정의 공개 저장소에 이 폴더(`site/`)를 저장소 루트로 올린다. 기본 브랜치는 `main`.
2. 저장소 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꾼다.
3. `site.config.json`을 채워 `main`에 푸시한다. `deploy.yml`이 돌고 1~3분 뒤 사이트가 열린다.
4. 도메인을 연결하면(`docs/domain-cloudflare-guide.html` 8단계) `siteUrl`을 내 도메인으로 바꾼다.

`site.config.json` (비밀값은 넣지 않는다. 저장소가 공개다):

| 키 | 값 | 비면 |
| --- | --- | --- |
| `siteUrl` | `https://www.<도메인>` (끝에 `/` 없이) | canonical·공유 주소가 빠지고, 편집기가 "사이트에 반영됐는지"를 확인하지 못한다 |
| `mediaBaseUrl` | `https://media.<도메인>` (DNS 전에는 R2 `r2.dev` 주소, 개발 중에만) | R2 열쇠도 없으면 편집기가 내 PC 보관 모드가 된다 |
| `applyUrl` | Worker 주소 `https://yerin-apply.<계정>.workers.dev` | 신청서 대신 메일 쓰기(mailto)만 보인다. 편집기 신청 목록도 꺼진다 |
| `turnstileSiteKey` | Turnstile Site key | `applyUrl`과 함께 있어야 신청서가 켜진다 |
| `githubRepo` | `user/repo` (참고용) | — |
| `branch` | `main` | `main` |
| `allowIndexing` | 검색 엔진 노출. 공개 전 시험 기간에는 `false` | `true` |

## 편집기

### 구조

- `editor/server.ts`는 `127.0.0.1:5179`에만 열린다. Vite를 미들웨어 모드로 붙여 `editor.html`과 `src/`를 준다(HMR 5180). `/api/*`는 `editor/lib/app.ts`.
- 보안: `Host` 머리글 검사(DNS 리바인딩), 바꾸는 요청은 `X-Editor: 1` 필수, 파일 경로는 `content/` 안으로 제한, 파일마다 rev로 겹쳐 쓰기 막기(409 `E_CONFLICT_FILE`). 자세한 약속은 [`editor/API.md`](editor/API.md).
- 게시: `content/`만 스테이징 → `.editor/keys.json`의 값이 섞였으면 멈춤(`E_SECRET`) → 커밋 → `pull --rebase` → 푸시. 남아 있던 게시 안 된 커밋도 함께 푸시한다. 푸시는 담당자 본인의 GitHub 로그인(Git Credential Manager)으로 하고, 편집기는 토큰을 만들지 않는다.
- 게시 반영 확인: `siteUrl/version.json`의 커밋을 10초마다 본다. 10분이 지나면 "오래 걸려요", 30분이면 "막혔어요".
- 시작할 때(E01): 최신 내용 받기 → R2 연결 → 신청 목록 연결. 신청 목록만 실패하면 편집은 그대로 된다.
- 기록: `.editor/editor.log` (1MB 넘으면 뒤쪽 256KB만 남긴다). 담당자가 "내용 복사"로 보내 주는 오류 보고에도 코드가 들어 있다.
- 화면 문구는 쉬운 한국어로 쓰고 커밋·푸시·브랜치 같은 말을 쓰지 않는다. 오류 문구는 `editor/lib/messages.ts`.

### `.editor/keys.json`

```json
{
  "r2": { "accountId": "…", "accessKeyId": "…", "secretAccessKey": "…", "bucket": "yerin-media" },
  "apply": { "adminKey": "…" }
}
```

- `r2`: Cloudflare R2 → **API 토큰 관리** → 권한 **Object Read & Write**, 이 버킷에만. Secret Access Key는 만들 때 한 번만 보인다.
- `apply.adminKey`: Worker 비밀값 `ADMIN_KEY`와 같은 값.
- 이 파일은 담당자 PC와 개발자 비밀번호 관리자에만 둔다. 메신저·메일로 보내지 않는다.

### 담당자 PC에 설치

순서와 그림은 `docs/deploy-guide.html`의 "편집기 설치하기"에 있다. 요약:

1. Git for Windows(Git Credential Manager 포함), Node.js LTS 설치.
2. `git config --global user.name "…"`, `git config --global user.email "<id>+<user>@users.noreply.github.com"` (없으면 게시가 `E_GIT_IDENTITY`로 멈춘다).
3. `git clone https://github.com/<user>/<repo>.git "%USERPROFILE%\yerin-site"` → `npm ci`. OneDrive가 동기화하는 문서·바탕화면 폴더는 피한다.
4. `.editor/keys.json` 만들기.
5. `git credential-manager github login`으로 담당자 본인이 브라우저에서 로그인.
6. `npm run editor:shortcut` → 바탕화면 "Yerin 편집기"를 두 번 눌러 확인.

편집기·사이트 코드를 고치면 `main`에 푸시만 하면 된다. 담당자가 편집기를 열 때 최신 내용과 함께 받고, `package-lock.json`이 바뀌었으면 실행기가 `npm ci`를 다시 돌린다. 단, 편집기 서버가 이미 떠 있으면 실행기는 브라우저만 열고 새 코드를 받지 않는다. 담당자가 편집기 탭을 닫고 20분이 지나 서버가 저절로 꺼진 뒤(또는 PC를 다시 켠 뒤) 아이콘으로 열어야 새 코드가 들어온다.

### 내용 형식 바꾸기

`FORMAT_VERSION`을 올리고 `src/shared/migrate.ts`에 옛 형식 → 새 형식 변환을 더한다. 빌드와 편집기가 읽을 때 변환하고, 편집기는 저장할 때 새 형식으로 쓴다.

## 지켜야 할 것

- 비밀값(R2 열쇠, ADMIN_KEY, Turnstile Secret)과 신청서(개인정보)는 저장소에 넣지 않는다. 신청서는 D1에만 있다.
- 숨긴 항목·휴지통 항목도 공개 저장소에서는 누구나 볼 수 있다. "숨기기"는 사이트에 안 보이게 하는 것일 뿐이다. 한 번 게시한 것을 기록에서 완전히 지우려면 기록을 고쳐 써야 한다.
- 판매는 외부 결제 페이지로 연결한다 (GitHub Pages 정책).
- 비용 목표는 월 2만원 이하. 지금 구성은 모두 무료 한도 안이다(R2 10GB, Workers 하루 10만 요청, D1 하루 읽기 500만·쓰기 10만 행).

## 테스트

```bash
npm test                     # test/ (편집기 API, git 게시 흐름, 경로 막기, 이미지)
cd worker && npm test        # Worker (검사, 보안, 메일 원문)
```

`test/editor/git-e2e.test.ts`는 임시 폴더에 bare 저장소를 만들어 실제 git으로 게시·되돌리기를 시험한다(네트워크 없음).
