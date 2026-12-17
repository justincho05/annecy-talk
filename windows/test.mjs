import assert from 'node:assert/strict';
import { lanAddress, privateIPv4 } from '../app/lan.mjs';
import { parseTarget, checkServer } from './desktop/target.mjs';
import { displayChoices } from './desktop/display-choices.cjs';
import { lab } from '../tests/lab.mjs';
const iface = (address) => [{ family: 'IPv4', internal: false, address }];

// The first enumeration can predate the selected window. Neither an index
// nor a stale result should redirect the user's choice to another window.
{
  const picker = { id: 'window:5:0', name: 'Annecy Talk' };
  const a = { id: 'window:2:0', name: 'Document' };
  const b = { id: 'window:3:0', name: 'Document' };
  let active = true;
  let enumerate = ({ thumbnailSize }) => {
    assert.equal(thumbnailSize.width, 0);
    return [picker, a];
  };
  const choices = displayChoices({ getSources: (options) => enumerate(options) }, () => active, 50);
  assert.deepEqual(await choices.list(false, picker.id), [{ key: a.id, name: a.name, image: '' }]);
  assert.equal(choices.lookup(picker.id), undefined);
  assert.equal(choices.lookup(0), undefined);
  let resolve;
  enumerate = () => new Promise((done) => (resolve = done));
  const late = choices.list(true, picker.id);
  enumerate = () => [b, a];
  assert.equal((await choices.list(true, picker.id)).length, 2);
  resolve([a]);
  assert.equal(await late, null);
  assert.equal(choices.lookup(a.id), a);
  assert.equal(choices.lookup(b.id), b);
  enumerate = () => new Promise(() => {});
  await assert.rejects(choices.list(true, picker.id), /source timeout/);
  enumerate = () => [b];
  await choices.list(false, picker.id);
  assert.equal(choices.lookup(a.id), undefined);
  assert.equal(choices.lookup(b.id), b);
  active = false;
  assert.equal(choices.lookup(b.id), undefined);
  assert.equal(await choices.list(false, picker.id), null);
  console.log('PASS initial list, late window, stable selection, timeout recovery and cancellation');
}
const adapters = {
  'vEthernet (WSL)': iface('172.17.1.1'),
  VirtualBox: iface('192.168.56.1'),
  'Ethernet 2': iface('10.10.2.4'),
};
assert.equal(lanAddress(adapters, 'win32'), '10.10.2.4');
assert.equal(lanAddress({ 이더넷: iface('192.168.0.7') }, 'win32'), '192.168.0.7');
assert.equal(lanAddress({ en0: iface('192.168.0.8') }, 'darwin'), '192.168.0.8');
assert.equal(lanAddress({ vEthernet: iface('172.19.0.1') }, 'win32'), undefined);
assert.equal(lanAddress({ 'Wi-Fi': iface('8.8.8.8') }, 'win32'), undefined);
assert.equal(privateIPv4('10.256.0.1'), false);
const code = 'e'.repeat(64);
const origin = 'http://192.168.10.2:39172';
const link = origin + '/#join=' + code;
assert.deepEqual(parseTarget(link), { origin, link, insecure: true });
assert.equal(parseTarget('https://example.org').insecure, false);
for (const invalid of [
  'file:///c:/test',
  'javascript:alert(1)',
  'https://abc@foo.org',
  'http://127.0.0.1',
  'http://example.org',
  'https://example.org/settings',
  'https://example.org/?secret=1',
  'https://example.org/#phone=' + code,
  'http://172.32.0.1',
  'http://169.254.169.254',
  'http://192.168.1.1/#join=abc',
  'https://example.org/#join=' + code + '0',
])
  assert.throws(() => parseTarget(invalid));
console.log(
  'PASS Windows adapters, macOS fallback, reject unsafe URLs, isolate invitation from remembered origin',
);
const server = await lab();
try {
  await checkServer(server.url);
  console.log('PASS connection to isolated Annecy Talk team /version');
} finally {
  await server.close();
}
