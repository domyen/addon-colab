// The collection page's canvas (src/collection-page/canvas):
// - every collection opens on the canvas, a Grid file too;
// - opening, panning and zooming write nothing; stories without a position are laid out without
//   overlapping;
// - pan: drag the background, wheel, Space+drag, arrow keys on the canvas; zoom: Ctrl+wheel around
//   the pointer, the zoom panel's −, %, + and fit, and the + − 0 Shift+1 keys;
// - the zoom panel floats in the canvas's bottom-right corner, not in the toolbar, clear of the
//   thread sidebar; it stays put and the same size while the canvas pans and zooms; presses, drags
//   and the wheel on it never pan; it works in comment mode without starting a comment; Tab reaches
//   it after the last story and Shift+Tab goes back to that story; the toolbar's buttons do not move
//   when the zoom changes; the panel fades out only
//   while a story's width label is under it;
// - move a story by its title bar at 50% zoom (the drag is divided by the zoom); the first edit
//   writes every made-up position in one write, as shown, so nothing jumps;
// - the arrow keys on a story's grip move it 10px (50 with Shift), keep focus, never scroll the page,
//   announce the position, and keep the story in view;
// - Tab goes through the stories in reading order, not the order they were added;
// - a story dragged from the sidebar lands where it is dropped;
// - positions survive a reload; pan and zoom are kept for the tab;
// - with 30 stories only stories near the visible area have an iframe; zoom to fit brings them back;
// - light and dark screenshots.
// Run with `pnpm check:browser collection-canvas`.
import {
  boxInPage,
  check,
  COLLECTION_FILE,
  COLLECTION_URL,
  done,
  launch,
  mouseDrag,
  readCollection,
  sidebarGrab,
  STORIES,
  waitForCollection,
} from './collection-lib.mjs';
import { writeFileSync } from 'node:fs';

const OUT = process.env.OUT ?? '.';

/** Writes the test collection with `items` ({ id, storyId, position?, viewport? }). */
async function writeCanvas(items, view = 'canvas') {
  writeFileSync(
    COLLECTION_FILE,
    JSON.stringify(
      {
        schemaVersion: 3,
        id: 'collection',
        name: 'Collection',
        view,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        items,
        threads: [],
      },
      null,
      2,
    ) + '\n',
  );
  await new Promise((resolve) => setTimeout(resolve, 600));
}

const inPage = (page, fn, arg) =>
  page.evaluate(
    ([source, value]) => {
      const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
      return new Function('doc', 'arg', `return (${source})(doc, arg)`)(doc, value);
    },
    [fn.toString(), arg],
  );

/** Items with their drawn boxes (preview client px), the canvas's zoom and the canvas area's box. */
const state = (page) =>
  inPage(page, (doc) => {
    const canvas = doc.querySelector('[data-colab-canvas]');
    const surface = canvas?.firstElementChild;
    const items = [...doc.querySelectorAll('[data-colab-item]')].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        id: el.getAttribute('data-colab-item'),
        position: el.getAttribute('data-colab-position'),
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        iframe: !!el.querySelector('iframe'),
      };
    });
    return {
      arrangement: doc.querySelector('[data-colab-collection]')?.getAttribute('data-colab-collection-arrangement'),
      zoom: Number(doc.querySelector('[data-colab-zoom-level]')?.getAttribute('data-colab-zoom-level')),
      transform: surface?.style.transform,
      area: canvas && canvas.getBoundingClientRect().toJSON(),
      scroll: canvas && { left: canvas.scrollLeft, top: canvas.scrollTop },
      focus: doc.activeElement?.closest('[data-colab-item]')?.getAttribute('data-colab-item') ?? null,
      focusIsGrip: doc.activeElement?.hasAttribute('data-colab-item-grip') ?? false,
      announcer: doc.querySelector('[data-colab-announcer]')?.textContent,
      items,
    };
  });

