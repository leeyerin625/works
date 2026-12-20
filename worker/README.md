# yerin-apply (패키지 신청 Worker)

Yerin 포트폴리오 사이트의 **"패키지 신청" 폼을 받는 Cloudflare Worker** 입니다.

- 방문자가 사이트(GitHub Pages)에서 신청서를 보내면 → 이 Worker 가 받아서
  1. 허용된 사이트에서 온 요청인지 확인하고 (CORS)
  2. 입력값을 검사하고
  3. Cloudflare Turnstile 로 사람인지 확인하고
  4. 같은 IP 에서 한 시간에 5번 넘게 보내지 않았는지 확인한 뒤
  5. **D1 데이터베이스에 저장**하고
  6. 주인에게 **알림 메일**을 보냅니다. (메일이 실패해도 신청은 저장되고, 실패 사유가 기록됩니다)
- 주인 PC 의 편집기 앱은 **관리자 열쇠(ADMIN_KEY)** 로 신청서를 읽고, 읽음 표시·삭제·메일 다시 보내기·알림 주소 변경을 합니다.
- 방문자가 보낸 **후기**(글 + 사진 최대 5장)도 받아 둡니다. 글은 D1 `reviews` 표에, 사진은 **비공개 R2 버킷** `yerin-review-images` 에 둡니다.
  관리자가 편집기에서 '공개'하면 편집기가 사진을 받아 사이트 이미지 저장소로 옮기고 사이트 내용에 후기를 넣습니다('게시하기'를 눌러야 사이트에 보임).
- 매일 한국 시간 새벽 3시에 **보관 기간(기본 365일)이 지난 신청서를 자동 삭제**합니다.
- Cloudflare **무료 요금제** 안에서 동작합니다. 실행 중에 쓰는 외부 라이브러리는 없습니다.

## 폴더 구성

| 파일 | 하는 일 |
| --- | --- |
| `src/index.ts` | 주소별 처리(라우터), 신청 받기, 관리자 API, 매일 정리 |
| `src/reviews.ts` | 후기 받기(`POST /reviews`), 후기 관리자 API, 후기 사진 지우기 |
| `src/validate.ts` | 입력값 검사 (길이, 이메일 형식 등) |
| `src/cors.ts` | 허용 사이트 확인 |
| `src/security.ts` | 관리자 열쇠 비교(항상 같은 시간), 무작위 ID, 해시 |
| `src/turnstile.ts` | Turnstile 확인 |
| `src/mime.ts` | 알림 메일 내용과 메일 원문(MIME) 만들기 |
| `src/mail.ts` | 메일 보내기 (`sendNotification()` — Email Routing 또는 Resend) |
| `src/db.ts` | D1 읽기/쓰기 |
| `migrations/0001_init.sql` | 표 만들기 (applications, rate_limits, settings) |
| `migrations/0002_reviews.sql` | 후기 표 만들기 (reviews) |
| `test/*.test.ts` | 단위 테스트 |
| `wrangler.jsonc` | Worker 설정 (이름, D1, 메일, 매일 정리 시각, 공개 설정값) |
| `.dev.vars.example` | 로컬 개발용 비밀값 예시 |

## 처음 한 번 설정하기 (순서대로)

> 명령은 모두 이 폴더(`site/worker`)에서 실행합니다. Windows 는 PowerShell 이나 Git Bash 어느 쪽이든 됩니다.

### 1. 패키지 설치

```bash
npm install
```

### 2. Cloudflare 로그인

```bash
npx wrangler login
```

브라우저가 열리면 Cloudflare 계정으로 허용합니다.

### 3. D1 데이터베이스 만들기

```bash
npx wrangler d1 create yerin-apply
```

출력에 나온 `database_id` 값을 `wrangler.jsonc` 의 `"REPLACE_WITH_D1_ID"` 자리에 붙여 넣습니다.
(설정 파일에 자동으로 추가할지 물으면 **No** — 이미 자리가 만들어져 있습니다.)

