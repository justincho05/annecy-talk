import assert from 'node:assert/strict';
import { lab } from './lab.mjs';
import { metadata, eventText } from '../app/connect.mjs';
const t = await lab();
try {
  const a = t.owner;
  await a.run('newTeam', { name: '연동 검사' });
  const b = await t.invite('hookuser');
  const room = 'general';
  await b.call('/hooks', {}, 403);
  await b.call('/push', { op: 'test' }, 400);
  await b.call('/push', { op: 'received', proof: 'invalid' }, 403);
  assert.equal((await b.call('/push', { op: 'status' })).enabled, false);
  await a.call('/hooks', { op: 'smtp' }, 403);
  await a.call('/hooks', { op: 'refresh', id: 'none' }, 403);
  await a.call('/mcp', null, 405);
  const create = (kind, extra = {}) => a.call('/hooks', { op: 'create', kind, room, name: '연결', ...extra });
  const { key } = await create('in');
  assert.equal((await a.get()).connections[0].key, undefined);
  await b.call('/hooks/' + key, {
    repository: { full_name: 'test' },
    head_commit: { message: 'deploy test' },
  });
  assert((await b.get()).messages.some((m) => m.text?.includes('deploy test')));
  assert.equal(eventText({ issue: { key: 'IT', fields: { summary: 'event' } } }), 'IT · event');
  assert.equal(metadata('<meta property="og:title" content="A &amp; B">').title, 'A & B');
  await b.call('/link', { url: 'https://127.0.0.1/admin' }, 400);
  await b.call('/cloud', { url: 'https://example.org/test', name: 'test' }, 400);
  const { space: project } = await a.run('projectCreate', { name: '비공개 프로젝트' });
  await a.run('work', {
    project,
    step: 0,
    users: ['me'],
    name: 'MCP 검사',
    start: Date.now(),
    due: Date.now() + 60000,
  });
  const id = (await a.get()).projects[0].tasks[0].id;
  const { key: read } = await create('mcp', { project });
  const { key: write } = await create('mcp', { project, write: true });
  const call = (token, name, args = {}, status = 200) =>
    b.call(
      '/mcp',
      { method: 'tools/call', id: 1, jsonrpc: '2.0', params: { name, arguments: args } },
      status,
      { Authorization: 'Bearer ' + token },
    );
  assert(
    (await call(read, 'search_messages', { query: 'deploy' })).result.content[0].text.includes('deploy test'),
  );
  assert((await call(read, 'list_tasks')).result.content[0].text.includes('MCP 검사'));
  assert((await call(read, 'move_task', { id, step: 1 })).error);
  assert((await call(write, 'move_task', { id, step: 1, stepName: '완료' })).error);
  assert((await call(write, 'move_task', { id, step: 1, stepName: '진행', expectedStep: 0 })).result);
  assert((await call(write, 'move_task', { id, step: 2, expectedStep: 0 })).error);
  assert.equal((await a.get()).projects[0].tasks[0].step, 1);
  assert.equal((await b.get()).projects.length, 0);
  for (const item of (await a.call('/hooks', {})).items)
    await a.call('/hooks', { op: 'remove', id: item.id });
  await call(write, 'move_task', { id, step: 2 }, 401);
  await b.call('/hooks/' + key, { text: 'gone' }, 401);
  console.log('PASS topic events, metadata, private IP blocking, scoped MCP read/write and revocation');
} finally {
  await t.close();
}
