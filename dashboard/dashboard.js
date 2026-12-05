// 관리 화면이자 첫 화면. 들어오기 전엔 카드 하나(학생·선생님 → 들어가기·로그인·가입),
// 선생님은 반·랭킹·설정, 학생은 랭킹만 본다. 서버에는 배경(서비스 워커)을 거쳐서만 묻는다.
const { $, h, num, diff, signed, since, praise, send, run, wire, wireJoin, clear } = MallangUI;
const api = (fn, args) => send({ type: 'mallang:api', fn, args });
const auth = (op, args) => send({ type: 'mallang:auth', op, ...args });

let s = {};          // chrome.storage.local 그대로
let step = 'choose'; // 들어오기 전 카드의 단계
let hold = null;     // 로그인 정보가 들어온 뒤에도 카드에 남아 먼저 보여 줄 단계(복구 코드, 준비 끝)
let before = '';     // "보는 것과 남기는 것"에서 돌아갈 곳
let tab = null;      // 지금 보이는 탭
const open = {};     // 반 id → 펼친 칸: rename | code | members | delete
const members = {};  // 반 id → 학생 목록 | { error } (없으면 불러오는 중)
let kicking = null;  // "내보내기"를 한 번 눌러 되묻는 중인 학생 id
let board = null;    // 랭킹 응답 | { error } | null(처음 불러오는 중)
let asked = 0;       // 늦게 온 랭킹 응답이 새 응답을 덮지 않게
const dirty = {};    // 저장 전인 칸(block, account): 다시 그려도 치던 글을 덮지 않는다

const me = () => s.auth?.me;
const isTeacher = () => s.auth?.role === 'teacher';

async function load() {
  s = await chrome.storage.local.get(null);
  render();
}

// 서버에 뭔가 바꾼 뒤: 최신 내 정보를 받아 다시 그린다(배경이 저장소도 고치지만, 그 알림보다 먼저 그릴 수 있게)
async function refresh() {
  const res = await send({ type: 'mallang:sync' });
  if (res.ok && res.me && s.auth) s.auth.me = res.me;
  render();
}

