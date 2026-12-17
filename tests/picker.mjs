import assert from 'node:assert/strict';
import { cloudPicker } from '../app/cloud.mjs';
for (const provider of ['google', 'dropbox']) {
  const services = {
    hosted: 'https://chat.example.invalid',
    sessionFor: (key) => ({ key, user: 'member', team: 'a' }),
    check: (ok) => assert(ok),
    str: (v) => v,
    blobs: {
      async upload(req, source, name) {
        let text = '';
        for await (const b of source) text += b.toString();
        assert.equal(text, 'test download');
        return name;
      },
    },
  };
  const config = { [provider]: { id: 'test', secret: 'fake-app' } };
  const call = cloudPicker(services, config, async (url, b) => {
    if (String(url).includes('/token')) {
      assert(b.body.get('code_verifier'));
      return Response.json({ access_token: 'fake', expires_in: 300 });
    }
    assert.equal(b.headers.Authorization, 'Bearer fake');
    const file = { id: 'ID', name: 'document.txt', size: 13, '.tag': 'file' };
    if (String(url).includes('files?') || String(url).includes('list_folder'))
      return Response.json({ files: [file], entries: [file] });
    return new Response('test download');
  });
  const { url } = await call('browser1', { op: 'start', provider });
  const state = new URL(url).searchParams.get('state');
  const cb = { op: 'callback', state, code: 'example' };
  await assert.rejects(call('browser2', cb));
  await call('browser1', cb);
  await assert.rejects(call('browser1', cb));
  assert.equal((await call('browser1', { op: 'list', query: '' })).files.length, 1);
  assert.equal(await call('browser1', { op: 'download', id: 'ID' }), 'document.txt');
  await call('browser1', { op: 'disconnect' });
  await assert.rejects(call('browser1', { op: 'list' }));
  console.log(
    'PASS simulated ' +
      provider +
      ' OAuth app, single-use callback, session binding, file picker, stream and disconnect',
  );
}
