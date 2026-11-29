// 말랑의 일꾼(서비스 워커). 서버와 말하는 건 여기뿐이다 — 화면과 content script는 메시지로 부탁하고, 토큰은 여기서만 붙인다.
// 글 판별은 서버가 한다(모델·프롬프트·Claude 키 모두 서버에 있다 — supabase/README.md). 확장에는 키가 없다.
// 선생님이 관리 화면에서 붙인 키도 서버로 한 번 보내고 끝이다(이 기기에 남기지 않는다).
importScripts('config.js', 'filter.js', 'settings.js', 'api.js', 'block.js');

const A = globalThis.MallangApi;
const local = chrome.storage.local;
const session = chrome.storage.session;
const bad = (code = 'BAD_REQUEST') => Object.assign(new Error(code), { code });

// ── 로그인 상태 ───────────────────────────────────────────
// auth(누구인지)·policy(선생님이 정한 것)·rank(우리 반 순위)는 화면이 읽기만 한다. 쓰는 건 여기뿐이다.

const MINE = ['enabled', 'level', 'exceptions', 'stats']; // 이 기기를 쓰던 사람이 남긴 것 — 사람이 바뀌면 물려주지 않는다(함께 쓰는 컴퓨터)

// 토큰(로그인 열쇠)은 이 일꾼만 여는 IndexedDB에 둔다. chrome.storage.local은 웹페이지에 들어간 content script도 읽을 수 있어서,
// 거기 두면 content script가 뚫렸을 때 선생님 계정을 통째로 쓸 수 있다.
function idb(mode, fn) {
  return new Promise((done, fail) => {
    const open = indexedDB.open('mallang', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => (db.close(), done(req.result));
      tx.onerror = tx.onabort = () => (db.close(), fail(tx.error));
    };
  });
}
// 예전 판은 토큰을 chrome.storage.local(authToken)에 두었다. 처음 한 번 옮기고 지운다.
let moved = null;
const move = () => (moved ||= (async () => {
  const { authToken } = await local.get('authToken');
  if (authToken) await idb('readwrite', (kv) => kv.put(authToken, 'token'));
  await local.remove('authToken');
})().catch((e) => ((moved = null), Promise.reject(e))));
async function token() {
  await move();
  return (await idb('readonly', (kv) => kv.get('token'))) || null;
}
const setToken = async (t) => (await move(), idb('readwrite', (kv) => (t ? kv.put(t, 'token') : kv.delete('token'))));

async function signIn(role, { token: t, me }) {
  await local.remove(['policy', 'rank', 'outbox', 'aiStatus', 'notice', ...MINE]);
  await setToken(t);
  await local.set({ auth: { role, me }, ...(role === 'student' && { policy: me.policy }) });
}

// t를 주면 그 토큰으로 로그인해 있을 때만 지운다(그새 다시 로그인했으면 건드리지 않는다)
async function signOut(t) {
  if (t && (await token()) !== t) return;
  // 끄기는 반 안에서만 고를 수 있으니, 나오면 켜진 상태로 돌아간다(첫 화면에는 다시 켤 스위치가 없다)
  await setToken(null);
  await local.remove(['auth', 'policy', 'rank', 'outbox', 'aiStatus', 'notice', ...MINE]);
}

// 서버가 이 토큰을 모른다고 했다(반에서 내보내졌거나, 반이 지워졌거나, 로그인 기간이 끝났다).
// 이 기기도 로그아웃하고, 왜 첫 화면으로 돌아왔는지 팝업과 시작 화면에 한 줄 남긴다(다시 들어오면 지워진다).
async function kicked(t) {
  const { auth } = await local.get('auth');
  if ((await token()) !== t) return;
  await signOut(t);
  await local.set({
    notice: {
      at: Date.now(),
      teacher: auth?.role === 'teacher', // 선생님이었으면 시작 화면이 로그인 단계부터 보여 준다
      text: auth?.role === 'teacher'
        ? '로그인이 풀렸어요. 다시 로그인해 주세요.'
        : '반에서 나오게 됐어요. 코드를 다시 넣어 주세요.',
    },
  });
  joinManaged().catch(() => {}); // 학교가 반을 정해 둔 기기는 내보내져도 그 반으로 다시 들어간다
}

