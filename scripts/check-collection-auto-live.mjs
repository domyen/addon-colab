// No opt-in click between the settled canvas and the actual story controls.
// Comments can take input without navigating that story or discarding a draft.
import assert from 'node:assert/strict';
import { COLLECTION_URL, launch, readCollection, STORIES, waitForCollection } from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';

const time = '2026-12-01T10:00:01.000Z';
const ids = ['left', 'right', 'far'];
const stories = ['checks-auto-live-counter--first', 'checks-auto-live-counter--second', STORIES[2]];
const items = ids.map((id, i) => ({
  id,
  storyId: stories[i],
  position: { x: [0, 480, 6400][i], y: 80 },
  viewport: { width: 400 },
  height: 250,
}));
const saved = {
  id: 'previous-pin',
  status: 'open',
  author: 'user',
  body: 'Review this element',
  createdAt: time,
  replies: [],
  anchor: { type: 'story', itemId: ids[0], storyId: stories[0], x: 96, y: 32 },
};
await writeCommentCollection({ view: 'canvas', items, threads: [saved] });
const session = await launch({ dpr: 2, width: 1440, height: 900 });
const { browser, page, errors } = session;
try {
  await page.addInitScript(() => {
    if (window === top)
      sessionStorage.setItem('addon-colab/canvas-viewport/collection', JSON.stringify({ x: 78, y: 55, zoom: 0.73 }));
  });
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, items.length);
  const p = page.frameLocator('#storybook-preview-iframe');
  const item = (id) => p.locator('[data-colab-item="' + id + '"]');
  const frame = (id) => item(id).locator('[data-story-frame-status="ready"] iframe[data-story-frame-iframe]');
  await Promise.all(ids.slice(0, 2).map((id) => frame(id).waitFor({ timeout: 12000 })));
  for (const id of ids.slice(0, 2)) {
    assert.equal(
      await frame(id).evaluate((el) => !el.inert && el.tabIndex === 0 && !new URL(el.src).searchParams.has('freeze')),
      true,
      'settled visible browser owner must be genuinely interactive: ' + id,
    );
  }
  assert.equal(await item('far').locator('iframe').count(), 0, 'nothing loads on the far-offscreen frame');
  const commentSwitch = p.locator('[data-colab-comments-toggle]');
  const pin = p.locator('[data-colab-pin="previous-pin"]');
  assert.equal(await commentSwitch.getAttribute('aria-checked'), 'false');
  assert.equal(await pin.count(), 0, 'normal use does not paint or expose saved pins in the tab order');
  assert.equal(await p.locator('[data-colab-comment-surface]').count(), 0);
  const f = frame('left');
  const child = item('left').frameLocator('iframe[data-story-frame-iframe]');
  const button = child.locator('#storybook-root button').first();
  const rightButton = item('right').frameLocator('iframe[data-story-frame-iframe]').locator('#storybook-root button');
  assert.equal(await button.innerText(), 'Count: 0', 'Auto must not run the authored play function');
  assert.equal(await rightButton.innerText(), 'Count: 0');
  await f.evaluate((el) => {
    el.contentDocument.body.dataset.testIdentity = 'uninterrupted-live';
    el.contentDocument.querySelector('#storybook-root button').addEventListener('click', (e) => {
      if (e.isTrusted)
        el.contentDocument.body.dataset.testActivations = String(
          1 + Number(el.contentDocument.body.dataset.testActivations || 0),
        );
    });
  });
  const activations = () => f.evaluate((el) => Number(el.contentDocument.body.dataset.testActivations || 0));
  const sameDocument = () => f.evaluate((el) => el.contentDocument.body.dataset.testIdentity === 'uninterrupted-live');
  const press = await button.boundingBox();
  assert(press);
  const transform = () => p.locator('[data-view=canvas]').evaluate((el) => el.style.transform);
  const before = await transform();
  await page.mouse.click(press.x + press.width / 2, press.y + press.height / 2);
  assert.equal(await activations(), 1);
  assert.equal(await button.innerText(), 'Count: 1');
  assert.equal(await transform(), before, 'a plain story click does not move the canvas');
  // The regular tab order includes Live. Space on a native focused button belongs to the story.
  const lastHeader = item('left').locator('header').getByRole('button').last();
  await lastHeader.focus();
  await page.keyboard.press('Tab');
  assert.equal(await button.evaluate((el) => el === el.ownerDocument.activeElement), true);
  await page.keyboard.press('Space');
  assert.equal(await activations(), 2);
  assert.equal(await button.innerText(), 'Count: 2');
  // With the existing local timer optimization enabled, a moving camera only quiets
  // the passive neighbor. Its painted document and focusability never change.
  const motionRoot = p.locator('[data-story-frame-root]');
  if (await p.locator('meta[name="colab-park-live"]').count()) {
    const installBeat = (el) => {
      const w = el.contentWindow;
      w.document.body.dataset.testHeartbeat = '0';
      const beat = () => {
        ++w.document.body.dataset.testHeartbeat;
        w.requestAnimationFrame(beat);
      };
      w.requestAnimationFrame(beat);
    };
    const right = frame('right');
    await f.evaluate(installBeat);
    await right.evaluate(installBeat);
    const heartbeat = () =>
      motionRoot.evaluate((el) =>
        [...el.querySelectorAll('[data-colab-item="left"] iframe, [data-colab-item="right"] iframe')].map((frame) =>
          Number(frame.contentDocument.body.dataset.testHeartbeat),
        ),
      );
    const canvas = await motionRoot.boundingBox();
    assert(canvas);
    await page.mouse.move(canvas.x + canvas.width - 160, canvas.y + canvas.height - 90);
    await page.mouse.wheel(12, 0);
    await motionRoot.locator('xpath=self::*[@data-colab-camera-moving]').waitFor();
    const start = await heartbeat();
    for (let tick = 0; tick < 7; tick += 1) {
      await page.mouse.wheel(12, 0);
      await page.waitForTimeout(40);
    }
    const during = await heartbeat();
    assert(during[0] > start[0], 'the focused Storybook document keeps running throughout a camera gesture');
    assert.equal(during[1], start[1], 'an already painted passive document stops requesting frames during motion');
    assert.equal(await sameDocument(), true);
    assert.equal(await right.evaluate((el) => el.isConnected && !el.inert && el.tabIndex === 0), true);
    await motionRoot.locator('xpath=self::*[@data-colab-camera-moving]').waitFor({ state: 'detached' });
    await page.waitForTimeout(100);
    assert((await heartbeat())[1] > during[1], 'the same passive iframe resumes when the camera settles');
  }
  // Comments own pointer/keyboard on the same live document, then yield it back.
  await commentSwitch.click();
  await pin.waitFor();
  assert.equal(await commentSwitch.getAttribute('aria-checked'), 'true');
  assert.equal(await f.evaluate((el) => el.inert && el.tabIndex < 0), true);
  assert.equal(await sameDocument(), true);
  const point = await button.boundingBox();
  assert(point);
  await page.mouse.click(point.x + point.width / 2, point.y + point.height / 2);
  const draft = p.locator('[data-colab-composer="thread"]');
  await draft.waitFor();
  assert.equal(await activations(), 2);
  await draft.fill('Keep this unsent draft');
  await commentSwitch.click();
  assert.equal(await pin.count(), 0);
  assert.equal(await draft.count(), 0);
  assert.equal(await sameDocument(), true);
  assert.equal(await f.evaluate((el) => !el.inert && el.tabIndex === 0), true);
  await button.click();
  assert.equal(await activations(), 3);
  assert.equal(await button.innerText(), 'Count: 3');
  await commentSwitch.click();
  await pin.waitFor();
  if (!(await draft.isVisible())) await p.locator('[data-colab-draft-pin]').click();
  assert.equal(await draft.inputValue(), 'Keep this unsent draft');
  await commentSwitch.click();
  assert.deepEqual(readCollection().threads, [saved]);
  // A different passive iframe is allowed to leave; re-entry must not run its script.
  const bounds = await p.locator('[data-colab-canvas]').boundingBox();
  assert(bounds);
  await page.mouse.move(bounds.x + 160, bounds.y + bounds.height - 75);
  await page.mouse.wheel(5500, 0);
  await item('right').locator('iframe').waitFor({ state: 'detached' });
  await page.mouse.wheel(-5500, 0);
  await frame('right').waitFor();
  assert.equal(await rightButton.innerText(), 'Count: 0');
  // Explicit Pause is still available and remains active after the camera settles.
  await item('left').getByRole('button', { name: 'Pause', exact: true }).click();
  const paused = item('left').locator('iframe[data-story-frame-open]');
  await paused.waitFor({ timeout: 10000 });
  assert.equal(await paused.evaluate((el) => new URL(el.src).searchParams.get('freeze')), 'finished');
  assert.equal(await paused.evaluate((el) => el.tabIndex), -1);
  await page.reload();
  await paused.waitFor();
  assert.equal(await rightButton.innerText(), 'Count: 0', 'the neighbor defaults to un-scripted Auto');
  await item('left').getByRole('button', { name: 'Live', exact: true }).click();
  await child.getByRole('button', { name: 'Count: 1', exact: true }).waitFor();
  await f.locator('xpath=self::*[@tabindex="0" and not(@inert)]').waitFor();
  await button.click();
  await child.getByRole('button', { name: 'Count: 2', exact: true }).waitFor({ timeout: 3000 });
  assert.equal(await button.innerText(), 'Count: 2', 'manually requested Live keeps authored play and then real input');
  assert.equal(errors.length, 0, JSON.stringify(errors));
  console.log(
    'Two auto-Live stories, real pointer and keyboard, far eviction, opt-in pins, intact draft and exact Pause passed.',
  );
} finally {
  await browser.close();
}