function render() {
  const about = location.hash === '#about';
  const gate = !about && (!me() || !!hold);
  $('about').hidden = !about;
  $('gate').hidden = !gate;
  $('app').hidden = about || gate;
  if (about) return;
  if (gate) {
    tab = board = null;
    // 로그아웃하면 보던 탭(#settings 등)도 잊는다. 다음에 들어오면 첫 탭(반)부터 보인다.
    if (!me() && location.hash) history.replaceState(null, '', location.pathname);
    const n = !hold && s.notice && Date.now() - s.notice.at < 24 * 3600e3 ? s.notice : null;
    if (n?.teacher && step === 'choose') step = 'login';
    $('notice').hidden = !n || !['choose', 'student', 'login'].includes(step);
    $('notice').textContent = n?.text || '';
    for (const sec of $('gate').querySelectorAll('[data-step]')) sec.hidden = sec.dataset.step !== (hold || step);
    return;
  }
  const next = isTeacher() ? ({ '#rank': 'rank', '#settings': 'settings' }[location.hash] || 'classes') : 'rank';
  $('nav').hidden = !isTeacher();
  $('where').textContent = isTeacher() ? me().school : `${me().school} ${me().class.name}`;
  for (const a of $('nav').children) a.hash === `#${next}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  for (const t of ['classes', 'rank', 'settings']) $(`tab-${t}`).hidden = t !== next;
  if (next !== tab && next === 'rank') loadBoard(null);
  tab = next;
  ({ classes: renderClasses, rank: renderRank, settings: renderSettings })[tab]();
}

// ── 들어오기 전 카드 ──────────────────────────────────────

function go(name) {
  hold = null;
  step = name;
  render();
  $('gate').querySelector(`[data-step="${name}"] :is(input, .btn)`)?.focus();
}
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => go(b.dataset.go);

const pw = (v) => (v.password.length < 8 ? ['password', '비밀번호는 8자 이상이어야 해요.'] : null);
// 로그인 정보는 응답보다 저장소 알림으로 먼저 올 수 있다. 그때 관리 화면이 번쩍 보이지 않게,
// 보내기 전에 지금 단계를 붙잡아 두고(hold) 끝난 뒤에 다음 단계로 넘긴다.
const gated = (op, next) => ({
  go: async (v) => {
    hold = step;
    const res = await auth(op, v);
    if (!res.ok) hold = null;
    return res;
  },
  done: async (res) => {
    // 들어왔으면 친 이메일·비밀번호·복구 코드는 지운다(함께 쓰는 컴퓨터에서 로그아웃한 뒤 '로그인' 한 번으로 다시 들어가지지 않게).
    // 로그아웃하면 로그인 칸이 아니라 첫 화면부터 보인다.
    step = 'choose';
    for (const id of ['login', 'signup', 'reset']) $(id).reset();
    dirty.block = dirty.account = false; // 앞 계정이 치다 만 설정이 다음 계정에 남지 않게
    aiEdit = aiAsk = false;
    $('ai-form').reset(); // 붙여 넣다 만 Claude 키도
    hold = next;
    $('recovery').textContent = res.recovery || '';
    // 비밀번호를 다시 정하면 복구 코드도 새로 나온다. 가입 때와 같은 화면이면 "이미 적어 둔 코드"로 알고 넘기기 쉽다.
    const fresh = op === 'reset';
    $('recovery-title').textContent = fresh ? '새 복구 코드를 적어 두세요' : '복구 코드를 적어 두세요';
    $('recovery-why').textContent = fresh ? '예전 코드는 이제 쓸 수 없어요.' : '비밀번호를 잊으면 이 코드로만 되찾을 수 있어요.';
    await load();
    if (next) $('recovery-copy').focus();
  },
});
wire($('login'), { need: ['email', 'password'], ...gated('login', null) });
wire($('signup'), {
  need: ['email', 'password', 'name', 'school'],
  check: (v) => (/^\S+@\S+\.\S+$/.test(v.email) ? pw(v) : ['email', '이메일 주소를 다시 확인해 주세요.']),
  ...gated('signup', 'recovery'),
});
wire($('reset'), { need: ['email', 'recovery', 'password'], check: pw, ...gated('reset', 'recovery') });

$('join').addEventListener('submit', () => (hold = 'student')); // wireJoin보다 먼저 걸어야 보내기 전에 불린다
wireJoin($('join'), async () => {
  hold = 'joined';
  await load();
  $('see-rank').focus();
});
const leaveGate = (hash) => {
  hold = null;
  step = 'choose';
  $('recovery').textContent = '';
  if (hash) location.hash = hash;
  render();
};
$('see-rank').onclick = () => leaveGate('#rank');
$('recovery-ok').onclick = () => leaveGate();
$('recovery-copy').onclick = (e) => copy(e.currentTarget, $('recovery').textContent);

async function copy(btn, text) {
  btn.dataset.label ||= btn.textContent; // 연달아 눌러도 원래 글자로 돌아오게
  btn.textContent = await navigator.clipboard.writeText(text).then(() => '복사했어요', () => '복사하지 못했어요');
  clearTimeout(btn.timer);
  btn.timer = setTimeout(() => (btn.textContent = btn.dataset.label), 1500);
}

// ── 반 ────────────────────────────────────────────────────

// 목록을 새로 그려도 치던 칸과 커서, 키보드로 와 있던 자리가 그대로 있게
function redraw(box, kids) {
  const a = box.contains(document.activeElement) ? document.activeElement : null;
  const at = a && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  box.replaceChildren(...kids);
  const b = a?.dataset.key && box.querySelector(`[data-key="${a.dataset.key}"]`);
  if (!b) return;
  if ('value' in a && a.tagName === 'INPUT') b.value = a.value;
  b.focus();
  if (at) b.setSelectionRange(...at);
}
const focusKey = (key) => document.querySelector(`[data-key="${key}"]`)?.focus();

function renderClasses() {
  const list = me().classes;
  $('classes-empty').hidden = !!list.length;
  $('classes-some').hidden = !list.length;
  redraw($('classes'), list.map(card));
}

function card(c) {
  // 오늘 쓴 기기가 몇 대 안 되는 반(c.small)은 숫자가 오지 않는다(today가 null) — 한두 명뿐이면 반 숫자가 곧 그 학생의 숫자가 된다.
  // 0으로 보여 주지 않고, 몇 명이 되면 보이는지 말한다.
  const t = c.today || {};
  const few = c.small || !c.today;
  const k = (name) => `${name}:${c.id}`;
  const item = (kind, text) => h('button', { type: 'button', class: kind === 'delete' ? 'bad' : null, onclick: () => toggle(c, kind) }, text);
  return h('article', { class: 'cls' },
    h('div', { class: 'cls-info' },
      h('h2', { title: c.name }, c.name),
      h('p', {}, few
        ? `학생 ${num(c.members)}명 · 오늘 학생 ${num(c.users)}명이 썼어요 · ${num(me().min_users || 5)}명이 되면 숫자가 보여요`
        : `학생 ${num(c.members)}명 · 오늘 본 글 ${num(t.seen)}개 · 그중 바꾸거나 가린 글 ${num((t.softened || 0) + (t.hidden || 0))}개`)),
    h('div', { class: 'cls-code' },
      h('span', { class: 'mono', 'aria-label': `반 코드 ${[...c.code].join(' ')}` }, c.code),
      h('button', { type: 'button', class: 'btn copy', 'data-key': k('copy'), onclick: (e) => copy(e.currentTarget, c.code) }, '복사'),
      h('button', { type: 'button', class: 'btn', 'data-key': k('big'), onclick: () => sheet(c) }, '크게 보기'),
      h('details', { class: 'menu' },
        h('summary', { 'aria-label': `${c.name} 더 보기`, 'data-key': k('menu') }, '⋯'),
        h('div', { class: 'menu-list' }, item('rename', '이름 바꾸기'), item('code', '코드 새로 만들기'), item('members', '학생 보기'), item('delete', '반 지우기')))),
    open[c.id] && h('div', { class: 'cls-panel', tabindex: -1, 'data-key': k('panel') }, PANEL[open[c.id]](c, k)));
}

function toggle(c, kind) {
  open[c.id] = open[c.id] === kind ? null : kind;
  kicking = null;
  if (open[c.id] === 'members') loadMembers(c);
  renderClasses();
  // 펼쳤으면 그 칸으로(이름 바꾸기는 바로 칠 수 있게 입력칸으로), 접었으면 ⋯ 로 돌아간다
  focusKey(`${open[c.id] === 'rename' ? 'rename' : open[c.id] ? 'panel' : 'menu'}:${c.id}`);
  if (open[c.id] === 'rename') document.activeElement.select?.();
}
// 칸을 닫고 그 반의 ⋯ 로 돌아간다. 반을 지웠으면 반 이름 넣는 칸으로.
const shut = async (c) => {
  open[c.id] = null;
  await refresh();
  const next = document.querySelector(`[data-key="menu:${c.id}"]`) || $(me().classes.length ? 'more-class' : 'first-class').elements.name;
  next.focus();
};

// 되묻는 칸: 무슨 일이 생기는지 한 문장, 하는 버튼 하나, 취소
function ask(c, text, yes, go, bad) {
  const err = h('small', { class: 'err', role: 'alert', hidden: true });
  const act = (e) => run(e.currentTarget, async () => {
    const res = await go();
    if (res.ok) return shut(c);
    err.textContent = res.message;
    err.hidden = false;
  });
  return [h('p', {}, text),
    h('div', { class: 'btns' },
      h('button', { type: 'button', class: bad ? 'btn bad big' : 'btn ink big', onclick: act }, yes),
      h('button', { type: 'button', class: 'btn big', onclick: () => toggle(c, open[c.id]) }, '취소')),
    err];
}

const PANEL = {
  rename(c, k) {
    const form = h('form', { class: 'line', 'data-err': 'end' },
      h('input', { class: 'in', name: 'name', 'aria-label': '반 이름', maxlength: 30, value: c.name, 'data-key': k('rename') }),
      h('button', { type: 'submit', class: 'btn ink big' }, '저장'),
      h('button', { type: 'button', class: 'btn big', onclick: () => toggle(c, 'rename') }, '취소'));
    wire(form, { need: ['name'], go: (v) => api('class_rename', { p_class: c.id, p_name: v.name }), done: () => shut(c) });
    return form;
  },
  // 코드가 모르는 사람에게 퍼졌으면 들어와 있는 기기도 함께 내보낼 수 있다(내보낸 기기는 새 코드로 다시 들어온다)
  code(c) {
    const kick = h('input', { type: 'checkbox', name: 'kick' });
    const [p, btns, err] = ask(c, '코드를 새로 만들까요? 지금 코드는 못 쓰게 돼요. 이미 들어온 학생은 그대로예요.', '새로 만들기',
      () => api('class_new_code', { p_class: c.id, ...(kick.checked && { p_kick: true }) }));
    kick.onchange = () => (p.textContent = kick.checked
      ? '코드를 새로 만들고 들어와 있는 기기를 모두 내보낼까요? 학생들은 새 코드로 다시 들어와야 해요.'
      : '코드를 새로 만들까요? 지금 코드는 못 쓰게 돼요. 이미 들어온 학생은 그대로예요.');
    return [p, h('label', { class: 'check' }, kick, '들어와 있는 기기도 모두 내보내기(코드가 모르는 사람에게 퍼졌을 때)'), btns, err];
  },
  delete: (c) => ask(c, `이 반을 지울까요? ‘${c.name}’의 학생과 기록이 함께 지워지고 되돌릴 수 없어요.`, '지우기', () => api('class_delete', { p_class: c.id }), true),
  members(c) {
    const list = members[c.id];
    if (!list) return h('p', { class: 'state' }, '불러오는 중이에요');
    if (list.error) return [h('p', { class: 'state' }, list.error), h('div', { class: 'btns' }, h('button', { type: 'button', class: 'btn', onclick: () => loadMembers(c) }, '다시 불러오기'))];
    if (!list.length) return h('p', { class: 'state' }, '아직 들어온 학생이 없어요. 반 코드를 알려 주세요.');
    const day = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8)}일`;
    return h('ul', { class: 'people' }, list.map((m) => h('li', {},
      h('b', { title: m.name }, m.name),
      h('span', kicking === m.id ? { class: 'why', id: `why:${m.id}` } : {}, kicking === m.id
        ? '내보내면 이 기기의 차단과 강도 고정이 풀려요. 반 코드를 알면 다시 들어올 수 있어요.'
        : [m.joined && `들어온 날 ${day(m.joined)}`, m.last_seen ? `마지막으로 쓴 날 ${day(m.last_seen)}` : '아직 쓰지 않았어요'].filter(Boolean).join(' · ')),
      ...(kicking === m.id
        ? [h('button', { type: 'button', class: 'btn bad', 'data-key': `kick:${m.id}`, 'aria-describedby': `why:${m.id}`, onclick: (e) => kick(e.currentTarget, c, m) }, '내보내기'),
          h('button', { type: 'button', class: 'btn', onclick: () => { kicking = null; renderClasses(); focusKey(`ask:${m.id}`); } }, '취소')]
        : [h('button', { type: 'button', class: 'btn', 'data-key': `ask:${m.id}`, onclick: () => { kicking = m.id; renderClasses(); focusKey(`kick:${m.id}`); } }, '내보내기')]))));
  },
};

