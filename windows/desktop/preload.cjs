const { contextBridge, ipcRenderer } = require('electron');
if (process.isMainFrame && process.argv.includes('--talk-origin=' + location.origin)) {
  const handle = (channel) => ({ postMessage: (value) => ipcRenderer.invoke('talk:' + channel, value) });
  const api = { locale: handle('locale'), notify: handle('notify'), testNotice: handle('testNotice') };
  if (process.argv.includes('--talk-local')) {
    api.phoneQR = handle('phoneQR');
    api.startup = handle('startup');
  }
  contextBridge.exposeInMainWorld('annecyWindows', api);
}
