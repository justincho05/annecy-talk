import assert from 'node:assert/strict';
import { lab } from './lab.mjs';
import support from '../app/vendor/support.cjs';
const test = await lab();
try {
  const a = test.owner;
  await a.run('newTeam', { name: '연구' });
  const r = 'general';
  const b = await test.invite('staff');
  const c = await test.invite('vendor', { guest: true, rooms: ['news'] });
  assert.deepEqual(
    (await c.get()).rooms.map((x) => x.kind),
    ['board', 'self'],
  );
  await c.run('join', { room: r }, 403);
  await c.run('room', { kind: 'dm', users: ['me'] }, 403);
  await b.run('policy', { mark: true }, 403);
  await a.run('roomPolicy', { room: r, auto: true, readonly: true });
  await b.run('post', { room: r, text: 'x' }, 403);
  const m = await a.run('post', { room: r, text: '공지' });
  await a.run('roomPolicy', { room: r, auto: true, archived: true });
  await a.run('post', { room: r, text: 'x' }, 403);
  await a.run('roomPolicy', { room: r, auto: true });
  await a.run('admin', { op: 'admin', id: b.id });
  assert((await b.get()).admin);
  await b.call('/admin', {});
  await a.run('admin', { op: 'admin', id: b.id });
  await b.call('/admin', {}, 403);
  await b.run('profile', { name: 'staff', department: '개발', role: '직원' });
  const mention = await a.run('post', { room: r, text: '@부서:개발 초안' });
  assert((await b.get()).alerts.includes(mention.id));
  await b.run('unread', { room: r });
  assert((await b.get()).prefs.unreadRooms.includes(r));
  console.log('PASS membership, guest, room rules, access, department, unread');
  const raw = Buffer.from('annecy research budget 2026');
  const f = await a.call('/file', raw, 200, { 'x-name': 'plan.txt' });
  const reply = await a.run('post', { room: r, parent: m.id, files: [f.id] });
  await c.call('/preview', { id: f.id }, 403);
  assert.match((await b.call('/preview', { id: f.id })).text, /budget/);
  assert((await b.call('/ask', { question: 'budget', searchOnly: true })).matches.length);
  assert.equal((await c.call('/ask', { question: 'budget', searchOnly: true })).matches.length, 0);
  await a.run('policy', { download: 'admin', preview: false, external: true });
  await b.call('/file/' + f.id, null, 403);
  await b.call('/preview', { id: f.id }, 403);
  await b.run('forward', { room: r, id: reply.id }, 403);
  const link = await a.run('fileLink', { id: f.id });
  assert.deepEqual(await c.call('/shared/' + link.token), raw);
  await a.run('cancelLink', { id: (await a.get()).shares[0].id });
  await c.call('/shared/' + link.token, null, 404);
  await a.run('policy', { download: 'all', preview: true });
  const d = (await a.run('driveCreate', { name: '기획', users: [b.id] })).space;
  await a.run('driveFolder', { id: d, name: '예산' });
  await a.run('driveUpload', { id: d, folder: (await a.get()).drives[0].folders[0].id, files: [f.id] });
  assert.equal((await b.get()).drives[0].files.length, 1);
  assert.equal((await c.get()).drives.length, 0);
  await a.run('detach', { id: reply.id, file: f.id });
  await a.run('spaceEdit', { kind: 'drives', id: d, name: '기획', users: [] });
  await b.call('/file/' + f.id, null, 403);
  assert.equal((await b.call('/ask', { question: 'budget', searchOnly: true })).matches.length, 0);
  const { token, id } = await a.call('/screen', { room: r });
  await a.call('/display', Buffer.from([255, 216, 255, 1]), 200, { 'x-display': token });
  assert((await b.get()).screens.length);
  await b.call('/screen/' + id);
  await c.call('/screen/' + id, null, 403);
  await a.call('/screen', { stop: id });
  await b.call('/screen/' + id, null, 403);
  console.log('PASS file access, previews, private search, revocable links, shared drive, display frame ACL');
  const project = (await a.run('projectCreate', { name: '출시', users: [b.id] })).space;
  await a.run('workRule', { project, when: 'move', step: 1, next: 2, days: 3, assignee: b.id });
  const start = Date.now(),
    due = start + 3600000;
  await b.run('work', { project, name: '계획', step: 0, start, due, source: m.id });
  const task = (await b.get()).projects[0].tasks[0];
  await b.run('move', { project, id: task.id, step: 1 });
  assert.equal((await a.get()).projects[0].tasks[0].step, 2);
  await c.run('move', { project, id: task.id, step: 1 }, 403);
  await a.run('workTemplate', { project, name: 'standard' });
  await b.run('workNote', { project, name: '노트', text: '테스트' });
  const multi = await b.run('assignTask', {
    room: r,
    title: '검토',
    text: '검토요청',
    users: ['me', b.id],
    start,
    due,
  });
  for (const u of [a, b]) await u.run('taskUpdate', { id: multi.id });
  assert((await a.get()).messages.find((x) => x.id === multi.id).task.done);
  await a.run('meeting', {
    room: r,
    title: '미팅',
    time: start,
    end: due,
    repeat: 'weekly',
    until: due + 86400000,
    users: [b.id],
  });
  await b.run('rsvp', { id: (await b.get()).events[0].id, accept: true });
  assert.equal((await a.get()).events[0].answers[b.id], '참석');
  assert.equal((await c.get()).events.length, 0);
  console.log('PASS workflow rules, work permissions, notes, multi-assignee completion, calendar and RSVP');
  await a.run('admin', { id: b.id, op: 'pause' });
  await b.call('/state', null, 401);
  await a.run('admin', { id: b.id, op: 'resume' });
  await b.call('/login', { login: 'staff', password: test.password });
  assert(!(await b.get()).rooms.some((x) => x.id === r));
  await a.run('admin', { id: b.id, op: 'retire' });
  await b.call('/login', { login: 'staff', password: test.password }, 401);
  await a.call('/account', { login: 'owner', password: test.password });
  const { secret } = await a.call('/security', { op: 'begin' });
  const code = new support.otp.TOTP({ secret }).generate();
  const { codes } = await a.call('/security', { op: 'finish', code });
  await a.run('policy', { requireOtp: true });
  await c.call('/state', null, 401);
  const x = test.client(),
    login = { login: 'owner', password: test.password };
  await x.call('/login', { ...login, otp: code }, 403);
  await x.call('/login', { ...login, otp: codes[0] });
  await x.call('/login', { ...login, otp: codes[0] }, 403);
  await x.call('/security', { op: 'lock' });
  await x.call('/state', null, 423);
  await x.call('/security', { op: 'unlock', password: test.password });
  assert((await x.get()).admin);
  console.log('PASS pause/resume, retirement, 2FA enrollment, replay refusal, recovery code, lock');
} finally {
  await test.close();
}
