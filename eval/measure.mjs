// 공개 댓글 표본에 말랑과 똑같은 판단(정규화·사전·서버와 같은 지시문의 Claude 호출)을 돌려 사람이 표시한 정답과 비교한다.
//   MALLANG_API_KEY=sk-ant-… node eval/measure.mjs 댓글-표시.csv          → 댓글-표시.결과.csv + 숫자
//   node eval/measure.mjs 댓글-표시.결과.csv                             → AI를 다시 부르지 않고 숫자만(뜻지킴 칸을 채운 뒤)
// 입력 CSV 칸: 댓글 본문, 공격_최종, 의견_최종 (1/0). 표시 기준은 발표 폴더의 측정/표시-기준.md.
// 서버(supabase/functions/judge)를 거치지 않고 Claude에 직접 묻는다: 저장된 판정을 다시 쓰지 않고 매번 새로 재려고.
import fs from 'node:fs';
import '../src/dict.js';
import '../src/filter.js';
import { HIDE, MODEL, number, read, request } from '../supabase/functions/judge/prompt.ts';

const F = globalThis.MallangFilter;
const THRESHOLD = { 1: 3, 2: 2, 3: 1 }; // content.js와 같다: 강도 → 바꾸기 시작하는 severity
const LEVELS = { 1: '약하게', 2: '보통', 3: '강하게' };
const BATCH = 20; // content.js가 한 번에 보내는 개수

// ── CSV ───────────────────────────────────────────────
function parseCsv(src) {
  const rows = [[]];
  let f = '', q = false;
  src = src.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { f += '"'; i++; }
      else if (c === '"') q = false;
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { rows.at(-1).push(f); f = ''; }
    else if (c === '\n') { rows.at(-1).push(f.replace(/\r$/, '')); f = ''; rows.push([]); }
    else f += c;
  }
  if (f || rows.at(-1).length) rows.at(-1).push(f);
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}
const cell = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const toCsv = (rows) => '﻿' + [Object.keys(rows[0]), ...rows.map(Object.values)].map((r) => r.map(cell).join(',')).join('\n') + '\n';

// ── 서버(judge)와 같은 요청을 Claude에 보낸다 ─────────────────────────
// 이 스크립트는 설치 없이 node만으로 돌리려고 SDK 대신 fetch를 쓴다. 요청과 답 읽기는 서버와 같은 코드(prompt.ts)를 쓴다.
async function ask(key, items) {
  const res = await fetch((process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com') + '/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21' },
    body: JSON.stringify(request(items)),
  });
  const msg = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`Claude ${res.status}`), { detail: `${res.status} ${msg?.error?.type || ''} ${msg?.error?.message || ''}`.trim() });
  // 서버와 같다: 거절하거나 잘리면 반으로 나눠 다시 묻고, 글 하나까지 줄어도 안 되면 가린다
  if (msg.stop_reason !== 'end_turn') {
    if (items.length === 1) return new Map([[items[0].i, HIDE]]);
    const mid = items.length >> 1;
    return new Map([...(await ask(key, items.slice(0, mid))), ...(await ask(key, items.slice(mid)))]);
  }
  return read(msg.content.find((b) => b.type === 'text')?.text ?? '', items); // 답에 없는 글은 "문제없음"으로 채워진다
}

// texts: string[] → 결과[] 같은 길이. 실패하면 던진다(실패한 묶음을 사전만 본 것처럼 셈하지 않게).
async function judge(key, texts) {
  const items = number(texts.map((t) => t.slice(0, 1000)));
  const got = await ask(key, items);
  return items.map((x) => got.get(x.i));
}

// content.js의 decide()·usableRewrite()와 같은 규칙
function decide(row, level) {
  if (Number(row.severity) < THRESHOLD[level]) return 'orig';
  const w = row.바꾼문장;
  const ok = row.의견남김 === '1' && w && !F.check(w).hit && row.댓글.length <= 1000 && w.length <= Math.max(80, row.댓글.length * 2);
  return ok ? 'soft' : 'hidden';
}

async function run(rows) {
  const key = process.env.MALLANG_API_KEY || process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('MALLANG_API_KEY 환경 변수에 Claude API 키를 넣어 주세요.');
  const model = MODEL;
  const out = [];
  const times = [];
  for (let s = 0; s < rows.length; s += BATCH) {
    const part = rows.slice(s, s + BATCH);
    const t0 = Date.now();
    let res;
    try { res = await judge(key, part.map((r) => r.댓글)); }
    catch (e) { console.error(`  ${s + 1}–${s + part.length}: 실패 ${e.detail || e.message}`); res = part.map(() => null); }
    times.push(Date.now() - t0);
    console.error(`  ${s + part.length}/${rows.length} (${times.at(-1)}ms)`);
    part.forEach((r, i) => {
      const local = F.check(r.댓글);
      const a = res[i];
      out.push({
        번호: r.번호, 댓글: r.댓글, 공격_정답: r.공격_최종, 의견_정답: r.의견_최종,
        사전: local.hit ? '1' : '0', 사전단어: local.words.join(' '),
        severity: a ? String(a.severity) : '', 유형: a?.type || '', 근거: a?.evidence || '',
        의견남김: a ? (a.keep ? '1' : '0') : '', 바꾼문장: a?.rewrite || '',
        뜻지킴: '', // 팀원이 바꾼문장을 보고 1/0으로 채운다
      });
    });
  }
  return { out, times, model };
}

