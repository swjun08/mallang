// node test/filter.test.mjs — 정규화·사전·차단 규칙·설정 계산이 깨지면 여기서 멈춘다.
import assert from 'node:assert/strict';
import '../src/dict.js';
import '../src/filter.js';

const F = globalThis.MallangFilter;

assert.equal(F.normalize('ㅅㅣㅂㅏㄹ'), '시발');
assert.equal(F.normalize('시 . 발'), '시발');
assert.equal(F.normalize('ＳＩＢＡＬ'), 'sibal');
assert.equal(F.normalize('ㅅㅂㅅㅂ'), 'ㅅㅂㅅㅂ');
assert.equal(F.normalize('씨이이발'), '씨이발');

for (const bad of ['ㅅㅂ 이게 뭐냐', '시..발 진짜', 'ㅅㅣㅂㅏㄹ', 'tlqkf', '편집 진짜 ㅈ같네', '개 새 끼', '꺼져 진짜', '병🤬신']) {
  assert.ok(F.check(bad).hit, `걸려야 함: ${bad}`);
}
for (const ok of ['시발점부터 다시 보자', '오늘도 잘 보고 갑니다', '미친 퀄리티네요', '시바견 귀여워', '뇌가 없나 ㅋㅋ', '불이 꺼져가요']) {
  assert.ok(!F.check(ok).hit, `걸리면 안 됨: ${ok}`);
}
assert.equal(F.check('병신같네').type, '욕설');
// 띄어 쓴 욕은 잡는다
for (const bad of ['씨 발', '병 신 같네', '미친 놈아', '개 새끼야', '니가 꺼져', '꺼져라 좀', '뒤져라', '닥쳐 좀']) {
  assert.ok(F.check(bad).hit, `걸려야 함: ${bad}`);
}
// 두 낱말이 맞닿아 우연히 생긴 글자열, 욕과 글자만 같은 말은 지나간다(뉴스·공지·교과 글을 가리지 않게)
for (const ok of ['다시 발표했습니다', '즉시 발송해 드립니다', '동시 발매 예정', '도시 발전 계획', '역시 발군의 실력', '수시 발표 일정', '시 발전소 견학',
  '다시 바로 시작', '확인하시바랍니다', '시바타 선수', '병신년 새해', '지체 장애자 복지', '등신대 판넬', '삼등신 캐릭터', '오크나무 가구',
  '남에게 뒤지지 않는다', '서류를 뒤져 봤다', '죽어라 공부했다', '자살해서는 안 됩니다', '못생긴 강아지', '돼지같이 먹었다', '개새 끼니 걱정',
  '한 녀석이 웃었다', '졸라맨 그림', '엄마를 졸라서 샀다', '위기가 닥쳐온다', '불이 꺼져 있다', '화면이 꺼져요', '전원이 꺼져', '니미츠 제독', '곱씹어 볼 말',
  '경북 성주 사찰에서 불···4시간여 만에 꺼져', '불 꺼져 있는 교실', '한국의 동성애자 인권', '애자일 방법론 소개']) {
  assert.ok(!F.check(ok).hit, `걸리면 안 됨: ${ok} → ${F.check(ok).words}`);
}
assert.equal(F.fingerprint('꺼져 진짜'), F.fingerprint('꺼져  진짜!!'));
assert.notEqual(F.fingerprint('꺼져 진짜'), F.fingerprint('좋아요'));
// 판정 기억의 열쇠는 글자 그대로 본다: 이모지나 숫자만 달라도 다른 글이고, 공백 차이는 같은 글이다
assert.notEqual(F.exact('잘했네 👍'), F.exact('잘했네 🤮'));
assert.notEqual(F.exact('조사 메모 11번'), F.exact('조사 메모 22번'));
assert.equal(F.exact('잘했네   👍\n'), F.exact('잘했네 👍'));

