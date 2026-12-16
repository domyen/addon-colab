// Comments on elements inside story frames (src/collection-page/comments), in every arrangement:
// - comment mode from the toolbar and with C, left with Escape;
// - Grid (frozen frames, full size on the canvas, at different viewports): the highlight sits on the element
//   under the pointer, a press opens the composer, and the thread saved has the 0.1.0 target (story
//   id, title, story file, selector, HTML, text, role, name); its pin stays where pressed;
// - a tall story is drawn at its full height on the canvas: it never scrolls inside its frame;
// - a press on a story's empty area starts a thread on the whole story, pinned where it was pressed;
// - every pin stays on its element after arranging as Rows and Columns (stories moved, a custom
//   width), and after resizing the window;
// - a live frame: comment mode takes the press (the story does not react); a look-alike "Delete"
//   (Row C of four) is told apart by its row; outside comment mode the story is used as usual, and
//   its pin follows Row C's button as rows are removed, detaches when Row C is filtered out and
//   attaches again when it comes back;
// - a pin opens its thread in the sidebar (message, a reply saved to the file); Escape closes it;
// - the frame header shows each story's open thread count;
// - after a reload every pin is back on its element;
// - light screenshots (hover, open thread) and a dark one with the composer open.
// Run with `pnpm check:browser collection-comments`.
import { join } from 'node:path';

import { COLLECTION_URL, check, done, launch, readCollection, waitForCollection } from './collection-lib.mjs';
import {
  commentMode,
  elementPinCheck,
  expectedPin,
  hoverBox,
  pinAt,
  pins,
  sameBox,
  showItem,
  startThread,
  storyElement,
  arrangeStories,
  waitForFramesReady,
  waitForPinState,
  writeCommentCollection,
} from './comments-lib.mjs';

const OUT = process.env.OUT ?? '.';
const ITEMS = [
  { id: 'item-0', storyId: 'example-button--primary', viewport: { name: 'mobile1' } },
  { id: 'item-1', storyId: 'checks-comment-targets--tall-list' },
  { id: 'item-2', storyId: 'checks-comment-targets--right-edge', viewport: { width: 700 } },
  { id: 'item-3', storyId: 'checks-look-alikes--keyed-rows' },
  { id: 'item-4', storyId: 'example-header--logged-in', viewport: { name: 'tablet' } },
];
const BUTTON = { selector: '#storybook-root button', text: 'Button' };
const ITEM_20 = { selector: 'button', text: 'Open item 20' };
const RIGHT_EDGE = { selector: 'button', text: 'Right edge' };
const LOG_OUT = { selector: 'button', text: 'Log out' };
const rowDelete = (row) => ({ selector: `li:has(> span) button`, text: 'Delete', row });

await writeCommentCollection({ items: ITEMS, view: 'grid' });
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
const preview = page.frameLocator('#storybook-preview-iframe');

/** The "Delete" button next to a row's label, in the keyed rows story. */
const deleteOf = (row) =>
  page.evaluate((row) => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const story = doc.querySelector('[data-colab-item="item-3"] iframe').contentDocument;
    const li = [...story.querySelectorAll('li')].find((el) => el.querySelector('span')?.textContent === `Row ${row}`);
    const button = li?.querySelector('button');
    if (!button) return null;
    story.querySelectorAll('[data-check-target]').forEach((el) => el.removeAttribute('data-check-target'));
    button.setAttribute('data-check-target', '');
    return true;
  }, row);
const MARKED = { selector: '[data-check-target]' };

/** Every thread's pin is where it belongs: element pins on their element, story pins where pressed. */
async function allPinsInPlace(label, threads) {
  for (const { id, item, find, storyPoint } of threads) {
    await showItem(page, item);
    if (find) {
      if (find.row) await deleteOf(find.row);
      const result = await elementPinCheck(page, id, item, find.row ? MARKED : find);
      check(`${label}: the pin of ${find.text ?? find.selector} tracks the picked point`, result.ok, result);
    } else {
      const [pin] = await pins(page, id);
      const geo = await storyElement(page, item);
      const point = {
        x: geo.frame.left + (storyPoint.x - geo.frame.scrollX) * geo.frame.scale,
        y: geo.frame.top + (storyPoint.y - geo.frame.scrollY) * geo.frame.scale,
      };
      const expected = expectedPin(point, geo.body, geo.frame.scale);
      check(`${label}: the whole-story pin is where the story was pressed`, pinAt(pin, expected), { pin, expected });
    }
  }
}

