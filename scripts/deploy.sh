#!/bin/bash
# 말랑 서버를 Supabase 프로젝트에 올린다: 표·함수(마이그레이션 init → ai_key → rank_reason, 이름 순서) → 선생님 키 잠금 비밀값(처음 한 번)
# → AI 판별 함수(judge, JWT 검사 끔) → 확장이 볼 주소·키 적기.
#   npx supabase login                    (처음 한 번, 브라우저가 열린다)
#   ./scripts/deploy.sh <project-ref>     (project-ref는 대시보드 주소 …/project/<여기> 에 있는 20글자)
# 중간에 DB 비밀번호를 물으면 프로젝트를 만들 때 정한 비밀번호를 넣는다.
# Claude API 키는 선생님마다 관리 화면에서 넣는다(judge가 잠가서 Vault에 저장). 서버 예비 키는 넣지 않아도 된다(맨 아래 안내). 키는 이 스크립트를 거치지 않는다.
set -euo pipefail

REF="${1:?사용법: ./scripts/deploy.sh <project-ref>}"
cd "$(dirname "$0")/.."

npx --yes supabase link --project-ref "$REF"
npx --yes supabase db push --remote

# 선생님 키를 잠그는 비밀값(MALLANG_KEY_SECRET). 없을 때만 새로 만든다 — 있는 값을 바꾸면 넣어 둔 선생님 키를 모두 다시 넣어야 한다.
# 값은 화면에 보이지 않고 Supabase의 Edge Function 비밀(Secrets)에만 들어간다.
SECRETS="$(npx --yes supabase secrets list -o json)"
HAS="$(node -e 'try { const l = JSON.parse(process.argv[1]); process.stdout.write(l.some((s) => s.name === "MALLANG_KEY_SECRET") ? "yes" : "no"); } catch { process.stdout.write("?"); }' "$SECRETS")"
case "$HAS" in
  no) npx --yes supabase secrets set "MALLANG_KEY_SECRET=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64url"))')" ;;
  yes) ;;
  *) echo "비밀 목록을 읽지 못했어요. 대시보드 Edge Functions → Secrets에 MALLANG_KEY_SECRET이 있는지 보고, 없을 때만 긴 임의의 값으로 만들어 주세요." >&2 ;;
esac

npx --yes supabase functions deploy judge --no-verify-jwt

# 확장에 넣어도 되는 공개 키만 고른다(새 publishable 키가 있으면 그것, 없으면 예전 anon 키). 비밀 키는 절대 적지 않는다.
KEY="$(npx --yes supabase projects api-keys --project-ref "$REF" -o json | node -e '
  const found = [];
  (function walk(v) {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === "object") { if (typeof v.api_key === "string") found.push(v); Object.values(v).forEach(walk); }
  })(JSON.parse(require("fs").readFileSync(0, "utf8")));
  const pick = found.find((k) => k.api_key.startsWith("sb_publishable_")) || found.find((k) => k.name === "anon");
  if (!pick) { console.error("공개 키를 찾지 못했어요. 대시보드 Settings → API Keys에서 publishable 키를 복사해 src/config.js에 넣어 주세요."); process.exit(1); }
  process.stdout.write(pick.api_key);
')"
URL="https://$REF.supabase.co"

node -e 'require("fs").writeFileSync("src/config.js",
  `globalThis.MALLANG_CONFIG = { url: ${JSON.stringify(process.argv[1])}, key: ${JSON.stringify(process.argv[2])} };\n`)' "$URL" "$KEY"

echo
echo "올렸어요."
echo "  주소     $URL"
echo "  공개 키  $KEY"
echo "  src/config.js 에 적어 뒀어요. 확장을 새로고침하면 이 서버를 봐요."
echo
echo "Claude API 키는 선생님마다 관리 화면(설정 → AI 연결)에서 넣어요. 요금은 그 키의 계정으로 나가요."
echo "키를 넣지 않은 학교도 AI로 돌리고 싶을 때만 예비 키를 서버에 넣어요(그 요금은 운영자 계정으로 나가요. 값은 직접 붙여 넣어요):"
echo "  npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-..."
