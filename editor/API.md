# 편집기 서버 API

담당자 PC에서만 도는 서버(`editor/server.ts`)와 편집 화면(`src/editor/`)이 주고받는 약속이다.

- 주소: `http://127.0.0.1:5179` (이 PC 안에서만. `0.0.0.0`으로 열지 않는다)
- `Host` 머리글이 `127.0.0.1:5179` 또는 `localhost:5179`가 아니면 403 (DNS 리바인딩 막기)
- 데이터를 바꾸는 요청(POST·PUT·PATCH·DELETE)은 `X-Editor: 1` 머리글이 있어야 한다. 없으면 403 (다른 사이트에서 보낸 요청 막기)
- 응답은 모두 JSON. 실패는 `{ "ok": false, "code": "E_…", "message": "쉬운 한국어 설명" }`와 알맞은 상태 코드
- `/api/*`, `/__media/*` 외의 주소는 Vite(미들웨어 모드)가 `editor.html`과 소스 파일을 준다. 모든 페이지 주소(`/`, `/about`, `/<slug>`)에 `editor.html`을 준다.

## 파일 위치

| 무엇 | 어디 |
| --- | --- |
| 사이트 내용 | `content/` (JSON. 형식은 `src/shared/types.ts`, 읽기는 `src/shared/content.ts`) |
| 개발자 공개 설정 | `site.config.json` (`SiteConfig`) |
| 비밀 열쇠 | `.editor/keys.json` (저장소에서 빠짐) |
| 기록·임시 | `.editor/` (`editor.log`, `last-sync.json`, `local-media/` …) |

`.editor/keys.json`

```json
{
  "r2": { "accountId": "…", "accessKeyId": "…", "secretAccessKey": "…", "bucket": "yerin-media" },
  "apply": { "adminKey": "…" }
}
```

- 신청 Worker 주소는 `site.config.json`의 `applyUrl`을 쓴다.
- `r2`가 없고 `site.config.json`의 `mediaBaseUrl`도 비어 있으면 **내 PC 보관 모드**다. 이미지를 `.editor/local-media/`에 두고 `/__media/<key>`로 준다. 개발용이며, 이 모드로 올린 이미지는 방문자 사이트에 보이지 않는다(편집 화면이 경고를 띄운다).

## rev (겹쳐 쓰기 막기)

파일마다 `rev` = 파일 바이트의 sha1 앞 12자. 저장할 때 `baseRev`가 지금 파일의 rev와 다르면(다른 창이나 다른 PC에서 바뀜) 409를 준다. 새 파일은 `baseRev: null`이고, 이미 있으면 409.

## 엔드포인트

### 상태·시작

`GET /api/ping` → `{ ok: true, app: "yerin-editor", bootId, rev }` (실행기가 이미 떠 있는지 볼 때). `bootId`는 서버를 켤 때마다 새로 만드는 값(편집 화면이 "다시 켜졌는지" 알아볼 때), `rev`는 켤 때의 커밋(git 저장소가 아니면 `""`).

`POST /api/heartbeat` → `{ ok: true, updateReady }`. 화면이 켜질 때 한 번, 그 뒤 30초마다 보낸다. 20분 동안 아무 화면도 없으면 서버가 스스로 꺼진다. `updateReady: true`면 새 코드가 들어왔는데 "나중에"로 미뤄 둔 상태다 (화면이 "새 버전이 준비됐어요"를 띄운다).

### 새 코드로 다시 켜기

`POST /api/restart` 요청 `{ "from": "launcher" | "tab" }` → `{ ok: true, tabs }`. 다시 켜기를 부탁한다.
- 열린 편집 화면이 있으면(마지막 요청이 90초 안) HMR로 `yerin:restart { id }`를 보내고 8초까지 답을 기다린다. 답이 없으면(화면이 이미 닫힘) 그대로 다시 켠다.
- 모두 "준비됐어요"면 응답을 보낸 뒤 서버가 꺼진다. `from: "tab"`이면 꺼지기 전에 `launch.mjs --restart`를 새로 띄운다 (실행기가 없으니). 실행기가 부른 경우는 실행기가 그대로 이어서 켠다.
- 실패: `E_RESTART_LATER`(화면이 "나중에": 저장 안 된 고침·열린 창·저장 실패. 서버는 `yerin:update-ready`를 보내고 `updateReady`를 켠다), `E_BUSY_RESTART`(게시·받기 중), `E_RESTART_OFF`(실행기로 켜지 않아 다시 켤 쪽이 없음).
- 다시 켜기로 한 뒤에는 `/api/restart*`가 아닌 바꾸는 요청(GET 말고)을 모두 `503 E_RESTARTING`으로 막는다.

