// Pick a real paused paragraph in explicit Comments mode without replacing its pixels or making the story Live.
import assert from 'node:assert/strict';
import { COLLECTION_URL, launch, savedPaused, SB, waitForCollection } from './collection-lib.mjs';
import { storyElement, writeCommentCollection } from './comments-lib.mjs';

const storyId = 'checks-comment-targets--inner-scroll';
for (const width of [375, 768]) {
  const id = 'story-' + width;
  await writeCommentCollection({
    view: 'canvas',
    items: [{ id, storyId, viewport: { width }, position: { x: 0, y: 0 } }],
  });
  const { browser, page } = await launch({ dpr: 1, width: 1480, height: 960 });
  let liveRequests = 0;
  const hold = Promise.withResolvers();
  try {
    await page.addInitScript(() => {
      sessionStorage.setItem('addon-colab/canvas-viewport/collection', JSON.stringify({ x: 48, y: 64, zoom: 1 }));
    });
    await page.route(
      (url) =>
        url.origin === SB &&
        url.pathname === '/iframe.html' &&
        url.searchParams.get('id') === storyId &&
        !url.searchParams.has('freeze'),
      async (route) => {
        liveRequests++;
        await hold.promise;
        await route.continue();
      },
    );
    await savedPaused(page);
    await page.goto(COLLECTION_URL);
    await waitForCollection(page, 1);
    const item = page.frameLocator('#storybook-preview-iframe').locator('[data-colab-item="' + id + '"]');
    const child = item.locator('[data-story-frame-status="ready"] iframe[data-story-frame-iframe]');
    await child.waitFor({ timeout: 10000 });
    const original = await child.elementHandle();
    assert.equal(await original.evaluate((f) => f.clientWidth), width);
    const target = await storyElement(page, id, { selector: 'p', text: 'Footer under the list' });
    // Measure the unchanging heading away from the draft pin and popover.
    const heading = (await storyElement(page, id, { selector: 'h2', text: 'Inbox' })).element;
    const clip = {
      x: Math.ceil(heading.left),
      y: Math.ceil(heading.top),
      width: 75,
      height: Math.floor(heading.height) - 1,
    };
    const before = await page.screenshot({ clip });
    const click = { x: target.element.left + 34, y: target.element.y };
    await page.frameLocator('#storybook-preview-iframe').locator('[data-colab-comments-toggle]').click();
    await page.mouse.click(click.x, click.y);
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(90);
      const visible = await page.screenshot({ clip });
      assert.ok(visible.equals(before), width + 'px: the visible story must not turn into a blank box');
    }
    assert.equal(liveRequests, 0, 'commenting must not request a Live document while the network is held');
    assert.ok(await original.evaluate((f) => f.isConnected && f.checkVisibility({ visibilityProperty: true })));
    const composer = page.frameLocator('#storybook-preview-iframe').locator('[data-colab-draft] textarea');
    await composer.waitFor({ timeout: 1500 });
    assert.ok(await composer.evaluate((el) => el === el.ownerDocument.activeElement), 'draft must own focus');
    assert.match(
      await page.frameLocator('#storybook-preview-iframe').locator('[data-colab-draft]').innerText(),
      /Footer under the list/,
    );
    const pin = item.locator('[data-colab-draft-pin]');
    assert.equal(await pin.getAttribute('data-state'), 'attached');
    const tip = await pin.evaluate((el) => {
      const p = new DOMPoint(10, 24).matrixTransform(el.querySelector('svg').getScreenCTM());
      const outer = el.ownerDocument.defaultView.frameElement;
      const r = outer.getBoundingClientRect();
      return { x: r.left + (p.x * r.width) / outer.offsetWidth, y: r.top + (p.y * r.height) / outer.offsetHeight };
    });
    assert.ok(
      Math.abs(tip.x - click.x) <= 1 && Math.abs(tip.y - click.y) <= 1,
      `${width}px: first draft pin must point at ${JSON.stringify(click)}, got ${JSON.stringify(tip)}`,
    );
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    hold.resolve();
    await item.locator('[data-story-frame-live-toggle]').click();
    await item.locator('[data-story-frame-live][data-story-frame-status="ready"] iframe').waitFor({ timeout: 10000 });
    assert.equal(liveRequests, 1, 'explicit Play must still open a Live document');
    console.log(width + 'px: exact paragraph draft focused, original pixels preserved, and Play still works');
  } finally {
    hold.resolve();
    await browser.close();
  }
}
