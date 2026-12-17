// OPEN-02. Stop the two child documents, never the manager or the preview addon.
import assert from 'node:assert/strict';
import { writeCommentCollection } from './comments-lib.mjs';
import { COLLECTION_URL, STORIES, launch } from './collection-lib.mjs';
const ids = STORIES.slice(0, 2);
await writeCommentCollection({
  items: ids.map((storyId, i) => ({ id: 'test-' + i, storyId, height: 40 })),
  view: 'rows',
});
for (const [colorScheme, fail] of [
  ['light', false],
  ['dark', false],
  ['dark', true],
]) {
  let first;
  const { browser, page } = await launch({ dpr: 1, width: 1700, height: 920, colorScheme });
  const holds = ids.map(() => Promise.withResolvers());
  try {
    await page.route(
      (u) => u.pathname === '/iframe.html' && ids.includes(u.searchParams.get('id')),
      async (r) => {
        const i = ids.indexOf(new URL(r.request().url()).searchParams.get('id'));
        await holds[i].promise;
        if (fail && i !== first)
          return r.fulfill({
            contentType: 'text/html',
            body: '<body class="sb-show-errordisplay"><main id="error-message">Fixture failure</main></body>',
          });
        await r.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><body class="sb-show-main" style="margin:0"><div id="storybook-root"><div style="height:40px;background:#157">Ready</div></div>',
        });
      },
    );
    await page.goto(COLLECTION_URL, { waitUntil: 'domcontentloaded' });
    const root = page.frameLocator('#storybook-preview-iframe');
    const bar = root.locator('[data-colab-progress]');
    await bar.waitFor({ state: 'visible', timeout: 8000 });
    const initial = await bar.evaluate((el) => {
      const line = el.getBoundingClientRect(),
        toolbar = document.querySelector('[data-colab-collection-toolbar]').getBoundingClientRect();
      window.steps = [];
      const observe = () =>
        window.steps.push([el.hidden, el.getAttribute('aria-valuenow'), el.getAttribute('aria-valuetext')]);
      observe();
      new MutationObserver(observe).observe(el, { attributes: true });
      return {
        gap: line.top - toolbar.bottom,
        width: line.width - toolbar.width,
        left: line.left - toolbar.left,
        color: getComputedStyle(el.firstElementChild).backgroundColor,
      };
    });
    console.log(colorScheme, initial);
    assert(Math.abs(initial.gap) <= 1 && Math.abs(initial.width) <= 1 && Math.abs(initial.left) <= 1);
    assert.equal(initial.color, colorScheme === 'dark' ? 'rgb(69, 179, 255)' : 'rgb(0, 112, 204)');
    assert.equal(await bar.getAttribute('aria-valuetext'), '0 of 2 previews ready');
    const id = await root.locator('[data-story-frame-iframe]').first().getAttribute('src');
    first = ids.indexOf(new URL(id, COLLECTION_URL).searchParams.get('id'));
    assert(first >= 0);
    const boxes = () =>
      root
        .locator('[data-status]')
        .evaluateAll((els) => els.map((e) => [e.clientWidth, e.clientHeight, e.getBoundingClientRect().y]));
    const before = await boxes();
    assert.equal(await root.locator('[data-colab-placeholder]').count(), 2);
    assert(before.length === 2 && before.every((box) => box[1] === 40));
    holds[first].resolve();
    await root.locator('[data-colab-progress][aria-valuenow="50"]').waitFor({ timeout: 6000 });
    holds[1 - first].resolve();
    await bar.waitFor({ state: 'hidden', timeout: 6000 });
    const steps = await bar.evaluate(() => window.steps);
    console.log(colorScheme, steps);
    assert.deepEqual([...new Set(steps.filter(([hidden]) => !hidden).map(([, value]) => value))], ['0', '50', '100']);
    assert(
      steps.some(([, , text]) => text === (fail ? '1 of 2 previews ready, 1 unavailable' : '2 of 2 previews ready')),
    );
    assert.deepEqual(await boxes(), before);
  } finally {
    for (const hold of holds) hold.resolve();
    await browser.close();
  }
}
