import { check, COLLECTION_URL, done, launch, STORIES, waitForCollection, writeCollection } from './collection-lib.mjs';

await writeCollection({ storyIds: [STORIES[0]] });
const { browser, page } = await launch({ dpr: 1 });
try {
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 1);
  const preview = page.frameLocator('#storybook-preview-iframe');
  const frame = preview.locator('[data-story-frame]');
  const active = frame.locator('[data-story-frame-iframe]');
  const old = frame.locator('[data-story-frame-retained]');
  const menu = frame.locator('[data-colab-viewport-menu="item"]');
  const book = (url) => url.pathname === '/iframe.html' && url.searchParams.get('id') === STORIES[0];
  const ready = () => frame.and(preview.locator('[data-story-frame-status="ready"]')).waitFor();
  await ready();
  const initial = await active.boundingBox();
  const position = await preview.locator('[data-colab-item]').getAttribute('data-colab-position');
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  let fail = false;
  await page.route(book, async (route) => {
    await held;
    if (!fail) await route.continue();
    else
      await route.fulfill({
        contentType: 'text/html',
        body: '<body class="sb-show-errordisplay"><main id="error-message">Fixture failure</main></body>',
      });
  });
  await menu.click();
  await preview.locator('[data-colab-viewport-option="tablet"]').click();
  await old.waitFor();
  await active.waitFor({ state: 'attached' });
  check(
    'old preview remains at the same position and size during reload',
    JSON.stringify(await old.boundingBox()) === JSON.stringify(initial) &&
      position === (await preview.locator('[data-colab-item]').getAttribute('data-colab-position')),
  );
  check(
    'old preview is visible and read-only; candidate is hidden',
    (await old.isVisible()) &&
      (await old.getAttribute('aria-hidden')) === 'true' &&
      (await old.evaluate((el) => getComputedStyle(el).pointerEvents === 'none' && el.inert)) &&
      (await active.isHidden()),
  );
  check(
    'a refresh notice is visible without covering the story',
    (await frame.locator('[data-story-frame-refresh]').innerText()) === 'Refreshing…',
  );
  release();
  await ready();
  check(
    'the replacement renders and the old iframe is removed',
    (await old.count()) === 0 &&
      (await active.isVisible()) &&
      (await active.evaluate((el) => el.offsetWidth)) > initial.width,
  );

  fail = true;
  await menu.click();
  await preview.locator('[data-colab-viewport-option="mobile1"]').click();
  await frame.locator('[data-story-frame-refresh][role="alert"]').waitFor();
  check('a failed refresh keeps the previous render visible', await old.isVisible());
  fail = false;
  await frame.getByRole('button', { name: 'Retry' }).click();
  await ready();
  check('retry succeeds and releases the retained iframe', (await old.count()) === 0);
} finally {
  await browser.close();
}
done();
