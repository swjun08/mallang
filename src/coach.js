// 작성 도우미(답글 코치): 댓글 입력창에서 손을 멈추면(1.2초) 쓴 글을 한 번 보고, 공격적이면 바꿔 쓸 문장을 제안한다.
// 그동안은 말랑이 게시 버튼(유튜브 "댓글", 인스타그램 "게시")을 가리고, 누르거나 올리는 키(인스타그램 Enter, 유튜브 Ctrl+Enter)를 치면 왜 멈췄는지 한 번 말해 준다.
// 올리는 걸 막지는 않는다(올릴지는 쓰는 사람이 정한다) — 올리려다 멈춘 글은 "그대로 쓰기" 한 번이면 그 자리에서 올라가고,
// 아직 쓰는 중에 누르면 제안만 닫히고 버튼이 돌아온다. 다시 묻지 않는다.
// 입력창: 유튜브는 #contenteditable-root(contenteditable), 인스타그램은 form 안의 textarea,
// 일반 사이트는 댓글 칸으로 보이는 form 안의 textarea만(commentBox) — 검색창·문의·상담·과제 칸은 읽지 않는다.
(() => {
  const F = globalThis.MallangFilter;
  const C = globalThis.MallangContent;
  const IG = location.hostname.endsWith('instagram.com');
  const IDLE = 1200;
  const MAX = 500; // 이보다 긴 글(과제·신청서 같은 긴 글쓰기)은 댓글이 아니라고 보고 읽지 않는다
  const dismissed = new Set(); // "그대로 쓰기"를 누른 글
  const seen = new Map(); // 글 → 판별 결과
  let timer = 0;
  let current = null; // 지금 떠 있는 코치(한 번에 하나)
  let gate = null; // 게시 버튼 대신 놓은 말랑 버튼(가린 원래 버튼은 gate.btn)
  let tried = ''; // 올리려다 멈춘 글(가린 버튼을 눌렀거나 올리는 키를 쳤다) — 이 글의 "그대로 쓰기"는 바로 올린다
  const valueOf = (root) => ('value' in root ? root.value : root.innerText).trim();

  // 일반 사이트에서는 "댓글 칸"만 본다: 댓글 자리 안이거나, 칸·form의 이름표에 댓글·답글이라고 적힌 textarea.
  // 검색창(구글은 form[role=search] 안의 textarea), 문의·상담·신고·과제 글은 읽지도 보내지도 않는다.
  // 이름표가 전혀 없는 댓글 칸에서는 도우미가 뜨지 않는다 — 읽지 않는 쪽으로 틀리는 편을 고른다.
  const BOX = /댓글|답글|덧글|comment|reply|cmt/i;
  function commentBox(t) {
    const form = t.matches?.('textarea') && t.closest('form');
    if (!form || t.getAttribute('role') === 'combobox' || t.getAttribute('role') === 'searchbox' || t.closest('[role=search]')) return false;
    return C.inZone(t) || BOX.test([...['aria-label', 'placeholder', 'name', 'id', 'class'].map((a) => t.getAttribute(a)),
      ...['id', 'name', 'class', 'action'].map((a) => form.getAttribute(a))].join(' '));
  }

  // 반 순위에 보내는 숫자: 말을 건 횟수(coach_shown)와, 그 뒤 어떻게 됐는지 하나
  //   coach_fixed "바꾸기" · coach_kept "그대로 쓰기" · coach_edited 스스로 고쳐서 공격적인 말이 없어짐
  // 말을 건 뒤 결과가 나기 전까지가 한 번이다. 같은 글로 다시 걸리면 또 세지 않는다.
  let talk = null; // 결과를 기다리는 중이면 { counts }
  const counted = new Set(); // 이미 한 번 센 글
  function outcome(key) {
    if (talk?.counts) C.bump(key);
    talk = null;
  }

  document.addEventListener('input', (e) => {
    const root = e.target.closest?.('#contenteditable-root') || (commentBox(e.target) ? e.target : null);
    if (!root) return;
    clearTimeout(timer);
    timer = setTimeout(() => check(root), IDLE);
  }, true);

  async function check(root) {
    const text = valueOf(root);
    const box = root.closest('ytd-commentbox') || root.closest('form') || root.parentElement;
    // 인스타그램 DM(/direct)은 댓글이 아니라 둘이 주고받는 글이다 — 읽지 않는다
    if (IG && location.pathname.startsWith('/direct')) return;
    if (!C.settings.enabled || text.length < 2 || text.length > MAX || dismissed.has(text)) return show(box, null);
    let r = seen.get(text);
    if (r === undefined) {
      const local = F.check(text);
      r = local.hit ? { severity: 3, type: local.type, keep: false, rewrite: '' } : null;
      // 비밀번호 칸이 있는 화면에서는 쓰는 글도 AI로 보내지 않는다(사전으로만 본다)
      if (C.settings.hasAi && !C.aiPaused() && !C.secret()) {
        const res = await C.judgeDraft(text).catch(() => null);
        const ai = res?.ok && res.results[0];
        if (ai && (ai.severity > 0 || !local.hit)) r = ai; // 사전에 걸린 글은 AI가 괜찮다고 해도 사전 판정을 둔다
      }
      seen.set(text, r);
    }
    if (valueOf(root) !== text) return; // 그새 더 썼다
    const strong = r && r.severity >= C.THRESHOLD[C.settings.level];
    if (!strong) outcome('coach_edited');
    show(box, strong ? { root, text, r } : null);
  }

  function clear() {
    current?.remove();
    current = null;
    gate?.btn.removeAttribute('data-ml-gated');
    gate?.remove();
    gate = null;
  }

  function show(box, s) {
    clear();
    if (!s) return;
    if (!talk) {
      talk = { counts: !counted.has(s.text) };
      counted.add(s.text);
      if (talk.counts) C.bump('coach_shown');
    }
    const usable = s.r.keep && s.r.rewrite && !F.check(s.r.rewrite).hit;
    const form = box.tagName === 'FORM';
    const el = document.createElement('div');
    el.className = form ? (IG ? 'ml-coach ml-coach--ig' : 'ml-coach ml-coach--ig ml-coach--web') : 'ml-coach';
    el.innerHTML = `<img alt="" src="${C.IMG('surprised')}"><div class="ml-coach-bubble"><span class="ml-coach-msg"></span>
      ${usable ? '<div class="ml-coach-sug"></div>' : ''}
      <div class="ml-actions">${usable ? '<button type="button" class="ml-btn ml-btn--ink" data-c="use">바꾸기</button>' : ''}
      <button type="button" class="ml-btn ml-btn--ghost" data-c="keep">그대로 쓰기</button></div></div>`;
    // 무엇이 문제인지 먼저 말한다: "욕설이 들어 있어요." / "외모 비하가 들어 있어요."
    const type = s.r.type && s.r.type !== '없음' ? s.r.type : '공격적인 말';
    const ga = (type.charCodeAt(type.length - 1) - 0xac00) % 28 ? '이' : '가';
    const msg = el.querySelector('.ml-coach-msg');
    msg.textContent = `${type}${ga} 들어 있어요. ` + (usable
      ? 'AI가 이렇게 고쳐 봤어요. 하고 싶은 말은 그대로예요.'
      : '읽는 사람에게 상처가 될 수 있어요. 한 번만 더 생각해 볼까요?');
    // 가린 게시 버튼을 누르면(또는 Enter): 왜 멈췄는지와, 그대로 올리는 방법을 말하고 말풍선을 흔들어 눈에 띄게
    const stopped = `${type}${ga} 들어 있어서 한 번 멈췄어요. ` + (usable
      ? '바꾸기를 누르면 고친 글로 바뀌고, 그대로 쓰기를 누르면 이대로 바로 올라가요.'
      : '고쳐 쓰거나, 그대로 쓰기를 누르면 이대로 바로 올라가요.');
    if (tried === s.text) msg.textContent = stopped; // 같은 글로 제안을 다시 그려도(줄만 바꿨을 때 등) 멈춘 상태를 잊지 않는다
    s.explain = () => {
      tried = s.text;
      msg.textContent = stopped;
      el.classList.remove('ml-coach--nudge');
      void el.offsetWidth; // 연달아 눌러도 다시 흔들리게
      el.classList.add('ml-coach--nudge');
    };
    if (usable) el.querySelector('.ml-coach-sug').textContent = s.r.rewrite;
    el.addEventListener('click', (e) => {
      if (!e.isTrusted) return; // 페이지 스크립트가 대신 누른 클릭은 받지 않는다
      const act = e.target.closest('[data-c]')?.dataset.c;
      if (!act) return;
      e.stopPropagation();
      outcome(act === 'use' ? 'coach_fixed' : 'coach_kept');
      if (act === 'use') replace(s.root, s.r.rewrite);
      else dismissed.add(s.text);
      const post = act === 'keep' && tried === s.text && gate?.btn;
      tried = '';
      clear();
      // 올리려다 멈춘 글이면 원래 게시 버튼을 대신 눌러 준다(한 번 더 누르게 하지 않는다)
      if (post) (post.querySelector('button, [role="button"]') || post).click();
    });
    current = el;
    current.root = s.root;
    gateSubmit(box, s);
    // 인스타그램: 입력 줄(아바타·입력창이 가로로 놓인 칸) 바로 위. 일반 사이트: 입력칸 바로 아래.
    if (form) IG ? (box.closest('section') || box.parentElement).before(el) : s.root.after(el);
    else {
      const footer = box.querySelector('#footer');
      footer ? footer.before(el) : (box.querySelector('#creation-box') || s.root).after(el);
    }
    // 입력칸이 화면 맨 아래에 있으면 제안이 화면 밖에 생긴다. 보이는 데까지만 살짝 올린다(이미 다 보이면 그대로).
    el.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  // 유튜브(ytd-commentbox) #submit-button, 인스타그램 "게시" 버튼만 숨기고 그 자리에 말랑 버튼을 둔다.
  // React가 버튼을 다시 그려도 지워지지 않게 class 대신 data 속성으로 숨긴다.
  // 그 밖의 사이트에서는 버튼 글자가 "게시"여도 가리지 않고 제안만 한다(버튼 모양을 모르는 곳에서 글 올리기를 망가뜨리지 않게).
  function gateSubmit(box, s) {
    const btn = box.tagName === 'FORM'
      ? IG && [...box.querySelectorAll('button, [role="button"]')].find((b) => /^(게시|Post)$/.test(b.textContent.trim()))
      : box.querySelector('#submit-button');
    if (!btn) return;
    btn.setAttribute('data-ml-gated', '');
    gate = document.createElement('button');
    gate.type = 'button';
    gate.className = 'ml-gate';
    gate.innerHTML = `<img alt="" src="${C.IMG('surprised')}">잠깐`;
    gate.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      s.explain();
    });
    gate.btn = btn;
    gate.root = s.root;
    gate.explain = s.explain;
    btn.after(gate);
  }

  // 가려 둔 동안은 올리는 키도 한 번 멈추고 이유를 말한다: 인스타그램은 Enter, 유튜브는 Ctrl/⌘+Enter.
  // 유튜브의 그냥 Enter는 줄바꿈이라 그대로 둔다(한글 조합 중 Enter도 그대로).
  document.addEventListener('keydown', (e) => {
    if (!gate || e.target !== gate.root || e.key !== 'Enter' || e.isComposing) return;
    if (IG ? e.shiftKey : !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    e.stopPropagation();
    gate.explain();
  }, true);

  // 제안을 본 채로 그냥 올렸으면(버튼을 가리지 않는 일반 사이트) "그대로 쓰기"와 같다
  document.addEventListener('submit', (e) => {
    if (!current || !e.target.contains?.(current.root)) return;
    outcome('coach_kept');
    clear();
  }, true);

  // execCommand는 오래된 API지만, 유튜브·인스타그램 입력창이 "사람이 친 것"으로 알아듣게(댓글·게시 버튼 활성화 등) 하는 가장 짧은 길이다.
  function replace(root, text) {
    root.focus();
    if ('value' in root) {
      root.select();
      return document.execCommand('insertText', false, text);
    }
    const range = document.createRange();
    range.selectNodeContents(root);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('insertText', false, text);
  }
})();
