<div align="center">

<img src="assets/mallang-happy.png" width="140" alt="말랑 마스코트">

# 말랑

**교내 디지털 클린 사용 문화를 위한 서비스**

학교 기기로 보는 인터넷 글 속 욕설과 비꼬는 말을 부드럽게 바꿔 보여 주는 크롬 확장<br>
디지털새싹 문제해결 경진대회 2026 C.O.D.E. · 트랙3 상상 · 팀 말랑 (서울인공지능고등학교)

[소개 사이트](https://mallang-seoulai.vercel.app) · [내려받기와 설치](#설치하기)

</div>

<br>

| 원래 화면 | 말랑을 켠 뒤 |
|:---:|:---:|
| <img src="docs/shots/page-before.png" alt="말랑을 켜기 전 수업 게시판"> | <img src="docs/shots/page-after.png" alt="말랑을 켠 뒤 수업 게시판"> |

수업 중에 다 같이 보는 화면(TV·빔프로젝터·화면 공유)에 욕설 댓글이 뜨면 교실 전체가 그 말을 봐요.
학교는 사이트를 막지만, 막지 않은 사이트의 글 속 욕설은 그대로예요. 댓글을 통째로 가리면 하고 싶었던 말까지 사라지고요.
말랑은 욕설은 바로 가리고, 공격적인 말투는 원래 하려던 말을 남긴 채 바꿔 보여 줘요. 원문은 언제든 한 번 눌러 볼 수 있어요.

<br>

## 말랑이 하는 일

<table>
<tr>
<td width="72" align="center"><img src="assets/mallang-neutral.png" width="56" alt=""></td>
<td><b>모든 사이트의 글을 순화해요</b><br>블로그, 커뮤니티, 뉴스, 유튜브 어디서든 욕설은 사전으로 바로 가리고, 댓글·게시글처럼 보이는 글은 AI(Claude Haiku)가 읽어 말투만 바꿔요. 바뀐 글 옆 <code>말랑</code> 표시를 누르면 원문과 이유가 나와요.</td>
</tr>
<tr>
<td align="center"><img src="assets/mallang-shy.png" width="56" alt=""></td>
<td><b>막아 둔 사이트는 열리지 않아요</b><br>선생님이 <code>*.example.com</code>, <code>*casino*</code> 같은 와일드카드로 차단 목록을 정하면, 반 학생 기기에서 그 사이트 대신 학교 이름과 걸린 규칙이 적힌 안내 화면이 떠요.</td>
</tr>
<tr>
<td align="center"><img src="assets/mallang-surprised.png" width="56" alt=""></td>
<td><b>올리기 전에 한 번 더</b><br>댓글을 쓰다 손을 멈추면 상처가 될 말인지 살펴봐요. 하고 싶은 말이 들어 있으면 바꿔 쓸 문장을 제안하고, 올릴지는 쓰는 사람이 정해요. 욕이나 공격하는 말만 있는 댓글은 올리지 못하게 막아요.</td>
</tr>
<tr>
<td align="center"><img src="assets/mallang-happy.png" width="56" alt=""></td>
<td><b>반별 클린 랭킹</b><br>한 달 동안 반 기기에서 본 글 가운데 공격적이지 않은 글의 비율로 반 순위를 매겨요. 욕한 학생을 찾는 대신 잘한 반을 칭찬해요. 반마다 이번 달 잘한 점도 한 줄씩 보여 줘요(올리기 전에 고쳐 쓴 댓글 수, 지난달보다 오른 점수 같은 것). 학생에게는 1~3등과 자기 반만 보여요. 반 숫자가 학생 한 사람의 숫자가 되지 않도록, 하루에 기기 다섯 대 이상이 쓴 날이 있는 반부터 점수가 나와요.</td>
</tr>
</table>

<br>

## 계정

| | 들어오는 법 | 할 수 있는 일 |
|---|---|---|
| 선생님 | 이메일 + 비밀번호로 가입 | 반 만들기, 반 코드 나눠 주기, Claude API 키 넣기, 차단 목록·강도 고정·끄기 허용·학교 시간만 세기 정하기, 랭킹 보기, 학생 내보내기 |
| 학생 | 반 코드 6자리 + 별명 | 순화·차단은 늘 동작, 우리 반 순위 보기, 선생님이 허락하면 잠깐 끄기 |

AI 순화는 선생님이 관리 화면(설정 → AI 연결)에 넣은 Claude API 키로 돌아요. 그 선생님의 모든 반 학생 기기와 선생님 기기가 이 키를 쓰고, **요금도 이 키의 계정으로 나가요.** 키는 Anthropic의 개발자 화면인 Claude Console → API Keys에서 만들어요(관리자 키나 로그인 토큰은 받지 않아요). 넣을 때 서버가 Anthropic에 키가 맞는지만 물어보고(요금이 나가지 않는 요청) 저장해요. Claude Console의 지출 한도(Spend limits)를 걸어 두면 그보다 많이 나가지 않아요.
키가 없거나, Anthropic이 받지 않게 되거나, 크레딧이 떨어지면 새 글은 욕설 사전으로만 가리고(이미 판정해 둔 글은 그대로 바꿔 보여 줘요) 팝업과 화면에 그 까닭을 알려요.

비밀번호를 잊으면 가입할 때 받은 복구 코드로 다시 정해요. 학교에서 기기를 한꺼번에 관리한다면 관리 정책(`managed_schema.json`의 `classCode`)으로 반 코드를 미리 넣어 둘 수 있어요.

<br>

## 화면

### 바뀐 글과 원문 카드

<img src="docs/shots/page-card.png" width="760" alt="바뀐 글과 원문 카드">

### 남길 말이 없는 글은 가려요

<img src="docs/shots/page-hidden.png" width="760" alt="가린 글">

### 작성 도우미

<img src="docs/shots/page-coach.png" width="760" alt="작성 도우미">

### 막아 둔 사이트

<img src="docs/shots/page-blocked.png" width="760" alt="막아 둔 사이트 안내 화면">

### 선생님 관리 화면

| 반 | 클린 랭킹 | AI 연결 |
|:---:|:---:|:---:|
| <img src="docs/shots/dash-classes.png" alt="반 목록"> | <img src="docs/shots/dash-rank.png" alt="반별 클린 랭킹"> | <img src="docs/shots/dash-ai.png" alt="설정의 AI 연결(Claude API 키)"> |

### 학생 팝업

| 반 코드로 들어오기 | 들어온 뒤 |
|:---:|:---:|
| <img src="docs/shots/popup-join.png" width="300" alt="반 코드 입력"> | <img src="docs/shots/popup-student.png" width="300" alt="학생 팝업"> |

<br>

## 어떻게 동작하나요

```mermaid
flowchart LR
  A[화면의 글] --> B[욕설 사전] --> C[바로 가림]
  A --> D[댓글·게시글처럼 보이는 글] --> E["서버(judge)"] --> F[Claude Haiku] --> G[바꾼 문장 / 가림 / 그대로]
```

- **기다리는 동안은 흐리게 둬요.** 판정을 기다리는 댓글은 흐리게만 두고(사전에 걸린 글은 아예 가리고), 한곳에만 "말랑이 글을 살펴보는 중이에요"를 띄워요. 글마다 따로 표시를 달지 않아요.
- **같은 글은 같은 결과예요.** 판정은 글의 지문(sha256)으로 서버에 30일 저장해서, 새로고침해도 다른 반에서 봐도 똑같이 보여요.
- **AI가 틀려도 욕은 보이지 않아요.** 바꾼 문장에 욕이 남았거나 AI가 답을 거절하면 가려요. AI 연결이 끊기면 "AI 연결에 문제가 있어 욕설만 가리고 있어요"로, 선생님이 Claude 키를 아직 넣지 않았으면 "선생님이 AI 키를 넣으면 말투도 바꿔 줘요 · 지금은 욕설만 가려요"로, 키의 크레딧이 떨어졌으면 "선생님 AI 키의 크레딧이 떨어졌어요 · 지금은 욕설만 가려요"로 알리고 사전만으로 동작해요.
- **주요 메일, 웹 메신저, 은행·결제, 관공서·학교 업무, 문서 도구 사이트와 쪽지·대화 화면에서는 돌지 않아요.** 목록은 `manifest.json`의 `exclude_matches`에 있어요. 비밀번호 칸이 있는 화면에서는 글을 AI에 보내지 않고, 욕설만 기기 안에서 가려요.

## 보내는 것과 남기는 것

- AI에 보내는 건 **글 본문뿐**이에요. 누가 썼는지, 어느 사이트인지, 누가 보고 있는지는 보내지 않아요.
- 서버에 남는 건 **반별 하루 숫자**(살펴본 글 수, 공격적인 글 수 같은 것), 반에 들어올 때 적은 **별명·들어온 날·마지막으로 쓴 날**, **선생님 계정**(이메일·이름·학교), 지나치게 쓰는 걸 막으려고 둔 **기기별 오늘 합계**(어떤 글이었는지는 없음), 그리고 **판정 결과**(글에서 공격적인 부분과 바꾼 문장, 30일까지만)예요.
- 글 전체, 누가 무엇을 봤는지, 어느 사이트였는지는 남기지 않아요. 학생이 쓰는 중인 글은 판정 결과도 남기지 않아요.
- 선생님이 넣은 Claude API 키는 AI 판별 함수(`judge`)가 자기만 아는 비밀값으로 잠근 뒤 서버(Supabase Vault)에 둬요. DB와 DB 기록에는 키 원문이 남지 않고, 잠긴 값을 풀 수 있는 건 판별 함수뿐이에요. 관리 화면에는 앞뒤 몇 글자와 넣은 날만 보여요. 학생·선생님 브라우저에는 키가 없어요. 키를 지우거나 계정을 지우면 함께 지워져요.
- 자세한 규칙은 [`supabase/README.md`](supabase/README.md)에 있어요.

<br>

## 설치하기

말랑 서버에 이미 연결되어 있어서 내려받아 크롬에 올리기만 하면 돼요. 여러 기기에서 써도 같은 서버로 이어져요.

**1. 내려받기**

- [**말랑 내려받기 (ZIP)**](https://github.com/swjun08/mallang/archive/refs/heads/main.zip)를 눌러요. 이 페이지 위쪽 초록색 **Code** → **Download ZIP**과 같아요.
- 받은 파일의 압축을 풀어요. `mallang-main` 폴더가 생겨요. 이 폴더는 지우거나 옮기지 마세요(지우면 말랑도 꺼져요).

**2. 크롬에 올리기**

1. 크롬 주소창에 `chrome://extensions`를 입력해요.
2. 오른쪽 위 **개발자 모드**를 켜요.
3. 왼쪽 위 **압축해제된 확장 프로그램을 로드합니다**를 눌러요.
4. 압축을 푼 `mallang-main` 폴더를 골라요(`manifest.json`이 바로 안에 있는 폴더).
5. 주소창 오른쪽 퍼즐 아이콘 → 말랑 옆 핀을 눌러 툴바에 고정해요.

**3. 시작하기**

- 선생님: 말랑 아이콘 → 아래 **선생님이에요** → 이메일로 가입 → **관리 화면 열기**에서 반을 만들고, 설정 탭 **AI 연결**에 Claude API 키를 넣어요.
- 학생: 말랑 아이콘 → 선생님께 받은 반 코드 6자리와 별명 → **들어가기**

**업데이트할 때**는 새 ZIP을 받아 같은 자리에 덮어쓴 뒤 `chrome://extensions`에서 말랑의 ⟳(새로고침)을 눌러요. 반과 로그인은 그대로 남아요.

> 크롬 웹 스토어에 올리기 전이라 개발자 모드로 설치해요. 학교 기기에 한꺼번에 깔 때는 크롬 관리 정책을 써요.

다른 서버를 쓰려면 아래 **서버 올리기**의 `deploy.sh`가 `src/config.js`의 주소와 공개 키를 바꿔 줘요. 서버 없이 내 컴퓨터에서만 써 보려면 **내 컴퓨터에서 돌려 보기**의 `./scripts/try.sh`를 써요.

## 서버 올리기

```bash
npx supabase login
```

```bash
./scripts/deploy.sh <project-ref>
```

`deploy.sh`는 차례대로 이렇게 해요.

1. 표·함수 올리기: `supabase/migrations/`의 `20261129000000_init.sql` → `20261129100000_ai_key.sql` (이름 순서). 다른 방법으로 `init`을 이미 올린 프로젝트라면 먼저 `npx supabase migration repair --status applied 20261129000000`으로 올린 것으로 적어 둬요.
2. 선생님 키를 잠그는 비밀값 `MALLANG_KEY_SECRET`을 Edge Function 비밀(Secrets)에 처음 한 번만 만들기. 이 값이 없으면 판별 함수가 가진 서버 비밀 키에서 잠금 비밀값을 만들어요. **한 번 정한 뒤에는 바꾸지 마세요.** 바꾸면 넣어 둔 선생님 키를 풀 수 없어서 모두 "맞지 않는 키"가 되고, 선생님마다 다시 넣어야 해요.
3. AI 판별 함수 `judge`를 JWT 검사 없이(`--no-verify-jwt`) 올리기. 확장은 공개 키(`sb_publishable_…`)만 보내고, `judge`가 말랑 토큰으로 직접 확인해요.
4. 확장이 볼 주소와 공개 키를 `src/config.js`에 적기

Claude API 키는 선생님마다 관리 화면에서 넣으니 서버에 넣을 건 없어요. 키를 넣지 않은 학교도 AI로 돌리고 싶을 때만 Supabase 대시보드 → Edge Functions → Secrets에 예비 키 `ANTHROPIC_API_KEY`를 넣어요(그 요금은 운영자 계정으로 나가요). `ANTHROPIC_BASE_URL`은 내 컴퓨터의 가짜 Claude용이라 실제 서버에는 넣지 않아요(127.0.0.1·localhost가 아니면 무시해요).

## 내 컴퓨터에서 돌려 보기

도커와 Node.js(22 이상)만 있으면 돼요. Claude는 가짜(`scripts/fake-claude.mjs`)로 바꿔 끼워서 키 없이 돌아가요. 가상 학교 선생님에게는 가짜 키가 미리 들어가 있어서 관리 화면이 "연결됐어요"로 보여요. 관리 화면의 AI 연결에는 `sk-ant-`로 시작하는 아무 가짜 키나 넣어 볼 수 있어요(`sk-ant-bad`로 시작하면 Anthropic이 받지 않는 키, `sk-ant-low`로 시작하면 크레딧이 떨어진 키로 다뤄요).

```bash
./scripts/local-stack.sh up
```

가상 학교 계정은 [`supabase/.env.example`](supabase/.env.example)에 있어요. DB는 띄울 때마다 처음 상태로 돌아가요. 확장을 내 컴퓨터 서버에 붙이려면 `./scripts/local-stack.sh env`가 알려 주는 주소와 키를 `src/config.js`에 넣어요.
macOS라면 `./scripts/try.sh` 하나로 서버를 띄우고, 그 서버에 붙인 말랑을 올린 크롬 창(따로 된 프로필)까지 열어요. 저장소의 `src/config.js`는 건드리지 않아요.

이미 띄워 둔 서버(기본 54321번 포트)를 그대로 두고 하나 더 띄우려면 이름과 포트를 따로 줘요. 테스트와 `try.sh`에도 같은 값을 줘요.

```bash
STACK=dev2 PORT=54331 ./scripts/local-stack.sh up
```

## 테스트

브라우저 테스트(`e2e`·`ui`·`flow`)는 playwright-core와 테스트용 크롬을 써요. 크롬을 다른 곳에 두었다면 `CHROME=<실행 파일 경로>`로 알려 줘요.

```bash
npm install
npx playwright-core install chromium
```

`server.test.mjs`와 `flow.cjs`는 띄워 둔 내 컴퓨터 서버(`./scripts/local-stack.sh up`)에 실제로 요청해요. 다른 이름·포트로 띄웠다면 같은 `STACK`·`PORT`를 앞에 붙여요. 브라우저 테스트는 화면 사진을 남길 폴더를 인자로 받아요(없으면 임시 폴더).

```bash
node test/filter.test.mjs
```

```bash
node test/server.test.mjs
```

```bash
PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 node test/e2e.cjs
```

`e2e.cjs`는 끝에 진짜 유튜브·인스타그램을 열어 봐요. 인터넷 없이 돌릴 때는 `SKIP_REAL=1`을 붙여 그 단계를 건너뛰어요.

```bash
node test/ui.cjs
```

```bash
node test/flow.cjs
```

| 파일 | 확인하는 것 |
|---|---|
| `filter.test.mjs` | 우회 표기(초성·자모 분리·띄어쓰기·반복) 되돌리기와 사전 대조, 잘못 가리던 문장 |
| `server.test.mjs` | 계정·반·학생·랭킹·권한·AI 판별·선생님 Claude 키(잠금·확인·확인 횟수 제한·Vault·꺼낼 수 있는 사람·크레딧)·한도 — 띄워 둔 서버에 실제 요청 |
| `e2e.cjs` | 확장을 크롬에 올려 순화·가림·읽는 중·작성 도우미·차단·AI 실패·키 없음·크레딧 알림·로그인 토큰 보관 |
| `ui.cjs` | 팝업과 관리 화면의 흐름과 모양(밝게·어둡게) |
| `flow.cjs` | 진짜 서버 + 선생님 브라우저 + 학생 브라우저로 가입·Claude 키 넣기부터 계정 삭제까지 |

<br>

## 폴더

| 경로 | 하는 일 |
|---|---|
| `src/content.js` · `content.css` | 화면의 글 찾기, 판단, 그리기(표시·카드·가림·읽는 중) |
| `src/filter.js` · `dict.js` | 우회 표기 정규화와 욕설 사전 |
| `src/coach.js` | 작성 도우미 |
| `src/background.js` · `api.js` | 서버 호출, 로그인 상태, 정책·차단 규칙 적용, 숫자 보내기 |
| `src/settings.js` | 내가 고른 값과 선생님이 정한 값 합치기 |
| `popup/` | 학생·선생님 팝업 |
| `dashboard/` | 선생님 관리 화면(반·랭킹·설정·보는 것과 남기는 것) |
| `blocked/` | 막아 둔 사이트 안내 화면 |
| `supabase/` | 서버: 표·함수(`migrations/`), AI 판별(`functions/judge/`), 가상 학교(`seed.sql`) |
| `scripts/` | 서버 올리기(`deploy.sh`), 내 컴퓨터 서버(`local-stack.sh`)와 바로 써 보기(`try.sh`), 가짜 Claude |
| `eval/` | 판정 품질 재기 |
| `test/` · `package.json` | 위 테스트들과 브라우저 테스트가 쓰는 꾸러미(확장 자체는 꾸러미 없이 돌아요) |
| `assets/` · `icons/` | 마스코트 그림과 확장 아이콘 |
| `fonts/` | 화면 글꼴(Pretendard)과 그 라이선스 |
| `docs/` · `design/` | 이 문서의 화면 사진과 마스코트 원본 |

## 팀 말랑

서울인공지능고등학교

| | 이름 |
|---|---|
| 팀장 | 박서준 |
| 팀원 | 백준오 |
| 팀원 | 서재호 |
| 지도교사 | 문서연 |

## 라이선스

글꼴 [Pretendard](https://github.com/orioncactus/pretendard)는 SIL Open Font License 1.1을 따라요([`fonts/LICENSE`](fonts/LICENSE)).

<br>

<div align="center">
<img src="docs/mascot.png" width="480" alt="말랑 마스코트 네 포즈">
</div>
