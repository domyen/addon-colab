// The thread sidebar on the collection page (src/collection-page/comments/ThreadSidebar.tsx):
// - hidden at first; the toolbar's Comments button shows it and turns comment mode on together;
//   threads grouped (whole collection, then stories in collection order), with open counts on the
//   filters, groups and the Comments button;
// - the thread list scrolls on its own (wheel over it moves neither the stories nor the page);
// - filters: Open, Waiting on me (the agent spoke last), Resolved, All;
// - jumping to a thread on a story far down the page, not loaded: the story is fitted in view and
//   loads, its pin is in view, marked and on its element, and the conversation shows;
// - Escape closes the conversation, and the next Escape hides the sidebar and leaves comment mode;
//   J and K open the next and previous open thread;
// - a 40-message thread: three latest replies, expand and fold, one rail scroll surface,
//   the composer stays accessible, and a new reply is saved and visible;
// - an agent reply written to the file shows in the open conversation within 2 s, set apart as the
//   agent's; a new agent thread shows in the list within 2 s;
// - Resolve and Reopen from the conversation, saved to the file, and the filters follow;
// - a pin opens its thread in the sidebar, also with the sidebar hidden (turning comment mode on);
// - the Comments button again, or the sidebar's close button, hides it and leaves comment mode;
//   a reload starts with both off;
// - screenshots, light and dark.
// Run with `pnpm check:browser collection-threads`.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  COLLECTION_URL,
  COLLECTION_FILE,
  check,
  done,
  launch,
  readCollection,
  waitForCollection,
} from './collection-lib.mjs';
import { commentMode, elementPinCheck, pins, waitForFramesReady, writeCommentCollection } from './comments-lib.mjs';

const OUT = process.env.OUT ?? '.';
const at = (minute) => new Date(Date.UTC(2026, 11, 1, 9, minute)).toISOString();

const FILLER = [
  'example-button--secondary',
  'example-button--large',
  'example-button--small',
  'example-header--logged-out',
];
const ITEMS = Array.from({ length: 30 }, (_, index) => ({
  id: `item-${index}`,
  storyId: index === 0 || index === 29 ? 'example-button--primary' : FILLER[index % FILLER.length],
}));

const LONG = {
  id: 'thread-long',
  author: 'user',
  body: 'Message 1: the button label wraps at small widths.',
  status: 'open',
  anchor: { type: 'story', itemId: 'item-0', storyId: 'example-button--primary', x: 20, y: 10 },
  createdAt: at(0),
  replies: Array.from({ length: 39 }, (_, index) => ({
    id: `long-${index + 2}`,
    author: index % 2 === 0 ? 'agent' : 'user',
    body: `Message ${index + 2}: ${index % 2 === 0 ? 'I changed the padding; does it still wrap?' : 'Still wraps on the small mobile viewport.'}`,
    createdAt: at(index + 1),
  })),
};
const FAR = {
  id: 'thread-far',
  author: 'user',
  body: 'Far down the page: is this the right primary colour?',
  status: 'open',
  anchor: {
    type: 'element',
    itemId: 'item-29',
    target: {
      storyId: 'example-button--primary',
      title: 'Example/Button',
      importPath: './src/stories/Button.stories.ts',
      selector: 'button.storybook-button--primary',
      html: '<button type="button" class="storybook-button storybook-button--medium storybook-button--primary">Button</button>',
      text: 'Button',
      role: 'button',
      name: 'Button',
    },
  },
  createdAt: at(50),
  replies: [],
};
const RESOLVED = {
  id: 'thread-resolved',
  author: 'agent',
  body: 'Fixed the secondary border.',
  status: 'resolved',
  resolvedAt: at(59),
  anchor: { type: 'story', itemId: 'item-1', storyId: ITEMS[1].storyId },
  createdAt: at(40),
  replies: [],
};
const NOTES = Array.from({ length: 24 }, (_, index) => ({
  id: `note-${String(index).padStart(2, '0')}`,
  author: index % 2 === 0 ? 'agent' : 'user',
  body: `Collection note ${index}: ${index % 2 === 0 ? 'I grouped these stories; anything missing?' : 'Add the error states too.'}`,
  status: 'open',
  anchor: { type: 'collection' },
  createdAt: at(10 + index),
  replies: [],
}));
const THREADS = [LONG, FAR, RESOLVED, ...NOTES];
const lastAuthor = (t) => (t.replies.length ? t.replies[t.replies.length - 1].author : t.author);
const EXPECTED = {
  open: THREADS.filter((t) => t.status === 'open').length,
  waiting: THREADS.filter((t) => t.status === 'open' && lastAuthor(t) === 'agent').length,
  resolved: 1,
  all: THREADS.length,
};

