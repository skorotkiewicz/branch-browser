export const HEADER = 28;
export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
export const screenBox = (tab, camera) => ({
  x: tab.x * camera.zoom + camera.x,
  y: tab.y * camera.zoom + camera.y,
  width: tab.width * camera.zoom,
  height: HEADER + tab.height * camera.zoom,
});
export const zoomAt = (camera, zoom, x, y) => ({
  x: x - (x - camera.x) * zoom / camera.zoom,
  y: y - (y - camera.y) * zoom / camera.zoom,
  zoom,
});

export function edgePath(a, b) {
  const ax = a.x + a.width / 2, ay = a.y + (a.height + HEADER) / 2;
  const bx = b.x + b.width / 2, by = b.y + (b.height + HEADER) / 2;
  const dx = bx - ax, dy = by - ay;
  if (Math.abs(dx) / (a.width + b.width) >= Math.abs(dy) / (a.height + b.height)) {
    const side = dx >= 0 ? 1 : -1;
    const x = ax + side * (a.width / 2 + 2), end = bx - side * (b.width / 2 + 4);
    const bend = clamp(Math.abs(end - x) * .5, 28, 180) * side;
    return `M ${x} ${ay} C ${x + bend} ${ay}, ${end - bend} ${by}, ${end} ${by}`;
  }
  const side = dy >= 0 ? 1 : -1;
  const y = side > 0 ? a.y + a.height + 2 : a.y - 2;
  const end = side > 0 ? b.y - 4 : b.y + b.height + 4;
  const bend = clamp(Math.abs(end - y) * .5, 28, 180) * side;
  return `M ${ax} ${y} C ${ax} ${y + bend}, ${bx} ${end - bend}, ${bx} ${end}`;
}

export function fitCamera(tabs, width, height) {
  if (!tabs.length) return { x: 0, y: 0, zoom: 1 };
  const left = Math.min(...tabs.map((t) => t.x)), top = Math.min(...tabs.map((t) => t.y));
  const right = Math.max(...tabs.map((t) => t.x + t.width)), bottom = Math.max(...tabs.map((t) => t.y + t.height));
  const zoom = clamp(Math.min((width - 100) / (right - left), (height - 85) / (bottom - top)), .45, 1);
  return { x: (width - (right + left) * zoom) / 2, y: (height - HEADER - (bottom + top) * zoom) / 2, zoom };
}
