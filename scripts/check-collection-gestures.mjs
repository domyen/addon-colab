// Run with pnpm check:browser collection-gestures. Real mouse/keyboard input across document boundaries.
import { check, COLLECTION_URL, done, launch, STORIES, waitForCollection, writeCollection } from './collection-lib.mjs';

await writeCollection({ storyIds: [STORIES[0]], view: 'canvas' });
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
const preview = page.frameLocator('#storybook-preview-iframe');
const root = preview.locator('[data-colab-canvas]');
const frame = root.locator('iframe[data-story-frame-iframe]');
const state = () =>
  root.evaluate((r) => {
    const view = new DOMMatrix(r.querySelector('[data-view=canvas]').style.transform);
    return {
      x: view.e,
      y: view.f,
      hand: r.hasAttribute('data-space'),
      drag: r.hasAttribute('data-panning'),
      cursor: getComputedStyle(r).cursor,
    };
  });
const settle = () => page.waitForTimeout(200);
async function hover() {
  const b = await frame.boundingBox();
  const point = { x: b.x + b.width - 35, y: b.y + b.height / 2 };
  await page.mouse.move(point.x, point.y);
  return point;
}
async function drag(name, button = 'left') {
  const { x, y } = await hover();
  const start = await state();
  if (button === 'left') await page.keyboard.down('Space');
  const hand = await state();
  await page.mouse.down({ button });
  await page.mouse.move(x + 64, y - 40, { steps: 6 });
  const closed = await state();
  await page.mouse.up({ button });
  if (button === 'left') await page.keyboard.up('Space');
  await settle();
  const end = await state();
  check(
    name + ' captures and releases the hand',
    (button === 'middle' || hand.cursor === 'grab') && closed.cursor === 'grabbing' && !end.drag && !end.hand,
    { hand, closed, end },
  );
  check(
    name + ' moves by both pointer deltas',
    Math.abs(end.x - start.x - 64) < 1 && Math.abs(end.y - start.y + 40) < 1,
    { start, end },
  );
}
try {
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 1);
  await root.locator('iframe[data-story-frame-open]').waitFor();
  await settle();
  await drag('hover before any click');
  const at = await hover();
  await page.mouse.click(at.x, at.y);
  await settle();
  check(
    'a plain press on a paused story selects it',
    (await root.locator('[data-colab-item][data-selected]').count()) === 1,
  );
  const area = await root.boundingBox();
  await page.mouse.click(area.x + 10, area.y + 10);
  await settle();
  check('blank click clears selection', (await root.locator('[data-colab-item][data-selected]').count()) === 0);

  for (const mode of ['paused', 'live']) {
    if (mode === 'live') {
      await root.locator('[data-colab-zoom=fit]').click();
      await settle();
      await hover();
      await root.locator('[data-story-frame-live-toggle]').click();
      await root.locator('[data-story-frame-status=ready] iframe:not([src*="freeze"])').waitFor();
      await settle();
      await drag('after clicking Live');
    }
    await frame.evaluate((f) => f.contentWindow.focus());
    await drag(mode + ' child focus');
    await drag(mode + ' middle', 'middle');
    await hover();
    await page.keyboard.press('h');
    check(mode + ' H enters hand mode', (await state()).cursor === 'grab');
    await page.keyboard.press('v');
    check(mode + ' V leaves hand mode', !(await state()).hand);
    await page.keyboard.down('Space');
    await page.mouse.down();
    await page.keyboard.up('Space');
    await page.mouse.up();
    await settle();
    check(mode + ' key released first resets the cursor', (await state()).cursor === 'default');
    await page.keyboard.down('Space');
    await page.mouse.down();
    await root.evaluate(() => window.dispatchEvent(new Event('blur')));
    await settle();
    check(mode + ' blur cancels drag', (await state()).cursor === 'default');
    await page.mouse.up();
    await page.keyboard.up('Space');
  }
  await root.locator('[data-colab-zoom=fit]').click();
  await settle();
  // A real Live control must keep pointer input and keyboard activation.
  await frame.evaluate((f) => {
    const doc = f.contentDocument;
    const bar = doc.createElement('div');
    bar.style.cssText = 'position:fixed;top:0;left:0;z-index:9999;background:white';
    bar.innerHTML = '<input aria-label="typing"><button id="activate">Activate</button>';
    bar.lastChild.onclick = () => (bar.dataset.count = String(Number(bar.dataset.count || 0) + 1));
    doc.body.append(bar);
  });
  const story = frame.contentFrame();
  const field = story.locator('[aria-label=typing]');
  await field.click();
  await page.keyboard.type('a h v b');
  check('Live typing keeps spaces and tool keys', (await field.inputValue()) === 'a h v b' && !(await state()).hand);
  const button = story.locator('#activate');
  await button.click();
  await page.keyboard.press('Space');
  check(
    'Live button keeps click and keyboard activation',
    (await button.evaluate((b) => b.parentElement.dataset.count)) === '2' && !(await state()).hand,
  );
  check('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
done();