// 부모·가족을 들먹이는 말: 욕으로 쓴 꼴만 걸리고, 같은 글자가 든 평범한 말은 지나간다
for (const bad of ['너 고아냐?', '고아냐ㅋㅋ 말하는 거 봐', '엄마 없냐', '부모 없는 새끼', '고아새끼', '혹시 고아세요?']) {
  assert.ok(F.check(bad).hit, `걸려야 함: ${bad}`);
}
for (const ok of ['고아원 봉사 다녀왔어요', '이거 최고 아냐?', '광고 아냐 이거', '사고 아냐?', '엄마 없이 혼자 장 봤어요', '부모 없는 아이들을 돕는 모금', '고아 새끼 고양이를 구조했어요']) {
  assert.ok(!F.check(ok).hit, `걸리면 안 됨: ${ok}`);
}
assert.equal(F.check('너 고아냐?').type, '비하');

// 한 낱말 안에 욕과 같은 글자가 든 평범한 말(보건·급식 공지, 뉴스, 교과 글)
for (const ok of ['감염병 예방 수칙 안내', '전염병이 돌았다', '음식을 꼭꼭 씹으세요', '껌을 씹다', '씹지 않고 삼키면', '씹던 껌', '위기가 닥쳐도 흔들리지 않는다',
  '8등신 비율', '2등신 캐릭터', '초등신입생 예비소집', '애자일 개발', '도시바 메모리', '미니미 캐릭터', '착한녀석', '장애인 같은 경우에는 할인됩니다', '노인이나 장애인 같은 교통약자',
  '장애·비장애 학생이 함께', '에밀 졸라의 소설', '또 라이브 방송을 했다', '#수시발표', '동시발매', '동성애자 인권', '김애자 할머니',
  '수시 발표 언제 나와요?', '다시 바꿔 주세요', '질병 신고는 보건소로', '착한 녀석이네', '초등 신입생 예비 소집', '아니 미안해', '한 달 뒤 지급됩니다', '휴대폰이 자꾸 꺼져요', '연애 자체가 처음이라',
  '코로나가 다시 발생했다', '혹시 바쁘세요?', '즉시 발급', '내일 다시 바꿔 줘요.', '비디오 크기를 줄여 주세요', '언니 미안해요', '실력이 뒤지지 않는다']) {
  assert.ok(!F.check(ok).hit, `걸리면 안 됨: ${ok} → ${F.check(ok).words}`);
}
for (const bad of ['염병하네', '씹새끼', '씹덕', '씹지랄', '등신아', '아 시바 진짜', '시 발', '부모 없는 놈', '닥쳐라', '또라이 언제 철드냐', '장애인 같네 ㅋㅋ', '너 장애인같냐']) {
  assert.ok(F.check(bad).hit, `걸려야 함: ${bad}`);
}

// 사전에 걸린 말을 빼고 남는 글자 수(작성 도우미가 욕설뿐인 댓글을 막을 때 쓴다). 같은 욕이 여러 번이면 모두 빼고, ㅋㅎ 같은 자모와 기호는 세지 않는다.
for (const [t, n] of [['ㅅㅂ 꺼져', 0], ['ㅅㅂ ㅋㅋㅋㅋ!!', 0], ['꺼져 꺼져 진짜', 2], ['너 고아냐?', 1], ['존나 재밌네 다음 편 언제 나와요', 11], ['오늘도 잘 보고 갑니다', 9]]) {
  assert.equal(F.check(t).rest, n, `남는 글자 수: ${t}`);
}

for (const yes of ['조회 132', '11.29 14:32', '2026.11.29. 14:32:10 신고', '닉네임 2026.11.29 14:32', '0 / 300자']) assert.ok(F.numeric(yes), `숫자 줄은 안 보냄: ${yes}`);
for (const no of ['아 18 진짜', '님 2찍임?', '3:12 전환 어떻게 하신 건지…', '1004 같은 척 하지마', '12,900원 무료배송']) assert.ok(!F.numeric(no), `AI에 물어야 함: ${no}`);

