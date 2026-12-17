// Uses a fresh, loopback-only Compose project. Its CA is trusted just by this test.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import https from 'node:https';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
const random = () => randomBytes(20).toString('hex');
const project = 'annecy-check-' + random().slice(0, 12);
const env = { ...process.env, ANNECY_DOMAIN: 'localhost', ANNECY_SETUP: random() };
const compose = (...args) =>
  execFileSync(
    'docker',
    [
      'compose',
      '--env-file',
      '/dev/null',
      '-p',
      project,
      '-f',
      'compose.yaml',
      '-f',
      'deploy/loopback.yaml',
      ...args,
    ],
    { env, encoding: 'utf8', timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'] },
  );
const config = JSON.parse(compose('config', '--format', 'json'));
assert.equal(config.services.gateway.ports.length, 1);
assert.equal(config.services.gateway.ports[0].host_ip, '127.0.0.1');
assert(!config.services.messenger.ports);
let ca, port;
const call = (path, data, cookie = '', status = 200) =>
  new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: '127.0.0.1',
        servername: 'localhost',
        port,
        ca,
        path,
        agent: false,
        method: data ? 'POST' : 'GET',
        headers: {
          host: 'localhost',
          origin: 'https://localhost',
          'X-Annecy': '1',
          'Content-Type': 'application/json',
          cookie,
        },
        signal: AbortSignal.timeout(9000),
      },
      (res) => {
        let raw = '';
        res.on('data', (v) => (raw += v));
        res.on('error', reject);
        res.on('end', () => {
          try {
            assert.equal(res.statusCode, status, path);
            const set = res.headers['set-cookie']?.[0];
            if (set) {
              assert.match(set, /HttpOnly/);
              assert.match(set, /Secure/);
            }
            resolve({ data: JSON.parse(raw), cookie: set?.split(';')[0] });
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on('error', reject);
    req.end(data ? JSON.stringify(data) : undefined);
  });
try {
  compose('up', '-d', '--build', '--wait', '--wait-timeout', '100');
  port = Number(compose('port', 'gateway', '443').trim().split(':').pop());
  for (let n = 0; n < 30; n++) {
    try {
      ca = compose('exec', '-T', 'gateway', 'cat', '/data/caddy/pki/authorities/local/root.crt');
      await call('/version');
      break;
    } catch (e) {
      if (n === 29) throw e;
      await wait(500);
    }
  }
  console.log('PASS Compose TLS, private root CA, verified localhost certificate');
  const admin = { name: '테스트 관리자', token: env.ANNECY_SETUP, login: 'owner', password: random() };
  const owner = (await call('/join', admin)).cookie;
  const invitation = (await call('/invite', {}, owner)).data.url;
  assert.equal(new URL(invitation).origin, 'https://localhost');
  const guest = {
    name: '테스트 멤버',
    token: invitation.split('#join=')[1],
    login: 'guest',
    password: random(),
  };
  const peer = (await call('/join', guest)).cookie;
  await call('/invite', {}, peer, 403);
  const room = 'general';
  const post = async (user, text) => (await call('/action', { action: 'post', room, text }, user)).data.id;
  const seen = async (user, id, text) =>
    assert((await call('/state', null, user)).data.messages.some((m) => m.id === id && m.text === text));
  const first = await post(owner, '회의 시작');
  await seen(peer, first, '회의 시작');
  const reply = await post(peer, '확인했습니다');
  await seen(owner, reply, '확인했습니다');
  await call('/backup', {}, owner);
  console.log('PASS HTTPS operator setup, secure cookies, invitation, roles, two-way messages and backup');
  env.ANNECY_SETUP = '';
  compose('up', '-d', '--no-deps', '--wait', '--wait-timeout', '60', 'messenger');
  for (let n = 0; n < 24; n++) {
    try {
      await call('/version');
      break;
    } catch (e) {
      if (n === 23) throw e;
      await wait(500);
    }
  }
  const fresh = (await call('/login', { login: admin.login, password: admin.password })).cookie;
  await seen(fresh, reply, '확인했습니다');
  await call('/join', admin, '', 403);
  console.log('PASS persisted data across recreation, login and rejection of old setup code');
} finally {
  compose('down', '-v', '--rmi', 'local', '--timeout', '12');
}
