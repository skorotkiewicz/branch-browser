const { app, BrowserWindow, View, WebContentsView, Menu, ipcMain, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { resizeTab } = require('./src/geometry.mjs');
const { urlFor, validCamera, defaultCamera, MAX_NAME, encodeSession, readSession, writeSession } = require('./session.cjs');

const { isWorkspaceTheme } = require('./src/workspace-themes.mjs');

const smoke = process.argv.includes('--smoke-test');
const smokeRestore = process.argv.includes('--smoke-restore');
const shellFile = path.join(__dirname, 'src', 'index.html');
const shellURL = pathToFileURL(shellFile).href;
const tabs = new Map();
const defaultWorkspaces = [
  { id: 'research', name: 'Research', color: 'mint' },
  { id: 'scratch', name: 'Scratch', color: 'rose' },
];
let workspaces = defaultWorkspaces.map((ws) => ({ ...ws, activeId: null, camera: defaultCamera() }));
let workspaceId = 'research';
let browser, viewport, browsing, selectedFrame;
let serial = 0;

let sessionFile, pendingSession, savingEnabled = false, saveTimer, sessionRestored = false;

if (smoke || smokeRestore) {
  const { mkdtempSync, copyFileSync, rmSync } = require('node:fs');
  const profile = mkdtempSync(path.join(require('node:os').tmpdir(), 'branch-test-'));
  if (smokeRestore) copyFileSync(process.env.BRANCH_TEST_SESSION, path.join(profile, 'branch-session.json'));
  app.setPath('userData', profile);
  process.on('exit', () => rmSync(profile, { recursive: true, force: true }));
}

function flushSession() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    writeSession(sessionFile, encodeSession(workspaceId, workspaces, tabs.values()));
  } catch (error) { console.error('Could not save Branch session:', error.message); }
}

function queueSave() {
  if (!savingEnabled) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSession, 250);
}

function startNewSession() {
  pendingSession = null;
  savingEnabled = true;
}

function restoreSession() {
  if (!pendingSession) return false;
  const saved = pendingSession;
  startNewSession();
  sessionRestored = true;
  workspaces = saved.workspaces;
  workspaceId = saved.workspaceId;
  for (const record of saved.tabs) {
    const tab = { ...record, view: null, favicon: '', loading: !record.closed, error: '', back: false, forward: false };
    serial = Math.max(serial, Number(tab.id.slice(4)));
    tabs.set(tab.id, tab);
    if (!tab.closed) attachPage(tab);
  }
  publish();
  return true;
}

function workspace(id = workspaceId) {
  return workspaces.find((item) => item.id === id);
}

function snapshot() {
  return {
    workspaceId,
    canRestore: !!pendingSession,
    sessionRestored,
    workspaces: workspaces.map((item) => ({ ...item })),
    tabs: [...tabs.values()].map(({ view, ...tab }) => ({ ...tab })),
  };
}

function publish() {
  queueSave();
  if (!browser || browser.isDestroyed() || browser.webContents.isDestroyed()) return;
  browser.webContents.send('branch:state', snapshot());
  const active = tabs.get(workspace().activeId);
  if (active && !selectedFrame.webContents.isDestroyed()) {
    const { id, title, favicon, openerUrl, loading, error } = active;
    selectedFrame.webContents.send('branch:state', { id, title, favicon, openerUrl, loading, error, color: workspace().color });
  }
}

function select(tab) {
  if (!tab || tab.closed || tab.workspaceId !== workspaceId || workspace().activeId === tab.id) return;
  workspace().activeId = tab.id;
  publish();
}

function closePage(tab) {
  tab.closed = true;
  if (!tab.view) return;
  viewport.removeChildView(tab.view);
  tab.view.webContents.close();
  tab.view = null;
}

function closeTab(tab) {
  if (!tab || tab.closed) return;
  closePage(tab);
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
  startNewSession();
  const siblings = [...tabs.values()].filter((item) => item.workspaceId === space && item.openerId === (opener?.id ?? null));
  const tab = {
    id: `tab-${++serial}`, workspaceId: space, openerId: opener?.id ?? null, openerUrl: opener?.url ?? null,
    url, title: new URL(url).hostname, favicon: '', closed: false, loading: true, error: '', back: false, forward: false,
    x: position?.x ?? (opener ? opener.x + opener.width + 116 : 74 + siblings.length * 38),
    y: position?.y ?? (opener ? opener.y - 76 + siblings.length * 520 : 144 + siblings.length * 48),
    width: position?.width ?? 560,
    height: position?.height ?? 438,
    view: null,
  };
  tabs.set(tab.id, tab);
  if (activate || !workspace(space).activeId) workspace(space).activeId = tab.id;
  attachPage(tab);
  publish();
  return tab;
}

