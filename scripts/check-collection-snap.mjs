// Snapping a dragged story to the other stories (src/collection-page/canvas/canvas-snapping.ts,
// SnapGuides.tsx, CollectionPage.tsx), at 25%, 100% and 200% zoom:
// - dragging a story's left edge to within a few screen px of another story's right edge, and its
//   top near the other's top, snaps it there and shows a vertical and a horizontal guide while dragging;
// - the saved position is the snapped one, and the guides go away on drop;
// - with Alt held the story goes exactly where it is dragged, with no guides; pressing Alt mid-drag
//   (the pointer still) removes the guides at once;
// - with Shift held the story moves only along the axis it is dragged furthest on (right or left: x
//   only; up or down: y only), the saved position keeps the other coordinate, and only the free axis
//   snaps and shows guides; pressing Shift mid-drag locks it at once and releasing it moves the story
//   back to the pointer; Shift with Alt moves along one axis with no snapping;
// - arrow-key nudges do not snap;
// - resizing with the width handle, at 25%, 100% and 200% zoom: the story's right edge snaps to the
//   other story's right edge (and, at 100%, its left edge) with a vertical guide, keeps that width on
//   release, and the guide goes away; a viewport width still snaps and the label names it; Alt held,
//   or pressed mid-drag, turns snapping off;
// - light and dark screenshots of the guides.
// Run with `pnpm check:browser collection-snap`.
import { writeFileSync } from 'node:fs';

import {
  boxInPage,
  check,
  COLLECTION_FILE,
  COLLECTION_URL,
  done,
  launch,
  readCollection,
  STORIES,
  waitForCollection,
  writeCollection,
} from './collection-lib.mjs';

const OUT = process.env.OUT ?? '.';
/** The dragged story's left edge ends this far past the target's right edge, and its top this far below its top (screen px). */
const OFF = { x: 4, y: 5 };

async function place(positions) {
  const file = readCollection();
  file.items = file.items.map((item) => ({ ...item, position: positions[item.id] }));
  writeFileSync(COLLECTION_FILE, JSON.stringify(file, null, 2) + '\n');
  await new Promise((resolve) => setTimeout(resolve, 600));
}

async function open(page, zoom, { resize = false } = {}) {
  await page.evaluate((zoom) => {
    const win = document.querySelector('#storybook-preview-iframe').contentWindow;
    win.sessionStorage.setItem('addon-colab/canvas-viewport/collection', JSON.stringify({ x: 40, y: 40, zoom }));
  }, zoom);
  // Moving item-1 selects it in the URL. Reloading that link after repositioning it can
  // correctly pan item-0's width rail offscreen. Start resize trials at the collection URL.
  if (resize) await page.goto(COLLECTION_URL);
  else await page.reload();
  await waitForCollection(page, 2);
  if (!resize) await page.waitForTimeout(1200);
  else {
    const root = page.frameLocator('#storybook-preview-iframe').locator('[data-colab-canvas]');
    await root.locator('[data-colab-item="item-0"] [data-story-frame-status="ready"]').waitFor({ timeout: 5000 });
    const camera = await root.locator('[data-view=canvas]').evaluate((el) => {
      const m = new DOMMatrix(el.style.transform);
      return { x: m.e, y: m.f, zoom: m.a };
    });
    check(
      'resize opens at the requested camera without a stale frame link',
      !new URL(page.url()).searchParams.has('frame') && camera.x === 40 && camera.y === 40 && camera.zoom === zoom,
      { url: page.url(), camera, zoom },
    );
  }
}

const inPage = (page, fn, arg) =>
  page.evaluate(
    ([source, value]) => {
      const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
      return new Function('doc', 'arg', `return (${source})(doc, arg)`)(doc, value);
    },
    [fn.toString(), arg],
  );

const state = (page) =>
  inPage(page, (doc) => ({
    zoom: Number(doc.querySelector('[data-colab-zoom-level]')?.getAttribute('data-colab-zoom-level')),
    items: Object.fromEntries(
      [...doc.querySelectorAll('[data-colab-item]')].map((item) => {
        const [x, y] = item.getAttribute('data-colab-position').split(',').map(Number);
        return [item.getAttribute('data-colab-item'), { x, y, width: item.offsetWidth, height: item.offsetHeight }];
      }),
    ),
    guides: [...doc.querySelectorAll('[data-colab-snap-guide]')].map((guide) => ({
      axis: guide.getAttribute('data-colab-snap-guide'),
      position: Number(guide.getAttribute('data-colab-snap-position')),
      width: guide.getBoundingClientRect().width,
      height: guide.getBoundingClientRect().height,
      color: getComputedStyle(guide).backgroundColor,
    })),
  }));

