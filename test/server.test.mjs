// node test/server.test.mjs — 내 컴퓨터용 서버에 실제로 요청을 보내 서버 규칙(계정·반·학생·랭킹·권한·AI 판별·선생님 Claude 키·한도)을 확인한다.
// 먼저 서버를 띄운다(가짜 Claude 모드): ./scripts/local-stack.sh up
// 다른 이름·포트로 띄운 서버를 볼 때는 같은 값을 준다: STACK=dev2 PORT=54331 node test/server.test.mjs
// 테스트가 만든 계정은 끝에 지운다. 깨지면 그 자리에서 멈추고 무엇이 달랐는지 알려 준다.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROMPT_VERSION } from '../supabase/functions/judge/prompt.ts';

const STACK = process.env.LOCAL_STACK || path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/local-stack.sh');
const { url: BASE, key: KEY, auth_key: AUTH_JWT, service_key: SERVICE, db: DB } = JSON.parse(execFileSync(STACK, ['env', 'all']));
const run = Date.now().toString(36); // 이번 실행에만 쓰는 꼬리표(계정·글이 지난 실행과 겹치지 않게)
const PW = `pw-${run}-가나다`;
const CODE = /^[A-HJKMNP-Z2-9]{6}$/; // I·L·O·0·1이 빠진 31글자
const ZERO = { seen: 0, attack: 0, softened: 0, hidden: 0, coach_shown: 0, coach_fixed: 0, coach_edited: 0, blocked: 0, flagged: 0 };
const TODAY = `(now() at time zone 'Asia/Seoul')::date`;
const kst = (d = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(d);
const month = kst().slice(0, 7);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 묶음마다 다른 곳에서 온 척한다(횟수 제한은 요청이 온 주소별로 세므로, 묶음끼리 서로 걸리지 않게)
const net = 1 + Math.floor(Math.random() * 250);
let seq = 0;
const ip = () => `10.${net}.${++seq >> 8}.${seq & 255}`;
const home = ip(); // 따로 정하지 않은 요청이 오는 곳

async function call(fn, args, { key = KEY, from = home, method = 'POST' } = {}) {
  const get = method === 'GET';
  const res = await fetch(`${BASE}/rest/v1/rpc/${fn}${get ? '?' + new URLSearchParams(args) : ''}`, {
    method,
    headers: { ...(key ? { apikey: key } : {}), 'Content-Type': 'application/json', 'X-Forwarded-For': from },
    body: get ? undefined : JSON.stringify(args),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function ok(fn, args, opt) {
  const r = await call(fn, args, opt);
  assert.equal(r.status, 200, `${fn} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
async function fails(code, fn, args, opt) {
  const r = await call(fn, args, opt);
  assert.deepEqual([r.status, r.body?.message], [400, code], `${fn}은 ${code}여야 하는데 ${r.status} ${JSON.stringify(r.body)}`);
}
const sql = (q) => execFileSync('docker', ['exec', '-i', '-e', 'PGPASSWORD=postgres', DB, 'psql', '-U', 'postgres',
  '-h', '127.0.0.1', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim();
async function judge(token, texts, extra = {}) {
  const res = await fetch(`${BASE}/functions/v1/judge`, {
    method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ token, texts, ...extra }),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const fake = {
  calls: async () => (await fetch(`${BASE}/_fake/calls`)).json(),
  reset: () => fetch(`${BASE}/_fake/calls`, { method: 'DELETE' }),
};
const step = (name) => console.log(`ok  ${name}`);

const signup = (tag, extra = {}) => ok('teacher_signup',
  { p_email: `${tag}-${run}@test.mallang`, p_password: PW, p_name: '시험 선생님', p_school: '시험고등학교', ...extra }, { from: ip() });
const join = async (code, name, opt, old) => (await ok('student_join', { p_code: code, p_name: name, ...(old ? { p_old_token: old } : {}) }, opt));
// 반의 하루 숫자를 직접 적는다(살펴본 글·공격적인 글은 서버만 세므로, 랭킹 계산을 볼 때는 이렇게 넣는다).
// 쓴 기기 수(users)를 따로 안 주면 숫자를 보여 줄 만큼(5대)으로 둔다.
const setDay = (classId, cols, day = TODAY) => (cols = { users: 5, ...cols }) && sql(`insert into public.class_daily (class_id, day, ${Object.keys(cols)}) values ('${classId}', ${day}, ${Object.values(cols)})
  on conflict (class_id, day) do update set ${Object.keys(cols).map((k) => `${k} = excluded.${k}`)}`);
const classDay = (classId) => JSON.parse(sql(`select coalesce((select to_jsonb(d) from public.class_daily d where d.class_id = '${classId}' and d.day = ${TODAY}), '{}')`));
// 주소 하나의 횟수를 한도 바로 아래까지 채워 둔다(몇백 번을 실제로 틀리지 않고 한도를 확인하려고)
const fill = (key, from, n) => sql(`insert into public.throttle (key, bucket, n) values ('${key}:${from}', private.bucket(), ${n})`);

try {
  // ── 선생님 계정 ─────────────────────────────────────────
  const a = await signup('a');
  const aEmail = `a-${run}@test.mallang`;
  assert.match(a.token, /^t_[\w-]{43}$/);
  assert.match(a.recovery, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.deepEqual(a.me, { role: 'teacher', email: aEmail, name: '시험 선생님', school: '시험고등학교',
    policy: { blocklist: [], level_lock: null, allow_pause: false, school_hours_only: false }, min_users: 5, ai: null, classes: [] });
  const base = { p_email: `x-${run}@test.mallang`, p_password: PW, p_name: '이름', p_school: '학교' };
  await fails('BAD_EMAIL', 'teacher_signup', { ...base, p_email: 'at-이-없음' });
  await fails('WEAK_PASSWORD', 'teacher_signup', { ...base, p_password: '1234567' });
  await fails('WEAK_PASSWORD', 'teacher_signup', { ...base, p_password: 'x'.repeat(73) });
  await fails('NAME_REQUIRED', 'teacher_signup', { ...base, p_name: '   ' });
  await fails('NAME_REQUIRED', 'teacher_signup', { ...base, p_name: '가'.repeat(21) });
  await fails('NAME_REQUIRED', 'teacher_signup', { ...base, p_school: '가'.repeat(41) });
  await fails('EMAIL_TAKEN', 'teacher_signup', { ...base, p_email: ` ${aEmail.toUpperCase()} ` }); // 대소문자·공백만 다른 건 같은 이메일
  step('가입: 토큰·복구 코드·me 모양, 입력 오류, 같은 이메일 거절');

  const login = await ok('teacher_login', { p_email: aEmail.toUpperCase(), p_password: PW });
  assert.deepEqual(login.me, a.me);
  assert.notEqual(login.token, a.token);
  await fails('BAD_LOGIN', 'teacher_login', { p_email: aEmail, p_password: PW + '!' });
  await fails('BAD_LOGIN', 'teacher_login', { p_email: `없는사람-${run}@test.mallang`, p_password: PW });
  assert.deepEqual(await ok('teacher_me', { p_token: login.token }), a.me);
  assert.equal(await ok('teacher_logout', { p_token: login.token }), null);
  await fails('AUTH', 'teacher_me', { p_token: login.token });
  await fails('AUTH', 'teacher_me', { p_token: '' });
  const renamed = await ok('teacher_update', { p_token: a.token, p_name: ' 김 말랑 ', p_school: '말랑고등학교' });
  assert.deepEqual([renamed.name, renamed.school], ['김 말랑', '말랑고등학교']);
  await fails('NAME_REQUIRED', 'teacher_update', { p_token: a.token, p_name: '', p_school: '학교' });
  step('로그인·로그아웃·내 정보 고치기');

  // 한 주소에서 한 계정을 다섯 번 틀리면 그 주소만 10분 잠긴다. 다른 곳의 선생님은 그대로 들어온다.
  const lock = await signup('lock');
  const lockEmail = `lock-${run}@test.mallang`;
  const bad = { from: ip() };
  const good = { from: ip() };
  for (let i = 0; i < 4; i++) await fails('BAD_LOGIN', 'teacher_login', { p_email: lockEmail, p_password: 'wrong-password' }, bad);
  await fails('LOCKED', 'teacher_login', { p_email: lockEmail, p_password: 'wrong-password' }, bad);
  await fails('LOCKED', 'teacher_login', { p_email: lockEmail, p_password: PW }, bad); // 틀리던 주소는 맞는 비밀번호도 안 받는다
  await ok('teacher_login', { p_email: lockEmail, p_password: PW }, good); // 남이 일부러 틀려도 선생님은 들어온다
  assert.equal(await ok('teacher_password', { p_token: lock.token, p_old: PW, p_new: PW }, bad), null); // 로그인해 둔 기기의 비밀번호 확인은 따로 센다
  // 맞히면 그 주소의 틀린 횟수는 지워진다
  for (let i = 0; i < 4; i++) await fails('BAD_LOGIN', 'teacher_login', { p_email: lockEmail, p_password: 'wrong-password' }, good);
  await ok('teacher_login', { p_email: lockEmail, p_password: PW }, good);
  for (let i = 0; i < 4; i++) await fails('BAD_LOGIN', 'teacher_login', { p_email: lockEmail, p_password: 'wrong-password' }, good);
  // 없는 이메일도 똑같이 잠긴다(잠김으로 가입 여부를 알 수 없게)
  const ghost = { from: ip() };
  for (let i = 0; i < 4; i++) await fails('BAD_LOGIN', 'teacher_login', { p_email: `유령-${run}@test.mallang`, p_password: 'wrong-password' }, ghost);
  await fails('LOCKED', 'teacher_login', { p_email: `유령-${run}@test.mallang`, p_password: 'wrong-password' }, ghost);
  // 로그인해 둔 기기에서 비밀번호를 다섯 번 틀리면 그 기기의 비밀번호 확인만 잠긴다
  const tok = { from: ip() };
  for (let i = 0; i < 4; i++) await fails('BAD_LOGIN', 'teacher_password', { p_token: lock.token, p_old: 'wrong-password', p_new: PW }, tok);
  await fails('LOCKED', 'teacher_password', { p_token: lock.token, p_old: 'wrong-password', p_new: PW }, tok);
  await fails('LOCKED', 'teacher_delete', { p_token: lock.token, p_password: PW }, tok);
  await ok('teacher_login', { p_email: lockEmail, p_password: PW }, tok); // 로그인은 따로 센다
  // 주소를 바꿔 가며 찍으면 계정 전체로 10분에 50번까지만 받는다
  await signup('wide');
  const wideEmail = `wide-${run}@test.mallang`;
  for (let i = 0; i < 50; i++) await fails('BAD_LOGIN', 'teacher_login', { p_email: wideEmail, p_password: 'wrong-password' }, { from: ip() });
  await fails('LOCKED', 'teacher_login', { p_email: wideEmail, p_password: PW }, { from: ip() });
  step('비밀번호 틀림: 틀린 주소만 잠금, 다른 곳·로그인한 기기는 그대로, 계정 전체 50번');

  // IPv6는 앞 64비트가 같으면 같은 곳으로 본다
  await signup('v6');
  const v6Email = `v6-${run}@test.mallang`;
  const v6 = (k) => ({ from: `2001:db8:${net.toString(16)}:7:${k}::1` });
  for (let i = 0; i < 4; i++) await fails('BAD_LOGIN', 'teacher_login', { p_email: v6Email, p_password: 'wrong-password' }, v6(i + 1));
  await fails('LOCKED', 'teacher_login', { p_email: v6Email, p_password: 'wrong-password' }, v6(5)); // 뒤쪽만 바꿔도 같은 곳이다
  await fails('LOCKED', 'teacher_login', { p_email: v6Email, p_password: PW }, v6(99));
  await ok('teacher_login', { p_email: v6Email, p_password: PW }, { from: `2001:db8:${net.toString(16)}:8::1` });
  // GET으로 불러도 틀린 횟수를 피해 가지 못한다: 가입한 이메일이든 아니든 똑같이 거절한다
  const g1 = await call('teacher_login', { p_email: aEmail, p_password: 'wrong-password' }, { method: 'GET' });
  const g2 = await call('teacher_login', { p_email: `없는사람-${run}@test.mallang`, p_password: 'wrong-password' }, { method: 'GET' });
  assert.deepEqual([g1.status, g1.body.message, g2.status, g2.body.message], [400, 'SLOW_DOWN', 400, 'SLOW_DOWN']);
  assert.equal((await call('teacher_reset', { p_email: aEmail, p_recovery: a.recovery, p_password: PW }, { method: 'GET' })).body.message, 'SLOW_DOWN');
  assert.equal((await call('student_join', { p_code: 'K7M2QX', p_name: '학생' }, { method: 'GET' })).body.message, 'SLOW_DOWN');
  step('IPv6는 /64로 묶어 세기, GET으로는 로그인·복구·들어가기를 받지 않음');

  const pw = await signup('pw');
  const pwEmail = `pw-${run}@test.mallang`;
  const other = await ok('teacher_login', { p_email: pwEmail, p_password: PW });
  const PW2 = PW + '-둘째';
  await fails('BAD_LOGIN', 'teacher_password', { p_token: pw.token, p_old: 'wrong-password', p_new: PW2 });
  await fails('WEAK_PASSWORD', 'teacher_password', { p_token: pw.token, p_old: PW, p_new: 'short' });
  await fails('AUTH', 'teacher_password', { p_token: 't_nope', p_old: PW, p_new: PW2 });
  assert.equal(await ok('teacher_password', { p_token: pw.token, p_old: PW, p_new: PW2 }), null);
  await ok('teacher_me', { p_token: pw.token }); // 바꾼 기기는 그대로
  await fails('AUTH', 'teacher_me', { p_token: other.token }); // 다른 기기는 로그아웃
  await fails('BAD_LOGIN', 'teacher_login', { p_email: pwEmail, p_password: PW });
  await ok('teacher_login', { p_email: pwEmail, p_password: PW2 });
  step('비밀번호 바꾸기: 다른 기기 로그아웃');

  const PW3 = PW + '-셋째';
  await fails('BAD_RECOVERY', 'teacher_reset', { p_email: pwEmail, p_recovery: 'AAAA-AAAA-AAAA', p_password: PW3 });
  await fails('BAD_RECOVERY', 'teacher_reset', { p_email: `없는사람-${run}@test.mallang`, p_recovery: pw.recovery, p_password: PW3 });
  await fails('WEAK_PASSWORD', 'teacher_reset', { p_email: pwEmail, p_recovery: pw.recovery, p_password: 'short' });
  const reset = await ok('teacher_reset', { p_email: pwEmail, p_recovery: pw.recovery.toLowerCase().replaceAll('-', ' '), p_password: PW3 });
  assert.notEqual(reset.recovery, pw.recovery);
  await fails('AUTH', 'teacher_me', { p_token: pw.token }); // 복구하면 모든 기기가 로그아웃된다
  await ok('teacher_me', { p_token: reset.token });
  await fails('BAD_RECOVERY', 'teacher_reset', { p_email: pwEmail, p_recovery: pw.recovery, p_password: PW3 }); // 쓴 코드는 못 쓴다
  await ok('teacher_login', { p_email: pwEmail, p_password: PW3 });
  step('복구 코드로 비밀번호 다시 정하기');

  // 60일짜리 토큰: 남은 기간이 절반 아래면 쓸 때 다시 60일로, 끝난 토큰은 못 쓴다
  sql(`update public.sessions set expires_at = now() + interval '10 days' where teacher_id = (select id from public.teachers where email = '${pwEmail}')`);
  await ok('teacher_me', { p_token: reset.token });
  assert.equal(sql(`select count(*) from public.sessions s join public.teachers t on t.id = s.teacher_id where t.email = '${pwEmail}' and s.expires_at > now() + interval '59 days'`), '1');
  sql(`update public.sessions set expires_at = now() - interval '1 second' where teacher_id = (select id from public.teachers where email = '${pwEmail}')`);
  await fails('AUTH', 'teacher_me', { p_token: reset.token });
  step('토큰 기간: 쓰면 늘어나고, 끝나면 AUTH');

  // ── 반 ─────────────────────────────────────────────────
  const T = a.token;
  const c1 = await ok('class_create', { p_token: T, p_name: ' 1학년  3반 ' });
  assert.equal(c1.name, '1학년 3반');
  assert.match(c1.code, CODE);
  assert.deepEqual([c1.members, c1.users, c1.small, c1.today], [0, 0, true, null]); // 아무도 안 쓴 반은 숫자 대신 null
  await fails('NAME_TAKEN', 'class_create', { p_token: T, p_name: '1학년 3반' });
  await fails('NAME_REQUIRED', 'class_create', { p_token: T, p_name: '' });
  await fails('NAME_REQUIRED', 'class_create', { p_token: T, p_name: '가'.repeat(31) });
  await fails('AUTH', 'class_create', { p_token: 't_nope', p_name: '반' });
  const c2 = await ok('class_create', { p_token: T, p_name: '1학년 4반' });
  assert.deepEqual((await ok('teacher_me', { p_token: T })).classes.map((c) => c.name), ['1학년 3반', '1학년 4반']); // 만든 순서
  await fails('NAME_TAKEN', 'class_rename', { p_token: T, p_class: c2.id, p_name: '1학년 3반' });
  assert.equal((await ok('class_rename', { p_token: T, p_class: c2.id, p_name: '1학년 4반' })).name, '1학년 4반'); // 제 이름 그대로는 된다
  const longName = '방과후 코딩 동아리 '.padEnd(30, '가'); // 30글자까지
  assert.equal((await ok('class_rename', { p_token: T, p_class: c2.id, p_name: longName })).name, longName);
  step('반 만들기·이름 바꾸기(이름은 30글자까지)');

  // ── 학생 ───────────────────────────────────────────────
  const j = await join(` ${c1.code.slice(0, 3).toLowerCase()}-${c1.code.slice(3).toLowerCase()} `, ' 서준 '); // 소문자·공백·줄표가 섞여도 된다
  assert.match(j.token, /^s_[\w-]{43}$/);
  const policy0 = { blocklist: [], level_lock: null, allow_pause: false, school_hours_only: false };
  assert.deepEqual(j.me, { role: 'student', name: '서준', class: { id: c1.id, name: '1학년 3반' }, school: '말랑고등학교', policy: policy0, ai: null });
  await fails('NAME_REQUIRED', 'student_join', { p_code: c1.code, p_name: '' });
  await fails('NAME_REQUIRED', 'student_join', { p_code: c1.code, p_name: '가'.repeat(21) });
  await fails('BAD_CODE', 'student_join', { p_code: '------', p_name: '서준' });
  const [me0] = await ok('member_list', { p_token: T, p_class: c1.id });
  assert.deepEqual(me0, { id: me0.id, name: '서준', joined: kst(), last_seen: null }); // 들어오기만 한 기기는 아직 쓴 날이 없다
  step('반 코드로 들어가기');

  // 기기가 알려 주는 숫자: 살펴본 글·공격적인 글은 받지 않고(서버가 센다), 나머지는 한 번·하루에 보낼 수 있는 양을 묶는다
  const s1 = await ok('student_sync', { p_token: j.token, p_stats: { seen: 40, attack: 3, softened: 2, hidden: 1, coach_shown: 2, coach_fixed: 1, coach_edited: 0, coach_kept: 1, blocked: 0, flagged: 1 } });
  assert.deepEqual(s1.me, j.me);
  assert.deepEqual(s1.rank, { month, score: null, prev_score: null, place: null, of: 0, seen: null, min_seen: 100, small: true, min_users: 5, reason: null });
  assert.equal((await ok('member_list', { p_token: T, p_class: c1.id }))[0].last_seen, kst());
  await ok('student_sync', { p_token: j.token, p_stats: { seen: 999999, attack: 5000, softened: 999999, hidden: 'x', coach_fixed: 2.9, coach_kept: -7, 모르는칸: 9 } });
  await ok('student_sync', { p_token: j.token, p_stats: null });
  await ok('student_sync', { p_token: j.token });
  await ok('student_sync', { p_token: j.token, p_stats: [1, 2, 3] });
  // 기기 한 대만 쓴 날은 반 숫자가 곧 그 학생의 숫자라서 보여 주지 않는다(여러 번 동기화해도 한 대)
  let me1 = await ok('teacher_me', { p_token: T });
  let today = me1.classes[0];
  assert.deepEqual([me1.min_users, today.members, today.users, today.small, today.today], [5, 1, 1, true, null]);
  sql(`update public.class_daily set users = 5 where class_id = '${c1.id}' and day = ${TODAY}`); // 다섯 대가 쓴 날이라고 치고
  today = (await ok('teacher_me', { p_token: T })).classes[0];
  assert.deepEqual([today.users, today.small, today.today], [5, false, { ...ZERO, softened: 502, hidden: 1, coach_shown: 2, coach_fixed: 3, flagged: 1 }]);
  assert.equal(classDay(c1.id).coach_kept, 1);
  for (let i = 0; i < 7; i++) await ok('student_sync', { p_token: j.token, p_stats: { softened: 500, coach_fixed: 50 } });
  today = (await ok('teacher_me', { p_token: T })).classes[0].today;
  assert.deepEqual([today.softened, today.coach_fixed], [3000, 300]); // 기기 하나가 하루에 올릴 수 있는 만큼만
  await fails('AUTH', 'student_sync', { p_token: 's_nope' });
  await fails('AUTH', 'student_sync', { p_token: T }); // 선생님 토큰은 학생 함수에 못 쓴다
  await fails('AUTH', 'teacher_me', { p_token: j.token }); // 반대도
  step('동기화: 살펴본 글·공격적인 글은 안 받음, 나머지는 한 번·하루 한도, 이상한 값 처리');

  const newCode = await ok('class_new_code', { p_token: T, p_class: c1.id });
  assert.match(newCode.code, CODE);
  assert.notEqual(newCode.code, c1.code);
  await fails('BAD_CODE', 'student_join', { p_code: c1.code, p_name: '늦은 학생' }); // 예전 코드는 끝
  await ok('student_sync', { p_token: j.token }); // 이미 들어온 학생은 그대로
  const j2 = await join(newCode.code, '준오');
  assert.equal(await ok('student_leave', { p_token: j2.token }), null);
  await fails('AUTH', 'student_sync', { p_token: j2.token });
  const j3 = await join(newCode.code, '재호');
  const j3id = (await ok('member_list', { p_token: T, p_class: c1.id })).find((m) => m.name === '재호').id;
  assert.equal(await ok('member_remove', { p_token: T, p_member: j3id }), null);
  await fails('AUTH', 'student_sync', { p_token: j3.token }); // 내보낸 학생
  await fails('NOT_FOUND', 'member_remove', { p_token: T, p_member: j3id });
  assert.deepEqual((await ok('member_list', { p_token: T, p_class: c1.id })).map((m) => m.name), ['서준']);
  // 코드가 새어 모르는 기기가 들어왔으면: 새 코드를 만들면서 들어와 있던 기기를 모두 내보낸다
  const leak = await ok('class_create', { p_token: T, p_name: '코드가 샌 반' });
  const [l1, l2] = [await join(leak.code, '샌 코드로 들어온 기기'), await join(leak.code, '원래 학생')];
  const kicked = await ok('class_new_code', { p_token: T, p_class: leak.id, p_kick: true });
  assert.notEqual(kicked.code, leak.code);
  await fails('AUTH', 'student_sync', { p_token: l1.token });
  await fails('AUTH', 'student_sync', { p_token: l2.token });
  assert.equal((await ok('member_list', { p_token: T, p_class: leak.id })).length, 0);
  await fails('BAD_CODE', 'student_join', { p_code: leak.code, p_name: '샌 코드로 또' });
  await fails('NOT_FOUND', 'class_new_code', { p_token: (await signup('other-class')).token, p_class: leak.id, p_kick: true }); // 남의 반은 못 비운다
  await ok('class_delete', { p_token: T, p_class: leak.id });
  step('코드 새로 만들기(들어온 기기는 그대로, 고르면 모두 내보내기), 나가기, 내보내기');

  // 기기가 예전 토큰을 내고 다시 들어오면 그 자리를 이어 쓴다(줄이 늘지 않는다)
  const again1 = await join(newCode.code, '서준(새 이름)', undefined, j.token);
  assert.deepEqual((await ok('member_list', { p_token: T, p_class: c1.id })).map((m) => [m.id, m.name]), [[me0.id, '서준(새 이름)']]);
  await fails('AUTH', 'student_sync', { p_token: j.token }); // 예전 토큰은 끝
  j.token = again1.token;
  const moved = await join(c2.code, '옮긴 학생');
  await join(newCode.code, '옮긴 학생', undefined, moved.token); // 다른 반으로 옮기면 예전 반의 자리는 비운다
  assert.equal((await ok('member_list', { p_token: T, p_class: c2.id })).length, 0);
  await join(newCode.code, '없는 토큰', undefined, 's_nope'); // 모르는 토큰이면 그냥 새로 들어온다
  assert.equal((await ok('member_list', { p_token: T, p_class: c1.id })).length, 3);
  step('다시 들어오기: 예전 토큰을 내면 같은 자리, 반을 옮기면 예전 자리 비움');

  // ── 정책 ───────────────────────────────────────────────
  const policy = await ok('policy_set', { p_token: T, p_blocklist: [' *casino* ', '', 'bad.com', '*casino*'], p_level_lock: 2, p_allow_pause: true, p_school_hours_only: true });
  assert.deepEqual(policy, { blocklist: ['*casino*', 'bad.com'], level_lock: 2, allow_pause: true, school_hours_only: true }); // 빈 줄·겹치는 줄은 빠진다
  assert.deepEqual((await ok('student_sync', { p_token: j.token })).me.policy, policy); // 학생에게 그대로 간다
  assert.deepEqual((await ok('teacher_me', { p_token: T })).policy, policy);
  const set = (over) => ({ p_token: T, p_blocklist: [], p_level_lock: null, p_allow_pause: false, p_school_hours_only: false, ...over });
  await fails('BAD_REQUEST', 'policy_set', set({ p_level_lock: 4 }));
  await fails('LIMIT', 'policy_set', set({ p_blocklist: Array.from({ length: 501 }, (_, i) => `site${i}.com`) }));
  await fails('LIMIT', 'policy_set', set({ p_blocklist: ['a'.repeat(201)] }));
  assert.equal((await ok('policy_set', set({ p_blocklist: Array.from({ length: 500 }, (_, i) => `site${i}.com`) }))).blocklist.length, 500);
  assert.deepEqual(await ok('policy_set', set({ p_blocklist: null, p_allow_pause: null, p_school_hours_only: null })), policy0);
  await fails('AUTH', 'policy_set', set({ p_token: j.token }));
  step('정책: 차단 목록·강도 고정·끄기 허용·학교 시간만 세기');

  // ── 랭킹 ───────────────────────────────────────────────
  // 반 일곱 개: [이번 달 seen, attack, coach_fixed, coach_edited, blocked] / [지난달 seen, attack]
  // 가장 잘한 점(reason): 점수가 난 반(A·B·C·F·G)끼리 kind마다 등수를 매겨 가장 앞인 것. 같으면 fixed > improved > clean > noblock.
  //   fixed(1,000개당) C 9 · A 5 · F 5 / improved A 2.7 · F 1.7 / clean(점수) B · A·C·F · G / noblock(blocked 0) A·C·G
  const r = await signup('rank');
  const plan = {
    A: [[1000, 13, 3, 2, 0], [500, 20]], // 98.7 ← 96.0  (+2.7: 가장 많이 오른 반) → improved 1등(noblock 1등과 같으면 improved)
    B: [[200, 2, 0, 0, 1], [400, 2]], //    99.0 ← 99.5  (떨어짐) → clean 1등
    C: [[1000, 13, 9, 0, 0], [99, 5]], //   98.7, 지난달은 글이 모자라 점수 없음. 고쳐 쓴 횟수가 많아 A보다 앞 → fixed 1등
    D: [[99, 0, 0, 0, 0], null], //         글이 100개가 안 됨 → 점수 없음, reason null
    E: [null, null], //                     기록 없음 → small, reason null
    F: [[1000, 13, 5, 0, 2], [1000, 30]], // 98.7 ← 97.0. A와 점수·고쳐 쓴 횟수(5)가 같아 같은 등수 → fixed·improved·clean 모두 2등이라 fixed
    G: [[300, 9, 0, 0, 0], [300, 9]], //    97.0 ← 97.0  (그대로) → clean 5등보다 noblock 1등
  };
  const cls = {};
  const stu = {};
  const LAST = `date_trunc('month', (now() at time zone 'Asia/Seoul'))::date - 1`;
  for (const [name, [now, prev]] of Object.entries(plan)) {
    cls[name] = await ok('class_create', { p_token: r.token, p_name: name });
    stu[name] = (await join(cls[name].code, `${name}반 학생`)).token;
    if (now) setDay(cls[name].id, { seen: now[0], attack: now[1], coach_shown: now[2] + now[3], coach_fixed: now[2], coach_edited: now[3], blocked: now[4] });
    if (prev) setDay(cls[name].id, { seen: prev[0], attack: prev[1] }, LAST);
  }
  const lastMonth = sql(`select to_char(${LAST}, 'YYYY-MM')`);
  const row = (name, o) => ({ class_id: cls[name].id, name, coach_shown: 0, coach_fixed: 0, coach_edited: 0, blocked: 0, mine: false, small: false, ...o });
  const hidden = { seen: null, attack: null, coach_shown: null, coach_fixed: null, coach_edited: null, blocked: null, score: null, place: null, small: true, reason: null };
  const full = [
    row('B', { seen: 200, attack: 2, blocked: 1, score: 99, prev_score: 99.5, place: 1, reason: { kind: 'clean', n: 198 } }),
    row('C', { seen: 1000, attack: 13, coach_shown: 9, coach_fixed: 9, score: 98.7, prev_score: null, place: 2, reason: { kind: 'fixed', n: 9 } }),
    row('A', { seen: 1000, attack: 13, coach_shown: 5, coach_fixed: 3, coach_edited: 2, score: 98.7, prev_score: 96, place: 3, reason: { kind: 'improved', n: 2.7 } }),
    row('F', { seen: 1000, attack: 13, coach_shown: 5, coach_fixed: 5, blocked: 2, score: 98.7, prev_score: 97, place: 3, reason: { kind: 'fixed', n: 5 } }),
    row('G', { seen: 300, attack: 9, score: 97, prev_score: 97, place: 5, reason: { kind: 'noblock', n: 0 } }), // 공동 3등 다음은 5등
    row('D', { seen: 99, attack: 0, score: null, prev_score: null, place: null, reason: null }),
    row('E', { ...hidden, prev_score: null }), // 아무도 안 쓴 반: 숫자 없이 small
  ];
  const forTeacher = await ok('ranking', { p_token: r.token, p_month: null });
  assert.deepEqual(forTeacher, { month, months: [month, lastMonth], min_seen: 100, min_users: 5,
    school: { seen: 3599, attack: 50, score: 98.6, prev_score: 97.1 }, improved: cls.A.id, rows: full });
  assert.deepEqual(await ok('ranking', { p_token: r.token }), forTeacher); // 달을 안 주면 이번 달
  assert.deepEqual(await ok('ranking', { p_token: r.token, p_month: month }), forTeacher);
  step('랭킹(선생님): 점수·같은 등수·고쳐 쓴 횟수·글 모자란 반·학교 합계·가장 오른 반');

  // 학생에게는 3등 안의 반과 자기 반만. 꼴찌가 누구인지는 나오지 않는다.
  const mine = (name) => (x) => ({ ...x, mine: x.name === name });
  assert.deepEqual((await ok('ranking', { p_token: stu.G })).rows, [...full.slice(0, 4), full[4]].map(mine('G')));
  assert.deepEqual((await ok('ranking', { p_token: stu.D })).rows, [...full.slice(0, 4), full[5]].map(mine('D')));
  assert.deepEqual((await ok('ranking', { p_token: stu.A })).rows, full.slice(0, 4).map(mine('A')));
  const forStudent = await ok('ranking', { p_token: stu.A });
  assert.deepEqual([forStudent.school, forStudent.improved, forStudent.months], [forTeacher.school, cls.A.id, [month, lastMonth]]);
  assert.deepEqual((await ok('student_sync', { p_token: stu.G })).rank, { month, score: 97, prev_score: 97, place: 5, of: 5, seen: 300, min_seen: 100, small: false, min_users: 5, reason: { kind: 'noblock', n: 0 } });
  assert.deepEqual((await ok('student_sync', { p_token: stu.D })).rank, { month, score: null, prev_score: null, place: null, of: 5, seen: 99, min_seen: 100, small: false, min_users: 5, reason: null });
  assert.deepEqual((await ok('student_sync', { p_token: stu.A })).rank, { month, score: 98.7, prev_score: 96, place: 3, of: 5, seen: 1000, min_seen: 100, small: false, min_users: 5, reason: { kind: 'improved', n: 2.7 } });
  // 가장 잘한 점: 학생 토큰도 학교의 모든 반으로 골라 선생님 화면과 같고(위 rows 비교), n은 그 줄 자기 숫자에서 나온다.
  // 학생에게 안 가는 반(G·D·E)의 id나 그 반만의 한 줄(noblock)은 응답 어디에도 없다.
  const own = (x) => x.reason === null || {
    fixed: x.coach_fixed + x.coach_edited, improved: Math.round((x.score - x.prev_score) * 10) / 10, clean: x.seen - x.attack, noblock: x.blocked === 0 ? 0 : NaN,
  }[x.reason.kind] === x.reason.n;
  for (const token of [r.token, stu.A, stu.D, stu.G]) assert.ok((await ok('ranking', { p_token: token })).rows.every(own), 'reason의 숫자가 그 반 자기 숫자가 아니에요');
  const forA = JSON.stringify(await ok('ranking', { p_token: stu.A }));
  assert.ok(![cls.G.id, cls.D.id, cls.E.id, 'noblock'].some((x) => forA.includes(x)), '학생에게 안 가는 반이 새어 나가요');
  step('가장 잘한 점(reason): kind 고르기·같으면 fixed > improved > clean > noblock, 학생도 같음, 점수 없는 반·small은 null, 안 보이는 반은 안 샘');
  // 등수가 매겨진 반이 셋 이하인 작은 학교: 3등 안이어도 등수가 가장 낮은 반은 다른 반 학생에게 가지 않는다
  const names = async (token) => (await ok('ranking', { p_token: token })).rows.map((x) => x.name);
  const small = await signup('small');
  const sm = {};
  for (const [name, attack] of [['가', 1], ['나', 2], ['다', 3], ['라', null]]) {
    const c = await ok('class_create', { p_token: small.token, p_name: name });
    sm[name] = (await join(c.code, '학생')).token;
    if (attack) setDay(c.id, { seen: 100, attack });
    sm[name + 'id'] = c.id;
  }
  assert.deepEqual([await names(sm.가), await names(sm.다), await names(sm.라)], [['가', '나'], ['가', '나', '다'], ['가', '나', '라']]);
  assert.deepEqual(await names(small.token), ['가', '나', '다', '라']); // 선생님은 모두 본다
  setDay(sm.다id, { seen: 100, attack: 2 }); // 나·다가 같은 꼴찌(공동 2등) → 다른 반에는 1등만
  assert.deepEqual([await names(sm.가), await names(sm.나), await names(sm.라)], [['가'], ['가', '나'], ['가', '라']]);
  setDay(sm.나id, { seen: 0, attack: 0 });
  setDay(sm.다id, { seen: 0, attack: 0 }); // 등수가 매겨진 반이 하나뿐이면 그 반도 꼴찌라 다른 반에 가지 않는다
  assert.deepEqual([await names(sm.가), await names(sm.라)], [['가'], ['라']]);
  step('랭킹(학생): 3등 안 + 자기 반만, 등수가 가장 낮은 반은 빼고, 팝업용 rank');

  const past = await ok('ranking', { p_token: r.token, p_month: lastMonth });
  assert.deepEqual([past.month, past.improved, past.school], [lastMonth, null, { seen: 2299, attack: 66, score: 97.1, prev_score: null }]);
  assert.deepEqual(past.rows.map((x) => [x.name, x.score, x.place, x.prev_score]), [
    ['B', 99.5, 1, null], ['F', 97, 2, null], ['G', 97, 2, null], ['A', 96, 4, null], ['C', null, null, null], ['D', null, null, null], ['E', null, null, null]]);
  const empty = await ok('ranking', { p_token: r.token, p_month: '2020-01' });
  assert.deepEqual([empty.month, empty.school, empty.rows.every((x) => x.score === null && x.seen === null && x.small)], ['2020-01', { seen: 0, attack: 0, score: null, prev_score: null }, true]);
  await fails('BAD_REQUEST', 'ranking', { p_token: r.token, p_month: '2026-13' });
  await fails('BAD_REQUEST', 'ranking', { p_token: r.token, p_month: '지난달' });
  await fails('AUTH', 'ranking', { p_token: 's_nope' });
  await fails('AUTH', 'ranking', { p_token: 't_nope' });
  step('랭킹: 지난달 보기(한국 시간 기준), 기록 없는 달, 잘못된 달');

  // 반 숫자 하한: 그날 쓴 학생 기기가 다섯 대가 안 되면 반 숫자·점수를 내보내지 않는다(한두 명뿐인 반은 곧 그 학생의 숫자다)
  const fw = await signup('few');
  const club = await ok('class_create', { p_token: fw.token, p_name: '동아리' });
  const bigOne = await ok('class_create', { p_token: fw.token, p_name: '큰 반' });
  setDay(bigOne.id, { seen: 400, attack: 4 });
  const kids = [];
  for (let i = 1; i <= 5; i++) kids.push((await join(club.code, `동아리${i}`)).token);
  for (const k of kids.slice(0, 4)) for (let n = 0; n < 2; n++) await ok('student_sync', { p_token: k, p_stats: { softened: 1 } }); // 두 번 써도 한 대
  sql(`update public.class_daily set seen = 300, attack = 30 where class_id = '${club.id}' and day = ${TODAY}`);
  const clubOf = async () => (await ok('teacher_me', { p_token: fw.token })).classes.find((c) => c.id === club.id);
  assert.deepEqual(await clubOf(), { ...club, members: 5, users: 4, small: true, today: null });
  let few = await ok('ranking', { p_token: fw.token });
  assert.deepEqual(few.rows.find((x) => x.name === '동아리'), { class_id: club.id, name: '동아리', mine: false, prev_score: null, ...hidden });
  assert.deepEqual(few.school, { seen: 400, attack: 4, score: 99, prev_score: null }); // 학교 합계에도 안 넣는다(다른 반을 빼서 알아낼 수 없게)
  assert.deepEqual((await ok('student_sync', { p_token: kids[0] })).rank,
    { month, score: null, prev_score: null, place: null, of: 1, seen: null, min_seen: 100, small: true, min_users: 5, reason: null });
  assert.deepEqual((await ok('ranking', { p_token: kids[0] })).rows.map((x) => [x.name, x.small, x.seen, x.mine]), [['동아리', true, null, true]]); // 등수가 매겨진 반이 하나뿐이라 그 반은 안 간다
  // 다섯 번째 기기가 쓰면(판별을 불러도 쓴 것이다) 그날 숫자와 그 달 점수가 보인다
  assert.equal((await judge(kids[4], [`다섯 번째 기기 (${run})`])).status, 200);
  const shown = await clubOf();
  assert.deepEqual([shown.users, shown.small, shown.today.seen, shown.today.softened], [5, false, 301, 8]);
  few = await ok('ranking', { p_token: fw.token });
  assert.deepEqual(few.rows.map((x) => [x.name, x.score, x.place, x.small]), [['큰 반', 99, 1, false], ['동아리', 90, 2, false]]);
  assert.equal(few.school.seen, 701);
  // 그 달은 하루라도 다섯 대가 쓴 날이 있으면 된다(날마다 더하면 한 학생이 여러 번 세진다)
  setDay(club.id, { seen: 50, attack: 0, users: 2 }, `${TODAY} - 1`);
  assert.equal((await ok('ranking', { p_token: fw.token })).rows.find((x) => x.name === '동아리').small, false);
  step('반 숫자 하한: 그날 쓴 기기 5대 미만이면 반 숫자·점수·학교 합계에서 뺌(null과 small로 알림)');

  // ── 남의 것은 못 건드린다 ───────────────────────────────
  const b = await signup('b');
  for (const fn of ['class_new_code', 'class_delete', 'member_list']) await fails('NOT_FOUND', fn, { p_token: b.token, p_class: c1.id });
  await fails('NOT_FOUND', 'class_rename', { p_token: b.token, p_class: c1.id, p_name: '빼앗은 반' });
  await fails('NOT_FOUND', 'member_remove', { p_token: b.token, p_member: me0.id });
  assert.deepEqual((await ok('ranking', { p_token: b.token })).rows, []); // 다른 학교 반은 안 보인다
  assert.equal((await ok('teacher_me', { p_token: T })).classes.length, 2);
  step('다른 선생님의 반·학생은 NOT_FOUND');

  // 표는 직접 못 읽고, 서버 전용 함수와 안쪽 도우미는 밖에서 못 부른다
  for (const table of ['teachers', 'sessions', 'classes', 'members', 'class_daily', 'school_daily', 'ai_daily', 'settings', 'judge_cache', 'throttle', 'teacher_keys']) {
    const res = await fetch(`${BASE}/rest/v1/${table}?select=*`, { headers: { apikey: KEY } });
    assert.ok([401, 403, 404].includes(res.status), `${table} 표가 열려 있어요(${res.status})`);
    const write = await fetch(`${BASE}/rest/v1/${table}`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: '{}' });
    assert.ok([401, 403, 404].includes(write.status), `${table} 표에 쓸 수 있어요(${write.status})`);
  }
  const ctx = { teacher: null, class: c1.id, member: me0.id };
  for (const [fn, args] of [['judge_begin', { p_token: j.token, p_hashes: [] }], ['judge_wait', { p_hashes: [] }],
    ['judge_end', { p_ctx: ctx, p_results: {}, p_brief: {}, p_drop: [], p_refund: 0, p_seen: 5000, p_attack: 0 }]]) {
    assert.ok([401, 403, 404].includes((await call(fn, args)).status), `${fn}을 공개 키로 부를 수 있어요`);
  }
  for (const schema of ['vault', 'private']) { // Vault(키 원문)와 안쪽 도우미는 밖에 열리지 않는다
    const res = await fetch(`${BASE}/rest/v1/decrypted_secrets?select=*`, { headers: { apikey: SERVICE, 'Accept-Profile': schema } });
    assert.ok(!res.ok, `${schema} 스키마가 밖에 보여요(${res.status})`);
  }
  for (const fn of ['hash', 'teacher', 'member', 'new_token', 'fail', 'purge', 'count_seen', 'key_json', 'drop_key_secret', 'rank_reasons']) assert.equal((await call(fn, { p: 'x', p_token: 'x', p_prefix: 'x', p_code: 'x' })).status, 404, `private.${fn}이 밖에 보여요`);
  assert.equal((await call('teacher_me', { p_token: T }, { key: null })).status, 401); // 키 없이는 아무것도
  assert.equal((await call('judge_wait', { p_hashes: [] }, { key: SERVICE })).status, 200); // 서버 키로는 된다
  step('표 직접 접근·서버 전용 함수·안쪽 도우미는 공개 키로 못 쓴다');

  // ── 한도 ───────────────────────────────────────────────
  const lim = await signup('limit');
  const full60 = await ok('class_create', { p_token: lim.token, p_name: '꽉 찬 반' });
  const oneIp = { from: ip() }; // 한 교실이 같은 주소로 한꺼번에 들어오는 상황
  const seats = [];
  for (let i = 1; i <= 60; i++) seats.push((await join(full60.code, `학생${i}`, oneIp)).token);
  await fails('CLASS_FULL', 'student_join', { p_code: full60.code, p_name: '학생61' }, oneIp); // 방금 들어온 기기의 자리는 안 뺏는다
  const count = () => sql(`select count(*) from public.members where class_id = '${full60.id}'`);
  // ① 들어오기만 하고 10분 넘게 한 번도 안 쓴 자리는 내준다
  sql(`update public.members set created_at = now() - interval '11 minutes' where class_id = '${full60.id}' and name = '학생1'`);
  await join(full60.code, '학생61', oneIp);
  assert.equal(count(), '60');
  await fails('AUTH', 'student_sync', { p_token: seats[0] });
  // ② 모두 오늘 쓴 기기면 자리가 없다. 오늘 안 쓴 기기가 있으면 가장 오래 안 쓴 자리부터 내준다
  sql(`update public.members set last_seen = ${TODAY}, created_at = now() - interval '40 days' where class_id = '${full60.id}'`);
  await fails('CLASS_FULL', 'student_join', { p_code: full60.code, p_name: '학생62' }, oneIp);
  sql(`update public.members set last_seen = ${TODAY} - 1 where class_id = '${full60.id}' and name = '학생2'`);
  sql(`update public.members set last_seen = ${TODAY} - 3 where class_id = '${full60.id}' and name = '학생4'`);
  await join(full60.code, '학생62', oneIp);
  await fails('AUTH', 'student_sync', { p_token: seats[3] }); // 더 오래 안 쓴 학생4가 먼저
  await join(full60.code, '학생63', oneIp);
  await fails('AUTH', 'student_sync', { p_token: seats[1] }); // 그다음 어제 안 쓴 학생2
  await fails('CLASS_FULL', 'student_join', { p_code: full60.code, p_name: '학생64' }, oneIp);
  // ③ 같은 이름으로 다시 들어온 기기(저장이 지워지는 컴퓨터실 PC)는 제 예전 자리를 이어받는다
  sql(`update public.members set last_seen = ${TODAY} where class_id = '${full60.id}'`);
  await join(full60.code, '학생3', oneIp);
  assert.equal(count(), '60');
  await fails('AUTH', 'student_sync', { p_token: seats[2] });
  // 컴퓨터실: 켤 때마다 저장소가 지워져 수업마다(하루 한 번) 서른 명이 다른 이름으로 새로 들어와도 반이 막히지 않는다.
  // 자리를 비워도 반 숫자는 반에 붙어 있어 그대로다.
  const lab = await ok('class_create', { p_token: lim.token, p_name: '컴퓨터실 반' });
  setDay(lab.id, { seen: 321, attack: 3 }, `${TODAY} - 5`);
  let yesterday = [];
  let latest = [];
  for (let day = 1; day <= 4; day++) {
    yesterday = latest;
    latest = [];
    for (let i = 1; i <= 30; i++) latest.push((await join(lab.code, `${day}일째 ${i}번`, oneIp)).token);
    // 그 수업에서 썼고, 하루가 지났다고 친다
    sql(`update public.members set last_seen = coalesce(last_seen, ${TODAY}) - 1, created_at = created_at - interval '1 day' where class_id = '${lab.id}'`);
  }
  assert.equal(sql(`select count(*) from public.members where class_id = '${lab.id}'`), '60');
  for (const s of [...yesterday, ...latest]) await ok('student_sync', { p_token: s }); // 지난 두 수업의 기기는 모두 그대로
  assert.equal(sql(`select seen from public.class_daily where class_id = '${lab.id}' and day = ${TODAY} - 5`), '321');
  await ok('class_delete', { p_token: lim.token, p_class: lab.id }); // 아래 반 개수 60 확인을 위해 치운다
  for (let i = 2; i <= 60; i++) await ok('class_create', { p_token: lim.token, p_name: `반${i}` });
  await fails('LIMIT', 'class_create', { p_token: lim.token, p_name: '반61' });
  assert.equal(await ok('class_delete', { p_token: lim.token, p_class: full60.id }), null);
  assert.equal((await ok('teacher_me', { p_token: lim.token })).classes.length, 59);
  assert.equal(count(), '0'); // 학생·기록도 함께 지워진다
  step('반 인원 60(안 쓴 자리·오늘 안 쓴 자리·같은 이름 자리는 내줌, 컴퓨터실 나흘), 반 개수 60, 반을 지우면 학생도 사라짐');

  // ── 같은 곳에서 너무 자주 틀리면 ─────────────────────────
  // 학교 전체가 한 주소 뒤에 있어도 버티게 넉넉하다: 반 코드 600 · 로그인 300 · 복구 30번 틀림, 가입 100번(10분)
  const spam = ip();
  fill('join', spam, 599);
  await fails('BAD_CODE', 'student_join', { p_code: '------', p_name: '찍기' }, { from: spam });
  await fails('SLOW_DOWN', 'student_join', { p_code: newCode.code, p_name: '찍기' }, { from: spam }); // 맞는 코드여도 잠시 막힌다
  await join(newCode.code, '다른 곳 학생', { from: ip() }); // 다른 곳은 그대로
  const spam2 = ip();
  fill('login', spam2, 299);
  await fails('BAD_LOGIN', 'teacher_login', { p_email: `찍기-${run}@test.mallang`, p_password: PW }, { from: spam2 });
  await fails('SLOW_DOWN', 'teacher_login', { p_email: aEmail, p_password: PW }, { from: spam2 });
  await ok('teacher_login', { p_email: aEmail, p_password: PW }, { from: ip() });
  const spam3 = ip();
  fill('reset', spam3, 29);
  await fails('BAD_RECOVERY', 'teacher_reset', { p_email: aEmail, p_recovery: 'AAAA-AAAA-AAAA', p_password: PW }, { from: spam3 });
  await fails('SLOW_DOWN', 'teacher_reset', { p_email: aEmail, p_recovery: a.recovery, p_password: PW }, { from: spam3 });
  const spam4 = ip();
  fill('signup', spam4, 99);
  await ok('teacher_signup', { ...base, p_email: `many-${run}@test.mallang` }, { from: spam4 });
  await fails('SLOW_DOWN', 'teacher_signup', { ...base, p_email: `many2-${run}@test.mallang` }, { from: spam4 });
  step('횟수 제한: 주소 하나에서 반 코드 600·로그인 300·복구 30번 틀리거나 가입 100번이면 SLOW_DOWN, 다른 곳은 그대로');

  // ── AI 판별(Edge Function judge + 가짜 Claude) ──────────
  await fake.reset();
  const t = (s) => `${s} (${run})`; // 지난 실행에서 저장된 판정에 걸리지 않게
  const HIDE = { severity: 3, type: '없음', evidence: '', keep: false, rewrite: '' };
  const hashOf = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(PROMPT_VERSION + '\n' + text.trim().replace(/\s+/g, ' '))))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const cached = async (text) => sql(`select coalesce((select case when result is null then 'pending' else 'saved' end from public.judge_cache where hash = '${await hashOf(text)}'), 'none')`);
  const used = () => Number(classDay(c1.id).ai_texts ?? 0);
  const before = classDay(c1.id);
  const first = await judge(j.token, [t('뇌가 없나 ㅋㅋ 이걸 영상이라고 올림?'), t('편집 템포가 좀 느린 것 같아요'), t('꺼져 진짜'), t('뇌가 없나 ㅋㅋ 이걸 영상이라고 올림?'), `  ${t('편집  템포가 좀\n느린 것 같아요')}  `, '   ']);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(Object.keys(first.body), ['results']);
  const [mock, clean, gone] = first.body.results;
  assert.deepEqual(mock, { severity: 2, type: '조롱', evidence: '뇌가 없나 ㅋㅋ', keep: true, rewrite: '영상이 많이 아쉬웠어요.' });
  assert.deepEqual(clean, { severity: 0, type: '없음', evidence: '', keep: true, rewrite: '' }); // 답에 없던 글은 서버가 "문제없음"으로 채운다
  assert.deepEqual(gone, { severity: 3, type: '욕설', evidence: '꺼져', keep: false, rewrite: '' });
  assert.deepEqual(first.body.results.slice(3), [mock, clean, null]); // 같은 글·공백만 다른 글은 같은 판정, 빈 글은 null
  let calls = await fake.calls();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].items.length, 3); // 같은 글은 한 번만 묻는다
  assert.ok(calls[0].items.every((x) => x.i >= 1000)); // 번호는 0, 1, 2…가 아니다(밀린 답을 걸러 내려고)
  const sent = calls[0].body;
  assert.deepEqual([sent.model, sent.max_tokens, sent.output_config.effort, sent.output_config.format.type, sent.system[0].cache_control], ['claude-haiku-5-5', 16000, 'low', 'json_schema', { type: 'ephemeral' }]);
  assert.deepEqual(Object.keys(sent).sort(), ['max_tokens', 'messages', 'model', 'output_config', 'system']); // fallbacks·temperature·thinking은 보내지 않는다
  assert.match(sent.system[0].text, /severity가 1 이상인 글만/); // 공격적인 글만 답하라고 시킨다
  assert.equal(calls[0].headers['anthropic-version'], '2026-10-21');
  step('판별: 순서 그대로, 같은 글은 한 번만, 답에 없는 글은 문제없음, 요청 모양(Haiku·effort low·스키마·지시문 캐시)');

  // 반 숫자는 서버가 센다: 판정을 받은 글 수와 그중 2단계 이상
  let now = classDay(c1.id);
  assert.deepEqual([now.seen - (before.seen ?? 0), now.attack - (before.attack ?? 0), now.ai_texts], [3, 2, 3]);
  const again = await judge(j.token, [t('꺼져 진짜'), t('뇌가 없나 ㅋㅋ 이걸 영상이라고 올림?')]);
  assert.deepEqual(again.body.results, [gone, mock]);
  const elsewhere = await judge(stu.A, [t('뇌가 없나 ㅋㅋ 이걸 영상이라고 올림?')]); // 다른 학교 학생도 같은 판정을 받는다
  assert.deepEqual(elsewhere.body.results, [mock]);
  assert.equal((await fake.calls()).length, 1); // 저장된 판정을 썼으니 Claude에 다시 묻지 않았다
  now = classDay(c1.id);
  assert.deepEqual([now.seen - (before.seen ?? 0), now.attack - (before.attack ?? 0), now.ai_texts], [5, 4, 3]); // 저장된 판정도 본 글로 세고, 쓴 양은 그대로
  const byTeacher = await judge(T, [t('선생님이 본 글'), t('꺼져 진짜')]);
  assert.deepEqual(byTeacher.body.results, [clean, gone]);
  assert.equal(sql(`select ai_texts || '/' || own_texts from public.school_daily d join public.teachers t on t.id = d.teacher_id where t.email = '${aEmail}'`), '4/1');
  assert.deepEqual([classDay(c1.id).seen, classDay(c1.id).ai_texts], [now.seen, 3]); // 선생님 기기는 반 숫자에 안 센다
  step('판별: 저장된 판정 다시 쓰기, 반 숫자는 서버가 셈(학생만), 쓴 양은 새로 물은 글만');

  // 학교 시간에만 세기: 평일 8~17시(한국 시간)에 본 것만 센다. 기기 하나는 하루 20,000개까지만 센다.
  const inSchool = sql('select private.school_time()') === 't';
  await ok('policy_set', set({ p_school_hours_only: true }));
  await judge(j.token, [t('꺼져 진짜')]);
  assert.equal(classDay(c1.id).seen - now.seen, inSchool ? 1 : 0);
  await ok('policy_set', set({}));
  now = classDay(c1.id);
  sql(`update public.members set seen = 19999 where id = '${me0.id}'`);
  await judge(j.token, [t('꺼져 진짜'), t('뇌가 없나 ㅋㅋ 이걸 영상이라고 올림?'), t('편집 템포가 좀 느린 것 같아요')]);
  assert.deepEqual([classDay(c1.id).seen - now.seen, classDay(c1.id).attack - now.attack], [1, 1]);
  sql(`update public.members set seen = 0 where id = '${me0.id}'`);
  step('반 숫자: 학교 시간에만 세기, 기기 하나 하루 20,000개');

  // 쓰는 중인 글(draft): 판정은 주지만 저장하지도, 저장된 걸 쓰지도, 반 숫자에 세지도 않는다
  await fake.reset();
  now = classDay(c1.id);
  const d1 = await judge(j.token, [t('뇌가 없나 ㅋㅋ 아직 안 올린 글')], { draft: true });
  assert.deepEqual(d1.body.results, [mock]);
  assert.equal(await cached(t('뇌가 없나 ㅋㅋ 아직 안 올린 글')), 'none');
  await judge(j.token, [t('뇌가 없나 ㅋㅋ 아직 안 올린 글')], { draft: true });
  await judge(j.token, [t('뇌가 없나 ㅋㅋ 이걸 영상이라고 올림?')], { draft: true }); // 저장된 판정이 있어도 쓰지 않는다
  assert.equal((await fake.calls()).length, 3);
  assert.deepEqual([classDay(c1.id).seen, classDay(c1.id).ai_texts], [now.seen, now.ai_texts + 3]);
  step('쓰는 중인 글: 저장 안 함, 반 숫자에 안 셈, 쓴 양에는 셈');

  await fake.reset();
  const split = await judge(j.token, [t('첫째 글'), t('[refuse] 처리를 거절당할 글'), t('셋째 글'), t('넷째 글')]);
  assert.deepEqual(split.body.results, [clean, HIDE, clean, clean]); // 거절된 글 하나만 가리고 나머지는 판정한다
  assert.equal((await fake.calls()).length, 5); // 4개 → 2+2 → 1+1
  assert.deepEqual((await judge(j.token, [t('[refuse] 처리를 거절당할 글')])).body.results, [HIDE]);
  assert.equal((await fake.calls()).length, 5); // 가린 판정도 잠깐은 저장된다
  assert.equal(sql(`select expires_at <= now() + interval '1 hour' from public.judge_cache where hash = '${await hashOf(t('[refuse] 처리를 거절당할 글'))}'`), 't'); // 1시간만
  assert.equal(sql(`select expires_at > now() + interval '29 days' from public.judge_cache where hash = '${await hashOf(t('첫째 글'))}'`), 't');
  step('판별: Claude가 묶음을 거절하면 반씩 나눠 다시 묻고, 끝까지 거절된 글은 가림(1시간만 저장)');

  // 번호가 밀린 답은 통째로 버린다(다른 글의 판정이 30일 동안 엉뚱한 글에 붙지 않게)
  await fake.reset();
  const renum = await judge(j.token, [t('[renumber] 뇌가 없나 ㅋㅋ'), t('번호가 밀린 묶음의 멀쩡한 글')]);
  assert.deepEqual([renum.status, renum.body], [502, { code: 'AI', detail: 'bad_output' }]);
  assert.deepEqual([await cached(t('[renumber] 뇌가 없나 ㅋㅋ')), await cached(t('번호가 밀린 묶음의 멀쩡한 글'))], ['none', 'none']);
  step('판별: 번호가 밀린 답은 bad_output, 저장하지 않음');

  await fake.reset();
  const long = await judge(j.token, [`(${run}) ` + '가'.repeat(1500)]); // 꼬리표를 앞에 둔다(뒤는 잘려 나간다)
  assert.equal(long.status, 200);
  assert.equal((await fake.calls())[0].items[0].t.length, 1000); // 1000자까지만 보낸다
  await fake.reset();
  const big = await judge(j.token, Array.from({ length: 5 }, (_, i) => `(${run} 큰 묶음 ${i}) ` + '나'.repeat(990)));
  assert.equal(big.body.results.length, 5);
  assert.deepEqual((await fake.calls()).map((c) => c.items.length).sort(), [1, 2, 2]); // 글자 수가 많으면 2,000자씩 나눠서 함께 묻는다
  assert.equal((await judge(j.token, ['\u0000짝 없는 글자 \ud83d ' + t('도 받아요')])).status, 200); // DB가 못 받는 글자는 걷어 낸다
  assert.deepEqual([(await judge('s_nope', ['글'])).status, (await judge('s_nope', ['글'])).body], [401, { code: 'AUTH' }]);
  assert.equal((await judge(j3.token, ['글'])).status, 401); // 내보낸 학생
  for (const body of [{ token: j.token }, { token: j.token, texts: '글' }, { token: j.token, texts: [] }, { token: j.token, texts: Array(41).fill('글') }, { token: j.token, texts: ['글', 3] }, { texts: ['글'] }]) {
    const res = await fetch(`${BASE}/functions/v1/judge`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.deepEqual([res.status, await res.json()], [400, { code: 'BAD_REQUEST' }], JSON.stringify(body).slice(0, 60));
  }
  const broken = await fetch(`${BASE}/functions/v1/judge`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: '{깨진 JSON' });
  assert.equal(broken.status, 400);
  assert.equal((await fetch(`${BASE}/functions/v1/judge`, { headers: { apikey: KEY } })).status, 400); // GET
  assert.equal((await judge(j.token, Array.from({ length: 40 }, (_, i) => t(`마흔 개 ${i}`)))).body.results.length, 40);
  const pre = await fetch(`${BASE}/functions/v1/judge`, { method: 'OPTIONS' });
  assert.deepEqual([pre.status, pre.headers.get('access-control-allow-origin')], [200, '*']);
  step('판별: 긴 글 1000자, 큰 묶음 나눠 묻기, 틀린 토큰 401, 잘못된 요청 400, 한 번에 40개, CORS');

  // 같은 글을 동시에 물어도 Claude에는 한 번만 묻고, 모두 같은 판정을 받는다
  await fake.reset();
  now = classDay(c1.id);
  const same = Array.from({ length: 20 }, (_, i) => t(`한꺼번에 여는 글 ${i} ${i % 5 ? '' : '뇌가 없나'}`));
  const crowd = await Promise.all(Array.from({ length: 6 }, () => judge(j.token, same)));
  assert.ok(crowd.every((x) => x.status === 200 && JSON.stringify(x.body.results) === JSON.stringify(crowd[0].body.results)));
  assert.ok(crowd[0].body.results.every(Boolean));
  assert.equal((await fake.calls()).reduce((n, c) => n + c.items.length, 0), 20); // 글마다 한 번씩만
  assert.deepEqual([classDay(c1.id).ai_texts - now.ai_texts, classDay(c1.id).seen - now.seen], [20, 120]); // 쓴 양은 20, 본 글은 요청마다
  // 한 글에는 판정이 하나만 남는다: 나중에 온 판정이 덮어쓰지 않는다
  const h = await hashOf(t('한꺼번에 여는 글 0 뇌가 없나'));
  assert.deepEqual((await call('judge_end', { p_ctx: { teacher: null, class: null, member: null }, p_results: { [h]: HIDE }, p_brief: {}, p_drop: [], p_refund: 0, p_seen: 0, p_attack: 0 }, { key: SERVICE })).body, { [h]: mock });
  // 30일이 지난 판정은 쓰지 않고 다시 묻는다. 지난 줄은 요청이 올 때마다 치운다.
  sql(`update public.judge_cache set expires_at = now() - interval '1 second' where hash = '${h}'`);
  sql(`insert into public.judge_cache (hash, result, expires_at) values ('old-${run}', '{}', now() - interval '1 day')`);
  await fake.reset();
  assert.deepEqual((await judge(j.token, [t('한꺼번에 여는 글 0 뇌가 없나')])).body.results, [mock]);
  assert.equal((await fake.calls()).length, 1);
  assert.equal(sql(`select count(*) from public.judge_cache where hash = 'old-${run}'`), '0');
  assert.equal(sql(`select count(*) from cron.job where jobname = 'mallang-purge'`), '1'); // 아무도 안 쓰는 날에도 하루 한 번 치운다
  step('판별: 동시에 같은 글 → 한 번만 묻고 같은 판정, 먼저 저장된 판정 유지, 30일 지난 판정은 다시 묻고 치움');

  // 판별과 동기화가 한꺼번에 몰려도 서로 기다리다 멈추지 않는다
  const j5 = await join(newCode.code, '옆자리');
  const rush = await Promise.all(Array.from({ length: 40 }, (_, k) => k % 2
    ? ok('student_sync', { p_token: k % 4 === 1 ? j.token : j5.token, p_stats: { flagged: 1 } }).then(() => 200)
    : judge(k % 4 ? j5.token : j.token, [t(`몰린 글 ${k % 6}`), t(`몰린 글 ${(k + 1) % 6}`), t('꺼져 진짜')]).then((x) => x.status)));
  assert.deepEqual([...new Set(rush)], [200]);
  step('판별·동기화가 동시에 몰려도 모두 답함');

  // ── 쓸 수 있는 양 ───────────────────────────────────────
  // 보내기 전에 잡아 두므로 한도를 넘겨 쓰지 않는다. 한도에 닿으면 줄 수 있는 판정은 주고 quota로 알린다.
  const fresh = (label, n) => Array.from({ length: n }, (_, i) => t(`${label} ${i}`));
  await fake.reset();
  sql(`update public.class_daily set ai_texts = 59990 where class_id = '${c1.id}' and day = ${TODAY}`);
  const part = await judge(j.token, fresh('한도 끝자락', 40));
  assert.deepEqual([part.status, part.body.quota, part.body.results.filter(Boolean).length], [200, true, 10]); // 남은 10개만 묻는다
  assert.equal((await fake.calls())[0].items.length, 10);
  assert.equal(used(), 60000);
  const none = await judge(j.token, fresh('한도를 넘긴 뒤', 2));
  assert.deepEqual([none.status, none.body], [429, { code: 'QUOTA' }]); // 줄 게 하나도 없을 때만 429
  const mixed = await judge(j.token, [t('꺼져 진짜'), t('한도를 넘긴 뒤의 새 글')]);
  assert.deepEqual([mixed.status, mixed.body], [200, { results: [gone, null], quota: true }]); // 저장된 판정은 한도와 상관없이 준다
  sql(`update public.class_daily set ai_texts = 59999 where class_id = '${c1.id}' and day = ${TODAY}`);
  const burst = await Promise.all(Array.from({ length: 8 }, (_, k) => judge(j.token, fresh(`한꺼번에 몰린 요청 ${k}`, 40))));
  assert.equal(used(), 60000); // 동시에 몰려도 한도를 넘지 않는다
  assert.equal(burst.reduce((n, x) => n + (x.body.results?.filter(Boolean).length ?? 0), 0), 1);
  sql(`update public.class_daily set ai_texts = 100 where class_id = '${c1.id}' and day = ${TODAY}`);
  step('한도(반 60,000): 남은 만큼만 묻고 quota로 알림, 줄 게 없으면 429, 동시에 몰려도 안 넘음');

  // 기기 하나 5,000 · 학교 150,000 · 선생님 기기 10,000 · 서비스 전체
  sql(`update public.members set ai_texts = 4999 where id = '${me0.id}'`);
  assert.equal((await judge(j.token, fresh('기기 한도', 3))).body.results.filter(Boolean).length, 1);
  sql(`update public.members set ai_texts = 0 where id = '${me0.id}'`);
  const school = `teacher_id = (select id from public.teachers where email = '${aEmail}') and day = ${TODAY}`;
  sql(`update public.school_daily set ai_texts = 149999 where ${school}`);
  assert.equal((await judge(j.token, fresh('학교 한도', 3))).body.results.filter(Boolean).length, 1);
  // 반을 지우고 새로 만들어도 학교가 쓴 양은 그대로다
  const c3 = await ok('class_create', { p_token: T, p_name: '새로 만든 반' });
  const j4 = await join(c3.code, '새 반 학생');
  assert.deepEqual([(await judge(j4.token, fresh('새 반', 2))).status, (await judge(T, fresh('선생님도', 2))).status], [429, 429]);
  await ok('class_delete', { p_token: T, p_class: c3.id });
  sql(`update public.school_daily set ai_texts = 20000, own_texts = 9999 where ${school}`);
  assert.equal((await judge(T, fresh('선생님 기기 한도', 3))).body.results.filter(Boolean).length, 1);
  assert.equal((await judge(j.token, fresh('학생은 그대로', 3))).body.results.filter(Boolean).length, 3);
  sql(`update public.school_daily set own_texts = 0 where ${school}`);
  sql(`update public.settings set ai_daily_cap = (select texts + 1 from public.ai_daily where day = ${TODAY})`);
  try {
    assert.equal((await judge(stu.A, fresh('서비스 전체 한도', 3))).body.results.filter(Boolean).length, 1); // 어느 학교든 함께 닿는다
    assert.equal((await judge(j.token, fresh('서비스 전체 한도 2', 3))).status, 429);
  } finally {
    sql('update public.settings set ai_daily_cap = 1000000');
  }
  step('한도: 기기 5,000 · 학교 150,000(반을 새로 만들어도 그대로) · 선생님 기기 10,000 · 서비스 전체');

  await fake.reset();
  const usedBefore = used();
  const badKey = await judge(j.token, [t('[badkey] 키가 틀린 상황')]); // 서버 키가 틀렸다: 선생님이 고칠 일이 아니라 AI 실패로 알린다
  assert.deepEqual([badKey.status, badKey.body], [502, { code: 'AI', detail: '401 authentication_error' }]);
  const busy = await judge(j.token, [t('[overloaded] Claude가 바쁜 상황')]);
  assert.deepEqual([busy.status, busy.body], [502, { code: 'AI', detail: '529 overloaded_error' }]);
  assert.equal((await fake.calls()).length, 3); // 키 오류는 한 번, 바쁠 때는 한 번 더 해 본다
  assert.equal(used(), usedBefore + 2); // 보냈는데 실패한 것도 쓴 것으로 센다
  assert.equal(await cached(t('[overloaded] Claude가 바쁜 상황')), 'none'); // 실패한 글은 저장도 "묻는 중" 표시도 남기지 않는다
  assert.equal((await judge(j.token, [t('[overloaded] Claude가 바쁜 상황')])).status, 502);
  // 묻는 글 일부만 실패하면 얻은 판정은 준다
  const half = await judge(j.token, [`(${run} 반쪽 1) ` + '다'.repeat(3000).slice(0, 980), `(${run} 반쪽 2) ` + '라'.repeat(980), `(${run} 반쪽 3) ` + '마'.repeat(980), `(${run} 반쪽 4) ` + '바'.repeat(980), `[overloaded] (${run} 반쪽 5) ` + '사'.repeat(950)]);
  assert.deepEqual([half.status, half.body.results.map(Boolean)], [200, [true, true, true, true, false]]);
  step('판별: Claude 실패 → AI(이유는 종류만), 실패도 쓴 양에 셈, 일부만 실패하면 얻은 판정은 줌');

  // 대문만 다시 띄워 Claude 설정을 바꿔 본다. 다시 띄우면 node가 잡고 있던 연결이 끊겨 있으므로 새 연결이 될 때까지 가볍게 두드린다
  const restart = async (mode, env = {}) => {
    execFileSync(STACK, ['api', mode], { stdio: 'ignore', env: { ...process.env, ...env } });
    for (let i = 0; i < 10 && !(await fake.calls().then(() => true, () => false)); i++);
  };
  // Claude가 느릴 때: 정한 시간(여기서는 1.5초)이 넘으면 통째로 다시 보내지 않고 반으로 나눠 묻는다
  await restart('fake', { JUDGE_TIMEOUT_MS: '1500' });
  try {
    const u = used();
    const slow = await judge(j.token, [t('느린 묶음의 멀쩡한 글'), t('[slow] 답이 늦는 글')]);
    assert.deepEqual([slow.status, slow.body], [200, { results: [clean, null] }]);
    assert.equal((await fake.calls()).length, 3); // 둘 → 하나씩
    assert.deepEqual([await cached(t('느린 묶음의 멀쩡한 글')), await cached(t('[slow] 답이 늦는 글')), used() - u], ['saved', 'none', 2]);
    const alone = await judge(j.token, [t('[slow] 혼자 늦는 글')]);
    assert.deepEqual([alone.status, alone.body], [502, { code: 'AI', detail: 'connection' }]);
  } finally {
    // Claude 키가 서버에 없을 때
    await restart('nokey');
  }
  try {
    const u = used();
    const nokey = await judge(j.token, [t('키가 없는 서버에 온 새 글')]);
    assert.deepEqual([nokey.status, nokey.body], [503, { code: 'NO_KEY' }]);
    assert.deepEqual([used(), await cached(t('키가 없는 서버에 온 새 글'))], [u, 'none']); // 보내지 않았으니 잡아 둔 양을 돌려주고 표시도 푼다
    assert.deepEqual((await judge(j.token, [t('꺼져 진짜')])).body.results, [gone]); // 저장된 판정은 키 없이도 준다
    const some = await judge(j.token, [t('꺼져 진짜'), t('키가 없는 서버에 온 또 다른 새 글')]);
    assert.deepEqual([some.status, some.body], [200, { results: [gone, null], no_key: true }]); // 섞여 있으면 저장된 판정은 주고 키가 없다고 붙인다
  } finally {
    await restart('fake');
  }
  assert.equal((await judge(j.token, [t('키가 돌아온 뒤의 글')])).status, 200);
  step('판별: 느린 답은 나눠 묻기(통째로 다시 보내지 않음), 서버에 키가 없으면 NO_KEY(잡아 둔 양은 돌려줌, 저장된 판정은 줌)');

  // ── 선생님 Claude 키(Vault) ─────────────────────────────
  // 선생님이 관리 화면에 붙인 키로 그 선생님 반 학생 기기와 선생님 기기의 AI 순화가 돈다. 서버 키(ANTHROPIC_API_KEY)는 없을 때만 쓰는 예비.
  // 키 넣기는 부를 때마다 다른 곳에서 온 척한다(요청이 온 곳마다 세는 한도는 따로 확인한다)
  const saveKey = async (token, key, from = ip()) => {
    const res = await fetch(`${BASE}/functions/v1/judge`, {
      method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json', 'X-Forwarded-For': from }, body: JSON.stringify({ action: 'key', token, key }),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const sentKey = (c) => c.headers['x-api-key'] || String(c.headers.authorization || '').replace(/^Bearer /, '');
  const kt = await signup('key');
  const kId = sql(`select id from public.teachers where email = 'key-${run}@test.mallang'`);
  const kc = await ok('class_create', { p_token: kt.token, p_name: '키 반' });
  const ks = await join(kc.code, '키 반 학생', { from: ip() });
  const SK = `sk-ant-api03-${run}-mallang-test-${'k'.repeat(24)}AB12`; // 가짜 키(가짜 Claude만 받는다)
  const SK2 = `sk-ant-api03-${run}-second-key-${'q'.repeat(24)}CD34`;
  const WRONG = `sk-ant-bad-${run}-${'w'.repeat(24)}`; // 가짜 Claude가 401로 답하는 키
  const keyState = (hint, bad = false, low = false) => ({ hint, added: kst(), bad, low });
  const mid = (k) => k.slice(7, -4); // 키에서 앞(sk-ant-)과 뒤 4글자를 뺀 가운데. 화면에 보여 주는 hint에는 없다
  const containers = ['api', 'rest', 'db'].map((s) => DB.replace(/-db$/, `-${s}`));
  const noLeak = (where) => {
    for (const c of containers) {
      const r = spawnSync('docker', ['logs', c], { maxBuffer: 1 << 28 });
      const out = String(r.stdout) + String(r.stderr);
      assert.ok(r.status === 0 && ![SK, SK2, WRONG].some((k) => out.includes(k)), `${where}: 키 원문이 ${c} 로그에 남았어요`);
    }
  };

  await fake.reset();
  for (const bad of ['', 'nope', 'sk-ant-짧은키', `sk-ant-띄어 쓴 키-${'x'.repeat(20)}`, `sk-proj-${'x'.repeat(40)}`, 'sk-ant-' + 'x'.repeat(251), 42, null]) {
    const r = await saveKey(kt.token, bad);
    assert.deepEqual([r.status, r.body], [400, { code: 'KEY_FORMAT' }], String(bad).slice(0, 30));
  }
  for (const kind of [`sk-ant-admin01-${'a'.repeat(40)}`, `sk-ant-oat01-${'o'.repeat(40)}`]) {
    assert.deepEqual((await saveKey(kt.token, kind)).body, { code: 'KEY_KIND' }); // 관리자 키·로그인 토큰은 받지 않는다
  }
  assert.equal((await fake.calls()).length, 0); // 모양이 틀리면 Anthropic에 묻지도 않는다
  assert.deepEqual([(await saveKey(ks.token, SK)).status, (await saveKey('t_nope', SK)).body], [401, { code: 'AUTH' }]); // 학생·모르는 토큰은 못 넣는다
  const wrong = await saveKey(kt.token, WRONG);
  assert.deepEqual([wrong.status, wrong.body], [400, { code: 'KEY_WRONG' }]);
  const asked = await fake.calls();
  assert.deepEqual(asked.map((c) => [c.path, sentKey(c)]), [['/v1/models', WRONG]]); // 요금이 나가지 않는 모델 목록으로만 확인한다
  assert.equal(sql(`select count(*) from public.teacher_keys where teacher_id = '${kId}'`), '0'); // 틀린 키는 저장하지 않는다
  step('키 넣기: 모양이 틀리면 KEY_FORMAT(묻지 않음), 학생·모르는 토큰 AUTH, Anthropic이 안 받는 키는 KEY_WRONG(저장 안 함)');

  await fake.reset();
  const saved = await saveKey(kt.token, `  ${SK}\n`);
  assert.deepEqual([saved.status, saved.body], [200, { ai: keyState('sk-ant-…AB12') }]);
  assert.equal(sentKey((await fake.calls())[0]), SK); // 앞뒤 공백은 걷고 확인한다
  const kMe = await ok('teacher_me', { p_token: kt.token });
  assert.deepEqual(kMe.ai, keyState('sk-ant-…AB12'));
  const kSync = await ok('student_sync', { p_token: ks.token });
  assert.deepEqual(kSync.me.ai, { bad: false, low: false }); // 학생 기기는 키가 있는지(와 쓸 수 있는지)만 안다
  const kLogin = await ok('teacher_login', { p_email: `key-${run}@test.mallang`, p_password: PW }, { from: ip() });
  for (const body of [saved.body, kMe, kSync, kLogin]) assert.ok(!JSON.stringify(body).includes(mid(SK)), '응답에 키 원문이 있어요');
  // 원문은 DB에 들어오지 않는다: 우리 표 어디에도 없고, Vault를 풀어도 judge가 잠근 값(v1.…)뿐이다
  const leaks = (secret) => sql(`select coalesce(string_agg(table_schema || '.' || table_name, ','), '') from information_schema.tables
    where table_schema in ('public', 'private') and table_type = 'BASE TABLE'
      and query_to_xml(format('select * from %I.%I', table_schema, table_name), true, false, '')::text like '%${mid(secret)}%'`);
  assert.equal(leaks(SK), '');
  assert.equal(sql(`select count(*) from vault.secrets where secret like '%${mid(SK)}%' or name like '%${mid(SK)}%' or description like '%${mid(SK)}%'`), '0');
  const opened = sql(`select s.name || ' ' || s.decrypted_secret from vault.decrypted_secrets s join public.teacher_keys k on k.secret_id = s.id where k.teacher_id = '${kId}'`);
  assert.match(opened, new RegExp(`^mallang_teacher_${kId} v1\\.[A-Za-z0-9+/]+=*$`));
  assert.ok(!opened.includes(mid(SK)));
  // DB가 디스크에 쓰는 기록(WAL)에도 원문이 없다(같은 때 넣은 선생님 이메일은 WAL에서 찾아지는 것으로 검사가 제대로 도는지 본다)
  const inWal = (s) => String(spawnSync('docker', ['exec', DB, 'sh', '-c', `grep -rlF '${s}' "$PGDATA/pg_wal"`]).stdout).trim();
  assert.ok(inWal(`key-${run}@test.mallang`), 'WAL을 읽지 못했어요');
  assert.equal(inWal(mid(SK)), '', 'WAL에 키 원문이 있어요');
  step('키 넣기: 확인한 키만 잠가서 Vault에 저장, 화면에는 앞뒤 몇 글자와 넣은 날만, 원문은 표·Vault·WAL·응답 어디에도 없음');

  // 키를 꺼내는 함수는 서버 키(service_role, Edge Function만 가짐)로만 부를 수 있다
  // 로그인한 사용자 역할(authenticated JWT)까지 본다. 우리 토큰(t_·s_)을 Bearer로 실으면 JWT가 아니라서 권한을 보기도 전에 401이다.
  const who = [['공개 키', { apikey: KEY }], ['로그인 사용자 JWT', { apikey: KEY, authorization: `Bearer ${AUTH_JWT}` }],
    ['선생님 토큰', { apikey: KEY, authorization: `Bearer ${kt.token}` }], ['학생 토큰', { apikey: KEY, authorization: `Bearer ${ks.token}` }]];
  const fakeSealed = 'v1.' + Buffer.alloc(80, 7).toString('base64');
  for (const [fn, args] of [['judge_key', { p_teacher: kId }], ['judge_key_mark', { p_teacher: kId, p_secret: kId, p_state: 'ok' }],
    ['ai_key_try', { p_token: kt.token, p_from: '10.0.0.1' }], ['ai_key_save', { p_token: kt.token, p_key: fakeSealed, p_hint: 'sk-ant-…QQQQ' }]]) {
    for (const [name, headers] of who) {
      for (const method of ['POST', 'GET']) {
        const res = await fetch(`${BASE}/rest/v1/rpc/${fn}${method === 'GET' ? '?' + new URLSearchParams(args) : ''}`,
          { method, headers: { ...headers, 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(args) });
        const text = await res.text();
        // 404(이름·인자가 안 맞음)는 권한을 확인하지 못한 것이라 받지 않는다
        assert.ok([401, 403].includes(res.status) && !text.includes(mid(SK)) && !text.includes('v1.'), `${fn}을 ${name}(${method})으로 부를 수 있어요(${res.status} ${text.slice(0, 80)})`);
      }
    }
  }
  const sealed = (await call('judge_key', { p_teacher: kId }, { key: SERVICE })).body.key;
  assert.ok(sealed.startsWith('v1.') && !sealed.includes(mid(SK))); // 서버 키로 꺼내도 잠긴 값이다(여는 비밀값은 judge에만 있다)
  assert.equal(sql(`select s.decrypted_secret = '${sealed}' and k.hint = 'sk-ant-…AB12' from public.teacher_keys k join vault.decrypted_secrets s on s.id = k.secret_id where k.teacher_id = '${kId}'`), 't'); // 막힌 ai_key_save로 바뀌지 않았다
  await fails('KEY_FORMAT', 'ai_key_save', { p_token: kt.token, p_key: SK, p_hint: 'sk-ant-…AB12' }, { key: SERVICE }); // 잠그지 않은 원문은 서버 키로도 못 넣는다
  step('키를 꺼내는 함수(judge_key)·확인·저장 함수는 공개 키·로그인 JWT·선생님·학생 토큰으로 못 부르고 서버 키로만 된다(꺼내도 잠긴 값)');

  // 판별: 그 반 선생님의 키로 묻는다. 키가 없는 학교는 서버 키(있으면)로
  await fake.reset();
  assert.equal((await judge(ks.token, [t('키 반 학생이 본 글')])).status, 200);
  assert.equal((await judge(kt.token, [t('키 반 선생님이 본 글')])).status, 200);
  assert.equal((await judge(j.token, [t('키 없는 학교 학생이 본 글')])).status, 200);
  assert.deepEqual((await fake.calls()).map(sentKey), [SK, SK, 'fake']);
  step('판별: 학생·선생님 기기 모두 그 선생님의 키로, 키가 없는 학교는 서버 키로');

  // 키 바꾸기: 예전 원문은 Vault에서도 지운다
  const secret1 = sql(`select secret_id from public.teacher_keys where teacher_id = '${kId}'`);
  const changed = await saveKey(kt.token, SK2);
  assert.deepEqual([changed.status, changed.body], [200, { ai: keyState('sk-ant-…CD34') }]);
  assert.equal(sql(`select count(*) from vault.secrets where id = '${secret1}'`), '0');
  assert.equal(sql(`select count(*) from vault.secrets where name = 'mallang_teacher_${kId}'`), '1');
  // Anthropic이 키를 받지 않으면(지웠거나 막힌 키) 그 키를 "맞지 않음"으로 적는다. 관리 화면은 새 키를 달라고 하고, 기기 팝업도 까닭을 안다.
  await fake.reset();
  const revoked = await judge(ks.token, [t('[badkey] 선생님 키가 지워진 뒤의 글')]);
  assert.deepEqual([revoked.status, revoked.body], [503, { code: 'NO_KEY', detail: 'bad_key' }]);
  assert.deepEqual((await fake.calls()).map(sentKey), [SK2]);
  assert.deepEqual((await ok('teacher_me', { p_token: kt.token })).ai, keyState('sk-ant-…CD34', true));
  assert.deepEqual((await ok('student_sync', { p_token: ks.token })).me.ai, { bad: true, low: false });
  await fake.reset();
  assert.equal((await judge(ks.token, [t('맞지 않는 키 다음의 글')])).status, 200); // 맞지 않는 키는 다시 쓰지 않고, 서버 키가 있으면 그걸로
  assert.deepEqual((await fake.calls()).map(sentKey), ['fake']);
  noLeak('키를 넣고 바꾸고 쓴 뒤');
  step('키 바꾸기(예전 원문도 지움), Anthropic 401 → 그 키는 맞지 않음(관리 화면·팝업이 앎), 다음부터 그 키는 쓰지 않음');

  // 진짜 서버처럼 서버 키가 없을 때: 선생님 키가 있는 반만 AI가 돈다
  await restart('nokey');
  try {
    await fake.reset();
    const stale = await judge(ks.token, [t('서버 키도 없고 선생님 키도 맞지 않을 때')]);
    assert.deepEqual([stale.status, stale.body], [503, { code: 'NO_KEY', detail: 'bad_key' }]);
    const staleMix = await judge(ks.token, [t('꺼져 진짜'), t('서버 키도 없고 선생님 키도 맞지 않을 때 2')]);
    assert.deepEqual([staleMix.status, staleMix.body], [200, { results: [gone, null], no_key: true, detail: 'bad_key' }]); // 저장된 판정은 준다
    assert.equal((await fake.calls()).length, 0); // 맞지 않는 키로 또 묻지 않는다
    const secret2 = sql(`select secret_id from public.teacher_keys where teacher_id = '${kId}'`);
    assert.deepEqual((await saveKey(kt.token, SK)).body, { ai: keyState('sk-ant-…AB12') }); // 새 키를 넣으면 "맞지 않음"도 풀린다
    assert.deepEqual((await ok('student_sync', { p_token: ks.token })).me.ai, { bad: false, low: false });
    await fake.reset();
    assert.equal((await judge(ks.token, [t('키를 다시 넣은 뒤 학생 글')])).status, 200);
    assert.equal((await judge(kt.token, [t('키를 다시 넣은 뒤 선생님 글')])).status, 200);
    assert.deepEqual((await fake.calls()).map(sentKey), [SK, SK]);
    const noKeyAnywhere = await judge(j.token, [t('키가 아무 데도 없는 학교의 글')]);
    assert.deepEqual([noKeyAnywhere.status, noKeyAnywhere.body], [503, { code: 'NO_KEY' }]); // 키가 없는 학교는 사전만으로
    // 예전 키에 늦게 온 "맞지 않음"은 새 키를 건드리지 않는다
    await ok('judge_key_mark', { p_teacher: kId, p_secret: secret2, p_state: 'bad' }, { key: SERVICE });
    assert.equal((await ok('teacher_me', { p_token: kt.token })).ai.bad, false);
    // 크레딧이 떨어진 키: 키는 맞으니 저장되고, 글을 물으면 Anthropic이 400으로 답한다
    const LOW = `sk-ant-low-${run}-${'l'.repeat(24)}LOW1`;
    const kl = await signup('low');
    const kls = await join((await ok('class_create', { p_token: kl.token, p_name: '크레딧 반' })).code, '크레딧 반 학생', { from: ip() });
    assert.deepEqual((await saveKey(kl.token, LOW)).body, { ai: keyState('sk-ant-…LOW1') });
    await fake.reset();
    const broke = await judge(kls.token, [t('크레딧이 떨어진 반의 글')]);
    assert.deepEqual([broke.status, broke.body], [503, { code: 'NO_KEY', detail: 'no_credit' }]);
    const brokeMix = await judge(kls.token, [t('꺼져 진짜'), t('크레딧이 떨어진 반의 글 2')]);
    assert.deepEqual([brokeMix.status, brokeMix.body], [200, { results: [gone, null], no_key: true, detail: 'no_credit' }]);
    assert.deepEqual((await fake.calls()).map(sentKey), [LOW, LOW]); // 맞지 않는 키와 달리 계속 물어본다(충전하면 바로 돈다)
    assert.deepEqual((await ok('teacher_me', { p_token: kl.token })).ai, keyState('sk-ant-…LOW1', false, true));
    assert.deepEqual((await ok('student_sync', { p_token: kls.token })).me.ai, { bad: false, low: true });
    // 충전한 뒤 다시 되면 "크레딧 없음"을 푼다(맞는 키에 low를 적어 두고 확인한다)
    sql(`update public.teacher_keys set low_at = now() where teacher_id = '${kId}'`);
    assert.equal((await judge(ks.token, [t('충전한 뒤의 글')])).status, 200);
    assert.equal((await ok('teacher_me', { p_token: kt.token })).ai.low, false);
    await ok('teacher_delete', { p_token: kl.token, p_password: PW });
    noLeak('서버 키 없이 키를 다시 넣은 뒤');
  } finally {
    await restart('fake');
  }
  step('서버 키가 없으면: 선생님 키가 있는 반만 AI, 없는 학교는 NO_KEY, 새 키를 넣으면 맞지 않음이 풀림, 크레딧이 떨어지면 no_credit(충전하면 풀림)');

  // 키 확인 횟수: 선생님마다 한 시간 10번(맞든 틀리든), 요청이 온 곳마다 30번, 서비스 전체 300번. 한 시간이 지난 건 세지 않는다.
  sql(`delete from public.throttle where key = 'aikey:${kId}';
       insert into public.throttle (key, bucket, n) values ('aikey:${kId}', private.bucket() - interval '2 hours', 50), ('aikey:${kId}', private.bucket() - interval '30 minutes', 9)`);
  assert.equal((await saveKey(kt.token, WRONG)).body.code, 'KEY_WRONG');
  const tooMany = await saveKey(kt.token, SK2);
  assert.deepEqual([tooMany.status, tooMany.body], [429, { code: 'KEY_SLOW' }]);
  assert.equal((await ok('teacher_me', { p_token: kt.token })).ai.hint, 'sk-ant-…AB12'); // 막혔을 때는 있던 키 그대로
  assert.equal((await saveKey(kt.token, 'nope')).body.code, 'KEY_FORMAT'); // 모양 확인은 묻지 않으니 막히지 않는다
  const kt2 = await signup('key2');
  assert.equal((await saveKey(kt2.token, SK2)).status, 200); // 다른 선생님은 그대로
  const busyNet = ip();
  fill('aikey-ip', busyNet, 30);
  assert.deepEqual((await saveKey(kt2.token, SK2, busyNet)).body, { code: 'KEY_SLOW' }); // 한 곳에서 여러 계정으로 돌려 봐도 막힌다
  assert.equal((await saveKey(kt2.token, SK2)).status, 200);
  sql(`insert into public.throttle as t (key, bucket, n) values ('aikey-all', private.bucket(), 300) on conflict (key, bucket) do update set n = t.n + 300`);
  try {
    assert.deepEqual((await saveKey(kt2.token, SK2)).body, { code: 'KEY_SLOW' }); // 서비스 전체 한도
  } finally {
    sql(`update public.throttle set n = n - 300 where key = 'aikey-all' and bucket = private.bucket()`);
  }
  // 동시에 몰려도 한도(10번)를 넘지 않는다
  const kt3 = await signup('key3');
  const rushKey = await Promise.all(Array.from({ length: 30 }, () => call('ai_key_try', { p_token: kt3.token, p_from: ip() }, { key: SERVICE })));
  assert.deepEqual([rushKey.filter((r) => r.status === 200).length, rushKey.filter((r) => r.body?.message === 'KEY_SLOW').length], [10, 20]);
  step('키 확인은 선생님마다 한 시간 10번 · 요청이 온 곳마다 30번 · 서비스 전체 300번(KEY_SLOW), 동시에 몰려도 그대로');

  // 잠근 값은 그 선생님에게 묶여 있다: DB 안에서 다른 선생님 자리로 옮기면 열리지 않고 "맞지 않음"이 된다
  sql(`select vault.update_secret((select secret_id from public.teacher_keys k join public.teachers t on t.id = k.teacher_id where t.email = 'key2-${run}@test.mallang'),
       (select s.decrypted_secret from vault.decrypted_secrets s join public.teacher_keys k on k.secret_id = s.id where k.teacher_id = '${kId}'))`);
  await fake.reset();
  assert.equal((await judge(kt2.token, [t('옮겨 붙인 키로 묻는 글')])).status, 200); // 서버 키로 돈다
  assert.deepEqual((await fake.calls()).map(sentKey), ['fake']);
  assert.equal((await ok('teacher_me', { p_token: kt2.token })).ai.bad, true);
  step('잠근 키는 그 선생님에게만 열림(다른 줄로 옮기면 맞지 않음)');

  // 키 지우기 · 계정 지우기: Vault 값도 같이 지운다
  const secret3 = sql(`select secret_id from public.teacher_keys where teacher_id = '${kId}'`);
  await fails('AUTH', 'ai_key_delete', { p_token: ks.token }); // 학생은 못 지운다
  assert.equal(await ok('ai_key_delete', { p_token: kt.token }), null);
  assert.equal((await ok('teacher_me', { p_token: kt.token })).ai, null);
  assert.equal((await ok('student_sync', { p_token: ks.token })).me.ai, null);
  assert.equal(sql(`select count(*) from vault.secrets where id = '${secret3}'`), '0');
  await fake.reset();
  assert.equal((await judge(ks.token, [t('키를 지운 뒤의 글')])).status, 200); // 지운 뒤에는 서버 키(있으면)로
  assert.deepEqual((await fake.calls()).map(sentKey), ['fake']);
  const secret4 = sql(`select k.secret_id from public.teacher_keys k join public.teachers t on t.id = k.teacher_id where t.email = 'key2-${run}@test.mallang'`);
  await ok('teacher_delete', { p_token: kt2.token, p_password: PW });
  assert.equal(sql(`select count(*) from vault.secrets where id = '${secret4}'`), '0');
  noLeak('키를 지운 뒤');
  step('키 지우기·계정 지우기: Vault 값도 지움, 지운 뒤에는 서버 키로');

  console.log('\nserver ok');
} finally {
  // 테스트가 만든 것 치우기(반·학생·기록은 계정과 함께 지워진다)
  sql(`delete from public.throttle where key in (select 'aikey:' || id from public.teachers where email like '%-${run}@test.mallang');
       delete from public.teachers where email like '%-${run}@test.mallang';
       delete from public.throttle where key like '%:10.${net}.%' or key like '%:2001:db8:${net.toString(16)}:%' or key like 'pwall:%';
       update public.settings set ai_daily_cap = 1000000`);
}