`POST /api/restart/answer` 요청 `{ id, answer: "ready" | "later" }` → `{ ok: true }`. 편집 화면의 답. "ready"는 고친 내용을 모두 저장한 뒤에만 보낸다.

실행기로 켠 서버(`YERIN_LAUNCHED=1`)는 최신 내용 받기(`/api/sync`)나 게시 뒤에 받아 온 것에 코드 파일이 있으면 스스로 위 순서로 다시 켠다 (`from: "tab"`처럼 실행기를 새로 띄운다). 코드 파일은 `editor/lib/code-update.mjs`의 `isCodePath`: `content/`, `worker/`, `.github/`, `docs/`, `*.md`, `CNAME`, `site.config.json`, `.gitignore`, `.gitattributes` 밖의 모든 파일. 비교는 `켤 때의 커밋...받은 커밋`(세 점: 이 PC에만 있는 커밋은 빼고)이다. 게시·받기가 겹치면 15초마다 20번까지 다시 해 본다.

`GET /api/state` →

```json
{
  "ok": true,
  "config": { "siteUrl": "", "mediaBaseUrl": "", "applyUrl": "", "turnstileSiteKey": "", "githubRepo": "", "branch": "main", "allowIndexing": true },
  "mediaBase": "https://media.example.com 또는 /__media",
  "localMedia": false,
  "keys": { "r2": true, "apply": true },
  "repo": { "branch": "main", "head": "abc1234", "dirty": 3, "ahead": 0 },
  "platform": "win32"
}
```

`POST /api/startup` → 시작 화면(E01)의 세 단계를 순서대로 확인한다.

```json
{
  "ok": true,
  "steps": [
    { "id": "sync",  "ok": true,  "message": "최신 내용을 받았어요" },
    { "id": "media", "ok": true,  "message": "이미지 저장소에 연결했어요" },
    { "id": "apply", "ok": false, "code": "E_APPLY_UNREACHABLE", "message": "신청 목록에 연결하지 못했어요. 편집은 그대로 할 수 있어요.", "unread": 0 }
  ]
}
```

- `sync`: `git fetch` 후 `git pull --rebase --autostash` (게시 안 한 수정은 그대로 남는다). 실행기(`launch.mjs`)가 방금 받았다면 그 결과(`.editor/last-sync.json`, 1분 이내)를 그대로 쓴다. 실패 코드: `E_NO_GIT`, `E_NOT_REPO`, `E_OFFLINE`, `E_AUTH`, `E_CONFLICT`.
- `media`: R2 버킷 HEAD 요청. 내 PC 보관 모드면 `ok: true`, `message: "내 PC 보관 모드예요 (개발용)"`, `"local": true`. 실패: `E_MEDIA_KEYS`(열쇠 없음), `E_MEDIA_UNREACHABLE`.
- `apply`: Worker `GET /admin/ping`. `unread`와 `reviewsPending`(공개를 기다리는 후기 수, 예전 Worker면 0)을 함께 준다. 실패: `E_APPLY_NOT_SET`(applyUrl·열쇠 없음), `E_APPLY_UNREACHABLE`, `E_APPLY_AUTH`.

`POST /api/sync` → `sync` 단계만 다시. 응답은 step 하나 `{ ok, id: "sync", message, code? }`.

`POST /api/login` → GitHub 로그인을 연다. Windows·macOS에 Git Credential Manager가 있으면 `git credential-manager github login` (브라우저가 열림), 없으면 기본 브라우저로 `https://github.com/login`을 연다. `{ ok, message }`.

### 내용

`GET /api/content` →

```json
{ "ok": true, "files": { "site.json": { "data": { … }, "rev": "a1b2c3d4e5f6" }, "pages/home.json": { … } } }
```

`content/` 아래의 모든 `.json` (하위 폴더 포함). 경로는 `content/` 기준, `/` 구분.

`PUT /api/content` 요청

```json
{
  "writes":  [ { "path": "lists/design/items/w_abc.json", "data": { … }, "baseRev": "a1b2c3d4e5f6" } ],
  "deletes": [ { "path": "lists/design/items/w_old.json", "baseRev": "…" } ]
}
```

