import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { teamData } from '../app/seed.mjs';
const dir = mkdtempSync(join(tmpdir(), 'annecy-upgrade-'));
const file = join(dir, 'talk.sqlite3');
let proc;
async function boot(path) {
  proc = spawn(process.execPath, [path], {
    env: { PATH: process.env.PATH, ANNECY_TEST: '1', ANNECY_PORT: '0', ANNECY_DIR: dir },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const start = String((await once(proc.stdout, 'data'))[0]).trim();
  const origin = new URL(start).origin;
  const response = await fetch(start, { redirect: 'manual' });
  const cookie = response.headers.get('set-cookie').split(';')[0];
  return async (path, body) => {
    const r = await fetch(origin + path, {
      method: body ? 'POST' : 'GET',
      headers: { cookie, 'X-Annecy': '1', 'X-Name': 'old.txt' },
      body: body ? (Buffer.isBuffer(body) ? body : JSON.stringify(body)) : undefined,
    });
    assert.equal(r.status, 200, path);
    return path.startsWith('/file/') ? r.text() : r.json();
  };
}
let messageId = 'oldmsg',
  fileId = 'oldfile';
try {
  if (process.env.LEGACY_SERVER) {
    const api = await boot(process.env.LEGACY_SERVER);
    fileId = (await api('/file', Buffer.from('test data'))).id;
    messageId = (
      await api('/action', {
        action: 'post',
        room: 'general',
        text: '테스트 대화',
        pin: true,
        files: [fileId],
      })
    ).id;
    const end = once(proc, 'exit');
    proc.kill();
    await end;
  } else {
    const t = teamData('예전 팀');
    t.rooms[0].pin = messageId;
    t.messages.push({
      room: 'general',
      author: 'me',
      id: messageId,
      text: '테스트 대화',
      reactions: {},
      time: Date.now(),
      files: [{ id: fileId, name: 'old.txt', type: 'text/plain', size: 9 }],
    });
    const db = new DatabaseSync(file);
    db.exec(
      'CREATE TABLE state(id INTEGER PRIMARY KEY,body TEXT);CREATE TABLE files(id TEXT PRIMARY KEY,team TEXT,author TEXT,name TEXT,mime TEXT,body BLOB)',
    );
    db.prepare('INSERT INTO state VALUES(1,?)').run(
      JSON.stringify({ teams: { demo: t }, last: 'demo', sessions: {}, invites: {} }),
    );
    db.prepare('INSERT INTO files VALUES(?,?,?,?,?,?)').run(
      fileId,
      'demo',
      'me',
      'old.txt',
      'text/plain',
      Buffer.from('test data'),
    );
    db.close();
  }
  const api = await boot('app/server.mjs');
  const state = await api('/state');
  assert.equal(state.messages.find((m) => m.id === messageId).text, '테스트 대화');
  assert(state.rooms.find((r) => r.id === 'general').pins.includes(messageId));
  assert.equal(await api('/file/' + fileId), 'test data');
  const old = new DatabaseSync(
    join(
      dir,
      'backups',
      readdirSync(join(dir, 'backups'))
        .filter((x) => x.endsWith('.sqlite3'))
        .sort()
        .at(-1),
    ),
    {
      readOnly: true,
    },
  );
  assert.equal(
    old.prepare('PRAGMA user_version').get().user_version,
    Number(process.env.LEGACY_DB_VERSION || 0),
  );
  assert.equal(old.prepare('select count(*) as files from files').get().files, 1);
  old.close();
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 3);
  db.close();
  const files = readdirSync('app/public/locales').filter((n) => n.endsWith('.json'));
  assert.equal(files.length, 23);
  for (const f of files) {
    const d = JSON.parse(readFileSync('app/public/locales/' + f, 'utf8'));
    assert(Object.keys(d).length > 400, f);
  }
  console.log(
    'PASS upgrade from ' +
      (process.env.LEGACY_SERVER ? 'legacy server schema ' + process.env.LEGACY_DB_VERSION : 'v1.1 fixture') +
      ', preserved attachment, message and pin, pre-upgrade snapshot, 23 language files',
  );
} finally {
  proc?.kill();
}
