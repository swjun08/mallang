-- 내 컴퓨터에서만 쓰는 가상 데이터. scripts/local-stack.sh up 때만 들어가고(Supabase CLI를 쓰면 supabase db reset 때도), 실제 서버에는 넣지 않는다.
-- 랭킹·관리 화면에 보여 줄 숫자가 있도록 가상의 학교 하나(반 6개, 지난달 1일부터 오늘까지)를 만든다.
-- 학교·선생님·학생 이름과 숫자는 모두 지어낸 것이다. 로그인 정보는 supabase/.env.example에 있다.

insert into public.teachers (id, email, name, school, pw_hash, recovery_hash, blocklist)
values ('00000000-0000-4000-8000-000000000001', 'demo@mallang.test', '김말랑', '말랑고등학교(가상)',
        extensions.crypt('mallang-demo-1234', extensions.gen_salt('bf', 10)),
        private.hash(private.random_chars(12)),   -- 복구 코드는 아무도 모르는 값으로
        array['*casino*', '*toto*', 'example-adult.com']);

insert into public.classes (teacher_id, name, code, created_at)
select '00000000-0000-4000-8000-000000000001', x.name, x.code, now() - interval '40 days' + x.k * interval '1 minute'
from (values (1, '1학년 1반', 'K7M2QX'), (2, '1학년 2반', 'R4TN8B'), (3, '1학년 3반', 'W9HC3D'),
             (4, '2학년 1반', 'F6PY2G'), (5, '2학년 2반', 'J3KV7M'), (6, '2학년 3반', 'Z8QE5A')) as x(k, name, code);

-- 반마다 학생 21~26명. 이름은 흔한 이름을 돌려 쓴다. 다섯 명 가운데 넷쯤은 오늘도 썼다.
insert into public.members (class_id, name, token_hash, created_at, last_seen)
select c.id,
  (array['서준','하준','도윤','시우','지호','예준','민준','주원','서연','지우','하은','서윤','지유','수아','하윤','채원','지민','유준','은우','다은','예린','건우','소율','시윤','나은','현우'])[g],
  extensions.gen_random_bytes(32), now() - interval '35 days',
  private.today() - case when g % 5 = 0 then 1 + g % 3 else 0 end
from public.classes c, generate_series(1, 26) g
where c.teacher_id = '00000000-0000-4000-8000-000000000001'
  and g <= 21 + abs(hashtext(c.name)) % 6;

-- 평일마다 한 줄. 공격적인 글의 비율을 반마다, 달마다 다르게 줘서 순위와 "지난달보다 오른 반"이 보이게 한다
-- (1학년 3반이 지난달 3.1% → 이번 달 1.5%로 가장 많이 올랐다).
-- 반마다 "가장 잘한 점"이 고루 나오게 고쳐 쓴 횟수와 막힌 사이트 수도 반마다 다르게 준다:
-- 1학년 1반 공격 없는 글(점수 1등) · 1학년 2반과 2학년 3반 고쳐 쓴 댓글 · 1학년 3반과 2학년 2반 지난달보다 오른 점수
-- · 2학년 1반 막아 둔 사이트를 한 번도 열지 않음(이번 달 blocked 0. 다른 반은 오늘 1번씩 넣어 둔다).
-- 그날 쓴 기기 수(users)는 반 숫자를 보여 줄 만큼(5대 이상) 넣는다. 오늘은 위 학생 줄에서 오늘 쓴 수와 맞춘다.
with cls as (
  select c.id, c.name, row_number() over (order by c.name) as k
  from public.classes c where c.teacher_id = '00000000-0000-4000-8000-000000000001'
), days as (
  select d::date as day, d::date >= date_trunc('month', private.today())::date as this_month
  from generate_series(date_trunc('month', private.today() - interval '1 month'), private.today()::timestamp, interval '1 day') d
  where extract(isodow from d) < 6 or d::date = private.today()   -- 주말에 띄워도 "오늘" 숫자가 비지 않게
), base as (
  select cls.id, days.day,
    180 + abs(hashtext(cls.name || days.day::text)) % 260 as seen,
    case when days.this_month then (array[0.008, 0.012, 0.015, 0.021, 0.027, 0.034])[cls.k]
                              else (array[0.009, 0.013, 0.031, 0.022, 0.035, 0.033])[cls.k] end as rate,
    abs(hashtext('j' || cls.name || days.day::text)) as j,
    cls.k, days.this_month
  from cls, days
), nums as (
  select id, day, seen, greatest(round(seen * rate)::int + j % 3 - 1, 0) as attack,
    (array[1, 9, 1, 1, 1, 4])[k] + j % 3 as shown, j,
    case when k = 4 and this_month then 0 when day = private.today() then 1 else (j / 7) % 3 / 2 end as blocked
  from base
)
insert into public.class_daily (class_id, day, seen, attack, softened, hidden,
                                coach_shown, coach_fixed, coach_edited, coach_kept, blocked, flagged, users)
select id, day, seen, attack, round(attack * 0.6)::int, round(attack * 0.25)::int,
  shown, (shown + 1) / 2, shown / 4, shown - (shown + 1) / 2 - shown / 4, blocked, (j / 11) % 9 / 8,
  case when day = private.today()
    then (select count(*) from public.members m where m.class_id = nums.id and m.last_seen = private.today())
    else 15 + j % 7 end
from nums;
