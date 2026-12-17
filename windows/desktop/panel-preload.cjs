const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('panel', {
  details: () => ipcRenderer.invoke('panel:details'),
  select: (value) => ipcRenderer.invoke('panel:select', value),
});
