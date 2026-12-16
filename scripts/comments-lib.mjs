// Helpers for the comment checks (scripts/check-collection-comments*.mjs): where story elements and
// pins are on the manager page, computed independently of the addon's own geometry (from the nested
// iframes' rects), and the steps a user takes (comment mode, hover, press, write, send).
import { writeFileSync } from 'node:fs';

import { arrange, COLLECTION_FILE, readCollection } from './collection-lib.mjs';

/** Writes the test collection with `items` ({ id, storyId, viewport? }), `view` and `threads`. */
export async function writeCommentCollection({ items, view = 'grid', threads = [] }) {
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
        threads,
      },
      null,
      2,
    ) + '\n',
  );
  await new Promise((done) => setTimeout(done, 600));
}

/**
 * Where an element of a story is on the manager page: `find` is { selector, text? } (the first
 * element in the story's document matching the selector, with that exact trimmed text). Also the
 * frame body's box, the story iframe's drawn scale and its scroll position. Null when the item has
 * no iframe or the element is not there.
 */
export function storyElement(page, itemId, find) {
  return page.evaluate(
    ([itemId, find]) => {
      const outer = document.querySelector('#storybook-preview-iframe');
      const o = outer.getBoundingClientRect();
      const doc = outer.contentDocument;
      const item = doc.querySelector(`[data-colab-item="${itemId}"]`);
      const iframe = item?.querySelector('iframe[data-story-frame-iframe]');
      const story = iframe?.contentDocument;
      if (!iframe || !story) return null;
      // Storybook's toolbar zoom scales the preview iframe itself: its pixels are `zoom` page pixels.
      const zoom = o.width / outer.offsetWidth;
      const i = iframe.getBoundingClientRect();
      const scale = (i.width / iframe.offsetWidth) * zoom;
      const layer = item.querySelector('[data-colab-comment-layer]').getBoundingClientRect();
      const body = {
        left: o.left + layer.left * zoom,
        top: o.top + layer.top * zoom,
        right: o.left + layer.right * zoom,
        bottom: o.top + layer.bottom * zoom,
      };
      const frame = {
        left: o.left + i.left * zoom,
        top: o.top + i.top * zoom,
        scale,
        zoom,
        scrollX: iframe.contentWindow.scrollX,
        scrollY: iframe.contentWindow.scrollY,
      };
      if (!find) return { body, frame };
      const element = [...story.querySelectorAll(find.selector)].find(
        (el) => find.text === undefined || el.textContent.trim() === find.text,
      );
      if (!element) return { body, frame, element: null };
      const r = element.getBoundingClientRect();
      const left = frame.left + r.left * scale;
      const top = frame.top + r.top * scale;
      return {
        body,
        frame,
        element: {
          left,
          top,
          right: left + r.width * scale,
          bottom: top + r.height * scale,
          width: r.width * scale,
          height: r.height * scale,
          x: left + (r.width * scale) / 2,
          y: top + (r.height * scale) / 2,
        },
      };
    },
    [itemId, find],
  );
}

/** Every pin on the page (or one thread's): its box on the manager page, state and item. */
export function pins(page, threadId) {
  return page.evaluate((threadId) => {
    const outer = document.querySelector('#storybook-preview-iframe');
    const o = outer.getBoundingClientRect();
    const zoom = o.width / outer.offsetWidth;
    const doc = outer.contentDocument;
    const list = [...doc.querySelectorAll(threadId ? `[data-colab-pin="${threadId}"]` : '[data-colab-pin]')];
    return list.map((pin) => {
      const r = pin.getBoundingClientRect();
      const tip = new DOMPoint(10, 24).matrixTransform(pin.querySelector('svg').getScreenCTM());
      return {
        id: pin.getAttribute('data-colab-pin'),
        tipX: o.left + tip.x * zoom,
        tipY: o.top + tip.y * zoom,
        item: pin.closest('[data-colab-item]')?.getAttribute('data-colab-item'),
        state: pin.getAttribute('data-state'),
        left: o.left + r.left * zoom,
        top: o.top + r.top * zoom,
        bottom: o.top + r.bottom * zoom,
        right: o.left + r.right * zoom,
        label: pin.getAttribute('aria-label'),
      };
    });
  }, threadId);
}

