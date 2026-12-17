import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const token = randomBytes(32).toString('hex');
const host = 'talk.example.invalid',
  origin = 'https://' + host;
const dir = mkdtempSync(join(tmpdir(), 'annecy-host-test-'));
const proc = spawn(process.execPath, ['app/server.mjs'], {
  env: {
    PATH: process.env.PATH,
    ANNECY_TEST: '1',
    ANNECY_PORT: '0',
    ANNECY_DIR: dir,
    ANNECY_ORIGIN: origin,
    ANNECY_SETUP: token,
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
try {
  const port = Number(
    String((await once(proc.stdout, 'data'))[0])
      .trim()
      .split(' ')
      .at(-1),
  );
  const call = (path, body, cookie = '', status = 200, override = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path,
          method: body ? 'POST' : 'GET',
          headers: { host, origin, 'x-annecy': '1', 'content-type': 'application/json', cookie, ...override },
        },
        async (res) => {
          try {
            const all = [];
            for await (const c of res) all.push(c);
            assert.equal(res.statusCode, status, path);
            const set = res.headers['set-cookie']?.[0];
            if (set) {
              assert.match(set, /; Secure/);
              assert.match(set, /; HttpOnly/);
            }
            resolve({ cookie: set?.split(';')[0], result: JSON.parse(Buffer.concat(all).toString()) });
          } catch (err) {
            reject(err);
          }
        },
      );
      req.on('error', reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  await call('/version');
  await call('/version', null, '', 403, { host: 'other.invalid' });
  await call('/state', null, '', 401);
  const password = randomBytes(16).toString('hex');
  const body = { login: 'owner', name: '테스트', token, password };
  await call('/join', body, '', 403, { origin: 'https://other.invalid' });
  await call('/join', { ...body, token: 'wrong' }, '', 403);
  const owner = (await call('/join', body)).cookie;
  await call('/join', body, '', 403);
  const { result: workspace } = await call('/state', null, owner);
  assert(workspace.hosted && workspace.owner);
  assert.equal(workspace.demo, false);
  assert.equal(workspace.members.length, 1);
  const {
    result: { url },
  } = await call('/invite', {}, owner);
  assert.equal(new URL(url).origin, origin);
  const staff = { login: 'guest', name: '구성원', token: new URL(url).hash.slice(6), password };
  const user = (await call('/join', staff)).cookie;
  await call('/invite', {}, user, 403);
  await call('/backup', {}, user, 403);
  await call('/logout', {}, owner);
  await call('/state', null, owner, 401);
  const owner2 = (await call('/login', { login: 'owner', password })).cookie;
  assert((await call('/state', null, owner2)).result.owner);
  console.log(
    'PASS production mode, host and origin checks, one-use operator setup, Secure cookies, roles and invites',
  );
} finally {
  proc.kill();
}