// AI에 물어볼 글 고르기(일반 사이트): 사람이 남에게 쓴 듯한 짧은 글만. 기사·제목·메뉴·안내문은 기기 밖으로 나가지 않는다.
for (const yes of ['뇌가 없나 ㅋㅋ', '이걸 편집이라고 한 거임?', '너 진짜 왜 그러냐', '니가 뭘 안다고', '님 그건 좀 아닌듯', '생각이 없는 듯', '와 이건 좀 심했음',
  '진짜 못하네', '이게 맞음??', '그 실력으로 뭘 한다고;;', '왜 이러노', '한심한 소리 하고 있다', '말하는 꼬라지 봐라', '아 ㅇㅈ', '어제 그랬잖아', '레전드임 ㅠㅠ']) {
  assert.ok(F.personal(yes), `AI에 물어야 함: ${yes}`);
}
for (const no of ['정부, 내년 예산안 발표', '다시 발표했습니다', '오늘의 날씨와 미세먼지', '로그인 후 이용해 주세요', '모바일 게임 순위', '신작 온라인게임 출시', '우리 동네 소식', '알림 없음',
  '받은 편지함', '선생님 감사합니다', '너무 좋은 하루였다', '그는 죽은 듯 조용했다고 전했다.', '서울 피아노 학원', '지난달보다 3.2% 올랐다', '자세한 내용은 누리집을 참고하세요',
  '홍길동 기자', '이용약관 및 개인정보처리방침', '경총 "민주당 정년연장안, 8년 아닌 4년 만에 65세 정년…청년 채용 위축"',
  '소방 간부에 ‘놈’ 부른 소방시의원?…행안위 “‘놈’ 아닌 ‘사람들’이라 했다”', '기업 R&D 투자 112조원…중소기업은 뒷걸음', '새해 첫걸음', '처음 오셨나요', '공지사항 더보기', '회사는 책임 있는 자세로 임하겠다고 밝혔다.']) {
  assert.ok(!F.personal(no), `기기 밖으로 나가면 안 됨: ${no}`);
}
assert.ok(!F.personal('ㅋㅋ '.repeat(80)), '200자를 넘는 글은 묻지 않는다');
console.log('filter ok');

// 차단 목록 와일드카드: RE2(크롬 규칙 엔진)와 같은 문법만 쓰므로 JS 정규식으로 미리 확인한다
await import('../src/block.js');
const B = globalThis.MallangBlock;
const hit = (line, url) => new RegExp(B.toRegex(line), 'i').test(url);
assert.ok(hit('example.com', 'https://example.com/'));
assert.ok(hit('example.com', 'https://m.example.com/a?b=1'));
assert.ok(hit('example.com', 'http://example.com:8080'));
assert.ok(!hit('example.com', 'https://notexample.com/'));
assert.ok(!hit('example.com', 'https://example.com.evil.io/'));
assert.ok(hit('*.example.com', 'https://www.example.com/'));
assert.ok(!hit('*.example.com', 'https://example.com/'));
assert.ok(hit('*casino*', 'https://best-casino.net/'));
assert.ok(hit('*casino*', 'https://news.com/casino-guide'));
assert.ok(hit('example.com/board/*', 'https://example.com/board/12'));
assert.ok(!hit('example.com/board/*', 'https://example.com/news'));
assert.ok(hit('https://Example.com', 'https://example.com/'));
assert.ok(hit('example.com', 'https://example.com./'));
assert.ok(hit('example.com.', 'https://www.example.com/'));
assert.ok(hit('한국.com', 'https://xn--3e0b707e.com/'));
assert.ok(hit('*.한국.com', 'https://www.xn--3e0b707e.com/'));
assert.ok(hit('example.com\\board\\*', 'https://example.com/board/1'));
for (const bad of ['evil.com@example.com', 'example.com:8080', 'exa mple.com', 'roblox', '유튜브', 'com', '도박*.com', 'roblox/games']) assert.equal(B.toRegex(bad), null, bad);
// 주소 앞에 아이디를 붙여 돌아가지 못한다
assert.ok(hit('example.com', 'https://x@example.com/'));
assert.ok(hit('example.com', 'https://a:b@www.example.com/'));
assert.ok(hit('example.*', 'https://x@example.com/'));
assert.ok(!hit('example.com', 'https://example.com@evil.io/'));
assert.ok(!hit('example.com', 'https://evil.kr/?a@example.com'));
assert.ok(!hit('example.com', 'https://a@notexample.com/'));
// 한글 낱말·경로는 주소에 실리는 %EB… 꼴로 맞춘다
const U = (s) => new URL(s).href;
assert.ok(hit('*도박*', U('https://search.naver.com/search.naver?query=도박')));
assert.ok(hit('*도박*', U('https://ko.wikipedia.org/wiki/도박')));
assert.ok(hit('example.com/게시판/*', U('https://example.com/게시판/12')));
assert.ok(!hit('example.com/게시판/*', U('https://example.com/news')));
assert.ok(hit('*roblox*', 'https://www.roblox.com/games'));
for (const skip of ['', '  ', '# 주석', '*', '**']) assert.equal(B.toRegex(skip), null);
assert.equal(B.rules(['a.com', '', 'b.com'], 'x').length, 2);
console.log('block ok');

