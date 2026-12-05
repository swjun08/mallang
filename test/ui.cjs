// 팝업과 관리 화면의 흐름과 모양을 확인한다. 확장을 Chromium에 올리되, 배경(서비스 워커)과 저장소는
// 화면마다 가짜로 바꿔 끼운다 — 서버나 배경 코드 없이 화면만 따로 돌고, 장면마다 처음 상태를 정할 수 있다.
//   node test/ui.cjs [출력 폴더]   → PASS/FAIL 줄 + 화면 캡처(밝게·어둡게)
const { chromium, CHROME } = require('./chrome.cjs');
const path = require('path');
const EXT = path.resolve(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(require('os').tmpdir(), 'mallang-ui'));
require('fs').mkdirSync(OUT, { recursive: true });

// ── 가짜 자료 ─────────────────────────────────────────────
const kst = (d) => d.toLocaleDateString('sv', { timeZone: 'Asia/Seoul' });
const TODAY = new Date().toLocaleDateString('sv');
const M0 = kst(new Date()).slice(0, 7); // 이번 달
const M1 = kst(new Date(Date.UTC(+M0.slice(0, 4), +M0.slice(5) - 2, 15))).slice(0, 7); // 지난달
const ym = (m) => `${m.slice(0, 4)}년 ${+m.slice(5)}월`;
const LONG = '2학년 1반 방과후 인공지능 동아리 심화반 (화·목)';
const zero = { seen: 0, attack: 0, softened: 0, hidden: 0, coach_shown: 0, coach_fixed: 0, coach_edited: 0, blocked: 0, flagged: 0 };
const POLICY = { blocklist: ['*casino*', 'example-game.com'], level_lock: null, allow_pause: false, school_hours_only: false };
const CLASSES = [
  { id: 'c1', name: '1학년 3반', code: 'K7M2QX', members: 24, users: 21, small: false, today: { ...zero, seen: 310, attack: 12, softened: 9, hidden: 3, coach_fixed: 2 } },
  { id: 'c2', name: '1학년 4반', code: 'P4WT9B', members: 22, users: 18, small: false, today: { ...zero, seen: 180, attack: 5, softened: 4, hidden: 1 } },
  { id: 'c3', name: LONG, code: 'H8RN3D', members: 2, users: 1, small: true, today: null },
];
const MEMBERS = {
  c1: [{ id: 'm1', name: '서준', joined: TODAY, last_seen: TODAY }, { id: 'm2', name: '7번', joined: TODAY, last_seen: null },
    { id: 'm3', name: '아주아주아주 긴 별명을 쓰는 학생', joined: TODAY, last_seen: TODAY }],
  c2: [],
};
const row = (id, name, seen, attack, fixed, score, prev, place, mine = false) =>
  ({ class_id: id, name, seen, attack, coach_shown: fixed * 2, coach_fixed: fixed, coach_edited: fixed ? 1 : 0, blocked: 0, score, prev_score: prev, place, mine });
// 반마다 이번 달 가장 잘한 점. 서버는 점수가 난 반에만 주고, n은 그 반 자기 숫자다.
const WHY = { c1: { kind: 'clean', n: 1231 }, c2: { kind: 'improved', n: 1.2 }, c4: { kind: 'fixed', n: 8 }, c5: { kind: 'noblock', n: 0 }, c3: { kind: 'fixed', n: 2 } };
const ROWS = [
  row('c1', '1학년 3반', 1240, 9, 5, 99.3, 99.1, 1), row('c2', '1학년 4반', 980, 10, 3, 99.0, 97.8, 2), row('c4', '2학년 2반', 1500, 21, 7, 98.6, 98.6, 3),
  row('c5', '2학년 3반', 760, 14, 0, 98.2, 98.9, 4), row('c3', LONG, 420, 12, 1, 97.1, null, 5), row('c6', '3학년 1반', 40, 1, 0, null, null, null),
  // 함께 쓴 학생이 5명이 안 되는 반: 숫자가 전부 null로 오고 맨 아래에 온다
  { class_id: 'c7', name: '3학년 2반', small: true, seen: null, attack: null, coach_shown: null, coach_fixed: null, coach_edited: null, blocked: null, score: null, prev_score: null, place: null, mine: false },
].map((r) => ({ ...r, reason: WHY[r.class_id] || null }));
const BOARDS = {
  [M0]: { month: M0, months: [M0, M1], min_seen: 100, min_users: 5, school: { seen: 4940, attack: 67, score: 98.6, prev_score: 98.0 }, improved: 'c2', rows: ROWS },
  [M1]: { month: M1, months: [M0, M1], min_seen: 100, school: { seen: 3100, attack: 62, score: 98.0, prev_score: null }, improved: null,
    rows: [row('c5', '2학년 3반', 900, 10, 2, 98.9, null, 1), row('c1', '1학년 3반', 1100, 10, 1, 99.1, null, 1), row('c2', '1학년 4반', 500, 11, 0, 97.8, null, 3)] },
};
const TEACHER = { email: 't@school.kr', name: '김말랑', school: '말랑고등학교', policy: POLICY, classes: CLASSES, members: MEMBERS, boards: BOARDS };
const meT = (db = TEACHER) => ({ role: 'teacher', email: db.email, name: db.name, school: db.school, policy: db.policy, classes: db.classes, min_users: 5, ai: db.ai ?? null });
const KEY = { hint: 'sk-ant-…ab12', added: TODAY, bad: false, low: false }; // 서버는 키 원문 대신 이것만 준다
const meS = { role: 'student', name: '서준', class: { id: 'c5', name: '2학년 3반' }, school: '말랑고등학교', policy: { ...POLICY, level_lock: 2 } };
const RANK = { month: M0, score: 98.2, prev_score: 98.9, place: 4, of: 6, seen: 760, min_seen: 100, reason: WHY.c5 };
const STATS = { day: TODAY, softened: 41, hidden: 4, types: { 욕설: 19, 조롱: 13, '외모 비하': 7, 혐오: 4, 비꼼: 2 } };
// 학생에게는 3등 안의 반과 자기 반만 온다
const STUDENT = { ...TEACHER, classes: [], boards: { [M0]: { ...BOARDS[M0], rows: [...ROWS.slice(0, 3), { ...ROWS[3], mine: true }] }, [M1]: BOARDS[M1] }, rank: RANK };

