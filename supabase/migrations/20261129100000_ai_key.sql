-- 선생님이 붙여 넣은 Claude API 키. 그 선생님 반 학생 기기와 선생님 기기의 AI 순화가 이 키로 돈다(요금도 이 키의 계정으로 나간다).
-- DB에는 키 원문이 들어오지 않는다. Edge Function judge가 자기만 아는 비밀값(MALLANG_KEY_SECRET)으로 먼저 잠근 값(v1.…)을
-- Supabase Vault(vault.secrets, 한 번 더 암호화해서 둔다)에 넣는다. 그래서 DB 로그·백업·WAL이 새도 키를 쓸 수 없다.
-- 표에는 Vault 안의 자리(secret_id)와 화면에 보여 줄 앞뒤 몇 글자(hint)만 둔다. 잠근 값을 꺼내는 함수(judge_key)는
-- 서버 전용 키(service_role)로만 부를 수 있고, 그 키와 잠금 비밀값은 Edge Function judge에만 있다.

create extension if not exists supabase_vault with schema vault;

create table public.teacher_keys (
  teacher_id uuid primary key references public.teachers on delete cascade,
  secret_id uuid not null,                        -- vault.secrets.id
  hint text not null,                             -- "sk-ant-…ab12"
  added_at timestamptz not null default now(),
  bad_at timestamptz,                             -- Anthropic이 이 키를 받지 않은 때(지웠거나 막힌 키). null이면 쓸 수 있다
  low_at timestamptz                              -- 이 키 계정의 크레딧이 떨어졌다고 들은 때. 다시 되면 null로 돌린다
);
alter table public.teacher_keys enable row level security;
revoke all on table public.teacher_keys from anon, authenticated;

-- 줄이 지워지면(키를 지움·바꿈·계정을 지움) Vault의 값도 같이 지운다
create function private.drop_key_secret() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;
create trigger drop_secret after delete on public.teacher_keys
  for each row execute function private.drop_key_secret();

-- 화면에 보여 줄 키 상태. 키가 없으면 null.
create function private.key_json(p_teacher uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('hint', k.hint, 'added', (k.added_at at time zone 'Asia/Seoul')::date,
                            'bad', k.bad_at is not null, 'low', k.low_at is not null)
  from public.teacher_keys k where k.teacher_id = p_teacher
$$;

create or replace function private.me_teacher(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'role', 'teacher', 'email', t.email, 'name', t.name, 'school', t.school,
    'policy', private.policy_json(t), 'min_users', private.min_users(),
    'ai', private.key_json(t.id),
    'classes', coalesce(
      (select jsonb_agg(private.class_json(c) order by c.created_at, c.name)
       from public.classes c where c.teacher_id = t.id), '[]'::jsonb))
  from public.teachers t where t.id = p_id
$$;

-- 학생 기기는 선생님 키가 있는지(와 맞는지, 크레딧이 있는지)만 안다: AI가 안 되는 까닭을 팝업에 맞게 적으려고
create or replace function private.me_student(m public.members) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'role', 'student', 'name', m.name,
    'class', jsonb_build_object('id', c.id, 'name', c.name),
    'school', t.school,
    'policy', private.policy_json(t),
    'ai', (select jsonb_build_object('bad', k.bad_at is not null, 'low', k.low_at is not null)
           from public.teacher_keys k where k.teacher_id = t.id))
  from public.classes c join public.teachers t on t.id = c.teacher_id
  where c.id = m.class_id
$$;

-- 요청이 온 곳을 횟수 제한 열쇠로 쓸 모양으로(private.client와 같은 규칙: IPv6는 앞 64비트로 묶는다)
create function private.net(p_ip text) returns text
language sql immutable set search_path = '' as $$
  select case when not pg_input_is_valid(p_ip, 'inet') then p_ip
              when family(p_ip::inet) = 6 then host(network(set_masklen(p_ip::inet, 64)))
              else host(p_ip::inet) end
$$;

-- ── 선생님이 부른다(관리 화면) ───────────────────────────