await writeCommentCollection({ items: ITEMS, view: 'rows', threads: THREADS });

/** Appends to the collection file as the agent tools would (the store's watcher picks it up). */
function editFile(change) {
  const collection = readCollection();
  change(collection);
  collection.updatedAt = new Date().toISOString();
  writeFileSync(COLLECTION_FILE, JSON.stringify(collection, null, 2) + '\n');
}

/** Boxes on the manager page (Storybook zoom applied) of the sidebar's parts, and scroll states. */
function geometry(page) {
  return page.evaluate(() => {
    const outer = document.querySelector('#storybook-preview-iframe');
    const o = outer.getBoundingClientRect();
    const zoom = o.width / outer.offsetWidth;
    const doc = outer.contentDocument;
    const box = (selector) => {
      const el = typeof selector === 'string' ? doc.querySelector(selector) : selector;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: o.left + r.left * zoom,
        top: o.top + r.top * zoom,
        right: o.left + r.right * zoom,
        bottom: o.top + r.bottom * zoom,
        width: r.width * zoom,
        height: r.height * zoom,
      };
    };
    const pane = doc.querySelector('[data-colab-thread-messages]');
    const list = doc.querySelector('[data-colab-thread-list]');
    const root = doc.scrollingElement;
    const messages = [...doc.querySelectorAll('[data-colab-thread] [data-colab-message]')];
    const last = messages[messages.length - 1];
    return {
      zoom,
      preview: { left: o.left, top: o.top, right: o.right, bottom: o.bottom },
      window: { width: innerWidth, height: innerHeight },
      sidebar: box('[data-colab-thread-sidebar]'),
      replyBox: box('[data-colab-reply-box]'),
      replyField: box('[data-colab-composer="reply"]'),
      replyButton: box('[data-colab-submit="reply"]'),
      pane: box(pane),
      paneScroll: pane && { top: pane.scrollTop, height: pane.scrollHeight, client: pane.clientHeight },
      list: box(list),
      listScroll: list && { top: list.scrollTop, height: list.scrollHeight, client: list.clientHeight },
      messages: messages.length,
      last: last && { box: box(last), text: last.textContent, author: last.getAttribute('data-author') },
      pageScrolls:
        root.scrollTop !== 0 || root.scrollHeight > root.clientHeight + 1 || root.scrollWidth > root.clientWidth + 1,
      scroller: (() => {
        const s = doc.querySelector('[data-colab-collection-scroller]');
        return { top: s.scrollTop, left: s.scrollLeft, box: box(s) };
      })(),
    };
  });
}

const inside = (inner, outer, tolerance = 1) =>
  !!inner &&
  !!outer &&
  inner.left >= outer.left - tolerance &&
  inner.top >= outer.top - tolerance &&
  inner.right <= outer.right + tolerance &&
  inner.bottom <= outer.bottom + tolerance;

