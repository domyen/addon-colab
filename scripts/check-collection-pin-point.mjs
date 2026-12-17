import { recordPage } from './canvas-evidence.mjs';
// Run pnpm check:browser collection-pin-point. Only the runner's disposable collection is written.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { COLLECTION_URL, launch, readCollection, savedPaused, waitForCollection } from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';

const storyId = 'checks-pin-point--image';
const item = { id: 'chart', storyId, viewport: { width: 800 }, height: 600, position: { x: 0, y: 0 } };
const out = process.env.OUT ?? '.';
const { browser } = await launch({ dpr: 2 });
try {
  for (const [zoom, x, y] of [
    [0.5, 200, 450],
    [1.25, 14, 8],
    [2, 200, 188],
    [0.5, 796, 6],
    [0.5, 796, 594],
    [0.5, 6, 594],
  ]) {
    await writeCommentCollection({ view: 'canvas', items: [item] });
    const page = await browser.newPage({ viewport: { width: 1520, height: 960 }, deviceScaleFactor: 2 });
    await recordPage(page);
    page.setDefaultTimeout(8500);
    try {
      await page.addInitScript(
        (zoom) =>
          sessionStorage.setItem('addon-colab/canvas-viewport/collection', JSON.stringify({ x: 46.5, y: 64.5, zoom })),
        zoom,
      );
      const f = page.frameLocator('#storybook-preview-iframe');
      const toggle = f.locator('[data-colab-comments-toggle]');
      const layer = f.locator('[data-colab-comment-layer]');
      const child = f.locator('[data-story-frame-status="ready"] iframe[data-story-frame-iframe]');
      const draft = f.locator('[data-colab-draft-pin]');
      const pin = f.locator('[data-colab-pin]').first();
      const input = f.locator('[data-colab-composer="thread"]');
      const start = async () => {
        await waitForCollection(page, 1);
        await child.waitFor();
        if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
        await f.locator('[data-colab-comment-surface]').waitFor();
        await page.waitForTimeout(300);
      };
      await savedPaused(page);
      await page.goto(COLLECTION_URL);
      await start();
      const rect = await layer.boundingBox();
      console.log('frame', zoom, JSON.stringify(rect), await child.getAttribute('src'));
      await layer.evaluate((el) =>
        el.addEventListener(
          'click',
          (e) => {
            el.dataset.press = JSON.stringify([e.clientX, e.clientY]);
          },
          { once: true, capture: true },
        ),
      );
      await page.mouse.click(rect.x + (x * rect.width) / 800, rect.y + (y * rect.height) / 600);
      await input.waitFor();
      const click = JSON.parse(await layer.getAttribute('data-press'));
      const coord = async (marker) =>
        marker.evaluate((el) => {
          const svg = el.querySelector('svg');
          const tip = new DOMPoint(10, 24).matrixTransform(svg.getScreenCTM());
          const doc = el.ownerDocument,
            iframe = doc.querySelector('iframe[data-story-frame-iframe]');
          const frame = iframe?.getBoundingClientRect();
          const img = iframe?.contentDocument?.querySelector('#chart');
          const r = img?.getBoundingClientRect();
          const scale = frame && frame.width / iframe.offsetWidth;
          return {
            tip: [tip.x, tip.y],
            img: r && [frame.left + r.left * scale, frame.top + r.top * scale, r.width * scale, r.height * scale],
            activated: img?.dataset.activated,
            kind: el.dataset.state,
          };
        });
      const first = await coord(draft);
      const rel = [(click[0] - first.img[0]) / first.img[2], (click[1] - first.img[1]) / first.img[3]];
      const compare = (stage, observed, expected) => {
        const drift = Math.hypot(...observed.tip.map((v, i) => v - expected[i]));
        console.log(stage, 'tip', observed.tip, 'expected', expected, 'error', drift.toFixed(3));
        assert.equal(observed.activated, undefined);
        assert.ok(drift < 0.12, stage + ' moved ' + drift + ' CSS px');
      };
      await input.fill('Keep the original point');
      await page.keyboard.press('Escape');
      await draft.click();
      await input.waitFor();
      assert.equal(await input.inputValue(), 'Keep the original point');
      compare('reopened draft', await coord(draft), click);
      await page.mouse.move(3, 3);
      await page.waitForTimeout(200);
      if (x === 200 && zoom === 0.5)
        await page.screenshot({
          clip: { x: rect.x - 5, y: rect.y - 5, width: 560, height: 380 },
          path: join(out, 'pin-draft.png'),
        });
      await f.locator('[data-colab-submit="thread"]').click();
      await pin.waitFor();
      const posted = await coord(pin);
      if (x === 200 && zoom === 0.5)
        await page.screenshot({
          clip: { x: rect.x - 5, y: rect.y - 5, width: 560, height: 380 },
          path: join(out, 'pin-saved.png'),
        });
      console.log('click', click, 'draft', first.tip, 'saved', posted.tip);
      compare('draft', first, click);
      compare('saved', posted, click);
      if (zoom === 0.5 && x !== 200)
        await page.screenshot({
          path: join(out, 'edge-' + x + '-' + y + '.png'),
          clip: { x: rect.x + x * zoom - 70, y: rect.y + y * zoom - 70, width: 140, height: 140 },
        });
      const thread = readCollection().threads[0];
      assert.equal(thread.anchor.type, 'element');
      assert.equal(thread.anchor.target.selector, '#chart');
      const point = thread.anchor.point;
      assert.ok(Math.abs(point.u - rel[0]) < 0.00001 && Math.abs(point.v - rel[1]) < 0.00001);
      assert.ok(Math.abs(point.x - rel[0] * 800) < 0.001 && Math.abs(point.y - rel[1] * 600) < 0.001);
      const check = async (stage) => {
        const sample = await coord(pin);
        compare(stage, sample, [sample.img[0] + sample.img[2] * rel[0], sample.img[1] + sample.img[3] * rel[1]]);
      };
      await page.reload();
      await start();
      await pin.waitFor();
      await check('reload');
      if (x === 200 && zoom === 0.5)
        await page.screenshot({
          clip: { x: rect.x - 5, y: rect.y - 5, width: 560, height: 380 },
          path: join(out, 'pin-reload.png'),
        });
      if (x === 200 && zoom === 0.5) {
        await pin.hover();
        await page.waitForTimeout(170);
        await check('hover');
        await pin.click();
        await page.waitForTimeout(300);
        await check('selected');
        await page.keyboard.press('Escape');
        await f.locator('[data-colab-zoom="in"]').click();
        await page.waitForTimeout(300);
        await check('zoom in');
        await f.locator('[data-story-frame-live-toggle]').click();
        await f.locator('[data-story-frame-live][data-story-frame-status="ready"] iframe').waitFor();
        await page.waitForTimeout(250);
        await check('Live');
        const chart = child.contentFrame().locator('#chart');
        await chart.evaluate((el) =>
          Object.assign(el.style, { width: '472px', height: '300px', transform: 'translate(63px,45px)' }),
        );
        await page.waitForTimeout(300);
        await check('moved and resized');
        await chart.evaluate((el) => el.replaceWith(el.cloneNode()));
        await page.waitForTimeout(200);
        await check('replaced');
        const removed = await chart.elementHandle();
        const parent = await removed.evaluateHandle((el) => el.parentElement);
        await removed.evaluate((el) => el.remove());
        await f.locator('[data-colab-pin][data-state="detached"]').waitFor();
        const fallback = await layer.evaluate((el, p) => {
          const b = el.getBoundingClientRect();
          return [b.left + (b.width * p.x) / 800, b.top + (b.height * p.y) / 600];
        }, point);
        compare('detached', await coord(pin), fallback);
        await parent.evaluate((container, el) => container.append(el), removed);
        await f.locator('[data-colab-pin][data-state="attached"]').waitFor();
        await check('restored');
        await page.goto(COLLECTION_URL.replace('colab-collection-collection--collection', storyId));
        await f.locator('#chart').waitFor();
        await page.goto(COLLECTION_URL);
        await start();
        await check('return');
        await f.locator('[data-colab-comment-surface]').press('Enter');
        await input.waitFor();
        await page.keyboard.press('Escape');
        await draft.waitFor({ state: 'detached' });
      }
      assert.deepEqual(readCollection().threads, [thread]);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
