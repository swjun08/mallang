// 글 묶음을 받아 판정을 돌려준다. 확장은 Claude를 직접 부르지 않고 여기로 보낸다(키는 서버에만 있다).
// 흐름: judge_begin(토큰 확인 · 저장된 판정 · "묻는 중" 표시 · 쓸 양 예약)
//       → judge_key(그 반 선생님이 넣은 Claude 키를 잠근 값. 없거나 맞지 않으면 서버의 ANTHROPIC_API_KEY, 그것도 없으면 NO_KEY)
//       → 이 요청이 맡은 글만 Claude에, 다른 요청이 묻는 중인 글은 그 답을 기다림
//       → judge_end(새 판정 저장 · 안 쓴 예약 돌려주기 · 반 숫자 세기)
// {action: "key"}로 부르면 선생님이 붙인 키를 확인하고 잠가서 저장한다(saveKey). 키 원문은 DB에도, 어떤 응답에도 나가지 않는다.
// 우리 토큰(s_…/t_…)으로 직접 확인하므로 Supabase의 JWT 검사는 꺼 둔다(config.jsonc의 verify_jwt: false).
// 글 내용은 로그에 남기지 않는다.
import Anthropic from '@anthropic-ai/sdk';
import { HIDE, number, PROMPT_VERSION, read, request, tidy } from './prompt.ts';

type Verdict = { severity: number; type: string; evidence: string; keep: boolean; rewrite: string };
type Item = { h: string; t: string };

const MAX_TEXTS = 40;
const MAX_LEN = 1000; // 이보다 긴 글은 앞부분만 본다(확장은 그런 글을 순화문 대신 가린다)
// Claude 한 번에 기다리는 시간. 확장은 25초쯤 기다리다 사전 판단으로 넘어가므로 그보다 오래 붙잡지 않는다.
const CALL_MS = Number(Deno.env.get('JUDGE_TIMEOUT_MS')) || 25_000;
// 요청 하나가 쓸 수 있는 시간. 늦게라도 답을 얻으면 저장되어 다음에 보는 사람은 바로 받는다.
const TOTAL_MS = CALL_MS * 2 + 2_000;
// 한 번에 묻는 글자 수. 묶음이 크면 답이 길어져 시간 안에 못 끝내므로 미리 나눠 함께 묻는다.
const CHUNK_CHARS = 2000; // 1000자 글 둘이면 한 번. 길고 공격적인 글이 몰려도 한 번에 25초를 넘기지 않게

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 표를 직접 만지지 않고 서버 전용 함수(judge_*·ai_key_try·ai_key_save)만 부른다.
// 새 비밀 키(sb_secret_…)는 apikey 헤더로만 받고, 예전 service_role 키(JWT)는 Authorization에도 실어야 한다.
const DB = Deno.env.get('SUPABASE_URL');
const SECRET: string = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ??
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

