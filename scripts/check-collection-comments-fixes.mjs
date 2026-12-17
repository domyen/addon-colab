// Comment fixes from the V2-6 verification (src/collection-page/comments):
// - a thread an agent starts on an element with a selector only (start_thread writes empty html and
//   text) gets its pin on that element when the selector matches exactly one, and the page fills in
//   the element's html, text, role and name in the file; with several matches the pin is detached
//   and nothing is filled in; the pin says the selector matches several elements (not that the
//   element is gone, which is said only when nothing matches), and the agent tools (list_threads,
//   get_collection over /colab/mcp) report each thread's match: matched, ambiguous with the count, missing;
// - keyboard: in comment mode each story body is a tab stop ("Comment on <story>"); Enter or Space
//   opens the composer for a whole-story thread, which is saved like one made with the pointer;
// - wheel: in comment mode the wheel over a list that scrolls inside the story scrolls that list (on a
//   frozen and on a live frame), so a message below its fold can be commented on; at the end of the
//   list the wheel goes on to the page;
// - a pin whose element is scrolled out of that list sits dimmed on the list's edge (not over the
//   text under the list), attaches when the list brings it back, and jumping to its thread from the
//   sidebar scrolls the list to it;
// - outside comment mode, a pin on a live story lets a press through to the story under it; in
//   comment mode the same pin opens its thread;
// - pressing another element while the new-thread composer has text keeps that text and brings the
//   composer back, focused, with its pin flashing (it used to do nothing);
// - while the new-thread composer is open, the thread sidebar stays usable (nothing is inert; its
//   list takes the pointer, filters and rows work, the wheel scrolls it) and a draft with text is
//   kept, with its pin, when the sidebar is used; pressing its pin brings the composer back;
// - the new-thread composer and the sidebar's reply box are in the UI font, not monospace.
// Run with `pnpm check:browser collection-comments-fixes`.
import {
  COLLECTION_ID,
  COLLECTION_URL,
  savedPaused,
  SB,
  check,
  done,
  launch,
  readCollection,
  waitForCollection,
} from './collection-lib.mjs';
import {
  commentMode,
  elementPinCheck,
  hoverBox,
  pins,
  showItem,
  storyElement,
  waitForFramesReady,
  waitForPinState,
  waitForThreads,
  writeCommentCollection,
} from './comments-lib.mjs';

const TALL = 'checks-comment-targets--tall-list';
const INBOX = 'checks-comment-targets--inner-scroll';
const BUTTON = 'example-button--primary';

/** What start_thread stores for `{ selector }` alone (src/server/mcp/tools.ts, resolveAnchor). */
const bareTarget = (storyId, title, importPath, selector) => ({
  storyId,
  title,
  importPath,
  selector,
  html: '',
  text: '',
});
const thread = (id, anchor) => ({
  id,
  author: 'agent',
  body: `Thread ${id}`,
  status: 'open',
  anchor,
  createdAt: '2026-12-01T10:00:00.000Z',
  replies: [],
});

const ITEMS = [
  { id: 'button', storyId: BUTTON },
  { id: 'tall', storyId: TALL },
  { id: 'inbox', storyId: INBOX },
  { id: 'inbox-live', storyId: INBOX },
];
await writeCommentCollection({
  items: ITEMS,
  view: 'rows',
  threads: [
    thread('thread-unique', {
      type: 'element',
      itemId: 'button',
      target: bareTarget(BUTTON, 'Example/Button', './src/stories/Button.stories.ts', 'button'),
    }),
    thread('thread-several', {
      type: 'element',
      itemId: 'tall',
      target: bareTarget(TALL, 'Checks/Comment targets', './scripts/fixtures/CommentTargets.stories.tsx', 'li button'),
    }),
    thread('thread-inbox', {
      type: 'element',
      itemId: 'inbox',
      target: {
        storyId: INBOX,
        title: 'Checks/Comment targets',
        importPath: './scripts/fixtures/CommentTargets.stories.tsx',
        selector: 'li:nth-of-type(15) > button',
        html: '<button type="button">Reply to message 15</button>',
        text: 'Reply to message 15',
        role: 'button',
        name: 'Reply to message 15',
      },
    }),
    thread('thread-live-pin', {
      type: 'element',
      itemId: 'inbox-live',
      target: {
        storyId: INBOX,
        title: 'Checks/Comment targets',
        importPath: './scripts/fixtures/CommentTargets.stories.tsx',
        selector: 'li:nth-of-type(2) > button',
        html: '<button type="button">Reply to message 2</button>',
        text: 'Reply to message 2',
        role: 'button',
        name: 'Reply to message 2',
      },
    }),
    thread('thread-none', {
      type: 'element',
      itemId: 'tall',
      target: bareTarget(TALL, 'Checks/Comment targets', './scripts/fixtures/CommentTargets.stories.tsx', 'table td'),
    }),
    thread('thread-one-row', {
      type: 'element',
      itemId: 'tall',
      target: bareTarget(
        TALL,
        'Checks/Comment targets',
        './scripts/fixtures/CommentTargets.stories.tsx',
        'li:nth-of-type(2) > button',
      ),
    }),
  ],
});