/** The zoom panel's box and the toolbar's buttons (preview client px, rounded). */
const chrome = (page) =>
  inPage(page, (doc) => {
    const round = (r) => ({
      x: Math.round(r.x),
      y: Math.round(r.y),
      width: Math.round(r.width),
      height: Math.round(r.height),
    });
    const panel = doc.querySelector('[data-colab-canvas-zoom]');
    const sidebar = doc.querySelector('[data-colab-thread-sidebar]');
    return {
      panel: panel && round(panel.getBoundingClientRect()),
      panelInCanvas: !!panel?.closest('[data-colab-canvas]'),
      panelInSurface: !!panel?.closest('[data-view="canvas"]'),
      panelInToolbar: !!panel?.closest('[data-colab-collection-toolbar]'),
      sidebar: sidebar && round(sidebar.getBoundingClientRect()),
      toolbar: [...doc.querySelectorAll('[data-colab-collection-toolbar] button')].map((b) =>
        round(b.getBoundingClientRect()),
      ),
      focusZoom: doc.activeElement?.getAttribute('data-colab-zoom') ?? null,
      draft: doc.querySelectorAll('[data-colab-draft], [data-colab-composer="thread"]').length,
    };
  });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const overlaps = (items) =>
  items.some((a, i) =>
    items.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
  );
const fileText = () => JSON.stringify(readCollection());
const near = (a, b, tolerance = 1.5) => Math.abs(a - b) <= tolerance;

await writeCanvas(
  STORIES.slice(0, 4).map((storyId, index) => ({ id: `item-${index}`, storyId })),
  'grid',
);
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
await page.goto(COLLECTION_URL);
await waitForCollection(page, 4);
const preview = page.frameLocator('#storybook-preview-iframe');

// --- A Grid file opens on the canvas -------------------------------------------------------------
await page.waitForFunction(() =>
  document.querySelector('#storybook-preview-iframe').contentDocument.querySelector('[data-colab-canvas]'),
);
await page.waitForTimeout(1500);
let s = await state(page);
check('a Grid file opens on the canvas, laid out as a grid', s.arrangement === 'grid', s.arrangement);
check('opening it leaves the file as it was', readCollection().view === 'grid');
check(
  'the canvas has its own zoom controls',
  (await preview.locator('[data-colab-canvas-zoom] button[data-colab-zoom]').count()) === 4,
);
check(
  'the zoom panel ends with the canvas background menu',
  (await preview.locator('[data-colab-canvas-zoom] [data-colab-canvas-background-menu]').count()) === 1,
);
let c = await chrome(page);
check(
  'the zoom panel is on the canvas, not in the toolbar',
  c.panelInCanvas && !c.panelInToolbar && !c.panelInSurface,
  c,
);
check(
  'the zoom panel sits in the bottom-right corner of the canvas',
  near(c.panel.x + c.panel.width, s.area.right - 8, 2) && near(c.panel.y + c.panel.height, s.area.bottom - 8, 2),
  { panel: c.panel, area: s.area },
);
check('the zoom panel does not cover the thread sidebar', !c.sidebar || c.panel.x + c.panel.width <= c.sidebar.x, c);
check(
  'no file positions were written by opening the canvas',
  readCollection().items.every((item) => !item.position),
);
check('stories without a position do not overlap', !overlaps(s.items), s.items);
check(
  'the first visit zooms to fit (all four stories in view)',
  s.items.every((item) => item.left >= s.area.left && item.right <= s.area.right),
  s,
);

// --- Pan and zoom write nothing ------------------------------------------------------------------
const before = fileText();
await page.goto(COLLECTION_URL);
await waitForCollection(page, 4);
await page.waitForTimeout(800);
await preview.locator('[data-colab-zoom="reset"]').click();
await page.waitForTimeout(250);
await page.waitForTimeout(200);
s = await state(page);
check('the % button zooms to 100%', s.zoom === 1, s.zoom);
const area = await boxInPage(page, '[data-colab-canvas]');
// Background drag: from an empty spot near the bottom right, above the zoom panel.
const empty = { x: area.x + area.width - 30, y: area.y + area.height - 80 };
const first = s.items[0];
await page.mouse.move(empty.x, empty.y);
await page.keyboard.down('Space');
await page.mouse.down();
await page.mouse.move(empty.x - 100, empty.y - 60, { steps: 8 });
await page.mouse.up();
await page.keyboard.up('Space');
let after = await state(page);
check(
  'Space-dragging the background pans by the drag',
  near(after.items[0].left, first.left - 100) && near(after.items[0].top, first.top - 60),
  { before: first, after: after.items[0] },
);
await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
await page.mouse.wheel(40, 80);
await page.waitForTimeout(200);
let wheel = await state(page);
check(
  'the wheel pans',
  near(wheel.items[0].left, after.items[0].left - 40) && near(wheel.items[0].top, after.items[0].top - 80),
  { before: after.items[0], after: wheel.items[0] },
);
// Space + drag on top of a story pans too (it does not move the story).
await preview.locator('[data-colab-zoom="fit"]').click();
await page.waitForTimeout(250);
wheel = await state(page);
const visible = wheel.items.find(
  (item) =>
    item.left > wheel.area.left + 20 &&
    item.top > wheel.area.top + 20 &&
    item.left < wheel.area.right - 200 &&
    item.top < wheel.area.bottom - 80,
);
const story = await boxInPage(page, `[data-colab-item="${visible.id}"] [data-story-frame] > header`);
// Space is a key on the canvas page: focus is there once the user has clicked it.
await preview.locator('[data-colab-canvas]').focus();
const panX = story.x + story.width / 2;
const panY = story.y + story.height / 2;
const cursorAt = (x, y) =>
  page.evaluate(
    ({ x, y }) => {
      const iframe = document.querySelector('#storybook-preview-iframe');
      const box = iframe.getBoundingClientRect();
      const hit = iframe.contentDocument.elementFromPoint(x - box.left, y - box.top);
      return iframe.contentWindow.getComputedStyle(hit).cursor;
    },
    { x, y },
  );
