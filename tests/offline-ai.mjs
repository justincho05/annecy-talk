import assert from 'node:assert/strict';
import { lab } from './lab.mjs';
assert(process.env.ANNECY_LAB_AI);
const t = await lab();
try {
  const a = t.owner;
  await a.run('newTeam', { name: '번역 검사' });
  const room = 'general';
  const { id } = await a.run('post', { room, text: 'The annual meeting will be held on Friday, at 3 pm.' });
  await a.run('roomPolicy', { room, translate: true, auto: true });
  const s = await a.get();
  assert(s.ai.localChat);
  const korean = '이 글은 한국어 원문입니다.';
  const second = await a.run('post', { room, text: korean });
  const res = await a.call('/ai', { kind: 'translate', room, ids: [id, second.id], provider: s.ai.chat });
  assert.equal(res.items.find((item) => item.id === second.id).text, korean);
  console.log('Translation', res.items);
  assert.match(res.items[0].text, /금요일/);
  const answer = await a.call('/ask', { question: '회의가 무슨 요일이야?', room });
  console.log(answer.answer);
  assert.match(answer.answer, /금요일|Friday/i);
  const polish = await a.call('/ask', { question: '서류 보내주세요', write: true });
  console.log(polish.answer);
  assert(polish.edited && /[가-힣]/.test(polish.answer));
  console.log('PASS local model translation, follow-up and writing');
  const file = await a.call('/file', Buffer.from('겨울 카탈로그 초판 발주 수량은 7624부입니다.'), 200, {
    'x-name': 'catalog.txt',
  });
  await a.run('post', { room, files: [file.id] });
  await a.call('/preview', { id: file.id });
  const doc = await a.call('/ask', {
    question: '겨울 카탈로그 초판의 발주 수량은 몇 부인가요?',
    id: file.id,
  });
  assert.equal(doc.matches[0].file, file.id);
  assert.match(doc.answer, /7,?624/);
  assert.doesNotMatch(doc.answer, /[{}]|evidence_number|",\s*"/i);
  console.log('PASS local document answer, clean text and source link');
} finally {
  await t.close();
}
