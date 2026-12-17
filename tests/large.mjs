import assert from 'node:assert/strict';
import { lab } from './lab.mjs';
const test = await lab();
try {
  const a = test.owner;
  const page = Buffer.alloc(1024 * 1024, 77);
  async function* chunks() {
    for (let i = 0; i < 1024; i++) yield page;
  }
  const f = await a.call('/file', chunks(), 200, {
    'x-name': 'large.bin',
    'content-length': String(1024 ** 3),
  });
  assert.equal(f.size, 1024 ** 3);
  await a.run('post', { room: 'general', files: [f.id], board: true });
  assert.equal(
    (await a.call('/file/' + f.id, null, 206, { range: 'bytes=1073741820-1073741823' })).toString(),
    'MMMM',
  );
  console.log('PASS 1 GiB streamed upload to board, range from last page');
} finally {
  await test.close();
}
