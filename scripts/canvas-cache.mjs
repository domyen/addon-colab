// Seed the real Vite-loaded cache from a Playwright-only module suffix.
// No runtime switch or production export. Require actual compact and sharp bitmaps.
import assert from 'node:assert/strict';
import { install, url, story, viewport } from './canvas-fixture.mjs';

export async function cache(browser, fixture) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  try {
    const { requests, errors } = await install(page, fixture, { zoom: 0.26, paused: true });
    await page.route(
      (u) => u.pathname.endsWith('/frame/atlas.tsx'),
      async (route) => {
        const response = await route.fetch();
        const body = await response.text();
        await route.fulfill({
          response,
          body:
            body +
            `
   globalThis.fixtureCache={
     sizes:keys=>keys.map(k=>decoded.peek(k)?.naturalWidth??0),
     release:()=>{for(const release of [...idleProjections])release()},
     evict:key=>decoded.evictUnused(key),
     warm:async level=>{await decode(level,new AbortController().signal,false);decoded.release(level.key)}
   };`,
        });
      },
    );
    await page.goto(url('grid-a'), { waitUntil: 'domcontentloaded' });
    const root = page.frameLocator('#storybook-preview-iframe');
    const host = (k) => root.locator('[data-colab-kept="' + k + '"]');
    const row = (k) => page.locator('[data-item-id="' + story(k) + '"]').first();
    const a = host('grid-a'),
      b = host('grid-b');
    const photo = a.locator('[data-colab-item="tile-0"] [data-colab-photo]');
    await photo.waitFor();
    const [sharp, full] = fixture.rows[0].levels;
    const keys = ['cover:' + full.key, full.key, sharp.key];
    const sizes = () => a.evaluate((el, keys) => window.fixtureCache.sizes(keys), keys);
    await a.evaluate(
      (el, key) =>
        new Promise((resolve, reject) => {
          const end = performance.now() + 6000;
          const poll = () =>
            window.fixtureCache.sizes([key])[0]
              ? resolve()
              : performance.now() > end
                ? reject(Error('missing compact cover'))
                : setTimeout(poll, 50);
          poll();
        }),
      keys[0],
    );
    await a.evaluate((el, l) => window.fixtureCache.warm(l), sharp);
    for (const evict of [false, true]) {
      await row('grid-b').click();
      await b.locator('[data-colab-photo]').first().waitFor();
      await page.waitForTimeout(450);
      await a.evaluate(() => window.fixtureCache.release());
      await page.waitForTimeout(160);
      const parked = await photo.evaluate((im) => im.naturalWidth);
      if (evict) await a.evaluate((el, key) => window.fixtureCache.evict(key), full.key);
      const states = await sizes();
      console.log('RET-02 parked', parked, 'compact, full, sharper', states);
      assert.deepEqual(states, [144, evict ? 0 : full.cols, sharp.cols]);
      assert.equal(parked, 144);
      const probe = await a.evaluateHandle((el) => {
        const widths = [];
        let raf;
        const sample = () => {
          if (!el.inert)
            widths.push(el.querySelector('[data-colab-item="tile-0"] [data-colab-photo]')?.naturalWidth ?? 0);
          raf = requestAnimationFrame(sample);
        };
        sample();
        return () => {
          cancelAnimationFrame(raf);
          return widths;
        };
      });
      await row('grid-a').click();
      await photo.waitFor();
      await page.waitForTimeout(320);
      const widths = await probe.evaluate((stop) => stop());
      console.log('RET-02 revealed', widths.slice(0, 5));
      assert(widths.length && widths.every((w) => w >= full.cols));
      if (evict) assert.equal(widths[0], sharp.cols);
    }
    assert.equal(requests.filter((k) => k === full.key).length, 1);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
