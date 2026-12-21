import { HEADER, RESIZE_GRIP, clamp, resizeTab, screenBox, zoomAt, edgePath, fitCamera } from './geometry.mjs';

const $ = (id) => document.getElementById(id);
const board = $('board'), cards = $('cards'), address = $('address');
cards.style.setProperty('--resize-grip', `${RESIZE_GRIP}px`);
const api = window.branch;
const cameras = new Map(), nodes = new Map();
const svg = 'http://www.w3.org/2000/svg';
let state = { tabs: [], workspaces: [], workspaceId: '' };
let draft = false, focusMode = false, gesture = null, frame = 0, editingTab, locateNext = null, addressError = '';

const currentTabs = () => state.tabs.filter((t) => t.workspaceId === state.workspaceId);
const activeTab = () => state.tabs.find((t) => t.id === state.workspaces.find((w) => w.id === state.workspaceId)?.activeId && !t.closed);
function camera() {
  if (!cameras.has(state.workspaceId)) cameras.set(state.workspaceId, { x: 0, y: 0, zoom: 1 });
  return cameras.get(state.workspaceId);
}
function changeCamera(next) { cameras.set(state.workspaceId, next); schedule(); }
const action = (type, id, fields) => api.action({ type, id, ...fields });
function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}
function button(className, title, text) {
  const el = make('button', className, text);
  el.type = 'button'; el.title = title; el.setAttribute('aria-label', title);
  return el;
}
function iconFor(tab) {
  const icon = make('span', 'favicon', tab.title?.[0]?.toUpperCase() || '•');
  icon.setAttribute('aria-hidden', 'true');
  const url = tab.favicon;
  if (url) {
    const image = make('img');
    image.alt = '';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('load', () => icon.replaceChildren(image));
    image.src = url;
  }
  return icon;
}
function locate(tab, always = true) {
  if (!tab || focusMode) return;
  const c = camera(), box = screenBox(tab, c);
  if (!always && box.x >= 12 && box.y >= 12 && box.x + box.width <= board.clientWidth - 12 && box.y + box.height <= board.clientHeight - 12) return;
  changeCamera({ ...c, x: (board.clientWidth - box.width) / 2 - tab.x * c.zoom, y: (board.clientHeight - box.height) / 2 - tab.y * c.zoom });
}
function newTab() {
  draft = true; editingTab = null; addressError = '';
  $('location').classList.add('new');
  address.value = ''; address.placeholder = 'New tab · enter a website address'; address.focus();
  updateToolbar();
}
function updateToolbar() {
  const current = activeTab();
  for (const [id, enabled] of Object.entries({ back: current?.back, forward: current?.forward, reload: current, 'focus-tab': current })) $(id).disabled = !enabled;
  if (!draft && (document.activeElement !== address || editingTab !== current?.id)) {
    address.value = current?.url || '';
    address.placeholder = 'Enter a website address';
  }
  if (!draft) $('location').classList.remove('new');
  $('focus-label').textContent = focusMode ? 'Back to canvas' : 'Focus tab';
  $('focus-tab').title = focusMode ? 'Back to canvas' : 'Focus selected tab';
  const count = currentTabs().filter((tab) => !tab.closed).length;
  $('status').textContent = addressError || `${count} ${count === 1 ? 'tab' : 'tabs'}${focusMode && current ? ` · ${current.title}` : ''}`;
  $('reload').textContent = current?.loading ? '◌' : '↻';
}
function choose(tab, center = false) {
  draft = false; addressError = '';
  address.blur();
  if (center) locate(tab);
  void action('select', tab.id);
  updateToolbar();
}
function syncRail(tabs, active) {
  const rail = $('tab-icons');
  const byId = new Map(Array.from(rail.children, (el) => [el.dataset.id, el]));
  for (const tab of tabs.filter((t) => !t.closed)) {
    let el = byId.get(tab.id);
    if (!el) {
      el = button('tab-icon', tab.title);
      el.dataset.id = tab.id;
      el.onclick = () => choose(state.tabs.find((t) => t.id === el.dataset.id), true);
      rail.append(el);
    }
    byId.delete(tab.id);
    el.title = tab.title;
    el.setAttribute('aria-label', tab.title);
    el.setAttribute('aria-pressed', String(tab.id === active?.id));
    const version = `${tab.title}|${tab.favicon}`;
    if (el.dataset.version !== version) { el.replaceChildren(iconFor(tab)); el.dataset.version = version; }
  }
  for (const remaining of byId.values()) remaining.remove();
}
function syncWorkspaces() {
  const nav = $('spaces');
  if (!nav.children.length) for (const w of state.workspaces) {
    const el = button(`space ${w.color}`, `Switch to ${w.name}`);
    el.dataset.id = w.id;
    el.append(make('i'), document.createTextNode(w.name));
    el.onclick = () => { if (state.workspaceId !== w.id) void action('workspace', w.id); };
    nav.append(el);
  }
  for (const el of nav.children) el.setAttribute('aria-pressed', String(el.dataset.id === state.workspaceId));
  board.classList.toggle('rose', state.workspaces.find((w) => w.id === state.workspaceId)?.color === 'rose');
}
function cardNode(tab) {
  let node = nodes.get(tab.id);
  if (node) return node;
  const root = make('article', 'card'); root.dataset.id = tab.id;
  const header = make('div', 'card-header'); header.dataset.drag = tab.id;
  const badge = make('span'), title = make('span', 'card-title'), close = button('', 'Close tab', '×');
  close.onclick = () => void action('close', tab.id);
  header.append(badge, title, close);
  const body = make('div', 'card-body');
  const grip = button('resize-grip', 'Resize tab (drag or use arrow keys)');
  grip.dataset.resize = tab.id;
  grip.addEventListener('keydown', (event) => {
    const offsets = { ArrowLeft: [-30, 0], ArrowRight: [30, 0], ArrowUp: [0, -30], ArrowDown: [0, 30] };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const current = currentTabs().find((item) => item.id === tab.id && !item.closed);
    if (!current) return;
    const size = resizeTab(current, ...offset, 1);
    Object.assign(current, size);
    void action('select', current.id);
    void action('resize', current.id, size);
    schedule();
  });
  root.append(header, body, grip);
  cards.append(root);
  node = { root, badge, title, body, close, grip };
  nodes.set(tab.id, node);
  return node;
}
function paint() {
  frame = 0;
  const tabs = currentTabs(), c = camera(), active = activeTab();
  const root = board.getBoundingClientRect();
  const views = [], boxes = new Map();
  for (const tab of tabs) {
    const dragging = gesture?.id === tab.id && gesture.kind === 'card';
    const resizing = gesture?.id === tab.id && gesture.kind === 'resize';
    boxes.set(tab.id, screenBox(dragging ? { ...tab, x: gesture.x, y: gesture.y } : resizing ? { ...tab, ...gesture.size } : tab, c));
  }
  const ids = new Set(boxes.keys());
  for (const [id, node] of nodes) if (!ids.has(id)) { node.root.remove(); nodes.delete(id); }
  const paths = [];
  for (const tab of tabs) {
    const box = boxes.get(tab.id), parent = boxes.get(tab.openerId);
    const node = cardNode(tab);
    node.root.hidden = focusMode;
    node.root.style.display = focusMode ? 'none' : '';
    if (focusMode) continue;
    node.root.classList.toggle('selected', active?.id === tab.id);
    node.root.classList.toggle('closed', tab.closed);
    node.root.style.transform = `translate(${Math.round(box.x)}px, ${Math.round(box.y)}px)`;
    node.root.style.width = `${Math.round(box.width)}px`;
    node.root.style.height = `${Math.round(box.height)}px`;
    node.title.textContent = tab.title;
    node.title.title = tab.openerUrl ? `${tab.title}\nOpened from ${tab.openerUrl}` : tab.title;
    node.close.hidden = node.grip.hidden = tab.closed;
    const message = tab.closed ? 'Closed source tab' : tab.error || (tab.loading ? 'Loading page…' : '');
    if (node.body.textContent !== message) node.body.textContent = message;
    const version = `${tab.title}|${tab.favicon}`;
    if (node.badge.dataset.version !== version) { node.badge.replaceChildren(iconFor(tab)); node.badge.dataset.version = version; }
    if (parent) {
      const p = document.createElementNS(svg, 'path');
      p.setAttribute('class', `edge${tab.closed || tabs.find((t) => t.id === tab.openerId)?.closed ? ' ghost' : ''}`);
      p.setAttribute('d', edgePath(parent, box));
      p.dataset.opener = tab.openerId;
      p.dataset.child = tab.id;
      paths.push(p);
    }
    if (!tab.closed && !tab.error) views.push({ id: tab.id, zoom: c.zoom, bounds: { x: box.x + 1, y: box.y + HEADER + 1, width: box.width - 2, height: box.height - HEADER - RESIZE_GRIP - 2 } });
  }
  if (focusMode && active && !active.error) views.push({ id: active.id, zoom: 1, bounds: { x: 10, y: 10, width: root.width - 20, height: root.height - 20 } });
  $('connections').replaceChildren(...paths);
  $('empty').hidden = tabs.some((tab) => !tab.closed);
  $('zoom-level').textContent = `${Math.round(c.zoom * 100)}%`;
  for (const id of ['zoom-out', 'zoom-in', 'zoom-level', 'fit']) $(id).disabled = focusMode;
  api.layout({ workspaceId: state.workspaceId, viewport: { x: root.x, y: root.y, width: root.width, height: root.height }, views });
}
function schedule() { if (!frame) frame = requestAnimationFrame(paint); }
function setState(next) {
  if (!next) return;
  const previous = state.workspaceId;
  state = next;
  if (previous !== state.workspaceId) { draft = false; focusMode = false; addressError = ''; address.blur(); }
  const active = activeTab();
  if (!active) focusMode = false;
  if (locateNext && next.tabs.some((t) => t.id === locateNext)) {
    locate(next.tabs.find((t) => t.id === locateNext), false);
    locateNext = null;
  }
  syncWorkspaces(); syncRail(currentTabs(), active); updateToolbar(); schedule();
}

