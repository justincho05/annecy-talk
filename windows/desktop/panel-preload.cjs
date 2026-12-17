const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('panel', {
  details: () => ipcRenderer.invoke('panel:details'),
  sources: (previews) => ipcRenderer.invoke('panel:sources', previews),
  select: (value) => ipcRenderer.invoke('panel:select', value),
});