await page.mouse.move(panX, panY);
const resting = await cursorAt(panX, panY);
await page.keyboard.down('Space');
const hoverHand = await cursorAt(panX, panY);
await page.mouse.down();
const pressedHand = await cursorAt(panX, panY);
await page.mouse.move(panX + 50, panY + 20, { steps: 5 });
const movingHand = await cursorAt(panX + 50, panY + 20);
await page.mouse.up();
const releasedHand = await cursorAt(panX + 50, panY + 20);
await page.keyboard.up('Space');
const hands = [hoverHand, pressedHand, movingHand, releasedHand, await cursorAt(panX + 50, panY + 20)];
check(
  'the hand closes only during the pan and restores the header cursor',
  same(hands, ['grab', 'grabbing', 'grabbing', 'grab', resting]),
  hands,
);
let spaced = await state(page);
const was = wheel.items.find((item) => item.id === visible.id);
const now = spaced.items.find((item) => item.id === visible.id);
check(
  'Space + drag over a story pans the canvas (and does not move the story)',
  near(now.left, was.left + 50) && near(now.top, was.top + 20) && now.position === was.position,
  { was, now },
);
// Ctrl+wheel zooms around the pointer: the point under it stays put.
const anchor = { x: area.x + 300, y: area.y + 200 };
const worldBefore = spaced.items[0];
await page.mouse.move(anchor.x, anchor.y);
await page.keyboard.down('Control');
await page.mouse.wheel(0, -50);
await page.keyboard.up('Control');
await page.waitForTimeout(200);
const zoomed = await state(page);
const iframeBox = await (await page.$('#storybook-preview-iframe')).boundingBox();
const ax = anchor.x - iframeBox.x;
const ay = anchor.y - iframeBox.y;
const k = zoomed.zoom / spaced.zoom;
check(
  'Ctrl+wheel zooms in around the pointer',
  k > 1.2 &&
    near(zoomed.items[0].left, ax + (worldBefore.left - ax) * k, 2) &&
    near(zoomed.items[0].top, ay + (worldBefore.top - ay) * k, 2),
  { k, before: worldBefore, after: zoomed.items[0] },
);
await preview.locator('[data-colab-zoom="out"]').click();
await page.waitForTimeout(250);
const stepped = (await state(page)).zoom;
check(
  'the − button steps down a zoom level',
  stepped < zoomed.zoom && [0.1, 0.25, 0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3, 4].includes(stepped),
  stepped,
);
await preview.locator('[data-colab-zoom="in"]').click();
await page.waitForTimeout(250);
check('the + button steps up a zoom level', (await state(page)).zoom > stepped);
// The zoom panel's % changes in the same frame as the picture: right after a Ctrl+wheel, a press on +
// and the − key (and the microtasks they queue), before any animation frame, the label shows the
// transform's zoom.
const sameFrame = await inPage(page, async (doc) => {
  const win = doc.defaultView;
  const canvas = doc.querySelector('[data-colab-canvas]');
  const surface = canvas.firstElementChild;
  let frames = 0;
  const tick = () => {
    frames++;
    win.requestAnimationFrame(tick);
  };
  win.requestAnimationFrame(tick);
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  const read = (step) => {
    const scale = Number(/scale\(([^)]+)\)/.exec(surface.style.transform)?.[1]);
    const level = doc.querySelector('[data-colab-zoom-level]');
    return {
      step,
      scale,
      level: Number(level.getAttribute('data-colab-zoom-level')),
      text: level.textContent,
      expected: `${Math.round(scale * 100)}%`,
      frames,
    };
  };
  const box = canvas.getBoundingClientRect();
  const results = [];
  canvas.dispatchEvent(
    new win.WheelEvent('wheel', {
      deltaY: -40,
      ctrlKey: true,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
      bubbles: true,
      cancelable: true,
    }),
  );
  results.push(read('Ctrl+wheel'));
  doc.querySelector('[data-colab-zoom="in"]').click();
  await settle();
  results.push(read('+ button'));
  canvas.focus();
  canvas.dispatchEvent(new win.KeyboardEvent('keydown', { key: '-', bubbles: true, cancelable: true }));
  await settle();
  results.push(read('− key'));
  return results;
});
check(
  "the zoom panel's % changes in the same frame as the zoom (Ctrl+wheel, + button, − key)",
  sameFrame.every((r) => r.frames === 0 && Math.abs(r.level - r.scale) < 1e-4 && r.text === r.expected) &&
    new Set(sameFrame.map((r) => r.scale)).size === 3,
  sameFrame,
);
await preview.locator('[data-colab-canvas]').focus();
await page.keyboard.press('0');
await page.waitForTimeout(250);
check('0 on the canvas zooms to 100%', (await state(page)).zoom === 1);
await page.keyboard.press('-');
await page.waitForTimeout(250);
check('− on the canvas zooms out', (await state(page)).zoom === 0.9);
await page.keyboard.press('Shift+Digit1');
await page.waitForTimeout(250);
s = await state(page);
check(
  'Shift+1 on the canvas zooms to fit',
  s.items.every((item) => item.left >= s.area.left - 1 && item.right <= s.area.right + 1),
  s,
);
const keyed = s.items[0];
await page.keyboard.press('ArrowRight');
s = await state(page);
check('arrow keys on the canvas pan it', near(s.items[0].left, keyed.left - 50), { before: keyed, after: s.items[0] });
check('panning and zooming wrote nothing to the file', fileText() === before);
check('the canvas area never scrolls', s.scroll.left === 0 && s.scroll.top === 0, s.scroll);

