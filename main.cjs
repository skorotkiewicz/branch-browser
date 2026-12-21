const { app, BrowserWindow, View, WebContentsView, Menu, ipcMain, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { resizeTab } = require('./src/geometry.mjs');

const smoke = process.argv.includes('--smoke-test');
const shellFile = path.join(__dirname, 'src', 'index.html');
const shellURL = pathToFileURL(shellFile).href;
const tabs = new Map();
const workspaces = [
  { id: 'research', name: 'Research', color: 'mint', activeId: null },
  { id: 'scratch', name: 'Scratch', color: 'rose', activeId: null },
];
let workspaceId = 'research';
let browser, viewport, browsing, selectedFrame;
let serial = 0;

if (smoke) app.setPath('userData', require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'branch-test-')));

function urlFor(value, guess = false) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  const text = value.trim();
  if (!text) return null;
  try {
    const url = new URL(guess && !/^[a-z][a-z\d+.-]*:/i.test(text) ? `https://${text}` : text);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url.href;
  } catch { /* Invalid addresses are reported in the shell. */ }
  return null;
}

function workspace(id = workspaceId) {
  return workspaces.find((item) => item.id === id);
}

function snapshot() {
  return {
    workspaceId,
    workspaces: workspaces.map((item) => ({ ...item })),
    tabs: [...tabs.values()].map(({ view, ...tab }) => ({ ...tab })),
  };
}

function publish() {
  if (browser && !browser.isDestroyed() && !browser.webContents.isDestroyed()) browser.webContents.send('branch:state', snapshot());
}

function select(tab) {
  if (!tab || tab.closed || tab.workspaceId !== workspaceId || workspace().activeId === tab.id) return;
  workspace().activeId = tab.id;
  publish();
}

function closeTab(tab) {
  if (!tab || tab.closed) return;
  tab.closed = true;
  viewport.removeChildView(tab.view);
  tab.view.webContents.close();
  tab.view = null;
  const ws = workspace(tab.workspaceId);
  if (ws.activeId === tab.id) {
    const parent = tabs.get(tab.openerId);
    ws.activeId = parent && !parent.closed ? parent.id : [...tabs.values()].reverse().find((item) => item.workspaceId === ws.id && !item.closed)?.id ?? null;
  }
  // Prune closed leaves, but keep the chain back from every open tab.
  const retained = new Set();
  for (const live of tabs.values()) {
    if (live.closed) continue;
    for (let node = live; node && !retained.has(node.id); node = tabs.get(node.openerId)) retained.add(node.id);
  }
  for (const id of tabs.keys()) if (!retained.has(id)) tabs.delete(id);
  publish();
}

function historyState(tab) {
  if (tab.closed || tab.view.webContents.isDestroyed()) return;
  const wc = tab.view.webContents;
  tab.url = urlFor(wc.getURL()) || tab.url;
  tab.back = wc.navigationHistory.canGoBack();
  tab.forward = wc.navigationHistory.canGoForward();
  publish();
}

function navigate(tab, url) {
  tab.url = url;
  tab.error = '';
  tab.view.webContents.loadURL(url).catch((error) => {
    if (!tab.closed && !String(error.message).includes('ERR_ABORTED')) {
      tab.error = 'Could not load this page. Check its address or try reloading.';
      publish();
    }
  });
}

