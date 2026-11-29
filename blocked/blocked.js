// 막힌 주소는 # 뒤에 붙어 온다(src/block.js의 규칙이 이 화면으로 보내면서 붙인다).
const raw = location.hash.slice(1);
let url = raw;
try { url = decodeURIComponent(raw); } catch {} // % 하나만 있는 주소처럼 풀 수 없는 것도 있다

try { document.getElementById('url').textContent = new URL(url).hostname; } catch { document.getElementById('url').hidden = true; }
const back = document.getElementById('back');
if (window.top !== window) back.hidden = true; // 다른 사이트 안의 틀에서 막혔으면 돌아갈 곳이 없다(누르면 바깥 페이지가 뒤로 간다)
// 새 탭으로 열려 뒤로 갈 곳이 없을 때: 연 탭이 남아 있으면 이 탭을 닫아 그리로 돌아가고, 없으면 새 탭 화면으로 간다.
// chrome:// 주소는 location으로는 못 가고 tabs API로만 갈 수 있다.
back.onclick = () => (history.length > 1
  ? history.back()
  : chrome.tabs.getCurrent((t) => (t?.openerTabId ? chrome.tabs.remove(t.id) : chrome.tabs.update({ url: 'chrome://newtab' }))));

// 왜 막혔는지 숨기지 않는다: 누가 정한 목록의 어느 줄 때문인지 그대로 보여 준다. 못 찾으면 원래 문장을 둔다.
chrome.storage.local.get(['auth', 'policy']).then(({ auth, policy }) => {
  const line = (policy?.blocklist || []).find((l) => {
    const re = MallangBlock.toRegex(l);
    return re && [raw, url].some((u) => new RegExp(re, 'i').test(u));
  });
  if (!line) return;
  const rule = document.createElement('code');
  rule.textContent = line.trim();
  const school = auth?.me?.school ? `${auth.me.school} ` : '';
  document.getElementById('why').replaceChildren(`${school}선생님이 정한 목록(`, rule, ')에 있어서 막았어요.');
});

// 반 순위에 들어가는 숫자(막아 둔 사이트가 열리려던 횟수). 다른 페이지 안에 틀(iframe)로 들어간 때는 세지 않는다 — 페이지가 숫자를 부풀릴 수 있다
if (window.top === window) chrome.runtime.sendMessage({ type: 'mallang:count', delta: { blocked: 1 } }).catch(() => {});
