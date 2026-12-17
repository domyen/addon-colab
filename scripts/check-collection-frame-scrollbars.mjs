// PIX-04. Playwright normally hides the classic scrollbars needed to expose this regression.
import { recordPage } from './canvas-evidence.mjs';
import { chromium } from 'playwright-core';
import { check, CHROME, done } from './check-lib.mjs';
import { COLLECTION_URL, savedPaused, waitForCollection } from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  ignoreDefaultArgs: ['--hide-scrollbars'],
  args: ['--disable-features=OverlayScrollbar'],
});

async function geometry(item, live = false) {
  const frame = item.locator(
    '[data-story-frame-status="ready"]' +
      (live ? '[data-story-frame-live]' : ':not([data-story-frame-live])') +
      ' [data-story-frame-iframe]',
  );
  await frame.contentFrame().locator('[data-bottom]').waitFor({ state: 'attached' });
  return frame.evaluate((iframe) => {
    const doc = iframe.contentDocument;
    const root = doc.documentElement;
    const panel = doc.querySelector('[data-scroll-panel]');
    const bottom = doc.querySelector('[data-bottom]');
    panel.scrollTop = panel.scrollHeight;
    root.scrollTop = root.scrollHeight;
    return {
      width: root.clientWidth,
      // A stable gutter reduces the content box even when the root clientWidth includes it.
      content: bottom.getBoundingClientRect().width,
      height: root.clientHeight,
      expected: Math.ceil(bottom.getBoundingClientRect().bottom + root.scrollTop),
      scroll: root.scrollTop,
      inner: panel.scrollTop,
      overflow: root.scrollHeight - root.clientHeight,
      horizontal: root.scrollWidth - root.clientWidth,
      scrollbar: doc.defaultView.getComputedStyle(root).scrollbarWidth,
      scale: iframe.getBoundingClientRect().width / iframe.offsetWidth,
    };
  });
}

try {
  for (const [width, dpr, zoom] of [
    [1200, 2, 0.785],
    [768, 1, 1],
    [375, 2, 1.125],
  ]) {
    const storyId = 'checks-framescrollbar--responsive';
    await writeCommentCollection({
      view: 'rows',
      items: [
        { id: 'auto', storyId, viewport: { width }, position: { x: 0, y: 0 } },
        { id: 'fixed', storyId, viewport: { width: 375 }, height: 170, position: { x: width + 60, y: 0 } },
        {
          id: 'stable',
          storyId: 'checks-framescrollbar--reserved-gutter',
          viewport: { width: 375 },
          position: { x: width + 60, y: 260 },
        },
      ],
    });
    const page = await browser.newPage({ deviceScaleFactor: dpr, viewport: { width: 1800, height: 1040 } });
    await recordPage(page);
    await page.addInitScript(
      (zoom) =>
        globalThis.sessionStorage.setItem(
          'addon-colab/canvas-viewport/collection',
          JSON.stringify({ x: 30.25, y: 60.75, zoom }),
        ),
      zoom,
    );
    await savedPaused(page);
    await page.goto(COLLECTION_URL);
    await waitForCollection(page, 3);
    const preview = page.frameLocator('#storybook-preview-iframe');
    const auto = preview.locator('[data-colab-item="auto"]');
    const fixed = preview.locator('[data-colab-item="fixed"]');
    const label = width + 'px at ' + zoom + 'x, DPR ' + dpr;
    const control = await geometry(fixed);
    check(
      label + ' classic scrollbar present, fixed frame and panel scroll',
      control.width < 375 && control.scroll > 0 && control.scroll === control.overflow && control.inner === 180,
      control,
    );
    const stable = await geometry(preview.locator('[data-colab-item="stable"]'));
    check(
      label + ' authored gutter retained at natural height',
      stable.content === control.content &&
        stable.content < 375 &&
        stable.height === stable.expected &&
        stable.overflow === 0,
      stable,
    );
    for (const phase of ['paused', 'live', 'return']) {
      if (phase !== 'paused') await auto.locator('[data-story-frame-live-toggle]').click();
      const s = await geometry(auto, phase === 'live');
      check(
        label + ' ' + phase + ' fills width, fits full content and keeps nested scrolling',
        s.width === width &&
          s.content === width &&
          s.height === s.expected &&
          s.overflow === 0 &&
          s.scroll === 0 &&
          s.horizontal === 0 &&
          s.scrollbar === 'auto' &&
          s.inner === 180 &&
          Math.abs(s.scale - zoom) < 0.001,
        s,
      );
    }
    await page.close();
  }
} finally {
  await browser.close();
}
done();
