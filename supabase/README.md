# 말랑 서버

로그인, 반, 차단 목록, 반별 클린 랭킹, AI 판별을 맡는 서버예요. Supabase(Postgres + Edge Function) 위에서 돌아요.

- 표는 모두 잠가 두고(RLS 켜고 정책 없음), 확장은 **아래 함수(RPC)만** 불러요.
- 서버에 남는 건 두 가지예요.
  - **반별 하루 숫자** — 살펴본 글 수, 공격적인 글 수, 바꿔 보여 준 횟수, 그날 쓴 기기 수 같은 숫자예요.
  - **판정 결과** — 같은 글을 모두에게 똑같이 보여 주려고, 글의 지문(sha256)과 함께 30일 저장해요. 판정 결과에는 글에서 공격적인 부분(`evidence`)과 바꾼 문장(`rewrite`)이 들어 있어요.
- 글 전체, 누가 봤는지, 어느 사이트였는지는 남기지 않아요. 학생이 쓰는 중인 글은 판정 결과도 저장하지 않아요.
- Claude API 키는 서버에만 있어요(Edge Function 비밀 값 `ANTHROPIC_API_KEY`). 학생·선생님 브라우저에는 키가 없어요.

## 계정

| | 로그인 | 토큰 |
|---|---|---|
| 선생님 | 이메일 + 비밀번호 | `t_…` (60일) |
| 학생 | 반 코드 6자리 + 이름 | `s_…` (반에서 나가거나 선생님이 내보낼 때까지) |

토큰은 서버에 지문(sha256)으로만 저장해요. 비밀번호는 bcrypt로 저장해요.
반 코드는 `ABCDEFGHJKMNPQRSTUVWXYZ23456789` 31글자에서 6자리(헷갈리는 I·L·O·0·1 제외)예요.

## 부르는 법

```
POST {url}/rest/v1/rpc/{함수}        headers: apikey: {key}, Authorization: Bearer {key}, Content-Type: application/json
POST {url}/functions/v1/judge        headers: 같음
```

모두 POST로 불러요. 실패하면 HTTP 400과 `{"message": "코드"}` 가 와요(judge는 아래 표). 코드는 아래 목록 그대로예요.

| 코드 | 뜻 |
|---|---|
| `AUTH` | 토큰이 없거나 만료됐거나, 반에서 내보내졌어요 |
| `BAD_EMAIL` `WEAK_PASSWORD` `NAME_REQUIRED` | 입력값 오류(비밀번호는 8~72자. 이름은 비었거나 너무 김 — 반 이름 30자, 학생·선생님 이름 20자, 학교 40자) |
| `EMAIL_TAKEN` `NAME_TAKEN` | 이미 있는 이메일 / 같은 이름의 반 |
| `BAD_LOGIN` | 이메일이나 비밀번호가 틀림 |
| `BAD_RECOVERY` | 이메일이나 복구 코드가 틀림 |
| `LOCKED` | 비밀번호를 다섯 번 틀려 잠김(길어야 10분). 틀린 그 기기 쪽만 잠겨요 |
| `SLOW_DOWN` | 같은 인터넷 주소에서 너무 많이 틀림(아래 "틀린 횟수 세기") |
| `BAD_CODE` | 없는 반 코드 |
| `CLASS_FULL` `LIMIT` | 반 자리 60개가 모두 오늘 쓴 기기 / 반 개수(60)·차단 줄 수(500) 초과 |
| `NOT_FOUND` | 내 것이 아닌 반·학생 |
| `BAD_REQUEST` | 값의 모양이 틀림(강도가 1~3이 아님, 달이 `2026-11` 꼴이 아님) |

## 함수 (RPC)

모든 인자는 이름으로 보내요. 돌려주는 값은 JSON이에요.

### 선생님 계정

| 함수 | 인자 | 돌려주는 값 |
|---|---|---|
| `teacher_signup` | `p_email, p_password, p_name, p_school` | `{token, recovery, me}` — `recovery`는 이때 한 번만 보여요 |
| `teacher_login` | `p_email, p_password` | `{token, me}` |
| `teacher_reset` | `p_email, p_recovery, p_password` | `{token, recovery, me}` — 복구 코드도 새로 나와요 |
| `teacher_me` | `p_token` | `me` |
| `teacher_update` | `p_token, p_name, p_school` | `me` |
| `teacher_password` | `p_token, p_old, p_new` | `null` — 다른 기기는 로그아웃돼요 |
| `teacher_logout` | `p_token` | `null` |
| `teacher_delete` | `p_token, p_password` | `null` — 계정과 반·학생·기록을 모두 지워요 |