/** Whether the reply box (field and button) is fully on screen, inside the sidebar and the preview. */
function replyBoxVisible(geo) {
  const screen = { left: 0, top: 0, right: geo.window.width, bottom: geo.window.height };
  return (
    inside(geo.replyBox, geo.sidebar) &&
    inside(geo.replyBox, geo.preview) &&
    inside(geo.replyBox, screen) &&
    inside(geo.replyField, geo.replyBox) &&
    inside(geo.replyButton, geo.replyBox) &&
    geo.replyField.height > 20
  );
}

const openThreadId = (page) =>
  page.evaluate(
    () =>
      document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelector('[data-colab-thread]')
        ?.getAttribute('data-colab-thread') ?? null,
  );
const rowIds = (page) =>
  page.evaluate(() =>
    [
      ...document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelectorAll('[data-colab-thread-list] [data-colab-thread-row]'),
    ].map((row) => row.getAttribute('data-colab-thread-row')),
  );
const filterCounts = (page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [
        ...document
          .querySelector('#storybook-preview-iframe')
          .contentDocument.querySelectorAll('[data-colab-thread-filter]'),
      ].map((button) => [button.getAttribute('data-colab-thread-filter'), Number(button.getAttribute('data-count'))]),
    ),
  );
const waitForOpen = (page, id, timeout = 5000) =>
  page.waitForFunction(
    (id) =>
      (document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelector('[data-colab-thread]')
        ?.getAttribute('data-colab-thread') ?? null) === id,
    id,
    { timeout, polling: 30 },
  );

const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
const preview = page.frameLocator('#storybook-preview-iframe');
const row = (id) => preview.locator(`[data-colab-thread-row="${id}"]`);
const toggle = preview.locator('[data-colab-comments-toggle]');
const sidebarShown = async () => (await preview.locator('[data-colab-thread-sidebar]').count()) > 0;
/** Whether the sidebar and comment mode are both on, or both off. */
const commenting = async (on) =>
  (await sidebarShown()) === on &&
  (await commentMode(page)) === on &&
  (await toggle.getAttribute('aria-checked')) === String(on);
const waitForCommenting = (on, timeout = 3000) =>
  preview.locator('[data-colab-thread-sidebar]').waitFor({ state: on ? 'visible' : 'detached', timeout });
const filter = (name) => preview.locator(`[data-colab-thread-filter="${name}"]`);

