// 기기 안에서 도는 1차 필터: 우회 표기(초성·자모 분리·띄어쓰기·반복·전각 문자)를 되돌리고 욕설 사전과 맞춘다.
// 역할은 "AI 문지기"가 아니라 즉시 가림 + 오프라인 안전망 + 순화문 검사다. 욕 없는 조롱("뇌가 없나 ㅋㅋ")은
// 사전으로 못 잡으니 그건 AI가 맡는다. content script와 node 테스트(test/filter.test.mjs)가 같이 쓴다.
(() => {
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

  // "ㅅㅣㅂㅏㄹ" → "시발". 자음+모음(+받침) 순서가 맞을 때만 합친다("ㅅㅂ" 같은 초성체는 그대로 둔다).
  function composeJamo(s) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const c = CHO.indexOf(s[i]);
      const v = c >= 0 ? JUNG.indexOf(s[i + 1]) : -1;
      if (c < 0 || v < 0) { out += s[i]; continue; }
      let t = 0;
      const j = s[i + 2] ? JONG.indexOf(s[i + 2]) : -1;
      if (j > 0 && JUNG.indexOf(s[i + 3]) < 0) t = j;
      out += String.fromCharCode(0xac00 + (c * 21 + v) * 28 + t);
      i += t ? 2 : 1;
    }
    return out;
  }

  function normalize(text) {
    return composeJamo(
      String(text)
        // 전각·특수 문자 정리. 호환 자모(ㄱ-ㅣ)는 NFKC가 조합용 자모로 바꿔 버려서 건드리지 않는다.
        .replace(/[^㄰-㆏]/g, (ch) => ch.normalize('NFKC'))
        .toLowerCase()
        .replace(/[^가-힣ㄱ-ㅣa-z0-9]/g, '') // 띄어쓰기·기호·이모지로 끊어 쓴 것 붙이기
    ).replace(/(.)\1+/g, '$1'); // "시이이발"은 못 잡지만 "ㅅㅅㅂㅂ" 같은 반복은 접는다
  }

  let compiled = null;
  function dict() {
    if (compiled) return compiled;
    const src = globalThis.MALLANG_DICT || { words: [], allow: [] };
    // 사전에 띄어 적은 말("미친 놈")은 그 자리에서 띄어 써도 같은 말이다(gaps: 띄어 써도 되는 자리)
    const keyed = (list = []) => list.map(([w, type]) => {
      const gaps = new Set();
      let at = 0;
      for (const part of w.split(/\s+/)) gaps.add((at += normalize(part).length));
      return { key: normalize(w), type, gaps };
    }).filter((w) => w.key);
    compiled = { words: keyed(src.words), starts: keyed(src.starts), allow: src.allow.map(normalize).filter(Boolean) };
    return compiled;
  }

  // 글을 띄어쓰기 단위의 낱말로 나눈다. 한 글자씩 띄어 쓴 것("시 발", "ㅅ ㅣ ㅂ ㅏ ㄹ", "개 새 끼")은 먼저 한 낱말로 붙인다.
  // one: 한 글자짜리(또는 그렇게 붙인) 낱말 — 띄어 쓴 욕일 수 있다는 표시
  function words(text) {
    const out = [];
    let run = '';
    const flush = () => {
      if (run) out.push({ s: normalize(run), one: true });
      run = '';
    };
    for (const raw of String(text).split(/\s+/)) {
      const s = normalize(raw);
      if (!s) continue; // 기호·이모지뿐인 토막
      if (s.length === 1) run += raw;
      else { flush(); out.push({ s, one: false }); }
    }
    flush();
    return out;
  }

  // → { hit, type, words, rest } (words는 정규화된 사전 표현, rest는 사전에 걸린 말을 빼고 남는 한글 음절·영문·숫자 수 — ㅋㅎ 같은 자모는 세지 않는다)
  // 뉴스·공지·교과 글까지 읽으니, 두 낱말이 맞닿아 우연히 생긴 글자열을 욕으로 보면 안 된다
  // ("다시 발표", "즉시 발송", "개새 끼니", "한 녀석"). 그래서 낱말 사이를 넘는 맞춤은 이럴 때만 인정한다:
  //   두 글자 말(시발·병신)      한 글자씩 띄어 쓴 것만("시 발") — words()가 이미 붙여 놓았다
  //   세 글자 말(개새끼)        맞닿은 낱말 중 하나가 한 글자일 때("개 새끼야")
  //   네 글자 넘는 말           언제나("엄마 없냐" — 우연히 생기기 어렵다)
  //   사전에 띄어 적은 말       그 자리에서는 언제나("미친 놈아")
  function check(text) {
    const d = dict();
    const ws = words(text);
    const all = ws.map((w) => w.s).join('');
    const edge = new Map(); // 낱말이 끝나는 자리 → 양쪽 중 하나가 한 글자 낱말인지
    let at = 0;
    ws.forEach((w, i) => {
      at += w.s.length;
      if (i < ws.length - 1) edge.set(at, w.one || ws[i + 1].one);
    });
    // 사전 단어를 품고 있지만 욕이 아닌 말(allow)이 차지한 자리는 맞춰 보지 않는다
    const safe = new Uint8Array(all.length);
    for (const a of d.allow) for (let i = all.indexOf(a); i >= 0; i = all.indexOf(a, i + 1)) safe.fill(1, i, i + a.length);
    const used = new Uint8Array(all.length); // 사전 말이 차지한 자리(남는 말을 세려고 걸린 자리를 모두 표시한다)
    const has = ({ key, gaps }) => {
      let hit = false;
      for (let i = all.indexOf(key); i >= 0; i = all.indexOf(key, i + 1)) {
        let ok = true;
        for (let p = i; p < i + key.length && ok; p++) {
          if (safe[p]) ok = false;
          else if (p > i && edge.has(p)) ok = gaps.has(p - i) || key.length >= 4 || (key.length === 3 && edge.get(p));
        }
        if (ok) {
          hit = true;
          used.fill(1, i, i + key.length);
        }
      }
      return hit;
    };
    const found = d.words.filter(has);
    // 낱말 첫머리에서만 보는 말("고아냐")은 낱말마다 따로 맞춰 본다
    found.push(...d.starts.filter((w) => {
      let hit = false;
      let o = 0;
      for (const x of ws) {
        if (x.s.startsWith(w.key)) {
          hit = true;
          used.fill(1, o, o + w.key.length);
        }
        o += x.s.length;
      }
      return hit;
    }));
    const rest = [...all].filter((ch, i) => !used[i] && /[가-힣a-z0-9]/.test(ch)).length;
    return { hit: found.length > 0, type: found[0]?.type || null, words: found.map((w) => w.key), rest };
  }

  // 댓글 하나를 가리키는 짧은 지문(예외 목록 저장용 — 원문 대신 이것만 남긴다)
  function fingerprint(text) {
    let h = 0x811c9dc5;
    for (const ch of normalize(text)) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193);
    return (h >>> 0).toString(36);
  }

  // 판정 기억의 열쇠: 글자 그대로의 지문과 길이(공백만 하나로 본다). fingerprint와 달리 이모지·숫자·기호가 다르면 다른 글이다 —
  // "잘했네 👍"의 판정을 "잘했네 🤮"에 쓰면 안 된다.
  function exact(text) {
    const t = String(text).replace(/\s+/g, ' ').trim();
    let h = 0x811c9dc5;
    for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
    return `${(h >>> 0).toString(36)}:${t.length}`;
  }

  // 일반 사이트에서 AI에 물어볼 만한 글인지: 사람이 남에게 쓴 듯한 짧은 글(댓글·게시글)만 그렇다.
  // 기사 본문·제목·메뉴·표까지 보내면 읽는 글이 전부 밖으로 나가고 양도 감당이 안 된다 — 그런 글은 사전으로만 본다.
  // 짧고(200자 안), 말투에 표가 나야 한다: ㅋㅋ·ㅠㅠ·초성체, ??·!!, 너·니가·님 같은 부르는 말,
  // 문장 끝의 반말투(~냐 ~듯 ~잖아 / ~임 ~함 ~음 ~노 ~네), 또는 남을 깎아내릴 때 자주 쓰는 낱말(dict.js의 suspect).
  const CUE = /[ㅋㅎㅠㅜ]|[ㄱ-ㅎ]{2}|[?!]{2}|;;/;
  const YOU = /(^|[\s"'“‘(\[])(너|니|넌|널|네가|니가|너네|너희|니들|님)(은|는|이|가|도|를|의|만|나|랑|들|아|한테|같은|같이|처럼|보다|때문에)?(?=[\s?!.,~"'”’)\]]|$)/;
  const END = /(냐|듯|잖아|거든|던데|는데|거임|뭐임)(?=[?!.~ㅋㅎㅠ]|\s*$)/; // 문장 끝에서만("죽은 듯 조용했다"는 아니다)
  const END3 = /(^|\s)([가-힣]{2,})(임|함|음|노|네)(?=[?!.~ㅋㅎㅠ]|\s*$)/g; // 세 글자 넘는 낱말만("게임", "동네", "없음"은 아니다)
  const NOUN = /(게임|타임|라임|레임|책임|모임|보관함|편지함|사서함|우편함|사물함|수거함|포함|피아노|카지노|케이노|아테네|걸음|웃음|울음|마음|믿음|얼음|다음|처음|모음|소음|발음|녹음|묶음|죽음|젊음|졸음|물음|이음|맺음)$/; // 끝 글자만 같은 이름씨
  function personal(text) {
    const t = String(text);
    if (t.length > 200) return false;
    if (CUE.test(t) || YOU.test(t) || END.test(t)) return true;
    for (const m of t.matchAll(END3)) if (!NOUN.test(m[2] + m[3])) return true;
    // 의심 낱말은 낱말 안에서만 찾는다(붙여 놓고 찾으면 "8년 아닌"의 '년아', "놈 아닌"의 '놈아'처럼 기사 제목이 우연히 걸린다)
    const toks = t.split(/\s+/).map(normalize);
    return (globalThis.MALLANG_DICT?.suspect || []).some((w) => toks.some((k) => k.includes(w)));
  }

  // 숫자가 글자보다 많은 줄(날짜·시각·조회수)인지. 값이 화면마다 달라 저장된 판정에도 안 걸리니 일반 사이트에서는 AI에 묻지 않는다.
  // 글자 수가 아니라 비율로 본다: "아 18 진짜", "님 2찍임?"처럼 숫자가 뜻을 가진 짧은 글은 그대로 간다.
  const numeric = (text) => (String(text).match(/\d/g) || []).length > (String(text).match(/[가-힣ㄱ-ㅣa-z]/gi) || []).length;

  globalThis.MallangFilter = { normalize, check, fingerprint, exact, personal, numeric };
})();