// 토큰을 붙여 서버 함수를 부른다. 서버가 모르는 토큰이라고 하면 이 기기도 로그아웃한다.
// ai_key_save만 판별 함수(judge)로 간다: 서버가 Anthropic에 키를 확인한 뒤 저장한다.
async function call(fn, args = {}) {
  const authToken = await token();
  if (!authToken) throw bad('AUTH');
  try {
    if (fn === 'ai_key_save') return await A.saveKey(authToken, String(args.p_key || ''));
    return await A.rpc(fn, { ...args, p_token: authToken });
  } catch (e) {
    if (e.code === 'AUTH' && e.server) await kicked(authToken);
    throw e;
  }
}

const code = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); // "k7m-2qx" → "K7M2QX"

const SIGN_IN = {
  signup: (m) => A.rpc('teacher_signup', { p_email: m.email, p_password: m.password, p_name: m.name, p_school: m.school }),
  login: (m) => A.rpc('teacher_login', { p_email: m.email, p_password: m.password }),
  reset: (m) => A.rpc('teacher_reset', { p_email: m.email, p_recovery: m.recovery, p_password: m.password }),
  // 학생 기기가 다시 들어올 때는 갖고 있던 토큰을 같이 보낸다: 같은 반이면 자리를 이어 쓰고, 다른 반이면 앞 반의 자리를 비운다
  join: (m, was) => A.rpc('student_join', {
    p_code: code(m.code), p_name: String(m.name || '').trim(), ...(was.auth?.role === 'student' && was.token && { p_old_token: was.token }),
  }),
};

async function authOp(m) {
  const was = { auth: (await local.get('auth')).auth, token: await token() };
  const leave = () => A.rpc(was.auth?.role === 'teacher' ? 'teacher_logout' : 'student_leave', { p_token: was.token }).catch(() => {});
  if (m.op === 'logout') {
    // 그동안 센 숫자를 마지막으로 보내고 나간다. 서버에 못 닿아도 이 기기에서는 로그아웃한다.
    if (was.token) {
      await sync().catch(() => {});
      await leave();
    }
    await signOut();
    return {};
  }
  if (m.op === 'password') {
    await call('teacher_password', { p_old: m.old, p_new: m.new });
    return {};
  }
  if (m.op === 'delete') {
    await call('teacher_delete', { p_password: m.password }); // 계정과 반·학생·기록이 서버에서 모두 지워진다
    await signOut();
    return {};
  }
  if (!SIGN_IN[m.op]) throw bad();
  const r = await SIGN_IN[m.op](m, was);
  // 다른 계정으로 바꿔 들어오면 앞 계정은 서버에서도 정리한다(학생이 다시 들어온 경우는 서버가 예전 토큰으로 이미 정리했다)
  if (was.token && !(m.op === 'join' && was.auth?.role === 'student')) leave();
  const role = m.op === 'join' ? 'student' : 'teacher';
  await signIn(role, r);
  if (role === 'student') sync().catch(() => {}); // 우리 반 순위를 바로 받아 둔다
  return { me: r.me, ...(r.recovery && { recovery: r.recovery }) };
}

// 관리 화면이 부르는 서버 함수. 여기 적힌 것만, 선생님일 때만 통한다(랭킹은 학생도 본다).
const TEACHER_FNS = ['teacher_update', 'policy_set', 'class_create', 'class_rename', 'class_new_code', 'class_delete', 'member_list', 'member_remove',
  'ai_key_save', 'ai_key_delete'];