선생님 `me`:

```json
{
  "role": "teacher", "email": "t@school.kr", "name": "문서연", "school": "서울인공지능고등학교",
  "policy": { "blocklist": ["*casino*"], "level_lock": null, "allow_pause": false, "school_hours_only": false },
  "min_users": 5,
  "classes": [
    { "id": "uuid", "name": "1학년 3반", "code": "K7M2QX", "members": 24, "users": 19, "small": false,
      "today": { "seen": 310, "attack": 12, "softened": 9, "hidden": 3,
                 "coach_shown": 4, "coach_fixed": 2, "coach_edited": 1, "blocked": 0, "flagged": 1 } },
    { "id": "uuid", "name": "코딩 동아리", "code": "R4TN8B", "members": 3, "users": 2, "small": true, "today": null }
  ]
}
```

- `members`는 반에 들어온 기기 수(명단), `users`는 **오늘** 말랑을 쓴 기기 수예요.
- **오늘 쓴 기기가 `min_users`(5)대가 안 되면 `today`는 `null`이고 `small`이 `true`예요.** 한두 명뿐인 반은 "반 숫자"가 곧 그 학생 한 사람의 숫자라서 보여 주지 않아요. 0으로 보여 주지 말고 "오늘 학생 다섯 명 이상이 쓰면 숫자가 보여요"처럼 알려 주세요.

가입은 누구나 할 수 있고, 이메일이 진짜인지·선생님이 맞는지는 확인하지 않아요. 그래서 AI 비용은 계정이 아니라 **서비스 전체 하루 한도**가 막아요(아래 "하루 한도").

### 틀린 횟수 세기

- 로그인: 같은 이메일을 같은 인터넷 주소에서 10분 안에 다섯 번 틀리면 그 주소에서만 `LOCKED`예요. 남이 일부러 틀려도 선생님은 자기 자리에서 로그인할 수 있어요. 주소를 바꿔 가며 틀리는 건 이메일 하나에 10분 50번까지만 받고, 넘으면 모두 `LOCKED`예요. 없는 이메일도 똑같이 세요.
- 로그인한 뒤 비밀번호 확인(`teacher_password`, `teacher_delete`)은 따로 세요. 다섯 번 틀리면 `LOCKED`.
- 맞히면 그 주소에서 틀린 횟수는 지워져요.
- `SLOW_DOWN`은 인터넷 주소 하나가 10분에 넘으면 나와요: 틀린 로그인 300번, 틀린 반 코드 600번, 틀린 복구 30번, 가입 시도 100번. 학교 전체가 주소 하나로 나가도 걸리지 않게, 가입 말고는 **틀린 것만** 세요.
- 인터넷 주소는 IPv6이면 앞 64비트로 봐요.
- GET으로 부르면 횟수를 남길 수 없어서, 비밀번호·반 코드·복구 코드를 확인하는 함수는 GET에 늘 `LOCKED`나 `SLOW_DOWN`으로 답해요.

`classes`는 만든 순서예요. `level_lock`은 `null`(학생이 고름) 또는 1·2·3이에요.
`school_hours_only`가 `true`면 평일 8시~17시(한국 시간)에 본 글만 `seen`·`attack`에 세요(순화와 차단은 늘 동작해요). 집에 가져가는 기기까지 세지 않으려는 설정이고, 서버가 판정할 때 시각을 보고 적용해요.

### 반과 학생 관리 (선생님 토큰)

| 함수 | 인자 | 돌려주는 값 |
|---|---|---|
| `class_create` | `p_token, p_name` | 반 하나(위 `classes` 원소 모양). 이름은 30자까지 |
| `class_rename` | `p_token, p_class, p_name` | 반 하나 |
| `class_new_code` | `p_token, p_class` | 반 하나(코드만 바뀜 — 이미 들어온 학생은 그대로) |
| `class_delete` | `p_token, p_class` | `null` — 학생·기록도 함께 지워져요 |
| `member_list` | `p_token, p_class` | `[{id, name, joined: "2026-11-29", last_seen: "2026-11-29"|null}]` |
| `member_remove` | `p_token, p_member` | `null` |
| `policy_set` | `p_token, p_blocklist (text[]), p_level_lock (int|null), p_allow_pause (bool), p_school_hours_only (bool)` | `policy` |

