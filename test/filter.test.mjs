// node test/filter.test.mjs — 정규화·사전 규칙이 깨지면 여기서 멈춘다.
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
assert.equal(F.fingerprint('꺼져 진짜'), F.fingerprint('꺼져  진짜!!'));
assert.notEqual(F.fingerprint('꺼져 진짜'), F.fingerprint('좋아요'));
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
for (const bad of ['evil.com@example.com', 'example.com:8080', 'exa mple.com']) assert.equal(B.toRegex(bad), null, bad);
for (const skip of ['', '  ', '# 주석', '*', '**']) assert.equal(B.toRegex(skip), null);
assert.equal(B.rules(['a.com', '', 'b.com'], 'x').length, 2);
console.log('block ok');
