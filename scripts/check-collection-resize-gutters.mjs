// KEY-02-GUTTER / OPEN-01. A packed row must leave the next frame's Retry usable.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import {
  savedPaused,
  COLLECTION_FILE,
  COLLECTION_URL,
  launch,
  readCollection,
  SB,
  STORIES,
  waitForCollection,
  writeCollection,
} from './collection-lib.mjs';

const data = await writeCollection({ storyIds: STORIES.slice(0, 4), view: 'canvas' });
// The first three reproduce the 40 world px gap at 10% zoom. The fourth is staggered just below.
const positions = [
  { x: 0, y: 0 },
  { x: 1242, y: 0 },
  { x: 2484, y: 0 },
  { x: 1242, y: 143 },
];
data.items.forEach((item, i) =>
  Object.assign(item, { position: positions[i], viewport: { width: 1200 }, height: i === 0 ? 800 : 73 }),
);
writeFileSync(COLLECTION_FILE, JSON.stringify(data, null, 2) + '\n');
const { browser, page } = await launch({ width: 1680, height: 1030, dpr: 2, colorScheme: 'dark' });
const errors = [];
page.on('pageerror', (err) => errors.push(err.message));
let starts = 0;
try {
  await page.addInitScript(() => {
    if (window === top)
      sessionStorage.setItem('addon-colab/canvas-viewport/collection', JSON.stringify({ x: 40, y: 40, zoom: 0.1 }));
  });
  await page.route(
    (url) => url.origin === SB && url.pathname === '/iframe.html' && url.searchParams.get('id') === STORIES[1],
    (route) => (++starts === 1 ? route.abort('failed') : route.continue()),
  );
  await savedPaused(page);
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 4);
  const doc = page.frameLocator('#storybook-preview-iframe');
  const root = doc.locator('[data-colab-canvas]');
  const target = root.locator('[data-colab-item="item-1"]');
  const retry = target.getByRole('button', { name: 'Retry', exact: true });
  const bounds = () => target.locator('[data-status]').evaluate((el) => [el.clientWidth, el.clientHeight]);
  const ownership = () =>
    root.evaluate((canvas) => {
      const tiles = [...canvas.querySelectorAll('[data-colab-item]')];
      const bad = [];
      for (const tile of tiles) {
        for (const type of ['width', 'height', 'corner']) {
          const handle = tile.querySelector('[data-colab-' + type + '-handle]');
          const r = handle.getBoundingClientRect();
          const hit = canvas.ownerDocument.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          if (hit !== handle)
            bad.push([
              tile.dataset.colabItem,
              type,
              'inaccessible',
              hit?.closest('[data-colab-item]')?.dataset.colabItem,
              hit && Object.keys(hit.dataset),
              r.toJSON(),
              hit?.getBoundingClientRect().toJSON(),
            ]);
          for (const other of tiles) {
            if (other === tile) continue;
            const o = other.getBoundingClientRect();
            if (
              Math.min(r.right, o.right) - Math.max(r.x, o.x) > 0.01 &&
              Math.min(r.bottom, o.bottom) - Math.max(r.y, o.y) > 0.01
            )
              bad.push([tile.dataset.colabItem, type, other.dataset.colabItem]);
          }
        }
      }
      return bad;
    });
  await retry.waitFor({ timeout: 35000 });
  assert.deepEqual(await bounds(), [1200, 73]);
  assert.equal(
    await retry.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.ownerDocument.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
    }),
    true,
  );
  assert.deepEqual(await ownership(), []);
  await page.screenshot({ path: (process.env.OUT ?? '.') + '/gutter-retry.png' });
  await retry.click({ timeout: 3000 });
  await target.locator('[data-story-frame-status="ready"] iframe[data-story-frame-open]').waitFor();
  assert.equal(starts, 2);
  assert.deepEqual(await bounds(), [1200, 73]);
  assert.deepEqual(await ownership(), []);
  console.log('Dark Fit, Retry and all 12 handle centers passed without adjacent hit overlap');

  // Touching boxes have no right gutter. Keep the same keyboard slider reachable in the header.
  data.items[1].position.x = 1202;
  writeFileSync(COLLECTION_FILE, JSON.stringify(data, null, 2) + '\n');
  await root.locator('[data-colab-item="item-0"][data-tight-right]').waitFor({ timeout: 5000 });
  const tab = root.locator('[data-colab-item="item-0"] [data-colab-width-handle]');
  await tab.waitFor({ timeout: 5000 });
  assert.deepEqual(await ownership(), []);
  await tab.focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await tab.evaluate((el) => el.getAttribute('aria-valuenow')), '1190');
  assert.equal(readCollection().items[0].viewport.width, 1200);
  assert.deepEqual(errors, []);
  console.log('Touching items retain a focusable temporary width slider');
} finally {
  await browser.close();
}
