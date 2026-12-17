// Run with pnpm check:browser collection-gestures. Real mouse/keyboard input across document boundaries.
import {
  savedPaused,
  check,
  COLLECTION_URL,
  done,
  launch,
  STORIES,
  waitForCollection,
  writeCollection,
} from './collection-lib.mjs';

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
  await savedPaused(page);
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 1);
  await root.locator('iframe[data-story-frame-open]').waitFor();
  await settle();
  await drag('hover before any click');

  // The preceding drag put the item at y=0. Start fully in view so focus need not reveal it.
  await root.locator('[data-colab-zoom=fit]').click();
  await settle();
  // KEY-02. Keep ordinary keyboard activation on buttons. Escape explicitly releases the grip.
  const item = root.locator('[data-colab-item]');
  const grip = item.locator('[data-colab-item-grip]');
  const position = async () => (await item.getAttribute('data-colab-position')).split(',').map(Number);
  const initial = await position();
  const before = await state();
  await grip.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await settle();
  const moved = await position();
  const nudged = await state();
  check(
    'keyboard grip moves only the item',
    moved[0] === initial[0] + 10 && moved[1] === initial[1] + 50 && before.x === nudged.x && before.y === nudged.y,
    { initial, moved, before, nudged },
  );
  await page.keyboard.press('Escape');
  check(
    'Escape releases the grip without focusing the whole canvas',
    await root.evaluate((r) => r.ownerDocument.activeElement !== r && !r.querySelector('[data-colab-item-grip]:focus')),
  );
  await drag('first Space drag after grip Escape');
  check('panning leaves the nudged item in place', String(await position()) === String(moved));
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
  // The edge fixture is 2 CSS px from the iframe boundary, the click another 2 px inside the button.
  await button.evaluate((b) => {
    Object.assign(b.parentElement.style, { left: 'auto', top: '3px', right: '2px' });
    b.parentElement.dataset.count = '0';
  });
  await field.click();
  const handle = item.locator('[data-colab-width-handle]');
  const rail = await handle.boundingBox();
  const body = await frame.boundingBox();
  const box = await button.boundingBox();
  const x = box.x + box.width - 2;
  const y = box.y + box.height / 2;
  const distance = body.x + body.width - x;
  const owner = await frame.evaluate((f, distance) => {
    const rect = f.getBoundingClientRect();
    const b = f.contentDocument.querySelector('#activate');
    const buttonRect = b.getBoundingClientRect();
    const cy = buttonRect.y + buttonRect.height / 2;
    const parentHit = f.ownerDocument.elementFromPoint(rect.right - distance, rect.y + cy);
    return {
      parent: parentHit === f ? 'frame' : parentHit?.outerHTML.slice(0, 120),
      child: f.contentDocument.elementFromPoint(rect.width - distance, cy) === b,
    };
  }, distance);
  const camera = await state();
  const count = () => button.evaluate((b) => Number(b.parentElement.dataset.count));
  console.log('KEY-02 edge', JSON.stringify({ rail, body, box, x, y, distance, owner }));
  await page.screenshot({ path: (process.env.OUT ?? '.') + '/edge-hit.png' });
  check(
    'edge point is inside the Live button in both documents',
    Math.abs(distance - 4) < 0.5 && owner.parent === 'frame' && owner.child,
    { distance, owner },
  );
  await page.mouse.click(x, y);
  const clicked = await state();
  check(
    'edge click activates once without resizing, moving the camera or commenting',
    (await count()) === 1 &&
      camera.x === clicked.x &&
      camera.y === clicked.y &&
      !(await root.locator('[data-colab-draft]').count()) &&
      (await frame.boundingBox()).width === body.width,
  );
  await page.keyboard.press('Space');
  check('Space still activates the Live button', (await count()) === 2 && !(await state()).hand);
  check(
    'full 12px width rail sits outside the child',
    rail.x >= body.x + body.width && Math.abs(rail.width - 12) < 0.5,
    { rail, body },
  );
  const width = await handle.getAttribute('aria-valuenow');
  await page.mouse.move(rail.x + rail.width / 2, rail.y + rail.height / 2);
  await page.mouse.down();
  await page.mouse.move(rail.x + rail.width / 2 + 35, rail.y + rail.height / 2, { steps: 4 });
  await root.locator('[data-colab-width-label]').waitFor({ timeout: 3000 });
  check('outward drag reaches the slider', Number(await handle.getAttribute('aria-valuenow')) > Number(width));
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await settle();
  check(
    'Escape restores the width without another child click',
    (await handle.getAttribute('aria-valuenow')) === width && (await count()) === 2,
  );
  check('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
done();
