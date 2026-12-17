// A cold, approved short preview paints while its default interactive owner
// boots. Record actual compositor pixels through the handoff, then use its
// real control on the first click. No warmed images or manual Live intent.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { COLLECTION_FILE, launch } from './collection-lib.mjs';
import { install, url, viewport } from './canvas-fixture.mjs';
import { grid, markup } from './canvas-grid.mjs';
import { film } from './canvas-film.mjs';

const index = 3;
const { id, storyId, width, height, path } = grid[index];
const zoom = 0.523;
const level = {
  zoom,
  bucket: 52.3,
  cols: Math.ceil(width * zoom * 2),
  rows: Math.ceil(height * zoom * 2),
  dx: 0,
  dy: 0,
};
const collection = 'grid-a';
writeFileSync(
  new URL(collection + '.json', COLLECTION_FILE),
  JSON.stringify({
    schemaVersion: 3,
    id: collection,
    name: 'Cold short Auto cover',
    view: 'canvas',
    items: [{ id, storyId, viewport: { width }, height, position: { x: 0, y: 0 } }],
    threads: [],
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  }),
);

const { browser } = await launch();
try {
  // Capture the same story's short body at the projected DPR, not a resized still.
  const capture = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  let bitmap;
  try {
    await capture.setContent(
      '<!doctype html><body style="margin:0"><div style="width:' +
        width +
        'px;transform-origin:0 0;transform:scale(' +
        zoom * 2 +
        ')">' +
        markup(index) +
        '</div></body>',
    );
    bitmap = await capture.screenshot({ clip: { x: 0, y: 0, width: level.cols, height: level.rows } });
  } finally {
    await capture.close();
  }
  const key = createHash('sha256').update(bitmap).digest('hex') + '.png';
  const fixture = { rows: [{ width, height, path, levels: [{ ...level, key }] }], assets: new Map([[key, bitmap]]) };

  for (const colorScheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2, colorScheme });
    const hold = Promise.withResolvers();
    const autoUrl = (u) =>
      u.pathname === '/iframe.html' &&
      u.searchParams.get('id') === storyId &&
      u.searchParams.get('embed') === 'true' &&
      !u.searchParams.has('freeze');
    try {
      const { requests, errors } = await install(page, fixture, { zoom });
      await page.route(autoUrl, async (route) => {
        await hold.promise;
        await route.continue().catch(() => {});
      });
      const nativeRequest = page.waitForRequest((request) => autoUrl(new URL(request.url())));
      await page.goto(url(collection), { waitUntil: 'domcontentloaded' });
      await nativeRequest;

      const item = page.frameLocator('#storybook-preview-iframe').locator('[data-colab-item="' + id + '"]');
      const photo = item.locator('img[data-colab-photo]');
      await photo.waitFor({ timeout: 5000 });
      assert(requests.includes(key), 'cold Auto must obtain the actual approved image during native boot');
      assert(await photo.evaluate((el) => el.complete && el.naturalWidth));
      const frame = item.locator('iframe[data-story-frame-iframe]');
      assert.equal(await frame.getAttribute('tabindex'), '-1');
      const box = await photo.boundingBox();
      assert(box && box.height >= 34 && Math.abs(box.width - width * zoom) < 1);
      const finish = await film(page, 'LIVE-02-signed-short-' + colorScheme, {
        x: Math.round(box.x + 200),
        y: Math.round(box.y + 9),
        width: 140,
        height: 19,
      });

      // Releasing only the already admitted native request avoids making the
      // signed photo an accidental permanent replacement for Auto Live.
      hold.resolve();
      const ready = item.locator('[data-story-frame-status="ready"] iframe[data-story-frame-iframe][tabindex="0"]');
      await ready.waitFor();
      const button = ready.contentFrame().getByRole('button', { name: 'Open ' + index, exact: true });
      await button.evaluate((el) =>
        el.addEventListener('click', (event) => (el.dataset.firstPressTrusted = String(event.isTrusted)), {
          once: true,
        }),
      );
      await button.click();
      const activated = ready.contentFrame().getByRole('button', { name: 'Opened ' + index, exact: true });
      await activated.waitFor();
      assert.equal(await activated.getAttribute('data-first-press-trusted'), 'true');
      assert.equal(await photo.count(), 0, 'ready native pixels take over the signed cover');
      await finish();
      assert.deepEqual(errors, []);
      console.log('LIVE-02 cold signed cover → trusted Auto input:', colorScheme);
    } finally {
      hold.resolve();
      await page.close();
    }
  }
} finally {
  await browser.close();
}
