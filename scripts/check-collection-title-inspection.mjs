/* global console, URL */
// RET-05 / KEY-01. Title I toggles inspection. Test entry independently of a preceding comment or Live click.
import assert from 'node:assert/strict';
import { savedPaused, COLLECTION_URL, launch, readCollection, SB, waitForCollection } from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';

await writeCommentCollection({
  view: 'canvas',
  items: [{ id: 'a', storyId: 'checks-comment-targets--tall-list', position: { x: 0, y: 0 }, height: 260 }],
});
const { browser, page, errors } = await launch({ width: 1900, height: 1000, dpr: 1 });
page.setDefaultTimeout(6000);
let starts = 0;
page.on('request', (request) => {
  const url = new URL(request.url());
  if (
    request.isNavigationRequest() &&
    url.origin === SB &&
    url.pathname === '/iframe.html' &&
    url.searchParams.get('id') === 'checks-comment-targets--tall-list' &&
    !url.searchParams.has('freeze')
  )
    starts++;
});
const doc = page.frameLocator('#storybook-preview-iframe');
const item = doc.locator('[data-colab-item="a"]');
const title = item.locator('[data-story-frame-title]');
const paused = item.locator(
  '[data-story-frame-status="ready"]:not([data-story-frame-live]) iframe[data-story-frame-open]',
);
const live = item.locator('[data-story-frame-live][data-story-frame-status="ready"] iframe[data-story-frame-iframe]');
const inspecting = doc.locator('[data-colab-item="a"][data-inspecting]');
const draft = doc.locator('[data-colab-draft]');
async function pressI() {
  await title.focus();
  assert(await title.evaluate((el) => el === el.ownerDocument.activeElement));
  await page.keyboard.press('i');
}

try {
  await savedPaused(page);
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 1);
  await paused.waitFor();
  const initial = readCollection();
  assert.equal(await inspecting.count(), 0);
  assert.equal(starts, 0);
  await pressI();
  await inspecting.waitFor();
  await live.waitFor();
  await live.contentFrame().getByRole('button', { name: 'Open item 1', exact: true }).waitFor();
  assert.equal(await draft.count(), 0);
  assert.equal(starts, 1);
  await pressI();
  await inspecting.waitFor({ state: 'detached' });
  await live.waitFor();
  console.log('Title I entered Live inspection from paused. A second I exited inspection and retained Live.');

  await item.getByRole('button', { name: 'Pause', exact: true }).click();
  await paused.waitFor();
  const original = await paused.elementHandle();
  const comments = doc.locator('[data-colab-comments-toggle]');
  await comments.click();
  const box = await paused.contentFrame().getByRole('button', { name: 'Open item 1', exact: true }).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await draft.locator('textarea').waitFor();
  await draft.getByRole('button', { name: 'Cancel', exact: true }).click();
  await draft.waitFor({ state: 'detached' });
  await comments.click();
  await paused.waitFor();
  assert(await original.evaluate((el) => el.isConnected && el.hasAttribute('data-story-frame-open')));
  assert.equal(starts, 1);
  await pressI();
  await live.waitFor();
  await inspecting.waitFor();
  await live.contentFrame().getByRole('button', { name: 'Open item 1', exact: true }).waitFor();
  assert.equal(starts, 2);
  assert.equal(await draft.count(), 0);
  assert.deepEqual(readCollection(), initial);
  assert.deepEqual(errors.list(), []);
  console.log('After Cancel, title I started Live inspection once without writing a comment.');
} finally {
  await browser.close();
}
