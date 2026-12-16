// Very long comments on the collection page, in Grid, Rows and Columns, light and dark:
// - a ~5,000-character comment of many paragraphs, from the user (in the file) and from the agent
//   (start_thread and reply_to_thread over /colab/mcp): in the thread sidebar its messages scroll
//   inside the sidebar and open at the start of the latest message, the reply box and Resolve stay
//   in view, the sidebar keeps its width, nothing leaves the window or makes the page scroll, and
//   its line breaks are kept;
// - one unbroken 500-character URL: it wraps inside its message and widens nothing;
// - the list row of a thread whose first message is long or a URL: cut after two lines, inside
//   the row;
// - the new-thread composer and the reply box holding a very long draft (and a URL): the box grows
//   to a limit and then scrolls, the popover keeps its size and stays in the window, Comment,
//   Cancel and Reply stay visible;
// - the limit (10,000 characters): near it the box counts, past it Comment and Reply are off, and
//   ⌘/Ctrl+Enter sends nothing; the text is kept; the agent tools refuse a longer message with an
//   error that says the limit, and nothing is written;
// - screenshots, light and dark.
// Run with `pnpm check:browser collection-long-comments`.
import { join } from 'node:path';

import {
  COLLECTION_ID,
  COLLECTION_URL,
  SB,
  check,
  done,
  launch,
  readCollection,
  waitForCollection,
} from './collection-lib.mjs';
import { arrangeStories, waitForFramesReady, writeCommentCollection } from './comments-lib.mjs';

const OUT = process.env.OUT ?? '.';
const at = (minute) => new Date(Date.UTC(2026, 11, 1, 9, minute)).toISOString();

const PARAGRAPHS = [
  'The checkout summary reads well on desktop, but on the small mobile viewport the order total drops below the fold and the primary button sits right against the bottom edge of the card.',
  'I compared it with the cart page: there the total is pinned above the button and the spacing between the line items is 12px, not 8px. Could the summary use the same spacing tokens so both pages feel like one flow?',
  'The discount row is also confusing. It shows a negative amount in the same colour as the price, so at a glance it looks like an extra charge. The design file uses the positive green for discounts and puts the code in a muted label after the amount.',
  'Last thing: the “Edit” links next to each section are 11px and hard to hit on touch. Our guideline asks for a 44px target, so either the whole row should be the link or the link needs padding. I would rather keep the row static and pad the link.',
];
/** About 5,000 characters in paragraphs, as someone writing a thorough review would. */
const LONG_TEXT = Array.from({ length: 7 }, (_, index) => PARAGRAPHS[index % PARAGRAPHS.length]).join('\n\n');
const LONG_URL = `https://example.com/review/checkout/${'a1b2c3d4e5'.repeat(46)}?viewport=mobile1`;
const URL_TEXT = `The trace is here: ${LONG_URL} (open it in a new tab).`;

const ITEMS = [
  { id: 'item-a', storyId: 'example-button--primary' },
  { id: 'item-b', storyId: 'example-header--logged-in' },
  { id: 'item-c', storyId: 'example-button--secondary' },
];
const USER_LONG = {
  id: 'thread-user-long',
  author: 'user',
  body: LONG_TEXT,
  status: 'open',
  anchor: { type: 'story', itemId: 'item-a', storyId: 'example-button--primary' },
  createdAt: at(0),
  replies: [{ id: 'reply-user-long', author: 'user', body: LONG_TEXT, createdAt: at(1) }],
};
const URL_THREAD = {
  id: 'thread-url',
  author: 'user',
  body: LONG_URL,
  status: 'open',
  anchor: { type: 'story', itemId: 'item-b', storyId: 'example-header--logged-in' },
  createdAt: at(2),
  replies: [{ id: 'reply-url', author: 'user', body: URL_TEXT, createdAt: at(3) }],
};

await writeCommentCollection({ items: ITEMS, view: 'grid', threads: [USER_LONG, URL_THREAD] });