export const PIN = 28;
const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Where a pin should be for a point on the page (its bottom-left corner on the point), kept inside
 * the frame body as the page draws it. With `element` (its page box), a pin that keeping it inside
 * would put over its element goes below the element's bottom-right corner when it fits there
 * (else it stays).
 */
function anchorBox(point, body, zoom = 1, element) {
  const size = PIN * zoom;
  const inside = (left, top) => ({
    left: clamp(left, body.left, body.right - size),
    top: clamp(top, body.top, body.bottom - size),
  });
  const wanted = { left: point.x, top: point.y - size };
  const box = inside(wanted.left, wanted.top);
  const clamped = Math.abs(box.left - wanted.left) > 0.01 || Math.abs(box.top - wanted.top) > 0.01;
  const pointInside = point.x >= body.left && point.x <= body.right && point.y >= body.top && point.y <= body.bottom;
  const covers = (b) =>
    !!element &&
    b.left < element.right - 0.01 &&
    b.left + size > element.left + 0.01 &&
    b.top < element.bottom - 0.01 &&
    b.top + size > element.top + 0.01;
  if (!clamped || !pointInside || !covers(box)) return box;
  const below = inside(element.right - size, element.bottom);
  return covers(below) ? box : below;
}

/** A posted pin has a 20×24 screen-pixel footprint, centered over the saved point. */
export function expectedPin(point, body, zoom = 1, element) {
  if (!element) return { tipX: point.x, tipY: point.y };
  const box = anchorBox(point, body, zoom, element);
  const below = element && Math.abs(box.top - element.bottom) < 0.01;
  return {
    left: clamp(below ? element.right - 20 : point.x - 10, body.left, body.right - 20),
    top: clamp(below ? element.bottom : point.y - 24, body.top, body.bottom - 24),
  };
}

/** Whether a pin is where `expectedPin` says, to within `tolerance` px. */
export function pinAt(pin, expected, tolerance = 1.5) {
  if (expected.tipX !== undefined)
    return !!pin && Math.abs(pin.tipX - expected.tipX) < 0.2 && Math.abs(pin.tipY - expected.tipY) < 0.2;
  return !!pin && Math.abs(pin.left - expected.left) <= tolerance && Math.abs(pin.top - expected.top) <= tolerance;
}

/** Pointer anchors track the picked fraction. Older anchors keep their corner. */
export async function elementPinCheck(page, threadId, itemId, find) {
  const [pin] = await pins(page, threadId);
  const geo = await storyElement(page, itemId, find);
  if (!pin || !geo?.element) return { ok: false, pin, geo };
  const point = readCollection().threads.find((t) => t.id === threadId)?.anchor.point;
  const expected = point
    ? { tipX: geo.element.left + geo.element.width * point.u, tipY: geo.element.top + geo.element.height * point.v }
    : expectedPin({ x: geo.element.right, y: geo.element.top }, geo.body, geo.frame.scale, geo.element);
  return { ok: pin.state === 'attached' && pinAt(pin, expected), pin, expected, element: geo.element };
}

/** Waits until a thread's pin is in `state`. */
export async function waitForPinState(page, threadId, state, timeout = 15000) {
  await page.waitForFunction(
    ([threadId, state]) => {
      const doc = document.querySelector('#storybook-preview-iframe')?.contentDocument;
      return doc?.querySelector(`[data-colab-pin="${threadId}"]`)?.getAttribute('data-state') === state;
    },
    [threadId, state],
    { timeout, polling: 50 },
  );
}

/**
 * Waits until no story frame on the page is loading: each has rendered, or is unloaded because it is
 * far from view (and at least one has rendered).
 */
export async function waitForFramesReady(page, timeout = 60000) {
  await page.waitForFunction(
    () => {
      const doc = document.querySelector('#storybook-preview-iframe')?.contentDocument;
      const states = [...(doc?.querySelectorAll('[data-colab-item] [data-story-frame]') ?? [])].map((frame) =>
        frame.getAttribute('data-story-frame-status'),
      );
      return states.includes('ready') && states.every((state) => state === 'ready' || state === 'idle');
    },
    null,
    { timeout, polling: 100 },
  );
  await page.waitForTimeout(300);
}