### 학생

| 함수 | 인자 | 돌려주는 값 |
|---|---|---|
| `student_join` | `p_code, p_name, p_old_token (없어도 됨)` | `{token, me}` |
| `student_sync` | `p_token, p_stats (json|null)` | `{me, rank}` |
| `student_leave` | `p_token` | `null` |

학생 `me`:

```json
{ "role": "student", "name": "서준", "class": { "id": "uuid", "name": "1학년 3반" },
  "school": "서울인공지능고등학교",
  "policy": { "blocklist": ["*casino*"], "level_lock": 2, "allow_pause": false, "school_hours_only": false } }
```

학생 이름은 실명이 아니어도 돼요(별명이나 번호, 20자까지). 선생님이 기기를 구분하는 데만 써요.

다시 들어올 때는 갖고 있던 토큰을 `p_old_token`으로 같이 보내요. 같은 반이면 자리를 새로 쓰지 않고 그 자리를 이어 써요(토큰은 새로 나오고 예전 토큰은 못 써요). 다른 반으로 옮기면 예전 반의 자리는 비워요.
반 자리는 60개예요. 꽉 찼을 때 새로 들어오면 이 순서로 한 자리를 비우고 들여보내요: ① 들어오기만 하고 10분 넘게 한 번도 안 쓴 자리 ② **오늘 안 쓴 자리** — 가장 오래 안 쓴 것부터(같은 이름이 있으면 그 자리 먼저) ③ 오늘 쓴 자리 가운데 같은 이름의 자리. 그런 자리가 없을 때만 `CLASS_FULL`이에요.
켤 때마다 저장소가 지워지는 컴퓨터실 PC는 예전 토큰을 낼 수 없어 수업마다 새 자리로 들어오는데, ② 덕분에 수업이 하루 한 번이면 이름이 매번 달라도 반이 막히지 않아요. 하루에 같은 반이 두 번 넘게 새로 들어오면(그날 쓴 자리만으로 60이 차면) 이름이 같을 때만 들어올 수 있어요. 자리를 비워도 반 숫자와 랭킹은 반에 붙어 있어 그대로예요. 비워진 자리의 토큰은 `AUTH`가 돼요.
`member_list`의 `last_seen`은 그 기기가 `student_sync`나 `judge`를 마지막으로 부른 날이고, 들어오기만 했으면 `null`이에요.

`p_stats`는 지난 동기화 뒤에 **늘어난 만큼**이에요. 없는 칸은 0으로 봐요.

```json
{ "softened": 2, "hidden": 1,
  "coach_shown": 2, "coach_fixed": 1, "coach_edited": 0, "coach_kept": 1, "blocked": 0, "flagged": 0 }
```

- **`seen`(살펴본 글)과 `attack`(그중 공격적인 글)은 기기가 보내지 않아요. 보내도 서버가 읽지 않아요.** 서버가 `judge`에서 직접 세요(아래 "AI 판별"의 "숫자 세기"). 그래서 AI가 판정하지 않은 글(로그인 전, AI 장애, 한도 초과)은 세지 않아요.
- `softened` 바꿔 보여 준 글, `hidden` 가린 글 — 한 번에 500, 기기 하나가 하루에 3,000까지. 넘는 만큼은 버려요.
- 아래 여섯 칸은 한 번에 50, 기기 하나가 하루에 300까지예요.
- `coach_shown` 쓰기 전에 말랑이 말을 건 횟수. 그 뒤는 셋 중 하나예요:
  `coach_fixed` "바꾸기"를 누름 · `coach_edited` 스스로 고쳐서 공격적인 말이 없어짐 · `coach_kept` "그대로 쓰기"를 누름
- `blocked` 막아 둔 사이트가 열리려던 횟수
- `flagged` "문제없는 글이에요"를 누른 횟수(말랑이 잘못 바꿨다고 알려 준 횟수)

