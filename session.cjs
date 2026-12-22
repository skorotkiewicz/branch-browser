const fs = require('node:fs');
const { resizeTab } = require('./src/geometry.mjs');
const { isWorkspaceTheme } = require('./src/workspace-themes.mjs');

const VERSION = 1;
const MAX_NAME = 32;
const defaultCamera = () => ({ x: 0, y: 0, zoom: 1 });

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

const coordinate = (n) => Number.isFinite(n) && Math.abs(n) < 1e6;
function validCamera(camera) {
  if (!camera || !coordinate(camera.x) || !coordinate(camera.y) || !(camera.zoom >= .45 && camera.zoom <= 1.65) || !Number.isFinite(camera.zoom)) return null;
  return { x: camera.x, y: camera.y, zoom: camera.zoom };
}

function encodeSession(workspaceId, workspaces, tabs) {
  return {
    version: VERSION,
    workspaceId,
    workspaces: workspaces.map(({ id, name, color, camera, activeId }) => ({ id, name, color, camera, activeId })),
    tabs: [...tabs].map(({ id, workspaceId, openerId, openerUrl, url, title, closed, x, y, width, height }) =>
      ({ id, workspaceId, openerId, openerUrl, url, title: title.slice(0, 512), closed, x, y, width, height })),
  };
}

function decodeSession(data) {
  if (data?.version !== VERSION || !Array.isArray(data.workspaces) || !Array.isArray(data.tabs) || !data.workspaces.length) return null;
  const spaces = new Map(), tabs = new Map();
  for (const workspace of data.workspaces) {
    const { id, name, color, camera, activeId } = workspace ?? {};
    if (typeof id !== 'string' || !/^[a-z][\w-]{0,80}$/.test(id) || spaces.has(id) || typeof name !== 'string' || !name.trim()) continue;
    spaces.set(id, { id, name: name.trim().slice(0, MAX_NAME), color: isWorkspaceTheme(color) ? color : 'mint', camera: validCamera(camera) ?? defaultCamera(), activeId });
  }
  if (!spaces.size) return null;
  for (const record of data.tabs) {
    const { id, workspaceId, openerId, openerUrl, title, closed, x, y, width, height } = record ?? {};
    const url = urlFor(record?.url);
    if (typeof id !== 'string' || !/^tab-[1-9]\d{0,8}$/.test(id) || tabs.has(id) || !spaces.has(workspaceId) || !url || !coordinate(x) || !coordinate(y) || !Number.isFinite(width) || !Number.isFinite(height)) continue;
    // Parents are created first. A missing, foreign, or forward reference is not an edge.
    const parent = tabs.get(openerId);
    const hasParent = parent?.workspaceId === workspaceId;
    tabs.set(id, { id, workspaceId, openerId: hasParent ? openerId : null, openerUrl: hasParent ? urlFor(openerUrl) || parent.url : null,
      url, title: typeof title === 'string' ? title.slice(0, 512) : new URL(url).hostname, closed: closed === true,
      x, y, ...resizeTab({ width, height }, 0, 0, 1) });
  }
  const retained = new Set();
  for (const live of tabs.values()) if (!live.closed) {
    for (let tab = live; tab && !retained.has(tab.id); tab = tabs.get(tab.openerId)) retained.add(tab.id);
  }
  for (const id of tabs.keys()) if (!retained.has(id)) tabs.delete(id);
  for (const ws of spaces.values()) {
    const active = tabs.get(ws.activeId);
    if (!active || active.closed || active.workspaceId !== ws.id) ws.activeId = [...tabs.values()].find((t) => t.workspaceId === ws.id && !t.closed)?.id ?? null;
  }
  return { workspaceId: spaces.has(data.workspaceId) ? data.workspaceId : spaces.keys().next().value, workspaces: [...spaces.values()], tabs: [...tabs.values()] };
}

function readSession(file) {
  try { return decodeSession(JSON.parse(fs.readFileSync(file, 'utf8'))); }
  catch { return null; }
}

function writeSession(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

module.exports = { urlFor, validCamera, defaultCamera, MAX_NAME, encodeSession, decodeSession, readSession, writeSession };
