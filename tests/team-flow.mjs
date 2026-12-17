import assert from 'node:assert/strict';
import { lab } from './lab.mjs';
const t = await lab();
try {
  const a = t.owner,
    room = 'general';
  await a.run('newTeam', { name: '운영' });
  const hidden = (await a.run('room', { name: '선택 토픽', kind: 'chat', auto: false })).room;
  const b = await t.invite('teamone'),
    c = await t.invite('teamtwo');
  assert(!(await b.get()).rooms.some((r) => r.id === hidden));
  await a.run('post', { room: hidden, text: '공개 프로젝트 본문' });
  assert.equal((await b.call('/find', { q: '공개 프로젝트', public: true })).results.length, 1);
  assert.equal((await b.call('/find', { q: '공개 프로젝트' })).results.length, 0);
  await a.run('bulkInvite', { rooms: [hidden, room], users: [b.id, c.id] });
  await a.run('orgEdit', { id: b.id, department: '상품 / 기획', role: '팀장' });
  assert.equal((await b.get()).members.find((x) => x.id === b.id).role, '팀장');
  await b.run('orgEdit', { id: c.id, role: '테스트' }, 403);
  const users = [b.id, c.id];
  const d = (await a.run('room', { kind: 'dm', users, name: '데이터' })).room;
  assert.notEqual(d, (await a.run('room', { kind: 'dm', users, separate: true, name: '보고' })).room);
  const first = await b.run('post', { room: d, text: '첫 대화' });
  await a.run('convert', { room: d, name: '검토', description: '시안' });
  assert((await b.get()).messages.some((m) => m.id === first.id));
  await a.run('sharePost', { room, id: first.id, text: '검토 요청' });
  assert((await c.get()).messages.some((m) => m.source === first.id));
  const direct = (await a.run('room', { kind: 'dm', users: [b.id] })).room;
  for (const v of [true, false]) {
    await b.run('hideRoom', { room: direct });
    assert.equal((await b.get()).prefs.hiddenRooms.includes(direct), v);
  }
  await b.run('issue', { text: '권한 확인 요청' });
  const issue = (await a.get()).issues[0];
  assert.equal((await c.get()).issues.length, 0);
  await a.run('answerIssue', { id: issue.id, text: '확인했습니다' });
  assert.equal((await b.get()).issues[0].answer, '확인했습니다');
  console.log(
    'PASS opt-in, public search, bulk membership, department, group conversion, sharing, hiding and help desk',
  );
  await b.run('userSettings', {
    away: true,
    from: Date.now() - 1000,
    until: Date.now() + 60000,
    silent: true,
    hours: true,
    days: ['1'],
    start: '09:00',
    end: '16:00',
    simultaneous: false,
  });
  assert.equal((await b.get()).prefs.simultaneous, false);
  assert((await c.get()).members.find((x) => x.id === b.id).away.silent);
  await a.run('post', { room, text: '읽음 확인' });
  await b.run('read', { room, time: Date.now() });
  assert((await a.get()).readBy[room][b.id] > 0);
  assert.equal((await c.get()).readBy[room][b.id], 0);
  await a.run('policy', { receipts: 'off', mobileDownload: false });
  assert.deepEqual((await a.get()).readBy[room], {});
  const f = await a.call('/file', Buffer.from('fixture'), 200, { 'x-name': 'plan.txt' });
  await a.run('post', { room, files: [f.id] });
  await b.call('/file/' + f.id, null, 403, { 'user-agent': 'iPhone Mobile' });
  assert.equal(String(await b.call('/file/' + f.id)), 'fixture');
  await a.run('policy', { network: '192.0.2.0/24', except: [b.id] });
  await c.call('/state', null, 401);
  assert.equal((await b.get()).me, b.id);
  await a.run('policy', { network: '' });
  console.log('PASS absence, notification settings, scoped receipts, file/device and IP exceptions');
  const { space: project } = await a.run('projectCreate', { name: '확인' });
  await a.run('workRule', { project, when: 'move', step: 3, next: -1, days: 1, follow: '업로드' });
  await a.run('work', { project, name: '검토', step: 1, start: Date.now(), due: Date.now() + 60000 });
  const id = (await a.get()).projects[0].tasks[0].id;
  await a.run('move', { project, id, step: 3 });
  await a.run('move', { project, id, step: 3 });
  assert.equal((await a.get()).projects[0].tasks.length, 2);
  await a.run('workTemplate', { project, name: '제작' });
  const template = (await a.get()).templates[0].id;
  await a.run('projectCreate', { name: '다음 작업', template });
  assert.equal((await a.get()).projects[1].tasks.length, 2);
  await a.run('admin', { id: b.id, op: 'transfer', confirm: '운영' });
  assert((await b.get()).teamOwner);
  await a.run('policy', { receipts: 'room' }, 403);
  console.log('PASS once-only follow-up, template reuse and team owner transfer');
} finally {
  await t.close();
}
