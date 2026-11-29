#!/bin/bash
# 내 컴퓨터에서 말랑 서버 통째로 띄우기(도커만 있으면 된다. Supabase CLI는 쓰지 않는다).
#   ./scripts/local-stack.sh up          새로 띄운다: DB를 비우고 표·함수(마이그레이션)와 가상 학교(seed)를 넣는다
#                                        가상 학교 선생님(demo@mallang.test)에게는 가짜 Claude 키도 넣어 둔다(관리 화면이 "연결됐어요"로 보인다)
#   ./scripts/local-stack.sh up real     가짜 Claude 대신 진짜 Claude를 쓴다(supabase/.env.local의 ANTHROPIC_API_KEY)
#   ./scripts/local-stack.sh up nokey    서버 키 없이 띄운다(진짜 서버처럼 선생님이 넣은 키로만 AI가 돈다. 묻는 곳은 가짜 Claude)
#   ./scripts/local-stack.sh api [모드]  DB는 두고 대문만 다시 띄운다(테스트가 Claude 설정을 바꿔 볼 때)
#   ./scripts/local-stack.sh env         확장에 넣을 주소와 공개 키를 JSON으로 보여 준다
#   ./scripts/local-stack.sh down        컨테이너를 지운다
#   node test/server.test.mjs            떠 있는 서버(가짜 Claude)에 실제 요청을 보내 확인한다
# 주소는 실제 Supabase와 같은 모양이다:
#   http://127.0.0.1:54321/rest/v1/rpc/<함수>     http://127.0.0.1:54321/functions/v1/judge
# 컨테이너 셋: mallang-db(Supabase Postgres) · mallang-rest(PostgREST) · mallang-api(대문 + Edge Function)
#
# 쓰고 있는 서버를 건드리지 않고 하나 더 띄우려면 이름과 포트를 따로 준다(테스트도 같은 값으로 돌린다):
#   STACK=dev2 PORT=54331 ./scripts/local-stack.sh up      → mallang-dev2-db · -rest · -api, http://127.0.0.1:54331
#   STACK=dev2 PORT=54331 node test/server.test.mjs
# SRC=<폴더>를 주면 supabase/ 와 scripts/ 를 그 폴더에서 읽는다(아직 옮기지 않은 새 버전을 따로 돌려 볼 때).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${SRC:-$ROOT}"
PORT="${PORT:-54321}"
URL="http://127.0.0.1:$PORT"
NAME="mallang${STACK:+-$STACK}"
NET="$NAME-local"
DB_IMAGE=public.ecr.aws/supabase/postgres:17.12.0.002
REST_IMAGE=public.ecr.aws/supabase/postgrest:v16.6
EDGE_IMAGE=public.ecr.aws/supabase/edge-runtime:v1.79.5
# 내 컴퓨터에서만 쓰는 값이라 적어 둬도 된다. 실제 서버의 키는 Supabase가 만든다.
JWT_SECRET=mallang-local-jwt-secret-only-for-this-computer
DB_PASSWORD=postgres
KEY_SECRET=mallang-local-key-secret-only-for-this-computer # 선생님 키를 잠그는 값(실제 서버에서는 deploy.sh가 새로 만든다)

# 역할(anon·authenticated·service_role)이 든 JWT. 실제 서버의 공개 키·비밀 키 자리에 쓴다. 늘 같은 값이 나온다.
jwt() {
  node -e '
    const crypto = require("crypto");
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const head = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ role: process.argv[1], iss: "mallang-local", iat: 1764374400, exp: 2079734400 });
    process.stdout.write(head + "." + crypto.createHmac("sha256", process.argv[2]).update(head).digest("base64url"));
  ' "$1" "$JWT_SECRET"
}
psql_db() { # 마이그레이션은 실제 서버처럼 postgres 역할로 넣는다
  docker exec -i -e PGPASSWORD="$DB_PASSWORD" -e PGOPTIONS='-c client_min_messages=warning' "$NAME-db" \
    psql -U postgres -h 127.0.0.1 -d postgres -v ON_ERROR_STOP=1 -q "$@"
}
wait_for() { # wait_for <설명> <명령…> : 60초까지 기다린다
  local what="$1"; shift
  for _ in $(seq 1 60); do "$@" >/dev/null 2>&1 </dev/null && return 0; sleep 1; done
  echo "$what 이(가) 60초 안에 준비되지 않았어요. docker logs 로 확인해 주세요." >&2; exit 1
}

# Claude를 어떻게 쓸지: fake(가짜 Claude) · real(진짜 Claude) · nokey(서버 키 없음 — 테스트용. 진짜 서버처럼 선생님이 넣은 키로만 가짜 Claude에 묻는다)
check_mode() {
  case "$1" in
    fake | nokey) ;;
    real) [ -f "$ROOT/supabase/.env.local" ] || { echo "supabase/.env.local 이 없어요. supabase/.env.example 을 복사해 ANTHROPIC_API_KEY를 넣어 주세요." >&2; exit 1; } ;;
    *) echo "모드는 fake · real · nokey 중 하나예요." >&2; exit 1 ;;
  esac
}