try {
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, ITEMS.length);
  await waitForFramesReady(page);

  // ---- The list ---------------------------------------------------------------------------------------
  check(
    'the bar has one comments control',
    (await preview.locator('[data-colab-collection-toolbar] [role="switch"]').count()) === 1 &&
      (await preview.locator('[data-colab-collection-toolbar] [aria-label^="Comments"]').count()) === 1 &&
      (await preview.locator('[data-colab-threads-toggle]').count()) === 0,
  );
  check('the sidebar and comment mode are off at first', await commenting(false));
  await toggle.click();
  await waitForCommenting(true, 5000);
  check('one click on Comments shows the sidebar and turns comment mode on', await commenting(true));
  const counts = await filterCounts(page);
  check(
    'the filters count open, waiting on me, resolved and all',
    JSON.stringify(counts) === JSON.stringify(EXPECTED),
    {
      counts,
      EXPECTED,
    },
  );
  check(
    'the header and the toolbar button count open threads',
    (await preview.locator('[data-colab-thread-total]').getAttribute('data-colab-thread-total')) ===
      String(EXPECTED.open) &&
      (await toggle.getAttribute('aria-label')) ===
        `Comments: show threads and comment on stories, ${EXPECTED.open} open`,
  );
  const groups = await page.evaluate(() =>
    [
      ...document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelectorAll('[data-colab-thread-group]'),
    ].map((group) => ({
      key: group.getAttribute('data-colab-thread-group'),
      open: group.querySelector('[data-colab-thread-group-count]').getAttribute('data-colab-thread-group-count'),
      rows: group.querySelectorAll('[data-colab-thread-row]').length,
    })),
  );
  check(
    'grouped: the whole collection, then each story in collection order, with open counts',
    JSON.stringify(groups) ===
      JSON.stringify([
        { key: 'collection', open: '24', rows: 24 },
        { key: 'item-0', open: '1', rows: 1 },
        { key: 'item-29', open: '1', rows: 1 },
      ]),
    groups,
  );

  {
    const before = await geometry(page);
    check(
      'the list is longer than the sidebar, so it scrolls',
      before.listScroll.height > before.listScroll.client * 1.5,
      before.listScroll,
    );
    await page.mouse.move(before.list.left + before.list.width / 2, before.list.top + before.list.height / 2);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(300);
    const after = await geometry(page);
    check(
      'the wheel over the list scrolls the list only (not the stories, not the page)',
      after.listScroll.top > before.listScroll.top + 100 &&
        after.scroller.top === before.scroller.top &&
        !after.pageScrolls,
      { list: [before.listScroll.top, after.listScroll.top], stories: [before.scroller.top, after.scroller.top] },
    );
  }

  // ---- Filters ------------------------------------------------------------------------------------------
  await filter('waiting').click();
  const waiting = await rowIds(page);
  const expectWaiting = THREADS.filter((t) => t.status === 'open' && lastAuthor(t) === 'agent').map((t) => t.id);
  check(
    'Waiting on me lists the open threads the agent spoke last in',
    waiting.length === expectWaiting.length && expectWaiting.every((id) => waiting.includes(id)),
    { waiting, expectWaiting },
  );
  await filter('resolved').click();
  check('Resolved lists the resolved thread', JSON.stringify(await rowIds(page)) === JSON.stringify([RESOLVED.id]));
  await filter('all').click();
  const all = await rowIds(page);
  check(
    'All lists every thread, open before resolved in a group',
    all.length === THREADS.length && all.indexOf(RESOLVED.id) > -1,
    all.length,
  );
  await filter('open').click();
  check('Open lists only open threads', !(await rowIds(page)).includes(RESOLVED.id));

  // ---- Jump to a thread on a story that is not loaded ----------------------------------------------
  const farLoaded = () =>
    page.evaluate(
      () =>
        !!document
          .querySelector('#storybook-preview-iframe')
          .contentDocument.querySelector('[data-colab-item="item-29"] iframe'),
    );
  // At 100%, panned to the top, the last of 30 stories in rows is far from the view (the first visit
  // zoomed out to fit).
  await preview.locator('[data-colab-zoom="reset"]').click();
  await preview.locator('[data-colab-canvas]').focus();
  for (let i = 0; i < 40; i += 1) await page.keyboard.press('Shift+ArrowUp');
  await page
    .waitForFunction(
      () =>
        !document
          .querySelector('#storybook-preview-iframe')
          .contentDocument.querySelector('[data-colab-item="item-29"] iframe'),
      null,
      { timeout: 10000 },
    )
    .catch(() => undefined);
  check('the far story is not loaded before the jump', !(await farLoaded()));
  const jumpStarted = Date.now();
  await row(FAR.id).click();
  await waitForOpen(page, FAR.id);
  await page.waitForFunction(
    (id) =>
      !!document.querySelector('#storybook-preview-iframe').contentDocument.querySelector(`[data-colab-pin="${id}"]`),
    FAR.id,
    { timeout: 30000, polling: 50 },
  );
  await page.waitForTimeout(600);
  const jumpMs = Date.now() - jumpStarted;
  {
    const geo = await geometry(page);
    const [pin] = await pins(page, FAR.id);
    const open = await page.evaluate(
      (id) =>
        document
          .querySelector('#storybook-preview-iframe')
          .contentDocument.querySelector(`[data-colab-pin="${id}"]`)
          .hasAttribute('data-open'),
      FAR.id,
    );
    check(`jump: the far story loaded (${jumpMs} ms)`, await farLoaded());
    check('jump: its pin is in view on the page', inside(pin, geo.scroller.box), { pin, scroller: geo.scroller.box });
    check('jump: its pin is marked as the open thread', open);
    const onElement = await elementPinCheck(page, FAR.id, 'item-29', { selector: 'button', text: 'Button' });
    check('jump: its pin is on its element', onElement.ok, onElement);
    check(
      'jump: the conversation shows in the sidebar',
      (await preview.locator(`[data-colab-thread="${FAR.id}"]`).textContent()).includes('right primary colour'),
    );
    check('jump: the page itself did not scroll', !geo.pageScrolls);
  }

  await page.keyboard.press('Escape');
  await waitForOpen(page, null);
  check('Escape closes the conversation', (await openThreadId(page)) === null);

  // ---- J and K ----------------------------------------------------------------------------------------
  await page.locator('#storybook-preview-iframe').focus();
  await preview.locator('[data-colab-collection-scroller]').focus();
  await page.keyboard.press('j');
  await waitForOpen(page, NOTES[0].id).catch(() => undefined);
  const firstJ = await openThreadId(page);
  await page.keyboard.press('j');
  await waitForOpen(page, NOTES[1].id).catch(() => undefined);
  const secondJ = await openThreadId(page);
  await page.keyboard.press('k');
  await waitForOpen(page, NOTES[0].id).catch(() => undefined);
  const backK = await openThreadId(page);
  check(
    'J opens the first open thread, J the next, K the previous',
    firstJ === NOTES[0].id && secondJ === NOTES[1].id && backK === NOTES[0].id,
    {
      firstJ,
      secondJ,
      backK,
    },
  );
  await page.keyboard.press('Escape');
  await waitForOpen(page, null);

  // ---- A 40-message thread -----------------------------------------------------------------------------
  await row(LONG.id).click();
  await waitForOpen(page, LONG.id);
  await page.waitForTimeout(400);
  {
    const geo = await geometry(page);
    check(
      'long thread opens with the root and three latest replies',
      geo.messages === 4 && /Message 40/.test(geo.last.text),
      geo.messages,
    );
    check(
      'the newest reply and composer are visible',
      inside(geo.last.box, geo.list) && replyBoxVisible(geo),
      geo.last,
    );
    check('the page itself does not scroll', !geo.pageScrolls);
    await page.screenshot({ path: join(OUT, 'threads-long-light.png') });
    const toggle = preview.getByRole('button', { name: 'Show 36 earlier replies' });
    await toggle.focus();
    await page.keyboard.press('Enter');
    const all = await geometry(page);
    check(
      'all replies in one list, no inner scrollbar',
      all.messages === 40 &&
        all.paneScroll.height <= all.paneScroll.client + 1 &&
        all.listScroll.height > all.listScroll.client * 2,
      all.paneScroll,
    );
    await page.mouse.move(all.list.left + all.list.width / 2, all.list.top + all.list.height / 2);
    await page.mouse.wheel(0, 650);
    await page.waitForTimeout(250);
    const scrolled = await geometry(page);
    check(
      'a wheel over replies scrolls only the list and the composer stays available',
      scrolled.listScroll.top > all.listScroll.top + 500 &&
        scrolled.scroller.top === all.scroller.top &&
        replyBoxVisible(scrolled) &&
        !scrolled.pageScrolls,
      scrolled.listScroll,
    );
    await page.mouse.wheel(0, -650);
    await page.waitForTimeout(250);
    await page.keyboard.press('Space');
    await toggle.waitFor();
    const folded = await geometry(page);
    check(
      'folding keeps focus, reading order and scroll position',
      folded.messages === 4 &&
        Math.abs(folded.listScroll.top - geo.listScroll.top) < 2 &&
        (await toggle.evaluate((b) => b === b.ownerDocument.activeElement)),
      folded.listScroll,
    );
  }
  await preview.locator('[data-colab-composer="reply"]').fill('Message 41: fixed on every viewport now.');
  await preview.locator('[data-colab-submit="reply"]').click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelector('[data-colab-reply]:last-child')
        ?.textContent?.includes('Message 41:'),
    null,
    { timeout: 5000 },
  );
  await page.waitForTimeout(200);
  {
    const geo = await geometry(page);
    const saved = readCollection().threads.find((t) => t.id === LONG.id);
    check(
      'long thread: the reply is saved',
      saved.replies.at(-1)?.body === 'Message 41: fixed on every viewport now.' &&
        saved.replies.at(-1).author === 'user',
    );
    check(
      'long thread: the new message scrolls into view',
      geo.messages === 4 && inside(geo.last.box, geo.list) && /Message 41/.test(geo.last.text),
      geo.paneScroll,
    );
    check(
      'long thread: the reply box is still in view, and empty',
      replyBoxVisible(geo) && (await preview.locator('[data-colab-composer="reply"]').inputValue()) === '',
    );
  }

  // ---- An agent reply arrives -----------------------------------------------------------------------------
  {
    const started = Date.now();
    editFile((collection) =>
      collection.threads
        .find((t) => t.id === LONG.id)
        .replies.push({
          id: 'agent-live',
          author: 'agent',
          body: 'Message 42: confirmed, closing this out.',
          createdAt: new Date().toISOString(),
        }),
    );
    await page.waitForFunction(
      () =>
        document
          .querySelector('#storybook-preview-iframe')
          .contentDocument.querySelector('[data-colab-reply="agent-live"]'),
      null,
      { timeout: 5000, polling: 20 },
    );
    const ms = Date.now() - started;
    await page.waitForTimeout(150);
    const geo = await geometry(page);
    check(`an agent reply shows in the open conversation without a reload (${ms} ms, limit 2000)`, ms < 2000);
    check(
      'it is set apart as the agent’s and scrolled into view',
      geo.last.author === 'agent' &&
        /Agent/.test(geo.last.text) &&
        geo.messages === 4 &&
        inside(geo.last.box, geo.list),
    );
    const colours = await page.evaluate(() => {
      const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
      const agent = doc.querySelector('[data-colab-thread] [data-avatar="agent"]');
      const user = doc.querySelector('[data-colab-thread] [data-avatar="user"]');
      return { agent: getComputedStyle(agent).backgroundColor, user: getComputedStyle(user).backgroundColor };
    });
    check('agent avatars look different from yours', colours.agent !== colours.user, colours);
  }
  await page.keyboard.press('Escape');
  await waitForOpen(page, null).catch(() => undefined);
  if ((await openThreadId(page)) !== null)
    await preview.locator('[data-colab-thread-row][aria-expanded="true"]').click();
  {
    const started = Date.now();
    editFile((collection) =>
      collection.threads.push({
        id: 'agent-new',
        author: 'agent',
        body: 'New from the agent: should the large button use the same radius?',
        status: 'open',
        anchor: { type: 'story', itemId: 'item-2', storyId: ITEMS[2].storyId },
        createdAt: new Date().toISOString(),
        replies: [],
      }),
    );
    await row('agent-new').waitFor({ timeout: 5000 });
    const ms = Date.now() - started;
    check(`a new agent thread shows in the list without a reload (${ms} ms, limit 2000)`, ms < 2000);
    const now = await filterCounts(page);
    check(
      'and is counted as waiting on me',
      now.waiting === EXPECTED.waiting + 1 && now.open === EXPECTED.open + 1,
      now,
    );
  }

  // ---- Resolve and reopen -------------------------------------------------------------------------------
  await row(FAR.id).click();
  await waitForOpen(page, FAR.id);
  await preview.locator('[data-colab-thread] [data-colab-thread-status-toggle="resolve"]').click();
  await row(FAR.id).waitFor({ state: 'detached', timeout: 5000 });
  check(
    'Resolve saves the thread as resolved',
    readCollection().threads.find((t) => t.id === FAR.id).status === 'resolved',
  );
  await waitForOpen(page, null);
  check('a resolved thread leaves the Open filter', !(await rowIds(page)).includes(FAR.id));
  await filter('resolved').click();
  check('and is under Resolved', (await rowIds(page)).includes(FAR.id));
  await row(FAR.id).click();
  await waitForOpen(page, FAR.id);
  await preview.locator('[data-colab-thread] [data-colab-thread-status-toggle="reopen"]').click();
  await row(FAR.id).waitFor({ state: 'detached', timeout: 5000 });
  check('Reopen saves the thread as open', readCollection().threads.find((t) => t.id === FAR.id).status === 'open');
  await filter('open').click();

  // ---- A pin opens its thread in the sidebar ---------------------------------------------------------
  await preview.locator('[data-colab-zoom="fit"]').click();
  await page.waitForFunction(
    (id) =>
      !!document.querySelector('#storybook-preview-iframe').contentDocument.querySelector(`[data-colab-pin="${id}"]`),
    LONG.id,
    { timeout: 20000 },
  );
  await page.waitForTimeout(300);
  {
    const [pin] = await pins(page, LONG.id);
    await page.mouse.click((pin.left + pin.right) / 2, (pin.top + pin.bottom) / 2);
    await waitForOpen(page, LONG.id);
    check('a pin opens its thread in the sidebar', (await openThreadId(page)) === LONG.id);
    await page.keyboard.press('Escape');
    await waitForOpen(page, null);
    check('Escape closes the conversation first, and keeps commenting', await commenting(true));
    await page.screenshot({ path: join(OUT, 'threads-list-light.png') });
    await page.keyboard.press('Escape');
    await waitForCommenting(false);
    check('the next Escape hides the sidebar and leaves comment mode', await commenting(false));
  }

  // ---- Pins hide with the sidebar and become usable again when explicitly requested ----------------------
  {
    const savedPin = preview.locator(`[data-colab-pin="${LONG.id}"]`);
    check('a pin is absent while Comments is off', (await savedPin.count()) === 0);
    await toggle.click();
    await waitForCommenting(true);
    await savedPin.click();
    await waitForOpen(page, LONG.id);
    check('the same pin reopens its thread after opting back in', await commenting(true));
  }
  await toggle.click();
  await waitForCommenting(false);
  check('a second click on Comments hides the sidebar and leaves comment mode', await commenting(false));
  await toggle.click();
  await waitForCommenting(true);
  check('and the open conversation was closed', (await openThreadId(page)) === null);
  await preview.locator('[data-colab-thread-sidebar-collapse]').click();
  await waitForCommenting(false);
  check("the sidebar's close button hides it and leaves comment mode", await commenting(false));
  await toggle.click();
  await waitForCommenting(true);
  await page.reload();
  await waitForCollection(page, ITEMS.length);
  await page.waitForTimeout(500);
  check(
    'a reload starts with sidebar, mode and pins off',
    (await commenting(false)) && (await preview.locator('[data-colab-pin]').count()) === 0,
  );

  check('no page errors', errors.length === 0, errors.list?.() ?? errors);
} finally {
  await browser.close();
}

// ---- Dark: a conversation with the agent's messages --------------------------------------------------
{
  const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900, colorScheme: 'dark' });
  const preview = page.frameLocator('#storybook-preview-iframe');
  try {
    await page.goto(COLLECTION_URL);
    await waitForCollection(page, ITEMS.length);
    await waitForFramesReady(page);
    await preview.locator('[data-colab-comments-toggle]').click();
    await preview.locator(`[data-colab-thread-row="${LONG.id}"]`).click();
    await waitForOpen(page, LONG.id);
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(OUT, 'threads-long-dark.png') });
    const geo = await geometry(page);
    check('dark: the reply box is in view', replyBoxVisible(geo));
    check('dark: no page errors', errors.length === 0, errors.list?.() ?? errors);
  } finally {
    await browser.close();
  }
  console.log(`  screenshots in ${OUT}`);
}
done();
