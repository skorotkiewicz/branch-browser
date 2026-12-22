const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { readSession } = require('../session.cjs');

async function waitFor(check, description) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await check()) return;
    await delay(50);
  }
  throw new Error(`Timed out: ${description}`);
}

module.exports = async ({ browser, tabs, snapshot, sessionFile }) => {
  const saved = readSession(sessionFile);
  assert.ok(saved && saved.workspaces.length > 2);
  const shell = (script) => browser.webContents.executeJavaScript(script);
  await waitFor(() => shell('!document.querySelector("#restore-session").hidden'), 'restore is offered without opening any pages');
  assert.equal(tabs.size, 0);
  assert.equal(await shell('document.querySelector("#status").textContent'), '0 tabs');
  await shell('document.querySelector("#restore-session").click()');
  await waitFor(() => snapshot().sessionRestored && [...tabs.values()].filter((t) => !t.closed).every((t) => !t.loading), 'saved URLs reopen');
  assert.equal(snapshot().workspaceId, saved.workspaceId);
  assert.deepEqual(snapshot().workspaces, saved.workspaces);
  for (const record of saved.tabs) {
    const restored = tabs.get(record.id);
    for (const key of ['url', 'openerId', 'openerUrl', 'x', 'y', 'width', 'height', 'closed']) assert.equal(restored[key], record[key], `${record.id} ${key}`);
    assert.equal(Boolean(restored.view), !record.closed);
    if (restored.view) assert.equal(restored.view.webContents.getURL(), record.url);
  }
  const space = saved.workspaces.find((w) => w.id === saved.workspaceId);
  const scale = (camera) => `${Math.round(camera.zoom * 100)}%`;
  await waitFor(() => shell(`document.querySelector('#zoom-level').textContent === ${JSON.stringify(scale(space.camera))}`), 'the active workspace zoom is restored');
  await shell('document.querySelector(\'.space[data-id="research"]\').click()');
  const research = saved.workspaces.find((w) => w.id === 'research');
  await waitFor(() => shell(`document.querySelector('#zoom-level').textContent === ${JSON.stringify(scale(research.camera))} && document.querySelectorAll('.edge.ghost').length === 1`), 'the other workspace zoom and opener arrow are restored');
  assert.equal(await shell('document.querySelector("#restore-session").hidden'), true);
  console.log('Session restart test passed: empty launch, optional restore, named workspaces, live tabs, cameras, and saved opener links.');
};
