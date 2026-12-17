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

  const field = (p, k) => p.locator('[name="' + k + '"]').first(),
    submit = (p) => p.locator('button[type=submit]').last().click();
  const close = (p) => p.locator('#dialog header [data-do=close]').click();
  const noModal = (p) => p.locator('#dialog').waitFor({ state: 'detached' });
  const waitText = (p, t) => p.getByText(t, { exact: true }).first().waitFor();
  const account = async (p) => {
    await field(p, 'login').fill('test_user');
    await field(p, 'password').fill('Annecy_Talk@test');
    await submit(p);
  };
  try {
    await mac.goto(url);
    await mac.locator('#text').waitFor();
    await act(mac, 'team');
    await act(mac, 'newTeam');
    await field(mac, 'name').fill('아네시');
    await submit(mac);
    await waitText(mac, '아네시');
    await act(mac, 'invite');
    await act(mac, 'makeInvite');
    const link = await mac.locator('#shareurl').inputValue();
    await close(mac);
    await phone.goto(link);
    await field(phone, 'name').fill('테스트직원');
    await account(phone);
    await phone.locator('#text').waitFor();
    await act(mac, 'directory');
    await mac.locator('#staffSearch').fill('테스트직원');
    await mac.locator('#tree .staffLink').filter({ hasText: '테스트직원' }).waitFor();
    await mac.screenshot({ path: join(dir, 'directory.png') });
    await mac.locator('#tree [data-do=newNote]').first().click();
    await field(mac, 'text').fill('업무 쪽지입니다');
    await field(mac, 'uploads').setInputFiles({
      name: 'memo.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('memo'),
    });
    await submit(mac);
    await waitText(phone, '업무 쪽지입니다');
    await phone.screenshot({ path: join(dir, 'mobile-note.png') });
    await close(mac);
    await act(phone, 'noteReply');
    await field(phone, 'text').fill('답장입니다');
    await submit(phone);
    await waitText(mac, '답장입니다');
    await close(mac);
    await close(phone);
    console.log('PASS invited account, organization chart, note, file, mobile popup and reply');
    await act(mac, 'topics');
    await act(mac, 'newRoom');
    await field(mac, 'name').fill('비밀 회의');
    await field(mac, 'access').selectOption('private');
    await field(mac, 'users').check();
    await submit(mac);
    await mac.locator('.roomtitle h1').getByText('비밀 회의').waitFor();
    await act(phone, 'sidebar');
    await act(phone, 'invitations');
    await act(phone, 'accept');
    await phone.locator('.roomtitle h1').getByText('비밀 회의').waitFor();
    await act(mac, 'roomMore');
    await act(mac, 'alias');
    await field(mac, 'name').fill('내 회의실');
    await submit(mac);
    await mac.locator('.roomtitle h1').getByText('내 회의실').waitFor();
    await mac.locator('#text').fill('초안 저장');
    await mac.reload();
    await mac.locator('#text').waitFor();
    assert.equal(await mac.locator('#text').inputValue(), '초안 저장');
    await mac.locator('#text').fill('@all 합의 www.example.com.');
    await act(mac, 'send');
    await phone.locator('#feed a[href="https://www.example.com"]').waitFor();
    const item = mac.locator('#feed article').last();
    await item.hover();
    await item.locator('[data-do=thread]').first().click();
    await mac.locator('#reply').fill('댓글 초안');
    await act(mac, 'closePanel');
    await mac.reload();
    await item.hover();
    await item.locator('[data-do=thread]').first().click();
    assert.equal(await mac.locator('#reply').inputValue(), '댓글 초안');
    await act(mac, 'sendReply');
    await waitText(mac, '댓글 초안');
    await act(mac, 'closePanel');
    await item.hover();
    await item.locator('[data-do=msgMore]').click();
    await act(mac, 'personal');
    await field(mac, 'title').fill('비공개 업무');
    await submit(mac);
    await mac.locator('#dialog .staffLink').filter({ hasText: '비공개 업무' }).waitFor();
    await close(mac);
    console.log('PASS private invitation, aliases, drafts across reloads, @all, URLs, private task');
    const view = async (id) => mac.locator('[data-do=view][data-id=' + id + ']').click();
    await view('board');
    await act(mac, 'newPoll');
    await field(mac, 'text').fill('기념일');
    await field(mac, 'choices').fill('봄\n여름');
    await field(mac, 'anonymous').check();
    await submit(mac);
    await waitText(mac, '기념일');
    await phone.locator('[data-do=view][data-id=board]').click();
    await phone.locator('[data-do=vote]').first().click();
    await mac.locator('[data-do=vote]').first().getByText('1표').first().waitFor();
    await mac.screenshot({ path: join(dir, 'board.png') });
    await view('chat');
    await act(mac, 'assistant');
    await act(mac, 'summary');
    await field(mac, 'period').selectOption('today');
    await submit(mac);
    await mac.locator('#digest .noteRow').first().waitFor();
    await close(mac);
    await act(mac, 'assistant');
    await act(mac, 'language');
    await field(mac, 'language').selectOption('en');
    await submit(mac);
    await mac.locator('html[lang=en]').waitFor();
    await act(mac, 'more');
    await mac.screenshot({ path: join(dir, 'english.png') });
    await mac.keyboard.press('Escape');
    await act(phone, 'sidebar');
    await act(phone, 'team');
    await act(phone, 'logout');
    await phone.locator('[data-kind=login]').waitFor();
    await account(phone);
    await phone.locator('.roomtitle h1').getByText('비밀 회의').waitFor();
    console.log('PASS board poll, local summary, localization, logout and re-login');
    assert.equal((await mac.locator('[data-do=view][data-id=board]').innerText()).trim(), 'Board');
    await mac.route('**/action', async (route) => {
      const data = route.request().postDataJSON();
      if (data.action === 'post' && data.text === 'retry-only') {
        await route.fetch();
        await route.abort();
        return;
      }
      await route.continue();
    });
    await mac.locator('#text').fill('retry-only');
    await act(mac, 'send');
    await mac.locator('[data-do=resend]').waitFor();
    await mac.unroute('**/action');
    await mac.reload();
    await act(mac, 'resend');
    await mac.locator('[data-do=resend]').waitFor({ state: 'detached' });
    assert.equal(await mac.locator('#feed .msgtext').filter({ hasText: 'retry-only' }).count(), 1);
    await mac
      .locator('#upload')
      .setInputFiles({ name: 'cancel.txt', mimeType: 'text/plain', buffer: Buffer.from('cancel') });
    await mac.locator('#pending [data-do=detach]').click();
    await mac.locator('#pending .chip').waitFor({ state: 'detached', timeout: 2000 });
    assert.deepEqual(await mac.evaluate(() => readLocal('compose').attachments[current]), []);
    await mac.reload();
    await mac.locator('#text').waitFor();
    assert.equal(await mac.locator('#pending .chip').count(), 0);
    console.log('PASS removing a draft attachment persists across reload');
    await mac.route('**/file', (route) => route.abort());
    await mac
      .locator('#upload')
      .setInputFiles({ name: 'retry.txt', mimeType: 'text/plain', buffer: Buffer.from('test') });
    await mac.locator('[data-do=retryUpload]').waitFor();
    await mac.unroute('**/file');
    await act(mac, 'retryUpload');
    await mac.locator('#pending .chip').waitFor();
    await act(mac, 'send');
    await mac.locator('#feed .filetile').waitFor();
    console.log(
      'PASS network drop after successful send, persistent outbox, no duplicate on retry, attachment upload retry',
    );
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(
      'Errors',
      errors,
      'alerts',
      await mac.locator('#toasts').innerText(),
      await phone.locator('#toasts').innerText(),
    );
    await mac.screenshot({ path: join(dir, 'debugmac.png') });
    await phone.screenshot({ path: join(dir, 'debugphone.png') });
    throw e;
  }
} finally {
  if (browser) await browser.close();
  s.kill();
}