async function loadMembers(c) {
  delete members[c.id];
  if (open[c.id] === 'members') renderClasses();
  const res = await api('member_list', { p_class: c.id });
  members[c.id] = res.ok ? res.data : { error: res.message };
  if (open[c.id] === 'members' && tab === 'classes') renderClasses();
}
const kick = (btn, c, m) => run(btn, async () => {
  const res = await api('member_remove', { p_member: m.id });
  kicking = null;
  if (res.ok) members[c.id] = members[c.id].filter((x) => x.id !== m.id);
  else members[c.id] = { error: res.message };
  await refresh();
  focusKey(`panel:${c.id}`);
});

for (const id of ['first-class', 'more-class']) {
  wire($(id), {
    need: ['name'],
    go: (v) => api('class_create', { p_name: v.name }),
    done: async (res) => {
      $(id).reset();
      await refresh();
      focusKey(`big:${res.data?.id}`); // 다음 할 일은 코드를 알려 주는 것
    },
  });
}

// ⋯ 메뉴는 바깥을 누르거나 Esc를 누르면 닫힌다
document.addEventListener('click', (e) => {
  for (const d of document.querySelectorAll('.menu[open]')) if (!d.contains(e.target)) d.open = false;
});
document.addEventListener('keydown', (e) => {
  const d = e.key === 'Escape' && document.querySelector('.menu[open]');
  if (!d) return;
  d.open = false;
  d.querySelector('summary').focus();
});

