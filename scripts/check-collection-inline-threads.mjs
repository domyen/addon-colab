// Isolated end-to-end review, including input isolation, two-way draft mirroring, status and focus.
// Run pnpm check:browser collection-inline-threads
import { strict as assert } from 'node:assert';
import { COLLECTION_URL, launch, readCollection, waitForCollection } from './collection-lib.mjs';
import { writeCommentCollection, waitForFramesReady } from './comments-lib.mjs';

const items = ['example-header--logged-in', 'example-button--primary'].map((storyId, i) => ({
  id: 'example-' + i,
  storyId,
}));
const ago = (m) => new Date(Date.now() - 60000 * m).toISOString();
const msg = (id, body, m, author = 'user') => ({ id, body, author, createdAt: ago(m) });
const pin = (id, i, x, y, body, m, replies = [], author = 'user') => ({
  ...msg(id, body, m, author),
  anchor: { type: 'story', itemId: items[i].id, storyId: items[i].storyId, x, y },
  status: 'open',
  replies,
});
// Intentionally out of order in storage.
const threads = [
  pin('button', 1, 78, 38, 'How does the button look in dark mode?', 32, [], 'agent'),
  pin('spacing', 0, 125, 48, 'Tighten the padding on the compact banner.', 54, [
    msg('proposal', 'Shall I use the small token?', 52, 'agent'),
    msg('choice', 'Yes, please.', 48),
    msg('progress', 'Checking the layout.', 45, 'agent'),
    msg('answer', 'Updated the padding.', 39, 'agent'),
  ]),
  pin('logout', 0, 420, 46, 'Should Log out be a secondary button?', 35),
];
await writeCommentCollection({ items, threads });
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
try {
  page.setDefaultTimeout(8000);
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, items.length);
  await waitForFramesReady(page);
  const f = page.frameLocator('#storybook-preview-iframe');
  const sidebar = f.locator('[data-colab-thread-sidebar]');
  const row = (id) => sidebar.locator(`[data-colab-thread-row="${id}"]`);
  const marker = (id) => f.locator(`[data-colab-pin="${id}"]`);
  const card = (id) => f.locator(`[data-colab-discussion="${id}"]`);
  const reply = sidebar.getByRole('textbox');
  const popupReply = f.locator('[data-colab-composer="pin-reply"]');
  const step = (name) => sidebar.getByRole('button', { name });
  const focused = (el) => el.evaluate((target) => target.ownerDocument.activeElement === target);
  const open = async (id) => {
    await card(id).waitFor();
    assert.equal(await row(id).getAttribute('aria-expanded'), 'true');
    assert.equal(await marker(id).getAttribute('aria-expanded'), 'true');
    assert.equal(await sidebar.locator('[data-colab-thread]').count(), 1);
    assert.equal(await sidebar.locator('[data-colab-thread-list]').isVisible(), true);
  };
  await f.locator('[data-colab-comments-toggle]').click();
  const original = page.url();
  const action = row('spacing').locator('..').getByRole('button', { name: 'Resolve' });
  const opacity = () => action.evaluate((el) => getComputedStyle(el).opacity);
  assert.equal(await opacity(), '0');
  const bounds = await row('spacing').boundingBox();
  await row('spacing').hover();
  assert.equal(await opacity(), '1');
  assert.deepEqual(await row('spacing').boundingBox(), bounds);
  await page.mouse.move(0, 0);
  assert.equal(await opacity(), '0');
  await row('spacing').focus();
  assert.equal(await opacity(), '1');
  await page.keyboard.press('Tab');
  assert.equal(await focused(action), true);
  await row('spacing').click();
  await open('spacing');
  assert.equal(await step('Previous comment').isDisabled(), true);
  const shown = () =>
    sidebar.locator('[data-colab-reply]').evaluateAll((els) => els.map((el) => el.dataset.colabReply));
  assert.deepEqual(await shown(), ['choice', 'progress', 'answer']);
  const more = sidebar.getByRole('button', { name: 'Show 1 earlier reply' });
  await more.waitFor();
  await card('spacing').getByRole('button', { name: 'View all 4 replies' }).click();
  assert.equal(await focused(row('spacing')), true);
  assert.deepEqual(await shown(), ['proposal', 'choice', 'progress', 'answer']);
  await sidebar.getByRole('button', { name: 'Show fewer replies' }).click();
  assert.equal(await focused(more), true);
  await reply.pressSequentially('jk c');
  await reply.press('Shift+Enter');
  await reply.pressSequentially('part two');
  assert.equal(await popupReply.inputValue(), 'jk c\npart two');
  await step('Next comment').click();
  await open('logout');
  assert.equal(await focused(row('logout')), true);
  assert.equal(await reply.inputValue(), '');
  await page.keyboard.press('j');
  await open('button');
  assert.equal(await step('Next comment').isDisabled(), true);
  await page.keyboard.press('j');
  await open('button');
  await page.keyboard.press('k');
  await open('logout');
  await step('Previous comment').click();
  await open('spacing');
  assert.equal(await reply.inputValue(), 'jk c\npart two');
  assert.deepEqual(await shown(), ['choice', 'progress', 'answer']);
  await row('spacing').click();
  assert.equal(await sidebar.locator('[data-colab-thread]').count(), 0);
  assert.equal(await f.locator('[data-colab-discussion]').count(), 0);
  await marker('spacing').click();
  await open('spacing');
  await marker('spacing').click();
  assert.equal(await row('spacing').getAttribute('aria-expanded'), 'false');
  await marker('spacing').click();
  await open('spacing');
  await popupReply.fill('Keep this reply');
  await popupReply.press('Escape');
  assert.equal(await focused(marker('spacing')), true);
  assert.equal(await row('spacing').getAttribute('aria-expanded'), 'false');
  assert.deepEqual(readCollection().threads, threads);
  await row('spacing').click();
  await open('spacing');
  assert.equal(await reply.inputValue(), 'Keep this reply');
  await f.locator('[data-colab-thread-sidebar-collapse]').click();
  await f.locator('[data-colab-comments-toggle]').click();
  await row('spacing').click();
  await open('spacing');
  assert.equal(await popupReply.inputValue(), 'Keep this reply');
  await popupReply.press('Enter');
  await sidebar.getByText('Keep this reply', { exact: true }).waitFor();
  assert.equal(readCollection().threads.find((t) => t.id === 'spacing').replies.length, 5);
  await sidebar.getByRole('button', { name: 'Show 2 earlier replies' }).waitFor();
  assert.equal(await reply.inputValue(), '');
  await action.click();
  await row('spacing').waitFor({ state: 'detached' });
  assert.equal(await focused(row('logout')), true);
  await sidebar.locator('[data-colab-thread-filter="resolved"]').click();
  await row('spacing').click();
  await open('spacing');
  assert.equal(await step('Next comment').isDisabled(), true);
  await card('spacing').getByRole('button', { name: 'Reopen' }).click();
  await row('spacing').waitFor({ state: 'detached' });
  assert.equal(await focused(sidebar.locator('[data-colab-thread-filter="resolved"]')), true);
  await sidebar.locator('[data-colab-thread-filter="waiting"]').click();
  await step('Next comment').click();
  await open('button');
  assert.equal(await step('Previous comment').isDisabled(), true);
  await card('button').getByRole('button', { name: 'Close thread' }).click();
  assert.equal(await focused(marker('button')), true);
  assert.equal(await row('button').getAttribute('aria-expanded'), 'false');
  assert.equal(page.url(), original);
  assert.equal(errors.length, 0, JSON.stringify(errors));
  const touch = await browser.newPage({ hasTouch: true, viewport: { width: 1280, height: 800 } });
  await touch.goto(COLLECTION_URL);
  await waitForCollection(touch, items.length);
  const tf = touch.frameLocator('#storybook-preview-iframe');
  await tf.locator('[data-colab-comments-toggle]').tap();
  const touchAction = tf.locator('[data-colab-thread-status-toggle]').first();
  assert.equal(await touchAction.evaluate((el) => getComputedStyle(el).opacity), '1');
  const touchRow = tf.locator('[data-colab-thread-row="spacing"]');
  await touchRow.tap();
  const rail = tf.locator('[data-colab-thread-sidebar]');
  await rail.getByRole('button', { name: 'Show 2 earlier replies' }).tap();
  assert.equal(await rail.locator('[data-colab-reply]').count(), 5);
  await rail.getByRole('button', { name: 'Show fewer replies' }).tap();
  assert.equal(await rail.locator('[data-colab-reply]').count(), 3);
  console.log('Inline navigation, pins, hover, keyboard, touch and explicit writes passed.');
} finally {
  await browser.close();
}