/** Calls a tool on the addon's MCP endpoint, as a coding agent would; returns { isError, text }. */
async function mcp(name, args) {
  const response = await fetch(`${SB}/colab/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const body = await response.json();
  if (body.error) return { isError: true, text: body.error.message };
  return { isError: !!body.result.isError, text: body.result.content.map((part) => part.text ?? '').join('\n') };
}

// ---- The agent writes long messages ----------------------------------------------------------------
const agentThread = await mcp('start_thread', {
  collectionId: COLLECTION_ID,
  body: LONG_TEXT,
  anchor: { type: 'story', itemId: 'item-c' },
});
check('the agent can start a thread with a ~5,000-character message', !agentThread.isError, agentThread.text);
const AGENT_ID = JSON.parse(agentThread.text).threadId;
const agentReply = await mcp('reply_to_thread', { collectionId: COLLECTION_ID, threadId: AGENT_ID, body: LONG_TEXT });
check('the agent can reply with a ~5,000-character message', !agentReply.isError, agentReply.text);
{
  const before = JSON.stringify(readCollection());
  const tooLong = 'x'.repeat(10_001);
  const refused = [
    await mcp('start_thread', { collectionId: COLLECTION_ID, body: tooLong, anchor: { type: 'collection' } }),
    await mcp('reply_to_thread', { collectionId: COLLECTION_ID, threadId: AGENT_ID, body: tooLong }),
  ];
  check(
    'the agent tools refuse a 10,001-character message with an error that says the limit',
    refused.every((r) => r.isError && /at most 10,000 characters; this one has 10,001/.test(r.text)),
    refused,
  );
  check('a refused message writes nothing', JSON.stringify(readCollection()) === before);
}

/** Boxes in the preview document's pixels, and what the long-text checks need. */
function geometry(page) {
  return page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const box = (element) => {
      if (!element) return null;
      const r = element.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const root = doc.scrollingElement;
    // Storybook's Button marks itself disabled with aria-disabled (it stays focusable).
    const offButton = (button) => (button ? button.disabled || button.getAttribute('aria-disabled') === 'true' : null);
    const sidebar = doc.querySelector('[data-colab-thread-sidebar]');
    const pane = doc.querySelector('[data-colab-thread-messages]');
    const bodies = [...doc.querySelectorAll('[data-colab-message] p, [data-colab-thread] [data-colab-thread-excerpt]')];
    const popover = doc.querySelector('[data-colab-popover]');
    const composer = doc.querySelector('[data-colab-composer="thread"]');
    const reply = doc.querySelector('[data-colab-composer="reply"]');
    const field = (element) =>
      element && { box: box(element), scroll: element.scrollHeight, client: element.clientHeight };
    return {
      view: { left: 0, top: 0, right: root.clientWidth, bottom: root.clientHeight },
      pageScrolls:
        root.scrollTop !== 0 ||
        root.scrollLeft !== 0 ||
        root.scrollHeight > root.clientHeight + 1 ||
        root.scrollWidth > root.clientWidth + 1,
      sidebar: box(sidebar),
      sidebarScrollWidth: sidebar && sidebar.scrollWidth - sidebar.clientWidth,
      pane: pane && {
        box: box(pane),
        scroll: pane.scrollHeight,
        client: pane.clientHeight,
        sideways: pane.scrollWidth - pane.clientWidth,
      },
      latest: box(doc.querySelector('[data-colab-message]:last-child > div')),
      resolve: box(doc.querySelector('[data-colab-thread] [data-colab-thread-status-toggle]')),
      collapse: box(doc.querySelector('[data-colab-thread-row][aria-expanded="true"]')),
      replyBox: box(doc.querySelector('[data-colab-reply-box]')),
      replyField: field(reply),
      replyButton: box(doc.querySelector('[data-colab-submit="reply"]')),
      bodies: bodies.map((p) => ({
        box: box(p),
        overflow: p.scrollWidth - p.clientWidth,
        paragraphs: p.innerText.split('\n\n').length,
        whiteSpace: getComputedStyle(p).whiteSpace,
      })),
      rows: [...doc.querySelectorAll('[data-colab-thread-row]')].map((row) => {
        const excerpt = row.querySelector('[data-colab-thread-excerpt]');
        const label = row.getAttribute('aria-label');
        return {
          id: row.getAttribute('data-colab-thread-row'),
          box: box(row),
          excerpt: box(excerpt),
          lines: Math.round(excerpt.getBoundingClientRect().height / parseFloat(getComputedStyle(excerpt).lineHeight)),
          clipped: excerpt.scrollHeight > excerpt.clientHeight + 1,
          sideways: row.scrollWidth - row.clientWidth,
          labelLength: label.length,
        };
      }),
      popover: box(popover?.firstElementChild),
      card: box(doc.querySelector('[data-colab-draft]')),
      composer: field(composer),
      submit: box(doc.querySelector('[data-colab-submit="thread"]')),
      submitDisabled: offButton(doc.querySelector('[data-colab-submit="thread"]')),
      replyDisabled: offButton(doc.querySelector('[data-colab-submit="reply"]')),
      cancel: box(doc.querySelector('[data-colab-cancel="thread"]')),
      threadCount: doc.querySelector('[data-colab-length="thread"]')?.textContent ?? null,
      replyCount: doc.querySelector('[data-colab-length="reply"]')?.textContent ?? null,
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

/** Types into a text box the fast way (fill), then one real key so React sees an input. */
async function writeInto(locator, text) {
  await locator.fill(text.slice(0, -1));
  await locator.press(text.at(-1) === '\n' ? 'Enter' : text.at(-1));
}

async function openThread(page, preview, id) {
  if (await preview.locator('[data-colab-thread-row][aria-expanded="true"]').count())
    await preview.locator('[data-colab-thread-row][aria-expanded="true"]').click();
  await preview.locator('[data-colab-thread-filter="all"]').click();
  await preview.locator(`[data-colab-thread-row="${id}"]`).click();
  await page.waitForFunction(
    (id) =>
      document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelector('[data-colab-thread]')
        ?.getAttribute('data-colab-thread') === id,
    id,
  );
  await page.waitForTimeout(250);
}

/** The checks for one view and colour scheme. */
async function checkView(page, preview, view, scheme) {
  const tag = `${view}, ${scheme}`;
  if (view !== 'grid') await arrangeStories(page, view);

  // The list: rows of long first messages are cut after two lines.
  if (await preview.locator('[data-colab-thread-row][aria-expanded="true"]').count())
    await preview.locator('[data-colab-thread-row][aria-expanded="true"]').click();
  await preview.locator('[data-colab-thread-filter="all"]').click();
  await page.waitForTimeout(150);
  let geo = await geometry(page);
  const longRows = geo.rows.filter((row) => [USER_LONG.id, URL_THREAD.id, AGENT_ID].includes(row.id));
  check(
    `${tag}: list rows of long first messages are cut after two lines, inside the row and the sidebar, with a short accessible name`,
    longRows.length === 3 &&
      longRows.every(
        (row) =>
          row.lines === 2 &&
          row.labelLength < 300 &&
          row.clipped &&
          row.sideways <= 0 &&
          inside(row.excerpt, row.box) &&
          row.box.right <= geo.sidebar.right + 1,
      ),
    longRows,
  );
  check(
    `${tag}: the sidebar is 360px wide and the page does not scroll`,
    Math.round(geo.sidebar.width) === 360 && !geo.pageScrolls,
    {
      sidebar: geo.sidebar,
      pageScrolls: geo.pageScrolls,
    },
  );

  // Long user and agent threads: messages scroll inside the sidebar; controls stay in view.
  for (const [id, who] of [
    [USER_LONG.id, 'user'],
    [AGENT_ID, 'agent'],
  ]) {
    await openThread(page, preview, id);
    geo = await geometry(page);
    check(
      `${tag}: a long ${who} thread scrolls inside the sidebar, not sideways`,
      geo.pane.scroll > geo.pane.client * 3 && geo.pane.sideways <= 0 && inside(geo.pane.box, geo.sidebar),
      geo.pane,
    );
    check(
      `${tag}: a long ${who} thread opens at the start of its latest message, its author and time in view`,
      inside(geo.latest, geo.pane.box) && geo.latest.top - geo.pane.box.top < 40,
      { latest: geo.latest, pane: geo.pane.box },
    );
    check(
      `${tag}: with a long ${who} thread, Resolve, collapse and the reply box are in view`,
      [geo.resolve, geo.collapse, geo.replyBox, geo.replyButton, geo.replyField.box].every(
        (b) => inside(b, geo.sidebar) && inside(b, geo.view),
      ),
      { resolve: geo.resolve, replyBox: geo.replyBox, sidebar: geo.sidebar },
    );
    check(
      `${tag}: a long ${who} message keeps its line breaks and widens nothing`,
      geo.bodies.length >= 2 &&
        geo.bodies.every((b) => b.paragraphs === 7 && b.whiteSpace === 'pre-wrap' && b.overflow <= 0) &&
        Math.round(geo.sidebar.width) === 360 &&
        geo.sidebarScrollWidth <= 0 &&
        !geo.pageScrolls,
      { bodies: geo.bodies, sidebar: geo.sidebar.width, pageScrolls: geo.pageScrolls },
    );
  }

  // A 500-character URL wraps.
  await openThread(page, preview, URL_THREAD.id);
  geo = await geometry(page);
  check(
    `${tag}: a 500-character URL wraps inside its message and widens neither the sidebar nor the page`,
    geo.bodies.length === 2 &&
      geo.bodies.every(
        (b) =>
          b.overflow <= 0 && b.box.height > 60 && b.box.left >= geo.sidebar.left && b.box.right <= geo.sidebar.right,
      ) &&
      Math.round(geo.sidebar.width) === 360 &&
      geo.sidebarScrollWidth <= 0 &&
      geo.pane.sideways <= 0 &&
      !geo.pageScrolls,
    { bodies: geo.bodies, sidebar: geo.sidebar.width },
  );

  // The reply box with a very long draft (and a URL): grows to a limit, then scrolls.
  const reply = preview.locator('[data-colab-composer="reply"]');
  await writeInto(reply, LONG_TEXT);
  await page.waitForTimeout(150);
  geo = await geometry(page);
  check(
    `${tag}: a long reply draft grows the box to a limit, then scrolls; Reply stays in view and the messages keep room`,
    geo.replyField.scroll > geo.replyField.client + 20 &&
      geo.replyField.box.height < 200 &&
      inside(geo.replyButton, geo.replyBox) &&
      inside(geo.replyBox, geo.sidebar) &&
      inside(geo.replyBox, geo.view) &&
      geo.pane.client > 100 &&
      geo.replyDisabled === false &&
      !geo.pageScrolls,
    { field: geo.replyField, replyBox: geo.replyBox, pane: geo.pane.client },
  );
  await writeInto(reply, LONG_URL);
  await page.waitForTimeout(100);
  geo = await geometry(page);
  check(
    `${tag}: a URL in the reply box wraps; the box keeps its width`,
    Math.abs(geo.replyField.box.width - (geo.replyBox.width - 66)) <= 2 && !geo.pageScrolls,
    { field: geo.replyField.box, replyBox: geo.replyBox },
  );
  await reply.fill('');

  // The new-thread composer with a very long draft (commenting is already on: the sidebar is shown).
  const surface = preview.locator('[data-colab-item="item-a"] [data-colab-comment-surface]');
  await surface.focus();
  await page.keyboard.press('Enter');
  const composer = preview.locator('[data-colab-composer="thread"]');
  await composer.waitFor({ timeout: 5000 });
  const empty = await geometry(page);
  await writeInto(composer, LONG_TEXT);
  await page.waitForTimeout(200);
  geo = await geometry(page);
  check(
    `${tag}: a long new-thread draft grows the box to a limit, then scrolls`,
    geo.composer.scroll > geo.composer.client + 20 && geo.composer.box.height < 220,
    geo.composer,
  );
  check(
    `${tag}: with a long draft, the popover keeps its width and stays in the window; Comment and Cancel are visible`,
    Math.abs(geo.popover.width - empty.popover.width) <= 1 &&
      inside(geo.popover, geo.view) &&
      inside(geo.submit, geo.card) &&
      inside(geo.cancel, geo.card) &&
      inside(geo.submit, geo.view) &&
      geo.submitDisabled === false &&
      !geo.pageScrolls,
    { popover: geo.popover, empty: empty.popover, submit: geo.submit, card: geo.card },
  );
  if (view === 'grid') await page.screenshot({ path: join(OUT, `long-comments-composer-${scheme}.png`) });
  await writeInto(composer, LONG_URL);
  await page.waitForTimeout(100);
  geo = await geometry(page);
  check(
    `${tag}: a URL in the composer wraps; the popover keeps its width`,
    Math.abs(geo.popover.width - empty.popover.width) <= 1 && geo.composer.box.width <= geo.card.width,
    { popover: geo.popover, composer: geo.composer.box },
  );

  // Past the limit: counted, not sent, kept.
  const overLimit = 'y'.repeat(10_050);
  await writeInto(composer, overLimit);
  await page.waitForTimeout(150);
  geo = await geometry(page);
  const before = readCollection().threads.length;
  await composer.press('ControlOrMeta+Enter');
  await preview.locator('[data-colab-submit="thread"]').click({ force: true });
  await page.waitForTimeout(400);
  const kept = await composer.inputValue();
  check(
    `${tag}: past 10,000 characters the composer says by how much, Comment is off, ⌘/Ctrl+Enter and a press on Comment send nothing, the text is kept`,
    geo.threadCount === '50 characters over the 10,000 limit' &&
      geo.submitDisabled === true &&
      readCollection().threads.length === before &&
      kept.length === overLimit.length,
    { count: geo.threadCount, disabled: geo.submitDisabled, kept: kept.length },
  );
  if (view === 'grid') await page.screenshot({ path: join(OUT, `long-comments-over-limit-${scheme}.png`) });
  await writeInto(composer, 'z'.repeat(9_500));
  await page.waitForTimeout(100);
  geo = await geometry(page);
  check(
    `${tag}: near the limit the composer counts characters`,
    geo.threadCount === '9,500 / 10,000' && geo.submitDisabled === false,
    geo.threadCount,
  );
  await preview.locator('[data-colab-cancel="thread"]').click();

  // The reply box past the limit.
  await openThread(page, preview, USER_LONG.id);
  await writeInto(reply, overLimit);
  await page.waitForTimeout(150);
  geo = await geometry(page);
  check(
    `${tag}: past 10,000 characters the reply box says so and Reply is off`,
    geo.replyCount === '50 characters over the 10,000 limit' &&
      geo.replyDisabled === true &&
      inside(geo.replyBox, geo.view),
    { count: geo.replyCount, disabled: geo.replyDisabled },
  );
  if (view === 'grid') await page.screenshot({ path: join(OUT, `long-comments-reply-over-${scheme}.png`) });
  await reply.fill('');
  await openThread(page, preview, AGENT_ID);
  if (view === 'grid') await page.screenshot({ path: join(OUT, `long-comments-thread-${scheme}.png`) });
}

for (const scheme of ['light', 'dark']) {
  const { browser, page, errors } = await launch({ dpr: 1, width: 1280, height: 760, colorScheme: scheme });
  const preview = page.frameLocator('#storybook-preview-iframe');
  try {
    await writeCommentCollection({ items: ITEMS, view: 'grid', threads: readCollection().threads });
    await page.goto(COLLECTION_URL);
    await waitForCollection(page, ITEMS.length);
    await waitForFramesReady(page);
    await preview.locator('[data-colab-comments-toggle]').click();
    await preview.locator('[data-colab-thread-sidebar]').waitFor({ timeout: 5000 });
    for (const view of ['grid', 'rows', 'columns']) await checkView(page, preview, view, scheme);
    // A long message the user sends is saved whole, line breaks included.
    const count = readCollection().threads.find((t) => t.id === USER_LONG.id).replies.length;
    const reply = preview.locator('[data-colab-composer="reply"]');
    await openThread(page, preview, USER_LONG.id);
    await writeInto(reply, LONG_TEXT);
    await preview.locator('[data-colab-submit="reply"]').click();
    let saved;
    for (let i = 0; i < 50 && !saved; i++) {
      saved = readCollection().threads.find((t) => t.id === USER_LONG.id).replies[count];
      if (!saved) await page.waitForTimeout(100);
    }
    check(
      `${scheme}: a ~5,000-character reply is saved whole, with its line breaks`,
      saved?.body === LONG_TEXT,
      saved?.body?.length,
    );
    check(`${scheme}: no page errors`, errors.length === 0, errors.list?.() ?? errors);
  } finally {
    await browser.close();
  }
}
console.log(`  screenshots in ${OUT}`);
done();
