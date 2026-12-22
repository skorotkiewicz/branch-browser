import { make, button, iconFor, createCard, renderCard, bindCanvasInput } from './card.js';
import { HEADER, RESIZE_GRIP, DEFAULT_TAB_SIZE, dropPosition, clamp, resizeTab, screenBox, zoomAt, edgePath, fitCamera } from './geometry.mjs';
import { workspaceThemes } from './workspace-themes.mjs';

const $ = (id) => document.getElementById(id);
const board = $('board'), cards = $('cards'), address = $('address'), workspaceDialog = $('workspace-dialog'), removeDialog = $('remove-workspace-dialog');
cards.style.setProperty('--resize-grip', `${RESIZE_GRIP}px`);
const api = window.branch;
const cameras = new Map(), nodes = new Map();
const svg = 'http://www.w3.org/2000/svg';
let state = { tabs: [], workspaces: [], workspaceId: '' };
let draft = false, focusMode = false, gesture = null, frame = 0, editingTab, locateNext = null, addressError = '';

const currentTabs = () => state.tabs.filter((t) => t.workspaceId === state.workspaceId);
const activeTab = () => state.tabs.find((t) => t.id === state.workspaces.find((w) => w.id === state.workspaceId)?.activeId && !t.closed);
function camera() {
  if (!cameras.has(state.workspaceId)) cameras.set(state.workspaceId, state.workspaces.find((w) => w.id === state.workspaceId)?.camera ?? { x: 0, y: 0, zoom: 1 });
  return cameras.get(state.workspaceId);
}
function changeCamera(next) {
  cameras.set(state.workspaceId, next);
  api.camera({ id: state.workspaceId, camera: next, restored: state.sessionRestored });
  schedule();
}
const action = (type, id, fields) => api.action({ type, id, ...fields });
const dropPreview = make('div', 'drop-preview', 'Drop to open tab');
dropPreview.hidden = true;
board.append(dropPreview);
function dropTarget(event) {
  if (focusMode || gesture || workspaceDialog.open || removeDialog.open || event.target.closest('.card, button')) return null;
  if (!event.dataTransfer.types.some((type) => type === 'text/uri-list' || type === 'text/plain')) return null;
  const rect = board.getBoundingClientRect();
  return dropPosition(event.clientX - rect.x, event.clientY - rect.y, rect, camera());
}
board.addEventListener('dragover', (event) => {
  const position = dropTarget(event);
  dropPreview.hidden = !position;
  if (!position) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  const box = screenBox({ ...position, ...DEFAULT_TAB_SIZE }, camera());
  dropPreview.style.transform = `translate(${box.x}px, ${box.y}px)`;
  dropPreview.style.width = `${box.width}px`;
  dropPreview.style.height = `${box.height}px`;
});
board.addEventListener('dragleave', (event) => {
  if (!board.contains(event.relatedTarget)) dropPreview.hidden = true;
});
board.addEventListener('drop', async (event) => {
  event.preventDefault();
  dropPreview.hidden = true;
  const position = dropTarget(event);
  if (!position) return;
  const data = event.dataTransfer;
  const uri = data.getData('text/uri-list').split(/\r?\n/).map((line) => line.trim()).find((line) => line && !line.startsWith('#'));
  const url = uri || data.getData('text/plain').trim();
  const token = data.getData('application/x-branch-drag');
  const result = await action('drop', undefined, { ...position, url, token, workspaceId: state.workspaceId });
  if (!result.ok) return;
  draft = false; addressError = ''; address.blur();
  updateToolbar();
});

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
  const list = $('space-list');
  const buttons = new Map(Array.from(list.children, (item) => [item.dataset.id, item]));
  for (const w of state.workspaces) {
    let el = buttons.get(w.id);
    buttons.delete(w.id);
    if (!el) {
      el = button('space', `Switch to ${w.name}`);
      el.dataset.id = w.id;
      el.append(make('i'), document.createTextNode(w.name));
      el.onclick = () => { if (state.workspaceId !== w.id) void action('workspace', w.id); };
      list.append(el);
    }
    el.dataset.theme = w.color;
    const active = w.id === state.workspaceId;
    if (active && el.getAttribute('aria-pressed') !== 'true') el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    el.setAttribute('aria-pressed', String(active));
  }
  for (const [id, el] of buttons) { el.remove(); cameras.delete(id); }
  const remove = $('remove-workspace');
  remove.disabled = state.workspaces.length <= 1 || state.canRestore;
  remove.title = state.canRestore ? 'Restore your last session before removing a workspace' : state.workspaces.length <= 1 ? 'Keep at least one workspace' : 'Remove current workspace';
  const edit = $('edit-workspace-color');
  edit.disabled = !state.workspaceId || state.canRestore;
  edit.title = state.canRestore ? 'Restore your last session before changing workspace colors' : 'Change workspace color';
  document.body.dataset.theme = state.workspaces.find((w) => w.id === state.workspaceId)?.color ?? 'mint';
}
function cardNode(tab) {
  let node = nodes.get(tab.id);
  if (node) return node;
  node = createCard(tab.id, handleInput);
  cards.append(node.root);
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
    renderCard(node, tab);
    node.root.style.transform = `translate(${box.x}px, ${box.y}px)`;
    node.root.style.width = `${box.width}px`;
    node.root.style.height = `${box.height}px`;
    if (parent) {
      const p = document.createElementNS(svg, 'path');
      p.setAttribute('class', `edge${tab.closed || tabs.find((t) => t.id === tab.openerId)?.closed ? ' ghost' : ''}`);
      p.setAttribute('d', edgePath(parent, box));
      p.dataset.opener = tab.openerId;
      p.dataset.child = tab.id;
      paths.push(p);
    }
    if (!tab.closed) views.push({ id: tab.id, frame: box, zoom: c.zoom, bounds: { x: box.x + 1, y: box.y + HEADER + 1, width: box.width - 2, height: box.height - HEADER - RESIZE_GRIP - 2 } });
  }
  if (focusMode && active && !active.error) views.push({ id: active.id, zoom: 1, bounds: { x: 10, y: 10, width: root.width - 20, height: root.height - 20 } });
  $('connections').replaceChildren(...paths);
  $('empty').hidden = tabs.some((tab) => !tab.closed);
  $('restore-session').hidden = !state.canRestore;
  $('zoom-level').textContent = `${Math.round(c.zoom * 100)}%`;
  for (const id of ['zoom-out', 'zoom-in', 'zoom-level', 'fit']) $(id).disabled = focusMode;
  const modalOpen = workspaceDialog.open || removeDialog.open;
  api.layout({ workspaceId: state.workspaceId, viewport: { x: root.x, y: root.y, width: root.width, height: root.height }, views: modalOpen ? [] : views });
}
function schedule() { if (!frame) frame = requestAnimationFrame(paint); }
function setState(next) {
  if (!next) return;
  const previous = state.workspaceId;
  const restoring = next.sessionRestored && !state.sessionRestored;
  state = next;
  if (restoring) cameras.clear();
  if (restoring || previous !== state.workspaceId) { draft = false; focusMode = false; addressError = ''; address.blur(); }
  const active = activeTab();
  if (!active) focusMode = false;
  if (locateNext && next.tabs.some((t) => t.id === locateNext)) {
    locate(next.tabs.find((t) => t.id === locateNext), false);
    locateNext = null;
  }
  syncWorkspaces(); syncRail(currentTabs(), active); updateToolbar(); schedule();
}