try {
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, ITEMS.length);
  await waitForFramesReady(page);

  // ---- Comment mode on and off -------------------------------------------------------------
  await preview.locator('[data-colab-collection-count]').click();
  await page.keyboard.press('c');
  check('C turns comment mode on', await commentMode(page));
  await page.keyboard.press('Escape');
  check('Escape leaves comment mode', !(await commentMode(page)));
  await preview.locator('[data-colab-comments-toggle]').click();
  check('the toolbar button turns comment mode on', await commentMode(page));
  check(
    'the toolbar button says it is on',
    (await preview.locator('[data-colab-comments-toggle]').getAttribute('aria-checked')) === 'true',
  );

  // ---- Grid: frozen, at a phone viewport, at the canvas zoom ----------------------------------
  const canvasZoom = () =>
    page.evaluate(() =>
      Number(
        document
          .querySelector('#storybook-preview-iframe')
          .contentDocument.querySelector('[data-colab-zoom-level]')
          .getAttribute('data-colab-zoom-level'),
      ),
    );
  const button = await storyElement(page, 'item-0', BUTTON);
  check(
    'grid draws the phone-sized story at full size, at the canvas zoom (no scaled card)',
    Math.abs(button.frame.scale - (await canvasZoom())) < 0.01,
    { frame: button.frame, zoom: await canvasZoom() },
  );
  await page.mouse.move(button.element.x, button.element.y);
  await page.waitForTimeout(150);
  const hover = await hoverBox(page);
  check(
    'the highlight is on the element under the pointer (inside the scaled iframe)',
    sameBox(hover, button.element) && hover.kind === 'element',
    { hover, element: button.element },
  );
  check('the highlight names the element', hover?.label === 'button “Button”', hover?.label);

  const t1 = await startThread(page, button.element, 'Grid: the primary button');
  const target = t1.thread.anchor.target;
  check('the composer says what the thread is about', t1.label === 'button “Button” in Button / Primary', t1.label);
  check(
    'the thread has the full element target',
    t1.thread.anchor.type === 'element' &&
      t1.thread.anchor.itemId === 'item-0' &&
      target.storyId === 'example-button--primary' &&
      target.title === 'Example/Button' &&
      target.importPath === './src/stories/Button.stories.ts' &&
      target.selector === 'button.storybook-button--primary' &&
      target.html.startsWith('<button') &&
      target.text === 'Button' &&
      target.role === 'button' &&
      target.name === 'Button',
    t1.thread.anchor,
  );
  const t1Pin = await elementPinCheck(page, t1.thread.id, 'item-0', BUTTON);
  check('its pin is on the button', t1Pin.ok, t1Pin);

  // ---- A tall story: drawn at its full height, it never scrolls inside its frame ----------------
  const tall = await storyElement(page, 'item-1', ITEM_20);
  check(
    'a tall story is drawn at its full height on the canvas (item 20 is inside its frame, unscrolled)',
    !!tall?.element && tall.frame.scrollY === 0 && tall.element.bottom <= tall.body.bottom + 0.5,
    tall,
  );

  // ---- The whole story ------------------------------------------------------------------------
  const edge = await storyElement(page, 'item-2');
  // The story is drawn at its own height: its empty area is the padding around its content.
  const press = {
    x: (edge.body.left + edge.body.right) / 2,
    y: edge.body.top + 6 * edge.frame.scale,
  };
  await page.mouse.move(press.x, press.y);
  await page.waitForTimeout(150);
  check('the empty area highlights the whole story', (await hoverBox(page))?.kind === 'story');
  const t3 = await startThread(page, press, 'Grid: the whole story');
  const storyPoint = { x: t3.thread.anchor.x, y: t3.thread.anchor.y };
  check(
    'a press on the empty area starts a thread on the whole story, with where it was pressed',
    t3.thread.anchor.type === 'story' &&
      t3.thread.anchor.storyId === 'checks-comment-targets--right-edge' &&
      Math.abs(edge.frame.left + storyPoint.x * edge.frame.scale - press.x) <= 1.5 &&
      Math.abs(edge.frame.top + storyPoint.y * edge.frame.scale - press.y) <= 1.5,
    { anchor: t3.thread.anchor, press, frame: edge.frame },
  );

  // A header at a tablet viewport.
  const logout = await storyElement(page, 'item-4', LOG_OUT);
  const t4 = await startThread(page, logout.element, 'Grid: log out, tablet');
  check('the thread is on Log out', t4.thread.anchor.target?.name === 'Log out', t4.thread.anchor);

  const threads = [
    { id: t1.thread.id, item: 'item-0', find: BUTTON },
    { id: t3.thread.id, item: 'item-2', storyPoint },
    { id: t4.thread.id, item: 'item-4', find: LOG_OUT },
  ];
  await allPinsInPlace('grid', threads);

  const counts = await page.evaluate(() =>
    Object.fromEntries(
      [
        ...document.querySelector('#storybook-preview-iframe').contentDocument.querySelectorAll('[data-colab-item]'),
      ].map((item) => [
        item.getAttribute('data-colab-item'),
        item.querySelector('[data-colab-thread-count]')?.getAttribute('data-colab-thread-count') ?? '0',
      ]),
    ),
  );
  check(
    'each frame header shows its open thread count',
    JSON.stringify(counts) ===
      JSON.stringify({ 'item-0': '1', 'item-1': '0', 'item-2': '1', 'item-3': '0', 'item-4': '1' }),
    counts,
  );

  // ---- Rows and Columns ------------------------------------------------------------------------
  await arrangeStories(page, 'rows');
  await waitForFramesReady(page);
  check('comment mode stays on when the stories are arranged', await commentMode(page));
  await allPinsInPlace('rows', threads);
  await showItem(page, 'item-2');
  const edgeRows = await storyElement(page, 'item-2', RIGHT_EDGE);
  check(
    'rows: the custom-width story is drawn at full size, at the canvas zoom',
    Math.abs(edgeRows.frame.scale - (await canvasZoom())) < 0.01,
    edgeRows,
  );
  const t5 = await startThread(page, edgeRows.element, 'Rows: the right edge button at 700px');
  check('rows: the thread is on the right-edge button', t5.thread.anchor.target?.name === 'Right edge');
  threads.push({ id: t5.thread.id, item: 'item-2', find: RIGHT_EDGE });

  await arrangeStories(page, 'columns');
  await waitForFramesReady(page);
  await allPinsInPlace('columns', threads);

  await page.setViewportSize({ width: 1200, height: 820 });
  await page.waitForTimeout(600);
  await arrangeStories(page, 'grid');
  await waitForFramesReady(page);
  await allPinsInPlace('grid in a narrower window', threads);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(600);
  await arrangeStories(page, 'columns');
  await waitForFramesReady(page);

  // ---- A live frame and look-alikes ----------------------------------------------------------
  await showItem(page, 'item-3');
  await preview.locator('[data-colab-item="item-3"] [data-story-frame-live-toggle]').click();
  await page.waitForFunction(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const frame = doc.querySelector('[data-colab-item="item-3"] [data-story-frame]');
    return frame.hasAttribute('data-story-frame-live') && frame.getAttribute('data-story-frame-status') === 'ready';
  });
  await page.waitForTimeout(500);
  const rowCount = () =>
    page.evaluate(
      () =>
        document
          .querySelector('#storybook-preview-iframe')
          .contentDocument.querySelector('[data-colab-item="item-3"] iframe')
          .contentDocument.querySelectorAll('ul.rows > li').length,
    );
  const removeB = await storyElement(page, 'item-3', { selector: '[data-action="remove-b"]' });
  await page.mouse.click(removeB.element.x, removeB.element.y);
  await preview.locator('[data-colab-draft]').waitFor({ timeout: 5000 });
  check('comment mode takes the press on a live story: the story does not react', (await rowCount()) === 4);
  check(
    '…and the composer opens for the button pressed',
    (await preview.locator('[data-colab-draft] > span').first().textContent())?.startsWith('button “remove-b”'),
  );
  await preview.locator('[data-colab-cancel="thread"]').click();
  await preview.locator('[data-colab-draft]').waitFor({ state: 'detached' });

  await deleteOf('C');
  const rowC = await storyElement(page, 'item-3', MARKED);
  const t6 = await startThread(page, rowC.element, 'Columns, live: delete row C');
  check(
    'the look-alike Delete is told apart by its row',
    t6.thread.anchor.target?.name === 'Delete' &&
      /^Row C\b/.test(t6.thread.anchor.target.context ?? '') &&
      t6.thread.anchor.target.lookAlikes === 4,
    t6.thread.anchor.target,
  );
  threads.push({ id: t6.thread.id, item: 'item-3', find: rowDelete('C') });
  await allPinsInPlace('columns, live', threads);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  if (await commentMode(page)) await preview.locator('[data-colab-comments-toggle]').click();
  check('comment mode is off', !(await commentMode(page)));
  const action = async (name) => {
    const geo = await storyElement(page, 'item-3', { selector: `[data-action="${name}"]` });
    await page.mouse.click(geo.element.x, geo.element.y);
    await page.waitForTimeout(400);
  };
  await action('remove-b');
  check('outside comment mode the live story is used as usual', (await rowCount()) === 3);
  await page.keyboard.press('c');
  check('C in a live story that has focus turns comment mode on', await commentMode(page));
  await page.keyboard.press('Escape');
  check('…and Escape there leaves it', !(await commentMode(page)));
  await deleteOf('C');
  const rowCMoved = await elementPinCheck(page, t6.thread.id, 'item-3', MARKED);
  check('the pin follows Row C’s Delete when the row above is removed', rowCMoved.ok, rowCMoved);
  await action('only-d');
  await waitForPinState(page, t6.thread.id, 'detached').catch(() => undefined);
  const detached = (await pins(page, t6.thread.id))[0];
  const { frame, body } = await storyElement(page, 'item-3');
  const pointC = t6.thread.anchor.point;
  const fallback = {
    tipX: frame.left + (pointC.x - frame.scrollX) * frame.scale,
    // When filtering shortens the story below the picked point, keep it at the nearest edge.
    tipY: Math.min(body.bottom, frame.top + (pointC.y - frame.scrollY) * frame.scale),
  };
  check(
    'filtered to Row D, the detached pin stays at its original story point',
    detached?.state === 'detached' && pinAt(detached, fallback),
    { detached, fallback },
  );
  check('a detached pin says so', /element is gone/.test(detached?.label ?? ''), detached?.label);
  await action('reset');
  await waitForPinState(page, t6.thread.id, 'attached').catch(() => undefined);
  await deleteOf('C');
  check('reset, the pin is back on Row C’s Delete', (await elementPinCheck(page, t6.thread.id, 'item-3', MARKED)).ok);

  // ---- Reading a thread from its pin -----------------------------------------------------------
  if (!(await commentMode(page))) await preview.locator('[data-colab-comments-toggle]').click();
  await showItem(page, 'item-0');
  await preview.locator(`[data-colab-pin="${t1.thread.id}"]`).click({ timeout: 5000 });
  const card = preview.locator(`[data-colab-thread="${t1.thread.id}"]`);
  await card.waitFor({ timeout: 5000 });
  check('a pin opens its thread', (await card.textContent()).includes('Grid: the primary button'));
  await card.locator('[data-colab-composer="reply"]').fill('A reply from the pin');
  await card.locator('[data-colab-submit="reply"]').click();
  await card.locator('[data-colab-reply]').waitFor({ timeout: 5000 });
  const saved = readCollection().threads.find((thread) => thread.id === t1.thread.id);
  check(
    'a reply is saved and shown',
    saved?.replies?.[0]?.body === 'A reply from the pin' && saved.replies[0].author === 'user',
    saved,
  );
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached', timeout: 5000 });
  check('Escape closes the thread', true);

  // ---- After a reload ----------------------------------------------------------------------------
  await page.reload();
  await waitForCollection(page, ITEMS.length);
  await waitForFramesReady(page);
  // The pin opened the thread sidebar, which stays shown after the reload: the stories are
  // narrower, so the live story may be off screen (and unloaded) until it is scrolled to.
  await showItem(page, 'item-3');
  await deleteOf('C');
  await allPinsInPlace('after a reload (columns)', threads);

  // ---- Screenshots (light: hover and an open thread) -------------------------------------------
  const modeOn = async () => {
    if (!(await commentMode(page))) await preview.locator('[data-colab-comments-toggle]').click();
  };
  await arrangeStories(page, 'grid');
  await waitForFramesReady(page);
  await modeOn();
  const logo = await storyElement(page, 'item-4', { selector: 'svg' });
  await page.mouse.move(logo.element.x, logo.element.y);
  await page.waitForTimeout(200);
  check(
    'the logo is highlighted as an image',
    /^(img|svg)/.test((await hoverBox(page))?.label ?? ''),
    await hoverBox(page),
  );
  await page.screenshot({ path: join(OUT, 'comments-light.png') });
  await preview.locator(`[data-colab-pin="${t4.thread.id}"]`).click({ timeout: 5000 });
  await preview.locator(`[data-colab-thread="${t4.thread.id}"]`).waitFor();
  await page.screenshot({ path: join(OUT, 'comments-thread-light.png') });

  check('no page errors', errors.length === 0, errors.list?.() ?? errors);
} finally {
  await browser.close();
}

// ---- Dark: the composer open on an element --------------------------------------------------------
{
  const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900, colorScheme: 'dark' });
  const preview = page.frameLocator('#storybook-preview-iframe');
  try {
    await page.goto(COLLECTION_URL);
    await waitForCollection(page, ITEMS.length);
    await waitForFramesReady(page);
    await preview.locator('[data-colab-comments-toggle]').click();
    const logo = await storyElement(page, 'item-4', { selector: 'svg' });
    await page.mouse.click(logo.element.x, logo.element.y);
    await preview.locator('[data-colab-composer="thread"]').fill('Should the logo link home?');
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(OUT, 'comments-dark.png') });
    check('dark: no page errors', errors.length === 0, errors.list?.() ?? errors);
  } finally {
    await browser.close();
  }
  console.log(`  screenshots in ${OUT}`);
}
done();
