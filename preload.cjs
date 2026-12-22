const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('branch', {
  state: () => ipcRenderer.invoke('branch:state'),
  action: (action) => ipcRenderer.invoke('branch:action', action),
  camera: (update) => ipcRenderer.send('branch:camera', update),
  layout: (layout) => ipcRenderer.send('branch:layout', layout),
  onState: (callback) => ipcRenderer.on('branch:state', (_event, state) => callback(state)),
  frameInput: (input) => ipcRenderer.send('branch:frame-input', input),
  onFrameInput: (callback) => ipcRenderer.on('branch:frame-input', (_event, input) => callback(input)),
  onShortcut: (callback) => ipcRenderer.on('branch:shortcut', (_event, shortcut) => callback(shortcut)),
});
