// 팝업. 들어오기 전엔 반 코드 넣기 하나만, 들어온 뒤엔 오늘 숫자·우리 반 점수·강도만 보여 준다.
// 반·막을 사이트·랭킹 관리는 관리 화면(dashboard)에서 한다.
const { $, h, num, since, praise, send, run, wireJoin, openDash } = MallangUI;
const LOCKED = { 1: '‘약하게’로', 2: '‘보통’으로', 3: '‘강하게’로' };
const HINT = { 1: '욕설·혐오만 바꿔요', 2: '욕설·비하에 조롱까지 바꿔요', 3: '비꼼과 공격적인 말투까지 바꿔요' };
const today = () => new Date().toLocaleDateString('sv');
const small = (t) => h('small', {}, t);
const em = (t) => h('em', {}, t);
const br = () => h('br');
let asking = false; // "반 나가기"를 눌러 한 번 되묻는 중

async function render() {
  const s = await chrome.storage.local.get(null);
  const me = s.auth?.me;
  $('out').hidden = !!me;
  $('in').hidden = !me;
  // 서버가 이 기기를 로그아웃시켰으면(반에서 내보내졌거나 반이 지워졌다) 하루 동안 그 까닭을 적어 둔다
  const fresh = s.notice && Date.now() - s.notice.at < 24 * 3600e3;
  $('notice').hidden = !!me || !fresh;
  $('notice').textContent = fresh ? s.notice.text : '';
  // 학교가 반을 정해 둔 기기가 반 밖에 있을 때(코드가 틀렸거나 서버에 못 닿음): 쓸 수 없는 칸을 보여 주지 않는다
  const locked = !!s.managed?.locked;
  $('out').querySelector('form').hidden = $('teacher').hidden = $('teacher').nextElementSibling.hidden = locked;
  $('out').querySelector('h1').textContent = locked ? '반에 들어가는 중이에요' : '반 코드를 넣어 주세요';
  $('out').querySelector('.lead').textContent = locked ? '학교에서 반을 정해 둔 기기예요. 잠시 뒤에도 그대로면 선생님께 알려 주세요' : '선생님이 알려 준 여섯 글자예요';
  if (!me) return void (!locked && document.activeElement === document.body && $('out').querySelector('input').focus());
  const student = s.auth.role === 'student';
  const e = MallangSettings.effective(s);
  document.body.classList.toggle('off', !e.enabled);

  $('who').textContent = student ? me.class.name : '선생님';
  $('who').title = student ? `${me.school} ${me.class.name}` : me.school;
  $('power').hidden = !e.canPause;
  $('enabled').checked = e.enabled;

  $('hero-img').classList.toggle('dim', student); // 꺼 두면 마스코트만 흐리게, 안내 문장은 또렷하게(선생님 숫자는 학교 전체라 그대로)
  hero(student, e.enabled, me, s.stats);

  // AI가 막 실패했을 때만 알린다(예전 실패가 며칠씩 남아 있지 않게 30분). 꺼 둔 동안은 가리는 것도 없으니 말하지 않는다.
  const st = s.aiStatus;
  // 오늘 쓸 양을 다 쓴 날은 그날 내내, 선생님 Claude 키가 없거나 맞지 않으면 키가 들어올 때까지 알린다
  // (왜 안 바뀌는지 나중에 열어 봐도 알 수 있게. 키가 들어오면 배경이 이 알림을 지운다).
  const quotaToday = st?.code === 'QUOTA' && MallangSettings.serverDay(st.at) === MallangSettings.serverDay();
  const failing = e.enabled && st?.ok === false && (quotaToday || st.code === 'NO_KEY' || Date.now() - (st.at || 0) < 30 * 60e3);
  // 서버가 알려 준 선생님 키 상태(me.ai: 없음 null · 맞지 않음 bad · 크레딧 없음 low)로는 판별을 해 보기 전에도 알린다.
  // 방금 AI가 잘 돌았으면(서버에 예비 키가 있는 곳) 알리지 않는다. 옛 서버처럼 me.ai가 아예 없으면 모른다고 본다.
  const why = me.ai === undefined ? null : !me.ai ? '' : me.ai.bad ? 'bad_key' : me.ai.low ? 'no_credit' : null;
  const keyNote = e.enabled && why !== null && !st?.ok && !(failing && st.code !== 'NO_KEY');
  $('ai').hidden = !(failing || keyNote);
  // 무슨 일인지는 배경이 적어 준다(aiStatus.message): 양을 다 썼는지, 서버에 못 닿았는지, AI가 바쁜지
  $('ai').textContent = keyNote ? MallangSettings.noKey(!student, why) : st?.message || 'AI 연결에 문제가 있어요. 그동안은 욕설만 가려요.';

  rank(student ? s.rank : null);
  $('manage').hidden = student;

  $('level-lab').textContent = student ? '순화 강도' : '내 기기 순화 강도';
  for (const r of $('level').querySelectorAll('input')) {
    r.checked = +r.value === e.level;
    r.disabled = e.levelLocked;
  }
  $('level-hint').textContent = e.levelLocked
    ? `선생님이 ${LOCKED[e.level]} 정했어요`
    : !student && !e.enabled ? '이 기기에서는 쉬고 있어요. 학생 기기는 그대로예요.' : HINT[e.level];

  types(student && s.stats?.day === today() ? s.stats.types : {});

  const ex = s.exceptions?.length || 0;
  $('ex-row').hidden = !ex;
  $('ex-text').textContent = `문제없다고 한 글 ${num(ex)}개`;

  // 학교가 한꺼번에 설치한 기기(managed.locked)에서는 학생이 반을 나갈 수 없다
  $('leave').textContent = student ? '반 나가기' : '로그아웃';
  $('leave').hidden = asking || (student && !!s.managed?.locked);
  $('about').hidden = asking;
  $('leave-ask').hidden = $('leave-btns').hidden = !asking;
}