// ── 교실 화면에 띄우기(반 코드, 랭킹) ─────────────────────

// <dialog>는 전체 화면이 될 수 없다(크롬이 늘 거절한다). 문서를 먼저 전체 화면으로 만들고 그 위에 창을 연다.
// 순서를 바꾸면 본문이 창 위에 비친다.
async function present(d) {
  await document.documentElement.requestFullscreen?.().catch(() => {}); // 안 되면 창 크기로 보여 준다
  d.showModal();
}
for (const d of document.querySelectorAll('dialog')) {
  d.querySelector('.close').onclick = () => d.close();
  d.addEventListener('close', () => document.fullscreenElement && document.exitFullscreen());
}
// Esc로 전체 화면만 빠져나오면 창 안에 그대로 남으니, 같이 닫는다
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) for (const d of document.querySelectorAll('dialog[open]')) d.close();
});

function sheet(c) {
  $('sheet-name').textContent = c.name;
  $('sheet-code').textContent = c.code;
  present($('sheet'));
}

// ── 랭킹 ──────────────────────────────────────────────────

const ym = (m) => `${m.slice(0, 4)}년 ${+m.slice(5)}월`;
const score = (x) => Number(x).toFixed(1);
const POSE = { 1: 'happy', 2: 'neutral', 3: 'shy' };
// 시상대에는 3등 안의 반이 선다. 점수가 같으면 등수도 같아서 셋보다 많을 수 있다(자르면 같은 등수인데 한 반만 빠진다).
const top3 = (b) => (b?.rows || []).filter((r) => r.place >= 1 && r.place <= 3);

async function loadBoard(month) {
  const n = ++asked;
  $('rank-body').setAttribute('aria-busy', 'true');
  const res = await api('ranking', { p_month: month });
  if (n !== asked) return;
  $('rank-body').removeAttribute('aria-busy');
  board = res.ok ? res.data : { error: res.message, month };
  if (tab === 'rank') renderRank();
}

