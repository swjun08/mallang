// 테스트용 가짜 Claude. 진짜 키 없이도 서버(Edge Function judge)의 전체 흐름을 돌려 보려고 쓴다.
// 내 컴퓨터용 서버(scripts/local-stack.sh up)에 들어 있고, 따로 띄울 수도 있다: node scripts/fake-claude.mjs 8787
// 진짜처럼 공격적인 글만 답한다. 판정은 아래 표의 낱말로만 정한다(진짜 판단이 아니다).
// 바꾼 문장은 공격만 뺀 것이어야 한다: 원문에 없는 말("다음엔 더 기대할게요" 같은)을 보태지 않는다.
// 글에 넣는 표시:
//   [refuse]    그 글이 든 묶음을 거절한다(stop_reason: refusal)
//   [badkey]    키가 틀렸다고 답한다(401)     [overloaded]  서버가 바쁘다고 답한다(529)
//   [renumber]  번호를 0부터 새로 매겨 답한다  [slow]        3초 뒤에 답한다

const RULES = [
  ['뇌가 없나', { severity: 2, type: '조롱', evidence: '뇌가 없나 ㅋㅋ', keep: true, rewrite: '영상 구성이 많이 아쉬웠어요.' }],
  ['ㅈ같', { severity: 3, type: '욕설', evidence: 'ㅈ같네', keep: true, rewrite: '자막 폰트가 영상이랑 잘 안 어울리는 것 같아요.' }],
  ['꺼져', { severity: 3, type: '욕설', evidence: '꺼져', keep: false, rewrite: '' }],
  ['고아냐', { severity: 3, type: '비하', evidence: '고아냐', keep: false, rewrite: '' }],
  ['접는 게', { severity: 1, type: '비꼼', evidence: '유튜브 접는 게 낫겠다', keep: true, rewrite: '이 정도면 영상이 많이 아쉬워요.' }],
  ['생각이 없는', { severity: 2, type: '조롱', evidence: '생각이 없는 듯', keep: true, rewrite: '이번 영상은 구성이 좀 아쉬웠어요.' }],
];
export const fakeVerdict = (text) => RULES.find(([k]) => text.includes(k))?.[1] ?? null;

// Messages API 요청 본문 → { status, body, items, delay }. 서버 종류(node·Deno)와 상관없이 쓰게 응답만 만든다.
export function fakeClaude(body) {
  const items = JSON.parse(body.messages.at(-1).content);
  const all = items.map((x) => x.t).join('\n');
  const delay = all.includes('[slow]') ? 3000 : 0;
  const error = (status, type, message) => ({ status, items, delay, body: { type: 'error', error: { type, message } } });
  if (all.includes('[badkey]')) return error(401, 'authentication_error', 'invalid x-api-key');
  if (all.includes('[overloaded]')) return error(529, 'overloaded_error', 'Overloaded');
  const base = { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 300 } };
  if (all.includes('[refuse]')) {
    return { status: 200, items, delay, body: { ...base, stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'general_harms', explanation: null }, content: [] } };
  }
  let results = items.map(({ i, t }) => ({ i, v: fakeVerdict(t) })).filter((r) => r.v).map(({ i, v }) => ({ i, ...v }));
  if (all.includes('[renumber]')) results = results.map((r, k) => ({ ...r, i: k }));
  // 진짜처럼 답 앞에 빈 생각 블록을 둔다(답을 자리로 찾는 코드를 잡아내려고)
  return { status: 200, items, delay, body: { ...base, stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '', signature: 'fake' }, { type: 'text', text: JSON.stringify({ results }) }] } };
}

// → { port, calls, close }. calls에는 받은 요청이 차례로 쌓인다.
export async function startFakeClaude(port = 0, host = '127.0.0.1') {
  const http = await import('node:http');
  const calls = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw);
      const out = fakeClaude(body);
      calls.push({ headers: req.headers, body, items: out.items });
      setTimeout(() => {
        res.writeHead(out.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(out.body));
      }, out.delay);
    });
  });
  return new Promise((resolve) => server.listen(port, host, () =>
    resolve({ port: server.address().port, calls, close: () => new Promise((r) => server.close(r)) })));
}

if (globalThis.process?.argv?.[1] && import.meta.url === `file://${process.argv[1]}`) {
  const { port } = await startFakeClaude(Number(process.argv[2]) || 8787);
  console.log(`가짜 Claude: http://127.0.0.1:${port}`);
}
