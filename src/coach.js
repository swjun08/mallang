// 작성 도우미(답글 코치): 댓글 입력창에서 손을 멈추면(1.2초) 쓴 글을 한 번 보고, 공격적이면 바꿔 쓸 문장을 제안한다.
// 그동안은 말랑이 게시 버튼(유튜브 "댓글", 인스타그램 "게시")을 가리고, 누르거나 올리는 키(인스타그램 Enter, 유튜브 Ctrl+Enter)를 치면 왜 멈췄는지 한 번 말해 준다.
// 하고 싶은 말이 남은 글은 올리는 걸 막지 않는다(올릴지는 쓰는 사람이 정한다) — 올리려다 멈춘 글은 "그대로 쓰기" 한 번이면 그 자리에서 올라가고,
// 아직 쓰는 중에 누르면 제안만 닫히고 버튼이 돌아온다. 다시 묻지 않는다.
// 공격을 빼면 남는 말이 없는 글(keep: false)은 올리지 못한다: "그대로 쓰기"가 없고, 일반 사이트도 그 form의 게시 버튼을 가리고 제출을 막는다.
// 고쳐서 다시 본 판정이 통과하거나 글을 다 지우면 풀린다.
// 판정 전에 바로 올리면(게시 버튼·form 제출·올리는 키) 그 자리에서 판정하고, 막을 글이 아니면 그대로 다시 올린다.
// 입력창: 유튜브는 #contenteditable-root(contenteditable), 인스타그램은 form 안의 textarea,
// 일반 사이트는 댓글 칸으로 보이는 form 안의 textarea만(commentBox) — 검색창·문의·상담·과제 칸은 읽지 않는다.
(() => {
  const F = globalThis.MallangFilter;
  const C = globalThis.MallangContent;
  const IG = location.hostname.endsWith('instagram.com');
  const IDLE = 1200;
  const WAIT = 4000; // 판정 전에 올리려던 글은 서버를 이만큼만 기다리고, 늦으면 사전으로 정한다
  const MAX = 500; // 이보다 긴 글(과제·신청서 같은 긴 글쓰기)은 댓글이 아니라고 보고 읽지 않는다
  const dismissed = new Set(); // "그대로 쓰기"를 누른 글
  const fixed = new Set(); // "바꾸기"로 넣은 문장 — 다시 보는 동안에도 올리기를 붙잡지 않는다
  const seen = new Map(); // 글 → 판별 결과(묻는 중이면 Promise)
  let timer = 0;
  let current = null; // 지금 떠 있는 코치(한 번에 하나)
  let gate = null; // 게시 버튼 대신 놓은 말랑 버튼(가린 원래 버튼들은 gate.btns)
  let tried = ''; // 올리려다 멈춘 글(가린 버튼을 눌렀거나 올리는 키를 쳤다) — 이 글의 "그대로 쓰기"는 바로 올린다
  let pass = false; // 붙잡았던 올리기를 다시 보내는 중 — 다시 붙잡지 않는다
  let holding = false; // 판정 전에 올리려던 글을 보는 중 — 그새 또 눌러도 한 번만 올린다
  const valueOf = (root) => ('value' in root ? root.value : root.innerText).trim();
  const boxOf = (root) => root.closest('ytd-commentbox') || root.closest('form') || root.parentElement;
  const rootOf = (t) => t.closest?.('#contenteditable-root') || (commentBox(t) ? t : null);
  const strong = (r) => !!r && r.severity >= C.THRESHOLD[C.settings.level];
  const blocks = (r) => strong(r) && r.keep === false; // 공격을 빼면 남는 말이 없다 → 올리지 못한다
  const send = (b) => (b.querySelector('button, [role="button"]') || b).click();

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
  const formRoot = (form) => [...form.querySelectorAll('textarea')].find(commentBox);

  // 댓글 칸의 게시 버튼: 유튜브 #submit-button, 인스타그램 "게시",
  // 그 밖의 form은 제출 버튼(type=submit, type 없는 button)이나 글자가 등록·게시·올리기·댓글 같은 버튼
  const SEND = /^(등록|게시|올리기|댓글|답글|작성|post|submit|reply|comment)/i;
  function sendButtons(box) {
    if (box.tagName !== 'FORM') return [box.querySelector('#submit-button')].filter(Boolean);
    const all = [...box.querySelectorAll('button, input[type=submit], [role="button"]')].filter((b) => !b.closest('.ml-coach, .ml-gate'));
    if (IG) return all.filter((b) => /^(게시|Post)$/.test(b.textContent.trim())).slice(0, 1);
    return all.filter((b) => b.matches('[type=submit], button:not([type])') || SEND.test(b.textContent.trim()));
  }

  // 반 순위에 보내는 숫자: 말을 건 횟수(coach_shown)와, 그 뒤 어떻게 됐는지 하나
  //   coach_fixed "바꾸기" · coach_kept "그대로 쓰기" · coach_edited 스스로 고쳐서 공격적인 말이 없어지거나 막힌 글이 통과함
  // 말을 건 뒤 결과가 나기 전까지가 한 번이다. 같은 글로 다시 걸리면 또 세지 않는다. 막힌 글은 "그대로 쓰기"가 없어 coach_kept로 끝나지 않는다.
  let talk = null; // 결과를 기다리는 중이면 { counts, block }
  const counted = new Set(); // 이미 한 번 센 글
  function outcome(key) {
    if (talk?.counts) C.bump(key);
    talk = null;
  }
  // 말을 건 채로 올렸다: 막힌 글을 고쳐 통과했거나 공격적인 말이 없어졌으면 스스로 고친 것, 아니면 "그대로 쓰기"와 같다
  function posted(text) {
    outcome(talk?.block || !strong(seen.get(text)) ? 'coach_edited' : 'coach_kept');
    clear();
  }

  document.addEventListener('input', (e) => {
    const root = rootOf(e.target);
    if (!root) return;
    clearTimeout(timer);
    timer = setTimeout(() => check(root), IDLE);
  }, true);

  // 같은 글은 한 번만 묻는다. 묻는 동안은 Promise를 두어, 손을 멈춘 글과 판정 전에 올리려던 글이 같은 답을 기다린다.
  function verdict(text) {
    if (!seen.has(text)) {
      seen.set(text, judge(text).catch(() => null).then((r) => {
        seen.set(text, r);
        return r;
      }));
    }
    return Promise.resolve(seen.get(text));
  }

  // 사전으로만 본 판정: 욕을 빼고 남는 글자가 거의 없어야(4자 아래) 남길 말이 없는 글로 본다("존나 재밌네 다음 편 언제 나와요"는 막지 않는다)
  function local(text) {
    const l = F.check(text);
    return l.hit ? { severity: 3, type: l.type, keep: l.rest >= 4, rewrite: '' } : null;
  }

  async function judge(text) {
    let r = local(text);
    // 비밀번호 칸이 있는 화면에서는 쓰는 글도 AI로 보내지 않는다(사전으로만 본다)
    if (C.settings.hasAi && !C.aiPaused() && !C.secret()) {
      const res = await C.judgeDraft(text).catch(() => null);
      const ai = res?.ok && res.results[0];
      if (ai && (ai.severity > 0 || !r)) r = ai; // 사전에 걸린 글은 AI가 괜찮다고 해도 사전 판정을 둔다
    }
    return r;
  }

  // 지금 쓴 글을 올려도 되는지: free(올려도 됨) · wait(아직 판정 전) · block(막을 글)
  // 확장이 다시 로드된 뒤의 이 스크립트(content.js가 손을 뗀 화면)는 올리기를 붙잡지 않는다
  function state(root) {
    const text = valueOf(root);
    if (!chrome.runtime?.id || !C.settings.enabled || text.length < 2 || text.length > MAX || dismissed.has(text) || (IG && location.pathname.startsWith('/direct'))) return 'free';
    const r = seen.get(text);
    if (r === undefined || r instanceof Promise) return fixed.has(text) ? 'free' : 'wait';
    return blocks(r) ? 'block' : 'free';
  }

  async function check(root) {
    const text = valueOf(root);
    const box = boxOf(root);
    // 인스타그램 DM(/direct)은 댓글이 아니라 둘이 주고받는 글이다 — 읽지 않는다
    if (IG && location.pathname.startsWith('/direct')) return;
    if (!C.settings.enabled || text.length < 2 || text.length > MAX || dismissed.has(text)) return show(box, null);
    const r = await verdict(text);
    if (valueOf(root) !== text) return; // 그새 더 썼다
    if (!strong(r)) outcome('coach_edited');
    show(box, strong(r) ? { root, text, r } : null);
  }

  // 막을 글을 올리려 했다: 막힘 안내를 띄우고(이미 떠 있으면 그대로) 말풍선을 흔든다
  function stop(root, r = seen.get(valueOf(root))) {
    const text = valueOf(root);
    if (current?.root !== root || current.text !== text) show(boxOf(root), { root, text, r });
    current.explain();
  }

  // 판정 전에 올리려 했다: 올리기를 붙잡고 바로 판정한 뒤, 막을 글이 아니면 그대로 다시 올린다
  async function hold(root, resend) {
    if (holding) return;
    holding = true;
    const text = valueOf(root);
    const r = await Promise.race([verdict(text), new Promise((ok) => setTimeout(ok, WAIT, local(text)))]);
    holding = false;
    if (valueOf(root) !== text) return; // 그새 고쳤다 — 고친 글은 다시 올리게 둔다
    if (blocks(r)) return stop(root, r);
    clearTimeout(timer); // 올라가는 글에 제안을 띄우지 않는다
    if (current?.root === root) posted(text);
    pass = true;
    try {
      resend();
    } finally {
      pass = false;
    }
  }

  function clear() {
    current?.remove();
    current = null;
    gate?.btns.forEach((b) => b.removeAttribute('data-ml-gated'));
    gate?.remove();
    gate = null;
  }

  function show(box, s) {
    clear();
    if (!s) return;
    s.block = s.r.keep === false;
    if (talk?.block && !s.block) outcome('coach_edited'); // 막힌 글을 고쳐 통과했다(이어서 하는 제안은 새로 센다)
    if (!talk) {
      talk = { counts: !counted.has(s.text) };
      counted.add(s.text);
      if (talk.counts) C.bump('coach_shown');
    }
    talk.block = s.block;
    const usable = s.r.keep && s.r.rewrite && !F.check(s.r.rewrite).hit;
    const form = box.tagName === 'FORM';
    const el = document.createElement('div');
    el.className = (form ? (IG ? 'ml-coach ml-coach--ig' : 'ml-coach ml-coach--ig ml-coach--web') : 'ml-coach') + (s.block ? ' ml-coach--block' : '');
    el.innerHTML = `<img alt="" src="${C.IMG('surprised')}"><div class="ml-coach-bubble"><span class="ml-coach-msg"></span>
      ${usable ? '<div class="ml-coach-sug"></div>' : ''}
      ${s.block ? '' : `<div class="ml-actions">${usable ? '<button type="button" class="ml-btn ml-btn--ink" data-c="use">바꾸기</button>' : ''}
      <button type="button" class="ml-btn ml-btn--ghost" data-c="keep">그대로 쓰기</button></div>`}</div>`;
    // 무엇이 문제인지 먼저 말한다: "욕설이 들어 있어요." / "외모 비하가 들어 있어요." / 막힌 글은 "욕설만 있는 댓글은 올릴 수 없어요."
    const type = s.r.type && s.r.type !== '없음' ? s.r.type : '공격적인 말';
    const ga = (type.charCodeAt(type.length - 1) - 0xac00) % 28 ? '이' : '가';
    const msg = el.querySelector('.ml-coach-msg');
    msg.textContent = s.block ? `${type}만 있는 댓글은 올릴 수 없어요. 하고 싶은 말을 다시 써 주세요.` : `${type}${ga} 들어 있어요. ` + (usable
      ? 'AI가 이렇게 고쳐 봤어요. 하고 싶은 말은 그대로예요.'
      : '읽는 사람에게 상처가 될 수 있어요. 한 번만 더 생각해 볼까요?');
    // 가린 게시 버튼을 누르면(또는 Enter): 왜 멈췄는지와, 그대로 올리는 방법을 말하고 말풍선을 흔들어 눈에 띄게. 막힌 글은 같은 말로 흔들기만 한다.
    const stopped = s.block ? msg.textContent : `${type}${ga} 들어 있어서 한 번 멈췄어요. ` + (usable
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
      if (act === 'use') {
        fixed.add(s.r.rewrite.trim());
        replace(s.root, s.r.rewrite);
      } else dismissed.add(s.text);
      const post = act === 'keep' && tried === s.text && gate?.btns[0];
      tried = '';
      clear();
      // 올리려다 멈춘 글이면 원래 게시 버튼을 대신 눌러 준다(한 번 더 누르게 하지 않는다)
      if (post) send(post);
    });
    current = el;
    current.root = s.root;
    current.text = s.text;
    current.explain = s.explain;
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

  // 게시 버튼을 숨기고 그 자리에 말랑 버튼을 둔다: 유튜브(ytd-commentbox) #submit-button과 인스타그램 "게시" 버튼은 늘,
  // 그 밖의 사이트는 막을 글일 때만 그 form의 게시 버튼을 가린다(제안만 할 때는 버튼 모양을 모르는 곳에서 글 올리기를 망가뜨리지 않게 그대로 둔다).
  // React가 버튼을 다시 그려도 지워지지 않게 class 대신 data 속성으로 숨긴다.
  function gateSubmit(box, s) {
    const btns = box.tagName === 'FORM' && !IG && !s.block ? [] : sendButtons(box);
    if (!btns.length) return;
    btns.forEach((b) => b.setAttribute('data-ml-gated', ''));
    gate = document.createElement('button');
    gate.type = 'button';
    gate.className = 'ml-gate';
    gate.innerHTML = `<img alt="" src="${C.IMG('surprised')}">잠깐`;
    gate.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!s.block) return s.explain();
      // 막힌 글: 고친 뒤 다시 보기 전에 눌렀으면 바로 판정해서 막을 글이 아니면 올린다
      if (state(s.root) === 'block') stop(s.root);
      else hold(s.root, () => send(btns[0]));
    });
    gate.btns = btns;
    gate.root = s.root;
    gate.block = s.block;
    gate.explain = s.explain;
    btns[0].after(gate);
  }

  // 올리는 키: 인스타그램은 Enter, 그 밖은 Ctrl/⌘+Enter. 유튜브·일반 사이트의 그냥 Enter는 줄바꿈이라 그대로 둔다(한글 조합 중 Enter도 그대로).
  // 가려 둔 동안은 한 번 멈추고 이유를 말하고, 판정 전이면 붙잡아 본 뒤 다시 올린다.
  document.addEventListener('keydown', (e) => {
    if (pass || e.key !== 'Enter' || e.isComposing) return;
    if (IG ? e.shiftKey : !(e.ctrlKey || e.metaKey)) return;
    const root = rootOf(e.target);
    if (!root) return;
    const gated = gate?.root === root && gate.isConnected;
    const st = state(root);
    if (!gated && st === 'free') return;
    e.preventDefault();
    e.stopPropagation();
    if (gated && !gate.block) return gate.explain(); // 제안: 한 번 멈추고 그대로 올리는 방법을 알린다
    if (st === 'block') return stop(root);
    // 다시 올리기: 유튜브·인스타그램은 게시 버튼을 누르고, 일반 사이트는 같은 키를 다시 보낸다(그 사이트가 이 키로 올릴 때만 올라간다)
    const box = boxOf(root);
    const key = { key: e.key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, bubbles: true, cancelable: true };
    hold(root, () => {
      if (box.tagName === 'FORM' && !IG) return root.dispatchEvent(new KeyboardEvent('keydown', key));
      const btn = sendButtons(box)[0];
      if (btn) send(btn);
    });
  }, true);

  // 아직 가리지 않은 게시 버튼을 판정 전에(또는 막을 글인데 안내가 뜨기 전에) 눌렀다
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (pass || !t.closest || t.closest('.ml-coach, .ml-gate')) return;
    const box = t.closest('ytd-commentbox, form');
    const root = box && (box.tagName === 'FORM' ? formRoot(box) : box.querySelector('#contenteditable-root'));
    const btn = root && sendButtons(box).find((b) => b.contains(t));
    if (!btn) return;
    const st = state(root);
    if (st === 'free') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (st === 'block') stop(root);
    else hold(root, () => send(btn));
  }, true);

  // form 제출(일반 사이트·인스타그램): 막을 글이면 막고, 판정 전이면 붙잡는다.
  // 제안을 본 채로 그냥 올렸으면(버튼을 가리지 않는 일반 사이트) "그대로 쓰기"와 같다.
  document.addEventListener('submit', (e) => {
    const form = e.target;
    const root = formRoot(form);
    if (!root) return;
    const st = pass ? 'free' : state(root);
    if (st === 'free') {
      if (current?.root === root) posted(valueOf(root));
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (st === 'block') stop(root);
    else hold(root, () => form.requestSubmit(e.submitter?.form === form ? e.submitter : null));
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