// --- The zoom panel ---------------------------------------------------------------------------------
// The steps below pan and zoom; the view is put back afterwards for the steps that follow.
const viewKey = 'addon-colab/canvas-viewport/collection';
const keptView = await inPage(page, (doc, key) => doc.defaultView.sessionStorage.getItem(key), viewKey);
const transformBeforePanel = (await state(page)).transform;
c = await chrome(page);
const panelAtRest = c.panel;
const toolbarAtRest = c.toolbar;
await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
await page.mouse.wheel(0, 120);
await preview.locator('[data-colab-zoom="in"]').click();
await page.waitForTimeout(250);
c = await chrome(page);
check('the zoom panel stays put and the same size while the canvas pans and zooms', same(c.panel, panelAtRest), {
  before: panelAtRest,
  after: c.panel,
});
check('the toolbar buttons do not move when the zoom changes', same(c.toolbar, toolbarAtRest));
const panelPage = await boxInPage(page, '[data-colab-canvas-zoom]');
let still = (await state(page)).transform;
await page.mouse.move(panelPage.x + 3, panelPage.y + 3);
await page.mouse.down();
await page.mouse.move(panelPage.x - 150, panelPage.y - 100, { steps: 5 });
await page.mouse.up();
await page.mouse.move(panelPage.x + 3, panelPage.y + 3);
await page.mouse.down({ button: 'middle' });
await page.mouse.move(panelPage.x - 150, panelPage.y - 100, { steps: 5 });
await page.mouse.up({ button: 'middle' });
check('a drag on the zoom panel does not pan', (await state(page)).transform === still);
await page.mouse.move(panelPage.x + 3, panelPage.y + panelPage.height / 2);
await page.mouse.wheel(0, 120);
await page.waitForTimeout(200);
check('the wheel on the zoom panel does not pan', (await state(page)).transform === still);
await page.keyboard.press('c');
await preview.locator('[data-colab-collection][data-colab-comment-mode]').waitFor();
const commentZoom = (await state(page)).zoom;
await preview.locator('[data-colab-zoom="out"]').click();
await page.waitForTimeout(250);
c = await chrome(page);
check('in comment mode the zoom panel still zooms', (await state(page)).zoom < commentZoom);
check('… and does not start a comment', c.draft === 0, c.draft);
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('using the zoom panel wrote nothing to the file', fileText() === before);
await inPage(page, (doc, [key, value]) => doc.defaultView.sessionStorage.setItem(key, value), [viewKey, keptView]);
await page.goto(COLLECTION_URL);
await waitForCollection(page, 4);
await page.waitForTimeout(800);
check(
  'the view is back as it was before the zoom panel steps',
  (await state(page)).transform === transformBeforePanel,
  {
    before: transformBeforePanel,
    after: (await state(page)).transform,
  },
);

