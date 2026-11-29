// 켜짐·강도는 "내가 고른 값"과 "선생님이 정한 값"이 겹친다. 화면과 판별이 같은 값을 보도록 여기 한곳에서 계산한다.
// 팝업·관리 화면·content script가 같이 쓴다. s는 chrome.storage.local에서 KEYS로 읽은 값.
(() => {
  function effective(s) {
    const p = s.auth?.role === 'student' ? s.policy : null; // 선생님 기기와 로그인 전에는 잠기는 게 없다
    const levelLocked = !!p?.level_lock;
    const canPause = !p || !!p.allow_pause;
    return {
      hasAi: !!s.auth, // 로그인해야 AI가 바꿔 준다(안 하면 욕설 사전으로 가리기만)
      levelLocked,
      canPause,
      level: levelLocked ? p.level_lock : [1, 2, 3].includes(s.level) ? s.level : 2,
      enabled: canPause ? s.enabled !== false : true,
    };
  }
  // 선생님이 "학교 시간에 본 것만 세기"를 켜 두면 평일 8시~17시(기기 시각)에 본 것만 반 순위에 센다.
  // 집에 가져가는 기기까지 세지 않으려는 설정이다. 순화·가림·작성 도우미·차단은 이것과 상관없이 늘 동작한다.
  const countsNow = (policy, d = new Date()) =>
    !policy?.school_hours_only || (d.getDay() >= 1 && d.getDay() <= 5 && d.getHours() >= 8 && d.getHours() < 17);

  // 서버의 하루는 한국 시간으로 바뀐다(AI를 쓸 수 있는 양도 그때 다시 찬다). d가 속한 날짜를 "2026-11-29"처럼 돌려준다.
  const serverDay = (d = Date.now()) => new Date(d).toLocaleDateString('sv', { timeZone: 'Asia/Seoul' });

  // AI는 선생님이 넣은 Claude 키로 돈다. 그 키로 못 물을 때 팝업과 페이지가 같이 쓰는 말.
  // why: ''(키를 안 넣음) · 'bad_key'(Anthropic이 키를 받지 않음) · 'no_credit'(키 계정의 크레딧이 떨어짐)
  const NO_KEY = {
    teacher: { '': '관리 화면에서 AI 키를 넣으면 말투도 바꿔 줘요', bad_key: 'AI 키가 맞지 않아요. 관리 화면에서 다시 넣어 주세요',
      no_credit: 'AI 키의 크레딧이 떨어졌어요. Claude Console에서 충전해 주세요' },
    student: { '': '선생님이 AI 키를 넣으면 말투도 바꿔 줘요', bad_key: '선생님의 AI 키가 맞지 않아요', no_credit: '선생님 AI 키의 크레딧이 떨어졌어요' },
  };
  const noKey = (teacher, why = '') => {
    const say = teacher ? NO_KEY.teacher : NO_KEY.student;
    return `${say[why] ?? say['']} · 지금은 욕설만 가려요`;
  };

  globalThis.MallangSettings = { effective, countsNow, serverDay, noKey, KEYS: ['auth', 'policy', 'enabled', 'level'] };
})();
