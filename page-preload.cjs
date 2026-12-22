const { ipcRenderer } = require('electron');

// A native drag can cross WebContents and arrive after the source's dragend.
// Tag it without exposing the tab ID or changing the normal URL/image formats.
window.addEventListener('dragstart', (event) => {
  if (!event.isTrusted || !event.dataTransfer) return;
  const token = crypto.getRandomValues(new Uint32Array(4)).join('-');
  event.dataTransfer.setData('application/x-branch-drag', token);
  ipcRenderer.send('branch:drag-start', token);
}, true);