/**
 * Drags item-1 by its title bar so its top-left lands `OFF` screen px right of and below item-0's
 * top-right corner. Calls `during` with the pointer still down, then drops.
 */
async function dragNextTo(page, { alt = false, during } = {}) {
  const before = await state(page);
  const { zoom } = before;
  const target = before.items['item-0'];
  const moving = before.items['item-1'];
  const title = await boxInPage(page, '[data-colab-item="item-1"] [data-story-frame-title]');
  const from = { x: title.x + 10, y: title.y + title.height / 2 };
  const dx = (target.x + target.width - moving.x) * zoom + OFF.x;
  const dy = (target.y - moving.y) * zoom + OFF.y;
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
  await page.waitForTimeout(150);
  const result = { before, mid: await state(page), extra: during ? await during() : undefined };
  await page.mouse.up();
  if (alt) await page.keyboard.up('Alt');
  await page.waitForTimeout(800);
  result.after = await state(page);
  result.saved = readCollection().items.find((item) => item.id === 'item-1').position;
  return result;
}

await writeCollection({ storyIds: [STORIES[0], STORIES[3]] });
const start = { 'item-0': { x: 0, y: 0 }, 'item-1': { x: 60, y: 220 } };
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
await page.goto(COLLECTION_URL);
await waitForCollection(page, 2);

for (const zoom of [0.25, 1, 2]) {
  const at = `${zoom * 100}%`;
  await place(start);
  await open(page, zoom);
  const { before, mid, after, saved } = await dragNextTo(page, {
    during: zoom === 1 ? () => page.screenshot({ path: `${OUT}/collection-snap-guides.png` }) : undefined,
  });
  const target = before.items['item-0'];
  const snapped = { x: target.x + target.width, y: target.y };
  check(`${at}: the zoom is ${at}`, before.zoom === zoom, before.zoom);
  check(
    `${at}: while dragging, the story snaps to the other's right edge and top`,
    mid.items['item-1'].x === snapped.x && mid.items['item-1'].y === snapped.y,
    { shown: mid.items['item-1'], snapped },
  );
  const vertical = mid.guides.find((guide) => guide.axis === 'x' && guide.position === snapped.x);
  const horizontal = mid.guides.find((guide) => guide.axis === 'y' && guide.position === snapped.y);
  check(
    `${at}: … with a vertical guide on the shared edge and a horizontal one on the shared top, 1px thick`,
    !!vertical && !!horizontal && Math.abs(vertical.width - 1) < 0.2 && Math.abs(horizontal.height - 1) < 0.2,
    mid.guides,
  );
  check(
    `${at}: the guides are the theme's accent colour (color.secondary)`,
    mid.guides.every((guide) => guide.color === 'rgb(0, 109, 235)'),
    mid.guides.map((guide) => guide.color),
  );
  check(`${at}: the saved position is the snapped one`, saved?.x === snapped.x && saved?.y === snapped.y, {
    saved,
    snapped,
  });
  check(`${at}: the guides go away on drop`, after.guides.length === 0, after.guides);
}

// --- Alt turns snapping off ------------------------------------------------------------------------
await place(start);
await open(page, 1);
{
  const { before, mid, saved } = await dragNextTo(page, { alt: true });
  const target = before.items['item-0'];
  const free = { x: target.x + target.width + OFF.x, y: target.y + OFF.y };
  check(
    'Alt held: the story goes exactly where it is dragged, with no guides',
    mid.guides.length === 0 && saved?.x === free.x && saved?.y === free.y,
    { saved, free, guides: mid.guides },
  );
}
await place(start);
await open(page, 1);
{
  const { mid, extra } = await dragNextTo(page, {
    during: async () => {
      await page.keyboard.down('Alt');
      await page.waitForTimeout(150);
      const held = await state(page);
      await page.keyboard.up('Alt');
      await page.waitForTimeout(150);
      return { held, released: await state(page) };
    },
  });
  check(
    'pressing Alt mid-drag, the pointer still, unsnaps the story and removes the guides; releasing it snaps again',
    mid.guides.length > 0 &&
      extra.held.guides.length === 0 &&
      extra.held.items['item-1'].x !== mid.items['item-1'].x &&
      extra.released.guides.length > 0 &&
      extra.released.items['item-1'].x === mid.items['item-1'].x,
    { mid: mid.items['item-1'], held: extra.held.items['item-1'], released: extra.released.items['item-1'] },
  );
}