# 대문과 Edge Function
start_api() {
  local mode="${1:-fake}" anon service
  check_mode "$mode"
  anon="$(jwt anon)"; service="$(jwt service_role)"
  local claude=()
  case "$mode" in
    fake) claude=(-e ANTHROPIC_API_KEY=fake -e "ANTHROPIC_BASE_URL=http://127.0.0.1:9000/_fake") ;;
    nokey) claude=(-e "ANTHROPIC_BASE_URL=http://127.0.0.1:9000/_fake") ;;
    real) claude=(--env-file "$ROOT/supabase/.env.local") ;;
  esac
  # JUDGE_TIMEOUT_MS: Claude 한 번에 기다리는 시간. 테스트가 느린 응답을 짧게 흉내 낼 때만 준다.
  docker rm -f "$NAME-api" >/dev/null 2>&1 || true
  docker run -d --name "$NAME-api" --network "$NET" -p "127.0.0.1:$PORT:9000" \
    -v "$SRC/supabase/functions:/home/deno/functions:ro" -v "$SRC/scripts:/home/deno/stack:ro" \
    -e "STACK_REST_URL=http://$NAME-rest:3000" -e SUPABASE_URL=http://127.0.0.1:9000 \
    -e "SUPABASE_ANON_KEY=$anon" -e "SUPABASE_SERVICE_ROLE_KEY=$service" -e "MALLANG_KEY_SECRET=$KEY_SECRET" ${claude[@]+"${claude[@]}"} \
    ${JUDGE_TIMEOUT_MS:+-e "JUDGE_TIMEOUT_MS=$JUDGE_TIMEOUT_MS"} \
    "$EDGE_IMAGE" start --main-service /home/deno/stack/local-stack -p 9000 >/dev/null
  wait_for "대문($NAME-api)" curl -sf -o /dev/null "$URL/_fake/calls"
  # 함수는 처음 불릴 때 필요한 꾸러미를 받는다. 여기서 한 번 불러 두면 다음부터 바로 답한다.
  wait_for "AI 판별 함수(judge)" curl -sf -o /dev/null -X OPTIONS "$URL/functions/v1/judge"
}

case "${1:-}" in
  up)
    check_mode "${2:-fake}"
    "$0" down >/dev/null
    docker network create "$NET" >/dev/null
    docker run -d --name "$NAME-db" --network "$NET" -e POSTGRES_PASSWORD="$DB_PASSWORD" "$DB_IMAGE" >/dev/null
    wait_for "DB($NAME-db)" psql_db -c 'select 1'
    # PostgREST가 접속할 역할의 비밀번호. 실제 Supabase에서는 플랫폼이 정해 둔다.
    docker exec -e PGPASSWORD="$DB_PASSWORD" "$NAME-db" psql -U supabase_admin -h 127.0.0.1 -d postgres -q \
      -c "alter role authenticator with password '$DB_PASSWORD'"
    for f in "$SRC"/supabase/migrations/*.sql "$SRC/supabase/seed.sql"; do psql_db < "$f"; done
    docker run -d --name "$NAME-rest" --network "$NET" \
      -e "PGRST_DB_URI=postgres://authenticator:$DB_PASSWORD@$NAME-db:5432/postgres" \
      -e PGRST_DB_SCHEMAS=public -e PGRST_DB_EXTRA_SEARCH_PATH=public,extensions -e PGRST_DB_ANON_ROLE=anon \
      -e "PGRST_JWT_SECRET=$JWT_SECRET" "$REST_IMAGE" >/dev/null
    start_api "${2:-fake}"
    wait_for "PostgREST($NAME-rest)" curl -sf -o /dev/null -H "apikey: $(jwt anon)" "$URL/rest/v1/"
    # 가짜 Claude로 띄울 때는 가상 학교 선생님에게 가짜 키를 넣어 둔다(선생님이 관리 화면에서 넣는 것과 같은 길로)
    if [ "${2:-fake}" = fake ]; then
      node -e '
        const [url, key] = process.argv.slice(1);
        const post = (path, body) => fetch(url + path, { method: "POST", headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify(body) })
          .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(path + " " + r.status + " " + JSON.stringify(j)); return j; });
        (async () => {
          const { token } = await post("/rest/v1/rpc/teacher_login", { p_email: "demo@mallang.test", p_password: "mallang-demo-1234" });
          await post("/functions/v1/judge", { action: "key", token, key: "sk-ant-api03-mallang-local-demo-key-0000demo" });
          await post("/rest/v1/rpc/teacher_logout", { p_token: token });
        })().catch((e) => { console.error("가상 학교 선생님에게 가짜 키를 넣지 못했어요:", e.message); process.exit(1); });
      ' "$URL" "$(jwt anon)"
    fi
    echo "말랑 서버가 떴어요: $URL  (Claude: ${2:-fake})"
    ;;
  api) # 대문만 다시 띄운다(테스트가 Claude 설정을 바꿔 볼 때 쓴다). DB는 그대로 둔다.
    start_api "${2:-fake}"
    ;;
  env)
    if [ "${2:-}" = all ]; then # 테스트용: 서버 전용 키와 DB 컨테이너 이름까지
      printf '{"url":"%s","key":"%s","auth_key":"%s","service_key":"%s","db":"%s"}\n' "$URL" "$(jwt anon)" "$(jwt authenticated)" "$(jwt service_role)" "$NAME-db"
    else
      printf '{"url":"%s","key":"%s"}\n' "$URL" "$(jwt anon)"
    fi
    ;;
  down)
    docker rm -f "$NAME-api" "$NAME-rest" "$NAME-db" >/dev/null 2>&1 || true
    docker network rm "$NET" >/dev/null 2>&1 || true
    ;;
  *)
    echo "사용법: ./scripts/local-stack.sh up [fake|real|nokey] | api [fake|real|nokey] | env [all] | down" >&2; exit 1
    ;;
esac
