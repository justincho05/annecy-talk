import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { getCurrentFuseWire, FuseState, FuseV1Options } from '@electron/fuses';

const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
function machine(file) {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString('ascii', 0, 2), 'MZ');
  const pe = bytes.readUInt32LE(0x3c);
  assert.equal(bytes.toString('ascii', pe, pe + 2), 'PE');
  return bytes.readUInt16LE(pe + 4);
}
const manifests = [];
for (const [arch, code] of [
  ['x64', 0x8664],
  ['arm64', 0xaa64],
]) {
  const root = join(import.meta.dirname, '../work/win', arch);
  const path = join(root, 'package');
  const app = join(path, 'Annecy Talk.exe');
  const installer = join(root, 'Annecy-Talk-3.0.0-Windows-' + arch + '.exe');
  assert.equal(machine(installer), 0x14c); // NSIS bootstrap
  assert.equal(machine(app), code);
  assert.equal(machine(join(path, 'resources/node.exe')), code);
  const fuses = await getCurrentFuseWire(app);
  for (const key of ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments']) {
    assert.equal(fuses[FuseV1Options[key]], FuseState.DISABLE);
  }
  const resources = join(path, 'resources');
  const files = readdirSync(resources, { recursive: true })
    .filter((f) => statSync(join(resources, f)).isFile())
    .sort();
  assert.ok(
    files.includes('server/lan.mjs') && files.includes('app/main.cjs') && files.includes('app/LocalAI.cmd'),
  );
  assert.ok(
    !files.some((f) =>
      /\.sqlite|\.gguf|\.env|assistant\.json|integrations\.json|\/backups\/|\.DS_Store|default_app\.asar/.test(
        f,
      ),
    ),
  );
  manifests.push(files.filter((f) => f !== 'node.exe').map((f) => [f, digest(join(resources, f))]));
  console.log('PASS', arch, 'runtime, launcher, installer, Electron settings, package file list');
  console.log(digest(installer), installer.split('/').at(-1));
}
assert.deepEqual(...manifests);
console.log('PASS identical app code and resources for both Windows architectures');
