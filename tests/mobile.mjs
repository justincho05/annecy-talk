// Mobile UI + legacy host adapter. Run separately from hardware/device checks.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { lab } from './lab.mjs';

const t = await lab();
let browser;
try {
  const { origin } = new URL((await t.owner.call('/invite', {})).url);
  await t.invite('mobileqa');
  browser = await chromium.launch({ executablePath: process.env.ANNECY_CHROMIUM || undefined });
  const errors = [];
  for (const width of [320, 390, 430]) {
    const phone = await browser.newPage({
      viewport: { width, height: width === 320 ? 568 : 844 },
      isMobile: true, hasTouch: true, locale: 'ko-KR',
      userAgent: 'Mozilla/5.0 (Mobile) AppleWebKit/537.36 ' + (width === 430 ? 'AnnecyMobile/1.0' : ''),
    });
    phone.setDefaultTimeout(8000);
    phone.on('pageerror', e => errors.push(e.message));
    if (width === 430) {
      await phone.route('**/mobile.{js,css}', route => route.abort());
      // The app injects after every navigation, including the post-login redirect.
      const css = await readFile('app/public/mobile.css', 'utf8');
      const js = await readFile('app/public/mobile.js', 'utf8');
      phone.on('load', () => phone.evaluate(
        `if(!window.AnnecyMobile){const sheet=document.createElement('style');
         sheet.textContent=${JSON.stringify(css)};document.head.append(sheet);${js}\n}`
      ).catch(e => errors.push(e.message)));
    }
    await phone.goto(origin);
    if (width === 430) {
      await phone.locator('#phoneServer').waitFor();
    }
    const tap = selector => phone.locator(selector).first().tap();
    await phone.fill('[name=login]', 'mobileqa');
    await phone.fill('[name=password]', t.password);
    await tap('.sign button[type=submit]');
    await phone.waitForSelector('#text');
    await phone.waitForSelector('#phoneTabs');
    assert.equal(await phone.locator('#phoneTabs button').count(), 5);
    await tap('[data-tab=chat]');
    await phone.waitForSelector('#rooms [data-id=general] .roomPreview');
    await tap('#rooms [data-id=general]');
    await phone.locator('#text').fill('mobile ' + width);
    await phone.keyboard.press('Enter');
    await phone.keyboard.insertText('줄바꿈 테스트');
    const msg = 'mobile ' + width + '\n줄바꿈 테스트';
    assert.equal(await phone.locator('#text').inputValue(), msg);
    await tap('[data-do=send]');
    await phone.locator('#feed .msgtext').filter({ hasText: 'mobile ' + width }).first().waitFor();
    assert.ok((await t.owner.get()).messages.some(m => m.text === msg));
    await tap('[data-tab=files]');
    await phone.waitForSelector('#panel .filetile');
    await t.owner.run('post', {room:'general', text:'다른 화면 확인 '+width, files:[], board:false, nonce:crypto.randomUUID().replaceAll('-','')});
    await phone.waitForFunction(() => document.querySelector('#rooms [data-id=general] .count'));
    await tap('[data-tab=chat]');
    await phone.waitForSelector('#rooms [data-id=general] .count');
    await tap('#rooms [data-id=general]');
    await phone.waitForFunction(() => !document.querySelector('#rooms [data-id=general] .count'));
    for (const id of ['people','tasks']) {
      await tap('[data-tab='+id+']');
      await phone.waitForSelector('#panel');
      assert.equal(await phone.locator('[data-tab='+id+']').getAttribute('aria-current'), 'page');
    }
    await tap('[data-tab=more]');
    await tap('.popover [data-do=panel][data-id=calendar]');
    await phone.waitForSelector('#panel');
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await phone.evaluate(() => window.AnnecyMobile.back()), true);
    await phone.waitForSelector('#text');
    assert.ok(await phone.evaluate(() => {
      const r = document.querySelector('.toolbar .send').getBoundingClientRect();
      return r.right <= innerWidth && r.bottom <= innerHeight && r.width > 24;
    }));
    if (width === 430) {
      await tap('[data-tab=more]');
      await phone.waitForSelector('.popover [data-server]');
    }
    await phone.close();
    console.log('PASS', width, 'px, login, preview, newline/send, unread, navigation, calendar, back');
  }
  assert.deepEqual(errors, []);
  const manifest = await (await fetch(origin + '/app.webmanifest')).json();
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    const res = await fetch(origin + icon.src);
    assert.equal(res.headers.get('content-type')?.split(';')[0], 'image/png');
    const data = Buffer.from(await res.arrayBuffer());
    assert.equal(icon.sizes, data.readUInt32BE(16)+'x'+data.readUInt32BE(20));
  }
  console.log('PASS web app manifest and mobile icons');
} finally {
  await browser?.close();
  await t.close();
}
