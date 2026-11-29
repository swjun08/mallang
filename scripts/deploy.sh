#!/bin/bash
# 말랑 서버를 Supabase 프로젝트에 올린다: 표·함수(마이그레이션) → AI 판별 함수(judge) → 확장이 볼 주소·키 적기.
#   npx supabase login                    (처음 한 번, 브라우저가 열린다)
#   ./scripts/deploy.sh <project-ref>     (project-ref는 대시보드 주소 …/project/<여기> 에 있는 20글자)
# 중간에 DB 비밀번호를 물으면 프로젝트를 만들 때 정한 비밀번호를 넣는다.
# 끝나면 Claude API 키만 직접 넣으면 된다(맨 아래 안내). 키는 이 스크립트를 거치지 않는다.
set -euo pipefail

REF="${1:?사용법: ./scripts/deploy.sh <project-ref>}"
cd "$(dirname "$0")/.."

npx --yes supabase link --project-ref "$REF"
npx --yes supabase db push --remote
npx --yes supabase functions deploy judge --no-verify-jwt

# 확장에 넣어도 되는 공개 키만 고른다(새 publishable 키가 있으면 그것, 없으면 예전 anon 키). 비밀 키는 절대 적지 않는다.
KEY="$(npx --yes supabase projects api-keys --output-format json | node -e '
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
echo "남은 일 하나 — Claude API 키를 서버에 넣기(값은 직접 붙여 넣어요):"
echo "  npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-..."