async function api({ fn, args }) {
  const { auth } = await local.get('auth');
  if (!(fn === 'ranking' && auth) && !(auth?.role === 'teacher' && TEACHER_FNS.includes(fn))) throw bad();
  const data = await call(fn, Object.fromEntries(Object.entries(args || {}).filter(([k]) => k.startsWith('p_'))));
  // 반·정책을 바꿨으면 auth.me도 새로 받아 둔다(화면은 storage만 보고 다시 그린다)
  if (fn !== 'ranking' && fn !== 'member_list') await sync().catch(() => {});
  return { data };
}

// ── 서버와 맞추기 ─────────────────────────────────────────
// 학생: 그동안 센 숫자(outbox)를 보내고, 선생님이 정한 것과 우리 반 순위를 받아 온다. 선생님: 반 목록을 새로 받는다.
// 브라우저가 켜질 때, 팝업을 열 때, 그리고 쓰는 동안은 1분마다 돈다(맨 아래 tick). 겹쳐 불려도 한 번만 보낸다(숫자가 두 번 올라가지 않게).
// 살펴본 글 수(seen)와 공격적인 글 수(attack)는 보내지 않는다 — 판별 요청을 받은 서버가 직접 센다.
const COUNTS = ['softened', 'hidden', 'coach_shown', 'coach_fixed', 'coach_edited', 'coach_kept', 'blocked', 'flagged'];
// 한 번에 보내는 칸마다의 상한. 서버가 받는 만큼만 보낸다(더 보내면 넘는 만큼을 서버가 버린다) — 남은 건 다음에 보낸다.
const cap = (k) => (k === 'softened' || k === 'hidden' ? 500 : 50);

// 숫자를 더하고 빼는 일은 한 줄로 세운다(탭 여러 개가 동시에 보내도 덮어쓰지 않게)
let boxLock = Promise.resolve();
function addOutbox(delta, sign = 1) {
  return (boxLock = boxLock.then(async () => {
    const { outbox = {} } = await local.get('outbox');
    for (const k of COUNTS) {
      const n = Math.min(Math.max(0, Math.trunc(Number(delta?.[k]) || 0)), cap(k)); // 이상한 값은 버린다
      if (n) outbox[k] = Math.max(0, (outbox[k] || 0) + sign * n);
    }
    await local.set({ outbox });
  }).catch(() => {}));
}

// 이 기기를 지금 쓰는 중인지(글을 살펴봤거나 숫자를 셌는지) 적어 둔다. 쓰는 동안에만 서버와 자주 맞춘다.
let usedAt = 0;
function used() {
  if (Date.now() - usedAt < 20000) return; // 글마다 적지 않게 20초에 한 번만
  usedAt = Date.now();
  session.set({ usedAt }).catch(() => {});
}

async function count({ delta }) {
  used();
  const { auth, policy } = await local.get(['auth', 'policy']);
  // 선생님과 로그인 전 기기는 반이 없어서 세지 않는다. 학교 시간만 세기로 했으면 그 밖의 시간에도 세지 않는다.
  if (auth?.role === 'student' && MallangSettings.countsNow(policy)) await addOutbox(delta);
  return {};
}

let syncing = null;
const sync = () => (syncing ||= doSync().finally(() => (syncing = null)));
async function doSync() {
  const { auth } = await local.get('auth');
  const authToken = await token();
  if (!auth || !authToken) return { me: null };
  session.set({ syncedAt: Date.now() }).catch(() => {});
  const same = async () => (await token()) === authToken; // 기다리는 사이 로그아웃했으면 되살리지 않는다
  if (auth.role === 'teacher') {
    const me = await call('teacher_me');
    if (await same()) {
      await local.set({ auth: { role: 'teacher', me } });
      await keyCame(me);
    }
    return { me };
  }
  await boxLock;
  const { outbox = {} } = await local.get('outbox');
  const sent = {};
  for (const k of COUNTS) if (outbox[k]) sent[k] = Math.min(outbox[k], cap(k));
  const any = Object.keys(sent).length > 0;
  const { me, rank } = await call('student_sync', { p_stats: any ? sent : null });
  if (any) await addOutbox(sent, -1); // 보낸 만큼만 뺀다(보내는 사이에 더 센 숫자는 남는다)
  if (await same()) {
    await local.set({ auth: { role: 'student', me }, policy: me.policy, rank });
    await keyCame(me);
  }
  return { me, rank };
}

