// Inverse zoom follows the visible frame, not every retained wrapper. Guard
// the first pan-only visual entry after a zoom, without a wall-clock threshold.
import { writeFileSync } from 'node:fs';

import { check, COLLECTION_FILE, COLLECTION_URL, done, launch, STORIES, waitForCollection } from './collection-lib.mjs';

const timestamp = '2026-12-01T10:00:00.000Z';
writeFileSync(
  COLLECTION_FILE,
  JSON.stringify({
    schemaVersion: 3,
    id: 'collection',
    name: 'Collection',
    view: 'canvas',
    createdAt: timestamp,
    updatedAt: timestamp,
    items: [
      { id: 'near', storyId: STORIES[0], position: { x: 0, y: 80 }, viewport: { width: 520 }, height: 240 },
      { id: 'far', storyId: STORIES[1], position: { x: 5600, y: 80 }, viewport: { width: 520 }, height: 240 },
    ],
    threads: [],
  }),
);

const { browser, page, errors } = await launch({ dpr: 1 });
const canvas = page.frameLocator('#storybook-preview-iframe').locator('[data-colab-canvas]');
try {
  await page.addInitScript(() => {
    if (window !== top) return;
    try {
      sessionStorage.setItem('addon-colab/canvas-viewport/collection', JSON.stringify({ x: 75, y: 64, zoom: 0.7 }));
    } catch {}
  });
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 2);
  const sample = await canvas.evaluateHandle((root) => {
    const far = root.querySelector('[data-colab-item="far"]');
    const near = root.querySelector('[data-colab-item="near"]');
    const surface = root.querySelector('[data-view="canvas"]');
    const inverse = (element) => Number(getComputedStyle(element).getPropertyValue('--colab-unzoom'));
    const read = () => {
      const viewport = root.getBoundingClientRect();
      const box = far.getBoundingClientRect();
      return {
        zoom: new DOMMatrixReadOnly(surface.style.transform).a,
        root: inverse(root),
        near: inverse(near),
        far: inverse(far),
        handle: inverse(far.querySelector('[data-colab-width-handle]')),
        title: inverse(far.querySelector('[data-story-frame-title]')),
        action: inverse(root.querySelector('[data-colab-canvas-controls] button')),
        delta: box.left - viewport.left - viewport.width * 0.48,
        onScreen:
          box.left < viewport.right &&
          box.right > viewport.left &&
          box.top < viewport.bottom &&
          box.bottom > viewport.top,
        sameOwner: root.querySelector('[data-colab-item="far"]') === far,
      };
    };
    return {
      read,
      firstVisiblePaint() {
        const result = { value: null };
        const observer = new MutationObserver(() => {
          const state = read();
          if (state.onScreen) {
            result.value = state;
            observer.disconnect();
          }
        });
        observer.observe(surface, { attributes: true, attributeFilter: ['style'] });
        return result;
      },
    };
  });
  const initial = await sample.evaluate((x) => x.read());
  const bounds = await canvas.boundingBox();
  await page.mouse.move(bounds.x + bounds.width * 0.48, bounds.y + bounds.height * 0.72);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -38);
  await page.keyboard.up('Control');
  await page.waitForFunction((start) => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const surface = doc.querySelector('[data-view="canvas"]');
    return new DOMMatrixReadOnly(surface.style.transform).a > start + 0.05;
  }, initial.zoom);
  const zoomed = await sample.evaluate((x) => x.read());
  const exact = (a, b) => Math.abs(a - b) < 1e-5;
  check(
    'zoom updates the visible frame but not the far passive frame',
    !zoomed.onScreen &&
      exact(zoomed.near, zoomed.root) &&
      exact(zoomed.far, initial.far) &&
      !exact(zoomed.far, zoomed.root),
    { initial, zoomed },
  );

  const first = await sample.evaluateHandle((x) => x.firstVisiblePaint());
  await page.mouse.wheel(zoomed.delta, 0);
  const preview = page
    .frames()
    .find((frame) => frame.parentFrame() && frame.url().includes('colab-collection-collection--collection'));
  await preview.waitForFunction((result) => !!result.value, first);
  const entered = await first.evaluate((result) => result.value);
  check(
    'the first pan-only visual commit has exact resize scale, fixed title/action scale and the same frame owner',
    exact(entered.zoom, zoomed.zoom) &&
      exact(entered.far, zoomed.root) &&
      exact(entered.handle, zoomed.root) &&
      entered.title === 1 &&
      entered.action === 1 &&
      entered.sameOwner,
    entered,
  );
  check('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
done();