`rank`(이번 달 우리 반):

```json
{ "month": "2026-11", "score": 98.7, "prev_score": 98.3, "place": 2, "of": 6, "seen": 1240, "min_seen": 100,
  "small": false, "min_users": 5 }
```

글이 `min_seen`개가 안 되면 `place`와 `score`는 `null`이에요. `prev_score`는 지난달 점수(없으면 `null`)예요.
이번 달에 쓴 기기가 하루도 `min_users`(5)대에 닿지 않았으면 `small`이 `true`이고 `score`·`place`·`seen`이 모두 `null`이에요("친구 다섯 명이 함께 쓰면 점수가 나와요").
화면에는 3등 안일 때만 등수를 보여 주고, 그 밖에는 점수와 지난달보다 얼마나 올랐는지만 보여 줘요.

### 랭킹 (선생님·학생 토큰 모두)

`ranking(p_token, p_month)` — `p_month`는 `"2026-11"` 또는 `null`(이번 달).

```json
{ "month": "2026-11", "months": ["2026-11", "2026-10"], "min_seen": 100, "min_users": 5,
  "school": { "seen": 6200, "attack": 81, "score": 98.7, "prev_score": 98.1 },
  "improved": "uuid 또는 null",
  "rows": [
    { "class_id": "uuid", "name": "1학년 3반", "seen": 1240, "attack": 16,
      "coach_shown": 9, "coach_fixed": 5, "coach_edited": 2, "blocked": 1,
      "score": 98.7, "prev_score": 98.3, "place": 1, "small": false, "mine": true },
    { "class_id": "uuid", "name": "코딩 동아리", "seen": null, "attack": null,
      "coach_shown": null, "coach_fixed": null, "coach_edited": null, "blocked": null,
      "score": null, "prev_score": null, "place": null, "small": true, "mine": false }
  ] }
```

- **클린 점수** = 살펴본 글 가운데 공격 없는 글의 비율 × 100 (소수 첫째 자리). `(seen − attack) ÷ seen × 100`
- 점수가 같으면 고쳐 쓴 횟수(`coach_fixed + coach_edited`)가 많은 반이 앞이에요. 그래도 같으면 같은 등수예요.
- 글이 100개가 안 된 반은 `score`·`place`가 `null`이고 맨 뒤에 와요.
- **그 달에 쓴 기기가 하루도 5대(`min_users`)에 닿지 않은 반은 `small: true`이고 숫자 칸이 모두 `null`이에요.** 등수에서 빠지고, `school` 합계와 `improved`에도 들어가지 않아요(학교 합계에서 다른 반을 빼서 알아낼 수 없게). 하루 최대로 보는 건, 날마다 더하면 한 학생이 여러 번 세지기 때문이에요. 아무도 안 쓴 반도 `small`이에요.
- `school`은 `small`이 아닌 반을 모두 합친 숫자, `improved`는 지난달보다 점수가 가장 많이 오른 반이에요(두 달 모두 점수가 있고 오른 반이 있을 때만).
- **학생 토큰**에는 자기 반과, 3등 안이면서 꼴찌는 아닌 반만 `rows`에 담겨요(등수가 있는 반이 N개면 위에서 min(3, N−1)등까지). 반이 두세 개뿐인 학교에서도 꼴찌 반이 어디인지는 다른 반 학생에게 가지 않아요. `place`는 서버가 매긴 등수 그대로이니 `rows`의 순서로 등수를 다시 매기지 마세요. 선생님 토큰에는 모든 반이 담겨요.
- 달은 한국 시간 기준이에요. `months`는 기록이 있는 달(최근 순)이고, 이번 달은 기록이 없어도 들어 있어요.
- 학생 토큰에서는 `improved`가 `rows`에 없는 반을 가리킬 수 있어요(3등 밖이고 자기 반도 아닐 때). 그때는 화면에 표시하지 않아요.
- 누가 봤는지, 누가 썼는지는 저장하지 않아요. 반 숫자만 있어요.

## AI 판별 (Edge Function `judge`)

요청 `{ "token": "s_… 또는 t_…", "texts": ["글", …], "draft": false }` — 한 번에 40개, 글 하나 1000자까지.