// 키가 없다는 답(NO_KEY)을 받은 뒤 선생님이 맞는 키를 넣었으면 그 알림을 지운다. 30초 쉬는 것도 같이 풀려서 다음 글부터 바로 AI가 본다.
// (크레딧이 떨어진 키는 충전한 뒤 서버가 한 번 써 봐야 풀린다. 그건 30초 뒤 다음 판별이 한다.)
async function keyCame(me) {
  const { aiStatus } = await local.get('aiStatus');
  if (aiStatus?.code === 'NO_KEY' && me.ai && !me.ai.bad && !me.ai.low) await local.remove('aiStatus');
}

// ── 판별 ─────────────────────────────────────────────────
// texts: string[] → (결과 | null)[] 같은 길이. 보내는 건 글 본문뿐 — 주소·작성자·계정 정보는 안 보낸다.

// 판정 기억(브라우저를 닫으면 사라진다): 새로고침해도 서버에 다시 묻지 않고 같은 결과를 바로 보여 준다.
// 글 전체는 남기지 않는다 — 열쇠는 글의 지문과 길이, 값은 판정 결과다. content script가 직접 읽는다(그래서 아래에서 접근을 열어 둔다).
session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' }).catch(() => {});
const JMAX = 2000;
let jLock = Promise.resolve();
function remember(texts, results) {
  const add = {};
  texts.forEach((t, i) => {
    const r = results[i];
    if (r) add[`j:${MallangFilter.exact(t)}`] = r.severity === 0 ? 0 : r; // 공격 없는 글이 대부분이라 0 하나로 줄여 적는다
  });
  return (jLock = jLock.then(async () => {
    const { jIndex = [] } = await session.get('jIndex');
    jIndex.push(...Object.keys(add));
    if (jIndex.length > JMAX) await session.remove(jIndex.splice(0, jIndex.length - JMAX * 0.9)); // 오래된 것부터 지운다
    await session.set({ ...add, jIndex });
  }).catch(() => session.clear().catch(() => {}))); // 자리가 모자라면 통째로 비우고 다시 쌓는다
}

async function judge({ texts, draft }) {
  if (!Array.isArray(texts) || !texts.length || texts.length > 40 || texts.some((t) => typeof t !== 'string')) throw bad();
  const { aiStatus, auth } = await local.get(['aiStatus', 'auth']);
  const authToken = await token();
  if (!authToken) throw bad('AUTH');
  // 오늘 쓸 양을 다 썼다는 답을 받았으면 날이 바뀔 때까지 새 글을 묻지 않는다(탭이 여러 개여도 서버를 두드리지 않게)
  if (aiStatus?.code === 'QUOTA' && MallangSettings.serverDay(aiStatus.at) === MallangSettings.serverDay()) throw bad('QUOTA');
  // 방금 실패했으면 30초 동안은 기기 전체가 묻지 않는다(화면마다 따로 쉬면 새로 여는 화면이 또 묻고 또 흐려진다)
  if (aiStatus?.ok === false && aiStatus.code !== 'QUOTA' && Date.now() - aiStatus.at < 30000) throw Object.assign(bad(aiStatus.code), { detail: aiStatus.detail });
  used();
  const started = Date.now();
  try {
    const res = await A.judge(authToken, texts.map((t) => t.slice(0, 1000)), !!draft);
    const results = texts.map((_, i) => res?.results?.[i] ?? null);
    // quota: 오늘 쓸 양이 찼다. 이번 묶음에서 줄 수 있는 판정은 왔고 나머지는 null이다(사전으로 본다). 오늘은 더 묻지 않는다.
    // no_key: 선생님 키가 없거나 맞지 않거나 크레딧이 떨어져 새 글은 못 물었다(저장된 판정만 왔다). 키가 없을 때와 똑같이 알린다.
    // null은 그 글만 판정에 실패했다는 뜻이기도 하다 — 마찬가지로 사전으로 본다.
    const detail = res?.no_key ? String(res.detail || '') : '';
    await local.set({
      aiStatus: res?.no_key
        ? { ok: false, code: 'NO_KEY', detail, message: A.sayAi('NO_KEY', detail, auth?.role === 'teacher'), at: Date.now() }
        : res?.quota
        ? { ok: false, code: 'QUOTA', detail: '', message: A.sayAi('QUOTA'), at: Date.now() }
        : { ok: true, ms: Date.now() - started, at: Date.now() },
    });
    if (!draft) remember(texts, results); // 쓰는 중인 글은 이 기기에도 남기지 않는다
    return { results, ...(res?.quota && { quota: true }), ...(res?.no_key && { no_key: true, detail }) };
  } catch (e) {
    if (e.code === 'AUTH' && e.server) await kicked(authToken);
    // 실패 이유를 남겨 댓글창 머리와 팝업에서 보여 준다(message는 팝업에 그대로 적는 말, detail은 서버가 준 실패 종류)
    else await local.set({ aiStatus: { ok: false, code: e.code || 'HTTP', detail: e.detail || '', message: A.sayAi(e.code, e.detail, auth?.role === 'teacher'), at: Date.now() } });
    throw e;
  }
}

