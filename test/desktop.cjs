const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { app } = require('electron');
const { readSession } = require('../session.cjs');
const { setTimeout: delay } = require('node:timers/promises');

async function waitFor(check, description) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await check()) return;
    await delay(50);
  }
  throw new Error(`Timed out: ${description}`);
}

module.exports = async ({ browser, tabs, snapshot, viewport, selectedFrame, sessionFile }) => {
  const shell = (script) => browser.webContents.executeJavaScript(script);
  browser.webContents.on('console-message', (event) => {
    if (event.level === 'error') console.error('Shell:', event.message);
  });
  const server = createServer((request, response) => {
    const child = request.url === '/child';
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(`<!doctype html><title>${child ? 'Child' : 'Source'}</title><body style="min-height:1800px"><a id="link" href="/child" target="_blank">Open child</a></body>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await waitFor(() => shell('document.querySelectorAll("#space-list button").length === 2'), 'the canvas shell initializes');
    assert.equal(tabs.size, 0);
    assert.equal(await shell('document.querySelector("#restore-session").hidden'), true);
    assert.equal(await shell('document.querySelector("#status").textContent'), '0 tabs');
    assert.equal(await shell('document.querySelector("#tab-icons").children.length'), 0);
    const address = `http://127.0.0.1:${server.address().port}/`;
    await shell(`document.querySelector('#new-tab').click(); document.querySelector('#address').value = ${JSON.stringify(address)}; document.querySelector('#location').requestSubmit();`);
    await waitFor(() => tabs.size === 1 && [...tabs.values()][0].title === 'Source', 'a real page loads from the address bar');
    const [source] = tabs.values();
    await source.view.webContents.executeJavaScript('document.querySelector("#link").click()', true);
    await waitFor(() => tabs.size === 2 && [...tabs.values()][1].title === 'Child', 'a link opens the child tab');
    const child = [...tabs.values()][1];
    assert.equal(child.openerId, source.id);
    assert.equal(child.openerUrl, address);
    await waitFor(() => shell('document.querySelectorAll(".edge").length === 1'), 'the opener edge is visible');
    await waitFor(() => source.view.getVisible() && child.view.getVisible(), 'both native views are visible');
    const scrollY = (tab) => tab.view.webContents.executeJavaScript('window.scrollY');
    await source.view.webContents.executeJavaScript('window.scrollTo(0, 420)');
    assert.equal(await scrollY(source), 420);
    assert.equal(await scrollY(child), 0);
    const frame = selectedFrame.webContents;
    async function checkTop(tab) {
      await waitFor(() => selectedFrame.getVisible() && viewport.children.at(-2) === selectedFrame &&
        viewport.children.at(-1) === tab.view, `${tab.title} frame and live page are on top`);
      await waitFor(() => frame.executeJavaScript('document.querySelector(".card-title")?.textContent').then((title) => title === tab.title), 'selected title is visible');
      const page = tab.view.getBounds(), card = selectedFrame.getBounds();
      assert.equal(card.x + 1, page.x);
      assert.equal(card.y + 29, page.y);
      assert.equal(card.width, page.width + 2);
      assert.equal(card.height, page.height + 46);
    }
    await checkTop(child);
    // A title update must not turn a live header into a non-interactive closed marker.
    for (const title of ['Loading child', 'Child']) {
      await child.view.webContents.executeJavaScript(`document.title = ${JSON.stringify(title)}`);
      await waitFor(() => child.title === title, 'the title updates');
      await checkTop(child);
      assert.equal(await frame.executeJavaScript('document.elementFromPoint(45, 10).closest("[data-drag]")?.dataset.drag'), child.id);
    }
    const sourceBeforeDrag = source.view.getBounds();
    // Drag the selected title over the source page, as opposed to dragging the shell behind it.
    const handle = { x: 45, y: 10 };
    const before = child.view.getBounds();
    const beforeEdge = await shell('document.querySelector(".edge").getAttribute("d")');
    frame.sendInputEvent({ type: 'mouseMove', ...handle });
    frame.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...handle });
    await delay(70);
    const moved = { x: handle.x - 200, y: handle.y + 160 };
    frame.sendInputEvent({ type: 'mouseMove', modifiers: ['leftButtonDown'], ...moved });
    await delay(70);
    frame.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...moved });
    await waitFor(() => child.view.getBounds().x === before.x - 200 && child.y === before.y - 29 + 160, 'dragging moves the native child view');
    await checkTop(child);
    assert.deepEqual(source.view.getBounds(), sourceBeforeDrag, 'moving the child must leave its opener in place');
    const overlap = selectedFrame.getBounds(), background = source.view.getBounds();
    assert.ok(overlap.x < background.x + background.width && overlap.y > background.y && overlap.y < background.y + background.height);
    await shell(`window.branch.action({ type: 'select', id: '${source.id}' })`);
    await checkTop(source);
    assert.notEqual(await shell('document.querySelector(".edge").getAttribute("d")'), beforeEdge);
    assert.equal(child.openerId, source.id);
    await shell('document.querySelector("#zoom-out").click()');
    await waitFor(() => child.view.getBounds().width < before.width, 'zoom scales the native view');
    const grip = await shell(`(() => { const r = document.querySelector('[data-resize="${source.id}"]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    const beforeResize = source.view.getBounds();
    const size = { width: source.width, height: source.height };
    const edgeBeforeResize = await shell('document.querySelector(".edge").getAttribute("d")');
    const originalContents = source.view.webContents;
    const scrollBeforeResize = await scrollY(source);
    browser.webContents.sendInputEvent({ type: 'mouseMove', ...grip });
    browser.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...grip });
    await delay(70);
    const expanded = { x: grip.x + 60, y: grip.y + 48 };
    browser.webContents.sendInputEvent({ type: 'mouseMove', modifiers: ['leftButtonDown'], ...expanded });
    await waitFor(() => source.view.getBounds().width >= beforeResize.width + 58, 'the native viewport resizes during the drag');
    browser.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...expanded });
    await waitFor(() => source.width === size.width + Math.round(60 * 1.15) && source.height === size.height + Math.round(48 * 1.15), 'the zoom-adjusted size is saved on release');
    assert.equal(source.view.getBounds().x, beforeResize.x);
    assert.equal(source.view.getBounds().y, beforeResize.y);
    assert.equal(source.view.webContents, originalContents);
    assert.ok(Math.abs((await scrollY(source)) - scrollBeforeResize) <= 1, 'resize retains the scroll position within one CSS pixel');
    assert.equal(child.openerId, source.id);
    assert.notEqual(await shell('document.querySelector(".edge").getAttribute("d")'), edgeBeforeResize);
    await shell(`window.branch.action({ type: 'select', id: '${child.id}' })`);
    await checkTop(child);
    await shell('document.querySelector("#focus-tab").click()');
    await waitFor(() => !source.view.getVisible() && !selectedFrame.getVisible() && child.view.getVisible(), 'focus uses the same live tab');
    await shell('document.querySelector("#focus-tab").click()');
    await waitFor(() => source.view.getVisible(), 'returning from focus restores both live views');
    await shell(`document.querySelector('.space[data-id="scratch"]').click()`);
    await waitFor(() => snapshot().workspaceId === 'scratch' && !selectedFrame.getVisible() && !child.view.getVisible(), 'switching workspace hides other tabs');
    await shell(`document.querySelector('.space[data-id="research"]').click()`);
    await waitFor(() => child.view.getVisible(), 'switching back restores the tab');
    await shell(`document.querySelector('[data-drag="${source.id}"] button').click()`);
    await waitFor(() => shell('document.querySelectorAll(".edge.ghost").length === 1 && document.querySelectorAll(".tab-icon").length === 1'), 'closing the opener preserves its ghost edge');
    await shell('document.querySelector("#new-workspace").click()');
    await waitFor(() => !selectedFrame.getVisible(), 'the workspace dialog is unobstructed by native pages');
    await shell('document.querySelector("#workspace-name").value = "Reading list"; document.querySelector("input[value=lavender]").click(); document.querySelector("#workspace-form").requestSubmit()');
    await waitFor(() => snapshot().workspaces.length === 3 && snapshot().workspaceId === 'space-3', 'the named workspace is created and selected');
    assert.equal(await shell('document.querySelector("#tab-icons").children.length'), 0);
    assert.equal(snapshot().workspaces.find((w) => w.id === 'space-3').color, 'lavender');
    assert.equal(await shell('document.body.dataset.theme'), 'lavender');
    assert.equal(await shell(`document.querySelector('.space[aria-pressed="true"]').textContent`), 'Reading list');
    await shell(`document.querySelector('#address').value = ${JSON.stringify(address)}; document.querySelector('#location').requestSubmit()`);
    await waitFor(() => [...tabs.values()].some((t) => t.workspaceId === 'space-3' && t.title === 'Source'), 'a newly opened tab belongs to the new workspace');
    const workspaceTab = [...tabs.values()].find((t) => t.workspaceId === 'space-3');
    const workspacePage = workspaceTab.view.webContents;
    await shell('document.querySelector("#edit-workspace-color").click()');
    assert.equal(await shell('document.querySelector("input[name=color]:checked").value'), 'lavender');
    await shell('document.querySelector("input[value=sky]").click(); document.querySelector("#workspace-form").requestSubmit()');
    await waitFor(() => shell('document.body.dataset.theme === "sky" && !document.querySelector("#workspace-dialog").open'), 'the selected workspace changes theme');
    await waitFor(() => frame.executeJavaScript('document.body.dataset.theme === "sky"'), 'the native selected frame changes theme');
    assert.equal(workspaceTab.view.webContents, workspacePage);
    await shell('document.querySelector("#zoom-in").click()');
    await waitFor(() => readSession(sessionFile)?.workspaces.some((w) => w.id === 'space-3' && w.color === 'sky' && w.camera.zoom === 1.15), 'the session is saved to disk');
    const { stdout } = await promisify(execFile)(process.execPath, [app.getAppPath(), '--smoke-restore'], {
      env: { ...process.env, BRANCH_TEST_SESSION: sessionFile }, timeout: 20_000,
    });
    console.log(stdout.trim());
    console.log('Desktop smoke test passed: empty startup, live tabs, overlapping selection, branching, scroll, drag, resize, zoom, focus, workspace creation and colors, restart restore, and opener markers.');
  } finally {
    server.closeAllConnections();
    server.close();
  }
};