// ── 화면에 끼워 넣는 가짜 배경·저장소(페이지 안에서 돈다) ────
function stub(seed) {
  const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
  const store = clone(seed.storage || {});
  const db = clone(seed.db || {});
  const listeners = [];
  const tell = (ch) => setTimeout(() => listeners.forEach((f) => f(ch, 'local')));
  const local = {
    async get(keys) {
      if (keys == null) return clone(store);
      const ks = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      return Object.fromEntries(ks.filter((k) => k in store).map((k) => [k, clone(store[k])]));
    },
    async set(obj) {
      const ch = {};
      for (const [k, v] of Object.entries(obj)) {
        ch[k] = { oldValue: store[k], newValue: v };
        store[k] = clone(v);
      }
      tell(ch);
    },
    async remove(keys) {
      const ch = {};
      for (const k of [].concat(keys)) {
        ch[k] = { oldValue: store[k] };
        delete store[k];
      }
      tell(ch);
    },
  };
  const me = () => ({ role: 'teacher', email: db.email, name: db.name, school: db.school, policy: clone(db.policy), classes: clone(db.classes), ai: clone(db.ai ?? null) });
  const no = (code, message) => ({ ok: false, code, message });
  const login = async () => (await local.set({ auth: { role: 'teacher', me: me() } }), { ok: true, me: me() });
  const cls = (id) => db.classes.find((c) => c.id === id);
  const CODES = ['K7M2QX', 'P4WT9B', 'H8RN3D', 'Z5CV6E'];

  async function answer(m) {
    const a = m.args || {};
    const planted = window.__fail[m.op || m.fn || m.type]; // 테스트가 심어 둔 실패
    if (planted) return no(...planted);
    if (m.type === 'mallang:sync') {
      if (!store.auth) return no('AUTH', '다시 로그인해 주세요.');
      if (store.auth.role === 'student') return { ok: true, me: store.auth.me, rank: store.rank };
      return login();
    }
    if (m.type === 'mallang:auth') {
      if (m.op === 'join') {
        if (m.code !== 'K7M2QX') return no('BAD_CODE', '없는 반 코드예요. 선생님께 코드를 다시 확인해 주세요.');
        const s = { ...clone(seed.student), name: m.name };
        await local.set({ auth: { role: 'student', me: s }, policy: s.policy, rank: db.rank });
        return { ok: true, me: s };
      }
      if (m.op === 'login') return m.password === 'mallang-test' ? login() : no('BAD_LOGIN', '이메일이나 비밀번호가 맞지 않아요.');
      if (m.op === 'signup') {
        if (m.email === 'taken@school.kr') return no('EMAIL_TAKEN', '이미 가입한 이메일이에요. 로그인해 주세요.');
        Object.assign(db, { email: m.email, name: m.name, school: m.school, classes: [], policy: { blocklist: [], level_lock: null, allow_pause: false, school_hours_only: false } });
        return { ...(await login()), recovery: 'ABCD-EFGH-JKMN' };
      }
      if (m.op === 'reset') return m.recovery === 'ABCD-EFGH-JKMN' ? { ...(await login()), recovery: 'PQRS-TUVW-XY23' } : no('BAD_RECOVERY', '이메일이나 복구 코드가 맞지 않아요.');
      if (m.op === 'password') return m.old === 'mallang-test' ? { ok: true } : no('BAD_LOGIN', '이메일이나 비밀번호가 맞지 않아요.');
      if (m.op === 'logout') return await local.set({ auth: null, policy: null, rank: null }), { ok: true };
      if (m.op === 'delete') return m.password === 'mallang-test' ? (await local.set({ auth: null, policy: null, rank: null }), { ok: true }) : no('BAD_LOGIN', '지금 비밀번호가 맞지 않아요.');
    }
    if (m.type === 'mallang:api') {
      const c = cls(a.p_class);
      if (m.fn === 'class_create') {
        if (!a.p_name) return no('NAME_REQUIRED', '이름을 적어 주세요.');
        if (db.classes.some((x) => x.name === a.p_name)) return no('NAME_TAKEN', '같은 이름의 반이 이미 있어요.');
        db.classes.push({ id: `n${db.classes.length + 1}`, name: a.p_name, code: CODES[db.classes.length % 4], members: 0, today: clone(seed.zero) });
        return { ok: true, data: clone(db.classes.at(-1)) };
      }
      if (m.fn === 'class_rename') return db.classes.some((x) => x !== c && x.name === a.p_name) ? no('NAME_TAKEN', '같은 이름의 반이 이미 있어요.') : ((c.name = a.p_name), { ok: true, data: clone(c) });
      if (m.fn === 'class_new_code') return (c.code = 'N3WCQD'), { ok: true, data: clone(c) };
      if (m.fn === 'class_delete') return (db.classes = db.classes.filter((x) => x !== c)), { ok: true, data: null };
      if (m.fn === 'member_list') return { ok: true, data: clone(db.members?.[a.p_class] || []) };
      if (m.fn === 'member_remove') {
        for (const [id, list] of Object.entries(db.members)) {
          if (!list.some((x) => x.id === a.p_member)) continue;
          db.members[id] = list.filter((x) => x.id !== a.p_member);
          cls(id).members--;
        }
        return { ok: true, data: null };
      }
      if (m.fn === 'policy_set') {
        db.policy = { blocklist: a.p_blocklist, level_lock: a.p_level_lock, allow_pause: a.p_allow_pause, school_hours_only: a.p_school_hours_only };
        return { ok: true, data: clone(db.policy) };
      }
      if (m.fn === 'teacher_update') return Object.assign(db, { name: a.p_name, school: a.p_school }), { ok: true, data: me() };
      // 진짜 서버처럼: 모양이 아니면 KEY_FORMAT, Anthropic이 안 받는 키(sk-ant-bad…)면 KEY_WRONG, 맞으면 앞뒤 몇 글자만 남긴다
      if (m.fn === 'ai_key_save') {
        if (!/^sk-ant-[\w-]{20,}$/.test(a.p_key)) return no('KEY_FORMAT', 'Claude API 키가 아닌 것 같아요. sk-ant-로 시작하는 키를 통째로 붙여 넣어 주세요.');
        if (/^sk-ant-(admin|oat)/.test(a.p_key)) return no('KEY_KIND', '관리자 키나 로그인 토큰은 쓸 수 없어요. Claude Console → API Keys에서 만든 키를 넣어 주세요.');
        if (a.p_key.startsWith('sk-ant-bad')) return no('KEY_WRONG', 'Anthropic이 이 키를 받지 않았어요. 지운 키는 아닌지, 끝까지 다 복사했는지 확인해 주세요.');
        db.ai = { hint: `${a.p_key.slice(0, 7)}…${a.p_key.slice(-4)}`, added: seed.today, bad: false, low: false };
        return { ok: true, data: { ai: clone(db.ai) } };
      }
      if (m.fn === 'ai_key_delete') return (db.ai = null), { ok: true, data: null };
      if (m.fn === 'ranking') return db.boards[a.p_month || seed.month] ? { ok: true, data: clone(db.boards[a.p_month || seed.month]) } : no('NOT_FOUND', '찾을 수 없어요. 새로고침한 뒤 다시 해 주세요.');
    }
    return no('BAD_REQUEST', '요청을 처리하지 못했어요. 다시 해 주세요.');
  }

  window.__sent = [];
  window.__tabs = [];
  window.__fail = {};
  window.__db = db;
  chrome.runtime.sendMessage = async (m) => {
    window.__sent.push(clone(m));
    await new Promise((r) => setTimeout(r, seed.delay || 30));
    return answer(m);
  };
  Object.assign(chrome.storage.local, local);
  chrome.storage.onChanged.addListener = (f) => listeners.push(f);
  chrome.tabs.create = async (o) => void window.__tabs.push(o.url);
  navigator.clipboard.writeText = async (t) => void (window.__copied = t);
}

