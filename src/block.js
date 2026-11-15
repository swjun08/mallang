// 차단 목록 → 크롬 declarativeNetRequest 규칙. 한 줄에 하나, *는 "아무 글자".
//   example.com         → example.com과 그 하위 도메인(m.example.com) 전체
//   *.example.com       → 하위 도메인만
//   *casino*            → 주소 어디에든 casino가 들어가면
//   example.com/board/* → 그 경로 아래만
// 막힌 페이지는 말랑 안내 화면(blocked/blocked.html#원래주소)으로 보낸다.
(() => {
  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');

  function toRegex(line) {
    const p = line.trim().toLowerCase().replace(/^[a-z]+:\/\//, '');
    if (!p || p.startsWith('#') || /^\*+$/.test(p)) return null; // 빈 줄·주석·"전부 막기"는 건너뛴다
    const cut = p.indexOf('/');
    let host = (cut < 0 ? p : p.slice(0, cut)).replace(/\.$/, '');
    const path = cut < 0 ? '' : p.slice(cut);
    if (!host.includes('*')) {
      try { host = new URL('https://' + host).hostname; } catch { return null; } // 한글 도메인 → xn--(크롬이 보는 모양)
    }
    const h = host.includes('*') ? esc(host) : '([^/]*\\.)?' + esc(host);
    // 주소 끝 점(example.com./)으로 돌아가지 못하게 \.?
    return '^https?://' + h + '\\.?(:\\d+)?' + (path ? esc(path) + '.*' : '([/?#].*)?') + '$';
  }

  function rules(lines, page) {
    return lines.map(toRegex).filter(Boolean).map((regexFilter, i) => ({
      id: i + 1,
      priority: 1,
      action: { type: 'redirect', redirect: { regexSubstitution: page + '#\\0' } },
      condition: { regexFilter, isUrlFilterCaseSensitive: false, resourceTypes: ['main_frame', 'sub_frame'] },
    }));
  }

  globalThis.MallangBlock = { toRegex, rules };
})();