- `draft`는 없어도 돼요. **학생이 쓰는 중인 글(쓰기 전 코치)은 `"draft": true`로 보내요.** 그러면 판정을 저장하지도, 저장된 판정을 쓰지도, 반 숫자에 세지도 않아요. Claude에는 매번 새로 물어보니 하루 한도에는 똑같이 들어가요.

응답 `{ "results": [ {severity, type, evidence, keep, rewrite} | null, … ] }` — `texts`와 같은 순서.

| 값 | 뜻 |
|---|---|
| `severity` | 0 공격 없음 · 1 비꼼·무례 · 2 조롱·비하 · 3 욕설·혐오·위협 |
| `type` | 욕설, 조롱, 비하, 외모 비하, 혐오, 비꼼, 위협, 없음 |
| `evidence` | 공격적인 부분(원문 그대로) |
| `keep` | 공격을 빼도 남는 의견이 있는지 |
| `rewrite` | 바꾼 문장(없으면 빈 문자열). 공격만 빼요. 원문에 없는 말은 보태지 않아요 |

`null`은 "이 글은 이번에 판정하지 못했다"예요(빈 글, 한도 초과, 그 글만 실패). 확장은 `null`인 글을 욕설 사전으로만 보고, 나중에 다시 물어봐도 돼요.

**하루 한도에 걸리면** HTTP 200으로, 줄 수 있는 판정(저장된 것, 한도 안에서 물어본 것)은 주고 나머지는 `null`, 그리고 `"quota": true`를 붙여요.

```json
{ "results": [ { "severity": 0, … }, null, null ], "quota": true }
```

`quota`가 붙어 오면 오늘은 새 글을 더 물어보지 않는 게 좋아요(저장된 판정은 한도와 상관없이 계속 받아요). 줄 판정이 하나도 없을 때만 429예요.

실패는 `{ "code": … }` 로 와요.

| HTTP | code | 뜻 |
|---|---|---|
| 401 | `AUTH` | 토큰이 틀림 |
| 429 | `QUOTA` | 오늘 쓸 수 있는 양을 다 썼고, 이 요청에 줄 판정이 하나도 없음 |
| 400 | `BAD_REQUEST` | 요청 모양이 틀림 |
| 503 | `NO_KEY` | 서버에 Claude 키가 없거나(`detail` 없음) 틀림(`detail: "bad_key"`) |
| 502 | `AI` | 새로 물어본 글에서 판정을 하나도 얻지 못함. `detail`: `connection`, `bad_output`, `db`, 또는 Claude가 준 상태와 종류(`"529 overloaded_error"`) |

- 모델은 `claude-haiku-5-5`, 생각은 적게(`effort: low`), 답은 JSON 스키마로 받아요. 공격이 있는 글만 답하게 해서(나머지는 서버가 "공격 없음"으로 채워요) 답이 짧아요.
- 같은 글은 한 번만 물어봐요. 판정 결과를 글의 지문(sha256)과 함께 30일 저장해서, 새로고침해도 다른 기기에서도 똑같이 보여요. 먼저 저장된 판정이 그대로 남고, 30일이 지난 판정은 쓰지 않고 지워요.
- 같은 글을 여러 기기가 동시에 물으면 한 요청만 Claude에 묻고, 나머지는 그 답을 기다렸다가(길어야 12초) 받아요. 그 안에 안 오면 그 글은 `null`이에요.
- 글은 2,000자씩 나눠 한꺼번에 물어요(평범한 댓글 묶음은 한 번). Claude를 한 번 부를 때 25초까지만 기다려요. 묶음이 시간을 넘기거나 거절되면 반으로 나눠 다시 물어요. 요청 하나는 길어야 1분 안에 답해요.
- 글 하나가 끝까지 거절되면 가려요(`severity 3, keep false`). 이 판정은 1시간만 저장해요. 글 하나가 시간을 넘기면 그 글은 `null`이에요.
- Claude의 답이 약속한 모양이 아니면(없는 번호, 같은 번호 두 번) 그 답은 통째로 버리고 저장하지 않아요(`bad_output`).

### 숫자 세기

학생 토큰으로 온 요청이면(그리고 `draft`가 아니면) 서버가 그 반의 오늘(한국 시간) 줄에 더해요.

