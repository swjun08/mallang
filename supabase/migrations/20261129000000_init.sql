-- 말랑 서버: 선생님 계정, 반, 학생, 반별 하루 숫자, 판정 저장소, 쓴 양.
-- 표는 전부 잠그고(RLS 켜고 정책 없음) 맨 아래에서 연 함수만 밖에서 부를 수 있다.
-- 함수는 표 주인 권한으로 돈다(security definer). 밖에 안 여는 도우미는 private 스키마에 둔다.
-- 무엇이 남는가: 글 전체, 누가 봤는지, 어느 사이트였는지는 남기지 않는다.
--   남는 건 ① 반별 하루 숫자 ② 판정 결과(공격적인 부분과 바꾼 문장)를 글의 지문(sha256)과 함께 30일
--   ③ 한도 확인용으로 기기별 "오늘" 숫자(다음 날 덮어쓴다). 학생이 쓰는 중인 글의 판정은 저장하지 않는다.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public;

-- ── 표 ────────────────────────────────────────────────────

create table public.teachers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  school text not null,
  pw_hash text not null,
  recovery_hash bytea not null,
  level_lock smallint check (level_lock between 1 and 3),   -- null이면 학생이 고른다
  allow_pause boolean not null default false,
  school_hours_only boolean not null default false,          -- 켜면 평일 8~17시(한국 시간)에 본 것만 센다
  blocklist text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table public.sessions (
  token_hash bytea primary key,               -- 토큰은 지문으로만 둔다
  teacher_id uuid not null references public.teachers on delete cascade,
  expires_at timestamptz not null
);
create index on public.sessions (teacher_id);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers on delete cascade,
  name text not null,
  code text not null unique,
  created_at timestamptz not null default now(),
  unique (teacher_id, name)
);

-- 학생 기기 하나가 한 줄. day·ai_texts·seen·sync는 "오늘" 한도를 확인하려고만 두고, 날이 바뀌면 0부터 다시 쓴다.
create table public.members (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes on delete cascade,
  name text not null,
  token_hash bytea not null unique,
  created_at timestamptz not null default now(),
  last_seen date,                             -- 들어오기만 하고 한 번도 안 쓴 기기는 null
  day date,
  ai_texts int not null default 0,            -- 오늘 AI에 새로 물어본 글 수
  seen int not null default 0,                -- 오늘 반 숫자에 센 글 수
  sync jsonb not null default '{}'            -- 오늘 기기가 알려 준 숫자(칸별 합)
);
create index on public.members (class_id);

-- 반마다 하루에 한 줄. 누가 봤는지, 무슨 글이었는지는 없다.
-- 숫자 칸은 bigint: 큰 수가 계속 들어와도 넘치지 않게.
create table public.class_daily (
  class_id uuid not null references public.classes on delete cascade,
  day date not null,
  seen bigint not null default 0,              -- 서버가 센다(AI 판정을 받은 글)
  attack bigint not null default 0,            -- 서버가 센다(그중 2단계 이상)
  softened bigint not null default 0,          -- 아래는 기기가 알려 준다
  hidden bigint not null default 0,
  coach_shown bigint not null default 0,
  coach_fixed bigint not null default 0,
  coach_edited bigint not null default 0,
  coach_kept bigint not null default 0,
  blocked bigint not null default 0,
  flagged bigint not null default 0,
  ai_texts bigint not null default 0,          -- 오늘 AI에 새로 물어본 글 수(반 한도)
  users int not null default 0,                -- 그날 이 반에서 말랑을 쓴 학생 기기 수(기기마다 하루 한 번). 누구인지는 없다
  primary key (class_id, day)
);

-- 학교(선생님 계정)의 하루 사용량. 반을 지웠다 다시 만들어도 남는다.
create table public.school_daily (
  teacher_id uuid not null references public.teachers on delete cascade,
  day date not null,
  ai_texts bigint not null default 0,          -- 학교 전체(모든 반 + 선생님 기기)
  own_texts bigint not null default 0,         -- 그중 선생님 기기
  primary key (teacher_id, day)
);

-- 서비스 전체가 하루에 새로 물어본 글 수. 가입이 열려 있어서, 비용을 실제로 막는 건 이 한 줄이다.
create table public.ai_daily (
  day date primary key,
  texts bigint not null default 0
);

create table public.settings (
  id boolean primary key default true check (id),   -- 늘 한 줄
  ai_daily_cap bigint not null default 1000000       -- 서비스 전체 하루 한도(새로 물어보는 글 수)
);
insert into public.settings default values;

-- 같은 글을 모두에게 똑같이 보여 주려고 판정을 글의 지문과 함께 둔다.
-- result가 null인 줄은 "지금 누가 물어보는 중"이라는 표시다(같은 글을 동시에 여러 번 묻지 않게).
create table public.judge_cache (
  hash text primary key,
  result jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days'
);
create index on public.judge_cache (expires_at);

-- 10분 동안 틀린 횟수(로그인·반 코드·복구 코드·비밀번호)와 가입 횟수
create table public.throttle (
  key text not null,
  bucket timestamptz not null,
  n int not null default 0,
  primary key (key, bucket)
);

alter table public.teachers enable row level security;
alter table public.sessions enable row level security;
alter table public.classes enable row level security;
alter table public.members enable row level security;
alter table public.class_daily enable row level security;
alter table public.school_daily enable row level security;
alter table public.ai_daily enable row level security;
alter table public.settings enable row level security;
alter table public.judge_cache enable row level security;
alter table public.throttle enable row level security;
revoke all on table public.teachers, public.sessions, public.classes, public.members, public.class_daily,
  public.school_daily, public.ai_daily, public.settings, public.judge_cache, public.throttle from anon, authenticated;

-- ── 도우미(private) ───────────────────────────────────────

-- 날짜와 달은 한국 시간으로 끊는다.
create function private.today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Seoul')::date
$$;

-- "학교 시간": 평일 8시~17시(한국 시간)
create function private.school_time() returns boolean
language sql stable set search_path = '' as $$
  select extract(isodow from now() at time zone 'Asia/Seoul') between 1 and 5
     and extract(hour from now() at time zone 'Asia/Seoul') between 8 and 16
$$;

create function private.hash(p text) returns bytea
language sql immutable set search_path = '' as $$
  select sha256(convert_to(coalesce(p, ''), 'UTF8'))
