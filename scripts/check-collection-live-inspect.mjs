/* global console, setTimeout */
// One real paused→Live replacement, with inspection still owning input.
import assert from 'node:assert/strict';
import { savedPaused, COLLECTION_URL, launch, readCollection, waitForCollection } from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';
const items = ['a', 'b'].map((id, i) => ({
  id,
  position: { x: i * 600, y: 0 },
  height: 260,
  storyId: i ? 'checks-comment-targets--inner-scroll' : 'checks-comment-targets--tall-list',
}));
await writeCommentCollection({ view: 'canvas', items });
const { browser, page, errors } = await launch({ width: 1900, height: 1000, dpr: 1 });
page.setDefaultTimeout(6000);
const doc = page.frameLocator('#storybook-preview-iframe');
const root = doc.locator('[data-colab-canvas]');
const item = (id) => root.locator('[data-colab-item="' + id + '"]');
const frame = (id) => item(id).locator('iframe[data-story-frame-iframe]');
const cam = () => root.locator('[data-view=canvas]').evaluate((el) => el.style.transform);
const ready = (id) => item(id).locator('[data-story-frame-live][data-story-frame-status=ready]').waitFor();
try {
  await savedPaused(page);
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 2);
  await root.locator('iframe[data-story-frame-open]').nth(1).waitFor();
  await root.locator('[data-colab-zoom=reset]').click();
  await page.waitForTimeout(300);
  const initial = JSON.stringify(readCollection());
  const start = await cam();
  const other = await frame('b').elementHandle();
  await frame('a').evaluate((el) => el.contentWindow.scrollTo(0, 410));
  await page.waitForTimeout(100);
  const comments = doc.locator('[data-colab-comments-toggle]');
  await comments.click();
  const box = await frame('a').boundingBox();
  await page.mouse.click(box.x + 165, box.y + 108);
  const composer = doc.locator('[data-colab-draft] textarea');
  await composer.waitFor();
  assert(await composer.evaluate((el) => el.ownerDocument.activeElement === el));
  assert.equal(await root.locator('[data-story-frame-live]').count(), 0);
  await doc.getByRole('button', { name: 'Cancel', exact: true }).click();
  await item('a').locator('[data-story-frame-iframe][data-story-frame-open]').waitFor();
  await comments.click();
  await item('a').locator('[data-story-frame-title]').focus();
  await page.keyboard.press('i');
  await ready('a');
  assert.equal(await root.locator('[data-inspecting]').count(), 1);
  assert.equal(await root.locator('[data-story-frame-live]').count(), 1);
  assert(await other.evaluate((el) => el.isConnected && el.hasAttribute('data-story-frame-open')));
  assert.equal(await cam(), start);
  assert.equal(await frame('a').evaluate((el) => el.contentWindow.scrollY), 410);
  const timer = await frame('a').evaluate(
    (el) =>
      new Promise((resolve) => {
        const win = el.contentWindow;
        win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve(true)));
        setTimeout(() => resolve(false), 600);
      }),
  );
  assert(timer);
  console.log('Live animation frames running, sibling paused and unchanged, scroll and camera held');
  const point = { x: box.x + 105, y: box.y + 114 };
  await page.mouse.move(point.x, point.y);
  await item('a').locator('[data-colab-hover=element]').waitFor();
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(point.x + 50, point.y - 32, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  assert.notEqual(await cam(), start);
  assert.equal(await root.locator('[data-colab-draft]').count(), 0);
  assert.equal(await root.locator('[data-inspecting]').count(), 1);
  await page.keyboard.press('Escape');
  await item('a').locator('[data-colab-comment-layer][data-mode]').waitFor({ state: 'detached' });
  assert.equal(await root.locator('[data-inspecting]').count(), 0);
  await ready('a');
  const input = frame('a').contentFrame().getByRole('textbox');
  await frame('a').evaluate((el) => {
    const d = el.contentDocument;
    const input = d.createElement('input');
    input.style.cssText = 'position:fixed;top:10px;left:10px';
    d.body.appendChild(input);
  });
  await input.dblclick();
  await input.pressSequentially('i c hello');
  assert.equal(await input.inputValue(), 'i c hello');
  assert.equal(await root.locator('[data-inspecting]').count(), 0);
  console.log('Space pan, Escape, live editing and double-click inside input passed');
  const pos = await frame('b').evaluate((el) => {
    const ul = el.contentDocument.querySelector('[data-testid=inbox-list]');
    ul.scrollTop = 115;
    return ul.scrollTop;
  });
  assert(pos > 0);
  await page.waitForTimeout(150);
  await item('b').locator('[data-story-frame-title]').focus();
  await page.keyboard.press('i');
  await ready('b');
  assert.equal(
    await frame('b').evaluate((el) => el.contentDocument.querySelector('[data-testid=inbox-list]').scrollTop),
    pos,
  );
  assert.equal(await root.locator('[data-inspecting]').count(), 1);
  const draft = doc.locator('[data-colab-draft] textarea');
  const pin = root.locator('[data-colab-draft-pin]');
  const btn = frame('b').contentFrame().getByRole('button', { name: 'Reply to message 5' });
  const hover = item('b').locator('[data-colab-hover=element]');
  const bounds = await btn.boundingBox();
  let x = bounds.x + 20,
    y = bounds.y + 10;
  const compose = async () => {
    await page.mouse.move(x, y);
    await hover.waitFor();
    await page.mouse.click(x, y);
    await draft.waitFor();
    assert((await doc.locator('[data-colab-draft]').innerText()).includes('Reply to message 5'));
    await draft.click();
    assert(await draft.isVisible());
  };
  await compose();
  await page.mouse.click(x - 60, y + 42);
  await draft.waitFor({ state: 'detached' });
  assert.equal(await pin.count(), 0);
  console.log('empty composer dismissed on another inspected element without creating a new pin');
  const cameraBefore = await cam();
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(x - 38, y + 50, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  assert.notEqual(await cam(), cameraBefore);
  assert.equal(await draft.count(), 0);
  x += 22;
  y += 8;
  await page.waitForTimeout(320);
  await compose();
  await draft.fill('   ');
  await input.click();
  await draft.waitFor({ state: 'detached' });
  assert.equal(await pin.count(), 0);
  assert(await input.evaluate((el) => el.ownerDocument.activeElement === el));
  console.log('whitespace discarded on other Live iframe press, underlying input focused');
  await compose();
  await draft.fill('keep this draft');
  await input.click();
  await draft.waitFor({ state: 'detached' });
  await pin.click();
  assert.equal(await draft.inputValue(), 'keep this draft');
  await doc.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await pin.count(), 0);
  console.log('nonempty draft preserved and reopened, internal controls still work');
  await compose();
  const rootBox = await root.boundingBox();
  await page.mouse.click(rootBox.x + 30, rootBox.y + 130);
  await draft.waitFor({ state: 'detached' });
  assert.equal(await pin.count(), 0);
  console.log('blank canvas dismisses empty composer');
  await item('b').locator('[data-story-frame-title]').focus();
  if (!(await root.locator('[data-inspecting]').count())) await page.keyboard.press('i');
  await page.keyboard.press('Escape');
  await ready('b');
  assert.equal(await root.locator('[data-inspecting]').count(), 0);
  assert.equal(JSON.stringify(readCollection()), initial);
  assert.deepEqual(errors.list(), []);
  console.log('I starts Live, nested scroll restored, no comments or writes');
} finally {
  await browser.close();
}
