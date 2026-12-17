import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export async function lab() {
  const dir = mkdtempSync(join(tmpdir(), 'annecy-lab-'));
  const proc = spawn(process.execPath, ['app/server.mjs'], {
    env: {
      PATH: process.env.PATH,
      ANNECY_DIR: dir,
      ANNECY_TEST: '1',
      ANNECY_PORT: '0',
      ANNECY_LOCAL_AI: process.env.ANNECY_LAB_AI || '',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const launch = String((await once(proc.stdout, 'data'))[0]).trim(),
    url = new URL(launch).origin;
  function client() {
    let cookie = '';
    async function call(p, b, status = 200, headers = {}) {
      const binary = b instanceof Uint8Array || b?.[Symbol.asyncIterator];
      const r = await fetch(new URL(p, url), {
        method: b ? 'POST' : 'GET',
        redirect: 'manual',
        headers: { cookie, 'x-annecy': '1', ...headers },
        body: b ? (binary ? b : JSON.stringify(b)) : undefined,
        duplex: 'half',
      });
      if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
      if (status !== r.status)
        assert.fail(
          p +
            ' ' +
            (b?.action || '') +
            ' status ' +
            r.status +
            ' expected ' +
            status +
            ' ' +
            (await r.text()).slice(0, 180),
        );
      if (status === 303) return;
      return r.headers.get('content-type')?.includes('application/json')
        ? r.json()
        : Buffer.from(await r.arrayBuffer());
    }
    return {
      call,
      cookie: () => cookie,
      get: () => call('/state'),
      run: (action, b = {}, code) => call('/action', { action, ...b }, code),
    };
  }
  const owner = client();
  await owner.call(launch, null, 303);
  const password = randomBytes(18).toString('hex');
  async function invite(name, params = {}) {
    const u = client();
    const { url } = await owner.call('/invite', params);
    await u.call('/join', { token: url.split('#join=')[1], name, login: name, password });
    u.id = (await u.get()).me;
    return u;
  }
  return {
    dir,
    launch,
    url,
    owner,
    client,
    invite,
    password,
    async close() {
      const end = once(proc, 'exit');
      proc.kill();
      await end;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
