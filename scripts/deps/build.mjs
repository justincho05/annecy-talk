import { build } from 'esbuild';
import { mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(dirname(fileURLToPath(import.meta.url)));
const dest = '../../app/vendor';
mkdirSync(dest, { recursive: true });
const result = await build({
  absWorkingDir: process.cwd(),
  stdin: {
    contents:
      "module.exports={ical:require('ical.js').default||require('ical.js'),otp:require('otpauth'),ip:require('ipaddr.js'),push:require('web-push'),zip:require('yauzl'),mail:require('nodemailer')}",
    resolveDir: process.cwd(),
  },
  outfile: dest + '/support.cjs',
  platform: 'node',
  target: 'node24',
  minify: true,
  bundle: true,
  metafile: true,
});
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs'])
  copyFileSync('node_modules/pdfjs-dist/legacy/build/' + f, dest + '/' + f);
await build({
  absWorkingDir: process.cwd(),
  entryPoints: ['ical.js'],
  outfile: dest + '/calendar.js',
  bundle: true,
  globalName: 'AnnecyICAL',
  minify: true,
});
const dirs = new Set(['node_modules/pdfjs-dist', 'node_modules/ical.js']);
for (const f of Object.keys(result.metafile.inputs)) {
  let dir = dirname(f);
  while (dir !== '.' && !existsSync(join(dir, 'package.json'))) dir = dirname(dir);
  if (dir !== '.') dirs.add(dir);
}
let notices = '';
for (const dir of dirs) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json')));
  notices += '\n' + pkg.name + ' ' + pkg.version + ' ' + pkg.license + '\n';
  for (const n of [
    'LICENSE',
    'LICENSE.md',
    'LICENSE.txt',
    'LICENSE.MIT',
    'LICENSE-MIT',
    'LICENCE',
    'License.txt',
    'license',
  ]) {
    const f = join(dir, n);
    if (existsSync(f)) {
      notices += readFileSync(f, 'utf8') + '\n';
      break;
    }
  }
}
writeFileSync(dest + '/NOTICES.txt', notices);