// --- Move by the title bar at 50% ----------------------------------------------------------------
await preview.locator('[data-colab-zoom="reset"]').click();
await page.waitForTimeout(250);
await preview.locator('[data-colab-zoom="out"]').click();
await page.waitForTimeout(250);
await preview.locator('[data-colab-zoom="out"]').click();
await page.waitForTimeout(250);
await preview.locator('[data-colab-zoom="out"]').click();
await page.waitForTimeout(250);
s = await state(page);
check('at 50% zoom', s.zoom === 0.5, s.zoom);
const shownPositions = Object.fromEntries(s.items.map((item) => [item.id, item.position]));
const title = await boxInPage(page, '[data-colab-item="item-1"] [data-story-frame-title]');
const from = { x: title.x + 10, y: title.y + title.height / 2 };
await page.mouse.move(from.x, from.y);
await page.mouse.down();
await page.mouse.move(from.x + 50, from.y + 20, { steps: 4 });
await page.mouse.move(from.x + 100, from.y + 40, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(800);
const [x1, y1] = shownPositions['item-1'].split(',').map(Number);
let file = readCollection();
const moved = file.items.find((item) => item.id === 'item-1').position;
check(
  'a title-bar drag of 100 screen px at 50% moves the story 200 px',
  moved && moved.x === x1 + 200 && moved.y === y1 + 80,
  { moved, x1, y1 },
);
check(
  'the first move wrote every made-up position as it was shown (nothing jumps)',
  file.items.every(
    (item) => item.id === 'item-1' || `${item.position?.x},${item.position?.y}` === shownPositions[item.id],
  ),
  { file: file.items, shownPositions },
);
check('the title-bar drag did not open the story', page.url().includes('colab-collection-collection'), page.url());

// --- Keyboard move on the grip ---------------------------------------------------------------------
await preview.locator('[data-colab-zoom="reset"]').click();
await page.waitForTimeout(250);
const grip = preview.locator('[data-colab-item="item-2"] [data-colab-item-grip]');
await grip.focus();
const start = readCollection().items.find((item) => item.id === 'item-2').position;
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowRight');
await page.keyboard.press('Shift+ArrowDown');
await page.waitForTimeout(700);
s = await state(page);
const nudged = readCollection().items.find((item) => item.id === 'item-2').position;
check('arrow keys move 10 px, 50 px with Shift', nudged.x === start.x + 20 && nudged.y === start.y + 50, {
  start,
  nudged,
});
check('the grip keeps focus while moving', s.focus === 'item-2' && s.focusIsGrip, s.focus);
check('moving announces the position', s.announcer?.endsWith(`moved to x ${nudged.x}, y ${nudged.y}`), s.announcer);
check(
  'the page and the canvas area never scroll',
  s.scroll.left === 0 &&
    s.scroll.top === 0 &&
    (await page.evaluate(
      () => document.querySelector('#storybook-preview-iframe').contentDocument.scrollingElement.scrollTop,
    )) === 0,
);
// Many presses towards the right edge keep the story in view.
for (let i = 0; i < 30; i += 1) await page.keyboard.press('Shift+ArrowRight');
await page.waitForTimeout(500);
s = await state(page);
const kept = s.items.find((item) => item.id === 'item-2');
check(
  'a story moved by keys towards the edge stays in view (the canvas pans)',
  kept.right <= s.area.right + 1 && kept.left >= s.area.left - 1,
  { kept, area: s.area },
);

// --- Tab order follows reading order ---------------------------------------------------------------
// item-0 far right, item-3 far left, item-1 and item-2 below: reading order 3, 0, then 2/1 by x.
await writeCanvas([
  { id: 'item-0', storyId: STORIES[0], position: { x: 1200, y: 0 } },
  { id: 'item-1', storyId: STORIES[1], position: { x: 700, y: 900 } },
  { id: 'item-2', storyId: STORIES[3], position: { x: 0, y: 900 } },
  { id: 'item-3', storyId: STORIES[2], position: { x: 0, y: 10 } },
]);
await page.waitForTimeout(600);
await preview.locator('[data-colab-canvas]').focus();
const seen = [];
for (let i = 0; i < 40 && seen.length < 4; i += 1) {
  await page.keyboard.press('Tab');
  const at = (await state(page)).focus;
  if (!at) break;
  if (seen.at(-1) !== at) seen.push(at);
}
check('Tab goes through the stories in reading order', seen.join() === 'item-3,item-0,item-2,item-1', seen);
const back = [];
for (let i = 0; i < 40 && back.length < 2; i += 1) {
  await page.keyboard.press('Shift+Tab');
  const at = (await state(page)).focus;
  if (!at) break;
  if (back.at(-1) !== at) back.push(at);
}
check('Shift+Tab goes back in reading order', back.join() === 'item-1,item-2' || back.join() === 'item-2,item-0', back);
// After the last story in reading order (item-1), Tab reaches the zoom panel, without panning.
await preview.locator('[data-colab-canvas]').focus();
let tabbed = null;
for (let i = 0; i < 60 && !tabbed; i += 1) {
  await page.keyboard.press('Tab');
  if ((await state(page)).focus === 'item-1') {
    for (let j = 0; j < 20 && !tabbed; j += 1) {
      const panBefore = (await state(page)).transform;
      await page.keyboard.press('Tab');
      const z = (await chrome(page)).focusZoom;
      if (z) tabbed = { zoom: z, panned: (await state(page)).transform !== panBefore };
      else if ((await state(page)).focus !== 'item-1') break;
    }
    break;
  }
}
check('Tab after the last story goes to the zoom panel', tabbed?.zoom === 'out' || tabbed?.zoom === 'reset', tabbed);
check('… and focusing the zoom panel does not pan', tabbed && !tabbed.panned, tabbed);
await preview.locator('[data-colab-zoom="reset"]').focus();
if ((await chrome(page)).focusZoom === 'reset' && !(await preview.locator('[data-colab-zoom="out"]').isDisabled())) {
  await page.keyboard.press('Shift+Tab');
}
await page.keyboard.press('Shift+Tab');
check(
  'Shift+Tab from the zoom panel goes back to the last story',
  (await state(page)).focus === 'item-1',
  await state(page),
);

// --- Drop from the sidebar ---------------------------------------------------------------------------
await page.goto(COLLECTION_URL);
await waitForCollection(page, 4);
await preview.locator('[data-colab-zoom="reset"]').click();
await page.waitForTimeout(250);
const grab = await sidebarGrab(page, 'example-button', 'example-button--large');
const canvasBox = await boxInPage(page, '[data-colab-canvas]');
const dropAt = { x: canvasBox.x + canvasBox.width - 200, y: canvasBox.y + canvasBox.height - 150 };
const worldAt = await inPage(
  page,
  (doc, point) => {
    const canvas = doc.querySelector('[data-colab-canvas]');
    const m = canvas.firstElementChild.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/);
    const r = canvas.getBoundingClientRect();
    const [x, y, z] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return { x: (point.x - r.left - x) / z, y: (point.y - r.top - y) / z };
  },
  {
    x: dropAt.x - (await (await page.$('#storybook-preview-iframe')).boundingBox()).x,
    y: dropAt.y - (await (await page.$('#storybook-preview-iframe')).boundingBox()).y,
  },
);
await mouseDrag(page, grab, dropAt);
await page.waitForTimeout(800);
file = readCollection();
const dropped = file.items.at(-1);
check(
  'a sidebar story dropped on the canvas is added',
  file.items.length === 5 && dropped.storyId === 'example-button--large',
  file.items,
);
check(
  'it lands where it was dropped (its title bar under the pointer)',
  !!dropped.position &&
    Math.abs(dropped.position.x - (worldAt.x - 24)) <= 2 &&
    Math.abs(dropped.position.y - (worldAt.y - 16)) <= 2,
  { position: dropped.position, worldAt },
);