// ── 메시지 ───────────────────────────────────────────────
// 늘 { ok: true, … } 또는 { ok: false, code, message }로 답한다. message는 화면에 그대로 보여 줄 말이다.
const ROUTES = {
  'mallang:judge': { run: judge },
  'mallang:count': { run: count },
  // 학교가 반을 정해 둔 기기에서는 화면에서 온 가입·로그인·나가기를 듣지 않는다(배경이 하는 가입은 authOp를 바로 부른다)
  'mallang:auth': { run: async (m) => { if ((await local.get('managed')).managed?.locked) throw bad('MANAGED'); return authOp(m); }, page: true },
  'mallang:api': { run: api, page: true },
  'mallang:sync': { run: () => sync(), page: true },
};
// 로그인·관리는 말랑 화면(팝업·관리 화면)의 부탁만 듣는다. 웹페이지에 들어간 content script는 판별과 숫자 세기만 부탁할 수 있다.
const ours = (sender) => sender.id === chrome.runtime.id && !!sender.url?.startsWith(chrome.runtime.getURL(''));

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  const route = ROUTES[msg?.type];
  if (!route) return;
  (route.page && !ours(sender) ? Promise.reject(bad()) : route.run(msg)).then(
    (r) => send({ ok: true, ...r }),
    (e) => send({
      ok: false,
      code: e.code || 'HTTP',
      ...(e.code === 'NO_KEY' && { detail: e.detail || '' }), // 키가 없음 · 맞지 않음(bad_key) · 크레딧이 떨어짐(no_credit)
      // 로그인해 있는 사람이 비밀번호를 다시 넣는 자리(바꾸기·계정 지우기)에서는 "이메일이나"가 맞지 않는다
      message: ['password', 'delete'].includes(msg.op) && e.code === 'BAD_LOGIN' ? '지금 비밀번호가 맞지 않아요.' : A.say(e.code),
    })
  );
  return true;
});