### 4. 표 만들기

```bash
npm run db:init:remote
# 같은 명령: npx wrangler d1 migrations apply yerin-apply --remote
```

### 4-1. 후기 사진 버킷 만들기 (R2)

```bash
npx wrangler r2 bucket create yerin-review-images
```

후기 사진을 두는 **비공개** 버킷입니다. 공개 주소(r2.dev, 사용자 도메인)는 붙이지 않습니다. 사진은 Worker 가 관리자 열쇠를 확인한 뒤에만 내보냅니다.
`wrangler.jsonc` 의 `REVIEW_IMAGES` 연결이 이 이름을 가리키므로, 만들지 않고 배포하면 배포가 실패합니다.
(설정 파일에 자동으로 추가할지 물으면 **No** — 이미 들어 있습니다.)

### 5. 공개 설정값 고치기 (`wrangler.jsonc` 의 `vars`)

| 이름 | 뜻 | 예시 |
| --- | --- | --- |
| `ALLOWED_ORIGINS` | 신청을 받아 줄 사이트 주소. 쉼표로 구분, 끝에 `/` 없이 **정확히** | `https://www.yerin-studio.com,https://yerin-studio.github.io,http://127.0.0.1:5179` |
| `MAIL_FROM` | 보내는 주소. Email Routing 을 켠 도메인의 주소 | `noreply@yerin-studio.com` |
| `NOTIFY_TO` | 알림 받을 기본 주소 (편집기에서 바꾸면 그쪽이 우선) | `yerin@example.com` |
| `RETENTION_DAYS` | 신청서 보관 기간(일) | `365` |
| `ALLOW_NO_TURNSTILE` | 운영에서는 반드시 `"0"` | `0` |

### 6. Email Routing 켜고 받는 주소 인증하기 (Cloudflare 대시보드)

1. Cloudflare 대시보드 → 사이트 도메인(예: `yerin-studio.com`) 선택 → **Email** → **Email Routing** → 사용 설정.
   안내에 따라 필요한 DNS 레코드(MX, TXT)를 추가합니다.
2. **Destination addresses(받는 주소)** 에 알림 받을 메일 주소를 추가하고, 그 메일함에 온 **인증 메일의 링크를 눌러 인증**합니다.
3. `MAIL_FROM` 은 이 도메인의 주소여야 합니다 (예: `noreply@yerin-studio.com`).

> 중요: Email Routing 으로는 **인증된 주소에만** 보낼 수 있습니다.
> 편집기에서 알림 주소(notifyEmail)를 바꾸면 그 주소도 여기서 인증해야 합니다.
> 인증 안 된 주소면 메일이 실패하고, 편집기에서 실패 사유가 보입니다.

### 7. Turnstile 위젯 만들기 (Cloudflare 대시보드)

1. 대시보드 → **Turnstile** → **Add widget(위젯 추가)**.
2. Hostname(도메인)에 사이트 주소를 넣습니다: `www.yerin-studio.com`, `yerin-studio.github.io` (쓰는 경우 `yerin-studio.com` 도).
3. 모드는 **Managed** 를 권장합니다.
4. 만들어진 **Site key** 는 사이트 쪽 코드에, **Secret key** 는 다음 단계에서 Worker 비밀값으로 넣습니다.

> 로컬(127.0.0.1)에서 사이트를 테스트할 때는 Cloudflare 테스트용 키를 씁니다.
> Site key `1x00000000000000000000AA` / Secret key `1x0000000000000000000000000000000AA` (항상 통과)

### 8. 비밀값 넣기

```bash
npx wrangler secret put ADMIN_KEY
npx wrangler secret put IP_SALT
npx wrangler secret put TURNSTILE_SECRET
# (선택) Resend 로 메일을 보내고 싶을 때만
npx wrangler secret put RESEND_API_KEY
```

