// 답글 코치: 댓글 입력창에서 손을 멈추면(1.2초) 쓴 글을 한 번 보고, 공격적이면 바꿔 쓸 문장을 제안한다.
// 그동안은 말랑이 게시 버튼("댓글"·"게시")을 가리고, 누르거나 Enter를 치면 왜 가렸는지 말해 준다.
// 막아 두기만 하지는 않는다 — "바꾸기"로 고치거나 "그대로 쓰기"를 누르면 버튼이 바로 돌아온다.
// 입력창: 유튜브는 #contenteditable-root(contenteditable), 인스타그램은 댓글 form 안의 textarea.
(() => {
  const F = globalThis.MallangFilter;
  const C = globalThis.MallangContent;
  const IDLE = 1200;
  const dismissed = new Set(); // "그대로 쓰기"를 누른 글
  const seen = new Map(); // 글 → 판별 결과
  let timer = 0;
  let current = null; // 지금 떠 있는 코치(한 번에 하나)
  let gate = null; // 게시 버튼 대신 놓은 말랑 버튼(가린 원래 버튼은 gate.btn)
  const valueOf = (root) => ('value' in root ? root.value : root.innerText).trim();

  document.addEventListener('input', (e) => {
    const root = e.target.closest?.('#contenteditable-root') || (e.target.matches?.('form textarea') ? e.target : null);
    if (!root) return;
    clearTimeout(timer);
    timer = setTimeout(() => check(root), IDLE);
  }, true);

  async function check(root) {
    const text = valueOf(root);
    const box = root.closest('ytd-commentbox') || root.closest('form') || root.parentElement;
    if (!C.settings.enabled || text.length < 2 || dismissed.has(text)) return show(box, null);
    let r = seen.get(text);
    if (r === undefined) {
      const local = F.check(text);
      r = local.hit ? { severity: 3, type: local.type, keep: false, rewrite: '' } : null;
      if (C.settings.hasKey && !C.aiPaused()) {
        const res = await C.judgeOne(text).catch(() => null);
        if (res?.ok && res.results[0]) r = res.results[0];
      }
      seen.set(text, r);
    }
    if (valueOf(root) !== text) return; // 그새 더 썼다
    const strong = r && r.severity >= C.THRESHOLD[C.settings.level];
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
    const usable = s.r.keep && s.r.rewrite && !F.check(s.r.rewrite).hit;
    const el = document.createElement('div');
    el.className = box.tagName === 'FORM' ? 'ml-coach ml-coach--ig' : 'ml-coach';
    el.innerHTML = `<img alt="" src="${C.IMG('surprised')}"><div class="ml-coach-bubble"><span class="ml-coach-msg"></span>
      ${usable ? '<div class="ml-coach-sug"></div>' : ''}
      <div class="ml-actions">${usable ? '<button type="button" class="ml-btn ml-btn--ink" data-c="use">바꾸기</button>' : ''}
      <button type="button" class="ml-btn ml-btn--ghost" data-c="keep">그대로 쓰기</button></div></div>`;
    // 무엇이 문제인지 먼저 말한다: "욕설이 들어 있어요." / "외모 비하가 들어 있어요."
    const type = s.r.type && s.r.type !== '없음' ? s.r.type : '공격적인 말';
    const ga = (type.charCodeAt(type.length - 1) - 0xac00) % 28 ? '이' : '가';
    const msg = el.querySelector('.ml-coach-msg');
    msg.textContent = `${type}${ga} 들어 있어요. ` + (usable
      ? '이렇게 써 보면 어때요? 하고 싶은 말은 그대로예요.'
      : '읽는 사람에게 상처가 될 수 있어요. 한 번만 더 생각해 볼까요?');
    // 가린 게시 버튼을 누르면: 이유를 말하고, 말풍선을 흔들어 눈에 띄게
    s.explain = () => {
      msg.textContent = `${type}${ga} 들어 있어서 말랑이 게시 버튼을 가렸어요. ` + (usable
        ? '바꾸기를 누르거나, 그래도 올리려면 그대로 쓰기를 눌러 주세요.'
        : '고쳐 쓰거나, 그래도 올리려면 그대로 쓰기를 눌러 주세요.');
      el.classList.remove('ml-coach--nudge');
      void el.offsetWidth; // 연달아 눌러도 다시 흔들리게
      el.classList.add('ml-coach--nudge');
    };
    if (usable) el.querySelector('.ml-coach-sug').textContent = s.r.rewrite;
    el.addEventListener('click', (e) => {
      const act = e.target.closest('[data-c]')?.dataset.c;
      if (!act) return;
      e.stopPropagation();
      if (act === 'use') replace(s.root, s.r.rewrite);
      else dismissed.add(s.text);
      clear();
    });
    current = el;
    gateSubmit(box, s);
    // 인스타그램: 입력 줄(아바타·입력창이 가로로 놓인 칸) 바로 위
    if (box.tagName === 'FORM') return (box.closest('section') || box.parentElement).before(el);
    const footer = box.querySelector('#footer');
    footer ? footer.before(el) : (box.querySelector('#creation-box') || s.root).after(el);
  }

  // 유튜브 #submit-button, 인스타그램 "게시" 버튼을 숨기고 그 자리에 말랑 버튼을 둔다.
  // React가 버튼을 다시 그려도 지워지지 않게 class 대신 data 속성으로 숨긴다.
  function gateSubmit(box, s) {
    const btn = box.querySelector('#submit-button') ||
      [...box.querySelectorAll('button, [role="button"]')].find((b) => /^(게시|Post)$/.test(b.textContent.trim()));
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

  // 인스타그램은 입력창에서 Enter만 쳐도 게시된다 → 가려 둔 동안은 Enter도 막고 이유를 말한다(한글 조합 중 Enter는 그대로)
  document.addEventListener('keydown', (e) => {
    if (!gate || e.target !== gate.root || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    gate.explain();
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