// ── 사이트 차단 ───────────────────────────────────────────
// 선생님이 정한 목록(policy.blocklist)을 크롬 규칙으로 바꿔 끼운다. 말랑 끄기 스위치와 상관없이 늘 막는다.
// 선생님 기기와 로그인 전에는 막지 않는다(선생님은 사이트를 확인해야 한다).
// 크롬이 못 받는 줄이 하나라도 있으면 규칙 전체가 거절되므로, 줄마다 미리 확인해 빼고 알린다(blockError).
// 저장이 연달아 와도 앞의 갱신이 끝난 뒤 돌게 줄을 세운다(규칙 번호가 겹치지 않게).
let blockSync = Promise.resolve();
function syncBlock() {
  return (blockSync = blockSync.then(async () => {
    const { auth, policy } = await local.get(['auth', 'policy']);
    const blocklist = auth?.role === 'student' ? policy?.blocklist || [] : [];
    const page = chrome.runtime.getURL('blocked/blocked.html');
    const ok = [], bad = [];
    for (const line of blocklist) {
      if (!line.trim() || line.trim().startsWith('#')) continue;
      const re = MallangBlock.toRegex(line);
      const fits = ok.length < chrome.declarativeNetRequest.MAX_NUMBER_OF_REGEX_RULES;
      // 실제 규칙과 같은 조건(대소문자 무시·치환)으로 미리 확인한다 — 긴 주소는 여기서 빠져야 묶음 추가가 실패하지 않는다
      (re && fits && (await chrome.declarativeNetRequest.isRegexSupported({ regex: re, isCaseSensitive: false, requireCapturing: true })).isSupported ? ok : bad).push(line);
    }
    const dnr = chrome.declarativeNetRequest;
    const old = await dnr.getDynamicRules();
    const removeRuleIds = old.map((r) => r.id);
    const rules = MallangBlock.rules(ok, page);
    const filters = (list) => list.map((r) => `${r.id} ${r.condition.regexFilter}`).sort().join('\n');
    // 목록이 그대로면 손대지 않고, 바뀌었으면 지우기와 넣기를 한 번에 한다 —
    // 따로 하면 그 사이(강도처럼 다른 것만 바뀌어 다시 맞출 때도) 막아 둔 사이트가 잠깐 열린다.
    if (filters(old) !== filters(rules)) {
      try {
        await dnr.updateDynamicRules({ removeRuleIds, addRules: rules });
      } catch {
        // 한꺼번에 넣다 실패하면 한 줄씩 넣어, 문제 있는 줄만 빠지고 나머지는 막히게 한다
        await dnr.updateDynamicRules({ removeRuleIds });
        for (const [i, rule] of rules.entries()) await dnr.updateDynamicRules({ addRules: [rule] }).catch(() => bad.push(ok[i]));
      }
      for (const tab of await chrome.tabs.query({})) sweep(tab).catch(() => {}); // 막기 전부터 열려 있던 탭
    }
    await local.set({ blockError: bad.length ? `쓸 수 없는 줄: ${bad.join(', ')}` : '' });
  }).catch(() => {}));
}

// 크롬 규칙은 '새로 요청하는 주소'에만 걸린다. 막기 전부터 열려 있던 탭, 화면 안에서 주소만 바뀌는 이동(유튜브 쇼츠),
// 뒤로 가기로 되살아난 화면은 탭 주소를 직접 보고 새로고침한다 — 새로 요청하면 위 규칙이 안내 화면으로 보낸다.
async function sweep(tab) {
  if (!/^https?:/.test(tab?.url || '')) return;
  const rules = await chrome.declarativeNetRequest.getDynamicRules();
  if (rules.some((r) => new RegExp(r.condition.regexFilter, 'i').test(tab.url))) await chrome.tabs.reload(tab.id);
}
chrome.tabs.onUpdated.addListener((id, info, tab) => {
  if (!info.url) return;
  used(); // 글이 없는 화면(게임 등)만 여는 기기도 쓰는 중으로 본다 — 선생님이 바꾼 것이 1분 안에 닿게
  sweep(tab).catch(() => {});
});