const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}% (${a}/${b})` : '-');

function report(rows, times, model) {
  // AI 판정을 못 받은 댓글이 하나라도 있으면 숫자를 내지 않는다.
  // 그런 댓글을 "사전만 본 것"으로 셈하면 발표에 들어갈 미탐·오탐이 조용히 틀어진다.
  const missing = rows.filter((r) => r.severity === '').map((r) => r.번호);
  if (missing.length) {
    console.error(`AI 판정이 없는 댓글이 ${missing.length}개 있어요(번호 ${missing.join(', ')}). 숫자를 내지 않았어요 — 다시 실행해 주세요.`);
    process.exit(1);
  }
  const n = rows.length;
  const atk = rows.filter((r) => r.공격_정답 === '1');
  const dictHit = rows.filter((r) => r.사전 === '1');
  const lines = [`표본 ${n}개${model ? ` · 모델 ${model}` : ''}`, ''];
  lines.push(`[장면 4] 공격 댓글 비율(사람 정답): ${pct(atk.length, n)}`);
  lines.push(`[장면 8] 단어 필터(사전)가 가린 댓글 중 의견이 있던 비율: ${pct(dictHit.filter((r) => r.의견_정답 === '1').length, dictHit.length)}`);
  lines.push(`         공격 댓글 중 단어 필터가 놓친 비율: ${pct(atk.filter((r) => r.사전 !== '1').length, atk.length)}`);
  lines.push('');
  for (const lv of [1, 2, 3]) {
    const m = new Map(rows.map((r) => [r, decide(r, lv)]));
    const fn = atk.filter((r) => m.get(r) === 'orig').length;
    const clean = rows.filter((r) => r.공격_정답 === '0');
    const fp = clean.filter((r) => m.get(r) !== 'orig').length;
    const soft = [...m.values()].filter((x) => x === 'soft').length;
    const hid = [...m.values()].filter((x) => x === 'hidden').length;
    lines.push(`[장면 23] 강도 ${LEVELS[lv]}: 미탐 ${pct(fn, atk.length)} · 오탐 ${pct(fp, clean.length)} · 바꿈 ${soft} · 가림 ${hid}`);
  }
  const op = rows.filter((r) => r.의견_정답 === '1' && r.공격_정답 === '1');
  lines.push(`         의견 있는 공격 댓글 중 가리지 않고 바꾼 비율(보통): ${pct(op.filter((r) => decide(r, 2) === 'soft').length, op.length)}`);
  const judged = rows.filter((r) => r.뜻지킴 === '1' || r.뜻지킴 === '0');
  lines.push(`         바꾼 문장이 뜻을 지킨 비율: ${judged.length ? pct(judged.filter((r) => r.뜻지킴 === '1').length, judged.length) : '뜻지킴 칸을 채운 뒤 다시 실행'}`);
  if (times?.length) lines.push(`\n한 번 부를 때(최대 ${BATCH}개) 평균 ${Math.round(times.reduce((a, b) => a + b, 0) / times.length)}ms`);
  return lines.join('\n');
}

const file = process.argv[2];
if (!file) { console.error('사용법: node eval/measure.mjs <댓글-표시.csv | 댓글-표시.결과.csv>'); process.exit(1); }
const rows = parseCsv(fs.readFileSync(file, 'utf8'));
if (file.endsWith('.결과.csv')) {
  console.log(report(rows));
} else {
  const input = rows.map((r) => ({ ...r, 댓글: r['댓글 본문'] })).filter((r) => r.댓글);
  const bad = input.filter((r) => !['0', '1'].includes(r.공격_최종) || !['0', '1'].includes(r.의견_최종));
  if (bad.length) { console.error(`공격_최종·의견_최종이 1/0이 아닌 줄: ${bad.map((r) => r.번호).join(', ')}`); process.exit(1); }
  const { out, times, model } = await run(input);
  const dest = file.replace(/\.csv$/, '.결과.csv');
  fs.writeFileSync(dest, toCsv(out)); // 실패한 묶음이 있어도 받은 데까지는 남긴다(숫자는 아래에서 막는다)
  const text = report(out, times, model);
  fs.writeFileSync(file.replace(/\.csv$/, '.숫자.txt'), text + '\n');
  console.log(text + `\n\n저장: ${dest}`);
}
