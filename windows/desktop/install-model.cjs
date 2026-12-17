// Explicit optional installation. Keep model weights out of the installer and user database.
const { createHash } = require('node:crypto');
const { spawnSync, execFileSync } = require('node:child_process');
const {
  mkdirSync,
  existsSync,
  createWriteStream,
  mkdtempSync,
  renameSync,
  rmSync,
  createReadStream,
} = require('node:fs');
const { join } = require('node:path');
const { pipeline } = require('node:stream/promises');
const dir = join(process.env.LOCALAPPDATA, 'Annecy Talk');
const target = join(dir, 'local-ai');
const runtimeHash = {
  arm64: '1ef1aa6006ab610684518a45f964fff4c782493d68f4f6122d288e96d1f0ffab',
  x64: '7e58db0fa77bbf81c4c9f63496566148a0c959c5237fb0e4e4536ea9e81d8e4b',
};
async function download(url, path, expected) {
  const response = await fetch(url);
  if (!response.ok || !response.url.startsWith('https://')) throw Error('Download failed ' + response.status);
  await pipeline(response.body, createWriteStream(path, { flags: 'wx' }));
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw Error('SHA-256 mismatch');
}
async function install() {
  if (process.platform !== 'win32' || !runtimeHash[process.arch]) throw Error('Windows x64 or ARM64 only');
  if (existsSync(target)) throw Error('local-ai already exists. Existing files were left in place.');
  mkdirSync(dir, { recursive: true });
  const stage = mkdtempSync(join(dir, 'ai-download-'));
  try {
    const zip = join(stage, 'engine.zip');
    const runtime = join(stage, 'runtime');
    console.log('1/2  llama.cpp for Windows');
    await download(
      'https://github.com/ggml-org/llama.cpp/releases/download/b13411/llama-b13411-bin-win-cpu-' +
        process.arch +
        '.zip',
      zip,
      runtimeHash[process.arch],
    );
    mkdirSync(runtime);
    execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zip, '-C', runtime]);
    rmSync(zip);
    const test = spawnSync(join(runtime, 'llama-server.exe'), ['--version'], {
      cwd: runtime,
      timeout: 30000,
    });
    if (test.status !== 0)
      throw Error('Cannot start llama-server. Check Visual C++ runtime and CPU support.');
    console.log('2/2  Qwen3 4B Instruct (~2.5 GB). Keep this window open.');
    await download(
      'https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/a06e946bb6b655725eafa393f4a9745d460374c9/Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
      join(stage, 'model.gguf'),
      '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597',
    );
    renameSync(stage, target);
    console.log('Installed. Quit Annecy Talk (Ctrl+Q) and launch again.');
  } finally {
    if (existsSync(stage)) rmSync(stage, { recursive: true, force: true });
  }
}
install().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
