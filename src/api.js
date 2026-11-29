// 말랑 서버(supabase/README.md)를 부르는 한곳. 서비스 워커(background.js)만 쓴다.
// 화면과 content script는 서버를 직접 부르지 않고 메시지로 부탁한다 — 토큰이 웹페이지 쪽으로 나가지 않게.
(() => {
  // 서버가 알려 주는 실패 코드 → 화면에 그대로 보여 줄 말
  const SAY = {
    AUTH: '다시 로그인해 주세요.',
    BAD_EMAIL: '이메일 주소를 다시 확인해 주세요.',
    WEAK_PASSWORD: '비밀번호는 8자에서 72자 사이로 정해 주세요.',
    NAME_REQUIRED: '이름을 적어 주세요.',
    EMAIL_TAKEN: '이미 가입한 이메일이에요. 로그인해 주세요.',
    NAME_TAKEN: '같은 이름의 반이 이미 있어요.',
    BAD_LOGIN: '이메일이나 비밀번호가 맞지 않아요.',
    BAD_RECOVERY: '이메일이나 복구 코드가 맞지 않아요.',
    LOCKED: '여러 번 틀려서 잠겼어요. 10분 뒤에 다시 해 주세요.',
    SLOW_DOWN: '너무 자주 시도했어요. 잠시 뒤에 다시 해 주세요.',
    BAD_CODE: '없는 반 코드예요. 선생님께 코드를 다시 확인해 주세요.',
    CLASS_FULL: '오늘 이 반에 들어온 기기가 60대예요. 선생님께 알려 주세요.',
    LIMIT: '더 넣을 수 없어요. 반은 60개, 막을 사이트는 500줄(한 줄 200자)까지예요.',
    NOT_FOUND: '찾을 수 없어요. 새로고침한 뒤 다시 해 주세요.',
    QUOTA: '오늘 AI가 쓸 수 있는 양을 다 썼어요. 새로 보는 글은 내일까지 욕설만 가려요.',
    BAD_REQUEST: '요청을 처리하지 못했어요. 다시 해 주세요.',
    MANAGED: '학교에서 반을 정해 둔 기기예요. 곧 알아서 반에 들어가요. 계속 안 되면 선생님께 알려 주세요.',
    NO_KEY: '선생님이 AI 키를 넣으면 말투도 바꿔 줘요 · 지금은 욕설만 가려요',
    KEY_FORMAT: 'Claude API 키가 아닌 것 같아요. sk-ant-로 시작하는 키를 통째로 붙여 넣어 주세요.',
    KEY_KIND: '관리자 키나 로그인 토큰은 쓸 수 없어요. Claude Console → API Keys에서 만든 키를 넣어 주세요.',
    KEY_WRONG: 'Anthropic이 이 키를 받지 않았어요. 지운 키는 아닌지, 끝까지 다 복사했는지 확인해 주세요.',
    KEY_SLOW: '키 확인을 너무 자주 했어요. 한 시간쯤 뒤에 다시 해 주세요.',
    KEY_CHECK: '지금은 키를 확인하지 못했어요. 잠시 뒤에 다시 해 주세요.',
    AI: 'AI 연결에 문제가 있어 욕설만 가리고 있어요.',
    NO_SERVER: '아직 말랑 서버가 연결되지 않았어요.',
    NETWORK: '서버에 닿지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.',
    HTTP: '서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요.',
  };
  const fail = (code, more) => Object.assign(new Error(code), { code, ...more });

  // AI 판별이 실패했을 때 팝업과 페이지에 보여 줄 말. 무슨 일인지와, 그동안 말랑이 뭘 하는지를 같이 알린다.
  // detail은 서버가 준 실패 종류다: bad_key · no_credit · "529 overloaded_error" · connection · bad_output · db
  // NO_KEY: 이 반 선생님이 Claude 키를 아직 안 넣었거나(detail 없음), 넣은 키를 Anthropic이 받지 않았거나(bad_key), 그 키 계정의 크레딧이 떨어졌다(no_credit)
  function sayAi(code, detail = '', teacher = false) {
    if (code === 'NO_KEY') return MallangSettings.noKey(teacher, detail);
    const why =
      code === 'QUOTA' ? '오늘 AI가 쓸 수 있는 양을 다 썼어요.'
      : code === 'NETWORK' || code === 'NO_SERVER' || detail === 'connection' ? '서버에 닿지 못했어요. 인터넷 연결을 확인해 주세요.'
      : /^(429|5\d\d)\b/.test(detail) ? 'AI가 잠깐 바빠요. 조금 뒤에 다시 물어볼게요.'
      : 'AI 연결에 문제가 있어요.';
    return code === 'QUOTA' ? `${why} 새로 보는 글은 내일까지 욕설만 가려요.` : `${why} 그동안은 욕설만 가려요.`;
  }

  // 개발·테스트 때는 storage의 server 값으로 내 컴퓨터 서버를 가리킨다. 평소에는 config.js.
  // 내 컴퓨터(127.0.0.1·localhost) 주소만 받는다 — storage는 content script도 쓸 수 있어서,
  // 아무 주소나 받으면 로그인 정보와 글이 남의 서버로 갈 수 있다.
  const onMyPc = (u) => {
    try {
      const { protocol, hostname } = new URL(u);
      return typeof u === 'string' && protocol === 'http:' && (hostname === '127.0.0.1' || hostname === 'localhost');
    } catch {
      return false;
    }
  };
  async function server() {
    const { server } = await chrome.storage.local.get('server');
    const c = onMyPc(server?.url) ? server : globalThis.MALLANG_CONFIG;
    if (!c?.url) throw fail('NO_SERVER');
    return c;
  }

  async function post(path, body) {
    const { url, key } = await server();
    let res;
    try {
      res = await fetch(url.replace(/\/+$/, '') + path, {
        method: 'POST',
        // 공개 키는 apikey 헤더로 보낸다. 새 공개 키(sb_publishable_…)는 JWT가 아니라서 Authorization에 실으면
        // JWT로 검사하는 곳에서 막힐 수 있으니 싣지 않고, 예전 anon 키(JWT, eyJ…)만 Authorization에도 싣는다.
        headers: { 'content-type': 'application/json', apikey: key, ...(String(key || '').startsWith('eyJ') && { authorization: `Bearer ${key}` }) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60000), // judge는 다시 묻기까지 최대 50초쯤 걸린다
      });
    } catch {
      throw fail('NETWORK');
    }
    const data = await res.json().catch(() => null);
    if (res.ok) return data;
    // 함수(RPC)는 {"message": "코드"}, judge는 {"code": "코드"}로 실패를 알린다. 모르는 모양이면 HTTP.
    const code = [data?.message, data?.code].find((c) => typeof c === 'string' && Object.hasOwn(SAY, c)) || 'HTTP';
    throw fail(code, { server: true, detail: String(data?.detail || data?.message || res.status).slice(0, 200) });
  }

  globalThis.MallangApi = {
    rpc: (fn, args = {}) => post(`/rest/v1/rpc/${fn}`, args),
    // draft: 쓰는 중인 글(작성 도우미) — 서버가 판정을 남기지도, 살펴본 글로 세지도 않는다
    judge: (token, texts, draft) => post('/functions/v1/judge', { token, texts, ...(draft && { draft: true }) }),
    // 선생님이 붙인 Claude 키: 서버가 Anthropic에 맞는지 물어본 뒤 잠가서 저장한다. 돌려받는 건 { ai: { hint, added, bad, low } }뿐이다.
    saveKey: (token, key) => post('/functions/v1/judge', { action: 'key', token, key }),
    say: (code) => SAY[code] || SAY.HTTP,
    sayAi,
  };
})();