// 줄은 말마디가 끝나는 곳에서 직접 끊는다(210px 안에 19px 글자)
function hero(student, on, me, stats) {
  const st = student
    ? (stats?.day === today() ? stats : { softened: 0, hidden: 0 })
    : me.classes.reduce((a, c) => ({ softened: a.softened + (c.today?.softened || 0), hidden: a.hidden + (c.today?.hidden || 0) }), { softened: 0, hidden: 0 });
  const [img, ...text] =
    student && !on ? ['shy', '지금은 쉬고 있어요', small('브라우저를 다시 켜면 저절로 켜져요')]
    : !student && !me.classes.length ? ['neutral', '반을 만들면', br(), '말랑이 시작돼요', small('관리 화면에서 반 코드를 받을 수 있어요')]
    : st.softened + st.hidden === 0 ? ['neutral', '오늘은 아직', br(), '바꾼 글이 없어요', small(student ? '평소처럼 인터넷을 쓰면 말랑이 살펴봐요' : '학생들이 인터넷을 쓰면 여기에 모여요')]
    : st.softened === 0 ? ['happy', student ? '오늘 보기 힘든 글' : '우리 학교에서 오늘', br(), student ? '' : '글 ', em(`${num(st.hidden)}개`), '를 가렸어요']
    : ['happy', student ? '오늘 글 ' : '우리 학교 글 ', em(`${num(st.softened)}개`), '를', br(), student ? '말랑하게 바꿨어요' : '오늘 말랑하게 바꿨어요',
      st.hidden > 0 && small(`보기 힘든 글 ${num(st.hidden)}개는 가렸어요`)];
  $('hero-img').src = `../assets/mallang-${img}.png`;
  $('hero-text').replaceChildren(...text.filter(Boolean));
}

