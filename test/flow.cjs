// 서버·확장·화면을 한꺼번에 돌려 본다. 가짜로 바꿔 끼우는 것 없이, 내 컴퓨터에 띄운 진짜 서버
// (./scripts/local-stack.sh up — DB·PostgREST·Edge Function, Claude만 가짜)에 선생님 브라우저와 학생 브라우저 두 개를 붙인다.
//   node test/flow.cjs [출력 폴더]   → PASS/FAIL 줄 + 단계마다 화면 캡처
// 흐름: 처음 설치 → 선생님 가입 → 반 만들기 → 학생이 코드로 들어옴 → 선생님이 Claude 키를 넣음 → 게시판 글 순화(그 키로) →작성 도우미 → 선생님이 정한 것이
// 학생 기기에 닿음 → 사이트 차단 → 숫자가 서버로 → 랭킹 → 학생 내보내기 → 비밀번호 바꾸기·복구 → 반 지우기 → 계정 지우기.
// 가입하는 계정은 이 테스트가 만든 임시 계정이고, 끝에 스스로 지운다.
const { chromium, CHROME } = require('./chrome.cjs');
const { execFileSync } = require('child_process');
const http = require('http');
const path = require('path');
const os = require('os');
const EXT = path.resolve(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'mallang-flow'));
require('fs').mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 조건이 맞을 때까지 기다린다(다른 작업과 컴퓨터를 나눠 쓰니 정해 둔 시간만큼 자지 않는다). 끝까지 안 맞으면 마지막 값을 돌려준다.
async function until(fn, ms = 10000, every = 150) {
  const end = Date.now() + ms;
  let last;
  for (;;) {
    try { last = await fn(); } catch { last = undefined; }
    if (last || Date.now() > end) return last;
    await sleep(every);
  }
}

const SERVER = JSON.parse(execFileSync(path.join(EXT, 'scripts/local-stack.sh'), ['env']).toString());
const fake = (pathAndQuery, method = 'GET') => fetch(SERVER.url + '/_fake/' + pathAndQuery, { method }).then((r) => r.json());

const rpc = (fn, args) => fetch(`${SERVER.url}/rest/v1/rpc/${fn}`, {
  method: 'POST', headers: { 'content-type': 'application/json', apikey: SERVER.key, authorization: `Bearer ${SERVER.key}` }, body: JSON.stringify(args),
}).then((r) => r.json());

const RUN = Date.now().toString(36);
const EMAIL = `flow-${RUN}@mallang.test`;
const PW1 = `flow-${RUN}-first`; // 이 테스트 안에서만 쓰는 임시 비밀번호
const PW2 = `flow-${RUN}-second`;
const PW3 = `flow-${RUN}-third`;
const SCHOOL = '말랑고등학교';
const CLASS_A = '1학년 3반';
const CLASS_B = '1학년 4반';