function renderRank() {
  const b = board;
  // 넘길 수 있는 달: 기록이 있는 달과 이번 달(한국 시간)
  const now = new Date().toLocaleDateString('sv', { timeZone: 'Asia/Seoul' }).slice(0, 7);
  const months = b?.month ? [...new Set([now, b.month, ...(b.months || [])])].sort().reverse() : [];
  const i = months.indexOf(b?.month);
  $('month').textContent = b?.month ? ym(b.month) : '';
  $('older').disabled = i < 0 || i >= months.length - 1;
  $('newer').disabled = i <= 0;
  $('older').onclick = () => loadBoard(months[i + 1]);
  $('newer').onclick = () => loadBoard(months[i - 1]);
  $('show-open').disabled = !top3(b).length;

  const box = $('rank-body');
  const empty = (title, text) => h('div', { class: 'empty' },
    h('img', { class: 'face', src: '../assets/mallang-neutral.png', alt: '' }), h('h2', {}, title), h('p', {}, text));
  if (!b) return box.replaceChildren(h('p', { class: 'state' }, '점수를 불러오는 중이에요'));
  if (b.error) {
    return box.replaceChildren(h('p', { class: 'state' }, b.error),
      h('div', { class: 'btns' }, h('button', { type: 'button', class: 'btn', onclick: () => loadBoard(b.month || null) }, '다시 불러오기')));
  }
  if (!b.rows.length) return box.replaceChildren(empty('아직 반이 없어요', '반을 만들면 여기에 점수가 모여요'));
  const best = b.rows.find((r) => r.class_id === b.improved);
  box.replaceChildren(
    h('div', { class: 'stage' },
      b.school?.score != null && h('p', { class: 'line1' }, '학교 전체 클린 점수 ', h('b', {}, score(b.school.score)), dot(since(b.school.score, b.school.prev_score))),
      top3(b).length ? podium(top3(b)) : empty('아직 점수가 나온 반이 없어요', `학생 ${num(b.min_users || 5)}명이 함께 쓰고, 글을 ${num(b.min_seen)}개 넘게 본 반부터 점수가 나와요`),
      best && h('p', { class: 'line1 best' }, '가장 많이 좋아진 반 ', h('b', {}, best.name), dot(since(best.score, best.prev_score)))),
    table(b));
}
const dot = (el) => el && [' · ', el];

function podium(top) {
  return h('ol', { class: 'podium' }, top.map((r) => h('li', { class: `pod p${r.place}` },
    h('img', { src: `../assets/mallang-${POSE[r.place]}.png`, alt: '' }),
    h('b', { title: r.name }, r.name),
    h('em', {}, score(r.score), h('small', {}, '점')),
    praise(r.reason) && h('p', { class: 'praise' }, praise(r.reason)),
    h('span', { class: 'step' }, `${r.place}등`))));
}

// 선생님은 모든 반을, 학생은 서버가 준 것(3등 안과 자기 반)만 본다. 학생 화면에는 3등 밖의 등수를 적지 않는다.
function table(b) {
  const row = (r) => {
    const d = diff(r.score, r.prev_score);
    return h('tr', { class: r.mine ? 'mine' : null },
      h('td', {}, r.place && (isTeacher() || r.place <= 3) ? `${r.place}` : ''),
      h('td', {}, h('div', { class: 'who' },
        h('b', { title: r.name }, r.name),
        r.mine && h('span', { class: 'chip' }, '우리 반'),
        r.class_id === b.improved && h('span', { class: 'chip' }, '가장 많이 좋아진 반')),
        // 이번 달 가장 잘한 점(점수가 난 반만 서버가 준다)
        praise(r.reason) && h('p', { class: 'praise' }, praise(r.reason))),
      // 함께 쓴 학생이 몇 명 안 되는 반(r.small)은 숫자가 오지 않는다. 0으로 적지 않고 몇 명부터 나오는지 적는다.
      h('td', { class: 'n' }, r.small ? h('span', { class: 'dim' }, `학생 ${num(b.min_users || 5)}명부터`) : r.score == null ? h('span', { class: 'dim' }, '집계 중') : score(r.score)),
      h('td', { class: 'n' }, d == null ? h('span', { class: 'dim' }, '–') : h('i', { class: d > 0 ? 'up' : 'dim' }, signed(d))),
      h('td', { class: 'n' }, r.small ? h('span', { class: 'dim' }, '–') : num(r.seen)),
      h('td', { class: 'n' }, r.small ? h('span', { class: 'dim' }, '–') : num((r.coach_fixed || 0) + (r.coach_edited || 0))));
  };
  return h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {}, ['순위', '반', '클린 점수', '지난달보다', '본 글', '고쳐 쓴 횟수'].map((t, i) => h('th', { scope: 'col', class: i > 1 ? 'n' : null }, t)))),
    h('tbody', {}, b.rows.map(row)));
}

