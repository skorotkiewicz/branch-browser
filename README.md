# Branch

An Electron prototype with live browser tabs on a canvas. Arrows show which tab opened each child tab.

![Branch showing three live Wikipedia tabs on a mint canvas, with arrows from Golden Gate Bridge to San Francisco and Golden Gate](docs/branch-in-action.png)

*The [Golden Gate Bridge](https://en.wikipedia.org/wiki/Golden_Gate_Bridge) tab branches to [San Francisco](https://en.wikipedia.org/wiki/San_Francisco) and [Golden Gate](https://en.wikipedia.org/wiki/Golden_Gate). Pages shown are from Wikipedia.*

```sh
npm install
npm start
```

Branch starts with zero tabs. Press **+** and enter a website address. Drag a link, web image, or selected web URL from a page onto blank canvas to open a connected tab where you drop it. Linked images open their destination. Dropping an HTTP or HTTPS URL from another app creates an independent tab. You can also right-click a link and choose **Open link in new tab**. Drag a tab by its title to move it, or drag its bottom-right grip to resize the live page. Drag the blank canvas to pan, or use **Fit** to see all tabs in the current workspace.

Branch saves the current session locally. On a later launch, click **Restore Last Session** to reopen your tabs with their sizes, positions, opener arrows, and workspace views. Startup stays empty; opening a new tab or creating a workspace instead starts a new session. Page scroll and back/forward history aren't restored.

Use the **+** in the top workspace bar to create and name an empty workspace and choose its color. Click the palette icon in the top bar to change the current workspace’s color later. This is separate from the **+** in the left tab rail. To remove a workspace, select it and click the trash icon in the top bar. Confirming closes its tabs. Branch keeps at least one workspace.

## Credits

Branch is an independent project inspired by [Canvas Browser](https://canvasbrowser.io/), especially its spatial tabs and visible opener links.
