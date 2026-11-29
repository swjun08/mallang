// 내 컴퓨터용 서버의 대문. 실제 Supabase에서는 플랫폼이 해 주는 일을 흉내 낸다(scripts/local-stack.sh가 띄운다).
//   /rest/v1/*           → PostgREST. apikey를 확인하고, Authorization이 없으면 apikey를 대신 실어 준다
//   /functions/v1/<이름>  → supabase/functions/<이름> 을 작업자(worker)로 띄워 요청을 넘긴다
//   /_fake/*             → 가짜 Claude(키 없이 흐름을 확인할 때). /_fake/calls 로 받은 요청을 보고(GET) 비운다(DELETE)
//                          /_fake/v1/models 는 키 확인(선생님이 키를 넣을 때)
//                          /_fake/delay?ms=2500 으로 답을 늦춘다(기다리는 동안의 화면을 확인할 때). ms=0이면 다시 바로 답한다
import { fakeClaude, fakeModels } from '../fake-claude.mjs';

declare const EdgeRuntime: {
  userWorkers: { create(opts: Record<string, unknown>): Promise<{ fetch(req: Request): Promise<Response> }> };
};

const REST = Deno.env.get('STACK_REST_URL')!;
const KEYS = new Set([Deno.env.get('SUPABASE_ANON_KEY'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')]);
// 함수에는 실제 서버에서 받는 값만 넘긴다
const FUNCTION_ENV = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'JUDGE_TIMEOUT_MS',
  'MALLANG_KEY_SECRET']
  .filter((k) => Deno.env.get(k)).map((k) => [k, Deno.env.get(k)]);
const calls: unknown[] = [];
let delay = 0; // 가짜 Claude가 답하기 전에 기다리는 시간(밀리초)

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function rest(req: Request, url: URL) {
  const headers = new Headers(req.headers);
  if (req.method !== 'OPTIONS') {
    const key = headers.get('apikey');
    if (!key) return json(401, { message: 'No API key found in request' });
    if (!KEYS.has(key)) return json(401, { message: 'Invalid API key' });
    if (!headers.has('authorization')) headers.set('authorization', `Bearer ${key}`);
  }
  headers.delete('host');
  headers.delete('content-length');
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  const res = await fetch(REST + url.pathname.slice('/rest/v1'.length) + url.search, { method: req.method, headers, body });
  return new Response(res.body, { status: res.status, headers: res.headers });
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (url.pathname.startsWith('/rest/v1/')) return rest(req, url);

  const fn = url.pathname.match(/^\/functions\/v1\/([\w-]+)/)?.[1];
  if (fn) {
    try {
      const worker = await EdgeRuntime.userWorkers.create({
        servicePath: `/home/deno/functions/${fn}`,
        memoryLimitMb: 256,
        workerTimeoutMs: 400_000, // 작업자 하나가 사는 시간(실제 서버의 유료 한도와 같게). 지나면 새로 띄운다
        noModuleCache: false,
        importMapPath: null,
        envVars: FUNCTION_ENV,
      });
      return await worker.fetch(req);
    } catch (e) {
      return json(500, { message: String(e) });
    }
  }

  if (url.pathname === '/_fake/v1/models' && req.method === 'GET') {
    const headers = Object.fromEntries(req.headers);
    calls.push({ headers, path: '/v1/models' });
    const out = fakeModels(headers);
    return json(out.status, out.body);
  }
  if (url.pathname === '/_fake/v1/messages' && req.method === 'POST') {
    const body = await req.json();
    const headers = Object.fromEntries(req.headers);
    const out = fakeClaude(body, headers);
    calls.push({ headers, body, items: out.items });
    if (delay) await new Promise((done) => setTimeout(done, delay));
    if (out.delay) await new Promise((r) => setTimeout(r, out.delay));
    return json(out.status, out.body);
  }
  if (url.pathname === '/_fake/delay') {
    if (url.searchParams.has('ms')) delay = Math.min(20000, Math.max(0, Number(url.searchParams.get('ms')) || 0));
    return json(200, { ms: delay });
  }
  if (url.pathname === '/_fake/calls') {
    if (req.method === 'DELETE') calls.length = 0;
    return json(200, calls);
  }
  return json(404, { message: 'not found' });
});
