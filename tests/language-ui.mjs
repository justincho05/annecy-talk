// Exercises the actual shared UI. With ANNECY_LAB_AI, use the local model on disposable data.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { lab } from './lab.mjs';

const t = await lab();
const output = process.env.ANNECY_OUTPUT;
if (output) mkdirSync(output, { recursive: true });
const shot = async (element, name) => {
  if (output) await element.screenshot({ path: join(output, name + '.png') });
};
let browser;
try {
  const a = t.owner;
  await a.run('newTeam', { name: 'Annecy Talk QA' });
  const b = await t.invite('qa_staff');
  const ai = !!process.env.ANNECY_LAB_AI;
  assert.equal(!!(await a.get()).ai.localChat, ai);
  const errors = [];
  browser = await chromium.launch({ executablePath: process.env.ANNECY_CHROMIUM || undefined });
  async function open(who, mobile = false) {
    const page = await browser.newPage(
      mobile
        ? {
            viewport: { width: 390, height: 844 },
            hasTouch: true,
            isMobile: true,
            userAgent: 'Mozilla/5.0 (Mobile) AnnecyMobile/1.0',
          }
        : { viewport: { width: 1260, height: 830 } },
    );
    page.on('pageerror', (e) => errors.push(e.message));
    await page.context().addCookies([{ name: 'annecy', value: who.cookie().slice(7), url: t.url }]);
    await page.route('**/*', (r) => (new URL(r.request().url()).origin === t.url ? r.continue() : r.abort()));
    page.setDefaultTimeout(11000);
    await page.goto(t.url);
    await page.waitForSelector('#text');
    if (!mobile) await page.locator('#rooms [data-id=general]').first().click();
    return page;
  }
  const p = await open(a);
  const dialog = p.locator('#dialog');
  const settings = () => p.locator('[data-do=settings]:visible').first().click();
  const close = () => dialog.locator('[data-do=close]').first().click();
  const language = async (page = p) => {
    if (page !== p) await page.locator('[data-tab=more]').click();
    await page.locator('[data-do=settings]:visible').first().click();
    await page.locator('#dialog [data-do=language]').click();
    await page.waitForSelector('#dialog[data-kind=language]');
  };
  async function choose(code, off = false, page = p) {
    await language(page);
    const form = page.locator('#dialog');
    await form.locator('[name=language]').selectOption(code);
    const toggle = form.locator('[name=auto]');
    assert.equal(await toggle.isEnabled(), ai);
    if (ai && off) await toggle.uncheck();
    else if (ai) assert(await toggle.isChecked(), code);
    if (code === 'en' && !off) await shot(form, 'language-en');
    await form.locator('[type=submit]').click();
    await form.waitFor({ state: 'detached' });
    await page.locator('html[lang="' + code + '"]').waitFor({ state: 'attached' });
  }
  await language();
  const codes = await dialog
    .locator('[name=language] option')
    .evaluateAll((nodes) => nodes.map((n) => n.value));
  await close();
  assert.equal(codes.length, 23);
  for (const code of codes) {
    await choose(code);
    const prefs = (await a.get()).prefs;
    assert.equal(prefs.language, code);
    assert.equal(!!prefs.auto, ai);
    const d = JSON.parse(readFileSync('app/public/locales/' + code + '.json'));
    await settings();
    const text = await dialog.innerText();
    if (code !== 'ko') {
      assert.doesNotMatch(await p.locator('#feed').innerText(), /[가-힣]/, code);
      assert.equal(await p.locator('.roomtitle h1').innerText(), d['일반']);
    }
    if (code !== 'ko') assert.doesNotMatch(text, /[가-힣]/, code + ' ' + text);
    for (const key of ['개인 설정 및 부재중', '관리자 메뉴', '보안 및 기기 관리', '튜토리얼 및 문의'])
      assert(text.includes(d[key]), code + ' ' + key);
    await dialog.locator('[data-do=helpDesk]').scrollIntoViewIfNeeded();
    await shot(dialog, 'settings-' + code);
    await dialog.locator('[data-do=preferences]').click();
    await dialog.locator('[name=lock]').waitFor();
    const personal = await dialog.innerText();
    if (code !== 'ko') assert.doesNotMatch(personal, /[가-힣]/, code + ' ' + personal);
    if (['en', 'ja', 'vi'].includes(code)) await shot(dialog, 'personal-' + code);
    await close();
    console.log('PASS', code, d['개인 설정 및 부재중']);
  }
  assert.equal((await b.get()).prefs.language, 'ko');
  const mobile = await open(b, true);
  await choose('ja', false, mobile);
  assert.equal((await b.get()).prefs.language, 'ja');
  assert.equal((await a.get()).prefs.language, codes.at(-1));
  await shot(mobile, 'mobile-ja');
  await mobile.close();
  console.log('PASS 23 languages, separate mobile account');
  if (ai) {
    const room = 'general';
    await choose('en', true);
    await p.reload();
    await p.waitForSelector('html[lang=en] #text');
    assert.equal((await a.get()).prefs.auto, false);
    const original = '내일 오후 세 시에 회의가 있습니다.';
    const { id } = await b.run('post', { room, text: original });
    const old = p.locator('#msg-' + id);
    await old.locator('.msgtext').waitFor();
    assert.equal(await old.locator('.translation').count(), 0);
    const translated = async (node, pattern, name) => {
      const value = node.locator('.translation p');
      await value.waitFor({ timeout: 120000 });
      const text = await value.innerText();
      assert.match(text, pattern);
      assert(!(await node.locator('.msgtext').isVisible()));
      console.log('PASS', name, text);
      await shot(node, name);
    };
    await choose('ja');
    await translated(old, /会議|ミーティング/, 'old-ja');
    await choose('en');
    await translated(old, /meeting/i, 'old-en');
    await old.locator('[data-do=originalText]').click();
    await old.locator('.msgtext').waitFor();
    assert.equal(await old.locator('.msgtext').innerText(), original);
    await shot(old, 'original-en');
    await old.locator('[data-do=originalText]').click();
    await old.locator('.msgtext').waitFor({ state: 'hidden' });
    const sent = await b.run('post', { room, text: '오늘 회의는 취소되었습니다.' });
    await translated(p.locator('#msg-' + sent.id), /cancel/i, 'new-en');
    await old.hover();
    await old.locator('[data-do=thread]').click();
    await p.waitForSelector('#reply');
    const reply = await b.run('post', { room, parent: id, text: '자료를 이메일로 보내 주세요.' });
    await translated(p.locator('#detail-' + reply.id), /mail/i, 'reply-en');
    await shot(p, 'thread-en');
    await p.locator('[data-do=closePanel]:visible').first().click();
    await choose('vi');
    await translated(old, /họp/i, 'old-vi');
    await choose('ko');
    const english = await b.run('post', { room, text: 'The meeting is on Friday at 3 pm.' });
    await translated(p.locator('#msg-' + english.id), /금요일/, 'new-ko');
    await choose('en');
    await p.reload();
    await p.waitForSelector('html[lang=en] #text');
    await translated(old, /meeting/i, 'reload-en');
    assert.equal((await a.get()).messages.find((m) => m.id === id).text, original);
    assert.equal((await b.get()).prefs.language, 'ja');
    assert.equal((await a.get()).prefs.auto, true);
    console.log('PASS local model, original, opt-out, opt-in, persistence');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await t.close();
}
