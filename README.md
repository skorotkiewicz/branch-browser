# Branch

An Electron prototype with live browser tabs on a canvas. Arrows show which tab opened each child tab.

```sh
npm install
npm start
```

Branch starts with zero tabs. Press **+** and enter a website address. Right-click a link and choose **Open link in new tab** to create a connected tab on the canvas. Drag a tab by its title to move it, or drag its bottom-right grip to resize the live page. Drag the blank canvas to pan, or use **Fit** to see all tabs in the current workspace.

See [PLAN.md](PLAN.md) for the design and follow-up work. Tabs and positions aren't restored across restarts yet.