function openTab(url, { opener, activate = true, position, space = opener?.workspaceId || workspaceId } = {}) {
  const siblings = [...tabs.values()].filter((item) => item.workspaceId === space && item.openerId === (opener?.id ?? null));
  const tab = {
    id: `tab-${++serial}`, workspaceId: space, openerId: opener?.id ?? null, openerUrl: opener?.url ?? null,
    url, title: new URL(url).hostname, favicon: '', closed: false, loading: true, error: '', back: false, forward: false,
    x: position?.x ?? (opener ? opener.x + opener.width + 116 : 74 + siblings.length * 38),
    y: position?.y ?? (opener ? opener.y - 76 + siblings.length * 520 : 144 + siblings.length * 48),
    width: position?.width ?? 560,
    height: position?.height ?? 438,
    view: new WebContentsView({ webPreferences: { session: browsing, sandbox: true, contextIsolation: true, nodeIntegration: false } }),
  };
  tabs.set(tab.id, tab);
  tab.view.setVisible(false);
  tab.view.setBackgroundColor('#ffffff');
  tab.view.setBorderRadius(9);
  viewport.addChildView(tab.view, 0);
  if (activate || !workspace(space).activeId) workspace(space).activeId = tab.id;
  const wc = tab.view.webContents;
  wc.on('before-mouse-event', (_event, input) => { if (input.type === 'mouseDown') select(tab); });
  wc.on('will-navigate', (event, url) => { if (!urlFor(url)) event.preventDefault(); });
  wc.on('will-redirect', (event, url) => { if (!urlFor(url)) event.preventDefault(); });
  wc.setWindowOpenHandler(({ url, disposition }) => {
    const next = urlFor(url);
    if (next && disposition !== 'save-to-disk') openTab(next, { opener: tab, activate: disposition !== 'background-tab' });
    return { action: 'deny' };
  });
  wc.on('context-menu', (_event, params) => {
    select(tab);
    const link = urlFor(params.linkURL);
    const image = params.mediaType === 'image' ? urlFor(params.srcURL) : null;
    const template = [];
    if (link) template.push({ label: 'Open link in new tab', click: () => openTab(link, { opener: tab }) });
    if (image && image !== link) template.push({ label: 'Open image in new tab', click: () => openTab(image, { opener: tab }) });
    if (template.length) template.push({ type: 'separator' });
    if (params.isEditable) template.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' });
    else if (params.selectionText) template.push({ role: 'copy' }, { type: 'separator' });
    template.push({ label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() });
    template.push({ label: 'Reload', click: () => wc.reload() });
    Menu.buildFromTemplate(template).popup({ window: browser });
  });
  wc.on('page-title-updated', (_event, title) => { tab.title = title; publish(); });
  wc.on('page-favicon-updated', (_event, icons) => {
    tab.favicon = icons.map((icon) => urlFor(icon)).find(Boolean) || '';
    publish();
  });
  wc.on('did-start-loading', () => { tab.loading = true; publish(); });
  wc.on('did-stop-loading', () => { tab.loading = false; historyState(tab); });
  wc.on('did-navigate', () => historyState(tab));
  wc.on('did-navigate-in-page', (_event, _url, isMainFrame) => { if (isMainFrame) historyState(tab); });
  wc.on('render-process-gone', () => {
    if (!tab.closed) { tab.error = 'This tab stopped responding. Reload to try again.'; tab.loading = false; publish(); }
  });
  registerShortcuts(wc);
  navigate(tab, url);
  publish();
  return tab;
}

function registerShortcuts(wc) {
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.control || input.alt || input.shift) return;
    const shortcut = { l: 'address', t: 'new', w: 'close' }[input.key.toLowerCase()];
    if (shortcut) { event.preventDefault(); browser.webContents.send('branch:shortcut', shortcut); }
  });
}

function isShell(event) {
  return browser && !browser.isDestroyed() && event.sender === browser.webContents &&
    event.senderFrame === browser.webContents.mainFrame && event.senderFrame.url === shellURL;
}

ipcMain.handle('branch:state', (event) => isShell(event) ? snapshot() : null);
ipcMain.handle('branch:action', (event, action) => {
  if (!isShell(event) || !action || typeof action !== 'object') return { ok: false };
  const tab = tabs.get(action.id);
  const live = tab && !tab.closed && tab.workspaceId === workspaceId;
  switch (action.type) {
    case 'open': case 'navigate': {
      const url = urlFor(action.url, true);
      if (!url) return { ok: false, error: 'Enter a valid website address (HTTP or HTTPS).' };
      if (action.type === 'navigate' && live) { navigate(tab, url); publish(); return { ok: true, id: tab.id }; }
      return { ok: true, id: openTab(url).id };
    }
    case 'select': if (live) select(tab); break;
    case 'close': if (live) closeTab(tab); break;
    case 'back': if (live && tab.back) tab.view.webContents.navigationHistory.goBack(); break;
    case 'forward': if (live && tab.forward) tab.view.webContents.navigationHistory.goForward(); break;
    case 'reload': if (live) { navigate(tab, tab.url); if (!tab.error) publish(); } break;
    case 'move':
      if (live && [action.x, action.y].every((n) => Number.isFinite(n) && Math.abs(n) < 1e6)) { tab.x = action.x; tab.y = action.y; publish(); }
      break;
    case 'resize':
      if (live && [action.width, action.height].every(Number.isFinite)) {
        Object.assign(tab, resizeTab(action, 0, 0, 1));
        publish();
      }
      break;
    case 'workspace':
      if (workspace(action.id)) { workspaceId = action.id; publish(); }
      break;
    default: return { ok: false };
  }
  return { ok: true };
});