// 교실 화면: 학교 전체 점수, 1~3등, 가장 많이 좋아진 반만. 나머지 등수는 띄우지 않는다.
$('show-open').onclick = () => {
  const b = board;
  const best = b.rows.find((r) => r.class_id === b.improved);
  $('show-body').replaceChildren(
    h('header', {},
      h('p', { class: 'show-title', id: 'show-title' }, `${me().school} · ${ym(b.month)} 클린 랭킹`),
      b.school?.score != null && h('p', { class: 'show-school' }, '학교 전체 클린 점수 ', h('b', {}, score(b.school.score)), ' ', since(b.school.score, b.school.prev_score))),
    podium(top3(b)),
    h('footer', {},
      best && h('p', { class: 'show-best' }, '가장 많이 좋아진 반 ', h('b', {}, best.name), ' ', since(best.score, best.prev_score)),
      h('p', { class: 'show-foot' }, '클린 점수는 우리가 본 글 가운데 공격 없는 글의 비율이에요(우리가 쓴 글의 점수가 아니에요) · 누가 봤는지는 모으지 않아요')));
  present($('show'));
};

// ── 설정 ──────────────────────────────────────────────────

const lines = (text) => [...new Set(text.split('\n').map((l) => l.trim()).filter(Boolean))];
const isRule = (l) => !l.startsWith('#'); // #으로 시작하는 줄은 메모
const LOCK = ['학생이 팝업에서 직접 골라요', '모든 학생 기기에서 욕설·혐오만 바꿔요', '모든 학생 기기에서 욕설·비하에 조롱까지 바꿔요', '모든 학생 기기에서 비꼼과 공격적인 말투까지 바꿔요'];

function flash(el, text, bad) {
  el.textContent = text;
  el.classList.toggle('bad', !!bad);
  clearTimeout(el.timer);
  el.timer = setTimeout(() => (el.textContent = ''), 2500);
}

// 정책은 네 값을 늘 같이 보낸다. 다른 브라우저에서 바꾼 값을 옛 값으로 덮지 않게, 보내기 직전에 서버 값을 새로 받아 그 위에 바꾼 칸만 얹는다.
// 연달아 바꿔도 앞의 변경을 덮어쓰지 않게, 아직 서버에 닿지 않은 변경만 want에 쌓고 차례로 보낸다.
// 받고 보내는 사이(한 번 왕복)에 다른 브라우저가 저장하면 여전히 겹친다 — 두 곳에서 동시에 고치는 일이 실제로 생기면 칸별로 저장하게 바꾼다.
let want = null;
let saving = Promise.resolve();
function setPolicy(patch) {
  const mine = (want = { ...want, ...patch });
  return (saving = saving.then(async () => {
    const now = await send({ type: 'mallang:sync' });
    const p = now.ok && now.me && { ...now.me.policy, ...mine };
    const res = p
      ? await api('policy_set', { p_blocklist: p.blocklist, p_level_lock: p.level_lock, p_allow_pause: !!p.allow_pause, p_school_hours_only: !!p.school_hours_only })
      : { ok: false, message: now.message || '저장하지 못했어요. 잠시 뒤 다시 해 주세요.' };
    if (want === mine) want = null;
    if (res.ok) await refresh();
    return res;
  }));
}

function renderSettings() {
  renderAi();
  const p = { ...me().policy, ...want };
  if (!dirty.block) $('block').value = p.blocklist.join('\n');
  paintBlock();
  for (const r of $('lock').querySelectorAll('input')) r.checked = r.value === String(p.level_lock || '');
  $('lock-hint').textContent = LOCK[p.level_lock || 0];
  $('pause').checked = !!p.allow_pause;
  $('hours').checked = !!p.school_hours_only;
  $('email').textContent = me().email;
  const f = $('account').elements;
  if (!dirty.account) [f.name.value, f.school.value] = [me().name, me().school];
  paintAccount();
}

function paintBlock() {
  const now = lines($('block').value);
  const bad = now.filter((l) => isRule(l) && !MallangBlock.toRegex(l));
  const n = now.filter(isRule).length - bad.length;
  $('block-count').textContent = n ? `${num(n)}개` : '';
  $('block-bad').hidden = !bad.length;
  if (bad.length) $('block-bad').textContent = `쓸 수 없는 줄이 있어요: ${bad.join(', ')}. 주소는 roblox.com처럼, 주소에 든 낱말은 *roblox*처럼 적어 주세요.`;
  $('block-save').disabled = bad.length > 0 || now.join('\n') === me().policy.blocklist.join('\n');
}
$('block').oninput = () => {
  dirty.block = true;
  paintBlock();
};
$('block-form').onsubmit = (e) => {
  e.preventDefault();
  if ($('block-save').disabled) return;
  run(e.target, async () => {
    // 크롬이 받지 못하는 줄(주소가 너무 길다)은 학생 기기에서 조용히 빠진다. 저장하기 전에 같은 조건으로 확인해 알린다.
    const big = [];
    for (const l of lines($('block').value).filter(isRule)) {
      const { isSupported } = await chrome.declarativeNetRequest.isRegexSupported({ regex: MallangBlock.toRegex(l), isCaseSensitive: false, requireCapturing: true });
      if (!isSupported) big.push(l);
    }
    if (big.length) {
      $('block-bad').textContent = `주소가 너무 길어서 막을 수 없는 줄이 있어요. 뒤쪽을 지우고 *로 줄여 주세요: ${big.join(', ')}`;
      $('block-bad').hidden = false;
      return;
    }
    dirty.block = false;
    const res = await setPolicy({ blocklist: lines($('block').value) });
    if (res.ok) return flash($('block-saved'), '저장했어요');
    dirty.block = true;
    $('block-bad').textContent = res.message;
    $('block-bad').hidden = false;
  });
};

