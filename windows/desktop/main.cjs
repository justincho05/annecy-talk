'use strict';
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  ipcMain,
  Notification,
  desktopCapturer,
  shell,
  session,
} = require('electron');
const { join, resolve } = require('node:path');
const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync, writeFileSync, renameSync } = require('node:fs');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { once } = require('node:events');
const { pathToFileURL } = require('node:url');
const { displayChoices } = require('./display-choices.cjs');
const resources = resolve(__dirname, '..'),
  win32 = process.platform === 'win32';
const root = win32 ? join(process.env.LOCALAPPDATA, 'Annecy Talk') : app.getPath('userData');
const icon = win32 ? join(resources, 'Talk.ico') : join(resources, 'server/public/media/logo.png');
const config = join(root, 'server.json'),
  profile = join(root, 'Profile');
const prefs = {
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  webviewTag: false,
};
const panelFile = join(__dirname, 'panel.html');
let win,
  tray,
  panel,
  server,
  target = '',
  activeOrigin = '',
  quitting = false,
  switching = false;
let parseTarget, checkServer;
app.setName('Annecy Talk');
mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
if (win32) app.setAppUserModelId(process.execPath);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', restore);
  app.on('activate', restore);
  app.on('before-quit', () => {
    quitting = true;
    stopServer();
  });
  app.on('window-all-closed', () => {
    if (!switching) app.quit();
  });
  app
    .whenReady()
    .then(init)
    .catch(() => failure('시작할 수 없습니다. 설치 경로와 디스크 여유 공간을 확인하세요.'));
}
function restore() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  panel?.window.focus();
}
function failure(detail) {
  if (quitting) return;
  dialog.showErrorBox('Annecy Talk', detail);
  app.quit();
}
function stopServer() {
  const child = server;
  server = null;
  if (!child) return;
  if (win32) child.stdin.end();
  else child.kill();
  const timer = setTimeout(() => child.kill(), 3500);
  timer.unref();
  child.once('exit', () => clearTimeout(timer));
}
async function localServer() {
  const env = {};
  for (const key of [
    'SystemRoot',
    'USERPROFILE',
    'LOCALAPPDATA',
    'APPDATA',
    'TEMP',
    'TMP',
    'HOME',
    'PATH',
    'LANG',
  ])
    if (process.env[key]) env[key] = process.env[key];
  Object.assign(env, {
    ANNECY_DIR: join(root, 'Data'),
    ANNECY_LOCAL_AI: join(root, 'local-ai'),
    ANNECY_PARENT: String(process.pid),
  });
  if (!win32) Object.assign(env, { ANNECY_PORT: '0', ANNECY_TEST: '1' });
  const child = (server = spawn(
    win32 ? join(resources, 'node.exe') : 'node',
    [join(resources, 'server/server.mjs')],
    {
      env,
      cwd: join(resources, 'server'),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    },
  ));
  child.stdin.on('error', () => {});
  const lines = createInterface({ input: child.stdout });
  const timeout = setTimeout(() => child.kill(), 90000);
  try {
    const [link] = await Promise.race([
      once(lines, 'line'),
      once(child, 'exit').then(() => {
        throw Error('startup');
      }),
    ]);
    if (!/^http:\/\/127\.0\.0\.1:\d+\/start\/[0-9a-f]{64}$/.test(link)) throw Error('startup');
    child.once('exit', () => {
      if (server === child) failure('로컬 서버가 종료되었습니다. Annecy Talk를 다시 열어 주세요.');
    });
    return link;
  } finally {
    clearTimeout(timeout);
    lines.close();
  }
}
function allowFrame(frame) {
  return (
    win && !win.isDestroyed() && frame && frame === win.webContents.mainFrame && frame.origin === activeOrigin
  );
}
function validPanel(event) {
  return (
    panel &&
    event.sender === panel.window.webContents &&
    event.senderFrame === event.sender.mainFrame &&
    event.senderFrame.url === pathToFileURL(panelFile).href
  );
}
function openPanel(data, onSelect, onClosed, listSources) {
  if (panel) {
    panel.window.focus();
    return false;
  }
  const modal = new BrowserWindow({
    parent: win,
    modal: true,
    width: data.sources ? 740 : 510,
    height: data.sources ? 590 : 505,
    minWidth: 420,
    minHeight: 430,
    show: false,
    icon,
    autoHideMenuBar: true,
    webPreferences: { ...prefs, partition: 'dialog', preload: join(__dirname, 'panel-preload.cjs') },
  });
  modal.setMenu(null);
  modal.webContents.on('will-navigate', (e) => e.preventDefault());
  modal.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel = { window: modal, data, onSelect, listSources };
  modal.once('closed', () => {
    panel = null;
    onClosed?.();
  });
  modal.once('ready-to-show', () => {
    if (!modal.isDestroyed()) modal.show();
  });
  modal.webContents.once('render-process-gone', () => {
    if (!modal.isDestroyed()) modal.destroy();
  });
  modal.loadFile(panelFile).catch(() => {
    if (!modal.isDestroyed()) modal.destroy();
  });
  return true;
}
ipcMain.handle('panel:details', (event) => (validPanel(event) ? panel.data : null));
ipcMain.handle('panel:sources', (event, previews) =>
  validPanel(event) && panel.listSources ? panel.listSources(previews === true) : null,
);
ipcMain.handle('panel:select', (event, value) => (validPanel(event) ? panel.onSelect(value) : null));
function chooseServer() {
  restore();
  if (switching) return;
  openPanel({ origin: target }, async (value) => {
    const current = panel.window;
    let next;
    if (value) {
      try {
        next = parseTarget(value);
      } catch {
        return 'HTTPS 주소나 사내망 IP의 팀 초대 링크를 입력하세요.';
      }
      if (next.insecure) {
        const { response } = await dialog.showMessageBox(current, {
          type: 'warning',
          buttons: ['취소', '연결'],
          cancelId: 0,
          message: next.origin + '에 암호화 없이 연결합니다.',
          detail: '신뢰할 수 있는 사내망에서만 진행하세요.',
        });
        if (response !== 1) return '';
      }
      try {
        await checkServer(next.origin);
      } catch {
        return 'Annecy Talk 서버에 연결할 수 없습니다. 주소와 네트워크를 확인하세요.';
      }
    }
    if (current.isDestroyed()) return;
    const origin = next?.origin || '';
    if (origin !== target) {
      const { response } = await dialog.showMessageBox(current, {
        buttons: ['취소', '전환'],
        cancelId: 0,
        message: (origin || '이 PC의 팀') + '으로 전환할까요?',
        detail:
          '현재 팀 화면이 닫힙니다. 이 PC에서 실행 중인 로컬 팀의 다른 기기 연결도 종료됩니다. 데이터는 그대로 보관됩니다.',
      });
      if (response !== 1 || current.isDestroyed()) return '';
    }
    try {
      writeFileSync(config + '.tmp', JSON.stringify({ origin }), { mode: 0o600 });
      renameSync(config + '.tmp', config);
    } catch {
      return '연결 설정을 저장할 수 없습니다.';
    }
    current.close();
    if (origin === target && !origin) return;
    target = origin;
    await openTeam(next?.link);
  });
}
function chooseDisplay(request, callback) {
  let done = false;
  const finish = (source) => {
    if (!done) {
      done = true;
      callback(source ? { video: source } : {});
    }
  };
  try {
    if (
      panel ||
      !allowFrame(request.frame) ||
      !request.videoRequested ||
      request.audioRequested ||
      !request.userGesture ||
      !win.isFocused()
    )
      return finish();
    const frame = request.frame;
    const choices = displayChoices(desktopCapturer, () => !done && allowFrame(frame));
    const opened = openPanel(
      { sources: true },
      (key) => {
        const modal = panel.window;
        const source = choices.lookup(key);
        if (!source) return false;
        finish(source);
        if (!modal.isDestroyed()) modal.close();
        return true;
      },
      () => finish(),
      (previews) => choices.list(previews, panel.window.getMediaSourceId()),
    );
    if (!opened) finish();
  } catch {
    finish();
  }
}
async function outside(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.password || url.username || value.length > 4096)
      return;
    const { response } = await dialog.showMessageBox(win, {
      buttons: ['취소', '기본 브라우저에서 열기'],
      cancelId: 0,
      message: '외부 링크를 열까요?',
      detail: url.href,
    });
    if (response === 1) await shell.openExternal(url.href);
  } catch {}
}
const sessions = new Set();
function secureSession(ses) {
  if (sessions.has(ses)) return;
  sessions.add(ses);
  ses.setPermissionCheckHandler(
    (wc, perm, origin) =>
      wc === win?.webContents &&
      origin === activeOrigin &&
      ['notifications', 'display-capture'].includes(perm),
  );
  ses.setPermissionRequestHandler((wc, perm, answer, details) => {
    answer(
      wc === win?.webContents &&
        details.isMainFrame !== false &&
        ['notifications', 'display-capture'].includes(perm),
    );
  });
  ses.setDisplayMediaRequestHandler(chooseDisplay);
  ses.on('will-download', (event, item, wc) => {
    if (wc !== win?.webContents || !allowFrame(wc.mainFrame)) return event.preventDefault();
    item.setSaveDialogOptions({
      title: 'Annecy Talk 파일 저장',
      defaultPath: join(app.getPath('downloads'), require('node:path').basename(item.getFilename())),
    });
  });
}
async function openTeam(link) {
  switching = true;
  try {
    if (win && !win.isDestroyed()) win.destroy();
    stopServer();
    if (!target) link = await localServer();
    else link ||= target + '/';
    activeOrigin = new URL(link).origin;
    const key = target ? createHash('sha256').update(target).digest('hex') : 'local';
    const ses = session.fromPartition('persist:team-' + key);
    secureSession(ses);
    win = new BrowserWindow({
      width: 1400,
      height: 920,
      minWidth: 780,
      minHeight: 580,
      icon,
      title: 'Annecy Talk',
      backgroundColor: '#ffffff',
      webPreferences: {
        ...prefs,
        session: ses,
        preload: join(__dirname, 'preload.cjs'),
        additionalArguments: ['--talk-origin=' + activeOrigin, ...(!target ? ['--talk-local'] : [])],
      },
    });
    const current = win,
      wc = win.webContents;
    // Handle the team shortcut before the renderer or an IME can consume it.
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.isAutoRepeat || !input.control || input.alt || input.meta) return;
      if (input.shift && input.code === 'KeyO') {
        event.preventDefault();
        setImmediate(chooseServer);
      }
    });
    wc.setWindowOpenHandler(({ url }) => {
      outside(url);
      return { action: 'deny' };
    });
    function navigate(e, url) {
      if (
        !URL.canParse(url) ||
        new URL(url).origin !== activeOrigin ||
        !['http:', 'https:'].includes(new URL(url).protocol)
      ) {
        e.preventDefault();
        outside(url);
      }
    }
    wc.on('will-navigate', navigate);
    wc.on('will-redirect', navigate);
    current.on('close', (e) => {
      if (!quitting && tray) {
        e.preventDefault();
        current.hide();
      }
    });
    current.on('focus', () => current.flashFrame(false));
    wc.on('render-process-gone', () => {
      if (!switching && !quitting) current.reload();
    });
    wc.on('did-fail-load', async (_, code, description, url, main) => {
      if (!main || code === -3 || current.isDestroyed() || quitting || !target) return;
      const { response } = await dialog.showMessageBox(current, {
        message: '팀 서버에 연결할 수 없습니다.',
        detail: target,
        buttons: ['서버 변경', '다시 시도', '종료'],
        cancelId: 2,
      });
      if (response === 0) chooseServer();
      else if (response === 1) current.loadURL(link).catch(() => {});
      else app.quit();
    });
    current.loadURL(link).catch(() => {
      if (!target && !current.isDestroyed() && !quitting) failure('로컬 팀을 열 수 없습니다.');
    });
  } catch {
    failure('시작할 수 없습니다. 다른 Annecy Talk가 열려 있거나 39172 포트가 사용 중인지 확인하세요.');
  } finally {
    switching = false;
  }
}
function handle(name, fn, localOnly = false) {
  ipcMain.handle('talk:' + name, (event, value) => {
    if (!allowFrame(event.senderFrame) || (localOnly && target)) throw Error('invalid frame');
    return fn(value);
  });
}
let lastNotice = 0;
function notice(text, sound, test = false) {
  if (!Notification.isSupported()) return { status: 'unavailable' };
  if (!test && (win.isFocused() || Date.now() - lastNotice < 1200)) return;
  lastNotice = Date.now();
  const notification = new Notification({
    title: 'Annecy Talk',
    body: String(text).slice(0, 240),
    icon,
    silent: !sound,
  });
  notification.on('click', restore);
  notification.show();
  if (!win.isFocused()) win.flashFrame(true);
  return { status: 'accepted', played: false };
}
async function init() {
  ({ parseTarget, checkServer } = await import('./target.mjs'));
  try {
    target = parseTarget(JSON.parse(readFileSync(config, 'utf8')).origin).origin;
  } catch {}
  handle('notify', (v) => notice(v?.text, v?.sound === true));
  handle('testNotice', (sound) => notice('알림 테스트', sound === true, true));
  handle(
    'phoneQR',
    (value) => {
      if (typeof value !== 'string' || !/^http:\/\/[\d.]+:\d+\/#phone=[a-f0-9]{32}$/.test(value))
        throw Error('link');
      return require('./qr.cjs').toDataURL(value, { errorCorrectionLevel: 'M', width: 360, margin: 4 });
    },
    true,
  );
  handle(
    'startup',
    (value) => {
      if (!win32) return 'Windows에서 사용할 수 있습니다.';
      const opts = { path: process.execPath, name: 'AnnecyTalk' };
      if (typeof value === 'boolean') app.setLoginItemSettings({ ...opts, openAtLogin: value });
      return app.getLoginItemSettings(opts).openAtLogin
        ? 'Windows 로그인 시 자동 실행 켜짐'
        : '자동 실행 꺼짐';
    },
    true,
  );
  tray = new Tray(icon);
  desktopMenus({});
  handle('locale', (code) => {
    if (typeof code !== 'string' || !/^(?:[a-z]{2}|zh-CN|zh-TW)$/.test(code)) return;
    try {
      const file = join(resources, 'server/public/locales', code + '.json');
      desktopMenus(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      desktopMenus({});
    }
  });
  tray.on('click', restore);
  await openTeam();
}

function desktopMenus(labels) {
  const title = (key) => labels[key] || key;
  const team = { label: title('팀 서버 연결…'), accelerator: 'Ctrl+Shift+O', click: chooseServer };
  const quit = { label: title('완전히 종료'), accelerator: 'Ctrl+Q', click: () => app.quit() };
  const divider = { type: 'separator' };
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Annecy Talk',
        submenu: [
          team,
          divider,
          { label: title('알림 영역으로 숨기기'), accelerator: 'Ctrl+W', click: () => win?.hide() },
          quit,
        ],
      },
      {
        label: title('편집'),
        submenu: ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].map((role, i) => ({
          role,
          label: title(['실행 취소', '다시 실행', '잘라내기', '복사', '붙여넣기', '모두 선택'][i]),
        })),
      },
      {
        label: title('보기'),
        submenu: [
          { role: 'reload', label: title('새로 고침'), accelerator: 'Ctrl+R' },
          { role: 'zoomIn', label: title('확대') },
          { role: 'zoomOut', label: title('축소') },
          { role: 'resetZoom', label: title('기본 크기') },
          { role: 'togglefullscreen', label: title('전체 화면') },
        ],
      },
      {
        label: title('도움말'),
        submenu: [
          {
            label: title('로컬 AI 설치…'),
            enabled: win32,
            click: async () => {
              const { response } = await dialog.showMessageBox(win, {
                message: title('이 PC에 로컬 AI를 설치할까요?'),
                detail: title(
                  'GitHub와 Hugging Face에서 llama.cpp와 Qwen3 모델을 내려받습니다. 약 2.5GB가 필요합니다. 설치 후 완전히 종료하고 다시 여세요. 팀 서버에 연결된 경우 번역은 해당 서버에서 처리됩니다.',
                ),
                buttons: [title('취소'), title('설치')],
                cancelId: 0,
              });
              if (response === 1) {
                const err = await shell.openPath(join(__dirname, 'LocalAI.cmd'));
                if (err) dialog.showErrorBox('Annecy Talk', err);
              }
            },
          },
          divider,
          {
            label: title('Annecy Talk 정보'),
            click: () =>
              dialog.showMessageBox(win, {
                message: 'Annecy Talk 3.0 · Windows ' + process.arch,
                detail:
                  title('빌드 11') +
                  '\n' +
                  (target || title('이 PC의 로컬 팀')) +
                  '\n\n' +
                  title('창을 닫아도 알림 영역에서 실행됩니다. 완전히 종료하려면 Ctrl+Q를 누르세요.'),
              }),
          },
        ],
      },
    ]),
  );
  tray.setToolTip('Annecy Talk');
  tray.setContextMenu(
    Menu.buildFromTemplate([{ label: title('Annecy Talk 열기'), click: restore }, team, divider, quit]),
  );
}
