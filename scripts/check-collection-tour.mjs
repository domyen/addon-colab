// Run COLAB_GUIDANCE=1 pnpm check:browser collection-tour in the disposable Storybook.
import { verifySession } from './tour-session.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SB, COLLECTION_URL, launch, readCollection, waitForCollection } from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';
if (process.env.COLAB_GUIDANCE !== '1') process.exit(0);
const items = [
  { id: 'a', storyId: 'checks-comment-targets--hot-label', position: { x: 0, y: 0 } },
  { id: 'b', storyId: 'checks-comment-targets--tall-list', height: 240, position: { x: 1200, y: 800 } },
];
const threads = items.map(({ id, storyId }, i) => {
  const text = i ? 'Open item 27' : 'Save draft';
  return {
    id: 'pin-' + id,
    status: 'open',
    author: 'agent',
    createdAt: '2026-12-01T10:00:00.000Z',
    body: 'Fixture ' + id,
    replies: [],
    anchor: {
      type: 'element',
      itemId: id,
      target: {
        storyId,
        title: 'Checks',
        importPath: './fixture',
        selector: i ? 'li:nth-child(27) button' : 'button',
        role: 'button',
        name: text,
        text,
        html: '<button>',
      },
    },
  };
});
await writeCommentCollection({ view: 'canvas', items, threads });
const before = readCollection();
const { browser, page } = await launch({ dpr: 1, width: 1440, height: 900 });
try {
  const preview = page.frameLocator('#storybook-preview-iframe');
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 2);
  assert.equal(await preview.locator('[data-colab-pin]').count(), 0, 'pins are hidden until opted in');
  const guide = async (...args) => {
    const { stdout } = await promisify(execFile)(process.execPath, ['dist/guide.js', new URL(SB).port, ...args]).catch(
      (error) => error,
    );
    return JSON.parse(stdout);
  };
  const tour = (action, pin = '') => guide('tour', 'collection', action, 'pin-a,pin-b', pin);
  const active = async (id) => {
    await preview
      .locator(`[data-colab-tour-active][data-colab-pin="pin-${id}"][data-state=attached]`)
      .waitFor({ timeout: 3500 });
    assert.equal(await preview.locator('[data-colab-tour]').count(), 1);
    assert.equal(new URL(page.url()).searchParams.get('frame'), id);
    assert.equal(await preview.locator('[data-colab-item][data-selected]').getAttribute('data-colab-item'), id);
  };
  assert.equal((await tour('next')).ok, false);
  assert.equal((await tour('show', 'pin-a')).ok, true);
  await active('a');
  assert.equal((await tour('next')).ok, true);
  await active('b');
  const nested = preview.locator('[data-colab-item="b"] iframe[data-story-frame-iframe]');
  assert.ok(await nested.evaluate((f) => f.contentDocument.scrollingElement.scrollTop > 0));
  assert.equal((await tour('previous')).ok, true);
  await active('a');
  // Inputs in the collection and focused story frames own their keyboard.
  await preview.locator('[data-colab-canvas]').evaluate((canvas) => {
    const input = document.createElement('input');
    input.id = 'typing-test';
    canvas.append(input);
    input.focus();
  });
  await page.keyboard.type('typing');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await active('a');
  await preview.locator('#typing-test').evaluate((el) => el.remove());
  await nested.evaluate((f) => f.contentWindow.focus());
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await active('a');
  await page.evaluate(() => window.focus());
  await page.keyboard.press('ArrowRight');
  await active('b');
  await page.keyboard.press('ArrowLeft');
  await active('a');
  await page.keyboard.press('Escape');
  assert.equal(await preview.locator('[data-colab-tour-active]').count(), 0);
  assert.equal((await tour('next')).ok, false);
  const draft = await guide('draft', 'collection', 'a', '480', 'heading', 'Hot reload', 'Review this heading');
  assert.equal(draft.staged, true, JSON.stringify(draft));
  assert.equal(await preview.locator('[data-colab-agent-draft] textarea').inputValue(), 'Review this heading');
  assert.equal(
    await preview.locator('[data-colab-agent-draft] textarea').evaluate((el) => el.ownerDocument.activeElement === el),
    false,
  );
  assert.equal((await guide('draft', 'collection', 'a', '480', 'heading', 'Hot reload', 'Do not replace')).ok, false);
  assert.deepEqual(readCollection(), before);
  await page.reload();
  await waitForCollection(page, 2);
  await verifySession({ active, preview, guide, before });
  console.log('CANVAS_GUIDE_COMPLETE');
} finally {
  await browser.close();
}
