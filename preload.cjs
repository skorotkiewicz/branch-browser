const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('branch', {
  state: () => ipcRenderer.invoke('branch:state'),
  action: (action) => ipcRenderer.invoke('branch:action', action),
  layout: (layout) => ipcRenderer.send('branch:layout', layout),
  onState: (callback) => ipcRenderer.on('branch:state', (_event, state) => callback(state)),
  onShortcut: (callback) => ipcRenderer.on('branch:shortcut', (_event, shortcut) => callback(shortcut)),
});
