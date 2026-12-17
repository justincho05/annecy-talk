// Run from the checkout on macOS or Linux. Only tracked app sources enter the package.
import {
  readFileSync as read,
  writeFileSync as write,
  mkdirSync as mkdir,
  existsSync,
  copyFileSync as copy,
  rmSync,
  readdirSync,
  realpathSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { execFileSync as exec } from 'node:child_process';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { PNG } from 'pngjs';
import * as PE from 'resedit';
import { flipFuses, FuseVersion, FuseV1Options } from '@electron/fuses';
process.chdir(import.meta.dirname);
const out = resolve('../work/win');
const arch = process.argv[2];
const meta = {
  arm64: [
    '88142a20c6212ad9cadaa18210c803b2913c8621b246f4555fcd410ce7a73bdd',
    '172e320db179ce416fc012b96b9917dacfb442beb081de57c4deaed7b5a24644',
  ],
  x64: [
    '79952d052efe63056a11e868b1261585222a2bad42591d92ee90e7c0e10d1178',
    '86fc4785327db5f5c7558dc6156c543b433c313e813a222e088086222ab4afa6',
  ],
};
if (!Object.hasOwn(meta, arch)) throw Error('Specify x64 or arm64');
const dir = join(out, arch),
  dest = join(dir, 'package'),
  resources = join(dest, 'resources'),
  shell = join(resources, 'app'),
  server = join(resources, 'server');
const sha = (f) => createHash('sha256').update(read(f)).digest('hex');
function fetchFile(file, url, hash) {
  const path = join(out, file);
  mkdir(dirname(path), { recursive: true });
  if (!existsSync(path) || sha(path) !== hash)
    exec('curl', ['--proto', '=https', '--proto-redir', '=https', '-fsSL', '--retry', '2', '-o', path, url], {
      stdio: 'inherit',
    });
  if (sha(path) !== hash) throw Error('SHA-256 mismatch ' + file);
  return path;
}
const zip = 'electron-v45.8.1-win32-' + arch + '.zip';
const runtime = fetchFile(
  zip,
  'https://github.com/electron/electron/releases/download/v45.8.1/' + zip,
  meta[arch][0],
);
const node = 'win-' + arch + '/node.exe';
const binary = fetchFile(node, 'https://nodejs.org/dist/v24.22.3/' + node, meta[arch][1]);
const license = fetchFile(
  'Node-LICENSE',
  'https://raw.githubusercontent.com/nodejs/node/v24.22.3/LICENSE',
  '5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace',
);
if (!process.argv.includes('--refresh')) {
  rmSync(dest, { recursive: true, force: true });
  mkdir(dest, { recursive: true });
  exec('unzip', ['-oq', runtime, '-d', dest]);
  unlinkSync(join(resources, 'default_app.asar'));
  copy(binary, join(resources, 'node.exe'));
  copy(license, join(resources, 'Node-LICENSE'));
  const ico = makeIcon(read('../mac/Talk.icns'));
  write(join(resources, 'Talk.ico'), ico);
  const electron = join(dest, 'electron.exe'),
    app = join(dest, 'Annecy Talk.exe');
  const exe = PE.NtExecutable.from(read(electron), { ignoreCert: true });
  const res = PE.NtExecutableResource.from(exe);
  const group = PE.Resource.IconGroupEntry.fromEntries(res.entries)[0];
  const icons = PE.Data.IconFile.from(ico).icons.map((i) => i.data);
  PE.Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icons);
  const version = PE.Resource.VersionInfo.fromEntries(res.entries)[0];
  version.setFileVersion(3, 0, 0, 11, 1033);
  version.setProductVersion(3, 0, 0, 11, 1033);
  version.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      CompanyName: 'Annecy',
      FileDescription: 'Annecy Talk',
      ProductName: 'Annecy Talk',
      InternalName: 'Annecy Talk',
      OriginalFilename: 'Annecy Talk.exe',
      LegalCopyright: 'Annecy Talk · Electron contributors',
    },
  );
  version.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  write(app, Buffer.from(exe.generate()));
  unlinkSync(electron);
  await flipFuses(app, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
  });
}
for (const path of [shell, server]) {
  rmSync(path, { recursive: true, force: true });
  mkdir(path, { recursive: true });
}
const files = exec('git', ['-C', '..', 'ls-files', '-z', 'app'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
if (!files.includes('app/server.mjs')) throw Error('Use a git checkout');
for (const file of new Set([...files, 'app/lan.mjs'])) {
  if (/(^|\/)\.|\.sqlite|\.gguf|(?:integrations|assistant)\.json/.test(file)) throw Error(file);
  const dst = join(server, file.slice(4));
  mkdir(dirname(dst), { recursive: true });
  if (/^app\/public\/(?:[^/]+\.js|locales\/[^/]+\.json)$/.test(file)) {
    const text = read('../' + file, 'utf8')
      .replace('Windows에서는 ⌘ 대신 Ctrl을 사용합니다.', 'Windows 키보드 단축키')
      .replace(' Windows에서는 Ctrl을 사용하세요.', '')
      .replaceAll('Mac 자동 실행', 'Windows 자동 실행')
      .replaceAll('Mac이', 'PC가')
      .replaceAll('Mac과', 'PC와')
      .replaceAll('Mac', 'PC')
      .replaceAll('⌘⇧', 'Ctrl+Shift+')
      .replaceAll('⌘ ⇧', 'Ctrl + Shift')
      .replace(/⌘(?=\S)/g, 'Ctrl+')
      .replaceAll('⌘', 'Ctrl');
    write(dst, text);
  } else copy('../' + file, dst);
}
for (const file of readdirSync('desktop').filter((f) => /\.(html|js|cjs|mjs|css|json|cmd)$/.test(f)))
  copy('desktop/' + file, join(shell, file));
write(
  join(shell, 'package.json'),
  JSON.stringify({ name: 'annecy-talk', productName: 'Annecy Talk', version: '3.0.0', main: 'main.cjs' }),
);
const notices = new Set();
async function bundle(entry, outfile, plugins = []) {
  const result = await build({
    absWorkingDir: process.cwd(),
    entryPoints: [entry],
    outfile,
    platform: 'node',
    target: 'node24',
    bundle: true,
    minify: true,
    metafile: true,
    plugins,
  });
  for (const file of Object.keys(result.metafile.inputs)) {
    if (!file.includes('node_modules/')) continue;
    let folder = dirname(file);
    while (folder !== dirname(folder) && !existsSync(join(folder, 'package.json'))) folder = dirname(folder);
    if (existsSync(join(folder, 'package.json'))) notices.add(realpathSync(folder));
  }
}
const ocr = join(server, 'ocr');
mkdir(ocr, { recursive: true });
const core = dirname(realpathSync(requireCore()));
function requireCore() {
  return join(dirname(realpathSync('node_modules/tesseract.js')), 'tesseract.js-core', 'package.json');
}
await bundle('ocr.cjs', join(server, 'ocr.cjs'));
await bundle('node_modules/tesseract.js/src/worker-script/node/index.js', join(ocr, 'worker.cjs'), [
  {
    name: 'local-wasm',
    setup(b) {
      b.onResolve({ filter: /^tesseract\.js-core\// }, ({ path }) => ({
        path: join(core, path.split('/')[1] + '.wasm.js'),
      }));
    },
  },
]);
for (const lang of ['kor', 'eng']) {
  const root = realpathSync('node_modules/@tesseract.js-data/' + lang);
  notices.add(root);
  copy(join(root, '4.0.0_best_int', lang + '.traineddata.gz'), join(ocr, lang + '.traineddata.gz'));
}
await bundle('node_modules/qrcode/lib/index.js', join(shell, 'qr.cjs'));
let licenses = '';
for (const folder of [...notices].sort()) {
  const pkg = JSON.parse(read(join(folder, 'package.json'), 'utf8'));
  licenses += '\n' + pkg.name + ' ' + pkg.version + ' ' + pkg.license + '\n';
  for (const file of readdirSync(folder).filter((f) =>
    /^(license|licence|notice|copying)(\.md|\.txt)?$/i.test(f),
  ))
    licenses += read(join(folder, file), 'utf8') + '\n';
}
write(join(resources, 'THIRD-PARTY.txt'), licenses);
copy('setup.nsi', join(dir, 'setup.nsi'));
const installer = 'Annecy-Talk-3.0.0-Windows-' + arch + '.exe';
write(join(dir, 'arch.nsh'), '!define ARCH "' + arch + '"\n!define SETUP "' + installer + '"\n');
const nsPath = (x) => x.split(sep).join('\\').replaceAll('$', '$$');
const items = readdirSync(dest, { recursive: true });
const dirs = items.filter((x) => statSync(join(dest, x)).isDirectory()).sort((a, b) => b.length - a.length);
write(
  join(dir, 'clean.nsh'),
  items
    .filter((x) => !dirs.includes(x))
    .map((x) => 'Delete "$INSTDIR\\' + nsPath(x) + '"')
    .concat(dirs.map((x) => 'RMDir "$INSTDIR\\' + nsPath(x) + '"'))
    .join('\n') + '\n',
);
if (!process.argv.includes('--stage')) {
  exec('docker', ['run', '--rm', '--network', 'none', '-v', dir + ':/build', 'annecy-nsis:3.08'], {
    stdio: 'inherit',
  });
  console.log(sha(join(dir, installer)), installer);
}

// Convert the existing app artwork to 32-bit DIB entries for NSIS and Explorer.
function makeIcon(icns) {
  const entries = [];
  for (let i = 8; i < icns.length; ) {
    const size = icns.readUInt32BE(i + 4),
      png = icns.subarray(i + 8, i + size);
    if (!size) throw Error('Invalid icon');
    i += size;
    if (png.toString('ascii', 1, 4) !== 'PNG') continue;
    const n = png.readUInt32BE(16);
    if (n > 256) continue;
    const { data } = PNG.sync.read(png);
    const dib = Buffer.alloc(40 + 4 * n * n + 4 * Math.ceil(n / 32) * n);
    dib.writeUInt32LE(40);
    dib.writeUInt32LE(n, 4);
    dib.writeUInt32LE(2 * n, 8);
    dib.writeUInt16LE(1, 12);
    dib.writeUInt16LE(32, 14);
    dib.writeUInt32LE(n * n * 4, 20);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const k = (y * n + x) * 4;
        dib.set([data[k + 2], data[k + 1], data[k], data[k + 3]], 40 + ((n - y - 1) * n + x) * 4);
      }
    entries.push({ n, dib });
  }
  const table = Buffer.alloc(6 + entries.length * 16);
  table.writeUInt16LE(1, 2);
  table.writeUInt16LE(entries.length, 4);
  let offset = table.length;
  entries.forEach(({ n, dib }, index) => {
    const k = 6 + index * 16;
    table[k] = table[k + 1] = n % 256;
    table.writeUInt16LE(1, k + 4);
    table.writeUInt16LE(32, k + 6);
    table.writeUInt32LE(dib.length, k + 8);
    table.writeUInt32LE(offset, k + 12);
    offset += dib.length;
  });
  return Buffer.concat([table, ...entries.map((e) => e.dib)]);
}