- 각 명령은 값을 입력하라고 묻습니다. 화면에는 보이지 않습니다.
- 처음이라 "Worker 가 없는데 새로 만들까요?" 라고 물으면 **Y**.
- `ADMIN_KEY`, `IP_SALT` 는 길고 무작위인 값을 쓰세요. 아래 명령으로 만들 수 있습니다.

  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
  ```

- `ADMIN_KEY` 는 **주인 PC 의 편집기 설정에도 똑같이** 넣습니다. 다른 곳에는 저장하지 마세요.

| 비밀값 | 필수 | 뜻 |
| --- | --- | --- |
| `ADMIN_KEY` | 예 | 편집기 → 관리자 API 열쇠. 없으면 관리자 API 는 항상 401 |
| `TURNSTILE_SECRET` | 예 | Turnstile Secret key. 없으면 신청이 500 (로컬에서 `ALLOW_NO_TURNSTILE=1` 일 때만 건너뜀) |
| `IP_SALT` | 예 | IP 를 해시로 바꿀 때 섞는 값. 없으면 경고만 남기고 동작 |
| `RESEND_API_KEY` | 아니오 | 있으면 Email Routing 대신 Resend 로 발송 |

### 9. 배포

```bash
npm run deploy
```

출력된 주소(`https://yerin-apply.<계정이름>.workers.dev`)가 사이트와 편집기가 부를 API 주소입니다.
`https://yerin-apply.<계정이름>.workers.dev/health` 를 열어 `{"ok":true}` 가 나오면 성공입니다.

### 후기 받기를 켜기 (이미 배포한 Worker 에 더하기)

후기 기능을 넣은 뒤에는 아래 세 줄을 **한 번** 실행합니다. 실행하기 전에도 사이트와 편집기는 멈추지 않습니다
(사이트의 후기 쓰기는 "지금은 후기를 받을 수 없어요" 안내, 편집기 후기 탭은 "Worker를 새로 배포해야 후기를 받을 수 있어요" 안내).

```bash
npx wrangler r2 bucket create yerin-review-images   # 후기 사진을 둘 비공개 버킷 (공개 주소를 붙이지 않음)
npm run db:init:remote                              # 0002_reviews.sql 적용 (reviews 표)
npm run deploy
```

## 로컬에서 돌려보기

```bash
cp .dev.vars.example .dev.vars      # PowerShell: Copy-Item .dev.vars.example .dev.vars
npm run db:init:local               # 내 PC 안의 가짜 D1 에 표 만들기
npm run dev                         # http://127.0.0.1:8787
```

- 로컬에서는 메일이 실제로 나가지 않고, `.wrangler/tmp/.../email/*.eml` 파일로 저장됩니다(터미널에 경로가 나옵니다).
- `.dev.vars` 의 `ALLOW_NO_TURNSTILE=1` 덕분에 Turnstile 없이 신청을 시험할 수 있습니다.

## curl 로 시험하기

아래는 로컬 주소(`http://127.0.0.1:8787`) 기준입니다. 배포 후에는 workers.dev 주소로 바꾸세요.

> Windows 에서 한글이 들어간 JSON 을 명령줄에 바로 쓰면 글자가 깨질 수 있습니다.
> 본문은 **UTF-8 파일로 저장**한 뒤 `--data-binary @파일` 로 보내는 것이 안전합니다.
> PowerShell 에서는 `curl` 대신 `curl.exe` 라고 쓰세요.

`apply.json` (UTF-8 로 저장):

```json
{
  "packageId": "basic",
  "packageName": "베이직 패키지",
  "tier": "스탠다드",
  "name": "홍길동",
  "email": "hong@example.com",
  "discord": "hong#1234",
  "message": "안녕하세요. 작업 부탁드려요.",
  "consent": true,
  "turnstileToken": "test",
  "page": "/packages/basic"
}
```

