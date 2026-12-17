// Exercise the assembled Windows renderer in an isolated Electron profile on a Mac.
import { _electron as electron } from 'playwright';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const profile = mkdtempSync(join(tmpdir(), 'annecy-win-'));
const target = resolve('work/win/arm64/package/resources/app');
const executablePath = resolve('work/win/macruntime/Electron.app/Contents/MacOS/Electron');
const content = 'Annecy Talk Windows 연결 테스트';
async function launch(restart = false) {
  const app = await electron.launch({
    executablePath,
    args: ['--user-data-dir=' + profile, target],
    timeout: 16000,
  });
  app.process().stderr.on('data', (chunk) => {
    if (String(chunk).includes('Error'))
      console.log(
        String(chunk)
          .replace(/\/start\/[a-f0-9]+/g, '')
          .slice(0, 230),
      );
  });
  try {
    const page = await app.firstWindow({ timeout: 10000 });
    page.on('pageerror', (e) => console.log('page error:', e.message));
    page.setDefaultTimeout(8000);
    await page.locator('#text').waitFor();
    assert.ok(existsSync(join(profile, 'Data/talk.sqlite3')));
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    await page.locator('kbd').filter({ hasText: 'Ctrl J' }).first().waitFor();
    const controls = await page.evaluate(() => Object.keys(window.annecyWindows));
    assert.ok(controls.includes('phoneQR'));
    await page.locator('.captureBtn').first().waitFor();
    if (restart) {
      await page.getByText(content, { exact: true }).first().waitFor();
      console.log('PASS database persisted through separate Electron restart');
      return;
    }
    const qr = await page.evaluate(() =>
      window.annecyWindows.phoneQR.postMessage('http://192.168.1.1:39172/#phone=' + 'a'.repeat(32)),
    );
    assert.ok(qr.startsWith('data:image/png'));
    await page.locator('#text').fill(content);
    await page.locator('.send').click();
    await page.getByText(content, { exact: true }).first().waitFor();
    await page.screenshot({ path: resolve('work/win/desktop.png') });
    console.log('PASS sandbox, Ctrl UI, QR, chat submit, capture buttons');
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items[0].click());
    const modal = await app.waitForEvent('window', { timeout: 6000 }).catch(() => app.windows().at(-1));
    await modal.locator('#url').waitFor();
    await modal.locator('#url').fill('http://example.com/');
    await modal.locator('#submit').click();
    await modal.locator('#error').filter({ hasText: 'HTTPS' }).waitFor();
    await modal.screenshot({ path: resolve('work/win/connect.png') });
    await modal.locator('#cancel').click();
    console.log('PASS server chooser, public HTTP rejected');
    // A generated video stream exercises post-selection handling without capturing the host screen.
    await page.evaluate(() => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 480;
        canvas.height = 320;
        const ctx = canvas.getContext('2d');
        const stream = canvas.captureStream(15);
        const timer = setInterval(() => {
          if (!stream.active) return clearInterval(timer);
          ctx.fillStyle = '#1963cc';
          ctx.fillRect(0, 0, 480, 320);
          ctx.fillStyle = 'white';
          ctx.fillText(String(Date.now()), 15, 40);
        }, 75);
        return stream;
      };
    });
    const crop = page.evaluate(async () => {
      const file = await windowsCapture('image');
      const { width, height } = await createImageBitmap(file);
      return [file.type, width, height];
    });
    const area = page.locator('.winCrop canvas');
    await area.waitFor();
    const { x, y } = await area.boundingBox();
    await page.mouse.move(x + 15, y + 20);
    await page.mouse.down();
    await page.mouse.move(x + 215, y + 120);
    await page.mouse.up();
    assert.deepEqual(await crop, ['image/png', 200, 100]);
    const video = page.evaluate(async () => {
      const file = await windowsCapture('video');
      return [file.type, file.size];
    });
    await page.locator('.winRecord').waitFor();
    await page.waitForTimeout(1300);
    await page.locator('.winRecord').click();
    const [mime, size] = await video;
    assert.equal(mime, 'video/webm');
    assert.ok(size > 100);
    console.log('PASS synthetic stream crop and WebM recording');
    const panelOpened = app.waitForEvent('window', { timeout: 8000 });
    await app.evaluate(({BrowserWindow})=>{
      const main=BrowserWindow.getAllWindows().find(w=>!w.isModal());
      main.focus();
      main.webContents.sendInputEvent({type:'keyDown',keyCode:'O',modifiers:['control','shift']});
      main.webContents.sendInputEvent({type:'keyUp',keyCode:'O',modifiers:['control','shift']});
    });
    const team = await panelOpened;
    await team.locator('#url').waitFor();
    await team.locator('#cancel').click();
    console.log('PASS keyboard opens server dialog');
    const hidden = await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => !w.isModal());
      main.close();
      return !main.isDestroyed() && !main.isVisible();
    });
    assert.ok(hidden);
    console.log('PASS close hides window');
  } finally {
    await app.close();
  }
}
try {
  await launch();
  await launch(true);
} finally {
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