// ── 켜질 때 ──────────────────────────────────────────────
// 학교가 정책(managed_schema.json)으로 반 코드를 넣어 둔 기기는 알아서 그 반에 들어가고(켜질 때 + 1분마다 확인),
// 화면에서는 나가거나 다른 반·선생님 계정으로 옮길 수 없다(managed.locked — 버튼만 숨기지 않고 배경이 부탁을 받지 않는다).
// 겹쳐 불려도 한 번만 돈다(켜질 때와 정책이 내려올 때가 겹치면 같은 반에 두 번 들어간다).
let joining = null;
const joinManaged = () => (joining ||= doJoin().finally(() => (joining = null)));
async function doJoin() {
  // 정책은 브라우저가 막 켜졌을 때 읽는 데 몇 초 걸리기도 한다. 답이 늦으면 지금 상태를 건드리지 않고 다음에 다시 본다.
  const m = await Promise.race([
    chrome.storage.managed.get(['classCode', 'deviceName']).catch(() => ({})),
    new Promise((done) => setTimeout(done, 5000, null)),
  ]);
  if (!m) return;
  const want = code(m.classCode);
  const { managed } = await local.get('managed');
  const joined = !!(await token()) && managed?.code === want;
  await local.set({ managed: { locked: !!want, ...(joined && { code: want }) } });
  if (!want || joined || (await session.get('refused')).refused === want) return;
  try {
    await authOp({ op: 'join', code: want, name: String(m.deviceName || '').trim().slice(0, 20) || '학교 기기' });
    await local.set({ managed: { locked: true, code: want } });
  } catch (e) {
    // 없는 코드만 기억해 정책이 바뀌거나 브라우저를 다시 켤 때까지 묻지 않는다 — 서버가 틀린 코드를 세서
    // 1분마다 두드리면 같은 학교 주소 전체가 SLOW_DOWN에 걸린다. 그 밖의 실패(연결·꽉 찬 반)는 다음에 다시 해 본다.
    if (e.code === 'BAD_CODE') await session.set({ refused: want });
  }
}

async function boot() {
  chrome.alarms.create('sync', { periodInMinutes: 1 });
  await syncBlock();
  await joinManaged().catch(() => {});
  await sync().catch(() => {});
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await local.remove(['apiKey', 'usage', 'blocklist']); // 0.1 때 이 브라우저에 넣어 둔 Claude 키와 개인 차단 목록은 이제 쓰지 않는다
  await boot();
  const { auth, managed } = await local.get(['auth', 'managed']);
  // 처음 깔았으면 시작 화면을 연다(학교가 한꺼번에 깔아 이미 반에 들어간 기기는 열지 않는다)
  if (reason === 'install' && !auth && !managed?.locked) chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') });
});
chrome.runtime.onStartup.addListener(async () => {
  // 학생 기기·로그인 전 기기는 브라우저를 켤 때 다시 켜진다(앞 사람이 꺼 둔 채로 다음 사람이 쓰지 않게). 선생님 기기는 고른 대로 둔다.
  if ((await local.get('auth')).auth?.role !== 'teacher') await local.remove('enabled');
  await boot();
});
// 1분마다 깨어나되, 서버에는 필요할 때만 묻는다: 쓰는 중(2분 안에 글을 살펴봤거나 보낼 숫자가 있다)이면 매번 —
// 선생님이 바꾼 차단 목록·강도가 수업 중인 기기에 1분 안에 닿는다. 아무도 안 쓰는 기기는 5분에 한 번이면 된다.
async function tick() {
  await joinManaged().catch(() => {}); // 켜질 때 못 들어간 학교 기기(네트워크가 늦게 붙음)는 여기서 다시 들어간다
  const { usedAt: last = 0, syncedAt = 0 } = await session.get(['usedAt', 'syncedAt']);
  const { outbox = {} } = await local.get('outbox');
  const busy = Date.now() - last < 2 * 60e3 || Object.values(outbox).some(Boolean);
  if (busy || Date.now() - syncedAt >= 5 * 60e3 - 5000) await sync();
}
chrome.alarms.onAlarm.addListener((a) => a.name === 'sync' && tick().catch(() => {}));
chrome.storage.onChanged.addListener((c, area) => {
  if (area === 'managed') boot(); // 학교 정책이 나중에 내려와도 바로 따른다
  if (area === 'local' && (c.policy || c.auth)) syncBlock();
});
