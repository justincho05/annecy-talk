// Called once per image in a process with a 30-second lifetime. No network or cache.
const { createWorker } = require('tesseract.js');
const { join } = require('node:path');
(async () => {
  const input = [];
  for await (const bytes of process.stdin) input.push(bytes);
  const worker = await createWorker('kor+eng', 1, {
    langPath: join(__dirname, 'ocr'),
    workerPath: join(__dirname, 'ocr', 'worker.cjs'),
    cacheMethod: 'none',
    gzip: true,
  });
  try {
    const { data } = await worker.recognize(Buffer.concat(input));
    process.stdout.write(data.text);
  } finally {
    await worker.terminate();
  }
})().catch(() => process.exit(1));
