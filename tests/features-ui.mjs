import { chromium } from 'playwright';
import { lab } from './lab.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
const t = await lab();
let browser, p;
try {
  const a = t.owner;
  await a.run('newTeam', { name: '아네시' });
  const b = await t.invite('qa_staff');
  await a.run('post', { room: 'general', text: '12월 새 소식 · 프로젝트 시안 공유' });
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.ANNECY_CHROMIUM || undefined,
  });
  const errors = [];
  async function page(who) {
    const p = await browser.newPage({ viewport: { width: 1260, height: 810 } });
    await p.context().addCookies([{ name: 'annecy', value: who.cookie().slice(7), url: t.url }]);
    p.setDefaultTimeout(4400);
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message, e.stack?.slice(0, 230));
    });
    p.on('response', (r) => {
      if (r.status() >= 400 && !new URL(r.url()).pathname.startsWith('/screen/'))
        console.log(r.status(), new URL(r.url()).pathname);
    });
    p.on('dialog', (d) => d.accept());
    await p.goto(t.url);
    await p.locator('#text').waitFor();
    return p;
  }
  p = await page(a);
  const q = await page(b);
  const click = (k) =>
    p
      .locator('[data-do="' + k + '"]:visible')
      .first()
      .click();
  const form = (k) =>
    p
      .locator('#dialog [data-do="' + k + '"]')
      .first()
      .click();
  const fill = (k, text) => p.locator('#dialog [name="' + k + '"]').fill(text);
  const save = () => p.locator('#dialog [type=submit]').click();
  const done = () => p.locator('#dialog').waitFor({ state: 'detached' });
  const close = async () => {
    await form('close');
    await done();
  };
  const extras = async () => {
    await click('more');
    await click('extras');
    await p.locator('#dialog [data-do=drives]').waitFor();
  };
  const shot = async (name) => {
    if (process.env.ANNECY_SHOTS)
      await p.screenshot({ path: join(process.env.ANNECY_SHOTS, name + '.jpg'), quality: 84 });
  };
  await click('more');
  await click('dashboard');
  await p.locator('.stats').waitFor();
  await shot('admin');
  for (const key of ['employees', 'audit', 'control']) await form(key);
  await p.locator('#dialog input[name=external]').check();
  await save();
  await done();
  assert((await a.get()).policy.external);
  await click('roomMore');
  await click('roomExtra');
  await p.locator('#dialog [name=readonly]').check();
  await save();
  await done();
  await p.getByText('관리자만 글을 작성할 수 있습니다.').waitFor();
  await click('roomMore');
  await click('roomExtra');
  await p.locator('#dialog [name=readonly]').uncheck();
  await save();
  await done();
  console.log('PASS admin dashboard, employees, audit, security policy and read-only toggle');
  await extras();
  await shot('tools');
  await form('projects');
  await form('space');
  await fill('name', '겨울 신제품 출시');
  await save();
  await form('boardView');
  for (const [step, name] of [
    '배너 시안 제작',
    '촬영 일정 확정',
    '소개 문구 검토',
    '킥오프 회의',
  ].entries()) {
    await form('editWork');
    await fill('name', name);
    await p.locator('select[name=step]').selectOption(String(step));
    await save();
    await p.getByText(name, { exact: true }).waitFor();
  }
  await shot('project');
  await p.locator('.ktask').first().dragTo(p.locator('section[data-step="1"]'));
  await p.waitForFunction(() => document.querySelectorAll('[data-step="1"] .ktask').length === 2);
  await form('timeline');
  await p.locator('.xbar').first().waitFor();
  await shot('timeline');
  await form('notes');
  await close();
  console.log('PASS create project, four tasks, drag status, Gantt, notes');
  await extras();
  await form('calendars');
  await form('space');
  await fill('name', '출시 일정');
  await save();
  await form('meeting');
  await fill('title', '상품 회의');
  await p.locator('select[name=where]').selectOption({ label: '달력 · 출시 일정' });
  await p.locator('select[name=repeat]').selectOption('weekly');
  await save();
  await done();
  await extras();
  await form('calendars');
  await p
    .locator('#allEvents')
    .getByText(/상품 회의/)
    .waitFor();
  const download = p.waitForEvent('download');
  await form('icalExport');
  const file = await download;
  await form('icalImport');
  await p.locator('[name=uploads]').setInputFiles(await file.path());
  await save();
  await p.locator('#allEvents').waitFor();
  assert.equal((await a.get()).events.length, 2);
  await close();
  console.log('PASS recurring calendar event, ICS download, import and search');
  await extras();
  await form('drives');
  await form('space');
  await fill('name', '마케팅 자료');
  await save();
  await form('driveView');
  await form('driveUpload');
  await p
    .locator('[name=uploads]')
    .setInputFiles({
      name: '제품.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('겨울 신제품은 12월 28일 출시합니다.'),
    });
  await save();
  await form('preview');
  await p
    .locator('.docview pre')
    .getByText(/겨울 신제품/)
    .waitFor();
  await form('askDoc');
  await fill('question', '신제품');
  await save();
  await p.locator('.answer').getByText(/28일/).waitFor();
  await close();
  console.log('PASS drive upload, preview, private document search');
  await extras();
  await form('assignTask');
  await fill('title', '일정 확정');
  await fill('text', '확인해 주세요');
  await p.locator('[name=users]').last().check();
  await save();
  await done();
  await click('taskUpdate');
  await p.locator('[data-do=taskUpdate]').filter({ hasText: '재개' }).first().waitFor();
  await extras();
  await form('library');
  await form('editBookmark');
  await fill('name', '홈페이지');
  await fill('url', 'https://example.invalid/');
  await save();
  await p.locator('#dialog a').getByText('홈페이지').waitFor();
  await close();
  await extras();
  await form('albums');
  await form('albumEdit');
  await fill('name', '신제품 사진');
  await p.locator('[name=uploads]').setInputFiles('app/public/media/logo.png');
  await save();
  await p.locator('#dialog').getByText('신제품 사진').waitFor();
  await close();
  await extras();
  await form('preferences');
  await p.locator('[name=dark]').check();
  await save();
  await done();
  await p.locator('html.night').waitFor();
  await extras();
  await form('preferences');
  await p.locator('[name=dark]').uncheck();
  await save();
  await done();
  console.log('PASS assignment and completion, group bookmarks, album creation and theme');
  await extras();
  await form('advanced');
  await fill('q', '시안');
  await save();
  await p.locator('#searchAll .result').first().click();
  await done();
  await extras();
  await form('splitPick');
  await save();
  await done();
  await p.locator('#secondText').fill('동시 보기 테스트');
  await click('sendSecond');
  await p.locator('#results').getByText('동시 보기 테스트').waitFor();
  console.log('PASS search and second conversation');
  // A generated canvas is the only captured content in this test.
  await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 360;
    c.height = 200;
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      if (options.audio !== false) throw Error('Audio requested');
      const v = c.captureStream(4);
      setInterval(() => {
        const g = c.getContext('2d');
        g.fillStyle = '#0c6152';
        g.fillRect(0, 0, 360, 200);
        g.fillStyle = 'white';
        g.font = '20px sans-serif';
        g.fillText('Annecy Talk · Screen share', 45, 106);
      }, 150);
      return v;
    };
  });
  await extras();
  await form('screen');
  await p.locator('#presenting').waitFor();
  await q.locator('[data-do=watchScreen]').click();
  await q.waitForFunction(() => document.querySelector('#watch')?.naturalWidth === 360);
  await p.locator('#presenting').click();
  await q.locator('#watch').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  console.log('PASS two browser sessions, synthetic capture, actual image transfer and stop');
  const pdf = await p.pdf({ format: 'A4' });
  const uploaded = await a.call('/file', pdf, 200, { 'x-name': 'overview.pdf' });
  await a.run('post', { room: 'general', files: [uploaded.id] });
  await p.locator('#feed [data-do=preview]').last().click();
  await p.locator('.docview canvas').waitFor({ timeout: 12000 });
  await form('askDoc');
  await close();
  console.log('PASS PDF rendered from local viewer');
  await click('more');
  await click('home');
  await p.locator('#dialog [data-do=askRoom]').waitFor();
  await close();
  await click('more');
  await click('dashboard');
  await form('hooks');
  await p.locator('[name=target]').waitFor();
  await close();
  await extras();
  await form('teamInvite');
  await p.locator('[name=guest]').selectOption('1');
  await save();
  await p.locator('#shareurl').waitFor();
  await close();
  console.log('PASS personalized home, integrations and guest invitation');
} catch (e) {
  if (p) console.error((await p.locator('body').innerText()).slice(-465));
  throw e;
} finally {
  await browser?.close();
  await t.close();
}
