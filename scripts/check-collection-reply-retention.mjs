// Visit other collections through the manager and prove the source page really unmounts.
// Only the scratch collections of pnpm check:browser collection-reply-retention are written.
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync } from 'node:fs';
import { COLLECTION_FILE, COLLECTION_URL, launch, readCollection, STORIES, check, done } from './collection-lib.mjs';

const others = ['reply-b', 'reply-c', 'reply-d', 'reply-e', 'reply-f'];
const stamp = '2026-12-01T10:00:00.000Z';
const file = (id) => new URL(id + '.json', COLLECTION_FILE);
const same = 'Same words';
for (const id of ['collection', ...others]) {
  const thread = {
    id: 'shared',
    author: 'agent',
    body: 'Review this',
    status: 'open',
    anchor: { type: 'story', itemId: 'item-a', storyId: STORIES[0], x: 30, y: 18 },
    createdAt: stamp,
    replies: [{ id: 'earlier', author: 'user', createdAt: stamp, body: same }],
  };
  writeFileSync(
    file(id),
    JSON.stringify({
      schemaVersion: 3,
      id,
      name: id,
      view: 'canvas',
      createdAt: stamp,
      updatedAt: stamp,
      items: [{ id: 'item-a', storyId: STORIES[0] }],
      threads: [thread, { ...thread, id: 'second', body: 'Other question', replies: [] }],
    }),
  );
}
await new Promise((r) => setTimeout(r, 900));
const { browser, page, errors } = await launch({ dpr: 1, width: 1500, height: 900 });
const preview = page.frameLocator('#storybook-preview-iframe');
const host = (id) => preview.locator('[data-colab-kept="' + id + '"]');
const active = preview.locator('[data-colab-kept]:not([inert])');
const field = active.locator('[data-colab-composer="reply"]');
const ready = (id) => host(id).locator('[data-status="ready"] iframe[data-story-frame-iframe]').first().waitFor();
async function go(id) {
  await page
    .locator('[data-item-id="colab-collection-' + id + '--collection"]')
    .first()
    .click();
  await ready(id);
}
async function open(id = 'shared') {
  const toggle = active.locator('[data-colab-comments-toggle]');
  if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
  const row = active.locator('[data-colab-thread-row="' + id + '"]');
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
  await field.waitFor();
}
async function leave(count = 1) {
  await active.locator('[data-colab-thread-sidebar-collapse]').click();
  for (const id of others.slice(0, count)) await go(id);
  await host('collection').waitFor({ state: 'detached' });
}
async function back() {
  await go('collection');
  await open();
}
const mode = (kind) =>
  active.evaluate((el, kind) => {
    el.ownerDocument.defaultView.replyMode = kind;
  }, kind);
const release = (ok) => active.evaluate((el, ok) => el.ownerDocument.defaultView.finishReply(ok), ok);
const writable = () => active.locator('[data-colab-composer="reply"]:not([readonly])').waitFor();
const send = () => field.press('Enter');
const replies = () => readCollection().threads[0].replies;
const text = '  Unsaved\nfeedback  ';
try {
  page.setDefaultTimeout(12000);
  await page.goto(COLLECTION_URL);
  await ready('collection');
  await open();
  await field.fill(text);
  const card = active.locator('[data-colab-composer="pin-reply"]');
  assert.equal(await card.inputValue(), text);
  await open('second');
  assert.equal(await field.inputValue(), '');
  await field.fill('Separate question');
  await leave(others.length);
  await open();
  assert.equal(await field.inputValue(), '');
  await field.fill('Other collection');
  await back();
  check('dirty text survives a real eviction verbatim', (await field.inputValue()) === text);
  await open('second');
  check('second thread has its own buffer', (await field.inputValue()) === 'Separate question');
  await field.fill('');
  await leave(others.length);
  await open();
  check('identical thread id stays scoped to its collection', (await field.inputValue()) === 'Other collection');
  await back();
  await open('second');
  assert.equal(await field.inputValue(), '');
  await open();
  assert.equal(replies().length, 1);
  await active.evaluate((el) => {
    // Delay or drop only the synthetic requests from this isolated preview.
    const win = el.ownerDocument.defaultView;
    const ch = win.__STORYBOOK_ADDONS_CHANNEL__;
    const emit = ch.emit.bind(ch);
    ch.emit = (event, ...args) => {
      if (event === 'addon-colab/collection-request' && JSON.parse(args[0].payload).op === 'addReply') {
        const req = args[0];
        if (win.replyMode === 'hold') {
          win.finishReply = (ok) =>
            ok
              ? emit(event, req)
              : emit('addon-colab/collection-response', {
                  id: req.id,
                  payload: JSON.stringify({ success: false, error: 'Test failure', code: 'INTERNAL' }),
                });
          return;
        }
        if (win.replyMode === 'lose') return emit(event, { ...req, id: req.id + '-unmatched' });
      }
      return emit(event, ...args);
    };
  });
  await mode('hold');
  await field.fill(same);
  await send();
  await leave();
  await back();
  check(
    'pending text survives eviction and blocks duplicate sends',
    (await field.inputValue()) === same && (await field.evaluate((e) => e.readOnly)),
  );
  await release(false);
  await writable();
  check(
    'failed text remains editable despite an earlier identical reply',
    (await field.inputValue()) === same && replies().length === 1,
  );
  await leave();
  await back();
  const failure = active.locator('[data-colab-length="reply"][data-over]');
  check(
    'failure and editable buffer survive another eviction',
    (await failure.isVisible()) && (await field.inputValue()) === same,
  );
  assert.equal(await failure.getAttribute('title'), 'Test failure');
  await send();
  await leave();
  await release(true);
  await back();
  await writable();
  check(
    'confirmed send while away clears only the submitted buffer',
    (await field.inputValue()) === '' && replies().length === 2,
  );
  await mode('lose');
  await field.fill(same);
  await send();
  await leave();
  await back();
  await writable();
  await active.locator('[data-colab-reply]').nth(2).waitFor();
  check(
    'a stored reply with lost acknowledgement is not offered as unsent',
    (await field.inputValue()) === '' && replies().length === 3,
  );
  // The preceding request is still waiting for a missing acknowledgement. Send
  // again deliberately, then delay this write until after the channel times out.
  await mode('hold');
  await card.fill(same);
  await card.press('Enter');
  await leave();
  await back();
  await writable();
  await failure.waitFor();
  assert.equal(await field.inputValue(), same);
  await field.fill('Newer reply');
  await release(true);
  await active
    .locator('[data-colab-thread="shared"]')
    .getByRole('button', { name: /Show 1 earlier/ })
    .waitFor();
  check(
    'a late write leaves newer text and focus alone',
    (await field.inputValue()) === 'Newer reply' &&
      (await field.evaluate((el) => el === el.ownerDocument.activeElement)),
  );
  assert.equal(replies().length, 4);
  await field.fill('');
  await leave();
  await back();
  assert.equal(await field.inputValue(), '');
  assert.equal(await card.inputValue(), '');
  assert.equal(new Set(replies().map((r) => r.id)).size, 4);
  check('no page errors', errors.list().length === 0, errors.list());
} finally {
  await browser.close();
  for (const id of others) unlinkSync(file(id));
}
done();
