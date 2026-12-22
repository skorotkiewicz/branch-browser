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
  assert.equal(await shell('document.querySelector("#remove-workspace").disabled'), true);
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
  assert.equal(space.color, 'sky');
  await waitFor(() => shell('document.body.dataset.theme === "sky"'), 'the saved workspace theme is applied');
  assert.equal(await shell('getComputedStyle(document.querySelector("#board")).backgroundColor'), 'rgb(226, 237, 248)');
  const scale = (camera) => `${Math.round(camera.zoom * 100)}%`;
  await waitFor(() => shell(`document.querySelector('#zoom-level').textContent === ${JSON.stringify(scale(space.camera))}`), 'the active workspace zoom is restored');
  await shell('document.querySelector(\'.space[data-id="research"]\').click()');
  const research = saved.workspaces.find((w) => w.id === 'research');
  await waitFor(() => shell(`document.querySelector('#zoom-level').textContent === ${JSON.stringify(scale(research.camera))} && document.querySelectorAll('.edge.ghost').length === 1`), 'the other workspace zoom and opener arrow are restored');
  assert.equal(await shell('document.querySelector("#restore-session").hidden'), true);
  await shell('document.querySelector("#remove-workspace").click()');
  assert.match(await shell('document.querySelector("#remove-workspace-detail").textContent'), /Research.*1 tab/);
  await shell('document.querySelector("#cancel-remove-workspace").click()');
  assert.equal(snapshot().workspaces.length, 3);
  await shell('document.querySelector("#remove-workspace").click(); document.querySelector("#remove-workspace-form").requestSubmit()');
  await waitFor(() => snapshot().workspaces.length === 2 && snapshot().workspaceId === 'scratch', 'removing the selected workspace switches to its neighbor');
  assert.equal([...tabs.values()].some((t) => t.workspaceId === 'research'), false);
  assert.ok([...tabs.values()].some((t) => t.workspaceId === 'space-3' && !t.closed));
  await waitFor(() => shell(`!document.querySelector('.space[data-id="research"]') && !document.querySelector('#remove-workspace-dialog').open`), 'the removed workspace is gone from the bar');
  await shell('document.querySelector("#remove-workspace").click(); document.querySelector("#remove-workspace-form").requestSubmit()');
  await waitFor(() => shell('document.querySelector("#remove-workspace").disabled'), 'the last workspace cannot be removed');
  assert.equal(snapshot().workspaceId, 'space-3');
  assert.equal((await shell('window.branch.action({ type: "remove-workspace", id: "space-3" })')).ok, false);
  await waitFor(() => readSession(sessionFile)?.workspaces.length === 1, 'workspace removal is saved to disk');
  console.log('Workspace removal test passed: cancel, tab cleanup, workspace fallback, last-workspace guard, and persistence.');
  console.log('Session restart test passed: empty launch, optional restore, named workspaces, live tabs, cameras, and saved opener links.');
};