```bash
# 상태 확인
curl http://127.0.0.1:8787/health

# 신청 보내기 (Origin 머리글이 허용 목록에 있어야 함)
curl -X POST http://127.0.0.1:8787/apply \
  -H "Origin: http://127.0.0.1:5179" \
  -H "Content-Type: application/json" \
  --data-binary @apply.json

# 관리자: 개수
curl http://127.0.0.1:8787/admin/ping -H "Authorization: Bearer local-admin-key-change-me"

# 관리자: 목록 (최신순 20개)
curl "http://127.0.0.1:8787/admin/applications?limit=20" -H "Authorization: Bearer local-admin-key-change-me"

# 관리자: 읽음 표시
curl -X PATCH http://127.0.0.1:8787/admin/applications/<신청ID> \
  -H "Authorization: Bearer local-admin-key-change-me" \
  -H "Content-Type: application/json" --data-binary '{"read":true}'

# 관리자: 메일 다시 보내기
curl -X POST http://127.0.0.1:8787/admin/applications/<신청ID>/resend -H "Authorization: Bearer local-admin-key-change-me"

# 관리자: 삭제
curl -X DELETE http://127.0.0.1:8787/admin/applications/<신청ID> -H "Authorization: Bearer local-admin-key-change-me"

# 관리자: 알림 주소 보기 / 바꾸기
curl http://127.0.0.1:8787/admin/settings -H "Authorization: Bearer local-admin-key-change-me"
curl -X PUT http://127.0.0.1:8787/admin/settings \
  -H "Authorization: Bearer local-admin-key-change-me" \
  -H "Content-Type: application/json" --data-binary '{"notifyEmail":"yerin@example.com"}'
```

매일 정리 기능은 `npx wrangler dev --test-scheduled` 로 띄운 뒤
`http://127.0.0.1:8787/__scheduled?cron=0+18+*+*+*` 를 열면 바로 실행해 볼 수 있습니다.

## API 목록

모든 응답은 JSON 입니다. 없는 주소나 방법은 `404 {"ok":false,"error":"notfound"}`.

### 공개 (사이트에서 호출)

| 방법 | 주소 | 설명 / 응답 |
| --- | --- | --- |
| GET | `/health` | `200 {"ok":true}` |
| OPTIONS | 모든 주소 | CORS 사전 확인. 허용된 Origin 이면 `204` + CORS 머리글, 아니면 `204` (머리글 없음) |
| POST | `/apply` | 패키지 신청. 아래 참고 |
| POST | `/reviews` | 후기 보내기 (`multipart/form-data`). 아래 참고 |

`POST /apply` 본문:

```ts
{
  packageId: string;      // 0~80자
  packageName: string;    // 1~100자
  tier?: string;          // ~60자
  name: string;           // 1~50자
  email: string;          // 이메일 형식, ~254자
  discord?: string;       // ~64자
  message: string;        // 1~3000자 (줄바꿈 가능)
  consent: true;          // 정확히 true
  turnstileToken: string;
  page?: string;          // 200자 넘으면 잘라서 저장
}
```

| 상태 | 응답 | 언제 |
| --- | --- | --- |
| 200 | `{"ok":true,"id":"<12자 ID>"}` | 저장 성공 (메일 실패여도 200, 실패는 기록만 됨) |
| 400 | `{"ok":false,"error":"invalid","fields":["email",...]}` | 입력값 문제. JSON 이 아니거나 너무 크면 `fields: []` |
| 403 | `{"ok":false,"error":"origin"}` | 허용 목록에 없는 사이트 (Origin 머리글이 없을 때도) |
| 403 | `{"ok":false,"error":"bot"}` | Turnstile 실패 (토큰이 없거나 틀림) |
| 429 | `{"ok":false,"error":"rate"}` | 같은 IP 에서 최근 1시간 안에 5번 넘게 신청 |
| 500 | `{"ok":false,"error":"server"}` | 서버 설정 문제, Turnstile 서버 연결 실패 등 |

