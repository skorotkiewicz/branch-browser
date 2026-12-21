# Canvas browser: smallest useful prototype

## What the demo shows

- **0–24s:** Wikipedia pages sit on a pannable, zoomable board. Related pages and images appear as separate cards, with curved lines back to their sources. Cards can have different sizes and aspect ratios.
- **26–46s:** A dark workspace holds narrow X profiles side by side. One page is shown in a full-window view, then the board returns; later a post appears as a connected card beside its profile.
- **48–52s:** A shopping workspace shows another branching layout, and a search palette lists open tabs and history.

The main idea is **keep the source page visible and give the link its own place on the board**. Workspaces, search, and styling can wait.

## First build: one board in the browser

Use Vite with vanilla JS and CSS. Render cards as HTML and connections as SVG inside one transformed layer. No `<canvas>`, graph library, backend, or browser engine work. Use a few local HTML fixtures with real clickable links; screenshots alone won't test the browsing interaction.

1. **Board:** Start with one scrollable article card. Drag blank space to pan, zoom around the pointer, and drag cards by their title bars. Start with fixed card sizes; use a different preset for an image card if needed.
2. **Branch:** When you click a fixture link, keep the parent in place, open a child to its right, and draw a curved SVG line between them. Place the next child below any existing sibling so new cards don't stack on top of each other. Let users drag cards afterward; update lines as they move.
3. **Focus and return:** Add an explicit button to open a card in a full-window reading view. Return to the same board position and zoom when it closes.
4. **Restore:** Save cards, their positions, their parent connections, and the camera to `localStorage`. Add a reset button for replaying the demo.

Keep state small: `camera: { x, y, zoom }` and `cards: [{ id, pageId, parentId, x, y, width, height }]`. Store positions in board coordinates. Draw cards and links in the same layer so they stay aligned under pan and zoom.

**First milestone:** Open `Reddit article → Alexis Ohanian article → photo`. All three stay visible and connected. Move a card, zoom out, open the photo in focus view, and return. After a reload, the layout is still there.

## Real sites: Tauri v2, Linux first

Keep the same Vite board. If live sites are required from day one, start with this two-card spike instead of building out the fixtures.

1. **One live viewer.** The board stays in the main window. On **Focus**, Rust opens or reuses a separate Tauri `WebviewWindow` showing the card's URL. Keep remote pages outside the board's trusted webview; grant them no Tauri capabilities. Only accept HTTP(S) URLs and deny popup windows in the spike.
2. **Branch explicitly.** Start on a parent card, follow a normal link in the viewer, then return to the board. Offer **Keep visited page as child** when the viewer's last URL differs from the parent's. The board keeps the source and adds the visited URL as a connected card. For the spike, use the final URL only; don't turn redirects or every click into cards, and don't inject scripts into websites.
3. **Start with URL cards.** Show the URL or hostname and a **Focus** button. If the flow feels right, try capturing the visible viewer via `with_webview` and WebKitGTK's snapshot API before closing it. Cache previews locally; capture failures shouldn't block browsing. Snapshot support on other platforms is separate work.

**Linux smoke test:** Open the Reddit Wikipedia article, follow the Alexis Ohanian link, return to the board, and keep it as a child. Both URLs should reopen in the viewer, and the board should keep its camera position.

Tauri uses the OS webview (WebKitGTK on Linux), so test the sites you care about early. Tauri's native webviews don't become elements inside the board's CSS transform. This design won't give you simultaneous live scrolling and playback across cards. If that becomes a must-have, prototype two live cards before committing to a stack; Electron is worth comparing for its consistent Chromium engine, not because it makes native views into DOM elements.
