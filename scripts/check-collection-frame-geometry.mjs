// Exercise the actual collection manager, canvas, queue and iframe lifecycle with deterministic
// story dimensions. The fixture deliberately separates Storybook's ready class from content and
// the window load event. No images or collection data from the user's project are involved.
import { URL } from 'node:url';
import { writeFileSync } from 'node:fs';
import { check, COLLECTION_FILE, COLLECTION_URL, done, launch, STORIES, writeCollection } from './collection-lib.mjs';

const [first, second] = STORIES;
const fixture = await writeCollection({ storyIds: [first, second], view: 'rows' });
const { browser, page } = await launch({ dpr: 1 });
try {
  let busy = false;
  let stall = true;
  let release;
  const slow = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/slow-geometry-test.svg', async (route) => {
    await slow;
    await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
  });
  await page.route(
    (url) => url.pathname === '/iframe.html' && [first, second].includes(url.searchParams.get('id')),
    async (route) => {
      const isFirst = new URL(route.request().url()).searchParams.get('id') === first;
      const pending = busy && isFirst;
      const height = pending ? 160 : isFirst ? 720 : 380;
      await route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><body class="sb-show-main" style="margin:0">
       <div id="storybook-root" aria-busy="${pending}"><div style="height:${height}px"></div></div>
       ${stall && isFirst ? '<img hidden src="/slow-geometry-test.svg">' : ''}</body>`,
      });
    },
  );
  const doc = page.frameLocator('#storybook-preview-iframe');
  const a = doc.locator('[data-colab-item="item-0"]');
  const b = doc.locator('[data-colab-item="item-1"]');
  const canvas = doc.locator('[data-colab-canvas]');
  const active = a.locator('[data-story-frame-iframe]');
  const status = (kind) =>
    a.locator(`[data-story-frame-status="${kind}"]`).waitFor({ state: 'attached', timeout: 10000 });
  const geometry = () =>
    doc
      .locator('[data-colab-item]')
      .evaluateAll((items) =>
        items.map((item) => [
          item.querySelector('[data-status]').clientHeight,
          item.offsetWidth,
          item.offsetHeight,
          item.dataset.colabPosition,
        ]),
      );
  const held = async () => {
    await active.contentFrame().locator('#storybook-root[aria-busy=true]').waitFor({ state: 'attached' });
    await page.waitForTimeout(250);
  };
  const finish = async (height) => {
    await active
      .contentFrame()
      .locator('#storybook-root')
      .evaluate((root, h) => {
        root.firstElementChild.style.height = h + 'px';
        root.setAttribute('aria-busy', 'false');
      }, height);
    await status('ready');
    await page.waitForTimeout(150);
  };
  const wheel = (deltaX, deltaY = 0, ctrlKey = false) =>
    canvas.dispatchEvent('wheel', { deltaX, deltaY, ctrlKey, bubbles: true, cancelable: true });
  await page.goto(COLLECTION_URL, { waitUntil: 'domcontentloaded' });
  await status('ready');
  await b.locator('[data-story-frame-status="ready"]').waitFor({ state: 'attached' });
  await page.waitForTimeout(150);
  const initial = await geometry();
  const hint = () =>
    canvas.evaluate((el) => {
      const storage = el.ownerDocument.defaultView.sessionStorage;
      const key = Object.keys(storage).find(
        (key) => key.startsWith('addon-colab/frame-size/') && key.includes('item-0'),
      );
      return key ? JSON.parse(storage.getItem(key))?.height : null;
    });
  const originalCamera = await canvas.locator('[data-view="canvas"]').evaluate((el) => el.style.transform);
  check(
    'interactive Auto reserves its first body size before an unrelated image completes',
    initial[0][0] === 720 &&
      (await active.evaluate((el) => el.tabIndex === 0 && el.contentDocument.readyState === 'interactive')) &&
      (await hint()) === 720,
    initial,
  );
  check(
    'neighbor follows the measured body plus header, borders and gap',
    initial[1][0] === 380 && initial[1][3] === '0,790',
    initial,
  );
  // Updating an already interactive document must not overwrite its pristine
  // restore hint. The actual canvas still follows that document's new height.
  const resizeBody = async (height) => {
    await active
      .contentFrame()
      .locator('#storybook-root')
      .evaluate((el, h) => {
        el.firstElementChild.style.height = h + 'px';
      }, height);
    await a.locator(`[data-status][style*="height: ${height}px"]`).waitFor();
  };
  await resizeBody(760);
  check('later Live changes do not save a different restore size', (await hint()) === 720);
  await resizeBody(720);
  await page.waitForFunction(() => {
    const doc = document.querySelector('#storybook-preview-iframe')?.contentDocument;
    return doc?.querySelector('[data-colab-item="item-1"]')?.getAttribute('data-colab-position') === '0,790';
  });
  stall = false;
  release();
  busy = true;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await held();
  check(
    'reload keeps both boxes and positions through a provisional compact render',
    JSON.stringify(await geometry()) === JSON.stringify(initial) &&
      (await canvas.locator('[data-view="canvas"]').evaluate((el) => el.style.transform)) === originalCamera,
    await geometry(),
  );
  await finish(720);
  await wheel(0, 50, true);
  await wheel(16000);
  await status('idle');
  check('eviction keeps its box', JSON.stringify(await geometry()) === JSON.stringify(initial));
  await wheel(-16000);
  await held();
  check(
    'remount keeps its box until a stable measurement',
    JSON.stringify(await geometry()) === JSON.stringify(initial),
  );
  await finish(720);
  // The remaining case is specifically manual Pause → Live. Pause the
  // now-default Auto document, then hold the new Live boot independently.
  const toggle = a.locator('[data-story-frame-live-toggle]');
  busy = false;
  await toggle.evaluate((button) => button.click());
  await a
    .locator('[data-story-frame-status="ready"]:not([data-story-frame-live]) iframe[data-story-frame-iframe]')
    .waitFor();
  busy = true;
  await toggle.evaluate((button) => button.click());
  await held();
  check(
    'a pending Live frame preserves the last measured height',
    JSON.stringify(await geometry()) === JSON.stringify(initial),
    await geometry(),
  );
  // LIVE-01 prepaints the candidate behind an inert retained document. Both
  // must reject interaction until paint. isHidden() cannot prove occlusion.
  const retiring = a.locator('[data-story-frame-retained]');
  const passive = (el) =>
    el.inert && el.getAttribute('aria-hidden') === 'true' && getComputedStyle(el).pointerEvents === 'none';
  check(
    'the old measured frame covers the passive replacement',
    (await retiring.isVisible()) &&
      (await retiring.evaluate(passive)) &&
      (await active.evaluate(passive)) &&
      (await retiring.evaluate(
        (el) => el.contentDocument.querySelector('#storybook-root').firstElementChild.offsetHeight,
      )) === 720,
  );
  await finish(240);
  check(
    'only the ready Live document receives input',
    (await retiring.count()) === 0 &&
      (await active.evaluate((el) => !el.inert && getComputedStyle(el).pointerEvents !== 'none')),
  );
  const shrunk = await geometry();
  check(
    'a stable live shrink moves its neighbor to the correct row',
    shrunk[0][0] === 240 && shrunk[1][3] === '0,310',
    shrunk,
  );
  // Put the centre over the second row before the first has ever been measured in this tab.
  await canvas.evaluate((el) => {
    const { sessionStorage } = el.ownerDocument.defaultView;
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith('addon-colab/frame-size/')) sessionStorage.removeItem(key);
    sessionStorage.setItem(
      'addon-colab/canvas-viewport/collection',
      JSON.stringify({ x: el.clientWidth / 2 - 100, y: el.clientHeight / 2 - 310, zoom: 1 }),
    );
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await held();
  const cold = await geometry();
  check(
    'unknown geometry remains a provisional body, with no stored height',
    cold[0][0] === 160 &&
      (await a.evaluate(
        (el) =>
          !Object.keys(el.ownerDocument.defaultView.sessionStorage).some(
            (key) => key.includes('frame-size') && key.includes('item-0'),
          ),
      )),
  );
  const top = await b.evaluate((el) => el.getBoundingClientRect().top);
  await finish(720);
  check(
    'first measurement preserves the neighboring frame under the viewport centre',
    Math.abs((await b.evaluate((el) => el.getBoundingClientRect().top)) - top) < 1,
  );
  // An externally changed item gets a fresh identity and a configured estimate, not the
  // previous item's natural height or a hard-coded compact size.
  fixture.items[0].id = 'new-item';
  fixture.items[0].viewport = { name: 'tablet' };
  writeFileSync(COLLECTION_FILE, JSON.stringify(fixture));
  const fresh = doc.locator('[data-colab-item="new-item"]');
  await fresh
    .locator('[data-story-frame-iframe]')
    .contentFrame()
    .locator('#storybook-root[aria-busy=true]')
    .waitFor({ state: 'attached', timeout: 10000 });
  check(
    'a new item starts at the configured tablet height',
    await fresh.locator('[data-status]').evaluate((body) => body.clientHeight === 1112),
  );
} finally {
  await browser.close();
}
done();
