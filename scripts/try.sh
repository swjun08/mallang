#!/bin/bash
# 바뀐 말랑을 직접 써 보기(macOS): 내 컴퓨터 서버를 띄우고, 그 서버에 붙인 말랑을 올린 크롬 창(따로 된 프로필)을 연다.
#   ./scripts/try.sh
# supabase/.env.local 파일이 있으면 진짜 Claude(그 파일의 ANTHROPIC_API_KEY), 없으면 가짜 Claude(정해 둔 몇 문장만 바꾼다)로 돈다.
# 가짜 Claude일 때는 가상 학교 선생님에게 가짜 키가 들어가 있어서 관리 화면이 "연결됐어요"로 보인다.
# 가상 학교의 선생님 계정과 반 코드는 supabase/.env.example에 있다. DB는 띄울 때마다 처음 상태로 돌아간다.
# 다른 서버를 쓰고 있으면 STACK·PORT를 같이 준다: STACK=dev2 PORT=54331 ./scripts/try.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODE=fake; [ -f "$ROOT/supabase/.env.local" ] && MODE=real
"$ROOT/scripts/local-stack.sh" up "$MODE"

# 저장소의 src/config.js는 비워 둔 채로, 내 컴퓨터 서버 주소를 넣은 복사본을 올린다
EXT="$HOME/.mallang-try/extension"
rm -rf "$EXT"; mkdir -p "$EXT"
rsync -a --exclude .git --exclude node_modules --exclude test --exclude docs --exclude supabase --exclude eval "$ROOT/" "$EXT/"
echo "globalThis.MALLANG_CONFIG = $("$ROOT/scripts/local-stack.sh" env);" > "$EXT/src/config.js"

# 시연 게시판(옆 폴더 ../mallang-발표/시연)이 있으면 8814번 포트로 띄워 같이 연다. 이미 떠 있으면 그것을 쓰고,
# 여기서 띄운 게시판 서버는 크롬 창을 닫아도 남는다(끄려면 8814번 포트의 python3을 끈다).
PAGES=(https://www.youtube.com)
BOARD="$ROOT/../mallang-발표/시연"
if [ -f "$BOARD/board.html" ]; then
  curl -sf -o /dev/null http://127.0.0.1:8814/board.html || { (cd "$BOARD" && exec python3 -m http.server 8814 --bind 127.0.0.1) </dev/null >/dev/null 2>&1 & }
  PAGES=(http://127.0.0.1:8814/board.html "${PAGES[@]}")
fi

# 일반 크롬은 명령줄로 확장을 올리지 못해서 테스트용 크롬(Chrome for Testing)을 쓴다
CFT=$(ls -d "$HOME"/Library/Caches/ms-playwright/chromium-*/chrome-mac-arm64/"Google Chrome for Testing.app" 2>/dev/null | tail -1)
if [ -n "$CFT" ]; then
  open -na "$CFT" --args --user-data-dir="$HOME/.mallang-try/chrome" --no-first-run --no-default-browser-check \
    --disable-extensions-except="$EXT" --load-extension="$EXT" "${PAGES[@]}"
  echo "말랑을 올린 크롬 창을 열었어요(Claude: $MODE). 툴바의 퍼즐 조각에서 말랑을 고정해 두세요."
else
  echo "테스트용 크롬이 없어요. 내 크롬에서 chrome://extensions → 개발자 모드 → '압축해제된 확장 프로그램을 로드합니다' → $EXT"
fi
