# <img src="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/icon.svg" alt="CoLab icon" width="96" height="96" align="center"> CoLab for Storybook

[![Storybook](https://cdn.jsdelivr.net/gh/storybookjs/brand@main/badge/badge-storybook.svg)](https://main--6b084d0ac639954a18641c7a.chromatic.com)

CoLab (`storybook-addon-colab`) adds collections to Storybook. A collection is a set of stories to review together: every state of a component, the screens of a flow, or the stories a change touched. You see them at full size on a canvas you pan and zoom, arranged as a grid, in rows or in columns, or placed where you want them, at the viewports you choose, and you discuss them in threads pinned to an element, a whole story or the collection.

A coding agent connected over MCP can build collections for you ("put every Button state in a collection"), ask you questions on them, and work through your comments: each thread tells it the story file, a CSS selector, the HTML and the text of what you pointed at, which is enough to find the code.

Each collection is a JSON file in your repository, so collections can be committed, reviewed and shared like any other file.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/hero-dark.png">
  <img src="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/hero.png" alt="A collection named Design review in Storybook: the Header and Button stories on the left and the Page story at the Small mobile viewport on the right, at full size on the canvas, a note on the Header story, a comment pin on the Header's Sign up button, the thread sidebar on the right listing the collection's threads by story, and Design review in Storybook's sidebar with its 2 open threads." width="800">
</picture>

## A short walkthrough

1. **Ask your agent to build a collection.** With the agent connected (see [Connect a coding agent](#connect-a-coding-agent)), ask something like "put the Header, Button and Page stories in a collection called Design review, and note what to look at". It finds the stories, creates the collection and gives you its link. The collection also appears in Storybook's sidebar under **Collections**.

   You can build one by hand too: **Collections** in Storybook's toolbar → **New collection…**, then drag stories from the sidebar onto the canvas, or choose **Add stories…** from the collection menu (click the collection's name).

2. **Arrange the stories.** Every story is shown at full size on a canvas you pan and zoom. **Arrange** in the collection toolbar lays them all out once, in the order they read on the canvas: **Grid** (wrapping rows), **Rows** (one story per row) or **Columns** (side by side). Then drag any story by its title bar to where you want it; it snaps to the stories around it.

   <picture>
     <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/arrange-menu-dark.png">
     <img src="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/arrange-menu.png" alt="The Arrange menu open in the collection toolbar: Grid (wrapping rows), Rows (one per row) and Columns (side by side)." width="600">
   </picture>

   <picture>
     <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/canvas-dark.png">
     <img src="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/canvas.png" alt="The Button story being dragged by its title bar on the canvas: it has snapped into line with the Header story above it, and guide lines run along their shared left and right edges and centres." width="800">
   </picture>

3. **Interact with a story.** Stories are paused when they load (animations stopped, no hot reload), so a collection of many stories stays quiet. Press **Live** in a story's header to make it live: click its buttons, type in its inputs, and see code changes hot-reload.

4. **Comment.** Double-click what you want to comment on in a paused preview. A comment box opens there and the story stays paused. Write your comment and press **Comment** to post. You are now inspecting that story: click another element to comment on it too, or press <kbd>Esc</kbd> to stop. See [Comments and threads](#comments-and-threads).

   <picture>
     <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/commenting-dark.png">
     <img src="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/commenting.png" alt="Comment mode: a new pin on the Page story's heading, and the new-thread box beside it reads “Shorter heading? It wraps on phones.”." width="800">
   </picture>

5. **Ask the agent to work through your comments**, for example "fix the open threads on the design-review collection". It lists the threads waiting on it, finds each element in the code, makes the change, replies to say what it changed and resolves the thread. Its replies appear in the open collection at once, and live stories re-render with the change.

6. **Follow the conversation in the thread sidebar.** With **Comments** on, the sidebar shows every thread, grouped by story. Threads waiting on you are marked: **Agent replied** when the agent answered you, **Agent asked** when the agent started the thread and you haven't answered yet. Click one to read and answer it: the canvas centres its pin and the element it is on, or fits the whole story if the thread is about the story.

   <picture>
     <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/thread-dark.png">
     <img src="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/thread.png" alt="The thread sidebar open on the thread about the Sign up button: the user's question, the agent's reply explaining what it changed, and the reply box with Resolve. The Header story is fitted in view beside the sidebar, its pin marked with a ring." width="800">
   </picture>

## Requirements

- **Storybook 11** (`storybook` `^11.0.0`; built and tested against 11.0.1).
- **React with Vite** (`@storybook/react-vite`). Other frameworks and builders are untested.
- **The dev server** (`storybook dev`) to create and change collections. Collections are stored and served by the dev server. A static build (`storybook build`) includes them read-only (see [Collections in a deployed Storybook](#collections-in-a-deployed-storybook)) and has no MCP endpoint.
- **Node 22.12 or later** (required by Storybook 11).
- Any browser Storybook 11 supports.

## Install

```sh
npm install -D storybook-addon-colab
# or
pnpm add -D storybook-addon-colab
# or
yarn add -D storybook-addon-colab
```

Then register it in `.storybook/main.ts`:

```ts
import { defineMain } from '@storybook/react-vite/node';

export default defineMain({
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.@(js|jsx|ts|tsx)'],
  addons: ['storybook-addon-colab'],
});
```

To try unreleased changes, build it from source and install it from the local folder:

```sh
git clone https://github.com/winkerVSbecks/addon-colab
cd addon-colab
pnpm install
pnpm build

# in your Storybook project
pnpm add -D /path/to/addon-colab
```

### Options

Collection files live in `<config dir>/collections`, usually `.storybook/collections/`. To keep them elsewhere, pass `collectionDir`; a relative path resolves against the directory you run Storybook from:

```ts
addons: [{ name: 'storybook-addon-colab', options: { collectionDir: 'design/collections' } }],
```

The folder is created when the dev server starts. You don't need to add it to `stories`: the addon does that itself.

### Collections in a deployed Storybook

A static build (`storybook build`, and so a Storybook published to Chromatic or any static host) includes your collections, read-only. The addon reads the collection files when the Storybook is built and bundles them in, so they appear under **Collections** in the sidebar as they were at build time.

In a deployed Storybook you can pan and zoom a collection, see its stories at their viewports, open a story, and read its threads. Nothing can be changed there: there is no collection server to save to, so moving, resizing, Arrange, viewport menus, removing or adding stories, the collection menu (new, rename, delete) and starting, answering, resolving or reopening threads are not shown, and the page's toolbar says **Read-only**. The MCP endpoint is not part of a static build either.

> [!WARNING]
> **Comment threads are published too.** A deployed Storybook (`storybook build`, Chromatic, or any static host) includes every collection's comment threads, with their replies and authors. Anyone who can see that Storybook can read the comment text. If your threads shouldn't be seen by everyone who can open the deployed Storybook, turn publishing off with `publishCollections: false` (below).

- The **Collections** section is at the top of the sidebar, as on the dev server, even when your project sets its own `storySorts`; your sort still orders everything after it.
- Files that aren't valid collections are left out of the build, with a warning in the build log.
- Collection pages have Chromatic snapshots turned off (`chromatic: { disableSnapshot: true }`): they show other stories, which Chromatic snapshots already.
- To leave collections out of static builds, set `publishCollections` to `false`. The dev server is not affected.

```ts
addons: [{ name: 'storybook-addon-colab', options: { publishCollections: false } }],
```

### Upgrading from 0.1.0

0.2.0 breaks with 0.1.0, with no aliases for the old names; the [CHANGELOG](CHANGELOG.md) has the details.

- **What 0.1.0 called a canvas is now a collection.** The 0.1.0 board (free-size frames on one zoomable surface, and drawing) is gone. A collection shows its stories at full size on a canvas.
- **Move the folder:** collections live in `.storybook/collections/` (`git mv .storybook/canvases .storybook/collections`). The addon option `canvasDir` is now `collectionDir`.
- **Recreate your files.** This version reads collection files with `schemaVersion: 3` only. Older files are listed as broken collections, with an error saying an older version wrote them, and are never upgraded, overwritten or deleted.
- **Reconnect your agent.** The tools `list_canvases`, `get_canvas`, `create_canvas` and `update_canvas` are now `list_collections`, `get_collection`, `create_collection` and `update_collection`, and every tool takes `collectionId`. A thread on the whole collection is `{ "type": "collection" }`.
- **New URLs:** `?path=/story/colab-collection-<id>--collection` (was `colab-canvas-<id>--canvas`). The toolbar menu is **Collections**, and **Add to collection** replaces **Add to canvas**.
- **No Chrome 157 requirement:** any browser Storybook 11 supports works.

## Using a collection

- **Collections** in Storybook's toolbar lists your collections and creates, renames and deletes them. Each collection is also a sidebar entry under **Collections**; its URL stays the same when you rename it. On a collection page Storybook's toolbar is hidden: the collection toolbar replaces it.
- **In Storybook's sidebar**, the **Collections** row has the Category icon and each collection has the Grid icon (the same icons as in the addon's menus), in the tree and in search results. A collection with open threads shows how many after its name (99+ above 99); one with none shows no number. The number updates as threads are opened and resolved, without a reload, and screen readers hear it with the name ("Design review, 2 open threads"). Search results show the icon but not the number.

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/sidebar-dark.png">
    <img src="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/sidebar.png" alt="Storybook's sidebar: the Collections row with the Category icon, and under it the Design review collection with the Grid icon and the number 2 for its two open threads." width="300">
  </picture>

- The **collection toolbar** shows the collection's name, its description (an agent can set one; hover to read all of it) and how many stories it has. On the right are **Arrange**, a divider, then **Comments** with the open thread count. In a narrow toolbar the buttons show only their icons; their tooltips name them.
- **The collection menu.** Click the collection's name to open it: **Add stories…**, **Rename…**, **Delete…**, the other collections to switch to, and **New collection…**. **Add stories…** opens a search over your project's stories; the ones you check go to the end of the collection.

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/collection-menu-dark.png">
    <img src="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/collection-menu.png" alt="The collection menu open from the collection's name, Design review: Add stories, Rename, Delete, the Design review collection checked, and New collection." width="600">
  </picture>

- **Adding stories.** Drag a story from Storybook's sidebar and drop it on the canvas where it should go. **Add stories…** in the collection menu adds several at the end. **Add to collection** in Storybook's toolbar (shown while a story is open) adds that story to the end of a collection you pick. Its **New collection…** creates a collection with the story already in it, so the first story needs no collection made beforehand. A story can be in a collection more than once, for example at two viewports.
- **Each story's header** has a move handle shown on keyboard focus, the story's title, its open thread count, its viewport menu, **Live** or **Pause**, an **Open** button, and **✕** to remove it from the collection. Removing shows an **Undo** button for 10 seconds. The controls show while the pointer is over the story, when it is selected, or when keyboard focus is in it; the thread count, a temporary width, **Live** or **Pause** and **Open** always show.
- **Select a story** by clicking its title or paused preview, or pressing <kbd>Enter</kbd> on the title. Hold <kbd>Shift</kbd> and click to toggle individual stories. Drag on the empty canvas to select intersecting stories, holding <kbd>Shift</kbd> to extend the selection. The last selected story gets a shareable `&frame=<item id>` in the URL. <kbd>Delete</kbd> or <kbd>Backspace</kbd> removes a single selected story. Press <kbd>Esc</kbd> or click the empty canvas to clear the selection.
- **Open a story** in Storybook by double-clicking its title or with its **Open** button. Storybook's toolbar then shows **Back to <collection>**, which returns to the canvas with that story selected.
- **Order.** A collection's stories have an order: at first, the order they were added in. The canvas lays out stories you haven't placed in that order. **Arrange** lays every story out in its current reading order on the canvas (top to bottom, then left to right) and saves that as the new order, so tabbing through the stories and grouping threads by story follow it. An agent can change the order too (`reorder_stories`).
- **Notes.** A story can have a short note (what to look at), shown under its header. Notes are set by an agent (`set_story_note`) or in the file; the page doesn't edit them yet.
- **Paused and Live.** Stories load paused: Storybook's `freeze=finished` mode, with animations stopped and no hot reload. Paused stops JavaScript animations too (animation frames, timers, video and SVG animations), including loops started by libraries your `.storybook/preview` imports. Work in Web Workers keeps running. A paused story doesn't respond to presses or typing, and its scripts don't see the pointer (CSS hover styles still show), but tools that pick an element on the page (devtools' inspector, an AI app's commenting tool) can still pick its elements. Press **Live** to reload that story with interaction, play functions and hot reloading enabled. Press **Pause** to freeze it again. Playback resets when you reload the collection.
- **Loading.** Each story renders in its own iframe, like on its own Storybook page. Only stories near the visible part of the canvas are loaded (a few at a time); stories far away are unloaded and keep their size.
- **Zoom.** The canvas has its own zoom (see [The canvas](#the-canvas)). Storybook's zoom is set to 100% when a collection opens and stays there, so there is only one zoom. Pins and highlights stay on their elements at any zoom, and the thread sidebar keeps its size.
- A story whose file was deleted or renamed shows **This story no longer exists** with a **Remove** button, and comes back by itself when the file returns. A story that fails to load shows the error and a **Retry** button.
- Everything you change is saved to the collection file at once. A change made elsewhere (another tab, the agent, a hand edit) shows up in an open collection without a reload, and without reloading the stories that didn't change.
- Storybook 11 marks a collection you have edited as new or modified in the sidebar, the same as a story file you changed, because each collection is a file in your repository.

### Viewports

By default a story is 480 pixels wide and as tall as it renders. You can render stories at a viewport instead:

- **One story:** the viewport menu in its header sets that story apart, ahead of the collection's viewport. While a story has its own choice, the menu's button is in the accent colour and the menu says so; **Use collection viewport** removes the choice (**Use story's viewport** when its story file sets one, which then applies). When the story itself is narrower than 400 pixels the button shows only its icon, so the title keeps room. This goes by the story's width, not the size it is drawn at: a Tablet story still shows its viewport's name when the canvas is zoomed out. Choosing here also resets that story's temporary width.
- **Every story:** **Apply to all stories** in any story's viewport menu gives every story the viewport that story renders at. It saves it as the collection's viewport and clears each story's own choice in this collection (set in its header, or by an agent), in the same save. Only stories that set a viewport in their story file keep it; the menu says how many. It is disabled while every story already renders at that viewport. **Apply Auto to all stories** does the same with no collection viewport (**Auto**, 480 pixels wide); it is shown only while that story isn't at Auto. Both also reset any temporary widths (see [The canvas](#the-canvas)); **Reset temporary widths**, in the same menu while a story has one, resets them without saving anything.

A story's viewport menu is how a viewport is saved in the collection file, for everyone who opens it. A story's width handle only tries a width in your browser tab.

The menu lists your project's Storybook viewports (the toolbar's list: `parameters.viewport.options`, or Storybook's defaults when you haven't set any) and takes a **custom width** from 40 to 4000 pixels. Viewports without a pixel width, such as `100%`, aren't offered.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/viewport-menu-dark.png">
  <img src="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/viewport-menu.png" alt="A story's viewport menu open in its header: Use collection viewport, Storybook's default viewports (Small mobile, Large mobile, Tablet, Desktop) with their sizes, a field for a custom width, and Apply to all stories." width="600">
</picture>

Which viewport a story renders at, first match wins:

1. A temporary width from the story's width handle (in your browser tab only, never saved).
2. The viewport chosen for that story in the collection.
3. The story's own viewport, when it sets one (`globals: { viewport: { value: 'mobile1' } }` on the story or its meta, or the project's `initialGlobals`). A rotated viewport reads, for example, "Small mobile (rotated)".
4. The collection-wide viewport.
5. The default width, 480 pixels.

A choice that names a viewport no longer in your project's list is skipped, and the next rule applies.

A viewport sets the story's width; its height is the story's own unless you set one on the canvas (see [The canvas](#the-canvas)).

The story is loaded with Storybook's `viewport` global set to the chosen viewport, so the story's own tooling sees it too. Storybook's own rule still applies inside the story: a story that sets its own viewport keeps reading its own value from `globals.viewport`, even when a collection choice for that story changes its width.

### The canvas

Every collection shows its stories at full size on a surface you can pan and zoom. At 100% zoom a story is the same size as on its own page, pixel for pixel. Each story sits where you put it; stories you haven't placed are laid out in the collection's arrangement, in list order, below the ones you have.

- **Arrange** in the collection toolbar lays every story out once, in the order they read on the canvas now (top to bottom, then left to right): **Grid** (rows of up to four that wrap), **Rows** (one story per row, left edges aligned) or **Columns** (side by side, tops aligned). It saves that reading order as the collection's order, saves the arrangement and clears every story's position in one save, then zooms to fit; arranging again changes nothing. It is an action, not a mode: drag any story anywhere afterwards.
- **Pan** with the wheel or a trackpad, or hold <kbd>Space</kbd> or the middle mouse button and drag across the canvas, including stories. Use <kbd>H</kbd> for the hand tool and <kbd>V</kbd> to return to selection. With the canvas focused, the arrow keys pan too.
- **Zoom** with a pinch, <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+wheel (around the pointer), or the zoom panel in the canvas's bottom-right corner: zoom out, the zoom level (click for 100%), zoom in, and zoom to fit every story. <kbd>Tab</kbd> reaches the panel after the last story. Keys, with the canvas focused: <kbd>+</kbd> and <kbd>-</kbd>, <kbd>0</kbd> for 100%, <kbd>Shift</kbd>+<kbd>1</kbd> to fit. Zoom only scales the picture: each story keeps rendering at its own width.
- **Background.** The paintbrush button at the end of the zoom panel opens **Canvas background**: **Show dots** turns the dot grid on or off, and **Background** sets the colour behind the stories: **Theme** (Storybook's theme, the default), **White**, **Light grey**, **Dark grey** or **Black**. On a fixed colour, story titles and the zoom panel use the light or dark theme that reads on it. It is your own setting, kept in this browser for every collection; it is never saved in the collection file.
- **Move a story** by dragging its title bar (hold <kbd>Shift</kbd>, before or during the drag, to move it only across or only up and down, whichever way you drag further), or focus its grip and press the arrow keys (10 pixels; 50 with <kbd>Shift</kbd>). The new position is read out. Drop a story from Storybook's sidebar where you want it on the canvas.
- **Snapping.** While you drag a story, it snaps to the edges and centres of the stories around it when it comes within 8 screen pixels (at any zoom), and guide lines show what it lines up with. Hold <kbd>Alt</kbd>/<kbd>⌥</kbd>, before or during the drag, to place it freely. Arrow-key moves don't snap.
- **Try a story at another width** with the handle on its right edge. Drag it, or focus it and press <kbd>←</kbd>/<kbd>→</kbd> (10 pixels; 50 with <kbd>Shift</kbd>) or <kbd>Page Up</kbd>/<kbd>Page Down</kbd> for the next larger or smaller viewport. The story really re-lays out at that width (it isn't scaled). While you drag, the width snaps to one of your viewports or to the left or right edge of another story, whichever is nearer (within 8 screen pixels); the width shows, with the viewport's name or a guide line on the shared edge. Hold <kbd>Alt</kbd>/<kbd>⌥</kbd> to drag without snapping, and press <kbd>Esc</kbd> to cancel the drag. Keyboard steps don't snap to edges. The story doesn't move while you resize it.
  The width is **temporary**: it is only in your browser tab and is never saved, so other people, other tabs and agents don't see it. While a story has one, its title bar shows the width (and the viewport's name when the width is one of your viewports and the story is at least 560 pixels wide) with a reset button that puts it back at its saved viewport; **Reset temporary widths** in any story's viewport menu resets every story. A reload or a new tab starts without any (unlike the pan and zoom, which the tab remembers), so a temporary width never hides a viewport saved meanwhile. To keep a width, choose it in the story's viewport menu: that saves it and clears the temporary width. A viewport saved anywhere else clears it the same way, so the saved choice always shows: by an agent (`set_story_viewport` clears that story's, `update_collection { viewport }` every story's) or in another tab.
  A temporary width changes only the frame's width: inside the story, Storybook's `viewport` global stays the saved viewport, so a story that reads that global (rather than a media query or its own width) still sees the saved one.
- **Set a story's height** with the handle on its bottom edge. Drag it, or focus it and press <kbd>↓</kbd>/<kbd>↑</kbd> (10 pixels; 50 with <kbd>Shift</kbd>). The story scrolls inside that height. While you drag, the bottom edge snaps to the top or bottom edge of another story, with a guide line, and the height snaps to the story's own height, labelled **Fit**, whichever is nearer (within 8 screen pixels). Hold <kbd>Alt</kbd>/<kbd>⌥</kbd> to drag without snapping, and press <kbd>Esc</kbd> to cancel. Unlike a width, the height is **saved** in the collection file, for everyone. Release at **Fit**, double-click the handle or press <kbd>Home</kbd> on it to remove it, so the story is as tall as it renders again. The **corner** handle at the bottom right sets both at once: a temporary width and a saved height.
- <kbd>Tab</kbd> goes through the stories in reading order (top to bottom, then left to right), and the canvas pans to whatever gets focus.
- **Comments.** Pins stay on their elements at any pan and zoom. Opening a thread centres its pin together with its element, at 100% zoom or closer; a thread on a whole story fits the story (see [The thread sidebar](#the-thread-sidebar)). In comment mode the wheel scrolls a scrollable box inside a story before it pans the canvas.
- **Undo and redo** layout changes with <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Z</kbd> and <kbd>Shift</kbd>+<kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Z</kbd> (or <kbd>Ctrl</kbd>+<kbd>Y</kbd>): moving a story (quick arrow-key steps undo together), a temporary width, a height (the bottom edge, or its keys), a corner drag (its width and height in one step), a viewport chosen in a menu (**Apply to all stories** too, with the temporary widths it cleared and the stories it moved out of each other's way, in one step), **Arrange** (every story goes back where it was) and removing a story. A message says what was undone. Undo covers the changes you made on this page since it loaded; it puts back only what that change changed, so edits made meanwhile by an agent or in another tab stay. It doesn't apply while you type in a field, which has its own undo.
- **What is saved.** Positions are saved in the collection file when you move or drop a story; the first move also saves every other story where it is shown, so nothing jumps. **Arrange** saves the reading order and the arrangement and clears the positions. A story's height is saved when you release its height or corner handle (or stop pressing keys on it). Opening a collection, panning, zooming and the width handle write nothing. The pan and zoom are remembered for the browser tab (temporary widths are not: a reload clears them); the first time, the canvas zooms to fit, never past 100%.

## Comments and threads

A thread is a conversation pinned to one of three places:

- **An element inside a story**: a button, a heading, a row. Its pin sits at the element's top-right corner and follows it as the story re-renders.
- **A whole story**: its pin sits where you clicked, or at the story's top-left corner.
- **The collection as a whole**: no pin; it is listed under **Whole collection** in the sidebar. Agents start these (`start_thread` with `{ type: "collection" }`).

### Adding a comment

1. Pins are visible by default. Double-click a paused preview to inspect just that story: the composer opens on what you double-clicked, and the story stays paused. Or press <kbd>I</kbd> on its title to make it live and inspect it, while clicks still pick elements. Press <kbd>Esc</kbd> after closing the composer to exit inspection; the story stays paused or live, as it was. For collection-wide commenting, turn on **Comments** or press <kbd>C</kbd> to open the sidebar.
2. Point at what you want to comment on. The highlight shows what a click would pick, with a label such as `button “Sign up”`. Interactive elements win over what is inside them: pointing at a button's icon picks the button. Hold <kbd>Alt</kbd>/<kbd>⌥</kbd> to pick the exact element under the pointer instead.
3. Click. A new pin marks the spot and a box opens beside it. Write your comment and press **Comment** or <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Enter</kbd>. **Cancel** throws the draft away.

   You can pan and zoom while the composer is open. Clicking outside dismisses an empty draft, including a draft containing only spaces. A draft with text stays available at its pin until you post or cancel it.

   A comment or reply can be up to 10,000 characters (about 1,500 words). From 9,000 characters the box counts them; past 10,000 it says how many characters are over, and **Comment** or **Reply** (and <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Enter</kbd>) do nothing until the text is shorter, so nothing you typed is lost. Split a long comment into a comment and replies.

4. To comment on a whole story, click its empty area, or press <kbd>Tab</kbd> until the story is focused and press <kbd>Enter</kbd> or <kbd>Space</kbd>.

Press <kbd>C</kbd>, or <kbd>Esc</kbd> once no thread is open, to turn Comments off: comment mode ends and the sidebar closes. Outside comment mode, pins stay visible and clicking one opens its thread and turns Comments on. On a live story, clicks go through the pins to the story, so it works as usual; open those threads from the sidebar, or from their pins in comment mode.

### The thread sidebar

**Comments** in the collection toolbar shows the sidebar and turns on comment mode together, and hides both; the sidebar's close button turns both off too. A collection page opens with Comments off. The sidebar lists threads grouped by **Whole collection**, then each story in collection order, then **Removed stories**, with open threads first. Filters: **Open**, **Waiting on me** (the agent spoke last: marked **Agent replied**, or **Agent asked** on a thread the agent started), **Resolved** and **All**, each with its count.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/threads-dark.png">
  <img src="https://raw.githubusercontent.com/winkerVSbecks/addon-colab/main/assets/screenshots/threads.png" alt="The thread sidebar: the Open filter selected, the thread on the Header's Sign up button marked Agent replied, and the agent's question on the Button story marked Agent asked." width="600">
</picture>

Click a thread, or a pin on the page, to open the conversation: every message with its author and time (the agent's are marked in purple), a reply box, and **Resolve** or **Reopen**. Opening a thread, from the list or with <kbd>J</kbd>/<kbd>K</kbd>, pans and zooms the canvas to centre its pin together with its element beside the sidebar (at 100% zoom or closer, and loading the story if needed), scrolls the element into view inside the story, and marks its pin with a ring. If the element can't be found, it fits the story instead. A thread on a whole story fits the story; a thread on the collection or on a removed story leaves the canvas where it is.

### Keyboard shortcuts

Press <kbd>⌥</kbd>/<kbd>Alt</kbd>+<kbd>.</kbd> to hide Storybook's toolbar, sidebar, and addon panel. Press it again to restore their prior visibility and sizes. On collection pages it also hides the collection toolbar, floating zoom controls, and comment sidebar, leaving the canvas and its story state intact.

On a collection page:

| Keys                                                                                     | Where                                                        | What                                                                 |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------- |
| <kbd>C</kbd>                                                                             | the collection page, or a live story with focus              | Turn Comments (the sidebar and comment mode) on or off               |
| <kbd>Esc</kbd>                                                                           | the collection page                                          | Close the open thread or the new-thread box, then turn Comments off  |
| <kbd>Enter</kbd> / <kbd>Space</kbd>                                                      | a focused story, in comment mode                             | Start a thread on the whole story                                    |
| Hold <kbd>Alt</kbd>/<kbd>⌥</kbd>                                                         | comment mode                                                 | Pick the exact element under the pointer                             |
| <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Enter</kbd>                                            | in a comment or reply box                                    | Send it                                                              |
| <kbd>J</kbd> / <kbd>K</kbd>                                                              | the collection page, not while typing                        | Next / previous open thread, fitted in view                          |
| <kbd>↑</kbd> / <kbd>↓</kbd>                                                              | the sidebar's list                                           | Move between threads                                                 |
| <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Z</kbd>                                                | the collection page, not while typing                        | Undo the last layout change or removal                               |
| <kbd>Shift</kbd>+<kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Z</kbd>, <kbd>Ctrl</kbd>+<kbd>Y</kbd> | the collection page, not while typing                        | Redo                                                                 |
| Arrow keys                                                                               | a story's grip                                               | Move the story (<kbd>Shift</kbd> for larger steps)                   |
| Hold <kbd>Alt</kbd>/<kbd>⌥</kbd>                                                         | while dragging a story or a resize handle                    | Turn snapping off                                                    |
| Hold <kbd>Shift</kbd>                                                                    | while dragging a story                                       | Move it only horizontally or only vertically                         |
| Arrow keys, <kbd>Page Up</kbd> / <kbd>Page Down</kbd>                                    | a story's width handle                                       | Try another width; jump to the next or previous viewport (not saved) |
| <kbd>↓</kbd> / <kbd>↑</kbd>, <kbd>Home</kbd>                                             | a story's height handle                                      | Set its height (saved); back to the story's own height               |
| <kbd>+</kbd> / <kbd>-</kbd>, <kbd>0</kbd>, <kbd>Shift</kbd>+<kbd>1</kbd>                 | the focused canvas                                           | Zoom in or out, 100%, zoom to fit                                    |
| Arrow keys                                                                               | the focused canvas                                           | Pan                                                                  |
| Hold <kbd>Space</kbd> and drag                                                           | the canvas                                                   | Pan, over stories too                                                |
| <kbd>↓</kbd>, <kbd>Enter</kbd> or <kbd>Space</kbd>                                       | the collection's name, Arrange or the viewport menu's button | Open the menu                                                        |
| Arrow keys, <kbd>Home</kbd>, <kbd>End</kbd>                                              | an open menu                                                 | Move between items; <kbd>Enter</kbd> chooses, <kbd>Esc</kbd> closes  |

Inside a live story you can type and use its controls. Space-drag and middle-drag still pan the canvas over the preview. Focus the collection to use its shortcuts.

### How comment pins find their element, and when they don't

Stories re-render, so a pin has to find its element again each time. A pin stays attached only when there is evidence that it is the same element: the same role and accessible name, or else the same tag and text, and, for elements that have look-alikes in the story, the same row or ancestor text. A stable `data-testid` or hand-written `id` also counts. Otherwise the pin detaches: it moves to its story's top-left corner and is drawn with a dashed outline. It usually re-attaches by itself when the element comes back.

**For reliable pins, give important elements a stable `data-testid` or `id`.**

A pin can attach to the wrong element when:

- Rows use index-based test ids or ids (``data-testid={`delete-${i}`}``). After a row above is removed, the pin follows the id to a different row. Use ids based on the data instead.
- Numbered repeated groups ("Passenger 1", "Passenger 2", "Passenger 3") renumber after one is removed: pins on the groups below shift by one group.
- A unique element is replaced by another with the same role and name elsewhere: the next tab's "Save", the next wizard step's "Next", another row's open-menu "Delete", or a dialog's "Close" after a banner's "Close" is dismissed. The pin follows it.
- Identical look-alikes have nothing to tell them apart, and one is removed while another is added in the same render.
- The pinned element goes away and a look-alike takes over its exact class.
- Another row's text becomes exactly the pinned row's text.
- The thread was saved before look-alike tracking existed: it is treated as unique.

A pin detaches (and usually re-attaches by itself) when:

- The element's text or accessible name changes and it has no test id or hand-written id. That includes an agent renaming it because a thread asked for it. There is no action to re-pin a thread; it still shows the original target.
- Text elsewhere in the pinned element's row or card changes for a while: a count, an expanded section, or the row's own open menu.

Also:

- A pin whose element is scrolled out of view inside the story (in a scrolling list, say) is dimmed on the edge of that list. Opening its thread scrolls the list to it.
- A thread an agent starts with only a CSS selector attaches when the selector matches exactly one element; the page then fills in the element's HTML, text, role and name in the file, so from then on it is matched like any other. When the selector matches several elements, the pin is put on none of them: it shows on its story and says how many elements the selector matches.
- The agent tools report what the open collection page last found for each element thread (`location.match`), but only after a collection page has shown the pin since Storybook started, and only in the dev server's memory.

## Connect a coding agent

While `storybook dev` is running, the addon serves an MCP endpoint (streamable HTTP) at `/colab/mcp` on the same address and port as Storybook, for example `http://localhost:6006/colab/mcp`. Use the port your Storybook runs on.

**Claude Code:**

```sh
claude mcp add --transport http storybook-colab http://localhost:6006/colab/mcp
```

**Claude Code project config (`.mcp.json`)**, and other clients that use the same `mcpServers` shape:

```json
{
  "mcpServers": {
    "storybook-colab": {
      "type": "http",
      "url": "http://localhost:6006/colab/mcp"
    }
  }
}
```

**VS Code (`.vscode/mcp.json`):**

```json
{
  "servers": {
    "storybook-colab": {
      "type": "http",
      "url": "http://localhost:6006/colab/mcp"
    }
  }
}
```

**Cursor (`.cursor/mcp.json`):**

```json
{
  "mcpServers": {
    "storybook-colab": {
      "url": "http://localhost:6006/colab/mcp"
    }
  }
}
```

The path is different from `@storybook/addon-mcp`'s `/mcp`, so both addons can be installed together. The agent only reads threads when you ask it to; nothing is pushed to it. The server's instructions tell the agent how to build a collection and how to work through feedback, so a short request is usually enough.

### Tools

The server has 16 tools:

| Tool                  | What it does                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_collections`    | Every collection with its id, name, arrangement (also as `view`, deprecated), link (`url`), story count and open/total thread counts. Files in the collection folder that are not valid collections are listed under `invalid`, with the reasons.                                                                                                                                                                         |
| `get_collection`      | One collection: name, description, arrangement (also as `view`, deprecated), viewport, link, its stories in order (item id, story id, title, story file, note, viewport, position) and every thread with its location, replies and who spoke last.                                                                                                                                                                        |
| `find_stories`        | Searches Storybook's story index. Every word of the query must appear in the story id, component title, story name or story file. Returns story ids with title, name and story file.                                                                                                                                                                                                                                      |
| `create_collection`   | Creates a collection with a name, an optional description, arrangement (`view`) and viewport, and stories in order, each with an optional note and viewport. Every story id must be in Storybook's index; unknown ids are named, with stories of the same component suggested, and nothing is written.                                                                                                                    |
| `add_stories`         | Adds stories to a collection, at the end or at an index.                                                                                                                                                                                                                                                                                                                                                                  |
| `remove_story`        | Removes one story (by item id). Its threads are kept and say the story is no longer in the collection.                                                                                                                                                                                                                                                                                                                    |
| `set_story_note`      | Sets or removes the note shown with one story (up to 500 characters).                                                                                                                                                                                                                                                                                                                                                     |
| `set_story_viewport`  | Sets the viewport one story renders at, ahead of its own and the collection's; `null` resets it.                                                                                                                                                                                                                                                                                                                          |
| `reorder_stories`     | Puts stories in the order of the given item ids; stories not listed keep their order after them.                                                                                                                                                                                                                                                                                                                          |
| `set_story_positions` | Places stories on the canvas: `{ itemId, position: { x, y } }`, the top-left corner of the story in pixels at 100% zoom; `null` lets the page lay it out in the arrangement. One write for all of them. `create_collection` and `add_stories` take a `position` per story too.                                                                                                                                            |
| `update_collection`   | Changes a collection's name, description or collection-wide viewport, or arranges its stories: `view` (`grid`, `rows` or `columns`) puts the list in reading order, saves the arrangement and clears every position, as **Arrange** does. With `applyToAll: true` it also clears every story's own viewport in the collection in the same write, as **Apply to all stories** does; without it, those stories keep theirs. |
| `list_threads`        | Threads, oldest first, in one collection or all of them, filtered by `status` (`open`/`resolved`), `author` (who started it) or `waitingOn`: `"agent"` lists open threads where the user spoke last, `"user"` those where the agent did.                                                                                                                                                                                  |
| `start_thread`        | Starts an open thread written by the agent, anchored to a story (`{ type: "story", itemId }`), an element (`{ type: "element", itemId, target: { selector } }`), the collection (`{ type: "collection" }`) or the same place as another thread (`{ type: "sameAs", threadId }`).                                                                                                                                          |
| `reply_to_thread`     | Adds a reply written by the agent. Does not change the thread's status.                                                                                                                                                                                                                                                                                                                                                   |
| `resolve_thread`      | Marks a thread resolved. Resolving a resolved thread changes nothing and keeps its original `resolvedAt`.                                                                                                                                                                                                                                                                                                                 |
| `reopen_thread`       | Marks a resolved thread open again.                                                                                                                                                                                                                                                                                                                                                                                       |

- Every result that names a collection includes its link (`url`), built from the address the agent connected to.
- Each thread says who started it (`author`), who spoke last (`lastAuthor`, `lastMessageAt`) and, while it is open, who is expected to answer (`waitingOn`).
- Everything the agent writes is marked `author: "agent"` and shows in an open collection at once.
- **Viewports** are given by key or name (`"mobile1"` or `"Small mobile"`) or as a width in pixels (`390`, or `"390px"`), from 40 to 4000. The tools check names against the viewport list a collection page last reported to the dev server; until a collection page has been opened since Storybook started, they check against Storybook's default list and say so. The list in the tool descriptions is the one known when the agent lists the tools, so an agent that listed them before you opened a collection may see Storybook's defaults there. An unknown name is rejected, the error names the valid ones, and nothing is written.
- Errors come back as text starting with a code, such as `NOT_FOUND:` or `INVALID_INPUT:`.

### What a thread's location contains

Every thread returned by the tools has a `location`. For a thread on an element:

```json
{
  "type": "element",
  "itemId": "item-header01",
  "inCollection": true,
  "storyId": "example-header--logged-out",
  "title": "Example/Header",
  "storyFile": "./src/stories/Header.stories.ts",
  "selector": "button.storybook-button--secondary",
  "role": "button",
  "name": "Log in",
  "text": "Log in",
  "html": "<button type=\"button\" class=\"storybook-button storybook-button--small storybook-button--secondary\">Log in</button>",
  "match": { "state": "matched" }
}
```

- `storyFile` is the story's import path; `selector` is a CSS selector relative to the story's root element.
- `html` and `text` are the element's markup and text when the thread was started, each cut to 2000 characters.
- `role` and `name` are the element's accessible role and name, when it has them.
- `context` is added when the story has several elements that look the same (each row's "Delete"): it is the text of the nearest ancestor that tells this one apart, such as its row.
- `inCollection` is `false` when the story has since been removed from the collection; the location still names the story.
- `match` is what a collection page found for the element when it last showed the pin: `matched` (the pin is on it), `ambiguous` with `matches` (the selector matches that many elements, so the pin is on none of them; start a new thread with a more specific selector), `missing` (no element matches, the one that does has another role, or the element is gone), or `unchecked` (no collection page has shown the pin since Storybook started).

A thread on a whole story has `type: "story"`, `itemId`, `inCollection`, `storyId`, `title`, `storyFile` and, if it was pinned at a spot, `offset: { x, y }` from the story's top-left corner. A thread in the collection has `type: "collection"` and nothing else.

The location describes the element as it was when the thread was started. It does not say whether the pin is currently attached on the page (see [How comment pins find their element](#how-comment-pins-find-their-element-and-when-they-dont)).

### Security

The endpoint has no authentication, like the rest of Storybook's dev server. Anything that can reach the dev server can read and write your collections through it.

- With the default host, Storybook listens on your machine only. The endpoint also refuses browser requests whose `Origin` is not an allowed host, so a web page on another site can't call it through your browser.
- **If you run Storybook with `--host 0.0.0.0` and no `core.allowedHosts`, Storybook accepts every host name.** Then anyone on your network can read and write collections, and so can a web page using DNS rebinding, because the Origin check accepts every host too. Listing the host names you use blocks DNS rebinding and requests made under other host names:

  ```ts
  export default defineMain({
    // …
    core: { allowedHosts: ['my-laptop.local'] },
  });
  ```

  `allowedHosts: true` turns the check off entirely; avoid it.

  `allowedHosts` does not make the endpoint private: anyone who can reach your machine's IP address can still read and write collections. Do not use `--host 0.0.0.0` on a network you don't trust.

### Guide the visible local Storybook

For a private review, opt in when starting Storybook on the Mac. Leave exactly one manager tab visible at `http://127.0.0.1:7178/`. There is no pairing step. Restart without the flag to turn guidance off.

```sh
COLAB_GUIDANCE=1 node_modules/.bin/storybook dev --host 127.0.0.1 --exact-port -p 7178 --ci
```

From the same project directory and OS account, use Storybook's attached tools CLI. Use `find_stories` or `get_collection` for IDs. Replace these example IDs and widths with your own.

```sh
export COLAB_GUIDANCE=1
node_modules/.bin/storybook tools --attach --port 7178 colab-guide --help
node_modules/.bin/storybook tools --attach --port 7178 --json colab-guide show-story --storyId page--home
node_modules/.bin/storybook tools --attach --port 7178 --json colab-guide show-story --storyId page--home --anchorKind heading --anchor "Recent activity"
node_modules/.bin/storybook tools --attach --port 7178 --json colab-guide show-collection --collectionId review
node_modules/.bin/storybook tools --attach --port 7178 --json colab-guide show-collection --collectionId review --itemId item-3 --viewport 390 --anchorKind id --anchor activity
```

The CLI returns `confirmed: true` only after the visible manager acknowledges the exact target. The direct local `node node_modules/storybook-addon-colab/dist/guide.js PORT story STORY_ID` and `… PORT collection COLLECTION_ID` commands return `ok: true` and `visible: true` instead.

Both forms accept `heading` plus an exact accessible name or `id` plus a stable HTML ID. A jump scrolls or moves the collection camera once and outlines the target for three seconds. It leaves paused frames paused. Guidance uses Storybook 11's embed setting during standalone story selection to skip play. Stories that require play to mount may time out.

- A missed target can leave the requested story open. The guide never tries a different heading, frame or width.
- Visibility means the browser reports a visible top-level manager on this exact origin. Other windows count even when unfocused. No visible tab, several visible tabs, a nonresponding manager or a change of tabs fails the request. Reload a disconnected manager after restarting the server.
- Commands expire in ten seconds. Only trusted local code should use this mode. Both CLI forms share the same owner-private Unix socket. The toolset rejects SDK and MCP transport. Guidance is unavailable through the collection MCP endpoint. Sandboxed clients need local socket access. No guidance endpoint runs in a static build.

#### Walk through pinned comments

Open the collection first. For a foreground tour, supply its ID and an ordered list of up to 20 thread IDs from that collection. Use the same project directory, account and opt-in as above.

```sh
COLAB_GUIDANCE=1 node node_modules/storybook-addon-colab/dist/guide.js 7178 tour-session review pin-a,pin-b
```

Send one JSON line at a time. Wait for each confirmed pin and use its ID as the next `from`. Resolved stops are skipped. A missing or ambiguous target fails the move.

```jsonl
{"seq":1,"action":"show","pin":"pin-a"}
{"seq":2,"action":"next","from":"pin-a"}
{"seq":3,"action":"end"}
```

Use `previous` to go back. While viewing a tour, use the left and right arrow keys outside story controls and text fields, or Escape to leave it. End the session when done. It expires after 90 seconds idle or 10 minutes total.

Only with approval to resolve the prior thread, include `"resolve":"pin-a"` in the second line. The write starts after the new target is confirmed. Wait for a separate `"resolution":"confirmed"` result before reporting the change. Each sequence number runs at most once.

An authorized local stdio client can substitute `tour-mcp` for `tour-session` to keep one foreground attachment open. Call `tour_turn` with the same fields and check `tour_resolution` by sequence number before ending. This process has no remote listener and does not register itself with any host.

To continue into a second collection, append its ID and thread list to either invocation. Pin IDs must be unique across the route, with at most 20 in total.

```sh
COLAB_GUIDANCE=1 node node_modules/storybook-addon-colab/dist/guide.js 7178 tour-session first pin-a,pin-b second pin-c,pin-d
```

CoLab prioritizes the current story, then the next and previous stories, moving outward to at most five distinct frames. One of those frames can belong to the other collection. The manager confirms a move against the rendered target in the visible collection. Ending the tour releases the reservations. This timing excludes any delay connecting a client to the machine.

## Canvas performance

Pan and zoom use a single camera transform. Manual gestures save the last view after 150 ms of quiet or when leaving the canvas. Back can reuse the mounted canvas within a preview. A page reload still creates new documents.

Two independent options are available in local development on `--host 127.0.0.1`. Both default to off. Static builds install neither service.

### Park Live stories

Use `COLAB_PARK_LIVE=1` to retain edited Live documents and drafts when changing collections. Hidden Live frames suspend function timers, animation frames, running document animations and playing file media. Returning resumes pending timers with their remaining delay. Closing Live when done frees capacity. Each retained Live document costs memory. This does not stop workers, network activity, string timers or asynchronous tasks that run outside those APIs.

### Image overviews for public fixtures

Use only with deterministic public stories whose complete rendering inputs you control. Keep stories with private data, user input, remote resources, sign-in, variable content or untracked dependencies on real frames. The project owns capture and must verify the output. A cold browser capture can cost more than rendering the story. For large canvases prepare the approved images in memory before review.

1. Copy [the example renderer](examples/overview.mjs) into your project, with `playwright-core` available in development. The example runs a fresh local headless Chromium for a requested frozen projection. It requires an identical browser user agent, device scale, color scheme and motion preference. Use a matching renderer for headed profiles. Do not override a user agent to bypass a mismatch.
2. Supply the provider in `.storybook/main`. Configure the full story viewport and exact globals used in the collection, plus the complete project-relative dependency list. For example, with the repository's button story and a 400 × 200 frame, use the following options.

```js
import { publicOverviews } from '../examples/overview.mjs';

const overview = publicOverviews({
  executablePath: process.env.CHROME,
  agent: process.env.OVERVIEW_USER_AGENT,
  dpr: 1,
  motion: false,
  scheme: 'light',
  frames: [{
    storyId: 'example-button--primary',
    width: 400,
    height: 200,
    viewport: '400-100pct',
    revision: 'v1',
    dependencies: ['src/stories/Button.stories.ts', 'src/stories/Button.tsx', 'src/stories/button.css'],
    levels: [{ zoom: 0.25, dx: 0, dy: 0 }, { zoom: 0.5, dx: 0, dy: 0 }],
  }],
});

// Use this entry in addons.
const addon = { name: 'storybook-addon-colab', options: { overview } };
```

3. Start with `COLAB_OVERVIEW=1 storybook dev --host 127.0.0.1 --port 6006`. Leave the flag unset to return to the regular iframe path.

At 1× the example produces 100 × 50 and 200 × 100 PNGs. Each level uses the original CSS viewport, the configured zoom and subpixel offsets `dx` and `dy` in physical pixels in [0, 1). Optional `bucket` pads the right edge to a physical pixel width. A custom `capture({ url, width, height, level, cols, rows, key, signal })` must return a fresh browser-composited PNG of exactly `cols` × `rows`, or `undefined` on uncertainty. Honor cancellation and never reuse an image across revisions. The server derives the frozen URL and dimensions from the project configuration. Clients can only request listed keys.

If quick sidebar switches reload the whole preview during the accessibility addon's `afterEach`, set `collectionA11y: 'document'` alongside `collectionDir` in the CoLab options. This opt-in limits axe to the collection document in development. It still checks the canvas controls and iframe elements, but skips traversing nested documents, which may be frozen. Check each underlying story separately for issues inside it. Ordinary stories, static builds and projects omitting this option keep their existing settings.

During a collection switch, the old view stays inert until a destination preview is available or the 1.4 second handoff expires. Ready images can appear while other frames are still loading. Pending items keep their space and keyboard order. The progress indicator counts visible previews. A measurement alone supplies no pixels.

When image overviews are enabled, CoLab keeps some already rendered stories warm for a return visit. The limits below count documents and CSS layout area. They do not cap browser memory or the total number of iframes.

- The previous canvas can keep five ready frozen documents, or up to twelve visible controls if their combined area fits within 480,000 square CSS pixels. Paused stories with verified dimensions can stay in addition to that visible set.
- Each canvas can keep up to six measured pauses without a matching image, totaling at most 24 × 1,048,576 square CSS pixels. Up to three older collections share a return allowance of twelve ordinary paused or selected documents and the same total area across those collections.
- Regional providers can also keep up to fourteen measured detail documents across the entire preview, totaling at most 96 × 1,048,576 square CSS pixels. This includes the active page. When zoom or measured size makes a signed image insufficient, the replacement uses this allowance if the canvas has more than six items or the frame exceeds 4 × 1,048,576 square CSS pixels. Smaller replacements use the ordinary allowance.
- With `COLAB_PARK_LIVE=1`, collections protected by Live stories or drafts are excluded from ordinary collection eviction. There is no fixed count limit on those collections. Pause Live and finish or discard drafts to release them.

Shared images are keyed by rendering inputs within this dev server, independent of collection IDs. Change `revision` and restart for inputs outside Vite's watch graph. Vite file events invalidate the declared dependents, including shared styles. Unknown changes invalidate all variants. Collection JSON changes alone keep the cache. Affected frames fall back to the real story and regenerate on demand. Normal Storybook HMR can still refresh real iframes.

Images are inert. Selected, inspected and Live frames, open threads and drafts use real documents. Resolved history alone can stay on an overview. During inspection a point placed on a loading image becomes a story pin only when the matching document and bounds are ready. Escape cancels it. A matching overview remains until the waking story is ready, with no timed transition. Above the highest level or on errors the canvas uses real stories. New passive work waits for motion to settle.

The server caches up to 8 MiB of PNGs. Each preview caches up to 4 MiB of compressed blobs. The decoded image budget starts at 48 MiB. A provider that opts into `largeDecodedCache` raises it to 96 MiB, or 160 MiB when the manifest also enables `regionalDetail` with a top detail crop. Decoded entries reuse their object URLs across collection switches. The cache evicts idle detail levels before the smallest idle projection, in order of last use. At 48 MiB, it can also replace distant sharp images with smaller copies to make room for nearby frames. On return at the same zoom it can restore detail from verified compressed bytes, one image at a time. A working set larger than the budget can still show temporarily softer previews. When space permits, the preview downsamples a large verified PNG in memory to keep a small inert image ready while a returning detail level decodes. This image expires with its source. Active images, pending decodes and these smaller copies share the same limit. These budgets exclude browser processes, real frames and any provider-owned preparation.

For trusted preflight measurements without an image, supply the same render inputs with `levels: []`. This reserves the measured footprint while the real frame loads. A source change retires the hint until a new preflight. Keep temporary server state such as `XDG_STATE_HOME` outside the watched project tree to avoid invalidating these measurements at startup.

One queue starts a single new story document at a time. Current interactions and tour stops take precedence over lookahead and passive visible frames. A frame already starting keeps its slot until it settles, is canceled or times out.

With the local overview enabled, collection switches keep the outgoing page inert until the destination has content, an error, or the 1.4 second handoff limit expires. In Vite development, frozen canvas frames use the same queue for hot updates when Vite awaits its before-update listeners. A previous frozen document can remain visible with an Updating label while its replacement loads. Invalidated images are removed immediately. Live stories, standalone stories and full page reloads follow Storybook’s normal lifecycle.

The configured frame width and height must be the original CSS dimensions of the stable rendered story. A 400 × 40 story rendered as a 100 × 10 image still occupies 400 × 40 canvas units. A fixed viewport height takes precedence. Zoom, capture padding, subpixel offsets and playback scroll never determine the layout height. If the measured size changes, update the provider's dimensions and revision before serving the new render.

To check the packaged addon from this repository, run `pnpm build`, set `CHROME` to an installed Chromium executable and run `node scripts/verify-overview.mjs`. The check creates three disposable collections and edits only its own copy of the example stylesheet.

## Collection file format

One JSON file per collection, named after its id: `.storybook/collections/design-review.json`. The addon writes these files itself; you can also edit them by hand, and an open collection picks up the edit.

```json
{
  "schemaVersion": 3,
  "id": "design-review",
  "name": "Design review",
  "description": "Header and button polish before the 0.2 release.",
  "view": "grid",
  "viewport": { "name": "tablet" },
  "createdAt": "2026-11-25T15:00:00.000Z",
  "updatedAt": "2026-11-25T15:30:00.000Z",
  "items": [
    { "id": "item-header01", "storyId": "example-header--logged-out", "note": "Check the Log in button weight." },
    { "id": "item-button01", "storyId": "example-button--primary", "viewport": { "width": 390 } },
    { "id": "item-page01", "storyId": "example-page--logged-in" }
  ],
  "threads": [
    {
      "id": "thread-login01",
      "author": "user",
      "body": "Make the Log in button secondary.",
      "status": "open",
      "anchor": {
        "type": "element",
        "itemId": "item-header01",
        "target": {
          "storyId": "example-header--logged-out",
          "title": "Example/Header",
          "importPath": "./src/stories/Header.stories.ts",
          "selector": "header > div > div:nth-of-type(2) > button:nth-of-type(1)",
          "html": "<button type=\"button\" class=\"storybook-button storybook-button--small storybook-button--secondary\">Log in</button>",
          "text": "Log in",
          "role": "button",
          "name": "Log in"
        }
      },
      "createdAt": "2026-11-25T15:10:00.000Z",
      "replies": [
        {
          "id": "reply-agent01",
          "author": "agent",
          "body": "Done: Header now passes primary={false} to the Log in button.",
          "createdAt": "2026-11-25T15:20:00.000Z"
        }
      ]
    },
    {
      "id": "thread-button01",
      "author": "agent",
      "body": "This story has no disabled state yet. Add one?",
      "status": "open",
      "anchor": { "type": "story", "itemId": "item-button01", "storyId": "example-button--primary", "x": 24, "y": 12 },
      "createdAt": "2026-11-25T15:28:00.000Z",
      "replies": []
    },
    {
      "id": "thread-space01",
      "author": "agent",
      "body": "Should the button sit closer to the header?",
      "status": "resolved",
      "anchor": { "type": "collection" },
      "createdAt": "2026-11-25T15:25:00.000Z",
      "resolvedAt": "2026-11-25T15:30:00.000Z",
      "replies": []
    }
  ]
}
```

- `id` is a lowercase slug (letters, digits, single dashes) and must match the file name. Timestamps are ISO strings in UTC. Ids are unique across items, threads and replies.
- `name` is up to 200 characters, `description` (optional) up to 2000.
- `view` is the arrangement for stories without a position: `"grid"` (the default), `"rows"` or `"columns"`. `"canvas"`, written by 0.2, is read as `"grid"`.
- `viewport` (optional, in the collection and on each item) is `{ "name": "<key>" }`, a key in your project's `parameters.viewport.options` (or Storybook's defaults: `mobile1`, `mobile2`, `tablet`, `desktop`), or `{ "width": <40–4000> }` in CSS pixels. Absent means the default; see [Viewports](#viewports) for the order of precedence.
- **Items** are `{ id, storyId, note?, viewport?, position?, height? }`, in list order: the order the canvas lays out stories without a position in. **Arrange** rewrites it to the reading order on the canvas before it clears the positions. `position` is `{ "x": <integer>, "y": <integer> }`, the story's top-left corner on the canvas in pixels at 100% zoom, from -1,000,000 to 1,000,000; absent means the canvas lays it out in the arrangement. `height` is the story's height on the canvas in pixels (its body, title bar excluded), from 40 to 20,000; the story scrolls inside it, and absent means it is as tall as it renders. A story's width is its viewport. `note` is up to 500 characters. The same story can appear in more than one item.
- **Threads** are `{ id, author: "user" | "agent", body, status: "open" | "resolved", anchor, createdAt, resolvedAt?, replies }`. `resolvedAt` is present exactly when `status` is `"resolved"`. **Replies** are `{ id, author, body, createdAt }`. A `body` is trimmed text of 1 to 10,000 characters; a file with a longer one is shown as invalid, and the agent tools refuse one with an error that says the limit.
- **Anchors** are one of:
  - `{ "type": "element", itemId, target }`: an element inside a story.
  - `{ "type": "story", itemId, storyId, x?, y? }`: a whole story; `x` and `y` (both or neither) are where it was clicked, in the story's own pixels from its top-left corner.
  - `{ "type": "collection" }`: the collection as a whole.

  An `itemId` can point to an item that has since been removed; the target or `storyId` still names the story.

- **Element targets** are `{ storyId, title, importPath, selector, html, text }` plus these optional fields:
  - `role`, `name`: the element's accessible role and name.
  - `context` (up to 300 characters): text of the nearest ancestor that tells the element apart from look-alikes, such as its row.
  - `lookAlikes` (2 or more): how many look-alikes the story had when the thread was started. It helps the page find the element again; it is not included in the MCP output.

  An agent's target can be just `{ selector }` (with empty `html` and `text`); the page fills in the rest when the selector matches exactly one element.

- **Files from older versions are not opened.** This version reads `schemaVersion: 3` only. A file written by 0.1.0 (`schemaVersion: 1`) or by a 0.2.0 pre-release (`schemaVersion: 2`, from when a collection was called a canvas) is listed as a broken collection with an error that names the file and says it was written by an older version; recreate it (see the 0.2.0 entry in the CHANGELOG). The addon never upgrades, overwrites or deletes such a file.
- A file with an unknown `schemaVersion`, or one that doesn't validate, is shown as a broken collection that you can delete; the addon never overwrites it. Unknown keys are dropped on the next write.

## Known limitations

- Comment mode picks elements with the pointer; from the keyboard you can only start a thread on a whole story. Pins are buttons you can reach with <kbd>Tab</kbd>.
- Elements inside a shadow root or a nested iframe can't be commented on individually; comment on the story instead.
- On the page, people can't start a thread on the whole collection or edit a story's note; agents can, and so can a hand edit of the file. There is no delete for threads.
- Opening a whole-story thread pinned at a spot fits the story in view, but doesn't scroll inside the story to that spot.
- A thread's pin sits at its element's top-right corner. When that corner is at the top or right edge of the story, the pin moves inside the story: below the element if there is room, otherwise over the element's corner.
- To know each story's own viewport, the collection page loads each story's CSF module once (not its rendering), so a story file with side effects at import time runs them on the collection page too.
- Only one Storybook dev server should use a collection folder at a time. Two servers writing the same files can lose each other's writes.
- When there are no collections yet, Storybook prints `No story files found for the specified pattern: …/collections/*.json` at startup. It is harmless; Storybook gives addons no way to silence it.
- **Sidebar icons depend on Storybook's sidebar markup.** Storybook has no option to change a row's icon, so the addon swaps it with a stylesheet. If a Storybook update changes that markup, the rows show Storybook's default icons again; nothing else breaks.
- **Sidebar counts use `sidebar.renderLabel` and `sidebar.renderAriaLabel`.** If your `.storybook/manager` sets either, the addon keeps your function: your label is shown as you render it, with the number after it. A `setConfig({ sidebar })` that runs later, for example in another addon's `register` callback that runs after this one, replaces the addon's functions, and the number goes away (the icons stay).
- Real-time multi-user editing, accounts and permissions are out of scope. So are drawing, image export and sending images of the collection to the agent.

## Development

```sh
pnpm install
pnpm build            # build the addon with tsup (the example Storybook loads dist/)
pnpm storybook        # the example stories with the addon, on port 6006
pnpm test             # unit tests (Vitest)
pnpm test:stories     # every story's play function, plus real-input tests, in Chromium (after pnpm build-storybook)
pnpm lint && pnpm typecheck
pnpm exec playwright-core install --only-shell chromium  # once per locked browser revision
pnpm check:canvas     # same 19-frame regression suite as CI
pnpm check:browser    # browser checks in the installed Chrome (see below)
```

The repository ships two example collections in `.storybook/collections/` (`component-review.json` and `testing.json`); they appear under **Collections** in the sidebar when you run `pnpm storybook`.

`pnpm check:canvas` runs the [canvas regression suite](docs/qa/canvas-suite.md) on generated fixtures. It checks the 375 → 700 → 375 width reversal, Live during a stalled preview, 19 retained documents at 94% and sharpness on 52.3% returns. The report map lists replay steps, known limits and the separate release review.

`pnpm check:browser` runs `scripts/check-story-frame.mjs` and every `scripts/check-collection-*.mjs` in the installed Google Chrome through `playwright-core` (set `CHROME` to its executable if it is not in `/Applications`). It starts its own Storybook on port 6190 (set `PORT` to change it) from `scripts/check-storybook`, which loads the addon from `src/` with the example stories and the check-only stories in `scripts/fixtures`, and keeps collections in a temporary `.sb-checks/` folder (set `CHECK_WORK_DIR` to use another one) that is deleted afterwards, so it never touches `.storybook/collections`. Pass words to run some of the checks only: `pnpm check:browser threads viewports`. Some checks edit or delete a story file in `scripts/fixtures` and put it back; the command restores any fixture that is missing (from git) before and after the run, also when it had to kill a check that hung. CI runs the reliable subset on every push (`.github/workflows/browser-checks.yml`, the `CHECKS` list); add a check there once it passes reliably.

`pnpm screenshots` regenerates the README screenshots in `assets/screenshots/` (`scripts/readme-screenshots.mjs`). Like the browser checks, it starts its own Storybook (port 6197, `PORT` to change it; config in `scripts/screenshot-storybook`) with a temporary `.sb-screenshots/` collection folder (`WORK_DIR` to use another; `SB=<url>` uses a Storybook that is already running). It builds the scene the way a person and an agent would (the collection over MCP, a comment through comment mode, the agent's reply over MCP), then takes every shot in Storybook's light theme (`<name>.png`) and dark theme (`<name>-dark.png`): `hero`, `threads`, `thread`, `commenting`, `arrange-menu`, `viewport-menu`, `collection-menu`, `canvas` and `sidebar`. It captures at 1440 × 900 at 2x and scales full-window shots to 1600 px wide; close-ups keep their 2x pixels. `ONLY=hero,thread pnpm screenshots` makes some of them. Compress the PNGs before committing, for example with `npx -y pngquant-bin --quality 80-95 --strip --force --ext .png assets/screenshots/*.png` and `npx -y oxipng -o 4 --strip safe assets/screenshots/*.png`.

### Visual tests

The **Chromatic** workflow ([`.github/workflows/chromatic.yml`](.github/workflows/chromatic.yml)) runs [Chromatic](https://www.chromatic.com/docs/) on every push: it builds the addon and the example Storybook, publishes the Storybook and compares a snapshot of each story with its accepted baseline. Options are in [`chromatic.config.json`](chromatic.config.json); the project token is the repository secret `CHROMATIC_PROJECT_TOKEN`, so the job skips Chromatic in forks.

- **Review changes in Chromatic, not in the job log.** Visual changes do not fail the job (it fails only when the Storybook does not build or a story errors). Chromatic's **UI Tests** check on the pull request stays pending until someone accepts or denies the changes, and that check is what to wait for before merging.
- **Baselines.** Changes merged into `main` are accepted automatically (`autoAcceptChanges`), so `main` stays the baseline for new branches.
- **What is snapshotted.** Every story in the static build, in Chromatic's capture browser. The repository's own collections are in the static build, read-only, with snapshots turned off; the **Addon/Collection page** stories show the page with fixed data, including its read-only state. Stories that exist for the browser checks (**Addon/Story frame › Many**, **Animated target**) have `chromatic: { disableSnapshot: true }`.
- **Animations.** Chromatic pauses CSS animations on their last frame, so spinners in loading stories are stable.

The published Storybook for `main` is at the link in the badge above. Each branch gets its own at `https://<branch>--6b084d0ac639954a18641c7a.chromatic.com`.

## Releasing

Releases are published to npm by [`.github/workflows/release.yml`](.github/workflows/release.yml) when a tag `v<version>` is pushed. It uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers): GitHub Actions proves its identity to npm with a short-lived OIDC token, so no npm token is stored in the repository or its secrets.

The workflow runs only for pushed tags that start with `v`, never for pull requests or branch pushes. It has two jobs:

1. **Check, test and build** (read-only): fails at once unless the tag is exactly `v` + the `version` in `package.json`. It then asks the npm registry whether that exact version is already published (a 404 means no; any other failure to get an answer stops the run, so a registry outage is never read as either answer), runs `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and lists the package contents with `npm publish --dry-run` (or `npm pack --dry-run` if the version is already on npm, because the publish dry run refuses a published version).
2. **Publish to npm**: runs only if the version is not on npm yet; otherwise it is skipped, without asking for approval, and the first job's notice says the version is already on npm. It runs in the GitHub environment `npm`, so it waits for approval if the environment requires it. It upgrades npm to 11.21.3, builds again and runs `npm publish --provenance`.

Neither job uses a dependency cache: a cache shared with other workflow runs could change what gets published.

**Dist-tag rule:** a normal version (0.x included) is published under `latest`, npm's default, so `npm install storybook-addon-colab` installs it. A pre-release version (anything with a `-`, such as `1.0.0-rc.1`) is published under `next`. The workflow always passes the dist-tag with `--tag`; change the rule in its "Check that the tag matches package.json" step. `package.json` sets no `publishConfig.tag`.

### What npm's documentation requires

From [Trusted publishing for npm packages](https://docs.npmjs.com/trusted-publishers), [`npm trust`](https://docs.npmjs.com/cli/v11/commands/npm-trust) and [Generating provenance statements](https://docs.npmjs.com/generating-provenance-statements), checked on 2026-11-25:

- **npm CLI 11.5.1 or later and Node 22.14.0 or later.** The workflow uses Node 24 and installs npm 11.21.3.
- **GitHub-hosted runners only.** Self-hosted runners are not supported.
- **`id-token: write`** on the publishing job, which lets it request the OIDC token ([GitHub's OIDC reference](https://docs.github.com/en/actions/reference/security/oidc)). The workflow grants only `id-token: write` and `contents: read`, and only to the publish job.
- **Provenance** is generated automatically for trusted publishing from GitHub Actions when both the repository and the package are public. (`--provenance` is passed as well; it is harmless.)
- **`repository.url` in `package.json` must match the GitHub repository** exactly.
- **The trusted publisher names the workflow file name (`release.yml`), the repository (`winkerVSbecks/addon-colab`) and, optionally, an environment (`npm`).** "All fields are case-sensitive and must be exact." npm does not check them when you save; a mistake shows up as an authentication error when publishing. A connection can't be edited, only deleted and recreated.
- **A new trusted publisher expires if it is not used within 2 days**: "A newly created trusted publisher configuration must complete its first successful publish within 2 days." Otherwise it must be deleted and recreated. So add it only when the release it will publish is ready.
- **The package must already exist on npm** before a trusted publisher can be added to it. 0.1.0 was published by hand for that reason; every later version is published by the workflow.

### Release checklist

Before tagging any candidate, run the full [CoLab canvas release checklist](docs/qa/canvas-regression-checklist.md) and attach its evidence record. Add a durable reproduction for every regression before closing it.

0.1.0 is on npm (published by hand, so both `latest` and `next` point at it). For 0.2.0 and every release after it:

1. **Check the `npm` environment on GitHub**: repository **Settings → Environments → `npm`**, with yourself as a **required reviewer** and the deployment tag rule `v*`. Recommended: a tag ruleset (**Settings → Rules → Rulesets**) for `v*` that only you can bypass.
2. **Set the version and changelog** on a branch: `version` in `package.json` and its entry in `CHANGELOG.md` (replace "Unreleased" with the date, and check the compare link at the bottom). Merge to `main`.
3. **The first time only, and no more than 2 days before you push the tag, add the trusted publisher**: on npmjs.com open `storybook-addon-colab` → **Settings** → **Trusted publishing** → **GitHub Actions**, and enter organization or user `winkerVSbecks` (exactly this case), repository `addon-colab`, workflow filename `release.yml`, environment `npm`, and allow **npm publish**. Or, with npm 11.15.0 or later: `npm trust github storybook-addon-colab --file release.yml --repo winkerVSbecks/addon-colab --env npm --allow-publish`.
4. **Tag and push** from an up-to-date `main`: `git switch main && git pull && git tag v0.2.0 && git push origin v0.2.0`. Approve the `npm` deployment when the first job has passed.
5. **Check the result**: `npm view storybook-addon-colab dist-tags` should show `latest: 0.2.0` (`next` stays on 0.1.0 until a pre-release is published; `npm dist-tag rm storybook-addon-colab next` removes it if you prefer), and the package page should show the provenance badge. If more than 2 days passed after step 3 without a successful publish, delete the trusted publisher and add it again before pushing the tag.
6. **After the first workflow publish has succeeded**, open the package's **Settings → Publishing access** and choose **Require two-factor authentication and disallow tokens**. Trusted publishing keeps working.

To lint the package before a release: `npx publint` and `npx @arethetypeswrong/cli --pack . --profile esm-only --exclude-entrypoints ./preset ./manager`. The addon is ESM-only, like Storybook 11, and the `preset` and `manager` entries are loaded by Storybook, not imported, so they ship without types.

## License

MIT
