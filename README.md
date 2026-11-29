<div align="center">

<img src="assets/mallang-happy.png" width="140" alt="말랑 마스코트">

# 말랑

**교내 디지털 클린 사용 문화를 위한 서비스**

학교 기기로 보는 인터넷 글 속 욕설과 비꼬는 말을 부드럽게 바꿔 보여 주는 크롬 확장<br>
디지털새싹 문제해결 경진대회 2026 C.O.D.E. · 트랙3 상상 · 팀 말랑 (서울인공지능고등학교)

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
<td><b>올리기 전에 한 번 더</b><br>댓글을 쓰다 손을 멈추면 상처가 될 말인지 살펴보고 바꿔 쓸 문장을 제안해요. 올리는 건 막지 않아요.</td>
</tr>
<tr>
<td align="center"><img src="assets/mallang-happy.png" width="56" alt=""></td>
<td><b>반별 클린 랭킹</b><br>한 달 동안 반 기기에서 본 글 가운데 공격적이지 않은 글의 비율로 반 순위를 매겨요. 욕한 학생을 찾는 대신 잘한 반을 칭찬해요. 학생에게는 1~3등과 자기 반만 보여요. 반 숫자가 학생 한 사람의 숫자가 되지 않도록, 하루에 기기 다섯 대 이상이 쓴 날이 있는 반부터 점수가 나와요.</td>
</tr>
</table>

<br>

## 계정

| | 들어오는 법 | 할 수 있는 일 |
|---|---|---|
| 선생님 | 이메일 + 비밀번호로 가입 | 반 만들기, 반 코드 나눠 주기, 차단 목록·강도 고정·끄기 허용·학교 시간만 세기 정하기, 랭킹 보기, 학생 내보내기 |
| 학생 | 반 코드 6자리 + 별명 | 순화·차단은 늘 동작, 우리 반 순위 보기, 선생님이 허락하면 잠깐 끄기 |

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

| 반 | 클린 랭킹 |
|:---:|:---:|
| <img src="docs/shots/dash-classes.png" alt="반 목록"> | <img src="docs/shots/dash-rank.png" alt="반별 클린 랭킹"> |

### 학생 팝업

| 반 코드로 들어오기 | 들어온 뒤 |
|:---:|:---:|
| <img src="docs/shots/popup-join.png" width="300" alt="반 코드 입력"> | <img src="docs/shots/popup-student.png" width="300" alt="학생 팝업"> |

<br>

## 어떻게 동작하나요

```
화면의 글 ─┬─ 욕설 사전 ──────────────→ 바로 가림
           └─ 댓글·게시글처럼 보이는 글 → 서버(judge) → Claude Haiku → 바꾼 문장 / 가림 / 그대로
```

- **기다리는 동안은 흐리게 둬요.** 판정을 기다리는 댓글은 흐리게만 두고(사전에 걸린 글은 아예 가리고), 한곳에만 "말랑이 글을 살펴보는 중이에요"를 띄워요. 글마다 따로 표시를 달지 않아요.
- **같은 글은 같은 결과예요.** 판정은 글의 지문(sha256)으로 서버에 30일 저장해서, 새로고침해도 다른 반에서 봐도 똑같이 보여요.
- **AI가 틀려도 욕은 보이지 않아요.** 바꾼 문장에 욕이 남았거나 AI가 답을 거절하면 가려요. AI 연결이 끊기면 "AI 연결에 문제가 있어 욕설만 가리고 있어요"로 알리고 사전만으로 동작해요.
- **주요 메일, 웹 메신저, 은행·결제, 관공서·학교 업무, 문서 도구 사이트와 쪽지·대화 화면에서는 돌지 않아요.** 목록은 `manifest.json`의 `exclude_matches`에 있어요. 비밀번호 칸이 있는 화면에서는 글을 AI에 보내지 않고, 욕설만 기기 안에서 가려요.

## 보내는 것과 남기는 것