- `seen` — 이번 요청에서 판정을 받은 글 수(저장된 판정이든 새 판정이든). `null`로 돌아간 글은 세지 않아요.
- `attack` — 그중 `severity`가 2 이상인 글 수. 학생이 고른 강도와는 상관없어요.
- 학교가 "학교 시간에만 세기"를 켰으면 평일 8시~17시에 온 요청만 세요.
- 기기 하나는 하루에 20,000개까지만 세요.
- 선생님 토큰으로 온 요청은 어느 반에도 세지 않아요.

같은 글을 다시 보내면 다시 세요(새로고침할 때마다). 확장은 한 화면에서 같은 글을 한 번만 보내 주세요.

### 하루 한도

새로 Claude에 물어보는 글 수에만 걸려요. 저장된 판정을 다시 받는 건 세지 않아요. 날은 한국 시간으로 바뀌어요.

| 범위 | 하루에 새로 물어볼 수 있는 글 |
|---|---|
| 서비스 전체 | 1,000,000 (`settings` 표의 `ai_daily_cap` 한 칸) |
| 학교 하나(선생님 계정 하나, 모든 반 합쳐서) | 150,000 |
| 반 하나 | 60,000 |
| 학생 기기 하나 | 5,000 |
| 선생님 자기 기기 | 10,000 |

- Claude를 부르기 **전에** 한도에서 먼저 떼어 놓아요. 그래서 요청이 한꺼번에 몰려도 한도를 넘지 않아요.
- Claude에 보낸 글은 호출이 실패해도 센 것으로 둬요. 보내지 못한 글(키 없음, 시간이 모자라 못 보냄)만 돌려놔요.
- 가입을 확인하지 않으니 계정을 많이 만들어도 넘을 수 없는 건 서비스 전체 한도뿐이에요. 운영자는 이 숫자를 Claude 예산에 맞춰 두세요.

```sql
update settings set ai_daily_cap = 300000;
```

## 내 컴퓨터에서 돌리기

도커만 있으면 돼요. 데이터베이스, PostgREST, Edge Function 세 개를 띄우고 가상 학교(반 6개, 두 달 치 숫자)를 채워 넣어요.

```bash
./scripts/local-stack.sh up
```

```bash
./scripts/local-stack.sh env
```

```bash
node test/server.test.mjs
```

```bash
./scripts/local-stack.sh down
```

- `up`은 Claude 대신 가짜 응답기를 붙여요(키 없이 전체 흐름 확인). 진짜 Claude로 보려면 `supabase/.env.local`에 `ANTHROPIC_API_KEY=sk-ant-…` 한 줄을 넣고 `./scripts/local-stack.sh up real`로 띄워요(이 파일은 깃에 올라가지 않아요).
- `env`가 내놓는 주소와 키를 확장의 저장소 `server` 칸에 넣으면 확장이 이 서버를 봐요.
- 쓰고 있는 서버를 그대로 둔 채 하나 더 띄우려면 이름과 포트를 따로 줘요: `STACK=dev2 PORT=54331 ./scripts/local-stack.sh up`, 테스트도 `STACK=dev2 PORT=54331 node test/server.test.mjs`.
- 가상 학교의 로그인 정보와 반 코드는 `supabase/.env.example`에 있어요.

## 실제 서버에 올리기

```bash
./scripts/deploy.sh <프로젝트-ref>
```

표와 함수를 올리고 `judge`를 배포한 뒤, 확장이 볼 주소와 공개 키를 `src/config.js`에 적어 줘요. 그다음 Claude 키를 서버 비밀 값으로 넣으면 끝이에요.

```bash
npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-…
```

- Claude Console → Settings → Spend limits에서 **월 지출 한도를 꼭 걸어 두세요.** 가입이 열려 있고 하루 한도는 글 수로 세서(긴 글은 더 비싸요), 돈을 실제로 막는 건 이 한도예요. 서비스 전체 하루 한도(`settings.ai_daily_cap`)도 예산에 맞춰 낮춰 두세요.
- 시범 운영 중에 선생님 계정을 운영자가 만들어 줄 거라면, 계정을 만든 뒤 가입을 닫을 수 있어요: `revoke execute on function public.teacher_signup(text, text, text, text) from anon, authenticated;` (다시 열 때는 `grant execute … to anon, authenticated;`)