(async () => {
  const ctx = await chromium.launchPersistentContext(require('os').tmpdir() + '/mallang-ui-' + Date.now(), {
    executablePath: CHROME,
    headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'ko-KR',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  // 확장 id: 보통은 서비스 워커 주소에서, 배경이 깨져 있으면 확장 관리 화면에서 읽는다(화면은 따로 확인할 수 있게)
  let [sw] = ctx.serviceWorkers();
  sw ||= await ctx.waitForEvent('serviceworker', { timeout: 5000 }).catch(() => null);
  let id = sw?.url().split('/')[2];
  if (!id) {
    const p = await ctx.newPage();
    await p.goto('chrome://extensions');
    id = await p.evaluate(() => new Promise((r) => chrome.developerPrivate.getExtensionsInfo({}, (l) => r(l.find((x) => x.name.startsWith('말랑'))?.id))));
    await p.close();
  }
  if (!id) throw new Error('확장이 올라오지 않았어요(manifest.json을 확인해 주세요)');
  const POPUP = `chrome-extension://${id}/popup/popup.html`;
  const DASH = `chrome-extension://${id}/dashboard/dashboard.html`;

  const log = [];
  const step = (name, ok) => log.push(`${ok ? 'PASS' : 'FAIL'} ${name}`);
  const wait = (p, ms = 150) => p.waitForTimeout(ms);
  const txt = (p, sel) => p.locator(sel).first().innerText({ timeout: 2000 }).catch(() => '');
  const plain = (t) => t.replace(/\u00a0/g, ' '); // 잘한 점 한 줄은 떨어지면 어색한 말을 붙는 빈칸으로 묶어 둔다
  const seen = (p, sel) => p.locator(sel).first().isVisible().catch(() => false);
  const sentOf = (p, key) => p.evaluate((k) => window.__sent.filter((m) => (m.fn || m.op || m.type) === k), key);
  async function open(url, seed, size) {
    const p = await ctx.newPage();
    if (size) await p.setViewportSize(size);
    await p.addInitScript(stub, { zero, month: M0, today: TODAY, student: meS, ...seed });
    p.on('pageerror', (e) => log.push(`FAIL [pageerror] ${e.message}`));
    await p.goto(url);
    await wait(p, 250);
    return p;
  }
  // 밝게·어둡게 한 장씩
  async function shot(p, name) {
    for (const scheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: scheme });
      await wait(p, 250); // 색이 바뀌는 움직임(160ms)이 끝난 뒤
      await p.screenshot({ path: `${OUT}/${name}${scheme === 'dark' ? '-dark' : ''}.png`, fullPage: true });
    }
    await p.emulateMedia({ colorScheme: 'light' });
  }
  const POP = { width: 340, height: 560 };

  // ── 팝업 1: 들어오기 전 → 반 들어가기 ────────────────────
  let p = await open(POPUP, { db: STUDENT }, POP);
  step('팝업: 들어오기 전엔 반 코드 넣기만 보임', (await seen(p, '#out')) && !(await seen(p, '#in')));
  step('팝업: 열면 코드 칸에 커서', await p.evaluate(() => document.activeElement?.name === 'code'));
  await shot(p, 'popup-1-out');
  await p.click('#teacher');
  await p.click('#out [data-about]');
  step('팝업: 선생님이에요 → 선생님 로그인, 아래 링크 → 보는 것과 남기는 것', JSON.stringify(await p.evaluate(() => window.__tabs.map((u) => u.split('/').pop()))) === '["dashboard.html#teacher","dashboard.html#about"]');
  await p.click('#out button[type=submit]');
  step('팝업: 빈 코드 → 코드 칸 아래에 이유', (await txt(p, '.code + .err')).includes('여섯 글자'));
  await p.fill('[name=code]', 'k7m-2q');
  step('팝업: 소문자·기호를 넣어도 코드 글자만 남음', (await p.inputValue('[name=code]')) === 'K7M2Q');
  await p.fill('[name=code]', 'ㅏ7ㅡ2ㅂㅌ');
  step('팝업: 한글 자판으로 쳐도 영문 코드가 됨(ㅏ7ㅡ2ㅂㅌ → K7M2QX)', (await p.inputValue('[name=code]')) === 'K7M2QX');
  await p.fill('[name=code]', '간달'); // rkse kf
  step('팝업: 조합된 한글도 글쇠로 되돌림(간달 → RKSEKF)', (await p.inputValue('[name=code]')) === 'RKSEKF');
  await p.fill('[name=code]', '');
  await p.click('[name=code]');
  await p.keyboard.type('abcdef');
  step('팝업: 여섯 글자를 다 치면 이름 칸으로', await p.evaluate(() => document.activeElement?.name === 'name'));
  await p.keyboard.press('Enter');
  step('팝업: 별명이 비면 그 칸 아래에 이유', (await txt(p, '[name=name] + .err')).includes('별명이나 번호를'));
  await p.keyboard.type('서준');
  await p.keyboard.press('Enter');
  await wait(p);
  step('팝업: 없는 코드 → 코드 칸 아래에 서버가 준 말', (await txt(p, '.code + .err')).includes('없는 반 코드'));
  await shot(p, 'popup-1-out-error');
  await p.fill('[name=code]', 'K7M2QX');
  await p.locator('#out button[type=submit]').dblclick();
  await wait(p, 300);
  step('팝업: 두 번 눌러도 한 번만 보냄', (await sentOf(p, 'join')).length === 2); // 앞의 실패 한 번 + 이번 한 번
  step('팝업: 들어가면 학생 화면', (await seen(p, '#in')) && (await txt(p, '#who')) === '2학년 3반');
  await p.close();

  // ── 팝업 2: 학생 ──────────────────────────────────────────
  const student = (more = {}) => ({ storage: { auth: { role: 'student', me: meS }, policy: meS.policy, rank: RANK, stats: STATS, ...more }, db: STUDENT });
  p = await open(POPUP, student({ exceptions: ['a', 'b', 'c'] }), POP);
  step('팝업 학생: 오늘 숫자', (await txt(p, '#hero-text')).includes('41개') && (await txt(p, '#hero-text')).includes('4개는 가렸어요'));
  step('팝업 학생: 크롬 팝업 높이(600px) 안에 들어가고, 바꾼 이유는 많은 순서로 셋만', (await p.evaluate(() => document.documentElement.scrollHeight)) <= 600 && (await p.locator('#types .bar').count()) === 3);
  step('팝업 학생: 선생님이 끄기를 막으면 스위치 없음', !(await seen(p, '#power')));
  step('팝업 학생: 4등이면 등수 없이 점수와 지난달 차이만', (await txt(p, '#rank')).includes('98.2') && (await txt(p, '#rank')).includes('지난달보다 −0.7') && !(await txt(p, '#rank')).includes('등'));
  step('팝업 학생: 우리 반이 이번 달 가장 잘한 점 한 줄', plain(await txt(p, '.rank-why')) === '막아 둔 사이트를 한 번도 열지 않았어요');
  step('팝업 학생: 잠긴 강도는 못 바꾸고 이유를 말함', (await p.locator('#level input:disabled').count()) === 3 && (await txt(p, '#level-hint')) === '선생님이 ‘보통’으로 정했어요');
  step('팝업 학생: 열 때 동기화', (await sentOf(p, 'mallang:sync')).length === 1);
  await shot(p, 'popup-2-student');
  await p.click('#ex-clear');
  await wait(p);
  step('팝업 학생: 문제없다고 한 글 되돌리기', !(await seen(p, '#ex-row')));
  await p.click('#rank');
  await p.click('#about');
  step('팝업 학생: 점수 카드 → 랭킹, 아래 링크 → 보는 것과 남기는 것', JSON.stringify(await p.evaluate(() => window.__tabs.map((u) => u.split('/').pop()))) === '["dashboard.html#rank","dashboard.html#about"]');
  await p.click('#leave');
  step('팝업 학생: 반 나가기는 한 번 되물음', (await seen(p, '#leave-yes')) && (await sentOf(p, 'logout')).length === 0);
  await shot(p, 'popup-2-student-leave');
  await p.click('#leave-no');
  step('팝업 학생: 취소하면 그대로', (await seen(p, '#leave')) && !(await seen(p, '#leave-yes')));
  await p.click('#leave');
  await p.click('#leave-yes');
  await wait(p, 300);
  step('팝업 학생: 나가면 첫 화면', await seen(p, '#out'));
  await p.close();

  // 서버가 로그아웃시킨 기기: 왜 첫 화면인지 하루 동안 한 줄로 알린다
  p = await open(POPUP, { db: STUDENT, storage: { notice: { at: Date.now(), text: '반에서 나오게 됐어요. 코드를 다시 넣어 주세요.' } } }, POP);
  step('팝업: 반에서 내보내졌으면 까닭 한 줄', (await txt(p, '#notice')) === '반에서 나오게 됐어요. 코드를 다시 넣어 주세요.');
  await shot(p, 'popup-1-out-notice');
  await p.close();
  p = await open(POPUP, { db: STUDENT, storage: { notice: { at: Date.now() - 25 * 3600e3, text: '반에서 나오게 됐어요. 코드를 다시 넣어 주세요.' } } }, POP);
  step('팝업: 하루 지난 안내는 보이지 않음', !(await seen(p, '#notice')));
  await p.close();

  p = await open(POPUP, student({ policy: { ...POLICY, allow_pause: true }, rank: { ...RANK, score: 99.0, prev_score: 97.8, place: 2, reason: WHY.c2 }, managed: { locked: true },
    aiStatus: { ok: false, code: 'QUOTA', detail: '', message: '오늘 AI가 쓸 수 있는 양을 다 썼어요. 새로 보는 글은 내일까지 욕설만 가려요.', at: Date.now() } }), POP);
  step('팝업 학생: 3등 안이면 등수도 보임', (await txt(p, '.rank-place')) === '2등');
  step('팝업 학생: 오른 반은 몇 점 올랐는지 한 줄(점수 옆에 같은 말을 다시 적지 않음)', (await txt(p, '.rank-why')) === '지난달보다 1.2점 올랐어요' && !(await txt(p, '#rank')).includes('+1.2'));
  step('팝업 학생: 학교가 설치한 기기는 반 나가기 없음', !(await seen(p, '#leave')) && (await seen(p, '#about')));
  step('팝업 학생: AI를 다 썼으면 무슨 일인지와 그동안 어떻게 되는지 알림', (await txt(p, '#ai')) === '오늘 AI가 쓸 수 있는 양을 다 썼어요. 새로 보는 글은 내일까지 욕설만 가려요.');
  step('팝업 학생: 풀려 있으면 강도를 고를 수 있음', (await p.locator('#level input:disabled').count()) === 0);
  await shot(p, 'popup-2-student-top3');
  await p.locator('#level input[value="3"]').check({ force: true });
  await p.locator('#enabled').uncheck({ force: true });
  await wait(p);
  step('팝업 학생: 강도·끄기는 저장소에 적음', await p.evaluate(async () => { const s = await chrome.storage.local.get(null); return s.level === 3 && s.enabled === false; }));
  step('팝업 학생: 끄면 쉬는 중', (await txt(p, '#hero-text')).includes('쉬고 있어요'));
  await shot(p, 'popup-2-student-off');
  await p.close();

  // 선생님이 Claude 키를 아직 안 넣었으면: 몇 시간이 지나도 왜 말투가 안 바뀌는지 알린다(키가 들어오면 배경이 지운다)
  const noKey = (teacher, bad) => ({ ok: false, code: 'NO_KEY', detail: bad ? 'bad_key' : '', message: (teacher
    ? bad ? 'AI 키가 맞지 않아요. 관리 화면에서 다시 넣어 주세요' : '관리 화면에서 AI 키를 넣으면 말투도 바꿔 줘요'
    : bad ? '선생님의 AI 키가 맞지 않아요' : '선생님이 AI 키를 넣으면 말투도 바꿔 줘요') + ' · 지금은 욕설만 가려요', at: Date.now() - 3 * 3600e3 });
  const okNow = { ok: true, ms: 800, at: Date.now() - 60e3 };
  p = await open(POPUP, student({ aiStatus: noKey(false) }), POP);
  step('팝업 학생: 선생님 키가 없으면 세 시간 뒤에 열어도 알림', (await txt(p, '#ai')) === '선생님이 AI 키를 넣으면 말투도 바꿔 줘요 · 지금은 욕설만 가려요');
  await shot(p, 'popup-2-student-nokey');
  await p.close();
  p = await open(POPUP, student({ aiStatus: { ...noKey(false), code: 'AI', message: 'AI 연결에 문제가 있어요. 그동안은 욕설만 가려요.' } }), POP);
  step('팝업 학생: 다른 AI 실패는 30분이 지나면 알리지 않음', !(await seen(p, '#ai')));
  await p.close();
  // 서버가 알려 준 선생님 키 상태(me.ai)만으로도: 판별을 해 보기 전이어도 왜 말투가 안 바뀌는지 안다
  const withAi = (ai, more = {}) => ({ storage: { auth: { role: 'student', me: { ...meS, ai } }, policy: meS.policy, rank: RANK, stats: STATS, ...more }, db: STUDENT });
  p = await open(POPUP, withAi(null), POP);
  step('팝업 학생: 선생님이 키를 안 넣었으면(me.ai) 판별 전에도 알림', (await txt(p, '#ai')) === '선생님이 AI 키를 넣으면 말투도 바꿔 줘요 · 지금은 욕설만 가려요');
  await p.close();
  p = await open(POPUP, withAi({ bad: false, low: true }), POP);
  step('팝업 학생: 선생님 키의 크레딧이 떨어졌으면 그대로 알림', (await txt(p, '#ai')) === '선생님 AI 키의 크레딧이 떨어졌어요 · 지금은 욕설만 가려요');
  await shot(p, 'popup-2-student-nocredit');
  await p.close();
  p = await open(POPUP, withAi(null, { aiStatus: okNow }), POP);
  step('팝업 학생: 키가 없어도 AI가 방금 잘 돌았으면(서버 예비 키) 알리지 않음', !(await seen(p, '#ai')));
  await p.close();
  p = await open(POPUP, withAi({ bad: false, low: false }), POP);
  step('팝업 학생: 키가 맞으면 알림 없음', !(await seen(p, '#ai')));
  await p.close();

  p = await open(POPUP, student({ rank: { ...RANK, score: null, prev_score: null, place: null, seen: 40 }, stats: null }), POP);
  step('팝업 학생: 글이 모자라면 집계 중', (await txt(p, '#rank')).includes('아직 집계 중이에요') && (await txt(p, '#rank')).includes('60개를 더 보면'));
  step('팝업 학생: 점수가 없으면 잘한 점 한 줄도 없음', !(await seen(p, '.rank-why')));
  await shot(p, 'popup-2-student-new');
  await p.close();
  p = await open(POPUP, student({ rank: { ...RANK, small: true, min_users: 5, score: null, prev_score: null, place: null, seen: null }, stats: null }), POP);
  const fewRank = await txt(p, '#rank');
  step('팝업 학생: 함께 쓰는 친구가 5명이 안 되면 몇 명부터 점수가 나오는지 ' + JSON.stringify(fewRank), fewRank.includes('친구 5명이 함께 쓰면 점수가 나와요') && !/\d+개를 더 보면|NaN|null/.test(fewRank));
  await shot(p, 'popup-2-student-few');
  await p.close();
  p = await open(POPUP, { storage: { managed: { locked: true } } }, POP);
  step('팝업: 학교가 반을 정해 둔 기기가 반 밖일 때는 코드 칸·선생님 로그인을 보이지 않음', (await seen(p, '#out')) && !(await seen(p, '.join')) && !(await seen(p, '#teacher')) && (await txt(p, '#out h1')) === '반에 들어가는 중이에요');
  await shot(p, 'popup-1-managed-out');
  await p.close();

  // ── 팝업 3: 선생님 ────────────────────────────────────────
  p = await open(POPUP, { storage: { auth: { role: 'teacher', me: meT({ ...TEACHER, ai: KEY }) } }, db: { ...TEACHER, ai: KEY } }, POP);
  step('팝업 선생님: 학교 전체 숫자', (await txt(p, '#hero-text')).includes('13개') && (await txt(p, '#who')) === '선생님');
  step('팝업 선생님: 순위 카드 대신 관리 화면 버튼', (await seen(p, '#manage')) && !(await seen(p, '#rank')));
  step('팝업 선생님: AI가 잘 돌면 알림 없음', !(await seen(p, '#ai')));
  await shot(p, 'popup-3-teacher');
  await p.click('#manage');
  step('팝업 선생님: 관리 화면 열기', (await p.evaluate(() => window.__tabs[0])).endsWith('dashboard/dashboard.html'));
  await p.click('#leave');
  await wait(p, 300);
  step('팝업 선생님: 로그아웃은 바로', await seen(p, '#out'));
  await p.close();

  p = await open(POPUP, { storage: { auth: { role: 'teacher', me: meT({ ...TEACHER, ai: { ...KEY, bad: true } }) }, aiStatus: noKey(true, true) }, db: { ...TEACHER, ai: { ...KEY, bad: true } } }, POP);
  step('팝업 선생님: 키가 맞지 않으면 관리 화면에서 다시 넣으라고', (await txt(p, '#ai')) === 'AI 키가 맞지 않아요. 관리 화면에서 다시 넣어 주세요 · 지금은 욕설만 가려요');
  await shot(p, 'popup-3-teacher-badkey');
  await p.close();
  p = await open(POPUP, { storage: { auth: { role: 'teacher', me: meT({ ...TEACHER, ai: { ...KEY, low: true } }) } }, db: { ...TEACHER, ai: { ...KEY, low: true } } }, POP);
  step('팝업 선생님: 크레딧이 떨어졌으면 충전하라고', (await txt(p, '#ai')) === 'AI 키의 크레딧이 떨어졌어요. Claude Console에서 충전해 주세요 · 지금은 욕설만 가려요');
  await p.close();
  p = await open(POPUP, { storage: { auth: { role: 'teacher', me: meT() } }, db: TEACHER }, POP);
  step('팝업 선생님: 키를 안 넣었으면 관리 화면에서 넣으라고', (await txt(p, '#ai')) === '관리 화면에서 AI 키를 넣으면 말투도 바꿔 줘요 · 지금은 욕설만 가려요');
  await p.close();

  // ── 관리 화면 1: 첫 화면 → 학생 ──────────────────────────
  p = await open(DASH, { db: STUDENT });
  step('첫 화면: 학생·선생님 두 갈래', (await seen(p, '[data-go=student]')) && (await seen(p, '[data-go=login]')));
  await shot(p, 'dash-1-choose');
  await p.click('[data-go=student]');
  step('첫 화면 학생: 코드 칸에 커서', await p.evaluate(() => document.activeElement?.name === 'code'));
  await p.keyboard.type('k7m2qx');
  await p.keyboard.type('7번');
  await shot(p, 'dash-1-student');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  step('첫 화면 학생: 들어가면 준비 끝(랭킹이 먼저 번쩍이지 않음)', (await txt(p, '[data-step=joined] h1')) === '준비 끝이에요' && !(await seen(p, '#app')));
  await shot(p, 'dash-1-joined');
  await p.click('#see-rank');
  await wait(p, 300);
  const sRows = await p.locator('.tbl tbody tr').count();
  step('학생 랭킹: 3등 안과 우리 반만, 메뉴 없음', sRows === 4 && !(await seen(p, '#nav')) && (await txt(p, '.tbl .mine')).includes('우리 반'));
  step('학생 랭킹: 우리 반이 4등이어도 등수는 안 적음', (await txt(p, '.tbl .mine td:first-child')).trim() === '');
  await shot(p, 'dash-1-student-rank');
  await p.close();

  // ── 관리 화면 2: 선생님 가입 → 복구 코드 → 반 ────────────
  p = await open(DASH, { db: { ...TEACHER, classes: [] } });
  await p.click('[data-go=login]');
  await p.click('#login button[type=submit]');
  step('로그인: 빈 칸은 그 칸 아래에', (await txt(p, '#login [name=email] + .err')) === '이메일을 적어 주세요.');
  await p.fill('#login [name=email]', 't@school.kr');
  await p.fill('#login [name=password]', 'wrong-pass');
  await p.keyboard.press('Enter');
  await wait(p);
  step('로그인: 틀리면 비밀번호 칸 아래에', (await txt(p, '#login [name=password] + .err')).includes('맞지 않아요'));
  await shot(p, 'dash-2-login-error');
  await p.click('[data-go=reset]');
  await p.fill('#reset [name=email]', 't@school.kr');
  await p.fill('#reset [name=recovery]', 'WRONG');
  await p.fill('#reset [name=password]', 'new-password');
  await p.keyboard.press('Enter');
  await wait(p);
  step('비밀번호 다시 정하기: 복구 코드가 틀리면 그 칸 아래에', (await txt(p, '#reset [name=recovery] + .err')).includes('복구 코드'));
  await shot(p, 'dash-2-reset');
  await p.click('[data-step=reset] .back');
  await p.click('[data-go=signup]');
  await p.fill('#signup [name=email]', 'taken');
  await p.fill('#signup [name=password]', 'short');
  await p.fill('#signup [name=name]', '김말랑');
  await p.fill('#signup [name=school]', '말랑고등학교');
  await p.keyboard.press('Enter');
  step('가입: 이메일 모양', (await txt(p, '#signup [name=email] + .err')).includes('이메일 주소'));
  await p.fill('#signup [name=email]', 'taken@school.kr');
  await p.keyboard.press('Enter');
  step('가입: 비밀번호 8자', (await txt(p, '#signup [name=password] + .err')).includes('8자 이상'));
  await p.fill('#signup [name=password]', 'mallang-test');
  await p.keyboard.press('Enter');
  await wait(p);
  step('가입: 이미 있는 이메일', (await txt(p, '#signup [name=email] + .err')).includes('이미 가입한'));
  await shot(p, 'dash-2-signup-error');
  await p.fill('#signup [name=email]', 'new@school.kr');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  step('가입: 복구 코드를 먼저 보여 줌(관리 화면으로 바로 넘어가지 않음)', (await txt(p, '#recovery')) === 'ABCD-EFGH-JKMN' && !(await seen(p, '#app')));
  await shot(p, 'dash-2-recovery');
  await p.click('#recovery-copy');
  step('가입: 복구 코드 복사', (await p.evaluate(() => window.__copied)) === 'ABCD-EFGH-JKMN' && (await txt(p, '#recovery-copy')) === '복사했어요');
  await p.click('#recovery-ok');
  step('반: 처음엔 반 만들기 하나만', (await seen(p, '#classes-empty')) && (await txt(p, '#classes-empty h1')).includes('첫 반'));
  await shot(p, 'dash-3-classes-empty');
  await p.click('#first-class button');
  step('반 만들기: 빈 이름', (await txt(p, '#first-class .err')) === '반 이름을 적어 주세요.');
  step('반 이름은 서버가 받는 30자까지만 칠 수 있음', (await p.getAttribute('#first-class [name=name]', 'maxlength')) === '30' && (await p.getAttribute('#more-class [name=name]', 'maxlength')) === '30');
  await p.fill('#first-class [name=name]', '1학년 3반');
  await p.locator('#first-class button').dblclick();
  await wait(p, 300);
  step('반 만들기: 두 번 눌러도 하나만 생김', (await p.locator('.cls').count()) === 1 && (await sentOf(p, 'class_create')).length === 1);
  step('반 만들기: 코드가 보이고 다음 할 일(크게 보기)에 커서', (await txt(p, '.cls .mono')) === 'K7M2QX' && (await p.evaluate(() => document.activeElement?.textContent)) === '크게 보기');
  await p.keyboard.press('Enter');
  await wait(p);
  step('반 코드 크게 보기', (await p.evaluate(() => document.getElementById('sheet').open)) && (await txt(p, '#sheet-code')) === 'K7M2QX' && (await p.locator('.steps li').count()) === 3);
  await shot(p, 'dash-3-code-sheet');
  await p.keyboard.press('Escape');
  await wait(p);
  step('반 코드 크게 보기: Esc로 닫힘', !(await p.evaluate(() => document.getElementById('sheet').open)));
  await p.fill('#more-class [name=name]', '1학년 3반');
  await p.keyboard.press('Enter');
  await wait(p);
  step('반 추가: 같은 이름은 줄 아래에 이유', (await txt(p, '#more-class .err')).includes('같은 이름'));
  await p.fill('#more-class [name=name]', LONG);
  await p.keyboard.press('Enter');
  await wait(p, 300);
  step('반 추가: 두 번째 반', (await p.locator('.cls').count()) === 2 && (await p.inputValue('#more-class [name=name]')) === '');
  await p.close();

  // ── 관리 화면 3: 반 고치기 ────────────────────────────────
  const teacher = (hash = '') => open(DASH + hash, { storage: { auth: { role: 'teacher', me: meT() } }, db: TEACHER });
  p = await teacher();
  step('반: 오늘 숫자와 코드', (await txt(p, '.cls')).includes('학생 24명') && (await txt(p, '.cls')).includes('오늘 본 글 310개') && (await txt(p, '.cls')).includes('바꾸거나 가린 글 12개'));
  const fewCard = await txt(p, '.cls >> nth=2 >> .cls-info p');
  step('반: 오늘 쓴 학생이 5명이 안 되면 0을 보이지 않고 몇 명부터인지 ' + JSON.stringify(fewCard), fewCard === '학생 2명 · 오늘 학생 1명이 썼어요 · 5명이 되면 숫자가 보여요');
  await shot(p, 'dash-3-classes');
  await p.click('.cls >> nth=0 >> .btn >> nth=0');
  step('반: 코드 복사', (await p.evaluate(() => window.__copied)) === 'K7M2QX');
  await p.click('.cls >> nth=0 >> summary');
  await shot(p, 'dash-3-classes-menu');
  await p.click('.menu-list >> text=이름 바꾸기');
  step('이름 바꾸기: 입력칸에 커서, 지금 이름이 들어 있음', await p.evaluate(() => document.activeElement?.name === 'name' && document.activeElement.value === '1학년 3반'));
  await p.keyboard.type('1학년 4반');
  await p.keyboard.press('Enter');
  await wait(p);
  step('이름 바꾸기: 같은 이름이면 이유', (await txt(p, '.cls-panel .err')).includes('같은 이름'));
  await shot(p, 'dash-3-rename');
  await p.fill('.cls-panel [name=name]', '1학년 3반 (정보)');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  step('이름 바꾸기: 저장하면 칸이 닫히고 ⋯ 로 돌아감', (await txt(p, '.cls h2')) === '1학년 3반 (정보)' && !(await seen(p, '.cls-panel')) && (await p.evaluate(() => document.activeElement?.tagName)) === 'SUMMARY');
  await p.keyboard.press('Enter');
  await p.click('.menu-list >> text=코드 새로 만들기');
  await shot(p, 'dash-3-new-code');
  await p.click('.cls-panel >> text=새로 만들기');
  await wait(p, 300);
  step('코드 새로 만들기: 되묻고 바꿈(들어온 기기는 그대로)', (await txt(p, '.cls .mono')) === 'N3WCQD' && (await sentOf(p, 'class_new_code')).at(-1).args.p_kick === undefined);
  await p.click('.cls >> nth=0 >> summary');
  await p.click('.menu-list >> text=코드 새로 만들기');
  step('코드 새로 만들기: 모두 내보내기는 고를 때만', !(await p.isChecked('.cls-panel [name=kick]')));
  await p.check('.cls-panel [name=kick]');
  step('코드 새로 만들기: 모두 내보내기를 고르면 무슨 일이 생기는지 다시 말함', (await txt(p, '.cls-panel p')).includes('모두 내보낼까요'));
  await shot(p, 'dash-3-new-code-kick');
  await p.click('.cls-panel >> text=새로 만들기');
  await wait(p, 300);
  step('코드 새로 만들기: 고른 것을 서버에 같이 보냄', (await sentOf(p, 'class_new_code')).at(-1).args.p_kick === true && !(await seen(p, '.cls-panel')));
  await p.click('.cls >> nth=0 >> summary');
  await p.click('.menu-list >> text=학생 보기');
  await wait(p, 300);
  step('학생 보기: 목록(별명, 들어온 날, 마지막으로 쓴 날)', (await p.locator('.people li').count()) === 3 && (await txt(p, '.people')).includes('아직 쓰지 않았어요') &&
    /들어온 날 \d+월 \d+일 · 마지막으로 쓴 날 \d+월 \d+일/.test(await txt(p, '.people li >> nth=0')));
  await p.click('.people li >> nth=0 >> text=내보내기');
  step('학생 내보내기: 한 번 되물음', (await p.locator('.people li >> nth=0 >> .btn').count()) === 2 && (await sentOf(p, 'member_remove')).length === 0);
  await shot(p, 'dash-3-members');
  await p.click('.people li >> nth=0 >> .btn.bad');
  await wait(p, 300);
  step('학생 내보내기: 목록과 인원이 줄어듦', (await p.locator('.people li').count()) === 2 && (await txt(p, '.cls')).includes('학생 23명'));
  await p.click('.cls >> nth=1 >> summary');
  await p.click('.cls >> nth=1 >> .menu-list >> text=학생 보기');
  await wait(p, 300);
  step('학생 보기: 아무도 없으면 할 일을 말함', (await txt(p, '.cls >> nth=1 >> .cls-panel')).includes('아직 들어온 학생이 없어요'));
  await p.click('.cls >> nth=2 >> summary');
  await p.click('.cls >> nth=2 >> .menu-list >> text=반 지우기');
  step('반 지우기: 무엇이 지워지는지 말하고 되물음', (await txt(p, '.cls >> nth=2 >> .cls-panel')).includes('되돌릴 수 없어요') && (await sentOf(p, 'class_delete')).length === 0);
  await shot(p, 'dash-3-delete');
  await p.click('.cls >> nth=2 >> .cls-panel >> text=취소');
  step('반 지우기: 취소', (await p.locator('.cls').count()) === 3 && !(await seen(p, '.cls >> nth=2 >> .cls-panel')));
  await p.click('.cls >> nth=2 >> summary');
  await p.click('.cls >> nth=2 >> .menu-list >> text=반 지우기');
  await p.click('.cls >> nth=2 >> .cls-panel >> .btn.bad');
  await wait(p, 300);
  step('반 지우기: 지우고 반 이름 칸으로', (await p.locator('.cls').count()) === 2 && (await p.evaluate(() => document.activeElement?.closest('form')?.id)) === 'more-class');
  await p.evaluate(() => (window.__fail.class_create = ['LIMIT', '더 넣을 수 없어요. 반은 60개, 막을 사이트는 500줄까지예요.']));
  await p.fill('#more-class [name=name]', '3학년 9반');
  await p.keyboard.press('Enter');
  await wait(p);
  step('반 추가: 서버가 거절하면 그 말을 그대로', (await txt(p, '#more-class .err')).includes('더 넣을 수 없어요'));
  await p.close();

  // ── 관리 화면 4: 랭킹 ─────────────────────────────────────
  p = await teacher('#rank');
  await wait(p, 300);
  step('랭킹: 학교 전체 한 줄', (await txt(p, '.line1')).replace(/\s+/g, ' ') === '학교 전체 클린 점수 98.6 · 지난달보다 +0.6');
  step('랭킹: 1~3등 단상', (await p.locator('.pod').count()) === 3 && (await txt(p, '.p1')).includes('1학년 3반') && (await txt(p, '.p1')).includes('99.3'));
  step('랭킹: 가장 많이 좋아진 반', (await txt(p, '.best')).includes('1학년 4반') && (await txt(p, '.best')).includes('+1.2') && (await txt(p, '.tbl tbody tr >> nth=1')).includes('가장 많이 좋아진 반'));
  step('랭킹: 선생님은 모든 반과 등수', (await p.locator('.tbl tbody tr').count()) === 7 && (await txt(p, '.tbl tbody tr >> nth=4 >> td >> nth=0')) === '5');
  const fewRow = await p.locator('.tbl tbody tr >> nth=6 >> td').allTextContents();
  step('랭킹: 5명이 안 되는 반은 등수·숫자 없이 "학생 5명부터" ' + JSON.stringify(fewRow), fewRow[0] === '' && fewRow[2] === '학생 5명부터' && fewRow[4] === '–' && fewRow[5] === '–' && !fewRow.join('').includes('0'));
  step('랭킹: 글이 모자란 반은 집계 중', (await txt(p, '.tbl tbody tr >> nth=5')).includes('집계 중'));
  step('랭킹: 고쳐 쓴 횟수는 바꾸기 + 스스로 고침', (await txt(p, '.tbl tbody tr >> nth=0 >> td >> nth=5')) === '6');
  const whys = (await p.$$eval('.tbl tbody tr', (trs) => trs.map((tr) => tr.querySelector('.praise')?.textContent ?? null))).map((t) => t && plain(t));
  step('랭킹 표: 반 이름 아래 가장 잘한 점(점수가 없는 반은 없음) ' + JSON.stringify(whys), JSON.stringify(whys) === JSON.stringify([
    '본 글 가운데 공격 없는 글이 1,231개예요', '지난달보다 1.2점 올랐어요', '올리기 전에 고운 말로 고친 댓글이 8개예요', '막아 둔 사이트를 한 번도 열지 않았어요',
    '올리기 전에 고운 말로 고친 댓글이 2개예요', null, null]));
  step('랭킹 단상: 점수 아래 가장 잘한 점', plain(await txt(p, '#rank-body .p1 .praise')) === '본 글 가운데 공격 없는 글이 1,231개예요' && (await p.locator('#rank-body .pod .praise').count()) === 3);
  step('랭킹: 이번 달', (await txt(p, '#month')) === ym(M0) && (await p.locator('#newer').isDisabled()) && !(await p.locator('#older').isDisabled()));
  await shot(p, 'dash-4-rank');
  await p.click('#show-open');
  await wait(p, 2200); // 단상이 솟는 움직임이 끝난 뒤
  const show = await txt(p, '#show');
  step('교실 화면: 학교 점수, 1~3등, 가장 많이 좋아진 반만', show.includes('98.6') && show.includes('1학년 3반') && show.includes('2학년 2반') && show.includes('가장 많이 좋아진 반'));
  step('교실 화면: 4등 아래 반과 5명이 안 되는 반은 나오지 않음', !show.includes('2학년 3반') && !show.includes('3학년 1반') && !show.includes('3학년 2반') && !show.includes('동아리'));
  step('교실 화면: 무엇을 잰 점수인지 적음', show.includes('우리가 본 글 가운데') && show.includes('우리가 쓴 글의 점수가 아니에요'));
  step('교실 화면: 1~3등 반마다 가장 잘한 점', (await p.locator('#show .pod .praise').count()) === 3 && plain(show).includes('지난달보다 1.2점 올랐어요') && !plain(show).includes('막아 둔 사이트를'));
  await p.screenshot({ path: `${OUT}/dash-4-show.png` });
  await p.keyboard.press('Escape');
  await wait(p);
  step('교실 화면: Esc로 닫힘', !(await p.evaluate(() => document.getElementById('show').open)));
  await p.click('#older');
  await wait(p, 300);
  step('랭킹: 지난달로', (await txt(p, '#month')) === ym(M1) && (await p.locator('.tbl tbody tr').count()) === 3 && (await p.locator('#older').isDisabled()));
  step('랭킹: 지난달 점수가 없으면 차이를 안 적음', !(await txt(p, '.line1')).includes('지난달') && !(await seen(p, '.best')));
  step('랭킹: 점수가 같아 1등이 둘이면 둘 다 1등 자리에', (await p.locator('#rank-body .pod').count()) === 3 && (await p.locator('#rank-body .pod.p1').count()) === 2 && (await p.locator('#rank-body .pod.p3').count()) === 1);
  await shot(p, 'dash-4-rank-prev');
  await p.evaluate(() => (window.__fail.ranking = ['NETWORK', '인터넷 연결을 확인해 주세요.']));
  await p.click('#newer');
  await wait(p, 300);
  step('랭킹: 못 불러오면 이유와 다시 불러오기', (await txt(p, '#rank-body')).includes('인터넷 연결을') && (await seen(p, '#rank-body .btn')));
  await p.evaluate(() => (window.__fail = {}));
  await p.click('#rank-body .btn');
  await wait(p, 300);
  step('랭킹: 다시 불러오기', (await p.locator('#rank-body .pod').count()) === 3);
  await p.close();

  // 3등이 둘이면 넷이 선다(같은 등수인데 한 반만 빠지지 않게). 좁은 화면에서도 넘치지 않는다.
  const TIED = { ...TEACHER, boards: { [M0]: { ...BOARDS[M0], rows: ROWS.map((r) => (r.place === 4 ? { ...r, score: 98.6, place: 3 } : r)) } } };
  p = await open(DASH + '#rank', { storage: { auth: { role: 'teacher', me: meT() } }, db: TIED }, { width: 1024, height: 768 });
  await wait(p, 300);
  step('랭킹: 3등이 둘이면 단상에 넷', (await p.locator('#rank-body .pod').count()) === 4 && (await p.locator('#rank-body .pod.p3').count()) === 2);
  await p.click('#show-open');
  await wait(p, 2200);
  step('교실 화면: 3등이 둘이어도 한 화면에 다 들어옴', (await p.locator('#show .pod').count()) === 4 &&
    (await p.evaluate(() => { const d = document.querySelector('dialog[open]'); return d.scrollHeight <= d.clientHeight && d.scrollWidth <= d.clientWidth; })));
  await p.screenshot({ path: `${OUT}/dash-4-show-tied.png` });
  await p.close();

  // 빔 프로젝터 크기(16:9, 4:3)에서도 한 화면에 다 들어오는지
  for (const [w, h] of [[1920, 1080], [1024, 768]]) {
    p = await open(DASH + '#rank', { storage: { auth: { role: 'teacher', me: meT() } }, db: TEACHER }, { width: w, height: h });
    await wait(p, 300);
    await p.click('#show-open');
    await wait(p, 2200);
    const fits = () => p.evaluate(() => { const d = document.querySelector('dialog[open]'); return d.scrollHeight <= d.clientHeight && d.scrollWidth <= d.clientWidth; });
    step(`교실 화면 랭킹 ${w}×${h}: 한 화면에 다 들어옴`, await fits());
    await p.screenshot({ path: `${OUT}/dash-4-show-${w}.png` });
    await p.keyboard.press('Escape');
    await p.click('nav a[href="#classes"]');
    await p.click('.cls >> nth=2 >> text=크게 보기');
    await wait(p, 300);
    step(`교실 화면 반 코드 ${w}×${h}: 긴 반 이름도 한 화면에`, await fits());
    await p.screenshot({ path: `${OUT}/dash-3-code-sheet-${w}.png` });
    await p.close();
  }

  // 긴 반 이름 + '가장 많이 좋아진 반' 꼬리표 + 잘한 점 한 줄이 한 칸에 모여도 줄이 무너지지 않는다
  const LONGBEST = { ...TEACHER, boards: { [M0]: { ...BOARDS[M0], improved: 'c3' } } };
  for (const w of [1280, 720]) {
    p = await open(DASH + '#rank', { storage: { auth: { role: 'teacher', me: meT() } }, db: LONGBEST }, { width: w, height: 900 });
    await wait(p, 300);
    const geo = await p.evaluate((name) => {
      const tr = [...document.querySelectorAll('.tbl tbody tr')].find((x) => x.querySelector('b')?.textContent === name);
      const at = (el) => el.getBoundingClientRect();
      const td = tr.children[1];
      const [b, who, chip, why] = [td.querySelector('b'), td.querySelector('.who'), td.querySelector('.chip'), td.querySelector('.praise')].map(at);
      return { ok: why.top >= who.bottom - 0.5 && Math.abs(why.left - b.left) < 1 && why.right <= at(td).right + 0.5 && b.width > 80 && chip.bottom <= who.bottom + 0.5, row: Math.round(at(tr).height) };
    }, LONG);
    step(`랭킹 표 ${w}px: 긴 반 이름·꼬리표 아래에 잘한 점이 겹치지 않고 들어감 ` + JSON.stringify(geo), geo.ok);
    await shot(p, `dash-4-rank-long-${w}`);
    await p.close();
  }

  p = await open(DASH + '#rank', { storage: { auth: { role: 'teacher', me: meT({ ...TEACHER, classes: CLASSES.slice(0, 1) }) } },
    db: { ...TEACHER, boards: { [M0]: { month: M0, months: [], min_seen: 100, school: { seen: 40, attack: 1, score: null, prev_score: null }, improved: null, rows: [row('c1', '1학년 3반', 40, 1, 0, null, null, null)] } } } });
  await wait(p, 300);
  step('랭킹: 점수가 나온 반이 없으면 언제 나오는지 말함', (await txt(p, '.stage')).includes('100개 넘게') && (await p.locator('#show-open').isDisabled()));
  await shot(p, 'dash-4-rank-empty');
  await p.close();

  // ── 관리 화면 5: AI 연결(선생님 Claude 키) ────────────────
  p = await teacher('#settings');
  step('AI 연결: 키가 없으면 얻는 법·요금이 어디로 나가는지·붙여 넣는 칸', (await txt(p, '#ai-state')) === '아직 연결 전이에요' && (await p.locator('#ai-how li').count()) === 3 &&
    (await txt(p, '#ai-set')).includes('Claude Console') && (await txt(p, '#ai-set')).includes('요금은 이 키의 계정으로 나가요') && (await seen(p, '#ai-form')) && !(await seen(p, '#ai-btns')));
  await shot(p, 'dash-5-ai-empty');
  await p.click('#ai-form button[type=submit]');
  step('AI 연결: 빈 칸이면 그 칸 아래에', (await txt(p, '#ai-form [name=key] + .err')) === 'Claude API 키를 적어 주세요.');
  await p.fill('#ai-form [name=key]', 'api03-붙여넣다-만-키');
  await p.keyboard.press('Enter');
  await wait(p);
  step('AI 연결: 키 모양이 아니면 이유', (await txt(p, '#ai-form [name=key] + .err')).includes('sk-ant-로 시작하는 키'));
  await p.fill('#ai-form [name=key]', 'sk-ant-bad-01234567890123456789');
  await p.keyboard.press('Enter');
  await wait(p);
  step('AI 연결: Anthropic이 안 받는 키는 저장하지 않고 이유', (await txt(p, '#ai-form [name=key] + .err')).includes('받지 않았어요') && (await txt(p, '#ai-state')) === '아직 연결 전이에요');
  await p.fill('#ai-form [name=key]', 'sk-ant-admin01-0123456789012345678901234567');
  await p.keyboard.press('Enter');
  await wait(p);
  step('AI 연결: 관리자 키·로그인 토큰은 받지 않고 어디서 만든 키를 넣을지 알려 줌', (await txt(p, '#ai-form [name=key] + .err')).includes('API Keys에서 만든 키'));
  step('AI 연결: 붙여 넣은 키는 화면에 그대로 보이지 않음', (await p.evaluate(() => getComputedStyle(document.querySelector('#ai-form [name=key]')).webkitTextSecurity)) === 'disc');
  await p.fill('#ai-form [name=key]', 'sk-ant-api03-mallang-test-key-0000ab12');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  const saved = (await txt(p, '#ai-set')).replace(/\s+/g, ' ');
  step('AI 연결: 저장하면 앞뒤 몇 글자와 넣은 날만, 키 원문은 어디에도 없음 ' + JSON.stringify(saved.slice(0, 80)),
    (await txt(p, '#ai-hint')) === 'sk-ant-…ab12' && saved.includes('에 넣었어요') && (await txt(p, '#ai-state')) === '연결됐어요' && !(await seen(p, '#ai-form')) &&
    (await txt(p, '#ai-done')) === '키를 확인하고 저장했어요' && (await p.inputValue('#ai-form [name=key]')) === '' &&
    !(await p.evaluate(() => JSON.stringify(window.__db) + document.body.innerHTML)).includes('mallang-test-key'));
  await shot(p, 'dash-5-ai-saved');
  await p.click('#ai-change');
  step('AI 연결: 다른 키로 바꾸기 → 칸이 열리고 커서, 취소하면 닫힘', (await seen(p, '#ai-form')) && (await p.evaluate(() => document.activeElement?.name)) === 'key');
  await p.click('#ai-cancel');
  step('AI 연결: 취소', !(await seen(p, '#ai-form')) && (await seen(p, '#ai-btns')));
  await p.click('#ai-del');
  step('AI 연결: 지우기는 한 번 되물음', (await seen(p, '#ai-ask')) && (await txt(p, '#ai-ask')).includes('욕설만 가려요') && (await sentOf(p, 'ai_key_delete')).length === 0);
  await p.click('#ai-ask-yes');
  await wait(p, 300);
  step('AI 연결: 지우면 처음 상태로', (await txt(p, '#ai-state')) === '아직 연결 전이에요' && (await seen(p, '#ai-form')) && (await txt(p, '#ai-saved')) === '키를 지웠어요');
  await p.close();
  p = await open(DASH + '#settings', { storage: { auth: { role: 'teacher', me: meT({ ...TEACHER, ai: { ...KEY, bad: true } }) } }, db: { ...TEACHER, ai: { ...KEY, bad: true } } });
  step('AI 연결: Anthropic이 키를 받지 않게 됐으면 다시 넣어 달라고 하고 칸을 열어 둠', (await txt(p, '#ai-state')) === '키가 맞지 않아요' && (await txt(p, '#ai-lead')).includes('새 키를 넣어 주세요') &&
    (await seen(p, '#ai-form')) && (await seen(p, '#ai-del')) && !(await seen(p, '#ai-change')));
  await shot(p, 'dash-5-ai-badkey');
  await p.close();
  p = await open(DASH + '#settings', { storage: { auth: { role: 'teacher', me: meT({ ...TEACHER, ai: { ...KEY, low: true } }) } }, db: { ...TEACHER, ai: { ...KEY, low: true } } });
  step('AI 연결: 크레딧이 떨어졌으면 어디서 충전하는지 알리고 키는 그대로', (await txt(p, '#ai-state')) === '크레딧이 떨어졌어요' && (await txt(p, '#ai-lead')).includes('Billing에서 충전') &&
    !(await seen(p, '#ai-form')) && (await seen(p, '#ai-change')) && (await txt(p, '#ai-hint')) === 'sk-ant-…ab12');
  await shot(p, 'dash-5-ai-nocredit');
  await p.close();

  // ── 관리 화면 5: 설정 ─────────────────────────────────────
  p = await teacher('#settings');
  step('설정: 저장된 값', (await p.inputValue('#block')) === '*casino*\nexample-game.com' && (await txt(p, '#block-count')) === '2개' && (await p.locator('#block-save').isDisabled()));
  await shot(p, 'dash-5-settings');
  await p.fill('#block', '*casino*\nexample-game.com\nevil.com@example.com\n# 메모\n*');
  step('막을 사이트: 쓸 수 없는 줄을 바로 알려 주고 저장을 막음', (await txt(p, '#block-bad')) === '쓸 수 없는 줄이 있어요: evil.com@example.com, *. 주소는 roblox.com처럼, 주소에 든 낱말은 *roblox*처럼 적어 주세요.' && (await p.locator('#block-save').isDisabled()));
  await shot(p, 'dash-5-block-bad');
  await p.fill('#block', '*casino*\nexample-game.com\n\n  *.bet.example  \n# 메모');
  step('막을 사이트: 고치면 저장할 수 있음', !(await p.locator('#block-save').isDisabled()) && (await txt(p, '#block-count')) === '3개');
  await p.click('#block-save');
  await wait(p, 300);
  const pol = (await sentOf(p, 'policy_set')).at(-1).args;
  step('막을 사이트: 네 값을 같이 보냄', JSON.stringify(pol) === JSON.stringify({ p_blocklist: ['*casino*', 'example-game.com', '*.bet.example', '# 메모'], p_level_lock: null, p_allow_pause: false, p_school_hours_only: false }));
  step('막을 사이트: 저장했다고 알리고 다시 잠금', (await txt(p, '#block-saved')) === '저장했어요' && (await p.locator('#block-save').isDisabled()));
  await p.locator('#lock input[value="2"]').check({ force: true });
  await p.locator('#pause').check({ force: true });
  await p.locator('#hours').check({ force: true });
  await wait(p, 500);
  step('설정: 연달아 바꿔도 앞의 변경이 살아 있음', await p.evaluate(() => { const q = window.__db.policy; return q.level_lock === 2 && q.allow_pause === true && q.school_hours_only === true && q.blocklist.length === 4; }));
  step('설정: 고른 강도를 한 줄로 설명', (await txt(p, '#lock-hint')).includes('조롱까지'));
  await p.evaluate(() => (window.__fail.policy_set = ['NETWORK', '인터넷 연결을 확인해 주세요.']));
  await p.locator('#pause').uncheck({ force: true });
  await wait(p, 300);
  step('설정: 저장이 안 되면 원래대로 돌리고 이유를 적음', (await p.locator('#pause').isChecked()) && (await txt(p, '#pause-bad')).includes('인터넷 연결'));
  await p.evaluate(() => (window.__fail = {}));
  await p.fill('#account [name=name]', '');
  await p.click('#account-save');
  step('계정: 빈 이름', (await txt(p, '#account [name=name] + .err')) === '이름을 적어 주세요.');
  await p.fill('#account [name=name]', '문 선생님');
  await p.fill('#account [name=school]', '말랑고등학교 부설 미래교육센터');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  step('계정: 저장하면 머리의 학교 이름도 바뀜', (await txt(p, '#where')) === '말랑고등학교 부설 미래교육센터' && (await txt(p, '#account-saved')) === '저장했어요');
  await p.click('#pw-open');
  await p.fill('#password [name=old]', 'nope');
  await p.fill('#password [name=new]', 'short');
  await p.keyboard.press('Enter');
  step('비밀번호 바꾸기: 새 비밀번호 8자', (await txt(p, '#password [name=new] + .err')).includes('8자 이상'));
  await p.fill('#password [name=new]', 'brand-new-pass');
  await p.keyboard.press('Enter');
  await wait(p);
  step('비밀번호 바꾸기: 지금 비밀번호가 틀리면 그 칸에', (await txt(p, '#password [name=old] + .err')) === '지금 비밀번호가 맞지 않아요.');
  await shot(p, 'dash-5-password');
  await p.fill('#password [name=old]', 'mallang-test');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  step('비밀번호 바꾸기: 바꾸면 접히고 알림', !(await seen(p, '#password')) && (await txt(p, '#account-saved')).includes('비밀번호를 바꿨어요'));
  step('계정 지우기: 평소엔 조용한 글자 하나', (await seen(p, '#del-open')) && !(await seen(p, '#delete')));
  await p.click('#del-open');
  step('계정 지우기: 무슨 일이 생기는지 먼저 알리고 비밀번호 칸에 커서', (await txt(p, '#delete p')).includes('되돌릴 수 없어요') && (await p.evaluate(() => document.activeElement?.name)) === 'password');
  await p.keyboard.press('Enter');
  step('계정 지우기: 빈 비밀번호', (await txt(p, '#delete .err')) === '지금 비밀번호를 적어 주세요.');
  await p.fill('#delete [name=password]', 'nope');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  step('계정 지우기: 비밀번호가 틀리면 그 칸에 알리고 지우지 않음', (await txt(p, '#delete .err')) === '지금 비밀번호가 맞지 않아요.' && (await seen(p, '#app')));
  await shot(p, 'dash-5-delete');
  await p.click('#del-cancel');
  step('계정 지우기: 취소하면 접힘', !(await seen(p, '#delete')) && (await seen(p, '#del-open')));
  await p.click('#logout');
  await wait(p, 300);
  step('로그아웃: 첫 화면으로, 보던 탭은 잊음', (await seen(p, '[data-go=student]')) && !(await seen(p, '#app')) && !new URL(p.url()).hash);
  await p.close();

  p = await teacher('#settings');
  await p.click('#del-open');
  await p.fill('#delete [name=password]', 'mallang-test');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  step('계정 지우기: 지우면 첫 화면으로', (await seen(p, '[data-go=student]')) && !(await seen(p, '#app')) && (await sentOf(p, 'delete')).length === 1);
  await p.close();

  // 로그인이 풀린 선생님: 로그인 단계부터, 까닭 한 줄과 함께
  p = await open(DASH, { storage: { notice: { at: Date.now(), teacher: true, text: '로그인이 풀렸어요. 다시 로그인해 주세요.' } } });
  step('로그인이 풀렸으면 로그인 단계와 까닭 한 줄', (await seen(p, '#login')) && (await txt(p, '#notice')) === '로그인이 풀렸어요. 다시 로그인해 주세요.');
  await shot(p, 'dash-2-login-notice');
  await p.close();

  // ── 관리 화면 6: 보는 것과 남기는 것, 좁은 화면 ───────────
  p = await open(DASH + '#about', {});
  step('보는 것과 남기는 것: 들어오기 전에도 열림, 네 줄', (await p.locator('.facts > div').count()) === 4 && (await txt(p, '.facts')).includes('무엇을 썼는지는 볼 수 없어요'));
  const facts = (await txt(p, '#about .card')).replace(/\s+/g, ' ');
  step('보는 것과 남기는 것: 읽지 않는 화면·AI에 보내는 글·남기는 것·선생님이 보는 목록까지 사실대로',
    ['쓰다 멈춘 글(500자까지)', '주요 메일·은행·관공서·문서 도구와 웹 메신저, 쪽지·대화 화면은 아예 읽지 않아요', '욕설은 어느 글에서나 기기 안에서 바로 가려요',
      '댓글 자리의 글, 욕설이 든 글, 댓글·게시글처럼 사람이 쓴 짧은 글만 보내요', 'Anthropic의 Claude가 읽어요', '비밀번호 칸이 있는 화면의 글은 기기 밖으로 나가지 않아요',
      '열쇠(토큰)', '별명·들어온 날·마지막으로 쓴 날', '선생님 계정(이메일·이름·학교)', '30일까지만 쓰고 그 뒤에 지워요', '학생이 쓰는 중인 글은 서버에 저장하지 않아요',
      '기기 목록(별명, 들어온 날, 마지막으로 쓴 날)', '글 속에 적힌 이름까지 지우지는 못해요', '모델 학습에 쓰지 않고'].every((w) => facts.includes(w)));
  await shot(p, 'dash-6-about');
  await p.click('#about-back');
  await wait(p);
  step('보는 것과 남기는 것: 돌아가면 첫 화면', await seen(p, '[data-go=student]'));
  await p.click('[data-step=choose] a');
  await wait(p);
  step('첫 화면에서도 들어갈 수 있음', await seen(p, '.facts'));
  await p.close();

  p = await open(DASH + '#teacher', {});
  step('팝업의 선생님이에요로 오면 로그인부터, 이메일 칸에 커서', (await seen(p, '#login')) && (await p.evaluate(() => document.activeElement?.name)) === 'email');
  await p.close();

  for (const hash of ['', '#rank', '#settings']) {
    p = await open(DASH + hash, { storage: { auth: { role: 'teacher', me: meT() } }, db: TEACHER }, { width: 390, height: 800 });
    await wait(p, 300);
    step(`좁은 화면(390px) ${hash || '#classes'}: 옆으로 넘치지 않음`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.screenshot({ path: `${OUT}/dash-7-narrow${hash.replace('#', '-')}.png`, fullPage: true });
    await p.close();
  }

  console.log(log.join('\n'));
  console.log(`\n${log.filter((l) => l.startsWith('PASS')).length} PASS · ${log.filter((l) => l.startsWith('FAIL')).length} FAIL · 캡처 ${OUT}`);
  await ctx.close();
  process.exit(log.some((l) => l.startsWith('FAIL')) ? 1 : 0);
})().catch((e) => { console.error('FATAL', e.stack); process.exit(1); });