- 경로 검사: `content/` 기준 상대 경로, `..`·절대 경로·역슬래시 금지, `.json`으로 끝남, `[A-Za-z0-9_\-/.]`만.
- 먼저 모든 rev를 확인하고, 하나라도 어긋나면 아무것도 쓰지 않고 `409 { ok:false, code:"E_CONFLICT_FILE", conflicts:[path…] }`.
- 쓰기: 임시 파일에 쓰고 rename (반쯤 쓴 파일이 남지 않게). JSON은 `JSON.stringify(data, null, 2) + "\n"`.
- 지운 뒤 빈 폴더는 지운다.
- 응답 `{ ok:true, revs: { "<path>": "<newRev>" } }` (지운 파일은 값이 `null`).

### 게시

`GET /api/changes` → 마지막 게시(HEAD)와 지금 `content/`의 차이

```json
{ "ok": true, "files": [ { "path": "pages/home.json", "status": "modified", "before": { … }, "after": { … } } ] }
```

`status`: `added` | `modified` | `deleted`. `before`/`after`는 JSON (없으면 null). 화면이 이것으로 요약을 만든다.

`kept`: 받기(시작할 때 받기, 게시 직전 받기)에서 겹쳐 이 PC의 파일을 통째로 남긴 `content/` 파일 중 아직 게시하지 않은 것 (`content/` 기준 경로). 다른 PC에서 게시한 수정이 빠져 있어서, 그대로 게시하면 그 수정을 되돌린다. 편집 막대가 경고하고 게시 창이 확인을 받는다. 기록은 `.editor/kept-local.json`에 있고, 게시할 것이 없어진 파일(버렸거나 `/api/latest`로 맞춘 파일)은 이 요청 때 기록에서 지운다.

`POST /api/discard` → 게시 안 한 수정 버리기: `git checkout HEAD -- content` + `content/`의 추적 안 되는 파일 지우기. `{ ok:true }`

`POST /api/latest` → 최신 게시 받기 (편집 막대의 '최신 게시 받기'). 다른 PC에서 게시한 내용이 이 PC의 게시 안 한 수정에 가려 보이지 않을 때 쓴다.

1. `content/`에 게시 안 한 수정이 있으면 `git stash push --include-untracked -m "최신 게시로 맞추기 전 보관 <시각>" -- content`로 보관한다.
2. 최신 내용 받기(`/api/sync`와 같은 fetch + `pull --rebase --autostash`). 올리기에 실패해 PC에만 남은 커밋과 `content/` 밖의 파일은 그대로 남는다.
3. 받다가 실패해 HEAD가 그대로면 1의 보관을 되돌려 놓고 `/api/sync`와 같은 오류(`E_CONFLICT`, `E_OFFLINE` 등)를 돌려준다.

`{ ok:true, backup, message }`. `backup`은 1에서 보관했는지. 보관한 수정은 `git stash list`에서 찾아 되살린다.

`POST /api/publish` 요청 `{ "message": "Home: 줄 1개 추가 · 작품 2개 추가" }`. 겹친 파일(`/api/changes`의 `kept`)을 이 PC의 내용으로 게시하려면 `"overwriteKept": true`를 더한다.

순서

0. 겹친 파일이 있는데 `overwriteKept`가 없으면 아무것도 하지 않고 409 `E_KEPT` + `kept`(파일 목록). 이 PC의 내용으로 게시에 성공하면 그 파일들은 기록에서 지운다.
1. 안전 확인: 스테이지에 `content/` 밖의 파일이 들어가지 않게 `git add -A -- content`만 한다. 스테이지된 파일 중 `.editor/`가 있거나, 스테이지된 내용에 `.editor/keys.json`의 비밀 값 문자열이 들어 있으면 멈추고 `E_SECRET`.
2. 바뀐 것이 없으면 `{ ok:true, nothing:true }`.
3. `git commit -m "<message>"` (메시지가 비면 "사이트 내용 수정"). 작성자는 PC의 git 설정. git에 이름·이메일이 없으면 이 저장소에만 `Yerin 편집기` / `editor@localhost`를 설정하지 말고 `E_GIT_IDENTITY`로 알린다.
4. `git pull --rebase origin <branch>`. 합칠 수 없으면 `git rebase --abort` 후 커밋을 되돌리지 않고(수정은 PC에 그대로) `E_MERGE` + 겹친 파일 목록.
5. `git push origin HEAD:<branch>`. 인증 실패 `E_AUTH`, 인터넷 `E_OFFLINE`, 그 밖 `E_PUSH`.
6. `{ ok:true, commit:"<full sha>" }`

모든 git 명령은 `GIT_TERMINAL_PROMPT=0`으로 (숨은 창에서 멈추지 않게). 실패 응답에는 `detail`(git 출력 마지막 20줄)을 넣는다.