board.addEventListener('pointerdown', (event) => {
  const grip = event.target.closest('[data-resize]');
  if (event.button !== 0 || (event.target.closest('button') && !grip) || focusMode || gesture) return;
  const id = grip?.dataset.resize ?? event.target.closest('[data-drag]')?.dataset.drag;
  const tab = currentTabs().find((t) => t.id === id && !t.closed);
  const c = camera();
  const kind = tab ? grip ? 'resize' : 'card' : 'pan';
  gesture = { kind, id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
    fromX: tab?.x ?? c.x, fromY: tab?.y ?? c.y, x: tab?.x ?? c.x, y: tab?.y ?? c.y, zoom: c.zoom };
  if (kind === 'resize') gesture.size = gesture.initialSize = { width: tab.width, height: tab.height };
  board.setPointerCapture(event.pointerId);
  board.classList.add(kind === 'resize' ? 'resizing' : 'dragging');
  if (tab) choose(tab);
});
board.addEventListener('pointermove', (event) => {
  if (!gesture || event.pointerId !== gesture.pointer) return;
  const dx = event.clientX - gesture.startX, dy = event.clientY - gesture.startY;
  if (gesture.kind === 'resize') {
    gesture.size = resizeTab(gesture.initialSize, dx, dy, gesture.zoom);
    schedule();
    return;
  }
  const unit = gesture.kind === 'card' ? gesture.zoom : 1;
  gesture.x = gesture.fromX + dx / unit;
  gesture.y = gesture.fromY + dy / unit;
  if (gesture.kind === 'pan') changeCamera({ ...camera(), x: gesture.x, y: gesture.y });
  else schedule();
});
function finish(event) {
  if (!gesture || event.pointerId !== gesture.pointer) return;
  const previous = gesture;
  gesture = null;
  board.classList.remove('dragging', 'resizing');
  if (previous.kind !== 'pan') {
    const tab = state.tabs.find((t) => t.id === previous.id && !t.closed);
    const resize = previous.kind === 'resize';
    const fields = resize ? previous.size : { x: previous.x, y: previous.y };
    if (tab) Object.assign(tab, fields);
    void action(resize ? 'resize' : 'move', previous.id, fields);
  }
  schedule();
}
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) board.addEventListener(name, finish);
function zoom(multiplier, x = board.clientWidth / 2, y = board.clientHeight / 2) {
  if (focusMode || gesture) return;
  const c = camera();
  changeCamera(zoomAt(c, multiplier === 0 ? 1 : clamp(c.zoom * multiplier, .45, 1.65), x, y));
}
board.addEventListener('wheel', (event) => {
  if (focusMode) return;
  event.preventDefault();
  const r = board.getBoundingClientRect();
  zoom(Math.exp(-event.deltaY * .002), event.clientX - r.x, event.clientY - r.y);
}, { passive: false });
$('zoom-in').onclick = () => zoom(1.15);
$('zoom-out').onclick = () => zoom(1 / 1.15);
$('zoom-level').onclick = () => zoom(0);
$('fit').onclick = () => changeCamera(fitCamera(currentTabs(), board.clientWidth, board.clientHeight));
$('focus-tab').onclick = () => { focusMode = !focusMode; updateToolbar(); schedule(); };
$('new-tab').onclick = $('empty-new').onclick = newTab;
async function openAddress(url, create) {
  const result = await action(create ? 'open' : 'navigate', activeTab()?.id, { url });
  if (!result.ok) { addressError = result.error; updateToolbar(); return; }
  draft = false; addressError = ''; address.blur();
  if (create) {
    const tab = state.tabs.find((t) => t.id === result.id);
    if (tab) locate(tab, false); else locateNext = result.id;
  }
  updateToolbar();
}
address.addEventListener('focus', () => { editingTab = activeTab()?.id; });
address.addEventListener('input', () => { if (addressError) { addressError = ''; updateToolbar(); } });
address.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { draft = false; addressError = ''; address.blur(); updateToolbar(); }
});
$('location').addEventListener('submit', (event) => { event.preventDefault(); void openAddress(address.value, draft || !activeTab()); });
for (const id of ['back', 'forward', 'reload']) $(id).onclick = () => void action(id, activeTab()?.id);
api.onShortcut((name) => {
  if (name === 'new') newTab();
  if (name === 'close') void action('close', activeTab()?.id);
  if (name === 'address') { address.focus(); address.select(); }
});
api.onState(setState);
api.state().then(setState);
new ResizeObserver(schedule).observe(board);
