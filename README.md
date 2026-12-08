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
| `editor/` | 편집기 서버(`server.ts`, `lib/`), 실행기(`launch.mjs`), 바로가기 만들기(`make-shortcut.mjs`), 설치 도우미(`setup/`), API 약속(`API.md`) |
| `scripts/` | `build.tsx`(사이트 만들기), `check-content.ts`(내용 검사), `preview.ts`(dist 미리 보기) |
| `worker/` | 패키지 신청 Worker. 따로 설치·배포한다 → [`worker/README.md`](worker/README.md) |
| `test/` | 사이트·편집기 단위 테스트 (Worker 테스트는 `worker/test/`) |
| `.github/workflows/` | `deploy.yml`(사이트 올리기), `check.yml`(코드 검사) |
| `site.config.json` | 공개 설정 (아래 표). 저장소에 들어간다 |
| `.editor/` | 편집기 열쇠·기록·임시 파일. **저장소에서 빠진다** (`.gitignore`) |
| `dist-setup/` | 설치 도우미 실행 파일(`npm run editor:setup-exe`). 저장소에서 빠진다 |

## 명령

Node 20.19 이상 (CI는 22).

```bash
npm ci
npm run editor:dev        # 편집기 서버만 띄우기 → http://127.0.0.1:5179
npm run editor            # 담당자용 실행기: 최신 내용 받기 → (필요하면 npm ci) → 서버 → 브라우저
npm run editor:shortcut   # 바탕화면에 "Yerin 편집기" 바로가기 만들기 (Windows .lnk / macOS .app)
npm run editor:setup-exe  # 새 PC용 설치 도우미 → dist-setup/Yerin 편집기 설치.exe (Windows에서)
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
- 새 코드로 다시 켜기(`lib/code-update.mjs`, `src/editor/Update.tsx`):
  - 서버는 켤 때의 커밋을 `/api/ping`의 `rev`로 알려 준다.
  - 실행기는 아이콘을 누를 때 서버가 떠 있으면 `git fetch` 뒤 `rev...origin/<branch>`와 `rev...HEAD`를 본다. 코드 파일(`content/`·`worker/`·`docs/`·`.github/`·`*.md`·`site.config.json`·`CNAME` 밖)이 바뀌었으면 `POST /api/restart`를 보낸다.
  - 서버는 게시·내려받기 중이면 거절한다(`E_BUSY_RESTART`).
  - 편집 탭이 열려 있으면 서버가 HMR로 묻는다(`yerin:restart`). 탭은 저장을 마친 뒤 `ready`라고 답하고, 대화 창이 열려 있으면 `later`라고 답한다(`E_RESTART_LATER`, 탭에 "새 버전이 준비됐어요" 띠).
  - 서버가 꺼지면 실행기가 최신 내용 받기부터 다시 하고, 탭은 새 서버의 `bootId`를 보고 새로 고친다.
  - 실행기가 띄운 서버(`YERIN_LAUNCHED=1`)는 게시나 최신 내용 받기로 코드가 들어와도 `launch.mjs --restart`를 띄우고 스스로 꺼진다.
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

순서와 그림은 `docs/deploy-guide.html`의 "편집기 설치하기"에 있다.

**설치 도우미 (권장):** `npm run editor:setup-exe`로 만든 `dist-setup/Yerin 편집기 설치.exe`(Node 단일 실행 파일, 약 90MB)를 담당자에게 주고, `keys.json`은 따로 안전하게 전한다. 도우미(`editor/setup/setup.cjs`)가 하는 일:

1. Git·Node.js(20.19 이상)가 없으면 `winget`으로 설치한다. winget이 없으면 설치 페이지를 연다.
2. `%USERPROFILE%\yerin-site`에 clone한다. 저장소·브랜치는 exe를 만들 때 `site.config.json`의 `githubRepo`·`branch`로 넣는다. OneDrive가 동기화하는 문서·바탕화면 폴더는 피한다.
3. `.editor/keys.json`을 넣는다. 다운로드 폴더의 `keys.json`을 쓰거나 파일 고르기 창을 연다. BOM을 떼고 다시 쓰며 값 모양(accountId 32자리 등)을 점검한다.
4. **이 폴더에만** `user.name`·`user.email`(`<id>+<owner>@users.noreply.github.com`)을 적는다. 없으면 게시가 `E_GIT_IDENTITY`로 멈춘다. PC 전체 설정은 공개 기록에 개인 메일이 남을 수 있어 쓰지 않는다.
5. `git push --dry-run`으로 로그인·쓰기 권한을 확인한다. 안 되면 GCM 로그인 창을 띄운다(담당자 본인 로그인, 토큰을 만들지 않는다).
6. `npm ci` → `make-shortcut.mjs` → `launch.mjs`.

다시 실행하면 된 단계는 건너뛰므로 고칠 때도 쓴다. 시험: `node editor/setup/setup.cjs --dir <폴더> --keys <파일> --yes --no-shortcut --no-launch`. 기록은 `%TEMP%\yerin-setup.log`. 서명하지 않은 exe라 처음 실행할 때 SmartScreen 경고가 뜬다. 빌드가 node.exe의 서명을 떼어 "깨진 서명"이 아니라 "서명 없음"이 되게 한다.

도우미 없이 설치할 때는 위 순서를 손으로 한다: `winget install --id Git.Git -e`, `winget install --id OpenJS.NodeJS.LTS -e` → `git clone … "%USERPROFILE%\yerin-site"` → `npm ci` → 폴더 안에서 `git config user.name/user.email` → `.editor/keys.json` → `git credential-manager github login` → `npm run editor:shortcut`.

**새 버전:** 편집기·사이트 코드를 고치면 `main`에 푸시만 하면 된다. 담당자가 아이콘을 누르면 편집기가 떠 있어도 새 코드를 보고 다시 켠다(위 "새 코드로 다시 켜기"). `package-lock.json`이 바뀌었으면 실행기가 `npm ci`를 다시 돌린다. 이 기능이 없던 옛 서버가 떠 있으면 한 번은 꺼져야 한다(20분 뒤 자동, 또는 `Get-NetTCPConnection -LocalPort 5179`의 프로세스를 끝낸다).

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