// --- Reload and view switches keep positions; pan/zoom kept for the tab --------------------------------
await preview.locator('[data-colab-zoom="out"]').click();
await page.waitForTimeout(250);
const kept1 = await state(page);
await page.reload();
await waitForCollection(page, 5);
await page.waitForTimeout(800);
s = await state(page);
check('after a reload the page opens on the canvas', !!s.area);
check('after a reload pan and zoom are as they were', s.zoom === kept1.zoom && s.transform === kept1.transform, {
  before: kept1.transform,
  after: s.transform,
});
check(
  'after a reload every story is where it was',
  JSON.stringify(s.items.map((i) => i.position)) === JSON.stringify(kept1.items.map((i) => i.position)),
);
await page.screenshot({ path: `${OUT}/collection-canvas-light.png` });

// --- 30 stories: only near ones load ------------------------------------------------------------------
const many = Array.from({ length: 30 }, (_, i) => ({ id: `item-${i}`, storyId: STORIES[i % STORIES.length] }));
await writeCanvas(many);
await page.goto(COLLECTION_URL);
await waitForCollection(page, 30);
await preview.locator('[data-colab-zoom="reset"]').click();
await page.waitForTimeout(250);
await page.waitForTimeout(3000);
s = await state(page);
const loaded = s.items.filter((item) => item.iframe).length;
check('with 30 stories at 100% only stories near the view have an iframe', loaded > 0 && loaded < 30, loaded);
await preview.locator('[data-colab-canvas]').focus();
for (let i = 0; i < 30; i += 1) await page.keyboard.press('Shift+ArrowUp');
await page.waitForTimeout(1500);
s = await state(page);
check(
  'panned far away, every story unloads',
  s.items.every((item) => !item.iframe),
  s.items.filter((i) => i.iframe).length,
);
const t0 = Date.now();
await page.keyboard.press('Shift+Digit1');
await page.waitForTimeout(250);
await page.waitForFunction(
  () =>
    [
      ...document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelectorAll('[data-colab-item] iframe'),
    ].length === 30,
  null,
  { timeout: 30000 },
);
check('zoom to fit brings every story back', true, Date.now() - t0);
check(
  'nothing was written by opening and panning 30 stories',
  readCollection().items.every((item) => !item.position),
);
// A width label under the zoom panel: the panel fades out while the label shows, and only then.
const covered = () =>
  inPage(page, (doc) => {
    const panel = doc.querySelector('[data-colab-canvas-zoom]');
    return {
      covered: panel.hasAttribute('data-colab-covered'),
      label: !!doc.querySelector('[data-colab-width-label]'),
    };
  });