// 켜짐·강도: 학생은 선생님이 정한 값이 먼저다. 선생님 기기와 로그인 전에는 잠기는 게 없다.
await import('../src/settings.js');
const S = globalThis.MallangSettings;
const policy = { blocklist: [], level_lock: 3, allow_pause: false, school_hours_only: false };
assert.deepEqual(S.effective({}), { hasAi: false, levelLocked: false, canPause: true, level: 2, enabled: true });
assert.deepEqual(S.effective({ enabled: false, level: 1 }), { hasAi: false, levelLocked: false, canPause: true, level: 1, enabled: false });
assert.deepEqual(S.effective({ auth: { role: 'student' }, policy, enabled: false, level: 1 }),
  { hasAi: true, levelLocked: true, canPause: false, level: 3, enabled: true });
assert.deepEqual(S.effective({ auth: { role: 'student' }, policy: { ...policy, level_lock: null, allow_pause: true }, enabled: false, level: 1 }),
  { hasAi: true, levelLocked: false, canPause: true, level: 1, enabled: false });
assert.deepEqual(S.effective({ auth: { role: 'teacher' }, policy, enabled: false, level: 9 }),
  { hasAi: true, levelLocked: false, canPause: true, level: 2, enabled: false });

// 학교 시간만 세기: 켜 두면 평일 8시~17시에만 반 순위 숫자를 센다(2026-11-30은 월요일, 11-29는 일요일)
const at = (s) => new Date(s);
const hours = { school_hours_only: true };
assert.ok(S.countsNow(null, at('2026-11-29T03:00')));
assert.ok(S.countsNow({ school_hours_only: false }, at('2026-11-29T03:00')));
assert.ok(S.countsNow(hours, at('2026-11-30T08:00')));
assert.ok(S.countsNow(hours, at('2026-11-30T16:59')));
assert.ok(!S.countsNow(hours, at('2026-11-30T07:59')));
assert.ok(!S.countsNow(hours, at('2026-11-30T17:00')));
assert.ok(!S.countsNow(hours, at('2026-11-29T10:00')));
assert.ok(!S.countsNow(hours, at('2026-12-05T10:00')));
console.log('settings ok');

// 민감한 사이트: manifest의 exclude_matches가 주요 메일·은행·관공서·웹 메신저를 덮는지(패턴은 모두 '*://호스트/*' 꼴)
const { readFileSync } = await import('node:fs');
const hosts = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url))).content_scripts[0].exclude_matches.map((p) => p.slice(4).split('/')[0]);
const skipped = (url) => { const h = new URL(url).hostname; return hosts.some((x) => (x.startsWith('*.') ? h === x.slice(2) || h.endsWith(x.slice(1)) : h === x)); };
for (const u of ['https://mail.naver.com/v2/read/1', 'https://mail.google.com/mail/u/0/', 'https://mail.kakao.com/', 'https://mail.nate.com/', 'https://mail3.nate.com/',
  'https://www.gov.kr/portal/main', 'https://www.hometax.go.kr/', 'https://neis.go.kr/', 'https://obank.kbstar.com/', 'https://www.kbanknow.com/', 'https://www.tossbank.com/',
  'https://discord.com/channels/@me', 'https://discord.com/app', 'https://web.telegram.org/a/', 'https://web.whatsapp.com/', 'https://www.messenger.com/t/1', 'https://app.slack.com/client/T1',
  'https://docs.google.com/document/d/1', 'https://www.notion.so/page', 'https://pay.naver.com/', 'https://www.kakaopay.com/']) assert.ok(skipped(u), `말랑이 들어가면 안 되는 곳: ${u}`);
assert.ok(!skipped('https://blog.naver.com/x') && !skipped('https://notmail.naver.com.evil.io/') && !skipped('https://pann.nate.com/talk/1'));
console.log('manifest ok');
