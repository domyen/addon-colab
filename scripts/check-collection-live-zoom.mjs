// Zooming the canvas with the pointer over a live story (issue #31):
// - a live story takes the pointer, so its iframe gets the wheel; Cmd/Ctrl+wheel there (and a
//   trackpad pinch, which arrives as Ctrl+wheel) still zooms the canvas, around the pointer, as it
//   does over a paused story or the background;
// - plain wheels pan over empty content and scroll over actual story scroll regions.
// Run with `pnpm check:browser collection-live-zoom`.
import { writeFileSync } from 'node:fs';

import { check, COLLECTION_FILE, COLLECTION_URL, done, launch, STORIES, waitForCollection } from './collection-lib.mjs';

const OUT = process.env.OUT ?? '.';

writeFileSync(
  COLLECTION_FILE,
  JSON.stringify(
    {
      schemaVersion: 3,
      id: 'collection',
      name: 'Collection',
      view: 'canvas',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      items: [
        { id: 'item-0', storyId: STORIES[0], position: { x: 0, y: 0 } },
        { id: 'item-1', storyId: STORIES[1], position: { x: 600, y: 0 } },
      ],
      threads: [],
    },
    null,
    2,
  ) + '\n',
);
await new Promise((resolve) => setTimeout(resolve, 600));

const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
const preview = page.frameLocator('#storybook-preview-iframe');

/** The canvas's zoom, and item-0's box and its iframe's box, in page px. */
const state = () =>
  page.evaluate(() => {
    const outer = document.querySelector('#storybook-preview-iframe');
    const o = outer.getBoundingClientRect();
    const doc = outer.contentDocument;
    const box = (el) => {
      const r = el?.getBoundingClientRect();
      return r && { x: o.x + r.x, y: o.y + r.y, width: r.width, height: r.height };
    };
    const item = doc.querySelector('[data-colab-item="item-0"]');
    const iframe = item?.querySelector('iframe');
    return {
      zoom: Number(doc.querySelector('[data-colab-zoom-level]')?.getAttribute('data-colab-zoom-level')),
      item: box(item),
      iframe: box(iframe),
      src: iframe?.getAttribute('src') ?? null,
    };
  });
const near = (a, b, tolerance = 2) => Math.abs(a - b) <= tolerance;

/** Wheel at `at` with `modifier` held; resolves to the state before and after. */
async function wheelAt(at, modifier, dy = -50) {
  const before = await state();
  await page.mouse.move(at.x, at.y);
  if (modifier) await page.keyboard.down(modifier);
  await page.mouse.wheel(0, dy);
  if (modifier) await page.keyboard.up(modifier);
  await page.waitForTimeout(300);
  return { before, after: await state() };
}

/** Whether the zoom grew around `at`: the point under the pointer stayed put. */
function zoomedAround({ before, after }, at) {
  const k = after.zoom / before.zoom;
  return (
    k > 1.2 &&
    near(after.item.x, at.x + (before.item.x - at.x) * k) &&
    near(after.item.y, at.y + (before.item.y - at.y) * k)
  );
}

try {
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 2);
  await page.waitForTimeout(1500);
  await preview.locator('[data-colab-zoom="reset"]').click();
  await page.waitForTimeout(300);

  // Explicit Pause: retain the frozen canvas gesture case now that normal entry is Live.
  const firstItem = preview.locator('[data-colab-item="item-0"]');
  await firstItem.getByRole('button', { name: 'Pause', exact: true }).click();
  await firstItem.locator('iframe[data-story-frame-open]').waitFor();
  let s = await state();
  const centre = (box) => ({ x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) });
  let at = centre(s.iframe);
  let r = await wheelAt(at, 'Meta');
  check('Cmd+wheel over a paused story zooms the canvas around the pointer', zoomedAround(r, at), r);
  // Test the zoom invalidation boundary directly rather than gating on machine-dependent timings.
  const inverse = await preview.locator('[data-colab-canvas]').evaluate((canvas) => {
    const read = (selector) =>
      Number(getComputedStyle(canvas.querySelector(selector)).getPropertyValue('--colab-unzoom'));
    return {
      title: read('[data-story-frame-title]'),
      button: read('[data-colab-canvas-controls] button'),
      resize: read('[data-colab-width-handle]'),
    };
  });
  check(
    'inverse zoom reaches resize handles but stops before story titles and fixed buttons',
    inverse.title === 1 && inverse.button === 1 && Math.abs(inverse.resize * r.after.zoom - 1) < 1e-4,
    inverse,
  );
  await preview.locator('[data-colab-zoom="reset"]').click();
  await page.waitForTimeout(300);

  // Live: reloads without freeze and takes the pointer.
  await preview.locator('[data-colab-item="item-0"]').getByRole('button', { name: 'Live', exact: true }).click();
  await page.waitForFunction(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const iframe = doc.querySelector('[data-colab-item="item-0"] iframe');
    return iframe && !iframe.src.includes('freeze') && iframe.contentDocument?.body?.classList.contains('sb-show-main');
  });
  await page.waitForTimeout(500);
  s = await state();
  at = centre(s.iframe);
  const hit = await page.evaluate(({ x, y }) => {
    const outer = document.querySelector('#storybook-preview-iframe');
    const o = outer.getBoundingClientRect();
    return outer.contentDocument.elementFromPoint(x - o.x, y - o.y)?.tagName;
  }, at);
  check('a live story takes the pointer (its iframe is under it)', hit === 'IFRAME', hit);

  r = await wheelAt(at, 'Meta');
  check('Cmd+wheel over a live story zooms the canvas around the pointer', zoomedAround(r, at), r);
  await page.screenshot({ path: `${OUT}/collection-live-zoom.png` });

  s = await state();
  at = centre(s.iframe);
  r = await wheelAt(at, 'Control');
  check('Ctrl+wheel (a trackpad pinch) over a live story zooms the canvas too', zoomedAround(r, at), r);

  s = await state();
  at = centre(s.iframe);
  r = await wheelAt(at, null, 80);
  check('unconsumed wheel over Live content pans the canvas', near(r.after.item.y, r.before.item.y - 80), r);
  const frame = preview.locator('[data-colab-item="item-0"] iframe[data-story-frame-iframe]');
  await frame.evaluate((f) => {
    const d = f.contentDocument;
    const list = d.createElement('div');
    list.id = 'scroll-test';
    list.style.cssText = 'position:fixed;inset:0;overflow:auto;z-index:9999';
    list.innerHTML = '<div style="height:2000px">Scrollable list</div>';
    d.body.append(list);
  });
  at = centre((await state()).iframe);
  r = await wheelAt(at, null, 80);
  check(
    'Live story consumes the wheel inside a scrollable list',
    await frame.evaluate((f) => f.contentDocument.querySelector('#scroll-test').scrollTop > 0),
  );
  check(
    'scrolling that list leaves the canvas where it is',
    r.after.zoom === r.before.zoom && near(r.after.item.x, r.before.item.x) && near(r.after.item.y, r.before.item.y),
    r,
  );

  check('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
done();