`GET /api/publish/status?commit=<sha>` → `site.config.json`의 `siteUrl` + `/version.json`을 캐시 없이 받아 비교. `{ ok:true, live: true|false, liveCommit: "…" }`. `siteUrl`이 비어 있으면 `{ ok:true, live:false, unknown:true }`.

### 게시 기록

`GET /api/history` → `content/`를 바꾼 최근 커밋 20개

```json
{ "ok": true, "items": [ { "commit": "full sha", "date": "ISO", "message": "…", "author": "…" } ] }
```

`POST /api/history/restore` 요청 `{ "commit": "<sha>", "path": "pages/home.json" }` (`path`를 빼면 `content/` 전체)

- 전체: `git checkout <sha> -- content` 후, 그 커밋에 없던 `content/` 파일은 지운다. 게시 안 한 수정이 된다.
- 파일 하나: 그 커밋의 파일 내용으로 덮어쓴다 (그 커밋에 없으면 지운다).
- `{ ok:true }`

### 이미지·영상

`POST /api/media?kind=image|gif|video&name=<원래 파일 이름>` 본문은 파일 바이트 그대로 (`Content-Type`은 파일 형식).

- `image` (jpg·png·webp·heic 가능하면): sharp로 회전 정보 적용 후 긴 변 800px·2400px WebP 두 개(원본보다 키우지 않음, 품질 82). 키 `m/YYYY/MM/<랜덤 10자>` → `<key>-800.webp`, `<key>-2400.webp`. 응답 `media: { type:"image", key, w, h }` (w·h는 2400 버전 크기).
- `gif`: 8MB 이하만 (`E_TOO_BIG`). 그대로 `<key>.gif`. w·h는 sharp로 읽음.
- `video`: `video/mp4`, 10MB 이하만. 그대로 `<key>.mp4`. w·h는 요청 쿼리 `w`,`h`(화면이 미리 읽음)를 쓴다. 15초 검사는 화면에서 한다.
- R2 업로드: S3 호환 API(`https://<accountId>.r2.cloudflarestorage.com/<bucket>/<key>`)에 `aws4fetch`로 PUT. `Cache-Control: public, max-age=31536000, immutable`, 알맞은 `Content-Type`. 같은 이름을 덮어쓰지 않는다(랜덤 키).
- 내 PC 보관 모드면 `.editor/local-media/<key…>`에 쓴다.
- 응답 `{ ok:true, media:{…} }`. 실패 `E_MEDIA_KEYS`, `E_TOO_BIG`, `E_BAD_IMAGE`, `E_UPLOAD`.

`GET /__media/<path>` → 내 PC 보관 모드 파일 (다른 모드에서는 404).

`GET /api/media/usage` → `{ ok:true, r2:{ bytes, objects, limitBytes:10737418240 }|null, repo:{ bytes } }`. r2는 ListObjectsV2를 끝까지 넘겨 합산(1000개씩). repo는 `git count-objects -vH`의 size-pack + size(KiB) 합.

`GET /api/media/unused` → 쓰는 곳이 없는 R2 파일

- 쓰는 키 = 지금 `content/`(휴지통 항목 포함) + 최근 게시 20개(`git log -n 20 --format=%H -- content`)의 `content/` 전체에서 `"key": "…"` 값과 본문 속 `media:<key>`를 모두 모은 것. 커밋마다 `git grep -h -o -E '"key": *"[^"]+"|media:[A-Za-z0-9/_-]+' <sha> -- content`로 빠르게 찾는다.
- R2 파일 이름에서 `-800.webp`, `-2400.webp`, `.gif`, `.mp4`를 떼어 기본 키를 구하고, 쓰는 키에 없으면 안 쓰는 파일.
- `{ ok:true, items:[ { name:"m/2026/12/abc-800.webp", key:"m/2026/12/abc", size, uploaded:"ISO" } ], bytes }`

`POST /api/media/delete` 요청 `{ "names": ["m/…-800.webp", …] }` → 다시 한 번 "안 쓰는 파일"인지 확인한 것만 지운다. `{ ok:true, deleted:n }`

`POST /api/media/download-all` → 모든 R2 파일을 `내려받기/Yerin-이미지-YYYYMMDD/` (Windows `%USERPROFILE%\Downloads`, macOS `~/Downloads`)에 폴더 구조 그대로 받고, 다 받으면 그 폴더를 탐색기/Finder로 연다. 오래 걸릴 수 있으니 바로 `{ ok:true, jobId }`를 주고, `GET /api/media/download-all/<jobId>` → `{ ok:true, done, total, finished, folder, error? }`.

### 패키지 신청 (Worker 관리 API 대신 부르기)