/** Scrolls the page until an item is in view and waits for its story to render. */
export async function showItem(page, itemId, timeout = 30000) {
  // Pans the canvas (its `colab-pan-by` event, as the page's own reveal does) so the story's top-left
  // part is in view: a browser scroll cannot reach stories above or left of the view.
  await page.evaluate((itemId) => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const canvas = doc.querySelector('[data-colab-canvas]');
    const item = doc.querySelector(`[data-colab-item="${itemId}"]`).getBoundingClientRect();
    const view = canvas.getBoundingClientRect();
    const margin = 24;
    const along = (start, size, viewStart, viewSize) => {
      if (start >= viewStart + margin && start + size <= viewStart + viewSize - margin) return 0;
      return start - (viewStart + margin);
    };
    const dx = along(item.left, item.width, view.left, view.width);
    const dy = along(item.top, item.height, view.top, view.height);
    if (dx || dy) canvas.dispatchEvent(new CustomEvent('colab-pan-by', { detail: { dx, dy } }));
  }, itemId);
  await page.waitForFunction(
    (itemId) =>
      document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelector(`[data-colab-item="${itemId}"] [data-story-frame]`)
        ?.getAttribute('data-story-frame-status') === 'ready',
    itemId,
    { timeout, polling: 100 },
  );
  await page.waitForTimeout(250);
}

/** The highlight box comment mode draws, on the manager page. */
export function hoverBox(page) {
  return page.evaluate(() => {
    const outer = document.querySelector('#storybook-preview-iframe');
    const o = outer.getBoundingClientRect();
    const zoom = o.width / outer.offsetWidth;
    const box = outer.contentDocument.querySelector('[data-colab-hover]');
    if (!box) return null;
    const r = box.getBoundingClientRect();
    return {
      kind: box.getAttribute('data-kind'),
      label: box.textContent,
      left: o.left + r.left * zoom,
      top: o.top + r.top * zoom,
      width: r.width * zoom,
      height: r.height * zoom,
    };
  });
}

export const sameBox = (a, b, tolerance = 1.5) =>
  !!a &&
  !!b &&
  Math.abs(a.left - b.left) <= tolerance &&
  Math.abs(a.top - b.top) <= tolerance &&
  Math.abs(a.width - b.width) <= tolerance &&
  Math.abs(a.height - b.height) <= tolerance;

/** Waits until the collection file has `count` threads; returns them. */
export async function waitForThreads(count, timeout = 10000) {
  const started = Date.now();
  for (;;) {
    const threads = readCollection().threads;
    if (threads.length >= count) return threads;
    if (Date.now() - started > timeout) throw new Error(`Expected ${count} threads, the file has ${threads.length}`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

/**
 * Presses at a page point in comment mode and sends `body` from the composer that opens. Returns
 * the thread the file then has, and the composer's label.
 */
export async function startThread(page, point, body) {
  const preview = page.frameLocator('#storybook-preview-iframe');
  const before = readCollection().threads.length;
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(120);
  await page.mouse.click(point.x, point.y);
  const composer = preview.locator('[data-colab-composer="thread"]');
  await composer.waitFor({ timeout: 5000 });
  const label = await preview.locator('[data-colab-draft] > span').first().textContent();
  await composer.fill(body);
  await preview.locator('[data-colab-submit="thread"]').click();
  const threads = await waitForThreads(before + 1);
  await preview.locator('[data-colab-draft]').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(250);
  return { thread: threads[threads.length - 1], label };
}

/** Arranges the stories (grid, rows or columns) from the toolbar's Arrange menu and waits for the frames to settle. */
export async function arrangeStories(page, arrangement) {
  const preview = page.frameLocator('#storybook-preview-iframe');
  await arrange(preview, arrangement);
  await page.waitForFunction(
    (arrangement) =>
      document
        .querySelector('#storybook-preview-iframe')
        ?.contentDocument?.querySelector(`[data-colab-collection-arrangement="${arrangement}"]`),
    arrangement,
  );
  await page.waitForTimeout(500);
}

/** Whether comment mode is on. */
export const commentMode = (page) =>
  page.evaluate(
    () =>
      !!document
        .querySelector('#storybook-preview-iframe')
        ?.contentDocument?.querySelector('[data-colab-collection][data-colab-comment-mode]'),
  );

/** Scrolls a story inside its frame (its document) and waits a frame. */
export async function scrollStory(page, itemId, top) {
  await page.evaluate(
    ([itemId, top]) => {
      const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
      doc.querySelector(`[data-colab-item="${itemId}"] iframe`).contentWindow.scrollTo(0, top);
    },
    [itemId, top],
  );
  await page.waitForTimeout(150);
}
