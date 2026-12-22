export const DEFAULT_TAB_SIZE = { width: 560, height: 438 };
export const HEADER = 28;
export const RESIZE_GRIP = 16;
export const TAB_SIZE_LIMITS = { minWidth: 260, minHeight: 180, maxWidth: 2400, maxHeight: 1800 };
export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
export function resizeTab(tab, dx, dy, zoom) {
  const { minWidth, minHeight, maxWidth, maxHeight } = TAB_SIZE_LIMITS;
  return {
    width: clamp(Math.round(tab.width + dx / zoom), minWidth, maxWidth),
    height: clamp(Math.round(tab.height + dy / zoom), minHeight, maxHeight),
  };
}

// Use the same pixel-aligned edges for the native page, HTML frame and SVG arrows.
export const screenBox = (tab, camera) => ({
  x: Math.round(tab.x * camera.zoom + camera.x),
  y: Math.round(tab.y * camera.zoom + camera.y),
  width: Math.round(tab.width * camera.zoom),
  height: HEADER + Math.round(tab.height * camera.zoom) + (tab.closed ? 0 : RESIZE_GRIP),
});
// Anchor the new title bar at the drop point. Keep enough of it on the board
// to grab again, even near the bottom-right corner at high zoom.
export function dropPosition(x, y, board, camera) {
  return {
    x: (clamp(x, 0, board.width - 120) - camera.x) / camera.zoom,
    y: (clamp(y - HEADER / 2, 0, board.height - HEADER - 32) - camera.y) / camera.zoom,
  };
}

export const zoomAt = (camera, zoom, x, y) => ({
  x: x - (x - camera.x) * zoom / camera.zoom,
  y: y - (y - camera.y) * zoom / camera.zoom,
  zoom,
});

export function edgePath(a, b) {
  const ax = a.x + a.width / 2, ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2, by = b.y + b.height / 2;
  const dx = bx - ax, dy = by - ay;
  if (Math.abs(dx) / (a.width + b.width) >= Math.abs(dy) / (a.height + b.height)) {
    const side = dx >= 0 ? 1 : -1;
    const x = ax + side * a.width / 2, end = bx - side * b.width / 2;
    const bend = clamp(Math.abs(end - x) * .5, 28, 180) * side;
    return `M ${x} ${ay} C ${x + bend} ${ay}, ${end - bend} ${by}, ${end} ${by}`;
  }
  const side = dy >= 0 ? 1 : -1;
  const y = side > 0 ? a.y + a.height : a.y;
  const end = side > 0 ? b.y : b.y + b.height;
  const bend = clamp(Math.abs(end - y) * .5, 28, 180) * side;
  return `M ${ax} ${y} C ${ax} ${y + bend}, ${bx} ${end - bend}, ${bx} ${end}`;
}

export function fitCamera(tabs, width, height) {
  if (!tabs.length) return { x: 0, y: 0, zoom: 1 };
  const left = Math.min(...tabs.map((t) => t.x)), top = Math.min(...tabs.map((t) => t.y));
  const right = Math.max(...tabs.map((t) => t.x + t.width)), bottom = Math.max(...tabs.map((t) => t.y + t.height));
  const trim = HEADER + RESIZE_GRIP;
  const zoom = clamp(Math.min((width - 100) / (right - left), (height - 60 - trim) / (bottom - top)), .45, 1);
  return { x: (width - (right + left) * zoom) / 2, y: (height - trim - (bottom + top) * zoom) / 2, zoom };
}