- 문자열은 앞뒤 공백을 지운 뒤 검사합니다.
- 한 줄짜리 칸(이름, 이메일 등)에 줄바꿈 같은 제어 문자가 있으면 `invalid` 입니다.

`POST /reviews` 폼 칸 (본문 최대 16MB):

| 칸 | 값 |
| --- | --- |
| `name` | 닉네임 1~20자 |
| `menuId`, `menuName` | 이용한 메뉴 (선택, ~80자 · ~100자). id 가 비면 이름도 버림 |
| `body` | 후기 10~1500자 (줄바꿈 가능) |
| `page` | 보낸 페이지 (선택, 200자 넘으면 잘라서 저장) |
| `turnstileToken` | Turnstile 토큰 |
| `images` | 사진 파일 0~5개, 장당 4MB · 긴 변 4096px 이하. 파일 앞부분으로 JPEG · PNG · WebP 만 받음(가로 · 세로를 읽을 수 없으면 거절) |

응답은 `/apply` 와 같은 모양입니다(`200 {"ok":true,"id"}`, `400 fields`, `403 origin/bot`, `500 server`).
더해서 `413 {"ok":false,"error":"too_large"}`(16MB 초과), `429` 는 같은 IP 에서 최근 1시간 안에 **3번** 넘게 보낼 때(신청과 따로 셈),
`404` 는 후기 표가 아직 없을 때(원격 D1 적용 전)입니다.

### 관리자 (편집기에서 호출, `Authorization: Bearer <ADMIN_KEY>` 필요)

열쇠가 없거나 틀리면 `401 {"ok":false,"error":"auth"}`. CORS 는 쓰지 않습니다(서버끼리 호출).

| 방법 | 주소 | 응답 |
| --- | --- | --- |
| GET | `/admin/ping` | `{"ok":true,"unread":n,"total":n,"reviewsPending":n}` (후기 표가 없으면 `reviewsPending: 0`) |
| GET | `/admin/applications?limit=100&before=<ISO 시각>` | `{"ok":true,"items":[...],"unread":n}` 최신순, limit 최대 200. `before` 가 날짜가 아니면 `400 fields:["before"]` |
| PATCH | `/admin/applications/:id` 본문 `{"read":true}` | `{"ok":true}` / 없는 ID 면 `404` / read 가 true·false 가 아니면 `400 fields:["read"]` |
| DELETE | `/admin/applications/:id` | `{"ok":true}` (이미 없어도 `ok`) |
| POST | `/admin/applications/:id/resend` | `{"ok":true,"mailStatus":"sent"\|"failed","mailError":string\|null}` / 없는 ID 면 `404` |
| GET | `/admin/settings` | `{"ok":true,"notifyEmail":string\|null}` (편집기에서 저장한 주소, 없으면 null) |
| PUT | `/admin/settings` 본문 `{"notifyEmail":"a@b.com"}` | `{"ok":true}` / 형식이 틀리면 `400 fields:["notifyEmail"]` / `null` 을 보내면 저장된 주소를 지우고 `NOTIFY_TO` 로 되돌림 |

`items` 의 한 건:

```ts
{
  id: string; createdAt: string;          // UTC ISO 시각
  packageId: string; packageName: string; tier: string | null;
  name: string; email: string; discord: string | null;
  message: string; page: string | null;
  read: boolean;
  mailStatus: "pending" | "sent" | "failed";
  mailError: string | null;               // 최대 300자
}
```

후기 관리자 API:

| 방법 | 주소 | 응답 |
| --- | --- | --- |
| GET | `/admin/reviews?limit=100` | `{"ok":true,"items":[...],"pending":n}` 최신순. 한 건: `{ id, createdAt, name, menuId, menuName, body, imageCount, page, read, status: "pending"\|"published", itemId, publishedAt }` |
| GET | `/admin/reviews/:id/images/:n` | 사진 바이트 (`n` = 1부터, 알맞은 Content-Type). 없으면 `404` |
| PATCH | `/admin/reviews/:id` 본문 `{"read":true}` 또는 `{"status":"published","itemId":"rv_..."}` | `{"ok":true}` / 공개 표시는 `itemId` 필수(`400 fields:["itemId"]`) / 없는 ID 면 `404` |
| DELETE | `/admin/reviews/:id` | 행과 R2 사진을 모두 지움. `{"ok":true}` (이미 없어도 `ok`) |