// 우리 반 점수와 지난달보다 얼마나 올랐는지. 등수는 3등 안일 때만 보여 준다 — 학생 화면과 교실 화면에는 낮은 등수가 나오지 않는다(선생님의 표에는 모든 반이 나온다).
function rank(r) {
  const el = $('rank');
  el.hidden = !r;
  if (!r) return;
  const scored = r.score != null;
  el.classList.toggle('wait', !scored);
  el.replaceChildren(...[
    h('span', {}, scored
      // 오른 반은 아래 한 줄이 "지난달보다 몇 점 올랐어요"라서 점수 옆에 같은 말을 다시 적지 않는다
      ? [small('이번 달 우리 반 클린 점수'), em(Number(r.score).toFixed(1)), r.reason?.kind !== 'improved' && since(r.score, r.prev_score)]
      // 함께 쓰는 친구가 몇 명 안 되면(small) 반 숫자가 곧 한 사람의 숫자라 점수를 내지 않는다
      : [small('이번 달 우리 반'), h('b', {}, '아직 집계 중이에요'), h('i', {}, r.small
        ? `친구 ${num(r.min_users || 5)}명이 함께 쓰면 점수가 나와요`
        : `글 ${num(Math.max(1, r.min_seen - r.seen))}개를 더 보면 점수가 나와요`)]),
    scored && r.place >= 1 && r.place <= 3 && h('span', { class: 'rank-place' }, `${r.place}등`),
    h('span', { class: 'rank-go', 'aria-hidden': 'true' }, '›'),
    // 이번 달 우리 반이 가장 잘한 점(점수가 있을 때만 서버가 준다)
    scored && praise(r.reason) && h('span', { class: 'rank-why' }, praise(r.reason)),
  ].filter(Boolean));
}

function types(map) {
  const list = Object.entries(map || {}).sort((a, b) => b[1] - a[1]);
  const total = list.reduce((n, [, v]) => n + v, 0);
  $('types-sec').hidden = !total;
  $('types-total').textContent = `전체 ${num(total)}`;
  // 많은 순서로 셋만 그린다(크롬 팝업은 600px까지만 자란다). 전체 수는 그대로 적는다.
  $('types').replaceChildren(...list.slice(0, 3).map(([name, n]) => {
    const bar = h('i');
    bar.style.setProperty('--w', `${Math.round((n / list[0][1]) * 100)}%`);
    return h('div', { class: 'bar' }, name, bar, h('span', {}, num(n)));
  }));
}

$('enabled').onchange = (e) => chrome.storage.local.set({ enabled: e.target.checked });
$('level').onchange = (e) => chrome.storage.local.set({ level: +e.target.value });
$('ex-clear').onclick = () => chrome.storage.local.set({ exceptions: [] });
$('rank').onclick = () => openDash('#rank');
$('manage').onclick = () => openDash();
$('teacher').onclick = () => openDash('#teacher'); // 선생님 로그인 단계로 바로
for (const b of document.querySelectorAll('[data-about]')) b.onclick = () => openDash('#about');

// 나가기·로그아웃이 끝나면 저장소의 auth가 비면서 첫 화면으로 돌아간다. 안 되면 이유를 그 자리에 적는다.
const leave = (btn) => run(btn, async () => {
  const res = await send({ type: 'mallang:auth', op: 'logout' });
  asking = false;
  await render();
  if (!res.ok) $('leave').textContent = res.message;
});
$('leave').onclick = async (e) => {
  const { auth } = await chrome.storage.local.get('auth');
  if (auth?.role !== 'student') return leave(e.target);
  asking = true;
  await render();
  $('leave-no').focus();
};
$('leave-no').onclick = async () => {
  asking = false;
  await render();
  $('leave').focus();
};
$('leave-yes').onclick = (e) => leave(e.target);

wireJoin($('out').querySelector('form'), render);
chrome.storage.onChanged.addListener(render);
render();
send({ type: 'mallang:sync' }); // 열 때마다 점수·정책을 새로 받는다(받으면 저장소가 바뀌면서 다시 그려진다)