// --- Shift moves along one axis ------------------------------------------------------------------------
/** Drags item-1 by its title bar by (`dx`, `dy`) screen px, holding `keys`; `during` runs before the drop. */
async function dragBy(page, { dx, dy, keys = [], during }) {
  const before = await state(page);
  const title = await boxInPage(page, '[data-colab-item="item-1"] [data-story-frame-title]');
  const from = { x: title.x + 10, y: title.y + title.height / 2 };
  for (const key of keys) await page.keyboard.down(key);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
  await page.waitForTimeout(150);
  const result = { before, mid: await state(page), extra: during ? await during() : undefined };
  await page.mouse.up();
  for (const key of keys) await page.keyboard.up(key);
  await page.waitForTimeout(800);
  result.after = await state(page);
  result.saved = readCollection().items.find((item) => item.id === 'item-1').position;
  return result;
}

// Horizontal, onto item-0's right edge. item-1 starts level with item-0's top, so a free drag a few
// px down would snap and guide on y too; with Shift y stays put and only x snaps and guides.
for (const dx of [1, -1]) {
  const side = dx > 0 ? 'right' : 'left';
  await place(
    dx > 0
      ? { 'item-0': { x: 700, y: 0 }, 'item-1': { x: 0, y: 0 } }
      : { 'item-0': { x: 0, y: 0 }, 'item-1': { x: 900, y: 0 } },
  );
  await open(page, 1);
  const s = await state(page);
  const target = s.items['item-0'];
  const moving = s.items['item-1'];
  const edge = dx > 0 ? target.x - moving.width : target.x + target.width;
  const { mid, saved } = await dragBy(page, { dx: edge - moving.x + OFF.x, dy: OFF.y, keys: ['Shift'] });
  check(
    `Shift, dragged ${side}: only x changes, snapped to item-0's edge, with only a vertical guide; the save matches`,
    mid.items['item-1'].x === edge &&
      mid.items['item-1'].y === 0 &&
      mid.guides.length > 0 &&
      mid.guides.every((guide) => guide.axis === 'x') &&
      saved?.x === edge &&
      saved?.y === 0,
    { shown: mid.items['item-1'], saved, edge, guides: mid.guides },
  );
}

// Vertical, up and down, far from any edge on x.
for (const dy of [180, -180]) {
  const side = dy > 0 ? 'down' : 'up';
  const from = { x: 900, y: 300 };
  await place({ 'item-0': { x: 0, y: 0 }, 'item-1': from });
  await open(page, 1);
  const { mid, saved } = await dragBy(page, { dx: 30, dy, keys: ['Shift'] });
  check(
    `Shift, dragged ${side}: only y changes; the save matches`,
    mid.items['item-1'].x === from.x &&
      mid.items['item-1'].y !== from.y &&
      Math.sign(mid.items['item-1'].y - from.y) === Math.sign(dy) &&
      mid.guides.every((guide) => guide.axis === 'y') &&
      saved?.x === from.x &&
      saved?.y === mid.items['item-1'].y,
    { shown: mid.items['item-1'], saved, guides: mid.guides },
  );
}

// Pressed mid-drag, the pointer still: locks at once; released, back to the pointer.
{
  const from = { x: 700, y: 300 };
  await place({ 'item-0': { x: 0, y: 0 }, 'item-1': from });
  await open(page, 1);
  const { mid, extra, saved } = await dragBy(page, {
    dx: 200,
    dy: 80,
    during: async () => {
      await page.keyboard.down('Shift');
      await page.waitForTimeout(150);
      const held = await state(page);
      await page.keyboard.up('Shift');
      await page.waitForTimeout(150);
      return { held, released: await state(page) };
    },
  });
  check(
    'pressing Shift mid-drag locks the story to x at once; releasing it moves freely from the pointer again',
    mid.items['item-1'].y !== from.y &&
      extra.held.items['item-1'].x === mid.items['item-1'].x &&
      extra.held.items['item-1'].y === from.y &&
      extra.released.items['item-1'].x === mid.items['item-1'].x &&
      extra.released.items['item-1'].y === mid.items['item-1'].y &&
      saved?.y === mid.items['item-1'].y,
    { mid: mid.items['item-1'], held: extra.held.items['item-1'], released: extra.released.items['item-1'], saved },
  );
}

