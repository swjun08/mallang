-- 반별 클린 랭킹에 "이번 달 가장 잘한 점 한 줄"을 더한다. 클린 점수 계산과 등수는 그대로다.
-- 반마다 reason = {kind, n}. 점수가 없는 반·small 반은 null. 문장은 화면이 kind로 고른다.
--   fixed    고쳐 쓴 댓글 수(바꾸기 + 스스로 고침). 1개 이상일 때만. 견주는 값은 본 글 1,000개당 고쳐 쓴 수
--   improved 지난달보다 오른 점수(소수 첫째 자리). 오른 반만
--   clean    공격 없는 글 수(본 글 − 공격). 늘 해당. 견주는 값은 클린 점수
--   noblock  막아 둔 사이트를 연 횟수가 0인 반. n은 0
-- 고르는 법: 그 학교의 점수가 난 반들 사이에서 kind마다 등수를 매기고(값이 클수록 앞, noblock은 해당하는 반 모두 1등),
-- 그 반의 등수가 가장 앞인 kind를 고른다. 같으면 fixed > improved > clean > noblock.
-- 학생 토큰이어도 학교의 모든 반으로 계산한다(선생님 화면과 같게). n은 그 반 자기 숫자뿐이라, 학생에게 안 가는 반의 숫자는 나가지 않는다.

create function private.rank_reasons(p_teacher uuid, p_first date)
returns table (class_id uuid, reason jsonb)
language sql stable set search_path = '' as $$
  with cur as (
    select r.* from private.rank_rows(p_teacher, p_first) r where r.score is not null
  ), prev as (
    select r.class_id, r.score from private.rank_rows(p_teacher, (p_first - interval '1 month')::date) r
  ), kinds as (
    select c.class_id, k.kind, k.ord, k.n, k.v
    from cur c
    left join prev p on p.class_id = c.class_id
    cross join lateral (values
      ('fixed', 1, (c.coach_fixed + c.coach_edited)::numeric, (c.coach_fixed + c.coach_edited) * 1000.0 / c.seen),
      ('improved', 2, c.score - p.score, c.score - p.score),
      ('clean', 3, (c.seen - c.attack)::numeric, c.score),
      ('noblock', 4, 0::numeric, case when c.blocked = 0 then 0::numeric end)) as k(kind, ord, n, v)
    where k.v is not null and (k.n > 0 or k.kind in ('clean', 'noblock'))
  ), placed as (
    select k.*, rank() over (partition by k.kind order by k.v desc) as place from kinds k
  )
  select distinct on (x.class_id) x.class_id, jsonb_build_object('kind', x.kind, 'n', x.n)
  from placed x
  order by x.class_id, x.place, x.ord
$$;

-- 학생 팝업의 이번 달 우리 반에도 같은 한 줄을 넣는다
create or replace function private.my_rank(p_class uuid) returns jsonb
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
    'small', c.small, 'min_users', private.min_users(),
    'reason', (select x.reason from private.rank_reasons(me.teacher_id, me.first) x where x.class_id = me.id))
  from me join cur c on c.class_id = me.id
$$;

-- 20261129000000_init.sql의 ranking과 같고, rows의 반마다 reason만 더했다
create or replace function public.ranking(p_token text, p_month text default null) returns jsonb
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
    ), why as (
      select * from private.rank_reasons(v_teacher, v_first)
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
          'mine', c.class_id is not distinct from v_class, 'reason', w.reason)
          order by c.place nulls last, c.seen desc nulls last, c.name)
        from cur c left join prev p on p.class_id = c.class_id left join why w on w.class_id = c.class_id
        where v_class is null or c.class_id = v_class
           or (c.place <= 3 and c.place < (select max(x.place) from cur x))), '[]'::jsonb)));
end $$;

-- create or replace는 권한을 그대로 두지만, 처음 파일과 같은 권한임을 여기에도 적어 둔다
revoke all on function public.ranking(text, text) from public, anon, authenticated;
grant execute on function public.ranking(text, text) to anon, authenticated, service_role;
