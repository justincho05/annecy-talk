import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
const base = process.env.TEST_RESOURCES || process.cwd();
const nonce = () => randomBytes(16).toString('hex');
const dir = mkdtempSync(join(tmpdir(), 'annecy-integration-'));
const mock = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const data = JSON.parse(Buffer.concat(chunks).toString());
  let answer;
  if (data.input) {
    assert.equal(data.input.length, 1);
    answer = {
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: 'Test result',
              annotations: [{ type: 'url_citation', url: 'https://example.org/', title: 'Test' }],
            },
          ],
        },
      ],
    };
  } else {
    const batch = JSON.parse(data.messages[1].content);
    const items = batch[0].id
      ? batch.map((x) => ({ id: x.id, text: 'Test translation' }))
      : [{ index: 0, section: 1, text: 'Test summary' }];
    answer = { choices: [{ message: { content: JSON.stringify({ items }) } }] };
  }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(answer));
});
mock.listen(0, '127.0.0.1');
await once(mock, 'listening');
const provider = 'http://127.0.0.1:' + mock.address().port;
let proc, origin;
const boot = async () => {
  proc = spawn(process.execPath, [resolve(base, 'app/server.mjs')], {
    env: {
      PATH: process.env.PATH,
      ANNECY_TEST: '1',
      ANNECY_DIR: dir,
      ANNECY_PORT: '0',
      ANNECY_AI_MODEL: 'test',
      ANNECY_SEARCH_URL: provider,
      ANNECY_AI_URL: provider,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const link = String((await once(proc.stdout, 'data'))[0]).trim();
  origin = new URL(link).origin;
  return link;
};
const stop = async () => {
  const end = once(proc, 'exit');
  proc.kill();
  await end;
};
function client() {
  let cookie = '';
  async function request(path, body, expected = 200, headers = {}) {
    const res = await fetch(new URL(path, origin), {
      method: body ? 'POST' : 'GET',
      redirect: 'manual',
      headers: { cookie, 'X-Annecy': '1', 'Content-Type': 'application/json', ...headers },
      body: !body ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
    });
    if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    assert.equal(res.status, expected, body?.action || path.split('/')[1]);
    return res.headers.get('content-type')?.includes('application/json')
      ? res.json()
      : Buffer.from(await res.arrayBuffer());
  }
  const get = () => request('/state'),
    act = (action, b = {}, code) => request('/action', { action, ...b }, code);
  return { request, get, act };
}
try {
  const a = client(),
    b = client(),
    c = client(),
    d = client();
  await a.request(await boot(), null, 303);
  const { team } = await a.act('newTeam', { name: '제품개발' });
  const credentials = { login: 'maria', password: nonce() };
  async function joinUser(x, name, account) {
    const { url } = await a.request('/invite', {});
    const token = new URL(url).hash.slice(6);
    await x.request('/join', { token, name, ...account });
    await x.request('/join', { token, name }, 403);
    return (await x.get()).me;
  }
  const bId = await joinUser(b, '마리아', credentials),
    cId = await joinUser(c, '지원');
  await d.request('/login', { login: credentials.login, password: nonce() }, 401);
  await d.request('/login', credentials);
  assert.equal((await d.get()).me, bId);
  await d.request('/logout', {});
  await d.request('/state', null, 401);
  assert.equal((await a.get()).members.length, 3);
  await b.act('profile', {
    name: '마리아',
    department: '해외영업1팀',
    role: '사원',
    email: 'user@example.org',
    phone: '1234',
  });
  assert.equal((await a.get()).members.find((m) => m.id === bId).phone, '1234');
  console.log('PASS staff account, logout, same user on new device, directory');
  const { room } = await a.act('room', { kind: 'chat', name: '개발', private: true, users: [] });
  await a.act('roomInvite', { room, id: bId });
  let inv = (await b.get()).invitations[0];
  await c.act('respond', { id: inv.id, accept: true }, 409);
  await b.act('post', { room, text: 'before' }, 403);
  await b.act('respond', { id: inv.id, accept: true });
  await b.act('alias', { room, name: '내 팀' });
  assert.equal((await b.get()).rooms.find((r) => r.id === room).name, '내 팀');
  assert.equal((await a.get()).rooms.find((r) => r.id === room).name, '개발');
  await b.act('manage', { room, operation: 'visibility', private: false }, 403);
  await a.act('manage', { room, operation: 'manager', id: bId });
  await b.act('manage', { room, operation: 'visibility', private: false });
  assert((await c.get()).rooms.some((r) => r.id === room));
  await b.act('manage', { room, operation: 'visibility', private: true, users: [] });
  assert(!(await c.get()).rooms.some((r) => r.id === room));
  await a.act('manage', { room, operation: 'manager', id: bId });
  console.log('PASS invitation, authorization, personal aliases, visibility, manager');
  const msg = { room, text: '@all 일정 확정', nonce: nonce() };
  const { id } = await a.act('post', msg);
  assert.equal((await a.act('post', msg)).id, id);
  await a.act('post', { ...msg, text: 'conflict' }, 409);
  assert.deepEqual((await b.get()).alerts, [id]);
  await b.act('readMentions', { id });
  assert.equal((await b.get()).alerts.length, 0);
  const reply = await b.act('post', { room, parent: id, text: '@정우진 확인하겠습니다' });
  assert.deepEqual((await a.get()).threads, [reply.id]);
  await a.act('readThread', { id });
  assert.equal((await a.get()).threads.length, 0);
  await b.act('settings', { notify: true, sound: true, quiet: '1', onlyMentions: true });
  await b.act('roomMode', { room, mode: 'all' });
  await b.act('personal', { id, title: '확인', remind: Date.now() + 300 });
  assert.equal((await a.get()).prefs.personal.length, 0);
  await new Promise((done) => setTimeout(done, 380));
  assert.equal((await b.act('reminded', { id })).notify, false);
  await b.act('settings', { notify: true, quiet: '0' });
  assert.equal((await b.act('reminded', { id })).notify, true);
  assert.equal((await b.act('reminded', { id })).notify, false);
  await b.act('personalToggle', { id });
  assert((await b.get()).prefs.personal[0].done);
  await a.act('pin', { id });
  const extra = await a.act('post', { room, text: '다음 공지', pin: true });
  assert.deepEqual((await b.get()).rooms.find((r) => r.id === room).pins, [extra.id, id]);
  const query = { kind: 'summary', room, from: 0, to: Date.now() + 1 };
  const summary = await b.request('/ai', query);
  assert.equal(summary.count, 3);
  assert.equal((await c.request('/ai', query)).count, 0);
  await b.act('language', { language: 'en' });
  assert.equal((await b.get()).prefs.auto, false); // no implicit consent for external services
  assert.equal((await a.get()).prefs.language, 'ko');
  await b.act('language', { language: 'en', auto: true, provider: new URL(provider).host });
  const aiHost = new URL(provider).host;
  await b.request('/ai', { room, kind: 'translate', ids: [id], provider: aiHost, language: 'ja' }, 409);
  const tx = await b.request('/ai', { room, kind: 'translate', ids: [id], provider: aiHost });
  assert.equal(tx.items[0].text, 'Test translation');
  assert.equal((await b.request('/ai', { ...query, provider: aiHost })).items[0].text, 'Test summary');
  assert.equal(
    (await b.request('/ai', { kind: 'search', turns: ['question'], provider: aiHost })).sources.length,
    1,
  );
  await b.act('hide', { id });
  assert(!(await b.get()).messages.some((m) => m.id === id || m.id === reply.id));
  assert.equal((await b.get()).prefs.personal.length, 0);
  assert((await a.get()).messages.some((m) => m.id === id));
  console.log(
    'PASS retry dedup, @all, unread threads, personal reminders, multi-pin, private hide, summary and mock-only AI',
  );
  const media = Buffer.from('0000ftypisomtest');
  const file = await a.request('/file', media, 200, {
    'X-Name': encodeURIComponent('테스트.mp4'),
    'Content-Type': 'video/mp4',
  });
  const board = await a.act('post', { room, title: '게시물', text: '제안', board: true, files: [file.id] });
  assert.deepEqual(
    await b.request('/file/' + file.id, null, 206, { Range: 'bytes=4-7' }),
    Buffer.from('ftyp'),
  );
  await c.request('/file/' + file.id, null, 403);
  const poll = await a.act('post', {
    room,
    text: '익명',
    board: true,
    poll: { options: ['봄', '여름'], anonymous: true, multiple: true, ends: Date.now() + 600 },
  });
  await b.act('vote', { id: poll.id, vote: 1 });
  const choice = (await a.get()).messages.find((m) => m.id === poll.id).poll;
  assert.deepEqual(choice.counts, [0, 1]);
  assert(!Object.hasOwn(choice.votes, bId));
  await b.act('read', { room, board: false, time: Date.now() });
  assert.equal((await b.get()).boardTotals[room], 2);
  await b.act('read', { room, board: true, time: Date.now() });
  assert.equal((await b.get()).boardTotals[room], undefined);
  const named = await a.act('post', { room, text: '기명', poll: { options: ['봄', '여름'] } });
  await b.act('vote', { id: named.id, vote: 0 });
  assert.deepEqual((await a.get()).messages.find((m) => m.id === named.id).poll.votes[bId], [0]);
  await new Promise((done) => setTimeout(done, 660));
  await b.act('vote', { id: poll.id, vote: 0 }, 403);
  assert.equal((await b.get()).messages.find((m) => m.id === poll.id).poll.closed, true);
  await a.act('manage', { room, operation: 'exclude', id: bId });
  await b.request('/file/' + file.id, null, 403);
  await b.act('post', { room, text: '퇴장 후' }, 403);
  await a.act('manage', { room, operation: 'close' });
  assert(!(await a.get()).rooms.find((r) => r.id === room));
  console.log('PASS video ranges, channel exclusion and closure, named/anonymous ballots and deadlines');
  const doc = await a.request('/file', Buffer.from('private'), 200, { 'X-Name': 'a.txt' });
  const note = await a.act('note', { to: [bId], text: '쪽지', files: [doc.id] });
  await c.request('/file/' + doc.id, null, 403);
  assert.equal((await b.request('/file/' + doc.id)).toString(), 'private');
  assert.equal((await c.get()).notes.length, 0);
  await b.act('readNote', { id: note.id });
  assert.deepEqual((await a.get()).notes[0].read, [bId]);
  await b.act('note', { to: ['me', cId], text: '답장' });
  assert.equal((await c.get()).notes.length, 1);
  for (let i = 0; i < 9; i++) await b.act('post', { room: 'general', text: '기록 ' + i });
  const recent = await b.request('/state?sync=&depth=3');
  assert.equal(recent.messages.filter((m) => m.room === 'general').length, 3);
  assert(recent.more);
  const delta = await b.request('/state?sync=' + recent.cursor + '&depth=3');
  assert.equal(delta.messages.length, 0);
  const removed = await b.act('post', { room: 'general', text: '삭제 전' });
  await a.act('delete', { id: removed.id }, 403);
  await b.act('delete', { id: removed.id });
  assert.equal((await a.get()).messages.find((m) => m.id === removed.id).deleted, true);
  for (let i = 0; i < 8; i++) await a.request('/backup', {});
  const snapshots = readdirSync(join(dir, 'backups')).filter((n) => n.endsWith('.sqlite3'));
  assert.equal(snapshots.length, 7);
  const copy = new DatabaseSync(join(dir, 'backups', snapshots.sort().at(-1)), { readOnly: true });
  assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check, 'ok');
  copy.close();
  await stop();
  await a.request(await boot(), null, 303);
  await d.request('/login', credentials);
  const restored = await d.get();
  assert.equal(restored.team, team);
  assert.equal(restored.me, bId);
  assert.equal(restored.notes.length, 2);
  assert.equal(restored.prefs.language, 'en');
  console.log('PASS mailbox privacy, receipts, paging and delta, 7 verified backups, restart, same account');
  const ownerAccount = { login: 'administrator', password: nonce() };
  await a.request('/account', ownerAccount);
  await stop();
  const root = client();
  await root.request(await boot(), null, 303);
  await root.request('/state', null, 401);
  await root.request('/login', ownerAccount);
  assert.equal((await root.get()).owner, true);
  await root.act('switch', { id: 'demo' });
  assert.equal((await root.get()).login, ownerAccount.login);
  await root.request('/logout', {});
  await root.request('/state', null, 401);
  console.log('PASS password-protected relaunch and workspace switch');
} finally {
  if (proc && !proc.exitCode && !proc.signalCode) await stop();
  mock.close();
}
