// 차단 목록 → 크롬 declarativeNetRequest 규칙. 한 줄에 하나, *는 "아무 글자".
//   example.com         → example.com과 그 하위 도메인(m.example.com) 전체
//   *.example.com       → 하위 도메인만
//   *casino*            → 주소 어디에든 casino가 들어가면(*도박*처럼 한글이면 주소에 실리는 %EB… 꼴로 맞춘다)
//   example.com/board/* → 그 경로 아래만
// 점도 *도 없는 낱말(roblox, 유튜브)은 어떤 사이트와도 맞지 않아 받지 않는다 — 관리 화면이 그 줄을 알려 준다.
// 막힌 페이지는 말랑 안내 화면(blocked/blocked.html#원래주소)으로 보낸다.
(() => {
  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  // 주소 속 한글·공백은 %EB… 꼴로 실린다(크롬 규칙은 ASCII만 받는다)
  const pct = (s) => s.replace(/[^\x21-\x7e]+/g, encodeURIComponent);

  function toRegex(line) {
    const p = line.trim().toLowerCase().replace(/^[a-z]+:\/\//, '');
    if (!p || p.startsWith('#') || /^\*+$/.test(p)) return null; // 빈 줄·주석·"전부 막기"는 규칙을 만들지 않는다
    const cut = p.search(/[/?#\\]/);
    let host = (cut < 0 ? p : p.slice(0, cut)).replace(/\.$/, '');
    let path = cut < 0 ? '' : p.slice(cut).replace(/\\/g, '/');
    if (!/^[\p{L}\p{N}.*-]+$/u.test(host)) return null; // @·포트·공백이 섞이면 다른 사이트로 읽힐 수 있어 받지 않는다
    if (!/[.*]/.test(host)) return null; // 점도 *도 없는 낱말(roblox, 유튜브, com)은 뜻한 사이트와 맞지 않는다
    try {
      path = pct(path);
      // *도박*처럼 *와 한글이 한 칸에 붙으면 도메인이 아니라 주소 속 낱말이다 → %EB… 꼴로 맞춘다.
      // 도박*.com처럼 *로 시작하지 않으면 걸릴 주소가 없어 받지 않는다(xn-- 도메인은 일부만 맞출 수 없다).
      if (host.split('.').some((l) => l.includes('*') && /[^\x00-\x7f]/.test(l))) {
        if (!host.startsWith('*')) return null;
        host = pct(host);
      } else host = new URL('https://' + host.replace(/\*/g, 'zq0x0qz')).hostname.split('zq0x0qz').join('*'); // 한글 도메인 → xn--(크롬이 보는 모양)
    } catch { return null; }
    const h = host.includes('*') ? esc(host) : '([^/]*\\.)?' + esc(host);
    // 주소 끝 점(example.com./)이나 앞에 붙인 아이디(https://x@example.com)로 돌아가지 못하게
    return '^https?://(?:[^/?#]*@)?' + h + '\\.?(:\\d+)?' + (path ? esc(path) + '.*' : '([/?#].*)?') + '$';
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