열쇠는 서버에만 있고 화면에는 주지 않는다. Worker 주소는 `site.config.json`의 `applyUrl`, 열쇠는 `keys.json`의 `apply.adminKey`. 응답은 Worker 응답을 그대로 넘긴다.

| 화면 → 서버 | 서버 → Worker |
| --- | --- |
| `GET /api/apply/list` | `GET /admin/applications?limit=200` |
| `PATCH /api/apply/<id>` `{read}` | `PATCH /admin/applications/<id>` |
| `DELETE /api/apply/<id>` | `DELETE /admin/applications/<id>` |
| `POST /api/apply/<id>/resend` | `POST /admin/applications/<id>/resend` |
| `GET /api/apply/settings` | `GET /admin/settings` |
| `PUT /api/apply/settings` `{notifyEmail}` | `PUT /admin/settings` |

설정이 없으면 `E_APPLY_NOT_SET`, 연결 실패 `E_APPLY_UNREACHABLE`, 401이면 `E_APPLY_AUTH`.

### 받은 후기 (Worker 관리 API 대신 부르기)

신청과 같은 주소·열쇠를 쓴다. id는 `[A-Za-z0-9_-]{1,64}`, 사진 번호 `n`은 Worker와 같이 1~5.

| 편집기 | Worker | 메모 |
|---|---|---|
| `GET /api/reviews/list` | `GET /admin/reviews?limit=200` | `{ok, items, pending}` 그대로. Worker가 404면 502 `E_REVIEWS_NOT_DEPLOYED` (예전 Worker이거나 D1에 표가 없음) |
| `GET /api/reviews/<id>/images/<n>` | `GET /admin/reviews/<id>/images/<n>` | 바이트와 `Content-Type` 그대로(`Cache-Control: no-store`). 없으면 404 `E_NOT_FOUND` |
| `POST /api/reviews/<id>/media` `{images: number[]}` | 고른 사진마다 `GET …/images/<n>` | 모두 받은 다음에 800 · 2400 WebP로 만들어 이미지 저장소에 올리고 `{ok, media: ImageMedia[]}`. 하나라도 못 받으면 아무것도 올리지 않고 502 `E_REVIEW_IMAGE` |
| `PATCH /api/reviews/<id>` `{read}` 또는 `{status:'published', itemId}` | `PATCH /admin/reviews/<id>` | 그대로 |
| `DELETE /api/reviews/<id>` | `DELETE /admin/reviews/<id>` | 그대로 (Worker가 사진도 지움) |

### 열기

`POST /api/open` 요청 `{ "url": "https://…" | "mailto:…" }` → 기본 브라우저·메일 앱으로 연다 (`http`, `https`, `mailto`만).

## 실행기

- `editor/launch.mjs` (의존성 없는 순수 Node): 이미 떠 있으면(`/api/ping`) `git fetch` 뒤 그 서버를 켤 때의 커밋(`rev`)과 비교해 새 코드가 있으면 `/api/restart {from:"launcher"}`로 다시 켜고, 없으면(또는 화면이 "나중에") 브라우저만 연다. 떠 있지 않으면 `git pull --rebase --autostash`(결과를 `.editor/last-sync.json`에), `package-lock.json`이 바뀌었거나 `node_modules`가 없으면 `npm ci`, 그다음 서버를 `YERIN_LAUNCHED=1`로 띄우고 준비되면 브라우저로 `http://127.0.0.1:5179/`를 연다. 다시 켤 때 열린 편집 화면이 있었으면 브라우저를 새로 열지 않는다 (화면이 스스로 새로 고친다). 로그는 `.editor/editor.log`.
- `launch.mjs --restart`: 서버가 스스로 다시 켤 때 띄운다. 옛 서버가 꺼지기를 30초까지 기다린 뒤 위 순서(받기 → `npm ci` → 서버)를 그대로 한다.
- `editor/setup/`: 담당자 PC 설치 도우미(`npm run editor:setup-exe` → `dist-setup/Yerin 편집기 설치.exe`, Windows 전용, Node SEA). `setup.cjs`는 기본 모듈만 쓰는 CommonJS이고 `build.mjs`가 node.exe에 넣는다. 열쇠는 exe에 넣지 않는다.
- `editor/make-shortcut.mjs`: 바탕화면 바로가기. Windows는 `.editor/start.vbs`(창 없이 `node editor/launch.mjs`)를 만들고 바탕화면에 `Yerin 편집기.lnk`. macOS는 `osacompile`로 `~/Desktop/Yerin 편집기.app`. node 경로는 `process.execPath`를 그대로 적는다.