$$;

create function private.new_token(p_prefix text) returns text
language sql volatile set search_path = '' as $$
  select p_prefix || translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_')
$$;

-- 헷갈리는 글자(I·L·O·0·1)를 뺀 31글자에서 뽑는다. 반 코드와 복구 코드가 같이 쓴다.
create function private.random_chars(p_len int) returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', get_byte(r.b, i) % 31 + 1, 1), '' order by i)
  from (select extensions.gen_random_bytes(p_len) as b) r, generate_series(0, p_len - 1) as i
$$;

create function private.new_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  c text;
begin
  loop
    c := private.random_chars(6);
    exit when not exists (select 1 from public.classes where code = c);
  end loop;
  return c;
end $$;

create function private.show_recovery(p text) returns text
language sql immutable set search_path = '' as $$
  select substr(p, 1, 4) || '-' || substr(p, 5, 4) || '-' || substr(p, 9, 4)
$$;

-- 요청이 온 곳. Supabase 앞단(Cloudflare)이 넣는 주소를 먼저 믿고, 없으면 x-forwarded-for의 첫 칸을 쓴다.
-- IPv6는 앞 64비트로 묶는다: 한 기기가 뒤 64비트를 마음대로 바꿔 가며 횟수 제한을 피하지 못하게.
create function private.client() returns text
language sql stable set search_path = '' as $$
  select case when not pg_input_is_valid(c.ip, 'inet') then c.ip
              when family(c.ip::inet) = 6 then host(network(set_masklen(c.ip::inet, 64)))
              else c.ip end
  from (select coalesce(
      nullif(r.h ->> 'cf-connecting-ip', ''),
      nullif(btrim(split_part(r.h ->> 'x-forwarded-for', ',', 1)), ''),
      'unknown') as ip
    from (select nullif(current_setting('request.headers', true), '')::json as h) r) c
$$;

create function private.bucket() returns timestamptz
language sql stable set search_path = '' as $$
  select date_bin(interval '10 minutes', now(), timestamptz '2000-01-01 00:00:00+00')
$$;

-- p_shared가 false면 "이 주소에서" 센 횟수, true면 주소와 상관없이 센 횟수를 본다.
-- GET으로 부르면 PostgREST가 읽기 전용으로 돌려서 틀린 횟수를 남길 수 없다. 셀 수 없는 요청은 받지 않는다.
create function private.throttled(p_key text, p_limit int, p_shared boolean default false) returns boolean
language sql stable set search_path = '' as $$
  select current_setting('transaction_read_only')::boolean
      or coalesce((select t.n >= p_limit from public.throttle t
                   where t.key = p_key || case when p_shared then '' else ':' || private.client() end
                     and t.bucket = private.bucket()), false)
$$;

create function private.strike(p_key text, p_shared boolean default false) returns void
language plpgsql volatile set search_path = '' as $$
begin
  insert into public.throttle as t (key, bucket, n)
  values (p_key || case when p_shared then '' else ':' || private.client() end, private.bucket(), 1)
  on conflict (key, bucket) do update set n = t.n + 1;
  delete from public.throttle where bucket < now() - interval '1 day';
end $$;

-- 틀린 횟수처럼 "실패했지만 남겨야 하는 기록"이 있을 때 쓴다.
-- raise exception은 그 기록까지 되돌리므로, 예외 없이 HTTP 400과 {"message": 코드}를 돌려준다.
create function private.fail(p_code text) returns jsonb
language plpgsql volatile set search_path = '' as $$
begin
  perform set_config('response.status', '400', true);
  return jsonb_build_object('message', p_code);
end $$;

create function private.clean(p text, p_max int) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
begin
  if v = '' or char_length(v) > p_max then
    raise exception 'NAME_REQUIRED';
  end if;
  return v;
end $$;