function handleInput(input) {
  const { type, id } = input;
  if (type === 'move') return moveGesture(input.dx, input.dy);
  if (type === 'finish') return finish();
  if (focusMode || gesture) return;
  if (type === 'zoom') return zoom(Math.exp(-input.delta * .002), input.x, input.y);
  if (type === 'close') return void action('close', id);
  const tab = currentTabs().find((t) => t.id === id && !t.closed);
  if (type === 'nudge' && tab) {
    const size = resizeTab(tab, ...input.offset, 1);
    Object.assign(tab, size);
    void action('select', id);
    void action('resize', id, size);
    schedule();
    return;
  }
  if (type !== 'start' || (id && !tab)) return;
  const c = camera();
  const kind = tab ? input.resize ? 'resize' : 'card' : 'pan';
  gesture = { kind, id,
    fromX: tab?.x ?? c.x, fromY: tab?.y ?? c.y, x: tab?.x ?? c.x, y: tab?.y ?? c.y, zoom: c.zoom };
  if (kind === 'resize') gesture.size = gesture.initialSize = { width: tab.width, height: tab.height };
  if (tab) choose(tab);
}
function moveGesture(dx, dy) {
  if (!gesture) return;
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
}
function finish() {
  if (!gesture) return;
  const previous = gesture;
  gesture = null;
  if (previous.kind !== 'pan') {
    const tab = state.tabs.find((t) => t.id === previous.id && !t.closed);
    const resize = previous.kind === 'resize';
    const fields = resize ? previous.size : { x: previous.x, y: previous.y };
    if (tab) Object.assign(tab, fields);
    void action(resize ? 'resize' : 'move', previous.id, fields);
  }
  schedule();
}
function zoom(multiplier, x = board.clientWidth / 2, y = board.clientHeight / 2) {
  if (focusMode || gesture) return;
  const c = camera();
  changeCamera(zoomAt(c, multiplier === 0 ? 1 : clamp(c.zoom * multiplier, .45, 1.65), x, y));
}
bindCanvasInput(board, handleInput);
api.onFrameInput(handleInput);
$('zoom-in').onclick = () => zoom(1.15);
$('zoom-out').onclick = () => zoom(1 / 1.15);
$('zoom-level').onclick = () => zoom(0);
$('fit').onclick = () => changeCamera(fitCamera(currentTabs(), board.clientWidth, board.clientHeight));
$('focus-tab').onclick = () => { focusMode = !focusMode; updateToolbar(); schedule(); };
$('new-tab').onclick = $('empty-new').onclick = newTab;
$('restore-session').onclick = () => void action('restore-session');
const colorOptions = workspaceDialog.querySelector('.color-options');
for (const { id, label } of workspaceThemes) {
  const option = make('label', 'color-option');
  option.dataset.theme = id;
  const radio = make('input');
  radio.type = 'radio';
  radio.name = 'color';
  radio.value = id;
  radio.required = true;
  const swatch = make('span', 'color-swatch');
  swatch.setAttribute('aria-hidden', 'true');
  option.append(radio, swatch, document.createTextNode(label));
  colorOptions.append(option);
}
function showWorkspaceDialog(ws) {
  $('workspace-form').reset();
  $('workspace-error').hidden = true;
  const editing = Boolean(ws);
  workspaceDialog.dataset.workspaceId = ws?.id ?? '';
  $('workspace-heading').textContent = editing ? 'Change workspace color' : 'New workspace';
  $('workspace-description').textContent = editing ? `Choose a color for “${ws.name}”.` : 'Give this space a name. It starts with no tabs.';
  $('workspace-name-field').hidden = editing;
  $('workspace-name').disabled = editing;
  $('create-workspace').textContent = editing ? 'Save color' : 'Create workspace';
  const defaultColor = workspaceThemes[state.workspaces.length % workspaceThemes.length].id;
  const radio = [...colorOptions.querySelectorAll('input')].find((input) => input.value === (ws?.color ?? defaultColor));
  radio.checked = true;
  workspaceDialog.showModal();
  (editing ? radio : $('workspace-name')).focus();
  schedule();
}
$('new-workspace').onclick = () => showWorkspaceDialog();
$('edit-workspace-color').onclick = () => {
  const ws = state.workspaces.find((item) => item.id === state.workspaceId);
  if (ws) showWorkspaceDialog(ws);
};
$('cancel-workspace').onclick = () => workspaceDialog.close();
workspaceDialog.addEventListener('close', schedule);
$('workspace-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = workspaceDialog.dataset.workspaceId;
  const color = new FormData(event.currentTarget).get('color');
  const result = await action(id ? 'recolor-workspace' : 'create-workspace', id, { name: $('workspace-name').value, color });
  if (result.ok) workspaceDialog.close();
  else {
    $('workspace-error').textContent = result.error;
    $('workspace-error').hidden = false;
  }
});
$('remove-workspace').onclick = () => {
  const ws = state.workspaces.find((item) => item.id === state.workspaceId);
  if (!ws) return;
  const count = currentTabs().filter((tab) => !tab.closed).length;
  removeDialog.dataset.workspaceId = ws.id;
  $('remove-workspace-detail').textContent = count
    ? `Remove “${ws.name}” and close its ${count} ${count === 1 ? 'tab' : 'tabs'}? This cannot be undone.`
    : `Remove “${ws.name}”? This cannot be undone.`;
  $('remove-workspace-error').hidden = true;
  removeDialog.showModal();
  schedule();
};
$('cancel-remove-workspace').onclick = () => removeDialog.close();
removeDialog.addEventListener('close', schedule);
$('remove-workspace-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const result = await action('remove-workspace', removeDialog.dataset.workspaceId);
  if (result.ok) removeDialog.close();
  else {
    $('remove-workspace-error').textContent = result.error;
    $('remove-workspace-error').hidden = false;
  }
});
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
