// 웹페이지 글을 말랑하게. 화면에 들어오기 직전의 글만 읽는다(안 본 글은 보내지도 않는다).
// 유튜브·인스타그램은 댓글 단위로, 그 밖의 사이트(블로그·뉴스·커뮤니티)는 문단·줄 단위로 본다(tagWeb).
// 흐름: 감지 → 사전(즉시 가림) → 판정 기억 → 서버에 묶음 판별 → 강도 기준선과 비교 → 순화 / 가림 / 그대로.
// 유튜브는 댓글 요소를 재활용하므로 #content-text를 건드리지 않고, 숨긴 뒤 옆에 우리 블록을 붙인다.
(() => {
  const F = globalThis.MallangFilter;
  const S = globalThis.MallangSettings;
  // 인스타그램은 클래스 이름이 무작위라, 댓글마다 달린 "댓글 주소(/c/) 링크 안의 시간"으로 댓글을 찾아 표시해 둔다(tagInstagram).
  const YT = location.hostname.endsWith('youtube.com');
  const IG = location.hostname.endsWith('instagram.com');
  const WEB = !YT && !IG;
  const TOP = window.top === window;
  const COMMENT = YT ? 'ytd-comment-view-model' : '[data-ml-c]';
  const BODY = YT ? '#expander' : '[data-ml-body]'; // 숨기고 그 뒤에 우리 블록을 붙이는 본문
  // 일반 사이트에서 "댓글 자리"로 보는 곳. 여기 글만 답을 기다리는 동안 흐리게 하고, 본문은 읽던 대로 둔다(화면 전체가 흐려지지 않게).
  const ZONE = '[class*=comment i],[id*=comment i],[class*=reply i],[id*=reply i],[class*=cmt i],[id*=cmt i],[class*=cbox i]';
  const OURS = '.ml-block, .ml-chip, .ml-status, .ml-coach, .ml-toast, .ml-gate'; // 말랑이 페이지에 넣는 것들
  const MIN = WEB ? 4 : 2; // 이보다 짧은 글은 사전에 안 걸리면 AI로 안 보낸다(일반 사이트는 메뉴·버튼 글자가 많다)
  const BATCH = 20;
  const PENDING_TIMEOUT = 25000; // 이 안에 답이 없으면 사전만으로 처리하고, 답이 늦게 오면 그때 다시 그린다
  // 강도 → 바꾸기 시작하는 severity(1 비꼼 · 2 조롱 · 3 욕설)
  const THRESHOLD = { 1: 3, 2: 2, 3: 1 };
  const CLEAN = { severity: 0, type: '없음', evidence: '', keep: true, rewrite: '' };
  const IMG = (pose) => chrome.runtime.getURL(`assets/mallang-${pose}.png`);
  const today = () => new Date().toLocaleDateString('sv');

  // enabled·level·hasAi는 settings.js가 계산한다(학생은 선생님이 정한 값이 먼저다)
  let settings = { enabled: true, level: 2, hasAi: false, exceptions: new Set(), aiError: null };
  const stored = {}; // storage에서 읽은 값 그대로(settings를 다시 계산할 때 쓴다)
  // 오늘 쓸 양을 다 썼으면 날(한국 시간)이 바뀔 때까지, 그 밖의 실패는 30초 쉰다(같은 오류로 계속 묻지 않게)
  let quotaDay = '';
  let aiPausedUntil = 0;
  const aiPaused = () => quotaDay === S.serverDay() || Date.now() < aiPausedUntil;
  const recs = new WeakMap(); // 댓글 요소 → 상태
  const cache = new Map(); // 원문 → AI 결과 (이 화면에서만)
  const countedFp = new Set(); // 이 영상에서 이미 "바꿨다"고 센 댓글(유튜브가 요소를 재활용해도 두 번 세지 않게)
  const MAX_LEN = 1000; // 이보다 긴 댓글은 앞부분만 보내므로 순화문을 믿지 않고 가린다
  let queue = [];
  let flushTimer = 0;
  let videoCount = 0;

  // ── 상태 판단 ──────────────────────────────────────────────

  function textOf(el) {
    if (WEB) return visibleText(el.querySelector(':scope > [data-ml-body]') || el).replace(/\s+/g, ' ').trim();
    return visibleText(el.querySelector(IG ? BODY : '#content-text')).trim();
  }

  // 글자를 읽되 화면에 그려지지 않는 자손(display:none — 네이버 댓글 속 "내가 차단한 이용자의 댓글입니다."·"신고차단" 같은 숨은 글)은 뺀다.
  // 안에 요소가 없는 글(대부분)은 스타일을 읽지 않는다. 말랑이 본문을 가려 둔 동안(root가 display:none)에도 같은 글이 나오게
  // root 자신은 보지 않고, 자손마다 제 스타일만 본다(checkVisibility는 조상이 가려지면 모두 false라 쓰지 않는다).
  function visibleText(root) {
    if (!root) return '';
    if (!root.firstElementChild) return root.textContent;
    let s = '';
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT
        : getComputedStyle(n).display === 'none' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP,
    });
    while (w.nextNode()) s += w.currentNode.data;
    return s;
  }

  // orig 그대로 · soft 바꾼 글 · hidden 가림 · hold 답을 기다리며 흐리게
  // pre·hold-hidden: 사전에 걸린 글은 살펴보기 전(pre)에도, 답을 기다리는 동안(hold-hidden)에도 가려 둔다
  function decide(rec) {
    if (!settings.enabled) return 'orig';
    if (settings.exceptions.has(rec.fp)) return 'orig';
    if (rec.status !== 'done') {
      if (rec.local.hit) return rec.status === 'pending' ? 'hold-hidden' : 'pre';
      return rec.waiting && rec.zone ? 'hold' : 'orig';
    }
    const r = rec.result;
    // AI 판정이 없거나(로그인 전·실패·한도), AI는 괜찮다고 했어도 사전에 걸린 글은 가린 채 둔다 —
    // AI가 틀리거나 빠뜨려도 욕은 보이지 않아야 한다. 사전이 틀린 경우는 "보기"와 "문제없는 글이에요"로 푼다.
    if (!r || r.severity < THRESHOLD[settings.level]) return rec.local.hit ? 'hidden' : 'orig';
    return usableRewrite(rec) ? 'soft' : 'hidden';
  }

  // 의미 훼손 방지: 비었거나, 순화문에도 욕이 남았거나, 원문보다 지나치게 길면 쓰지 않고 가린다.
  function usableRewrite(rec) {
    const w = rec.result?.rewrite?.trim();
    return !!(rec.result.keep && w && !F.check(w).hit && rec.text.length <= MAX_LEN && w.length <= Math.max(80, rec.text.length * 2));
  }

  // ── 그리기 ────────────────────────────────────────────────

  function render(el) {
    if (!chrome.runtime?.id) return teardown(); // 확장이 다시 로드된 뒤에는 그리지 않고 손을 뗀다(그리다 터지면 본문만 숨은 채 남는다)
    const rec = recs.get(el);
    if (!rec) return;
    const mode = decide(rec);
    const sig = `${mode}|${rec.showOrig}|${rec.open}`;
    if (el.dataset.mlSig === sig && (mode === 'orig' || mode === 'hold' || el.querySelector('.ml-block'))) return;
    el.dataset.mlSig = sig;
    queueHeader();

    el.querySelectorAll('.ml-block, .ml-chip').forEach((n) => n.remove());
    el.classList.remove('ml-hold', 'ml-replaced');
    if (mode === 'orig') return;
    // 답을 기다리는 댓글: 줄마다 표시를 달지 않고 흐리게만 둔다. 무슨 일인지는 한곳(댓글창 머리·알약)에서 알린다.
    if (mode === 'hold') return void el.classList.add('ml-hold');

    const settled = mode === 'soft' || mode === 'hidden'; // 판정이 끝난 것만 센다
    if (settled) count(rec, mode);
    const expander = bodyOf(el);
    if (!expander) return;
    const block = document.createElement('div');
    block.className = 'ml-block';

    if (mode !== 'soft' && !rec.showOrig) {
      el.classList.add('ml-replaced');
      block.innerHTML = `<span class="ml-hidden"><span class="ml-blur" aria-hidden="true"></span><span class="ml-pill"></span></span>`;
      block.querySelector('.ml-blur').textContent = rec.text;
      block.querySelector('.ml-pill').innerHTML =
        `<img alt="" src="${IMG('shy')}">말랑이 가린 ${WEB ? '글' : '댓글'}이에요<button type="button" data-ml="show">보기</button>`;
      expander.after(block);
      return;
    }

    const chip = addChip(el, rec, mode);
    if (mode === 'soft' && !rec.showOrig) { // 원문으로 볼 때는 글자 사본이 아니라 원래 본문을 그대로 보여 준다(링크·답글 버튼이 살아 있게)
      el.classList.add('ml-replaced');
      const p = document.createElement('p');
      p.className = 'ml-text';
      p.textContent = rec.result.rewrite;
      block.append(p);
    }
    // 일반 사이트는 글 끝에 칩. 유튜브·인스타그램도 머리 줄을 못 찾으면 글 끝에 단다(원문으로 가는 길이 끊기지 않게)
    if (!chip.parentNode) (block.querySelector('.ml-text') || block).append(chip);
    if (rec.open) block.append(card(rec, mode));
    if (block.childNodes.length) expander.after(block);
  }

  function addChip(el, rec, mode) {
    const at = WEB ? null : IG
      ? el.querySelector('a[href*="/c/"]')?.parentElement
      : el.querySelector('#published-time-text') || el.querySelector('#header-author');
    const chip = document.createElement('button');
    chip.className = 'ml-chip';
    chip.type = 'button';
    chip.dataset.ml = 'toggle';
    chip.setAttribute('aria-expanded', String(rec.open));
    // 16px에선 입체 마스코트가 뭉개져서 칩에는 평면 아이콘을 쓴다
    chip.innerHTML = `<img alt="" src="${chrome.runtime.getURL('icons/icon-32.png')}">말랑`;
    // 보이는 글자는 "말랑"뿐이라, 무엇인지는 이름으로 알린다(화면 낭독기·마우스를 올렸을 때): 사람이 쓴 글이 아니라 AI가 다시 쓴 글이다
    chip.title = mode === 'soft' ? 'AI가 다시 쓴 문장이에요. 누르면 원문을 볼 수 있어요' : '말랑이 가렸던 글이에요';
    chip.setAttribute('aria-label', `말랑: ${chip.title}`);
    at?.after(chip);
    return chip;
  }

  // 일반 사이트의 문단은 처음 바꿀 때 원래 내용을 <span data-ml-body>로 감싼다(멀쩡한 글은 건드리지 않는다)
  function bodyOf(el) {
    if (!WEB) return el.querySelector(BODY);
    let b = el.querySelector(':scope > [data-ml-body]');
    if (!b) {
      b = document.createElement('span');
      b.setAttribute('data-ml-body', '');
      b.append(...el.childNodes);
      el.append(b);
    }
    return b;
  }

  function card(rec, mode) {
    const r = rec.result;
    const c = document.createElement('div');
    c.className = 'ml-card';
    const soft = mode === 'soft';
    // 마스코트가 바꾼 이유를 직접 말하고, 그 아래 원문을 보여 준다
    c.innerHTML = `
      <div class="ml-say"><img alt="" src="${IMG(soft ? 'neutral' : 'shy')}"><p class="ml-why"><b></b><span></span></p></div>
      ${soft ? '<div class="ml-orig-box"><span class="ml-label">원문</span><p class="ml-orig"></p></div>' : ''}
      <div class="ml-actions">
        <button type="button" class="ml-btn ml-btn--ink" data-ml="${soft ? 'flip' : 'hide'}">${soft ? (rec.showOrig ? '말랑하게 보기' : '원문으로 보기') : '다시 가리기'}</button>
        <button type="button" class="ml-btn" data-ml="ok">문제없는 ${WEB ? '글' : '댓글'}이에요</button>
      </div>`;
    if (soft) markEvidence(c.querySelector('.ml-orig'), rec.text, r.evidence);
    c.querySelector('.ml-why b').textContent = r?.type && r.type !== '없음' ? r.type : rec.local.type || '공격적 표현';

    // 누가 한 일인지 숨기지 않는다: 바꾼 문장은 AI가 썼고, AI 없이 가린 글은 사전이 가렸다
    const byDict = !r || r.severity < THRESHOLD[settings.level]; // AI 판정이 없거나, AI는 괜찮다고 했지만 사전에 걸려 가린 글
    c.querySelector('.ml-why span').textContent = soft
      ? 'AI가 다시 쓴 문장이에요. 공격적인 표현만 빼고 하고 싶은 말은 남겼어요.'
      : byDict
        ? settings.hasAi
          ? '욕설 사전에 있는 말이 들어 있어서 가렸어요.'
          : '욕설 사전에 있는 말이 들어 있어서 가렸어요. 반 코드로 들어오면 가리는 대신 AI가 말랑하게 바꿔요.'
        : r.keep
          ? 'AI가 다시 쓴 문장이 알맞지 않아서 가렸어요.' // 순화문에 욕이 남았거나 너무 길다(usableRewrite)
          : 'AI가 읽어 보니 공격 말고는 남길 말이 없어서 가렸어요.';
    return c;
  }

  function markEvidence(p, text, ev) {
    const at = ev ? text.indexOf(ev) : -1;
    if (at < 0) return (p.textContent = text);
    const em = document.createElement('em');
    em.textContent = ev;
    p.append(text.slice(0, at), em, text.slice(at + ev.length));
  }

  // ── 숫자 세기 ─────────────────────────────────────────────
  // 두 군데에 쓴다: 팝업의 "오늘 바꾼 글"(이 기기에만 남는 stats)과 반별 순위(배경이 모아 서버로 보낸다).
  // 순위에 가는 건 숫자뿐이다 — 어떤 글이었는지, 누가 봤는지는 보내지 않는다.

  let pendingStats = null;
  function count(rec, mode) {
    if (rec.counted) return;
    rec.counted = true;
    if (countedFp.has(rec.fp)) return;
    countedFp.add(rec.fp);
    videoCount++;
    updateHeader();
    bump(mode === 'soft' ? 'softened' : 'hidden');
    const type = rec.result?.type && rec.result.type !== '없음' ? rec.result.type : rec.local.type || '기타';
    pendingStats ||= { softened: 0, hidden: 0, types: {} };
    pendingStats[mode === 'soft' ? 'softened' : 'hidden']++;
    pendingStats.types[type] = (pendingStats.types[type] || 0) + 1;
    clearTimeout(count.t);
    count.t = setTimeout(saveStats, 1000);
  }

  // 탭 여러 개가 동시에 쓰면 몇 건 빠질 수 있다. 오늘 숫자 보여주기 용도라 감수.
  async function saveStats() {
    const add = pendingStats;
    pendingStats = null;
    if (!add) return;
    const day = today();
    let { stats } = await chrome.storage.local.get('stats');
    if (stats?.day !== day) stats = { day, softened: 0, hidden: 0, types: {} };
    stats.softened += add.softened;
    stats.hidden += add.hidden;
    for (const [k, v] of Object.entries(add.types)) stats.types[k] = (stats.types[k] || 0) + v;
    await chrome.storage.local.set({ stats });
  }

  // 반 순위용 숫자는 1초에 한 번 묶어 배경으로 보낸다. 글을 올리면 바로 화면이 넘어가곤 해서, 떠날 때 남은 것도 보낸다.
  let delta = null;
  let bumpTimer = 0;
  function bump(key) {
    delta ||= {};
    delta[key] = (delta[key] || 0) + 1;
    bumpTimer ||= setTimeout(sendCounts, 1000);
  }
  function sendCounts() {
    clearTimeout(bumpTimer);
    bumpTimer = 0;
    if (!delta) return;
    const sending = delta;
    delta = null;
    chrome.runtime.sendMessage({ type: 'mallang:count', delta: sending }).catch(() => {});
  }
  addEventListener('pagehide', sendCounts);

  // 살펴본 글 수와 그중 공격적인 글 수는 여기서 세지 않는다 — 판별을 맡은 서버가 직접 센다(기기가 보낸 숫자를 믿지 않아도 되게).

  // ── 댓글창 머리(유튜브) ─────────────────────────────────────
  // 댓글 머리는 레이아웃마다 다르다: 영상 아래 댓글(ytd-comments-header-renderer, 화면 읽기 전용 사본이 하나 더 있음)
  // 또는 오른쪽 패널(engagement panel 제목줄). 실제로 보이는 쪽에 붙인다.
  const HEADER = 'ytd-comments-header-renderer #title, ytd-engagement-panel-section-list-renderer[target-id*="comments"] #title-container';
  // 사전만으로 동작하는 까닭: 오늘 양을 다 씀 · 선생님 Claude 키가 없거나 맞지 않거나 크레딧이 떨어짐(NO_KEY) · 그 밖의 연결 문제
  const trouble = () => {
    const e = settings.aiError;
    if (quotaDay === S.serverDay() || e?.code === 'QUOTA') return '오늘 AI가 쓸 수 있는 양을 다 썼어요. 새로 보는 글은 욕설만 가려요';
    if (failed === 'NO_KEY') return S.noKey(stored.auth?.role === 'teacher', failedWhy);
    if (e?.code === 'NO_KEY') return S.noKey(stored.auth?.role === 'teacher', e.detail);
    return 'AI 연결에 문제가 있어 욕설만 가리고 있어요';
  };
  let headerQueued = false;
  function queueHeader() {
    if (headerQueued) return;
    headerQueued = true;
    requestAnimationFrame(() => { headerQueued = false; updateHeader(); });
  }

  // 살펴보는 중이면 "댓글 N개를 말랑이 살펴보고 있어요", 끝나면 "이 영상에서 댓글 N개를 바꾸거나 가렸어요"
  function updateHeader() {
    const title = [...document.querySelectorAll(HEADER)].find((t) => t.offsetWidth > 0);
    document.querySelectorAll('.ml-status').forEach((n) => n.parentElement !== title && n.remove());
    if (!title) return;
    let s = title.querySelector(':scope > .ml-status');
    const busy = document.querySelectorAll(`${COMMENT}[data-ml-sig^="hold"]`).length;
    const aiDown = settings.hasAi && settings.aiError;
    if (!settings.enabled || (!busy && !videoCount && !aiDown)) return s?.remove();
    if (!s) {
      s = document.createElement('div');
      s.className = 'ml-status';
      s.setAttribute('role', 'status');
      title.append(s);
    }
    const img = document.createElement('img');
    img.alt = '';
    img.src = IMG(busy ? 'neutral' : 'happy');
    const b = document.createElement('b');
    b.textContent = `${busy || videoCount}개`;
    const text = document.createElement('span');
    if (busy) text.append('댓글 ', b, '를 말랑이 살펴보고 있어요');
    else if (aiDown) {
      // AI가 실패하는 중이면 숨기지 않고 알린다(사전만으로 동작 중). 자세한 이유는 팝업에.
      img.src = IMG('shy');
      text.append(trouble());
    } else text.append('이 영상에서 댓글 ', b, '를 바꾸거나 가렸어요'); // 가린 것도 세므로 "바꿨어요"라고만 하면 로그인 전에는 사실이 아니다
    s.title = aiDown ? settings.aiError.detail || '' : '';
    s.classList.toggle('ml-status--busy', !!busy);
    s.replaceChildren(img, text);
  }

  // ── 알림 알약(인스타그램·일반 사이트) ─────────────────────────
  // 댓글창 머리가 없는 곳에서는 화면 오른쪽 아래 알약 하나로만 알린다. 광고 같은 작은 프레임에는 안 띄우고,
  // 네이버 블로그처럼 글 전체가 큰 프레임 안에 있는 곳에서는 그 프레임에 띄운다.
  // 서버에 물은 게 없는 화면에는 뜨지 않고, 잠깐 떴다 사라지며, 눌리지 않아서 페이지 버튼을 가로막지 않는다.
  const roomy = () => TOP || (innerWidth >= 600 && innerHeight >= 400);
  let waiting = 0; // 서버 답을 기다리는 글 수
  let failed = ''; // 마지막 묶음이 실패했으면 그 코드
  let failedWhy = ''; // NO_KEY일 때 까닭(bad_key · no_credit)
  let told = 0; // 지난번까지 알린 "바꾼 글" 수
  let troubleTold = ''; // 마지막으로 알린 연결 문제. 같은 문제는 풀릴 때까지 한 번만, 까닭이 바뀌면 다시 알린다
  let toastEl = null;
  let toastTimer = 0;
  let toastMode = ''; // '' 없음 · soon 곧 띄움 · busy 살펴보는 중 · note 결과를 잠깐 알림

  function toast() {
    if (YT || !roomy()) return;
    if (waiting) {
      if (toastMode === 'soon' || toastMode === 'busy') return;
      clearTimeout(toastTimer);
      const show = () => showToast('busy', 'neutral', '말랑이 글을 살펴보는 중이에요');
      if (toastMode === 'note') return show();
      toastMode = 'soon';
      toastTimer = setTimeout(show, 300); // 금방 끝나는 판별에는 띄우지 않는다(깜빡이기만 한다)
      return;
    }
    if (toastMode !== 'soon' && toastMode !== 'busy') return; // 기다리던 게 없었으면 떠 있는 알림을 건드리지 않는다
    clearTimeout(toastTimer);
    const shown = toastMode === 'busy';
    const n = videoCount - told;
    told = videoCount;
    if (failed && troubleTold !== trouble()) {
      troubleTold = trouble();
      showToast('note', 'shy', troubleTold, 4000);
    } else if (!failed && shown && n > 0) showToast('note', 'happy', `글 ${n}개를 바꾸거나 가렸어요`, 2500);
    else hideToast();
  }

  function showToast(mode, pose, text, ms) {
    toastMode = mode;
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'ml-toast';
      toastEl.setAttribute('role', 'status');
      toastEl.append(document.createElement('img'), document.createElement('span'));
      toastEl.firstChild.alt = '';
      document.documentElement.append(toastEl);
    }
    toastEl.firstChild.src = IMG(pose);
    toastEl.lastChild.textContent = text;
    toastEl.classList.toggle('ml-toast--busy', mode === 'busy');
    if (ms) toastTimer = setTimeout(hideToast, ms);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toastMode = '';
    toastEl?.remove();
    toastEl = null;
  }

  // ── 판별 요청(묶음) ────────────────────────────────────────

  function enqueue(el) {
    if (!chrome.runtime?.id) return teardown();
    const rec = recs.get(el);
    if (!rec || rec.status !== 'new' || !settings.enabled) return; // 꺼 둔 동안에는 읽지도 보내지도 않는다
    const cached = cache.get(rec.text);
    if (cached !== undefined) return finish(rec, el, cached);
    // 글자가 거의 없는 댓글("ㅋㅋ", 이모지만, @아이디만)은 사전에 안 걸리면 AI로 안 보낸다. "닥쳐"처럼 두 글자 공격은 보낸다.
    if (!rec.local.hit && F.normalize(rec.text.replace(/@[\w.]+/g, '')).length < MIN) return finish(rec, el, null);
    // 일반 사이트: 한 낱말짜리(메뉴·탭·버튼 글자), 숫자가 글자보다 많은 줄(날짜·조회수), 화면 읽기 전용으로 숨긴 글("본문 바로가기")은 AI로 안 보낸다
    if (WEB && !rec.local.hit && (!/\S\s+\S/.test(rec.text) || F.numeric(rec.text) || area(el) < 100)) return finish(rec, el, null);
    // 일반 사이트: AI에는 댓글 자리의 글, 사전에 걸린 글(가리는 대신 바꿔 쓰려고), 말투가 댓글·게시글 같은 짧은 글만 묻는다.
    // 기사 본문·제목·메뉴·표는 사전으로만 본다 — 기기 밖으로 나가지 않는다(F.personal).
    if (WEB && !rec.local.hit && !rec.zone && !F.personal(rec.text)) return finish(rec, el, null);
    if (!settings.hasAi || aiPaused() || noSend()) return finish(rec, el, null);
    rec.status = 'pending';
    render(el);
    lookups.push([el, rec]);
    lookupTimer ||= setTimeout(recall, 0);
  }

  // 판정 기억(배경이 chrome.storage.session에 적어 둔 것)에서 먼저 찾는다. 새로고침한 화면은 서버에 묻지 않고,
  // 흐려지는 일도 없이 바로 같은 결과가 나온다. 열쇠는 글자 그대로의 지문과 길이다(글 전체는 남기지 않는다).
  const jkey = (rec) => `j:${F.exact(rec.text)}`;
  let lookups = [];
  let lookupTimer = 0;
  async function recall() {
    lookupTimer = 0;
    const list = lookups.splice(0);
    const got = await chrome.storage.session.get([...new Set(list.map(([, rec]) => jkey(rec)))]).catch(() => ({})); // 못 읽으면 전부 새로 묻는다
    for (const [el, rec] of list) {
      if (rec.status !== 'pending' || recs.get(el) !== rec) continue;
      const hit = got[jkey(rec)];
      if (hit === undefined) { ask(el, rec); continue; }
      const result = hit === 0 ? CLEAN : hit;
      cache.set(rec.text, result);
      finish(rec, el, result);
    }
  }

  // 한 화면이 서버에 물을 수 있는 글 수: 처음 400개, 그 뒤로는 1초에 하나씩 다시 찬다. 다 쓰면 사전만 본다
  // (글이 끝없이 흐르는 화면 — 실시간 채팅, 장난으로 만든 페이지 — 이 이 기기와 반의 하루 AI 한도를 몇 분 만에 다 쓰지 않게).
  const PAGE_MAX = 400;
  let budget = PAGE_MAX;
  let budgetAt = Date.now();

  function ask(el, rec) {
    if (!asking.has(rec.text)) { // 이미 물어 둔 글에 얹히는 건 새로 묻는 게 아니다
      const now = Date.now();
      budget = Math.min(PAGE_MAX, budget + (now - budgetAt) / 1000);
      budgetAt = now;
      if (budget < 1) return finish(rec, el, null);
      budget--;
    }
    rec.waiting = true;
    waiting++;
    render(el); // 댓글 자리의 글은 답이 올 때까지 흐리게
    toast();
    setTimeout(() => {
      if (rec.status !== 'pending') return;
      rec.timedOut = true;
      finish(rec, el, null);
    }, PENDING_TIMEOUT);
    // 같은 글은 한 화면에서 한 번만 묻는다(서버는 물어본 글마다 "살펴본 글"로 센다). 이미 물어 둔 글이면 그 답을 같이 받는다.
    const same = asking.get(rec.text);
    if (same) return void same.add(el);
    asking.set(rec.text, new Set([el]));
    queue.push(rec.text);
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, queue.length >= BATCH ? 0 : 250);
  }
  const asking = new Map(); // 답을 기다리는 글 → 그 글이 적힌 요소들

  // 답(또는 답 없음)을 그 글을 기다리던 요소 모두에 돌려준다
  function answer(text, result) {
    const els = asking.get(text) || [];
    asking.delete(text);
    for (const el of els) {
      const rec = recs.get(el);
      if (rec?.text === text && (rec.status === 'pending' || (rec.timedOut && !rec.result))) finish(rec, el, result);
    }
  }

  const area = (el) => { const r = el.getBoundingClientRect(); return r.width * r.height; };

  function settle(rec) {
    if (!rec.waiting) return;
    rec.waiting = false;
    waiting--;
  }

  function finish(rec, el, result) {
    rec.status = 'done';
    rec.result = result;
    rec.missed = result === null && Date.now() < aiPausedUntil; // 잠깐 쉬는 동안(한도 말고) 못 물은 글 — 쉬는 시간이 끝나면 다시 묻는다
    settle(rec);
    render(el);
    toast();
  }

  // 쪽지·대화 화면(주소가 /messages, /direct, /dm, /inbox, /chat으로 시작)은 읽지도 않는다: 남과 주고받은 글이다.
  // 주요 메일·은행·관공서·문서 도구·웹 메신저는 manifest exclude_matches로 아예 안 들어간다.
  const PRIVATE = /^\/(direct|messages?|dm|inbox|chat)(\/|$)/i;
  const secret = () => WEB && PRIVATE.test(location.pathname);
  // 비밀번호 칸이 있는 화면의 글은 서버로 보내지 않는다. 사전은 기기 안에서만 도니 욕설은 그대로 가린다
  // (비회원 댓글 비밀번호·옆 로그인 상자 때문에 커뮤니티 글 화면 대부분이 여기에 든다 — 통째로 멈추면 그런 곳에서 아무 일도 안 한다).
  // 보내기 직전에도 다시 본다: 글을 모은 뒤에 로그인 창이 뜰 수 있다.
  const noSend = () => WEB && !!document.querySelector('input[type="password"]');

  // 연결이 잠깐 끊겨 실패한 묶음과 그 뒤 쉬는 동안 본 글은 사전만 본 채로 끝난다. 쉬는 시간이 지나면 한 번 다시 묻는다
  // (안 그러면 새로고침 전까지 "켜져 있는데 안 바뀌는 화면"이 된다). 한도가 찬 날에는 다시 묻지 않는다.
  let retryTimer = 0;
  function retry() {
    if (!chrome.runtime?.id || aiPaused() || !settings.hasAi) return;
    for (const el of document.querySelectorAll(COMMENT)) {
      const r = recs.get(el);
      if (r?.missed && r.status === 'done') { r.missed = false; r.status = 'new'; }
    }
    rerenderAll(); // 'new'로 돌린 글을 다시 지켜본다 — 화면 가까이 있는 것만 다시 나간다
  }

  async function flush() {
    if (secret() || noSend()) return queue.splice(0).forEach((t) => answer(t, null));
    // 그사이 글이 바뀌었거나 사라져 기다리는 요소가 없는 글은 보내지 않는다
    const waited = (t) => [...(asking.get(t) || [])].some((el) => { const r = recs.get(el); return r?.text === t && (r.status === 'pending' || (r.timedOut && !r.result)); });
    const texts = queue.splice(0, BATCH).filter((t) => waited(t) || (asking.delete(t), false));
    if (queue.length) flushTimer = setTimeout(flush, 250);
    if (!texts.length) return;
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'mallang:judge', texts });
    } catch {
      res = { ok: false }; // 확장이 다시 로드됐을 때 등
    }
    // quota: 오늘 쓸 양이 찼다 — 줄 수 있는 판정만 오고 나머지는 비어(null) 온다. 빈 글은 사전으로 보고, 오늘은 더 묻지 않는다.
    // no_key: 선생님 키로 못 물었다 — 저장된 판정만 오고 나머지는 null. 키가 없을 때(NO_KEY)와 같이 30초 쉬었다 다시 묻는다.
    if (res?.ok && !res.quota && !res.no_key) failed = '', troubleTold = '';
    else if (res?.code === 'AUTH') failed = ''; // 반에서 내보내졌다 — 배경이 로그아웃시키고, 사전만으로 이어 간다
    else {
      failed = res?.no_key ? 'NO_KEY' : res?.ok ? 'QUOTA' : res?.code || 'HTTP';
      failedWhy = res?.detail || '';
      if (failed === 'QUOTA') quotaDay = S.serverDay();
      else {
        aiPausedUntil = Date.now() + 30000;
        clearTimeout(retryTimer);
        retryTimer = setTimeout(retry, 30500);
      }
    }
    texts.forEach((t, i) => {
      const r = res?.ok ? res.results[i] ?? null : null; // null: 그 글은 판정이 없다(한도·실패) → 사전으로 본다
      if (res?.ok && (r || !res.no_key)) cache.set(t, r); // 키 때문에 못 물은 글은 기억하지 않는다(쉬는 시간이 끝나면 다시 묻는다)
      answer(t, r);
    });
  }

  // ── 감지 ──────────────────────────────────────────────────

  // 화면 한 장 앞까지 미리 읽어, 스크롤해서 닿을 때는 이미 끝나 있게 한다.
  // 댓글이 자체 스크롤 상자(오른쪽 패널의 div#contents) 안에 있으면 그 상자를 기준으로 재야 미리 읽기가 된다.
  const ios = new Map(); // 기준(스크롤 상자 또는 null=화면) → IntersectionObserver
  function observerFor(el) {
    let root = el.parentElement;
    while (root && root !== document.body) {
      const oy = getComputedStyle(root).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && root.scrollHeight > root.clientHeight + 1) break;
      root = root.parentElement;
    }
    if (root === document.body) root = null;
    if (!ios.has(root)) {
      ios.set(root, new IntersectionObserver(
        (entries) => entries.forEach((e) => e.isIntersecting && enqueue(e.target)),
        { root, rootMargin: '100% 0px' }
      ));
    }
    return ios.get(root);
  }
  function watch(el, rec) {
    rec.io?.unobserve(el);
    rec.io = observerFor(el);
    rec.io.observe(el);
  }

  // 인스타그램 댓글은 시간 링크가 든 줄 옆 칸이 본문이다. 답글은 이 묶음 밖에 있어 함께 가려지지 않는다.
  //   로그인 안 함: <머리: 아이디 · 시간> <본문>     로그인: <h3 아이디> <본문> <시간 · 좋아요 · 답글 달기>
  function tagInstagram() {
    for (const t of document.querySelectorAll('a[href*="/c/"] time')) {
      const head = t.closest('a').parentElement.parentElement;
      let body = head.nextElementSibling || head.previousElementSibling;
      if (body?.classList.contains('ml-block')) body = body.previousElementSibling;
      if (!body || body.hasAttribute('data-ml-body') || body.classList.contains('ml-block')) continue;
      head.parentElement.setAttribute('data-ml-c', '');
      body.setAttribute('data-ml-body', '');
    }
  }

  // 일반 사이트: 글자가 든 가장 안쪽 블록(p·li·td·div…)이 한 단위다. 안에 다른 블록이 없으면 그 블록을 그대로 표시만 해 두고,
  // 블록과 글자가 섞여 있거나(<div>글<div>…</div></div>) <br>로 줄만 나눈 긴 본문이면 블록·<br> 사이 한 줄씩 span으로 감싼다.
  // 요소 하나로 된 줄은 옮기지 않고 표시만 한다. 글자 노드가 낀 줄은 여전히 감싼다 — React 같은 화면 틀이 그 글자 노드를 직접 지우거나
  // 앞에 끼우면 어긋날 수 있다. 꺼 둔 동안에는 감싸지 않는다(문제가 생긴 사이트에서는 끄면 새로고침 뒤부터 손대지 않는다).
  const BLOCK = new Set('P DIV LI DD DT TD TH BLOCKQUOTE H1 H2 H3 H4 H5 H6 FIGCAPTION FIGURE ARTICLE SECTION MAIN ASIDE HEADER FOOTER FORM UL OL DL TABLE THEAD TBODY TR DETAILS SUMMARY FIELDSET CENTER BODY'.split(' '));
  const BLOCK_SEL = [...BLOCK].join(',');
  const SKIP = 'script,style,noscript,template,textarea,input,select,code,pre,svg,math,iframe,canvas,video,audio,nav,button,[contenteditable]:not([contenteditable="false"]),[role=navigation],[role=menu],[role=menubar],[role=tablist],[data-ml-c],.ml-block,.ml-coach,.ml-status,.ml-gate,.ml-toast';
  // 한 단위에 통째로 들어가면 안 되는 것: 보이는 글이 아니거나(script·style) 건드리면 안 되는 것(입력칸·버튼·재생기).
  // 이런 게 든 요소는 단위가 되지 않고 그 사이 글자 줄만 단위가 된다 — 입력 상자를 흐리거나 옮기지 않고, 채워진 글·버튼 글자·script 원문을 읽지 않는다.
  const HOLDS = 'input,textarea,select,button,iframe,video,audio,canvas,object,embed,pre,script,style,noscript,[contenteditable]:not([contenteditable="false"])';
  const INNER = `${BLOCK_SEL},${HOLDS},[data-ml-c]`;
  const edge = (n) => n.nodeType === 1 && (BLOCK.has(n.tagName) || n.tagName === 'BR' || n.matches(SKIP) || !!n.querySelector(INNER));
  // flex·grid 상자 바로 아래 요소는 span·a여도 한 칸이다. 다른 칸과 한 줄로 묶어 옮기면 배치가 깨진다.
  let cellMemo = new Map(); // tagWeb 한 번 도는 동안만 쓴다
  const cells = (el) => {
    if (!el) return false;
    if (!cellMemo.has(el)) cellMemo.set(el, /flex|grid/.test(getComputedStyle(el).display));
    return cellMemo.get(el);
  };

  // 표시해 둔 문단 안에 나중에 블록이 생기면(빈 목록 글자 자리에 댓글이 들어오는 등) 더는 한 단위가 아니다.
  // 표시와 감싼 것을 걷어 tagWeb이 안쪽을 다시 나누게 한다. 말랑이 줄로 감싼 span("line")은 그대로 둔다.
  function untagGrown() {
    for (const el of document.querySelectorAll('[data-ml-c=""]')) {
      if (!el.querySelector(BLOCK_SEL) || ![...el.querySelectorAll(BLOCK_SEL)].some((b) => !b.closest(OURS))) continue;
      const rec = recs.get(el);
      if (rec) { rec.io?.unobserve(el); settle(rec); recs.delete(el); }
      el.querySelectorAll('.ml-block, .ml-chip').forEach((n) => n.remove());
      const body = el.querySelector(':scope > [data-ml-body]');
      body?.replaceWith(...body.childNodes);
      el.classList.remove('ml-hold', 'ml-replaced');
      el.removeAttribute('data-ml-c');
      delete el.dataset.mlSig;
    }
  }

  function tagWeb() {
    cellMemo = new Map();
    const texts = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.nodeType === 1
        ? (n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP)
        : (n.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
    });
    while (w.nextNode()) texts.push(w.currentNode);
    for (const t of texts) {
      if (!t.isConnected || t.parentElement.closest('[data-ml-c]')) continue;
      let block = t.parentElement;
      // 블록까지 올라가되, 입력칸·블록을 품은 인라인 요소(<label>내용 <textarea>)와 flex·grid의 칸에서는 멈춘다
      while (!BLOCK.has(block.tagName) && !block.querySelector(INNER) && !cells(block.parentElement)) block = block.parentElement;
      const leaf = block !== document.body && !block.querySelector(INNER) &&
        (block.textContent.length <= 500 || !block.querySelector('br'));
      if (leaf) {
        block.setAttribute('data-ml-c', '');
        continue;
      }
      let a = t;
      while (a.parentNode !== block) a = a.parentNode;
      let b = a;
      if (!cells(block)) { // 칸을 나누는 상자에서는 옆 칸을 같이 묶지 않는다
        while (a.previousSibling && !edge(a.previousSibling)) a = a.previousSibling;
        while (b.nextSibling && !edge(b.nextSibling)) b = b.nextSibling;
      }
      const nodes = [a];
      while (nodes.at(-1) !== b) nodes.push(nodes.at(-1).nextSibling);
      if (nodes.map((n) => n.textContent).join('').trim().length < 2) continue;
      // 요소 하나가 한 줄이면 옮기지 않고 표시만 한다(바꿀 때 bodyOf가 안쪽을 감싼다) — 화면 틀이 그 요소를 지우거나 옮겨도 어긋나지 않는다
      if (nodes.length === 1 && a.nodeType === 1 && !a.querySelector(INNER)) { a.setAttribute('data-ml-c', ''); continue; }
      const unit = document.createElement('span');
      unit.setAttribute('data-ml-c', 'line'); // 말랑이 감싼 줄(원래 있던 요소에 표시만 한 것과 구별한다)
      const body = document.createElement('span');
      body.setAttribute('data-ml-body', '');
      a.before(unit);
      body.append(...nodes);
      unit.append(body);
    }
  }

  // 일반 사이트의 댓글 자리인지. 본문 전체를 감싼 body·main·article에 붙은 이름(예: comments-open)은 치지 않는다.
  function inZone(el) {
    if (!WEB) return true;
    const z = el.closest(ZONE);
    return !!z && !z.matches('html, body, main, article');
  }

  // 인스타그램(과 서버가 그린 화면을 React 등이 이어받는 사이트)은 그동안 DOM을 건드리면 오류(#418)를 내고 화면을 새로 그린다. 이어받을 시간을 준다.
  let ready = YT;
  if (!YT) {
    // 광고가 많은 사이트는 load가 한참 늦으니 늦어도 5초 뒤에는 시작한다
    const go = () => {
      if (ready) return;
      ready = true;
      scan();
      CSS.highlights?.delete('ml-early'); // scan()이 사전에 걸린 글을 제대로 가렸으니 임시 가림은 걷는다
    };
    document.readyState === 'complete' ? setTimeout(go, 1000) : addEventListener('load', () => setTimeout(go, 1000), { once: true });
    // 문서가 열리자마자(document_start) 시작하니 5초는 글을 다 받은 뒤부터 센다(받는 중·이어받기 전에 DOM을 건드리지 않게)
    const late = () => setTimeout(go, 5000);
    document.readyState === 'loading' ? addEventListener('DOMContentLoaded', late, { once: true }) : late();
  }

  // 준비를 기다리는 동안에도 사전에 걸리는 글이 그대로 보이면 안 된다. DOM은 못 건드리니,
  // DOM을 바꾸지 않는 글자 강조(CSS Custom Highlight)로 그 글자만 지워 둔다(content.css의 ::highlight(ml-early)).
  const earlyClean = new WeakMap(); // 글자 노드 → 사전에 안 걸린 그때의 글자(안 바뀌었으면 다시 대 보지 않는다 — 준비 전까지 변화마다 문서 전체를 다시 훑기 때문)
  function early() {
    if (ready || !WEB || !settings.enabled || !document.body || !globalThis.Highlight || secret()) return;
    const marks = new Highlight();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const n = w.currentNode;
      if (earlyClean.get(n) === n.data) continue;
      if (n.data.trim().length < 2 || n.parentElement.closest(SKIP) || !F.check(n.data).hit) { earlyClean.set(n, n.data); continue; }
      const range = new Range();
      range.selectNodeContents(n);
      marks.add(range);
    }
    CSS.highlights.set('ml-early', marks);
  }

  function scan() {
    if (!chrome.runtime?.id) return teardown();
    if (!ready) return early();
    if (IG) tagInstagram();
    // 꺼 둔 동안과, 본문 전체가 편집 칸인 문서(편집기 iframe)에서는 나누지 않는다
    if (WEB && settings.enabled && document.body && !document.body.isContentEditable && !secret()) { untagGrown(); tagWeb(); }
    const hits = [];
    for (const el of document.querySelectorAll(COMMENT)) {
      const text = textOf(el);
      const rec = recs.get(el);
      if (rec && rec.text === text) continue;
      // 일반 사이트: 같은 자리에서 숫자만 바뀐 글("3분 전"→"4분 전", "12/300자", "좋아요 13")은 같은 글로 본다.
      // 다시 묻지도 흐리지도 세지도 않는다. 사이트가 다시 그리며 말랑 블록을 지웠으면 render가 되살린다.
      if (rec && WEB && rec.text.replace(/\d+/g, '0') === text.replace(/\d+/g, '0')) { render(el); continue; }
      if (rec) {
        // 유튜브가 요소를 다른 댓글로 재활용했다
        rec.io?.unobserve(el);
        settle(rec);
        el.querySelectorAll('.ml-block, .ml-chip').forEach((n) => n.remove());
        el.classList.remove('ml-hold', 'ml-replaced');
        delete el.dataset.mlSig;
      }
      if (!text) continue;
      const fresh = {
        text, fp: F.fingerprint(text), local: F.check(text), zone: inZone(el),
        status: 'new', result: null, showOrig: false, open: false, counted: false, waiting: false,
      };
      recs.set(el, fresh);
      // 일반 사이트에서 글자가 계속 바뀌는 글(흘러나오는 답변·초 단위 시계)은 1.5초 동안 그대로일 때만 AI에 묻는다. 사전 가림은 아래에서 바로 한다.
      if (rec && WEB) setTimeout(() => chrome.runtime?.id && recs.get(el) === fresh && watch(el, fresh), 1500);
      else watch(el, fresh);
      if (fresh.local.hit) hits.push(el);
    }
    hits.forEach(render); // 사전에 걸린 글은 화면에 닿기를 기다리지 않고 바로 가린다(스타일 읽기를 다 끝낸 뒤 한꺼번에 쓴다)
    updateHeader();
    toast();
  }

  function rerenderAll() {
    for (const el of document.querySelectorAll(COMMENT)) {
      const rec = recs.get(el);
      if (!rec) continue;
      if (rec.status === 'new' && settings.enabled) watch(el, rec);
      render(el);
    }
    updateHeader();
  }

  // 새로 뜬 글은 화면에 그려지기 전에 바로 본다(사전에 걸리는 글이 한 번도 안 보이게). 그 뒤 0.2초 동안 생긴 변화는 모아서 한 번에 본다.
  // 말랑이 붙인 것(칩·카드·알약) 때문에 생긴 변화는 다시 보지 않는다.
  const inOurs = (n) => !!(n.nodeType === 1 ? n : n.parentElement)?.closest(OURS);
  const ours = (r) => inOurs(r.target) ||
    (r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every((n) => n.nodeType === 1 && n.matches(OURS)));
  let scanTimer = 0;
  let dirty = false;
  let earlyFrame = 0;
  const mo = new MutationObserver((records) => {
    if (records.every(ours)) return;
    // 준비 전에는 새 글자만 보면 되니 0.2초씩 모으지 않고, 다음 화면이 그려지기 직전에 한 번 본다(사전에 걸리는 글이 비치지 않게)
    if (!ready) return void (earlyFrame ||= requestAnimationFrame(() => { earlyFrame = 0; scan(); }));
    if (scanTimer) return void (dirty = true);
    scan();
    scanTimer = setTimeout(function again() {
      scanTimer = 0;
      if (!dirty) return;
      dirty = false;
      scan();
      scanTimer = setTimeout(again, 200);
    }, 200);
  });

  // 확장을 새로고침하면 이미 열려 있던 탭의 이 스크립트는 크롬 API를 못 쓴다.
  // 반쯤 고장 난 화면을 남기지 않게 손을 떼고 원래 화면으로 되돌린다(새 버전은 탭을 새로고침하면 붙는다).
  function teardown() {
    mo.disconnect();
    ios.forEach((io) => io.disconnect());
    hideToast();
    CSS.highlights?.delete('ml-early');
    document.querySelectorAll(OURS).forEach((n) => n.remove());
    document.querySelectorAll('.ml-hold, .ml-replaced').forEach((n) => n.classList.remove('ml-hold', 'ml-replaced'));
    document.querySelectorAll('[data-ml-gated]').forEach((n) => n.removeAttribute('data-ml-gated'));
  }

  document.addEventListener('yt-navigate-finish', () => {
    videoCount = 0;
    told = 0;
    countedFp.clear();
    updateHeader();
  });

  // ── 클릭 ──────────────────────────────────────────────────

  document.addEventListener('click', (e) => {
    if (!e.isTrusted) return; // 페이지 스크립트가 대신 누른 클릭은 받지 않는다(가린 글을 페이지가 펴거나, 예외 목록·반 숫자를 바꾸지 못하게)
    const btn = e.target.closest?.('[data-ml]');
    const el = btn?.closest(COMMENT);
    const rec = el && recs.get(el);
    if (!rec) return;
    e.preventDefault();
    e.stopPropagation();
    const act = btn.dataset.ml;
    if (act === 'toggle') rec.open = !rec.open;
    if (act === 'flip') rec.showOrig = !rec.showOrig;
    if (act === 'show') { rec.showOrig = true; rec.open = false; }
    if (act === 'hide') { rec.showOrig = false; rec.open = false; }
    if (act === 'ok') {
      rec.open = false;
      settings.exceptions.add(rec.fp);
      chrome.storage.local.set({ exceptions: [...settings.exceptions] });
      bump('flagged'); // 말랑이 잘못 바꿨다고 알려 준 횟수
    }
    render(el);
  }, true);

  // ── 설정 ──────────────────────────────────────────────────

  const WATCH = [...S.KEYS, 'exceptions', 'aiStatus'];

  // → 방금 로그인했는지(사전만으로 처리했던 글을 AI로 다시 봐야 하는지)
  function applySettings(s) {
    const hadAi = settings.hasAi;
    Object.assign(stored, s);
    Object.assign(settings, S.effective(stored));
    if ('exceptions' in s) settings.exceptions = new Set(s.exceptions || []);
    if ('aiStatus' in s) {
      const e = (settings.aiError = s.aiStatus && !s.aiStatus.ok ? s.aiStatus : null);
      // 다른 탭이 "오늘 쓸 양을 다 썼다"는 답을 받았으면 이 탭도 같이 쉰다
      quotaDay = e?.code === 'QUOTA' ? S.serverDay(e.at) : '';
      if (!e) aiPausedUntil = 0;
    }
    return settings.hasAi && !hadAi;
  }

  chrome.storage.local.get(WATCH).then((s) => {
    applySettings({ exceptions: [], ...s });
    // 설정을 읽은 뒤에 지켜보기 시작한다(꺼 둔 기기에서 기본값 "켜짐"으로 가리지 않게)
    mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    scan();
  });
  chrome.storage.onChanged.addListener((changes, where) => {
    if (where !== 'local') return; // 판정 기억(session)이 바뀔 때마다 다시 그릴 필요는 없다
    const s = {};
    for (const k of WATCH) if (k in changes) s[k] = changes[k].newValue;
    if (!Object.keys(s).length) return;
    const before = `${settings.enabled}|${settings.level}`;
    const loggedIn = applySettings(s);
    if ('aiStatus' in s) queueHeader();
    if (loggedIn) {
      cache.clear();
      for (const el of document.querySelectorAll(COMMENT)) { const r = recs.get(el); if (r && !r.result) r.status = 'new'; }
    }
    if (loggedIn || 'exceptions' in s || before !== `${settings.enabled}|${settings.level}`) {
      scan(); // 꺼 둔 동안 나누지 않은 글을 다시 켰을 때 이어서 본다
      rerenderAll();
    }
  });

  globalThis.MallangContent = {
    settings, aiPaused, bump, THRESHOLD, IMG, inZone,
    secret: () => secret() || noSend(), // 작성 도우미도 이런 화면에서는 쓰는 글을 보내지 않는다(사전으로만 본다)
    // 쓰는 중인 글(draft)은 서버가 판정을 남기지도, 살펴본 글로 세지도 않는다
    judgeDraft: (text) => chrome.runtime.sendMessage({ type: 'mallang:judge', texts: [text], draft: true }),
  };
})();