create function private.check_password(p text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or char_length(p) < 8 or char_length(p) > 72 then
    raise exception 'WEAK_PASSWORD';
  end if;
end $$;

create function private.teacher(p_token text) returns uuid
language plpgsql stable set search_path = '' as $$
declare
  v uuid;
begin
  select s.teacher_id into v from public.sessions s
  where s.token_hash = private.hash(p_token) and s.expires_at > now();
  if v is null then
    raise exception 'AUTH';
  end if;
  return v;
end $$;

create function private.member(p_token text) returns public.members
language plpgsql stable set search_path = '' as $$
declare
  m public.members;
begin
  select * into m from public.members where token_hash = private.hash(p_token);
  if m.id is null then
    raise exception 'AUTH';
  end if;
  return m;
end $$;

-- 기기 줄을 잠그고 "오늘" 숫자로 맞춘 뒤 돌려준다(날이 바뀌었으면 0부터). 쓴 날짜도 여기서 남긴다.
-- 그 기기가 오늘 처음 쓴 거면 반의 오늘 줄에 "쓴 기기 수"를 하나 더한다(반 숫자를 보여 줘도 되는지 가리는 데 쓴다).
-- 잠그는 순서는 늘 class_daily 다음이다(동기화와 판별이 서로 기다리다 멈추지 않게). 부르는 쪽이 반의 오늘 줄을 먼저 잠근다.
create function private.lock_member(p_id uuid) returns public.members
language plpgsql volatile set search_path = '' as $$
declare
  m public.members;
begin
  select * into m from public.members where id = p_id for update;
  if m.day is distinct from private.today() then
    update public.members set ai_texts = 0, seen = 0, sync = '{}', day = private.today(), last_seen = private.today()
    where id = p_id returning * into m;
    update public.class_daily set users = users + 1 where class_id = m.class_id and day = private.today();
  end if;
  return m;
end $$;

-- 반의 오늘 줄을 만들고 잠근다.
create function private.lock_class_day(p_class uuid) returns public.class_daily
language plpgsql volatile set search_path = '' as $$
declare
  d public.class_daily;
begin
  insert into public.class_daily (class_id, day) values (p_class, private.today()) on conflict do nothing;
  select * into d from public.class_daily where class_id = p_class and day = private.today() for update;
  return d;
end $$;

create function private.my_class(p_teacher uuid, p_class uuid) returns public.classes
language plpgsql stable set search_path = '' as $$
declare
  c public.classes;
begin
  select * into c from public.classes where id = p_class and teacher_id = p_teacher;
  if c.id is null then
    raise exception 'NOT_FOUND';
  end if;
  return c;
end $$;

create function private.new_session(p_teacher uuid) returns text
language plpgsql volatile set search_path = '' as $$
declare
  v text := private.new_token('t_');
begin
  delete from public.sessions where teacher_id = p_teacher and expires_at <= now();
  insert into public.sessions (token_hash, teacher_id, expires_at)
  values (private.hash(v), p_teacher, now() + interval '60 days');
  return v;
end $$;

-- 맞으면 null, 틀리면 코드.
-- 잠그는 건 "이 계정을 이 주소에서 다섯 번 틀린 쪽"뿐이다: 남이 일부러 틀려서 선생님을 못 들어오게 할 수 없다.
-- 주소를 바꿔 가며 찍는 것은 계정 전체로 10분에 50번까지만 받는다(로그인일 때).
--   p_kind 'pw'    로그인. p_who는 이메일의 지문 — 없는 이메일도 똑같이 세서, 잠김으로 가입 여부를 알 수 없게 한다
--   p_kind 'pwtok' 이미 로그인한 기기의 비밀번호 확인. 로그인 쪽 횟수와 섞이지 않는다
create function private.wrong_password(p_kind text, p_who text, p_teacher uuid, p_password text) returns text
language plpgsql volatile set search_path = '' as $$
declare
  k text := p_kind || ':' || p_who;
  ok boolean := false;
begin
  if private.throttled(k, 5) or (p_kind = 'pw' and private.throttled('pwall:' || p_who, 50, true)) then
    return 'LOCKED';
  end if;
  if p_teacher is null then
    -- 없는 이메일도 있는 이메일만큼 시간이 걸리게 해서, 응답 시간으로 가입 여부를 알 수 없게 한다
    perform extensions.crypt(coalesce(p_password, ''), extensions.gen_salt('bf', 10));
  else
    select t.pw_hash = extensions.crypt(coalesce(p_password, ''), t.pw_hash) into ok
    from public.teachers t where t.id = p_teacher;
  end if;
  if ok then
    delete from public.throttle where key = k || ':' || private.client();   -- 맞혔으면 이 주소의 틀린 횟수는 지운다
    return null;
  end if;
  perform private.strike(k);
  if p_kind = 'pw' then
    perform private.strike('pwall:' || p_who, true);
  end if;
  return case when private.throttled(k, 5) then 'LOCKED' else 'BAD_LOGIN' end;
end $$;

create function private.policy_json(t public.teachers) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('blocklist', to_jsonb(t.blocklist), 'level_lock', t.level_lock,
                            'allow_pause', t.allow_pause, 'school_hours_only', t.school_hours_only)
$$;

-- 반 숫자를 보여 주려면 그날(랭킹은 그 달의 어느 하루라도) 말랑을 쓴 학생 기기가 이만큼은 있어야 한다.
-- 한두 명뿐인 반은 "반 숫자"가 곧 그 학생 한 사람의 숫자라서다. (바꾸면 화면 문구의 "5명"도 바꾼다)
create function private.min_users() returns int
language sql immutable set search_path = '' as $$ select 5 $$;

-- 오늘 쓴 기기가 min_users보다 적으면 today는 null이고 small이 true다(0이 아니라 "보여 주지 않음").
create function private.class_json(c public.classes) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'name', c.name, 'code', c.code,
    'members', (select count(*) from public.members m where m.class_id = c.id),
    'users', coalesce(d.users, 0),
    'small', coalesce(d.users, 0) < private.min_users(),
    'today', case when coalesce(d.users, 0) >= private.min_users() then
      jsonb_build_object('seen', d.seen, 'attack', d.attack, 'softened', d.softened, 'hidden', d.hidden,
                         'coach_shown', d.coach_shown, 'coach_fixed', d.coach_fixed,
                         'coach_edited', d.coach_edited, 'blocked', d.blocked, 'flagged', d.flagged) end)
  from (select) x
  left join public.class_daily d on d.class_id = c.id and d.day = private.today()
$$;

create function private.me_teacher(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'role', 'teacher', 'email', t.email, 'name', t.name, 'school', t.school,
    'policy', private.policy_json(t), 'min_users', private.min_users(),
    'classes', coalesce(
      (select jsonb_agg(private.class_json(c) order by c.created_at, c.name)
       from public.classes c where c.teacher_id = t.id), '[]'::jsonb))
  from public.teachers t where t.id = p_id
$$;

create function private.me_student(m public.members) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'role', 'student', 'name', m.name,
    'class', jsonb_build_object('id', c.id, 'name', c.name),
    'school', t.school,
    'policy', private.policy_json(t))
  from public.classes c join public.teachers t on t.id = c.teacher_id
  where c.id = m.class_id
$$;

-- 기기가 알려 준 숫자 한 칸: 숫자가 아니면 0, 한 번에 0~p_max까지만 받는다.
create function private.n(p jsonb, p_key text, p_max int) returns int
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p -> p_key) = 'number'
    then least(greatest(floor((p ->> p_key)::numeric), 0), p_max)::int else 0 end
$$;

-- 반 숫자에 "살펴본 글"을 더한다. 서버가 판정한 글만 여기로 온다(기기가 알려 준 숫자는 받지 않는다).
-- 학교 시간에만 세기로 한 학교는 그 시간에만, 기기 하나는 하루 20,000개까지만 센다.
-- class_daily 줄을 먼저 잠근 뒤에 부른다.
create function private.count_seen(p_member uuid, p_class uuid, p_teacher uuid, p_seen int, p_attack int) returns void
language plpgsql volatile set search_path = '' as $$
declare
  m public.members;
  v int;
begin
  if coalesce(p_seen, 0) <= 0 then
    return;
  end if;
  if (select t.school_hours_only from public.teachers t where t.id = p_teacher) and not private.school_time() then
    return;
  end if;
  perform private.lock_class_day(p_class);
  m := private.lock_member(p_member);
  v := least(p_seen, 20000 - m.seen);
  if v <= 0 then
    return;
  end if;
  update public.members set seen = seen + v where id = p_member;
  update public.class_daily set seen = seen + v, attack = attack + least(greatest(coalesce(p_attack, 0), 0), v)
  where class_id = p_class and day = private.today();
end $$;

create function private.min_seen() returns int
language sql immutable set search_path = '' as $$ select 100 $$;