const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });

/** Calls a tool on the addon's MCP endpoint, as a coding agent would. */
async function mcp(name, args) {
  const response = await fetch(`${SB}/colab/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const body = await response.json();
  if (body.error || body.result?.isError) throw new Error(`${name}: ${JSON.stringify(body.error ?? body.result)}`);
  return JSON.parse(body.result.content.map((part) => part.text ?? '').join('\n'));
}
/** Each thread's `location.match` as list_threads reports it, by thread id. */
async function agentMatches() {
  const { threads } = await mcp('list_threads', { collectionId: COLLECTION_ID });
  return Object.fromEntries(threads.map((entry) => [entry.threadId, entry.location.match]));
}
async function waitForAgentMatch(id, state, timeout = 10000) {
  const started = Date.now();
  let matches = await agentMatches();
  while (matches[id]?.state !== state && Date.now() - started < timeout) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    matches = await agentMatches();
  }
  return matches;
}

const targetOf = (id) => readCollection().threads.find((entry) => entry.id === id)?.anchor.target;
async function waitForFill(id, timeout = 10000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (targetOf(id)?.html) return targetOf(id);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return targetOf(id);
}

try {
  // Before any page has shown the pins, the agent is told they are unchecked.
  const unchecked = await agentMatches();
  check(
    'before a collection page shows the pins, list_threads says each element thread is unchecked',
    unchecked['thread-several']?.state === 'unchecked' && unchecked['thread-unique']?.state === 'unchecked',
    unchecked,
  );

  await savedPaused(page);
  await page.goto(COLLECTION_URL);
  const toggleComments = page.frameLocator('#storybook-preview-iframe').locator('[data-colab-comments-toggle]');
  const enableComments = async () => {
    if (!(await commentMode(page))) await toggleComments.click();
  };
  await enableComments();
  await waitForCollection(page, ITEMS.length);
  await waitForFramesReady(page);

  // ---- Agent threads with a selector only -------------------------------------------------------
  await showItem(page, 'button');
  await waitForPinState(page, 'thread-unique', 'attached').catch(() => undefined);
  const unique = await elementPinCheck(page, 'thread-unique', 'button', { selector: 'button', text: 'Button' });
  check('an agent thread with only a unique selector has its pin on the element', unique.ok, unique);
  const filled = await waitForFill('thread-unique');
  check(
    'the page fills in its html, text, role and name in the file (selector kept)',
    filled?.selector === 'button' &&
      filled.html.startsWith('<button') &&
      filled.text === 'Button' &&
      filled.role === 'button' &&
      filled.name === 'Button',
    filled,
  );

  await showItem(page, 'tall');
  await waitForPinState(page, 'thread-one-row', 'attached').catch(() => undefined);
  const row = await elementPinCheck(page, 'thread-one-row', 'tall', { selector: 'button', text: 'Open item 2' });
  check('a positional selector matching one element attaches there too', row.ok, row);
  const rowFilled = await waitForFill('thread-one-row');
  check(
    'and records its text and name, so it is matched strictly from now on',
    rowFilled?.text === 'Open item 2' && rowFilled.lookAlikes === undefined && rowFilled.name === 'Open item 2',
    rowFilled,
  );
  const [several] = await pins(page, 'thread-several');
  check(
    'a selector matching several elements is never attached to one of them',
    several?.state === 'detached',
    several,
  );
  await page.waitForTimeout(500);
  check('and nothing is filled in for it', targetOf('thread-several')?.html === '', targetOf('thread-several'));
  check(
    'its pin says the selector matches several elements, not that its element is gone',
    /its selector matches 30 elements/.test(several?.label ?? '') && !/gone/.test(several?.label ?? ''),
    several,
  );
  const [none] = await pins(page, 'thread-none');
  check(
    'a selector matching nothing is detached and says its element is gone',
    none?.state === 'detached' && /its element is gone/.test(none.label ?? ''),
    none,
  );
  const reported = await waitForAgentMatch('thread-none', 'missing');
  check(
    'list_threads tells the agent: ambiguous with the count, missing, matched',
    reported['thread-several']?.state === 'ambiguous' &&
      reported['thread-several'].matches === 30 &&
      reported['thread-none']?.state === 'missing' &&
      reported['thread-unique']?.state === 'matched' &&
      reported['thread-one-row']?.state === 'matched',
    reported,
  );
  const details = await mcp('get_collection', { collectionId: COLLECTION_ID });
  const inDetails = details.threads.find((entry) => entry.threadId === 'thread-several')?.location.match;
  check('get_collection reports the same', inDetails?.state === 'ambiguous' && inDetails.matches === 30, inDetails);
  const { tools } = await (
    await fetch(`${SB}/colab/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
  )
    .json()
    .then((body) => body.result);
  const startThread = tools.find((tool) => tool.name === 'start_thread');
  check(
    'start_thread tells the agent to check location.match and re-anchor with a more specific selector',
    /location\.match/.test(startThread?.description ?? '') &&
      /more specific selector/.test(startThread?.description ?? ''),
    startThread?.description,
  );

  await page.reload();
  await enableComments();
  await waitForCollection(page, ITEMS.length);
  await waitForFramesReady(page);
  await showItem(page, 'button');
  await waitForPinState(page, 'thread-unique', 'attached').catch(() => undefined);
  const again = await elementPinCheck(page, 'thread-unique', 'button', { selector: 'button', text: 'Button' });
  check('after a reload, the filled-in thread is still on its element', again.ok, again);

  // ---- Keyboard: a whole-story thread without the pointer ------------------------------------------
  const preview = page.frameLocator('#storybook-preview-iframe');
  const active = () =>
    page.evaluate(() => {
      const element = document.querySelector('#storybook-preview-iframe')?.contentDocument?.activeElement;
      return {
        surface: element?.getAttribute('data-colab-comment-surface') ?? null,
        label: element?.getAttribute('aria-label') ?? null,
        visible: element?.matches(':focus-visible') ?? false,
      };
    });
  await enableComments();
  await page.waitForFunction(() =>
    document.querySelector('#storybook-preview-iframe')?.contentDocument?.querySelector('[data-colab-comment-surface]'),
  );
  const surfaces = await page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const ready = doc.querySelectorAll('[data-story-frame][data-story-frame-status="ready"]').length;
    return { ready, surfaces: doc.querySelectorAll('[data-colab-comment-surface]').length };
  });
  check(
    'in comment mode every loaded story body is a tab stop',
    surfaces.ready >= 2 && surfaces.surfaces === surfaces.ready,
    surfaces,
  );
  let reached = null;
  for (let step = 0; step < 40 && !reached; step += 1) {
    await page.keyboard.press('Tab');
    const now = await active();
    if (now.surface === 'button') reached = now;
  }
  check(
    'Tab reaches the story body, labelled "Comment on <story>", with a focus ring',
    /^Comment on .*Primary$/.test(reached?.label ?? '') && reached.visible,
    reached,
  );
  const before = readCollection().threads.length;
  await page.keyboard.press('Enter');
  const composer = preview.locator('[data-colab-composer="thread"]');
  await composer.waitFor({ timeout: 5000 });
  const focused = await page.evaluate(
    () =>
      document
        .querySelector('#storybook-preview-iframe')
        ?.contentDocument?.activeElement?.getAttribute('data-colab-composer') ?? null,
  );
  check('Enter opens the composer with the cursor in it', focused === 'thread', focused);
  await page.keyboard.type('Whole story, from the keyboard');
  await page.keyboard.press('Meta+Enter');
  const threads = await waitForThreads(before + 1).catch(() => readCollection().threads);
  const made = threads[threads.length - 1];
  check(
    'it saves a thread on the story as a whole',
    threads.length === before + 1 &&
      made.anchor.type === 'story' &&
      made.anchor.itemId === 'button' &&
      made.anchor.x === undefined &&
      made.body === 'Whole story, from the keyboard',
    made,
  );
  // The file write precedes the channel acknowledgement. The editor owns
  // focus through confirmation, then the next keyboard pick can begin.
  await composer.waitFor({ state: 'detached', timeout: 5000 });
  await preview.locator('[data-colab-comment-surface="tall"]').focus();
  await page.keyboard.press(' ');
  await composer.waitFor({ timeout: 5000 });
  const spaceLabel = await preview.locator('[data-colab-draft] > span').first().textContent();
  check('Space starts one too, on that story', /Tall List$/.test(spaceLabel ?? ''), spaceLabel);
  await preview.locator('[data-colab-cancel="thread"]').click();
  await preview.locator('[data-colab-draft]').waitFor({ state: 'detached', timeout: 5000 });

  // ---- Wheel over a list that scrolls inside the story ---------------------------------------------
  const listState = (itemId) =>
    page.evaluate((itemId) => {
      const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
      const story = doc.querySelector(`[data-colab-item="${itemId}"] iframe`).contentWindow;
      return {
        list: story.document.querySelector('[data-testid="inbox-list"]').scrollTop,
        story: story.scrollY,
        // How far the canvas has panned down (its surface moves up).
        page: -Number(
          /translate\([-\d.]+px, ([-\d.]+)px\)/.exec(
            doc.querySelector('[data-colab-canvas]').firstElementChild.style.transform,
          )?.[1] ?? 0,
        ),
      };
    }, itemId);
  const setList = (itemId, top) =>
    page.evaluate(
      ([itemId, top]) => {
        const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
        doc
          .querySelector(`[data-colab-item="${itemId}"] iframe`)
          .contentDocument.querySelector('[data-testid="inbox-list"]').scrollTop = top;
      },
      [itemId, top],
    );

  async function wheelCheck(itemId, kind) {
    await showItem(page, itemId);
    await setList(itemId, 0);
    const list = await storyElement(page, itemId, { selector: '[data-testid="inbox-list"]' });
    await page.mouse.move(list.element.x, list.element.y);
    const before = await listState(itemId);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(300);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(300);
    const after = await listState(itemId);
    check(
      `${kind} frame: the wheel over the list scrolls the list, not the page`,
      after.list > before.list + 100 && after.page === before.page && after.story === before.story,
      { before, after },
    );
    const target = await storyElement(page, itemId, { selector: 'button', text: 'Reply to message 9' });
    const inView =
      target?.element && target.element.top >= list.element.top && target.element.bottom <= list.element.bottom + 1;
    check(`${kind} frame: a message that was below the list's fold is now in view`, !!inView, { target, list });
    await page.mouse.move(target.element.x, target.element.y);
    await page.waitForTimeout(250);
    const hover = await hoverBox(page);
    check(`${kind} frame: it is highlighted under the pointer`, /Reply to message 9/.test(hover?.label ?? ''), hover);
    await page.mouse.click(target.element.x, target.element.y);
    await composer.waitFor({ timeout: 5000 });
    const label = await preview.locator('[data-colab-draft] > span').first().textContent();
    check(`${kind} frame: and pressing it starts a thread on it`, /Reply to message 9/.test(label ?? ''), label);
    await preview.locator('[data-colab-cancel="thread"]').click();
    await preview.locator('[data-colab-draft]').waitFor({ state: 'detached', timeout: 5000 });
  }

  await wheelCheck('inbox', 'frozen');

  // At the end of the list the wheel goes on to the page.
  await setList('inbox', 10000);
  const list = await storyElement(page, 'inbox', { selector: '[data-testid="inbox-list"]' });
  await page.mouse.move(list.element.x, list.element.y);
  const atEnd = await listState('inbox');
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(400);
  const chained = await listState('inbox');
  check('at the end of the list, the wheel pans the canvas', chained.page > atEnd.page, { atEnd, chained });

  await preview.locator('[data-colab-item="inbox-live"] [data-story-frame-live-toggle]').click();
  await page.waitForFunction(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const frame = doc.querySelector('[data-colab-item="inbox-live"] [data-story-frame]');
    return frame.hasAttribute('data-story-frame-live') && frame.getAttribute('data-story-frame-status') === 'ready';
  });
  await page.waitForTimeout(500);
  await wheelCheck('inbox-live', 'live');

  // ---- A pin whose element is scrolled out of a box inside the story ------------------------------
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await enableComments();
  await showItem(page, 'inbox');
  // The pin starts hidden above the list. First observe it attached so waiting
  // for hidden below cannot accidentally read the previous scroll position.
  await setList('inbox', 480);
  await waitForPinState(page, 'thread-inbox', 'attached');
  await setList('inbox', 0);
  await waitForPinState(page, 'thread-inbox', 'hidden').catch(() => undefined);
  const inboxList = await storyElement(page, 'inbox', { selector: '[data-testid="inbox-list"]' });
  const footer = await storyElement(page, 'inbox', { selector: '#storybook-root p' });
  const [hiddenPin] = await pins(page, 'thread-inbox');
  check(
    'its element below the list fold: the pin is hidden (dimmed) on the list’s bottom edge, not over the text below',
    hiddenPin?.state === 'hidden' &&
      Math.abs(hiddenPin.bottom - inboxList.element.bottom) <= 2 &&
      hiddenPin.bottom <= footer.element.top,
    { hiddenPin, list: inboxList.element, footer: footer.element },
  );
  // Messages are 40px tall: at 480 the list shows messages 13 to 16.
  await setList('inbox', 480);
  await waitForPinState(page, 'thread-inbox', 'attached').catch(() => undefined);
  const shownAgain = await elementPinCheck(page, 'thread-inbox', 'inbox', {
    selector: 'button',
    text: 'Reply to message 15',
  });
  check('scrolled back into the list, the pin is on its element again', shownAgain.ok, shownAgain);
  await setList('inbox', 10000);
  await waitForPinState(page, 'thread-inbox', 'hidden').catch(() => undefined);
  const [above] = await pins(page, 'thread-inbox');
  check(
    'scrolled past it, the pin is hidden on the list’s top edge',
    above?.state === 'hidden' && Math.abs(above.bottom - inboxList.element.top) <= 2,
    { above, list: inboxList.element },
  );
  await setList('inbox', 0);
  await waitForPinState(page, 'thread-inbox', 'hidden').catch(() => undefined);
  // The sidebar is shown only while commenting.
  if (!(await commentMode(page))) await preview.locator('[data-colab-comments-toggle]').click();
  await preview.locator('[data-colab-thread-row="thread-inbox"]').click();
  await waitForPinState(page, 'thread-inbox', 'attached').catch(() => undefined);
  // Wait for the animated camera move before reading the pin and its story separately.
  const inboxPin = await preview.locator('[data-colab-pin="thread-inbox"]').elementHandle();
  await inboxPin.waitForElementState('stable', { timeout: 5000 });
  const jumped = await elementPinCheck(page, 'thread-inbox', 'inbox', {
    selector: 'button',
    text: 'Reply to message 15',
  });
  check(
    'jumping to the thread from the sidebar scrolls the list to its element',
    jumped.ok && (await listState('inbox')).list > 0,
    jumped,
  );

  // ---- The same coordinates belong to the Live story with Comments off -------------------------------
  await enableComments();
  await showItem(page, 'inbox-live');
  await setList('inbox-live', 0);
  await waitForPinState(page, 'thread-live-pin', 'attached').catch(() => undefined);
  await page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const story = doc.querySelector('[data-colab-item="inbox-live"] iframe').contentWindow;
    story.__colabClicks = [];
    story.document.addEventListener('click', (event) => story.__colabClicks.push(event.target.tagName), true);
  });
  const [livePin] = await pins(page, 'thread-live-pin');
  await toggleComments.click();
  const hiddenBefore = (await preview.locator('[data-colab-pin="thread-live-pin"]').count()) === 0;
  await page.mouse.click((livePin.left + livePin.right) / 2, (livePin.top + livePin.bottom) / 2);
  await page.waitForTimeout(300);
  const clicks = await page.evaluate(
    () =>
      document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelector('[data-colab-item="inbox-live"] iframe').contentWindow.__colabClicks,
  );
  const hiddenAfter = (await preview.locator('[data-colab-pin="thread-live-pin"]').count()) === 0;
  check(
    'outside comment mode, a press where a pin would be reaches the Live story',
    clicks.length === 1 && hiddenBefore && hiddenAfter,
    { clicks, hiddenBefore, hiddenAfter },
  );
  await preview.locator('[data-colab-comments-toggle]').click();
  await page.waitForTimeout(200);
  await page.mouse.click((livePin.left + livePin.right) / 2, (livePin.top + livePin.bottom) / 2);
  await page.waitForTimeout(300);
  check(
    'in comment mode, the same pin opens its thread',
    (await preview.locator('[data-colab-pin="thread-live-pin"]').getAttribute('aria-pressed')) === 'true',
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // ---- A press elsewhere while the draft has text ------------------------------------------------------
  if (!(await commentMode(page))) await preview.locator('[data-colab-comments-toggle]').click();
  await showItem(page, 'button');
  const primary = await storyElement(page, 'button', { selector: 'button', text: 'Button' });
  await page.mouse.move(primary.element.x, primary.element.y);
  await page.mouse.click(primary.element.x, primary.element.y);
  await composer.waitFor({ timeout: 5000 });
  const firstLabel = await preview.locator('[data-colab-draft] > span').first().textContent();
  await composer.fill('Half a thought');
  const threadsBefore = readCollection().threads.length;
  // Something else takes focus, then another story element is pressed.
  await page.evaluate(() => document.querySelector('#storybook-preview-iframe').contentDocument.activeElement?.blur());
  await showItem(page, 'tall');
  const other = await storyElement(page, 'tall', { selector: 'button', text: 'Open item 1' });
  await page.mouse.move(other.element.x, other.element.y);
  await page.mouse.click(other.element.x, other.element.y);
  await page.waitForTimeout(400);
  const nudged = await page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const box = doc.querySelector('[data-colab-composer="thread"]');
    return {
      label: doc.querySelector('[data-colab-draft] > span')?.textContent ?? null,
      text: box?.value ?? null,
      focused: doc.activeElement === box,
      flashing: doc.querySelector('[data-colab-draft-pin]')?.hasAttribute('data-flash') ?? false,
      pin: !!doc.querySelector('[data-colab-draft-pin]'),
    };
  });
  check(
    'pressing another element keeps the draft and its text, and says so: composer focused, pin flashing',
    nudged.label === firstLabel && nudged.text === 'Half a thought' && nudged.focused && nudged.flashing,
    { firstLabel, nudged },
  );
  check('no thread was started or saved by that press', readCollection().threads.length === threadsBefore);
  await preview.locator('[data-colab-cancel="thread"]').click();
  await preview.locator('[data-colab-draft]').waitFor({ state: 'detached', timeout: 5000 });
  // The nudge scrolled the draft's pin back into view: find the other element again.
  await showItem(page, 'tall');
  const otherAgain = await storyElement(page, 'tall', { selector: 'button', text: 'Open item 1' });
  await page.mouse.move(otherAgain.element.x, otherAgain.element.y);
  await page.mouse.click(otherAgain.element.x, otherAgain.element.y);
  await composer.waitFor({ timeout: 5000 });
  const afterCancel = await preview.locator('[data-colab-draft] > span').first().textContent();
  check(
    'once it is cancelled, the press starts a thread on the other element',
    /Open item 1/.test(afterCancel ?? ''),
    afterCancel,
  );
  // ---- The sidebar while the composer is open ---------------------------------------------------------
  await composer.fill('Keep me');
  const sidebarState = () =>
    page.evaluate(() => {
      const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
      const list = doc.querySelector('[data-colab-thread-list]');
      const r = list.getBoundingClientRect();
      const hit = doc.elementFromPoint(r.left + r.width / 2, r.top + Math.min(20, r.height / 2));
      const filter = (name) => doc.querySelector(`[data-colab-thread-filter="${name}"]`);
      return {
        inert: [...doc.querySelectorAll('[inert]:not(iframe[data-story-frame-iframe])')].map(
          (element) => element.tagName,
        ),
        previewInputBlocked: [...doc.querySelectorAll('iframe[data-story-frame-iframe]')].every(
          (iframe) => iframe.inert && iframe.tabIndex < 0,
        ),
        hidden: !!doc.querySelector('[data-colab-thread-sidebar]')?.closest('[aria-hidden="true"]'),
        listTakesPointer: !!hit && list.contains(hit),
        allPressed:
          filter('all')?.getAttribute('aria-pressed') === 'true' ||
          filter('all')?.getAttribute('aria-checked') === 'true',
        view: doc.querySelector('[data-colab-thread-sidebar]')?.getAttribute('data-colab-thread-sidebar-view'),
        composer: doc.querySelector('[data-colab-composer="thread"]')?.value ?? null,
        draftPin: !!doc.querySelector('[data-colab-draft-pin]'),
      };
    });
  const whileOpen = await sidebarState();
  check(
    'only the stories yield input to Comments; the open composer and sidebar still take the pointer',
    whileOpen.composer === 'Keep me' &&
      whileOpen.inert.length === 0 &&
      whileOpen.previewInputBlocked &&
      !whileOpen.hidden &&
      whileOpen.listTakesPointer,
    whileOpen,
  );
  await preview.locator('[data-colab-thread-filter="all"]').click({ timeout: 3000 });
  await page.waitForTimeout(200);
  const filtered = await sidebarState();
  check(
    'a filter in the sidebar works with one click, and the draft with text is kept, with its pin',
    filtered.allPressed && filtered.draftPin && readCollection().threads.length === threadsBefore,
    filtered,
  );
  // The wheel over the sidebar's list scrolls it (with room to scroll), not the page or the story.
  const wheel = await page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const list = doc.querySelector('[data-colab-thread-list]');
    const r = list.getBoundingClientRect();
    const outer = document.querySelector('#storybook-preview-iframe').getBoundingClientRect();
    const zoom = outer.width / document.querySelector('#storybook-preview-iframe').offsetWidth;
    // Room to scroll, whatever the number of threads: a spacer at the end of the list.
    const spacer = doc.createElement('div');
    spacer.setAttribute('data-check-spacer', '');
    spacer.style.height = '2000px';
    list.append(spacer);
    list.scrollTop = 0;
    return { x: outer.left + (r.left + r.width / 2) * zoom, y: outer.top + (r.top + r.height / 2) * zoom };
  });
  await page.mouse.move(wheel.x, wheel.y);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(300);
  const scrolled = await page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const list = doc.querySelector('[data-colab-thread-list]');
    const top = list.scrollTop;
    doc.querySelector('[data-check-spacer]')?.remove();
    list.scrollTop = 0;
    return top;
  });
  check('the wheel over the sidebar list scrolls it while a draft is open', scrolled > 0, { scrolled });
  await preview.locator('[data-colab-thread-row="thread-unique"]').click({ timeout: 3000 });
  await page.waitForTimeout(300);
  const opened = await sidebarState();
  check(
    'a row in the sidebar opens its thread with one click, and the draft is still there',
    opened.view === 'list' &&
      (await preview.locator('[data-colab-thread="thread-unique"]').count()) === 1 &&
      opened.draftPin &&
      readCollection().threads.length === threadsBefore,
    opened,
  );
  await preview.locator('[data-colab-thread-row][aria-expanded="true"]').click();
  await preview.locator('[data-colab-draft-pin]').click();
  await composer.waitFor({ timeout: 5000 });
  check(
    'pressing the draft pin brings the composer back with the text',
    (await composer.inputValue()) === 'Keep me',
    await composer.inputValue(),
  );
  await composer.press('Escape');
  await preview.locator('[data-colab-draft]').waitFor({ state: 'detached', timeout: 5000 });
  const afterEscape = await sidebarState();
  check(
    'Escape closes the composer and keeps the draft with text (its pin stays)',
    afterEscape.draftPin && afterEscape.composer === null,
    afterEscape,
  );
  await preview.locator('[data-colab-draft-pin]').click();
  await composer.waitFor({ timeout: 5000 });

  // ---- Fonts: the text boxes use the UI font ----------------------------------------------------------
  const fonts = await page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const font = (selector) => {
      const element = doc.querySelector(selector);
      return element ? doc.defaultView.getComputedStyle(element).fontFamily : null;
    };
    return {
      composer: font('[data-colab-composer="thread"]'),
      label: font('[data-colab-draft] > span'),
    };
  });
  await preview.locator('[data-colab-cancel="thread"]').click();
  await preview.locator('[data-colab-thread-row="thread-unique"]').click();
  await preview.locator('[data-colab-composer="reply"]').waitFor({ timeout: 5000 });
  fonts.reply = await page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    return doc.defaultView.getComputedStyle(doc.querySelector('[data-colab-composer="reply"]')).fontFamily;
  });
  check(
    'the composer and the reply box use the UI font, not monospace',
    !!fonts.composer && fonts.composer === fonts.label && fonts.reply === fonts.label && !/mono/i.test(fonts.composer),
    fonts,
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  check('no page errors', errors.length === 0, errors.list?.() ?? errors);
} finally {
  await browser.close();
}
done();