후기 표가 아직 없으면(원격 D1 적용 전) 후기 관리자 API 는 `404` 로 답합니다.

알림 메일 받는 주소는 **설정의 notifyEmail → 없으면 `NOTIFY_TO`** 순서로 정해집니다.

## 메일 보내기

- 기본: Cloudflare **Email Routing** (`MAILER` 바인딩). 메일 원문을 직접 만듭니다.
  - UTF-8, 글/HTML 두 가지 본문(multipart/alternative), base64, 한글 제목·이름은 RFC 2047 인코딩
  - 보내는 사람: `"Yerin 사이트" <MAIL_FROM>`, 받는 사람: 알림 주소
  - **답장 주소(Reply-To)는 신청자** → 메일에서 "답장"을 누르면 신청자에게 바로 갑니다.
  - 제목: `[패키지 신청] <패키지 이름> · <신청자 이름>`
- 대안: 비밀값 `RESEND_API_KEY` 가 있으면 **Resend** 로 보냅니다 (Resend 에서 보내는 도메인 인증 필요).
  Email Routing 의 "인증된 주소에만 발송" 제한이 불편할 때 쓸 수 있습니다.
- 실패하면 신청서에 `mailStatus: "failed"` 와 사유가 남고, 편집기에서 "다시 보내기"를 할 수 있습니다.
- 후기 알림: 제목 `[후기 도착] <닉네임>`, 본문에 메뉴 · 글 앞 200자 · 사진 수(사진은 붙이지 않음). 답장 주소는 보내는 주소입니다.
  실패해도 후기는 저장되고 기록만 로그에 남습니다.

## 매일 정리 (cron)

`wrangler.jsonc` 의 `"0 18 * * *"` = 매일 18:00 UTC = **한국 시간 새벽 3시**.

- `RETENTION_DAYS`(기본 365일)보다 오래된 신청서 삭제
- 2일 지난 신청 횟수 기록 삭제
- 공개한 지 30일 지난 후기 삭제(사이트 내용에 이미 옮김), 공개하지 않은 후기는 `RETENTION_DAYS` 지나면 삭제. R2 사진을 먼저 지우고 행을 나중에 지움(사진 지우기가 실패하면 행이 남아 다음 날 다시 시도)

## 개인정보 메모

- 신청서는 **D1 에만** 저장되고 보관 기간이 지나면 자동 삭제됩니다. (알림 메일 사본은 받은 메일함에 남습니다)
- IP 주소는 저장하지 않습니다. `IP_SALT` 와 섞은 SHA-256 해시만 횟수 제한용으로 2일간 보관합니다.
- 로그에는 신청 내용이 아니라 신청 ID 와 오류 메시지만 남깁니다.
- 후기 사진은 공개 주소가 없는 R2 버킷에 두고, 관리자 열쇠로만 읽을 수 있습니다. 공개한 후기는 사이트 저장소(공개 GitHub)에 남습니다.
- 관리자 열쇠는 주인 PC 와 Worker 비밀값에만 둡니다.

## 개발용 명령

| 명령 | 하는 일 |
| --- | --- |
| `npm run dev` | 로컬 실행 |
| `npm run deploy` | 배포 |
| `npm run db:init:local` | 로컬 D1 에 표 만들기 |
| `npm run db:init:remote` | 실제 D1 에 표 만들기 |
| `npm test` | 단위 테스트 |
| `npm run typecheck` | 타입 검사 |
| `npx wrangler deploy --dry-run --outdir .wrangler/dry` | 로그인 없이 묶기(번들)만 확인 |
