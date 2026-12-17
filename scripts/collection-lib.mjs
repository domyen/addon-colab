// Shared helpers for the collection page checks (scripts/check-collection-*.mjs): the collection page
// (always a canvas), on collection file version 3. Uses `collection.json` in $COLLECTION_DIR
// (the throwaway folder scripts/run-browser-checks.mjs makes), never .storybook/collections.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export { SB, check, done } from './check-lib.mjs';
import { SB, launch as launchBrowser } from './check-lib.mjs';

/**
 * Storybook 11's dev server (11.0.0-rc.0 to 11.0.1) answers 404 for `/vite-inject-mocker-entry.js` on every preview
 * load (plain stories too), and each story frame is a preview. Those 404s are not the page's errors.
 */
const KNOWN_404 = /\/vite-inject-mocker-entry\.js$/;

/** `launch` from check-lib, with `errors` holding page errors minus the dev server's known 404s. */
export async function launch(options) {
  const session = await launchBrowser(options);
  const other404s = [];
  session.context.on('response', (response) => {
    if (response.status() === 404 && !KNOWN_404.test(response.url())) other404s.push(response.url());
  });
  const raw = session.errors;
  const errors = {
    get length() {
      return this.list().length;
    },
    list: () =>
      raw
        .filter((message) => !(/Failed to load resource.*404/.test(message) && other404s.length === 0))
        .concat(other404s.map((url) => `404 ${url}`)),
    toJSON() {
      return this.list();
    },
  };
  return { ...session, errors };
}

const COLLECTION_DIR = process.env.COLLECTION_DIR;
if (!COLLECTION_DIR) throw new Error('Set COLLECTION_DIR, or run the checks with `pnpm check:browser`');
if (resolve(COLLECTION_DIR) === fileURLToPath(new URL('../.storybook/collections', import.meta.url))) {
  throw new Error('The browser checks rewrite collection files; never point COLLECTION_DIR at .storybook/collections');
}

export const COLLECTION_ID = 'collection';
export const COLLECTION_URL = `${SB}/?path=/story/colab-collection-${COLLECTION_ID}--collection`;
export const COLLECTION_FILE = pathToFileURL(resolve(COLLECTION_DIR, `${COLLECTION_ID}.json`));

export const STORIES = [
  'example-button--primary',
  'example-header--logged-in',
  'example-page--logged-out',
  'example-button--secondary',
  'example-header--logged-out',
  'example-button--large',
];

/** Writes the test collection (version 3) and waits for the store's watcher to pick it up. */
export async function writeCollection({ storyIds = STORIES.slice(0, 4), view = 'grid', notes = {}, description } = {}) {
  mkdirSync(new URL('.', COLLECTION_FILE), { recursive: true });
  const collection = {
    schemaVersion: 3,
    id: COLLECTION_ID,
    name: 'Collection',
    ...(description ? { description } : {}),
    view,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    items: storyIds.map((storyId, index) => ({
      id: `item-${index}`,
      storyId,
      ...(notes[index] ? { note: notes[index] } : {}),
    })),
    threads: [],
  };
  writeFileSync(COLLECTION_FILE, JSON.stringify(collection, null, 2) + '\n');
  await new Promise((done) => setTimeout(done, 600));
  return collection;
}

export const readCollection = () => JSON.parse(readFileSync(COLLECTION_FILE, 'utf8'));
/** Load a deliberate Pause preference, for cases that specifically exercise frozen owners. */
export async function savedPaused(
  page,
  byCollection = { [COLLECTION_ID]: readCollection().items.map(({ id }) => id) },
) {
  await page.addInitScript((scopes) => {
    if (window !== top) return;
    for (const [id, items] of Object.entries(scopes)) {
      const key = 'addon-colab/collection-playback/' + id;
      if (sessionStorage.getItem(key) === null)
        sessionStorage.setItem(key, JSON.stringify(items.map((item) => [item, false])));
    }
  }, byCollection);
}

export const itemIds = () => readCollection().items.map((item) => item.id);

/** The collection page's document (inside the manager's preview iframe). */
export const pageDoc = `document.querySelector('#storybook-preview-iframe')?.contentDocument`;

/**
 * Item ids the page shows, sorted as `expected` would be: the page keeps story elements in the order
 * they were added (moving an iframe in the DOM reloads it), so compare ids as sets in list order.
 */
export async function shownIds(page) {
  return page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe')?.contentDocument;
    return [...(doc?.querySelectorAll('[data-colab-item]') ?? [])].map((el) => el.getAttribute('data-colab-item'));
  });
}

