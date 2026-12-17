// Run only with ANNECY_LOCAL_AI. This exercises real inference and public search
// using fixed test questions. It never touches the messenger database.
import assert from 'node:assert/strict';
import { aiRequest, aiStatus } from '../app/assistant.mjs';
const ai = aiStatus();
assert(ai.localChat && ai.localSearch);
const check = (ok, msg, status) => {
  if (!ok) throw Object.assign(new Error(msg), { status });
};
const actor = { team: 'qa', user: 'qa' },
  prefs = { language: 'en', auto: true, provider: ai.chat };
const t = { preferences: { qa: prefs }, rooms: [{ id: 'test' }], members: [{ id: 'qa', name: 'QA' }] };
const rows = ['회의는 금요일 오후 3시입니다.', '첨부한 견적서를 확인해 주세요.'].map((text, i) => ({
  id: 'msg' + i,
  text,
  time: i,
  author: 'qa',
  room: 'test',
}));
const run = (body) =>
  aiRequest(
    actor,
    { room: 'test', ...body },
    t,
    () => rows,
    check,
    (x) => x,
  );
const translated = await run({ kind: 'translate', ids: rows.map((r) => r.id), provider: ai.chat });
console.log('Translation', translated);
assert.match(translated.items[0].text, /Friday/i);
assert.match(translated.items[1].text, /quote|quotation|estimate|proposal/i);
prefs.language = 'ko';
const summary = await run({ kind: 'summary', from: 0, to: 3, provider: ai.chat });
console.log('Summary', summary);
assert(summary.items.every((item) => rows.some((m) => m.id === item.source)));
let turns = ['에펠탑은 어느 도시와 나라에 위치해 있나요?'];
for (const pattern of [/파리|Paris/i, /1889/]) {
  const result = await run({ kind: 'search', turns, provider: ai.web });
  console.log(result.query, result.answer, result.sources.map((s) => s.title).slice(0, 4));
  assert.match(result.answer, pattern);
  assert(result.sources.length > 0 && result.sources.every((s) => s.url.startsWith('https://')));
  turns.push(result.answer, '이 탑이 완공된 연도는?');
}
console.log('PASS local translation, grounded summary, live search and follow-up');
