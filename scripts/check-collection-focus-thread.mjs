// Choosing a thread focuses its story and pin (src/collection-page/canvas/CanvasSurface.tsx `focus`,
// canvas-geometry.ts `focusViewport`, CollectionPage.tsx, comments/FrameComments.tsx):
// - from a canvas zoomed out to 10%, clicking a thread on an element of a small story far off screen
//   pans and zooms so the whole story is in the canvas area (beside the sidebar, never under it) at
//   100%, and its pin is focused (`data-colab-pin-focused`);
// - the move is animated (several frames), and at once with reduced motion;
// - a thread on the whole of a story wider than the area zooms out to fit it, with no pin focused;
// - K and J do the same as a click, from a zoomed-out canvas;
// - a thread on the collection, and one whose story was removed, do not move the canvas;
// - a screenshot of the focused pin.
// Run with `pnpm check:browser collection-focus-thread`.
import { COLLECTION_URL, check, done, launch, waitForCollection } from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';

const OUT = process.env.OUT ?? '.';
const at = (minute) => new Date(Date.UTC(2026, 11, 1, 9, minute)).toISOString();

const BUTTON_TARGET = {
  storyId: 'example-button--primary',
  title: 'Example/Button',
  importPath: './src/stories/Button.stories.ts',
  selector: 'button.storybook-button--primary',
  html: '<button type="button" class="storybook-button storybook-button--medium storybook-button--primary">Button</button>',
  text: 'Button',
  role: 'button',
  name: 'Button',
};
const ITEMS = [
  { id: 'item-near', storyId: 'example-button--secondary', position: { x: 0, y: 0 } },
  { id: 'item-far', storyId: 'example-button--primary', position: { x: 9000, y: 6000 } },
  { id: 'item-wide', storyId: 'example-page--logged-out', viewport: { width: 2400 }, position: { x: 0, y: 600 } },
];
const thread = (id, anchor, minute) => ({
  id,
  author: 'user',
  body: `Thread ${id}`,
  status: 'open',
  anchor,
  createdAt: at(minute),
  replies: [],
});
const FAR = thread('thread-far', { type: 'element', itemId: 'item-far', target: BUTTON_TARGET }, 1);
const WIDE = thread('thread-wide', { type: 'story', itemId: 'item-wide', storyId: 'example-page--logged-out' }, 2);
const NOTE = thread('thread-note', { type: 'collection' }, 3);
const GONE = thread('thread-gone', { type: 'story', itemId: 'item-gone', storyId: 'example-button--large' }, 4);

const STORAGE_KEY = 'addon-colab/canvas-viewport/collection';

async function openZoomedOut(page) {
  await page.evaluate((key) => {
    const win = document.querySelector('#storybook-preview-iframe').contentWindow;
    win.sessionStorage.setItem(key, JSON.stringify({ x: 40, y: 40, zoom: 0.1 }));
  }, STORAGE_KEY);
  await page.reload();
  await waitForCollection(page, ITEMS.length);
}

/** The canvas area, the sidebar, a story and the view, in the collection page's own pixels. */
const measure = (page, itemId) =>
  page.evaluate((itemId) => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const box = (element) => {
      if (!element) return null;
      const r = element.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    return {
      canvas: box(doc.querySelector('[data-colab-canvas]')),
      sidebar: box(doc.querySelector('[data-colab-thread-sidebar]')),
      story: itemId ? box(doc.querySelector(`[data-colab-item="${itemId}"]`)) : null,
      transform: doc.querySelector('[data-view="canvas"]').style.transform,
      zoom: Number(doc.querySelector('[data-colab-zoom-level]').getAttribute('data-colab-zoom-level')),
      focused: [...doc.querySelectorAll('[data-colab-pin-focused]')].map((pin) => pin.getAttribute('data-colab-pin')),
    };
  }, itemId);

const inside = (inner, outer, slack = 1) =>
  !!inner &&
  !!outer &&
  inner.left >= outer.left - slack &&
  inner.top >= outer.top - slack &&
  inner.right <= outer.right + slack &&
  inner.bottom <= outer.bottom + slack;