-- 클린 점수 = 살펴본 글 가운데 공격 없는 글의 비율. 글이 min_seen개가 안 되면 점수가 없다(몇 개 안 본 반이 1등 하지 않게).
create function private.score(p_seen bigint, p_attack bigint) returns numeric
language sql immutable set search_path = '' as $$
  select case when p_seen >= private.min_seen()
    then round(100.0 * greatest(p_seen - p_attack, 0) / p_seen, 1) end
$$;

-- 한 학교(선생님)의 반별 한 달 합계와 등수.
-- 점수가 같으면 고쳐 쓴 횟수(바꾸기 + 스스로 고침)가 많은 반이 앞, 그것도 같으면 같은 등수(다음 반은 그만큼 건너뛴다).
-- small: 그 달에 쓴 기기가 하루도 min_users에 닿지 않은 반. 숫자를 모두 null로 내보내고 등수·학교 합계에서도 뺀다
--        (학교 합계에서 다른 반을 빼서 거꾸로 알아내지 못하게). 하루 최대로 보는 건, 날마다 더하면 한 학생이 여러 번 세지기 때문이다.
create function private.rank_rows(p_teacher uuid, p_first date)
returns table (class_id uuid, name text, seen bigint, attack bigint, coach_shown bigint, coach_fixed bigint,
               coach_edited bigint, blocked bigint, score numeric, place int, small boolean)
language sql stable set search_path = '' as $$
  with sums as (
    select c.id, c.name, coalesce(max(d.users), 0) < private.min_users() as small,
      coalesce(sum(d.seen), 0)::bigint as seen, coalesce(sum(d.attack), 0)::bigint as attack,
      coalesce(sum(d.coach_shown), 0)::bigint as coach_shown, coalesce(sum(d.coach_fixed), 0)::bigint as coach_fixed,
      coalesce(sum(d.coach_edited), 0)::bigint as coach_edited, coalesce(sum(d.blocked), 0)::bigint as blocked
    from public.classes c
    left join public.class_daily d
      on d.class_id = c.id and d.day >= p_first and d.day < (p_first + interval '1 month')::date
    where c.teacher_id = p_teacher
    group by c.id
  ), scored as (
    select s.*, case when not s.small then private.score(s.seen, s.attack) end as score from sums s
  )
  select s.id, s.name,
    case when not s.small then s.seen end, case when not s.small then s.attack end,
    case when not s.small then s.coach_shown end, case when not s.small then s.coach_fixed end,
    case when not s.small then s.coach_edited end, case when not s.small then s.blocked end,
    s.score,
    case when s.score is not null
      then (rank() over (order by s.score desc nulls last, s.coach_fixed + s.coach_edited desc))::int end,
    s.small
  from scored s
$$;

-- 학생 팝업에 보여 줄 이번 달 우리 반. of는 등수가 매겨진 반의 수다.
create function private.my_rank(p_class uuid) returns jsonb
language sql stable set search_path = '' as $$
  with me as (
    select c.id, c.teacher_id, date_trunc('month', private.today())::date as first
    from public.classes c where c.id = p_class
  ), cur as (
    select r.* from me, lateral private.rank_rows(me.teacher_id, me.first) r
  ), prev as (
    select r.* from me, lateral private.rank_rows(me.teacher_id, (me.first - interval '1 month')::date) r
  )
  select jsonb_build_object(
    'month', to_char(me.first, 'YYYY-MM'),
    'score', c.score,
    'prev_score', (select p.score from prev p where p.class_id = me.id),
    'place', c.place,
    'of', (select count(*) from cur x where x.place is not null),
    'seen', c.seen, 'min_seen', private.min_seen(),
    'small', c.small, 'min_users', private.min_users())
  from me join cur c on c.class_id = me.id
$$;

-- 기한이 지난 것 치우기: 30일 지난 판정과 버려진 "묻는 중" 표시, 지난 횟수 기록, 오래된 사용량.
-- 판별 요청이 올 때마다 판정 쪽은 따로 치우고(judge_end), 아무도 안 쓰는 동안은 하루 한 번 이 함수가 돈다(맨 아래 cron).
create function private.purge() returns void
language sql volatile set search_path = '' as $$
  delete from public.judge_cache where expires_at <= now();
  delete from public.throttle where bucket < now() - interval '1 day';
  delete from public.school_daily where day < private.today() - 40;
  delete from public.ai_daily where day < private.today() - 40;
$$;

-- ── 선생님 계정 ───────────────────────────────────────────
-- 주소별 한도는 학교 전체가 한 주소(공유기) 뒤에 있어도 버틸 만큼 넉넉히 잡는다. 로그인·복구는 틀린 것만 센다.

create function public.teacher_signup(p_email text, p_password text, p_name text, p_school text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text;
  v_school text;
  v_id uuid;
  v_rec text := private.random_chars(12);
begin
  -- 가입은 확인 없이 열려 있어서 성공한 것도 센다(한 주소에서 10분에 100개까지). 비용은 서비스 전체 한도가 막는다.
  if private.throttled('signup', 100) then
    raise exception 'SLOW_DOWN';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'BAD_EMAIL';
  end if;
  perform private.check_password(p_password);
  v_name := private.clean(p_name, 20);
  v_school := private.clean(p_school, 40);
  perform private.strike('signup');
  begin
    insert into public.teachers (email, name, school, pw_hash, recovery_hash)
    values (v_email, v_name, v_school, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), private.hash(v_rec))
    returning id into v_id;
  exception when unique_violation then
    return private.fail('EMAIL_TAKEN');
  end;
  return jsonb_build_object('token', private.new_session(v_id), 'recovery', private.show_recovery(v_rec),
                            'me', private.me_teacher(v_id));
end $$;

