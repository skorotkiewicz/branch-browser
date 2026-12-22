export function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}
export function button(className, title, text) {
  const el = make('button', className, text);
  el.type = 'button'; el.title = title; el.setAttribute('aria-label', title);
  return el;
}
export function iconFor(tab) {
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
export function createCard(id, input) {
  const root = make('article', 'card'); root.dataset.id = id;
  const header = make('div', 'card-header'); header.dataset.drag = id;
  const badge = make('span'), title = make('span', 'card-title'), close = button('', 'Close tab', '×');
  close.onclick = () => input({ type: 'close', id });
  header.append(badge, title, close);
  const body = make('div', 'card-body');
  const grip = button('resize-grip', 'Resize tab (drag or use arrow keys)');
  grip.dataset.resize = id;
  grip.addEventListener('keydown', (event) => {
    const offsets = { ArrowLeft: [-30, 0], ArrowRight: [30, 0], ArrowUp: [0, -30], ArrowDown: [0, 30] };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    input({ type: 'nudge', id, offset });
  });
  root.append(header, body, grip);
  return { root, badge, title, body, close, grip };
}

export function renderCard(node, tab) {
  node.root.classList.toggle('closed', Boolean(tab.closed));
  node.title.textContent = tab.title;
  node.title.title = tab.openerUrl ? `${tab.title}\nOpened from ${tab.openerUrl}` : tab.title;
  node.close.hidden = node.grip.hidden = tab.closed;
  const message = tab.closed ? 'Closed source tab' : tab.error || (tab.loading ? 'Loading page…' : '');
  if (node.body.textContent !== message) node.body.textContent = message;
  const version = `${tab.title}|${tab.favicon}`;
  if (node.badge.dataset.version !== version) { node.badge.replaceChildren(iconFor(tab)); node.badge.dataset.version = version; }
}

// Capture in the view where the gesture began. The selected frame can move
// under the pointer, so measure drag distances in screen coordinates.
export function bindCanvasInput(surface, input) {
  let drag;
  surface.addEventListener('pointerdown', (event) => {
    const grip = event.target.closest('[data-resize]');
    if (event.button !== 0 || (event.target.closest('button') && !grip) || drag) return;
    const id = grip?.dataset.resize ?? event.target.closest('[data-drag]')?.dataset.drag;
    if (!id && event.target.id !== 'board') return;
    const screen = event.screenX !== 0 || event.screenY !== 0;
    drag = { pointer: event.pointerId, screen, x: screen ? event.screenX : event.clientX, y: screen ? event.screenY : event.clientY };
    surface.setPointerCapture(event.pointerId);
    surface.classList.add(grip ? 'resizing' : 'dragging');
    input({ type: 'start', id, resize: !!grip });
  });
  surface.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.pointer) return;
    const x = drag.screen ? event.screenX : event.clientX;
    const y = drag.screen ? event.screenY : event.clientY;
    input({ type: 'move', dx: x - drag.x, dy: y - drag.y });
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) surface.addEventListener(name, (event) => {
    if (event.pointerId !== drag?.pointer) return;
    drag = null;
    surface.classList.remove('dragging', 'resizing');
    input({ type: 'finish' });
  });
  surface.addEventListener('wheel', (event) => {
    event.preventDefault();
    const r = surface.getBoundingClientRect();
    input({ type: 'zoom', delta: event.deltaY, x: event.clientX - r.x, y: event.clientY - r.y });
  }, { passive: false });
}