/** Records the canvas transform every frame for `ms`, starting now. */
const recordTransforms = (page, ms) =>
  page.evaluate((ms) => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const surface = doc.querySelector('[data-view="canvas"]');
    window.__colabTransforms = [surface.style.transform];
    const until = performance.now() + ms;
    const tick = () => {
      window.__colabTransforms.push(surface.style.transform);
      if (performance.now() < until) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ms);
const recorded = (page) => page.evaluate(() => [...new Set(window.__colabTransforms)]);

const waitForFocusedPin = (page, id, timeout = 30000) =>
  page.waitForFunction(
    (id) =>
      !!document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelector(`[data-colab-pin="${id}"][data-colab-pin-focused]`),
    id,
    { timeout, polling: 50 },
  );

await writeCommentCollection({ items: ITEMS, threads: [FAR, WIDE, NOTE, GONE] });
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
const preview = page.frameLocator('#storybook-preview-iframe');
const row = (id) => preview.locator(`[data-colab-thread-row="${id}"]`);
await page.goto(COLLECTION_URL);
await waitForCollection(page, ITEMS.length);

// --- A click from 10%: the far story at 100%, its pin focused, the move animated ------------------
await openZoomedOut(page);
await preview.locator('[data-colab-comments-toggle]').click();
await row(FAR.id).waitFor();
{
  const before = await measure(page, 'item-far');
  check('starts zoomed out to 10%', before.zoom === 0.1, before.zoom);
  check('the far story starts outside the canvas area', !inside(before.story, before.canvas), before);
  await recordTransforms(page, 400);
  await row(FAR.id).click();
  await waitForFocusedPin(page, FAR.id);
  await page.waitForTimeout(500);
  const frames = await recorded(page);
  const after = await measure(page, 'item-far');
  check('click: the whole story is inside the canvas area', inside(after.story, after.canvas), after);
  check('click: at 100%', after.zoom === 1, after.zoom);
  check(
    'click: the canvas area ends where the sidebar starts, so the story is not under it',
    !!after.sidebar && after.canvas.right <= after.sidebar.left + 1 && after.story.right <= after.sidebar.left,
    { canvas: after.canvas, sidebar: after.sidebar, story: after.story },
  );
  check('click: its pin is focused, and only it', after.focused.join() === FAR.id, after.focused);
  check('click: the move is animated over several frames', frames.length >= 4, frames.length);
  await page.screenshot({ path: `${OUT}/collection-focus-thread.png` });
}

// --- A thread on the whole of a story wider than the area: zoomed out to fit, no pin focused -------
await page.keyboard.press('Escape');
await row(WIDE.id).click();
await page.waitForTimeout(1500);
{
  const after = await measure(page, 'item-wide');
  check('whole story: the wide story is inside the canvas area', inside(after.story, after.canvas), after);
  check('whole story: zoomed out below 100% to fit it', after.zoom < 1 && after.zoom >= 0.1, after.zoom);
  check('whole story: no pin is focused', after.focused.length === 0, after.focused);
}

// --- K and J from a zoomed-out canvas ----------------------------------------------------------------
// A pointer press outside the inline thread clears the selection. Keep this a
// keyboard move so K starts on the selected wide story.
await preview.locator('[data-colab-zoom="fit"]').press('Enter');
await page.waitForTimeout(300);
check('the wide thread is still selected before K', (await row(WIDE.id).getAttribute('aria-expanded')) === 'true');
{
  const before = await measure(page, 'item-far');
  check('K/J: starts zoomed out', before.zoom < 0.5, before.zoom);
  await page.keyboard.press('k');
  await waitForFocusedPin(page, FAR.id);
  await page.waitForTimeout(500);
  const afterK = await measure(page, 'item-far');
  check(
    'K: the previous thread’s story is inside the canvas area at 100%, its pin focused',
    inside(afterK.story, afterK.canvas) && afterK.zoom === 1 && afterK.focused.join() === FAR.id,
    afterK,
  );
  await page.keyboard.press('j');
  await page.waitForTimeout(1500);
  const afterJ = await measure(page, 'item-wide');
  check(
    'J: the next thread’s story is fitted, below 100%, with no pin focused',
    inside(afterJ.story, afterJ.canvas) && afterJ.zoom < 1 && afterJ.focused.length === 0,
    afterJ,
  );
}

// --- A thread on the collection, and one whose story was removed, leave the canvas where it is -------
for (const { id, label } of [
  { id: NOTE.id, label: 'a thread on the collection' },
  { id: GONE.id, label: 'a thread whose story was removed' },
]) {
  await preview.locator('[data-colab-zoom="fit"]').click();
  await page.waitForTimeout(300);
  const before = await measure(page);
  await row(id).click();
  await page.waitForTimeout(600);
  const after = await measure(page);
  check(`${label}: the canvas does not move`, before.transform === after.transform, {
    before: before.transform,
    after: after.transform,
  });
}

check('no page errors', errors.length === 0, errors);
await browser.close();

// --- Reduced motion: the move happens at once ---------------------------------------------------------
const reduced = await launch({ dpr: 1, width: 1440, height: 900 });
await reduced.page.emulateMedia({ reducedMotion: 'reduce' });
const reducedPreview = reduced.page.frameLocator('#storybook-preview-iframe');
await reduced.page.goto(COLLECTION_URL);
await waitForCollection(reduced.page, ITEMS.length);
await openZoomedOut(reduced.page);
await reducedPreview.locator('[data-colab-comments-toggle]').click();
await reducedPreview.locator(`[data-colab-thread-row="${FAR.id}"]`).waitFor();
await recordTransforms(reduced.page, 400);
await reducedPreview.locator(`[data-colab-thread-row="${FAR.id}"]`).click();
await waitForFocusedPin(reduced.page, FAR.id);
await reduced.page.waitForTimeout(500);
{
  const frames = await recorded(reduced.page);
  const after = await measure(reduced.page, 'item-far');
  check(
    'reduced motion: the story is in view at 100% with no in-between frames',
    inside(after.story, after.canvas) && after.zoom === 1 && frames.length <= 3,
    { frames, zoom: after.zoom },
  );
}
check('no page errors (reduced motion)', reduced.errors.length === 0, reduced.errors);
await reduced.browser.close();
done();