// Shift with Alt: one axis, no snapping.
{
  await place({ 'item-0': { x: 700, y: 0 }, 'item-1': { x: 0, y: 0 } });
  await open(page, 1);
  const s = await state(page);
  const edge = s.items['item-0'].x - s.items['item-1'].width;
  const { mid, saved } = await dragBy(page, { dx: edge + OFF.x, dy: OFF.y, keys: ['Shift', 'Alt'] });
  check(
    'Shift with Alt: only x changes, exactly as dragged, with no guides',
    mid.guides.length === 0 && saved?.x === edge + OFF.x && saved?.y === 0,
    { saved, expected: { x: edge + OFF.x, y: 0 }, guides: mid.guides },
  );
}

// --- Arrow-key nudges do not snap ----------------------------------------------------------------------
{
  const s = await state(page);
  const target = s.items['item-0'];
  await place({ ...start, 'item-1': { x: target.x + target.width + 3, y: 300 } });
  await open(page, 1);
  const grip = page
    .frameLocator('#storybook-preview-iframe')
    .locator('[data-colab-item="item-1"] [data-colab-item-grip]');
  await grip.focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(800);
  const saved = readCollection().items.find((item) => item.id === 'item-1').position;
  check(
    'an arrow-key nudge moves by its step (10px), not to the edge 3px away',
    saved?.x === target.x + target.width + 3 - 10,
    { saved, edge: target.x + target.width },
  );
}

// --- Resizing with the width handle ---------------------------------------------------------------
const handleOf = (page) => boxInPage(page, '[data-colab-item="item-0"] [data-colab-width-handle]');
const widthState = (page) =>
  inPage(page, (doc) => {
    const handle = doc.querySelector('[data-colab-item="item-0"] [data-colab-width-handle]');
    return {
      now: Number(handle.getAttribute('aria-valuenow')),
      label: doc.querySelector('[data-colab-item="item-0"] [data-colab-width-label]')?.textContent ?? null,
    };
  });

/** Drags item-0's width handle so its right edge lands `by` screen px right of world x `edge`. */
async function resizeTo(page, edge, { by = OFF.x, alt = false, during } = {}) {
  const before = await state(page);
  const { zoom } = before;
  const own = before.items['item-0'];
  const handle = await handleOf(page);
  const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  // Check the unassisted point in both documents before pressing. Don't scroll or force a hit.
  const probe = await page.evaluateHandle(({ x, y }) => {
    const preview = document.querySelector('#storybook-preview-iframe');
    const box = preview.getBoundingClientRect();
    const doc = preview.contentDocument;
    const rail = doc.querySelector('[data-colab-item="item-0"] [data-colab-width-handle]');
    const hit = document.elementFromPoint(x, y) === preview && doc.elementFromPoint(x - box.x, y - box.y) === rail;
    const events = [];
    for (const type of ['pointerdown', 'gotpointercapture', 'pointercancel', 'pointerup', 'lostpointercapture'])
      rail.addEventListener(type, () => events.push(type), { once: true });
    return { hit, events };
  }, from);
  const dx = (edge - (own.x + own.width)) * zoom + by;
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y, { steps: 6 });
  await page.waitForTimeout(250);
  const result = { before, mid: await state(page), midWidth: await widthState(page) };
  result.extra = during ? await during() : undefined;
  await page.mouse.up();
  if (alt) await page.keyboard.up('Alt');
  await page.waitForTimeout(400);
  result.after = await state(page);
  result.afterWidth = await widthState(page);
  const pointer = await probe.jsonValue();
  await probe.dispose();
  const evidence = { zoom, edge, by, alt, from, dx, handle, pointer, mid: result.midWidth, after: result.afterWidth };
  console.log('KEY-02 resize', JSON.stringify(evidence));
  check(
    'the visible width rail captures and releases the drag',
    pointer.hit && pointer.events.join(' ') === 'pointerdown gotpointercapture pointerup lostpointercapture',
    evidence,
  );
  return result;
}