function attachPage(tab) {
  tab.view = new WebContentsView({ webPreferences: { session: browsing, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  tab.view.setVisible(false);
  tab.view.setBackgroundColor('#ffffff');
  viewport.addChildView(tab.view, 0);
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
  navigate(tab, tab.url);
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
    case 'create-workspace': {
      const name = typeof action.name === 'string' ? action.name.trim() : '';
      if (!name || name.length > MAX_NAME) return { ok: false, error: `Enter a workspace name (1–${MAX_NAME} characters).` };
      const color = action.color;
      if (!isWorkspaceTheme(color)) return { ok: false, error: 'Choose a workspace color.' };
      startNewSession();
      let i = workspaces.length + 1;
      while (workspace(`space-${i}`)) i++;
      const id = `space-${i}`;
      workspaces.push({ id, name, color, activeId: null, camera: defaultCamera() });
      workspaceId = id;
      publish();
      return { ok: true, id };
    }
    case 'recolor-workspace': {
      if (pendingSession) return { ok: false, error: 'Restore your last session before changing workspace colors.' };
      const ws = workspaces.find((item) => item.id === action.id);
      if (!ws || !isWorkspaceTheme(action.color)) return { ok: false, error: 'Choose a valid workspace color.' };
      if (ws.color !== action.color) {
        startNewSession();
        ws.color = action.color;
        publish();
      }
      break;
    }
    case 'remove-workspace': {
      if (pendingSession) return { ok: false, error: 'Restore your last session before removing a workspace.' };
      if (workspaces.length <= 1) return { ok: false, error: 'Keep at least one workspace.' };
      const index = workspaces.findIndex((ws) => ws.id === action.id);
      if (index < 0) return { ok: false, error: 'This workspace no longer exists.' };
      startNewSession();
      workspaces.splice(index, 1);
      if (workspaceId === action.id) workspaceId = workspaces[Math.min(index, workspaces.length - 1)].id;
      for (const [id, tab] of tabs) if (tab.workspaceId === action.id) {
        tabs.delete(id);
        closePage(tab);
      }
      publish();
      break;
    }
    case 'restore-session': return { ok: restoreSession() };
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

ipcMain.on('branch:camera', (event, update) => {
  if (!isShell(event) || !update || update.restored !== sessionRestored) return;
  const ws = workspace(update.id);
  const camera = validCamera(update.camera);
  if (!ws || !camera) return;
  ws.camera = camera;
  queueSave();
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
  if (bounds) selectedFrame.setBounds(bounds);
  selectedFrame.setVisible(!!bounds);
  if (active && viewport.children.at(-1) !== active.view) {
    viewport.addChildView(selectedFrame);
    viewport.addChildView(active.view);
  }
});

async function start() {
  Menu.setApplicationMenu(null);
  sessionFile = path.join(app.getPath('userData'), 'branch-session.json');
  pendingSession = readSession(sessionFile);
  if (pendingSession && !pendingSession.tabs.length && pendingSession.workspaces.length === defaultWorkspaces.length &&
      pendingSession.workspaces.every((ws, i) => ws.id === defaultWorkspaces[i].id && ws.color === defaultWorkspaces[i].color)) {
    pendingSession = null;
  }
  browsing = session.fromPartition(smoke || smokeRestore ? 'test-pages' : 'persist:branch-pages');
  browsing.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  browsing.setPermissionCheckHandler(() => false);
  browsing.on('will-download', (event) => event.preventDefault());
  const shellPreferences = { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false };
  browser = new BrowserWindow({
    width: 1400, height: 900, minWidth: 700, minHeight: 500, show: false, title: 'Branch — Canvas browser', backgroundColor: '#e5f3ed',
    webPreferences: shellPreferences,
  });
  // The container clips native pages independently of the HTML UI around the board.
  viewport = new View();
  viewport.setBackgroundColor('#00000000');
  viewport.setBorderRadius(1);
  browser.contentView.addChildView(viewport);
  selectedFrame = new WebContentsView({ webPreferences: shellPreferences });
  selectedFrame.setVisible(false);
  selectedFrame.setBorderRadius(9);
  viewport.addChildView(selectedFrame);
  for (const wc of [browser.webContents, selectedFrame.webContents]) {
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (event) => event.preventDefault());
    registerShortcuts(wc);
  }
  browser.on('close', flushSession);
  browser.on('closed', () => {
    if (!selectedFrame.webContents.isDestroyed()) selectedFrame.webContents.close();
    for (const tab of tabs.values()) if (tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.close();
  });
  await selectedFrame.webContents.loadFile(path.join(__dirname, 'src', 'frame.html'));
  await browser.loadFile(shellFile);
  browser.show();
  if (smoke) await require('./test/desktop.cjs')({ browser, tabs, snapshot, workspace, viewport, selectedFrame, sessionFile });
  if (smokeRestore) await require('./test/restore.cjs')({ browser, tabs, snapshot, sessionFile });
}

app.whenReady().then(start).then(() => { if (smoke || smokeRestore) app.quit(); }).catch((error) => { console.error(error); app.exit(1); });
app.on('before-quit', flushSession);
app.on('window-all-closed', () => app.quit());