create function public.ai_key_delete(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.teacher_keys where teacher_id = private.teacher(p_token);
  return null;
end $$;

-- 반 코드를 새로 만든다. p_kick이 true면 이미 들어와 있던 기기도 모두 내보낸다(코드가 새어 모르는 기기가 들어왔을 때).
-- 내보낸 기기는 다음 동기화 때 "반에서 나오게 됐어요"를 보고, 새 코드로만 다시 들어올 수 있다.
drop function public.class_new_code(text, uuid);
create function public.class_new_code(p_token text, p_class uuid, p_kick boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.classes := private.my_class(private.teacher(p_token), p_class);
begin
  update public.classes set code = private.new_code() where id = c.id returning * into c;
  if p_kick then
    delete from public.members where class_id = c.id;
  end if;
  return private.class_json(c);
end $$;

-- ── Edge Function judge만 부른다 ──────────────────────────
-- 키 저장은 judge가 한다: 모양 확인 → ai_key_try(횟수) → Anthropic에 무료 요청(모델 목록)으로 확인 → 잠가서 ai_key_save.

-- Anthropic에 키를 확인해 보는 횟수(맞든 틀리든 센다). 남의 키가 살아 있는지 우리 서버로 알아보지 못하게
-- 선생님마다 한 시간 10번, 요청이 온 곳(p_from: judge가 받은 요청의 주소)마다 30번, 서비스 전체 300번까지.
-- 동시에 몰려도 한도를 넘지 않게 한 줄로 세운다. 돌려주는 값은 선생님 id(judge가 키를 잠글 때 그 선생님에게 묶는다).
create function public.ai_key_try(p_token text, p_from text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := private.teacher(p_token);
  v_keys text[] := array['aikey:' || v_id, 'aikey-all'];
  v_limits int[] := array[10, 300];
begin
  if nullif(btrim(p_from), '') is not null then
    v_keys := v_keys || ('aikey-ip:' || private.net(btrim(p_from)));
    v_limits := v_limits || 30;
  end if;
  perform pg_advisory_xact_lock(hashtext('mallang-aikey'));
  for i in 1 .. array_length(v_keys, 1) loop
    if (select coalesce(sum(t.n), 0) from public.throttle t
        where t.key = v_keys[i] and t.bucket > now() - interval '1 hour') >= v_limits[i] then
      raise exception 'KEY_SLOW';
    end if;
  end loop;
  for i in 1 .. array_length(v_keys, 1) loop
    perform private.strike(v_keys[i], true);
  end loop;
  return to_jsonb(v_id);
end $$;

-- 확인을 마치고 judge가 잠근 키(p_key: "v1.…")와 화면에 보여 줄 앞뒤 글자(p_hint)를 넣는다(있던 키는 지우고 새로).
-- 돌려주는 값은 화면에 보여 줄 상태뿐이다.
create function public.ai_key_save(p_token text, p_key text, p_hint text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := private.teacher(p_token);
begin
  if p_key is null or p_key !~ '^v1\.[A-Za-z0-9+/]+={0,2}$' or char_length(p_key) not between 60 and 600
     or p_hint is null or p_hint !~ '^sk-ant-…[A-Za-z0-9_-]{4}$' then
    raise exception 'KEY_FORMAT';
  end if;
  perform 1 from public.teachers where id = v_id for update; -- 같은 선생님의 저장이 겹치면 한 줄로 세운다
  delete from public.teacher_keys where teacher_id = v_id;  -- 예전 값은 트리거가 Vault에서 지운다
  insert into public.teacher_keys (teacher_id, secret_id, hint)
  values (v_id, vault.create_secret(p_key, 'mallang_teacher_' || v_id, '말랑 선생님 Claude API 키(judge가 잠근 값)'), p_hint);
  return private.key_json(v_id);
end $$;

-- 판별할 때 쓸 키(잠긴 값). 키가 없으면 null. bad가 true면 Anthropic이 받지 않았던 키다(judge는 쓰지 않는다).
create function public.judge_key(p_teacher uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', k.secret_id, 'key', s.decrypted_secret, 'bad', k.bad_at is not null, 'low', k.low_at is not null)
  from public.teacher_keys k join vault.decrypted_secrets s on s.id = k.secret_id
  where k.teacher_id = p_teacher
$$;

-- Anthropic이 준 답으로 키 상태를 적는다: bad(401·403, 지웠거나 막힌 키) · low(크레딧이 떨어짐) · ok(크레딧이 다시 됨).
-- 그사이 선생님이 새 키로 바꿨으면 새 키는 건드리지 않는다(p_secret이 다르다).
create function public.judge_key_mark(p_teacher uuid, p_secret uuid, p_state text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.teacher_keys set
    bad_at = case when p_state = 'bad' then coalesce(bad_at, now()) else bad_at end,
    low_at = case when p_state = 'low' then coalesce(low_at, now()) when p_state = 'ok' then null else low_at end
  where teacher_id = p_teacher and secret_id = p_secret;
  return null;
end $$;

-- ── 누가 무엇을 부를 수 있나 ──────────────────────────────
revoke all on function public.ai_key_delete(text), public.class_new_code(text, uuid, boolean),
  public.ai_key_try(text, text), public.ai_key_save(text, text, text),
  public.judge_key(uuid), public.judge_key_mark(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ai_key_delete(text), public.class_new_code(text, uuid, boolean) to anon, authenticated, service_role;
grant execute on function public.ai_key_try(text, text), public.ai_key_save(text, text, text),
  public.judge_key(uuid), public.judge_key_mark(uuid, uuid, text) to service_role;