const right = (item) => item.x + item.width;
// item-1 below item-0, its right edge (x -100 + its width) well inside item-0's width and away from
// any viewport width.
const besideRight = { 'item-0': { x: 0, y: 0 }, 'item-1': { x: -100, y: 500 } };
let boxWidth = 0;
for (const zoom of [0.25, 1, 2]) {
  const at = `resize ${zoom * 100}%`;
  await place(besideRight);
  await open(page, zoom, { resize: true });
  const s = await state(page);
  const edge = right(s.items['item-1']);
  boxWidth = s.items['item-1'].width;
  const { mid, after, afterWidth } = await resizeTo(page, edge, {
    during: zoom === 1 ? () => page.screenshot({ path: `${OUT}/collection-snap-resize.png` }) : undefined,
  });
  check(
    `${at}: while dragging, the right edge snaps to the other story's right edge`,
    right(mid.items['item-0']) === edge,
    { shown: right(mid.items['item-0']), edge },
  );
  const guide = mid.guides.find((g) => g.axis === 'x' && g.position === edge);
  check(`${at}: … with a 1px vertical guide on that edge`, !!guide && Math.abs(guide.width - 1) < 0.2, mid.guides);
  check(
    `${at}: release keeps the snapped width and the guide goes away`,
    right(after.items['item-0']) === edge && after.guides.length === 0 && afterWidth.label === null,
    { right: right(after.items['item-0']), edge, guides: after.guides, label: afterWidth.label },
  );
}

// The other story's left edge, at 100%.
{
  // Where the other story's right edge was above.
  const edge = -100 + boxWidth;
  await place({ 'item-0': { x: 0, y: 0 }, 'item-1': { x: edge, y: 500 } });
  await open(page, 1, { resize: true });
  const { mid } = await resizeTo(page, edge, { by: -5 });
  check(
    "the right edge snaps to the other story's left edge, with a guide",
    right(mid.items['item-0']) === edge && mid.guides.some((g) => g.axis === 'x' && g.position === edge),
    { shown: right(mid.items['item-0']), edge, guides: mid.guides },
  );
}

// A viewport width still snaps and is named; the other story is far away.
{
  await place({ 'item-0': { x: 0, y: 0 }, 'item-1': { x: 2000, y: 2000 } });
  await open(page, 1, { resize: true });
  const own = (await state(page)).items['item-0'];
  const extra = own.width - (await widthState(page)).now;
  const { midWidth, afterWidth } = await resizeTo(page, own.x + 414 + extra, { by: 3 });
  check(
    'a viewport width (414) still snaps, and the label names it',
    midWidth.now === 414 && /^414 px\S/.test(midWidth.label ?? '') && afterWidth.now === 414,
    { midWidth, afterWidth },
  );
}

// Alt turns off both kinds of snapping.
{
  await place(besideRight);
  await open(page, 1, { resize: true });
  const edge = right((await state(page)).items['item-1']);
  const { mid } = await resizeTo(page, edge, { alt: true });
  check(
    'Alt held: the right edge goes exactly where it is dragged, with no guide',
    right(mid.items['item-0']) === edge + OFF.x && mid.guides.length === 0,
    { shown: right(mid.items['item-0']), edge, guides: mid.guides },
  );
  await place({ 'item-0': { x: 0, y: 0 }, 'item-1': { x: 2000, y: 2000 } });
  await open(page, 1, { resize: true });
  const own = (await state(page)).items['item-0'];
  const extra = own.width - (await widthState(page)).now;
  const { midWidth } = await resizeTo(page, own.x + 414 + extra, { by: 3, alt: true });
  check('Alt held: no viewport snap either', midWidth.now === 417 && midWidth.label === '417 px', midWidth);
}
{
  await place(besideRight);
  await open(page, 1, { resize: true });
  const edge = right((await state(page)).items['item-1']);
  const { mid, extra } = await resizeTo(page, edge, {
    during: async () => {
      await page.keyboard.down('Alt');
      await page.waitForTimeout(150);
      const held = await state(page);
      await page.keyboard.up('Alt');
      await page.waitForTimeout(150);
      return { held, released: await state(page) };
    },
  });
  check(
    'pressing Alt mid-resize, the pointer still, unsnaps and removes the guide; releasing it snaps again',
    mid.guides.length > 0 &&
      extra.held.guides.length === 0 &&
      right(extra.held.items['item-0']) === edge + OFF.x &&
      extra.released.guides.length > 0 &&
      right(extra.released.items['item-0']) === edge,
    { mid: right(mid.items['item-0']), held: right(extra.held.items['item-0']), edge },
  );
}

check('no page errors', errors.length === 0, errors);
await browser.close();

// Dark: the guides on the dark theme.
await place(start);
const dark = await launch({ dpr: 1, width: 1440, height: 900, colorScheme: 'dark' });
await dark.page.goto(COLLECTION_URL);
await waitForCollection(dark.page, 2);
await open(dark.page, 1);
await dragNextTo(dark.page, {
  during: () => dark.page.screenshot({ path: `${OUT}/collection-snap-guides-dark.png` }),
});
check('no page errors (dark)', dark.errors.length === 0, dark.errors);
await dark.browser.close();
done();