// ── 학생이 보는 페이지(이 테스트가 직접 띄운다) ─────────────
// 가짜 Claude는 낱말로 판정하고 정해 둔 문장으로 바꾼다(그래서 글감을 그 문장에 맞춰 영상 이야기로 둔다): 뇌가 없나(조롱) · ㅈ같(욕설, 고쳐 씀) · 꺼져(욕설, 가림) · 고아냐(비하, 가림) · 접는 게(비꼼) · 생각이 없는(조롱)
// 서버는 한 번 본 글의 판정을 기억한다. 돌릴 때마다 첫 댓글의 글쓴이 줄이 달라서, 서버가 Claude에 묻고 기다리는 동안의 화면을 매번 볼 수 있다.
// (나머지 글쓴이 줄은 숫자가 글자보다 많은 시각 줄이라 AI로 가지 않는다.)
// (본문의 "글 번호"나 공지 문단처럼 댓글 말투가 아닌 글은 AI로 가지 않는다 — 댓글 자리의 글, 욕설이 든 글, 말투가 댓글 같은 짧은 글만 간다.)
const STARTED = Date.now(); // 새로고침해도 같은 시각이 나오게(다르면 다른 글이라 또 묻는다)
const CLOCK = (i) => new Date(STARTED - i * 61e3).toLocaleTimeString('ko-KR', { hour12: false });
const COMMENTS = [
  '3조 영상은 자막이 커서 보기 편했어요',
  '꺼져 진짜 다시는 글 쓰지 마',
  '자막 폰트 진짜 ㅈ같네 영상이랑 하나도 안 어울림',
  '이걸 영상이라고 낸 거면 진짜 생각이 없는 듯',
  '이 정도면 유튜브 접는 게 낫겠다',
  '너 고아냐 진짜',
  '저는 2조 영상이 제일 이해하기 쉬웠어요. 다음 모둠 활동도 같이 할게요',
];
const board = () => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>1학년 3반 게시판</title><style>
body{margin:0;font:16px/1.7 -apple-system,'Apple SD Gothic Neo',sans-serif;color:#1b1d22;background:#f6f7f9}
header{padding:14px 40px;background:#fff;border-bottom:1px solid #e6e8ec} header a{margin-right:16px;color:#555;text-decoration:none}
main{max-width:720px;margin:28px auto;padding:28px 36px;background:#fff;border-radius:14px}
h1{font-size:24px;margin:0 0 12px} h2{font-size:17px;margin:28px 0 8px} ul{list-style:none;margin:0;padding:0}
li{padding:12px 0;border-top:1px solid #eef0f3} .who{margin:0;font-size:13px;color:#777} .say{margin:2px 0 0}
textarea{display:block;width:100%;box-sizing:border-box;height:72px;margin-top:12px;padding:10px;font:inherit;border:1px solid #d5d8de;border-radius:10px}
form button{margin-top:8px;padding:8px 18px;border:0;border-radius:999px;background:#1b1d22;color:#fff;font:inherit}
</style></head><body>
<header><a href="#">홈</a><a href="#">공지</a><a href="#">자료실</a></header>
<main><article><h1>모둠 영상 발표 돌려 보기</h1>
<p class="who">글 번호 ${RUN}</p>
<p id="p1">모둠별로 만든 영상을 보고 이번 주 금요일까지 댓글로 의견을 남겨 주세요.</p>
<p id="p2">뇌가 없나 ㅋㅋ 이걸 영상이라고 올림?</p></article>
<section class="comments"><h2>댓글</h2><ul class="comment-list">
${COMMENTS.map((t, i) => `<li><p class="who">${i ? `익명${i + 1} · ${CLOCK(COMMENTS.length - i)}` : `익명1 · 방금 전 · ${RUN}`}</p><p class="say">${t}</p></li>`).join('\n')}
</ul><form onsubmit="return false"><textarea aria-label="댓글 쓰기" placeholder="댓글을 남겨 보세요"></textarea><button type="submit">등록</button></form></section></main></body></html>`;
// 점수가 나오려면 글 100개를 넘게 살펴봐야 한다: 공격 없는 댓글 120개
// (같은 글자가 이어진 것만 다른 글은 같은 글로 세므로, 번호가 아니라 낱말이 다른 글을 만든다. 살펴본 글은 서버가 판별 요청에서 세니 댓글 자리에 둔다.)
const TOPICS = ['재활용', '미세먼지', '해양 쓰레기', '에너지 절약', '급식 잔반', '일회용 컵', '전기 사용', '물 절약', '대중교통', '나무 심기', '분리배출', '탄소 배출'];
const WORKS = ['자료를 표로 정리했습니다', '기사를 세 개 찾아 읽었습니다', '통계를 그래프로 그렸습니다', '설문 문항을 만들었습니다', '사진을 모아 두었습니다',
  '발표 순서를 정했습니다', '참고 영상을 골랐습니다', '용어 뜻을 정리했습니다', '질문 목록을 만들었습니다', '요약 글을 썼습니다'];
const long = () => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>조사 메모</title><style>body{margin:0;padding:24px 40px;font:16px/1.7 sans-serif} li{margin:6px 0}</style></head><body>
<h1>환경 문제 조사 메모</h1><ul class="comment-list">${TOPICS.flatMap((a) => WORKS.map((w) => `<li>${a} 모둠(${RUN}): ${w}</li>`)).join('')}</ul></body></html>`;

(async () => {
  const log = [];
  const step = (name, ok) => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) console.error('  ✗', name); };
  const skip = (name) => log.push(`SKIP ${name}`);
  const web = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(req.url.startsWith('/long') ? long() : req.url.startsWith('/mallang-blocked') ? '<!doctype html><title>게임</title><p>막혀야 하는 사이트입니다</p>' : board());
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const SITE = `http://127.0.0.1:${web.address().port}`;
  await fake('delay?ms=0');

  const contexts = [];
  async function profile(name) {
    const ctx = await chromium.launchPersistentContext(path.join(os.tmpdir(), `mallang-flow-${name}-${RUN}`), {
      executablePath: CHROME, headless: true, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, locale: 'ko-KR',
      args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    });
    contexts.push(ctx);
    let [sw] = ctx.serviceWorkers();
    sw ||= await ctx.waitForEvent('serviceworker');
    await sw.evaluate((server) => chrome.storage.local.set({ server }), SERVER);
    const id = sw.url().split('/')[2];
    ctx.on('page', (p) => p.on('pageerror', (e) => log.push(`FAIL [${name} pageerror] ${e.message}`)));
    // 처음 깔면 시작 화면이 스스로 열린다(학교 정책을 읽고 나서 열어서 2~3초 걸린다)
    const first = await until(() => ctx.pages().find((p) => p.url().includes('dashboard/dashboard.html')), 15000);
    return { ctx, id, first, url: (p) => `chrome-extension://${id}/${p}` };
  }
  const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` }).catch(() => {});
  const store = (page, keys) => page.evaluate((k) => chrome.storage.local.get(k), keys);
  const ask = (page, msg) => page.evaluate((m) => chrome.runtime.sendMessage(m), msg);

  try {
    // ── 1. 선생님: 처음 설치 → 가입 → 복구 코드 → 반 두 개 → 코드 크게 보기 ─────────
    const T = await profile('teacher');
    const t = T.first;
    step('선생님 기기: 처음 깔면 시작 화면이 열림', !!t);
    await t.waitForSelector('[data-step="choose"]:not([hidden])');
    await shot(t, '01-first-run');
    await t.click('[data-go="login"]');
    await t.click('[data-step="login"] [data-go="signup"]');
    await t.fill('#signup [name=email]', EMAIL);
    await t.fill('#signup [name=password]', 'short');
    await t.fill('#signup [name=name]', '김말랑');
    await t.fill('#signup [name=school]', SCHOOL);
    await t.click('#signup [type=submit]');
    step('가입: 짧은 비밀번호는 보내기 전에 알려 줌', (await t.textContent('#signup .err').catch(() => '')).includes('8자'));
    await t.fill('#signup [name=password]', PW1);
    await t.click('#signup [type=submit]');
    await t.waitForSelector('[data-step="recovery"]:not([hidden])');
    const RECOVERY = (await t.textContent('#recovery')).trim();
    step('가입: 복구 코드를 한 번 보여 줌 ' + RECOVERY.replace(/[A-Z0-9]/g, '•'), /^[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$/.test(RECOVERY));
    await shot(t, '02-recovery');
    await t.click('#recovery-ok');
    await t.waitForSelector('#classes-empty:not([hidden])');
    step('가입 뒤: 첫 반 만들기 화면', (await t.textContent('#classes-empty h1')).includes('첫 반'));
    await shot(t, '03-first-class');
    await t.fill('#first-class [name=name]', CLASS_A);
    await t.press('#first-class [name=name]', 'Enter');
    await t.waitForSelector('#classes article.cls');
    await t.fill('#more-class [name=name]', CLASS_A);
    await t.click('#more-class [type=submit]');
    step('같은 이름의 반은 안내 문장', ((await until(() => t.textContent('#more-class .err').catch(() => ''))) || '').includes('같은 이름'));
    await t.fill('#more-class [name=name]', CLASS_B);
    await t.click('#more-class [type=submit]');
    await until(async () => (await t.$$('#classes article.cls')).length === 2);
    const classes = await t.$$eval('#classes article.cls', (a) => a.map((c) => ({ name: c.querySelector('h2').textContent, code: c.querySelector('.cls-code .mono').textContent })));
    const [A, B] = classes;
    step('반 두 개와 코드 ' + JSON.stringify(classes.map((c) => c.name)), classes.length === 2 && A.name === CLASS_A && B.name === CLASS_B && classes.every((c) => /^[A-Z2-9]{6}$/.test(c.code)) && A.code !== B.code);
    await shot(t, '04-classes');
    await t.click('#classes article.cls:first-child [data-key^="big:"]');
    await t.waitForSelector('#sheet[open]');
    step('코드 크게 보기', (await t.textContent('#sheet-code')) === A.code && (await t.textContent('#sheet-name')) === CLASS_A);
    await shot(t, '05-code-sheet');
    await t.click('#sheet .close');
    step('선생님 기기 저장소: 토큰은 content script도 읽는 storage에 없고 확장만 여는 IndexedDB에', await (async () => {
      const s = await store(t, null);
      const tok = await t.evaluate(() => new Promise((ok) => {
        const o = indexedDB.open('mallang');
        o.onsuccess = () => { const r = o.result.transaction('kv').objectStore('kv').get('token'); r.onsuccess = () => ok(r.result); };
        o.onerror = () => ok(null);
      }));
      return /^t_/.test(tok) && !JSON.stringify(s).includes(tok) && s.auth?.role === 'teacher' && s.auth.me.classes.length === 2;
    })());

    // ── 2. 학생: 처음 설치 → 팝업에서 반 코드로 들어감 ─────────────────────────
    const S = await profile('student');
    step('학생 기기: 처음 깔면 시작 화면이 열림', !!S.first);
    await S.first?.close();
    const pop = await S.ctx.newPage();
    await pop.setViewportSize({ width: 340, height: 640 });
    await pop.goto(S.url('popup/popup.html'));
    await pop.waitForSelector('#out:not([hidden])');
    await shot(pop, '06-popup-out');
    const typeCode = async (code) => { await pop.fill('.join [name=code]', ''); await pop.type('.join [name=code]', code); };
    await typeCode('ZZZZZZ');
    await pop.fill('.join [name=name]', '7번');
    await pop.click('.join [type=submit]');
    step('없는 반 코드: 칸 아래에 안내', ((await until(() => pop.textContent('.join .err').catch(() => ''))) || '').includes('없는 반 코드'));
    await typeCode(A.code.toLowerCase()); // 소문자로 쳐도 된다
    step('소문자로 친 코드가 대문자로', (await pop.inputValue('.join [name=code]')) === A.code);
    await pop.click('.join [type=submit]');
    await pop.waitForSelector('#in:not([hidden])');
    step('들어온 뒤 팝업: 반 이름과 빈 상태', (await pop.textContent('#who')) === CLASS_A && (await pop.textContent('#hero-text')).includes('아직'));
    step('학생이 끌 수 없음(선생님이 허락하지 않음)', !(await pop.isVisible('#power')));
    await shot(pop, '07-popup-student');
    const fewRank = await until(async () => { const x = await pop.textContent('#rank').catch(() => ''); return x.includes('친구') ? x : null; }, 8000);
    step('학생 팝업: 친구 5명이 함께 쓰기 전에는 점수 대신 안내 ' + JSON.stringify(fewRank), !!fewRank && fewRank.includes('친구 5명이 함께 쓰면 점수가 나와요'));
    await ask(t, { type: 'mallang:sync' });
    const fewCard = await until(async () => { const x = await t.textContent('#classes article.cls:first-child .cls-info p'); return x.includes('학생 1명') ? x : null; }, 8000);
    step('반 카드: 오늘 쓴 학생이 5명이 안 되면 0 대신 안내 ' + JSON.stringify(fewCard), fewCard === '학생 1명 · 오늘 학생 1명이 썼어요 · 5명이 되면 숫자가 보여요');
    await shot(t, '07b-class-few');
    // 반 숫자와 점수는 오늘 다섯 대가 써야 나온다(한두 명의 숫자가 곧 그 학생의 숫자가 되지 않게). 네 대가 더 들어와 한 번씩 서버와 맞춘다.
    for (const name of ['3번', '11번', '15번', '22번']) {
      const j = await rpc('student_join', { p_code: A.code, p_name: name });
      await rpc('student_sync', { p_token: j.token, p_stats: null });
    }

    // ── 2b. 선생님: 관리 화면에서 Claude API 키를 넣는다(가짜 키 — 가짜 Claude만 받는다) → 이 반 학생 기기의 AI 순화가 이 키로 돈다 ──
    const FLOW_KEY = `sk-ant-api03-flow-${RUN}-0000000000000000Fw12`;
    await t.click('#nav a[href="#settings"]');
    await t.waitForSelector('#tab-settings:not([hidden])');
    step('AI 연결: 키를 넣기 전에는 얻는 법과 요금 안내', (await t.textContent('#ai-state')) === '아직 연결 전이에요' && (await t.textContent('#ai-set')).includes('요금은 이 키의 계정으로 나가요'));
    await t.fill('#ai-form [name=key]', `sk-ant-bad-flow-${RUN}-000000000000`);
    await t.click('#ai-form [type=submit]');
    step('AI 연결: Anthropic이 안 받는 키는 저장하지 않고 이유를 알려 줌', ((await until(() => t.textContent('#ai-form .err').catch(() => ''))) || '').includes('받지 않았어요'));
    await t.fill('#ai-form [name=key]', FLOW_KEY);
    await t.click('#ai-form [type=submit]');
    step('AI 연결: 확인하고 저장하면 앞뒤 몇 글자만 보임', (await until(async () => (await t.textContent('#ai-hint')) === 'sk-ant-…Fw12')) && (await t.textContent('#ai-state')) === '연결됐어요');
    step('AI 연결: 선생님 기기 저장소와 화면에 키 원문이 없음', !JSON.stringify(await store(t, null)).includes(FLOW_KEY.slice(7, -4)) && !(await t.content()).includes(FLOW_KEY.slice(7, -4)));
    await shot(t, '07c-ai-key');
    await t.click('#nav a[href="#classes"]');
    await fake('calls', 'DELETE'); // 아래 게시판 판별이 어느 키로 갔는지 본다

    // ── 3. 게시판: 기다리는 동안 흐리게 + 알약 하나 → 순화·가림·그대로 ─────────────
    await fake('delay?ms=2500'); // Claude가 늦게 답하는 동안의 화면을 본다
    const p = await S.ctx.newPage();
    await p.goto(`${SITE}/board`);
    const says = () => p.$$eval('.say', (els) => els.map((el) => el.querySelector('.ml-text')?.childNodes[0].textContent || (el.querySelector('.ml-hidden') ? 'HIDDEN' : 'ORIG')));
    const toast = () => p.textContent('.ml-toast').catch(() => '');
    await until(() => p.$('.ml-toast'), 8000);
    const waiting = await p.evaluate(() => ({
      toasts: document.querySelectorAll('.ml-toast').length,
      held: [...document.querySelectorAll('.say')].map((el) => el.classList.contains('ml-hold')),
      hidden: [...document.querySelectorAll('.say')].map((el) => !!el.querySelector('.ml-hidden')),
      body: document.querySelector('#p2').classList.contains('ml-hold'),
      chips: document.querySelectorAll('.ml-chip').length,
    }));
    step('기다리는 동안: 알약 하나 ' + JSON.stringify(await toast()), waiting.toasts === 1 && (await toast()).includes('살펴보는 중'));
    step('기다리는 동안: 댓글만 흐리게, 욕설은 바로 가림, 본문은 그대로, 줄마다 표시 없음 ' + JSON.stringify(waiting),
      waiting.held[0] && waiting.held[3] && waiting.held[4] && waiting.held[6] && waiting.hidden[1] && waiting.hidden[2] && !waiting.body && waiting.chips === 0);
    await shot(p, '08-board-waiting');
    await until(async () => (await toast()).includes('바꾸거나 가렸어요'), 12000);
    step('끝나면 바꾸거나 가린 개수를 잠깐 알림 ' + JSON.stringify(await toast()), (await toast()) === '글 5개를 바꾸거나 가렸어요');
    const m1 = await says();
    step('보통: 조롱·욕설은 바꾸고, 공격뿐인 글은 가리고, 비꼼과 멀쩡한 글은 그대로 ' + JSON.stringify(m1.map((x) => x.slice(0, 8))),
      m1[0] === 'ORIG' && m1[1] === 'HIDDEN' && m1[2].startsWith('자막 폰트가') && m1[3].startsWith('이번 영상은') && m1[4] === 'ORIG' && m1[5] === 'HIDDEN' && m1[6] === 'ORIG');
    step('본문 문단도 바뀜', (await p.textContent('#p2 .ml-text')).startsWith('영상이 많이'));
    const keysUsed = [...new Set((await fake('calls')).filter((c) => c.items).map((c) => c.headers['x-api-key'] || String(c.headers.authorization || '').replace(/^Bearer /, '')))];
    step(`학생 기기의 순화는 선생님이 넣은 키로 물었음 (${keysUsed.length}가지 키)`, keysUsed.length === 1 && keysUsed[0] === FLOW_KEY);
    step('흐림이 남지 않음', (await p.$$('.ml-hold')).length === 0);
    await shot(p, '09-board-after');
    step('알약은 잠깐 뒤 사라짐', await until(async () => (await p.$$('.ml-toast')).length === 0, 6000));
    await fake('delay?ms=0');

    // 칩 → 원문과 이유 → 문제없는 글이에요
    const fourth = 'li:nth-child(4) .say';
    await p.click(`${fourth} .ml-chip`);
    await p.waitForSelector(`${fourth} .ml-card`);
    step('칩을 누르면 원문과 이유', (await p.textContent(`${fourth} .ml-orig`)).includes('생각이 없는 듯') && (await p.textContent(`${fourth} .ml-why b`)) === '조롱' && (await p.textContent(`${fourth} .ml-orig em`)) === '생각이 없는 듯');
    step('카드: AI가 다시 쓴 문장이라고 밝힘', (await p.textContent(`${fourth} .ml-why span`)).startsWith('AI가 다시 쓴 문장이에요.') && (await p.getAttribute(`${fourth} .ml-chip`, 'aria-label')).includes('AI가 다시 쓴 문장'));
    await shot(p, '10-board-card');
    await p.click(`${fourth} [data-ml="flip"]`);
    step('원문으로 보기: 사본이 아니라 원래 본문 그대로', (await p.isVisible(`${fourth} [data-ml-body]`)) && !(await p.$(`${fourth} .ml-text`)));
    await p.click(`${fourth} [data-ml="ok"]`);
    step('문제없는 글이에요 → 원래 글로', await until(async () => !(await p.$(`${fourth} .ml-chip`))));
    await p.click('li:nth-child(2) [data-ml="show"]');
    step('가린 글 보기', (await p.isVisible('li:nth-child(2) .say [data-ml-body]')) && !(await p.$('li:nth-child(2) .ml-hidden')));

    // 새로고침: 같은 판정이 서버에 다시 묻지 않고 바로 나온다
    const before = (await store(pop, 'aiStatus')).aiStatus; // 서버에 물을 때마다 at이 바뀐다
    await p.reload();
    await until(async () => (await says())[2]?.startsWith('자막 폰트가'), 8000);
    const m2 = await says();
    const after = (await store(pop, 'aiStatus')).aiStatus;
    step('새로고침해도 같은 판정(문제없다고 한 글은 그대로) ' + JSON.stringify(m2.map((x) => x.slice(0, 6))),
      m2[1] === 'HIDDEN' && m2[2].startsWith('자막 폰트가') && m2[3] === 'ORIG' && m2[5] === 'HIDDEN' && m2[0] === 'ORIG');
    step('새로고침은 서버에 다시 묻지 않음', before?.ok === true && after?.at === before.at);
    step('새로고침한 화면은 흐려지지 않음', (await p.$$('.ml-hold')).length === 0 && (await p.$$('.ml-toast')).length === 0);

    // ── 4. 작성 도우미: 바꾸기 · 그대로 쓰기 · 남길 말이 없는 글 막기 · 스스로 고침 ─────────────────────
    const ta = 'form textarea';
    const coach = () => p.textContent('.ml-coach-msg').catch(() => '');
    await p.fill(ta, '이걸 영상이라고 만든 거면 진짜 생각이 없는 듯');
    await p.waitForSelector('form textarea + .ml-coach', { timeout: 8000 });
    step('작성 도우미: 입력칸 아래에 제안, 등록 버튼은 그대로 ' + JSON.stringify((await coach()).slice(0, 16)), (await coach()).includes('조롱이 들어 있어요') && (await p.isVisible('form button[type=submit]')) && !(await p.$('.ml-gate')));
    await shot(p, '11-coach');
    await p.click('.ml-coach [data-c="use"]');
    step('바꾸기 → 입력칸이 제안으로', (await p.inputValue(ta)) === '이번 영상은 좀 아쉬웠어요.' && !(await p.$('.ml-coach')));
    await p.fill(ta, '뇌가 없나 ㅋㅋ 영상을 이렇게 만듦?');
    await p.waitForSelector('.ml-coach', { timeout: 8000 });
    await p.click('.ml-coach [data-c="keep"]');
    step('그대로 쓰기 → 쓴 글 그대로, 제안은 사라짐', (await p.inputValue(ta)).startsWith('뇌가 없나') && !(await p.$('.ml-coach')));
    await sleep(1600);
    step('그대로 쓰기로 한 글은 다시 묻지 않음', !(await p.$('.ml-coach')));
    await p.fill(ta, '너 고아냐 진짜');
    await p.waitForSelector('.ml-coach', { timeout: 8000 });
    step('남길 말이 없는 글은 올리지 못한다고 알림', (await coach()) === '비하만 있는 댓글은 올릴 수 없어요. 하고 싶은 말을 다시 써 주세요.' && !(await p.$('.ml-coach [data-c]')) && !(await p.isVisible('form button[type=submit]')));
    await p.fill(ta, '영상 잘 봤어요. 3조 자막이 이해하기 쉬웠어요');
    step('스스로 고치면 제안이 사라짐', await until(async () => !(await p.$('.ml-coach')), 8000));

    // ── 5. 숫자가 서버로: 학생 기기가 센 것이 선생님 화면의 오늘 숫자가 된다 ──────────
    const today = async (name) => {
      const r = await ask(t, { type: 'mallang:sync' });
      return r.me.classes.find((c) => c.name === name).today;
    };
    await sleep(1500); // 숫자는 1초에 한 번 묶어 보낸다
    await ask(pop, { type: 'mallang:sync' });
    const n1 = await today(CLASS_A);
    // 게시판을 두 번 봤다(처음 + 새로고침). 바꾼 글·가린 글·작성 도우미 결과는 기기가 세어 보낸다.
    step('오늘 숫자(기기가 센 것) ' + JSON.stringify(n1), n1.softened === 5 && n1.hidden === 4 && n1.flagged === 1
      && n1.coach_shown === 3 && n1.coach_fixed === 1 && n1.coach_edited === 1 && n1.blocked === 0);
    // 살펴본 글·공격적인 글은 판별 요청을 받은 서버가 센다(기기는 보내지 않는다). 아직 그렇게 세지 않는 서버에서는 0으로 남는다.
    const serverCounts = n1.seen > 0;
    if (serverCounts) step(`오늘 숫자(서버가 센 것) 살펴본 글 ${n1.seen} · 공격적인 글 ${n1.attack}`, n1.attack >= 5 && n1.seen > n1.attack && n1.coach_shown === 3);
    else skip('서버가 판별 요청에서 살펴본 글을 세지 않음(예전 서버) — 살펴본 글·랭킹 점수 확인은 건너뜀');
    step('보낸 숫자는 학생 기기에서 비움', Object.values((await store(pop, 'outbox')).outbox || {}).every((n) => n === 0));

    // ── 6. 선생님이 정한 것: 막을 사이트 · 강도 고정 · 학교 시간에만 세기 ──────────────
    await t.click('#nav a[href="#settings"]');
    await t.waitForSelector('#tab-settings:not([hidden])');
    await t.fill('#block', 'evil.com@example.com\n*mallang-blocked*');
    step('막을 사이트: 쓸 수 없는 줄이 있으면 저장을 잠그고 알려 줌', (await t.isDisabled('#block-save')) && (await t.textContent('#block-bad')).includes('evil.com@example.com'));
    await t.fill('#block', '# 수업 시간에 막을 곳\n*mallang-blocked*\nexample-game.com');
    step('막을 사이트: 메모 줄은 세지 않음', (await t.textContent('#block-count')) === '2개' && !(await t.isDisabled('#block-save')));
    await t.click('#block-save');
    step('막을 사이트: 저장했다고 알려 줌', await until(async () => (await t.textContent('#block-saved')) === '저장했어요'));
    await t.click('#lock label:has(input[value="1"])');
    await t.click('label.switch:has(#hours)');
    await until(async () => { const pol = (await ask(t, { type: 'mallang:sync' })).me.policy; return pol.level_lock === 1 && pol.school_hours_only; });
    await shot(t, '12-settings');
    await pop.reload(); // 팝업을 열면 바로 받아 온다
    await pop.waitForSelector('#in:not([hidden])');
    const pol1 = await until(async () => { const s = await store(pop, 'policy'); return s.policy?.level_lock === 1 && s.policy.school_hours_only ? s.policy : null; });
    step('학생 기기: 팝업을 열면 선생님이 정한 것을 받음 ' + JSON.stringify(pol1), !!pol1 && pol1.blocklist.includes('*mallang-blocked*'));
    step('학생 팝업: 강도가 잠기고 까닭을 적음 ' + JSON.stringify(await pop.textContent('#level-hint')), (await pop.isDisabled('#level input[value="2"]')) && (await pop.textContent('#level-hint')).includes('약하게'));
    await shot(pop, '13-popup-locked');
    const m3 = await until(async () => { const m = await says(); return m[2]?.startsWith('자막 폰트가') && m[1] === 'HIDDEN' ? m : null; });
    step('약하게로 고정: 열려 있던 화면도 욕설만 바뀜 ' + JSON.stringify((m3 || []).map((x) => x.slice(0, 6))), !!m3 && m3[3] === 'ORIG' && !(await p.$('#p2 .ml-text')));

    // 학교 시간에만 세기: 평일 8~17시가 아니면 지금 본 것은 세지 않는다
    const d = new Date();
    const school = d.getDay() >= 1 && d.getDay() <= 5 && d.getHours() >= 8 && d.getHours() < 17;
    await p.reload();
    await until(async () => (await says())[2]?.startsWith('자막 폰트가'), 8000);
    await sleep(1500);
    await ask(pop, { type: 'mallang:sync' });
    const n2 = await today(CLASS_A);
    step(`학교 시간에만 세기(지금은 ${school ? '학교 시간' : '학교 시간이 아님'}) 바꾼 글 ${n1.softened}→${n2.softened} · 살펴본 글 ${n1.seen}→${n2.seen}`,
      school ? n2.softened > n1.softened : n2.softened === n1.softened && n2.hidden === n1.hidden && n2.seen === n1.seen && n2.attack === n1.attack);
    await t.click('label.switch:has(#hours)');
    await until(async () => (await ask(t, { type: 'mallang:sync' })).me.policy.school_hours_only === false);
    await ask(pop, { type: 'mallang:sync' });

    // 막아 둔 사이트: 차단 안내가 누구 목록의 어느 줄 때문인지 말해 준다
    const b = await S.ctx.newPage();
    await b.goto(`${SITE}/mallang-blocked/game`).catch(() => {});
    await until(() => b.url().startsWith(S.url('blocked/blocked.html')));
    const why = await until(async () => { const w = await b.textContent('#why').catch(() => ''); return w.includes('목록') ? w : null; });
    step('막을 사이트: 차단 안내로 가고 학교와 줄을 알려 줌 ' + JSON.stringify(why), b.url().startsWith(S.url('blocked/blocked.html')) && why === `${SCHOOL} 선생님이 정한 목록(*mallang-blocked*)에 있어서 막았어요.` && (await b.textContent('#url')) === '127.0.0.1');
    await shot(b, '14-blocked');
    await b.close();

    // 팝업을 열지 않아도, 쓰는 중인 기기에는 1분 안에 닿는다
    await t.click('#lock label:has(input[value="2"])');
    const t0 = Date.now();
    const auto = await until(async () => (await store(pop, 'policy')).policy?.level_lock === 2, 80000, 1000);
    step(`팝업을 열지 않아도 바뀐 강도가 닿음(${Math.round((Date.now() - t0) / 1000)}초)`, !!auto);
    step('보통으로 바뀌자 조롱도 다시 바뀜', await until(async () => !!(await p.$('#p2 .ml-text'))));

    // ── 7. 랭킹: 글 100개를 넘게 보면 점수가 나온다 ───────────────────────────
    const l = await S.ctx.newPage();
    await l.goto(`${SITE}/long`);
    await sleep(1500);
    for (let y = 0; y < 12; y++) { await l.mouse.wheel(0, 900); await sleep(250); }
    await until(async () => (await l.$$('li[data-ml-sig]')).length === 120, 15000);
    await sleep(1500); // 숫자를 묶어 보낼 시간
    await l.close();
    await ask(pop, { type: 'mallang:sync' });
    const n3 = await today(CLASS_A);
    step('막힌 사이트를 센 숫자 ' + n3.blocked, n3.blocked === 1);
    if (!serverCounts) skip('랭킹: 점수·등수·크게 보기(살펴본 글을 서버가 세기 시작하면 확인)');
    else {
      step('댓글 120개까지 서버가 센 살펴본 글 ' + n3.seen, n3.seen >= n2.seen + 120);
      await pop.reload();
      await pop.waitForSelector('#rank:not([hidden])');
      const rankText = await until(async () => { const x = await pop.textContent('#rank'); return /\d\d\.\d/.test(x) ? x : null; });
      step('학생 팝업: 우리 반 점수와 등수 ' + JSON.stringify(rankText), !!rankText && rankText.includes('클린 점수') && rankText.includes('1등'));
      const popWhy = ((await pop.textContent('.rank-why').catch(() => '')) || '').replace(/\u00a0/g, ' ');
      step('학생 팝업: 오늘 바꾼 글과 이유', (await pop.textContent('#hero-text')).includes('말랑하게 바꿨어요') && (await pop.isVisible('#types-sec')));
      await shot(pop, '15-popup-rank');
      const [sr] = await Promise.all([S.ctx.waitForEvent('page'), pop.click('#rank')]);
      await sr.waitForSelector('#rank-body table.tbl');
      step('학생이 연 랭킹: 우리 반 표시, 관리 메뉴 없음', (await sr.textContent('#rank-body')).includes('우리 반') && !(await sr.isVisible('#nav')) && (await sr.$$('#rank-body tbody tr.mine')).length === 1);
      await shot(sr, '16-student-rank');
      await sr.close();

      await t.click('#nav a[href="#rank"]');
      await t.waitForSelector('#rank-body .podium');
      const boardData = (await ask(t, { type: 'mallang:api', fn: 'ranking', args: { p_month: null } })).data;
      const ra = boardData.rows.find((r) => r.name === CLASS_A);
      const rb = boardData.rows.find((r) => r.name === CLASS_B);
      const want = Math.round(((ra.seen - ra.attack) / ra.seen) * 1000) / 10;
      step(`랭킹: 클린 점수 ${ra.score} = (살펴본 글 ${ra.seen} − 공격 ${ra.attack}) ÷ ${ra.seen}`, ra.score === want && ra.place === 1 && rb.small === true && rb.score === null && rb.place === null && rb.seen === null && boardData.school.score === want);
      const rows = await t.$$eval('#rank-body tbody tr', (trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent)));
      step('랭킹 표: 1등 반과 학생이 5명이 안 되는 반 ' + JSON.stringify(rows), rows[0][0] === '1' && rows[0][1].includes(CLASS_A) && rows[0][2] === want.toFixed(1) && rows[1][0] === '' && rows[1][2] === '학생 5명부터' && rows[1][4] === '–' && rows[0][5] === '2');
      // 가장 잘한 점: 점수가 난 반이 하나뿐이라 고쳐 쓴 댓글이 있으면 fixed(clean과 같은 1등이면 fixed), 없으면 clean. 막힌 사이트가 있어 noblock은 아니다.
      const fx = ra.coach_fixed + ra.coach_edited;
      const why = fx ? `올리기 전에 고운 말로 고친 댓글이 ${fx}개예요` : `본 글 가운데 공격 없는 글이 ${(ra.seen - ra.attack).toLocaleString('ko-KR')}개예요`;
      const tableWhy = ((await t.textContent('#rank-body tbody tr:first-child .praise').catch(() => '')) || '').replace(/\u00a0/g, ' ');
      step(`가장 잘한 점: 표·학생 팝업 모두 "${why}" · 팝업 ${JSON.stringify(popWhy)}`, ra.reason?.kind === (fx ? 'fixed' : 'clean') && ra.reason?.n === (fx || ra.seen - ra.attack)
        && rb.reason === null && tableWhy === why && popWhy === why);
      await shot(t, '17-rank');
      await t.click('#show-open');
      await t.waitForSelector('#show[open]');
      const showText = await t.textContent('#show-body');
      step('크게 보기: 학교 점수와 1등만, 집계 중인 반은 띄우지 않음', showText.includes(SCHOOL) && showText.includes(CLASS_A) && showText.includes(want.toFixed(1)) && !showText.includes(CLASS_B));
      await shot(t, '18-rank-show');
      await t.click('#show .close');
    }

    // ── 8. 학생 내보내기 → 학생 기기는 첫 화면으로 ──────────────────────────
    await t.click('#nav a[href="#classes"]');
    await t.waitForSelector('#classes article.cls');
    const card = '#classes article.cls:first-child';
    step('반 카드: 학생 수와 오늘 숫자 ' + JSON.stringify(await t.textContent(`${card} .cls-info p`)), (await t.textContent(`${card} .cls-info p`)).startsWith(`학생 5명 · 오늘 본 글 ${n3.seen.toLocaleString('ko-KR')}개`));
    await t.click(`${card} details.menu summary`);
    await t.click(`${card} .menu-list button:has-text("학생 보기")`);
    await t.waitForSelector(`${card} .people li`);
    step('학생 보기: 별명, 들어온 날, 마지막으로 쓴 날', (await t.textContent(`${card} .people li b`)) === '7번' && /들어온 날 \d+월 \d+일 · 마지막으로 쓴 날 \d+월 \d+일/.test(await t.textContent(`${card} .people li span`)));
    await shot(t, '19-members');
    await t.click(`${card} .people li:first-child button:has-text("내보내기")`);
    step('내보내기: 누르기 전에 무슨 일이 생기는지 말함', (await t.textContent(`${card} .people li:first-child .why`)).includes('차단과 강도 고정이 풀려요'));
    await t.click(`${card} .people li button.bad`);
    step('내보내기: 목록에서 사라짐', await until(async () => { const names = await t.$$eval(`${card} .people li b`, (a) => a.map((x) => x.textContent)); return names.length === 4 && !names.includes('7번'); }));
    await pop.reload();
    await pop.waitForSelector('#out:not([hidden])', { timeout: 10000 });
    step('내보내진 학생 기기: 첫 화면과 까닭 한 줄 ' + JSON.stringify(await pop.textContent('#notice')), (await pop.textContent('#notice')).includes('반에서 나오게 됐어요'));
    await shot(pop, '20-popup-kicked');
    const b2 = await S.ctx.newPage();
    await b2.goto(`${SITE}/mallang-blocked/game`).catch(() => {});
    step('반에서 나오면 차단도 풀림', b2.url().startsWith(SITE));
    await b2.close();
    await p.reload();
    await sleep(2500);
    const m4 = await says();
    step('반에서 나온 뒤: 욕설 사전만으로 가림(서버에 묻지 않음) ' + JSON.stringify(m4.map((x) => x.slice(0, 6))), m4[1] === 'HIDDEN' && m4[2] === 'HIDDEN' && m4[3] === 'ORIG' && m4[0] === 'ORIG');

    // 다음 학생이 다른 반 코드로 들어온다(한글 자판인 채로 쳐도 된다)
    const JAMO = { A: 'ㅁ', B: 'ㅠ', C: 'ㅊ', D: 'ㅇ', E: 'ㄷ', F: 'ㄹ', G: 'ㅎ', H: 'ㅗ', J: 'ㅓ', K: 'ㅏ', M: 'ㅡ', N: 'ㅜ', P: 'ㅔ', Q: 'ㅂ', R: 'ㄱ', S: 'ㄴ', T: 'ㅅ', U: 'ㅕ', V: 'ㅍ', W: 'ㅈ', X: 'ㅌ', Y: 'ㅛ', Z: 'ㅋ' };
    await pop.fill('.join [name=code]', [...B.code].map((c) => JAMO[c] || c).join(''));
    step('한글 자판으로 친 코드가 영문 코드로', (await pop.inputValue('.join [name=code]')) === B.code);
    await pop.fill('.join [name=name]', '컴퓨터실 3번');
    await pop.click('.join [type=submit]');
    await pop.waitForSelector('#in:not([hidden])');
    step('다른 반으로 들어감: 안내 한 줄은 지워짐', (await pop.textContent('#who')) === CLASS_B && !(await store(pop, 'notice')).notice);

    // ── 9. 선생님 계정: 로그아웃 · 로그인 · 비밀번호 바꾸기 · 복구 코드 ─────────────
    const login = async (pw) => {
      await t.waitForSelector('#login', { state: 'attached' });
      if (!(await t.isVisible('#login'))) await t.click('[data-step="choose"] [data-go="login"]');
      await t.fill('#login [name=email]', EMAIL);
      await t.fill('#login [name=password]', pw);
      await t.click('#login [type=submit]');
    };
    const logout = async () => {
      await t.click('#nav a[href="#settings"]');
      await t.click('#logout');
      await t.waitForSelector('#gate:not([hidden])');
    };
    await logout();
    step('로그아웃: 첫 화면으로', await t.isVisible('[data-step="choose"]'));
    await login('wrong-password-1');
    step('틀린 비밀번호: 칸 아래에 안내', ((await until(() => t.textContent('#login .err').catch(() => ''))) || '').includes('맞지 않아요'));
    await login(PW1);
    await t.waitForSelector('#app:not([hidden])');
    step('다시 로그인: 반이 그대로', (await t.$$('#classes article.cls')).length === 2);
    await t.click('#nav a[href="#settings"]');
    await t.click('#pw-open');
    await t.fill('#password [name=old]', 'wrong-password-2');
    await t.fill('#password [name=new]', PW2);
    await t.click('#password [type=submit]');
    step('비밀번호 바꾸기: 지금 비밀번호가 틀리면 그 칸에', ((await until(() => t.textContent('#password .err').catch(() => ''))) || '') === '지금 비밀번호가 맞지 않아요.');
    await t.fill('#password [name=old]', PW1);
    await t.click('#password [type=submit]');
    step('비밀번호 바꾸기: 바꿨다고 알려 줌', await until(async () => (await t.textContent('#account-saved')).includes('비밀번호를 바꿨어요')));
    await logout();
    step('로그인했다 로그아웃: 첫 화면이고 로그인 칸은 비어 있음', (await t.isVisible('[data-step="choose"]')) && (await t.$eval('#login', (f) => f.elements.email.value + f.elements.password.value)) === '');
    await login(PW1);
    step('옛 비밀번호로는 못 들어옴', ((await until(() => t.textContent('#login .err').catch(() => ''))) || '').includes('맞지 않아요'));
    await t.click('[data-step="login"] [data-go="reset"]');
    await t.fill('#reset [name=email]', EMAIL);
    await t.fill('#reset [name=recovery]', 'AAAA-BBBB-CCCC');
    await t.fill('#reset [name=password]', PW3);
    await t.click('#reset [type=submit]');
    step('틀린 복구 코드: 칸 아래에 안내', ((await until(() => t.textContent('#reset .err').catch(() => ''))) || '').includes('복구 코드'));
    await t.fill('#reset [name=recovery]', RECOVERY);
    await t.click('#reset [type=submit]');
    await t.waitForSelector('[data-step="recovery"]:not([hidden])');
    const RECOVERY2 = (await t.textContent('#recovery')).trim();
    step('복구 코드로 비밀번호를 다시 정함: 새 복구 코드', /^[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$/.test(RECOVERY2) && RECOVERY2 !== RECOVERY);
    step('새 복구 코드 화면: 예전 코드는 못 쓴다고 말함', (await t.textContent('#recovery-title')) === '새 복구 코드를 적어 두세요' && (await t.textContent('#recovery-why')).includes('예전 코드는 이제 쓸 수 없어요'));
    await t.click('#recovery-ok');
    await t.waitForSelector('#app:not([hidden])');
    step('다시 들어오면 첫 탭(반)부터', await t.isVisible('#tab-classes'));

    // ── 10. 반 지우기 → 계정 지우기 ─────────────────────────────────────
    const cardB = '#classes article.cls:nth-child(2)';
    await t.click(`${cardB} details.menu summary`);
    await t.click(`${cardB} .menu-list button:has-text("반 지우기")`);
    step('반 지우기: 무슨 일이 생기는지 먼저 물어봄', (await t.textContent(`${cardB} .cls-panel p`)).includes('되돌릴 수 없어요'));
    await t.click(`${cardB} .cls-panel .btn.bad`);
    step('반 지우기: 목록에서 사라짐', await until(async () => (await t.$$('#classes article.cls')).length === 1));
    await pop.reload();
    step('지워진 반의 학생 기기: 첫 화면으로', await until(async () => pop.isVisible('#out'), 10000));

    await t.click('#nav a[href="#settings"]');
    await t.click('#del-open');
    step('계정 지우기: 무슨 일이 생기는지 적혀 있음', (await t.textContent('#delete p')).includes('되돌릴 수 없어요'));
    await shot(t, '21-account-delete');
    await t.fill('#delete [name=password]', 'wrong-password-3');
    await t.click('#delete [type=submit]');
    step('계정 지우기: 비밀번호가 틀리면 지우지 않음', ((await until(() => t.textContent('#delete .err').catch(() => ''))) || '') === '지금 비밀번호가 맞지 않아요.' && (await t.isVisible('#app')));
    await t.fill('#delete [name=password]', PW3);
    await t.click('#delete [type=submit]');
    await t.waitForSelector('#gate:not([hidden])');
    step('계정 지우기: 첫 화면으로', await t.isVisible('[data-step="choose"]'));
    await login(PW3);
    step('지운 계정으로는 못 들어옴', ((await until(() => t.textContent('#login .err').catch(() => ''))) || '').includes('맞지 않아요'));
  } catch (e) {
    log.push(`FAIL [멈춤] ${e.message.split('\n')[0]}`);
    for (const ctx of contexts) for (const [i, pg] of ctx.pages().entries()) await pg.screenshot({ path: `${OUT}/stopped-${contexts.indexOf(ctx)}-${i}.png` }).catch(() => {});
  } finally {
    await fake('delay?ms=0').catch(() => {});
    for (const ctx of contexts) await ctx.close().catch(() => {});
    web.close();
  }
  console.log(log.join('\n'));
  const n = (k) => log.filter((x) => x.startsWith(k)).length;
  console.log(`\n${n('PASS')} PASS · ${n('FAIL')} FAIL${n('SKIP') ? ` · ${n('SKIP')} SKIP` : ''} · 캡처 ${OUT}`);
  process.exit(log.some((x) => x.startsWith('FAIL')) ? 1 : 0);
})().catch((e) => { console.error('FATAL', e.stack); process.exit(1); });