create function public.teacher_login(p_email text, p_password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
  v_code text;
begin
  if private.throttled('login', 300) then
    raise exception 'SLOW_DOWN';
  end if;
  select id into v_id from public.teachers where email = v_email;
  v_code := private.wrong_password('pw', md5(v_email), v_id, p_password);
  if v_code is not null then
    perform private.strike('login');
    return private.fail(v_code);
  end if;
  return jsonb_build_object('token', private.new_session(v_id), 'me', private.me_teacher(v_id));
end $$;

create function public.teacher_reset(p_email text, p_recovery text, p_password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid;
  v_rec text := private.random_chars(12);
begin
  if private.throttled('reset', 30) then
    raise exception 'SLOW_DOWN';
  end if;
  perform private.check_password(p_password);
  select id into v_id from public.teachers
  where email = lower(btrim(coalesce(p_email, '')))
    and recovery_hash = private.hash(upper(regexp_replace(coalesce(p_recovery, ''), '[^A-Za-z0-9]', '', 'g')));
  if v_id is null then
    perform private.strike('reset');
    return private.fail('BAD_RECOVERY');
  end if;
  update public.teachers
  set pw_hash = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), recovery_hash = private.hash(v_rec)
  where id = v_id;
  delete from public.sessions where teacher_id = v_id;
  return jsonb_build_object('token', private.new_session(v_id), 'recovery', private.show_recovery(v_rec),
                            'me', private.me_teacher(v_id));
end $$;

create function public.teacher_me(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := private.teacher(p_token);
begin
  -- 쓰는 동안은 끊기지 않게, 남은 기간이 절반 아래로 내려가면 다시 60일로 늘린다
  update public.sessions set expires_at = now() + interval '60 days'
  where token_hash = private.hash(p_token) and expires_at < now() + interval '30 days';
  return private.me_teacher(v_id);
end $$;

create function public.teacher_update(p_token text, p_name text, p_school text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := private.teacher(p_token);
begin
  update public.teachers set name = private.clean(p_name, 20), school = private.clean(p_school, 40) where id = v_id;
  return private.me_teacher(v_id);
end $$;

create function public.teacher_password(p_token text, p_old text, p_new text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := private.teacher(p_token);
  v_code text;
begin
  perform private.check_password(p_new);
  v_code := private.wrong_password('pwtok', v_id::text, v_id, p_old);
  if v_code is not null then
    return private.fail(v_code);
  end if;
  update public.teachers set pw_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)) where id = v_id;
  delete from public.sessions where teacher_id = v_id and token_hash <> private.hash(p_token);
  return null;
end $$;

create function public.teacher_logout(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.sessions where token_hash = private.hash(p_token);
  return null;
end $$;

-- 계정 지우기: 반·학생·기록까지 함께 사라진다.
create function public.teacher_delete(p_token text, p_password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := private.teacher(p_token);
  v_code text := private.wrong_password('pwtok', v_id::text, v_id, p_password);
begin
  if v_code is not null then
    return private.fail(v_code);
  end if;
  delete from public.teachers where id = v_id;
  return null;
end $$;

-- ── 반과 학생 관리 ────────────────────────────────────────

create function public.class_create(p_token text, p_name text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := private.teacher(p_token);
  v_name text := private.clean(p_name, 30);
  c public.classes;
begin
  if (select count(*) from public.classes where teacher_id = v_id) >= 60 then
    raise exception 'LIMIT';
  end if;
  if exists (select 1 from public.classes where teacher_id = v_id and name = v_name) then
    raise exception 'NAME_TAKEN';
  end if;
  insert into public.classes (teacher_id, name, code) values (v_id, v_name, private.new_code()) returning * into c;
  return private.class_json(c);
end $$;

create function public.class_rename(p_token text, p_class uuid, p_name text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := private.teacher(p_token);
  v_name text := private.clean(p_name, 30);
  c public.classes := private.my_class(v_id, p_class);
begin
  if exists (select 1 from public.classes where teacher_id = v_id and name = v_name and id <> c.id) then
    raise exception 'NAME_TAKEN';
  end if;
  update public.classes set name = v_name where id = c.id returning * into c;
  return private.class_json(c);
end $$;

create function public.class_new_code(p_token text, p_class uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.classes := private.my_class(private.teacher(p_token), p_class);
begin
  update public.classes set code = private.new_code() where id = c.id returning * into c;
  return private.class_json(c);
end $$;

create function public.class_delete(p_token text, p_class uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.classes := private.my_class(private.teacher(p_token), p_class);
begin
  delete from public.classes where id = c.id;
  return null;
end $$;

create function public.member_list(p_token text, p_class uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.classes := private.my_class(private.teacher(p_token), p_class);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'name', m.name,
      'joined', (m.created_at at time zone 'Asia/Seoul')::date, 'last_seen', m.last_seen)
      order by m.created_at, m.name)
    from public.members m where m.class_id = c.id), '[]'::jsonb);
end $$;

create function public.member_remove(p_token text, p_member uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := private.teacher(p_token);
begin
  delete from public.members m using public.classes c
  where m.id = p_member and c.id = m.class_id and c.teacher_id = v_id;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  return null;
end $$;

create function public.policy_set(p_token text, p_blocklist text[], p_level_lock int, p_allow_pause boolean,
                                  p_school_hours_only boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := private.teacher(p_token);
  v_list text[];
  t public.teachers;
begin
  if p_level_lock is not null and p_level_lock not between 1 and 3 then
    raise exception 'BAD_REQUEST';
  end if;
  -- 빈 줄과 겹치는 줄은 빼고, 적은 순서는 그대로 둔다
  select coalesce(array_agg(s.line order by s.ord), '{}') into v_list
  from (select btrim(u.l) as line, min(u.ord) as ord
        from unnest(coalesce(p_blocklist, '{}')) with ordinality as u(l, ord)
        where btrim(u.l) <> '' group by btrim(u.l)) s;
  if cardinality(v_list) > 500 or exists (select 1 from unnest(v_list) as x(l) where char_length(x.l) > 200) then
    raise exception 'LIMIT';
  end if;
  update public.teachers
  set blocklist = v_list, level_lock = p_level_lock, allow_pause = coalesce(p_allow_pause, false),
      school_hours_only = coalesce(p_school_hours_only, false)
  where id = v_id returning * into t;
  return private.policy_json(t);
end $$;

-- ── 학생 ──────────────────────────────────────────────────

-- 반 코드로 들어온다. 기기가 전에 받은 토큰(p_old_token)을 같이 내면 그 자리를 그대로 이어 쓴다(다시 들어와도 줄이 늘지 않게).
-- 반이 60자리로 찼으면 자리 하나를 비운다. 비울 수 있는 자리는 순서대로:
--   ① 들어오기만 하고 한 번도 안 쓴 기기(10분 넘은 것) ② 오늘 안 쓴 기기 — 가장 오래 안 쓴 것부터, 같은 이름이면 먼저
--   ③ 오늘 쓴 기기 가운데 같은 이름의 기기(자기 자신의 예전 자리)
-- 켤 때마다 저장소가 지워지는 컴퓨터실 PC는 예전 토큰을 낼 수 없어 수업마다 새 자리로 들어온다. ②가 있어서
-- 수업이 하루 한 번이면 이름이 매번 달라도 반이 막히지 않는다. 오늘 쓴 자리는 ③ 말고는 건드리지 않는다(지금 쓰는 학생이 밀려나지 않게).
-- 자리를 비워도 반 숫자(class_daily)는 반에 붙어 있어 그대로 남는다.
-- 그런 자리가 없으면 CLASS_FULL.
create function public.student_join(p_code text, p_name text, p_old_token text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'));
  v_name text;
  v_token text := private.new_token('s_');
  c public.classes;
  m public.members;
begin
  -- 틀린 코드만 센다(한 주소에서 10분에 600번). 한 학교가 같은 주소로 한꺼번에 들어와도 막히지 않게.
  if private.throttled('join', 600) then
    raise exception 'SLOW_DOWN';
  end if;
  v_name := private.clean(p_name, 20);
  -- 같은 반에 동시에 들어오는 요청은 한 줄로 세운다(60자리를 넘겨 들어가지 않게)
  select * into c from public.classes where code = v_code for no key update;
  if c.id is null then
    perform private.strike('join');
    return private.fail('BAD_CODE');
  end if;
  if p_old_token is not null then
    select * into m from public.members where token_hash = private.hash(p_old_token);
    if m.class_id = c.id then
      update public.members set name = v_name, token_hash = private.hash(v_token) where id = m.id returning * into m;
      return jsonb_build_object('token', v_token, 'me', private.me_student(m));
    end if;
    delete from public.members where id = m.id;   -- 다른 반에 있던 기기: 예전 자리는 비운다
  end if;
  if (select count(*) from public.members where class_id = c.id) >= 60 then
    delete from public.members where id = (
      select x.id from public.members x
      where x.class_id = c.id
        and ((x.last_seen is null and x.created_at < now() - interval '10 minutes')
          or x.last_seen < private.today()
          or x.name = v_name)
      order by case when x.last_seen is null then 0 when x.last_seen < private.today() then 1 else 2 end,
               x.name = v_name desc, x.last_seen, x.created_at
      limit 1);
    if not found then
      raise exception 'CLASS_FULL';
    end if;
  end if;
  insert into public.members (class_id, name, token_hash) values (c.id, v_name, private.hash(v_token)) returning * into m;
  return jsonb_build_object('token', v_token, 'me', private.me_student(m));
end $$;

-- 기기가 알려 주는 숫자를 반의 오늘 줄에 더한다. 살펴본 글(seen)과 공격적인 글(attack)은 받지 않는다:
-- 그 둘은 서버가 판정하면서 직접 센다(judge). 나머지는 한 번에, 그리고 기기 하나가 하루에 보낼 수 있는 양을 묶는다.
create function public.student_sync(p_token text, p_stats jsonb default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  m public.members := private.member(p_token);
  s jsonb := case when jsonb_typeof(p_stats) = 'object' then p_stats else '{}'::jsonb end;
  d jsonb := '{}';   -- 이번에 더할 양
  k record;
  v int;
begin
  perform private.lock_class_day(m.class_id);
  m := private.lock_member(m.id);
  for k in select * from (values ('softened', 500, 3000), ('hidden', 500, 3000), ('coach_shown', 50, 300),
      ('coach_fixed', 50, 300), ('coach_edited', 50, 300), ('coach_kept', 50, 300),
      ('blocked', 50, 300), ('flagged', 50, 300)) as x(key, per_call, per_day) loop
    v := least(private.n(s, k.key, k.per_call), k.per_day - coalesce((m.sync ->> k.key)::int, 0));
    if v > 0 then
      d := d || jsonb_build_object(k.key, v);
      m.sync := m.sync || jsonb_build_object(k.key, coalesce((m.sync ->> k.key)::int, 0) + v);
    end if;
  end loop;
  if d <> '{}'::jsonb then
    update public.members set sync = m.sync where id = m.id;
    update public.class_daily set
      softened = softened + private.n(d, 'softened', 500), hidden = hidden + private.n(d, 'hidden', 500),
      coach_shown = coach_shown + private.n(d, 'coach_shown', 50), coach_fixed = coach_fixed + private.n(d, 'coach_fixed', 50),
      coach_edited = coach_edited + private.n(d, 'coach_edited', 50), coach_kept = coach_kept + private.n(d, 'coach_kept', 50),
      blocked = blocked + private.n(d, 'blocked', 50), flagged = flagged + private.n(d, 'flagged', 50)
    where class_id = m.class_id and day = private.today();
  end if;
  return jsonb_build_object('me', private.me_student(m), 'rank', private.my_rank(m.class_id));
end $$;

create function public.student_leave(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.members where token_hash = private.hash(p_token);
  return null;
end $$;

-- ── 랭킹 ──────────────────────────────────────────────────

create function public.ranking(p_token text, p_month text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_teacher uuid;
  v_class uuid;   -- 학생 토큰일 때만. 선생님이면 null
  v_first date := date_trunc('month', private.today())::date;
  m public.members;
begin
  if left(coalesce(p_token, ''), 2) = 's_' then
    m := private.member(p_token);
    v_class := m.class_id;
    select c.teacher_id into v_teacher from public.classes c where c.id = m.class_id;
  else
    v_teacher := private.teacher(p_token);
  end if;
  if p_month is not null then
    if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
      raise exception 'BAD_REQUEST';
    end if;
    v_first := to_date(p_month || '-01', 'YYYY-MM-DD');
  end if;
  return (
    with cur as (
      select * from private.rank_rows(v_teacher, v_first)
    ), prev as (
      select * from private.rank_rows(v_teacher, (v_first - interval '1 month')::date)
    )
    select jsonb_build_object(
      'month', to_char(v_first, 'YYYY-MM'),
      -- 기록이 있는 달. 이번 달은 기록이 없어도 고를 수 있게 늘 넣는다.
      'months', (select jsonb_agg(x.mo order by x.mo desc) from (
          select to_char(private.today(), 'YYYY-MM') as mo
          union
          select to_char(d.day, 'YYYY-MM') from public.class_daily d
          join public.classes c on c.id = d.class_id where c.teacher_id = v_teacher) x),
      'min_seen', private.min_seen(), 'min_users', private.min_users(),
      -- 학교 합계는 small이 아닌 반만 더한다(small 반의 숫자는 null이라 sum에서 빠진다)
      'school', (select jsonb_build_object(
          'seen', coalesce(sum(c.seen), 0), 'attack', coalesce(sum(c.attack), 0),
          'score', private.score(coalesce(sum(c.seen), 0)::bigint, coalesce(sum(c.attack), 0)::bigint),
          'prev_score', (select private.score(coalesce(sum(p.seen), 0)::bigint, coalesce(sum(p.attack), 0)::bigint) from prev p))
        from cur c),
      -- 지난달보다 점수가 가장 많이 오른 반(두 달 모두 점수가 있을 때만)
      'improved', (select c.class_id from cur c join prev p on p.class_id = c.class_id
                   where c.score > p.score
                   order by c.score - p.score desc, c.score desc, c.name limit 1),
      -- 학생에게는 3등 안의 반과 자기 반만 준다. 그리고 등수가 가장 낮은 반은 3등 안이어도 뺀다(자기 반이 아니면):
      -- 반이 서너 개뿐인 학교에서도 꼴찌가 어느 반인지 학생 화면에 나오지 않게.
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'class_id', c.class_id, 'name', c.name, 'seen', c.seen, 'attack', c.attack,
          'coach_shown', c.coach_shown, 'coach_fixed', c.coach_fixed, 'coach_edited', c.coach_edited,
          'blocked', c.blocked, 'score', c.score, 'prev_score', p.score, 'place', c.place, 'small', c.small,
          'mine', c.class_id is not distinct from v_class)
          order by c.place nulls last, c.seen desc nulls last, c.name)
        from cur c left join prev p on p.class_id = c.class_id
        where v_class is null or c.class_id = v_class
           or (c.place <= 3 and c.place < (select max(x.place) from cur x))), '[]'::jsonb)));
end $$;

-- ── AI 판별용(Edge Function만 부른다) ─────────────────────
-- 하루에 새로 물어볼 수 있는 글 수(저장된 판정을 다시 쓰는 건 세지 않는다):
--   서비스 전체 settings.ai_daily_cap(기본 1,000,000) · 학교(선생님 계정) 150,000 · 그 안에서 반 하나 60,000,
--   학생 기기 하나 5,000, 선생님 기기 10,000.
-- Claude에 보내기 전에 먼저 잡아 두고(예약), 보내지 않은 만큼만 돌려준다. 보냈는데 실패한 것도 쓴 것으로 센다.

-- 토큰 확인 → 저장된 판정 찾기 → 처음 보는 글에 "묻는 중" 표시 → 쓸 양 예약 → (학생이면) 저장된 판정만큼 반 숫자에 세기.
-- p_draft(학생이 쓰는 중인 글)는 저장된 판정을 보지도 남기지도 않고, 반 숫자에도 세지 않는다.
-- 돌려주는 값: cached 이미 판정된 글 · claimed 이 요청이 Claude에 물어볼 글 · waiting 다른 요청이 묻는 중인 글
--             quota 한도 때문에 못 묻는 글이 있었는지
create function public.judge_begin(p_token text, p_hashes text[], p_draft boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  m public.members;
  v_teacher uuid;
  v_class uuid;
  v_draft boolean := coalesce(p_draft, false);
  v_hashes text[];
  v_cached jsonb := '{}';
  v_claimed text[];
  v_waiting text[] := '{}';
  v_need int;
  v_grant int := 0;
  v_left bigint;
  g bigint;
  s public.school_daily;
  d public.class_daily;
begin
  if left(coalesce(p_token, ''), 2) = 's_' then
    m := private.member(p_token);
    v_class := m.class_id;
    select c.teacher_id into v_teacher from public.classes c where c.id = v_class;
  else
    v_teacher := private.teacher(p_token);
  end if;
  -- 겹치는 지문은 한 번만, 보낸 순서대로
  v_hashes := array(select u.h from unnest(coalesce(p_hashes, '{}')) with ordinality as u(h, ord)
                    group by u.h order by min(u.ord));

  if v_draft then
    v_claimed := v_hashes;
  else
    select coalesce(jsonb_object_agg(j.hash, j.result), '{}') into v_cached from public.judge_cache j
    where j.hash = any (v_hashes) and j.result is not null and j.expires_at > now();
    -- 처음 보는 글과 기한이 지난 줄에 "묻는 중" 표시를 한다. 40초 안에 답이 안 오면 다른 요청이 다시 잡을 수 있다.
    -- 지문 순서로 넣어서, 겹치는 글을 가진 요청끼리 서로 기다리다 멈추지 않게 한다.
    with ins as (
      insert into public.judge_cache as j (hash, result, expires_at)
      select u.h, null, now() + interval '40 seconds' from unnest(v_hashes) as u(h) where not (v_cached ? u.h) order by u.h
      on conflict (hash) do update set result = null, created_at = now(), expires_at = excluded.expires_at
        where j.expires_at <= now()
      returning j.hash)
    select coalesce(array_agg(ins.hash), '{}') into v_claimed from ins;
    v_waiting := array(select u.h from unnest(v_hashes) with ordinality as u(h, ord)
                       where not (v_cached ? u.h) and u.h <> all (v_claimed) order by u.ord);
    v_claimed := array(select u.h from unnest(v_hashes) with ordinality as u(h, ord)
                       where u.h = any (v_claimed) order by u.ord);
  end if;
  v_need := cardinality(v_claimed);

  -- 잠그는 순서는 늘: 판정 줄 → 서비스 전체 → 학교 → 반의 오늘 줄 → 기기
  if v_need > 0 then
    insert into public.ai_daily (day) values (private.today()) on conflict do nothing;
    select a.texts into g from public.ai_daily a where a.day = private.today() for update;
    insert into public.school_daily (teacher_id, day) values (v_teacher, private.today()) on conflict do nothing;
    select * into s from public.school_daily x where x.teacher_id = v_teacher and x.day = private.today() for update;
    v_left := least((select t.ai_daily_cap from public.settings t) - g, 150000 - s.ai_texts);
  end if;
  if v_class is not null then
    d := private.lock_class_day(v_class);
    m := private.lock_member(m.id);
  end if;
  if v_need > 0 then
    v_left := case when v_class is not null then least(v_left, 60000 - d.ai_texts, 5000 - m.ai_texts)
                   else least(v_left, 10000 - s.own_texts) end;
    v_grant := greatest(0, least(v_need, v_left))::int;
    if v_grant > 0 then
      update public.ai_daily set texts = texts + v_grant where day = private.today();
      update public.school_daily set ai_texts = ai_texts + v_grant,
        own_texts = own_texts + case when v_class is null then v_grant else 0 end
      where teacher_id = v_teacher and day = private.today();
      if v_class is not null then
        update public.class_daily set ai_texts = ai_texts + v_grant where class_id = v_class and day = private.today();
        update public.members set ai_texts = ai_texts + v_grant where id = m.id;
      end if;
    end if;
    if v_grant < v_need then
      -- 한도 때문에 못 묻는 글은 표시를 풀어 준다(다른 반이나 내일의 요청이 물을 수 있게)
      if not v_draft then
        delete from public.judge_cache where hash = any (v_claimed[v_grant + 1:]) and result is null;
      end if;
      v_claimed := v_claimed[1:v_grant];
    end if;
  end if;

  if v_class is not null and not v_draft then
    perform private.count_seen(m.id, v_class, v_teacher,
      (select count(*)::int from jsonb_object_keys(v_cached)),
      (select count(*)::int from jsonb_each(v_cached) e where (e.value ->> 'severity')::int >= 2));
  end if;
  return jsonb_build_object('teacher', v_teacher, 'class', v_class, 'member', m.id,
    'cached', v_cached, 'claimed', to_jsonb(v_claimed), 'waiting', to_jsonb(v_waiting), 'quota', v_grant < v_need);
end $$;

-- 다른 요청이 묻는 중이던 글의 판정이 나왔는지 본다.
create function public.judge_wait(p_hashes text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(j.hash, j.result), '{}'::jsonb) from public.judge_cache j
  where j.hash = any (coalesce(p_hashes, '{}')) and j.result is not null and j.expires_at > now()
$$;

-- 판별을 마친 뒤: 새 판정 저장, 못 얻은 글의 "묻는 중" 표시 풀기, 안 쓴 예약 돌려주기, (학생이면) 반 숫자 세기.
--   p_ctx     judge_begin이 준 teacher·class·member
--   p_results 30일 두는 판정 · p_brief 1시간만 두는 판정(Claude가 처리를 거절해서 가린 글)
--   p_drop    Claude에 물었지만 답을 못 얻은 글 · p_refund 예약만 하고 보내지 않은 글 수
--   p_seen·p_attack 이번에 새로 판정을 얻은 글 수와 그중 2단계 이상
-- 한 글에는 판정이 하나만 남는다(먼저 저장한 쪽). 돌려주는 값은 실제로 저장돼 있는 판정이다.
create function public.judge_end(p_ctx jsonb, p_results jsonb, p_brief jsonb, p_drop text[], p_refund int,
                                 p_seen int, p_attack int) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_teacher uuid := (p_ctx ->> 'teacher')::uuid;
  v_class uuid := (p_ctx ->> 'class')::uuid;
  v_member uuid := (p_ctx ->> 'member')::uuid;
  v_all jsonb := coalesce(p_results, '{}'::jsonb) || coalesce(p_brief, '{}'::jsonb);
  v_refund int := greatest(coalesce(p_refund, 0), 0);
begin
  insert into public.judge_cache as j (hash, result, expires_at)
  select e.key, e.value, now() + case when p_brief ? e.key then interval '1 hour' else interval '30 days' end
  from jsonb_each(v_all) e order by e.key
  on conflict (hash) do update set result = excluded.result, created_at = now(), expires_at = excluded.expires_at
    where j.result is null or j.expires_at <= now();
  delete from public.judge_cache where hash = any (coalesce(p_drop, '{}')) and result is null;
  -- 기한이 지난 줄은 요청이 올 때마다 치운다(다른 요청이 잡고 있는 줄은 건너뛴다)
  delete from public.judge_cache where hash in (
    select x.hash from public.judge_cache x where x.expires_at <= now() for update skip locked);

  if v_refund > 0 then
    update public.ai_daily set texts = greatest(texts - v_refund, 0) where day = private.today();
    update public.school_daily set ai_texts = greatest(ai_texts - v_refund, 0),
      own_texts = greatest(own_texts - case when v_class is null then v_refund else 0 end, 0)
    where teacher_id = v_teacher and day = private.today();
    if v_class is not null then
      update public.class_daily set ai_texts = greatest(ai_texts - v_refund, 0) where class_id = v_class and day = private.today();
      update public.members set ai_texts = greatest(ai_texts - v_refund, 0) where id = v_member and day = private.today();
    end if;
  end if;
  if v_member is not null and exists (select 1 from public.members where id = v_member) then
    perform private.count_seen(v_member, v_class, v_teacher, p_seen, p_attack);
  end if;
  return coalesce((select jsonb_object_agg(j.hash, j.result) from public.judge_cache j
                   where j.result is not null and j.hash in (select jsonb_object_keys(v_all))), '{}'::jsonb);
end $$;

-- ── 누가 무엇을 부를 수 있나 ──────────────────────────────
-- Supabase는 public에 만든 함수를 기본으로 모두에게 연다. 전부 닫은 다음 필요한 것만 다시 연다.
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_catalog.pg_proc p
           where p.pronamespace = 'public'::regnamespace loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname in ('judge_begin', 'judge_wait', 'judge_end') then
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to anon, authenticated, service_role', f.sig);
    end if;
  end loop;
end $$;

-- ── 날마다 치우기 ─────────────────────────────────────────
-- 아무도 쓰지 않는 동안(방학)에도 30일이 지켜지게 하루 한 번(한국 시간 새벽 3시 17분) 돌린다.
-- pg_cron이 없는 곳에서는 건너뛴다(판별 요청이 올 때마다 치우는 것만 남는다).
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('mallang-purge', '17 18 * * *', 'select private.purge()');
exception when others then
  raise notice 'pg_cron을 쓸 수 없어 날마다 치우기를 걸지 못했어요: %', sqlerrm;
end $$;
