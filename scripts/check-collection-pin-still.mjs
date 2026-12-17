import { recordPage } from './canvas-evidence.mjs';
// A local atlas stub serves a screenshot of the actual fixture. Both orders use the real
// renderer, and neither branch may synthesize a click in the underlying story.
import assert from 'node:assert/strict';
import { savedPaused, COLLECTION_URL, SB, launch, readCollection } from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';
const storyId = 'checks-pin-point--image';
const item = { id: 'chart', storyId, viewport: { width: 800 }, height: 600, position: { x: 0, y: 0 } };
const path =
  '/iframe.html?id=' + storyId + '&viewMode=story&embed=true&freeze=finished&globals=viewport.value%3A800-100pct';
const { browser, page: source } = await launch({ dpr: 1, width: 800, height: 600 });
try {
  await source.goto(SB + path);
  const pixels = await source.locator('#chart').screenshot({ timeout: 10000 });
  const key = 'a'.repeat(64) + '.png';
  for (const postFirst of [true, false]) {
    await writeCommentCollection({ view: 'canvas', items: [item] });
    const page = await browser.newPage({ viewport: { width: 1520, height: 960 }, deviceScaleFactor: 2 });
    await recordPage(page);
    const hold = Promise.withResolvers();

    try {
      page.setDefaultTimeout(9000);
      await page.addInitScript(() =>
        sessionStorage.setItem(
          'addon-colab/canvas-viewport/collection',
          JSON.stringify({ x: 46.5, y: 64.5, zoom: 0.5 }),
        ),
      );
      await page.route(SB + '/__colab_fit', (route) => {
        const h = route.request().headers();
        if (h['x-colab-fit'] === key) return route.fulfill({ contentType: 'image/png', body: pixels });
        return route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            sig: 'synthetic',
            scheme: 'light',
            agent: h['user-agent'],
            motion: false,
            dpr: 2,
            rows: [
              {
                path,
                width: 800,
                height: 600,
                levels: [{ key, bucket: 50, cols: 800, rows: 600, zoom: 0.5, dx: 0, dy: 0 }],
              },
            ],
          }),
        });
      });
      // Set the same opt-in meta as the overview preset before the preview module runs.
      await page.route(
        (u) => u.origin === SB && u.pathname.endsWith('/src/preview.ts'),
        async (route) => {
          const frame = route.request().frame();
          if (new URL(frame.url()).searchParams.get('id')?.startsWith('colab-collection-'))
            await frame.evaluate(() => {
              const meta = document.createElement('meta');
              meta.name = 'colab-fit';
              document.head.append(meta);
            });
          await route.continue();
        },
      );
      await page.route(
        (u) => u.origin === SB && u.pathname === '/iframe.html' && u.searchParams.get('id') === storyId,
        async (route) => {
          await hold.promise;
          await route.continue();
        },
      );
      await savedPaused(page);
      await page.goto(COLLECTION_URL);
      const f = page.frameLocator('#storybook-preview-iframe');
      const photo = f.locator('[data-colab-photo]');
      const child = f.locator('[data-story-frame-status="ready"] iframe[data-story-frame-iframe]');
      const draft = f.locator('[data-colab-draft-pin]');
      const pin = f.locator('[data-colab-pin]');
      const marker = async (el, stage) => {
        await el.waitFor();
        const xy = await el.evaluate((e) => {
          const p = new DOMPoint(10, 24).matrixTransform(e.querySelector('svg').getScreenCTM());
          const r = e.closest('[data-colab-comment-layer]').getBoundingClientRect();
          return [((p.x - r.left) * 800) / r.width, ((p.y - r.top) * 600) / r.height];
        });
        console.log(stage, xy);
        assert.ok(Math.abs(xy[0] - 200) < 0.1 && Math.abs(xy[1] - 450) < 0.1);
      };
      await photo.waitFor();
      await f.locator('[data-colab-comments-toggle]').click();
      const rect = await photo.boundingBox();
      assert.equal(rect.width, 400);
      console.log('ready', postFirst ? 'post before child' : 'child before post', rect);
      await page.mouse.click(rect.x + 100, rect.y + 225);
      const edit = f.locator('[data-colab-composer="thread"]');
      await edit.fill('Review chart');
      await marker(draft, 'still draft');
      await draft.evaluate((el) => {
        const l = el.closest('[data-colab-comment-layer]');
        l.samples = [];
        l.sample = () => {
          const pins = [...l.querySelectorAll('[data-colab-draft-pin],[data-colab-pin]')];
          const p = pins[0];
          const b = l.getBoundingClientRect();
          const tip = p && new DOMPoint(10, 24).matrixTransform(p.querySelector('svg').getScreenCTM());
          l.samples.push([
            pins.length,
            tip ? Math.hypot(tip.x - b.left - b.width / 4, tip.y - b.top - b.height * 0.75) : 1000,
            !!p?.hasAttribute('data-colab-pin'),
          ]);
          l.frame = requestAnimationFrame(l.sample);
        };
        l.sample();
      });
      if (!postFirst) {
        hold.resolve();
        await child.waitFor();
        await photo.waitFor({ state: 'detached' });
        await page.waitForTimeout(200);
        await marker(draft, 'hydrated draft');
        assert.ok(await edit.evaluate((e) => e === e.ownerDocument.activeElement));
      }
      await f.locator('[data-colab-submit="thread"]').click();
      await marker(pin, 'post');
      const saved = readCollection().threads[0];
      assert.equal(saved.anchor.type, postFirst ? 'story' : 'element');
      if (postFirst) {
        assert.equal(saved.anchor.x, 200);
        assert.equal(saved.anchor.y, 450);
      } else {
        assert.equal(saved.anchor.target.selector, '#chart');
        assert.deepEqual(saved.anchor.point, { u: 0.25, v: 0.75, x: 200, y: 450 });
      }
      hold.resolve();
      await child.waitFor();
      await page.waitForTimeout(200);
      await marker(pin, 'after frame');
      const samples = await pin.evaluate((el) => {
        const l = el.closest('[data-colab-comment-layer]');
        cancelAnimationFrame(l.frame);
        return l.samples;
      });
      const report = {
        frames: samples.length,
        postFirst,
        firstPost: samples.find((e) => e[2]),
        missingOrDuplicate: samples.filter((e) => e[0] !== 1).length,
        maxError: Math.max(...samples.map((e) => e[1])),
      };
      console.log('animation frames', report);
      assert.equal(report.missingOrDuplicate, 0);
      assert.ok(report.maxError < 0.1);

      assert.equal(await child.evaluate((e) => e.contentDocument.querySelector('#chart').dataset.activated), undefined);
      assert.deepEqual(readCollection().threads, [saved]);
      await page.reload();
      const toggle = f.locator('[data-colab-comments-toggle]');
      await toggle.waitFor();
      assert.equal(await pin.count(), 0, 'an existing pin stays hidden when a collection opens');
      await toggle.click();
      await child.waitFor();
      await marker(pin, 'reload with Comments enabled');
      assert.deepEqual(readCollection().threads, [saved]);
    } finally {
      hold.resolve();
      await page.close();
    }
  }
} finally {
  await browser.close();
}
