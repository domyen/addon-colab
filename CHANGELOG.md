# Changelog

All notable changes to `storybook-addon-colab` are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Releases are published under npm's default dist-tag, `latest`; only a pre-release version (one with a `-`, such as `1.0.0-rc.1`) goes to `next`.

## [Unreleased]

### Fixed

- **<kbd>Space</kbd>-drag and <kbd>C</kbd> work while Storybook's own UI has the keyboard.** After a click in the sidebar, on a freshly loaded page, or after a click on empty canvas (which leaves focus where it was), holding <kbd>Space</kbd> didn't pan and <kbd>C</kbd> didn't turn on comment mode. Both now work whenever the pointer is over the canvas. <kbd>C</kbd> also works with nothing focused. Typing in the sidebar's search, and keys pressed on a sidebar row with the pointer over the sidebar, are still left alone. ([#76](https://github.com/winkerVSbecks/addon-colab/issues/76), [#77](https://github.com/winkerVSbecks/addon-colab/issues/77))

## [0.6.0] - 2026-12-16

### Added

- **Select several stories.** <kbd>Shift</kbd>-click a story's title or its paused preview to add it to the selection or take it out, or drag on the empty canvas to select every story the rectangle touches (hold <kbd>Shift</kbd> to add to the selection). <kbd>Shift</kbd>+<kbd>2</kbd> zooms to the selected stories. <kbd>Esc</kbd> clears the selection. <kbd>Delete</kbd> and <kbd>Backspace</kbd> still remove a story only when it is the only one selected. ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **Comment on one story without turning Comments on.** Double-click a paused preview to inspect just that story: the comment box opens on what you double-clicked, ready to type, and the story stays paused. Or press <kbd>I</kbd> on a story's title to make it live and inspect it, so clicks pick elements to comment on while it plays. <kbd>Esc</kbd> ends inspection and leaves the story paused or live, as it was. ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62), [#63](https://github.com/winkerVSbecks/addon-colab/pull/63))
- **Hand tool.** Press <kbd>H</kbd> to pan by dragging anywhere on the canvas, stories included, and <kbd>V</kbd> to go back to selecting. ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **Local guidance (opt-in, macOS and Linux only).** Start Storybook with `COLAB_GUIDANCE=1` and `--host 127.0.0.1`, and a trusted program on the same machine can show a story or a collection in your open Storybook tab, point at a heading or element, or walk you through an ordered list of comment threads. It works through Storybook's attached tools CLI, a command line or a local stdio MCP client, not the addon's MCP endpoint. It is off by default and never part of a static build. See [Guide the visible local Storybook](https://github.com/winkerVSbecks/addon-colab#guide-the-visible-local-storybook). ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62), [#63](https://github.com/winkerVSbecks/addon-colab/pull/63))
- **Image overviews (opt-in, development only).** With `COLAB_OVERVIEW=1`, `--host 127.0.0.1` and an `overview` provider in the addon options, the canvas shows images of public, deterministic stories while the real ones load, and keeps the previous collection on screen until the next one has something to show (at most 1.4 seconds). In this mode a paused story also keeps its old preview during a code edit, labelled **Previous · Updating…**, until the new one is ready. Your project supplies the images. See [Image overviews for public fixtures](https://github.com/winkerVSbecks/addon-colab#image-overviews-for-public-fixtures). ([#63](https://github.com/winkerVSbecks/addon-colab/pull/63))
- **Park Live stories (opt-in, development only).** With `COLAB_PARK_LIVE=1` and `--host 127.0.0.1`, live stories and unsent comments are kept when you switch collections. Timers, animations and media in the hidden live stories pause until you return; workers and network activity don't. Each story kept this way uses memory. See [Park Live stories](https://github.com/winkerVSbecks/addon-colab#park-live-stories). ([#63](https://github.com/winkerVSbecks/addon-colab/pull/63))
- **`collectionA11y: 'document'` addon option.** In development, limits the accessibility addon's check on a collection page to the page itself instead of going into every story on it. Use it if those checks make quick switches between collections reload the preview, and check the stories on their own pages. ([#63](https://github.com/winkerVSbecks/addon-colab/pull/63))

### Changed

- **Dragging the empty canvas selects instead of panning.** It now draws a selection rectangle. To pan, hold <kbd>Space</kbd> and drag, drag with the middle mouse button, press <kbd>H</kbd> for the hand tool, or scroll. ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **The story header's button says what it does: Live or Pause.** It used to name the story's state. Now a paused story's button reads **Live** (press it to make the story live) and a live story's reads **Pause**. ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **Live and Open always show in a story's header.** They used to appear only on hover, selection or keyboard focus. ([#63](https://github.com/winkerVSbecks/addon-colab/pull/63))
- **Stories on the canvas load only once they are on screen, one at a time.** They used to start loading a little before they came into view, up to three at once. The story you are working with goes first. ([#63](https://github.com/winkerVSbecks/addon-colab/pull/63))
- **Opening a thread centres its pin.** Choosing a thread pinned to an element brings the pin to the middle of the canvas, at 100% zoom or closer, instead of fitting the whole story in view. A thread on a whole story still fits the story. ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **A story's grip shows only on keyboard focus.** Drag a story by its title bar, or <kbd>Tab</kbd> to the grip and use the arrow keys. ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **Clicking anywhere outside an empty comment box closes it**, including on a story or in Storybook's own UI. Clicking another element used to move the box there. A draft with text is still kept at its pin. ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **Back to <collection> comes first in Storybook's toolbar.** ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))

### Fixed

- **<kbd>Space</kbd>-drag and middle-drag pan over live stories too**, also while the story has keyboard focus. Typing in a live story's fields is left alone. ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **Stories keep their size while they reload.** A story you have already seen in the tab takes its last measured size until it is measured again, so its neighbours don't jump. ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **Switching between Live and Pause keeps the story's scroll position.** ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **The comment box stays visible when its pin is partly off the edge of the canvas.** ([#62](https://github.com/winkerVSbecks/addon-colab/pull/62))
- **Resize handles no longer cover the story next to them.** When stories are close together or the canvas is zoomed out, a handle uses only the free space between them. ([#63](https://github.com/winkerVSbecks/addon-colab/pull/63))

## [0.5.0] - 2026-12-08

**Warning: deployed Storybooks now include comment threads.** Publishing is on by default, so a static build (`storybook build`, Chromatic) includes every collection's comment threads, and the comment text becomes visible to anyone who can see the Storybook. To keep threads out, turn publishing off: `addons: [{ name: 'storybook-addon-colab', options: { publishCollections: false } }]`. ([#53](https://github.com/winkerVSbecks/addon-colab/pull/53))

### Added

- **Undo and redo on the canvas.** <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes and <kbd>Shift</kbd>+<kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Z</kbd> (or <kbd>Ctrl</kbd>+<kbd>Y</kbd>) redoes layout changes made on the collection page: moving a story, temporary widths, heights, corner drags, viewports chosen in a menu (including **Apply to all stories**), **Arrange** and removing a story. One gesture is one step: a corner drag undoes its width and height together, and undoing **Apply to all stories** also puts back the stories it moved out of each other's way. Undoing **Arrange** puts every story back where it was. Undo puts back only what that change changed, so edits made meanwhile by an agent or another tab stay. Typing in a field keeps its own undo. ([#46](https://github.com/winkerVSbecks/addon-colab/pull/46))
- **Collections in deployed Storybooks, read-only.** A static build (`storybook build`) now includes your collections, read from the collection files at build time, under **Collections** in the sidebar. You can pan, zoom, view and open stories and read threads; anything that would change the collection is hidden, and the page's toolbar says **Read-only**. Invalid collection files are left out with a warning, and collection pages have Chromatic snapshots turned off. Set the addon option `publishCollections: false` to leave collections out of static builds. The dev server is unchanged. ([#53](https://github.com/winkerVSbecks/addon-colab/pull/53))
- **Theme, locale and other toolbar globals on the collection page.** Storybook's toolbar is hidden on collection pages, so the collection toolbar now has a menu for each of your project's toolbar globals (`globalTypes` with a `toolbar`), before Arrange. The menus look and work like Storybook's, and they are there in read-only (deployed) Storybooks too. Choosing a value changes that global for the whole Storybook, and every story on the page reloads with it. A story that sets the global itself keeps its own value. In a narrow toolbar the menus show only their icons. Keyboard shortcuts for globals stay with Storybook's toolbar. ([#47](https://github.com/winkerVSbecks/addon-colab/pull/47))
- **Canvas background.** A paintbrush button in the canvas's zoom panel opens **Canvas background**: turn **Show dots** off to hide the dot grid, and pick the colour behind the stories: **Theme** (follows Storybook's theme, the default), **White**, **Light grey**, **Dark grey** or **Black**. On a fixed colour, story titles and the zoom panel switch to the light or dark theme that reads on it. The setting is yours: it is kept in this browser (localStorage) for every collection and shows in every open tab, and it is never written to the collection file, so teammates and agents keep their own. ([#43](https://github.com/winkerVSbecks/addon-colab/pull/43))
- **New collection… in Add to collection.** The toolbar's Add to collection menu can create a collection with the open story already in it, named after the story's component unless you rename it. A new project no longer has to make a collection from the Collections menu before adding its first story ([#26](https://github.com/winkerVSbecks/addon-colab/issues/26), [#41](https://github.com/winkerVSbecks/addon-colab/pull/41)).
- **Select and open stories by their title.** Click a story's title, or press <kbd>Enter</kbd> on it, to select it: it is outlined and the URL gets `&frame=<item id>`, so a link opens the collection with that story selected and in view. <kbd>Delete</kbd> or <kbd>Backspace</kbd> removes it, with **Undo**; <kbd>Esc</kbd> or a click on the canvas deselects. Double-click the title, or use the new **Open** button, to open the story; **Back to <collection>** in the toolbar returns with it selected. A story's header controls now show only on hover, when it is selected or when keyboard focus is in it; the thread count, a temporary width and **Live** always show, and touch screens show everything. Clicking a title used to do nothing, because the press was captured for a possible drag; now only a real drag captures it. ([#52](https://github.com/winkerVSbecks/addon-colab/pull/52), [#29](https://github.com/winkerVSbecks/addon-colab/issues/29), [#35](https://github.com/winkerVSbecks/addon-colab/issues/35), [#36](https://github.com/winkerVSbecks/addon-colab/issues/36))
- **Resize a story's height on the canvas.** Drag the handle on a story's bottom edge, or the corner handle to change width and height together. The story scrolls inside the height you set. The bottom edge snaps to other stories' edges and the height to the story's own height (**Fit**); <kbd>Alt</kbd>/<kbd>⌥</kbd> turns snapping off. The height is saved in the collection file (the item's new optional `height`), so it is still there after a reload; release at **Fit**, double-click the handle or press <kbd>Home</kbd> on it to remove it. The width stays temporary, as before. ([#45](https://github.com/winkerVSbecks/addon-colab/pull/45), [#27](https://github.com/winkerVSbecks/addon-colab/issues/27))

### Changed

- **Coming back to a collection is instant.** Open a story from a collection (or anywhere else) and go back, and the collection is as you left it: the stories that had rendered are still there, not loaded again, and the pan and zoom are unchanged. The last collection you opened stays loaded, hidden, while another story is shown, and follows changes to its file in the meantime; its keyboard shortcuts are off until you return. Opening a different collection replaces it. ([#49](https://github.com/winkerVSbecks/addon-colab/pull/49))
- **Stories move out of each other's way after a viewport change.** After **Apply to all stories**, or choosing a viewport in one story's menu, stories that would now overlap are pushed right or down, as far as they have to, keeping the arrangement and its gaps. Nothing moves left or up. While the stories reload at their new widths, positions are worked out from where they were before the change, so a story pushed only by its loading height goes back once that height settles. Moving or arranging stories yourself stops this. ([#48](https://github.com/winkerVSbecks/addon-colab/pull/48), [#39](https://github.com/winkerVSbecks/addon-colab/issues/39))

### Fixed

- **<kbd>⌘</kbd>/<kbd>Ctrl</kbd> + scroll zooms the canvas over a live story.** A live story takes the pointer, so the wheel went to the story and the canvas did not zoom. Now <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + scroll, and a trackpad pinch, zoom the canvas around the pointer wherever it is. A plain scroll over a live story still scrolls the story. ([#42](https://github.com/winkerVSbecks/addon-colab/pull/42))
- **Paused stories stop JavaScript animations.** Storybook's freeze missed animation loops that hold the browser's timer functions from before it started, such as those of animation libraries imported from `.storybook/preview`, so paused stories kept the tab busy. The addon now drops their animation frames and timers once the story is paused, and pauses video, audio and SVG animations. Work in Web Workers is not stopped. **Element pickers work on paused stories too.** Tools that pick an element on the page to comment on (the ChatGPT app's, devtools' inspector) only found the story's frame, never its elements, unless the story was live. They now see into paused stories. Paused stories still don't respond to presses or typing, and their scripts don't see the pointer (CSS hover styles now show); the wheel still pans and zooms the canvas, and stories dragged from the sidebar still drop onto them. ([#51](https://github.com/winkerVSbecks/addon-colab/pull/51))
- **Full-page stories grew taller on every measurement.** A story that fills the viewport (`min-height: 100vh`) never shrank to its content, and in Storybook's default padded layout it grew by the body's padding each time it was measured, with no limit. Stories are now measured at their own height, not the frame's. ([#44](https://github.com/winkerVSbecks/addon-colab/pull/44), [#37](https://github.com/winkerVSbecks/addon-colab/issues/37))
- **A collection file saved in place no longer flashes as invalid.** Editors that save by truncating the file and then writing it could be read half-saved, and the collection page briefly showed an invalid-collection error. A file that can't be read is now reported invalid only once it has stayed the same for 500 ms. ([#57](https://github.com/winkerVSbecks/addon-colab/pull/57))

## [0.4.1] - 2026-12-05

### Changed

- **The story header's Live button says Paused.** It names the story's current state: **Paused** with the pause icon (the default), **Live** with the play icon. Its tooltip and accessible name say the state and what pressing does. It keeps its width when you toggle it. When stories load and what Live does are unchanged.

## [0.4.0] - 2026-12-05

### Added

- **Collection icons in the sidebar.** In Storybook's sidebar, the **Collections** row has the Category icon and each collection has the Grid icon, in the tree and in search results, with Storybook's own row colours in light and dark. Storybook has no option for a row's icon, so a stylesheet swaps it; if a Storybook update changes the sidebar's markup, the rows show Storybook's default icons again.
- **Open-thread count in the sidebar.** A collection with open threads shows how many after its name (99+ above 99), and none when it has none. It updates without a reload, and screen readers hear it with the name ("Design review, 2 open threads"). It uses `sidebar.renderLabel` and `sidebar.renderAriaLabel` and keeps any you set in `.storybook/manager`; a `setConfig({ sidebar })` that runs after the addon's `register` callback replaces them and removes the count. Search results show the icon but no count.
- **Shift moves a story along one axis.** Hold <kbd>Shift</kbd> while you drag a story and it moves only horizontally or only vertically, whichever way you have dragged further; the other coordinate stays where it started. Press or release Shift mid-drag and it takes effect at once. Snapping still works along the free axis, and <kbd>Alt</kbd>/<kbd>⌥</kbd> still turns it off.

### Changed

- **Icons in the addon's menus.** Collections listed in the collection menu, the **Collections** toolbar menu and **Add to collection**, and the "added to collection" notification, use the Grid icon, as in the sidebar. **Grid** in the **Arrange** menu now uses the alternate grid icon, as the **Arrange** button does, so the Grid icon means a collection.
- **Apply to all stories moves into each story's viewport menu.** The collection toolbar no longer has a viewport menu. Choose a viewport in any story's menu, then **Apply to all stories**: it saves that viewport as the collection's, clears every story's own choice and every temporary width, in one write. Stories that set a viewport in their story file keep it, and the menu says how many. The item is disabled while every story already renders at that viewport. **Apply Auto to all stories** removes the collection's viewport, and **Reset temporary widths** is in the same menu while a story has one. The file's `viewport` field and the agent tools don't change.

## [0.3.0] - 2026-12-05

Every collection is now a canvas. Grid, Rows and Columns are no longer views you switch between: they are ways to arrange the stories on the canvas, once, from the **Arrange** menu.

### Changed

- **One canvas for every collection.** The collection page always shows its stories at full size on a surface you pan and zoom, as the Canvas view did. A story you haven't placed is laid out in the collection's arrangement, in list order, below the placed ones. The Grid, Rows and Columns views are gone, and so are Grid's scaled-down cards and the sideways scrolling of Columns.
- **Arrange replaces the view menu.** **Arrange** in the collection toolbar offers **Grid** (wrapping rows), **Rows** (one story per row) and **Columns** (side by side). Choosing one moves every story into it in the order they read on the canvas (top to bottom, then left to right), saves that order as the collection's order, saves the arrangement and clears every position in one write, then zooms to fit. It is an action, not a mode: you can drag any story anywhere afterwards. A file saved with `"view": "canvas"` is laid out as a grid.
- **One Comments button.** **Comment** and **Threads** are now one **Comments** button with the open thread count. It shows the thread sidebar and turns on comment mode together, and turns both off. <kbd>C</kbd> does the same. <kbd>Esc</kbd> closes the open thread first, then turns Comments off. Opening a thread from a pin, or with <kbd>J</kbd>/<kbd>K</kbd>, turns Comments on. A collection page now starts with Comments off; the sidebar no longer remembers whether it was open.
- **Choosing a thread brings it into view.** Clicking a thread in the sidebar, or moving to one with <kbd>J</kbd>/<kbd>K</kbd>, pans and zooms the canvas so the thread's story fits beside the sidebar (never above 100%), and marks its pin with a ring. A thread on a whole story fits the story; a thread on the collection or on a removed story leaves the canvas where it is.
- **Storybook's toolbar is hidden on collection pages**, as the addons panel already was. It comes back when you open a story. Storybook's zoom is set to 100% when a collection opens and stays there: the canvas has its own zoom, so there is only one.
- **The collection menu.** The collection's name in the collection toolbar is now a menu: **Add stories…**, **Rename…**, **Delete…**, every other collection to switch to, and **New collection…**. **Add stories…** opens a dialog where you search the project's stories and add the ones you check to the end of the collection. The **Collections** menu and **Add to collection** stay in Storybook's toolbar on story pages.
- **Agent tools describe arrangements.** `update_collection { view }` now arranges the stories as the Arrange menu does: it puts the list in reading order (placed stories top to bottom, then left to right, then the others in list order), saves the arrangement and removes every story's position in the same write. Collection results report `arrangement` (`"grid"`, `"rows"` or `"columns"`). The `view` input still takes `"grid"`, `"rows"`, `"columns"` and `"canvas"` (laid out as a grid).
- **Default story width.** A story with no viewport is 480 pixels wide. Grid's 1280 × 800 desktop size and Rows' page width are gone with those views.

### Deprecated

- **`view` in agent tool results.** Collection results still include `view`, with the same value as `arrangement` (so a collection saved as `"canvas"` reports `"grid"`). Read `arrangement` instead; `view` will be removed from results in a later release. The `view` input of `create_collection` and `update_collection` is not deprecated.

### Added

- **Snapping.** A story you drag by its title bar snaps to the edges and centres of the stories around it, within 8 screen pixels at any zoom, and guide lines show what it lines up with. The width handle snaps to the left and right edges of other stories as well as to your viewports, with a guide line on the shared edge. Hold <kbd>Alt</kbd>/<kbd>⌥</kbd>, before or during a drag, to turn snapping off. Arrow-key moves and width steps don't snap.

### Removed

- **Reordering on the page.** Dragging a story by its grip, or using the arrow keys on it, now moves the story on the canvas; it no longer changes the collection's order. The order starts as the order stories were added in; **Arrange** saves the current reading order as the new order. Agents can still change it with `reorder_stories`.

## [0.2.1] - 2026-12-04

### Fixed

- **Grid shows viewport names again.** In 0.2.0 a story's viewport menu showed only its icon whenever its Grid card was under 400 pixels wide, so at common window sizes no Grid card named its viewport. The menu now goes by the story's own width, in every view: a Tablet or Desktop story names its viewport on any card, and only a story narrower than 400 pixels shows just the icon.
- **A reload clears temporary canvas widths.** A width set with a story's width handle on the Canvas view is now kept only while the page stays loaded (still across view switches). A reload or a new tab starts without any, so an old temporary width can no longer hide a viewport saved meanwhile by an agent or another tab. Widths 0.2.0 left in the tab's session storage are ignored and deleted. The canvas pan and zoom are still remembered for the tab.
- The toolbar viewport menu's note about stories that set a viewport in their story file no longer ends with "it." alone on its last line.

## [0.2.0] - 2026-12-03

What 0.1.0 called a canvas is now a **collection**: stories to review and discuss together, shown as a grid, as rows, as columns or on a canvas. The 0.1.0 board (free-size frames and drawing) and the Chrome 157 requirement are gone; "canvas" is now the name of one view of a collection. Install it with `npm install -D storybook-addon-colab`.

### Breaking: renamed from canvas to collection

There are no aliases for the old names, and older files are not upgraded.

- **Files from 0.1.0 and from 0.2.0 pre-releases cannot be opened. Recreate them.** The collection file is now `schemaVersion: 3`. A file written by an older version (`schemaVersion` 1 or 2, or a thread anchored to `{ "type": "canvas" }`) is listed as a broken collection with an error that names the file and says it was written by an older version. The addon never upgrades, overwrites or deletes it.
- **Move the folder.** Collections live in `.storybook/collections/`; `.storybook/canvases/` is no longer read. Move your files there (`git mv .storybook/canvases .storybook/collections`) and recreate them in the new format. The addon option `canvasDir` is now `collectionDir`.
- **New agent tool names.** `list_canvases`, `get_canvas`, `create_canvas` and `update_canvas` are now `list_collections`, `get_collection`, `create_collection` and `update_collection`. Every tool takes `collectionId` instead of `canvasId`; results say `collections`, `collectionId`, `alreadyInCollection` and `location.inCollection` (was `onCanvas`); a thread on the whole collection is `{ "type": "collection" }` (was `"canvas"`). Reconnect or restart your agent so it picks up the new tool list.
- **New URLs.** A collection's page is `?path=/story/colab-collection-<id>--collection` (was `colab-canvas-<id>--canvas`), under **Collections** in the sidebar. The toolbar menu is **Collections**, and **Add to collection** replaces **Add to canvas**.

### Added

- **The display name is CoLab** (was Colab Canvas), in Storybook's addon catalogue and as the MCP server's title. The package name, the `/colab/mcp` endpoint and every id stay the same.
- **Views: Grid, Rows and Columns.** Grid shows every story as an equal card, laid out at a desktop size and scaled to fit. Rows shows one story per row at full width and its own height. Columns shows stories side by side at full size, in one row that scrolls sideways. Switch views from the collection toolbar; the choice is saved in the collection file.
- **Canvas view.** Full-size stories on a surface you pan (drag the background, wheel, <kbd>Space</kbd>+drag) and zoom (pinch, <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+wheel, the zoom panel in the canvas's bottom-right corner, fit and 100%; the collection toolbar is the same in every view). Move a story by its title bar or with the arrow keys on its grip; try it at another width with the handle on its right edge, which snaps to your viewports (hold <kbd>Alt</kbd> to drag freely; <kbd>Page Up</kbd>/<kbd>Page Down</kbd> jump to the next viewport). That width is temporary: it stays in your browser tab (across view switches and reloads, like pan and zoom), applies in the Canvas view only, is marked in the story's title bar with a reset button, and is never saved; a viewport menu saves a width and clears it (and so does a viewport an agent or another tab saves), and **Reset temporary widths** in the toolbar's viewport menu resets every story. A story is the same as in Rows or Columns: same frame, Live switch, note, menu and comment pins. Only positions are saved, and only when you move a story; panning, zooming and the width handle write nothing. In the Canvas view, Storybook's own zoom buttons are hidden and its zoom set to 100%, so there is one zoom. Agents switch to it with `update_collection { view: "canvas" }` and place stories with `set_story_positions`.
- **One iframe per story.** Each story renders in its own iframe, like on its own Storybook page, so global CSS and `100vh` behave as they do there. Stories are frozen (animations paused) until you turn on **Live** in a story's header, and only stories near the viewport are loaded.
- **Viewports.** Render every story at one of your project's Storybook viewports or at a custom width (the collection toolbar), or set one story apart (its header). A story that sets its own viewport keeps it. A choice in the toolbar menu applies to every story: it clears each story's own choice in the same write (only a viewport set in a story file still wins, and the menu says how many do). A story's header menu then sets that story apart again, marks it, and offers **Use collection viewport**. Agents get the same with `update_collection { viewport, applyToAll: true }`. Order of precedence: on the canvas, a temporary width from the width handle; then a viewport chosen for that story in the collection, then the story's own viewport, then the collection-wide setting, then the view's default size.
- **Threads.** Comment on an element inside a story, a whole story, or (from an agent) the collection as a whole. In comment mode (<kbd>C</kbd>) the element under the pointer is highlighted; click to start a thread on it, or press <kbd>Enter</kbd> or <kbd>Space</kbd> on a focused story to start one on the whole story. Threads have replies and are open or resolved.
- **Thread sidebar.** Lists every thread by story, with filters (Open, Waiting on me, Resolved, All) and counts. Opening a thread scrolls its story and element into view. <kbd>J</kbd>/<kbd>K</kbd> move to the next or previous open thread. Agent replies are marked, and threads waiting on you say "Agent replied", or "Agent asked" when the agent started the thread. The sidebar stays usable while you write a new comment, and the text you typed is kept.
- **Notes on stories.** Each story in a collection can have a short note (what to look at), shown in its header. Agents set them with `set_story_note`.
- **Collection description**, shown next to the collection name.
- **Reorder and remove.** Drag a story's grip, or use its arrow keys, to reorder. Remove a story from its header, with Undo. Drop a story from the sidebar where it should go.
- **Agent tools for building collections:** `find_stories`, `create_collection`, `add_stories`, `remove_story`, `set_story_note`, `set_story_viewport`, `reorder_stories`, `update_collection` and `set_story_positions`. Every result includes the collection link (`url`). Story ids are checked against Storybook's index, and viewport names against the project's viewport list.
- **Agent tools for threads:** `list_threads` (with `waitingOn` to find threads waiting on the agent or the user), `start_thread`, `reply_to_thread`, `resolve_thread` and `reopen_thread`. Each thread says who spoke last (`lastAuthor`) and who is expected to answer (`waitingOn`), and an element thread says whether the collection page found its element (`location.match`: matched, ambiguous with the number of matches, missing, or unchecked), so an agent whose selector matched several elements knows to use a more specific one.
- **A limit on message length:** a comment or reply is at most 10,000 characters, in the file, from the page and from the agent tools. The comment and reply boxes count characters near the limit and won't send past it (the text is kept); the agent tools return an error that says the limit.

### Changed

- **Collection file version 3.** Collections are an ordered list of stories (`items`) with a `view`, an optional `description` and `viewport`, and `threads`. It is the only version read; see **Breaking** above. Sizes and drawings are gone from the format; an item's optional `position` is its place in the Canvas view.
- **Agent tool names.** The 0.1.0 comment tools (`list_canvas_comments`, `add_canvas_comment`, `reply_to_canvas_comment`, `resolve_canvas_comment`, `reopen_canvas_comment`) are replaced by the thread tools above. Results use `itemId`, `stories` and `threadId` instead of frames and comments.
- **Storybook 11 stable.** The peer dependency is `storybook: ^11.0.0`; the addon is built and tested against 11.0.1.
- **Published under `latest`**, no longer under `next`.
- **Storybook's toolbar zoom** is shown on collection pages and zooms the stories; pins and highlights stay on their elements at any zoom, and the thread sidebar keeps its size. The Canvas view uses its own zoom instead.
- Saving a collection, or creating, renaming or deleting another one, no longer reloads the stories on an open collection page.

### Removed

- The free-form board: positions, resizing, pan and zoom, and the 0.1.0 renderer built on HTML-in-Canvas. The Chrome 157 requirement goes with it; collections work in any browser Storybook supports.
- Freehand drawing and the eraser.
- Undo and redo (<kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Z</kbd>). Removing a story shows an **Undo** button instead.

### Known limitations

- Comment mode needs a pointer to pick an element; from the keyboard you can start a thread on a whole story only. Elements inside a shadow root or a nested iframe can't be picked.
- A comment pin can detach from its element when the element's text or accessible name changes and it has no test id or id, and in rare cases attach to an identical look-alike.
- People can't start a thread in the collection as a whole or edit a story's note from the page; agents can (`start_thread`, `set_story_note`), or edit the file.
- After a reorder, <kbd>Tab</kbd> follows the order stories were added in until the page reloads.
- The MCP endpoint has no authentication, like the rest of Storybook's dev server.

See the README for the full list.

## [0.1.0] - 2026-11-25

The first pre-release. Install it with `npm install -D storybook-addon-colab@next`.

### Added

- **Canvases.** A canvas is a board where you lay out live stories side by side. Create, rename, open and delete canvases from **Canvases** in Storybook's toolbar; each canvas is also a sidebar entry under **Canvases**, and its URL survives renames.
- **Live stories on the board.** Drag a story from the sidebar onto the board, or use **Add to canvas** while a story is open. Stories stay interactive. Move, resize and remove them; pan and zoom the board (10% to 400%), and zoom to fit.
- **Comments pinned to elements.** In comment mode, hovering highlights the element under the pointer and clicking pins a comment to it. You can also comment on a whole story or a spot on the board. Comments have replies and are open or resolved.
- **Drawing.** Freehand strokes in six colours and three widths, an eraser, and **Clear drawing**. Strokes stay aligned to the stories at any zoom.
- **Undo and redo** for removing stories, deleting comments, and drawing, erasing and clearing strokes.
- **MCP tools for coding agents.** While `storybook dev` runs, the addon serves an MCP endpoint at `/colab/mcp` on Storybook's own address. An agent can list canvases, read comments with each element's story id, story file, CSS selector, HTML, text and accessible role and name, add comments, reply, resolve and reopen. What the agent writes appears on an open canvas within a second or two.
- **Canvas files.** Each canvas is a JSON file in `.storybook/canvases/` (or the folder set with the `canvasDir` option), so canvases can be committed and reviewed. The format is documented in the README.

### Requirements

- Chrome 157 or later. The board uses [HTML-in-Canvas](https://github.com/WICG/html-in-canvas). Other browsers show a message instead of the board; the rest of Storybook works as usual.
- Storybook 11 (built and tested against `11.0.0-rc.0`) with React and Vite (`@storybook/react-vite`). Other frameworks and builders are untested.
- The dev server. A static build (`storybook build`) has no canvases and no MCP endpoint.
- Node 22.12 or later.

### Known limitations

- All stories on a canvas render in one page, so global CSS from one story affects the others and can affect the board's own controls.
- A comment pin can detach from its element when the element's text or accessible name changes and it has no test id or id, and in rare cases attach to an identical look-alike.
- The MCP endpoint has no authentication, like the rest of Storybook's dev server. Do not expose the dev server on a network you don't trust.
- Only one dev server should use a canvas folder at a time.
- Adding a comment and moving or resizing a story can't be undone. Commenting needs a pointer.

See [Known limitations](https://github.com/winkerVSbecks/addon-colab#known-limitations) and [How comment pins find their element](https://github.com/winkerVSbecks/addon-colab#how-comment-pins-find-their-element-and-when-they-dont) in the README for the full list.

[Unreleased]: https://github.com/winkerVSbecks/addon-colab/compare/v0.6.0...HEAD
[0.6.0]: https://github.com/winkerVSbecks/addon-colab/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/winkerVSbecks/addon-colab/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/winkerVSbecks/addon-colab/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/winkerVSbecks/addon-colab/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/winkerVSbecks/addon-colab/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/winkerVSbecks/addon-colab/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/winkerVSbecks/addon-colab/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/winkerVSbecks/addon-colab/releases/tag/v0.1.0
