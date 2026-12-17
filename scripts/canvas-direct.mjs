import { grid } from './canvas-grid.mjs';
import assert from 'node:assert/strict';
import { install, url, viewport } from './canvas-fixture.mjs';
import { film } from './canvas-film.mjs';

export async function direct(browser, fixture, profile, colorScheme, index = 0) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2, colorScheme });
  const hold = Promise.withResolvers();
  try {
    const { id, storyId, width } = grid[index];
    const zoom = index > 0 && profile !== 'match' ? 0.94 : 0.523;
    const x = 45 - zoom * grid.slice(0, index).reduce((x, t) => x + t.width + 42, 0);
    const { errors, requests } = await install(page, fixture, { profile, zoom, x, paused: true });
    let live = 0;
    await page.route(
      (u) => u.pathname === '/iframe.html' && u.searchParams.get('id') === storyId && !u.searchParams.has('freeze'),
      async (r) => {
        live++;
        await hold.promise;
        await r.continue();
      },
    );
    await page.goto(url('grid-a'), { waitUntil: 'domcontentloaded' });
    const item = page.frameLocator('#storybook-preview-iframe').locator('[data-colab-item="' + id + '"]');
    const source = item.locator(profile === 'match' ? 'img[data-colab-photo]' : 'iframe[data-story-frame-open]');
    await source.waitFor();
    const box = await source.boundingBox();
    assert(Math.abs(box.width - width * zoom) < 1);
    const clip = { x: Math.round(box.x + 24), y: Math.round(box.y + 125), width: 140, height: 80 };
    const finish = await film(page, 'LIVE-01-' + width + '-' + profile + '-' + colorScheme, clip);
    const probe = await item.evaluateHandle((el, index) => {
      let raf,
        samples = 0,
        gaps = 0;
      const sample = () => {
        samples++;
        const visible = [...el.querySelectorAll('img,iframe')].some(
          (node) =>
            node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
            (node.tagName === 'IMG'
              ? node.complete && node.naturalWidth
              : node.contentDocument?.querySelector('[data-grid="' + index + '"]')),
        );
        if (!visible) gaps++;
        raf = requestAnimationFrame(sample);
      };
      sample();
      return () => {
        cancelAnimationFrame(raf);
        return { samples, gaps };
      };
    }, index);
    await item.getByRole('button', { name: 'Live', exact: true }).click();
    await page.waitForTimeout(480);
    assert.equal(live, 1);
    hold.resolve();
    const button = item
      .locator('[data-story-frame-live][data-story-frame-status="ready"] iframe[data-story-frame-iframe]')
      .contentFrame()
      .getByRole('button', { name: 'Open ' + index, exact: true });
    await button.click();
    await page.waitForTimeout(110);
    assert.equal(
      await item.locator('iframe[data-story-frame-iframe]').contentFrame().getByRole('button').innerText(),
      'Opened ' + index,
    );
    const stats = await probe.evaluate((stop) => stop());
    console.log('LIVE-01', width, profile, colorScheme, stats);
    await finish();
    assert.equal(stats.gaps, 0);
    assert.equal(live, 1);
    assert.equal(requests.includes('manifest'), profile !== 'off');
    assert.equal(requests.length > 1, profile === 'match');
    assert.deepEqual(errors, []);
  } finally {
    hold.resolve();
    await page.close();
  }
}