function intRect(rect) {
  if (!rect || !['x', 'y', 'width', 'height'].every((key) => Number.isFinite(rect[key]) && Math.abs(rect[key]) <= 1e5)) return null;
  const result = Object.fromEntries(['x', 'y', 'width', 'height'].map((key) => [key, Math.round(rect[key])]));
  return result.width > 0 && result.height > 0 ? result : null;
}

// The frame has its own pointer capture but the canvas owns the camera and gestures.
ipcMain.on('branch:frame-input', (event, input) => {
  if (event.sender !== selectedFrame?.webContents || event.senderFrame !== event.sender.mainFrame) return;
  if (input.type === 'zoom') {
    const bounds = selectedFrame.getBounds();
    input.x += bounds.x;
    input.y += bounds.y;
  }
  browser.webContents.send('branch:frame-input', input);
});

ipcMain.on('branch:layout', (event, layout) => {
  if (!isShell(event) || !layout || layout.workspaceId !== workspaceId || !Array.isArray(layout.views)) return;
  const rect = intRect(layout.viewport);
  if (!rect) return;
  viewport.setBounds(rect);
  const visible = new Set();
  for (const item of layout.views) {
    const tab = tabs.get(item?.id);
    const bounds = intRect(item?.bounds);
    if (!tab || tab.closed || tab.workspaceId !== workspaceId || !bounds || typeof item.zoom !== 'number' || item.zoom < 0.4 || item.zoom > 2) continue;
    if (bounds.x >= rect.width || bounds.y >= rect.height || bounds.x + bounds.width <= 0 || bounds.y + bounds.height <= 0) continue;
    visible.add(tab.id);
    tab.view.setBounds(bounds);
    if (Math.abs(tab.view.webContents.getZoomFactor() - item.zoom) > 0.002) tab.view.webContents.setZoomFactor(item.zoom);
    tab.view.setVisible(true);
  }
  for (const tab of tabs.values()) if (tab.view && !visible.has(tab.id)) tab.view.setVisible(false);
  // Shell CSS cannot stack a header above native pages. Keep one opaque card
  // frame above the other pages, with the selected live page directly on top.
  const active = tabs.get(workspace().activeId);
  const bounds = active && layout.selected?.id === active.id && intRect(layout.selected.bounds);
  if (bounds) {
    selectedFrame.setBounds(bounds);
    const { id, title, favicon, openerUrl, loading, error } = active;
    selectedFrame.webContents.send('branch:state', { id, title, favicon, openerUrl, loading, error, rose: workspace().color === 'rose' });
  }
  selectedFrame.setVisible(!!bounds);
  if (active && viewport.children.at(-1) !== active.view) {
    viewport.addChildView(selectedFrame);
    viewport.addChildView(active.view);
  }
});

async function start() {
  Menu.setApplicationMenu(null);
  browsing = session.fromPartition(smoke ? 'test-pages' : 'persist:branch-pages');
  browsing.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  browsing.setPermissionCheckHandler(() => false);
  browsing.on('will-download', (event) => event.preventDefault());
  browser = new BrowserWindow({
    width: 1400, height: 900, minWidth: 700, minHeight: 500, show: false, title: 'Branch — Canvas browser', backgroundColor: '#e5f3ed',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  // The container clips native pages independently of the HTML UI around the board.
  viewport = new View();
  viewport.setBackgroundColor('#00000000');
  viewport.setBorderRadius(1);
  browser.contentView.addChildView(viewport);
  selectedFrame = new WebContentsView({ webPreferences: {
    preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false,
  } });
  selectedFrame.setVisible(false);
  selectedFrame.setBorderRadius(9);
  viewport.addChildView(selectedFrame);
  selectedFrame.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  selectedFrame.webContents.on('will-navigate', (event) => event.preventDefault());
  registerShortcuts(selectedFrame.webContents);
  browser.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  browser.webContents.on('will-navigate', (event) => event.preventDefault());
  registerShortcuts(browser.webContents);
  browser.on('closed', () => {
    if (!selectedFrame.webContents.isDestroyed()) selectedFrame.webContents.close();
    for (const tab of tabs.values()) if (tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.close();
  });
  await selectedFrame.webContents.loadFile(path.join(__dirname, 'src', 'frame.html'));
  await browser.loadFile(shellFile);
  browser.show();
  if (smoke) await require('./test/desktop.cjs')({ browser, tabs, snapshot, workspace, viewport, selectedFrame });
}

app.whenReady().then(start).then(() => { if (smoke) app.quit(); }).catch((error) => { console.error(error); app.exit(1); });
app.on('window-all-closed', () => app.quit());
