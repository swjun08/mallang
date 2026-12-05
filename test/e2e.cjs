// 확장을 Chromium에 올려 화면을 확인한다. 말랑 서버(supabase/README.md)는 가짜로 바꿔 끼워, 서버 없이도 로그인·판별·반 순위 숫자까지 돈다.
//   PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 node test/e2e.cjs [출력 폴더]
// mock: 유튜브·인스타그램·일반 사이트를 흉내 낸 페이지  real: 진짜 유튜브·인스타그램(SKIP_REAL=1이면 건너뛴다)
// 팝업과 관리 화면은 여기서 보지 않는다(화면 쪽 테스트가 따로 있다). 로그인 같은 부탁은 말랑 화면(차단 안내)에서 메시지로 보낸다.
const { chromium, CHROME } = require('./chrome.cjs');
const path = require('path');
const EXT = path.resolve(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(require('os').tmpdir(), 'mallang-e2e'));
require('fs').mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 가짜 서버 ─────────────────────────────────────────────
const API = 'http://127.0.0.1:54321';
const CODE = 'K7M2QX';
const TEACHER_PW = 'mallang-e2e-1234'; // 가짜 서버가 받아 주는 값(진짜 계정이 아니다)
const policy = { blocklist: ['*blocked-test*'], level_lock: null, allow_pause: false, school_hours_only: false };
const RANK = { month: '2026-11', score: 98.7, prev_score: 98.3, place: 2, of: 6, seen: 1240, min_seen: 100 };
let joinedName = '서준'; // 가짜 서버가 기억하는 학생 이름
const studentMe = () => ({ role: 'student', name: joinedName, class: { id: 'c1', name: '1학년 3반' }, school: '말랑고등학교', policy });
const teacherMe = () => ({ role: 'teacher', email: 't@school.kr', name: '김말랑', school: '말랑고등학교', policy, classes: [] });

// 순화문은 제품 규칙을 그대로 따른다: 공격만 빼고, 칭찬·사과·새 사실을 보태지 않는다(이 화면들이 소개 자료에 쓰인다)
const MOCK = [
  ['뇌가 없나', { severity: 2, type: '조롱', evidence: '뇌가 없나 ㅋㅋ', keep: true, rewrite: '영상이 많이 아쉬웠어요.' }],
  ['ㅈ같', { severity: 3, type: '욕설', evidence: 'ㅈ같네', keep: true, rewrite: '자막 폰트가 영상이랑 잘 안 어울리는 것 같아요.' }],
  ['꺼져', { severity: 3, type: '욕설', evidence: '꺼져', keep: false, rewrite: '' }],
  ['접는 게', { severity: 1, type: '비꼼', evidence: '유튜브 접는 게 낫겠다', keep: true, rewrite: '이 정도면 영상이 많이 아쉬워요.' }],
  ['생각이 없는', { severity: 2, type: '조롱', evidence: '생각이 없는 듯', keep: true, rewrite: '이번 영상은 좀 아쉬웠어요.' }],
];
// force: 진짜 사이트 단계에서는 아는 문장이 없으니, 묶음마다 앞의 세 글을 조롱으로 판정해 화면을 확인한다
function fakeJudge(text, force) {
  for (const [k, r] of MOCK) if (text.includes(k)) return r;
  if (force) return { severity: 2, type: '조롱', evidence: text.slice(0, 6), keep: true, rewrite: '(테스트) 말랑이 바꾼 문장이 이 자리에 보여요.' };
  return { severity: 0, type: '없음', evidence: '', keep: true, rewrite: '' };
}

const COMMENTS = [
  ['@haru_film', '3:12 전환 어떻게 하신 건지 알려 주실 수 있나요? 너무 자연스러워요'],
  ['@hwanan123', '뇌가 없나 ㅋㅋ 이걸 영상이라고 올림?'],
  ['@minchoNo', '자막 폰트 진짜 ㅈ같네 영상이랑 하나도 안 어울림'],
  ['@user-k2x9', '꺼져 진짜 다시는 올리지 마'],
  ['@geunyang', '이 정도면 유튜브 접는 게 낫겠다'],
  ['@yuna.log', '편집 따라 하려고 왔다가 영상 자체가 재밌어서 끝까지 봤네요 ㅋㅋ'],
];
const page = (dark, panel) => `<!doctype html><html lang="ko" ${dark ? 'dark' : ''}><head><meta charset="utf-8"><style>
body{margin:0;padding:24px 40px;font:14px Roboto,'Apple SD Gothic Neo',sans-serif;background:${dark ? '#0f0f0f' : '#fff'};color:${dark ? '#f1f1f1' : '#0f0f0f'};width:860px}
#title{display:flex;align-items:center;gap:32px;margin-bottom:24px} h2{font-size:20px;margin:0}
ytd-commentbox,ytd-comment-view-model{display:block;margin-bottom:24px}
#contenteditable-root{border-bottom:1px solid currentColor;padding:6px 0;outline:0}
#footer{display:flex;justify-content:flex-end;gap:8px;margin-top:8px}#footer span{padding:9px 16px;border-radius:18px;font-weight:600}
#header-author{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600}#published-time-text{font-weight:400;color:#888}
#content-text{display:block;line-height:20px;margin-top:2px}
.av{float:left;width:40px;height:40px;border-radius:50%;background:#bbb;margin-right:16px}ytd-comment-view-model #main{display:flow-root}
</style></head><body>
<ytd-comments-header-renderer><div id="title"><div id="leading-section"><h2 id="count">댓글 ${COMMENTS.length}개</h2></div><div id="additional-section">정렬 기준</div></div></ytd-comments-header-renderer>
<ytd-commentbox><div class="av"></div><div id="main"><div id="creation-box"><div id="contenteditable-root" contenteditable="true"></div></div><div id="footer"><span>취소</span><span id="submit-button" style="background:#065fd4;color:#fff">댓글</span></div></div></ytd-commentbox>
${panel ? '<div id="contents" style="height:220px;overflow-y:auto;border:1px solid #ddd">' : ''}${COMMENTS.map(([who, t]) => `<ytd-comment-view-model><div class="av"></div><div id="main"><div id="header"><div id="header-author"><h3 style="margin:0;font-size:13px">${who}</h3><span id="published-time-text">3시간 전</span></div></div><ytd-expander id="expander"><div id="content"><yt-attributed-string id="content-text"><span>${t}</span></yt-attributed-string></div></ytd-expander><div style="font-size:12px;color:#888;margin-top:6px">좋아요 12 · 답글</div></div></ytd-comment-view-model>`).join('')}${panel ? '</div>' : ''}
</body></html>`;