- AI에 보내는 건 **글 본문뿐**이에요. 누가 썼는지, 어느 사이트인지, 누가 보고 있는지는 보내지 않아요.
- 서버에 남는 건 **반별 하루 숫자**(살펴본 글 수, 공격적인 글 수 같은 것), 반에 들어올 때 적은 **별명·들어온 날·마지막으로 쓴 날**, **선생님 계정**(이메일·이름·학교), 지나치게 쓰는 걸 막으려고 둔 **기기별 오늘 합계**(어떤 글이었는지는 없음), 그리고 **판정 결과**(글에서 공격적인 부분과 바꾼 문장, 30일까지만)예요.
- 글 전체, 누가 무엇을 봤는지, 어느 사이트였는지는 남기지 않아요. 학생이 쓰는 중인 글은 판정 결과도 남기지 않아요.
- Claude API 키는 서버에만 있어요. 학생·선생님 브라우저에는 키가 없어요.
- 자세한 규칙은 [`supabase/README.md`](supabase/README.md)에 있어요.

<br>

## 설치 (시험해 보기)

1. 이 레포를 내려받아요.
2. 크롬 주소창에 `chrome://extensions` → 오른쪽 위 **개발자 모드** 켜기
3. **압축해제된 확장 프로그램을 로드합니다** → 이 폴더 선택
4. 툴바의 말랑 아이콘 → 선생님은 가입, 학생은 반 코드 입력

서버 주소는 `src/config.js`에 있어요. 비어 있으면 로그인 없이 욕설 사전으로 가리기만 해요.

## 서버 올리기

```bash
npx supabase login
```

```bash
./scripts/deploy.sh <project-ref>
```

표·함수를 올리고, AI 판별 함수(`judge`)를 올리고, 확장이 볼 주소와 공개 키를 `src/config.js`에 적어요.
마지막으로 Supabase 대시보드 → Edge Functions → Secrets에 `ANTHROPIC_API_KEY`를 넣어요.

## 내 컴퓨터에서 돌려 보기

도커만 있으면 돼요. Claude는 가짜(`scripts/fake-claude.mjs`)로 바꿔 끼워서 키 없이 돌아가요.

```bash
./scripts/local-stack.sh up
```

가상 학교 계정은 [`supabase/.env.example`](supabase/.env.example)에 있어요. 확장을 내 컴퓨터 서버에 붙이려면 `./scripts/local-stack.sh env`가 알려 주는 주소와 키를 `src/config.js`에 넣어요.

## 테스트

```bash
node test/filter.test.mjs
```

```bash
node test/server.test.mjs
```

```bash
PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 node test/e2e.cjs
```

```bash
node test/ui.cjs
```

```bash
node test/flow.cjs
```

| 파일 | 확인하는 것 |
|---|---|
| `filter.test.mjs` | 우회 표기(초성·자모 분리·띄어쓰기·반복) 되돌리기와 사전 대조, 잘못 가리던 문장 |
| `server.test.mjs` | 계정·반·학생·랭킹·권한·AI 판별·한도 — 띄워 둔 서버에 실제 요청 |
| `e2e.cjs` | 확장을 크롬에 올려 순화·가림·읽는 중·작성 도우미·차단·AI 실패 |
| `ui.cjs` | 팝업과 관리 화면의 흐름과 모양(밝게·어둡게) |
| `flow.cjs` | 진짜 서버 + 선생님 브라우저 + 학생 브라우저로 가입부터 계정 삭제까지 |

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
| `scripts/` | 서버 올리기, 내 컴퓨터 서버, 가짜 Claude |
| `eval/` | 판정 품질 재기 |
| `test/` | 위 테스트들 |

## 팀 말랑

서울인공지능고등학교

| | 이름 |
|---|---|
| 팀장 | 박서준 |
| 팀원 | 백준오 |
| 팀원 | 서재호 |
| 지도교사 | 문서연 |

<br>

<div align="center">
<img src="docs/mascot.png" width="480" alt="말랑 마스코트 네 포즈">
</div>