async function rpc(fn: string, args: unknown) {
  const res = await fetch(`${DB}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: SECRET,
      ...(SECRET.startsWith('eyJ') ? { Authorization: `Bearer ${SECRET}` } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(body?.message || `db ${res.status}`), { code: body?.code });
  return body;
}

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const isKeyError = (e: unknown) => e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError;
// 키는 맞는데 그 계정의 크레딧이 떨어졌다(Anthropic은 400으로 답한다)
const isNoCredit = (e: unknown) => e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message);
// 가짜 Claude로 돌릴 때만 주소를 바꾼다. 내 컴퓨터 밖 주소는 받지 않는다(선생님 키가 다른 곳으로 새지 않게).
const BASE_URL = (() => {
  const u = Deno.env.get('ANTHROPIC_BASE_URL');
  if (!u) return undefined;
  try {
    if (['127.0.0.1', 'localhost'].includes(new URL(u).hostname)) return u;
  } catch { /* 주소 모양이 아니다 */ }
  console.error('ANTHROPIC_BASE_URL은 내 컴퓨터 주소(127.0.0.1·localhost)만 받아요. 무시하고 Anthropic에 바로 물어요.');
  return undefined;
})();
const KEY_SHAPE = /^sk-ant-[\w-]{20,250}$/;
// Claude Console의 관리자 키(sk-ant-admin…)와 로그인 토큰(sk-ant-oat…)은 받지 않는다. API Keys에서 만든 키만.
const KEY_KIND = /^sk-ant-(admin|oat)/;

// 선생님 키는 DB에 넣기 전에 잠근다(AES-GCM). 선생님 id에 묶어 잠그므로 DB 안에서 다른 선생님 줄로 옮겨도 열리지 않는다.
// 잠금 비밀값: MALLANG_KEY_SECRET이 있으면 그것, 없으면 판별 함수만 가진 서버 비밀 키에서 만든다(DB에는 없는 값).
const LOCK = Deno.env.get('MALLANG_KEY_SECRET') || (SECRET ? 'mallang-key-lock:' + SECRET : '');
const lockKey = LOCK
  ? crypto.subtle.digest('SHA-256', new TextEncoder().encode(LOCK))
    .then((d) => crypto.subtle.importKey('raw', d, 'AES-GCM', false, ['encrypt', 'decrypt']))
  : null;
if (!LOCK) console.error('잠금 비밀값이 없어 선생님 Claude 키를 넣거나 쓸 수 없어요(서버 키만 써요).');
const enc = new TextEncoder();
async function seal(key: string, teacher: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(teacher) }, await lockKey!, enc.encode(key));
  return 'v1.' + btoa(String.fromCharCode(...iv, ...new Uint8Array(ct)));
}
async function unseal(sealed: string, teacher: string) {
  const b = Uint8Array.from(atob(sealed.replace(/^v1\./, '')), (c) => c.charCodeAt(0));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: enc.encode(teacher) }, await lockKey!, b.slice(12));
  return new TextDecoder().decode(pt);
}

// 실패 이유는 종류만 돌려준다. Claude가 준 문장이나 키는 밖으로 내보내지 않는다.
function aiError(e: unknown) {
  if (e instanceof Anthropic.APIConnectionError) return json(502, { code: 'AI', detail: 'connection' });
  if (e instanceof Anthropic.APIError) {
    return json(502, { code: 'AI', detail: `${e.status ?? ''} ${e.type ?? ''}`.trim() });
  }
  return json(502, { code: 'AI', detail: 'bad_output' });
}

// 선생님이 붙인 키: 모양 → 확인 횟수(ai_key_try: 선생님·요청이 온 곳·서비스 전체) → Anthropic에 무료 요청(모델 목록)으로 맞는지 확인
// → 잠가서 Vault에 저장(ai_key_save). 틀린 키는 저장하지 않는다. 실패 이유는 코드로만 돌려주고 로그에도 키를 남기지 않는다.
async function saveKey(token: string, raw: unknown, from: string | null) {
  const key = typeof raw === 'string' ? raw.trim() : '';
  if (!KEY_SHAPE.test(key)) return json(400, { code: 'KEY_FORMAT' });
  if (KEY_KIND.test(key)) return json(400, { code: 'KEY_KIND' });
  if (!lockKey) {
    console.error('잠금 비밀값이 없어 선생님 키를 저장하지 않았어요.');
    return json(502, { code: 'KEY_CHECK' });
  }
  const fail = (e: unknown) => {
    const code = (e as Error).message;
    if (code === 'AUTH') return json(401, { code });
    if (code === 'KEY_SLOW') return json(429, { code });
    return json(502, { code: 'KEY_CHECK' });
  };
  let teacher: string;
  try {
    teacher = await rpc('ai_key_try', { p_token: token, p_from: from });
  } catch (e) {
    return fail(e);
  }
  try {
    await new Anthropic({ apiKey: key, baseURL: BASE_URL, timeout: 10_000, maxRetries: 1 }).models.list({ limit: 1 });
  } catch (e) {
    return isKeyError(e) ? json(400, { code: 'KEY_WRONG' }) : json(502, { code: 'KEY_CHECK' });
  }
  try {
    const sealed = await seal(key, teacher);
    return json(200, { ai: await rpc('ai_key_save', { p_token: token, p_key: sealed, p_hint: 'sk-ant-…' + key.slice(-4) }) });
  } catch (e) {
    return fail(e);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const body = req.method === 'POST' ? await req.json().catch(() => null) : null;
  if (body?.action === 'key' && typeof body.token === 'string') {
    // 요청이 온 곳(횟수 제한에만 쓴다). Supabase 앞단이 넣는 주소를 먼저 믿는다
    const from = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || null;
    return saveKey(body.token, body.key, from);
  }
  const texts: unknown = body?.texts;
  if (
    typeof body?.token !== 'string' || !Array.isArray(texts) || texts.length < 1 || texts.length > MAX_TEXTS ||
    texts.some((t) => typeof t !== 'string')
  ) {
    return json(400, { code: 'BAD_REQUEST' });
  }
  const draft = body.draft === true; // 학생이 쓰는 중인 글: 판정을 저장하지도, 저장된 걸 쓰지도, 반 숫자에 세지도 않는다
  const deadline = Date.now() + TOTAL_MS;

  // 지문은 다듬은 글로 낸다: 앞뒤 공백이나 줄바꿈만 다른 글이 다른 글로 세어지지 않게.
  const cut = (texts as string[]).map((t) => tidy(t, MAX_LEN));
  const hashes = await Promise.all(cut.map((t) => {
    const n = t.trim().replace(/\s+/g, ' ');
    return n ? sha256(PROMPT_VERSION + '\n' + n) : '';
  }));
  const textOf = new Map<string, string>(); // 지문 → 글(같은 글은 한 번만 묻는다)
  hashes.forEach((h, k) => h && !textOf.has(h) && textOf.set(h, cut[k]));

  let begin: {
    teacher: string; class: string | null; member: string | null;
    cached: Record<string, Verdict>; claimed: string[]; waiting: string[]; quota: boolean;
  };
  try {
    begin = await rpc('judge_begin', { p_token: body.token, p_hashes: [...textOf.keys()], p_draft: draft });
  } catch (e) {
    if ((e as Error).message === 'AUTH') return json(401, { code: 'AUTH' });
    console.error('judge_begin failed:', (e as Error).message);
    return json(502, { code: 'AI', detail: 'db' });
  }
  const ctx = { teacher: begin.teacher, class: begin.class, member: begin.member };
  const verdicts = new Map<string, Verdict>(Object.entries(begin.cached));
  const todo = begin.claimed; // 이 요청이 Claude에 물어볼 글(쓸 양은 이미 잡아 뒀다)

  const fresh = new Map<string, Verdict>(); // 새로 얻은 판정
  const brief = new Map<string, Verdict>(); // 거절돼서 가린 글: 잠깐만 저장한다
  const sent = new Set<string>(); // Claude에 실제로 보낸 글(보낸 건 실패해도 쓴 것으로 센다)
  const errors: unknown[] = [];
  const end = (seen = 0, attack = 0) =>
    rpc('judge_end', {
      p_ctx: ctx,
      p_results: draft ? {} : Object.fromEntries(fresh),
      p_brief: draft ? {} : Object.fromEntries(brief),
      p_drop: draft ? [] : todo.filter((h) => !fresh.has(h) && !brief.has(h)),
      p_refund: todo.length - sent.size,
      p_seen: seen,
      p_attack: attack,
    });

  // 다른 요청이 묻는 중인 글은 그 답이 저장되기를 기다린다(같은 글을 여러 번 묻지 않는다)
  const wait = async () => {
    let left = begin.waiting;
    const until = Math.min(deadline, Date.now() + 12_000);
    while (left.length && Date.now() < until) {
      await sleep(500);
      const got: Record<string, Verdict> = await rpc('judge_wait', { p_hashes: left }).catch(() => ({}));
      for (const [h, v] of Object.entries(got)) verdicts.set(h, v);
      left = left.filter((h) => !(h in got));
    }
  };

  // 키 상태 적기: 그사이 선생님이 키를 바꿨으면 새 키는 건드리지 않는다
  const mark = (secret: string, state: 'bad' | 'low' | 'ok') =>
    rpc('judge_key_mark', { p_teacher: begin.teacher, p_secret: secret, p_state: state })
      .catch((e) => console.error('judge_key_mark failed:', (e as Error).message));

  // 선생님 키(Anthropic이 받지 않았던 키는 빼고)가 먼저, 없으면 서버 키. 둘 다 없으면 저장된 판정만 주고 나머지는 사전으로 보라고 알린다.
  let mine: { id: string; key: string; low: boolean } | null = null;
  let why = ''; // 선생님 키로 못 물은 까닭: '' | 'bad_key' | 'no_credit'
  let noKey = false;
  if (todo.length) {
    let own: { id: string; key: string; bad: boolean; low: boolean } | null = null;
    if (lockKey) {
      try {
        own = await rpc('judge_key', { p_teacher: begin.teacher });
      } catch (e) {
        if ((e as { code?: string }).code !== 'PGRST202') {
          console.error('judge_key failed:', (e as Error).message);
          await end().catch((e) => console.error('judge_end failed:', (e as Error).message));
          return json(502, { code: 'AI', detail: 'db' });
        }
        // 함수를 먼저 올리고 마이그레이션을 아직 안 넣었다: 그동안은 서버 키만 쓴다
        console.error('judge_key가 없어요. 마이그레이션 20261129100000_ai_key.sql을 넣어 주세요.');
      }
    }
    if (own?.bad) why = 'bad_key';
    else if (own) {
      try {
        mine = { id: own.id, key: await unseal(own.key, begin.teacher), low: own.low };
      } catch {
        // 잠금 비밀값이 바뀌었거나 값이 망가졌다: 선생님이 다시 넣어야 한다
        console.error('선생님 키를 열지 못했어요(잠금 비밀값이 바뀌었나요?).');
        why = 'bad_key';
        await mark(own.id, 'bad');
      }
    }
    const apiKey = mine?.key || Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) {
      noKey = true;
      await wait();
    } else {
      // 시간이 넘은 요청을 통째로 다시 보내지 않는다(같은 걸 두 번 기다릴 뿐이다). 다시 해 볼지는 아래에서 직접 정한다.
      const client = new Anthropic({ apiKey, baseURL: BASE_URL, timeout: CALL_MS, maxRetries: 0 });

      // 바쁘다는 답(429·5xx)만 한 번 더 해 본다
      const call = async (items: ReturnType<typeof number>) => {
        for (let again = false;; again = true) {
          try {
            return await client.messages.create(request(items));
          } catch (e) {
            const busy = e instanceof Anthropic.APIError && !(e instanceof Anthropic.APIConnectionError) &&
              (e.status === 429 || (e.status ?? 0) >= 500);
            if (!busy || again || Date.now() + CALL_MS > deadline) throw e;
            await sleep(800);
          }
        }
      };
      const split = (items: Item[]): Promise<unknown> => {
        const mid = items.length >> 1;
        return Promise.all([ask(items.slice(0, mid)), ask(items.slice(mid))]);
      };
      // 묶음을 묻고 fresh·brief를 채운다. 못 얻은 글은 그냥 비워 둔다(null로 나가고 저장하지 않는다).
      // Claude가 묶음을 거절하거나, 답이 잘리거나, 시간이 넘으면 반으로 나눠 다시 묻는다.
      const ask = async (items: Item[]): Promise<unknown> => {
        if (Date.now() + 1000 > deadline) return; // 남은 시간이 없으면 보내지 않는다(예약은 돌려준다)
        const numbered = number(items.map((x) => x.t));
        items.forEach((x) => sent.add(x.h));
        let msg: Anthropic.Message;
        try {
          msg = await call(numbered);
        } catch (e) {
          if (e instanceof Anthropic.APIConnectionTimeoutError && items.length > 1) return split(items);
          return errors.push(e);
        }
        // 끝까지 답한 게 아니면(거절 refusal, 잘림 max_tokens 등) 그 답은 믿지 않는다
        if (msg.stop_reason !== 'end_turn') {
          if (items.length > 1) return split(items);
          return brief.set(items[0].h, HIDE);
        }
        // 답 앞에 생각 블록이 올 수 있어서 자리(순서)가 아니라 종류로 찾는다
        const text = msg.content.find((b): b is Anthropic.TextBlock => b.type === 'text')?.text ?? '';
        try {
          const got = read(text, numbered);
          numbered.forEach((n, k) => fresh.set(items[k].h, got.get(n.i)));
        } catch (e) {
          errors.push(e); // 번호가 밀렸거나 모양이 틀린 답: 통째로 버린다
        }
      };

      const chunks: Item[][] = [[]];
      let size = 0;
      for (const h of todo) {
        const t = textOf.get(h)!;
        if (chunks.at(-1)!.length && size + t.length > CHUNK_CHARS) (chunks.push([]), size = 0);
        chunks.at(-1)!.push({ h, t });
        size += t.length;
      }
      await Promise.all([...chunks.map(ask), wait()]);
    }
  } else {
    await wait();
  }

  for (const [h, v] of [...fresh, ...brief]) verdicts.set(h, v);
  if (todo.length || begin.waiting.length) {
    // 저장된 판정은 judge_begin이 이미 반 숫자에 셌다. 여기서는 이번에 새로 얻은 것만 센다.
    const got = [...todo, ...begin.waiting].map((h) => verdicts.get(h)).filter(Boolean) as Verdict[];
    if (!draft || todo.length > sent.size) {
      // 한 글에는 판정이 하나만 남는다. 다른 요청이 먼저 저장했으면 그쪽 판정으로 답한다.
      const stored: Record<string, Verdict> = await end(got.length, got.filter((v) => v.severity >= 2).length)
        .catch((e) => (console.error('judge_end failed:', (e as Error).message), {}));
      for (const [h, v] of Object.entries(stored ?? {})) verdicts.set(h, v);
    }
  }

  // 선생님 키의 상태를 적어 둔다. 맞지 않는 키(지웠거나 막힘)는 다음 요청부터 쓰지 않고, 관리 화면이 다시 넣어 달라고 한다.
  // 크레딧이 떨어진 키는 계속 써 본다(충전하면 바로 다시 돈다. Anthropic은 이런 요청에 요금을 매기지 않는다).
  if (mine) {
    if (errors.some(isKeyError)) await mark(mine.id, 'bad');
    else if (errors.some(isNoCredit)) await mark(mine.id, 'low');
    else if (mine.low && (fresh.size || brief.size)) await mark(mine.id, 'ok');
  }
  const results = hashes.map((h) => (h && verdicts.get(h)) || null);
  const failed = errors.length > 0 && !fresh.size && !brief.size;
  // 키 때문에 하나도 못 물었다(키가 없음 · 선생님 키가 맞지 않음 · 크레딧이 떨어짐): 저장된 판정은 주고 까닭을 붙인다.
  // 줄 판정이 하나도 없을 때만 503. 서버 키의 문제는 선생님이 고칠 수 없으니 아래의 AI 실패로 알린다.
  if (noKey || (failed && mine && errors.every((e) => isKeyError(e) || isNoCredit(e)))) {
    if (!noKey) why = errors.some(isNoCredit) ? 'no_credit' : 'bad_key';
    const detail = why ? { detail: why } : {};
    if (results.every((r) => r === null)) return json(503, { code: 'NO_KEY', ...detail });
    return json(200, { results, no_key: true, ...detail, ...(begin.quota ? { quota: true } : {}) });
  }
  // 물어본 글에서 판정을 하나도 못 얻었으면 실패로 알린다
  if (failed) return aiError(errors[0]);
  // 한도 때문에 못 물은 글이 있으면 알려 주되, 줄 수 있는 판정은 준다. 줄 게 하나도 없을 때만 429.
  if (begin.quota && results.every((r) => r === null)) return json(429, { code: 'QUOTA' });
  return json(200, begin.quota ? { results, quota: true } : { results });
});