// 로그인한 인스타그램 댓글 창 구조: [h3 아이디] [본문] [시간 링크(/c/) · 답글 달기], 아래 입력 줄은 form 안의 textarea
const igPage = () => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
body{margin:0;padding:20px;font:14px -apple-system,sans-serif;width:340px} .c{display:flex;gap:12px;margin-bottom:16px} .av{width:32px;height:32px;border-radius:50%;background:#ddd;flex:none}
h3{margin:0;font-size:14px} time,button{color:#737373;font-size:12px;background:none;border:0} .row{display:flex;gap:8px;align-items:center} textarea{flex:1}
</style></head><body><div class="list">${COMMENTS.map(([who, text], i) => `<div class="c"><div class="av"></div><div>
<h3><a href="/${who.slice(1)}/">${who.slice(1)}</a></h3><div><span dir="auto">${text}</span></div>
<div><span dir="ltr"><a href="/p/MOCK/c/${i + 1}/"><time datetime="2026-10-31T00:00:00.000Z">2주</time></a></span><button>답글 달기</button></div></div></div>`).join('')}</div>
<div><section><div class="row"><div class="av"></div><form><textarea aria-label="댓글 달기..." placeholder="댓글 달기..."></textarea><button type="button">게시</button></form></div></section></div></body></html>`;

// 일반 사이트(블로그·뉴스·커뮤니티) 구조: 블록만 있는 문단, <br>로 줄을 나눈 본문, 블록이 섞인 댓글 줄(댓글 자리), 메뉴, 댓글 입력칸
const webPage = () => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
body{margin:0;padding:24px 40px;font:16px/1.7 -apple-system,'Apple SD Gothic Neo',sans-serif;width:640px} nav a{margin-right:12px} .img{height:60px;background:#eee;margin:8px 0} li{margin:8px 0} textarea{display:block;width:100%;height:60px} .u_cbox_delete_contents{display:none}
</style></head><body><nav><a href="#">홈</a><a href="#">뉴스 모아보기</a></nav>
<article><h1>오늘 본 편집 영상 후기</h1>
<p>편집 따라 하려고 왔다가 영상 자체가 재밌어서 끝까지 봤네요</p>
<p>뇌가 없나 ㅋㅋ 이걸 영상이라고 올림?</p>
<div id="body">첫 줄은 평범한 문장입니다<br>꺼져 진짜 다시는 올리지 마<br><div class="img"></div>자막 폰트 진짜 ㅈ같네 영상이랑 하나도 안 어울림</div></article>
<h2>댓글</h2><ul class="comment-list"><li><b>익명</b> <span>이걸 영상이라고 올린 거면 진짜 생각이 없는 듯</span><span class="u_cbox_delete_contents">내가 차단한 이용자의 댓글입니다.</span><div>답글 · 신고</div></li></ul>
<form onsubmit="return false"><textarea aria-label="댓글"></textarea><button type="submit">게시</button></form></body></html>`;

// 문단 나누기가 망가뜨리면 안 되는 구조와, 작성 도우미가 읽으면 안 되는 입력칸
const formsPage = () => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>body{margin:0;padding:24px 40px;font:16px/1.7 sans-serif;width:640px} textarea{display:block;width:100%;height:48px}</style></head><body>
<div id="row" style="display:flex"><span class="label" style="flex:0 0 120px">작성자 이름</span><div>본문 칸입니다</div></div>
<ul><li id="item"><a href="#"><div class="thumb"></div><strong>제목 한 줄입니다</strong></a></li></ul>
<div class="comment-write"><label>댓글 쓰기</label><textarea id="draft1">저장해 둔 내 초안 글</textarea><span class="count">0 / 300자</span><button>올리기</button></div>
<p><label>내용 <textarea id="draft2">초안 둘째 글</textarea></label></p>
<div id="late" class="comments">아직 댓글이 없어요</div>
<ul class="cmt_list"><li><b>익명</b> <span>좋은 글 감사합니다 잘 읽었어요</span> <em>1분 전</em></li></ul>
<form role="search" action="/search"><textarea id="q" name="q" role="combobox" aria-label="검색"></textarea></form>
<form onsubmit="return false"><textarea id="ask" name="content" aria-label="문의 내용"></textarea></form>
</body></html>`;

(async () => {
  const ctx = await chromium.launchPersistentContext(require('os').tmpdir() + '/mallang-e2e-' + Date.now(), {
    executablePath: CHROME,
    headless: true, viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 2, locale: 'ko-KR',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  const log = [];
  const step = (name, ok) => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
  let real = false;
  let calls = 0; // judge를 부른 횟수
  let judgeFail = null; // [HTTP 상태, 코드]를 넣으면 judge가 그렇게 실패한다
  let judgeQuota = false; // 켜면 "한도가 찼지만 아는 글은 답한다": 뇌가 없나만 답하고 나머지는 null, quota: true
  let judgeNoKey = ''; // 까닭(bad_key·no_credit)을 넣으면 "선생님 키로는 못 물었지만 저장된 판정은 준다": 뇌가 없나만 답하고 no_key
  let judgeSlow = 0; // ms를 넣으면 judge가 그만큼 늦게 답한다
  const drafts = []; // draft: true로 온 글(작성 도우미)
  const sentKeys = new Set(); // 판별 요청 본문에 든 칸 이름
  const sentTexts = [];
  const synced = []; // student_sync로 온 숫자들
  const rpcs = []; // 불린 함수 이름과 인자
  const total = (k) => synced.reduce((n, s) => n + (s[k] || 0), 0);

  await ctx.route(`${API}/functions/v1/judge`, async (route) => {
    calls++;
    if (judgeFail) return route.fulfill({ status: judgeFail[0], json: { code: judgeFail[1] } });
    const body = JSON.parse(route.request().postData());
    Object.keys(body).forEach((k) => sentKeys.add(k));
    const { texts, draft } = body;
    (draft ? drafts : sentTexts).push(...texts);
    await sleep(judgeSlow || 1500); // 실제처럼 늦게 — 기다리는 동안의 모습을 확인하려고
    if (judgeQuota) return route.fulfill({ json: { results: texts.map((t) => (t.includes('뇌가 없나') ? fakeJudge(t) : null)), quota: true } });
    if (judgeNoKey) return route.fulfill({ json: { results: texts.map((t) => (t.includes('뇌가 없나') ? fakeJudge(t) : null)), no_key: true, detail: judgeNoKey } });
    await route.fulfill({ json: { results: texts.map((t, i) => fakeJudge(t, real && i < 3)) } });
  });
  await ctx.route(`${API}/rest/v1/rpc/*`, async (route) => {
    const fn = route.request().url().split('/').pop();
    const body = JSON.parse(route.request().postData() || '{}');
    rpcs.push([fn, body]);
    const no = (message) => route.fulfill({ status: 400, json: { code: 'P0001', message } });
    if (fn === 'student_join') {
      if (body.p_code !== CODE) return no('BAD_CODE');
      joinedName = body.p_name;
      return route.fulfill({ json: { token: 's_test', me: studentMe() } });
    }
    if (fn === 'student_sync') {
      if (body.p_stats) synced.push(body.p_stats);
      return route.fulfill({ json: { me: studentMe(), rank: RANK } });
    }
    if (fn === 'teacher_login') return body.p_password === TEACHER_PW ? route.fulfill({ json: { token: 't_test', me: teacherMe() } }) : no('BAD_LOGIN');
    if (fn === 'teacher_me') return route.fulfill({ json: teacherMe() });
    return route.fulfill({ json: null });
  });
  await ctx.route('https://www.youtube.com/mallang-test*', (route) => {
    const u = route.request().url();
    const body = page(u.includes('dark'), u.includes('panel'));
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: u.includes('bare') ? body.replace(/<div id="header">.*?<\/span><\/div><\/div>/g, '') : body });
  });
  await ctx.route('https://www.instagram.com/mallang-test*', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: igPage() }));
  await ctx.route('https://mail.naver.com/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: webPage() }));
  await ctx.route('https://web.whatsapp.com/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: webPage() }));
  await ctx.route('https://login.mallang-test.dev/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: webPage().replace('<nav', '<form><input type="password"></form><nav') }));
  await ctx.route('https://blog.mallang-test.dev/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: webPage() }));
  await ctx.route('https://forms.mallang-test.dev/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: formsPage() }));
  // 글을 나눈 뒤에 비밀번호 칸이 뜨는 화면(로그인 창이 나중에 뜨는 사이트)
  const LATE = '<script>new MutationObserver((_, o) => { if (!document.querySelector("[data-ml-c]")) return; o.disconnect(); document.body.insertAdjacentHTML("beforeend", "<input type=password>"); }).observe(document.documentElement, { subtree: true, attributes: true, childList: true });</script>';
  await ctx.route('https://late.mallang-test.dev/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: webPage().replace('</body>', LATE + '</body>') }));
  await ctx.route('https://www.blocked-test.dev/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: webPage() }));

  let [sw] = ctx.serviceWorkers();
  sw ||= await ctx.waitForEvent('serviceworker');
  const extId = sw.url().split('/')[2];
  const BLOCKED = `chrome-extension://${extId}/blocked/blocked.html`;
  const setStorage = (v) => sw.evaluate((v) => chrome.storage.local.set(v), v);
  const getStorage = (k) => sw.evaluate((k) => chrome.storage.local.get(k), k);
  const forget = () => sw.evaluate(() => chrome.storage.session.clear()); // 판정 기억을 비워 다시 서버에 묻게 한다
  await setStorage({ server: { url: API, key: 'test-key' } });

  // 처음 깔면 시작 화면(관리 화면의 로그인)을 연다. 학교 정책을 읽고 나서 열기 때문에 2~3초 걸릴 수 있다.
  const isStart = (x) => x.url().includes('dashboard/dashboard.html');
  const start = ctx.pages().find(isStart) || await ctx.waitForEvent('page', { predicate: isStart, timeout: 9000 }).catch(() => null);
  step('처음 깔면 시작 화면을 연다', !!start);
  await start?.close(); // 화면 쪽 테스트가 따로 본다. 여기서는 배경에 부탁을 보내지 않게 닫아 둔다

  const p = await ctx.newPage();
  p.on('pageerror', (e) => log.push('[pageerror] ' + e.message));
  const replaced = () => p.evaluate(() => [...document.querySelectorAll('ytd-comment-view-model')].map((el) => el.classList.contains('ml-replaced')));
  const modes = () => p.evaluate(() => [...document.querySelectorAll('ytd-comment-view-model')].map((el) =>
    el.querySelector('.ml-text')?.textContent || (el.querySelector('.ml-blur') ? 'HIDDEN' : 'ORIG')));
  const toastText = () => p.textContent('.ml-toast').catch(() => '');

  // 말랑 화면(차단 안내)에서 배경으로 부탁을 보낸다 — 로그인·관리는 말랑 화면의 부탁만 통한다
  const ext = await ctx.newPage();
  await ext.goto(BLOCKED);
  const bg = (m) => ext.evaluate((m) => chrome.runtime.sendMessage(m), m);


  // 0) README용: 말랑을 끈 화면(원래 댓글)
  await setStorage({ enabled: false });
  await p.goto('https://www.youtube.com/mallang-test');
  await sleep(800);
  await p.screenshot({ path: `${OUT}/0-before.png`, fullPage: true });
  await p.goto('https://blog.mallang-test.dev/post/0');
  await sleep(2500);
  step('꺼 둔 동안: 일반 사이트의 글을 나누지도, 가리지도 않음', (await p.$$('[data-ml-c]')).length === 0 && !(await p.evaluate(() => CSS.highlights.has('ml-early'))));
  await setStorage({ enabled: true });
  await p.waitForSelector('.ml-hidden', { timeout: 4000 }).catch(() => {});
  step('다시 켜면: 열려 있던 화면을 이어서 봄', (await p.$$('[data-ml-c]')).length > 0 && (await p.$$('.ml-hidden')).length === 2);

  // 1) 로그인 전 → 사전에 걸린 것만 가리고, 서버에는 아무것도 보내지 않는다
  await p.goto('https://www.youtube.com/mallang-test');
  await sleep(1500);
  const noKey = await replaced();
  step('로그인 전: 욕설 2개만 가림 ' + JSON.stringify(noKey), JSON.stringify(noKey) === '[false,false,true,true,false,false]');
  step(`로그인 전: 서버에 안 보냄 (${calls})`, calls === 0);
  await p.click('ytd-comment-view-model:nth-of-type(4) [data-ml="show"]');
  await p.click('ytd-comment-view-model:nth-of-type(4) .ml-chip');
  step('로그인 전: 카드가 반 코드 안내', (await p.textContent('.ml-why').catch(() => '')).includes('반 코드로 들어오면'));
  await p.screenshot({ path: `${OUT}/1-no-key.png`, fullPage: true });
  await p.goto('https://www.youtube.com/mallang-test?panel');
  await sleep(1500);
  const pre = await p.evaluate(() => [...document.querySelectorAll('ytd-comment-view-model')].map((el) => !!el.dataset.mlSig));
  step('패널: 상자 아래 댓글도 미리 읽음 ' + JSON.stringify(pre), pre[3] === true);

  // 2) 반 코드로 들어가기 → 선생님이 정한 것과 우리 반 순위를 받는다
  const wrong = await bg({ type: 'mallang:auth', op: 'join', code: 'ZZZZZZ', name: '서준' });
  step('없는 반 코드: 안내 문장 ' + JSON.stringify(wrong.message), wrong.ok === false && wrong.code === 'BAD_CODE' && wrong.message.includes('반 코드'));
  const joined = await bg({ type: 'mallang:auth', op: 'join', code: ' k7m-2qx ', name: ' 서준 ' });
  step('반 코드로 들어감(소문자·기호 섞여도)', joined.ok && joined.me.role === 'student' && joined.me.name === '서준');
  // 들어와 있는 기기가 다시 들어오면 갖고 있던 토큰을 같이 보낸다(서버가 자리를 이어 쓴다). 따로 "나가기"를 부르지 않는다.
  await bg({ type: 'mallang:auth', op: 'join', code: CODE, name: '서준' });
  step('다시 들어올 때: 갖고 있던 토큰을 같이 보냄', rpcs.findLast(([fn]) => fn === 'student_join')[1].p_old_token === 's_test' && !rpcs.some(([fn]) => fn === 'student_leave'));
  await sleep(500);
  const st = await getStorage(['auth', 'policy', 'rank', 'authToken']);
  step('storage: auth·policy·rank', st.auth?.role === 'student' && st.policy?.blocklist[0] === '*blocked-test*' && st.rank?.place === 2 && st.rank?.prev_score === 98.3);
  step('토큰은 content script도 읽는 storage에 두지 않고 일꾼만 여는 IndexedDB에', !('authToken' in st) && (await sw.evaluate(() => token())) === 's_test');
  const movedTok = await sw.evaluate(async () => {
    const was = await token();
    moved = null; // 예전 판에서 막 올라온 것처럼
    await chrome.storage.local.set({ authToken: 's_from_old_version' });
    const got = await token();
    const left = (await chrome.storage.local.get('authToken')).authToken ?? null;
    await setToken(was);
    return [got, left];
  });
  step('예전 판이 storage에 둔 토큰은 한 번 옮기고 지움 ' + JSON.stringify(movedTok), JSON.stringify(movedTok) === '["s_from_old_version",null]');
  const denied = await bg({ type: 'mallang:api', fn: 'class_create', args: { p_name: '몰래 만든 반' } });
  step('학생은 선생님 함수를 못 부름', denied.ok === false && !rpcs.some(([fn]) => fn === 'class_create'));
  // 들어오기 전에 열려 있던 화면도 사전만으로 처리했던 글을 AI로 다시 본다
  await sleep(2500);
  const again = await modes();
  step('들어오면 열려 있던 화면도 다시 봄 ' + JSON.stringify(again.map((m) => m.slice(0, 6))), again[1].startsWith('영상이 많이') && again[3] === 'HIDDEN');
  await forget();
  calls = 0;

  // 3) 기다리는 동안: 줄마다 칩을 달지 않고 흐리게만, 알림은 댓글창 머리 한 줄
  await p.goto('https://www.youtube.com/mallang-test');
  await p.waitForSelector('ytd-comment-view-model.ml-hold', { timeout: 4000 }).catch(() => {});
  step('기다리는 동안: 줄마다 칩 없음', (await p.$$('.ml-chip')).length === 0);
  const holds = await p.evaluate(() => [...document.querySelectorAll('ytd-comment-view-model')].map((el) =>
    el.classList.contains('ml-hold') ? getComputedStyle(el.querySelector('#expander')).filter : el.classList.contains('ml-replaced') ? 'HIDDEN' : ''));
  step('기다리는 동안: 흐리게, 욕설은 가림 ' + JSON.stringify(holds),
    holds.filter((h) => h.includes('blur')).length === 4 && holds[2] === 'HIDDEN' && holds[3] === 'HIDDEN');
  step('기다리는 동안: 머리 줄', (await p.textContent('.ml-status').catch(() => '')).includes('살펴보고 있어요'));
  await p.screenshot({ path: `${OUT}/1b-reading.png`, clip: { x: 0, y: 0, width: 1000, height: 700 } });
  await p.waitForFunction(() => document.querySelector('.ml-status')?.textContent.includes('가렸어요'), null, { timeout: 8000 }).catch(() => {});
  const wayBack = () => p.evaluate(() => [...document.querySelectorAll('.ml-replaced')].every((el) => el.querySelector('.ml-chip, [data-ml="show"]')));
  const m1 = await modes();
  step('바꾼 글마다 원문으로 가는 단추가 있음', await wayBack());
  step('보통: 조롱·욕설 순화, 꺼져는 가림, 비꼼은 그대로 ' + JSON.stringify(m1),
    m1[0] === 'ORIG' && m1[1].startsWith('영상이 많이') && m1[2].startsWith('자막 폰트') && m1[3] === 'HIDDEN' && m1[4] === 'ORIG' && m1[5] === 'ORIG');
  step('묶음 요청 1번 (' + calls + ')', calls === 1);
  await p.screenshot({ path: `${OUT}/2a-after.png`, fullPage: true });
  step('머리 상태 줄', (await p.textContent('.ml-status').catch(() => '')).includes('3개'));

  // 새로고침: 판정 기억에서 바로 같은 결과(서버에 다시 묻지 않는다)
  await p.reload();
  await sleep(1000);
  const m2 = await modes();
  step(`새로고침: 같은 결과, 다시 안 물음 (${calls})`, JSON.stringify(m2) === JSON.stringify(m1) && calls === 1);

  // 4) 칩 → 카드 → 원문 보기
  await p.click('ytd-comment-view-model:nth-of-type(2) .ml-chip');
  await sleep(200);
  await p.screenshot({ path: `${OUT}/2-softened-card.png`, fullPage: true });
  const said = await p.evaluate(() => ({
    why: document.querySelector('ytd-comment-view-model:nth-of-type(2) .ml-why span').textContent,
    chip: document.querySelector('ytd-comment-view-model:nth-of-type(2) .ml-chip').getAttribute('aria-label'),
  }));
  step('카드와 칩: AI가 다시 쓴 문장이라고 밝힘 ' + JSON.stringify(said), said.why.startsWith('AI가 다시 쓴 문장이에요.') && said.chip.includes('AI가 다시 쓴 문장'));
  await p.click('ytd-comment-view-model:nth-of-type(2) [data-ml="flip"]');
  step('원문으로 보기: 사본이 아니라 원래 본문 그대로', (await p.isVisible('ytd-comment-view-model:nth-of-type(2) #expander')) && !(await p.$('ytd-comment-view-model:nth-of-type(2) .ml-text')));
  await p.click('ytd-comment-view-model:nth-of-type(2) [data-ml="flip"]');

  // 5) 강도 강하게 → 비꼼까지, 서버를 다시 부르지 않는다
  await setStorage({ level: 3 });
  await sleep(400);
  step('강하게: 비꼼도 순화', (await p.textContent('ytd-comment-view-model:nth-of-type(5)')).includes('많이 아쉬워요'));
  step('강도 바꿔도 서버 안 부름 (' + calls + ')', calls === 1);
  // 선생님이 강도를 고정하면 내가 고른 값보다 먼저다
  policy.level_lock = 1;
  await bg({ type: 'mallang:sync' });
  await sleep(400);
  const locked = await modes();
  step('선생님이 약하게로 고정: 욕설만 바뀜 ' + JSON.stringify(locked), locked[1] === 'ORIG' && locked[2].startsWith('자막 폰트') && locked[3] === 'HIDDEN' && locked[4] === 'ORIG');
  policy.level_lock = null;
  await bg({ type: 'mallang:sync' });
  await setStorage({ level: 2 });
  await sleep(400);

  // 6) 가린 댓글 보기 → 문제없어요
  await p.click('ytd-comment-view-model:nth-of-type(4) [data-ml="show"]');
  step('가린 댓글 보기', await p.isVisible('ytd-comment-view-model:nth-of-type(4) #expander'));
  await p.click('ytd-comment-view-model:nth-of-type(4) .ml-chip');
  step('가린 댓글 카드: AI가 읽고 가렸다고 밝힘', (await p.textContent('ytd-comment-view-model:nth-of-type(4) .ml-why span')) === 'AI가 읽어 보니 공격 말고는 남길 말이 없어서 가렸어요.');
  await p.click('ytd-comment-view-model:nth-of-type(4) .ml-chip');
  await p.click('ytd-comment-view-model:nth-of-type(3) .ml-chip');
  await p.click('ytd-comment-view-model:nth-of-type(3) [data-ml="ok"]');
  await sleep(300);
  step('문제없어요 → 원문 복원', !(await p.$('ytd-comment-view-model:nth-of-type(3) .ml-text')));

  // 줄바꿈이 든 댓글도 번호가 안 섞인다(JSON으로 보냄)
  await p.evaluate(() => { document.querySelector('ytd-comment-view-model:nth-of-type(6) #content-text span').textContent = '첫 줄은 평범\n뇌가 없나 ㅋㅋ 이걸 영상이라고'; });
  await sleep(2500);
  step('줄바꿈 댓글 순화', ((await p.textContent('ytd-comment-view-model:nth-of-type(6) .ml-text').catch(() => '')) || '').startsWith('영상이 많이'));
  // 사전에 걸린 글은 AI가 괜찮다고(또는 아무 답도 안) 해도 가린 채 둔다 — AI가 틀리거나 빠뜨려도 욕은 보이지 않는다
  await p.evaluate(() => { document.querySelector('ytd-comment-view-model:nth-of-type(1) #content-text span').textContent = 'ㅅㅂ 오늘 날씨 왜 이래'; });
  await sleep(2500);
  const kept = await p.evaluate(() => { const el = document.querySelector('ytd-comment-view-model:nth-of-type(1)'); return { hidden: !!el.querySelector('.ml-hidden'), show: !!el.querySelector('[data-ml="show"]') }; });
  step('사전에 걸린 글: AI가 괜찮다고 해도 가린 채 둠 ' + JSON.stringify(kept), kept.hidden && kept.show && sentTexts.includes('ㅅㅂ 오늘 날씨 왜 이래'));
  await p.click('ytd-comment-view-model:nth-of-type(1) [data-ml="show"]');
  await p.click('ytd-comment-view-model:nth-of-type(1) .ml-chip');
  step('그 카드는 사전이 가렸다고 말하고, 문제없는 글이에요로 풀 수 있음', (await p.textContent('ytd-comment-view-model:nth-of-type(1) .ml-why span')) === '욕설 사전에 있는 말이 들어 있어서 가렸어요.' && !!(await p.$('ytd-comment-view-model:nth-of-type(1) [data-ml="ok"]')));
  await p.click('ytd-comment-view-model:nth-of-type(1) [data-ml="hide"]');

  // 7) 작성 도우미: 하고 싶은 말이 남은 글은 올리는 걸 막지 않는다 — 한 번 멈추고, "그대로 쓰기" 한 번이면 그 자리에서 올라간다
  await p.evaluate(() => { let n = 0; document.querySelector('#submit-button').addEventListener('click', () => n++); window.__posted = () => n; });
  const postedYt = () => p.evaluate(() => window.__posted());
  await p.click('#contenteditable-root');
  await p.keyboard.type('뇌가 없나 진짜 왜 이렇게 만듦');
  await sleep(3500);
  step('코치 뜸', await p.isVisible('.ml-coach'));
  step('코치: 댓글 버튼을 말랑이 가림', !(await p.isVisible('#submit-button')) && (await p.isVisible('.ml-gate')));
  await p.keyboard.press('Enter');
  step('유튜브 코치: 가린 동안에도 Enter는 줄바꿈', (await p.evaluate(() => document.querySelector('#contenteditable-root').innerText)).includes('\n') && !(await p.textContent('.ml-coach-msg')).includes('한 번 멈췄어요'));
  await sleep(1800); // 줄을 바꾼 글을 다시 한 번 본다(같은 글이라 서버에 묻지 않는다)
  await p.keyboard.press('Control+Enter');
  step('유튜브 코치: Ctrl+Enter(올리기)는 한 번 멈추고 방법을 알림', (await p.textContent('.ml-coach-msg')).includes('한 번 멈췄어요') && (await postedYt()) === 0);
  await p.click('.ml-gate');
  const stopMsg = await p.textContent('.ml-coach-msg');
  step('코치: 가린 버튼 누르면 한 번 멈추고 방법을 알림 ' + JSON.stringify(stopMsg), stopMsg.includes('한 번 멈췄어요') && stopMsg.includes('그대로 쓰기를 누르면 이대로 바로 올라가요') && (await postedYt()) === 0);
  await p.click('.ml-coach [data-c="keep"]');
  step('올리려다 멈춘 글: 그대로 쓰기 한 번에 바로 올라감', (await postedYt()) === 1 && (await p.isVisible('#submit-button')) && !(await p.$('.ml-gate')) && !(await p.$('.ml-coach')));
  // 아직 쓰는 중에 누른 "그대로 쓰기"는 올리지 않는다(제안만 닫는다). 그 뒤 댓글 버튼은 한 번에 통하고, 다시 묻지 않는다.
  await p.click('#contenteditable-root');
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.type('뇌가 없나 이건 좀 아니지 않나');
  await sleep(3500);
  await p.click('.ml-coach [data-c="keep"]');
  step('쓰는 중의 그대로 쓰기: 올리지 않고 댓글 버튼만 돌아옴', (await postedYt()) === 1 && (await p.isVisible('#submit-button')) && !(await p.$('.ml-gate')) && !(await p.$('.ml-coach')));
  await p.click('#submit-button');
  await sleep(300);
  step('그 뒤 댓글 버튼은 한 번에 올라가고 다시 묻지 않음', (await postedYt()) === 2 && !(await p.$('.ml-gate')) && !(await p.$('.ml-coach')));
  await p.click('#contenteditable-root');
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.type('이걸 영상이라고 올린 거면 진짜 생각이 없는 듯');
  await sleep(3500);
  await p.click('.ml-gate');
  await p.screenshot({ path: `${OUT}/3-coach.png`, clip: { x: 0, y: 0, width: 1000, height: 420 } });
  await p.click('.ml-coach [data-c="use"]');
  step('바꾸기 → 입력창 교체', (await p.textContent('#contenteditable-root')).includes('이번 영상은 좀 아쉬웠어요'));
  step('바꾸기 → 댓글 버튼 돌아옴(올리지는 않음)', (await p.isVisible('#submit-button')) && !(await p.$('.ml-gate')) && (await postedYt()) === 2);
  await sleep(3500); // 바꾼 문장을 한 번 더 보는 요청이 끝날 때까지
  step('쓰는 중인 글은 draft로 보냄 ' + JSON.stringify(drafts.length), drafts.length >= 3 && drafts.some((t) => t.includes('생각이 없는')) && !sentTexts.some((t) => t.includes('왜 이렇게 만듦')));

  // 7-2) 공격을 빼면 남는 말이 없는 글은 올리지 못한다: 그대로 쓰기가 없고, 가린 버튼·Ctrl+Enter로도 안 올라간다. 고치면 풀린다.
  const BLOCK = '욕설만 있는 댓글은 올릴 수 없어요. 하고 싶은 말을 다시 써 주세요.';
  const coachMsg = () => p.textContent('.ml-coach-msg').catch(() => '');
  await p.click('#contenteditable-root');
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.type('꺼져 진짜 다시는 올리지 마');
  await p.waitForSelector('.ml-coach--block', { timeout: 8000 }).catch(() => {});
  step('유튜브: 공격뿐인 글은 올릴 수 없다고 알리고 그대로 쓰기가 없음 ' + JSON.stringify(await coachMsg()),
    (await coachMsg()) === BLOCK && !(await p.$('.ml-coach [data-c]')) && (await p.isVisible('.ml-gate')) && !(await p.isVisible('#submit-button')));
  await p.click('.ml-gate');
  await p.click('#contenteditable-root');
  await p.keyboard.press('Control+Enter');
  await sleep(300);
  step('유튜브: 막힌 글은 가린 버튼·Ctrl+Enter로도 안 올라감', (await postedYt()) === 2 && (await p.isVisible('.ml-coach--block.ml-coach--nudge')) && (await coachMsg()) === BLOCK);
  await p.screenshot({ path: `${OUT}/3b-coach-block.png`, clip: { x: 0, y: 0, width: 1000, height: 420 } });
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.type('다음 영상도 기다릴게요');
  await p.waitForSelector('.ml-coach', { state: 'detached', timeout: 8000 }).catch(() => {});
  step('유튜브: 고쳐 쓰면 풀려서 댓글 버튼이 돌아옴', (await p.isVisible('#submit-button')) && !(await p.$('.ml-gate')) && (await postedYt()) === 2);
  // 판정 전에 바로 올려도 그 자리에서 보고 막는다
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.type('꺼져 좀');
  await p.keyboard.press('Control+Enter');
  await p.waitForSelector('.ml-coach--block', { timeout: 8000 }).catch(() => {});
  step('유튜브: 판정 전에 Ctrl+Enter해도 공격뿐인 글은 막힘', (await postedYt()) === 2 && (await p.isVisible('.ml-coach--block')));
  // 막힌 글을 고친 뒤 다시 보기 전에 말랑 버튼을 눌러도: 바로 보고, 막을 글이 아니면 그대로 올라간다
  await p.click('#contenteditable-root');
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.type('영상 잘 봤어요 고마워요');
  await p.click('.ml-gate', { timeout: 2000 }).catch(() => {});
  await p.waitForFunction(() => window.__posted() === 3, null, { timeout: 8000 }).catch(() => {});
  step('유튜브: 고친 글은 다시 보기 전에 눌러도 판정 뒤 그대로 올라감', (await postedYt()) === 3 && !(await p.$('.ml-gate')) && !(await p.$('.ml-coach')));

  await p.goto('https://www.youtube.com/mallang-test?bare');
  await sleep(2500);
  step('머리 줄이 없어도: 바꾼 글마다 원문 단추', (await p.$$('.ml-replaced')).length >= 2 && await wayBack());
  await p.click('ytd-comment-view-model:nth-of-type(2) .ml-block .ml-chip', { timeout: 3000 }).catch(() => {});
  step('머리 줄이 없어도: 칩 → 원문 카드', ((await p.textContent('ytd-comment-view-model:nth-of-type(2) .ml-orig').catch(() => '')) || '').includes('뇌가 없나'));

  // 8) 인스타그램(로그인 화면 구조): 순화·가림, 알림은 오른쪽 아래 알약 하나, 입력창 코치
  await setStorage({ level: 2, exceptions: [] });
  await forget();
  await p.goto('https://www.instagram.com/mallang-test');
  await p.waitForSelector('.ml-toast', { timeout: 4000 }).catch(() => {}); // 인스타그램은 첫 실행을 1초 늦춘다
  step('인스타그램: 기다리는 동안 알약 하나 ' + JSON.stringify(await toastText()), (await p.$$('.ml-toast')).length === 1 && (await toastText()).includes('살펴보는 중'));
  step('인스타그램: 줄마다 칩 없이 흐리게', (await p.$$('.ml-chip')).length === 0 && (await p.$$('[data-ml-c].ml-hold')).length === 4);
  await p.waitForFunction(() => document.querySelector('.ml-toast')?.textContent.includes('가렸어요'), null, { timeout: 5000 }).catch(() => {});
  step('인스타그램: 끝나면 바꾼 개수 ' + JSON.stringify(await toastText()), (await toastText()).includes('글 3개를 바꾸거나 가렸어요'));
  const igModes = await p.evaluate(() => [...document.querySelectorAll('[data-ml-c]')].map((el) =>
    el.querySelector('.ml-text')?.textContent || (el.querySelector('.ml-hidden') ? 'HIDDEN' : 'ORIG')));
  step('인스타그램: 조롱·욕설 순화, 꺼져는 가림 ' + JSON.stringify(igModes),
    igModes.length === 6 && igModes[1].startsWith('영상이 많이') && igModes[2].startsWith('자막 폰트') && igModes[3] === 'HIDDEN' && igModes[0] === 'ORIG');
  step('인스타그램: 바꾼 글마다 원문으로 가는 단추가 있음', await wayBack());
  await p.click('[data-ml-c] .ml-chip', { timeout: 3000 }).catch(() => {});
  step('인스타그램: 칩 → 원문 카드', ((await p.textContent('.ml-orig').catch(() => '')) || '').includes('뇌가 없나'));
  await p.click('[data-ml-c] .ml-chip', { timeout: 3000 }).catch(() => {}); // 카드를 닫아 둔다
  await sleep(3200);
  step('인스타그램: 알약은 잠깐 뒤 사라짐', (await p.$$('.ml-toast')).length === 0);
  await p.click('textarea');
  await p.keyboard.type('이걸 영상이라고 올린 거면 진짜 생각이 없는 듯');
  await sleep(3500);
  const igCoach = await p.textContent('.ml-coach--ig').catch(() => '');
  step('인스타그램 코치: 유형 안내 ' + JSON.stringify(igCoach.slice(0, 30)), igCoach.includes('조롱이 들어 있어요'));
  step('인스타그램 코치: 게시 버튼을 말랑이 가림', !(await p.isVisible('form button:text-is("게시")')) && (await p.isVisible('.ml-gate')));
  // 올라간 횟수: 막히지 않은 Enter와 게시 버튼 누름
  await p.evaluate(() => {
    let n = 0;
    document.querySelector('form').addEventListener('keydown', (e) => e.key === 'Enter' && !e.defaultPrevented && n++);
    [...document.querySelectorAll('form button')].find((b) => b.textContent === '게시').addEventListener('click', () => n++);
    window.__posted = () => n;
  });
  const postedIg = () => p.evaluate(() => window.__posted());
  await p.press('textarea', 'Enter');
  step('인스타그램 코치: Enter를 한 번 멈추고 방법을 알림', (await postedIg()) === 0 && (await p.textContent('.ml-coach-msg')).includes('그대로 쓰기를 누르면 이대로 바로 올라가요'));
  await p.screenshot({ path: `${OUT}/8-instagram-coach.png`, fullPage: true });
  await p.click('.ml-coach--ig [data-c="keep"]');
  step('인스타그램 코치: 그대로 쓰기 한 번에 바로 올라감', (await postedIg()) === 1 && !(await p.$('.ml-gate')) && !(await p.$('.ml-coach')));
  await p.fill('textarea', '');
  await p.click('textarea');
  await p.keyboard.type('이걸 릴스라고 올린 거면 진짜 생각이 없는 듯');
  await sleep(3500);
  await p.click('.ml-coach--ig [data-c="use"]');
  step('인스타그램 코치: 바꾸기 → 입력창 교체', (await p.inputValue('textarea')).includes('이번 영상은 좀 아쉬웠어요'));
  step('인스타그램 코치: 바꾸기 → 게시 버튼 돌아옴', (await p.isVisible('form button:text-is("게시")')) && !(await p.$('.ml-gate')));
  const igBefore = await postedIg();
  await p.press('textarea', 'Enter');
  step('인스타그램 코치: 바꾼 뒤에는 Enter가 막히지 않음', (await postedIg()) === igBefore + 1);
  await sleep(3500);
  // 공격뿐인 글: 판정 전에 바로 Enter를 쳐도, 막힌 뒤 다시 쳐도 올라가지 않는다
  await p.fill('textarea', '꺼져 진짜');
  await p.press('textarea', 'Enter');
  await p.waitForSelector('.ml-coach--block', { timeout: 8000 }).catch(() => {});
  await p.press('textarea', 'Enter');
  step('인스타그램: 공격뿐인 글은 Enter로 안 올라가고 그대로 쓰기가 없음', (await postedIg()) === igBefore + 1 && (await coachMsg()) === BLOCK && !(await p.$('.ml-coach [data-c]')) && (await p.isVisible('.ml-gate')));
  await p.screenshot({ path: `${OUT}/8b-instagram-block.png`, fullPage: true });
  await p.fill('textarea', '');
  await p.waitForSelector('.ml-coach', { state: 'detached', timeout: 8000 }).catch(() => {});

  // 9) 일반 사이트: 문단·줄 단위로 순화, 멀쩡한 글은 건드리지 않고, 메뉴 글자는 서버로 안 보낸다
  await forget();
  sentTexts.length = 0;
  await p.goto('https://blog.mallang-test.dev/post/1');
  await p.waitForFunction(() => CSS.highlights.has('ml-early') || document.querySelector('[data-ml-c]'), null, { timeout: 4000 }).catch(() => {});
  // 화면을 건드릴 수 있게 되기 전에도 사전에 걸리는 글자는 보이지 않는다(DOM은 그대로)
  const early = await p.evaluate(() => ({ marks: CSS.highlights.get('ml-early')?.size || 0, tagged: document.querySelectorAll('[data-ml-c]').length }));
  step('일반 사이트: 준비 전에도 욕설 글자는 가림 ' + JSON.stringify(early), early.marks === 2 && early.tagged === 0);
  await p.waitForSelector('.ml-toast', { timeout: 4000 }).catch(() => {});
  const waitingWeb = await p.evaluate(() => ({
    toasts: document.querySelectorAll('.ml-toast').length,
    zone: [...document.querySelectorAll('.comment-list .ml-hold')].length,
    article: [...document.querySelectorAll('article .ml-hold')].length,
    hidden: document.querySelectorAll('.ml-hidden').length,
    marks: CSS.highlights.has('ml-early'),
    chips: document.querySelectorAll('.ml-chip').length,
  }));
  step('일반 사이트: 댓글 자리만 흐리게, 본문은 그대로, 알약 하나 ' + JSON.stringify(waitingWeb),
    waitingWeb.toasts === 1 && waitingWeb.zone === 2 && waitingWeb.article === 0 && waitingWeb.hidden === 2 && !waitingWeb.marks && waitingWeb.chips === 0);
  await p.screenshot({ path: `${OUT}/9a-web-waiting.png` });
  await p.waitForFunction(() => document.querySelector('.ml-toast')?.textContent.includes('가렸어요'), null, { timeout: 5000 }).catch(() => {});
  await p.screenshot({ path: `${OUT}/9b-web-done.png` });
  step('일반 사이트: 끝나면 바꾼 개수 ' + JSON.stringify(await toastText()), (await toastText()).includes('글 4개를 바꾸거나 가렸어요'));
  const webModes = () => p.evaluate(() => [...document.querySelectorAll('[data-ml-c]')].map((el) =>
    el.querySelector('.ml-text')?.textContent.replace('말랑', '') || (el.querySelector('.ml-hidden') ? 'HIDDEN' : el.querySelector('[data-ml-body]') ? 'WRAPPED' : 'ORIG')));
  const web = await webModes();
  step('일반 사이트: 문단·줄·댓글 순화, 꺼져 줄은 가림 ' + JSON.stringify(web),
    ['ORIG', 'ORIG', '영상이 많이', 'WRAPPED', 'HIDDEN', '자막 폰트', 'ORIG', '이번 영상은', 'ORIG'].every((w, i) => web[i]?.startsWith(w)) && web.length === 9);
  step('일반 사이트: 메뉴 글자는 안 보냄 ' + JSON.stringify(sentTexts), sentTexts.length > 0 && !sentTexts.some((t) => /^(홈|뉴스 모아보기|댓글|게시)$/.test(t)));
  // AI에는 댓글 자리의 글, 사전에 걸린 글, 말투가 댓글 같은 짧은 글만 간다. 제목과 평범한 본문은 기기 밖으로 나가지 않는다.
  step('같은 글은 한 번만 보냄', new Set(sentTexts).size === sentTexts.length);
  step('일반 사이트: 제목·평범한 본문은 안 보냄', !sentTexts.some((t) => /오늘 본 편집 영상 후기|편집 따라 하려고|첫 줄은 평범한/.test(t)) &&
    ['뇌가 없나', '꺼져 진짜', 'ㅈ같네', '생각이 없는 듯'].every((k) => sentTexts.some((t) => t.includes(k))));
  await p.click('[data-ml-c] .ml-chip');
  await sleep(200);
  step('일반 사이트: 칩 → 원문 카드', (await p.textContent('.ml-orig').catch(() => '')).includes('뇌가 없나'));
  await p.screenshot({ path: `${OUT}/9-web.png`, fullPage: true });
  await sleep(3000);
  step('일반 사이트: 알약은 잠깐 뒤 사라짐', (await p.$$('.ml-toast')).length === 0);
  // 사이트가 숨겨 둔 글(네이버 댓글 속 display:none인 "내가 차단한 이용자의 댓글입니다.")은 읽지 않는다: 원문 카드에 붙지 않고 AI로도 안 간다
  await p.click('.comment-list .ml-chip');
  const unseen = { orig: await p.textContent('.comment-list .ml-orig').catch(() => ''), sent: sentTexts.filter((t) => t.includes('차단한 이용자')).length };
  await p.click('.comment-list .ml-chip'); // 카드를 닫아 둔다
  step('일반 사이트: 숨은 글은 원문에 붙지 않고 AI로도 안 감 ' + JSON.stringify(unseen), unseen.orig.endsWith('생각이 없는 듯') && unseen.sent === 0);
  const before9 = calls;
  await p.reload();
  await sleep(2500);
  step(`일반 사이트: 새로고침해도 다시 안 물음 (${before9}→${calls})`, calls === before9 && JSON.stringify(await webModes()) === JSON.stringify(web) && (await p.$$('.ml-toast')).length === 0);
  // 일반 사이트의 댓글 입력칸: 제안만 하고 버튼은 가리지 않는다. 스스로 고치면 제안이 사라진다.
  await p.click('form textarea');
  await p.keyboard.type('이걸 영상이라고 만든 거면 진짜 생각이 없는 듯');
  await p.waitForSelector('form textarea + .ml-coach--web', { timeout: 8000 }).catch(() => {});
  await p.screenshot({ path: `${OUT}/9c-web-coach.png`, fullPage: true });
  step('일반 사이트 코치: 입력칸 아래에 제안, 버튼은 그대로', (await p.isVisible('form textarea + .ml-coach--web')) && (await p.isVisible('form button[type=submit]')) && !(await p.$('.ml-gate')));
  await p.fill('form textarea', '이번 영상은 편집이 조금 아쉬웠어요');
  await p.waitForSelector('.ml-coach', { state: 'detached', timeout: 8000 }).catch(() => {});
  await sleep(1500); // 스스로 고쳤다는 숫자가 배경에 닿을 때까지
  step('일반 사이트 코치: 스스로 고치면 사라짐', !(await p.$('.ml-coach')));

  // 9-1) 공격뿐인 댓글은 일반 사이트에서도 올리지 못한다: 그 form의 게시 버튼을 가리고 제출을 막는다. 고치거나 지우면 풀린다.
  await p.evaluate(() => { let n = 0; document.querySelector('form').addEventListener('submit', () => n++); window.__sent = () => n; });
  const sentWeb = () => p.evaluate(() => window.__sent());
  await p.fill('form textarea', '꺼져 진짜');
  await p.waitForSelector('.ml-coach--block', { timeout: 8000 }).catch(() => {});
  step('일반 사이트: 공격뿐인 글은 올릴 수 없다고 알리고 그대로 쓰기가 없음 ' + JSON.stringify(await coachMsg()), (await coachMsg()) === BLOCK && !(await p.$('.ml-coach [data-c]')));
  step('일반 사이트: 막힌 글이면 게시 버튼을 가림', !(await p.isVisible('form button[type=submit]')) && (await p.isVisible('form .ml-gate')));
  await p.click('form .ml-gate');
  await p.evaluate(() => { document.querySelector('form').requestSubmit(); document.querySelector('form button[type=submit]').click(); });
  await sleep(300);
  step('일반 사이트: 막힌 글은 등록을 눌러도·페이지가 제출해도 안 올라감', (await sentWeb()) === 0 && (await p.isVisible('.ml-coach--block.ml-coach--nudge')));
  await p.screenshot({ path: `${OUT}/9d-web-block.png`, fullPage: true });
  await p.fill('form textarea', '영상 잘 봤어요 다음 편도 기다릴게요');
  await p.waitForSelector('.ml-coach', { state: 'detached', timeout: 8000 }).catch(() => {});
  await p.click('form button[type=submit]');
  step('일반 사이트: 고쳐 쓰면 풀려서 제출됨', (await sentWeb()) === 1 && !(await p.$('.ml-gate')));
  // 하고 싶은 말이 남은 공격적인 글은 제안만 하고, 올리는 건 막지 않는다
  await p.fill('form textarea', '이건 좀 생각이 없는 듯');
  await p.waitForSelector('form .ml-coach--web', { timeout: 8000 }).catch(() => {});
  const softWeb = await p.evaluate(() => ({ block: !!document.querySelector('.ml-coach--block'), keep: !!document.querySelector('.ml-coach [data-c="keep"]') }));
  await p.click('form button[type=submit]');
  step('일반 사이트: 남길 말이 있는 글은 제안만 하고 제출은 됨 ' + JSON.stringify(softWeb), !softWeb.block && softWeb.keep && (await sentWeb()) === 2 && !(await p.$('.ml-coach')));
  // 판정 전에 바로 등록해도 그 자리에서 본다: 멀쩡한 글은 판정 뒤 올라가고, 공격뿐인 글은 막힌다
  await p.fill('form textarea', '잘 봤어요 고마워요');
  await p.click('form button[type=submit]');
  await p.waitForFunction(() => window.__sent() === 3, null, { timeout: 8000 }).catch(() => {});
  step('일반 사이트: 판정 전에 등록해도 멀쩡한 글은 판정 뒤 올라감', (await sentWeb()) === 3);
  await p.fill('form textarea', '꺼져 제발');
  await p.click('form button[type=submit]', { timeout: 2000 }).catch(() => {});
  await p.waitForSelector('.ml-coach--block', { timeout: 8000 }).catch(() => {});
  step('일반 사이트: 판정 전에 등록해도 공격뿐인 글은 막힘', (await sentWeb()) === 3 && (await p.isVisible('.ml-coach--block')));
  await p.fill('form textarea', '꺼져 꺼져');
  await p.evaluate(() => document.querySelector('form').requestSubmit());
  await sleep(2500);
  step('일반 사이트: 판정 전에 페이지가 제출해도 공격뿐인 글은 막힘', (await sentWeb()) === 3 && (await p.isVisible('.ml-coach--block')));
  await p.fill('form textarea', '');
  await p.waitForSelector('.ml-coach', { state: 'detached', timeout: 8000 }).catch(() => {});
  step('일반 사이트: 글을 다 지우면 풀림', (await p.isVisible('form button[type=submit]')) && !(await p.$('.ml-gate')));
  // 서버가 늦어도 올리기를 오래 붙잡지 않는다: 4초가 지나면 사전으로 보고 정한다
  judgeSlow = 9000;
  await p.fill('form textarea', '잘 봤어요 다음에 또 올게요');
  await p.click('form button[type=submit]');
  await p.waitForFunction(() => window.__sent() === 4, null, { timeout: 7000 }).catch(() => {});
  step('일반 사이트: 서버가 늦으면 4초 뒤 사전으로 보고 멀쩡한 글은 올림', (await sentWeb()) === 4);
  judgeSlow = 0;

  // 9-2) 민감한 사이트: 메일·웹 메신저(manifest에서 제외)와 쪽지 화면(/messages)은 읽지도 않는다
  for (const url of ['https://mail.naver.com/v2/read/1', 'https://web.whatsapp.com/', 'https://blog.mallang-test.dev/messages/3']) {
    await forget(); // 판정 기억을 비워야 "안 보냄" 단언이 살아난다
    sentTexts.length = 0;
    await p.goto(url);
    await sleep(2500);
    step('민감한 사이트는 읽지 않음 ' + url, !(await p.$('[data-ml-c]')) && sentTexts.length === 0 && !(await p.evaluate(() => CSS.highlights.has('ml-early'))));
  }
  // 비밀번호 칸이 있는 화면(비회원 댓글 비밀번호, 옆 로그인 상자): 서버로는 아무것도 안 보내고, 욕설은 기기 안의 사전으로 가린다
  for (const url of ['https://login.mallang-test.dev/', 'https://late.mallang-test.dev/']) {
    await forget();
    sentTexts.length = 0;
    const d0 = drafts.length;
    await p.goto(url);
    await sleep(3000);
    step('비밀번호 칸이 있는 화면: 보내지 않고 욕설만 가림 ' + url, sentTexts.length === 0 && (await p.$$('.ml-hidden')).length === 2 && (await p.$$('.ml-text')).length === 0);
    await p.click('textarea[aria-label="댓글"]');
    await p.keyboard.type('이걸 글이라고 올린 거면 진짜 생각이 없는 듯');
    await sleep(2500);
    step('비밀번호 칸이 있는 화면: 쓰는 글도 안 보냄 ' + url, sentTexts.length === 0 && drafts.length === d0 && !(await p.$('.ml-coach')));
  }

  // 9-3) 문단을 나눌 때 페이지를 망가뜨리지 않는다 · 댓글 칸이 아닌 입력칸은 읽지 않는다
  await forget();
  sentTexts.length = 0;
  await p.goto('https://forms.mallang-test.dev/');
  await sleep(3500);
  const kept2 = await p.evaluate(() => ({
    flex: !!document.querySelector('#row > span.label') && document.querySelector('#row > span.label').offsetWidth === 120,
    link: !!document.querySelector('#item > a > strong'),
    box: !document.querySelector('.comment-write[data-ml-c], .comment-write.ml-hold') && !document.querySelector('[data-ml-c] textarea'),
  }));
  step('문단 나누기: 칸 배치·링크 구조·입력 상자를 옮기지 않음 ' + JSON.stringify(kept2), kept2.flex && kept2.link && kept2.box);
  step('입력칸에 채워진 글과 숫자뿐인 줄은 안 보냄 ' + JSON.stringify(sentTexts), sentTexts.length > 0 && !sentTexts.some((t) => /초안|300자/.test(t)));
  await p.evaluate(() => { document.querySelector('#late').innerHTML = '<div class="c">첫 댓글 정말 잘 봤어요</div><div class="c">뇌가 없나 ㅋㅋ 이걸 글이라고 올림?</div><div class="c">셋째 댓글도 남겨요</div>'; });
  await sleep(2500);
  const late = await p.evaluate(() => ({ units: document.querySelectorAll('#late > .c[data-ml-c]').length, whole: document.querySelector('#late').hasAttribute('data-ml-c'), soft: document.querySelectorAll('#late .ml-text').length }));
  step('나중에 들어온 댓글: 한 덩어리가 아니라 하나씩 봄 ' + JSON.stringify(late), late.units === 3 && !late.whole && late.soft === 1);
  const c9 = calls;
  for (const t of ['2분 전', '3분 전']) { await p.evaluate((t) => { document.querySelector('.cmt_list em').textContent = t; }, t); await sleep(700); }
  step(`숫자만 바뀐 글은 다시 묻지 않음 (${c9}→${calls})`, calls === c9 && (await p.$$('.cmt_list .ml-hold')).length === 0);
  const d9 = drafts.length;
  for (const id of ['#q', '#ask']) { await p.click(id); await p.keyboard.type('뇌가 없나 ㅅㅂ 진짜'); }
  await sleep(2500);
  step('검색창·문의 칸에 쓰는 글은 읽지 않음', drafts.length === d9 && !(await p.$('.ml-coach')));

  // 10) 막을 사이트: 선생님 목록의 주소는 차단 안내로 가고, 누구 목록의 어느 줄 때문인지 보여 준다
  await p.goto('https://www.blocked-test.dev/game').catch(() => {});
  await sleep(600);
  const why = await p.textContent('#why').catch(() => '');
  step('막을 사이트: 차단 안내로 이동 ' + p.url().slice(0, 60), p.url().startsWith(BLOCKED));
  step('막을 사이트: 누구 목록의 어느 줄인지 ' + JSON.stringify(why), why === '말랑고등학교 선생님이 정한 목록(*blocked-test*)에 있어서 막았어요.');
  step('막을 사이트: 주소 표시', (await p.textContent('#url').catch(() => '')) === 'www.blocked-test.dev');
  await p.screenshot({ path: `${OUT}/10-blocked.png` });
  // 화면 안에서 주소만 바뀌는 이동(유튜브 쇼츠처럼 요청이 없는 이동)도 막는다. 돌아가기는 원래 화면으로 간다.
  await p.goto('https://blog.mallang-test.dev/post/1');
  await p.evaluate(() => history.pushState({}, '', '/shorts-blocked-test'));
  await p.waitForURL((u) => String(u).startsWith('chrome-extension://'), { timeout: 5000 }).catch(() => {});
  step('막을 사이트: 주소만 바뀌는 이동도 막음 ' + p.url().slice(0, 40), p.url().startsWith(BLOCKED));
  await p.click('#back').catch(() => {});
  await p.waitForURL('https://blog.mallang-test.dev/post/1', { timeout: 5000 }).catch(() => {});
  step('막을 사이트: 돌아가기 → 원래 화면 ' + p.url(), p.url() === 'https://blog.mallang-test.dev/post/1');
  await p.goto('https://x@www.blocked-test.dev/game').catch(() => {});
  await sleep(600);
  step('막을 사이트: 주소 앞에 아이디를 붙여도 막음', p.url().startsWith(BLOCKED));
  // 새 탭으로 열려 뒤로 갈 곳이 없을 때의 돌아가기: 눌러도 그대로인 버튼이면 안 된다
  const nt = await ctx.newPage();
  await nt.goto('https://www.blocked-test.dev/new-tab').catch(() => {});
  await nt.click('#back', { timeout: 3000 }).catch(() => {});
  await sleep(800);
  step('막을 사이트: 새 탭에서도 돌아가기가 동작함 ' + (nt.isClosed() ? '(닫힘)' : nt.url().slice(0, 30)), nt.isClosed() || !nt.url().startsWith(BLOCKED));
  if (!nt.isClosed()) await nt.close();

  // 11) 반 순위에 가는 숫자: 바꾼 글·가린 글·작성 도우미 결과·차단·"문제없어요".
  // 살펴본 글·공격적인 글 수는 판별을 맡은 서버가 직접 세므로 기기는 보내지 않는다.
  await sleep(1500);
  await Promise.all([1, 2, 3].map(() => bg({ type: 'mallang:sync' }))); // 팝업·알람·관리 화면이 겹쳐 불러도 한 번만 보낸다
  const sum = Object.fromEntries(['seen', 'attack', 'softened', 'hidden', 'coach_shown', 'coach_fixed', 'coach_kept', 'coach_edited', 'blocked', 'flagged'].map((k) => [k, total(k)]));
  // 값으로 확인한다(두 번 세거나 두 번 보내면 여기서 걸린다). 앞 단계를 더하거나 빼면 같이 고친다.
  // blocked 4 = 막힌 주소 · 주소만 바뀐 이동 · 아이디를 붙인 주소 · 새 탭
  step('숫자가 서버로 감(겹쳐 불러도 한 번만) ' + JSON.stringify(sum), sum.softened === 18 && sum.hidden === 11 && sum.blocked === 4 && sum.flagged === 1);
  step('살펴본 글·공격적인 글 수는 기기가 보내지 않음', synced.length > 0 && !synced.some((x) => 'seen' in x || 'attack' in x));
  // 막는 단계에서 더한 것: 유튜브 막힘 2번(고쳐서 통과 → edited), 인스타그램 막힘 1번(지우고 떠남),
  // 일반 사이트 막힘 2번(하나만 고쳐서 통과 → edited)과 제안 1번(그대로 제출 → kept). 막힌 글은 그대로 쓰기가 없어 kept로 끝나지 않는다.
  step('작성 도우미 결과는 말 건 횟수마다 하나 ' + JSON.stringify(sum), sum.coach_shown === 12 && sum.coach_kept === 4 && sum.coach_fixed === 2 && sum.coach_edited === 4);
  step('보낸 숫자는 비움', Object.values((await getStorage('outbox')).outbox || {}).every((n) => n === 0));
  // 학교 시간에 본 것만 세기: 배경의 시계를 월요일 10시 · 일요일 10시로 맞춰 두 경우를 다 본다(언제 돌려도 같다).
  // 순화는 두 경우 모두 그대로 된다. 경계 시각(8시·17시·주말)은 test/filter.test.mjs가 본다.
  const pin = (iso) => sw.evaluate((iso) => {
    globalThis.RealDate ||= Date;
    globalThis.Date = iso ? class extends RealDate { constructor(...a) { super(...(a.length ? a : [iso])); } } : RealDate;
  }, iso);
  policy.school_hours_only = true;
  await bg({ type: 'mallang:sync' });
  for (const [iso, counts] of [['2026-11-30T10:00:00', true], ['2026-11-29T10:00:00', false]]) {
    await pin(iso);
    synced.length = 0;
    await p.goto('https://www.youtube.com/mallang-test');
    await p.waitForFunction(() => document.querySelector('.ml-status')?.textContent.includes('3개를 바꾸거나'), null, { timeout: 8000 }).catch(() => {});
    await sleep(1500); // 숫자는 1초에 한 번 묶어 보낸다
    await bg({ type: 'mallang:sync' });
    step(`학교 시간만 세기(${counts ? '월요일 10시: 센다' : '일요일 10시: 안 센다'}) ${JSON.stringify(synced)}`,
      (await modes())[1].startsWith('영상이 많이') && (counts ? total('softened') === 2 && total('hidden') === 1 : synced.length === 0));
  }
  await pin(null); // 뒤의 "오늘 쓸 양" 단계가 진짜 날짜를 쓴다
  policy.school_hours_only = false;
  await bg({ type: 'mallang:sync' });

  // 12) AI 실패: 숨기지 않고 알린다(사전만으로 동작)
  await forget();
  judgeFail = [502, 'AI'];
  await p.goto('https://blog.mallang-test.dev/post/2');
  await p.waitForFunction(() => document.querySelector('.ml-toast')?.textContent.includes('문제'), null, { timeout: 6000 }).catch(() => {});
  step('AI 실패 → 알약 ' + JSON.stringify(await toastText()), (await toastText()) === 'AI 연결에 문제가 있어 욕설만 가리고 있어요');
  step('AI 실패 → 욕설은 가리고 흐림은 걷음', (await p.$$('.ml-hidden')).length === 2 && (await p.$$('.ml-hold')).length === 0);
  await sleep(4500);
  step('AI 실패 → 알약은 잠깐 뒤 사라짐', (await p.$$('.ml-toast')).length === 0);
  const c12 = calls;
  await p.reload();
  await sleep(2500);
  step(`AI 실패 뒤 30초는 새로 연 화면도 다시 안 물음 (${c12}→${calls})`, calls === c12 && (await p.$$('.ml-hold')).length === 0);
  judgeFail = null;
  await p.waitForSelector('.ml-text', { timeout: 45000 }).catch(() => {}); // 쉬는 시간이 끝나면 새로고침 없이 다시 묻는다
  step(`연결이 돌아오면 스스로 다시 물어 바꿈 (${c12}→${calls})`, calls > c12 && (await p.$$('.ml-text')).length >= 1);
  // 선생님이 Claude 키를 넣지 않았을 때(NO_KEY): 사전만으로 가리고, 키가 들어오면 말투도 바뀐다고 알린다
  const NOKEY = '선생님이 AI 키를 넣으면 말투도 바꿔 줘요 · 지금은 욕설만 가려요';
  await sw.evaluate(() => chrome.storage.local.remove('aiStatus'));
  await forget();
  judgeFail = [503, 'NO_KEY'];
  await p.goto('https://blog.mallang-test.dev/post/2');
  await p.waitForFunction(() => document.querySelector('.ml-toast')?.textContent.includes('AI 키'), null, { timeout: 6000 }).catch(() => {});
  step('AI 키 없음 → 알약 ' + JSON.stringify(await toastText()), (await toastText()) === NOKEY);
  step('AI 키 없음 → 욕설은 가리고 흐림은 걷음', (await p.$$('.ml-hidden')).length === 2 && (await p.$$('.ml-hold')).length === 0);
  step('AI 키 없음 → 팝업에 적을 말', (await getStorage('aiStatus')).aiStatus?.message === NOKEY);
  judgeFail = null;
  // 선생님 키의 크레딧이 떨어졌을 때(200, no_key): 저장된 판정은 쓰고, 나머지는 사전으로 보고, 까닭을 알린다
  await sw.evaluate(() => chrome.storage.local.remove('aiStatus'));
  await forget();
  judgeNoKey = 'no_credit';
  await p.goto('https://www.youtube.com/mallang-test?nocredit');
  await sleep(2500);
  const softN = await modes();
  step('크레딧 없음이어도 온 판정은 쓰고, 나머지는 사전으로 ' + JSON.stringify(softN.map((m) => m.slice(0, 6))),
    softN[1].startsWith('영상이 많이') && softN[2] === 'HIDDEN' && softN[3] === 'HIDDEN' && softN[0] === 'ORIG');
  const LOW = '선생님 AI 키의 크레딧이 떨어졌어요 · 지금은 욕설만 가려요';
  step('크레딧 없음 → 머리 줄 ' + JSON.stringify(await p.textContent('.ml-status').catch(() => '')), (await p.textContent('.ml-status').catch(() => '')).includes(LOW));
  step('크레딧 없음 → 팝업에 적을 말', (await getStorage('aiStatus')).aiStatus?.message === LOW);
  judgeNoKey = '';
  // 오늘 쓸 양이 찼을 때(200, quota: true): 온 판정은 쓰고, 빈 글(null)은 사전으로 보고, 머리 줄에 알리고, 오늘은 더 묻지 않는다
  await sw.evaluate(() => chrome.storage.local.remove('aiStatus'));
  judgeFail = null;
  judgeQuota = true;
  await forget(); // 앞 단계에서 다시 물어 얻은 판정이 남아 있으면 한도와 상관없이 그 판정이 나온다
  await p.goto('https://www.youtube.com/mallang-test?soft');
  await sleep(2500);
  const softQ = await modes();
  step('한도가 차도 온 판정은 쓰고, 나머지는 사전으로 ' + JSON.stringify(softQ.map((m) => m.slice(0, 6))),
    softQ[1].startsWith('영상이 많이') && softQ[2] === 'HIDDEN' && softQ[3] === 'HIDDEN' && softQ[0] === 'ORIG' && softQ[4] === 'ORIG');
  step('한도가 찼다고 머리 줄에 알림', (await p.textContent('.ml-status').catch(() => '')).includes('오늘 AI가 쓸 수 있는 양을 다 썼어요'));
  const softCalls = calls;
  await forget();
  await p.reload();
  await sleep(2500);
  step(`한도가 찬 뒤엔 오늘 더 묻지 않음 (${softCalls}→${calls})`, calls === softCalls && JSON.stringify(await replaced()) === '[false,false,true,true,false,false]');
  judgeQuota = false;
  // 서버가 아무것도 못 줬을 때(429)도 같다: 머리 줄에 알리고, 날이 바뀔 때까지 다시 묻지 않는다
  await sw.evaluate(() => chrome.storage.local.remove('aiStatus'));
  judgeFail = [429, 'QUOTA'];
  await p.goto('https://www.youtube.com/mallang-test?quota');
  await sleep(2500);
  step('사용량 다 씀 → 머리 줄 ' + JSON.stringify(await p.textContent('.ml-status').catch(() => '')), (await p.textContent('.ml-status').catch(() => '')).includes('오늘 AI가 쓸 수 있는 양을 다 썼어요'));
  step('사용량 다 씀 → 팝업에 적을 말', (await getStorage('aiStatus')).aiStatus?.message === '오늘 AI가 쓸 수 있는 양을 다 썼어요. 새로 보는 글은 내일까지 욕설만 가려요.');
  const before = calls;
  await p.evaluate(() => { document.querySelector('ytd-comment-view-model #content-text span').textContent = '새로 달린 댓글인데 이건 좀 아닌 듯'; });
  await sleep(1500);
  await p.reload();
  await sleep(1500);
  step(`사용량 다 쓴 뒤엔 다시 안 물음 (${before}→${calls})`, calls === before);
  // 반에서 내보내졌으면(서버가 모르는 토큰) 이 기기도 로그아웃하고 사전만으로 이어 간다
  await sw.evaluate(() => chrome.storage.local.remove('aiStatus'));
  judgeFail = [401, 'AUTH'];
  await p.goto('https://www.youtube.com/mallang-test?auth');
  await sleep(2500);
  const out = await getStorage(['auth', 'authToken', 'policy', 'rank']);
  step('모르는 토큰 → 로그아웃 ' + JSON.stringify(Object.keys(out)), Object.keys(out).length === 0 && (await sw.evaluate(() => token())) === null);
  step('모르는 토큰 → 사전만으로 이어 감', JSON.stringify(await replaced()) === '[false,false,true,true,false,false]');
  judgeFail = null;
  await sleep(500);
  step('로그아웃하면 차단 규칙도 걷음', (await sw.evaluate(() => chrome.declarativeNetRequest.getDynamicRules())).length === 0);

  // 12-2) AI 없이 사전만으로 볼 때: 욕을 빼면 남는 말이 거의 없는 글만 막고, 하고 싶은 말이 남은 글은 막지 않는다
  await p.goto('https://blog.mallang-test.dev/post/3');
  await p.evaluate(() => { let n = 0; document.querySelector('form').addEventListener('submit', () => n++); window.__sent = () => n; });
  const d12 = drafts.length;
  await p.fill('form textarea', 'ㅅㅂ 꺼져');
  await p.waitForSelector('.ml-coach--block', { timeout: 8000 }).catch(() => {});
  await p.click('form .ml-gate').catch(() => {});
  step('사전만으로: 욕뿐인 글은 막힘 ' + JSON.stringify(await coachMsg()), (await coachMsg()) === BLOCK && (await sentWeb()) === 0);
  await p.fill('form textarea', '존나 재밌네 다음 편 언제 나와요');
  await p.waitForSelector('form .ml-coach--web:not(.ml-coach--block)', { timeout: 8000 }).catch(() => {});
  const dictSoft = { msg: await coachMsg(), keep: !!(await p.$('.ml-coach [data-c="keep"]')) };
  await p.click('form button[type=submit]');
  step('사전만으로: 하고 싶은 말이 남은 글은 막지 않음 ' + JSON.stringify(dictSoft), dictSoft.msg.includes('한 번만 더 생각해 볼까요?') && dictSoft.keep && (await sentWeb()) === 1 && drafts.length === d12);

  // 13) 학교가 정책으로 반 코드를 넣어 둔 기기: 켜지면 알아서 들어가고, 나가기를 잠근다
  const managed = await sw.evaluate(async () => {
    chrome.storage.managed.get = async () => ({ classCode: 'k7m2qx', deviceName: '컴퓨터실 3번' });
    await boot();
    return chrome.storage.local.get(['auth', 'managed']);
  });
  step('학교 정책 기기: 알아서 반에 들어감 ' + JSON.stringify(managed.managed), managed.auth?.me?.name === '컴퓨터실 3번' && managed.managed?.locked === true);
  const stay = await bg({ type: 'mallang:auth', op: 'logout' });
  step('학교 정책 기기: 화면에서는 못 나감 ' + JSON.stringify(stay.message), stay.ok === false && stay.code === 'MANAGED' && !!(await getStorage('auth')).auth);
  const other = await bg({ type: 'mallang:auth', op: 'login', email: 't@school.kr', password: TEACHER_PW });
  step('학교 정책 기기: 선생님 로그인·다른 반으로 옮기기도 받지 않음', other.ok === false && other.code === 'MANAGED');
  await sw.evaluate(async () => { chrome.storage.managed.get = async () => ({}); await boot(); }); // 정책이 걷히면 잠금도 풀린다
  await bg({ type: 'mallang:auth', op: 'logout' });
  step('반 나가기: 서버에 알리고 로그아웃', rpcs.some(([fn, b]) => fn === 'student_leave' && b.p_token === 's_test') && !(await getStorage('auth')).auth);

  // 14) 선생님 기기: 잠기는 것도, 막는 것도, 세는 것도 없다(반이 없다). AI 순화는 된다.
  const badPw = await bg({ type: 'mallang:auth', op: 'login', email: 't@school.kr', password: 'wrong-password' });
  step('선생님 로그인 실패: 안내 문장', badPw.ok === false && badPw.message === '이메일이나 비밀번호가 맞지 않아요.');
  const t = await bg({ type: 'mallang:auth', op: 'login', email: 't@school.kr', password: TEACHER_PW });
  await sleep(500);
  const ts = await getStorage(['auth', 'policy', 'rank']);
  step('선생님 로그인', t.ok && ts.auth?.role === 'teacher' && !ts.policy && !ts.rank);
  const made = await bg({ type: 'mallang:api', fn: 'class_create', args: { p_name: '1학년 3반', p_token: 'x' } });
  const sent = rpcs.findLast(([fn]) => fn === 'class_create')?.[1];
  step('관리 화면 함수: 토큰은 배경이 붙임', made.ok && sent?.p_token === 't_test' && sent?.p_name === '1학년 3반');
  step('목록에 없는 함수는 안 부름', (await bg({ type: 'mallang:api', fn: 'teachers', args: {} })).ok === false);
  synced.length = 0;
  await p.goto('https://www.blocked-test.dev/game');
  await sleep(4000);
  step('선생님 기기: 사이트를 막지 않음', p.url() === 'https://www.blocked-test.dev/game');
  step('선생님 기기: 숫자를 세지 않음', !Object.values((await getStorage('outbox')).outbox || {}).some(Boolean));
  step('선생님 기기: AI 순화는 됨', (await webModes()).some((w) => w.startsWith('영상이 많이')));

  // 15) 다크
  await p.goto('https://www.youtube.com/mallang-test?dark');
  await sleep(2500);
  await p.click('ytd-comment-view-model:nth-of-type(2) .ml-chip');
  await sleep(200);
  await p.screenshot({ path: `${OUT}/4-dark.png`, fullPage: true });
  await p.click('#contenteditable-root');
  await p.keyboard.type('꺼져 진짜 다시는 올리지 마');
  await p.waitForSelector('.ml-coach--block', { timeout: 8000 }).catch(() => {});
  await p.click('.ml-gate').catch(() => {});
  step('어둡게: 막힘 안내', await p.isVisible('.ml-coach--block'));
  await p.screenshot({ path: `${OUT}/4b-dark-block.png`, clip: { x: 0, y: 0, width: 1000, height: 420 } });

  // 16) 진짜 유튜브(댓글 DOM 실물 확인)
  if (!process.env.SKIP_REAL) {
    real = true;
    const y = await ctx.newPage();
    y.on('pageerror', (e) => log.push('[yt pageerror] ' + e.message));
    await y.setViewportSize({ width: 1400, height: 1000 });
    await y.goto('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    for (let i = 0; i < 8; i++) { await y.mouse.wheel(0, 500); await sleep(1000); }
    await y.waitForSelector('ytd-comment-view-model .ml-chip', { timeout: 30000 }).catch(() => {});
    const n = await y.$$eval('.ml-chip', (a) => a.length);
    step(`진짜 유튜브: 칩 ${n}개`, n >= 1);
    await y.click('ytd-comment-view-model .ml-chip').catch(() => {});
    await sleep(300);
    const c = await y.$('ytd-comment-view-model:has(.ml-chip)');
    await c?.scrollIntoViewIfNeeded();
    await sleep(300);
    await y.screenshot({ path: `${OUT}/6-real-youtube.png` });

    // 진짜 인스타그램 릴스(로그인 없이 보이는 댓글). @instagram의 첫 릴스를 연다.
    const g = await ctx.newPage();
    g.on('pageerror', (e) => log.push('[ig pageerror] ' + e.message));
    await g.setViewportSize({ width: 1400, height: 1000 });
    await g.goto('https://www.instagram.com/instagram/');
    const reel = await g.waitForSelector('a[href*="/reel/"]', { timeout: 30000 }).then((a) => a.getAttribute('href')).catch(() => null);
    if (reel) await g.goto('https://www.instagram.com' + reel.replace(/^\/[^/]+(?=\/reel\/)/, ''));
    await g.waitForSelector('[data-ml-c] .ml-chip', { timeout: 30000 }).catch(() => {});
    const m = await g.$$eval('[data-ml-c] .ml-chip', (a) => a.length);
    step(`진짜 인스타그램: 칩 ${m}개`, m >= 1);
    await g.click('[role=dialog] svg[aria-label="닫기"]').catch(() => {}); // 로그인 권유 창
    await g.click('[data-ml-c] .ml-chip').catch(() => {});
    await g.evaluate(() => document.querySelector('[data-ml-c]:has(.ml-card)')?.scrollIntoView({ block: 'start' }));
    await sleep(300);
    await g.screenshot({ path: `${OUT}/7-real-instagram.png` });
  }

  step('서버로 가는 건 토큰과 글(쓰는 중 표시)뿐 ' + [...sentKeys].sort(), [...sentKeys].every((k) => ['token', 'texts', 'draft'].includes(k)) && sentKeys.has('token') && sentKeys.has('texts'));
  console.log(log.join('\n'));
  await ctx.close();
  if (log.some((l) => !l.startsWith('PASS'))) process.exit(1);
})().catch((e) => { console.error('FATAL', e.stack); process.exit(1); });
