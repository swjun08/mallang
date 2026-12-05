// 팝업과 관리 화면이 같이 쓰는 것: 배경(서비스 워커)에 묻기, 폼 연결과 오류 표시, 반 코드 여섯 칸.
(() => {
  const $ = (id) => document.getElementById(id);
  const num = (n) => (n || 0).toLocaleString('ko-KR');
  // 지난달과 점수 차이(소수 첫째 자리). 어느 쪽이든 점수가 없으면 null.
  const diff = (now, prev) => (now == null || prev == null ? null : Math.round((now - prev) * 10) / 10);
  const signed = (d) => (d > 0 ? `+${d.toFixed(1)}` : d < 0 ? `−${(-d).toFixed(1)}` : '0');

  // 태그 만들기. 글자는 모두 텍스트로 들어가서(innerHTML을 쓰지 않아서) 서버·사용자가 준 글이 태그로 읽히지 않는다.
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false));
    return el;
  }

  // "지난달보다 +0.4". 오른 것만 민트(좋은 소식)로, 내린 건 다른 글자와 같은 색으로 둔다. 지난달 점수가 없으면 아무것도 없다.
  function since(now, prev) {
    const d = diff(now, prev);
    return d == null ? null : h('i', { class: d > 0 ? 'up' : null }, d === 0 ? '지난달과 같아요' : `지난달보다 ${signed(d)}`);
  }

  // 반이 이번 달 가장 잘한 점 한 줄. 서버가 고른 reason({kind, n})을 문장으로. 없으면 null.
  // 좁은 칸에서 줄이 바뀌어도 떨어지면 어색한 말(한 번도, 막아 둔 …)은 붙는 빈칸(\u00a0)으로 묶는다.
  const PRAISE = {
    fixed: (n) => `올리기\u00a0전에 고운\u00a0말로 고친\u00a0댓글이 ${num(n)}개예요`,
    improved: (n) => `지난달보다 ${num(n)}점 올랐어요`,
    clean: (n) => `본\u00a0글 가운데 공격\u00a0없는 글이 ${num(n)}개예요`,
    noblock: () => '막아\u00a0둔 사이트를 한\u00a0번도 열지\u00a0않았어요',
  };
  const praise = (r) => PRAISE[r?.kind]?.(r.n) ?? null;

  // 배경이 답하지 않아도(확장을 막 새로고침했을 때 등) 화면이 멈추지 않게 같은 모양으로 돌려준다
  const OFF = { ok: false, code: 'OFFLINE', message: '말랑에 연결하지 못했어요. 잠시 뒤 다시 해 주세요.' };
  async function send(msg) {
    try {
      return (await chrome.runtime.sendMessage(msg)) || OFF;
    } catch {
      return OFF;
    }
  }

  // 버튼이나 폼 하나가 일하는 동안 잠가서, 두 번 눌러도 한 번만 보낸다(흐리게 보이는 건 ui.css의 [data-busy])
  async function run(el, fn) {
    if (el.dataset.busy) return;
    el.dataset.busy = '1';
    try {
      return await fn();
    } finally {
      delete el.dataset.busy;
    }
  }

  // ── 폼 ────────────────────────────────────────────────────

  // 서버가 준 코드 → 틀린 칸 이름. 여기 없는 코드는 보내기 버튼 위에 적는다.
  const FIELD = {
    BAD_EMAIL: 'email', EMAIL_TAKEN: 'email', WEAK_PASSWORD: 'password', BAD_LOGIN: 'password', BAD_RECOVERY: 'recovery',
    NAME_REQUIRED: 'name', NAME_TAKEN: 'name', BAD_CODE: 'code', CLASS_FULL: 'code',
  };
  const josa = (w) => ((w.charCodeAt(w.length - 1) - 0xac00) % 28 > 0 ? '을' : '를');
  const label = (input) => input.getAttribute('aria-label') || input.closest('.field').querySelector('span').textContent;

  function clear(form) {
    form.querySelectorAll('.err').forEach((e) => e.remove());
    form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
    form.querySelector('.code')?.classList.remove('bad');
  }

  // 틀린 칸 바로 아래에 이유를 적고 그 칸으로 데려간다. 한 줄짜리 폼(data-err="end")은 줄 아래에 적는다.
  function fail(form, message, name) {
    const input = name && form.elements[name];
    const line = h('small', { class: 'err', role: 'alert' }, message || '잠시 뒤 다시 해 주세요.');
    if (form.dataset.err === 'end') form.append(line);
    else if (input) (input.closest('.code') || input).after(line);
    else form.querySelector('[type=submit]').before(line);
    if (!input) return;
    input.setAttribute('aria-invalid', 'true');
    input.closest('.code')?.classList.add('bad');
    input.focus();
  }

  // 폼 하나를 연결한다. need: 비우면 안 되는 칸, check(v): 보내기 전에 볼 것(틀리면 [칸, 문장]),
  // go(v): 보내기, fields: 이 폼에서만 다른 "코드 → 칸", done(res, v): 잘 됐을 때.
  function wire(form, { need = [], check, go, fields, done }) {
    form.noValidate = true; // 브라우저 말풍선 대신 칸 아래에 우리 말로 적는다
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      run(form, async () => {
        clear(form);
        const v = {};
        for (const el of form.elements) if (el.name) v[el.name] = el.type === 'password' ? el.value : el.value.trim();
        const empty = need.find((n) => !v[n]);
        if (empty) return fail(form, `${label(form.elements[empty])}${josa(label(form.elements[empty]))} 적어 주세요.`, empty);
        const bad = check?.(v);
        if (bad) return fail(form, bad[1], bad[0]);
        const res = await go(v);
        if (!res.ok) {
          // fields 값이 [칸, 문장]이면 이 폼에 맞는 말로 바꿔 적는다(예: 비밀번호 바꾸기의 "지금 비밀번호")
          const [at, say] = [].concat({ ...FIELD, ...fields }[res.code]);
          return fail(form, say || res.message, at);
        }
        await done?.(res, v);
      });
    });
  }

  // ── 반 코드 여섯 칸 ───────────────────────────────────────

  // 반 코드에 쓰는 글자(헷갈리는 I·L·O·0·1은 없다)
  const NOT_CODE = /[^ABCDEFGHJKMNPQRSTUVWXYZ23456789]/g;
  // 한글 자판인 채로 쳐도 되게, 두벌식 자모를 같은 자리의 영문 글쇠로 되돌린다(ㅏ → K, ㅂ → Q, 간 → RKS)
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  const JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
  // ㄱ(U+3131)부터 ㅣ(U+3163)까지 차례대로의 글쇠
  const KEYS = 'r R rt s sw sg e E f fr fa fq ft fx fv fg a q Q qt t T d w W c z x v g k o i O j p u P h hk ho hl y n nj np nl b m ml l'.split(' ');
  const toCode = (s) => s
    .replace(/[가-힣]/g, (c) => {
      const i = c.charCodeAt(0) - 0xac00;
      return CHO[Math.floor(i / 588)] + JUNG[Math.floor((i % 588) / 28)] + JONG[i % 28].trim();
    })
    .replace(/[ㄱ-ㅣ]/g, (c) => KEYS[c.charCodeAt(0) - 0x3131])
    .toUpperCase()
    .replace(NOT_CODE, '')
    .slice(0, 6);

  function codeBox(box) {
    const input = box.querySelector('input');
    const cells = [...box.querySelectorAll('i')];
    // 다음 글자가 들어갈 칸을 짙게
    const paint = () => cells.forEach((c, i) => c.classList.toggle('on', i === Math.min(input.value.length, 5)));
    const tidy = () => {
      const at = toCode(input.value.slice(0, input.selectionStart)).length;
      input.value = toCode(input.value);
      input.setSelectionRange(at, at);
      paint();
    };
    // 한글을 조합하는 동안 값을 바꾸면 글자가 겹쳐 들어가므로, 조합이 끝난 뒤에 정리한다
    input.addEventListener('input', (e) => (e.isComposing ? paint() : tidy()));
    input.addEventListener('compositionend', tidy);
    paint();
  }

  // 반 들어가기 폼(팝업과 관리 화면 첫 화면이 같이 쓴다)
  function wireJoin(form, done) {
    codeBox(form.querySelector('.code'));
    // 여섯 글자를 다 넣으면 이름 칸으로
    form.elements.code.addEventListener('input', (e) => !e.isComposing && e.target.value.length === 6 && form.elements.name.focus());
    wire(form, {
      check: (v) => {
        v.code = toCode(v.code); // 아직 조합 중인 한글이 남아 있을 수 있다
        if (v.code.length < 6) return ['code', '반 코드 여섯 글자를 모두 넣어 주세요.'];
        if (!v.name) return ['name', '별명이나 번호를 적어 주세요.'];
      },
      go: (v) => send({ type: 'mallang:auth', op: 'join', code: v.code, name: v.name }),
      done,
    });
  }

  const openDash = (hash = '') => chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html' + hash) });

  globalThis.MallangUI = { $, h, num, diff, signed, since, praise, send, run, wire, wireJoin, clear, toCode, openDash };
})();
