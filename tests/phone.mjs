import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'annecy-ui-'));
const s = spawn(process.execPath, ['app/server.mjs'], {
  env: { PATH: process.env.PATH, ANNECY_PORT: '0', ANNECY_TEST: '1', ANNECY_DIR: dir },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let browser;
try {
  const url = String((await once(s.stdout, 'data'))[0]).trim();
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.ANNECY_CHROMIUM || undefined,
  });
  const errors = [];
  const page = async (mobile) => {
    const p = await browser.newPage(
      mobile
        ? { viewport: { width: 390, height: 714 }, isMobile: true, hasTouch: true }
        : { viewport: { width: 1120, height: 680 } },
    );
    p.setDefaultTimeout(12500);
    p.on('pageerror', (e) => errors.push(e.message));
    return p;
  };
  const mac = await page(false),
    phone = await page(true);
  const act = (p, id) =>
    p
      .locator('[data-do="' + id + '"]')
      .first()
      .click();
  const pair = async () => {
    await act(mac, 'invite');
    await act(mac, 'phonePair');
    return mac.locator('#shareurl').inputValue();
  };
  await mac.goto(url);
  await mac.locator('#text').waitFor();
  const stale = await pair();
  await act(mac, 'phonePair');
  await mac.waitForFunction((v) => document.querySelector('#shareurl')?.value !== v, stale);
  const link = await mac.locator('#shareurl').inputValue();
  const tryCode = async (code) =>
    (
      await phone.request.post(new URL('/join', link).href, {
        data: { token: code.split('#phone=')[1] },
        headers: { 'X-Annecy': '1' },
      })
    ).status();
  assert.equal(await tryCode(stale), 403);
  await phone.goto(link);
  await phone.getByText('대화 시작', { exact: true }).waitFor();
  await phone.screenshot({ path: join(dir, 'phone-start.png') });
  await phone.getByText('대화 시작', { exact: true }).tap();
  await phone.locator('.roomtitle h1').getByText('정우진').waitFor();
  await mac.locator('.roomtitle h1').getByText('내 휴대폰').waitFor();
  const state = (p) => p.evaluate(async () => await (await fetch('/state')).json());
  const snap = await state(phone);
  assert.equal(snap.owner, false);
  assert.equal(snap.admin, false);
  assert.equal(snap.phonePair, null);
  assert.ok(!snap.rooms.find((r) => r.id === 'mgmt' || r.id === 'dm1'));
  assert.equal(snap.rooms.filter((r) => r.kind === 'dm').length, 1);
  assert.equal(await tryCode(link), 403);
  console.log(
    'PASS auto-open private chat on both devices, regular member only, regenerated & used codes rejected',
  );
  const send = async (p, q, text) => {
    await p.locator('#text').fill(text);
    await act(p, 'send');
    await q.locator('#feed').getByText(text, { exact: true }).waitFor();
  };
  await send(phone, mac, '휴대폰에서 전송 테스트 🙌');
  await send(mac, phone, '맥에서도 잘 보여요!');
  await phone.reload();
  await phone.getByText('맥에서도 잘 보여요!', { exact: true }).waitFor();
  const next = await pair();
  await phone.goto(next);
  await phone.getByText('대화 시작', { exact: true }).tap();
  await phone.getByText('맥에서도 잘 보여요!', { exact: true }).waitFor();
  await mac.locator('#dialog').waitFor({ state: 'detached' });
  assert.equal((await state(phone)).me, snap.me);
  assert.equal((await state(mac)).members.length, snap.members.length);
  console.log(
    'PASS realtime phone <=> Mac, reload, second scan from same browser keeps history and membership',
  );
  const cancel = await pair();
  await Promise.all([mac.waitForResponse((r) => r.url().endsWith('/cancel-phone')), act(mac, 'close')]);
  assert.equal(await tryCode(cancel), 403);
  assert.deepEqual(errors, []);
  console.log('PASS cancel invalidation, no client errors');
} finally {
  await browser?.close();
  s.kill();
}