// 고르면 바로 저장한다. 안 되면 원래대로 돌려놓고 이유를 그 칸에 적는다.
async function pick(id, patch) {
  $(`${id}-bad`).hidden = true;
  const res = await setPolicy(patch);
  if (res.ok) return;
  renderSettings();
  $(`${id}-bad`).textContent = res.message;
  $(`${id}-bad`).hidden = false;
}
$('lock').onchange = (e) => {
  $('lock-hint').textContent = LOCK[+e.target.value];
  pick('lock', { level_lock: +e.target.value || null });
};
$('pause').onchange = (e) => pick('pause', { allow_pause: e.target.checked });
$('hours').onchange = (e) => pick('hours', { school_hours_only: e.target.checked });

// ── AI 연결(선생님의 Claude API 키) ──────────────────────
// 서버는 키 원문을 돌려주지 않는다. me().ai는 { hint: 'sk-ant-…ab12', added: '2026-11-29', bad, low } 또는 null.
// bad: 넣어 둔 키를 Anthropic이 받지 않았다(지웠거나 막힌 키) — 다시 넣어 달라고 한다.
// low: 키는 맞는데 그 계정의 크레딧이 떨어졌다 — 충전하면 다시 돈다(서버가 계속 써 보고 되면 풀어 준다).
let aiEdit = false; // 키가 있는데 다른 키로 바꾸는 중
let aiAsk = false;  // "키 지우기"를 한 번 눌러 되묻는 중
const md = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;

function renderAi() {
  const k = me().ai;
  const bad = !!k?.bad;
  const low = !bad && !!k?.low;
  $('ai-state').textContent = !k ? '아직 연결 전이에요' : bad ? '키가 맞지 않아요' : low ? '크레딧이 떨어졌어요' : '연결됐어요';
  $('ai-lead').textContent = !k
    ? '선생님의 Claude API 키를 넣으면 이 계정의 모든 반 학생 기기와 선생님 기기에서 AI가 공격적인 말투를 바꿔 줘요. 키가 없으면 욕설만 가려요.'
    : bad ? 'Anthropic이 이 키를 받지 않았어요. 지웠거나 막힌 키일 수 있어요. 새 키를 넣어 주세요. 그동안은 욕설만 가려요.'
    : low ? '이 키 계정의 크레딧이 떨어져 AI가 멈췄어요. Claude Console의 Billing에서 충전하면 다시 돌아요. 그동안은 욕설만 가려요.'
    : '이 키로 이 계정의 모든 반 학생 기기와 선생님 기기의 말투를 바꿔요. 키는 서버에 암호화해서 두고 다시 보여 주지 않아요.';
  $('ai-how').hidden = !!k;
  $('ai-key').hidden = !k;
  $('ai-key').classList.toggle('bad', bad || low);
  $('ai-hint').textContent = k?.hint || '';
  $('ai-added').textContent = k ? ` · ${md(k.added)}에 넣었어요` : '';
  $('ai-form').hidden = aiAsk || (!!k && !bad && !aiEdit);
  $('ai-cancel').hidden = !aiEdit;
  $('ai-btns').hidden = !k || aiEdit || aiAsk;
  $('ai-change').hidden = bad; // 맞지 않는 키면 붙여 넣는 칸이 이미 열려 있다
  $('ai-ask').hidden = !aiAsk;
}
wire($('ai-form'), {
  need: ['key'],
  fields: { KEY_FORMAT: 'key', KEY_KIND: 'key', KEY_WRONG: 'key', KEY_SLOW: 'key', KEY_CHECK: 'key' },
  go: (v) => api('ai_key_save', { p_key: v.key }),
  done: async () => {
    $('ai-form').reset();
    aiEdit = false;
    await refresh();
    flash($('ai-done'), '키를 확인하고 저장했어요');
    $('ai-change').focus();
  },
});
$('ai-change').onclick = () => {
  aiEdit = true;
  renderAi();
  $('ai-form').elements.key.focus();
};
$('ai-cancel').onclick = () => {
  aiEdit = false;
  $('ai-form').reset();
  clear($('ai-form'));
  renderAi();
  $('ai-change').focus();
};
$('ai-del').onclick = () => {
  aiAsk = true;
  $('ai-ask-bad').hidden = true;
  renderAi();
  $('ai-ask-no').focus();
};
$('ai-ask-no').onclick = () => {
  aiAsk = false;
  renderAi();
  $('ai-del').focus();
};
$('ai-ask-yes').onclick = (e) => run(e.currentTarget, async () => {
  const res = await api('ai_key_delete');
  if (!res.ok) {
    $('ai-ask-bad').textContent = res.message;
    $('ai-ask-bad').hidden = false;
    return;
  }
  aiAsk = aiEdit = false;
  await refresh();
  flash($('ai-saved'), '키를 지웠어요');
  $('ai-form').elements.key.focus();
});

