// SIZE-01 / RET-05. Hold a pending navigation across the next foreground action.
import assert from 'node:assert/strict';
import { savedPaused, COLLECTION_URL, launch, SB } from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';

const items = ['inner-scroll', 'tall-list'].map((name, n) => ({
  id: n ? 'b' : 'a',
  storyId: 'checks-comment-targets--' + name,
  viewport: { width: 375 },
  position: { x: n * 815, y: 0 },
  height: 290,
}));
for (const mode of ['size', 'queue']) {
  await writeCommentCollection({ view: 'canvas', items });
  const { browser, page } = await launch({ width: 1680, height: 1030, dpr: 2 });
  const release = Promise.withResolvers(),
    entered = Promise.withResolvers();
  let held = false,
    originalLoads = 0;
  try {
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      if (window === top)
        sessionStorage.setItem('addon-colab/canvas-viewport/collection', JSON.stringify({ x: 45, y: 60, zoom: 1 }));
    });
    await page.route(
      (u) => u.origin === SB && u.pathname === '/iframe.html' && u.searchParams.has('freeze'),
      async (route) => {
        const params = new URL(route.request().url()).searchParams;
        const first = params.get('id') === items[0].storyId;
        const wide = first && params.get('globals')?.includes('700');
        if (first && !wide) originalLoads++;
        if (!held && (mode === 'size' ? wide : params.get('id') === items[1].storyId)) {
          held = true;
          entered.resolve();
          await release.promise;
        }
        await route.continue().catch(() => {});
      },
    );
    const frame = page.frameLocator('#storybook-preview-iframe');
    const a = frame.locator('[data-colab-item="a"]'),
      b = frame.locator('[data-colab-item="b"]');
    const ready = a.locator('[data-status=ready] iframe[data-story-frame-iframe]');
    const neighbor = b.locator('[data-status=ready]');
    const size = async (width) => {
      await a.locator('[data-colab-viewport-menu="item"]').focus();
      await page.keyboard.press('Enter');
      await frame.locator('[data-colab-viewport-width]').fill(String(width));
      await frame.locator('[data-colab-viewport-apply]').click();
    };
    const waitHeld = async () => {
      const timer = AbortSignal.timeout(5000);
      await Promise.race([
        entered.promise,
        new Promise((_, reject) => timer.addEventListener('abort', () => reject(Error('navigation not held')))),
      ]);
    };
    await savedPaused(page);
    await page.goto(COLLECTION_URL, { waitUntil: 'domcontentloaded' });
    await ready.waitFor();
    const original = await ready.elementHandle();
    await original.evaluate((el) => {
      el.contentDocument.querySelector('[data-testid=inbox-list]').scrollTop = 116;
    });
    await page.waitForTimeout(90);
    const watch = await a.evaluateHandle((el) => {
      let samples = 0,
        missing = 0,
        peak = 0,
        raf;
      function tick() {
        samples++;
        const owner =
          el.querySelector('[data-story-frame-retained]') ??
          el.querySelector('[data-status=ready] iframe[data-story-frame-iframe]');
        if (
          !owner?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
          !owner.contentDocument?.querySelector('[data-testid=inbox-list]')
        )
          missing++;
        peak = Math.max(
          peak,
          document.querySelectorAll('[data-status=loading] iframe[data-story-frame-iframe]').length,
        );
        raf = requestAnimationFrame(tick);
      }
      tick();
      return () => {
        cancelAnimationFrame(raf);
        return { samples, missing, peak };
      };
    });
    if (mode === 'size') {
      await neighbor.waitFor();
      await size(700);
      await waitHeld();
      await page.waitForTimeout(180);
      await size(375);
      await ready.waitFor();
      assert(await original.evaluate((el) => el.isConnected && el.clientWidth === 375));
      release.resolve();
      await page.waitForTimeout(250);
      assert(await ready.evaluate((el, prior) => el === prior, original));
      assert.equal(originalLoads, 1, 'return initiated another 375 px load');
    } else {
      await waitHeld();
      const start = performance.now();
      await a.getByRole('button', { name: 'Live', exact: true }).click();
      await a.locator('[data-story-frame-live] [data-status=ready]').waitFor({ timeout: 3500 });
      console.log('Live ready before releasing stalled passive navigation, ms', Math.round(performance.now() - start));
      release.resolve();
      await neighbor.waitFor();
    }
    assert.equal(
      await ready.evaluate((el) => el.contentDocument.querySelector('[data-testid=inbox-list]').scrollTop),
      116,
    );
    const result = await watch.evaluate((stop) => stop());
    console.log('Foreground', mode, result);
    assert(result.samples > 1);
    assert.equal(result.missing, 0);
    assert(result.peak <= 1);
  } finally {
    release.resolve();
    await browser.close();
  }
}