const widthHandle = preview.locator('[data-colab-width-handle]').first();
await widthHandle.focus();
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(200);
let cover = await covered();
check('a width label away from the zoom panel leaves it shown', cover.label && !cover.covered, cover);
await page.waitForTimeout(1200);
const handleBox = await widthHandle.boundingBox();
const panelNow = await boxInPage(page, '[data-colab-canvas-zoom]');
const lastArea = await boxInPage(page, '[data-colab-canvas]');
await page.mouse.move(lastArea.x + 100, lastArea.y + 300);
await page.mouse.wheel(
  handleBox.x + handleBox.width + 4 - (panelNow.x + 20),
  handleBox.y + handleBox.height / 2 - (panelNow.y + panelNow.height / 2),
);
await page.waitForTimeout(300);
await widthHandle.focus();
await page.keyboard.press('ArrowLeft');
await page.waitForTimeout(250);
cover = await covered();
check('a width label under the zoom panel hides the panel', cover.label && cover.covered, cover);
await page.waitForTimeout(1500);
cover = await covered();
check('… and the panel comes back when the label goes', !cover.label && !cover.covered, cover);
check('no page errors', errors.length === 0, errors);
await browser.close();

// --- Dark --------------------------------------------------------------------------------------------
await writeCanvas(STORIES.slice(0, 4).map((storyId, index) => ({ id: `item-${index}`, storyId })));
const dark = await launch({ dpr: 1, width: 1440, height: 900, colorScheme: 'dark' });
await dark.page.goto(COLLECTION_URL);
await waitForCollection(dark.page, 4);
await dark.page.waitForTimeout(2500);
await dark.page.screenshot({ path: `${OUT}/collection-canvas-dark.png` });
check('no page errors (dark)', dark.errors.length === 0, dark.errors);
await dark.browser.close();

done();