function paintAccount() {
  const f = $('account').elements;
  $('account-save').disabled = f.name.value.trim() === me().name && f.school.value.trim() === me().school;
}
$('account').oninput = () => {
  dirty.account = true;
  paintAccount();
};
wire($('account'), {
  need: ['name', 'school'],
  go: (v) => api('teacher_update', { p_name: v.name, p_school: v.school }),
  done: async () => {
    dirty.account = false;
    await refresh();
    flash($('account-saved'), '저장했어요');
  },
});

function closePw() {
  $('password').reset();
  clear($('password'));
  $('password').hidden = true;
  $('pw-open').hidden = false;
  $('pw-open').focus();
}
$('pw-open').onclick = () => {
  $('password').hidden = false;
  $('pw-open').hidden = true;
  $('password').elements.old.focus();
};
$('pw-cancel').onclick = closePw;
wire($('password'), {
  need: ['old', 'new'],
  check: (v) => (v.new.length < 8 ? ['new', '새 비밀번호는 8자 이상이어야 해요.'] : null),
  fields: { BAD_LOGIN: ['old', '지금 비밀번호가 맞지 않아요.'], LOCKED: 'old', WEAK_PASSWORD: 'new' },
  go: (v) => auth('password', { old: v.old, new: v.new }),
  done: () => {
    closePw();
    flash($('account-saved'), '비밀번호를 바꿨어요. 다른 기기는 로그아웃돼요.');
  },
});
function closeDel() {
  $('delete').reset();
  clear($('delete'));
  $('delete').hidden = true;
  $('del-open').hidden = false;
  $('del-open').focus();
}
$('del-open').onclick = () => {
  $('delete').hidden = false;
  $('del-open').hidden = true;
  $('delete').elements.password.focus();
};
$('del-cancel').onclick = closeDel;
// 지워지면 배경이 로그인 정보를 비우고, 저장소 알림으로 첫 화면이 다시 그려진다
wire($('delete'), {
  need: ['password'],
  fields: { BAD_LOGIN: 'password', LOCKED: 'password' },
  go: (v) => auth('delete', { password: v.password }),
  done: () => {
    $('delete').reset();
    $('delete').hidden = true;
    $('del-open').hidden = false;
  },
});
$('logout').onclick = (e) => run(e.currentTarget, async () => {
  const res = await auth('logout');
  if (!res.ok) flash($('account-saved'), res.message, true);
});

// ── 시작 ──────────────────────────────────────────────────

if (location.hash === '#teacher') step = 'login'; // 팝업의 "선생님이에요"에서 왔으면 로그인부터
$('about-back').onclick = () => (location.hash = before);
addEventListener('hashchange', (e) => {
  const old = new URL(e.oldURL).hash;
  if (old !== '#about') before = old;
  render();
});
chrome.storage.onChanged.addListener(async () => {
  const was = !!me();
  s = await chrome.storage.local.get(null);
  // 치는 중에 다시 그리면 글자가 날아간다. 다음에 그릴 때 같이 반영된다.
  // 로그인이 풀렸으면(계정을 지웠거나 다른 창에서 로그아웃했다) 치던 중이어도 첫 화면으로 간다.
  // 펼쳐 둔 ⋯ 메뉴도 다시 그리면 닫히니 그동안은 미룬다.
  const a = document.activeElement;
  const busy = ($('app').contains(a) && a.matches('input:not([type=radio], [type=checkbox]), textarea')) || document.querySelector('.menu[open]');
  if (was !== !!me() || !busy) render();
});
// 폼으로 바로 들어왔으면(선생님 로그인) 첫 칸에서 시작한다. 첫 화면의 두 갈래에서는 아무것도 먼저 고르지 않는다.
load().then(() => !me() && step !== 'choose' && $('gate').querySelector(`[data-step="${step}"] input`)?.focus());
send({ type: 'mallang:sync' });
// 선생님이 열어 둔 동안에는 15초마다, 그리고 탭으로 돌아올 때 새로 받는다 — 학생들이 들어오는 동안 "학생 0명"으로 남지 않게.
// 값이 달라졌을 때만 저장소 알림으로 다시 그려진다.
const fresh = () => isTeacher() && document.visibilityState === 'visible' && send({ type: 'mallang:sync' });
setInterval(fresh, 15000);
addEventListener('focus', fresh);
document.addEventListener('visibilitychange', fresh);
