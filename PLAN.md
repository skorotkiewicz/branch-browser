# Canvas browser: live tabs with visible origins

## What we're building

One browser window. **Each page rectangle on the canvas is a live tab**, with its own viewport, scroll position, title, and favicon. Articles, file-description pages, and direct images are all tabs. Focus mode enlarges the same tab, not a copy or a separate window.

- **Left rail:** One favicon per open tab in the current workspace, not per site. Each Wikipedia `W` points to a different tab. Clicking an icon brings its tab into view and selects it; the icon has a title tooltip and an accessible name. The `+` at the bottom opens a new root tab in this workspace.
- **Top bar:** Switches workspaces. Each workspace has its own tabs, opener connections, and canvas position and zoom.
- **Canvas:** Arrows point from opener to child, independent of where the tabs are placed. In the demo, Reddit opens branches to San Francisco, Alexis Ohanian, and the Reddit logo's file page; file pages can open raw images in their own tabs.

Opening a new tab from a link records which tab opened it and the opener's URL at that moment. Navigating or redirecting within either tab doesn't change the connection. A new tab opened from the address bar has no parent. If the opener closes, remove its icon from the rail but keep a dim source marker as long as it has an open descendant.

## First prototype: two live tabs on the canvas

Use one Electron window with a Vite/vanilla JS shell and one `WebContentsView` per tab. Render the chrome, tab headers, and arrows in HTML/SVG; use the native views for the actual pages. Start at a fixed scale with no workspaces yet.

1. Open a real Wikipedia article as a root tab. Use **Open link in new tab** to open a live child beside it, in the same window, and draw the arrow immediately. Both pages must scroll and respond to clicks independently. Route explicit new-tab actions through a shared function that records the opener before creating the child.
2. Drag either tab by its header. Move its native view and arrow together, without reloading either page. Use blank-space drag for panning so the wheel inside a tab keeps scrolling the page.
3. Try canvas zoom. Native views don't inherit CSS transforms: compute their screen bounds from the same camera as the SVG arrows. Test changing view bounds and page zoom together to see whether it feels like scaling a page rather than resizing its layout. If live zoom is choppy or causes reflow, keep tabs live at normal scale and test snapshots only for a zoomed-out overview. Snapshots aren't a substitute for live tabs on the board.
4. Add the favicon-only rail and workspace switcher from the same tab model. Add focus mode and persistence only after the two-tab interaction works.

Store an app-owned tab ID, workspace ID, opener tab ID, opener URL at creation, current URL, and card bounds. Keep live views out of persisted data. Keep remote content sandboxed, with Node integration off and context isolation on.

**Acceptance test:** Open Reddit → Alexis Ohanian → photo page → raw photo, plus Reddit → San Francisco. Keep the tabs interactive on the board, drag one to the other side of its opener without reversing the arrow, and verify that navigating within a tab doesn't change its opener. Click each of the repeated Wikipedia icons and confirm that it selects a different tab.

## Stack choice

- **Electron:** First choice for this prototype. `WebContentsView` gives each tab a live Chromium view inside one window. The two-tab test is about native view positioning, clipping, and input, not about building a rendering engine.
- **Tauri v2:** Still possible with child webviews in one window and WebKitGTK on Linux. Try the same two-tab test if a Rust backend or a smaller app bundle matters. Separate OS windows aren't the target in either stack.
- **Browser extension:** Can test an opener graph over existing tabs, but can't put arbitrary live browser tabs directly on its canvas. Not a match for the screenshot.