/** Waits until the page shows exactly these item ids (in any DOM order); returns how long it took (ms). */
export async function waitForIds(page, ids, timeout = 20000) {
  const started = Date.now();
  await page.waitForFunction(
    (expected) => {
      const doc = document.querySelector('#storybook-preview-iframe')?.contentDocument;
      const shown = [...(doc?.querySelectorAll('[data-colab-item]') ?? [])].map((el) =>
        el.getAttribute('data-colab-item'),
      );
      return JSON.stringify([...shown].sort()) === JSON.stringify([...expected].sort());
    },
    ids,
    { timeout, polling: 50 },
  );
  return Date.now() - started;
}

/** Waits for the collection page with `count` items, and the first frame's story rendered. */
export async function waitForCollection(page, count) {
  await page.waitForFunction(
    (n) => {
      const doc = document.querySelector('#storybook-preview-iframe')?.contentDocument;
      if (!doc?.querySelector('[data-colab-collection]')) return false;
      const frames = [...doc.querySelectorAll('[data-colab-item] [data-story-frame]')];
      if (frames.length !== n) return false;
      return n === 0 || frames.some((frame) => frame.getAttribute('data-story-frame-status') === 'ready');
    },
    count,
    { timeout: 30000 },
  );
  await page.waitForTimeout(300);
}

/** Page coordinates (manager window) of a box inside the preview iframe, from its client rect there. */
export async function boxInPage(page, selector) {
  const iframe = await (await page.$('#storybook-preview-iframe')).boundingBox();
  const rect = await page.evaluate(
    ({ selector }) => {
      const doc = document.querySelector('#storybook-preview-iframe')?.contentDocument;
      const el = doc?.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    },
    { selector },
  );
  return rect && { x: iframe.x + rect.x, y: iframe.y + rect.y, width: rect.width, height: rect.height };
}

/**
 * Expands `component` in Storybook's sidebar and returns the point (page coordinates) to press to
 * drag the story row `storyId`, once a press there would reach the row:
 * - the row is scrolled to the middle of the sidebar, because in a short window the sidebar's bottom
 *   bar (`#sidebar-bottom-wrapper`) covers the lower rows;
 * - Storybook's sidebar turns `pointer-events` off on its rows while it scrolls (about 300 ms after
 *   each scroll), so a press right after a scroll lands on the tree and starts no drag.
 * Throws, naming what is on top, when the row can't be pressed within 5 s.
 */
export async function sidebarGrab(page, component, storyId) {
  const row = (id) => page.locator(`[role="row"][data-item-id="${id}"]`);
  if ((await row(component).getAttribute('aria-expanded')) !== 'true') await row(component).click();
  await row(storyId).waitFor();
  await row(storyId).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const pressable = (id) => {
    const el = document.querySelector(`[role="row"][data-item-id="${id}"]`);
    const r = el?.getBoundingClientRect();
    if (!r) return { point: null, on: 'no row' };
    const point = { x: r.right - 44, y: r.top + r.height / 2 };
    const hit = document.elementFromPoint(point.x, point.y);
    return {
      point,
      on: hit?.closest(`[role="row"][data-item-id="${id}"]`)
        ? null
        : `${hit?.tagName ?? 'nothing'}.${hit?.className ?? ''}`,
    };
  };
  let state = await page.evaluate(pressable, storyId);
  // Two readings 100 ms apart that agree: the sidebar has stopped scrolling and the row takes presses.
  for (let tries = 0; tries < 50; tries += 1) {
    await page.waitForTimeout(100);
    const next = await page.evaluate(pressable, storyId);
    const settled = !next.on && !state.on && next.point.y === state.point.y;
    state = next;
    if (settled) return state.point;
  }
  throw new Error(`The sidebar row ${storyId} can't be pressed: ${state.on} is on top of it`);
}

/** A native drag with the mouse from `from` to `to` (page coordinates). */
export async function mouseDrag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 12, from.y + 4, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 14 });
  await page.waitForTimeout(150);
  await page.mouse.move(to.x + 1, to.y, { steps: 1 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  await page.waitForTimeout(600);
}

/**
 * Arranges the stories from the collection toolbar's Arrange menu, as a person would: opens the menu,
 * clicks the arrangement (`grid`, `rows` or `columns`), and waits for the menu to close. `preview` is
 * the preview iframe's frame locator.
 */
export async function arrange(preview, arrangement) {
  const panel = preview.locator('[data-colab-arrange-panel]');
  // A press can land while another popover is still closing, and only close that one: press again if
  // the menu has not opened.
  for (let attempt = 0; attempt < 3 && !(await panel.isVisible()); attempt++) {
    await preview.locator('[data-colab-arrange-menu]').click();
    await panel.waitFor({ timeout: 2000 }).catch(() => {});
  }
  await preview.locator(`[data-colab-arrange-panel] [data-colab-arrange="${arrangement}"]`).click();
  await panel.waitFor({ state: 'detached' });
}
